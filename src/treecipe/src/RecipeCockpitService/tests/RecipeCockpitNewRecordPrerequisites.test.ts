import * as fs from 'fs';
import * as path from 'path';

import {
    INewRecordPrerequisiteLookup,
    INewRecordPrerequisiteObject,
    INewRecordStepChoice,
    NewRecordLookupSource,
    PrerequisiteLoadState,
    RecipeCockpitNewRecordPrerequisites
} from '../RecipeCockpitNewRecordPrerequisites';
import { PrerequisiteStepsText } from '../RecipeCockpitAdapterConstants';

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
            blocker: { ruleName: 'parentInTree', reason: 'Quote.Region__c is a required lookup to an object that is not in this treecipe, so the Treecipe Adapter cannot create a record for it. Retrieve that object\'s metadata and generate the Treecipe again.', objectApiName: 'Quote', fieldApiName: 'Region__c' } });

    });

    it('refuses a parent the load could not read, since the org may hold records of it', () => {

        const objects = [ACCOUNT, treeObject('Opportunity', 0, [lookup('AccountId', 'Account')], { loadState: 'notRead' }), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])];

        expect(findChain(objects)?.blocker?.ruleName).toBe('parentReadByLoad');
        expect(findReason(objects)).toBe('The last load could not read the Opportunity records, so there is nothing to add Quote records under. Its section says why.');

    });

    it('never makes the load\'s own parent a prerequisite: its WHERE decides what a load reads', () => {

        const objects = [treeObject('Account', 0), treeObject('Quote', 0, [lookup('AccountId', 'Account')])];

        expect(findChain(objects)?.blocker?.ruleName).toBe('loadParentHasRecords');
        expect(findReason(objects)).toBe('The last load read no Account records, so there is nothing to add Quote records under. Change the parent\'s WHERE in step 1 and load again, or choose existing Account records under Parents.');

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

    describe('the source each lookup of the object asked about gets its parents from (#822)', () => {

        // QUOTE UNDER A LOADED OPPORTUNITY, A REQUIRED PRICE BOOK OUTSIDE THE TREE, AND AN OPTIONAL CONTACT THE LOAD READ
        const pricebookLookup: INewRecordPrerequisiteLookup = { fieldApiName: 'Pricebook2Id', referenceToObjectApiName: 'Pricebook2', isRequired: true };
        const objects = [
            ACCOUNT,
            treeObject('Opportunity', 3, [lookup('AccountId', 'Account')]),
            treeObject('Contact', 4, [lookup('AccountId', 'Account')]),
            treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), pricebookLookup, lookup('ContactId', 'Contact')])
        ];
        const findSourcedChain = (lookupSources: Record<string, NewRecordLookupSource>, chosenRecordCounts: Record<string, number> = {}, sourcedObjects = objects) =>
            RecipeCockpitNewRecordPrerequisites.findChain({ objectApiName: 'Quote', loadParentObjectApiName: 'Account', objects: sourcedObjects, lookupSources: lookupSources, chosenRecordCounts: chosenRecordCounts });

        it('stops at a required lookup outside the tree until its records are chosen, and says the way out', () => {

            const chain = findSourcedChain({});

            expect(chain?.blocker?.ruleName).toBe('parentInTree');
            expect(chain?.blocker?.reason).toContain('Choose existing Pricebook2 records for it under Parents');
            expect(chain?.lookupOffers).toEqual([
                { fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity', isRequired: false, isUnder: true, sources: ['loaded', 'createNew', 'chosen'], source: 'loaded' },
                { fieldApiName: 'Pricebook2Id', parentObjectApiName: 'Pricebook2', isRequired: true, isUnder: false, sources: ['chosen'] },
                { fieldApiName: 'ContactId', parentObjectApiName: 'Contact', isRequired: false, isUnder: false, sources: ['loaded', 'createNew', 'chosen'] }
            ]);

        });

        it('takes chosen records for a lookup outside the tree, which satisfy parentInTree, and fills nothing above them', () => {

            const chain = findSourcedChain({ Pricebook2Id: 'chosen' }, { Pricebook2Id: 1 });

            expect(chain?.blocker).toBeUndefined();
            expect(chain?.prerequisites).toEqual([]);
            expect(chain?.objectLookups).toEqual([
                { fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity' },
                { fieldApiName: 'Pricebook2Id', parentObjectApiName: 'Pricebook2', isChosen: true, chosenRecordCount: 1 }
            ]);
            expect(RecipeCockpitNewRecordPrerequisites.isChainRun(chain!)).toBe(true);

        });

        it('refuses Choose existing records with none chosen, naming the field and the object to search', () => {

            const chain = findSourcedChain({ Pricebook2Id: 'chosen' });

            expect(chain?.blocker).toEqual({ ruleName: 'chosenRecordsPicked', reason: 'Quote.Pricebook2Id is set to Choose existing records, and no Pricebook2 record is chosen. Search for one and tick it, or pick another source.', objectApiName: 'Quote', fieldApiName: 'Pricebook2Id' });

        });

        it('lets chosen records stand in for a parent the load read none of, or could not read', () => {

            const emptyOpportunity = [ACCOUNT, treeObject('Opportunity', 0, [lookup('AccountId', 'Account')], { loadState: 'notRead' }), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])];

            expect(findSourcedChain({}, {}, emptyOpportunity)?.blocker?.ruleName).toBe('parentReadByLoad');
            const chain = findSourcedChain({ OpportunityId: 'chosen' }, { OpportunityId: 2 }, emptyOpportunity);
            expect(chain?.blocker).toBeUndefined();
            expect(chain?.underLookupFieldApiName).toBe('OpportunityId');
            expect(chain?.objectLookups).toEqual([{ fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity', isChosen: true, chosenRecordCount: 2 }]);

        });

        it('lets chosen records stand in for the load\'s own parent when its WHERE read none', () => {

            const noAccounts = [treeObject('Account', 0), treeObject('Opportunity', 0, [lookup('AccountId', 'Account')])];
            const findOpportunityChain = (lookupSources: Record<string, NewRecordLookupSource>, chosenRecordCounts: Record<string, number>) =>
                RecipeCockpitNewRecordPrerequisites.findChain({ objectApiName: 'Opportunity', loadParentObjectApiName: 'Account', objects: noAccounts, lookupSources: lookupSources, chosenRecordCounts: chosenRecordCounts });

            expect(findOpportunityChain({}, {})?.blocker?.ruleName).toBe('loadParentHasRecords');
            expect(findOpportunityChain({ AccountId: 'chosen' }, { AccountId: 1 })?.blocker).toBeUndefined();
            expect(findOpportunityChain({}, {})?.lookupOffers?.[0].sources).toEqual(['chosen']);

        });

        it('creates new parents first for a lookup whose parent has loaded records, when Create new is picked', () => {

            const chain = findSourcedChain({ OpportunityId: 'createNew', Pricebook2Id: 'chosen' }, { Pricebook2Id: 1 });

            expect(chain?.prerequisites.map(prerequisite => prerequisite.objectApiName)).toEqual(['Opportunity']);
            expect(chain?.lookupOffers?.find(lookupOffer => lookupOffer.fieldApiName === 'OpportunityId')?.source).toBe('createNew');

        });

        it('refuses Create new for a loaded parent while another lookup to that object takes the loaded records, since a run uses one or the other', () => {

            const twoContactLookups = [...objects.slice(0, 3),
                treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), pricebookLookup, lookup('ContactId', 'Contact'), lookup('BillingContact__c', 'Contact')])];
            const mixed = findSourcedChain({ Pricebook2Id: 'chosen', ContactId: 'loaded', BillingContact__c: 'createNew' }, { Pricebook2Id: 1 }, twoContactLookups);
            const bothNew = findSourcedChain({ Pricebook2Id: 'chosen', ContactId: 'createNew', BillingContact__c: 'createNew' }, { Pricebook2Id: 1 }, twoContactLookups);

            expect(mixed?.blocker).toEqual({ ruleName: 'oneSourcePerParentObject',
                reason: 'Quote.ContactId takes loaded records of Contact and Quote.BillingContact__c is set to Create new, and one run uses either the loaded Contact records or new ones. Set both to the same source, or choose existing Contact records for one of them.', objectApiName: 'Quote', fieldApiName: 'BillingContact__c' });
            expect(mixed?.prerequisites).toEqual([]);
            expect(bothNew?.blocker).toBeUndefined();
            expect(bothNew?.prerequisites.map(prerequisite => prerequisite.objectApiName)).toEqual(['Contact']);

        });

        it('never offers Create new for the load\'s own parent, and refuses it if asked anyway', () => {

            const accountObjects = [ACCOUNT, treeObject('Opportunity', 0, [lookup('AccountId', 'Account')])];
            const findOpportunityChain = (lookupSources: Record<string, NewRecordLookupSource>) =>
                RecipeCockpitNewRecordPrerequisites.findChain({ objectApiName: 'Opportunity', loadParentObjectApiName: 'Account', objects: accountObjects, lookupSources: lookupSources });

            const chain = findOpportunityChain({ AccountId: 'createNew' });
            expect(chain?.lookupOffers?.[0]).toEqual({ fieldApiName: 'AccountId', parentObjectApiName: 'Account', isRequired: false, isUnder: true, sources: ['loaded', 'chosen'], source: 'loaded' });
            // A SOURCE THE OFFER DOES NOT HAVE IS NOT TAKEN: THE DEFAULT HOLDS
            expect(chain?.prerequisites).toEqual([]);

        });

        it('fills an optional lookup only once a source is picked, which makes Generate a chain run', () => {

            const leftEmpty = findSourcedChain({ Pricebook2Id: 'chosen' }, { Pricebook2Id: 1 });
            const filled = findSourcedChain({ Pricebook2Id: 'chosen', ContactId: 'loaded' }, { Pricebook2Id: 1 });

            expect(leftEmpty?.objectLookups.map(objectLookup => objectLookup.fieldApiName)).toEqual(['OpportunityId', 'Pricebook2Id']);
            expect(filled?.objectLookups.map(objectLookup => objectLookup.fieldApiName)).toEqual(['OpportunityId', 'Pricebook2Id', 'ContactId']);
            expect(filled?.optionalLookups).toEqual([]);

        });

        it('leaves a run with every lookup at its default on the one-lookup path, as before #822', () => {

            const quoteUnderLoaded = [ACCOUNT, treeObject('Opportunity', 3, [lookup('AccountId', 'Account')]), treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity')])];
            const chain = findSourcedChain({}, {}, quoteUnderLoaded);

            expect(chain?.objectLookups).toEqual(findChain(quoteUnderLoaded)?.objectLookups);
            expect(RecipeCockpitNewRecordPrerequisites.isChainRun(chain!)).toBe(false);

        });

        it('offers the object asked about\'s optional lookups as sources, not ticks, while a prerequisite\'s stay ticks', () => {

            const withOptional = [ACCOUNT, notInLoad('Campaign'), treeObject('Opportunity', 0, [lookup('AccountId', 'Account'), lookup('CampaignId', 'Campaign')]),
                treeObject('Quote', 0, [lookup('OpportunityId', 'Opportunity'), lookup('CampaignId__c', 'Campaign')])];

            expect(findChain(withOptional)?.optionalLookups.map(optionalLookup => optionalLookup.objectApiName + '.' + optionalLookup.fieldApiName)).toEqual(['Opportunity.CampaignId', 'Quote.CampaignId__c']);
            expect(findSourcedChain({}, {}, withOptional)?.optionalLookups.map(optionalLookup => optionalLookup.objectApiName + '.' + optionalLookup.fieldApiName)).toEqual(['Opportunity.CampaignId']);

        });

        it('counts the records per chosen record for the lookup the count is per', () => {

            const chain = findSourcedChain({ OpportunityId: 'chosen', Pricebook2Id: 'chosen' }, { OpportunityId: 2, Pricebook2Id: 1 })!;
            const steps = RecipeCockpitNewRecordPrerequisites.listSteps('Quote', chain);

            expect(RecipeCockpitNewRecordPrerequisites.planRecordCounts(steps, objects, new Map([['Quote', 500]]), { OpportunityId: 2, Pricebook2Id: 1 }))
                .toEqual([{ objectApiName: 'Quote', countPerParent: 500, primaryParentObjectApiName: 'Opportunity', parentRecordCount: 2, recordCount: 1000 }]);

        });

        it('reads posted sources as untrusted, with no prototype', () => {

            const lookupSources = RecipeCockpitNewRecordPrerequisites.readLookupSources({ OpportunityId: 'chosen', ContactId: 'loaded' });

            expect(lookupSources).toEqual({ OpportunityId: 'chosen', ContactId: 'loaded' });
            expect(Object.getPrototypeOf(lookupSources)).toBeNull();
            expect(RecipeCockpitNewRecordPrerequisites.readLookupSources({ OpportunityId: 'upsert' })).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.readLookupSources(['chosen'])).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.readLookupSources(null)).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.findChain({ objectApiName: 'Quote', loadParentObjectApiName: 'Account', objects: objects,
                lookupSources: JSON.parse('{"__proto__": "chosen"}') })?.blocker?.ruleName).toBe('parentInTree');

        });

    });

    describe('the Under, Parents and count of each object to create first (#838)', () => {

        /*
            THE ISSUE'S CASE: A Task__c UNDER A NEW Project__c, WHICH NEEDS A NEW Opportunity (THE LOAD'S
            OWN Account HAS ONE RECORD) AND HAS A Contact LOOKUP, FIRST IN ITS METADATA, TO 120 LOADED CONTACTS
        */
        const objects = [
            treeObject('Account', 1),
            treeObject('Contact', 120, [lookup('AccountId', 'Account')]),
            treeObject('Opportunity', 0, [lookup('AccountId', 'Account')]),
            notInLoad('Project__c', [lookup('Contact__c', 'Contact', true), lookup('Opportunity__c', 'Opportunity', true), lookup('Reviewer__c', 'Contact')]),
            notInLoad('Task__c', [lookup('Project__c', 'Project__c', true)])
        ];
        const findStepChain = (stepChoices: Record<string, INewRecordStepChoice>) => RecipeCockpitNewRecordPrerequisites.findChain({
            objectApiName: 'Task__c', loadParentObjectApiName: 'Account', objects: objects, chosenLookupFieldApiName: 'Project__c', lookupSources: {}, stepChoices: stepChoices
        });
        const planCounts = (stepChoices: Record<string, INewRecordStepChoice>) => {
            const chain = findStepChain(stepChoices)!;
            return RecipeCockpitNewRecordPrerequisites.planRecordCounts(RecipeCockpitNewRecordPrerequisites.listSteps('Task__c', chain), objects,
                new Map([['Opportunity', 1], ['Project__c', 1], ['Task__c', 1]]))?.map(stepCount => [stepCount.objectApiName, stepCount.recordCount]);
        };

        it('multiplies a prerequisite by its first lookup when nothing is chosen, as before', () => {

            expect(planCounts({})).toEqual([['Opportunity', 1], ['Project__c', 120], ['Task__c', 120]]);

        });

        it('counts a prerequisite per record of the lookup chosen in its Under', () => {

            expect(planCounts({ Project__c: { underLookupFieldApiName: 'Opportunity__c', lookupSources: {} } })).toEqual([['Opportunity', 1], ['Project__c', 1], ['Task__c', 1]]);
            expect(findStepChain({ Project__c: { underLookupFieldApiName: 'Opportunity__c', lookupSources: {} } })?.prerequisites[1].primaryLookupFieldApiName).toBe('Opportunity__c');

        });

        it('ignores an Under that names no lookup the object offers', () => {

            expect(findStepChain({ Project__c: { underLookupFieldApiName: 'Nothing__c', lookupSources: {} } })?.prerequisites[1].primaryLookupFieldApiName).toBe('Contact__c');

        });

        it('offers each prerequisite its Parents, with the source in use and Leave empty for an optional lookup', () => {

            const project = findStepChain({})?.prerequisites.find(prerequisite => prerequisite.objectApiName === 'Project__c');

            expect(project?.lookupOffers).toEqual([
                { fieldApiName: 'Contact__c', parentObjectApiName: 'Contact', isRequired: true, isUnder: false, sources: ['loaded', 'createNew', 'chosen'], source: 'loaded' },
                { fieldApiName: 'Opportunity__c', parentObjectApiName: 'Opportunity', isRequired: true, isUnder: false, sources: ['createNew', 'chosen'], source: 'createNew' },
                { fieldApiName: 'Reviewer__c', parentObjectApiName: 'Contact', isRequired: false, isUnder: false, sources: ['loaded', 'createNew', 'chosen'] }
            ]);
            expect(findStepChain({})?.optionalLookups).toEqual([]);

        });

        it('fills an optional lookup of a prerequisite once a source is picked for it', () => {

            const project = findStepChain({ Project__c: { lookupSources: { Reviewer__c: 'loaded' } } })?.prerequisites.find(prerequisite => prerequisite.objectApiName === 'Project__c');

            expect(project?.lookups.map(wiredLookup => wiredLookup.fieldApiName)).toEqual(['Contact__c', 'Opportunity__c', 'Reviewer__c']);

        });

        it('stops the chain at records chosen for a prerequisite\'s lookup, and counts per record chosen', () => {

            const stepChoices = { Project__c: { underLookupFieldApiName: 'Opportunity__c', lookupSources: { Opportunity__c: 'chosen' as const }, chosenRecordCounts: { Opportunity__c: 2 } } };
            const chain = findStepChain(stepChoices)!;

            expect(chain.prerequisites.map(prerequisite => prerequisite.objectApiName)).toEqual(['Project__c']);
            expect(chain.prerequisites[0].lookups).toContainEqual({ fieldApiName: 'Opportunity__c', parentObjectApiName: 'Opportunity', isChosen: true, chosenRecordCount: 2 });
            expect(RecipeCockpitNewRecordPrerequisites.planRecordCounts(RecipeCockpitNewRecordPrerequisites.listSteps('Task__c', chain), objects, new Map([['Project__c', 3], ['Task__c', 1]]))
                ?.map(stepCount => [stepCount.objectApiName, stepCount.recordCount])).toEqual([['Project__c', 6], ['Task__c', 6]]);

        });

        it('names the prerequisite and lookup a choice broke a rule on, and keeps every step reached so its row can be changed back', () => {

            const chain = findStepChain({ Project__c: { lookupSources: { Opportunity__c: 'chosen' } } })!;

            expect(chain.blocker).toEqual(expect.objectContaining({ ruleName: 'chosenRecordsPicked', objectApiName: 'Project__c', fieldApiName: 'Opportunity__c' }));
            expect(chain.prerequisites).toEqual([]);
            expect(chain.blockedSteps?.map(blockedStep => [blockedStep.objectApiName, blockedStep.lookupOffers?.length])).toEqual([['Project__c', 3]]);

        });

        it('keeps the steps already placed before the one a rule broke on: Create new for loaded Contacts while Reviewer__c takes the loaded ones', () => {

            const mixed = findStepChain({ Project__c: { lookupSources: { Contact__c: 'createNew', Reviewer__c: 'loaded' } } })!;
            expect(mixed.blocker).toEqual(expect.objectContaining({ ruleName: 'oneSourcePerParentObject', objectApiName: 'Project__c', fieldApiName: 'Contact__c' }));
            expect(mixed.blockedSteps?.map(blockedStep => blockedStep.objectApiName)).toEqual(['Contact', 'Opportunity', 'Project__c']);

        });

        it('leaves every prerequisite as before when no step choices are given', () => {

            const chain = RecipeCockpitNewRecordPrerequisites.findChain({ objectApiName: 'Task__c', loadParentObjectApiName: 'Account', objects: objects, chosenLookupFieldApiName: 'Project__c', lookupSources: {} })!;

            expect(chain.prerequisites.every(prerequisite => prerequisite.lookupOffers === undefined)).toBe(true);
            expect(chain.optionalLookups.map(optionalLookup => optionalLookup.fieldApiName)).toEqual([]);

        });

        it('reads posted step choices as untrusted, refusing any of another shape whole', () => {

            const stepChoices = RecipeCockpitNewRecordPrerequisites.readStepChoices({ Project__c: { underLookupFieldApiName: 'Opportunity__c', lookupSources: { Opportunity__c: 'chosen' }, chosenRecordCounts: { Opportunity__c: 50 } } });

            expect(stepChoices).toEqual({ Project__c: { underLookupFieldApiName: 'Opportunity__c', lookupSources: { Opportunity__c: 'chosen' } } });
            expect(Object.getPrototypeOf(stepChoices)).toBeNull();
            expect(RecipeCockpitNewRecordPrerequisites.readStepChoices({ Project__c: { lookupSources: { Opportunity__c: 'everything' } } })).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.readStepChoices({ Project__c: { underLookupFieldApiName: 3, lookupSources: {} } })).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.readStepChoices({ Project__c: [] })).toBeUndefined();
            expect(RecipeCockpitNewRecordPrerequisites.readStepChoices([])).toBeUndefined();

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

    describe('what a step\'s and the run\'s totals say (#838)', () => {

        const step = (primaryLookupFieldApiName: string | undefined, isChosen = false) => ({
            objectApiName: 'Project__c', loadState: 'notInLoad' as PrerequisiteLoadState,
            lookups: [{ fieldApiName: 'Opportunity__c', parentObjectApiName: 'Opportunity', ...( isChosen ? { isChosen: true as const } : {} ) }],
            ...( primaryLookupFieldApiName === undefined ? {} : { primaryLookupFieldApiName: primaryLookupFieldApiName } )
        });

        it('names the parent each record goes under: new, chosen or loaded', () => {

            const stepCount = { objectApiName: 'Project__c', countPerParent: 3, recordCount: 6 };

            expect(RecipeCockpitNewRecordPrerequisites.describeStepTotal(step('Opportunity__c'), stepCount, new Set(['Opportunity'])))
                .toBe('6 Project__c records, 3 per new Opportunity record under Opportunity__c');
            expect(RecipeCockpitNewRecordPrerequisites.describeStepTotal(step('Opportunity__c', true), stepCount, new Set()))
                .toBe('6 Project__c records, 3 per chosen Opportunity record under Opportunity__c');
            expect(RecipeCockpitNewRecordPrerequisites.describeStepTotal(step('Opportunity__c'), stepCount, new Set()))
                .toBe('6 Project__c records, 3 per loaded Opportunity record under Opportunity__c');

        });

        it('says "in all" of a step with no parent, and one record in the singular', () => {

            expect(RecipeCockpitNewRecordPrerequisites.describeStepTotal(step(undefined), { objectApiName: 'Project__c', countPerParent: 1, recordCount: 1 }, new Set()))
                .toBe('1 Project__c record in all');

        });

        it('writes a row\'s total and the run\'s total in the panel\'s words', () => {

            expect(PrerequisiteStepsText.describeStepTotal(1)).toBe('= 1 record');
            expect(PrerequisiteStepsText.describeStepTotal(6)).toBe('= 6 records');
            expect(PrerequisiteStepsText.describeRunTotal([{ objectApiName: 'Opportunity', recordCount: 1 }, { objectApiName: 'Task__c', recordCount: 6 }]))
                .toBe('Generate records makes 7 records in all: 1 Opportunity, 6 Task__c.');
            expect(PrerequisiteStepsText.describeRunTotal([{ objectApiName: 'Opportunity', recordCount: 1 }]))
                .toBe('Generate records makes 1 record in all: 1 Opportunity.');

        });

    });

    describe('readObjects', () => {

        it('keeps a well-formed graph as it is', () => {

            const objects = [ACCOUNT, treeObject('Quote', 0, [lookup('AccountId', 'Account'), lookup('Region__c', undefined, true), { fieldApiName: 'Pricebook2Id', referenceToObjectApiName: 'Pricebook2', isRequired: true }])];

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
