import { SalesforceApiName } from '../SalesforceApiName/SalesforceApiName';
import { SOQLTemplateService } from '../SOQLTemplateService/SOQLTemplateService';
import {
    BranchHeatObjectCount,
    IBranchHeatCounts,
    IBranchHeatOrgSource,
    IBranchHeatTreeObject,
    RecipeCockpitBranchHeatQuery
} from './RecipeCockpitBranchHeatQuery';
import { IRecipeCockpitUpdaterLoadStep, RecipeCockpitTreeUpdaterQuery } from './RecipeCockpitTreeUpdaterQuery';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';

/*
    The Branches tab's whole counts (#789): with no WHERE typed, how many records each object of a
    tree holds that are LINKED UP TO the count root, in the whole org. Imports no vscode.

    One SELECT COUNT() per object, and no Id is passed between levels: an object's records are
    those whose lookups, followed parent by parent to the root, are all filled.

        SELECT COUNT() FROM Account
        SELECT COUNT() FROM Opportunity WHERE AccountId != null
        SELECT COUNT() FROM OpportunityLineItem WHERE Opportunity.AccountId != null

    The lookups are the ones RecipeCockpitBranchHeatQuery's walk narrows by (planLoad), so both
    reads place an object under the same parent. An object this cannot be asked of is left to the
    walk, whose count under the sampled root records is then a floor.
*/

// SOQL FOLLOWS AT MOST FIVE CHILD-TO-PARENT RELATIONSHIPS IN ONE FIELD PATH
export const RECIPE_COCKPIT_BRANCH_LINKED_COUNT_RELATIONSHIP_LIMIT = 5;

// A LOOKUP THAT CAN NAME A RECORD OF SEVERAL OBJECTS: "WhatId != null" WOULD ALSO COUNT RECORDS LINKED TO AN OBJECT OUTSIDE THE TREE
const POLYMORPHIC_LOOKUP_FIELD_API_NAMES: readonly string[] = ['WhoId', 'WhatId'];

const BRANCH_LINKED_COUNT_FAILURE_REASON_MAX_LENGTH = 300;

export type BranchLinkedCountWalkRuleName = 'notAnApiName' | 'polymorphicLookup' | 'noRelationshipName' | 'tooManyRelationships';

// WHY AN OBJECT'S LINKED RECORDS CANNOT BE COUNTED IN ONE QUERY, CHECKED IN ORDER. lookupFieldApiNames: FROM THE OBJECT UP TO THE ROOT
const LEFT_TO_WALK_RULES: readonly { name: BranchLinkedCountWalkRuleName; isBroken: (objectApiName: string, lookupFieldApiNames: readonly string[]) => boolean }[] = [
    {
        name: 'notAnApiName',
        isBroken: (objectApiName, lookupFieldApiNames) => !SalesforceApiName.isApiName(objectApiName) || lookupFieldApiNames.some(fieldApiName => !SalesforceApiName.isApiName(fieldApiName))
    },
    {
        name: 'polymorphicLookup',
        isBroken: (_objectApiName, lookupFieldApiNames) => lookupFieldApiNames.some(fieldApiName => POLYMORPHIC_LOOKUP_FIELD_API_NAMES.includes(fieldApiName))
    },
    {
        // A STANDARD LOOKUP THAT DOES NOT END IN "Id" HAS NO RELATIONSHIP NAME THE FIELD'S OWN NAME GIVES
        name: 'noRelationshipName',
        isBroken: (_objectApiName, lookupFieldApiNames) => lookupFieldApiNames.slice(0, -1)
            .some(fieldApiName => SOQLTemplateService.getRelationshipNameFromField({ fieldName: fieldApiName }) === fieldApiName)
    },
    {
        name: 'tooManyRelationships',
        isBroken: (_objectApiName, lookupFieldApiNames) => lookupFieldApiNames.length - 1 > RECIPE_COCKPIT_BRANCH_LINKED_COUNT_RELATIONSHIP_LIMIT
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

        const countPlan = RecipeCockpitTreeUpdaterQuery.planLoad(RecipeCockpitBranchHeatQuery.listTreeObjects(treeObjects), rootObjectApiName);

        if ( !countPlan ) {
            return undefined;
        }

        const stepByObjectApiName = new Map(countPlan.map(countStep => [countStep.objectApiName, countStep]));

        return countPlan.map(countStep => {

            const objectApiName = countStep.objectApiName;
            const lookupFieldApiNames = this.listLookupsUpToRoot(countStep, stepByObjectApiName);
            const brokenRule = LEFT_TO_WALK_RULES.find(leftToWalkRule => leftToWalkRule.isBroken(objectApiName, lookupFieldApiNames));

            if ( brokenRule ) {
                return { objectApiName: objectApiName, leftToWalkRuleName: brokenRule.name };
            }

            if ( lookupFieldApiNames.length === 0 ) {
                return { objectApiName: objectApiName, countQuery: `SELECT COUNT() FROM ${objectApiName}` };
            }

            const lookupToRootPath = [
                ...lookupFieldApiNames.slice(0, -1).map(fieldApiName => SOQLTemplateService.getRelationshipNameFromField({ fieldName: fieldApiName })),
                lookupFieldApiNames[lookupFieldApiNames.length - 1]
            ].join('.');

            return { objectApiName: objectApiName, countQuery: `SELECT COUNT() FROM ${objectApiName} WHERE ${lookupToRootPath} != null` };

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

    // THE LOOKUP EACH LEVEL IS NARROWED BY, FROM THE OBJECT UP TO THE ROOT; NONE FOR THE ROOT ITSELF
    private static listLookupsUpToRoot(countStep: IRecipeCockpitUpdaterLoadStep, stepByObjectApiName: ReadonlyMap<string, IRecipeCockpitUpdaterLoadStep>): string[] {

        const lookupFieldApiNames: string[] = [];

        for ( let levelStep: IRecipeCockpitUpdaterLoadStep | undefined = countStep; levelStep?.narrowingLookup; levelStep = stepByObjectApiName.get(levelStep.narrowingLookup.parentObjectApiName) ) {
            lookupFieldApiNames.push(levelStep.narrowingLookup.fieldApiName);
        }

        return lookupFieldApiNames;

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
