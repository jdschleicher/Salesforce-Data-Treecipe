import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import * as vscode from 'vscode';

// vscode.workspace.fs READS THE REAL FILE SYSTEM: THE GENERATE TREECIPE PIPELINE READS THE MOCK METADATA THROUGH IT
jest.mock('vscode', () => {
    const realFs = jest.requireActual('fs');
    const realPath = jest.requireActual('path');
    const toUri = (fsPath: string) => ({ scheme: 'file', fsPath: fsPath, path: fsPath });
    return {
        workspace: {
            workspaceFolders: undefined,
            getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }),
            fs: {
                readDirectory: async (directoryUri: { fsPath: string }) => {
                    try {
                        return realFs.readdirSync(directoryUri.fsPath, { withFileTypes: true })
                            .map((entry: { name: string; isDirectory: () => boolean }) => [entry.name, entry.isDirectory() ? 2 : 1]);
                    } catch {
                        return [];
                    }
                },
                readFile: async (fileUri: { fsPath: string }) => realFs.readFileSync(fileUri.fsPath)
            }
        },
        env: { openExternal: jest.fn() },
        window: {
            createWebviewPanel: jest.fn(),
            createQuickPick: jest.fn(),
            withProgress: jest.fn(),
            showWarningMessage: jest.fn(),
            showInformationMessage: jest.fn(),
            showErrorMessage: jest.fn(),
            showQuickPick: jest.fn(),
            showTextDocument: jest.fn(),
            createOutputChannel: jest.fn(),
            createStatusBarItem: jest.fn().mockImplementation(() => ({ text: '', show: jest.fn(), dispose: jest.fn() }))
        },
        commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
        ViewColumn: { One: 1 },
        StatusBarAlignment: { Left: 1, Right: 2 },
        ProgressLocation: { Notification: 15, Window: 10 },
        ConfigurationTarget: { Workspace: 2 },
        FileType: { Directory: 2, File: 1, SymbolicLink: 64 },
        ThemeIcon: jest.fn(),
        Uri: {
            file: toUri,
            parse: (uriText: string) => toUri(uriText.replace(/^file:\/\//, '')),
            joinPath: (baseUri: { fsPath: string }, ...segments: string[]) => toUri(realPath.join(baseUri.fsPath, ...segments))
        }
    };
}, { virtual: true });

jest.mock('@salesforce/core', () => ({
    AuthInfo: { listAllAuthorizations: jest.fn() },
    StateAggregator: { clearInstance: jest.fn() },
    Org: { create: jest.fn() },
    SfError: class SfError extends Error {}
}));

import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { RecipeFakerServiceFactory } from '../../FakerRecipeProcessor/RecipeFakerServiceFactory';
import { DatasetSourceService, IDatasetSourceAdaptation } from '../../DatasetSourceService/DatasetSourceService';
import { DirectoryProcessor } from '../../DirectoryProcessingService/DirectoryProcessor';
import { FakerJSRecipeProcessor } from '../../FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor';
import { IRecipeFakerService } from '../../RecipeFakerService.ts/IRecipeFakerService';
import { FakerJSRecipeFakerService } from '../../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService';
import { SnowfakeryRecipeFakerService } from '../../RecipeFakerService.ts/SnowfakeryRecipeFakerService/SnowfakeryRecipeFakerService';
import { PythonTestHarness } from '../../RecipeYamlScalar/tests/mocks/PythonTestHarness';
import { IAdaptedRunRequest, RecipeCockpitAdaptedDataset } from '../RecipeCockpitAdaptedDataset';
import { IAdaptedRecipeAddedObject, IAdaptedRecipeField, RecipeCockpitRecipeWriter } from '../../RecipeWriter/RecipeCockpitRecipeWriter';
import { REFERENCE_ID_REQUIRED_TODO } from '../../RelationshipService/ReferenceIdRequiredTodo';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitDatasetOrigin } from '../RecipeCockpitDatasetOrigin';
import {
    RECIPE_COCKPIT_DATASET_NO_RECORDS_INSERT_REASON,
    RECIPE_COCKPIT_DATASET_NO_RECORDS_NOTE,
    RECIPE_COCKPIT_DATASET_UPDATE_STATUS_LABELS
} from '../RecipeCockpitDatasetsTabConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { RecipeCockpitTreeHistory } from '../RecipeCockpitTreeHistory';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';

const MOCK_OBJECTS_PATH = path.join(__dirname, '..', '..', 'DirectoryProcessingService', 'tests', 'mocks', 'MockSalesforceMetadataDirectory', 'objects');
const NESTED_RECIPE_PATH = path.join(__dirname, 'mocks', 'recipeWriter', 'recipe-fakerjs-nested--RelationshipTree_1.yml');
const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const HISTORY_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const TREE_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';

const ADAPTED_COMMENT = '# ADAPTED 2026-10-25 -- qa';
const ADAPTED_AT = new Date(Date.UTC(2026, 9, 25, 14, 30, 5));

async function generateRecipeTexts(createFakerService: () => IRecipeFakerService): Promise<string[]> {

    jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockImplementation(createFakerService);
    jest.spyOn(ConfigurationService, 'getCustomRelationshipMappings').mockReturnValue({});
    jest.spyOn(ConfigurationService, 'getCustomCompoundAddressFields').mockReturnValue([]);

    const objectInfoWrapper = await new DirectoryProcessor().processAllObjectsAndRelationships(vscode.Uri.file(MOCK_OBJECTS_PATH));
    return objectInfoWrapper.RecipeFiles.map(recipeFile => recipeFile.content);

}

// EVERY DISTINCT object.field THE FILE WRITES, AS THE ADAPTER WOULD LIST IT HAD IT UPDATED EVERY ONE WITH THE RECIPE'S OWN VALUE
function listRecipeValueFields(recipeText: string): IAdaptedRecipeField[] {
    const seen = new Set<string>();
    return RecipeCockpitRecipeWriter.scanRecipeObjects(RecipeCockpitRecipeWriter.splitRecipeLines(recipeText).lines)
        .flatMap(scannedObject => scannedObject.fields.map(scannedField => ({ objectApiName: scannedObject.objectApiName, fieldApiName: scannedField.fieldApiName })))
        .filter(({ objectApiName, fieldApiName }) => {
            const fieldKey = `${objectApiName}.${fieldApiName}`;
            return seen.has(fieldKey) ? false : ( seen.add(fieldKey), true );
        })
        .map(({ objectApiName, fieldApiName }) => ({ objectApiName, fieldApiName, valueText: '"replaced"', isRecipeValue: true as const }));
}

type LoadedObject = { object: string; fields: Record<string, unknown> | null; friends?: LoadedObject[] };
const flattenLoaded = (loadedObjects: LoadedObject[]): LoadedObject[] => loadedObjects.flatMap(loadedObject => [loadedObject, ...flattenLoaded(loadedObject.friends ?? [])]);

const buildAdapted = (recipeText: string, adaptedFields: IAdaptedRecipeField[]) => {
    const adaptedRecipe = RecipeCockpitRecipeWriter.buildAdaptedRecipe(recipeText, adaptedFields, ADAPTED_COMMENT);
    if ( 'refusal' in adaptedRecipe ) {
        throw new Error(adaptedRecipe.refusal.message);
    }
    return adaptedRecipe;
};

const ONE_OBJECT_RECIPE = [
    '- object: Account',
    '  nickname: Account_NickName',
    '  count: 2',
    '  fields:',
    '    Name: ${{ faker.company.name() }}',
    '    Description: |',
    '                    ${{ faker.lorem.paragraph() }}',
    '    Site: "${{ faker.lorem.word() }}',
    '        }}"',
    '    Phone: ${{ faker.phone.number() }} # TODO keep',
    ''
].join('\n');

describe('the Treecipe Adapter\'s adapted data set and recipe (#448)', () => {

    describe('RecipeCockpitRecipeWriter.buildAdaptedRecipe', () => {

        it('marks the recipe\'s own value at the end of its field line and writes any other value as one line, every other line byte for byte', () => {

            const adaptedRecipe = buildAdapted(ONE_OBJECT_RECIPE, [
                { objectApiName: 'Account', fieldApiName: 'Name', valueText: '"${{ faker.company.name() }}"', isRecipeValue: true },
                { objectApiName: 'Account', fieldApiName: 'Phone', valueText: '"555 # 1234"' }
            ]);

            expect(adaptedRecipe.markedLineCount).toBe(2);
            expect(adaptedRecipe.recipeText.split('\n')).toEqual([
                '- object: Account',
                '  nickname: Account_NickName',
                '  count: 2',
                '  fields:',
                `    Name: \${{ faker.company.name() }} ${ADAPTED_COMMENT}`,
                '    Description: |',
                '                    ${{ faker.lorem.paragraph() }}',
                '    Site: "${{ faker.lorem.word() }}',
                '        }}"',
                `    Phone: "555 # 1234" ${ADAPTED_COMMENT}`,
                ''
            ]);

        });

        it('keeps a "#" in a value as text: the mark sits after a separating space, outside the quoted scalar', () => {

            const adaptedRecipe = buildAdapted(ONE_OBJECT_RECIPE, [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"Acme # 1 \\"best\\""' }]);
            const [loadedAccount] = yaml.load(adaptedRecipe.recipeText) as LoadedObject[];

            expect(adaptedRecipe.recipeText).toContain(`    Name: "Acme # 1 \\"best\\"" ${ADAPTED_COMMENT}\n`);
            expect(loadedAccount.fields?.Name).toBe('Acme # 1 "best"');

        });

        it('puts the mark of a block scalar on its field line, where YAML takes a comment, and the value loads as before', () => {

            const adaptedRecipe = buildAdapted(ONE_OBJECT_RECIPE, [{ objectApiName: 'Account', fieldApiName: 'Description', valueText: '"${{ faker.lorem.paragraph() }}"', isRecipeValue: true }]);

            expect(adaptedRecipe.recipeText).toContain(`    Description: | ${ADAPTED_COMMENT}\n                    \${{ faker.lorem.paragraph() }}\n`);
            expect((yaml.load(adaptedRecipe.recipeText) as LoadedObject[])[0].fields?.Description).toBe((yaml.load(ONE_OBJECT_RECIPE) as LoadedObject[])[0].fields?.Description);

        });

        it('writes the recipe\'s own value as one line when its quoted scalar runs past the field line, where a mark would be text', () => {

            const adaptedRecipe = buildAdapted(ONE_OBJECT_RECIPE, [{ objectApiName: 'Account', fieldApiName: 'Site', valueText: '"${{ faker.lorem.word() }}"', isRecipeValue: true }]);

            expect(adaptedRecipe.recipeText).toContain(`    Site: "\${{ faker.lorem.word() }}" ${ADAPTED_COMMENT}\n    Phone:`);
            expect((yaml.load(adaptedRecipe.recipeText) as LoadedObject[])[0].fields?.Site).toBe('${{ faker.lorem.word() }}');

        });

        it('inserts an org-only field, marked, at the end of every occurrence\'s fields at its own depth', () => {

            const nestedRecipe = fs.readFileSync(NESTED_RECIPE_PATH, 'utf8');
            const contactOccurrences = RecipeCockpitRecipeWriter.scanRecipeObjects(RecipeCockpitRecipeWriter.splitRecipeLines(nestedRecipe).lines).filter(scannedObject => scannedObject.objectApiName === 'Contact');
            expect(contactOccurrences.length).toBeGreaterThan(0);

            const adaptedRecipe = buildAdapted(nestedRecipe, [{ objectApiName: 'Contact', fieldApiName: 'Loyalty_Tier__c', valueText: '"Gold"', isOrgOnly: true }]);
            const insertedLines = adaptedRecipe.recipeText.split('\n').filter(recipeLine => recipeLine.includes('Loyalty_Tier__c'));

            expect(insertedLines).toHaveLength(contactOccurrences.length);
            insertedLines.forEach(insertedLine => expect(insertedLine).toMatch(new RegExp(`^( {4})+Loyalty_Tier__c: "Gold" ${ADAPTED_COMMENT}$`)));
            flattenLoaded(yaml.load(adaptedRecipe.recipeText) as LoadedObject[])
                .filter(loadedObject => loadedObject.object === 'Contact')
                .forEach(loadedContact => expect(loadedContact.fields?.Loyalty_Tier__c).toBe('Gold'));
            // NOTHING BUT THE INSERTED LINES
            expect(adaptedRecipe.recipeText.split('\n').filter(recipeLine => !recipeLine.includes('Loyalty_Tier__c')).join('\n')).toBe(nestedRecipe);

        });

        it('keeps CRLF endings and a missing final newline, inserting two org-only fields in the order given', () => {

            const crlfRecipe = '- object: Account\r\n  nickname: Account_NickName\r\n  fields:\r\n    Name: ${{ faker.company.name() }}';
            const adaptedRecipe = buildAdapted(crlfRecipe, [
                { objectApiName: 'Account', fieldApiName: 'First__c', valueText: '1', isOrgOnly: true },
                { objectApiName: 'Account', fieldApiName: 'Second__c', valueText: 'true', isOrgOnly: true }
            ]);

            expect(adaptedRecipe.recipeText).toBe(`- object: Account\r\n  nickname: Account_NickName\r\n  fields:\r\n    Name: \${{ faker.company.name() }}\r\n    First__c: 1 ${ADAPTED_COMMENT}\r\n    Second__c: true ${ADAPTED_COMMENT}`);

        });

        it.each([
            ['a comment that is not the mark', [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"x"' }], '# ADAPTED today', 'invalid-adapted-comment'],
            ['no field', [], ADAPTED_COMMENT, 'no-adapted-fields'],
            ['a field the recipe lacks', [{ objectApiName: 'Account', fieldApiName: 'Gone__c', valueText: '"x"' }], ADAPTED_COMMENT, 'field-not-found'],
            ['an org-only field the recipe has', [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"x"', isOrgOnly: true as const }], ADAPTED_COMMENT, 'field-already-exists'],
            ['a value on two lines', [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"x"\n    Evil: 1' }], ADAPTED_COMMENT, 'invalid-value'],
            ['a value with a line break only PyYAML sees', [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"x - object: Evil"' }], ADAPTED_COMMENT, 'invalid-value'],
            ['a field listed twice', [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"x"' }, { objectApiName: 'Account', fieldApiName: 'Name', valueText: '"y"' }], ADAPTED_COMMENT, 'duplicate-field'],
            ['a name that is not an api name', [{ objectApiName: 'Account', fieldApiName: 'Na me', valueText: '"x"' }], ADAPTED_COMMENT, 'invalid-field-api-name'],
            ['an object name that is not an api name', [{ objectApiName: 'Acc ount', fieldApiName: 'Name', valueText: '"x"' }], ADAPTED_COMMENT, 'invalid-object-api-name'],
            ['a field of an object the recipe lacks', [{ objectApiName: 'Case', fieldApiName: 'Subject', valueText: '"x"' }], ADAPTED_COMMENT, 'object-not-found']
        ])('refuses %s', (_description, adaptedFields, adaptedComment, expectedReason) => {

            const adaptedRecipe = RecipeCockpitRecipeWriter.buildAdaptedRecipe(ONE_OBJECT_RECIPE, adaptedFields as IAdaptedRecipeField[], adaptedComment);
            expect('refusal' in adaptedRecipe && adaptedRecipe.refusal.reason).toBe(expectedReason);

        });

        it('refuses an org-only field on an object the recipe lacks, or on an occurrence with no fields: block', () => {

            const noFieldsRecipe = '- object: Case\n  nickname: Case_NickName\n  count: 1\n';
            const missingObject = RecipeCockpitRecipeWriter.buildAdaptedRecipe(ONE_OBJECT_RECIPE, [{ objectApiName: 'Case', fieldApiName: 'Subject', valueText: '"x"', isOrgOnly: true }], ADAPTED_COMMENT);
            const noFieldsBlock = RecipeCockpitRecipeWriter.buildAdaptedRecipe(noFieldsRecipe, [{ objectApiName: 'Case', fieldApiName: 'Subject', valueText: '"x"', isOrgOnly: true }], ADAPTED_COMMENT);

            expect('refusal' in missingObject && missingObject.refusal.reason).toBe('object-not-found');
            expect('refusal' in noFieldsBlock && noFieldsBlock.refusal.reason).toBe('fields-block-not-found');

        });

        it.each([
            ['another object count', (scannedObjects: any[]) => [...scannedObjects, scannedObjects[0]]],
            ['other field names', (scannedObjects: any[]) => scannedObjects.map(scannedObject => ({ ...scannedObject, fields: scannedObject.fields.slice(1) }))],
            ['a field line that no longer ends with the mark', (scannedObjects: any[]) => scannedObjects.map(scannedObject => ({ ...scannedObject, fields: scannedObject.fields.map((scannedField: any) => ({ ...scannedField, startIndex: 0 })) }))]
        ])('refuses a result that does not read back: %s', (_description, alterScan) => {

            const realScan = RecipeCockpitRecipeWriter.scanRecipeObjects.bind(RecipeCockpitRecipeWriter);
            jest.spyOn(RecipeCockpitRecipeWriter, 'scanRecipeObjects')
                .mockImplementationOnce(lines => realScan(lines))
                .mockImplementationOnce(lines => alterScan(realScan(lines)));

            const adaptedRecipe = RecipeCockpitRecipeWriter.buildAdaptedRecipe(ONE_OBJECT_RECIPE, [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"x"' }], ADAPTED_COMMENT);
            expect('refusal' in adaptedRecipe && adaptedRecipe.refusal.reason).toBe('unsupported-field-layout');

        });

        it('builds the mark from a date and an org label held to characters no parser or template reads', () => {

            expect(RecipeCockpitRecipeWriter.buildAdaptedComment('2026-10-25', 'qa-sandbox.1@example.com')).toBe('# ADAPTED 2026-10-25 -- qa-sandbox.1@example.com');
            expect(RecipeCockpitRecipeWriter.buildAdaptedComment('2026-10-25', 'my "org" ${{x}}\n- object: Evil')).toBe('# ADAPTED 2026-10-25 -- my__org_____x___-_object__Evil');
            expect(RecipeCockpitRecipeWriter.buildAdaptedComment('2026-10-25', '')).toBe('# ADAPTED 2026-10-25 -- _');

        });

    });

    describe.each([
        ['faker-js', () => new FakerJSRecipeFakerService()],
        ['snowfakery', () => new SnowfakeryRecipeFakerService()]
    ] as const)('every field Generate Treecipe writes with the %s backend', (_backend, createFakerService) => {

        it('marks every field\'s line, the file still loads with the same values, and nothing else changes', async () => {

            const recipeTexts = await generateRecipeTexts(createFakerService);
            expect(recipeTexts.length).toBeGreaterThan(0);

            recipeTexts.forEach(recipeText => {

                const adaptedFields = listRecipeValueFields(recipeText);
                const adaptedRecipe = buildAdapted(recipeText, adaptedFields);
                const adaptedFieldKeys = new Set(adaptedFields.map(adaptedField => `${adaptedField.objectApiName}.${adaptedField.fieldApiName}`));

                RecipeCockpitRecipeWriter.scanRecipeObjects(RecipeCockpitRecipeWriter.splitRecipeLines(adaptedRecipe.recipeText).lines).forEach(scannedObject => {
                    scannedObject.fields
                        .filter(scannedField => adaptedFieldKeys.has(`${scannedObject.objectApiName}.${scannedField.fieldApiName}`))
                        .forEach(scannedField => expect(adaptedRecipe.recipeText.split('\n')[scannedField.startIndex]).toEndWith(` ${ADAPTED_COMMENT}`));
                });

                // A FIELD WHOSE OWN LINES COULD NOT CARRY THE MARK IS WRITTEN AS THE ONE LINE OF ITS VALUE; EVERY OTHER LOADS AS IT DID
                const loadedBefore = flattenLoaded(yaml.load(recipeText) as LoadedObject[]);
                const loadedAfter = flattenLoaded(yaml.load(adaptedRecipe.recipeText) as LoadedObject[]);
                expect(loadedAfter.map(loadedObject => loadedObject.object)).toEqual(loadedBefore.map(loadedObject => loadedObject.object));
                loadedAfter.forEach((loadedObject, objectIndex) => {
                    Object.entries(loadedObject.fields ?? {}).forEach(([fieldApiName, fieldValue]) => {
                        expect([loadedBefore[objectIndex].fields?.[fieldApiName], 'replaced']).toContainEqual(fieldValue);
                    });
                });

            });

        });

    });

    describe('the adapted recipe generates', () => {

        const FAKER_JS_RECIPE = [
            '- object: Account',
            '  nickname: Account_NickName',
            '  count: 3',
            '  fields:',
            '    Name: ${{ faker.company.name() }}',
            '    Description: |',
            '                    ${{ faker.string.alpha({ length: 4, casing: "upper" }) }}',
            ''
        ].join('\n');

        const adaptFields = (recipeText: string, expression: string) => buildAdapted(recipeText, [
            { objectApiName: 'Account', fieldApiName: 'Name', valueText: '"Acme # 1"' },
            { objectApiName: 'Account', fieldApiName: 'Description', valueText: `"${expression}"`, isRecipeValue: true },
            { objectApiName: 'Account', fieldApiName: 'Region__c', valueText: '"West"', isOrgOnly: true }
        ]).recipeText;

        it('with faker-js, through the real recipe processor, every adapted line marked', async () => {

            const adaptedRecipeText = adaptFields(FAKER_JS_RECIPE, '${{ faker.string.alpha({ length: 4, casing: "upper" }) }}');
            expect(adaptedRecipeText.split('\n').filter(recipeLine => recipeLine.endsWith(ADAPTED_COMMENT))).toHaveLength(3);
            const temporaryFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'adapted-recipe-'));

            try {
                const recipeFilePath = path.join(temporaryFolderPath, 'recipe-adapted-20261025-143005.yml');
                fs.writeFileSync(recipeFilePath, adaptedRecipeText);
                const records = JSON.parse(await new FakerJSRecipeProcessor().generateFakeDataBySelectedRecipeFile(recipeFilePath)) as Array<{ fields: Record<string, unknown> }>;

                expect(records).toHaveLength(3);
                records.forEach(record => {
                    expect(record.fields.Name).toBe('Acme # 1');
                    expect(String(record.fields.Description).trim()).toMatch(/^[A-Z]{4}$/);
                    expect(record.fields.Region__c).toBe('West');
                });
            } finally {
                fs.rmSync(temporaryFolderPath, { recursive: true, force: true });
            }

        });

        PythonTestHarness.testRequiringModules('yaml', 'jinja2', 'faker')('with snowfakery, read with PyYAML and rendered with Jinja and Faker', () => {

            const snowfakeryRecipe = FAKER_JS_RECIPE.replace('faker.company.name()', 'fake.company').replace('faker.string.alpha({ length: 4, casing: "upper" })', 'fake.pystr(min_chars=4, max_chars=4)');
            const adaptedRecipeText = adaptFields(snowfakeryRecipe, '${{ fake.pystr(min_chars=4, max_chars=4) }}');

            const values = PythonTestHarness.runPython([
                'import json, sys, yaml, jinja2',
                'from faker import Faker',
                'environment = jinja2.Environment(block_start_string="${%", block_end_string="%}", variable_start_string="${{", variable_end_string="}}")',
                'environment.globals.update(fake=Faker())',
                'request = json.load(sys.stdin)',
                'recipe = yaml.safe_load(request["recipeText"])[0]',
                'rendered = [{ name: environment.from_string(str(value)).render() for name, value in recipe["fields"].items() } for _ in range(recipe["count"])]',
                'print(json.dumps(rendered))'
            ].join('\n'), { recipeText: adaptedRecipeText }) as Array<Record<string, string>>;

            expect(values).toHaveLength(3);
            values.forEach(value => {
                expect(value.Name).toBe('Acme # 1');
                expect(value.Description.trim()).toMatch(/^[A-Za-z]{4}$/);
                expect(value.Region__c).toBe('West');
            });

        });

    });

    describe('an object the adapt run added (#725)', () => {

        const RECIPE = [
            '- object: Account',
            '  nickname: Account_NickName',
            '  count: 3',
            '  fields:',
            '    Name: ${{ faker.company.name() }}',
            '  friends:',
            '    - object: Contact',
            '      nickname: Contact_NickName',
            '      count: 1',
            '      fields:',
            '        LastName: ${{ faker.person.lastName() }}',
            '        AccountId: Account_NickName',
            ''
        ].join('\n');

        const visit = (overrides: Partial<IAdaptedRecipeAddedObject> = {}): IAdaptedRecipeAddedObject => ({
            objectApiName: 'Visit__c',
            recordCount: 4,
            lookup: { fieldApiName: 'Contact__c', parentObjectApiName: 'Contact' },
            fields: [{ fieldApiName: 'Notes__c', valueText: '"${{ faker.lorem.word() }}"' }, { fieldApiName: 'Minutes__c', valueText: '30' }],
            ...overrides
        });
        const addVisit = (recipeText: string, addedObject: IAdaptedRecipeAddedObject, adaptedFields: IAdaptedRecipeField[] = []) =>
            RecipeCockpitRecipeWriter.buildAdaptedRecipe(recipeText, adaptedFields, ADAPTED_COMMENT, [addedObject]);
        const addedText = (recipeText: string, addedObject: IAdaptedRecipeAddedObject, adaptedFields: IAdaptedRecipeField[] = []) => {
            const adaptedRecipe = addVisit(recipeText, addedObject, adaptedFields);
            if ( 'refusal' in adaptedRecipe ) { throw new Error(adaptedRecipe.refusal.message); }
            return adaptedRecipe.recipeText;
        };

        it('adds its block after the last line, every line of the recipe before it byte-identical, with the lookup naming the parent\'s nickname and each field line marked', () => {

            expect(addedText(RECIPE, visit())).toBe(RECIPE + [
                '',
                '# ADAPTED 2026-10-25 -- qa -- Visit__c, added under Contact',
                '- object: Visit__c',
                '  nickname: Visit__c_Adapter_NickName',
                '  count: 4',
                '  fields:',
                '    Contact__c: Contact_NickName # ADAPTED 2026-10-25 -- qa',
                '    Notes__c: "${{ faker.lorem.word() }}" # ADAPTED 2026-10-25 -- qa',
                '    Minutes__c: 30 # ADAPTED 2026-10-25 -- qa',
                ''
            ].join('\n'));

        });

        it('writes the lookup as the recipe\'s own TODO where the backend leaves it for the insert to fill, unmarked so the cockpit still finds it', () => {

            const recipeText = addedText(RECIPE, visit({ lookup: { fieldApiName: 'Contact__c', parentObjectApiName: 'Contact', todoText: REFERENCE_ID_REQUIRED_TODO } }));

            expect(recipeText).toContain(`\n    Contact__c: ${REFERENCE_ID_REQUIRED_TODO}\n`);

        });

        it('keeps the recipe\'s line ending, gives a last line without one its ending first, and marks the other adapted fields in the same file', () => {

            const windowsRecipe = RECIPE.replace(/\n/g, '\r\n').replace(/\r\n$/, '');
            const recipeText = addedText(windowsRecipe, visit(), [{ objectApiName: 'Account', fieldApiName: 'Name', valueText: '"Acme"' }]);

            expect(recipeText).toContain('    Name: "Acme" # ADAPTED 2026-10-25 -- qa\r\n');
            expect(recipeText).toContain('        AccountId: Account_NickName\r\n\r\n# ADAPTED 2026-10-25 -- qa -- Visit__c, added under Contact\r\n- object: Visit__c\r\n');
            expect(recipeText.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);

        });

        it.each([
            ['an object the recipe already has', visit({ objectApiName: 'Contact' }), 'duplicate-object'],
            ['an object name that is not an api name', visit({ objectApiName: 'Visit__c\n- object: Hack' }), 'invalid-object-api-name'],
            ['a parent the recipe does not have, when the lookup is its nickname', visit({ lookup: { fieldApiName: 'Case__c', parentObjectApiName: 'Case' } }), 'object-not-found'],
            ['a count that is not a whole number of one or more', visit({ recordCount: 0 }), 'invalid-value'],
            ['a field named twice', visit({ fields: [{ fieldApiName: 'Notes__c', valueText: '"a"' }, { fieldApiName: 'Notes__c', valueText: '"b"' }] }), 'invalid-field-api-name'],
            ['a field named as the lookup is', visit({ fields: [{ fieldApiName: 'Contact__c', valueText: '"a"' }] }), 'invalid-field-api-name'],
            ['a value of more than one line', visit({ fields: [{ fieldApiName: 'Notes__c', valueText: '"a"\n    Hack__c: 1' }] }), 'invalid-value'],
            ['a TODO text of more than one line', visit({ lookup: { fieldApiName: 'Contact__c', parentObjectApiName: 'Contact', todoText: 'x\n- object: Hack' } }), 'invalid-value']
        ] as Array<[string, IAdaptedRecipeAddedObject, string]>)('refuses %s', (_caseName, addedObject, refusalReason) => {

            const adaptedRecipe = addVisit(RECIPE, addedObject);

            expect('refusal' in adaptedRecipe && adaptedRecipe.refusal.reason).toBe(refusalReason);

        });

        it('keeps the block one object with exactly its fields when a value is a comment or is not YAML on its own', () => {

            const recipeText = addedText(RECIPE, visit({ fields: [{ fieldApiName: 'Notes__c', valueText: '### TODO' }, { fieldApiName: 'Minutes__c', valueText: '"[1,"' }] }));
            const scannedBlock = RecipeCockpitRecipeWriter.scanRecipeObjects(RecipeCockpitRecipeWriter.splitRecipeLines(recipeText).lines).at(-1)!;

            expect(scannedBlock.fields.map(scannedField => scannedField.fieldApiName)).toEqual(['Contact__c', 'Notes__c', 'Minutes__c']);
            expect((yaml.load(recipeText) as any[]).at(-1).fields).toEqual({ Contact__c: 'Contact_NickName', Notes__c: null, Minutes__c: '[1,' });

        });

        it('with faker-js, through the real recipe processor: the tree\'s records and the added object\'s, its lookup a Contact the run generated', async () => {

            const temporaryFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'adapted-recipe-added-'));

            try {
                const recipeFilePath = path.join(temporaryFolderPath, 'recipe-adapted-20261025-143005.yml');
                fs.writeFileSync(recipeFilePath, addedText(RECIPE, visit()));
                const records = JSON.parse(await new FakerJSRecipeProcessor().generateFakeDataBySelectedRecipeFile(recipeFilePath)) as Array<{ object: string; fields: Record<string, unknown> }>;
                const visits = records.filter(record => record.object === 'Visit__c');

                expect(records.filter(record => record.object === 'Account')).toHaveLength(3);
                expect(visits).toHaveLength(4);
                visits.forEach(visitRecord => {
                    // THE PROCESSOR READS THE NICKNAME AS A REFERENCE AND NAMES A CONTACT IT GENERATED
                    expect(String(visitRecord.fields.Contact__c)).toMatch(/^Contact_\w+_\d+$/);
                    expect(String(visitRecord.fields.Notes__c)).toMatch(/^\S+$/);
                    expect(visitRecord.fields.Minutes__c).toBe(30);
                });
            } finally {
                fs.rmSync(temporaryFolderPath, { recursive: true, force: true });
            }

        });

        PythonTestHarness.testRequiringModules('yaml', 'jinja2', 'faker')('with snowfakery, read with PyYAML and rendered with Jinja and Faker: the block is one more top-level object with a lookup left for the insert', () => {

            const snowfakeryRecipe = [
                '- object: Account',
                '  nickname: Account_NickName',
                '  count: 3',
                '  fields:',
                '    Name: ${{fake.company}}',
                '',
                '- object: Contact',
                '  nickname: Contact_NickName',
                '  count: 1',
                '  fields:',
                '    LastName: ${{fake.last_name}}',
                `    AccountId: ${REFERENCE_ID_REQUIRED_TODO}`,
                ''
            ].join('\n');
            const adaptedRecipeText = addedText(snowfakeryRecipe, visit({
                lookup: { fieldApiName: 'Contact__c', parentObjectApiName: 'Contact', todoText: REFERENCE_ID_REQUIRED_TODO },
                fields: [{ fieldApiName: 'Notes__c', valueText: '"${{ fake.pystr(min_chars=4, max_chars=4) }}"' }, { fieldApiName: 'Minutes__c', valueText: '30' }]
            }));

            const rendered = PythonTestHarness.runPython([
                'import json, sys, yaml, jinja2',
                'from faker import Faker',
                'environment = jinja2.Environment(block_start_string="${%", block_end_string="%}", variable_start_string="${{", variable_end_string="}}")',
                'environment.globals.update(fake=Faker())',
                'request = json.load(sys.stdin)',
                'recipe = yaml.safe_load(request["recipeText"])',
                'block = recipe[-1]',
                'values = [{ name: (None if value is None else environment.from_string(str(value)).render()) for name, value in block["fields"].items() } for _ in range(block["count"])]',
                'print(json.dumps({ "objects": [entry["object"] for entry in recipe], "nickname": block["nickname"], "values": values }))'
            ].join('\n'), { recipeText: adaptedRecipeText }) as { objects: string[]; nickname: string; values: Array<Record<string, string | null>> };

            expect(rendered.objects).toEqual(['Account', 'Contact', 'Visit__c']);
            expect(rendered.nickname).toBe('Visit__c_Adapter_NickName');
            expect(rendered.values).toHaveLength(4);
            rendered.values.forEach(value => {
                expect(value.Contact__c).toBeNull();
                expect(value.Notes__c).toMatch(/^[A-Za-z]{4}$/);
                expect(value.Minutes__c).toBe('30');
            });

        });

    });

    describe('RecipeCockpitAdaptedDataset.writeAdaptedRun', () => {

        let temporaryRoot: string;
        let workspaceRoot: string;

        const recipeFolderPath = () => path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', TREE_RUN_FOLDER_NAME, ACCOUNT_TREE_KEY);
        const recipeFilePath = () => path.join(recipeFolderPath(), `recipe--${ACCOUNT_TREE_KEY}-2026-09-20T10-00-00.yml`);
        const fakeDataSetsPath = () => path.join(workspaceRoot, 'treecipe', 'FakeDataSets');

        const ADAPTATION: Omit<IDatasetSourceAdaptation, 'adaptedRecipeFileName'> = {
            parentObjectApiName: 'Account',
            whereText: "Name LIKE 'A%'",
            orgUsername: 'qa@example.com.qa',
            updatedFieldsByObject: { Account: [{ fieldApiName: 'Legacy_Code__c' }, { fieldApiName: 'Region__c', isOrgOnly: true }] },
            addedObjectApiNames: [],
            insertedRecordIdsByObject: {}
        };

        const buildRequest = (requestChanges: Partial<IAdaptedRunRequest> = {}): IAdaptedRunRequest => ({
            workspaceRoot: workspaceRoot,
            fakeDataSetsFolderPath: fakeDataSetsPath(),
            generatedRecipesFolderPath: path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes'),
            recipeFilePath: recipeFilePath(),
            treeFolderName: ACCOUNT_TREE_KEY,
            fakerService: 'snowfakery',
            date: ADAPTED_AT,
            objects: [
                { objectApiName: 'Account', records: [
                    { attributes: { type: 'Account', url: '/x' }, Id: '001000000000000AAA', Legacy_Code__c: 'NEW-0', Region__c: 'West' },
                    { Id: 'not an id', Legacy_Code__c: 'dropped' }
                ] },
                { objectApiName: 'Contact', records: [{ Id: '003000000000000AAA', LastName: 'Kept', AccountId: '001000000000000AAA' }] }
            ],
            adaptedFields: [
                { objectApiName: 'Account', fieldApiName: 'Legacy_Code__c', valueText: '"${{fake.Word}}"', isRecipeValue: true },
                { objectApiName: 'Account', fieldApiName: 'Region__c', valueText: '"West"', isOrgOnly: true }
            ],
            adaptation: ADAPTATION,
            orgLabel: 'qa',
            ...requestChanges
        });

        const write = async (requestChanges: Partial<IAdaptedRunRequest> = {}) => {
            const adaptedRun = await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest(requestChanges));
            if ( 'refusal' in adaptedRun ) {
                throw new Error(adaptedRun.refusal);
            }
            return adaptedRun;
        };

        beforeEach(() => {
            temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-adapted-run-'));
            workspaceRoot = path.join(temporaryRoot, 'workspace');
            fs.cpSync(TREE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });
        });

        afterEach(() => {
            fs.rmSync(temporaryRoot, { recursive: true, force: true });
        });

        it('imports no vscode', () => {

            const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitAdaptedDataset.ts'), 'utf8');
            expect(source).not.toMatch(/from 'vscode'/);

        });

        it('writes the data set, its source and the adapted recipe, keyed by Id, and never writes the recipe', async () => {

            const recipeBefore = fs.readFileSync(recipeFilePath(), 'utf8');
            const adaptedRun = await write();

            expect(path.basename(adaptedRun.datasetFolderPath)).toBe(`${ACCOUNT_TREE_KEY}-adapted-20261025-143005`);
            expect(path.basename(adaptedRun.adaptedRecipeFilePath!)).toBe(`recipe--${ACCOUNT_TREE_KEY}-2026-09-20T10-00-00-adapted-20261025-143005.yml`);
            expect(adaptedRun.recipeRefusal).toBeUndefined();
            expect(fs.readFileSync(recipeFilePath(), 'utf8')).toBe(recipeBefore);

            const accountFile = JSON.parse(fs.readFileSync(path.join(adaptedRun.datasetFolderPath, 'DatasetFilesForCollectionsApi', 'collectionsApi-Account.json'), 'utf8'));
            expect(accountFile).toEqual({ allOrNone: true, records: [{ attributes: { type: 'Account', referenceId: 'Account_Reference_1__001000000000000AAA' }, Legacy_Code__c: 'NEW-0', Region__c: 'West' }] });

            const adaptedRecipe = fs.readFileSync(adaptedRun.adaptedRecipeFilePath!, 'utf8');
            expect(adaptedRecipe).toContain(`    Legacy_Code__c: \${{fake.Word}} ${ADAPTED_COMMENT}\n`);
            expect(adaptedRecipe).toContain(`    Region__c: "West" ${ADAPTED_COMMENT}\n`);

            const datasetSourceRead = DatasetSourceService.readDatasetSource(adaptedRun.datasetFolderPath, DatasetSourceService.findKnownRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes')));
            expect(datasetSourceRead.status).toBe('linked');
            expect(datasetSourceRead.datasetSource).toMatchObject({
                origin: 'adapt',
                recordCountsByObject: { Account: 1, Contact: 1 },
                generatedAt: ADAPTED_AT.toISOString(),
                adaptation: { ...ADAPTATION, adaptedRecipeFileName: path.basename(adaptedRun.adaptedRecipeFilePath!) }
            });

        });

        it('lays a saved record\'s new values over its loaded ones in one pass, writes compact JSON, and leaves out the Id, the attributes and a __proto__ key', async () => {

            const adaptedRun = await write({
                objects: [{
                    objectApiName: 'Account',
                    records: [
                        JSON.parse('{"attributes":{"type":"Account"},"Id":"001000000000000AAA","Legacy_Code__c":"OLD-0","__proto__":{"polluted":true}}'),
                        { Id: '001000000000000AAB', Legacy_Code__c: 'OLD-1' }
                    ],
                    newValuesByRecordId: new Map([['001000000000000AAA', { Legacy_Code__c: 'NEW-0', Region__c: 'West' }]])
                }]
            });
            const accountFileText = fs.readFileSync(path.join(adaptedRun.datasetFolderPath, 'DatasetFilesForCollectionsApi', 'collectionsApi-Account.json'), 'utf8');
            const accountRecords = JSON.parse(accountFileText).records;

            expect(accountFileText).not.toContain('\n');
            expect(accountRecords).toEqual([
                { attributes: { type: 'Account', referenceId: 'Account_Reference_1__001000000000000AAA' }, Legacy_Code__c: 'NEW-0', Region__c: 'West' },
                { attributes: { type: 'Account', referenceId: 'Account_Reference_2__001000000000000AAB' }, Legacy_Code__c: 'OLD-1' }
            ]);
            expect(({} as any).polluted).toBeUndefined();

        });

        it('lets an insert of the copy point a lookup at the new Id of a record in it, as a nickname is', async () => {

            const adaptedRun = await write();
            const contactFile = fs.readFileSync(path.join(adaptedRun.datasetFolderPath, 'DatasetFilesForCollectionsApi', 'collectionsApi-Contact.json'), 'utf8');

            const { CollectionsApiService } = jest.requireActual('../../CollectionsApiService/CollectionsApiService');
            const swapped = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(contactFile, { Account_Reference_1__001000000000000AAA: '001NEW000000000AAA' }));
            expect(swapped.records[0].AccountId).toBe('001NEW000000000AAA');

        });

        it('writes a run that left nothing in the org as an entry: its source, no record file and no adapted recipe (#810)', async () => {

            const adaptedRun = await write({
                isNothingLanded: true,
                adaptation: { ...ADAPTATION, updatedFieldsByObject: {}, branchRootObjectApiName: 'Account', runFiles: [{ kind: 'UpdateAttempts', fileName: '20261025-143005-before.json' }] }
            });

            expect(adaptedRun).toEqual({ isWritten: true, datasetFolderPath: path.join(fakeDataSetsPath(), `${ACCOUNT_TREE_KEY}-adapted-20261025-143005`), isNothingLanded: true });
            expect(fs.readdirSync(path.join(adaptedRun.datasetFolderPath, 'DatasetFilesForCollectionsApi'))).toEqual([]);
            expect(fs.readdirSync(path.join(adaptedRun.datasetFolderPath, 'BaseArtifactFiles')).sort()).toEqual(['datasetSource.json', `originalRecipe-${path.basename(recipeFilePath())}`]);
            expect(fs.readdirSync(recipeFolderPath()).filter(fileName => fileName.includes('-adapted-'))).toEqual([]);

            const datasetSource = DatasetSourceService.readDatasetSource(adaptedRun.datasetFolderPath, DatasetSourceService.findKnownRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes'))).datasetSource;
            expect(datasetSource.recordCountsByObject).toEqual({});
            expect(datasetSource.adaptation).toMatchObject({ adaptedRecipeFileName: null, branchRootObjectApiName: 'Account', runFiles: [{ kind: 'UpdateAttempts', fileName: '20261025-143005-before.json' }] });

        });

        it('takes "-2" for a second run in the same second, for the data set and the recipe beside the first', async () => {

            const firstRun = await write();
            const secondRun = await write();

            expect(path.basename(secondRun.datasetFolderPath)).toBe(`${path.basename(firstRun.datasetFolderPath)}-2`);
            expect(path.basename(secondRun.adaptedRecipeFilePath!)).toBe(`recipe--${ACCOUNT_TREE_KEY}-2026-09-20T10-00-00-adapted-20261025-143005-2.yml`);
            expect(DatasetSourceService.parseDatasetFolderName(path.basename(secondRun.datasetFolderPath))).toMatchObject({ collisionSuffix: 2 });

        });

        it('still writes the data set when the recipe cannot be adapted, and says why', async () => {

            const adaptedRun = await write({ adaptedFields: [{ objectApiName: 'Account', fieldApiName: 'Gone__c', valueText: '"x"' }] });

            expect(adaptedRun.adaptedRecipeFilePath).toBeUndefined();
            expect(adaptedRun.recipeRefusal).toBe('Account has no Gone__c line.');
            expect(JSON.parse(fs.readFileSync(path.join(adaptedRun.datasetFolderPath, 'BaseArtifactFiles', 'datasetSource.json'), 'utf8')).adaptation.adaptedRecipeFileName).toBeNull();

        });

        it('refuses a FakeDataSets folder outside the workspace or reached through a link, writing nothing', async () => {

            const outsideFolderPath = path.join(temporaryRoot, 'outside');
            fs.mkdirSync(outsideFolderPath);

            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest({ fakeDataSetsFolderPath: outsideFolderPath }))).toEqual({
                isWritten: false,
                refusal: 'the FakeDataSets folder is outside the workspace or reached through a link.'
            });

            fs.symlinkSync(outsideFolderPath, fakeDataSetsPath(), 'dir');
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest())).toMatchObject({ isWritten: false });

            // A LINK INSIDE THE WORKSPACE IS REFUSED TOO
            fs.rmSync(fakeDataSetsPath());
            fs.mkdirSync(path.join(workspaceRoot, 'elsewhere'));
            fs.symlinkSync(path.join(workspaceRoot, 'elsewhere'), fakeDataSetsPath(), 'dir');
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest())).toMatchObject({ isWritten: false });

            expect(fs.readdirSync(outsideFolderPath)).toEqual([]);
            expect(fs.readdirSync(path.join(workspaceRoot, 'elsewhere'))).toEqual([]);

        });

        it('refuses a recipe reached through a link, and never writes an adapted recipe over a file or link already there', async () => {

            const linkedRecipePath = path.join(recipeFolderPath(), 'linked.yml');
            fs.symlinkSync(recipeFilePath(), linkedRecipePath);
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest({ recipeFilePath: linkedRecipePath }))).toMatchObject({ isWritten: false, refusal: 'the card\'s recipe is outside the workspace or reached through a link.' });
            fs.rmSync(linkedRecipePath);

            const plantedTargetPath = path.join(temporaryRoot, 'planted.yml');
            fs.writeFileSync(plantedTargetPath, 'planted');
            fs.symlinkSync(plantedTargetPath, path.join(recipeFolderPath(), `recipe--${ACCOUNT_TREE_KEY}-2026-09-20T10-00-00-adapted-20261025-143005.yml`));

            const adaptedRun = await write();
            expect(adaptedRun.adaptedRecipeFilePath).toBeUndefined();
            expect(adaptedRun.recipeRefusal).toMatch(/could not be written beside the recipe; a copy is in the data set\.$/);
            expect(fs.readFileSync(plantedTargetPath, 'utf8')).toBe('planted');

        });

        it('refuses a recipe outside GeneratedRecipes, a recipe that cannot be read, and a FakeDataSets path that is a file', async () => {

            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest({ recipeFilePath: path.join(workspaceRoot, 'recipe.yml') }))).toEqual({ isWritten: false, refusal: 'the card\'s recipe is not in a GeneratedRecipes run folder.' });
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest({ recipeFilePath: path.join(recipeFolderPath(), 'gone.yml') }))).toEqual({ isWritten: false, refusal: 'the card\'s recipe could not be read.' });

            fs.writeFileSync(fakeDataSetsPath(), 'a file');
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest())).toMatchObject({ isWritten: false, refusal: 'the FakeDataSets folder is outside the workspace or reached through a link.' });

        });

        it('refuses when the data set folder cannot be made for another reason than a clash, or its files cannot all be written', async () => {

            const realMkdirSync = fs.mkdirSync;
            const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(((folderPath: fs.PathLike, options?: fs.MakeDirectoryOptions) => {
                if ( path.basename(String(folderPath)).includes('-adapted-') ) {
                    throw Object.assign(new Error('denied'), { code: 'EACCES' });
                }
                return realMkdirSync(folderPath, options);
            }) as typeof fs.mkdirSync);
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest())).toEqual({ isWritten: false, refusal: 'the data set folder could not be made inside the workspace.' });
            mkdirSpy.mockRestore();

            const realWriteFileSync = fs.writeFileSync;
            jest.spyOn(fs, 'writeFileSync').mockImplementation(((filePath: fs.PathOrFileDescriptor, ...rest: any[]) => {
                if ( String(filePath).endsWith('collectionsApi-Contact.json') ) {
                    throw new Error('disk full');
                }
                return (realWriteFileSync as any)(filePath, ...rest);
            }) as typeof fs.writeFileSync);
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest())).toEqual({ isWritten: false, refusal: `the files of ${ACCOUNT_TREE_KEY}-adapted-20261025-143005 could not all be written.` });
            // A HALF-WRITTEN FOLDER WOULD BE LISTED AS A DATA SET BY ITS NAME ALONE, SO IT IS GONE
            expect(fs.readdirSync(fakeDataSetsPath())).toEqual([]);

        });

        it('writes no adapted recipe for a recipe whose name an adapted name cannot be built from', async () => {

            const textRecipePath = path.join(recipeFolderPath(), 'recipe.txt');
            fs.copyFileSync(recipeFilePath(), textRecipePath);

            const adaptedRun = await write({ recipeFilePath: textRecipePath });
            expect(adaptedRun.adaptedRecipeFilePath).toBeUndefined();
            expect(adaptedRun.recipeRefusal).toBe('the adapted recipe\'s file name could not be built from the recipe\'s.');

        });

        it('refuses a tree folder name that is not a plain name, and an object name that is not an api name', async () => {

            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest({ treeFolderName: '../escape' }))).toMatchObject({ isWritten: false });
            expect(await RecipeCockpitAdaptedDataset.writeAdaptedRun(buildRequest({ objects: [{ objectApiName: '../Account', records: [] }] }))).toMatchObject({ isWritten: false });
            expect(fs.existsSync(fakeDataSetsPath())).toBe(false);

        });

    });

    describe('reading an adapted data set back', () => {

        let temporaryRoot: string;

        const validAdaptSource = () => ({
            ...DatasetSourceService.buildAdaptDatasetSource({ recipeRunFolderName: TREE_RUN_FOLDER_NAME, recipeTreeFolderName: ACCOUNT_TREE_KEY, recipeFileName: 'recipe.yml' }, 'faker-js', ADAPTED_AT.toISOString(), { Account: 1 }, {
                parentObjectApiName: 'Account',
                whereText: '',
                orgUsername: 'qa@example.com.qa',
                updatedFieldsByObject: { Account: [{ fieldApiName: 'Name' }] },
                addedObjectApiNames: ['Case'],
                insertedRecordIdsByObject: { Case: ['500000000000000AAA'] },
                adaptedRecipeFileName: null
            })
        });

        const readSource = (datasetSource: unknown) => {
            const datasetFolderPath = path.join(temporaryRoot, 'Tree-adapted-20261025-143005');
            fs.mkdirSync(path.join(datasetFolderPath, 'BaseArtifactFiles'), { recursive: true });
            fs.writeFileSync(path.join(datasetFolderPath, 'BaseArtifactFiles', 'datasetSource.json'), JSON.stringify(datasetSource));
            return DatasetSourceService.readDatasetSource(datasetFolderPath, [{ runFolderName: TREE_RUN_FOLDER_NAME, treeFolderNames: [ACCOUNT_TREE_KEY] }]);
        };

        beforeEach(() => {
            temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-adapted-source-'));
        });

        afterEach(() => {
            fs.rmSync(temporaryRoot, { recursive: true, force: true });
        });

        it('reads origin "adapt" with every adaptation field, its name-keyed maps without a prototype', () => {

            const datasetSourceRead = readSource(validAdaptSource());

            expect(datasetSourceRead.status).toBe('linked');
            expect(datasetSourceRead.datasetSource?.origin).toBe('adapt');
            expect(datasetSourceRead.datasetSource?.adaptation).toEqual(validAdaptSource().adaptation);
            expect(Object.getPrototypeOf(datasetSourceRead.datasetSource?.adaptation?.updatedFieldsByObject)).toBeNull();

        });

        it.each([
            ['no adaptation', (source: any) => { delete source.adaptation; }],
            ['an adaptation that is a list', (source: any) => { source.adaptation = []; }],
            ['a WHERE that is not text', (source: any) => { source.adaptation.whereText = 1; }],
            ['an updated field that is a bare name', (source: any) => { source.adaptation.updatedFieldsByObject.Account = ['Name']; }],
            ['an org-only mark that is not true', (source: any) => { source.adaptation.updatedFieldsByObject.Account[0].isOrgOnly = 'yes'; }],
            ['inserted Ids that are not a list of text', (source: any) => { source.adaptation.insertedRecordIdsByObject.Case = '500'; }],
            ['added objects that are not a list', (source: any) => { source.adaptation.addedObjectApiNames = 'Case'; }],
            ['an adapted recipe name that is a number', (source: any) => { source.adaptation.adaptedRecipeFileName = 3; }],
            ['no org username', (source: any) => { delete source.adaptation.orgUsername; }],
            ['an adaptation on a runFaker file', (source: any) => { source.origin = 'runFaker'; }]
        ])('reads %s as unreadable, never throwing', (_description, breakSource) => {

            const brokenSource = JSON.parse(JSON.stringify(validAdaptSource()));
            breakSource(brokenSource);

            expect(readSource(brokenSource).status).toBe('unreadable');

        });

        it.each([
            ['Tree-adapted-20261025-143005', { fakerService: null, timestamp: '2026-10-25T14-30-05', collisionSuffix: null, adaptedFromName: 'Tree' }],
            ['Account-thru-Case-adapted-20261025-143005-2', { fakerService: null, timestamp: '2026-10-25T14-30-05', collisionSuffix: 2, adaptedFromName: 'Account-thru-Case' }],
            ['dataset-fakerjs-2026-09-02T10-00-00-adapted-20261025-143005', { fakerService: null, timestamp: '2026-10-25T14-30-05', collisionSuffix: null, adaptedFromName: 'dataset-fakerjs-2026-09-02T10-00-00' }]
        ])('parses "%s"', (datasetFolderName, expectedDetail) => {

            expect(DatasetSourceService.parseDatasetFolderName(datasetFolderName)).toEqual(expectedDetail);

        });

        it.each(['-adapted-20261025-143005', 'Tree-adapted-20261399-143005', 'Tree-adapted-20261025-250000', 'Tree-adapted-20261025-143005-1', 'Tree-adapted-2026-10-25'])('does not parse "%s"', datasetFolderName => {

            expect(DatasetSourceService.parseDatasetFolderName(datasetFolderName)).toBeUndefined();

        });

        it('builds the folder name in UTC from a plain source name only', () => {

            expect(DatasetSourceService.buildAdaptedDatasetFolderName('Tree', ADAPTED_AT)).toBe('Tree-adapted-20261025-143005');
            expect(DatasetSourceService.buildAdaptedDatasetFolderName('a/b', ADAPTED_AT)).toBeUndefined();
            expect(DatasetSourceService.buildAdaptedDatasetFolderName('..', ADAPTED_AT)).toBeUndefined();

        });

    });

    describe('the tree history', () => {

        it('lists an adapted data set under its tree, newest first among the others, labelled adapted, its backend from its source', () => {

            const knownRecipeRuns = [{ runFolderName: TREE_RUN_FOLDER_NAME, treeFolderNames: [ACCOUNT_TREE_KEY] }];
            const adaptedSource = DatasetSourceService.buildAdaptDatasetSource({ recipeRunFolderName: TREE_RUN_FOLDER_NAME, recipeTreeFolderName: ACCOUNT_TREE_KEY, recipeFileName: 'recipe.yml' }, 'faker-js', ADAPTED_AT.toISOString(), { Account: 2 }, {
                parentObjectApiName: 'Account', whereText: '', orgUsername: 'qa', updatedFieldsByObject: {}, addedObjectApiNames: [], insertedRecordIdsByObject: {}, adaptedRecipeFileName: null
            });
            const linked = (datasetFolderName: string, datasetSource: any) => ({
                datasetFolderName: datasetFolderName,
                datasetFolderPath: datasetFolderName,
                folderNameDetail: DatasetSourceService.parseDatasetFolderName(datasetFolderName)!,
                source: { status: 'linked' as const, basis: 'recorded' as const, recipeRunFolderName: TREE_RUN_FOLDER_NAME, recipeTreeFolderName: ACCOUNT_TREE_KEY, datasetSource: datasetSource, reason: '' }
            });

            const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(knownRecipeRuns, [
                linked('dataset-2026-10-26T00-00-00', undefined),
                linked(`${ACCOUNT_TREE_KEY}-adapted-20261025-143005`, adaptedSource),
                linked('dataset-2026-10-01T00-00-00', undefined)
            ], [{ treeKey: ACCOUNT_TREE_KEY, folderName: ACCOUNT_TREE_KEY }], TREE_RUN_FOLDER_NAME);

            const datasets = historiesByTreeKey.get(ACCOUNT_TREE_KEY)!.datasets;
            expect(datasets.map(dataset => dataset.datasetFolderName)).toEqual(['dataset-2026-10-26T00-00-00', `${ACCOUNT_TREE_KEY}-adapted-20261025-143005`, 'dataset-2026-10-01T00-00-00']);
            expect(datasets[1]).toEqual({
                datasetFolderName: `${ACCOUNT_TREE_KEY}-adapted-20261025-143005`,
                generatedAtLabel: '2026-10-25 14:30:05 UTC',
                fakerService: 'faker-js',
                runFolderName: TREE_RUN_FOLDER_NAME,
                recordCounts: [{ objectApiName: 'Account', recordCount: 2 }],
                sourceKind: 'adapter'
            });
            expect(datasets[0].sourceKind).toBe('treecipe');

        });

        it('names where each data set came from (#810): the Adapter, a branch, both, or the Treecipe; and an Adapter run that left nothing as holding no records', () => {

            const CUSTOM_TREE_FOLDER_NAME = `custom-${ACCOUNT_TREE_KEY}`;
            const knownRecipeRuns = [{ runFolderName: TREE_RUN_FOLDER_NAME, treeFolderNames: [ACCOUNT_TREE_KEY, CUSTOM_TREE_FOLDER_NAME] }];
            const adaptedSource = (recordCountsByObject: Record<string, number>, branchRootObjectApiName?: string) => DatasetSourceService.buildAdaptDatasetSource(
                { recipeRunFolderName: TREE_RUN_FOLDER_NAME, recipeTreeFolderName: ACCOUNT_TREE_KEY, recipeFileName: 'recipe.yml' }, 'faker-js', ADAPTED_AT.toISOString(), recordCountsByObject, {
                    parentObjectApiName: 'Account', whereText: '', orgUsername: 'qa', updatedFieldsByObject: {}, addedObjectApiNames: [], insertedRecordIdsByObject: {}, adaptedRecipeFileName: null,
                    ...( branchRootObjectApiName ? { branchRootObjectApiName: branchRootObjectApiName } : {} )
                });
            const linked = (datasetFolderName: string, recipeTreeFolderName: string, datasetSource: any) => ({
                datasetFolderName: datasetFolderName,
                datasetFolderPath: datasetFolderName,
                folderNameDetail: DatasetSourceService.parseDatasetFolderName(datasetFolderName)!,
                source: { status: 'linked' as const, basis: 'recorded' as const, recipeRunFolderName: TREE_RUN_FOLDER_NAME, recipeTreeFolderName: recipeTreeFolderName, datasetSource: datasetSource, reason: '' }
            });

            const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(knownRecipeRuns, [
                linked(`${ACCOUNT_TREE_KEY}-adapted-20261025-143005`, ACCOUNT_TREE_KEY, adaptedSource({ Account: 2 })),
                linked(`${ACCOUNT_TREE_KEY}-adapted-20261024-143005`, ACCOUNT_TREE_KEY, adaptedSource({ Account: 2 }, 'Contact')),
                linked(`${ACCOUNT_TREE_KEY}-adapted-20261023-143005`, ACCOUNT_TREE_KEY, adaptedSource({ Account: 0, Contact: 0 })),
                linked('dataset-2026-10-02T00-00-00', CUSTOM_TREE_FOLDER_NAME, undefined),
                linked('dataset-2026-10-01T00-00-00', ACCOUNT_TREE_KEY, undefined)
            ], [{ treeKey: ACCOUNT_TREE_KEY, folderName: ACCOUNT_TREE_KEY }, { treeKey: CUSTOM_TREE_FOLDER_NAME, folderName: CUSTOM_TREE_FOLDER_NAME }], TREE_RUN_FOLDER_NAME, new Map(),
            (runFolderName, treeFolderName) => runFolderName === TREE_RUN_FOLDER_NAME && treeFolderName === CUSTOM_TREE_FOLDER_NAME);

            expect(historiesByTreeKey.get(ACCOUNT_TREE_KEY)!.datasets.map(dataset => [dataset.sourceKind, dataset.hasNoRecords])).toEqual([
                ['adapter', undefined],
                ['branchAdapter', undefined],
                ['adapter', true],
                ['treecipe', undefined]
            ]);
            expect(historiesByTreeKey.get(CUSTOM_TREE_FOLDER_NAME)!.datasets.map(dataset => [dataset.sourceKind, dataset.hasNoRecords])).toEqual([['branch', undefined]]);

            // A DATA SET WITH NO RECORDS IS LISTED, NAMED AND OPENED, BUT NEVER INSERTED: THE ROUTER'S ALLOW-LIST LEAVES IT OUT
            const allowLists = RecipeCockpitDrawnModel.buildEmptyTreeHistoryAllowLists();
            historiesByTreeKey.get(ACCOUNT_TREE_KEY)!.datasets.forEach(dataset => RecipeCockpitDrawnModel.addDatasetToAllowLists(allowLists, dataset));
            expect(allowLists.nameableDatasetFolderNames.has(`${ACCOUNT_TREE_KEY}-adapted-20261023-143005`)).toBe(true);
            expect(allowLists.insertableDatasetFolderNames.has(`${ACCOUNT_TREE_KEY}-adapted-20261023-143005`)).toBe(false);
            expect(allowLists.insertableDatasetFolderNames.has(`${ACCOUNT_TREE_KEY}-adapted-20261025-143005`)).toBe(true);

        });

        it('reads an adapted data set\'s backend from its run when it has no source file, and from nothing at all as snowfakery', () => {

            const knownRecipeRuns = [{ runFolderName: 'recipe-fakerjs-2026-09-20T10-00-00', treeFolderNames: [ACCOUNT_TREE_KEY] }, { runFolderName: TREE_RUN_FOLDER_NAME, treeFolderNames: [ACCOUNT_TREE_KEY] }];
            const listing = (datasetFolderName: string, source: any) => ({
                datasetFolderName: datasetFolderName,
                datasetFolderPath: datasetFolderName,
                folderNameDetail: DatasetSourceService.parseDatasetFolderName(datasetFolderName)!,
                source: source
            });

            const { historiesByTreeKey } = RecipeCockpitTreeHistory.groupTreeHistories(knownRecipeRuns, [
                listing(`${ACCOUNT_TREE_KEY}-adapted-20261025-143005`, { status: 'linked', basis: 'inferred', recipeRunFolderName: 'recipe-fakerjs-2026-09-20T10-00-00', recipeTreeFolderName: ACCOUNT_TREE_KEY, reason: '' }),
                listing(`${ACCOUNT_TREE_KEY}-adapted-20261024-143005`, { status: 'unknown', basis: 'inferred', recipeRunFolderName: null, recipeTreeFolderName: null, treeFolderNameHint: ACCOUNT_TREE_KEY, reason: '' })
            ], [{ treeKey: ACCOUNT_TREE_KEY, folderName: ACCOUNT_TREE_KEY }], TREE_RUN_FOLDER_NAME);

            expect(historiesByTreeKey.get(ACCOUNT_TREE_KEY)!.datasets.map(dataset => [dataset.fakerService, dataset.runFolderName, dataset.sourceKind])).toEqual([
                ['faker-js', 'recipe-fakerjs-2026-09-20T10-00-00', 'treecipe'],
                ['snowfakery', null, 'treecipe']
            ]);

        });

        it('never takes an adapted recipe for the tree\'s recipe', () => {

            const temporaryFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-adapted-tree-'));
            try {
                fs.writeFileSync(path.join(temporaryFolderPath, 'recipe--Tree.yml'), '');
                fs.writeFileSync(path.join(temporaryFolderPath, 'recipe--Tree-adapted-20261025-143005.yml'), '');
                fs.writeFileSync(path.join(temporaryFolderPath, 'recipe--Tree-adapted-20261025-143005-2.yml'), '');
                expect(RecipeCockpitTreeHistory.findTreeRecipeFilePath(temporaryFolderPath)).toBe(path.join(temporaryFolderPath, 'recipe--Tree.yml'));
                expect(RecipeCockpitModelBuild.collectRecipeFilePaths(temporaryFolderPath)).toEqual([path.join(temporaryFolderPath, 'recipe--Tree.yml')]);
            } finally {
                fs.rmSync(temporaryFolderPath, { recursive: true, force: true });
            }

            // NOR A FILE IN A TREE'S RunArtifacts FOLDER (#470), WHICH NEITHER READS AS A RECIPE OR A TREE
            const runFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-run-artifacts-tree-'));
            try {
                const treeFolderPath = path.join(runFolderPath, 'Tree');
                fs.mkdirSync(path.join(treeFolderPath, 'RunArtifacts', 'OrgOperations'), { recursive: true });
                fs.writeFileSync(path.join(treeFolderPath, 'recipe--Tree.yml'), '');
                fs.writeFileSync(path.join(treeFolderPath, 'RunArtifacts', 'recipe--Planted.yml'), '');
                fs.writeFileSync(path.join(treeFolderPath, 'RunArtifacts', 'OrgOperations', 'recipe--Planted.yml'), '');
                expect(RecipeCockpitTreeHistory.findTreeRecipeFilePath(treeFolderPath)).toBe(path.join(treeFolderPath, 'recipe--Tree.yml'));
                expect(RecipeCockpitModelBuild.collectRecipeFilePaths(runFolderPath)).toEqual([path.join(treeFolderPath, 'recipe--Tree.yml')]);
            } finally {
                fs.rmSync(runFolderPath, { recursive: true, force: true });
            }

            expect(RecipeCockpitAdaptedDataset.isAdaptedRecipeFileName('recipe--my-adapted-tree.yml')).toBe(false);
            expect(RecipeCockpitAdaptedDataset.isAdaptedRecipeFileName('recipe--Tree-adapted-20261025-143005.yaml')).toBe(true);

        });

    });

    describe('the panel script', () => {

        it('labels every row with where its data set came from, in text', () => {

            const recipe: IRecipeCockpitRecipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(
                RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes')),
                HISTORY_WORKSPACE_ROOT,
                TREE_RUN_FOLDER_NAME
            ).recipeViewModel;
            recipe.trees[1].history!.datasets[0].sourceKind = 'adapter';

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 3 });
            const leadCard = panel.treeCards()[1];
            panel.chooseTreeCard(leadCard);
            panel.openTab(leadCard, 'Previously Used Data Sets');
            const rows = panel.findAll(panel.tabPanelOf(leadCard, 'treeDatasets'), 'treeDataset');

            const sourceLabelOf = (rowElement: any) => panel.findAll(rowElement, 'treeDatasetSource').map((labelElement: any) => labelElement.textContent);
            expect(sourceLabelOf(rows[0])).toEqual([RecipeCockpitDatasetOrigin.findRule('adapter')!.label]);
            rows.slice(1).forEach((rowElement: any) => expect(sourceLabelOf(rowElement)).toEqual([RecipeCockpitDatasetOrigin.findRule('treecipe')!.label]));

        });

        it('says an Adapter update was an update, and draws a run that left no records with a note and an Insert that says why it is off (#810)', () => {

            const recipe: IRecipeCockpitRecipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(
                RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes')),
                HISTORY_WORKSPACE_ROOT,
                TREE_RUN_FOLDER_NAME
            ).recipeViewModel;
            const [updatedDataset, emptyDataset] = recipe.trees[1].history!.datasets;
            updatedDataset.sourceKind = 'branchAdapter';
            updatedDataset.lastInsert = { status: 'failed', attemptedAtLabel: '2026-10-26 10:00:00 UTC', orgLabel: 'qa', savedRecordCount: 0, failedRecordCount: 2, hasResultsFile: true, isAdapterUpdate: true };
            emptyDataset.sourceKind = 'adapter';
            emptyDataset.hasNoRecords = true;

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 3 });
            const leadCard = panel.treeCards()[1];
            panel.chooseTreeCard(leadCard);
            panel.openTab(leadCard, 'Previously Used Data Sets');
            const [updatedRow, emptyRow] = panel.findAll(panel.tabPanelOf(leadCard, 'treeDatasets'), 'treeDataset');

            expect(panel.findAll(updatedRow, 'treeDatasetSource')[0].textContent).toBe('Branch · Adapter');
            expect(panel.findAll(updatedRow, 'treeDatasetInsertStatusLabel').map((labelElement: any) => labelElement.textContent)).toEqual([RECIPE_COCKPIT_DATASET_UPDATE_STATUS_LABELS.failed]);
            expect(panel.findAll(updatedRow, 'treeDatasetInsert')[0].attributes.title).not.toBe(RECIPE_COCKPIT_DATASET_NO_RECORDS_INSERT_REASON);

            expect(panel.findAll(emptyRow, 'treeDatasetCounts')[0].textContent).toBe(RECIPE_COCKPIT_DATASET_NO_RECORDS_NOTE);
            const emptyInsertElement = panel.findAll(emptyRow, 'treeDatasetInsert')[0];
            expect([emptyInsertElement.disabled, emptyInsertElement.attributes.title]).toEqual([true, RECIPE_COCKPIT_DATASET_NO_RECORDS_INSERT_REASON]);

        });

    });

});
