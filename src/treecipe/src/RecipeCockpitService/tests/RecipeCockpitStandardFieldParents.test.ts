import * as path from 'path';
import * as yaml from 'js-yaml';

/*
    #400: a standard lookup or hierarchy field with no <referenceTo> (Account.ParentId, Case.ContactId)
    takes its parent from StandardFieldParentReferenceMap. Runs Generate Treecipe's real pipeline
    over a fixture of such fields with each backend, then asks the Recipe Cockpit's own readers what
    the card offers -- Wire lookup (#151) and Add parent (#294) -- from what was written.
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
                        return realFs.readdirSync(directoryUri.fsPath, { withFileTypes: true })
                            .map((entry: { name: string; isDirectory: () => boolean }) => [entry.name, entry.isDirectory() ? 2 : 1])
                            .sort(([first]: [string], [second]: [string]) => ( first < second ? -1 : ( first > second ? 1 : 0 ) ));
                    } catch {
                        return [];
                    }
                },
                readFile: async (fileUri: { fsPath: string }) => realFs.readFileSync(fileUri.fsPath)
            }
        },
        Uri: {
            file: toUri,
            joinPath: (baseUri: { fsPath: string }, ...segments: string[]) => toUri(realPath.join(baseUri.fsPath, ...segments))
        },
        window: { showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn() },
        FileType: { Directory: 2, File: 1, SymbolicLink: 64 },
        ThemeIcon: jest.fn()
    };
}, { virtual: true });

import * as vscode from 'vscode';
import { ConfigurationService } from '../../ConfigurationService/ConfigurationService';
import { RecipeFakerServiceFactory } from '../../FakerRecipeProcessor/RecipeFakerServiceFactory';
import { DirectoryProcessor } from '../../DirectoryProcessingService/DirectoryProcessor';
import { IRecipeFakerService } from '../../RecipeFakerService.ts/IRecipeFakerService';
import { FakerJSRecipeFakerService } from '../../RecipeFakerService.ts/FakerJSRecipeFakerService/FakerJSRecipeFakerService';
import { SnowfakeryRecipeFakerService } from '../../RecipeFakerService.ts/SnowfakeryRecipeFakerService/SnowfakeryRecipeFakerService';
import { ObjectInfoWrapper } from '../../ObjectInfoWrapper/ObjectInfoWrapper';
import { RelationshipService } from '../../RelationshipService/RelationshipService';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { ILookupWiringContext, IRecipeFilterLookup, RecipeCockpitRecipeWriter } from '../../RecipeWriter/RecipeCockpitRecipeWriter';
import { RecipeCockpitSelfReferenceModel } from '../RecipeCockpitSelfReferenceModel';
import { RecipeCockpitTreeSelectionStore } from '../RecipeCockpitTreeSelectionStore';
import { IRecipeCockpitFieldViewModel, IRecipeCockpitTreeViewModel } from '../RecipeCockpitViewModel';

const STANDARD_FIELD_PARENT_OBJECTS_PATH = path.join(__dirname, '..', '..', 'DirectoryProcessingService', 'tests', 'mocks', 'StandardFieldParentSalesforceMetadataDirectory', 'objects');

type LoadedObjectRecipe = { object: string; nickname: string; fields: Record<string, unknown> | null; friends?: LoadedObjectRecipe[] };

const flattenObjectRecipes = (objectRecipes: LoadedObjectRecipe[]): LoadedObjectRecipe[] =>
    objectRecipes.flatMap(objectRecipe => [objectRecipe, ...flattenObjectRecipes(objectRecipe.friends ?? [])]);

async function generate(createFakerService: () => IRecipeFakerService): Promise<ObjectInfoWrapper> {

    jest.spyOn(RecipeFakerServiceFactory, 'getFakerImplementationByExtensionConfigSelection').mockImplementation(createFakerService);
    jest.spyOn(ConfigurationService, 'getCustomRelationshipMappings').mockReturnValue({});
    jest.spyOn(ConfigurationService, 'getCustomCompoundAddressFields').mockReturnValue([]);

    return new DirectoryProcessor().processAllObjectsAndRelationships(vscode.Uri.file(STANDARD_FIELD_PARENT_OBJECTS_PATH));

}

// WHAT THE COCKPIT READS FROM THE OBJECTS WRAPPER IT WRITES: A JSON ROUND TRIP, THEN ITS OWN LOOKUP READER AND THE RELATIONSHIP LEVELS
function buildWiringContext(objectInfoWrapper: ObjectInfoWrapper): ILookupWiringContext {

    const wrapperObjects = JSON.parse(JSON.stringify(objectInfoWrapper.ObjectToObjectInfoMap)) as Record<string, { RelationshipDetail?: { level?: number } }>;
    const parentLookupsByObjectApiName = new Map<string, IRecipeFilterLookup[]>();
    const levelsByObjectApiName = new Map<string, number>();

    Object.entries(wrapperObjects).forEach(([objectApiName, wrapperObject]) => {
        parentLookupsByObjectApiName.set(objectApiName, RecipeCockpitModelBuild.readParentLookups(wrapperObject.RelationshipDetail));
        if ( typeof wrapperObject.RelationshipDetail?.level === 'number' ) {
            levelsByObjectApiName.set(objectApiName, wrapperObject.RelationshipDetail.level);
        }
    });

    return { parentLookupsByObjectApiName, levelsByObjectApiName };

}

describe.each([
    ['faker-js', () => new FakerJSRecipeFakerService(), true],
    ['snowfakery', () => new SnowfakeryRecipeFakerService(), false]
] as const)('standard field parents (#400) in the Recipe Cockpit, with the %s backend', (unusedBackend, createFakerService, isNestingBackend) => {

    let objectInfoWrapper: ObjectInfoWrapper;
    let accountTreeRecipe: string;
    let wiringContext: ILookupWiringContext;

    beforeAll(async () => {
        objectInfoWrapper = await generate(createFakerService);
        accountTreeRecipe = objectInfoWrapper.RecipeFiles.find(recipeFile => recipeFile.objects.includes('Account')).content;
        wiringContext = buildWiringContext(objectInfoWrapper);
    });

    test('the card lists every mapped field as a lookup to its standard parent, the Hierarchy ParentId included', () => {

        expect(wiringContext.parentLookupsByObjectApiName.get('Account')).toEqual([{ fieldApiName: 'ParentId', parentObjectApiName: 'Account' }]);
        expect([...wiringContext.parentLookupsByObjectApiName.get('Case')].sort((first, second) => ( first.fieldApiName < second.fieldApiName ? -1 : 1 ))).toEqual([
            { fieldApiName: 'AccountId', parentObjectApiName: 'Account' },
            { fieldApiName: 'ContactId', parentObjectApiName: 'Contact' },
            { fieldApiName: 'ParentId', parentObjectApiName: 'Case' }
        ]);

    });

    test('a standard Hierarchy field the map does not name (User.ManagerId) records no lookup and keeps its old value', () => {

        expect(wiringContext.parentLookupsByObjectApiName.get('User').map(parentLookup => parentLookup.fieldApiName)).not.toContain('ManagerId');

        const userRecipe = objectInfoWrapper.RecipeFiles.find(recipeFile => recipeFile.objects.includes('User')).content;
        expect(userRecipe).toContain('ManagerId: "### TODO -- FieldType Not Handled -- hierarchy does not exist in this programs Salesforce field map."');

    });

    test('a custom Hierarchy field with no <referenceTo> (User.Approver__c) is a lookup to User, written once as a TODO like any self-lookup (#763)', () => {

        expect(wiringContext.parentLookupsByObjectApiName.get('User')).toEqual([{ fieldApiName: 'Approver__c', parentObjectApiName: 'User' }]);

        const userRecipe = objectInfoWrapper.RecipeFiles.find(recipeFile => recipeFile.objects.includes('User')).content;
        expect(userRecipe).toMatch(new RegExp(`^ +Approver__c: ${RelationshipService.referenceIdRequiredTodo}$`, 'm'));
        const userRecipes = flattenObjectRecipes(yaml.load(userRecipe) as LoadedObjectRecipe[]).filter(objectRecipe => objectRecipe.object === 'User');
        expect(userRecipes.map(objectRecipe => [objectRecipe.nickname, objectRecipe.fields?.Approver__c ?? null])).toEqual([['User_NickName', null]]);

    });

    test('Set up self-reference offers User.Approver__c (User → User), as for any self-lookup (#733, #763)', () => {

        expect(RecipeCockpitSelfReferenceModel.listSelfLookupFieldApiNames('User', wiringContext.parentLookupsByObjectApiName.get('User'))).toEqual(['Approver__c']);

    });

    test('a fixed value for User.Approver__c must be a record Id from the org, as for any lookup (#627, #763)', () => {

        const approverField = { fieldApiName: 'Approver__c', fieldType: 'Hierarchy' } as IRecipeCockpitFieldViewModel;
        const userTree = { objects: [{ objectApiName: 'User', parentLookups: wiringContext.parentLookupsByObjectApiName.get('User') }] } as unknown as IRecipeCockpitTreeViewModel;

        expect(RecipeCockpitTreeSelectionStore.isLookupField(userTree, 'User', approverField)).toBe(true);
        expect(RecipeCockpitTreeSelectionStore.findLookupValueRefusal(userTree, 'User', approverField, 'Jane Approver')).toMatch(/^Not saved: User\.Approver__c /);
        expect(RecipeCockpitTreeSelectionStore.findLookupValueRefusal(userTree, 'User', approverField, '005000000000001AAA')).toBeUndefined();

    });

    test('Account.ParentId and Case.ParentId are self-lookups, written once as a TODO in either backend (#733)', () => {

        const objectRecipes = flattenObjectRecipes(yaml.load(accountTreeRecipe) as LoadedObjectRecipe[]);
        const parentIdsByObject = (objectApiName: string) => objectRecipes
            .filter(objectRecipe => objectRecipe.object === objectApiName)
            .map(objectRecipe => [objectRecipe.nickname, objectRecipe.fields?.ParentId ?? null]);

        expect(parentIdsByObject('Account')).toEqual([['Account_NickName', null]]);
        expect(parentIdsByObject('Case')).toEqual([['Case_NickName', null]]);

    });

    test('Wire lookup offers a mapped lookup to a parent the tree inserts first, and never a self-lookup\'s top record, as for any Lookup', () => {

        const wirings = RecipeCockpitRecipeWriter.listLookupWirings(accountTreeRecipe, wiringContext);
        const wiredFields = wirings.map(wiring => `${wiring.objectApiName}.${wiring.fieldApiName}`);

        expect(wiredFields).not.toContain('Account.ParentId');
        expect(wiredFields).not.toContain('Case.ParentId');
        if ( isNestingBackend ) {
            // NESTED UNDER Account, SO GENERATION ALREADY WIRED IT
            expect(accountTreeRecipe).toMatch(/^ +AccountId: Account_NickName$/m);
            expect(wiredFields).not.toContain('Case.AccountId');
        } else {
            expect(wirings.find(wiring => wiring.fieldApiName === 'AccountId')).toMatchObject({ objectApiName: 'Case', parentObjectApiNames: ['Account'], candidateNicknames: ['Account_NickName'] });
        }

    });

    test('Add parent offers Contact for Case.ContactId, whose parent the recipe does not write', () => {

        const templateObjectApiNames = new Set(Object.keys(RecipeCockpitModelBuild.getParentObjectTemplates(isNestingBackend ? 'faker-js' : 'snowfakery')));
        const additions = RecipeCockpitRecipeWriter.listAddableParentObjects(accountTreeRecipe, wiringContext, templateObjectApiNames);

        expect(additions.filter(addition => addition.fieldApiName === 'ContactId')).toEqual([{ objectApiName: 'Case', fieldApiName: 'ContactId', parentObjectApiName: 'Contact' }]);
        expect(accountTreeRecipe).toMatch(new RegExp(`^ +ContactId: ${RelationshipService.referenceIdRequiredTodo}( -- Contact)?$`, 'm'));

    });

});
