jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RecipeCockpitAdapterPrerequisiteInsert } from '../RecipeCockpitAdapterPrerequisiteInsert';
import { IRecipeCockpitHeldPrerequisiteStep, RecipeCockpitAdapterState } from '../RecipeCockpitAdapterState';
import { SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';

/*
    The rules of the insert of an object with the parents it needs first (#751): the order of its
    steps, what every lookup must hold before anything is sent, and the swap of a new parent's
    referenceId for the Id the org gave it. The run itself -- parents first, the whole run rolled
    back -- is the Adapter journeys' (acceptance/AdapterJourneys.ts).
*/

type HeldRecords = NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>;

const ACCOUNT_IDS = ['001000000000001AAA', '001000000000002AAA'];
const heldRecords = { recordsByObjectApiName: new Map([['Account', ACCOUNT_IDS.map(accountId => ({ Id: accountId }))]]) } as unknown as HeldRecords;
const newRecord = (objectApiName: string, recordNumber: number, fields: Record<string, unknown>) => ({ attributes: { type: objectApiName, referenceId: `${objectApiName}_Adapter_Reference_${recordNumber}` }, ...fields });

const contactStep = (accountIds: unknown[] = ACCOUNT_IDS): IRecipeCockpitHeldPrerequisiteStep => ({
    objectApiName: 'Contact',
    countPerParent: 1,
    lookups: [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account', isNewParent: false }],
    columnFieldApiNames: ['AccountId', 'LastName'],
    records: accountIds.map((accountId, recordIndex) => newRecord('Contact', recordIndex + 1, { AccountId: accountId, LastName: `Okafor ${recordIndex + 1}` })),
    adaptedRecipeFields: []
});

const visitStep = (contactReferences: unknown[] = ['Contact_Adapter_Reference_1', 'Contact_Adapter_Reference_2']): IRecipeCockpitHeldPrerequisiteStep => ({
    objectApiName: 'Visit__c',
    countPerParent: 1,
    lookups: [{ fieldApiName: 'Contact__c', parentObjectApiName: 'Contact', isNewParent: true }, { fieldApiName: 'Account__c', parentObjectApiName: 'Account', isNewParent: false }],
    columnFieldApiNames: ['Contact__c', 'Account__c', 'Name'],
    records: contactReferences.map((contactReference, recordIndex) => newRecord('Visit__c', recordIndex + 1, { Contact__c: contactReference, Account__c: ACCOUNT_IDS[recordIndex % 2], Name: `Visit ${recordIndex + 1}` })),
    adaptedRecipeFields: []
});

describe('RecipeCockpitAdapterPrerequisiteInsert, the rules of inserting an object with the parents it needs first (#751)', () => {

    describe('listSteps', () => {

        it('lists each prerequisite, then the object they were generated for with every lookup of its own', () => {

            const visits = visitStep();
            const steps = RecipeCockpitAdapterPrerequisiteInsert.listSteps('Visit__c', {
                countPerParent: 1, columnFieldApiNames: visits.columnFieldApiNames, records: visits.records, adaptedRecipeFields: [],
                prerequisiteRun: { steps: [contactStep()], objectLookups: visits.lookups }
            });

            expect(steps.map(step => step.objectApiName)).toEqual(['Contact', 'Visit__c']);
            expect(steps[1]).toMatchObject({ lookups: visits.lookups, records: visits.records, columnFieldApiNames: ['Contact__c', 'Account__c', 'Name'] });

        });

        it('lists nothing for records generated without prerequisites: the one-object insert sends those', () => {

            expect(RecipeCockpitAdapterPrerequisiteInsert.listSteps('Contact', { countPerParent: 1, columnFieldApiNames: [], records: [], adaptedRecipeFields: [] })).toEqual([]);

        });

    });

    describe('findLookupReason', () => {

        const findReason = (steps: IRecipeCockpitHeldPrerequisiteStep[]) => RecipeCockpitAdapterPrerequisiteInsert.findLookupReason(steps, heldRecords);

        it('gives no reason when every lookup holds a loaded Id or the reference of a new record of a step before it', () => {

            expect(findReason([contactStep(), visitStep()])).toBeUndefined();

        });

        it('refuses a lookup to a loaded parent that is not an Id the load holds now, naming the object and the field', () => {

            expect(findReason([contactStep([ACCOUNT_IDS[0], '001000000000999AAA']), visitStep()])).toBe('a Contact record\'s AccountId is not the Id of a loaded Account record. Generate the records again.');
            expect(findReason([contactStep([ACCOUNT_IDS[0], null]), visitStep()])).toBe('a Contact record\'s AccountId is not the Id of a loaded Account record. Generate the records again.');

        });

        it('refuses a lookup to a new parent that names no record of an earlier step: one of a later step, of this step, or none', () => {

            const reason = 'a Visit__c record\'s Contact__c is not a new Contact record of this run. Generate the records again.';

            expect(findReason([contactStep(), visitStep(['Contact_Adapter_Reference_1', 'Contact_Adapter_Reference_3'])])).toBe(reason);
            expect(findReason([visitStep(), contactStep()])).toBe(reason);
            // A LOADED Id WHERE A REFERENCE GOES WOULD PUT THE RECORD UNDER A PARENT THE RUN DID NOT MAKE
            expect(findReason([contactStep(), visitStep([ACCOUNT_IDS[0], 'Contact_Adapter_Reference_2'])])).toBe(reason);

        });

    });

    describe('a lookup set to existing records the reader chose (#822)', () => {

        const PRICEBOOK_IDS = ['01s000000000001AAA', '01s000000000002AAA'];
        const chosenPricebooks = PRICEBOOK_IDS.map((recordId, index) => ({ recordId: recordId, name: `Price Book ${index + 1}` }));
        const quoteStep = (pricebookIds: unknown[] = PRICEBOOK_IDS): IRecipeCockpitHeldPrerequisiteStep => ({
            objectApiName: 'Quote',
            countPerParent: 1,
            lookups: [{ fieldApiName: 'Pricebook2Id', parentObjectApiName: 'Pricebook2', isNewParent: false, chosenParents: chosenPricebooks }],
            columnFieldApiNames: ['Pricebook2Id', 'Name'],
            records: pricebookIds.map((pricebookId, recordIndex) => newRecord('Quote', recordIndex + 1, { Pricebook2Id: pricebookId, Name: `Quote ${recordIndex + 1}` })),
            adaptedRecipeFields: []
        });

        it('takes a chosen record\'s Id for the lookup, though the load holds no record of that object', () => {

            expect(RecipeCockpitAdapterPrerequisiteInsert.findLookupReason([quoteStep()], heldRecords)).toBeUndefined();

        });

        it('refuses an Id that is not one of the records chosen for the lookup', () => {

            expect(RecipeCockpitAdapterPrerequisiteInsert.findLookupReason([quoteStep([PRICEBOOK_IDS[0], ACCOUNT_IDS[0]])], heldRecords))
                .toBe('a Quote record\'s Pricebook2Id is not one of the Pricebook2 records chosen for it. Generate the records again.');

        });

        it('asks the writing org whether every chosen record is still a record of the lookup\'s object, and names one that is not', async () => {

            const querySpy = jest.spyOn(SalesforceOrgService, 'queryExistingRecordIds').mockResolvedValue([PRICEBOOK_IDS[0].slice(0, 15)]);
            const connection = { query: jest.fn() };

            expect(await RecipeCockpitAdapterPrerequisiteInsert.findChosenParentReason([quoteStep()], connection as any, 'sandbox@example.com'))
                .toBe('the Pricebook2 record Price Book 2 chosen for Quote.Pricebook2Id is no longer a Pricebook2 record in sandbox@example.com. Choose its records again, then generate the records again.');
            expect(querySpy).toHaveBeenCalledWith(expect.anything(), 'Pricebook2', PRICEBOOK_IDS);

            querySpy.mockResolvedValue(PRICEBOOK_IDS);
            expect(await RecipeCockpitAdapterPrerequisiteInsert.findChosenParentReason([quoteStep()], connection as any, 'sandbox@example.com')).toBeUndefined();

        });

        it('asks nothing for steps with no chosen records, and never quotes an org\'s failure', async () => {

            const querySpy = jest.spyOn(SalesforceOrgService, 'queryExistingRecordIds').mockRejectedValue(new Error('INVALID_SESSION_ID secret detail'));

            expect(await RecipeCockpitAdapterPrerequisiteInsert.findChosenParentReason([contactStep(), visitStep()], { query: jest.fn() } as any, 'org')).toBeUndefined();
            expect(querySpy).not.toHaveBeenCalled();

            const reason = await RecipeCockpitAdapterPrerequisiteInsert.findChosenParentReason([quoteStep()], { query: jest.fn() } as any, 'sandbox@example.com');
            expect(reason).toBe('sandbox@example.com could not be asked whether the Pricebook2 records chosen for Quote.Pricebook2Id still exist. Try again.');

        });

        it('sends a step under chosen records as it is held: a chosen record is already an Id', () => {

            expect(RecipeCockpitAdapterPrerequisiteInsert.swapNewParentIds(quoteStep(), new Map())).toEqual(quoteStep().records);

        });

    });

    describe('swapNewParentIds', () => {

        const contactIds = new Map([['Contact', new Map([['Contact_Adapter_Reference_1', '003000000000001AAA'], ['Contact_Adapter_Reference_2', '003000000000002AAA']])]]);

        it('sends each lookup to a new parent as the Id the org gave it, leaves a loaded parent\'s Id and every other field as held, and does not change the held records', () => {

            const visits = visitStep();
            const sentRecords = RecipeCockpitAdapterPrerequisiteInsert.swapNewParentIds(visits, contactIds)!;

            expect(sentRecords.map(sentRecord => [sentRecord.Contact__c, sentRecord.Account__c, sentRecord.Name]))
                .toEqual([['003000000000001AAA', ACCOUNT_IDS[0], 'Visit 1'], ['003000000000002AAA', ACCOUNT_IDS[1], 'Visit 2']]);
            expect(sentRecords.map(sentRecord => (sentRecord.attributes as any).referenceId)).toEqual(['Visit__c_Adapter_Reference_1', 'Visit__c_Adapter_Reference_2']);
            expect(visits.records.map(record => record.Contact__c)).toEqual(['Contact_Adapter_Reference_1', 'Contact_Adapter_Reference_2']);

        });

        it('sends a step with no new parent as it is held', () => {

            expect(RecipeCockpitAdapterPrerequisiteInsert.swapNewParentIds(contactStep(), new Map())).toEqual(contactStep().records);

        });

        it('sends nothing when a parent was given no Id, rather than a record under a reference the org never saw', () => {

            expect(RecipeCockpitAdapterPrerequisiteInsert.swapNewParentIds(visitStep(), new Map([['Contact', new Map([['Contact_Adapter_Reference_1', '003000000000001AAA']])]]))).toBeUndefined();
            expect(RecipeCockpitAdapterPrerequisiteInsert.swapNewParentIds(visitStep(), new Map())).toBeUndefined();

        });

    });

});
