import type { IBranchRootValueField } from './RecipeCockpitBranchAffinity';
import { IRecipeCockpitQueryPageSource, RecipeCockpitQuery } from './RecipeCockpitQuery';
import {
    IRecipeCockpitUpdaterLoadStep,
    IRecipeCockpitUpdaterTreeObject,
    RecipeCockpitTreeUpdaterQuery
} from './RecipeCockpitTreeUpdaterQuery';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';

/*
    The Branches tab's record counts (#766): how many records each object of a tree holds UNDER a
    sample of the root object's records, in the org the reader chose. Imports no vscode.

    The tree is read level by level, as the Treecipe Adapter's load is: the root's Ids first, then
    each object narrowed by its lookup to the Ids read a level above. An object with objects below
    it has its Ids read, since they narrow the next level; an object with none is read as one
    count per record above it (GROUP BY its lookup). Every query is a SELECT built here from the
    rendered tree's api names, and the reader's WHERE is held to the Adapter's checks.

    Each sampled root record has a position, and every record read below it is under exactly one
    (#767): an object's rootPositions are the sampled root records it holds data under. The root
    query also reads the root's record type and picklists, which RecipeCockpitBranchAffinity
    tests against those positions.
*/

// HOW MANY ROOT RECORDS A COUNT STARTS FROM: THE NEWEST, OR THE FIRST THE READER'S WHERE MATCHES
export const RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE = 200;

// HOW MANY Ids OF ONE OBJECT NARROW THE LEVEL BELOW IT; PAST IT THE OBJECT'S OWN COUNT IS STILL WHOLE, AND THE OBJECTS BELOW ARE COUNTED UNDER A PART
export const RECIPE_COCKPIT_BRANCH_HEAT_PARENT_ID_CAP = 2000;

// AN ORG'S ERROR TEXT IS SHOWN ON THE ROW, SO IT IS HELD TO A LENGTH
const BRANCH_HEAT_FAILURE_REASON_MAX_LENGTH = 300;

// THE COUNT ADDS ITS OWN ORDER AND LIMIT TO THE ROOT QUERY, SO THE READER'S WHERE MAY NOT BRING ONE
const ROOT_WHERE_REFUSED_CLAUSE_PATTERN = /\b(order\s+by|group\s+by|limit|offset)\b/i;

const QUOTED_VALUE_PATTERN = /'(?:[^'\\]|\\.)*'/g;

const ID_SELECT_PREFIX = 'SELECT Id FROM ';

// HOW MANY OF THE ROOT'S PICKLISTS ONE COUNT READS, AND HOW LONG A VALUE IT KEEPS: THE ROOT QUERY AND THE COUNT'S ANSWER STAY SMALL
export const RECIPE_COCKPIT_BRANCH_HEAT_ROOT_PICKLIST_CAP = 20;
const ROOT_VALUE_MAX_LENGTH = 255;

// WHAT OF THE ROOT OBJECT A COUNT READS BESIDE ITS Id (#767): ITS RECORD TYPE, AND ITS SINGLE-SELECT PICKLISTS IN THE TREE
export interface IBranchHeatRootValueRequest {
    hasRecordType: boolean;
    picklistFieldApiNames: readonly string[];
}

export const NO_BRANCH_HEAT_ROOT_VALUES: IBranchHeatRootValueRequest = Object.freeze({ hasRecordType: false, picklistFieldApiNames: Object.freeze([] as string[]) });

export interface IBranchHeatTreeObject {
    objectApiName: string;
    parentLookups: readonly { fieldApiName: string; parentObjectApiName: string }[];
    iterationNickname?: string;
}

export type BranchHeatObjectCount =
    // isUnderPartialSet: AN OBJECT ABOVE IT HOLDS MORE RECORDS THAN ITS Ids WERE READ FOR, SO THIS COUNT IS A FLOOR
    // rootPositions: THE SAMPLED ROOT RECORDS IT HOLDS DATA UNDER, ASCENDING; isRootSetPartial: MORE MAY, SINCE NOT ALL ITS RECORDS WERE PLACED
    // isUnderRootSample (#789): COUNTED BY THE WALK ALONE WHILE THE OTHERS ARE WHOLE, UNDER A SAMPLE OF THE ROOT'S RECORDS, SO ALSO A FLOOR
    | { objectApiName: string; status: 'counted'; recordCount: number; isUnderPartialSet: boolean; rootPositions: number[]; isRootSetPartial: boolean; isUnderRootSample?: boolean }
    | { objectApiName: string; status: 'failed'; failureReason: string }
    | { objectApiName: string; status: 'notUnderRoot' };

export interface IBranchHeatCounts {
    rootObjectApiName: string;
    whereClause: string;
    // THE ROOT HOLDS MORE RECORDS THAN THE SAMPLE READ
    isRootSampled: boolean;
    // HOW MANY ROOT RECORDS THE COUNT IS UNDER: THE POSITIONS ARE 0 … sampledRootCount - 1
    sampledRootCount: number;
    rootValueFields: IBranchRootValueField[];
    // SET ONLY WHEN THE ORG REFUSED THE ROOT'S RECORD TYPE OR PICKLISTS (A FIELD IT LACKS OR HIDES): THE ROOT WAS THEN READ WITHOUT THEM, AND NO VALUE IS NAMED
    rootValuesFailureReason?: string;
    // ONE PER OBJECT OF THE TREE, IN INSERT ORDER
    objectCounts: BranchHeatObjectCount[];
    isCancelled: boolean;
    // SET BY RecipeCockpitBranchLinkedCountQuery (#789): EACH COUNT IS EVERY RECORD LINKED UP TO THE ROOT, AND THE SAMPLE ONLY SAYS WHICH ROOT RECORDS HOLD DATA
    isEveryLinkedRecordCounted?: boolean;
    /*
        The Ids each object was read as: the root's sample, and every object with objects below it
        (#769: a field count reads the same records through them). HOST ONLY, never posted.
    */
    readRecordsByObjectApiName: Map<string, IBranchHeatReadRecords>;
}

// THE RECORDS OF ONE OBJECT A COUNT READ; isPartialSet: NOT EVERY RECORD UNDER THE SAMPLE IS AMONG THEM (THE Id CAP, ON IT OR ABOVE)
export interface IBranchHeatReadRecords {
    recordIds: string[];
    isPartialSet: boolean;
}

export interface IBranchHeatOrgSource extends IRecipeCockpitQueryPageSource {
    // ONE "SELECT <lookup>, COUNT(Id) recordCount … GROUP BY <lookup>" QUERY'S ANSWER: A COUNT PER RECORD ABOVE
    countRecordsByField(groupedCountQuery: string): Promise<{ fieldValue: string; recordCount: number }[]>;
}

interface IBranchHeatObjectRead {
    recordCount: number;
    rootPositionByRecordId: Map<string, number>;
    rootPositions: Set<number>;
    isIdCapReached: boolean;
}

interface IBranchHeatCountedObject {
    // EACH RECORD READ, AND THE SAMPLED ROOT RECORD IT IS UNDER
    rootPositionByRecordId: Map<string, number>;
    isPartialSet: boolean;
}

export class RecipeCockpitBranchHeatQuery {

    // EACH OBJECT OF THE CARD ONCE, WITH ITS LOOKUPS TO PARENTS IN THE TREE AND NOTHING TO SELECT BUT ITS Id
    static listTreeObjects(treeObjects: readonly IBranchHeatTreeObject[]): IRecipeCockpitUpdaterTreeObject[] {

        const noFieldsByObjectApiName = new Map(treeObjects.map(treeObject => [treeObject.objectApiName, [] as string[]]));

        return RecipeCockpitTreeUpdaterQuery.listTreeObjects(treeObjects, noFieldsByObjectApiName)
            .map(treeObject => ({ ...treeObject, lookupFieldApiNames: [] }));

    }

    /*
        The lookups a count follows to reach an object (#798): its own lookups to a parent counted
        under the same root, never a self-lookup. The walk narrows by one of them, and a linked
        count's paths up to the root each start with one, so a read refused on any of them is a
        read refused on the object.
    */
    static listFollowedLookups(treeObjects: readonly IBranchHeatTreeObject[], rootObjectApiName: string, objectApiName: string): { fieldApiName: string; parentObjectApiName: string }[] {

        const heatTreeObjects = this.listTreeObjects(treeObjects);
        const countedObjectApiNames = new Set(( RecipeCockpitTreeUpdaterQuery.planLoad(heatTreeObjects, rootObjectApiName) ?? [] ).map(countStep => countStep.objectApiName));
        const heatTreeObject = heatTreeObjects.find(treeObject => treeObject.objectApiName === objectApiName);

        return ( heatTreeObject?.treeLookups ?? [] )
            .filter(treeLookup => treeLookup.parentObjectApiName !== objectApiName && countedObjectApiNames.has(treeLookup.parentObjectApiName))
            .map(treeLookup => ({ fieldApiName: treeLookup.fieldApiName, parentObjectApiName: treeLookup.parentObjectApiName }));

    }

    /*
        What is read with the root's sample (#767): its record type, when the tree lists two or
        more, and its single-select picklists in the tree. A multi-select holds several values
        in one field, so no one value of it goes with a record.
    */
    static listRootValueRequest(rootObject: { recordTypes?: readonly unknown[]; fields: readonly { fieldApiName: string; fieldType: string }[] } | undefined): IBranchHeatRootValueRequest {

        if ( !rootObject ) {
            return NO_BRANCH_HEAT_ROOT_VALUES;
        }

        return {
            hasRecordType: ( rootObject.recordTypes?.length ?? 0 ) >= 2,
            picklistFieldApiNames: rootObject.fields.filter(field => field.fieldType === 'Picklist').map(field => field.fieldApiName)
        };

    }

    /*
        SELECT Id[, RecordType.DeveloperName][, <picklists>] FROM <Root> [WHERE …] ORDER BY
        CreatedDate DESC LIMIT <sample + 1>: one more than the sample, so a root holding more is
        known to be sampled. The WHERE passes the Adapter's checks (one SELECT, no FOR UPDATE), and
        may not bring an ORDER BY, GROUP BY, LIMIT or OFFSET.
    */
    static buildRootQuery(treeObjects: readonly IBranchHeatTreeObject[],
                          rootObjectApiName: string,
                          whereClause: string,
                          rootValueRequest: IBranchHeatRootValueRequest = NO_BRANCH_HEAT_ROOT_VALUES): { query: string } | { refusal: string } {

        const rootObject = this.listTreeObjects(treeObjects).find(treeObject => treeObject.objectApiName === rootObjectApiName);

        if ( !rootObject ) {
            return { refusal: `${rootObjectApiName} is not an object of this tree.` };
        }

        if ( ROOT_WHERE_REFUSED_CLAUSE_PATTERN.test(whereClause.replace(QUOTED_VALUE_PATTERN, "''")) ) {
            return { refusal: `The WHERE for ${rootObjectApiName} holds ORDER BY, GROUP BY, LIMIT or OFFSET. The count adds its own order and limit, so leave them out.` };
        }

        const picklistFieldApiNames = rootValueRequest.picklistFieldApiNames.slice(0, RECIPE_COCKPIT_BRANCH_HEAT_ROOT_PICKLIST_CAP);
        const queryBuild = RecipeCockpitTreeUpdaterQuery.buildObjectQuery({ ...rootObject, fieldApiNames: picklistFieldApiNames },
            { objectApiName: rootObjectApiName, fieldApiNames: picklistFieldApiNames, whereClause: whereClause });

        if ( 'refusal' in queryBuild ) {
            return queryBuild;
        }

        // THE RECORD TYPE IS READ THROUGH ITS RELATIONSHIP, WHICH IS NO FIELD API NAME: IT IS ADDED TO THE CHECKED QUERY, AFTER THE Id IT ALWAYS STARTS WITH
        const rootSelectQuery = rootValueRequest.hasRecordType
            ? queryBuild.objectQuery.query.replace(/^SELECT Id\b/, 'SELECT Id, RecordType.DeveloperName')
            : queryBuild.objectQuery.query;

        return { query: `${rootSelectQuery} ORDER BY CreatedDate DESC LIMIT ${RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE + 1}` };

    }

    /*
        The counts of one tree. A query the org refuses is THAT object's failure, with the org's
        reason, and the objects below it say which object above was not counted; the rest still
        fill. Cancelled between queries, the answer says so and holds what was read by then.
    */
    static async countTreeRecords(orgSource: IBranchHeatOrgSource,
                                    treeObjects: readonly IBranchHeatTreeObject[],
                                    rootObjectApiName: string,
                                    whereClause: string,
                                    isCancellationRequested: () => boolean = () => false,
                                    rootValueRequest: IBranchHeatRootValueRequest = NO_BRANCH_HEAT_ROOT_VALUES): Promise<IBranchHeatCounts | { refusal: string }> {

        const rootQueryBuild = this.buildRootQuery(treeObjects, rootObjectApiName, whereClause, rootValueRequest);
        const heatTreeObjects = this.listTreeObjects(treeObjects);
        const countPlan = RecipeCockpitTreeUpdaterQuery.planLoad(heatTreeObjects, rootObjectApiName);

        if ( 'refusal' in rootQueryBuild || !countPlan ) {
            return 'refusal' in rootQueryBuild ? rootQueryBuild : { refusal: `${rootObjectApiName} is not an object of this tree.` };
        }

        const countByObjectApiName = new Map<string, BranchHeatObjectCount>();
        const countedByObjectApiName = new Map<string, IBranchHeatCountedObject>();
        let isRootSampled = false;
        let isCancelled = false;
        let sampledRootCount = 0;
        let rootValueFields: IBranchRootValueField[] = [];
        let rootValuesFailureReason: string | undefined;
        const bareRootQueryBuild = this.buildRootQuery(treeObjects, rootObjectApiName, whereClause);

        for ( const countStep of countPlan ) {

            if ( isCancellationRequested() ) {
                isCancelled = true;
                break;
            }

            const objectApiName = countStep.objectApiName;

            try {

                if ( !countStep.narrowingLookup ) {
                    /*
                        The record type and picklists are the recipe's, and an org can lack one or
                        hide it. A count is worth more than the values, so a root query the org
                        refuses is sent again as Ids alone: one more request, only then.
                    */
                    let rootRead: Awaited<ReturnType<typeof RecipeCockpitQuery.fetchQueryRecords>>;
                    let readRootValueRequest = rootValueRequest;
                    try {
                        rootRead = await RecipeCockpitQuery.fetchQueryRecords(orgSource, rootQueryBuild.query, RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE + 1, isCancellationRequested);
                    } catch (rootValuesError) {
                        if ( 'refusal' in bareRootQueryBuild || bareRootQueryBuild.query === rootQueryBuild.query ) {
                            throw rootValuesError;
                        }
                        rootRead = await RecipeCockpitQuery.fetchQueryRecords(orgSource, bareRootQueryBuild.query, RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE + 1, isCancellationRequested);
                        rootValuesFailureReason = RecipeCockpitUntrustedValue.describeThrown(rootValuesError).slice(0, BRANCH_HEAT_FAILURE_REASON_MAX_LENGTH);
                        readRootValueRequest = NO_BRANCH_HEAT_ROOT_VALUES;
                    }
                    const rootRecords = rootRead.records.filter(rootRecord => typeof rootRecord.Id === 'string');
                    isRootSampled = rootRecords.length > RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE;
                    const sampledRootRecords = rootRecords.slice(0, RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE);
                    sampledRootCount = sampledRootRecords.length;
                    rootValueFields = this.readRootValueFields(sampledRootRecords, readRootValueRequest);
                    countedByObjectApiName.set(objectApiName, {
                        rootPositionByRecordId: new Map(sampledRootRecords.map((rootRecord, rootPosition) => [rootRecord.Id as string, rootPosition])),
                        isPartialSet: false
                    });
                    countByObjectApiName.set(objectApiName, {
                        objectApiName: objectApiName, status: 'counted', recordCount: sampledRootCount, isUnderPartialSet: false,
                        rootPositions: sampledRootRecords.map((_rootRecord, rootPosition) => rootPosition), isRootSetPartial: false
                    });
                    continue;
                }

                const parentObjectApiName = countStep.narrowingLookup.parentObjectApiName;
                const countedParent = countedByObjectApiName.get(parentObjectApiName);

                if ( !countedParent ) {
                    countByObjectApiName.set(objectApiName, { objectApiName: objectApiName, status: 'failed', failureReason: `${parentObjectApiName}, above it, was not counted.` });
                    continue;
                }

                const hasObjectsBelow = countPlan.some(candidateStep => candidateStep.narrowingLookup?.parentObjectApiName === objectApiName);
                const countedObject = await this.countUnderParent(orgSource, heatTreeObjects, countStep, countedParent.rootPositionByRecordId, hasObjectsBelow, isCancellationRequested);

                if ( 'refusal' in countedObject ) {
                    countByObjectApiName.set(objectApiName, { objectApiName: objectApiName, status: 'failed', failureReason: countedObject.refusal });
                    continue;
                }

                countedByObjectApiName.set(objectApiName, { rootPositionByRecordId: countedObject.rootPositionByRecordId, isPartialSet: countedParent.isPartialSet || countedObject.isIdCapReached });
                countByObjectApiName.set(objectApiName, {
                    objectApiName: objectApiName, status: 'counted', recordCount: countedObject.recordCount, isUnderPartialSet: countedParent.isPartialSet,
                    rootPositions: [...countedObject.rootPositions].sort((rootPosition, otherRootPosition) => rootPosition - otherRootPosition),
                    isRootSetPartial: countedParent.isPartialSet || countedObject.isIdCapReached
                });

            } catch (queryError) {
                countByObjectApiName.set(objectApiName, {
                    objectApiName: objectApiName,
                    status: 'failed',
                    failureReason: RecipeCockpitUntrustedValue.describeThrown(queryError).slice(0, BRANCH_HEAT_FAILURE_REASON_MAX_LENGTH)
                });
            }

        }

        // A CANCEL INSIDE AN OBJECT'S QUERIES STOPS THEM SHORT: ASKED AGAIN HERE, SO A SHORT COUNT OF THE LAST OBJECT IS NEVER KEPT AS A WHOLE ONE
        isCancelled = isCancelled || isCancellationRequested();

        const plannedObjectApiNames = new Set(countPlan.map(countStep => countStep.objectApiName));

        return {
            rootObjectApiName: rootObjectApiName,
            whereClause: whereClause,
            isRootSampled: isRootSampled,
            sampledRootCount: sampledRootCount,
            rootValueFields: rootValueFields,
            ...( rootValuesFailureReason !== undefined ? { rootValuesFailureReason: rootValuesFailureReason } : {} ),
            objectCounts: heatTreeObjects
                .map((treeObject): BranchHeatObjectCount | undefined => plannedObjectApiNames.has(treeObject.objectApiName)
                    ? countByObjectApiName.get(treeObject.objectApiName)
                    : { objectApiName: treeObject.objectApiName, status: 'notUnderRoot' })
                .filter((objectCount): objectCount is BranchHeatObjectCount => objectCount !== undefined),
            isCancelled: isCancelled,
            readRecordsByObjectApiName: new Map([...countedByObjectApiName]
                // AN OBJECT WITH NOTHING BELOW IT IS COUNTED, NOT READ: IT HAS NO Ids
                .filter(([objectApiName]) => objectApiName === rootObjectApiName || countPlan.some(countStep => countStep.narrowingLookup?.parentObjectApiName === objectApiName))
                .map(([objectApiName, countedObject]) => [objectApiName,
                { recordIds: [...countedObject.rootPositionByRecordId.keys()], isPartialSet: countedObject.isPartialSet }]))
        };

    }

    /*
        One object below the root: its records whose lookup names an Id read a level above, the Ids
        in parts that fit a request. With objects below it, its Ids are read with the lookup that
        places each under a root record, up to the cap, and the org's totalSize is its count. Past
        the cap, and with nothing below it, each part is one grouped count: a count per record
        above, which says how many records and under which root records.
    */
    private static async countUnderParent(orgSource: IBranchHeatOrgSource,
                                            heatTreeObjects: readonly IRecipeCockpitUpdaterTreeObject[],
                                            countStep: IRecipeCockpitUpdaterLoadStep,
                                            parentRootPositionByRecordId: ReadonlyMap<string, number>,
                                            hasObjectsBelow: boolean,
                                            isCancellationRequested: () => boolean): Promise<IBranchHeatObjectRead | { refusal: string }> {

        const treeObject = heatTreeObjects.find(candidateObject => candidateObject.objectApiName === countStep.objectApiName) as IRecipeCockpitUpdaterTreeObject;
        const lookupFieldApiName = countStep.narrowingLookup?.fieldApiName ?? '';
        const queriesBuild = RecipeCockpitTreeUpdaterQuery.buildNarrowedQueries(treeObject,
            { objectApiName: countStep.objectApiName, fieldApiNames: [], whereClause: '', narrowingLookup: countStep.narrowingLookup }, [...parentRootPositionByRecordId.keys()]);

        if ( 'refusal' in queriesBuild ) {
            return queriesBuild;
        }

        const rootPositionByRecordId = new Map<string, number>();
        const rootPositions = new Set<number>();
        let recordCount = 0;

        for ( const idQuery of queriesBuild.queries ) {

            if ( isCancellationRequested() ) {
                break;
            }

            // BOTH QUERIES BELOW ARE THIS ONE WITH ANOTHER SELECT: IT SELECTS THE Id ALONE, SINCE listTreeObjects GIVES THE OBJECT NO OTHER COLUMN
            if ( !idQuery.startsWith(ID_SELECT_PREFIX) ) {
                return { refusal: `${countStep.objectApiName}'s query could not be read as a count.` };
            }

            const fromText = idQuery.slice(ID_SELECT_PREFIX.length);
            const idsWanted = hasObjectsBelow ? RECIPE_COCKPIT_BRANCH_HEAT_PARENT_ID_CAP - rootPositionByRecordId.size : 0;

            if ( idsWanted <= 0 ) {
                const parentCounts = await orgSource.countRecordsByField(`SELECT ${lookupFieldApiName}, COUNT(Id) recordCount FROM ${fromText} GROUP BY ${lookupFieldApiName}`);
                parentCounts.forEach(parentCount => {
                    recordCount += parentCount.recordCount;
                    const rootPosition = parentRootPositionByRecordId.get(parentCount.fieldValue);
                    if ( rootPosition !== undefined && parentCount.recordCount > 0 ) {
                        rootPositions.add(rootPosition);
                    }
                });
                continue;
            }

            const idRead = await RecipeCockpitQuery.fetchQueryRecords(orgSource, `SELECT Id, ${lookupFieldApiName} FROM ${fromText}`, idsWanted, isCancellationRequested);
            recordCount += idRead.totalSize;
            idRead.records.forEach(record => {
                const parentRecordId = record[lookupFieldApiName];
                const rootPosition = typeof parentRecordId === 'string' ? parentRootPositionByRecordId.get(parentRecordId) : undefined;
                if ( typeof record.Id === 'string' && rootPosition !== undefined ) {
                    rootPositionByRecordId.set(record.Id, rootPosition);
                    rootPositions.add(rootPosition);
                }
            });

        }

        // MORE RECORDS THAN Ids READ: THE OBJECTS BELOW ARE NARROWED BY A PART OF THIS ONE
        return { recordCount: recordCount, rootPositionByRecordId: rootPositionByRecordId, rootPositions: rootPositions, isIdCapReached: hasObjectsBelow && recordCount > rootPositionByRecordId.size };

    }

    /*
        The record type and picklist values the sampled root records hold, each with the positions
        of the records that hold it. A record with no value for a field is under none of its
        values. Values in "<" order, so the answer does not depend on the order the org returned.
    */
    private static readRootValueFields(sampledRootRecords: readonly Record<string, unknown>[], rootValueRequest: IBranchHeatRootValueRequest): IBranchRootValueField[] {

        const readRecordType = (rootRecord: Record<string, unknown>) => RecipeCockpitUntrustedValue.isPlainRecord(rootRecord.RecordType) ? rootRecord.RecordType.DeveloperName : undefined;

        const valueReads: { kind: IBranchRootValueField['kind']; fieldApiName: string; readValue: (rootRecord: Record<string, unknown>) => unknown }[] = [
            ...( rootValueRequest.hasRecordType ? [{ kind: 'recordType' as const, fieldApiName: '', readValue: readRecordType }] : [] ),
            ...rootValueRequest.picklistFieldApiNames.slice(0, RECIPE_COCKPIT_BRANCH_HEAT_ROOT_PICKLIST_CAP)
                .map(fieldApiName => ({ kind: 'picklist' as const, fieldApiName: fieldApiName, readValue: (rootRecord: Record<string, unknown>) => rootRecord[fieldApiName] }))
        ];

        return valueReads.map(valueRead => {

            const rootPositionsByValue = new Map<string, number[]>();

            sampledRootRecords.forEach((rootRecord, rootPosition) => {
                const value = valueRead.readValue(rootRecord);
                if ( typeof value !== 'string' || value === '' || value.length > ROOT_VALUE_MAX_LENGTH ) {
                    return;
                }
                rootPositionsByValue.set(value, [...( rootPositionsByValue.get(value) ?? [] ), rootPosition]);
            });

            return {
                kind: valueRead.kind,
                fieldApiName: valueRead.fieldApiName,
                values: [...rootPositionsByValue.keys()]
                    .sort((value, otherValue) => value < otherValue ? -1 : value > otherValue ? 1 : 0)
                    .map(value => ({ value: value, rootPositions: rootPositionsByValue.get(value) as number[] }))
            };

        });

    }


}
