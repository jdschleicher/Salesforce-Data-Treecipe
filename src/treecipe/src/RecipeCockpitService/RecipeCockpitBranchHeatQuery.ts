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
    it has its Ids read, since they narrow the next level; an object with none is read with
    SELECT COUNT(). Every query is a SELECT built here from the rendered tree's api names, and the
    reader's WHERE is held to the Adapter's checks.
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

export interface IBranchHeatTreeObject {
    objectApiName: string;
    parentLookups: readonly { fieldApiName: string; parentObjectApiName: string }[];
    iterationNickname?: string;
}

export type BranchHeatObjectCount =
    // isUnderPartialSet: AN OBJECT ABOVE IT HOLDS MORE RECORDS THAN ITS Ids WERE READ FOR, SO THIS COUNT IS A FLOOR
    | { objectApiName: string; status: 'counted'; recordCount: number; isUnderPartialSet: boolean }
    | { objectApiName: string; status: 'failed'; failureReason: string }
    | { objectApiName: string; status: 'notUnderRoot' };

export interface IBranchHeatCounts {
    rootObjectApiName: string;
    whereClause: string;
    // THE ROOT HOLDS MORE RECORDS THAN THE SAMPLE READ
    isRootSampled: boolean;
    // ONE PER OBJECT OF THE TREE, IN INSERT ORDER
    objectCounts: BranchHeatObjectCount[];
    isCancelled: boolean;
}

export interface IBranchHeatOrgSource extends IRecipeCockpitQueryPageSource {
    // ONE SELECT COUNT() QUERY'S ANSWER
    countRecords(countQuery: string): Promise<number>;
}

interface IBranchHeatCountedObject {
    recordIds: string[];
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
        SELECT Id FROM <Root> [WHERE …] ORDER BY CreatedDate DESC LIMIT <sample + 1>: one more than
        the sample, so a root holding more is known to be sampled. The WHERE passes the Adapter's
        checks (one SELECT, no FOR UPDATE), and may not bring an ORDER BY, GROUP BY, LIMIT or OFFSET.
    */
    static buildRootQuery(treeObjects: readonly IBranchHeatTreeObject[], rootObjectApiName: string, whereClause: string): { query: string } | { refusal: string } {

        const rootObject = this.listTreeObjects(treeObjects).find(treeObject => treeObject.objectApiName === rootObjectApiName);

        if ( !rootObject ) {
            return { refusal: `${rootObjectApiName} is not an object of this tree.` };
        }

        if ( ROOT_WHERE_REFUSED_CLAUSE_PATTERN.test(whereClause.replace(QUOTED_VALUE_PATTERN, "''")) ) {
            return { refusal: `The WHERE for ${rootObjectApiName} holds ORDER BY, GROUP BY, LIMIT or OFFSET. The count adds its own order and limit, so leave them out.` };
        }

        const queryBuild = RecipeCockpitTreeUpdaterQuery.buildObjectQuery(rootObject, { objectApiName: rootObjectApiName, fieldApiNames: [], whereClause: whereClause });

        if ( 'refusal' in queryBuild ) {
            return queryBuild;
        }

        return { query: `${queryBuild.objectQuery.query} ORDER BY CreatedDate DESC LIMIT ${RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE + 1}` };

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
                                    isCancellationRequested: () => boolean = () => false): Promise<IBranchHeatCounts | { refusal: string }> {

        const rootQueryBuild = this.buildRootQuery(treeObjects, rootObjectApiName, whereClause);
        const heatTreeObjects = this.listTreeObjects(treeObjects);
        const countPlan = RecipeCockpitTreeUpdaterQuery.planLoad(heatTreeObjects, rootObjectApiName);

        if ( 'refusal' in rootQueryBuild || !countPlan ) {
            return 'refusal' in rootQueryBuild ? rootQueryBuild : { refusal: `${rootObjectApiName} is not an object of this tree.` };
        }

        const countByObjectApiName = new Map<string, BranchHeatObjectCount>();
        const countedByObjectApiName = new Map<string, IBranchHeatCountedObject>();
        let isRootSampled = false;
        let isCancelled = false;

        for ( const countStep of countPlan ) {

            if ( isCancellationRequested() ) {
                isCancelled = true;
                break;
            }

            const objectApiName = countStep.objectApiName;

            try {

                if ( !countStep.narrowingLookup ) {
                    const rootRead = await RecipeCockpitQuery.fetchQueryRecords(orgSource, rootQueryBuild.query, RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE + 1, isCancellationRequested);
                    const rootRecordIds = this.readRecordIds(rootRead.records);
                    isRootSampled = rootRecordIds.length > RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE;
                    const sampledRecordIds = rootRecordIds.slice(0, RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE);
                    countedByObjectApiName.set(objectApiName, { recordIds: sampledRecordIds, isPartialSet: false });
                    countByObjectApiName.set(objectApiName, { objectApiName: objectApiName, status: 'counted', recordCount: sampledRecordIds.length, isUnderPartialSet: false });
                    continue;
                }

                const parentObjectApiName = countStep.narrowingLookup.parentObjectApiName;
                const countedParent = countedByObjectApiName.get(parentObjectApiName);

                if ( !countedParent ) {
                    countByObjectApiName.set(objectApiName, { objectApiName: objectApiName, status: 'failed', failureReason: `${parentObjectApiName}, above it, was not counted.` });
                    continue;
                }

                const hasObjectsBelow = countPlan.some(candidateStep => candidateStep.narrowingLookup?.parentObjectApiName === objectApiName);
                const countedObject = await this.countUnderParent(orgSource, heatTreeObjects, countStep, countedParent.recordIds, hasObjectsBelow, isCancellationRequested);

                if ( 'refusal' in countedObject ) {
                    countByObjectApiName.set(objectApiName, { objectApiName: objectApiName, status: 'failed', failureReason: countedObject.refusal });
                    continue;
                }

                countedByObjectApiName.set(objectApiName, { recordIds: countedObject.recordIds, isPartialSet: countedParent.isPartialSet || countedObject.isIdCapReached });
                countByObjectApiName.set(objectApiName, { objectApiName: objectApiName, status: 'counted', recordCount: countedObject.recordCount, isUnderPartialSet: countedParent.isPartialSet });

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
            objectCounts: heatTreeObjects
                .map((treeObject): BranchHeatObjectCount | undefined => plannedObjectApiNames.has(treeObject.objectApiName)
                    ? countByObjectApiName.get(treeObject.objectApiName)
                    : { objectApiName: treeObject.objectApiName, status: 'notUnderRoot' })
                .filter((objectCount): objectCount is BranchHeatObjectCount => objectCount !== undefined),
            isCancelled: isCancelled
        };

    }

    /*
        One object below the root: its records whose lookup names an Id read a level above, the Ids
        in parts that fit a request. With objects below it, its Ids are read up to the cap and the
        org's totalSize is its count; past the cap, and with nothing below it, each part is one
        SELECT COUNT().
    */
    private static async countUnderParent(orgSource: IBranchHeatOrgSource,
                                            heatTreeObjects: readonly IRecipeCockpitUpdaterTreeObject[],
                                            countStep: IRecipeCockpitUpdaterLoadStep,
                                            parentRecordIds: readonly string[],
                                            hasObjectsBelow: boolean,
                                            isCancellationRequested: () => boolean): Promise<{ recordCount: number; recordIds: string[]; isIdCapReached: boolean } | { refusal: string }> {

        const treeObject = heatTreeObjects.find(candidateObject => candidateObject.objectApiName === countStep.objectApiName) as IRecipeCockpitUpdaterTreeObject;
        const queriesBuild = RecipeCockpitTreeUpdaterQuery.buildNarrowedQueries(treeObject,
            { objectApiName: countStep.objectApiName, fieldApiNames: [], whereClause: '', narrowingLookup: countStep.narrowingLookup }, parentRecordIds);

        if ( 'refusal' in queriesBuild ) {
            return queriesBuild;
        }

        const recordIds: string[] = [];
        let recordCount = 0;

        for ( const idQuery of queriesBuild.queries ) {

            if ( isCancellationRequested() ) {
                break;
            }

            const idsWanted = hasObjectsBelow ? RECIPE_COCKPIT_BRANCH_HEAT_PARENT_ID_CAP - recordIds.length : 0;

            if ( idsWanted <= 0 ) {
                recordCount += await orgSource.countRecords(`SELECT COUNT() FROM ${idQuery.slice(ID_SELECT_PREFIX.length)}`);
                continue;
            }

            const idRead = await RecipeCockpitQuery.fetchQueryRecords(orgSource, idQuery, idsWanted, isCancellationRequested);
            recordIds.push(...this.readRecordIds(idRead.records));
            recordCount += idRead.totalSize;

        }

        // MORE RECORDS THAN Ids READ: THE OBJECTS BELOW ARE NARROWED BY A PART OF THIS ONE
        return { recordCount: recordCount, recordIds: recordIds, isIdCapReached: hasObjectsBelow && recordCount > recordIds.length };

    }

    // buildNarrowedQueries HOLDS EVERY Id TO THE RECORD Id PATTERN BEFORE IT IS QUOTED; THIS KEEPS ONLY TEXT
    private static readRecordIds(records: readonly Record<string, unknown>[]): string[] {
        return records.map(record => record.Id).filter((recordId): recordId is string => typeof recordId === 'string');
    }

}
