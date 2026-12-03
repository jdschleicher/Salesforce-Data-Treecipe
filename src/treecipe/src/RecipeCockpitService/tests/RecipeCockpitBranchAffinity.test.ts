import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import {
    IBranchAffinityCount,
    IBranchRootValueField,
    RECIPE_COCKPIT_BRANCH_AFFINITY_MIN_ROOT_RECORDS,
    RECIPE_COCKPIT_BRANCH_EXPLAINING_VALUE_SHARE,
    RECIPE_COCKPIT_BRANCH_TRAVELS_TOGETHER_SHARE,
    RecipeCockpitBranchAffinity
} from '../RecipeCockpitBranchAffinity';

// ROOT RECORD POSITIONS first … first + count - 1
const positions = (first: number, count: number) => Array.from({ length: count }, (_unused, index) => first + index);

const branch = (branchName: string, ...objectApiNames: string[]) => ({ branchName: branchName, objectApiNames: objectApiNames.length > 0 ? objectApiNames : [branchName] });

const affinityCountOf = (sampledRootCount: number,
                         rootPositionsByObjectApiName: Record<string, number[]>,
                         rootValueFields: IBranchRootValueField[] = [],
                         partialObjectApiNames: string[] = []): IBranchAffinityCount => ({
    sampledRootCount: sampledRootCount,
    rootValueFields: rootValueFields,
    objectRootSets: new Map(Object.entries(rootPositionsByObjectApiName).map(([objectApiName, rootPositions]) =>
        [objectApiName, { rootPositions: rootPositions, isPartial: partialObjectApiNames.includes(objectApiName) }]))
});

const recordTypeField = (...values: [string, number[]][]): IBranchRootValueField =>
    ({ kind: 'recordType', fieldApiName: '', values: values.map(([value, rootPositions]) => ({ value: value, rootPositions: rootPositions })) });

const picklistField = (fieldApiName: string, ...values: [string, number[]][]): IBranchRootValueField =>
    ({ kind: 'picklist', fieldApiName: fieldApiName, values: values.map(([value, rootPositions]) => ({ value: value, rootPositions: rootPositions })) });

describe('RecipeCockpitBranchAffinity (#767)', () => {

    test('imports nothing, and its three thresholds are the ones agreed', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitBranchAffinity.ts'), 'utf8');
        expect(source).not.toMatch(/^\s*import\s/m);
        expect(source).not.toMatch(/\brequire\(/);
        expect([RECIPE_COCKPIT_BRANCH_TRAVELS_TOGETHER_SHARE, RECIPE_COCKPIT_BRANCH_EXPLAINING_VALUE_SHARE, RECIPE_COCKPIT_BRANCH_AFFINITY_MIN_ROOT_RECORDS]).toEqual([0.8, 0.9, 10]);
    });

    describe('which branches travel together', () => {

        test('two branches that always sit under the same root records travel with each other', () => {

            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity'), branch('Claim__c')],
                affinityCountOf(40, { Opportunity: positions(0, 20), Claim__c: positions(0, 20) }));

            expect(affinities.map(affinity => affinity.travelsWith)).toEqual([
                [{ branchName: 'Claim__c', sharedPercent: 100 }],
                [{ branchName: 'Opportunity', sharedPercent: 100 }]
            ]);

        });

        test('two branches that never share a root record do not', () => {

            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity'), branch('Claim__c')],
                affinityCountOf(40, { Opportunity: positions(0, 20), Claim__c: positions(20, 20) }));

            expect(affinities.map(affinity => affinity.travelsWith)).toEqual([[], []]);

        });

        test('the shared records are measured against the records either holds: 80% is enough, just under is not', () => {

            // 16 SHARED OF 20 EITHER HOLDS = 80%; 15 SHARED OF 20 = 75%
            const atThreshold = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity'), branch('Claim__c')],
                affinityCountOf(40, { Opportunity: positions(0, 20), Claim__c: positions(0, 16) }));
            const underThreshold = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity'), branch('Claim__c')],
                affinityCountOf(40, { Opportunity: positions(0, 20), Claim__c: positions(0, 15) }));

            expect(atThreshold[0].travelsWith).toEqual([{ branchName: 'Claim__c', sharedPercent: 80 }]);
            expect(underThreshold[0].travelsWith).toEqual([]);

        });

        test('a branch\'s root records are those any of its objects holds data under', () => {

            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity', 'Opportunity', 'OpportunityLineItem'), branch('Case')],
                affinityCountOf(40, { Opportunity: positions(0, 10), OpportunityLineItem: positions(5, 10), Case: positions(0, 15) }));

            expect(affinities[0].rootRecordCount).toBe(15);
            expect(affinities[0].travelsWith).toEqual([{ branchName: 'Case', sharedPercent: 100 }]);

        });

    });

    describe('the value that explains a branch', () => {

        test('a record type nearly all of one branch\'s root records have is named on that branch only, with its share', () => {

            // 30 OF THE 31 ROOT RECORDS UNDER Opportunity ARE Retail; Claim__c SITS UNDER Wholesale
            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity'), branch('Claim__c')],
                affinityCountOf(60, { Opportunity: positions(0, 31), Claim__c: positions(31, 29) },
                    [recordTypeField(['Retail', positions(0, 30)], ['Wholesale', positions(30, 30)])]));

            expect(affinities[0].explainingValue).toEqual({ valueFieldIndex: 0, valueIndex: 0, kind: 'recordType', fieldApiName: '', value: 'Retail', sharePercent: 96 });
            expect(affinities[1].explainingValue).toEqual({ valueFieldIndex: 0, valueIndex: 1, kind: 'recordType', fieldApiName: '', value: 'Wholesale', sharePercent: 100 });

        });

        test('a branch nothing explains has no value', () => {

            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Case')],
                affinityCountOf(40, { Case: positions(0, 20) },
                    [recordTypeField(['Retail', positions(0, 10)], ['Wholesale', positions(10, 30)]), picklistField('Industry', ['Banking', positions(5, 10)])]));

            expect(affinities[0]).toEqual({ branchName: 'Case', rootRecordCount: 20, isTooFew: false, isPartial: false, travelsWith: [] });

        });

        test('a value nearly every sampled root record has explains no branch', () => {

            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Case')],
                affinityCountOf(40, { Case: positions(0, 20) }, [recordTypeField(['Retail', positions(0, 36)])]));

            expect(affinities[0].explainingValue).toBeUndefined();

        });

        test('90% of the branch is enough, just under is not', () => {

            const atThreshold = RecipeCockpitBranchAffinity.describeBranches([branch('Case')],
                affinityCountOf(100, { Case: positions(0, 20) }, [picklistField('Industry', ['Banking', positions(0, 18)])]));
            const underThreshold = RecipeCockpitBranchAffinity.describeBranches([branch('Case')],
                affinityCountOf(100, { Case: positions(0, 20) }, [picklistField('Industry', ['Banking', positions(0, 17)])]));

            expect(atThreshold[0].explainingValue).toMatchObject({ kind: 'picklist', fieldApiName: 'Industry', value: 'Banking', sharePercent: 90 });
            expect(underThreshold[0].explainingValue).toBeUndefined();

        });

        test('of two values that explain a branch the larger share is named, and the first field wins a tie', () => {

            const fields = [
                recordTypeField(['Retail', positions(0, 19)]),
                picklistField('Industry', ['Banking', positions(0, 20)]),
                picklistField('Rating', ['Hot', positions(0, 20)])
            ];

            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Case')], affinityCountOf(100, { Case: positions(0, 20) }, fields));

            expect(affinities[0].explainingValue).toMatchObject({ valueFieldIndex: 1, fieldApiName: 'Industry', value: 'Banking', sharePercent: 100 });

        });

    });

    describe('too few records, and a part of them', () => {

        test('a branch under fewer than 10 sampled root records claims nothing, and no branch travels with it', () => {

            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity'), branch('Claim__c'), branch('Quote')],
                affinityCountOf(40, { Opportunity: positions(0, 9), Claim__c: positions(0, 10) }, [recordTypeField(['Retail', positions(0, 10)])]));

            expect(affinities[0]).toEqual({ branchName: 'Opportunity', rootRecordCount: 9, isTooFew: true, isPartial: false, travelsWith: [] });
            expect(affinities[1]).toMatchObject({ rootRecordCount: 10, isTooFew: false, travelsWith: [], explainingValue: { value: 'Retail' } });
            // AN OBJECT THE COUNT DID NOT REACH HOLDS DATA UNDER NO ROOT RECORD
            expect(affinities[2]).toMatchObject({ rootRecordCount: 0, isTooFew: true });

        });

        test('a branch with an object read under a part of the records above it claims nothing, and no branch travels with it', () => {

            // WHOLE, BOTH BRANCHES WOULD TRAVEL TOGETHER AND BOTH BE EXPLAINED BY Retail
            const affinities = RecipeCockpitBranchAffinity.describeBranches([branch('Opportunity', 'Opportunity', 'OpportunityLineItem'), branch('Case')],
                affinityCountOf(40, { Opportunity: positions(0, 20), OpportunityLineItem: positions(0, 12), Case: positions(0, 20) },
                    [recordTypeField(['Retail', positions(0, 20)])], ['OpportunityLineItem']));

            expect(affinities[0]).toEqual({ branchName: 'Opportunity', rootRecordCount: 20, isTooFew: false, isPartial: true, travelsWith: [] });
            expect(affinities[1]).toMatchObject({ isPartial: false, travelsWith: [], explainingValue: { value: 'Retail' } });

        });

    });

});
