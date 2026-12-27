import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import { IBranchTreeObject, NO_BRANCH_SHARED_CHOICES, RecipeCockpitTreeBranches } from '../RecipeCockpitTreeBranches';

const treeObject = (objectApiName: string, ...parentObjectApiNames: string[]): IBranchTreeObject => ({
    objectApiName: objectApiName,
    parentLookups: parentObjectApiNames.map(parentObjectApiName => ({ parentObjectApiName: parentObjectApiName }))
});

// Account shared by three hierarchies: sales (two levels), claims and service
const SHARED_ACCOUNT_TREE: IBranchTreeObject[] = [
    treeObject('Account', 'Account'),
    treeObject('Opportunity', 'Account'),
    treeObject('OpportunityLineItem', 'Opportunity'),
    treeObject('Claim__c', 'Account'),
    treeObject('Case', 'Account')
];

describe('RecipeCockpitTreeBranches (#765)', () => {

    test('imports nothing', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitTreeBranches.ts'), 'utf8');
        expect(source).not.toMatch(/^\s*import\s/m);
        expect(source).not.toMatch(/\brequire\(/);
        expect(source).not.toMatch(/localeCompare/);
    });

    describe('findBranches', () => {

        test('Account shared by three hierarchies is suggested as shared, and three branches hang off it in insert order', () => {

            expect(RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE)).toEqual({
                sharedObjects: [{ objectApiName: 'Account', reason: 'suggested', branchCount: 3 }],
                branches: [
                    { branchName: 'Opportunity', objectApiNames: ['Opportunity', 'OpportunityLineItem'] },
                    { branchName: 'Claim__c', objectApiNames: ['Claim__c'] },
                    { branchName: 'Case', objectApiNames: ['Case'] }
                ],
                objectCount: 5,
                turnedDownSuggestionCount: 0
            });

        });

        test('an object with a parent is never suggested, although removing it would split the tree', () => {

            const sharedObjectApiNames = RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE).sharedObjects.map(sharedObject => sharedObject.objectApiName);

            expect(sharedObjectApiNames).not.toContain('Opportunity');

        });

        test('a tree no object splits is one branch with no shared object', () => {

            expect(RecipeCockpitTreeBranches.findBranches([treeObject('Account'), treeObject('Contact', 'Account')])).toEqual({
                sharedObjects: [],
                branches: [{ branchName: 'Account', objectApiNames: ['Account', 'Contact'] }],
                objectCount: 2,
                turnedDownSuggestionCount: 0
            });

        });

        test('an object the reader marks shared splits its branch, and is named as marked', () => {

            const treeBranches = RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE, { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] });

            expect(treeBranches.sharedObjects).toEqual([
                { objectApiName: 'Account', reason: 'suggested', branchCount: 2 },
                { objectApiName: 'Opportunity', reason: 'marked', branchCount: 1 }
            ]);
            expect(treeBranches.branches.map(branch => branch.branchName)).toEqual(['OpportunityLineItem', 'Claim__c', 'Case']);

        });

        test('a suggested object the reader marks not shared joins the one branch it ties together', () => {

            expect(RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE, { markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account'] })).toEqual({
                sharedObjects: [],
                branches: [{ branchName: 'Account', objectApiNames: ['Account', 'Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case'] }],
                objectCount: 5,
                turnedDownSuggestionCount: 1
            });

        });

        test('an object reached from two branches joins them into one branch, until it is marked shared', () => {

            const junctionTree = [...SHARED_ACCOUNT_TREE, treeObject('ClaimOpportunity__c', 'Opportunity', 'Claim__c')];

            expect(RecipeCockpitTreeBranches.findBranches(junctionTree).branches).toEqual([
                { branchName: 'Opportunity', objectApiNames: ['Opportunity', 'OpportunityLineItem', 'Claim__c', 'ClaimOpportunity__c'] },
                { branchName: 'Case', objectApiNames: ['Case'] }
            ]);

            const withJunctionShared = RecipeCockpitTreeBranches.findBranches(junctionTree, { markedSharedObjectApiNames: ['ClaimOpportunity__c'], markedNotSharedObjectApiNames: [] });

            expect(withJunctionShared.branches.map(branch => branch.branchName)).toEqual(['Opportunity', 'Claim__c', 'Case']);
            expect(withJunctionShared.sharedObjects).toContainEqual({ objectApiName: 'ClaimOpportunity__c', reason: 'marked', branchCount: 2 });

        });

        test('a lookup cycle neither loops nor repeats a branch', () => {

            const cycleTree = [treeObject('Account', 'Contact'), treeObject('Contact', 'Account'), treeObject('Case', 'Account'), treeObject('Asset', 'Account')];

            expect(RecipeCockpitTreeBranches.findBranches(cycleTree)).toEqual({
                sharedObjects: [{ objectApiName: 'Account', reason: 'suggested', branchCount: 3 }],
                branches: [
                    { branchName: 'Contact', objectApiNames: ['Contact'] },
                    { branchName: 'Case', objectApiNames: ['Case'] },
                    { branchName: 'Asset', objectApiNames: ['Asset'] }
                ],
                objectCount: 4,
                turnedDownSuggestionCount: 0
            });

        });

        test('an object listed again for an iteration or a self-reference copy is one object', () => {

            const iterationTree = [
                ...SHARED_ACCOUNT_TREE,
                treeObject('Opportunity', 'Account'),
                treeObject('OpportunityLineItem', 'Opportunity'),
                treeObject('Account', 'Account')
            ];

            expect(RecipeCockpitTreeBranches.findBranches(iterationTree)).toEqual(RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE));

        });

        test('a lookup to an object outside the tree ties nothing', () => {

            expect(RecipeCockpitTreeBranches.findBranches([treeObject('Contact', 'Account', 'User')])).toEqual({
                sharedObjects: [],
                branches: [{ branchName: 'Contact', objectApiNames: ['Contact'] }],
                objectCount: 1,
                turnedDownSuggestionCount: 0
            });

        });

        test('objects named like Object.prototype members are objects like any other', () => {

            const hostileTree = [treeObject('__proto__'), treeObject('constructor', '__proto__'), treeObject('toString', '__proto__')];

            expect(RecipeCockpitTreeBranches.findBranches(hostileTree)).toEqual({
                sharedObjects: [{ objectApiName: '__proto__', reason: 'suggested', branchCount: 2 }],
                branches: [
                    { branchName: 'constructor', objectApiNames: ['constructor'] },
                    { branchName: 'toString', objectApiNames: ['toString'] }
                ],
                objectCount: 3,
                turnedDownSuggestionCount: 0
            });

        });

        test('the order lookups are listed in changes nothing', () => {

            const junction = treeObject('ClaimOpportunity__c', 'Opportunity', 'Claim__c', 'Account');
            const reversedJunction = treeObject('ClaimOpportunity__c', 'Account', 'Claim__c', 'Opportunity');

            expect(RecipeCockpitTreeBranches.findBranches([...SHARED_ACCOUNT_TREE, reversedJunction]))
                .toEqual(RecipeCockpitTreeBranches.findBranches([...SHARED_ACCOUNT_TREE, junction]));

        });

        test('a mark naming an object the tree does not list is ignored', () => {

            expect(RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE, { markedSharedObjectApiNames: ['Lead'], markedNotSharedObjectApiNames: ['Quote'] }))
                .toEqual(RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE));

        });

        test('every object marked shared leaves no branch', () => {

            const treeBranches = RecipeCockpitTreeBranches.findBranches([treeObject('Account'), treeObject('Contact', 'Account')],
                { markedSharedObjectApiNames: ['Account', 'Contact'], markedNotSharedObjectApiNames: [] });

            expect(treeBranches.branches).toEqual([]);
            expect(treeBranches.sharedObjects.map(sharedObject => sharedObject.branchCount)).toEqual([0, 0]);

        });

        test('a tree with no lookups suggests nothing: each object is a branch of its own', () => {

            expect(RecipeCockpitTreeBranches.findBranches([treeObject('Account'), treeObject('Contact'), treeObject('Case')])).toEqual({
                sharedObjects: [],
                branches: [
                    { branchName: 'Account', objectApiNames: ['Account'] },
                    { branchName: 'Contact', objectApiNames: ['Contact'] },
                    { branchName: 'Case', objectApiNames: ['Case'] }
                ],
                objectCount: 3,
                turnedDownSuggestionCount: 0
            });

        });

        test('an object is suggested only for splitting its own part, not for the parts the tree is already in', () => {

            const twoPartTree = [treeObject('Account'), treeObject('Contact', 'Account'), treeObject('Lead')];

            expect(RecipeCockpitTreeBranches.findBranches(twoPartTree).sharedObjects).toEqual([]);
            expect(RecipeCockpitTreeBranches.findBranches([...SHARED_ACCOUNT_TREE, treeObject('Lead')]).sharedObjects)
                .toEqual([{ objectApiName: 'Account', reason: 'suggested', branchCount: 3 }]);

        });

        test('a not shared mark on an object the rule no longer suggests is no suggestion turned down', () => {

            const treeBranches = RecipeCockpitTreeBranches.findBranches([treeObject('Account'), treeObject('Contact', 'Account')],
                { markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account', 'Gone__c'] });

            expect(treeBranches.turnedDownSuggestionCount).toBe(0);

        });

    });

    describe('listObjectsOutsideBranch (#768)', () => {

        const outsideBranch = (branchIndex: number, sharedChoices = NO_BRANCH_SHARED_CHOICES) =>
            RecipeCockpitTreeBranches.listObjectsOutsideBranch(SHARED_ACCOUNT_TREE, RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE, sharedChoices), branchIndex);

        test('is every object that is neither in the branch nor shared, in insert order', () => {
            expect(outsideBranch(0)).toEqual(['Claim__c', 'Case']);
            expect(outsideBranch(1)).toEqual(['Opportunity', 'OpportunityLineItem', 'Case']);
            expect(outsideBranch(2)).toEqual(['Opportunity', 'OpportunityLineItem', 'Claim__c']);
        });

        test('keeps an object the reader marked shared, with every branch', () => {
            const sharedChoices = { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] };
            // BRANCHES: OpportunityLineItem, Claim__c, Case
            expect(outsideBranch(0, sharedChoices)).toEqual(['Claim__c', 'Case']);
            expect(outsideBranch(1, sharedChoices)).toEqual(['OpportunityLineItem', 'Case']);
        });

        test('keeps the parent a shared object needs to stay in the tree, although it is in another branch', () => {
            const sharedChoices = { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: ['Account'] };
            // BRANCHES: Account (with Claim__c and Case), OpportunityLineItem
            expect(RecipeCockpitTreeBranches.findBranches(SHARED_ACCOUNT_TREE, sharedChoices).branches.map(branch => branch.branchName)).toEqual(['Account', 'OpportunityLineItem']);
            expect(outsideBranch(1, sharedChoices)).toEqual(['Claim__c', 'Case']);
            expect(outsideBranch(0, sharedChoices)).toEqual(['OpportunityLineItem']);
        });

        test('with nothing shared the one branch leaves nothing out', () => {
            expect(outsideBranch(0, { markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account'] })).toEqual([]);
        });

        test.each([[3], [-1], [1.5], [Number.NaN]])('answers nothing for an index the tree has no branch at: %s', branchIndex => {
            expect(outsideBranch(branchIndex)).toBeUndefined();
        });

    });

    describe('findCountRootObjectApiName (#766)', () => {

        test('is the first shared object in insert order', () => {
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE)).toBe('Account');
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE,
                { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] })).toBe('Account');
        });

        test('follows the marks: with Account marked not shared and Opportunity marked shared, Opportunity is the root', () => {
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE,
                { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: ['Account'] })).toBe('Opportunity');
        });

        test('is the tree\'s first object when none is shared, and undefined for a tree with no object', () => {
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName([treeObject('Lead')])).toBe('Lead');
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE,
                { markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account'] })).toBe('Account');
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName([])).toBeUndefined();
        });

        test('the root the reader chose with "Count from here" while the tree lists it, otherwise the marks\' root (#797)', () => {
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE, NO_BRANCH_SHARED_CHOICES, 'Opportunity')).toBe('Opportunity');
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE, NO_BRANCH_SHARED_CHOICES, 'Account')).toBe('Account');
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE, NO_BRANCH_SHARED_CHOICES, 'Lead')).toBe('Account');
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName(SHARED_ACCOUNT_TREE, NO_BRANCH_SHARED_CHOICES, undefined)).toBe('Account');
            expect(RecipeCockpitTreeBranches.findCountRootObjectApiName([], NO_BRANCH_SHARED_CHOICES, 'Opportunity')).toBeUndefined();
        });

    });

    describe('applySharedChoice', () => {

        test('marking an object the rule does not suggest stores it as marked shared', () => {

            expect(RecipeCockpitTreeBranches.applySharedChoice(SHARED_ACCOUNT_TREE, NO_BRANCH_SHARED_CHOICES, 'Opportunity', true))
                .toEqual({ markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] });

        });

        test('marking a suggested object not shared stores it, and marking it shared again stores nothing', () => {

            const notShared = RecipeCockpitTreeBranches.applySharedChoice(SHARED_ACCOUNT_TREE, NO_BRANCH_SHARED_CHOICES, 'Account', false);

            expect(notShared).toEqual({ markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account'] });
            expect(RecipeCockpitTreeBranches.applySharedChoice(SHARED_ACCOUNT_TREE, notShared, 'Account', true))
                .toEqual({ markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [] });

        });

        test('undoing a mark stores nothing, and marks are kept sorted', () => {

            const twoMarked = RecipeCockpitTreeBranches.applySharedChoice(SHARED_ACCOUNT_TREE,
                { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] }, 'Case', true);

            expect(twoMarked.markedSharedObjectApiNames).toEqual(['Case', 'Opportunity']);
            expect(RecipeCockpitTreeBranches.applySharedChoice(SHARED_ACCOUNT_TREE, twoMarked, 'Case', false).markedSharedObjectApiNames).toEqual(['Opportunity']);

        });

        test('an object the tree does not list changes nothing', () => {

            const sharedChoices = { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] };

            expect(RecipeCockpitTreeBranches.applySharedChoice(SHARED_ACCOUNT_TREE, sharedChoices, 'Lead', true)).toBe(sharedChoices);

        });

        test('a mark leaves behind the marks the tree no longer needs: an object it does not list, and one the rule now decides the same way', () => {

            const staleChoices = { markedSharedObjectApiNames: ['Account', 'Gone__c'], markedNotSharedObjectApiNames: ['Opportunity', 'Removed__c'] };

            expect(RecipeCockpitTreeBranches.applySharedChoice(SHARED_ACCOUNT_TREE, staleChoices, 'Case', true))
                .toEqual({ markedSharedObjectApiNames: ['Case'], markedNotSharedObjectApiNames: [] });

        });

    });

    test('listTreeObjectApiNames lists every object once, in insert order', () => {

        expect(RecipeCockpitTreeBranches.listTreeObjectApiNames([...SHARED_ACCOUNT_TREE, treeObject('Opportunity', 'Account')]))
            .toEqual(['Account', 'Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case']);

    });

});
