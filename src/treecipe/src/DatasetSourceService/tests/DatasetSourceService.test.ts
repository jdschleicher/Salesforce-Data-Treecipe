import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import * as matchers from 'jest-extended';
expect.extend(matchers);

import {
    DatasetSourceService,
    DATASET_COLLECTIONS_API_FOLDER_NAME,
    DATASET_SOURCE_API_NAME_PATTERN,
    DATASET_SOURCE_MAX_RECORD_TYPE_OBJECTS,
    DATASET_SOURCE_MAX_RECORD_TYPES_PER_OBJECT,
    DATASET_SOURCE_FILE_NAME,
    IDatasetSource,
    IKnownRecipeRun
} from '../DatasetSourceService';
import { SalesforceApiName } from '../../SalesforceApiName/SalesforceApiName';

const mockWorkspacePath = path.join(__dirname, 'mocks', 'workspace', 'treecipe');
const mockGeneratedRecipesPath = path.join(mockWorkspacePath, 'GeneratedRecipes');
const mockFakeDataSetsPath = path.join(mockWorkspacePath, 'FakeDataSets');

const fakerJsRunFolderName = 'recipe-fakerjs-2026-09-01T08-00-00';
const snowfakeryRunFolderName = 'recipe-2026-09-04T11-22-07';

const readFixture = (datasetFolderName: string) => DatasetSourceService.readDatasetSource(
    path.join(mockFakeDataSetsPath, datasetFolderName),
    DatasetSourceService.findKnownRecipeRuns(mockGeneratedRecipesPath)
);

describe('DatasetSourceService', () => {

    describe('the service boundary', () => {

        test('imports fs and path only, so it runs without vscode', () => {

            const serviceSource = fs.readFileSync(path.join(__dirname, '..', 'DatasetSourceService.ts'), 'utf8');
            const importedModules = [...serviceSource.matchAll(/from '([^']+)'/g)].map(importMatch => importMatch[1]);

            expect(importedModules).toEqual(['fs', 'path']);

        });

    });

    describe('isSafeFolderOrFileName', () => {

        test.each([
            ['recipe-fakerjs-2026-09-01T08-00-00', true],
            ['Account-thru-Contact', true],
            ['a..b', true],
            ['my..recipe.yml', true],
            ['..hidden', true],
            ['team..v2', true],
            ['', false],
            ['.', false],
            ['..', false],
            ['../../etc', false],
            ['a../b', false],
            ['run/tree', false],
            ['run\\tree', false]
        ])('given "%s", answers %s', (candidateName, expectedAnswer) => {

            expect(DatasetSourceService.isSafeFolderOrFileName(candidateName)).toBe(expectedAnswer);

        });

    });

    describe('resolveRecipeSourceNames', () => {

        test('given a recipe in a run tree folder, names the run, the tree and the file', () => {

            const recipeFilePath = path.join(mockGeneratedRecipesPath, fakerJsRunFolderName, 'Account-thru-Contact', 'recipe-fakerjs--Account-thru-Contact-2026-09-01T08-00-00.yml');

            expect(DatasetSourceService.resolveRecipeSourceNames(mockGeneratedRecipesPath, recipeFilePath)).toEqual({
                recipeRunFolderName: fakerJsRunFolderName,
                recipeTreeFolderName: 'Account-thru-Contact',
                recipeFileName: 'recipe-fakerjs--Account-thru-Contact-2026-09-01T08-00-00.yml'
            });

        });

        test('given a recipe directly under GeneratedRecipes, records null for the run and the tree', () => {

            const recipeFilePath = path.join(mockGeneratedRecipesPath, 'recipe-loose.yml');

            expect(DatasetSourceService.resolveRecipeSourceNames(mockGeneratedRecipesPath, recipeFilePath)).toEqual({
                recipeRunFolderName: null,
                recipeTreeFolderName: null,
                recipeFileName: 'recipe-loose.yml'
            });

        });

        test('given a recipe directly in a run folder, records the run and a null tree', () => {

            const recipeFilePath = path.join(mockGeneratedRecipesPath, snowfakeryRunFolderName, 'recipe.yml');

            expect(DatasetSourceService.resolveRecipeSourceNames(mockGeneratedRecipesPath, recipeFilePath)).toEqual({
                recipeRunFolderName: snowfakeryRunFolderName,
                recipeTreeFolderName: null,
                recipeFileName: 'recipe.yml'
            });

        });

        test('given a recipe with ".." inside its file and tree folder names, records those names', () => {

            const recipeFilePath = path.join(mockGeneratedRecipesPath, fakerJsRunFolderName, 'team..v2', 'my..recipe.yml');

            expect(DatasetSourceService.resolveRecipeSourceNames(mockGeneratedRecipesPath, recipeFilePath)).toEqual({
                recipeRunFolderName: fakerJsRunFolderName,
                recipeTreeFolderName: 'team..v2',
                recipeFileName: 'my..recipe.yml'
            });

        });

        test('given a recipe named with ".." directly under GeneratedRecipes, records null for the run and the tree', () => {

            const recipeFilePath = path.join(mockGeneratedRecipesPath, 'my..recipe.yml');

            expect(DatasetSourceService.resolveRecipeSourceNames(mockGeneratedRecipesPath, recipeFilePath)).toEqual({
                recipeRunFolderName: null,
                recipeTreeFolderName: null,
                recipeFileName: 'my..recipe.yml'
            });

        });

        test('given a recipe outside GeneratedRecipes, throws rather than recording a path', () => {

            const recipeFilePath = path.join(mockWorkspacePath, 'elsewhere', 'recipe.yml');

            expect(() => DatasetSourceService.resolveRecipeSourceNames(mockGeneratedRecipesPath, recipeFilePath))
                .toThrow('is not inside the GeneratedRecipes folder');

        });

        test('given a name shaped like a command link on a refused path, the error names no part of the path', () => {

            const commandLinkFileName = '[Fix recipe](command:workbench.action.terminal.sendSequence?%7B%22text%22%3A%22x%22%7D).yml';
            const recipeFilePath = path.join(mockWorkspacePath, 'elsewhere', 'a..b', commandLinkFileName);

            let thrownMessage = '';
            try {
                DatasetSourceService.resolveRecipeSourceNames(mockGeneratedRecipesPath, recipeFilePath);
            } catch (thrownError) {
                thrownMessage = (thrownError as Error).message;
            }

            expect(thrownMessage).toContain('is not inside the GeneratedRecipes folder');
            expect(thrownMessage).not.toContain('command:');
            expect(thrownMessage).not.toContain('a..b');
            expect(thrownMessage).not.toContain('elsewhere');

        });

    });

    describe('countRecordsByObject', () => {

        test('counts the transformed Collections API records of each object', () => {

            const collectionsApiContentBySObject = new Map<string, { records?: unknown }>([
                ['Account', { records: [{}, {}] }],
                ['Contact', { records: [{}, {}, {}] }],
                ['Case', {}]
            ]);

            expect(DatasetSourceService.countRecordsByObject(collectionsApiContentBySObject)).toEqual({
                Account: 2,
                Contact: 3,
                Case: 0
            });

        });

        test('given an object named __proto__, keeps its count as an own key', () => {

            const recordCountsByObject = DatasetSourceService.countRecordsByObject(new Map([['__proto__', { records: [{}, {}] }]]));

            expect(Object.prototype.hasOwnProperty.call(recordCountsByObject, '__proto__')).toBeTrue();
            expect(recordCountsByObject['__proto__']).toBe(2);
            expect(JSON.parse(JSON.stringify(recordCountsByObject))).toEqual(JSON.parse('{"__proto__":2}'));

        });

    });

    describe('writeDatasetSourceFile', () => {

        let temporaryDirectoryPath: string;

        beforeEach(() => {
            temporaryDirectoryPath = fs.mkdtempSync(path.join(os.tmpdir(), 'dataset-source-'));
        });

        afterEach(() => {
            fs.rmSync(temporaryDirectoryPath, { recursive: true, force: true });
        });

        test.each([
            ['faker-js' as const],
            ['snowfakery' as const]
        ])('given %s, writes a file the reader type-checks back to the same source', (fakerService) => {

            const datasetSource = DatasetSourceService.buildDatasetSource(
                { recipeRunFolderName: null, recipeTreeFolderName: null, recipeFileName: 'recipe-loose.yml' },
                fakerService,
                '2026-09-02T10:00:00.000Z',
                { Lead: 4 }
            );

            const writtenFilePath = DatasetSourceService.writeDatasetSourceFile(temporaryDirectoryPath, datasetSource);

            expect(path.basename(writtenFilePath)).toBe(DATASET_SOURCE_FILE_NAME);
            expect(Object.keys(JSON.parse(fs.readFileSync(writtenFilePath, 'utf8')))).toEqual([
                'schemaVersion',
                'origin',
                'recipeRunFolderName',
                'recipeTreeFolderName',
                'recipeFileName',
                'fakerService',
                'generatedAt',
                'recordCountsByObject'
            ]);
            expect(DatasetSourceService.typeCheckDatasetSource(JSON.parse(fs.readFileSync(writtenFilePath, 'utf8')))).toEqual(datasetSource);

        });

        test('writes the createInOrg source a Create records, which the reader links to its tree', () => {

            const generatedRecipesFolderPath = path.join(temporaryDirectoryPath, 'GeneratedRecipes');
            fs.mkdirSync(path.join(generatedRecipesFolderPath, 'recipe-2026-09-20T10-00-00', 'Account-thru-Contact'), { recursive: true });

            const datasetSource = DatasetSourceService.buildCreateInOrgDatasetSource(
                { recipeRunFolderName: 'recipe-2026-09-20T10-00-00', recipeTreeFolderName: 'Account-thru-Contact', recipeFileName: 'recipe--Account-thru-Contact.yml' },
                'snowfakery',
                '2026-09-21T10:00:00.000Z',
                { Contact: 2 },
                'qa@example.com.qa',
                'Contact',
                ['003000000000001AAA', '003000000000002AAA']
            );

            const datasetFolderPath = path.join(temporaryDirectoryPath, 'dataset-2026-09-21T10-00-00');
            const baseArtifactsFolderPath = path.join(datasetFolderPath, 'BaseArtifactFiles');
            fs.mkdirSync(baseArtifactsFolderPath, { recursive: true });
            DatasetSourceService.writeDatasetSourceFile(baseArtifactsFolderPath, datasetSource);

            const readResult = DatasetSourceService.readDatasetSource(datasetFolderPath, DatasetSourceService.findKnownRecipeRuns(generatedRecipesFolderPath));

            expect(datasetSource).toMatchObject({ origin: 'createInOrg', orgUsername: 'qa@example.com.qa', createdObjectApiName: 'Contact', createdRecordIds: ['003000000000001AAA', '003000000000002AAA'] });
            expect(readResult).toMatchObject({ status: 'linked', recipeTreeFolderName: 'Account-thru-Contact', datasetSource: datasetSource });

        });

    });

    describe('parseDatasetFolderName', () => {

        test.each([
            ['dataset-2026-09-04T12-00-00', { fakerService: 'snowfakery', timestamp: '2026-09-04T12-00-00', collisionSuffix: null }],
            ['dataset-fakerjs-2026-09-02T10-00-00', { fakerService: 'faker-js', timestamp: '2026-09-02T10-00-00', collisionSuffix: null }],
            ['dataset-fakerjs-2026-09-02T10-00-00-2', { fakerService: 'faker-js', timestamp: '2026-09-02T10-00-00', collisionSuffix: 2 }],
            ['dataset-2026-09-02T10-00-00-13', { fakerService: 'snowfakery', timestamp: '2026-09-02T10-00-00', collisionSuffix: 13 }]
        ])('given "%s", reads its faker service, timestamp and suffix', (datasetFolderName, expectedDetail) => {

            expect(DatasetSourceService.parseDatasetFolderName(datasetFolderName)).toEqual(expectedDetail);

        });

        test.each([
            'notADataset',
            'dataset-2026-09-02T10-00-00-1',
            'dataset-2026-09-02T10-00-00-02',
            'dataset-2026-09-02',
            'recipe-2026-09-04T11-22-07'
        ])('given "%s", is not a data set folder', (datasetFolderName) => {

            expect(DatasetSourceService.parseDatasetFolderName(datasetFolderName)).toBeUndefined();

        });

    });

    describe('findKnownRecipeRuns', () => {

        test('lists every run folder with its tree folders, and nothing that is not a run', () => {

            expect(DatasetSourceService.findKnownRecipeRuns(mockGeneratedRecipesPath)).toEqual([
                { runFolderName: snowfakeryRunFolderName, treeFolderNames: ['Case-ONLY'] },
                { runFolderName: fakerJsRunFolderName, treeFolderNames: ['Account-thru-Contact', 'team..v2'] }
            ]);

        });

        test('given no GeneratedRecipes folder, lists nothing rather than throwing', () => {

            expect(DatasetSourceService.findKnownRecipeRuns(path.join(mockWorkspacePath, 'missing'))).toEqual([]);

        });

    });

    describe('readDatasetSource -- a recorded datasetSource.json', () => {

        test('given a faker-js data set naming a run and tree on disk, is linked', () => {

            const readResult = readFixture('dataset-fakerjs-2026-09-02T10-00-00');

            expect(readResult).toMatchObject({
                status: 'linked',
                basis: 'recorded',
                recipeRunFolderName: fakerJsRunFolderName,
                recipeTreeFolderName: 'Account-thru-Contact'
            });
            expect(readResult.datasetSource?.recordCountsByObject).toEqual({ Account: 1, Contact: 3 });
            expect(readResult.datasetSource?.fakerService).toBe('faker-js');

        });

        test('given a snowfakery data set naming a run and tree on disk, is linked', () => {

            const readResult = readFixture('dataset-2026-09-05T09-00-00');

            expect(readResult).toMatchObject({
                status: 'linked',
                basis: 'recorded',
                recipeRunFolderName: snowfakeryRunFolderName,
                recipeTreeFolderName: 'Case-ONLY'
            });
            expect(readResult.datasetSource?.fakerService).toBe('snowfakery');

        });

        test('given a folder carrying the same-second suffix, reads it like any other', () => {

            expect(readFixture('dataset-fakerjs-2026-09-02T10-00-00-2').status).toBe('linked');

        });

        test('given a recipe that was directly under GeneratedRecipes, is linked with no run or tree', () => {

            expect(readFixture('dataset-fakerjs-2026-09-06T00-00-00')).toMatchObject({
                status: 'linked',
                basis: 'recorded',
                recipeRunFolderName: null,
                recipeTreeFolderName: null
            });

        });

        test('given a hand-edited "../../etc" run folder name, is unknown', () => {

            const readResult = readFixture('dataset-fakerjs-2026-09-07T00-00-00');

            expect(readResult.status).toBe('unknown');
            expect(readResult.recipeRunFolderName).toBeNull();

        });

        test('given a recorded run that is exactly "..", is unknown', () => {

            const readResult = readFixture('dataset-fakerjs-2026-09-12T00-00-00');

            expect(readResult.status).toBe('unknown');
            expect(readResult.recipeRunFolderName).toBeNull();

        });

        test('given a recorded tree and file whose names contain "..", is linked to the tree folder on disk', () => {

            expect(readFixture('dataset-fakerjs-2026-09-11T00-00-00')).toMatchObject({
                status: 'linked',
                basis: 'recorded',
                recipeRunFolderName: fakerJsRunFolderName,
                recipeTreeFolderName: 'team..v2',
                datasetSource: { recipeFileName: 'my..recipe.yml' }
            });

        });

        test('given a recorded run named "a..b", is linked only when a run folder with that name is known', () => {

            const datasetFolderPath = path.join(mockFakeDataSetsPath, 'dataset-fakerjs-2026-09-06T00-00-00');
            const datasetSource = DatasetSourceService.readDatasetSource(datasetFolderPath, []).datasetSource as IDatasetSource;
            const temporaryDatasetPath = fs.mkdtempSync(path.join(os.tmpdir(), 'dataset-dotted-run-'));

            try {

                fs.mkdirSync(path.join(temporaryDatasetPath, 'BaseArtifactFiles'));
                DatasetSourceService.writeDatasetSourceFile(path.join(temporaryDatasetPath, 'BaseArtifactFiles'), { ...datasetSource, recipeRunFolderName: 'a..b' });

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, []).status).toBe('unknown');
                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, [{ runFolderName: 'a..b', treeFolderNames: [] }])).toMatchObject({
                    status: 'linked',
                    recipeRunFolderName: 'a..b',
                    recipeTreeFolderName: null
                });

            } finally {
                fs.rmSync(temporaryDatasetPath, { recursive: true, force: true });
            }

        });

        test('given malformed JSON, is unreadable and does not throw', () => {

            expect(readFixture('dataset-fakerjs-2026-09-08T00-00-00')).toMatchObject({
                status: 'unreadable',
                recipeRunFolderName: null,
                recipeTreeFolderName: null
            });

        });

        test('given a run folder that is no longer on disk, is unknown', () => {

            expect(readFixture('dataset-fakerjs-2026-09-09T00-00-00').status).toBe('unknown');

        });

        test('given a run folder that is gone, still names the recorded tree as a hint, which a linked or unsafe result never carries', () => {

            expect(readFixture('dataset-fakerjs-2026-09-09T00-00-00').treeFolderNameHint).toBe(readFixture('dataset-fakerjs-2026-09-09T00-00-00').datasetSource?.recipeTreeFolderName);
            expect(readFixture('dataset-fakerjs-2026-09-09T00-00-00').treeFolderNameHint).toBeString();
            expect(readFixture('dataset-fakerjs-2026-09-02T10-00-00')).not.toHaveProperty('treeFolderNameHint');
            expect(readFixture('dataset-fakerjs-2026-09-07T00-00-00')).not.toHaveProperty('treeFolderNameHint');

        });

        test('given a tree folder the named run does not have, is unknown', () => {

            const knownRecipeRuns: IKnownRecipeRun[] = [{ runFolderName: fakerJsRunFolderName, treeFolderNames: ['Other-ONLY'] }];

            expect(DatasetSourceService.readDatasetSource(path.join(mockFakeDataSetsPath, 'dataset-fakerjs-2026-09-02T10-00-00'), knownRecipeRuns).status)
                .toBe('unknown');

        });

    });

    describe('typeCheckDatasetSource', () => {

        const validDatasetSource: IDatasetSource = {
            schemaVersion: 1,
            origin: 'runFaker',
            recipeRunFolderName: fakerJsRunFolderName,
            recipeTreeFolderName: 'Account-thru-Contact',
            recipeFileName: 'recipe.yml',
            fakerService: 'faker-js',
            generatedAt: '2026-09-02T10:00:00.000Z',
            recordCountsByObject: { Account: 1 }
        };

        test('accepts a valid source', () => {

            expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).toEqual(validDatasetSource);

        });

        test.each([
            ['an array', []],
            ['null', null],
            ['a string', 'datasetSource'],
            ['another schema version', { ...validDatasetSource, schemaVersion: 2 }],
            ['an unknown origin', { ...validDatasetSource, origin: 'importedByHand' }],
            ['a createInOrg origin with no org, object or Ids', { ...validDatasetSource, origin: 'createInOrg' }],
            ['a createInOrg origin with a numeric Id', { ...validDatasetSource, origin: 'createInOrg', orgUsername: 'qa@example.com', createdObjectApiName: 'Contact', createdRecordIds: [7] }],
            ['a createInOrg origin with a numeric username', { ...validDatasetSource, origin: 'createInOrg', orgUsername: 1, createdObjectApiName: 'Contact', createdRecordIds: [] }],
            ['a numeric run folder name', { ...validDatasetSource, recipeRunFolderName: 7 }],
            ['a missing tree folder name', { ...validDatasetSource, recipeTreeFolderName: undefined }],
            ['a null recipe file name', { ...validDatasetSource, recipeFileName: null }],
            ['an unknown faker service', { ...validDatasetSource, fakerService: 'mimesis' }],
            ['a numeric generatedAt', { ...validDatasetSource, generatedAt: 0 }],
            ['record counts as an array', { ...validDatasetSource, recordCountsByObject: [1] }],
            ['a negative record count', { ...validDatasetSource, recordCountsByObject: { Account: -1 } }],
            ['a fractional record count', { ...validDatasetSource, recordCountsByObject: { Account: 1.5 } }],
            ['a string record count', { ...validDatasetSource, recordCountsByObject: { Account: '1' } }],
            ['excluded objects as a string', { ...validDatasetSource, excludedObjectApiNames: 'Opportunity' }],
            ['an excluded object that is not a string', { ...validDatasetSource, excludedObjectApiNames: ['Opportunity', 7] }],
            ['excluded fields as an array', { ...validDatasetSource, excludedFieldApiNamesByObject: [['Account', ['Phone']]] }],
            ['excluded fields as null', { ...validDatasetSource, excludedFieldApiNamesByObject: null }],
            ['an object\'s excluded fields as a string', { ...validDatasetSource, excludedFieldApiNamesByObject: { Account: 'Phone' } }],
            ['an excluded field that is not a string', { ...validDatasetSource, excludedFieldApiNamesByObject: { Account: ['Phone', 7] } }],
            ['lookup parents on a runFaker source', { ...validDatasetSource, lookupParentsByField: { AccountId: 'random' } }],
            ['lookup parents as an array', { ...{ ...validDatasetSource, origin: 'createInOrg', orgUsername: 'qa@example.com', createdObjectApiName: 'Contact', createdRecordIds: [] }, lookupParentsByField: [['AccountId', 'random']] }],
            ['a lookup parent that is neither random, blank nor a list', { ...{ ...validDatasetSource, origin: 'createInOrg', orgUsername: 'qa@example.com', createdObjectApiName: 'Contact', createdRecordIds: [] }, lookupParentsByField: { AccountId: 'first' } }],
            ['a lookup parent list with a number', { ...{ ...validDatasetSource, origin: 'createInOrg', orgUsername: 'qa@example.com', createdObjectApiName: 'Contact', createdRecordIds: [] }, lookupParentsByField: { AccountId: ['001000000000001AAA', 7] } }]
        ])('refuses %s', (_description, candidate) => {

            expect(DatasetSourceService.typeCheckDatasetSource(candidate)).toBeUndefined();

        });

        test('accepts a createInOrg source with its org, object and Ids, and drops those three from a runFaker one', () => {

            const createInOrgSource: IDatasetSource = {
                ...validDatasetSource,
                origin: 'createInOrg',
                orgUsername: 'qa@example.com.qa',
                createdObjectApiName: 'Account',
                createdRecordIds: ['001000000000001AAA']
            };

            expect(DatasetSourceService.typeCheckDatasetSource(createInOrgSource)).toEqual(createInOrgSource);
            expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, orgUsername: 'x', createdRecordIds: ['y'] })).toEqual(validDatasetSource);

        });

        test('accepts what each lookup of a Create was given (#254), with no prototype, and reads a source written before it unchanged', () => {

            const choosingSource: IDatasetSource = {
                ...validDatasetSource,
                origin: 'createInOrg',
                orgUsername: 'qa@example.com.qa',
                createdObjectApiName: 'Contact',
                createdRecordIds: ['003000000000001AAA'],
                lookupParentsByField: { AccountId: ['001000000000001AAA', '001000000000002AAA'], ReportsToId: 'blank', Master__c: 'random' }
            };

            // BUILT AS TEXT: AN OBJECT LITERAL OR A SPREAD WOULD SET THE PROTOTYPE RATHER THAN ADD THE KEY
            const writtenText = JSON.stringify(choosingSource).replace('"Master__c":"random"', '"Master__c":"random","__proto__":"random"');
            const readSource = DatasetSourceService.typeCheckDatasetSource(JSON.parse(writtenText));

            expect(readSource?.lookupParentsByField?.AccountId).toEqual(['001000000000001AAA', '001000000000002AAA']);
            expect(readSource?.lookupParentsByField?.ReportsToId).toBe('blank');
            expect(Object.getPrototypeOf(readSource?.lookupParentsByField)).toBeNull();
            expect(Object.prototype.hasOwnProperty.call(readSource?.lookupParentsByField, '__proto__')).toBe(true);
            expect(DatasetSourceService.typeCheckDatasetSource({ ...choosingSource, lookupParentsByField: undefined })).not.toHaveProperty('lookupParentsByField');

        });

        test('writes lookup parents only when a lookup was asked about, copying the chosen Ids', () => {

            const chosenIds = ['001000000000001AAA'];
            const recipeSourceNames = { recipeRunFolderName: null, recipeTreeFolderName: null, recipeFileName: 'r.yml' };
            const withChoices = DatasetSourceService.buildCreateInOrgDatasetSource(recipeSourceNames, 'faker-js', 'now', { Contact: 1 }, 'qa', 'Contact', [], { AccountId: chosenIds });
            const withoutChoices = DatasetSourceService.buildCreateInOrgDatasetSource(recipeSourceNames, 'faker-js', 'now', { Contact: 1 }, 'qa', 'Contact', []);

            expect(withChoices.lookupParentsByField).toEqual({ AccountId: chosenIds });
            expect(withChoices.lookupParentsByField?.AccountId).not.toBe(chosenIds);
            expect(withoutChoices).not.toHaveProperty('lookupParentsByField');

        });

        test('accepts the objects the Recipe Cockpit excluded (#219), and reads a source written before them unchanged', () => {

            const excludingSource: IDatasetSource = { ...validDatasetSource, excludedObjectApiNames: ['Opportunity', 'OpportunityLineItem'] };

            expect(DatasetSourceService.typeCheckDatasetSource(excludingSource)).toEqual(excludingSource);
            expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).not.toHaveProperty('excludedObjectApiNames');

        });

        test('accepts the fields the Recipe Cockpit unticked (#220), and reads a source written before them unchanged', () => {

            const excludingSource: IDatasetSource = { ...validDatasetSource, excludedFieldApiNamesByObject: { Account: ['Phone', 'Site'], Contact: ['Email'] } };

            expect(DatasetSourceService.typeCheckDatasetSource(excludingSource)).toEqual(excludingSource);
            expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).not.toHaveProperty('excludedFieldApiNamesByObject');

        });

        test('reads unticked fields of an object named __proto__ as an own entry, never a prototype', () => {

            const parsedDatasetSource = JSON.parse(JSON.stringify({ ...validDatasetSource, excludedFieldApiNamesByObject: { Placeholder: ['Phone'] } }).replace('"Placeholder"', '"__proto__"'));

            const excludedFieldApiNamesByObject = DatasetSourceService.typeCheckDatasetSource(parsedDatasetSource)?.excludedFieldApiNamesByObject as Record<string, string[]>;

            expect(Object.getPrototypeOf(excludedFieldApiNamesByObject)).toBeNull();
            expect(Object.keys(excludedFieldApiNamesByObject)).toEqual(['__proto__']);
            expect(excludedFieldApiNamesByObject['__proto__']).toEqual(['Phone']);

        });

        test('buildDatasetSource records unticked fields only for objects that have some, and an object named __proto__ as a key', () => {

            const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Account-thru-Contact', recipeFileName: 'recipe.yml' };
            const fieldExclusions: Record<string, string[]> = Object.create(null);
            fieldExclusions['__proto__'] = ['Phone'];
            fieldExclusions.Contact = [];

            expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], { Contact: [] }))
                .not.toHaveProperty('excludedFieldApiNamesByObject');
            const written = JSON.parse(JSON.stringify(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], fieldExclusions)));
            expect(Object.keys(written.excludedFieldApiNamesByObject)).toEqual(['__proto__']);
            expect(written).not.toHaveProperty('excludedObjectApiNames');

        });

        test('buildDatasetSource records excluded objects only when there are some', () => {

            const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Account-thru-Contact', recipeFileName: 'recipe.yml' };

            expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }))
                .not.toHaveProperty('excludedObjectApiNames');
            expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, ['Opportunity']))
                .toMatchObject({ excludedObjectApiNames: ['Opportunity'] });

        });

        test('given an object named __proto__, keeps it as an own count', () => {

            const parsedDatasetSource = JSON.parse(JSON.stringify(validDatasetSource).replace('"Account"', '"__proto__"'));

            const typeCheckedSource = DatasetSourceService.typeCheckDatasetSource(parsedDatasetSource);

            expect(Object.prototype.hasOwnProperty.call(typeCheckedSource?.recordCountsByObject, '__proto__')).toBeTrue();
            expect(typeCheckedSource?.recordCountsByObject['__proto__']).toBe(1);

        });

        describe('the faker constraints the Recipe Cockpit set (#323)', () => {

            const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Account-thru-Contact', recipeFileName: 'recipe.yml' };

            test('buildDatasetSource records them only when there are some, an object or field named __proto__ as a key, and only the two bounds', () => {

                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, {}, {}, {}))
                    .not.toHaveProperty('constraintsByObject');
                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, {}, {}, { Account: {} }))
                    .not.toHaveProperty('constraintsByObject');

                const constraintsByField: Record<string, { min?: string; max?: string }> = Object.create(null);
                constraintsByField['__proto__'] = { min: '1', extra: 'dropped' } as { min: string };
                const constraintsByObject: Record<string, Record<string, { min?: string; max?: string }>> = Object.create(null);
                constraintsByObject['__proto__'] = constraintsByField;

                const written = JSON.parse(JSON.stringify(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, {}, {}, constraintsByObject)));

                expect(Object.keys(written.constraintsByObject)).toEqual(['__proto__']);
                expect(written.constraintsByObject['__proto__']['__proto__']).toEqual({ min: '1' });
                expect(written).not.toHaveProperty('fixedValuesByObject');

            });

            test('accepts them, reads them back with no prototype, and reads a source written before them unchanged', () => {

                const constrainingSource: IDatasetSource = { ...validDatasetSource, constraintsByObject: { Account: { NumberOfEmployees: { min: '10', max: '50' }, Founded__c: { max: '-30d' } } } };
                const parsedDatasetSource = JSON.parse(JSON.stringify({ ...validDatasetSource, constraintsByObject: { Placeholder: { Name: { min: '3' } } } }).replace('"Placeholder"', '"__proto__"'));

                expect(DatasetSourceService.typeCheckDatasetSource(constrainingSource)).toEqual(constrainingSource);
                expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).not.toHaveProperty('constraintsByObject');

                const constraintsByObject = DatasetSourceService.typeCheckDatasetSource(parsedDatasetSource)?.constraintsByObject as Record<string, Record<string, { min?: string }>>;
                expect(Object.getPrototypeOf(constraintsByObject)).toBeNull();
                expect(Object.getPrototypeOf(constraintsByObject['__proto__'])).toBeNull();
                expect(constraintsByObject['__proto__']['Name']).toEqual({ min: '3' });

            });

            test.each([
                ['constraints as an array', [['Account', 'x']]],
                ['constraints as null', null],
                ['an object entry that is a string', { Account: 'min 1' }],
                ['an object entry that is null', { Account: null }],
                ['a constraint that is a string', { Account: { Name: '1' } }],
                ['a constraint with no bound', { Account: { Name: {} } }],
                ['a bound that is a number', { Account: { Score__c: { min: 4 } } }],
                ['a constraint that is an array', { Account: { Name: ['1', '2'] } }]
            ])('refuses the whole file for %s', (_description, constraintsByObject) => {

                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, constraintsByObject })).toBeUndefined();

            });

        });

        describe('the fields whose validation rules the Recipe Cockpit switched off (#325)', () => {

            const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Gadget__c-thru-Widget__c', recipeFileName: 'recipe.yml' };

            test('buildDatasetSource records them only when there are some, an object named __proto__ as a key', () => {

                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Gadget__c: 1 }, [], {}, {}, {}, {}, { Gadget__c: [] }))
                    .not.toHaveProperty('validationRulesOffByObject');

                const validationRulesOffByObject: Record<string, string[]> = Object.create(null);
                validationRulesOffByObject['__proto__'] = ['Amount__c'];
                const written = JSON.parse(JSON.stringify(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Gadget__c: 1 }, [], {}, {}, {}, {}, validationRulesOffByObject)));

                expect(Object.keys(written.validationRulesOffByObject)).toEqual(['__proto__']);
                expect(written.validationRulesOffByObject['__proto__']).toEqual(['Amount__c']);

            });

            test('accepts them, reads them back with no prototype, and reads a source written before them unchanged', () => {

                const switchingSource: IDatasetSource = { ...validDatasetSource, validationRulesOffByObject: { Gadget__c: ['Amount__c', 'Stage__c'] } };
                const parsedDatasetSource = JSON.parse(JSON.stringify({ ...validDatasetSource, validationRulesOffByObject: { Placeholder: ['Name'] } }).replace('"Placeholder"', '"__proto__"'));

                expect(DatasetSourceService.typeCheckDatasetSource(switchingSource)).toEqual(switchingSource);
                expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).not.toHaveProperty('validationRulesOffByObject');

                const validationRulesOffByObject = DatasetSourceService.typeCheckDatasetSource(parsedDatasetSource)?.validationRulesOffByObject as Record<string, string[]>;
                expect(Object.getPrototypeOf(validationRulesOffByObject)).toBeNull();
                expect(validationRulesOffByObject['__proto__']).toEqual(['Name']);

            });

            test.each([
                ['a list instead of a map', ['Amount__c']],
                ['null', null],
                ['an object entry that is a string', { Gadget__c: 'Amount__c' }],
                ['a field that is a number', { Gadget__c: [7] }]
            ])('refuses the whole file for %s', (_description, validationRulesOffByObject) => {

                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, validationRulesOffByObject })).toBeUndefined();

            });

        });

        describe('the record types the records carry (#621)', () => {

            test('writes recordTypesByObject only when some object names a record type, so a default run writes what it always did', () => {

                const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Account-thru-Contact', recipeFileName: 'recipe.yml' };

                const defaultSource = DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 2 });
                const emptyListSource = DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 2 }, [], {}, {}, {}, {}, {}, { Account: [] });
                const taggedSource = DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 2 }, [], {}, {}, {}, {}, {}, { Account: ['Business', 'Partner'] });

                expect(defaultSource).not.toHaveProperty('recordTypesByObject');
                expect(JSON.stringify(emptyListSource)).toBe(JSON.stringify(defaultSource));
                expect(taggedSource.recordTypesByObject).toEqual({ Account: ['Business', 'Partner'] });

            });

            test('reads the record types back in their order, into a map with no prototype', () => {

                const recordTypesByObject = DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, recordTypesByObject: { Account: ['Partner', 'Business'], constructor: ['Customer'] } })?.recordTypesByObject as Record<string, string[]>;

                expect(Object.getPrototypeOf(recordTypesByObject)).toBeNull();
                expect(recordTypesByObject.Account).toEqual(['Partner', 'Business']);
                expect(Object.keys(recordTypesByObject)).toEqual(['Account', 'constructor']);

            });

            test.each([
                ['a list instead of a map', ['Business']],
                ['null', null],
                ['an empty map', {}],
                ['an object entry that is a string', { Account: 'Business' }],
                ['an empty list', { Account: [] }],
                ['a developer name that is a number', { Account: [7] }],
                ['a developer name that is not an api name', { Account: ['Business Account'] }],
                ['an object that is not an api name', { 'Account.Name': ['Business'] }]
            ])('drops the tag and still reads the rest of the file for %s', (_description, recordTypesByObject) => {

                const readSource = DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, recordTypesByObject });

                expect(readSource).toEqual(validDatasetSource);

            });

            test('reads a tag at its caps, and drops one past either cap', () => {

                const listDeveloperNames = (developerNameCount: number) => Array.from({ length: developerNameCount }, (_unused, developerNameIndex) => `Type${developerNameIndex}`);
                const buildObjects = (objectCount: number) => Object.fromEntries(Array.from({ length: objectCount }, (_unused, objectIndex) => [`Object${objectIndex}__c`, ['Business']]));

                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, recordTypesByObject: buildObjects(DATASET_SOURCE_MAX_RECORD_TYPE_OBJECTS) })).toHaveProperty('recordTypesByObject');
                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, recordTypesByObject: { Account: listDeveloperNames(DATASET_SOURCE_MAX_RECORD_TYPES_PER_OBJECT) } })).toHaveProperty('recordTypesByObject');
                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, recordTypesByObject: buildObjects(DATASET_SOURCE_MAX_RECORD_TYPE_OBJECTS + 1) })).toEqual(validDatasetSource);
                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, recordTypesByObject: { Account: listDeveloperNames(DATASET_SOURCE_MAX_RECORD_TYPES_PER_OBJECT + 1) } })).toEqual(validDatasetSource);

            });

            test('drops the tag for a "__proto__" object key, which is no api name', () => {

                const parsedDatasetSource = JSON.parse(JSON.stringify({ ...validDatasetSource, recordTypesByObject: { Placeholder: ['Business'] } }).replace('"Placeholder"', '"__proto__"'));

                expect(DatasetSourceService.typeCheckDatasetSource(parsedDatasetSource)).toEqual(validDatasetSource);

            });

            test('holds its api name pattern equal to SalesforceApiName.pattern, which it repeats to keep importing only fs and path', () => {

                expect(DATASET_SOURCE_API_NAME_PATTERN.source).toBe(SalesforceApiName.pattern.source);
                expect(DATASET_SOURCE_API_NAME_PATTERN.flags).toBe(SalesforceApiName.pattern.flags);

            });

        });

        describe('the fixed values the Recipe Cockpit set (#262)', () => {

            const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Account-thru-Contact', recipeFileName: 'recipe.yml' };

            test('buildDatasetSource records them only when there are some, an object or field named __proto__ as a key', () => {

                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, {}, {}))
                    .not.toHaveProperty('fixedValuesByObject');
                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, {}, { Account: {} }))
                    .not.toHaveProperty('fixedValuesByObject');

                const fixedValuesByField: Record<string, string> = Object.create(null);
                fixedValuesByField['__proto__'] = 'EMEA';
                const fixedValuesByObject: Record<string, Record<string, string>> = Object.create(null);
                fixedValuesByObject['__proto__'] = fixedValuesByField;

                const written = JSON.parse(JSON.stringify(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, {}, fixedValuesByObject)));

                expect(Object.keys(written.fixedValuesByObject)).toEqual(['__proto__']);
                expect(Object.keys(written.fixedValuesByObject['__proto__'])).toEqual(['__proto__']);
                expect(written).not.toHaveProperty('objectCountsByObject');

            });

            test('accepts them, reads them back with no prototype, and reads a source written before them unchanged', () => {

                const fixingSource: IDatasetSource = { ...validDatasetSource, fixedValuesByObject: { Account: { Region__c: 'EMEA', Active__c: 'true' } } };
                const parsedDatasetSource = JSON.parse(JSON.stringify({ ...validDatasetSource, fixedValuesByObject: { Placeholder: { Name: 'x' } } }).replace('"Placeholder"', '"__proto__"'));

                expect(DatasetSourceService.typeCheckDatasetSource(fixingSource)).toEqual(fixingSource);
                expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).not.toHaveProperty('fixedValuesByObject');

                const fixedValuesByObject = DatasetSourceService.typeCheckDatasetSource(parsedDatasetSource)?.fixedValuesByObject as Record<string, Record<string, string>>;
                expect(Object.getPrototypeOf(fixedValuesByObject)).toBeNull();
                expect(Object.getPrototypeOf(fixedValuesByObject['__proto__'])).toBeNull();
                expect(fixedValuesByObject['__proto__']['Name']).toBe('x');

            });

            test.each([
                ['values as an array', [['Account', 'x']]],
                ['values as null', null],
                ['an object entry that is a string', { Account: 'EMEA' }],
                ['an object entry that is null', { Account: null }],
                ['an object entry that is an array', { Account: ['EMEA'] }],
                ['a value that is a number', { Account: { Score__c: 4 } }],
                ['a value that is null', { Account: { Name: null } }]
            ])('refuses the whole file for %s', (_description, fixedValuesByObject) => {

                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, fixedValuesByObject })).toBeUndefined();

            });

        });

        describe('the record counts the Recipe Cockpit set (#255)', () => {

            const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Account-thru-Contact', recipeFileName: 'recipe.yml' };

            test('buildDatasetSource records them only when there are some', () => {

                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }))
                    .not.toHaveProperty('objectCountsByObject');
                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, {}))
                    .not.toHaveProperty('objectCountsByObject');
                expect(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 2, Contact: 6 }, [], {}, { Account: 2, Contact: 3 }))
                    .toMatchObject({ objectCountsByObject: { Account: 2, Contact: 3 } });

            });

            test('buildDatasetSource records an object named __proto__ as a key', () => {

                const objectCounts: Record<string, number> = Object.create(null);
                objectCounts['__proto__'] = 4;

                const written = JSON.parse(JSON.stringify(DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 1 }, [], {}, objectCounts)));

                expect(Object.keys(written.objectCountsByObject)).toEqual(['__proto__']);
                expect(written).not.toHaveProperty('excludedObjectApiNames');
                expect(written).not.toHaveProperty('excludedFieldApiNamesByObject');

            });

            test('accepts them, and reads a source written before them unchanged', () => {

                const countingSource: IDatasetSource = { ...validDatasetSource, objectCountsByObject: { Account: 2, Contact: Number.MAX_SAFE_INTEGER } };

                expect(DatasetSourceService.typeCheckDatasetSource(countingSource)).toEqual(countingSource);
                expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).toEqual(validDatasetSource);
                expect(DatasetSourceService.typeCheckDatasetSource(validDatasetSource)).not.toHaveProperty('objectCountsByObject');

            });

            test('reads them back with no prototype, an object named __proto__ an own entry', () => {

                const parsedDatasetSource = JSON.parse(JSON.stringify({ ...validDatasetSource, objectCountsByObject: { Placeholder: 3, Contact: 2 } }).replace('"Placeholder"', '"__proto__"'));

                const objectCountsByObject = DatasetSourceService.typeCheckDatasetSource(parsedDatasetSource)?.objectCountsByObject as Record<string, number>;

                expect(Object.getPrototypeOf(objectCountsByObject)).toBeNull();
                expect(Object.keys(objectCountsByObject)).toEqual(['__proto__', 'Contact']);
                expect(objectCountsByObject['__proto__']).toBe(3);
                expect(objectCountsByObject['toString']).toBeUndefined();

            });

            test.each([
                ['counts as an array', [['Account', 2]]],
                ['counts as null', null],
                ['counts as a string', 'Account: 2'],
                ['a count of zero', { Account: 0 }],
                ['a negative count', { Account: -1 }],
                ['a fractional count', { Account: 2.5 }],
                ['a string count', { Account: '2' }],
                ['a count past MAX_SAFE_INTEGER', { Account: Number.MAX_SAFE_INTEGER + 1 }],
                ['a null count', { Account: null }]
            ])('refuses the whole file for %s', (_description, objectCountsByObject) => {

                expect(DatasetSourceService.typeCheckDatasetSource({ ...validDatasetSource, objectCountsByObject })).toBeUndefined();

            });

            test('a data set whose datasetSource.json carries an invalid count reads as unreadable', () => {

                const datasetFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'dataset-source-counts-'));

                try {
                    fs.mkdirSync(path.join(datasetFolderPath, 'BaseArtifactFiles'));
                    fs.writeFileSync(path.join(datasetFolderPath, 'BaseArtifactFiles', DATASET_SOURCE_FILE_NAME), JSON.stringify({ ...validDatasetSource, objectCountsByObject: { Account: 0 } }));

                    expect(DatasetSourceService.readDatasetSource(datasetFolderPath, DatasetSourceService.findKnownRecipeRuns(mockGeneratedRecipesPath))).toMatchObject({ status: 'unreadable' });
                } finally {
                    fs.rmSync(datasetFolderPath, { recursive: true, force: true });
                }

            });

            test('a written file reads back with its counts', () => {

                const datasetFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'dataset-source-counts-'));

                try {
                    const baseArtifactsPath = path.join(datasetFolderPath, 'BaseArtifactFiles');
                    fs.mkdirSync(baseArtifactsPath);
                    DatasetSourceService.writeDatasetSourceFile(baseArtifactsPath, DatasetSourceService.buildDatasetSource(recipeSourceNames, 'faker-js', '2026-09-02T10:00:00.000Z', { Account: 2, Contact: 6 }, [], {}, { Contact: 3 }));

                    const readSource = DatasetSourceService.typeCheckDatasetSource(JSON.parse(fs.readFileSync(path.join(baseArtifactsPath, DATASET_SOURCE_FILE_NAME), 'utf8')));
                    expect({ ...readSource?.objectCountsByObject }).toEqual({ Contact: 3 });
                } finally {
                    fs.rmSync(datasetFolderPath, { recursive: true, force: true });
                }

            });

        });

    });

    describe('readDatasetSource -- a data set written before datasetSource.json', () => {

        test('given one recipe copy and one wrapper copy naming a run and tree on disk, infers the link', () => {

            expect(readFixture('dataset-2026-09-04T12-00-00')).toEqual({
                status: 'linked',
                basis: 'inferred',
                recipeRunFolderName: snowfakeryRunFolderName,
                recipeTreeFolderName: 'Case-ONLY',
                reason: expect.any(String)
            });

        });

        test('given two wrapper copies, is unknown', () => {

            expect(readFixture('dataset-2026-09-04T12-30-00')).toMatchObject({
                status: 'unknown',
                basis: 'inferred',
                recipeRunFolderName: null
            });

        });

        test('given a recipe copy with no wrapper copy, is unknown', () => {

            expect(readFixture('dataset-fakerjs-2026-09-03T00-00-00').status).toBe('unknown');

        });

        test('given no BaseArtifactFiles at all, is absent', () => {

            expect(readFixture('dataset-2026-09-10T00-00-00')).toMatchObject({
                status: 'absent',
                basis: 'none'
            });

        });

        describe('given copies in a temporary data set', () => {

            let temporaryDatasetPath: string;

            const writeBaseArtifact = (fileName: string) => {
                fs.mkdirSync(path.join(temporaryDatasetPath, 'BaseArtifactFiles'), { recursive: true });
                fs.writeFileSync(path.join(temporaryDatasetPath, 'BaseArtifactFiles', fileName), '');
            };

            const knownRecipeRuns: IKnownRecipeRun[] = [
                { runFolderName: snowfakeryRunFolderName, treeFolderNames: ['Case-ONLY'] },
                { runFolderName: 'recipe-fakerjs-2026-09-04T11-22-07', treeFolderNames: ['Case-ONLY'] }
            ];

            beforeEach(() => {
                temporaryDatasetPath = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-dataset-'));
            });

            afterEach(() => {
                fs.rmSync(temporaryDatasetPath, { recursive: true, force: true });
            });

            test('given a faker-js recipe copy, picks the faker-js run of the same second', () => {

                writeBaseArtifact('originalRecipe-recipe-fakerjs--Case-ONLY-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns)).toMatchObject({
                    status: 'linked',
                    recipeRunFolderName: 'recipe-fakerjs-2026-09-04T11-22-07'
                });

            });

            test('given copies naming two different runs, is unknown', () => {

                writeBaseArtifact('originalRecipe-recipe--Case-ONLY-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-01T08-00-00.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns).status).toBe('unknown');

            });

            test('given two recipe copies, is unknown', () => {

                writeBaseArtifact('originalRecipe-recipe--Case-ONLY-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalRecipe-recipe--Lead-ONLY-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns).status).toBe('unknown');

            });

            test('given a tree folder the run does not have, is unknown', () => {

                writeBaseArtifact('originalRecipe-recipe--Lead-ONLY-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns).status).toBe('unknown');

            });

            test('given a run no longer on disk, is unknown', () => {

                writeBaseArtifact('originalRecipe-recipe--Case-ONLY-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, []).status).toBe('unknown');

            });

            test('given copies naming a run no longer on disk or another run, keeps the copied tree name as a hint', () => {

                writeBaseArtifact('originalRecipe-recipe--Case-ONLY-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, [])).toMatchObject({ status: 'unknown', treeFolderNameHint: 'Case-ONLY' });

                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-01T08-00-00.json');
                fs.rmSync(path.join(temporaryDatasetPath, 'BaseArtifactFiles', 'originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json'));

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns)).toMatchObject({ status: 'unknown', treeFolderNameHint: 'Case-ONLY' });

            });

            test('given copies naming a tree whose folder name contains "..", is linked to that tree', () => {

                writeBaseArtifact('originalRecipe-recipe--team..v2-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, [
                    { runFolderName: snowfakeryRunFolderName, treeFolderNames: ['Case-ONLY', 'team..v2'] }
                ])).toMatchObject({
                    status: 'linked',
                    basis: 'inferred',
                    recipeRunFolderName: snowfakeryRunFolderName,
                    recipeTreeFolderName: 'team..v2'
                });

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns)).toMatchObject({
                    status: 'unknown',
                    treeFolderNameHint: 'team..v2'
                });

            });

            test('given a copied tree name that is exactly "..", carries no hint', () => {

                writeBaseArtifact('originalRecipe-recipe--..-2026-09-04T11-22-07.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-2026-09-04T11-22-07.json');

                const readResult = DatasetSourceService.readDatasetSource(temporaryDatasetPath, []);

                expect(readResult.status).toBe('unknown');
                expect(readResult).not.toHaveProperty('treeFolderNameHint');

            });

            test('given a recorded run that is gone and no tree, carries no hint', () => {

                fs.mkdirSync(path.join(temporaryDatasetPath, 'BaseArtifactFiles'), { recursive: true });
                DatasetSourceService.writeDatasetSourceFile(path.join(temporaryDatasetPath, 'BaseArtifactFiles'), DatasetSourceService.buildDatasetSource(
                    { recipeRunFolderName: 'recipe-2026-01-01T00-00-00', recipeTreeFolderName: null, recipeFileName: 'recipe.yml' },
                    'snowfakery', '2026-01-02T00:00:00.000Z', {}
                ));

                const readResult = DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns);

                expect(readResult.status).toBe('unknown');
                expect(readResult).not.toHaveProperty('treeFolderNameHint');

            });

            test('given copy names that carry no timestamp, is unknown', () => {

                writeBaseArtifact('originalRecipe-hand-written.yml');
                writeBaseArtifact('originalTreecipeWrapper-treecipeObjectsWrapper-latest.json');

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns).status).toBe('unknown');

            });

            test('given a datasetSource.json that cannot be read as a file, is unreadable and does not throw', () => {

                fs.mkdirSync(path.join(temporaryDatasetPath, 'BaseArtifactFiles', DATASET_SOURCE_FILE_NAME), { recursive: true });

                expect(DatasetSourceService.readDatasetSource(temporaryDatasetPath, knownRecipeRuns).status).toBe('unreadable');

            });

        });

    });

    describe('countLegacyRecordsByObject', () => {

        let temporaryDatasetPath: string;

        const writeCollectionsApiFile = (fileName: string, fileContent: string) => {
            fs.mkdirSync(path.join(temporaryDatasetPath, DATASET_COLLECTIONS_API_FOLDER_NAME), { recursive: true });
            fs.writeFileSync(path.join(temporaryDatasetPath, DATASET_COLLECTIONS_API_FOLDER_NAME, fileName), fileContent);
        };

        beforeEach(() => {
            temporaryDatasetPath = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-counts-'));
        });

        afterEach(() => {
            fs.rmSync(temporaryDatasetPath, { recursive: true, force: true });
        });

        test('counts each Collections API file\'s records under the object its name carries', () => {

            writeCollectionsApiFile('collectionsApi-Account.json', JSON.stringify({ allOrNone: true, records: [{}, {}] }));
            writeCollectionsApiFile('collectionsApi-Contact.json', JSON.stringify({ allOrNone: true, records: [] }));
            writeCollectionsApiFile('notes.txt', 'not a Collections API file');

            expect(DatasetSourceService.countLegacyRecordsByObject(temporaryDatasetPath)).toEqual({
                recordCountsByObject: { Account: 2, Contact: 0 },
                unreadableFileNames: []
            });

        });

        test('lists a file that is not JSON, or has no records array, rather than counting it as zero', () => {

            writeCollectionsApiFile('collectionsApi-Lead.json', '{ not json');
            writeCollectionsApiFile('collectionsApi-Case.json', JSON.stringify({ records: 'many' }));

            expect(DatasetSourceService.countLegacyRecordsByObject(temporaryDatasetPath)).toEqual({
                recordCountsByObject: {},
                unreadableFileNames: ['collectionsApi-Case.json', 'collectionsApi-Lead.json']
            });

        });

        test('keeps an object named __proto__ as a count rather than a prototype', () => {

            writeCollectionsApiFile('collectionsApi-__proto__.json', JSON.stringify({ records: [{}] }));

            const { recordCountsByObject } = DatasetSourceService.countLegacyRecordsByObject(temporaryDatasetPath);

            expect(Object.keys(recordCountsByObject)).toEqual(['__proto__']);
            expect(recordCountsByObject['__proto__']).toBe(1);

        });

        test('given no Collections API folder, counts nothing and does not throw', () => {

            expect(DatasetSourceService.countLegacyRecordsByObject(path.join(temporaryDatasetPath, 'missing'))).toEqual({
                recordCountsByObject: {},
                unreadableFileNames: []
            });

        });

    });

    describe('findDatasets', () => {

        test('lists every data set folder, suffixed ones included, each with its source', () => {

            const datasetListings = DatasetSourceService.findDatasets(
                mockFakeDataSetsPath,
                DatasetSourceService.findKnownRecipeRuns(mockGeneratedRecipesPath)
            );

            expect(datasetListings.map(datasetListing => [datasetListing.datasetFolderName, datasetListing.source.status])).toEqual([
                ['dataset-2026-09-04T12-00-00', 'linked'],
                ['dataset-2026-09-04T12-30-00', 'unknown'],
                ['dataset-2026-09-05T09-00-00', 'linked'],
                ['dataset-2026-09-10T00-00-00', 'absent'],
                ['dataset-fakerjs-2026-09-02T10-00-00', 'linked'],
                ['dataset-fakerjs-2026-09-02T10-00-00-2', 'linked'],
                ['dataset-fakerjs-2026-09-03T00-00-00', 'unknown'],
                ['dataset-fakerjs-2026-09-06T00-00-00', 'linked'],
                ['dataset-fakerjs-2026-09-07T00-00-00', 'unknown'],
                ['dataset-fakerjs-2026-09-08T00-00-00', 'unreadable'],
                ['dataset-fakerjs-2026-09-09T00-00-00', 'unknown'],
                ['dataset-fakerjs-2026-09-11T00-00-00', 'linked'],
                ['dataset-fakerjs-2026-09-12T00-00-00', 'unknown']
            ]);
            expect(datasetListings.find(datasetListing => datasetListing.datasetFolderName.endsWith('-2'))?.folderNameDetail.collisionSuffix).toBe(2);

        });

        test('given no FakeDataSets folder, lists nothing rather than throwing', () => {

            expect(DatasetSourceService.findDatasets(path.join(mockWorkspacePath, 'missing'), [])).toEqual([]);

        });

    });

    describe('an adapt run\'s branch and run files (#810)', () => {

        const adaptation = {
            parentObjectApiName: 'Account',
            whereText: 'Industry = \'Energy\'',
            orgUsername: 'admin@example.com.sandbox',
            updatedFieldsByObject: {},
            addedObjectApiNames: [],
            insertedRecordIdsByObject: {},
            adaptedRecipeFileName: null
        };
        const recipeSourceNames = { recipeRunFolderName: fakerJsRunFolderName, recipeTreeFolderName: 'Account', recipeFileName: 'recipe.yaml' };
        const buildSource = (extraFields: Record<string, unknown> = {}) => DatasetSourceService.buildAdaptDatasetSource(
            recipeSourceNames, 'faker-js', '2026-10-25T14:30:05.000Z', {}, { ...adaptation, ...extraFields });

        test('a run with neither is written as it was before them', () => {
            expect(Object.keys(buildSource().adaptation)).toEqual(Object.keys(adaptation));
        });

        test('the branch root and the run files are carried', () => {
            const runFiles = [{ kind: 'InsertAttempts', fileName: '20261025-143005-Contact-insert-results.json' }];

            expect(buildSource({ branchRootObjectApiName: 'Account', runFiles }).adaptation).toMatchObject({ branchRootObjectApiName: 'Account', runFiles });
        });

        test.each([
            ['a branch root that is no api name', { branchRootObjectApiName: '../Account' }],
            ['a branch root that is not text', { branchRootObjectApiName: 7 }],
            ['a run file of an unknown folder', { runFiles: [{ kind: 'OrgOperations', fileName: 'a.json' }] }],
            ['a run file name that steps out of its folder', { runFiles: [{ kind: 'InsertAttempts', fileName: '../a.json' }] }],
            ['a run file name with a folder in it', { runFiles: [{ kind: 'InsertAttempts', fileName: 'a/b.json' }] }],
            ['run files that are no list', { runFiles: { kind: 'InsertAttempts', fileName: 'a.json' } }],
            ['more run files than the Adapter writes', { runFiles: Array.from({ length: 101 }, () => ({ kind: 'InsertAttempts', fileName: 'a.json' })) }]
        ])('%s is left out, and the file still reads as adapted', (_caseName, extraFields) => {
            const datasetFolderPath = fs.mkdtempSync(path.join(os.tmpdir(), 'adaptSource-'));
            try {
                fs.mkdirSync(path.join(datasetFolderPath, 'BaseArtifactFiles'));
                fs.writeFileSync(path.join(datasetFolderPath, 'BaseArtifactFiles', DATASET_SOURCE_FILE_NAME),
                    JSON.stringify({ ...buildSource(), adaptation: { ...adaptation, ...extraFields } }));

                const datasetSource = DatasetSourceService.readDatasetSource(datasetFolderPath, DatasetSourceService.findKnownRecipeRuns(mockGeneratedRecipesPath)).datasetSource;

                expect(datasetSource.origin).toBe('adapt');
                expect(datasetSource.adaptation.branchRootObjectApiName).toBeUndefined();
                expect(datasetSource.adaptation.runFiles).toBeUndefined();
            } finally {
                fs.rmSync(datasetFolderPath, { recursive: true, force: true });
            }
        });

    });

});
