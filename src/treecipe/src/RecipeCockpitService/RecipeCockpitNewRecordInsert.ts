import * as fs from 'fs';
import * as path from 'path';

import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { SfdxProjectService } from '../SfdxProjectService/SfdxProjectService';
import { IRecipeCockpitRunArtifactsLocation, RecipeCockpitRunArtifacts } from '../RunArtifacts/RecipeCockpitRunArtifacts';
import { RecipeCockpitQuery } from './RecipeCockpitQuery';
import {
    COLLECTIONS_API_RECORDS_PER_REQUEST,
    ICreateObjectDescribe,
    RecipeCockpitRecordCreation
} from './RecipeCockpitRecordCreation';

/*
    The Treecipe Adapter's insert of the new records it generated (#725): whether the org will take
    them, the records one request carries, the org's answers read back, the results file the
    inserted Ids are written to as they land, and how the records of a request the org never
    answered are looked for. It imports no vscode: RecipeCockpitAdapterNewRecordsInsert owns the
    org, the confirmation, the progress and the notification.

    Every answer from the org is type-checked here. An answer this cannot read is never a success
    and never a plain failure: the run cannot tell what the org holds, which is its own state.
*/

export const RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT = COLLECTIONS_API_RECORDS_PER_REQUEST;

// TWO INSERTS OF ONE OBJECT IN ONE SECOND TAKE <ts>-2, <ts>-3, ... RATHER THAN SHARE A RESULTS FILE
const RESULTS_FILE_ATTEMPTS = 20;

// THE PARENT Ids ONE SEARCH NAMES, SO ITS WHERE CLAUSE STAYS WELL UNDER SOQL'S LENGTH LIMIT
const UNCERTAIN_SEARCH_PARENT_ID_LIMIT = 100;

const SALESFORCE_RECORD_ID_PATTERN = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;

export interface INewRecordInsertReadinessInput {
    objectApiName: string;
    // EVERY FIELD THE RECORDS CARRY, THE LOOKUP TO THE LOADED PARENT INCLUDED
    sentFieldApiNames: readonly string[];
    describe?: ICreateObjectDescribe;
    describeFailureMessage?: string;
}

interface INewRecordInsertRule {
    name: string;
    findReason: (readinessInput: INewRecordInsertReadinessInput & { describe: ICreateObjectDescribe }) => string | undefined;
}

const findDescribedField = (describe: ICreateObjectDescribe, fieldApiName: string) =>
    describe.fields.find(describedField => describedField.fieldApiName.toLowerCase() === fieldApiName.toLowerCase());

/*
    What the org must say of the object before one record is sent, in order; the first rule broken
    is the refusal. A field name is matched case-insensitively, as Salesforce reads it.
*/
const NEW_RECORD_INSERT_RULES: readonly INewRecordInsertRule[] = [
    {
        name: 'objectCreateable',
        findReason: ({ objectApiName, describe }) => describe.isCreateable === true
            ? undefined
            : `${objectApiName} records cannot be created by this user in the org.`
    },
    {
        name: 'everySentFieldInOrg',
        findReason: ({ objectApiName, sentFieldApiNames, describe }) => {
            const missingFieldApiName = sentFieldApiNames.find(fieldApiName => !findDescribedField(describe, fieldApiName));
            return missingFieldApiName === undefined
                ? undefined
                : `${objectApiName}.${missingFieldApiName} is not in the org. Deploy it first from Troubleshooting → Fields, or untick it and generate the records again.`;
        }
    },
    {
        name: 'everySentFieldCreateable',
        findReason: ({ objectApiName, sentFieldApiNames, describe }) => {
            const lockedFieldApiName = sentFieldApiNames.find(fieldApiName => findDescribedField(describe, fieldApiName)?.isCreateable !== true);
            return lockedFieldApiName === undefined
                ? undefined
                : `${objectApiName}.${lockedFieldApiName} cannot be set by this user on a new record in the org. Untick it and generate the records again.`;
        }
    },
    {
        name: 'everyRequiredFieldSent',
        findReason: ({ objectApiName, sentFieldApiNames, describe }) => {
            const sentLowerNames = new Set(sentFieldApiNames.map(fieldApiName => fieldApiName.toLowerCase()));
            const unsentFieldApiName = RecipeCockpitRecordCreation.findRequiredFieldApiNames(describe).find(fieldApiName => !sentLowerNames.has(fieldApiName.toLowerCase()));
            if ( unsentFieldApiName === undefined ) {
                return undefined;
            }
            // A NEW RECORD IS GIVEN ONE LOOKUP, TO ITS LOADED PARENT: ANOTHER THE ORG REQUIRES IS NOT GUESSED
            return findDescribedField(describe, unsentFieldApiName)?.fieldType === 'reference'
                ? `${objectApiName}.${unsentFieldApiName} is a lookup the org requires, and a new record is given only the lookup to its loaded parent. The Treecipe Adapter cannot fill it yet.`
                : `${objectApiName}.${unsentFieldApiName} is required in the org and is not in the generated records. Tick it in Generate new records and generate them again.`;
        }
    }
];

export interface INewRecordInsertError {
    statusCode: string;
    message: string;
    fields: string[];
}

export interface INewRecordInsertRecordResult {
    referenceId: string;
    isSuccess: boolean;
    // SET ONLY FOR A RECORD THE ORG SAVED
    recordId?: string;
    errors: INewRecordInsertError[];
}

export interface INewRecordInsertRequestResult {
    requestNumber: number;
    recordCount: number;
    // uncertain: THE REQUEST THREW OR ITS ANSWER COULD NOT BE READ, SO THE ORG MAY HOLD ITS RECORDS
    status: 'answered' | 'uncertain';
    failureMessage?: string;
    results: INewRecordInsertRecordResult[];
}

export interface INewRecordDeleteResult {
    recordId: string;
    isDeleted: boolean;
    errors: INewRecordInsertError[];
}

export interface INewRecordInsertRollback {
    deletedRecordIds: string[];
    // A RECORD THAT COULD NOT BE DELETED: ITS Id STAYS IN insertedRecordIds
    failedRecords: Array<{ recordId: string; errors: INewRecordInsertError[] }>;
    // THE REQUEST THE ORG NEVER ANSWERED: HOW MANY RECORDS THE SEARCH FOUND, AND WHY THEY WERE LEFT ALONE WHEN THEY WERE
    uncertainRequest?: { requestNumber: number; sentRecordCount: number; foundRecordCount?: number; leftAloneReason?: string };
}

export type NewRecordInsertOutcome = 'running' | 'completed' | 'cancelled' | 'stopped' | 'interrupted';

// THE RESULTS FILE, WHOLE: WRITTEN BEFORE THE FIRST REQUEST AND AGAIN AFTER EACH ONE
export interface INewRecordInsertResults {
    orgUsername: string;
    treeFolderName: string;
    objectApiName: string;
    parentObjectApiName: string;
    lookupFieldApiName: string;
    startedAt: string;
    allOrNone: boolean;
    outcome: NewRecordInsertOutcome;
    requestedRecordCount: number;
    failedRecordCount: number;
    // THE RECORDS THIS RUN INSERTED THAT THE ORG STILL HOLDS: ONE THE ROLLBACK DELETED IS MOVED TO rollback.deletedRecordIds
    insertedRecordIds: string[];
    requests: INewRecordInsertRequestResult[];
    rollback?: INewRecordInsertRollback;
}

export class RecipeCockpitNewRecordInsert {

    // WHY THE ORG WILL NOT TAKE THE RECORDS, OR undefined; AN OBJECT THAT COULD NOT BE DESCRIBED IS A REASON, NEVER A DEFAULT
    static findInsertReason(readinessInput: INewRecordInsertReadinessInput): string | undefined {

        const { objectApiName, describe, describeFailureMessage } = readinessInput;

        if ( !describe ) {
            return `${objectApiName} could not be described in the org${describeFailureMessage ? `: ${describeFailureMessage}` : ''}.`;
        }

        for ( const insertRule of NEW_RECORD_INSERT_RULES ) {
            const reason = insertRule.findReason({ ...readinessInput, describe: describe });
            if ( reason !== undefined ) {
                return reason;
            }
        }

        return undefined;

    }

    // WHETHER EVERY RECORD'S LOOKUP IS THE Id OF A PARENT THE LOAD HOLDS NOW
    static isEveryParentLoaded(records: readonly Record<string, unknown>[], lookupFieldApiName: string, loadedParentRecordIds: readonly string[]): boolean {

        const loadedParentRecordIdSet = new Set(loadedParentRecordIds);

        return records.every(record => typeof record[lookupFieldApiName] === 'string' && loadedParentRecordIdSet.has(record[lookupFieldApiName] as string));

    }

    // THE RECORDS AS A REQUEST CARRIES THEM: THE TYPE AND THE FIELDS FILLED, WITHOUT THE referenceId, WHICH IS THIS RUN'S OWN NAME FOR A RECORD
    static buildRequestRecords(objectApiName: string, fieldApiNames: readonly string[], records: readonly Record<string, unknown>[]): Array<Record<string, unknown>> {

        return records.map(record => {
            const requestRecord: Record<string, unknown> = { attributes: { type: objectApiName } };
            fieldApiNames.forEach(fieldApiName => { requestRecord[fieldApiName] = record[fieldApiName] ?? null; });
            return requestRecord;
        });

    }

    static readReferenceId(record: Record<string, unknown>, recordIndex: number): string {

        const referenceId = ( record.attributes as { referenceId?: unknown } | undefined )?.referenceId;

        return typeof referenceId === 'string' ? referenceId : `record ${recordIndex + 1}`;

    }

    static splitIntoRequests<T>(records: readonly T[]): T[][] {

        const requests: T[][] = [];
        for ( let recordIndex = 0; recordIndex < records.length; recordIndex += RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT ) {
            requests.push(records.slice(recordIndex, recordIndex + RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT));
        }
        return requests;

    }

    /*
        The org's answer to one insert request, one result per record sent and in the order sent, or
        undefined when it cannot be read: not a list of that length, an entry that says neither
        success nor failure, or a success with no Salesforce Id. The caller then treats the whole
        request as uncertain, since a record it cannot name may have been saved.
    */
    static readRequestResults(referenceIds: readonly string[], saveResults: unknown): INewRecordInsertRecordResult[] | undefined {

        if ( !Array.isArray(saveResults) || saveResults.length !== referenceIds.length ) {
            return undefined;
        }

        const results: INewRecordInsertRecordResult[] = [];

        for ( const [recordIndex, resultEntry] of ( saveResults as unknown[] ).entries() ) {

            const resultRecord = resultEntry && typeof resultEntry === 'object' ? resultEntry as { success?: unknown; id?: unknown; errors?: unknown } : undefined;

            if ( resultRecord?.success === true && typeof resultRecord.id === 'string' && SALESFORCE_RECORD_ID_PATTERN.test(resultRecord.id) ) {
                results.push({ referenceId: referenceIds[recordIndex], isSuccess: true, recordId: resultRecord.id, errors: [] });
            } else if ( resultRecord?.success === false ) {
                results.push({ referenceId: referenceIds[recordIndex], isSuccess: false, errors: this.readErrors(resultRecord.errors) });
            } else {
                return undefined;
            }

        }

        return results;

    }

    // THE ORG'S ANSWER TO ONE DELETE REQUEST; AN ANSWER THAT CANNOT BE READ DELETED NOTHING AS FAR AS THIS RUN CAN SAY
    static readDeleteResults(recordIds: readonly string[], deleteResults: unknown): INewRecordDeleteResult[] {

        const resultEntries = Array.isArray(deleteResults) && deleteResults.length === recordIds.length ? deleteResults as unknown[] : undefined;

        return recordIds.map((recordId, recordIndex) => {
            const resultRecord = resultEntries?.[recordIndex] && typeof resultEntries[recordIndex] === 'object' ? resultEntries[recordIndex] as { success?: unknown; errors?: unknown } : undefined;
            if ( !resultRecord ) {
                return { recordId: recordId, isDeleted: false, errors: [{ statusCode: 'UNREADABLE_RESULT', message: 'The org returned no readable result for this delete.', fields: [] }] };
            }
            return { recordId: recordId, isDeleted: resultRecord.success === true, errors: this.readErrors(resultRecord.errors) };
        });

    }

    static failDeleteRequest(recordIds: readonly string[], failureMessage: string): INewRecordDeleteResult[] {

        return recordIds.map(recordId => ({ recordId: recordId, isDeleted: false, errors: [{ statusCode: 'REQUEST_FAILED', message: failureMessage, fields: [] }] }));

    }

    private static readErrors(errorEntries: unknown): INewRecordInsertError[] {

        return ( Array.isArray(errorEntries) ? errorEntries as unknown[] : [] ).map(errorEntry => {
            const errorRecord = ( errorEntry && typeof errorEntry === 'object' ? errorEntry : {} ) as { statusCode?: unknown; message?: unknown; fields?: unknown };
            return {
                statusCode: typeof errorRecord.statusCode === 'string' ? errorRecord.statusCode : 'UNKNOWN',
                message: typeof errorRecord.message === 'string' ? errorRecord.message : '',
                fields: Array.isArray(errorRecord.fields) ? errorRecord.fields.filter((field): field is string => typeof field === 'string') : []
            };
        });

    }

    /*
        The searches for the records of a request the org never answered, whose Ids are unknown: the
        object's records under the parents that request named, created by the user the run is
        authorized as, at or after the run's start. One query per UNCERTAIN_SEARCH_PARENT_ID_LIMIT
        parents. Undefined when a name or an Id is not one, so nothing unchecked reaches SOQL.
    */
    static buildUncertainRequestQueries(objectApiName: string,
                                        lookupFieldApiName: string,
                                        parentRecordIds: readonly string[],
                                        createdByUserId: string,
                                        runStartedAt: Date): string[] | undefined {

        const distinctParentRecordIds = [...new Set(parentRecordIds)];

        if ( !SalesforceApiName.isApiName(objectApiName)
                || !SalesforceApiName.isApiName(lookupFieldApiName)
                || !SALESFORCE_RECORD_ID_PATTERN.test(createdByUserId)
                || distinctParentRecordIds.length === 0
                || distinctParentRecordIds.some(parentRecordId => !SALESFORCE_RECORD_ID_PATTERN.test(parentRecordId)) ) {
            return undefined;
        }

        // TO THE SECOND, ROUNDED DOWN: "AT OR AFTER" THE START, AS A SOQL dateTime LITERAL
        const startedAtLiteral = `${runStartedAt.toISOString().slice(0, 19)}Z`;
        const queries: string[] = [];

        for ( let parentIndex = 0; parentIndex < distinctParentRecordIds.length; parentIndex += UNCERTAIN_SEARCH_PARENT_ID_LIMIT ) {
            const quotedParentRecordIds = distinctParentRecordIds.slice(parentIndex, parentIndex + UNCERTAIN_SEARCH_PARENT_ID_LIMIT).map(parentRecordId => `'${parentRecordId}'`).join(', ');
            queries.push(`SELECT Id FROM ${objectApiName} WHERE ${lookupFieldApiName} IN (${quotedParentRecordIds}) AND CreatedById = '${createdByUserId}' AND CreatedDate >= ${startedAtLiteral}`);
        }

        return queries;

    }

    /*
        The Ids those searches found that this run does not already know it inserted, or undefined
        when an answer cannot be read whole: no record list, a list the org cut short (done is not
        true), or an Id that is not one.
    */
    static readUncertainRequestRecordIds(queryAnswers: readonly unknown[], knownRecordIds: ReadonlySet<string>): string[] | undefined {

        const foundRecordIds = new Set<string>();

        for ( const queryAnswer of queryAnswers ) {

            const answerRecord = queryAnswer && typeof queryAnswer === 'object' ? queryAnswer as { done?: unknown; records?: unknown } : undefined;
            if ( !answerRecord || answerRecord.done !== true || !Array.isArray(answerRecord.records) ) {
                return undefined;
            }

            for ( const record of answerRecord.records as unknown[] ) {
                const recordId = record && typeof record === 'object' ? ( record as { Id?: unknown } ).Id : undefined;
                if ( typeof recordId !== 'string' || !SALESFORCE_RECORD_ID_PATTERN.test(recordId) ) {
                    return undefined;
                }
                if ( !knownRecordIds.has(recordId) ) {
                    foundRecordIds.add(recordId);
                }
            }

        }

        return [...foundRecordIds];

    }

    /*
        Creates <tree folder>/RunArtifacts/InsertAttempts/<yyyyMMdd-HHmmss>-<Object>-insert-results.json,
        "wx" so an earlier run's file is never overwritten, and answers its path -- or undefined
        when the object's name is not an api name, a folder cannot be made or the write fails, in
        which case NOTHING may be inserted: a record whose Id is written nowhere cannot be found again.
    */
    static createResultsFile(runArtifactsLocation: IRecipeCockpitRunArtifactsLocation, results: INewRecordInsertResults, date: Date): string | undefined {

        if ( !SalesforceApiName.isApiName(results.objectApiName) ) {
            return undefined;
        }

        const attemptsFolderPath = RecipeCockpitRunArtifacts.buildKindFolderPath(runArtifactsLocation, 'InsertAttempts');

        if ( !RecipeCockpitRunArtifacts.makeFolder(runArtifactsLocation, attemptsFolderPath) ) {
            return undefined;
        }

        const timestamp = RecipeCockpitQuery.buildCompactTimestamp(date);

        for ( let attempt = 1; attempt <= RESULTS_FILE_ATTEMPTS; attempt++ ) {
            const resultsFilePath = path.join(attemptsFolderPath, `${attempt === 1 ? timestamp : `${timestamp}-${attempt}`}-${results.objectApiName}-insert-results.json`);
            try {
                fs.writeFileSync(resultsFilePath, this.buildResultsText(results), { encoding: 'utf-8', flag: 'wx' });
                return resultsFilePath;
            } catch (writeError) {
                if ( ( writeError as NodeJS.ErrnoException )?.code !== 'EEXIST' ) {
                    return undefined;
                }
            }
        }

        return undefined;

    }

    // THE FILE createResultsFile MADE, WRITTEN AGAIN WITH WHAT THE RUN KNOWS NOW: ONLY A REAL FILE INSIDE THE WORKSPACE, NEVER A LINK PUT IN ITS PLACE
    static rewriteResultsFile(resultsFilePath: string, workspaceRoot: string, results: INewRecordInsertResults): boolean {

        try {
            if ( !SfdxProjectService.isPathContainedInWorkspace(resultsFilePath, path.resolve(workspaceRoot)) || !fs.lstatSync(resultsFilePath).isFile() ) {
                return false;
            }
            fs.writeFileSync(resultsFilePath, this.buildResultsText(results), { encoding: 'utf-8' });
            return true;
        } catch {
            return false;
        }

    }

    private static buildResultsText(results: INewRecordInsertResults): string {
        return `${JSON.stringify(results, null, 2)}\n`;
    }

}
