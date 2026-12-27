import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { FakerJSRecipeProcessor } from '../../FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor';
import { PythonTestHarness } from '../../RecipeYamlScalar/tests/mocks/PythonTestHarness';
import { FakerJSRecipeFakerService } from '../FakerJSRecipeFakerService/FakerJSRecipeFakerService';
import { SnowfakeryRecipeFakerService } from '../SnowfakeryRecipeFakerService/SnowfakeryRecipeFakerService';

jest.mock('vscode', () => ({}), { virtual: true });

/*
    Every standard field's value, as each backend writes it, is one Salesforce accepts on insert (#859):
    a Date field YYYY-MM-DD, a DateTime field ISO 8601 with a zone. faker-js once wrote CloseDate as a
    bare faker.date.between(...), whose value is JavaScript's "Wed Dec 16 2026 00:58:12 GMT+0000 (...)".

    faker-js runs through the real FakerJSRecipeProcessor. snowfakery is not installed in CI, so its
    date fields are rendered with Jinja and the real Faker, as RecipeFakerCatalog's contract does.
*/

const RECORD_COUNT = 5;

type StandardFieldValues = Record<string, Record<string, string>>;

// A STANDARD FIELD HAS NO <type> IN THE PROJECT, SO ITS NAME SAYS WHICH FORMAT IT TAKES
const DATE_FIELD_FORMAT_RULES: ReadonlyArray<{ formatName: string; isFieldOfFormat: (fieldApiName: string) => boolean; valuePattern: RegExp }> = [
    { formatName: 'ISO 8601 date and time with a zone', isFieldOfFormat: fieldApiName => /DateTime$/.test(fieldApiName), valuePattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?(Z|[+-]\d{2}:?\d{2})$/ },
    { formatName: 'YYYY-MM-DD', isFieldOfFormat: fieldApiName => /date$/i.test(fieldApiName), valuePattern: /^\d{4}-\d{2}-\d{2}$/ }
];

const JAVASCRIPT_DATE_TEXT_PATTERN = /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4} \d{2}:\d{2}:\d{2} GMT/;

function findDateFormatRule(fieldApiName: string) {
    return DATE_FIELD_FORMAT_RULES.find(rule => rule.isFieldOfFormat(fieldApiName));
}

function listDateFields(standardFieldValues: StandardFieldValues): Array<{ objectApiName: string; fieldApiName: string }> {
    return Object.entries(standardFieldValues).flatMap(([objectApiName, fieldValues]) =>
        Object.keys(fieldValues).filter(fieldApiName => findDateFormatRule(fieldApiName) !== undefined).map(fieldApiName => ({ objectApiName, fieldApiName })));
}

function findValuesSalesforceRefuses(objectApiName: string, generatedRecords: Array<Record<string, unknown>>): string[] {

    return generatedRecords.flatMap(generatedRecord => Object.entries(generatedRecord).flatMap(([fieldApiName, generatedValue]) => {
        const valueText = String(generatedValue).trim();
        const dateFormatRule = findDateFormatRule(fieldApiName);
        if ( dateFormatRule !== undefined && !dateFormatRule.valuePattern.test(valueText) ) {
            return [`${objectApiName}.${fieldApiName} gave ${JSON.stringify(valueText)}, which is not ${dateFormatRule.formatName}`];
        }
        return JAVASCRIPT_DATE_TEXT_PATTERN.test(valueText) ? [`${objectApiName}.${fieldApiName} gave ${JSON.stringify(valueText)}, a JavaScript date with no format`] : [];
    }));

}

function buildObjectRecipe(objectApiName: string, fieldValues: Record<string, string>): string {
    return [
        `- object: ${objectApiName}`,
        `  nickname: ${objectApiName}_NickName`,
        `  count: ${RECORD_COUNT}`,
        '  fields:',
        ...Object.entries(fieldValues).map(([fieldApiName, fieldValue]) => `    ${fieldApiName}: ${fieldValue}`),
        ''
    ].join('\n');
}

describe('standard date fields generate a value Salesforce accepts (#859)', () => {

    const fakerJsStandardFieldValues = new FakerJSRecipeFakerService().getOOTBObjectApiNameToFieldApiNameMap();
    const snowfakeryStandardFieldValues = new SnowfakeryRecipeFakerService().getOOTBObjectApiNameToFieldApiNameMap();

    test('both backends have standard date fields to check, Opportunity.CloseDate among them', () => {

        expect(listDateFields(fakerJsStandardFieldValues)).toContainEqual({ objectApiName: 'Opportunity', fieldApiName: 'CloseDate' });
        expect(listDateFields(fakerJsStandardFieldValues)).toContainEqual({ objectApiName: 'Event', fieldApiName: 'StartDateTime' });
        expect(listDateFields(snowfakeryStandardFieldValues)).toContainEqual({ objectApiName: 'Opportunity', fieldApiName: 'CloseDate' });

    });

    test.each(Object.keys(fakerJsStandardFieldValues))('faker-js: every %s standard field runs through the real recipe processor with no unformatted date', async (objectApiName) => {

        const temporaryFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'standard-date-fields-'));

        try {

            const recipeFilePath = path.join(temporaryFolderPath, 'recipe.yml');
            fs.writeFileSync(recipeFilePath, buildObjectRecipe(objectApiName, fakerJsStandardFieldValues[objectApiName]));

            const generatedJson = await new FakerJSRecipeProcessor().generateFakeDataBySelectedRecipeFile(recipeFilePath);
            const generatedRecords = ( JSON.parse(generatedJson) as Array<{ fields: Record<string, unknown> }> ).map(record => record.fields);

            expect(generatedRecords).toHaveLength(RECORD_COUNT);
            expect(findValuesSalesforceRefuses(objectApiName, generatedRecords)).toEqual([]);

        } finally {
            fs.rmSync(temporaryFolderPath, { recursive: true, force: true });
        }

    });

    PythonTestHarness.testRequiringModules('jinja2', 'faker')('snowfakery: every standard date field, rendered with Jinja and Faker, is in its format', () => {

        const dateFields = listDateFields(snowfakeryStandardFieldValues);
        const expressionsByField = Object.fromEntries(dateFields.map(({ objectApiName, fieldApiName }) => [`${objectApiName}.${fieldApiName}`, snowfakeryStandardFieldValues[objectApiName][fieldApiName]]));

        const renderedValuesByField = PythonTestHarness.runPython([
            'import json, sys, jinja2',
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
            'environment = jinja2.Environment(variable_start_string="${{", variable_end_string="}}", undefined=jinja2.StrictUndefined)',
            // SNOWFAKERY'S OWN date_between TAKES THE SAME BOUNDS AS Faker's
            'environment.globals.update(fake=SnowfakeryFake(), date_between=faker.date_between)',
            'expressions = json.load(sys.stdin)["expressionsByField"]',
            `print(json.dumps({name: [environment.from_string(expression).render() for _ in range(${RECORD_COUNT})] for name, expression in expressions.items()}))`
        ].join('\n'), { expressionsByField }) as Record<string, string[]>;

        const valuesSalesforceRefuses = dateFields.flatMap(({ objectApiName, fieldApiName }) =>
            findValuesSalesforceRefuses(objectApiName, renderedValuesByField[`${objectApiName}.${fieldApiName}`].map(renderedValue => ({ [fieldApiName]: renderedValue }))));

        expect(valuesSalesforceRefuses).toEqual([]);

    });

    test('the check fails a bare JavaScript date, in a date field and in any other', () => {

        const javascriptDateText = 'Wed Dec 16 2026 00:58:12 GMT+0000 (Coordinated Universal Time)';

        expect(findValuesSalesforceRefuses('Opportunity', [{ CloseDate: javascriptDateText, Name: javascriptDateText, StartDateTime: '2026-12-16' }])).toEqual([
            `Opportunity.CloseDate gave ${JSON.stringify(javascriptDateText)}, which is not YYYY-MM-DD`,
            `Opportunity.Name gave ${JSON.stringify(javascriptDateText)}, a JavaScript date with no format`,
            'Opportunity.StartDateTime gave "2026-12-16", which is not ISO 8601 date and time with a zone'
        ]);

    });

});
