import * as fs from 'fs';
import * as path from 'path';

import {
    INewRecordPrerequisiteLookup,
    INewRecordPrerequisiteObject,
    PrerequisiteLoadState,
    RecipeCockpitNewRecordPrerequisites
} from '../RecipeCockpitNewRecordPrerequisites';

const lookup = (fieldApiName: string, parentObjectApiName: string | undefined, isRequired = false): INewRecordPrerequisiteLookup =>
    ({ fieldApiName: fieldApiName, ...( parentObjectApiName === undefined ? {} : { parentObjectApiName: parentObjectApiName } ), isRequired: isRequired });

const treeObject = (objectApiName: string, loadedRecordCount: number, lookups: INewRecordPrerequisiteLookup[] = [],
                    overrides: Partial<INewRecordPrerequisiteObject> = {}): INewRecordPrerequisiteObject => ({
    objectApiName: objectApiName,
    loadState: 'read' as PrerequisiteLoadState,
    loadedRecordCount: loadedRecordCount,
    ...( lookups.length > 0 ? { narrowingLookupFieldApiName: lookups[0].fieldApiName } : {} ),
    isExcluded: false,
    lookups: lookups,
    ...overrides
});

const notInLoad = (objectApiName: string, lookups: INewRecordPrerequisiteLookup[] = []): INewRecordPrerequisiteObject =>
    ({ objectApiName: objectApiName, loadState: 'notInLoad', loadedRecordCount: 0, isExcluded: false, lookups: lookups });

const ACCOUNT = treeObject('Account', 12);
const findChain = (objects: INewRecordPrerequisiteObject[], tickedOptionalLookupKeys: string[] = [], chosenLookupFieldApiName?: string) =>
    RecipeCockpitNewRecordPrerequisites.findChain({ objectApiName: 'Quote', loadParentObjectApiName: 'Account', objects: objects, tickedOptionalLookupKeys: tickedOptionalLookupKeys, chosenLookupFieldApiName: chosenLookupFieldApiName });
const findReason = (objects: INewRecordPrerequisiteObject[]) =>
    RecipeCockpitNewRecordPrerequisites.findReason({ objectApiName: 'Quote', loadParentObjectApiName: 'Account', objects: objects });

describe('RecipeCockpitNewRecordPrerequisites, the parents an object\'s new records need first (#751)', () => {

    it('imports only the Adapter\'s constants, so the panel can bundle it', () => {

        const sourceText = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitNewRecordPrerequisites.ts'), 'utf8');
        const importSources = [...sourceText.matchAll(/^import .* from '([^']+)';$/gm)].map(importMatch => importMatch[1]);

        expect(importSources).toEqual(['./RecipeCockpitAdapterConstants']);

    });

    it('needs nothing when the parent the records go under has loaded records', () => {

        const objects = [ACCOUNT, treeObject('Opportunity', 3, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])];

        expect(findChain(objects)).toEqual({ prerequisites: [], objectLookups: [{ fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity' }], underLookupFieldApiName: 'OpportunityId', optionalLookups: [] });
        expect(findReason(objects)).toBeUndefined();

    });

    it('names a parent the load read none of, with the lookup its own new records go under', () => {

        const objects = [ACCOUNT, treeObject('Opportunity', 0, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])];

        expect(findChain(objects)?.prerequisites).toEqual([{ objectApiName: 'Opportunity', loadState: 'read', lookups: [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }], primaryLookupFieldApiName: 'AccountId' }]);
        expect(findReason(objects)).toBe('Quote needs records the last load does not have. Create them first, in this order: Opportunity · 0 loaded.');

    });

    it('follows required lookups upward, parents first, and lists each object once', () => {

        const objects = [
            ACCOUNT,
            notInLoad('Claim__c'),
            notInLoad('Case', [lookup('Claim__c', 'Claim__c', true)]),
            treeObject('Opportunity', 0, [lookup('AccountId', 'Account'), lookup('Case__c', 'Case', true), lookup('Claim__c', 'Claim__c', true)]),
            treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), lookup('Case__c', 'Case', true)])
        ];

        expect(findChain(objects)?.prerequisites.map(prerequisite => prerequisite.objectApiName)).toEqual(['Claim__c', 'Case', 'Opportunity']);
        expect(findReason(objects)).toBe('Quote needs records the last load does not have. Create them first, in this order: Claim__c · not in this load → Case · not in this load → Opportunity · 0 loaded.');

    });

    it('counts a second required lookup whose parent has no loaded records, though the parent chosen in Under has', () => {

        const objects = [ACCOUNT, treeObject('Contract', 0, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('AccountId', 'Account'), lookup('ContractId', 'Contract', true)])];

        expect(findChain(objects)?.prerequisites.map(prerequisite => prerequisite.objectApiName)).toEqual(['Contract']);

    });

    it('goes under the lookup chosen in Under instead of the narrowing lookup', () => {

        const objects = [ACCOUNT, treeObject('Contact', 4, [lookup('AccountId', 'Account')]), treeObject('Opportunity', 0, [lookup('AccountId', 'Account')]),
            treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), lookup('ContactId', 'Contact')])];

        expect(findChain(objects, [], 'ContactId')).toEqual({ prerequisites: [], objectLookups: [{ fieldApiName: 'ContactId', parentObjectApiName: 'Contact' }], underLookupFieldApiName: 'ContactId',
            optionalLookups: [{ objectApiName: 'Quote', fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity', isTicked: false }] });

    });

    it('offers an optional lookup to a tree object with no loaded records, and adds it with its own required parents once ticked', () => {

        const objects = [ACCOUNT, notInLoad('Claim__c'), notInLoad('Case', [lookup('Claim__c', 'Claim__c', true)]),
            treeObject('Opportunity', 2, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), lookup('Case__c', 'Case')])];

        expect(findChain(objects)).toEqual(expect.objectContaining({ prerequisites: [], optionalLookups: [{ objectApiName: 'Quote', fieldApiName: 'Case__c', parentObjectApiName: 'Case', isTicked: false }] }));

        const tickedChain = findChain(objects, ['Quote.Case__c']);

        expect(tickedChain?.prerequisites.map(prerequisite => prerequisite.objectApiName)).toEqual(['Claim__c', 'Case']);
        expect(tickedChain?.optionalLookups).toEqual([{ objectApiName: 'Quote', fieldApiName: 'Case__c', parentObjectApiName: 'Case', isTicked: true }]);
        expect(tickedChain?.objectLookups).toEqual([{ fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity' }, { fieldApiName: 'Case__c', parentObjectApiName: 'Case' }]);

    });

    it('keeps a ticked optional lookup listed when following it breaks a rule, so its box can be unticked beside the reason', () => {

        const objects = [ACCOUNT, notInLoad('Case', [lookup('Region__c', undefined, true)]),
            treeObject('Opportunity', 2, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), lookup('Case__c', 'Case')])];

        expect(findChain(objects)?.blocker).toBeUndefined();

        const tickedChain = findChain(objects, ['Quote.Case__c']);

        expect(tickedChain?.blocker?.ruleName).toBe('parentInTree');
        expect(tickedChain?.prerequisites).toEqual([]);
        expect(tickedChain?.optionalLookups).toEqual([{ objectApiName: 'Quote', fieldApiName: 'Case__c', parentObjectApiName: 'Case', isTicked: true }]);

    });

    it('never follows a self-lookup, required or not', () => {

        const objects = [ACCOUNT, treeObject('Opportunity', 1, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), lookup('ParentQuote__c', 'Quote', true)])];

        expect(findChain(objects)).toEqual({ prerequisites: [], objectLookups: [{ fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity' }], underLookupFieldApiName: 'OpportunityId', optionalLookups: [] });

    });

    it('refuses a required lookup to an object outside the tree, naming the field and what to do', () => {

        const objects = [ACCOUNT, treeObject('Opportunity', 1, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), lookup('Region__c', undefined, true)])];

        expect(findChain(objects)).toEqual({ prerequisites: [], objectLookups: [], optionalLookups: [],
            blocker: { ruleName: 'parentInTree', reason: 'Quote.Region__c is a required lookup to an object that is not in this treecipe, so the Treecipe Adapter cannot create a record for it. Retrieve that object\'s metadata and generate the Treecipe again.' } });

    });

    it('refuses a parent the load could not read, since the org may hold records of it', () => {

        const objects = [ACCOUNT, treeObject('Opportunity', 0, [lookup('AccountId', 'Account')], { loadState: 'notRead' }), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])];

        expect(findChain(objects)?.blocker?.ruleName).toBe('parentReadByLoad');
        expect(findReason(objects)).toBe('The last load could not read the Opportunity records, so there is nothing to add Quote records under. Its section says why.');

    });

    it('never makes the load\'s own parent a prerequisite: its WHERE decides what a load reads', () => {

        const objects = [treeObject('Account', 0), treeObject('Quote', 0, [lookup('AccountId', 'Account')])];

        expect(findChain(objects)?.blocker?.ruleName).toBe('loadParentHasRecords');
        expect(findReason(objects)).toBe('The last load read no Account records, so there is nothing to add Quote records under. Change the parent\'s WHERE in step 1 and load again.');

    });

    it('refuses a prerequisite excluded on the Treecipe tab, naming it', () => {

        const objects = [ACCOUNT, treeObject('Opportunity', 0, [lookup('AccountId', 'Account')], { isExcluded: true }), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])];

        expect(findChain(objects)?.blocker?.ruleName).toBe('parentNotExcluded');
        expect(findReason(objects)).toBe('Quote needs Opportunity records, and Opportunity is excluded on the Treecipe tab. Include it there, then load again.');

    });

    it('refuses two objects that each require the other, naming both', () => {

        const objects = [ACCOUNT, notInLoad('Claim__c', [lookup('Case__c', 'Case', true)]), notInLoad('Case', [lookup('Claim__c', 'Claim__c', true)]),
            treeObject('Quote', 0, [lookup('AccountId', 'Account'), lookup('Case__c', 'Case', true)])];

        expect(findChain(objects)?.blocker?.ruleName).toBe('noCycle');
        expect(findReason(objects)).toBe('Claim__c and Case each need a record of the other first, and the last load has neither. Create one Case record in the org, then load again.');

    });

    it('answers undefined for an object the tree does not hold', () => {

        expect(findChain([ACCOUNT])).toBeUndefined();
        expect(findReason([ACCOUNT])).toBeUndefined();

    });

    describe('the order records are created in and how many of each', () => {

        const objects = [
            ACCOUNT,
            notInLoad('Claim__c'),
            notInLoad('Case', [lookup('Claim__c', 'Claim__c', true)]),
            treeObject('Opportunity', 0, [lookup('AccountId', 'Account'), lookup('Case__c', 'Case', true)]),
            treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])
        ];
        const steps = () => RecipeCockpitNewRecordPrerequisites.listSteps('Quote', findChain(objects)!);

        it('lists each prerequisite, then the object asked about, with the lookup each count is per record of', () => {

            expect(steps().map(step => [step.objectApiName, step.primaryLookupFieldApiName])).toEqual([['Claim__c', undefined], ['Case', 'Claim__c'], ['Opportunity', 'AccountId'], ['Quote', 'OpportunityId']]);
            expect(steps().map(step => RecipeCockpitNewRecordPrerequisites.describeStepCount(step)))
                .toEqual(['Claim__c records', 'Case records per Claim__c record', 'Opportunity records per Account record', 'Quote records per Opportunity record']);

        });

        it('counts a step under a prerequisite by the records planned for it, and one under a loaded object by the records loaded', () => {

            const counts = new Map([['Claim__c', 2], ['Case', 3], ['Opportunity', 1], ['Quote', 2]]);

            expect(RecipeCockpitNewRecordPrerequisites.planRecordCounts(steps(), objects, counts)).toEqual([
                { objectApiName: 'Claim__c', countPerParent: 2, recordCount: 2 },
                { objectApiName: 'Case', countPerParent: 3, primaryParentObjectApiName: 'Claim__c', parentRecordCount: 2, recordCount: 6 },
                { objectApiName: 'Opportunity', countPerParent: 1, primaryParentObjectApiName: 'Account', parentRecordCount: 12, recordCount: 12 },
                { objectApiName: 'Quote', countPerParent: 2, primaryParentObjectApiName: 'Opportunity', parentRecordCount: 12, recordCount: 24 }
            ]);

        });

        it('plans nothing when a step has no count, or one that is not a whole number of one or more', () => {

            expect(RecipeCockpitNewRecordPrerequisites.planRecordCounts(steps(), objects, new Map([['Claim__c', 1], ['Case', 1], ['Quote', 1]]))).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.planRecordCounts(steps(), objects, new Map([['Claim__c', 1], ['Case', 0], ['Opportunity', 1], ['Quote', 1]]))).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.planRecordCounts(steps(), objects, new Map([['Claim__c', 1.5], ['Case', 1], ['Opportunity', 1], ['Quote', 1]]))).toBeUndefined();

        });

    });

    describe('readGraph', () => {

        it('reads the load\'s parent and its objects, and answers undefined for a message with no graph', () => {

            const graph = { loadParentObjectApiName: 'Account', objects: [ACCOUNT] };

            expect(RecipeCockpitNewRecordPrerequisites.readGraph(JSON.parse(JSON.stringify(graph)))).toEqual(graph);
            expect(RecipeCockpitNewRecordPrerequisites.readGraph({ loadParentObjectApiName: 'Account', objects: 'none' })).toEqual({ loadParentObjectApiName: 'Account', objects: [] });
            expect(RecipeCockpitNewRecordPrerequisites.readGraph(undefined)).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.readGraph({ objects: [ACCOUNT] })).toBeUndefined();

        });

    });

    describe('readObjects', () => {

        it('keeps a well-formed graph as it is', () => {

            const objects = [ACCOUNT, treeObject('Quote', 0, [lookup('AccountId', 'Account'), lookup('Region__c', undefined, true)])];

            expect(RecipeCockpitNewRecordPrerequisites.readObjects(JSON.parse(JSON.stringify(objects)))).toEqual(objects);

        });

        it('drops what is not a graph, an object of another shape and a lookup with no name', () => {

            expect(RecipeCockpitNewRecordPrerequisites.readObjects('Account')).toEqual([]);
            expect(RecipeCockpitNewRecordPrerequisites.readObjects([null, { objectApiName: 'Account' }, { objectApiName: 'Case', loadState: 'loaded', lookups: [] },
                { objectApiName: 'Quote', loadState: 'read', loadedRecordCount: -3, isExcluded: 'yes', lookups: [{ parentObjectApiName: 'Account' }, { fieldApiName: 'AccountId', parentObjectApiName: 7, isRequired: 1 }] }]))
                .toEqual([{ objectApiName: 'Quote', loadState: 'read', loadedRecordCount: 0, isExcluded: false, lookups: [{ fieldApiName: 'AccountId', isRequired: false }] }]);

        });

    });

});
