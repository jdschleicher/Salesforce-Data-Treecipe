import * as fs from 'fs';
import * as path from 'path';

import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { SfdxProjectService } from '../SfdxProjectService/SfdxProjectService';
import { IRecipeCockpitRunArtifactsLocation, RecipeCockpitRunArtifacts } from '../RunArtifacts/RecipeCockpitRunArtifacts';
import { RecipeCockpitQuery } from './RecipeCockpitQuery';
import { RECIPE_COCKPIT_UPDATER_PREREQUISITE_REQUIRED_FIELD_ADVICE } from './RecipeCockpitAdapterConstants';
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
const PARENT_SEARCH_PARENT_ID_LIMIT = 100;

// HOW MUCH OF AN ORG'S ERROR IS KEPT: ITS TEXT IS UNTRUSTED AND GOES INTO A FILE AND A NOTIFICATION
const ERROR_MESSAGE_MAX_LENGTH = 1000;
const ERRORS_PER_RECORD_LIMIT = 10;
const ERROR_FIELDS_LIMIT = 20;

const SALESFORCE_RECORD_ID_PATTERN = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;

export interface INewRecordInsertReadinessInput {
    objectApiName: string;
    // EVERY FIELD THE RECORDS CARRY, THE LOOKUP TO THE LOADED PARENT INCLUDED
    sentFieldApiNames: readonly string[];
    describe?: ICreateObjectDescribe;
    describeFailureMessage?: string;
    // AN OBJECT GENERATED AS ANOTHER'S PREREQUISITE (#751): THE READER TICKED NONE OF ITS FIELDS, SO A REFUSAL NAMES NO BOX
    isPrerequisite?: true;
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
        findReason: ({ objectApiName, sentFieldApiNames, describe, isPrerequisite }) => {
            const sentLowerNames = new Set(sentFieldApiNames.map(fieldApiName => fieldApiName.toLowerCase()));
            const unsentFieldApiName = RecipeCockpitRecordCreation.findRequiredFieldApiNames(describe).find(fieldApiName => !sentLowerNames.has(fieldApiName.toLowerCase()));
            if ( unsentFieldApiName === undefined ) {
                return undefined;
            }
            // A NEW RECORD IS GIVEN ONE LOOKUP, TO ITS LOADED PARENT: ANOTHER THE ORG REQUIRES IS NOT GUESSED
            return findDescribedField(describe, unsentFieldApiName)?.fieldType === 'reference'
                ? `${objectApiName}.${unsentFieldApiName} is a lookup the org requires, and a new record is given only the lookup to its loaded parent. The Treecipe Adapter cannot fill it yet.`
                : `${objectApiName}.${unsentFieldApiName} is required in the org and is not in the generated records. ${isPrerequisite ? RECIPE_COCKPIT_UPDATER_PREREQUISITE_REQUIRED_FIELD_ADVICE : 'Tick it in Generate new records and generate them again.'}`;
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
    // THE ORG'S ENTRY FOR IT COULD NOT BE READ: IT MAY HAVE BEEN SAVED, AND ITS Id IS NOT KNOWN
    isUncertain?: true;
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
    /*
        The request the org never answered whole: how many of its records have no known Id, how
        many new records the search found under its parents, and, when they were left in the org,
        why. foundRecordCount below uncertainRecordCount means some may not have been saved.
    */
    uncertainRequest?: { requestNumber: number; uncertainRecordCount: number; foundRecordCount?: number; leftAloneReason?: string };
}

// unrecorded: THE RESULTS FILE COULD NOT BE WRITTEN, AND NOTHING IS INSERTED THAT IT CANNOT RECORD
// rolledBack: EVERY RECORD WAS INSERTED, THEN THE RUN DELETED THEM BECAUSE AN OBJECT INSERTED AFTER IT DID NOT COMPLETE (#751); ONE IT COULD NOT DELETE STAYS IN insertedRecordIds
// notSent: AN OBJECT OF SUCH A RUN THAT WAS NEVER SENT, SINCE THE RUN STOPPED BEFORE IT
export type NewRecordInsertOutcome = 'running' | 'completed' | 'cancelled' | 'stopped' | 'interrupted' | 'unrecorded' | 'rolledBack' | 'notSent';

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
            return `${objectApiName} could not be described in the org${describeFailureMessage ? `: ${this.capErrorText(describeFailureMessage)}` : ''}.`;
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
        The org's answer to one insert request, one result per record sent and in the order sent,
        or undefined when it is not a list of that length -- then no record of the request can be
        named. Within a list, an entry that says neither success nor failure, or a success with no
        Salesforce Id, is uncertain: the org may hold that record, and the caller searches for it.
        Every entry it can read is kept, so a saved record's Id is never thrown away.
    */
    static readRequestResults(referenceIds: readonly string[], saveResults: unknown): INewRecordInsertRecordResult[] | undefined {

        if ( !Array.isArray(saveResults) || saveResults.length !== referenceIds.length ) {
            return undefined;
        }

        return ( saveResults as unknown[] ).map((resultEntry, recordIndex): INewRecordInsertRecordResult => {

            const resultRecord = resultEntry && typeof resultEntry === 'object' ? resultEntry as { success?: unknown; id?: unknown; errors?: unknown } : undefined;
            const referenceId = referenceIds[recordIndex];

            if ( resultRecord?.success === true && typeof resultRecord.id === 'string' && SALESFORCE_RECORD_ID_PATTERN.test(resultRecord.id) ) {
                return { referenceId: referenceId, isSuccess: true, recordId: resultRecord.id, errors: [] };
            }
            if ( resultRecord?.success === false ) {
                return { referenceId: referenceId, isSuccess: false, errors: this.readErrors(resultRecord.errors) };
            }
            return { referenceId: referenceId, isSuccess: false, errors: [{ statusCode: 'UNREADABLE_RESULT', message: 'The org returned no readable result for this record.', fields: [] }], isUncertain: true };

        });

    }

    // A RECORD'S OWN FAILURE, NOT ONE ALL-OR-NONE ROLLED BACK BECAUSE ANOTHER RECORD OF ITS REQUEST FAILED
    static isOwnFailure(recordResult: INewRecordInsertRecordResult): boolean {
        return !recordResult.isSuccess && !recordResult.isUncertain && !recordResult.errors.every(recordError => recordError.statusCode === 'ALL_OR_NONE_OPERATION_ROLLED_BACK');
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

        return recordIds.map(recordId => ({ recordId: recordId, isDeleted: false, errors: [{ statusCode: 'REQUEST_FAILED', message: this.capErrorText(failureMessage), fields: [] }] }));

    }

    private static readErrors(errorEntries: unknown): INewRecordInsertError[] {

        return ( Array.isArray(errorEntries) ? errorEntries as unknown[] : [] ).slice(0, ERRORS_PER_RECORD_LIMIT).map(errorEntry => {
            const errorRecord = ( errorEntry && typeof errorEntry === 'object' ? errorEntry : {} ) as { statusCode?: unknown; message?: unknown; fields?: unknown };
            return {
                statusCode: typeof errorRecord.statusCode === 'string' ? this.capErrorText(errorRecord.statusCode) : 'UNKNOWN',
                message: typeof errorRecord.message === 'string' ? this.capErrorText(errorRecord.message) : '',
                fields: Array.isArray(errorRecord.fields)
                    ? errorRecord.fields.filter((field): field is string => typeof field === 'string').slice(0, ERROR_FIELDS_LIMIT).map(field => this.capErrorText(field))
                    : []
            };
        });

    }

    // THE ORG'S OR THE CONNECTION'S TEXT, CUT TO A LENGTH A RESULTS FILE AND A REFUSAL CAN CARRY
    static capErrorText(errorText: string): string {
        return errorText.length > ERROR_MESSAGE_MAX_LENGTH ? `${errorText.slice(0, ERROR_MESSAGE_MAX_LENGTH)}…` : errorText;
    }

    /*
        The queries for the object's records under the parents given that the user the run is
        authorized as created: once before the first request, to know which records were there
        already, and again for a request the org never answered, whose records have no known Id.
        No time bound: the local clock is not the org's. One query per PARENT_SEARCH_PARENT_ID_LIMIT
        parents. Undefined when a name or an Id is not one, so nothing unchecked reaches SOQL.
    */
    static buildParentRecordQueries(objectApiName: string,
                                    lookupFieldApiName: string,
                                    parentRecordIds: readonly string[],
                                    createdByUserId: string): string[] | undefined {

        const distinctParentRecordIds = [...new Set(parentRecordIds)];

        if ( !SalesforceApiName.isApiName(objectApiName)
                || !SalesforceApiName.isApiName(lookupFieldApiName)
                || !SALESFORCE_RECORD_ID_PATTERN.test(createdByUserId)
                || distinctParentRecordIds.length === 0
                || distinctParentRecordIds.some(parentRecordId => !SALESFORCE_RECORD_ID_PATTERN.test(parentRecordId)) ) {
            return undefined;
        }

        const queries: string[] = [];

        for ( let parentIndex = 0; parentIndex < distinctParentRecordIds.length; parentIndex += PARENT_SEARCH_PARENT_ID_LIMIT ) {
            const quotedParentRecordIds = distinctParentRecordIds.slice(parentIndex, parentIndex + PARENT_SEARCH_PARENT_ID_LIMIT).map(parentRecordId => `'${parentRecordId}'`).join(', ');
            queries.push(`SELECT Id FROM ${objectApiName} WHERE ${lookupFieldApiName} IN (${quotedParentRecordIds}) AND CreatedById = '${createdByUserId}'`);
        }

        return queries;

    }

    // EACH RECORD'S Id, ONCE, OR undefined WHEN ONE IS NOT A SALESFORCE Id: A LIST THAT CANNOT BE READ WHOLE NEVER DECIDES A DELETE
    static readRecordIds(records: readonly unknown[]): string[] | undefined {

        const recordIds = new Set<string>();

        for ( const record of records ) {
            const recordId = record && typeof record === 'object' ? ( record as { Id?: unknown } ).Id : undefined;
            if ( typeof recordId !== 'string' || !SALESFORCE_RECORD_ID_PATTERN.test(recordId) ) {
                return undefined;
            }
            recordIds.add(recordId);
        }

        return [...recordIds];

    }

    // THE RECORDS THE SEARCH FOUND THAT WERE NOT THERE BEFORE THE RUN AND THAT NO ANSWER OF THIS RUN ALREADY NAMED
    static selectNewRecordIds(foundRecordIds: readonly string[], recordIdsBeforeRun: ReadonlySet<string>, knownRecordIds: ReadonlySet<string>): string[] {
        return foundRecordIds.filter(recordId => !recordIdsBeforeRun.has(recordId) && !knownRecordIds.has(recordId));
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

    /*
        The file createResultsFile made, written again with what the run knows now: only a real file
        inside the workspace. It is opened without following a link and checked on the open
        descriptor -- a regular file with one name -- so a link or a second name put in its place
        between the check and the write is never written through.
    */
    static rewriteResultsFile(resultsFilePath: string, workspaceRoot: string, results: INewRecordInsertResults): boolean {

        let fileDescriptor: number | undefined;

        try {
            if ( !SfdxProjectService.isPathContainedInWorkspace(resultsFilePath, path.resolve(workspaceRoot)) || !fs.lstatSync(resultsFilePath).isFile() ) {
                return false;
            }
            // O_NOFOLLOW IS NOT DEFINED ON WINDOWS, WHERE THE lstat ABOVE IS THE CHECK
            fileDescriptor = fs.openSync(resultsFilePath, fs.constants.O_WRONLY | ( fs.constants.O_NOFOLLOW ?? 0 ));
            const openedFile = fs.fstatSync(fileDescriptor);
            if ( !openedFile.isFile() || openedFile.nlink !== 1 ) {
                return false;
            }
            fs.ftruncateSync(fileDescriptor, 0);
            fs.writeSync(fileDescriptor, this.buildResultsText(results), 0, 'utf-8');
            return true;
        } catch {
            return false;
        } finally {
            if ( fileDescriptor !== undefined ) {
                fs.closeSync(fileDescriptor);
            }
        }

    }

    private static buildResultsText(results: INewRecordInsertResults): string {
        return `${JSON.stringify(results, null, 2)}\n`;
    }

}
