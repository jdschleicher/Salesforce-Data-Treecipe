import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import { RecipeCockpitObjectSelection, IObjectSelectionTreeObject } from '../RecipeCockpitObjectSelection';
import { IUnlinkTree, RecipeCockpitUnlinkChildren } from '../RecipeCockpitUnlinkChildren';

const lookup = (fieldApiName: string, parentObjectApiName: string) => ({ fieldApiName: fieldApiName, parentObjectApiName: parentObjectApiName });

// Account > Contact > Case; Opportunity under Account and Contact; Partner__c under Account and Lead; Account self-lookup
const TREE: IObjectSelectionTreeObject[] = [
    { objectApiName: 'Account', parentLookups: [lookup('ParentId', 'Account')] },
    { objectApiName: 'Lead', parentLookups: [] },
    { objectApiName: 'Contact', parentLookups: [lookup('AccountId', 'Account')] },
    { objectApiName: 'Opportunity', parentLookups: [lookup('AccountId', 'Account'), lookup('ContactId__c', 'Contact')] },
    { objectApiName: 'Partner__c', parentLookups: [lookup('Account__c', 'Account'), lookup('Lead__c', 'Lead')] },
    { objectApiName: 'Case', parentLookups: [lookup('ContactId', 'Contact')] }
];

const buildUnlinkTree = (overrides: Partial<IUnlinkTree> = {}): IUnlinkTree => ({
    treeObjects: TREE,
    directlyExcludedObjectApiNames: new Set(),
    noFieldsSelectedObjectApiNames: new Set(),
    removedLookups: [],
    requiredLookupKeys: new Set(),
    ...overrides
});

describe('RecipeCockpitUnlinkChildren (#824)', () => {

    test('imports only RecipeCockpitObjectSelection, which imports nothing, so the panel bundles it', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitUnlinkChildren.ts'), 'utf8');
        const importedPaths = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map(match => match[1]);
        expect(new Set(importedPaths)).toEqual(new Set(['./RecipeCockpitObjectSelection']));
    });

    describe('planUnlink', () => {

        test('offers every child that would lose its last included parent, level by level, and never one with another included parent', () => {

            const candidates = RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree(), 'Account');

            expect(candidates).toEqual([
                { objectApiName: 'Contact', unlinkingParentObjectApiNames: ['Account'], requiredLookups: [] },
                { objectApiName: 'Case', unlinkingParentObjectApiNames: ['Contact'], requiredLookups: [] },
                { objectApiName: 'Opportunity', unlinkingParentObjectApiNames: ['Account', 'Contact'], requiredLookups: [] }
            ]);

        });

        test('a leaf, or an object whose children all keep another included parent, offers nothing', () => {

            expect(RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree(), 'Case')).toEqual([]);
            expect(RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree(), 'Lead')).toEqual([]);

        });

        test('an object already excluded, or one not in the tree, offers nothing', () => {

            expect(RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree({ directlyExcludedObjectApiNames: new Set(['Account']) }), 'Account')).toEqual([]);
            expect(RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree(), 'NotInTree__c')).toEqual([]);

        });

        test('a parent excluded already does not keep a child: Partner__c is offered once Lead is out', () => {

            const candidates = RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree({ directlyExcludedObjectApiNames: new Set(['Lead']) }), 'Account');

            expect(candidates.map(candidate => candidate.objectApiName)).toEqual(['Contact', 'Partner__c', 'Case', 'Opportunity']);
            expect(candidates[1].unlinkingParentObjectApiNames).toEqual(['Account']);

        });

        test('a removed lookup (#677) is no parent, and a self-lookup never is', () => {

            const candidates = RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree({ removedLookups: [{ objectApiName: 'Opportunity', fieldApiName: 'ContactId__c' }] }), 'Account');

            expect(candidates.find(candidate => candidate.objectApiName === 'Opportunity')?.unlinkingParentObjectApiNames).toEqual(['Account']);

        });

        test('names each required lookup to an unlinking parent, which a kept child warns about', () => {

            const candidates = RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree({ requiredLookupKeys: new Set(['Contact\nAccountId', 'Opportunity\nContactId__c']) }), 'Account');

            expect(candidates.find(candidate => candidate.objectApiName === 'Contact')?.requiredLookups).toEqual([{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }]);
            expect(candidates.find(candidate => candidate.objectApiName === 'Opportunity')?.requiredLookups).toEqual([{ fieldApiName: 'ContactId__c', parentObjectApiName: 'Contact' }]);

        });

        test('an object named like an Object.prototype member is just a name', () => {

            const treeObjects: IObjectSelectionTreeObject[] = [
                { objectApiName: '__proto__', parentLookups: [] },
                { objectApiName: 'constructor', parentLookups: [lookup('Parent__c', '__proto__')] }
            ];

            expect(RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree({ treeObjects: treeObjects }), '__proto__').map(candidate => candidate.objectApiName)).toEqual(['constructor']);

        });

        test('plans a wide root with thousands of children in a few cascades', () => {

            const treeObjects: IObjectSelectionTreeObject[] = [{ objectApiName: 'Root__c', parentLookups: [] }];
            for ( let childIndex = 0; childIndex < 20000; childIndex++ ) {
                treeObjects.push({ objectApiName: `Child${childIndex}__c`, parentLookups: [lookup('Root__c', 'Root__c')] });
            }
            const computeSpy = jest.spyOn(RecipeCockpitObjectSelection, 'computeObjectSelection');

            expect(RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree({ treeObjects: treeObjects }), 'Root__c')).toHaveLength(20000);
            expect(computeSpy).toHaveBeenCalledTimes(3);

        });

    });

    describe('resolveOffer', () => {

        const candidates = RecipeCockpitUnlinkChildren.planUnlink(buildUnlinkTree({ requiredLookupKeys: new Set(['Contact\nAccountId']) }), 'Account');

        test('with nothing ticked, offers only the unlinked object\'s children, unticked', () => {

            expect(RecipeCockpitUnlinkChildren.resolveOffer(candidates, 'Account', new Set())).toEqual({
                offeredChildren: [
                    { objectApiName: 'Contact', listedUnderObjectApiName: 'Account', depth: 0, isTicked: false, requiredLookups: [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }] }
                ],
                unlinkedChildObjectApiNames: []
            });

        });

        test('ticking a child offers its own children under it, each listed under the last offered of its unlinking parents', () => {

            const resolution = RecipeCockpitUnlinkChildren.resolveOffer(candidates, 'Account', new Set(['Contact']));

            expect(resolution.offeredChildren.map(offeredChild => [offeredChild.objectApiName, offeredChild.listedUnderObjectApiName, offeredChild.depth, offeredChild.isTicked])).toEqual([
                ['Contact', 'Account', 0, true],
                ['Case', 'Contact', 1, false],
                ['Opportunity', 'Contact', 1, false]
            ]);
            expect(resolution.unlinkedChildObjectApiNames).toEqual(['Contact']);

        });

        test('a tick under an unticked child, or on a name never offered, is dropped', () => {

            expect(RecipeCockpitUnlinkChildren.resolveOffer(candidates, 'Account', new Set(['Case', 'Lead', '__proto__'])).unlinkedChildObjectApiNames).toEqual([]);
            expect(RecipeCockpitUnlinkChildren.resolveOffer(candidates, 'Account', new Set(['Contact', 'Case'])).unlinkedChildObjectApiNames).toEqual(['Contact', 'Case']);

        });

    });

    describe('materializeChainLinkCascade', () => {

        test('stores what #219\'s cascade left out as direct exclusions, so the new rule excludes the same objects', () => {

            const unlinkTree = buildUnlinkTree();
            const materialized = RecipeCockpitUnlinkChildren.materializeChainLinkCascade(unlinkTree, ['Contact']);
            const excludedBy = (selection: { exclusions: { objectApiName: string }[] }) => selection.exclusions.map(exclusion => exclusion.objectApiName).sort();

            expect([...materialized].sort()).toEqual(['Case', 'Contact']);
            expect(excludedBy(RecipeCockpitObjectSelection.computeObjectSelection(TREE, materialized))).toEqual(excludedBy(RecipeCockpitObjectSelection.computeObjectSelection(TREE, ['Contact'], [], [], true)));

        });

        test('leaves to #611 what an object with no fields selected cuts off', () => {

            const unlinkTree = buildUnlinkTree({ noFieldsSelectedObjectApiNames: new Set(['Contact']) });

            expect([...RecipeCockpitUnlinkChildren.materializeChainLinkCascade(unlinkTree, ['Lead'])].sort()).toEqual(['Lead']);

        });

    });

});
