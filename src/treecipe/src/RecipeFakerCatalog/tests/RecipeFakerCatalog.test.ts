import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';

import { FakerJSRecipeProcessor } from '../../FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor';
import { RecipeCockpitRecipeWriter } from '../../RecipeWriter/RecipeCockpitRecipeWriter';
import { PythonTestHarness } from '../../RecipeYamlScalar/tests/mocks/PythonTestHarness';
import { IRecipeFakerCatalogEntry, RecipeFakerBackend, RecipeFakerCatalog } from '../RecipeFakerCatalog';

jest.mock('vscode', () => ({}), { virtual: true });

/*
    The catalog contract (#734): every entry has both backends' expressions, each passes the writer's
    expression check that Save holds it to, and each generates a value every <type> it lists accepts.
    faker-js runs through the real FakerJSRecipeProcessor, from the one-object recipe the cockpit's
    examples run. snowfakery is not installed in CI, so its copy of the same recipe is read with PyYAML
    and each expression rendered with Jinja and the real Faker, as ConstrainedExpressionGeneration does;
    the "fake" below reads an attribute as a call, as snowfakery's own does.
*/

const RECORD_COUNT = 20;
const OBJECT_API_NAME = 'Catalog__c';

// WHAT A VALUE OF EACH <type> LOOKS LIKE; A TYPE AN ENTRY LISTS WITH NO RULE HERE FAILS THE CONTRACT
const FIELD_TYPE_VALUE_RULES: Readonly<Record<string, { isValueOfType: (value: string) => boolean; reason: string }>> = {
    Text: { isValueOfType: value => value.trim() !== '' && value.length <= 255, reason: 'is not 1 to 255 characters' },
    TextArea: { isValueOfType: value => value.trim() !== '' && value.length <= 255, reason: 'is not 1 to 255 characters' },
    LongTextArea: { isValueOfType: value => value.trim() !== '' && value.length <= 131072, reason: 'is empty or longer than a long text area holds' },
    Html: { isValueOfType: value => value.trim() !== '' && value.length <= 131072, reason: 'is empty or longer than a rich text area holds' },
    Email: { isValueOfType: value => /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(value), reason: 'is not an email address' },
    Url: { isValueOfType: value => /^(https?:\/\/)?[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:\d+)?(\/\S*)?$/.test(value) && value.length <= 255, reason: 'is not a URL' },
    Phone: { isValueOfType: value => /^[0-9+().\-\sx]+$/.test(value) && value.replace(/\D/g, '').length >= 7 && value.length <= 40, reason: 'is not a phone number' },
    Number: { isValueOfType: value => /^-?\d+(\.\d+)?$/.test(value), reason: 'is not a number' },
    Currency: { isValueOfType: value => /^-?\d+(\.\d{1,2})?$/.test(value), reason: 'is not an amount with at most two decimal places' },
    Percent: { isValueOfType: value => /^-?\d+(\.\d+)?$/.test(value), reason: 'is not a number' },
    Date: { isValueOfType: value => /^\d{4}-\d{2}-\d{2}$/.test(value), reason: 'is not YYYY-MM-DD' },
    DateTime: { isValueOfType: value => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?(Z|[+-]\d{2}:?\d{2})$/.test(value), reason: 'is not an ISO 8601 date and time with a zone' },
    Checkbox: { isValueOfType: value => value === 'true' || value === 'false', reason: 'is not true or false' }
};

const fieldApiNameOf = (entryIndex: number) => `Entry_${entryIndex}__c`;

function buildCatalogRecipe(backend: RecipeFakerBackend): string {

    const recipeBuild = RecipeCockpitRecipeWriter.buildUpdaterValueRecipe(OBJECT_API_NAME, RECORD_COUNT, RecipeFakerCatalog.entries.map((entry, entryIndex) => ({
        fieldApiName: fieldApiNameOf(entryIndex),
        valueText: RecipeCockpitRecipeWriter.toFixedValueScalar({ value: entry.expressions[backend], kind: 'expression' })
    })));
    if ( recipeBuild.isBuilt === false ) {
        throw new Error(recipeBuild.refusal);
    }
    return recipeBuild.recipeText;

}

function findValuesNotOfType(generatedRecords: Array<Record<string, unknown>>): string[] {

    return RecipeFakerCatalog.entries.flatMap((entry, entryIndex) => generatedRecords.flatMap(generatedRecord => {
        const generatedValue = String(generatedRecord[fieldApiNameOf(entryIndex)]);
        return entry.fieldTypes
            .filter(fieldType => !FIELD_TYPE_VALUE_RULES[fieldType].isValueOfType(generatedValue))
            .map(fieldType => `${entry.entryId} gave ${JSON.stringify(generatedValue)}, which ${FIELD_TYPE_VALUE_RULES[fieldType].reason} for a ${fieldType} field`);
    }));

}

describe('RecipeFakerCatalog, the catalog contract (#734)', () => {

    test('holds about eighty entries with unique ids, both backends\' expressions, at least one <type> it has a rule for, and keywords', () => {

        const entryIds = RecipeFakerCatalog.entries.map(entry => entry.entryId);

        expect(RecipeFakerCatalog.entries.length).toBeGreaterThanOrEqual(80);
        expect(new Set(entryIds).size).toBe(entryIds.length);
        RecipeFakerCatalog.entries.forEach(entry => {
            expect([entry.entryId, entry.label.trim() !== '', entry.category.trim() !== '']).toEqual([entry.entryId, true, true]);
            expect([entry.entryId, entry.expressions['faker-js'].startsWith('${{faker.'), entry.expressions.snowfakery.startsWith('${{')]).toEqual([entry.entryId, true, true]);
            expect([entry.entryId, entry.expressions.snowfakery.includes('faker.')]).toEqual([entry.entryId, false]);
            expect(entry.fieldTypes.length).toBeGreaterThan(0);
            entry.fieldTypes.forEach(fieldType => expect([entry.entryId, fieldType, fieldType in FIELD_TYPE_VALUE_RULES]).toEqual([entry.entryId, fieldType, true]));
            expect(entry.keywords.length).toBeGreaterThan(0);
            entry.keywords.forEach(keyword => expect([entry.entryId, keyword]).toEqual([entry.entryId, RecipeFakerCatalog.splitNameIntoWords(keyword).join(' ')]));
        });

    });

    test('covers every type the issue names', () => {

        ['Text', 'TextArea', 'Email', 'Phone', 'Url', 'Number', 'Currency', 'Percent', 'Date', 'DateTime', 'Checkbox'].forEach(fieldType => {
            expect([fieldType, RecipeFakerCatalog.listEntriesForField({ fieldType, fieldApiName: 'X__c' }).length > 0]).toEqual([fieldType, true]);
        });

    });

    test('every expression passes the check Save holds an expression to, so a pick is never refused for its shape', () => {

        RecipeFakerCatalog.entries.forEach(entry => {
            (['faker-js', 'snowfakery'] as RecipeFakerBackend[]).forEach(backend => {
                expect([entry.entryId, backend, RecipeCockpitRecipeWriter.checkConstrainedExpression(entry.expressions[backend])]).toEqual([entry.entryId, backend, undefined]);
            });
        });

    });

    test('is frozen: an entry, its expressions, types and keywords cannot be changed', () => {

        const firstEntry = RecipeFakerCatalog.entries[0];

        expect(Object.isFrozen(RecipeFakerCatalog.entries)).toBeTrue();
        expect(Object.isFrozen(firstEntry)).toBeTrue();
        expect(Object.isFrozen(firstEntry.expressions)).toBeTrue();
        expect(Object.isFrozen(firstEntry.fieldTypes)).toBeTrue();
        expect(Object.isFrozen(firstEntry.keywords)).toBeTrue();

    });

    test('faker-js: every expression runs through the real recipe processor and gives a value of each type it lists', async () => {

        const temporaryFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'faker-catalog-'));

        try {

            const recipeFilePath = path.join(temporaryFolderPath, 'recipe.yml');
            fs.writeFileSync(recipeFilePath, buildCatalogRecipe('faker-js'));

            const generatedJson = await new FakerJSRecipeProcessor().generateFakeDataBySelectedRecipeFile(recipeFilePath);
            const generatedRecords = ( JSON.parse(generatedJson) as Array<{ fields: Record<string, unknown> }> ).map(record => record.fields);

            expect(generatedRecords).toHaveLength(RECORD_COUNT);
            expect(findValuesNotOfType(generatedRecords)).toEqual([]);

        } finally {
            fs.rmSync(temporaryFolderPath, { recursive: true, force: true });
        }

    });

    test('snowfakery: the recipe loads in js-yaml with each expression as one string, as written', () => {

        const fields = ( yaml.load(buildCatalogRecipe('snowfakery')) as Array<{ fields: Record<string, unknown> }> )[0].fields;

        RecipeFakerCatalog.entries.forEach((entry, entryIndex) => expect(fields[fieldApiNameOf(entryIndex)]).toBe(entry.expressions.snowfakery));

    });

    PythonTestHarness.testRequiringModules('yaml', 'jinja2', 'faker')('snowfakery: every expression, read with PyYAML and rendered with Jinja and Faker, gives a value of each type it lists', () => {

        const generatedRecords = PythonTestHarness.runPython([
            'import json, random, sys, yaml, jinja2',
            'from faker import Faker',
            'faker = Faker()',
            'class FakeCall:',
            '    def __init__(self, method):',
            '        self.method = method',
            '    def __call__(self, *arguments, **keywordArguments):',
            '        return self.method(*arguments, **keywordArguments)',
            '    def __str__(self):',
            '        return str(self.method())',
            'class SnowfakeryFake:',
            '    def __getattr__(self, name):',
            '        return FakeCall(getattr(faker, name))',
            'environment = jinja2.Environment(block_start_string="${%", block_end_string="%}", variable_start_string="${{", variable_end_string="}}", undefined=jinja2.StrictUndefined)',
            // SNOWFAKERY'S random_choice PICKS ONE OF ITS ARGUMENTS
            'environment.globals.update(fake=SnowfakeryFake(), random_choice=lambda *options: random.choice(options))',
            'recipe = yaml.safe_load(json.load(sys.stdin)["recipeText"])[0]',
            'templates = {name: environment.from_string(value) for name, value in recipe["fields"].items()}',
            'print(json.dumps([{name: template.render() for name, template in templates.items()} for _ in range(recipe["count"])]))'
        ].join('\n'), { recipeText: buildCatalogRecipe('snowfakery') }) as Array<Record<string, unknown>>;

        expect(generatedRecords).toHaveLength(RECORD_COUNT);
        expect(findValuesNotOfType(generatedRecords)).toEqual([]);

    });

    test('the contract fails an entry missing a backend, or listing a <type> its expression cannot fill', () => {

        const emailEntry = RecipeFakerCatalog.findEntry('internet.email') as IRecipeFakerCatalogEntry;
        const generatedEmailRecords = [{ [fieldApiNameOf(RecipeFakerCatalog.entries.indexOf(emailEntry))]: 'not an email' }];
        const otherFieldsFilled = RecipeFakerCatalog.entries.map((entry, entryIndex) => [fieldApiNameOf(entryIndex), entry.fieldTypes.includes('Date') ? '2026-01-31' : '2026-01-31T09:30:00Z'] as const);

        expect(findValuesNotOfType([{ ...Object.fromEntries(otherFieldsFilled), ...generatedEmailRecords[0] }])).toContain('internet.email gave "not an email", which is not an email address for a Email field');
        expect(RecipeCockpitRecipeWriter.checkConstrainedExpression(undefined as unknown as string)).toBe('is not one "${{ ... }}" expression.');

    });

});
