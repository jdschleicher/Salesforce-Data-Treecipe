import * as matchers from 'jest-extended';
expect.extend(matchers);

jest.mock('vscode', () => ({ workspace: { workspaceFolders: undefined }, window: {} }), { virtual: true });

import { RECIPE_COCKPIT_FIELD_EXAMPLE_NO_BACKEND_REFUSAL, RecipeCockpitFieldExample } from '../RecipeCockpitFieldExample';
import { RecipeCockpitFakerValueGeneration } from '../RecipeCockpitFakerValueGeneration';
import { RecipeFakerCatalog } from '../../RecipeFakerCatalog/RecipeFakerCatalog';

/*
    One example value of a field (#718) and of a "Faker?" entry (#734), shared by the Treecipe and
    Adapter hosts. The run itself is RecipeCockpitFakerValueGeneration's; these tests stand it in.
*/

describe('RecipeCockpitFieldExample', () => {

    const URL_ENTRY = RecipeFakerCatalog.findEntry('internet.url')!;
    const alwaysWanted = () => true;

    test('runs the catalog\'s expression for the backend asked, never another, and answers the generated value', async () => {

        const generateSpy = jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords').mockResolvedValue({ records: [{ website__c: 'https://example.test' }] });

        const example = await RecipeCockpitFieldExample.exampleCatalogEntry(() => 'snowfakery', 'Account', 'Website__c', URL_ENTRY.entryId, alwaysWanted);

        expect(example).toEqual({ exampleText: 'https://example.test' });
        const [, fakerService, objectApiName, recordCount, recipeText] = generateSpy.mock.calls[0];
        expect([fakerService, objectApiName, recordCount]).toEqual(['snowfakery', 'Account', 1]);
        expect(recipeText).toContain('${{fake.url}}');
        expect(recipeText).not.toContain('faker.internet');

    });

    test.each([
        ['a backend that cannot be told', undefined, URL_ENTRY.entryId, RECIPE_COCKPIT_FIELD_EXAMPLE_NO_BACKEND_REFUSAL],
        ['an id the catalog does not list', 'faker-js' as const, 'internet.urlz', '"internet.urlz" is not a faker function this extension lists.']
    ])('refuses %s without a run', async (_description, fakerService, catalogEntryId, expectedRefusal) => {

        const generateSpy = jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords');

        expect(await RecipeCockpitFieldExample.exampleCatalogEntry(() => fakerService, 'Account', 'Website__c', catalogEntryId, alwaysWanted)).toEqual({ refusal: expectedRefusal });
        expect(generateSpy).not.toHaveBeenCalled();

    });

    test('answers nothing and runs nothing for a panel gone by its turn', async () => {

        const generateSpy = jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords');

        expect(await RecipeCockpitFieldExample.exampleCatalogEntry(() => 'faker-js', 'Account', 'Website__c', URL_ENTRY.entryId, () => false)).toBeUndefined();
        expect(generateSpy).not.toHaveBeenCalled();

    });

    test('cuts a backend\'s long refusal as an example is cut', async () => {

        jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords').mockResolvedValue({ refusal: 'x'.repeat(5000) });

        const example = await RecipeCockpitFieldExample.exampleCatalogEntry(() => 'faker-js', 'Account', 'Website__c', URL_ENTRY.entryId, alwaysWanted);

        expect(example).toHaveProperty('refusal');
        expect((example as { refusal: string }).refusal.length).toBeLessThan(5000);

    });

    test('refuses an object name the one-field recipe cannot be written for, without a run', async () => {

        const generateSpy = jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords');

        const example = await RecipeCockpitFieldExample.generateFieldExample('faker-js', 'Not An Object', 'Website__c', URL_ENTRY.expressions['faker-js']);

        expect(example).toHaveProperty('refusal');
        expect(generateSpy).not.toHaveBeenCalled();

    });

    test('reads the backend when the run\'s turn comes, not when it was asked', async () => {

        jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords').mockResolvedValue({ records: [{ Website__c: 'x' }] });
        const readFakerService = jest.fn().mockReturnValue('faker-js');

        const example = RecipeCockpitFieldExample.exampleCatalogEntry(readFakerService, 'Account', 'Website__c', URL_ENTRY.entryId, alwaysWanted);
        expect(readFakerService).not.toHaveBeenCalled();
        await example;
        expect(readFakerService).toHaveBeenCalledTimes(1);

    });

    test('runs one example at a time, in the order asked', async () => {

        const runOrder: string[] = [];
        let finishFirstRun: () => void = () => undefined;
        jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords').mockImplementation(async (_processor, _fakerService, objectApiName) => {
            runOrder.push(`start ${objectApiName}`);
            if ( objectApiName === 'Account' ) { await new Promise<void>(resolve => { finishFirstRun = resolve; }); }
            runOrder.push(`end ${objectApiName}`);
            return { records: [{ Website__c: objectApiName }] };
        });

        const firstExample = RecipeCockpitFieldExample.exampleCatalogEntry(() => 'faker-js', 'Account', 'Website__c', URL_ENTRY.entryId, alwaysWanted);
        const secondExample = RecipeCockpitFieldExample.exampleCatalogEntry(() => 'faker-js', 'Contact', 'Website__c', URL_ENTRY.entryId, alwaysWanted);
        await new Promise(resolve => setImmediate(resolve));
        expect(runOrder).toEqual(['start Account']);

        finishFirstRun();
        expect(await firstExample).toEqual({ exampleText: 'Account' });
        expect(await secondExample).toEqual({ exampleText: 'Contact' });
        expect(runOrder).toEqual(['start Account', 'end Account', 'start Contact', 'end Contact']);

    });

});
