import { RecipeSelfReferenceWriter } from '../../RecipeWriter/RecipeSelfReferenceWriter';
import * as childProcess from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { ExtensionCommandService, RECORD_TYPE_OPTIONS_TODO_MARKER } from '../../ExtensionCommandService/ExtensionCommandService';

/*
    Runs Generate Treecipe's real pipeline -- DirectoryProcessor over the mock metadata, then
    RelationshipService grouping -- with each faker backend, and loads every recipe file it writes.

    The unit tests pin each field's recipe value; this pins the FILE. A field value that is valid
    on its own can still break the recipe it is written into, and Run Faker by Recipe loads the
    whole file, so one bad field fails every object in it. That is how record-type picklist variants
    went unnoticed until another feature's fixtures tried to load a generated recipe.

    vscode is replaced by a read-only stand-in over the real file system: the pipeline reads the
    metadata through vscode.workspace.fs, and nothing here writes.
*/
jest.mock('vscode', () => {
    const realFs = jest.requireActual('fs');
    const realPath = jest.requireActual('path');
    const toUri = (fsPath: string) => ({ fsPath: fsPath, path: fsPath });
    return {
        workspace: {
            workspaceFolders: undefined,
            fs: {
                readDirectory: async (directoryUri: { fsPath: string }) => {
                    try {
                        const directoryEntries = realFs.readdirSync(directoryUri.fsPath, { withFileTypes: true })
                            .map((entry: { name: string; isDirectory: () => boolean }) => [entry.name, entry.isDirectory() ? 2 : 1]);
                        return mockRecordTypesListing.order(directoryUri.fsPath, directoryEntries);
                    } catch {
                        return [];
                    }
                },
                readFile: async (fileUri: { fsPath: string }) => realFs.readFileSync(fileUri.fsPath)
            }
        },
        Uri: {
            file: toUri,
            parse: (uriText: string) => toUri(uriText.replace(/^file:\/\//, '')),
            joinPath: (baseUri: { fsPath: string }, ...segments: string[]) => toUri(realPath.join(baseUri.fsPath, ...segments))
        },
        window: { showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn() },
        FileType: { Directory: 2, File: 1, SymbolicLink: 64 },
        ThemeIcon: jest.fn()
    };
}, { virtual: true });

type DirectoryEntry = [string, number];

// readDirectory LISTS IN THE FILE SYSTEM'S ORDER; A TEST CAN FIX THE recordTypes/ LISTING TO SHOW THE RECIPE DOES NOT DEPEND ON IT (#166)
const mockRecordTypesListing = {
    arrange: (directoryEntries: DirectoryEntry[]): DirectoryEntry[] => directoryEntries,
    order(directoryPath: string, directoryEntries: DirectoryEntry[]): DirectoryEntry[] {
        return directoryPath.endsWith('recordTypes') ? this.arrange(directoryEntries) : directoryEntries;
    }
};
const sortDirectoryEntries = (directoryEntries: DirectoryEntry[]) => [...directoryEntries].sort(([first], [second]) => ( first < second ? -1 : ( first > second ? 1 : 0 ) ));

import * as vscode from 'vscode';
import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { RecipeFakerServiceFactory } from '../../FakerRecipeProcessor/RecipeFakerServiceFactory';
import { DirectoryProcessor } from '../DirectoryProcessor';
import { RelationshipService } from '../../RelationshipService/RelationshipService';
import { RecipeFileOutput } from '../../ObjectInfoWrapper/RelationshipTypes';
import { IRecipeFakerService } from '../../RecipeFakerService.ts/IRecipeFakerService';
import { FakerJSRecipeFakerService } from '../../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService';
import { SnowfakeryRecipeFakerService } from '../../RecipeFakerService.ts/SnowfakeryRecipeFakerService/SnowfakeryRecipeFakerService';

import { PythonTestHarness } from '../../RecipeYamlScalar/tests/mocks/PythonTestHarness';
import { RecordTypeService } from '../../RecordTypeService/RecordTypeService';
import { ObjectInfoWrapper } from '../../ObjectInfoWrapper/ObjectInfoWrapper';
import { FakerJSRecipeProcessor } from '../../FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor';
import { CollectionsApiService } from '../../CollectionsApiService/CollectionsApiService';
import { RecordTypeSelection } from '../../RecordTypeService/RecordTypeSelection';
import { SavedRecordTypeSelection } from '../../RecordTypeSelectionService/SavedRecordTypeSelection';
import { RecipeCockpitService } from '../../RecipeCockpitService/RecipeCockpitService';
import { RecipeCockpitModelBuild } from '../../RecipeCockpitService/RecipeCockpitModelBuild';
import { SalesforceApiName } from '../../SalesforceApiName/SalesforceApiName';

const MOCK_OBJECTS_PATH = path.join(__dirname, 'mocks', 'MockSalesforceMetadataDirectory', 'objects');

// snowfakery reads recipes with PyYAML, whose YAML 1.1 rules differ from js-yaml's; it is checked where the interpreter has it.
// ONE interpreter per backend reads every file (a JSON array on stdin) and prints the name of each it cannot load
const PYYAML_CHECK = [
    'import json, sys, yaml',
    'for recipe_file in json.load(sys.stdin):',
    '    try:',
    '        yaml.safe_load(recipe_file["content"])',
    '    except yaml.YAMLError as yaml_error:',
    '        print(recipe_file["fileName"] + ": " + str(yaml_error).splitlines()[0])'
].join('\n');

async function processMockMetadata(createFakerService: () => IRecipeFakerService, recordTypeSelection?: RecordTypeSelection, objectsPath: string = MOCK_OBJECTS_PATH): Promise<ObjectInfoWrapper> {

    jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockImplementation(createFakerService);
    jest.spyOn(ConfigurationService, 'getCustomRelationshipMappings').mockReturnValue({});
    jest.spyOn(ConfigurationService, 'getCustomCompoundAddressFields').mockReturnValue([]);

    return new DirectoryProcessor().processAllObjectsAndRelationships(vscode.Uri.file(objectsPath), undefined, recordTypeSelection);

}

async function generateRecipeFiles(createFakerService: () => IRecipeFakerService): Promise<RecipeFileOutput[]> {

    // WHAT GENERATE TREECIPE WRITES -- NESTED UNDER friends: FOR faker-js (#46), FLAT FOR SNOWFAKERY
    return (await processMockMetadata(createFakerService)).RecipeFiles;

}

type LoadedObjectRecipe = { object: string, fields: Record<string, unknown> | null, friends?: LoadedObjectRecipe[] };

// EVERY OBJECT AT EVERY DEPTH -- A faker-js RECIPE NESTS CHILD OBJECTS UNDER friends: (#46)
const flattenObjectRecipes = (objectRecipes: LoadedObjectRecipe[]): LoadedObjectRecipe[] =>
    objectRecipes.flatMap(objectRecipe => [objectRecipe, ...flattenObjectRecipes(objectRecipe.friends ?? [])]);

/*
    The RecordTypeId block, at whatever depth its object is written: the field line at the object's
    field indent, and its options sixteen spaces deeper than that, as RecipeService writes them.
*/
const buildRecordTypeIdBlockPattern = (selectedRecordTypeName: string, commentedRecordTypeName: string): RegExp => new RegExp([
    `^( {4}(?: {4})*)RecordTypeId: Example_Everything__c\\.${selectedRecordTypeName}`,
    '\\1 {16}### TODO: -- RecordType Options -- From below, choose the expected Record Type Developer Name and ensure the rest of fields on this object recipe is consistent with the record type selection',
    `\\1 {16}# Example_Everything__c\\.${commentedRecordTypeName}$`
].join('\n'), 'm');

function collectRecordTypeIdsByObject(loadedRecipes: unknown[]): Record<string, unknown[]> {

    const recordTypeIdsByObject: Record<string, unknown[]> = {};
    flattenObjectRecipes((loadedRecipes as LoadedObjectRecipe[][]).flat()).forEach(objectRecipe => {
        if ( objectRecipe.fields && 'RecordTypeId' in objectRecipe.fields ) {
            (recordTypeIdsByObject[objectRecipe.object] ??= []).push(objectRecipe.fields.RecordTypeId);
        }
    });
    return recordTypeIdsByObject;

}

// ONE PROBE FOR THE FILE, NOT ONE PER BACKEND describe.each RUNS
const testRequiringPyYaml = PythonTestHarness.testRequiringModules('yaml');

describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService()],
    ['snowfakery', () => new SnowfakeryRecipeFakerService()]
] as const)('Generate Treecipe with the %s backend, over the mock metadata', (unusedBackend, createFakerService) => {

    // THE PIPELINE RUNS ONCE PER BACKEND; restoreMocks PUTS THE ConfigurationService SPIES BACK AFTER THE FIRST TEST, WHICH NOTHING LATER NEEDS
    let recipeFiles: RecipeFileOutput[];

    beforeAll(async () => {
        recipeFiles = await generateRecipeFiles(createFakerService);
    });

    test('writes record-type variants for a picklist and a multi-select picklist, so the checks below are about them', () => {

        const recipeText = recipeFiles.map(recipeFile => recipeFile.content).join('\n');

        expect(recipeText).toMatch(/^( *)### TODO: -- RecordType Options -- \w+ -- Below is the faker recipe for the record type \w+ for the field Picklist__c\n\1# \$\{\{/m);
        expect(recipeText).toMatch(/^( *)### TODO: -- RecordType Options -- \w+ -- Below is the Multiselect faker recipe for the record type \w+ for the field MultiPicklist__c\n\1# \$\{\{/m);

    });

    test('writes RecordTypeId as the first active record type in developer name order, with the other commented under its TODO', () => {

        const recipeText = recipeFiles.map(recipeFile => recipeFile.content).join('\n');

        expect(recipeText).toMatch(buildRecordTypeIdBlockPattern('OneRecType', 'TwoRecType'));

    });

    describe('given recordTypes/ listed in a different order (#166)', () => {

        afterEach(() => {
            mockRecordTypesListing.arrange = (directoryEntries) => directoryEntries;
        });

        test('writes byte-identical recipe files from a sorted and a reversed listing', async () => {

            mockRecordTypesListing.arrange = sortDirectoryEntries;
            const sortedListingRecipeFiles = await generateRecipeFiles(createFakerService);

            mockRecordTypesListing.arrange = (directoryEntries) => sortDirectoryEntries(directoryEntries).reverse();
            const reversedListingRecipeFiles = await generateRecipeFiles(createFakerService);

            expect(reversedListingRecipeFiles).toEqual(sortedListingRecipeFiles);
            expect(reversedListingRecipeFiles).toEqual(recipeFiles);

        });

        test('lays out every record-type section in developer name order, from a reversed listing', async () => {

            mockRecordTypesListing.arrange = (directoryEntries) => sortDirectoryEntries(directoryEntries).reverse();
            const recipeText = (await generateRecipeFiles(createFakerService)).map(recipeFile => recipeFile.content).join('\n');

            /*
                A field's record-type sections -- picklist and multi-select variants, and a dependent
                picklist's per-record-type choices under each when: -- each name the record types once,
                in map order, so within one field (or one when: block) the names must come out sorted.
            */
            const recordTypeNamesBySection = recipeText
                .split(/\n(?= {4}(?: {4})*\w+:| *when:)/)
                .map(section => [...section.matchAll(/### TODO: -- RecordType Options -- (\w+) --/g)].map(([, recordTypeName]) => recordTypeName))
                .map(recordTypeNames => recordTypeNames.filter((recordTypeName, index) => recordTypeName !== recordTypeNames[index - 1]))
                .filter(recordTypeNames => recordTypeNames.length > 1);

            expect(recordTypeNamesBySection.length).toBeGreaterThan(2);
            recordTypeNamesBySection.forEach(recordTypeNames => {
                expect(recordTypeNames).toEqual(['OneRecType', 'TwoRecType']);
            });
            expect(recipeText).toMatch(/### TODO: -- RecordType Options -- OneRecType -- SELECT THIS SECTION OF OPTIONS IF USING RECORD TYPE -- OneRecType[\s\S]*?### TODO: -- RecordType Options -- TwoRecType -- SELECT THIS SECTION OF OPTIONS IF USING RECORD TYPE -- TwoRecType/);

        });

    });

    test('given the first record type inactive, writes the first active one as RecordTypeId and keeps the inactive one as a commented option (#166)', async () => {

        const isActiveByXMLDetail = RecordTypeService.isActiveByXMLDetail.bind(RecordTypeService);
        jest.spyOn(RecordTypeService, 'isActiveByXMLDetail').mockImplementation((recordTypeXMLDetail) =>
            (recordTypeXMLDetail as { fullName: string[] }).fullName[0] === 'OneRecType' ? false : isActiveByXMLDetail(recordTypeXMLDetail)
        );

        const inactiveFirstRecipeFiles = await generateRecipeFiles(createFakerService);
        const recipeText = inactiveFirstRecipeFiles.map(recipeFile => recipeFile.content).join('\n');

        expect(recipeText).toMatch(buildRecordTypeIdBlockPattern('TwoRecType', 'OneRecType'));
        expect(collectRecordTypeIdsByObject(inactiveFirstRecipeFiles.map(recipeFile => yaml.load(recipeFile.content)))).toEqual({
            Example_Everything__c: ['Example_Everything__c.TwoRecType']
        });

    });

    test('js-yaml loads every RecordTypeId it writes as exactly one developer name', () => {

        expect(collectRecordTypeIdsByObject(recipeFiles.map(recipeFile => yaml.load(recipeFile.content)))).toEqual({
            Example_Everything__c: ['Example_Everything__c.OneRecType']
        });

    });

    testRequiringPyYaml('PyYAML loads every RecordTypeId it writes as exactly one developer name', () => {

        const pyYamlLoadedRecipes = PythonTestHarness.loadWithPyYaml(recipeFiles.map(recipeFile => recipeFile.content));

        expect(collectRecordTypeIdsByObject(pyYamlLoadedRecipes)).toEqual({
            Example_Everything__c: ['Example_Everything__c.OneRecType']
        });

    });

    /*
        Nesting moves an object's lines four spaces deeper per friends: level and fills in the lookups
        to its ancestors and to lower-level parents -- nothing else. So every object loads with the
        same fields as the flat recipe, apart from a lookup that was the REFERENCE ID REQUIRED TODO
        (null) and is now a parent's nickname (#46, #189); a TODO that names its parent still loads
        as null. For snowfakery, which stays flat, the two are identical.
    */
    test('every object loads with the same fields as the flat recipe, apart from the lookups nesting wired', async () => {

        const objectInfoWrapper = await processMockMetadata(createFakerService);
        const loadObjectRecipes = (recipeContents: string[]): LoadedObjectRecipe[] =>
            flattenObjectRecipes(recipeContents.flatMap(recipeContent => yaml.load(recipeContent) as LoadedObjectRecipe[]));

        // EVERY OCCURRENCE IS HELD TO ITS OBJECT'S FLAT RECIPE -- A SELF-LOOKUP'S NESTED ITERATION AS MUCH AS THE OBJECT ITSELF (#188)
        const writtenObjectRecipes = loadObjectRecipes(objectInfoWrapper.RecipeFiles.map(recipeFile => recipeFile.content));
        const flatObjectRecipes = new Map(loadObjectRecipes(new RelationshipService().generateSeparateRecipeFiles(objectInfoWrapper, false).map(recipeFile => recipeFile.content))
            .map(objectRecipe => [objectRecipe.object, objectRecipe]));
        const nicknames = new Set(Array.from(flatObjectRecipes.values()).map(objectRecipe => (objectRecipe as unknown as { nickname: string }).nickname));

        expect([...new Set(writtenObjectRecipes.map(objectRecipe => objectRecipe.object))].sort()).toEqual(Array.from(flatObjectRecipes.keys()).sort());
        expect(writtenObjectRecipes.filter(objectRecipe => objectRecipe.object === 'Example_Everything__c')).toHaveLength(1);

        let wiredLookupCount = 0;
        writtenObjectRecipes.forEach(writtenObjectRecipe => {
            const objectApiName = writtenObjectRecipe.object;
            const writtenFields = writtenObjectRecipe.fields ?? {};
            const flatFields = flatObjectRecipes.get(objectApiName).fields ?? {};
            expect(Object.keys(writtenFields)).toEqual(Object.keys(flatFields));
            Object.keys(flatFields).forEach(fieldApiName => {
                if ( flatFields[fieldApiName] === null && nicknames.has(writtenFields[fieldApiName] as string) ) {
                    wiredLookupCount++;
                    return;
                }
                expect([objectApiName, fieldApiName, writtenFields[fieldApiName]]).toEqual([objectApiName, fieldApiName, flatFields[fieldApiName]]);
            });
        });

        expect(wiredLookupCount > 0).toBe(objectInfoWrapper.RecipeFiles.some(recipeFile => recipeFile.content.includes('friends:')));

    });

    test('a self-lookup is written once, a TODO, in either backend: no nested copy (#733)', () => {

        const everythingRecipes = flattenObjectRecipes(recipeFiles.flatMap(recipeFile => yaml.load(recipeFile.content) as LoadedObjectRecipe[]))
            .filter(objectRecipe => objectRecipe.object === 'Example_Everything__c') as Array<LoadedObjectRecipe & { nickname: string }>;

        expect(everythingRecipes.map(objectRecipe => [objectRecipe.nickname, objectRecipe.fields.Example_Everything_Lookup__c])).toEqual([['Example_Everything__c_NickName', null]]);
        expect(everythingRecipes[0].friends?.map(friend => friend.object) ?? []).not.toContain('Example_Everything__c');
        expect(recipeFiles.some(recipeFile => recipeFile.content.includes('_child_NickName'))).toBe(false);

    });

    // Account/fields/ParentId IS "<type>Hierarchy</type>" AND Contact/fields/ReportsToId A BARE Lookup, NEITHER WITH A <referenceTo> (#400)
    test.each([
        ['Account', 'ParentId'],
        ['Contact', 'ReportsToId']
    ])('a standard %s.%s with no <referenceTo> is a self-lookup from the standard parent map, wired like any other (#400)', (objectApiName, fieldApiName) => {

        const objectRecipes = flattenObjectRecipes(recipeFiles.flatMap(recipeFile => yaml.load(recipeFile.content) as LoadedObjectRecipe[]))
            .filter(objectRecipe => objectRecipe.object === objectApiName) as Array<LoadedObjectRecipe & { nickname: string }>;

        expect(objectRecipes.map(objectRecipe => [objectRecipe.nickname, objectRecipe.fields[fieldApiName]])).toEqual([[`${objectApiName}_NickName`, null]]);

        const recipeText = recipeFiles.map(recipeFile => recipeFile.content).join('\n');
        expect(recipeText).toMatch(new RegExp(`^ +${fieldApiName}: ${RelationshipService.referenceIdRequiredTodo}( -- ${objectApiName})?$`, 'm'));
        expect(recipeText).not.toContain('hierarchy does not exist');

    });

    /*
        THE RECIPE COCKPIT'S NESTED WRITER FIXTURE IS THIS PIPELINE'S OUTPUT BEFORE #733, WHICH WROTE A SELF-LOOKUP COPY THE
        COCKPIT STILL READS; WITH EACH COPY REMOVED BY "Remove self-reference" IT IS TODAY'S OUTPUT, SO A LAYOUT CHANGE FAILS HERE
    */
    test('the first tree is byte-identical to the Recipe Cockpit\'s writer fixture for this backend, once the fixture\'s self-references are removed', () => {

        const fixtureFileName = createFakerService() instanceof FakerJSRecipeFakerService
            ? 'recipe-fakerjs-nested--RelationshipTree_1.yml'
            : undefined;
        if ( !fixtureFileName ) {
            expect(recipeFiles[0].content).not.toContain('friends:');
            return;
        }

        const fixturePath = path.join(__dirname, '..', '..', 'RecipeCockpitService', 'tests', 'mocks', 'recipeWriter', fixtureFileName);
        const fixtureWithoutSelfReferences = [
            { objectApiName: 'Account', selfLookupFieldApiNames: ['ParentId'] },
            { objectApiName: 'Contact', selfLookupFieldApiNames: ['ReportsToId'] },
            { objectApiName: 'Example_Everything__c', selfLookupFieldApiNames: ['Example_Everything_Lookup__c'] }
        ].reduce((recipeText, selfLookupObject) => {
            const removeResult = RecipeSelfReferenceWriter.removeSelfReference(recipeText, { layout: 'nested', objectNickname: `${selfLookupObject.objectApiName}_NickName`, ...selfLookupObject });
            if ( 'refusal' in removeResult ) {
                throw new Error(removeResult.refusal.message);
            }
            return removeResult.recipeText;
        }, fs.readFileSync(fixturePath, 'utf-8'));

        expect(recipeFiles[0].content).toBe(fixtureWithoutSelfReferences);

    });

    // #232: RUN FAKER FLAGS A BARE LINE UNDER A RECORD TYPE TODO AS A PRE-3.29.1 RECIPE, SO NOTHING GENERATED NOW MAY CARRY ONE
    test('no recipe file it writes has a bare record-type variant line Run Faker would flag', () => {

        expect(recipeFiles.some(recipeFile => recipeFile.content.includes(RECORD_TYPE_OPTIONS_TODO_MARKER))).toBe(true);
        recipeFiles.forEach(recipeFile => {
            expect(ExtensionCommandService.findBareRecordTypeVariantLineNumbers(recipeFile.content)).toEqual([]);
        });

    });

    test('every recipe file it writes loads with js-yaml', () => {

        expect(recipeFiles.length).toBeGreaterThan(1);
        recipeFiles.forEach(recipeFile => {
            expect(() => yaml.load(recipeFile.content)).not.toThrow();
        });

    });

    testRequiringPyYaml('every recipe file it writes loads with PyYAML', () => {

        const pyYamlInput = JSON.stringify(recipeFiles.map(recipeFile => ({ fileName: recipeFile.fileName, content: recipeFile.content })));
        const unloadableRecipeFiles = childProcess.execFileSync('python3', ['-c', PYYAML_CHECK], { input: pyYamlInput, encoding: 'utf-8' });

        expect(unloadableRecipeFiles).toBe('');

    });

    /*
        #193: TwoRecType chosen for Example_Everything__c. Its block is generated FOR that record type
        -- the RecordTypeId and every record-type-dependent picklist live, nothing commented -- and
        every other object is written exactly as it is with no selection.
    */
    describe('given a record type selection (#193)', () => {

        let selectionObjectInfoWrapper: ObjectInfoWrapper;
        let defaultObjectInfoWrapper: ObjectInfoWrapper;

        beforeAll(async () => {
            selectionObjectInfoWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType']]]));
            defaultObjectInfoWrapper = await processMockMetadata(createFakerService);
        });

        const selectionRecipeTexts = () => selectionObjectInfoWrapper.RecipeFiles.map(recipeFile => recipeFile.content);
        const loadedEverythingRecipes = () => flattenObjectRecipes(selectionRecipeTexts().flatMap(recipeText => yaml.load(recipeText) as LoadedObjectRecipe[]))
            .filter(objectRecipe => objectRecipe.object === 'Example_Everything__c');

        test('every recipe file loads with js-yaml, and RecordTypeId is the selected record type in every occurrence', () => {

            expect(collectRecordTypeIdsByObject(selectionRecipeTexts().map(recipeText => yaml.load(recipeText)))).toEqual({
                Example_Everything__c: ['Example_Everything__c.TwoRecType']
            });

        });

        testRequiringPyYaml('every recipe file loads with PyYAML exactly as js-yaml loads it', () => {

            expect(PythonTestHarness.loadWithPyYaml(selectionRecipeTexts())).toEqual(selectionRecipeTexts().map(recipeText => yaml.load(recipeText)));

        });

        test('writes no record type option or commented variant for the selected object', () => {

            const everythingRecipe = selectionObjectInfoWrapper.ObjectToObjectInfoMap['Example_Everything__c'].FullRecipe;

            expect(everythingRecipe).not.toContain('RecordType Options');
            expect(everythingRecipe).not.toMatch(/^ *# /m);
            expect(ExtensionCommandService.findBareRecordTypeVariantLineNumbers(everythingRecipe)).toEqual([]);

        });

        test('writes each record-type picklist as a live expression over the selected record type\'s values', () => {

            const fakerService = createFakerService();

            loadedEverythingRecipes().forEach(everythingRecipe => {
                expect(everythingRecipe.fields.Picklist__c).toBe(fakerService.buildPicklistRecipeValueByXMLFieldDetail(['cle', 'willoughby'], {}, 'Picklist__c'));
                expect(everythingRecipe.fields.MultiPicklist__c).toBe(fakerService.buildMultiSelectPicklistRecipeValueByXMLFieldDetail(['chicken', 'egg', 'fish', 'tofu'], {}, 'MultiPicklist__c'));
                expect((everythingRecipe.fields.DependentPicklist__c as { if: Array<{ choice: { pick: { random_choice: string[] } } }> }).if.map(dependentChoice => dependentChoice.choice.pick.random_choice))
                    .toEqual([['tree', 'mulch', 'rocks'], ['tree', 'mulch']]);
            });

        });

        test('writes every other object exactly as with no selection', () => {

            const objectApiNames = Object.keys(defaultObjectInfoWrapper.ObjectToObjectInfoMap).filter(objectApiName => objectApiName !== 'Example_Everything__c');

            expect(objectApiNames.length).toBeGreaterThan(1);
            objectApiNames.forEach(objectApiName => {
                expect([objectApiName, selectionObjectInfoWrapper.ObjectToObjectInfoMap[objectApiName].FullRecipe])
                    .toEqual([objectApiName, defaultObjectInfoWrapper.ObjectToObjectInfoMap[objectApiName].FullRecipe]);
            });

        });

        test('given a selection naming no record type of the object, writes the default with one TODO naming it', async () => {

            const unknownSelectionWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['Gone']]]));
            const ignoredTodo = '\n    ### TODO -- RECORD TYPE SELECTION IGNORED -- "Gone" -- it is not a record type of Example_Everything__c with a valid developer name';

            expect(unknownSelectionWrapper.ObjectToObjectInfoMap['Example_Everything__c'].FullRecipe)
                .toBe(defaultObjectInfoWrapper.ObjectToObjectInfoMap['Example_Everything__c'].FullRecipe.replace('\n    AccountLookup__c:', `${ignoredTodo}\n    AccountLookup__c:`));
            unknownSelectionWrapper.RecipeFiles.forEach(recipeFile => {
                expect(() => yaml.load(recipeFile.content)).not.toThrow();
            });

        });

        test('given one record type, is byte-identical whether or not names the object lacks follow it', async () => {

            const withUnknownNamesWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType']], ['Not_An_Object__c', ['Anything']]]));

            expect(withUnknownNamesWrapper.RecipeFiles).toEqual(selectionObjectInfoWrapper.RecipeFiles);

        });

        test('given an empty selection, writes byte-identical recipe files', async () => {

            const emptySelectionWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection());

            expect(emptySelectionWrapper.RecipeFiles).toEqual(defaultObjectInfoWrapper.RecipeFiles);

        });

    });

    /*
        #196: a selection saved in treecipe.config.json goes through the same walk, but an entry that
        no longer matches the metadata is dropped WHOLE: the object is written exactly as with no
        selection, with no IGNORED TODO, and the walk leaves a report for the command to warn from.
    */
    describe('given a saved record type selection (#196)', () => {

        it('writes a saved selection that still matches exactly as the same selection handed to the command, and reports nothing', async () => {

            const savedSelection = new SavedRecordTypeSelection([['Example_Everything__c', ['TwoRecType', 'OneRecType']]], [['Example_Everything__c', ['OneRecType', 'TwoRecType']]]);
            const savedWrapper = await processMockMetadata(createFakerService, savedSelection);
            const handedWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType', 'OneRecType']]]));

            expect(savedWrapper.RecipeFiles).toEqual(handedWrapper.RecipeFiles);
            expect(SavedRecordTypeSelection.isReportEmpty(savedSelection.buildReport())).toBe(true);

        });

        it('drops an entry naming a record type the object no longer has, writing the object as with no selection', async () => {

            const savedSelection = new SavedRecordTypeSelection([['Example_Everything__c', ['TwoRecType', 'Gone']], ['Not_An_Object__c', ['Anything']]]);
            const savedWrapper = await processMockMetadata(createFakerService, savedSelection);
            const defaultWrapper = await processMockMetadata(createFakerService);

            expect(savedWrapper.RecipeFiles).toEqual(defaultWrapper.RecipeFiles);
            expect(savedSelection.buildReport()).toEqual({
                droppedEntries: [{ objectApiName: 'Example_Everything__c', missingDeveloperNames: ['Gone'] }],
                missingObjectApiNames: ['Not_An_Object__c'],
                newRecordTypes: []
            });

        });

        it('generates a record type added since the selection was saved as before, and reports it for that object only', async () => {

            const savedSelection = new SavedRecordTypeSelection([['Example_Everything__c', ['TwoRecType']]], [['Example_Everything__c', ['TwoRecType']]]);
            const savedWrapper = await processMockMetadata(createFakerService, savedSelection);
            const handedWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType']]]));

            expect(savedWrapper.RecipeFiles).toEqual(handedWrapper.RecipeFiles);
            expect(savedSelection.buildReport().newRecordTypes).toEqual([{ objectApiName: 'Example_Everything__c', developerNames: ['OneRecType'] }]);

        });

    });

    /*
        #194: TwoRecType and OneRecType both chosen. Example_Everything__c is written as one block per
        record type, in selection order, each with its own nickname, RecordTypeId and picklists; every
        file still loads under both parsers, and the Recipe Cockpit reads the second block as an
        occurrence of its own.
    */
    describe('given two record types selected (#194)', () => {

        let multiBlockObjectInfoWrapper: ObjectInfoWrapper;
        let firstOnlyObjectInfoWrapper: ObjectInfoWrapper;

        beforeAll(async () => {
            multiBlockObjectInfoWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType', 'OneRecType']]]));
            firstOnlyObjectInfoWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType']]]));
        });

        const multiBlockRecipeTexts = () => multiBlockObjectInfoWrapper.RecipeFiles.map(recipeFile => recipeFile.content);
        const loadedEverythingRecipes = () => flattenObjectRecipes(multiBlockRecipeTexts().flatMap(recipeText => yaml.load(recipeText) as LoadedObjectRecipe[]))
            .filter(objectRecipe => objectRecipe.object === 'Example_Everything__c') as Array<LoadedObjectRecipe & { nickname: string }>;

        test('writes one block per record type, in selection order, each with its own nickname and RecordTypeId', () => {

            const blocks = loadedEverythingRecipes().filter(objectRecipe => objectRecipe.nickname !== 'Example_Everything__c_child_NickName');

            expect(blocks.map(block => [block.nickname, block.fields.RecordTypeId])).toEqual([
                ['Example_Everything__c_TwoRecType_NickName', 'Example_Everything__c.TwoRecType'],
                ['Example_Everything__c_OneRecType_NickName', 'Example_Everything__c.OneRecType']
            ]);
            expect(blocks.map(block => block.fields.Picklist__c)).toEqual([
                createFakerService().buildPicklistRecipeValueByXMLFieldDetail(['cle', 'willoughby'], {}, 'Picklist__c'),
                createFakerService().buildPicklistRecipeValueByXMLFieldDetail(['cle', 'eastlake'], {}, 'Picklist__c')
            ]);

        });

        test('records the blocks after the first on the object, and the fields of the first block only', () => {

            const everythingInfo = multiBlockObjectInfoWrapper.ObjectToObjectInfoMap['Example_Everything__c'];

            expect(everythingInfo.AdditionalRecordTypeRecipes).toHaveLength(1);
            expect(everythingInfo.Fields).toEqual(firstOnlyObjectInfoWrapper.ObjectToObjectInfoMap['Example_Everything__c'].Fields);
            Object.keys(multiBlockObjectInfoWrapper.ObjectToObjectInfoMap)
                .filter(objectApiName => objectApiName !== 'Example_Everything__c')
                .forEach(objectApiName => expect([objectApiName, multiBlockObjectInfoWrapper.ObjectToObjectInfoMap[objectApiName].AdditionalRecordTypeRecipes]).toEqual([objectApiName, undefined]));

        });

        test('every recipe file loads with js-yaml, and every RecordTypeId is exactly one developer name', () => {

            const recordTypeIds = collectRecordTypeIdsByObject(multiBlockRecipeTexts().map(recipeText => yaml.load(recipeText)));

            expect(Object.keys(recordTypeIds)).toEqual(['Example_Everything__c']);
            recordTypeIds['Example_Everything__c'].forEach(recordTypeId => {
                expect(['Example_Everything__c.TwoRecType', 'Example_Everything__c.OneRecType']).toContain(recordTypeId);
            });
            multiBlockRecipeTexts().forEach(recipeText => {
                expect(ExtensionCommandService.findBareRecordTypeVariantLineNumbers(recipeText)).toEqual([]);
            });

        });

        testRequiringPyYaml('every recipe file loads with PyYAML exactly as js-yaml loads it', () => {

            expect(PythonTestHarness.loadWithPyYaml(multiBlockRecipeTexts())).toEqual(multiBlockRecipeTexts().map(recipeText => yaml.load(recipeText)));

        });

        test('an object whose fields are walked twice gets them appended to every block alike, as FullRecipe always has', async () => {

            jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockImplementation(createFakerService);
            jest.spyOn(ConfigurationService, 'getCustomRelationshipMappings').mockReturnValue({});
            jest.spyOn(ConfigurationService, 'getCustomCompoundAddressFields').mockReturnValue([]);
            const directoryProcessor = new DirectoryProcessor();
            const objectInfoWrapper = await directoryProcessor.processAllObjectsAndRelationships(vscode.Uri.file(MOCK_OBJECTS_PATH), undefined, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType', 'OneRecType']]]));

            await directoryProcessor.processDirectory(vscode.Uri.file(path.join(MOCK_OBJECTS_PATH, 'Example_Everything__c')), objectInfoWrapper);

            const everythingInfo = objectInfoWrapper.ObjectToObjectInfoMap['Example_Everything__c'];
            expect(everythingInfo.AdditionalRecordTypeRecipes).toHaveLength(1);
            [everythingInfo.FullRecipe, everythingInfo.AdditionalRecordTypeRecipes[0]].forEach(blockRecipe => {
                expect(blockRecipe.match(/^ {4}Picklist__c: /gm)).toHaveLength(2);
                expect(blockRecipe.match(/^- object: /gm)).toHaveLength(1);
            });

        });

        test('the Recipe Cockpit reads the second block as an occurrence of its own, by nickname', () => {

            const everythingRecipeText = multiBlockRecipeTexts().find(recipeText => recipeText.includes('Example_Everything__c_OneRecType_NickName'));
            const everythingEntry = RecipeCockpitModelBuild.parseRecipeSource(everythingRecipeText).get('Example_Everything__c');

            expect(everythingEntry.nickname).toBe('Example_Everything__c_TwoRecType_NickName');
            expect(everythingEntry.hasIndistinctOccurrences).toBeUndefined();
            expect(everythingEntry.iterations.map(iteration => iteration.nickname)).toContain('Example_Everything__c_OneRecType_NickName');

        });

    });

    /*
        #622: the mock metadata gives no parent record types, so a copy of it gives Account two --
        Business and Partner -- and the selection writes Account and Example_Everything__c, a child
        of Account, as two blocks each, every block carrying its own children.
    */
    describe('given every record type block carrying its own children (#622)', () => {

        const ACCOUNT_RECORD_TYPE_NAMES = ['Business', 'Partner'];
        const buildSelection = (isChildTreeCopiedPerRecordTypeBlock: boolean) => new RecordTypeSelection([
            ['Account', ACCOUNT_RECORD_TYPE_NAMES],
            ['Example_Everything__c', ['TwoRecType', 'OneRecType']]
        ], isChildTreeCopiedPerRecordTypeBlock);

        let objectsCopyPath: string;
        let copiedRecipeTexts: string[];
        let firstBlockOnlyRecipeTexts: string[];

        beforeAll(async () => {
            const metadataCopyPath = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-622-'));
            objectsCopyPath = path.join(metadataCopyPath, 'objects');
            fs.cpSync(MOCK_OBJECTS_PATH, objectsCopyPath, { recursive: true });
            fs.mkdirSync(path.join(objectsCopyPath, 'Account', 'recordTypes'));
            ACCOUNT_RECORD_TYPE_NAMES.forEach(recordTypeName => fs.writeFileSync(
                path.join(objectsCopyPath, 'Account', 'recordTypes', `${recordTypeName}.recordType-meta.xml`),
                `<?xml version="1.0" encoding="UTF-8"?>\n<RecordType xmlns="http://soap.sforce.com/2006/04/metadata">\n    <fullName>${recordTypeName}</fullName>\n    <active>true</active>\n    <label>${recordTypeName}</label>\n</RecordType>\n`
            ));
            copiedRecipeTexts = (await processMockMetadata(createFakerService, buildSelection(true), objectsCopyPath)).RecipeFiles.map(recipeFile => recipeFile.content);
            firstBlockOnlyRecipeTexts = (await processMockMetadata(createFakerService, buildSelection(false), objectsCopyPath)).RecipeFiles.map(recipeFile => recipeFile.content);
        });

        afterAll(() => {
            fs.rmSync(path.dirname(objectsCopyPath), { recursive: true, force: true });
        });

        const loadEntries = (recipeTexts: string[]) => recipeTexts.map(recipeText => flattenObjectRecipes(yaml.load(recipeText) as LoadedObjectRecipe[]) as Array<LoadedObjectRecipe & { nickname: string }>);
        const countByObject = (recipeTexts: string[]) => loadEntries(recipeTexts).flat().reduce((objectCounts, objectRecipe) => objectCounts.set(objectRecipe.object, (objectCounts.get(objectRecipe.object) ?? 0) + 1), new Map<string, number>());

        test('every recipe file loads with js-yaml, and every nickname in a file is unique and an api name', () => {

            loadEntries(copiedRecipeTexts).forEach(objectRecipes => {
                const nicknames = objectRecipes.map(objectRecipe => objectRecipe.nickname);
                expect(new Set(nicknames).size).toBe(nicknames.length);
                expect(nicknames.filter(nickname => !SalesforceApiName.isApiName(nickname))).toEqual([]);
            });

        });

        test('each child of Account is written once per Account block, the child with blocks of its own with all of them', () => {

            const copiedCounts = countByObject(copiedRecipeTexts);
            const firstBlockOnlyCounts = countByObject(firstBlockOnlyRecipeTexts);

            // TWO BLOCKS, AND NO SELF-LOOKUP COPY IN EITHER BACKEND (#733)
            expect(firstBlockOnlyCounts.get('Account')).toBe(2);
            expect(copiedCounts.get('Account')).toBe(firstBlockOnlyCounts.get('Account'));
            expect(copiedCounts.get('Contact')).toBe(2 * firstBlockOnlyCounts.get('Contact'));
            expect(copiedCounts.get('Example_Everything__c')).toBe(2 * firstBlockOnlyCounts.get('Example_Everything__c'));
            expect(loadEntries(copiedRecipeTexts).flat().map(objectRecipe => objectRecipe.nickname)).toEqual(expect.arrayContaining([
                'Example_Everything__c_TwoRecType_Account_Partner_NickName',
                'Example_Everything__c_OneRecType_Account_Partner_NickName'
            ]));

        });

        testRequiringPyYaml('every recipe file loads with PyYAML exactly as js-yaml loads it', () => {

            expect(PythonTestHarness.loadWithPyYaml(copiedRecipeTexts)).toEqual(copiedRecipeTexts.map(recipeText => yaml.load(recipeText)));

        });

    });

});

/*
    Generation, Run Faker by Recipe, the Collections API conversion and the inserts, over the mock
    metadata: the lookups #46 left as TODOs because their parent was not an ancestor --
    MasterDetailMadness__c's master-detail to MegaMapMadness__c and Order_Item__c's lookup to
    Product__c -- are now wired and resolve to records of the right object (#189). Every count is
    raised to 2, so each parent has several records to resolve to, nested or not.
*/
describe('a faker-js recipe from the mock metadata inserts with every wired lookup resolved (#189)', () => {

    type InsertedRecord = Record<string, unknown> & { Id: string };

    test('MasterDetailMadness__c and Order_Item__c resolve to records of the parent they name, spread across its records', async () => {

        const objectInfoWrapper = await processMockMetadata(() => new FakerJSRecipeFakerService());
        const recipeFile = objectInfoWrapper.RecipeFiles.find(generatedRecipeFile => generatedRecipeFile.objects.includes('MasterDetailMadness__c'));
        expect(recipeFile.objects).toEqual(expect.arrayContaining(['MegaMapMadness__c', 'Order_Item__c', 'Order__c', 'Product__c', 'Contact']));

        const recipeContent = recipeFile.content.replace(/^( *count:) 1$/gm, '$1 2');
        jest.spyOn(fs, 'readFileSync').mockReturnValueOnce(recipeContent);
        const fakerJSRecipeProcessor = new FakerJSRecipeProcessor();
        const fakerJson = await fakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile('recipe.yml');
        const collectionsByObject = fakerJSRecipeProcessor.transformFakerJsonDataToCollectionApiFormattedFilesBySObject(fakerJson);

        const collectionsApiFileNames = CollectionsApiService.sortCollectionApiFilesByRelationshipLevel(
            Array.from(collectionsByObject.keys()).map(objectApiName => CollectionsApiService.buildCollectionsApiFileNameBySobjectName(objectApiName)),
            objectInfoWrapper
        );

        let referenceIdToOrgId: Record<string, string> = {};
        const insertedRecordsByObject: Record<string, InsertedRecord[]> = {};
        let insertedRecordCount = 0;

        collectionsApiFileNames.forEach(collectionsApiFileName => {
            const objectApiName = CollectionsApiService.getObjectNameFromCollectionsApiFilePath(collectionsApiFileName);
            insertedRecordsByObject[objectApiName] = [];
            const fileRecords = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(JSON.stringify(collectionsByObject.get(objectApiName)), referenceIdToOrgId)).records;
            CollectionsApiService.partitionRecordsIntoInsertRounds(fileRecords).forEach(insertRound => {
                const resolvedRecords = JSON.parse(CollectionsApiService.updateLookupReferencesInCollectionApiJson(JSON.stringify({ records: insertRound }), referenceIdToOrgId)).records;
                const fakeInsertResults = resolvedRecords.map(() => ({ id: `${objectApiName}#${insertedRecordCount++}`, success: true }));
                referenceIdToOrgId = CollectionsApiService.updateReferenceIdMapWithCreatedRecords(referenceIdToOrgId, fakeInsertResults, resolvedRecords);
                resolvedRecords.forEach((resolvedRecord, recordIndex) => insertedRecordsByObject[objectApiName].push({ ...resolvedRecord, Id: fakeInsertResults[recordIndex].id }));
            });
        });

        const idsOf = (objectApiName: string) => insertedRecordsByObject[objectApiName].map(insertedRecord => insertedRecord.Id);
        const valuesOf = (objectApiName: string, fieldApiName: string) => insertedRecordsByObject[objectApiName].map(insertedRecord => insertedRecord[fieldApiName]);
        const expectEveryValueToBeARecordOf = (objectApiName: string, fieldApiName: string, parentObjectApiName: string) => {
            const fieldValues = valuesOf(objectApiName, fieldApiName);
            expect(fieldValues.length).toBeGreaterThan(1);
            fieldValues.forEach(fieldValue => expect(idsOf(parentObjectApiName)).toContain(fieldValue));
            return fieldValues;
        };

        expectEveryValueToBeARecordOf('MasterDetailMadness__c', 'LU_Contact__c', 'Contact');
        const masterDetailParents = expectEveryValueToBeARecordOf('MasterDetailMadness__c', 'MD_MegaMapMadness__c', 'MegaMapMadness__c');
        expectEveryValueToBeARecordOf('Order_Item__c', 'Order__c', 'Order__c');
        const orderItemProducts = expectEveryValueToBeARecordOf('Order_Item__c', 'Product__c', 'Product__c');

        // ROUND-ROBIN: EVERY PARENT RECORD IS USED BEFORE ANY IS USED TWICE
        expect(new Set(masterDetailParents).size).toBe(Math.min(masterDetailParents.length, idsOf('MegaMapMadness__c').length));
        expect(new Set(orderItemProducts).size).toBe(Math.min(orderItemProducts.length, idsOf('Product__c').length));

        // EVERY WIRED LOOKUP IN THE TREE WAS RESOLVED: NO INSERTED VALUE IS STILL A NICKNAME
        const recordNicknames = new Set(JSON.parse(fakerJson).map((generatedRecord: { nickname: string }) => generatedRecord.nickname));
        Object.values(insertedRecordsByObject).flat().forEach(insertedRecord => {
            Object.entries(insertedRecord).forEach(([fieldApiName, fieldValue]) => {
                expect([fieldApiName, recordNicknames.has(fieldValue)]).toEqual([fieldApiName, false]);
            });
        });

    });

});

/*
    #324. The same bar over an object with validation rules: a constrained expression is written
    double-quoted with a "### Driven by" line under it, and every rule not applied is a TODO line at
    the end of the object's block -- every file must still load in both parsers, and load alike.
*/
describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService()],
    ['snowfakery', () => new SnowfakeryRecipeFakerService()]
] as const)('Generate Treecipe with the %s backend, over validation rules', (unusedBackend, createFakerService) => {

    const VALIDATION_RULE_OBJECTS_PATH = path.join(__dirname, 'mocks', 'ValidationRuleSalesforceMetadataDirectory', 'objects');
    let recipeFiles: RecipeFileOutput[];

    beforeAll(async () => {
        jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockImplementation(createFakerService);
        jest.spyOn(ConfigurationService, 'getCustomRelationshipMappings').mockReturnValue({});
        jest.spyOn(ConfigurationService, 'getCustomCompoundAddressFields').mockReturnValue([]);
        recipeFiles = (await new DirectoryProcessor().processAllObjectsAndRelationships(vscode.Uri.file(VALIDATION_RULE_OBJECTS_PATH))).RecipeFiles;
    });

    test('writes driven and not-applied rule lines, so the checks below are about them', () => {

        const recipeText = recipeFiles.map(recipeFile => recipeFile.content).join('\n');

        expect(recipeText).toMatch(/^ {4}(?: {4})*Amount__c: "\$\{\{.*\}\}"\n {20}(?: {4})*### Driven by ValidationRule "Require_Amount_Maximum", "Require_Amount_Minimum"$/m);
        expect(recipeText).toMatch(/^ {4}(?: {4})*### TODO -- VALIDATION RULE NOT APPLIED -- "Complex_Formula" -- /m);

    });

    test('js-yaml loads every recipe file it writes', () => {

        recipeFiles.forEach(recipeFile => {
            expect(() => yaml.load(recipeFile.content)).not.toThrow();
        });

    });

    testRequiringPyYaml('PyYAML loads every recipe file it writes exactly as js-yaml loads it', () => {

        const recipeTexts = recipeFiles.map(recipeFile => recipeFile.content);

        expect(PythonTestHarness.loadWithPyYaml(recipeTexts)).toEqual(recipeTexts.map(recipeText => yaml.load(recipeText)));

    });

});

// #694: EVERY STANDARD ADDRESS IS WRITTEN AS ITS PARTS, RETRIEVED OR NOT, AND NO TYPELESS ONE IS A TODO LINE
describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService()],
    ['snowfakery', () => new SnowfakeryRecipeFakerService()]
] as const)('Generate Treecipe with the %s backend, over standard compound addresses (#694)', (unusedBackend, createFakerService) => {

    const STANDARD_ADDRESS_OBJECTS_PATH = path.join(__dirname, 'mocks', 'StandardCompoundAddressSalesforceMetadataDirectory', 'objects');
    let loadedObjectRecipes: LoadedObjectRecipe[];
    let recipeTexts: string[];

    beforeAll(async () => {
        const recipeFiles = (await processMockMetadata(createFakerService, undefined, STANDARD_ADDRESS_OBJECTS_PATH)).RecipeFiles;
        recipeTexts = recipeFiles.map(recipeFile => recipeFile.content);
        loadedObjectRecipes = flattenObjectRecipes(recipeTexts.flatMap(recipeText => yaml.load(recipeText) as LoadedObjectRecipe[]));
    });

    const fieldNamesOfObject = (objectApiName: string): string[] =>
        Object.keys(loadedObjectRecipes.find(objectRecipe => objectRecipe.object === objectApiName)?.fields ?? {});

    test.each([
        ['Quote', ['BillingStreet', 'BillingCity', 'ShippingCountry', 'QuoteToPostalCode', 'AdditionalState']],
        ['Order', ['BillingStreet', 'ShippingCountry']],
        ['WorkOrder', ['Street', 'City', 'State', 'PostalCode', 'Country']],
        ['Account', ['ShippingStreet', 'PersonMailingStreet', 'PersonMailingCountry']]
    ])('%s carries its address parts', (objectApiName, expectedFieldApiNames) => {

        expect(fieldNamesOfObject(objectApiName)).toEqual(expect.arrayContaining(expectedFieldApiNames));

    });

    test('no recipe carries a compound address line or a person account address it has no file for', () => {

        const recipeText = recipeTexts.join('\n');

        expect(recipeText).not.toMatch(/^ +(BillingAddress|ShippingAddress|PersonMailingAddress):/m);
        expect(recipeText).not.toMatch(/PersonOther/);

    });

    test('the typeless field on an object with no standard address is still a TODO line', () => {

        expect(recipeTexts.join('\n')).toMatch(/^ +Site__c: ### TODO -- REVIEW THIS LINE/m);

    });

    testRequiringPyYaml('PyYAML loads every recipe file it writes exactly as js-yaml loads it', () => {

        expect(PythonTestHarness.loadWithPyYaml(recipeTexts)).toEqual(recipeTexts.map(recipeText => yaml.load(recipeText)));

    });

});

/*
    #462. Both backends evaluate a record's fields top to bottom, so a dependent picklist written
    above its controlling field failed every faker-js record of its object and gave snowfakery
    values the controller does not allow. readDirectory lists DependentPicklist__c before
    Picklist__c, so the mock metadata wrote exactly that. Every block of every recipe, in both
    backends and with several record type blocks, must list each controller above its dependents.
*/
describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService()],
    ['snowfakery', () => new SnowfakeryRecipeFakerService()]
] as const)('Generate Treecipe with the %s backend writes every controlling field above its dependent picklists (#462)', (unusedBackend, createFakerService) => {

    const findDependentsAboveControllers = (objectInfoWrapper: ObjectInfoWrapper): { checkedPairCount: number, misorderedPairs: string[] } => {

        const controllingFieldByObjectAndField = new Map<string, string>();
        Object.entries(objectInfoWrapper.ObjectToObjectInfoMap).forEach(([objectApiName, objectInfo]) => {
            (objectInfo.Fields ?? []).forEach(fieldInfo => {
                if ( fieldInfo.controllingField ) {
                    controllingFieldByObjectAndField.set(`${objectApiName}.${fieldInfo.fieldName.toLowerCase()}`, fieldInfo.controllingField.toLowerCase());
                }
            });
        });

        let checkedPairCount = 0;
        const misorderedPairs: string[] = [];
        const loadedObjectRecipes = flattenObjectRecipes(objectInfoWrapper.RecipeFiles.flatMap(recipeFile => yaml.load(recipeFile.content) as LoadedObjectRecipe[]));
        loadedObjectRecipes.forEach(objectRecipe => {
            const lowerCaseFieldNames = Object.keys(objectRecipe.fields ?? {}).map(fieldName => fieldName.toLowerCase());
            lowerCaseFieldNames.forEach((fieldName, fieldIndex) => {
                const controllingFieldName = controllingFieldByObjectAndField.get(`${objectRecipe.object}.${fieldName}`);
                const controllingFieldIndex = controllingFieldName === undefined ? -1 : lowerCaseFieldNames.indexOf(controllingFieldName);
                if ( controllingFieldIndex === -1 ) {
                    return;
                }
                checkedPairCount++;
                if ( controllingFieldIndex > fieldIndex ) {
                    misorderedPairs.push(`${objectRecipe.object}: ${fieldName} above ${controllingFieldName}`);
                }
            });
        });
        return { checkedPairCount, misorderedPairs };

    };

    test('with the default record type', async () => {

        const { checkedPairCount, misorderedPairs } = findDependentsAboveControllers(await processMockMetadata(createFakerService));

        expect(misorderedPairs).toEqual([]);
        expect(checkedPairCount).toBeGreaterThanOrEqual(2);

    });

    test('in every record type block', async () => {

        const objectInfoWrapper = await processMockMetadata(createFakerService, new RecordTypeSelection([['Example_Everything__c', ['TwoRecType', 'OneRecType']]]));
        const { checkedPairCount, misorderedPairs } = findDependentsAboveControllers(objectInfoWrapper);

        expect(misorderedPairs).toEqual([]);
        expect(checkedPairCount).toBeGreaterThanOrEqual(4);

    });

});
