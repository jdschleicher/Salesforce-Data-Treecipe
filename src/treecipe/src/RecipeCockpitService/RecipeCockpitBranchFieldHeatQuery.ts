import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import type { IBranchHeatReadRecords, IBranchHeatTreeObject } from './RecipeCockpitBranchHeatQuery';
import { RecipeCockpitBranchHeatQuery } from './RecipeCockpitBranchHeatQuery';
import {
    RECIPE_COCKPIT_UPDATER_PARENT_ID_CHUNK_SIZE,
    RECIPE_COCKPIT_UPDATER_QUERY_ENCODED_MAX_LENGTH,
    RecipeCockpitTreeUpdaterQuery
} from './RecipeCockpitTreeUpdaterQuery';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';

/*
    "Count field values" on a branch of the Branches tab (#769): how many of the records a record
    count read (#766) hold a value in each field of an object. Imports no vscode.

    The records are the record count's own: the root through its sampled Ids, every other object
    through its lookup to the Ids read a level above, the Ids slice B kept for exactly that. Each
    object is one COUNT(Id) per part of those Ids, then aggregate SELECTs of COUNT(<field>) -- a
    count of the records whose field is not null -- with the fields split so each query fits a
    GET. A query the org refuses is asked again field by field, so one field the reader cannot
    read is that field's row, and the rest still fill. Every query is a SELECT built here from api
    names and Ids held to the Salesforce Id pattern.
*/

// SOQL CANNOT COUNT THESE: EACH IS "not counted" WITH ITS REASON, AND NO QUERY NAMES IT
export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_UNCOUNTABLE_TYPES: ReadonlyMap<string, string> = new Map([
    ['LongTextArea', 'SOQL cannot count a Long Text Area field.'],
    ['Html', 'SOQL cannot count a Rich Text Area field.'],
    ['EncryptedText', 'SOQL cannot count an encrypted field.'],
    ['Address', 'SOQL cannot count a compound Address field; its parts are counted on their own rows.'],
    ['Location', 'SOQL cannot count a compound Location field; its parts are counted on their own rows.']
]);

// THE MOST FIELDS OF ONE OBJECT A COUNT ASKS ABOUT; PAST IT, A FIELD IS "not counted" AND SAYS SO
export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELD_CAP = 800;

// AN ORG'S ERROR TEXT IS SHOWN ON THE ROW, SO IT IS HELD TO A LENGTH
const FIELD_HEAT_FAILURE_REASON_MAX_LENGTH = 300;

// THE ORG'S ERROR CODES FOR A FIELD A QUERY CANNOT READ OR COUNT: A FIELD THE USER CANNOT SEE IS INVALID_FIELD, ONE THAT CANNOT BE AGGREGATED MALFORMED_QUERY
const FIELD_REFUSAL_ERROR_CODES: ReadonlySet<string> = new Set(['INVALID_FIELD', 'MALFORMED_QUERY']);

const SALESFORCE_RECORD_ID_PATTERN = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;

const RECORD_COUNT_ALIAS = 'recordCount';

export interface IBranchFieldHeatField {
    fieldApiName: string;
    fieldType: string;
}

export interface IBranchFieldHeatObject {
    objectApiName: string;
    fields: readonly IBranchFieldHeatField[];
}

export type BranchFieldCount =
    | { fieldApiName: string; status: 'counted'; filledCount: number }
    | { fieldApiName: string; status: 'notCounted'; reason: string }
    | { fieldApiName: string; status: 'notReadable'; reason: string };

export type BranchFieldObjectCount =
    // isUnderPartialSet: AN OBJECT ABOVE IT HOLDS MORE RECORDS THAN ITS Ids WERE READ FOR, SO THESE ARE COUNTS OF A PART
    | { objectApiName: string; status: 'counted'; recordCount: number; isUnderPartialSet: boolean; fieldCounts: BranchFieldCount[] }
    | { objectApiName: string; status: 'failed'; failureReason: string };

export interface IBranchFieldHeatCounts {
    // ONE PER OBJECT ASKED FOR, IN THE ORDER ASKED
    objectCounts: BranchFieldObjectCount[];
    isCancelled: boolean;
}

// WHERE ONE OBJECT'S RECORDS ARE: THE FIELD ITS QUERIES NARROW BY, AND THE Ids THAT FIELD NAMES
interface IFieldHeatNarrowing {
    narrowingFieldApiName: string;
    recordIds: string[];
    isUnderPartialSet: boolean;
}

export class RecipeCockpitBranchFieldHeatQuery {

    /*
        The counts of the objects asked for, each over the records the record count read. An
        object the count read no Ids above is failed with the reason; one with no records keeps
        every field uncounted, since zero of zero says nothing. Cancelled between queries, the
        answer says so.
    */
    static async countFieldValues(orgSource: { query(soql: string): Promise<unknown> },
                                   treeObjects: readonly IBranchHeatTreeObject[],
                                   rootObjectApiName: string,
                                   readRecordsByObjectApiName: ReadonlyMap<string, IBranchHeatReadRecords>,
                                   fieldHeatObjects: readonly IBranchFieldHeatObject[],
                                   isCancellationRequested: () => boolean = () => false): Promise<IBranchFieldHeatCounts> {

        const objectCounts: BranchFieldObjectCount[] = [];

        for ( const fieldHeatObject of fieldHeatObjects ) {

            if ( isCancellationRequested() ) {
                return { objectCounts: objectCounts, isCancelled: true };
            }

            const narrowing = this.findNarrowing(treeObjects, rootObjectApiName, readRecordsByObjectApiName, fieldHeatObject.objectApiName);

            if ( 'refusal' in narrowing ) {
                objectCounts.push({ objectApiName: fieldHeatObject.objectApiName, status: 'failed', failureReason: narrowing.refusal });
                continue;
            }

            try {
                objectCounts.push(await this.countObjectFields(orgSource, fieldHeatObject, narrowing, isCancellationRequested));
            } catch (countError) {
                objectCounts.push({ objectApiName: fieldHeatObject.objectApiName, status: 'failed', failureReason: this.describeFailure(countError) });
            }

        }

        return { objectCounts: objectCounts, isCancelled: isCancellationRequested() };

    }

    /*
        The aggregate SELECTs of one part of the fields, one per part of the Ids:
        SELECT COUNT(Id) recordCount, COUNT(<field>) f0, … FROM <object> WHERE <field> IN (<Ids>).
        The fields are split so that the longest query, encoded, stays within what an org takes
        in one GET, as the Adapter's load fits its own.
    */
    static planFieldChunks(objectApiName: string, fieldApiNames: readonly string[], narrowing: IFieldHeatNarrowing): string[][] {

        // encodeURIComponent ENCODES CHARACTER BY CHARACTER, SO A QUERY'S ENCODED LENGTH IS ITS FIELDLESS QUERY'S PLUS EACH COLUMN'S
        const longestIdChunk = this.chunkIds(narrowing.recordIds)[0] ?? [];
        const fieldlessEncodedLength = encodeURIComponent(this.buildCountQuery(objectApiName, [], narrowing.narrowingFieldApiName, longestIdChunk)).length;
        const columnEncodedLength = (fieldApiName: string, fieldIndex: number) => encodeURIComponent(`, COUNT(${fieldApiName}) f${fieldIndex}`).length;
        const fieldChunks: string[][] = [];
        let lastChunkEncodedLength = 0;

        fieldApiNames.forEach(fieldApiName => {
            const lastChunk = fieldChunks[fieldChunks.length - 1];
            const grownEncodedLength = lastChunk ? lastChunkEncodedLength + columnEncodedLength(fieldApiName, lastChunk.length) : 0;
            if ( lastChunk && grownEncodedLength <= RECIPE_COCKPIT_UPDATER_QUERY_ENCODED_MAX_LENGTH ) {
                lastChunk.push(fieldApiName);
                lastChunkEncodedLength = grownEncodedLength;
                return;
            }
            fieldChunks.push([fieldApiName]);
            lastChunkEncodedLength = fieldlessEncodedLength + columnEncodedLength(fieldApiName, 0);
        });

        return fieldChunks;

    }

    static buildCountQuery(objectApiName: string, fieldApiNames: readonly string[], narrowingFieldApiName: string, recordIds: readonly string[]): string {

        const countColumns = [`COUNT(Id) ${RECORD_COUNT_ALIAS}`, ...fieldApiNames.map((fieldApiName, fieldIndex) => `COUNT(${fieldApiName}) f${fieldIndex}`)];
        return `SELECT ${countColumns.join(', ')} FROM ${objectApiName} WHERE ${narrowingFieldApiName} IN (${recordIds.map(recordId => `'${recordId}'`).join(', ')})`;

    }

    /*
        The root is narrowed by its own sampled Ids; any other object by its lookup to the object
        above it in the count's plan, through the Ids the count read there.
    */
    private static findNarrowing(treeObjects: readonly IBranchHeatTreeObject[], rootObjectApiName: string,
                                 readRecordsByObjectApiName: ReadonlyMap<string, IBranchHeatReadRecords>, objectApiName: string): IFieldHeatNarrowing | { refusal: string } {

        const countPlan = RecipeCockpitTreeUpdaterQuery.planLoad(RecipeCockpitBranchHeatQuery.listTreeObjects(treeObjects), rootObjectApiName);
        const countStep = countPlan?.find(candidateStep => candidateStep.objectApiName === objectApiName);

        if ( !countStep ) {
            return { refusal: `${objectApiName} is not under ${rootObjectApiName}, so the record count read none of its records.` };
        }

        const parentObjectApiName = countStep.narrowingLookup?.parentObjectApiName ?? objectApiName;
        const narrowingFieldApiName = countStep.narrowingLookup?.fieldApiName ?? 'Id';
        const parentRecords = readRecordsByObjectApiName.get(parentObjectApiName);

        if ( !parentRecords ) {
            return { refusal: `${parentObjectApiName}${countStep.narrowingLookup ? ', above it,' : ''} was not counted, so its records are not known.` };
        }

        if ( !SalesforceApiName.isApiName(objectApiName) || !SalesforceApiName.isApiName(narrowingFieldApiName) ) {
            return { refusal: `${objectApiName}.${narrowingFieldApiName} is not an api name.` };
        }

        if ( parentRecords.recordIds.some(recordId => !SALESFORCE_RECORD_ID_PATTERN.test(recordId)) ) {
            return { refusal: `One of the ${parentObjectApiName} record Ids the org answered with is not a record Id.` };
        }

        // THE ROOT'S OWN Ids ARE ALL ITS SAMPLED RECORDS; BELOW, A PART ABOVE IS A PART HERE
        return {
            narrowingFieldApiName: narrowingFieldApiName,
            recordIds: [...new Set(parentRecords.recordIds)],
            isUnderPartialSet: countStep.narrowingLookup ? parentRecords.isPartialSet : false
        };

    }

    private static async countObjectFields(orgSource: { query(soql: string): Promise<unknown> }, fieldHeatObject: IBranchFieldHeatObject,
                                           narrowing: IFieldHeatNarrowing, isCancellationRequested: () => boolean): Promise<BranchFieldObjectCount> {

        const objectApiName = fieldHeatObject.objectApiName;
        const idChunks = this.chunkIds(narrowing.recordIds);
        const fieldCountByApiName = new Map<string, BranchFieldCount>();
        const countableFieldApiNames: string[] = [];

        fieldHeatObject.fields.forEach((field, fieldIndex) => {
            const uncountableReason = RECIPE_COCKPIT_BRANCH_FIELD_HEAT_UNCOUNTABLE_TYPES.get(field.fieldType);
            if ( fieldIndex >= RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELD_CAP ) {
                fieldCountByApiName.set(field.fieldApiName, { fieldApiName: field.fieldApiName, status: 'notCounted', reason: `A count reads the first ${RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELD_CAP} fields of an object.` });
            } else if ( uncountableReason !== undefined ) {
                fieldCountByApiName.set(field.fieldApiName, { fieldApiName: field.fieldApiName, status: 'notCounted', reason: uncountableReason });
            } else if ( !SalesforceApiName.isApiName(field.fieldApiName) ) {
                fieldCountByApiName.set(field.fieldApiName, { fieldApiName: field.fieldApiName, status: 'notCounted', reason: 'It is not a field api name.' });
            } else if ( !countableFieldApiNames.includes(field.fieldApiName) ) {
                countableFieldApiNames.push(field.fieldApiName);
            }
        });

        let recordCount = 0;
        for ( const idChunk of idChunks ) {
            if ( isCancellationRequested() ) {
                break;
            }
            recordCount += ( await this.readCounts(orgSource, this.buildCountQuery(objectApiName, [], narrowing.narrowingFieldApiName, idChunk), 0) ).recordCount;
        }

        // NO RECORDS: NOTHING ABOUT A FIELD IS KNOWN, SO NO FIELD IS ASKED ABOUT
        if ( recordCount > 0 ) {
            for ( const fieldChunk of this.planFieldChunks(objectApiName, countableFieldApiNames, narrowing) ) {
                if ( isCancellationRequested() ) {
                    break;
                }
                await this.countFieldChunk(orgSource, objectApiName, fieldChunk, narrowing.narrowingFieldApiName, idChunks, fieldCountByApiName, isCancellationRequested);
            }
        }

        return {
            objectApiName: objectApiName,
            status: 'counted',
            recordCount: recordCount,
            isUnderPartialSet: narrowing.isUnderPartialSet,
            fieldCounts: fieldHeatObject.fields
                .map(field => fieldCountByApiName.get(field.fieldApiName))
                .filter((fieldCount): fieldCount is BranchFieldCount => fieldCount !== undefined)
                .filter((fieldCount, fieldIndex, fieldCounts) => fieldCounts.indexOf(fieldCount) === fieldIndex)
        };

    }

    /*
        One part of the fields over every part of the Ids. When the org refuses a field in it, the
        refused fields are found by halving the part on the first part of the Ids only (a field's
        refusal does not depend on which records are asked about), and the rest are counted again
        together: one hidden field costs a few probes, not a query per field per part of the Ids.
    */
    private static async countFieldChunk(orgSource: { query(soql: string): Promise<unknown> }, objectApiName: string, fieldChunk: readonly string[],
                                         narrowingFieldApiName: string, idChunks: readonly string[][],
                                         fieldCountByApiName: Map<string, BranchFieldCount>, isCancellationRequested: () => boolean): Promise<void> {

        let countedFieldApiNames: readonly string[] = fieldChunk;
        let filledCounts: number[] | undefined;

        try {
            filledCounts = await this.sumFilledCounts(orgSource, objectApiName, countedFieldApiNames, narrowingFieldApiName, idChunks, isCancellationRequested);
        } catch (chunkRefusal) {
            if ( !this.isFieldRefusal(chunkRefusal) ) {
                throw chunkRefusal;
            }
            countedFieldApiNames = await this.findReadableFields(orgSource, objectApiName, fieldChunk, chunkRefusal, narrowingFieldApiName, idChunks[0] ?? [],
                fieldCountByApiName, isCancellationRequested);
            // A SECOND REFUSAL OF FIELDS EACH READ ALONE IS NOT A FIELD'S: IT FAILS THE OBJECT
            filledCounts = countedFieldApiNames.length > 0
                ? await this.sumFilledCounts(orgSource, objectApiName, countedFieldApiNames, narrowingFieldApiName, idChunks, isCancellationRequested)
                : [];
        }

        if ( !filledCounts ) {
            return;
        }

        countedFieldApiNames.forEach((fieldApiName, fieldIndex) => {
            fieldCountByApiName.set(fieldApiName, { fieldApiName: fieldApiName, status: 'counted', filledCount: filledCounts?.[fieldIndex] ?? 0 });
        });

    }

    // EACH FIELD'S FILLED COUNT SUMMED OVER EVERY PART OF THE Ids, OR undefined WHEN A CANCEL CAME FIRST
    private static async sumFilledCounts(orgSource: { query(soql: string): Promise<unknown> }, objectApiName: string, fieldApiNames: readonly string[],
                                         narrowingFieldApiName: string, idChunks: readonly string[][], isCancellationRequested: () => boolean): Promise<number[] | undefined> {

        const filledCounts = fieldApiNames.map(() => 0);
        for ( const idChunk of idChunks ) {
            if ( isCancellationRequested() ) {
                return undefined;
            }
            ( await this.readCounts(orgSource, this.buildCountQuery(objectApiName, fieldApiNames, narrowingFieldApiName, idChunk), fieldApiNames.length) )
                .filledCounts.forEach((filledCount, fieldIndex) => { filledCounts[fieldIndex] += filledCount; });
        }
        return filledCounts;

    }

    // THE FIELDS OF A REFUSED PART THE ORG READS, FOUND BY HALVES; A FIELD REFUSED ALONE IS "not readable" WITH THE ORG'S REASON
    private static async findReadableFields(orgSource: { query(soql: string): Promise<unknown> }, objectApiName: string, refusedFieldApiNames: readonly string[],
                                            refusal: unknown, narrowingFieldApiName: string, probeIdChunk: readonly string[],
                                            fieldCountByApiName: Map<string, BranchFieldCount>, isCancellationRequested: () => boolean): Promise<string[]> {

        if ( refusedFieldApiNames.length === 1 ) {
            fieldCountByApiName.set(refusedFieldApiNames[0], { fieldApiName: refusedFieldApiNames[0], status: 'notReadable', reason: this.describeFailure(refusal) });
            return [];
        }

        const middleIndex = Math.ceil(refusedFieldApiNames.length / 2);
        const readableFieldApiNames: string[] = [];

        for ( const half of [refusedFieldApiNames.slice(0, middleIndex), refusedFieldApiNames.slice(middleIndex)] ) {
            if ( isCancellationRequested() ) {
                return readableFieldApiNames;
            }
            try {
                await this.readCounts(orgSource, this.buildCountQuery(objectApiName, half, narrowingFieldApiName, probeIdChunk), half.length);
                readableFieldApiNames.push(...half);
            } catch (halfRefusal) {
                if ( !this.isFieldRefusal(halfRefusal) ) {
                    throw halfRefusal;
                }
                readableFieldApiNames.push(...await this.findReadableFields(orgSource, objectApiName, half, halfRefusal, narrowingFieldApiName, probeIdChunk,
                    fieldCountByApiName, isCancellationRequested));
            }
        }

        return readableFieldApiNames;

    }

    // ONLY AN ERROR THAT NAMES THE QUERY'S FIELDS IS A FIELD'S; A SESSION, LIMIT OR NETWORK ERROR FAILS THE OBJECT RATHER THAN MARKING EVERY FIELD "not readable"
    private static isFieldRefusal(thrown: unknown): boolean {

        const errorRecord = typeof thrown === 'object' && thrown !== null ? thrown as { errorCode?: unknown; name?: unknown } : undefined;
        return [errorRecord?.errorCode, errorRecord?.name].some(errorCode => typeof errorCode === 'string' && FIELD_REFUSAL_ERROR_CODES.has(errorCode));

    }

    // AN AGGREGATE ANSWER IS ONE ROW; EVERY COUNT IN IT MUST BE A WHOLE NUMBER, OR THE QUERY IS TAKEN AS REFUSED
    private static async readCounts(orgSource: { query(soql: string): Promise<unknown> }, countQuery: string, fieldCount: number): Promise<{ recordCount: number; filledCounts: number[] }> {

        const answer = await orgSource.query(countQuery);
        const firstRow = RecipeCockpitUntrustedValue.isPlainRecord(answer) && Array.isArray(answer.records) ? answer.records[0] : undefined;
        const readCount = (alias: string): number => {
            const count = RecipeCockpitUntrustedValue.isPlainRecord(firstRow) ? firstRow[alias] : undefined;
            if ( typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 ) {
                throw new Error('The org answered without a count.');
            }
            return count;
        };

        return {
            recordCount: readCount(RECORD_COUNT_ALIAS),
            filledCounts: Array.from({ length: fieldCount }, (_unused, fieldIndex) => readCount(`f${fieldIndex}`))
        };

    }

    private static chunkIds(recordIds: readonly string[]): string[][] {

        const idChunks: string[][] = [];
        for ( let chunkStart = 0; chunkStart < recordIds.length; chunkStart += RECIPE_COCKPIT_UPDATER_PARENT_ID_CHUNK_SIZE ) {
            idChunks.push(recordIds.slice(chunkStart, chunkStart + RECIPE_COCKPIT_UPDATER_PARENT_ID_CHUNK_SIZE));
        }
        return idChunks;

    }

    private static describeFailure(thrown: unknown): string {
        return RecipeCockpitUntrustedValue.describeThrown(thrown).slice(0, FIELD_HEAT_FAILURE_REASON_MAX_LENGTH);
    }

}
