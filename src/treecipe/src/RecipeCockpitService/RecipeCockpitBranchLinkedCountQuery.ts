import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { SOQLTemplateService } from '../SOQLTemplateService/SOQLTemplateService';
import {
    BranchHeatObjectCount,
    IBranchHeatCounts,
    IBranchHeatOrgSource,
    IBranchHeatTreeObject,
    RecipeCockpitBranchHeatQuery
} from './RecipeCockpitBranchHeatQuery';
import { IRecipeCockpitUpdaterTreeLookup, RecipeCockpitTreeUpdaterQuery } from './RecipeCockpitTreeUpdaterQuery';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';

/*
    The Branches tab's whole counts (#789): with no WHERE typed, how many records each object of a
    tree holds that are LINKED UP TO the count root, in the whole org. Imports no vscode.

    One SELECT COUNT() per object, and no Id is passed between levels: an object's records are
    those with a path of lookups, followed parent by parent to the root, that is filled all the
    way. An object with several paths is counted when ANY of them is (#793).

        SELECT COUNT() FROM Account
        SELECT COUNT() FROM Opportunity WHERE AccountId != null
        SELECT COUNT() FROM OpportunityLineItem WHERE Opportunity.AccountId != null
        SELECT COUNT() FROM Case WHERE AccountId != null OR Contact.AccountId != null

    The objects are the ones RecipeCockpitBranchHeatQuery's walk reads (planLoad), in its order.
    An object none of whose paths one query can follow is left to the walk, whose count under the
    sampled root records is then a floor.
*/

// SOQL FOLLOWS AT MOST FIVE CHILD-TO-PARENT RELATIONSHIPS IN ONE FIELD PATH
export const RECIPE_COCKPIT_BRANCH_LINKED_COUNT_RELATIONSHIP_LIMIT = 5;

// 10 PATHS OF 5 RELATIONSHIPS STAY UNDER THE CHILD-TO-PARENT RELATIONSHIPS ONE SOQL QUERY MAY NAME; PAST IT THE SHORTEST PATHS ARE KEPT
export const RECIPE_COCKPIT_BRANCH_LINKED_COUNT_PATH_LIMIT = 10;

// A TREE DENSE WITH LOOKUPS HAS MORE PATHS THAN ARE WORTH LISTING: EACH LEVEL FOLLOWS THIS MANY UNFINISHED PATHS AT MOST
const UNFINISHED_PATHS_FOLLOWED_PER_LEVEL = 1000;

// A LOOKUP THAT CAN NAME A RECORD OF SEVERAL OBJECTS: "WhatId != null" WOULD ALSO COUNT RECORDS LINKED TO AN OBJECT OUTSIDE THE TREE
const POLYMORPHIC_LOOKUP_FIELD_API_NAMES: readonly string[] = ['WhoId', 'WhatId'];

const BRANCH_LINKED_COUNT_FAILURE_REASON_MAX_LENGTH = 300;

export type BranchLinkedCountWalkRuleName = 'notAnApiName' | 'polymorphicLookup' | 'noRelationshipName' | 'tooManyRelationships';

// WHY ONE QUERY CANNOT FOLLOW A PATH OF LOOKUPS, CHECKED IN ORDER. lookupFieldApiNames: FROM THE OBJECT UP TO THE ROOT
const UNFOLLOWABLE_PATH_RULES: readonly { name: BranchLinkedCountWalkRuleName; isBroken: (lookupFieldApiNames: readonly string[]) => boolean }[] = [
    {
        name: 'notAnApiName',
        isBroken: lookupFieldApiNames => lookupFieldApiNames.some(fieldApiName => !SalesforceApiName.isApiName(fieldApiName))
    },
    {
        name: 'polymorphicLookup',
        isBroken: lookupFieldApiNames => lookupFieldApiNames.some(fieldApiName => POLYMORPHIC_LOOKUP_FIELD_API_NAMES.includes(fieldApiName))
    },
    {
        // A STANDARD LOOKUP THAT DOES NOT END IN "Id" HAS NO RELATIONSHIP NAME THE FIELD'S OWN NAME GIVES
        name: 'noRelationshipName',
        isBroken: lookupFieldApiNames => lookupFieldApiNames.slice(0, -1)
            .some(fieldApiName => SOQLTemplateService.getRelationshipNameFromField({ fieldName: fieldApiName }) === fieldApiName)
    }
];

export type BranchLinkedCountPlanStep =
    | { objectApiName: string; countQuery: string }
    | { objectApiName: string; leftToWalkRuleName: BranchLinkedCountWalkRuleName };

export type BranchLinkedObjectCount =
    | { status: 'counted'; recordCount: number }
    | { status: 'failed'; failureReason: string };

export interface IBranchLinkedCounts {
    // BY OBJECT API NAME; AN OBJECT LEFT TO THE WALK, OR NOT REACHED BEFORE A CANCEL, HAS NO ENTRY
    countsByObjectApiName: Map<string, BranchLinkedObjectCount>;
    isCancelled: boolean;
}

export class RecipeCockpitBranchLinkedCountQuery {

    // ONE STEP PER OBJECT UNDER THE ROOT, THE ROOT FIRST, IN THE WALK'S ORDER. Undefined FOR A ROOT THE TREE DOES NOT LIST
    static planLinkedCounts(treeObjects: readonly IBranchHeatTreeObject[], rootObjectApiName: string): BranchLinkedCountPlanStep[] | undefined {

        const listedTreeObjects = RecipeCockpitBranchHeatQuery.listTreeObjects(treeObjects);
        const countPlan = RecipeCockpitTreeUpdaterQuery.planLoad(listedTreeObjects, rootObjectApiName);

        if ( !countPlan ) {
            return undefined;
        }

        // ONLY THE OBJECTS UNDER THE ROOT: A PARENT OUTSIDE THEM LEADS NO PATH TO IT
        const treeLookupsByObjectApiName = new Map(listedTreeObjects
            .filter(treeObject => countPlan.some(countStep => countStep.objectApiName === treeObject.objectApiName))
            .map(treeObject => [treeObject.objectApiName, treeObject.treeLookups]));

        return countPlan.map((countStep): BranchLinkedCountPlanStep => {

            const objectApiName = countStep.objectApiName;

            if ( !SalesforceApiName.isApiName(objectApiName) ) {
                return { objectApiName: objectApiName, leftToWalkRuleName: 'notAnApiName' };
            }

            if ( objectApiName === rootObjectApiName ) {
                return { objectApiName: objectApiName, countQuery: `SELECT COUNT() FROM ${objectApiName}` };
            }

            const lookupPaths = this.listLookupPathsUpToRoot(objectApiName, rootObjectApiName, treeLookupsByObjectApiName);
            const brokenRuleOf = (lookupFieldApiNames: readonly string[]) => UNFOLLOWABLE_PATH_RULES.find(pathRule => pathRule.isBroken(lookupFieldApiNames));
            const followablePaths = lookupPaths.filter(lookupFieldApiNames => !brokenRuleOf(lookupFieldApiNames)).slice(0, RECIPE_COCKPIT_BRANCH_LINKED_COUNT_PATH_LIMIT);

            if ( followablePaths.length === 0 ) {
                // NO PATH LISTED: THE ROOT IS FURTHER UP THAN ONE FIELD PATH REACHES
                return { objectApiName: objectApiName, leftToWalkRuleName: lookupPaths.length === 0 ? 'tooManyRelationships' : brokenRuleOf(lookupPaths[0]).name };
            }

            const linkedByAnyPath = followablePaths.map(lookupFieldApiNames => [
                ...lookupFieldApiNames.slice(0, -1).map(fieldApiName => SOQLTemplateService.getRelationshipNameFromField({ fieldName: fieldApiName })),
                lookupFieldApiNames[lookupFieldApiNames.length - 1]
            ].join('.') + ' != null').join(' OR ');

            return { objectApiName: objectApiName, countQuery: `SELECT COUNT() FROM ${objectApiName} WHERE ${linkedByAnyPath}` };

        });

    }

    /*
        Each planned count, asked in turn. A count the org refuses, or answers with no whole
        number, is THAT object's failure with the org's reason, and the rest are still asked.
    */
    static async countLinkedRecords(orgSource: Pick<IBranchHeatOrgSource, 'query'>,
                                    treeObjects: readonly IBranchHeatTreeObject[],
                                    rootObjectApiName: string,
                                    isCancellationRequested: () => boolean = () => false): Promise<IBranchLinkedCounts> {

        const countsByObjectApiName = new Map<string, BranchLinkedObjectCount>();

        for ( const planStep of this.planLinkedCounts(treeObjects, rootObjectApiName) ?? [] ) {

            if ( isCancellationRequested() ) {
                return { countsByObjectApiName: countsByObjectApiName, isCancelled: true };
            }

            if ( !( 'countQuery' in planStep ) ) {
                continue;
            }

            try {
                countsByObjectApiName.set(planStep.objectApiName, { status: 'counted', recordCount: this.readRecordCount(await orgSource.query(planStep.countQuery)) });
            } catch (countError) {
                countsByObjectApiName.set(planStep.objectApiName, {
                    status: 'failed',
                    failureReason: RecipeCockpitUntrustedValue.describeThrown(countError).slice(0, BRANCH_LINKED_COUNT_FAILURE_REASON_MAX_LENGTH)
                });
            }

        }

        return { countsByObjectApiName: countsByObjectApiName, isCancelled: isCancellationRequested() };

    }

    /*
        The walk's counts with each object's whole count in place of its count under the sampled
        root records. The walk still says WHICH sampled root records an object holds data under
        (#767). An object left to the walk keeps the walk's count, a floor when the root was
        sampled; an object only the walk failed on has a count and no root records to name.
    */
    static applyLinkedCounts(walkCounts: IBranchHeatCounts, linkedCounts: IBranchLinkedCounts): IBranchHeatCounts {

        return {
            ...walkCounts,
            isEveryLinkedRecordCounted: true,
            isCancelled: walkCounts.isCancelled || linkedCounts.isCancelled,
            objectCounts: walkCounts.objectCounts.map((walkCount): BranchHeatObjectCount => {

                const linkedCount = linkedCounts.countsByObjectApiName.get(walkCount.objectApiName);

                if ( walkCount.status === 'notUnderRoot' ) {
                    return walkCount;
                }

                if ( !linkedCount ) {
                    return walkCount.status === 'counted' && walkCounts.isRootSampled ? { ...walkCount, isUnderRootSample: true } : walkCount;
                }

                if ( linkedCount.status === 'failed' ) {
                    return { objectApiName: walkCount.objectApiName, status: 'failed', failureReason: linkedCount.failureReason };
                }

                return walkCount.status === 'counted'
                    ? { ...walkCount, recordCount: linkedCount.recordCount, isUnderPartialSet: false }
                    : { objectApiName: walkCount.objectApiName, status: 'counted', recordCount: linkedCount.recordCount, isUnderPartialSet: false, rootPositions: [], isRootSetPartial: true };

            })
        };

    }

    /*
        Every path of lookups from an object up to the root (#793), each as its lookup fields from
        the object upward: shortest first, then by name, each once. A lookup from an object to
        itself adds no path, and a path ends where it would come back to an object it passed. Paths
        with more relationships than one field path follows are not listed.
    */
    private static listLookupPathsUpToRoot(objectApiName: string,
                                           rootObjectApiName: string,
                                           treeLookupsByObjectApiName: ReadonlyMap<string, readonly IRecipeCockpitUpdaterTreeLookup[]>): string[][] {

        const lookupPaths: string[][] = [];
        let unfinishedPaths: { passedObjectApiNames: string[]; lookupFieldApiNames: string[] }[] = [{ passedObjectApiNames: [objectApiName], lookupFieldApiNames: [] }];

        for ( let lookupCount = 1; lookupCount <= RECIPE_COCKPIT_BRANCH_LINKED_COUNT_RELATIONSHIP_LIMIT + 1 && unfinishedPaths.length > 0; lookupCount++ ) {

            const pathsOfThisLength = new Map<string, string[]>();
            const longerPaths: typeof unfinishedPaths = [];

            unfinishedPaths.slice(0, UNFINISHED_PATHS_FOLLOWED_PER_LEVEL).forEach(unfinishedPath => {

                const fromObjectApiName = unfinishedPath.passedObjectApiNames[unfinishedPath.passedObjectApiNames.length - 1];

                ( treeLookupsByObjectApiName.get(fromObjectApiName) ?? [] ).forEach(treeLookup => {

                    const lookupFieldApiNames = [...unfinishedPath.lookupFieldApiNames, treeLookup.fieldApiName];

                    if ( treeLookup.parentObjectApiName === rootObjectApiName ) {
                        pathsOfThisLength.set(lookupFieldApiNames.join('.'), lookupFieldApiNames);
                    } else if ( !unfinishedPath.passedObjectApiNames.includes(treeLookup.parentObjectApiName) && treeLookupsByObjectApiName.has(treeLookup.parentObjectApiName) ) {
                        longerPaths.push({ passedObjectApiNames: [...unfinishedPath.passedObjectApiNames, treeLookup.parentObjectApiName], lookupFieldApiNames: lookupFieldApiNames });
                    }

                });

            });

            lookupPaths.push(...[...pathsOfThisLength.keys()].sort((pathName, otherPathName) => pathName < otherPathName ? -1 : 1).map(pathName => pathsOfThisLength.get(pathName)));
            unfinishedPaths = longerPaths;

        }

        return lookupPaths;

    }

    // A SELECT COUNT() ANSWERS WITH totalSize AND NO RECORD. ANYTHING ELSE THROWS RATHER THAN READ AS "NO RECORDS"
    private static readRecordCount(countAnswer: unknown): number {

        const recordCount = RecipeCockpitUntrustedValue.isPlainRecord(countAnswer) ? countAnswer.totalSize : undefined;

        if ( typeof recordCount !== 'number' || !Number.isSafeInteger(recordCount) || recordCount < 0 ) {
            throw new Error('The org\'s answer to the count could not be read.');
        }

        return recordCount;

    }

}
