import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn(), showInputBox: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RecipeCockpitService } from '../RecipeCockpitService';
import {
    RECIPE_COCKPIT_TREE_BROKEN_GLYPH_PATH,
    RECIPE_COCKPIT_TREE_GLYPH_TRANSFORM,
    RECIPE_COCKPIT_TREE_IMPACTED_GLYPH_PATH,
    RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH
} from '../RecipeCockpitPanelConstants';
import { RECIPE_COCKPIT_UNGROUPED_TREE_TITLE } from '../RecipeCockpitModelBuild';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import {
    RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY,
    RECIPE_COCKPIT_OBJECT_SELECTION_VERSION,
    RECIPE_COCKPIT_OBJECT_SELECTION_VERSION_WITH_CHAIN_LINK_CASCADE,
    RECIPE_COCKPIT_OBJECT_SELECTION_VERSION_WITHOUT_COUNTS
} from '../RecipeCockpitTreeSelectionStore';
import { RecipeCockpitTreeSelectionStore } from '../RecipeCockpitTreeSelectionStore';
import {
    IRecipeCockpitPanelState,
    IRecipeCockpitRecipeViewModel,
    IRecipeCockpitTreeViewModel
} from '../RecipeCockpitViewModel';
import { RECIPE_COCKPIT_RUN_FAKER_COMMAND } from '../RecipeCockpitTreecipeInsert';
import { RecipeCockpitTreecipeDataOrgs } from '../RecipeCockpitTreecipeDataOrgs';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { RecipeCockpitObjectSelection } from '../RecipeCockpitObjectSelection';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';

/*
    #219: a tree icon on each Treecipe-tab row includes or excludes an object, and its children follow.
    The HOST keeps what the reader excluded by tree folder in workspaceState, computes the cascade,
    and posts it; the generate button generates from a filtered copy and the whole-tree insert (#255) leaves
    an excluded object out.
*/

const HISTORY_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const HISTORY_GENERATED_RECIPES_PATH = path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes');
const CURRENT_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const LEAD_TREE_KEY = 'Lead-ONLY';
const ACCOUNT_RECIPE_FILE_PATH = path.join(HISTORY_GENERATED_RECIPES_PATH, CURRENT_RUN_FOLDER_NAME, ACCOUNT_TREE_KEY, `recipe--${ACCOUNT_TREE_KEY}-2026-09-20T10-00-00.yml`);

const loadRecipe = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(HISTORY_GENERATED_RECIPES_PATH),
    HISTORY_WORKSPACE_ROOT,
    CURRENT_RUN_FOLDER_NAME
).recipeViewModel;

const buildUngroupedTree = (): IRecipeCockpitTreeViewModel => ({
    treeKey: '',
    title: RECIPE_COCKPIT_UNGROUPED_TREE_TITLE,
    folderName: '',
    objects: [],
    fieldCount: 0
});

const buildWorkspaceState = (initialValues: Record<string, unknown> = {}) => {
    const storedValues = new Map<string, unknown>(Object.entries(initialValues));
    return {
        storedValues,
        get: jest.fn((key: string) => storedValues.get(key)) as jest.Mock,
        update: jest.fn((key: string, value: unknown) => {
            if ( value === undefined ) { storedValues.delete(key); } else { storedValues.set(key, JSON.parse(JSON.stringify(value))); }
            return Promise.resolve();
        }) as jest.Mock
    };
};

const storedSelections = (excludedObjectApiNamesByFolderName: Record<string, unknown>, excludedFieldApiNamesByFolderName: Record<string, unknown> = {}) => ({
    version: RECIPE_COCKPIT_OBJECT_SELECTION_VERSION,
    excludedObjectApiNamesByFolderName: excludedObjectApiNamesByFolderName,
    excludedFieldApiNamesByFolderName: excludedFieldApiNamesByFolderName,
    objectCountsByFolderName: {},
    validationRulesOffByFolderName: {},
    chainLinkCascadeFolderNames: []
});

// WHAT A FOLDER STORED BEFORE #824 HOLDS: VERSION 7, WHOSE CHAIN-LINK EXCLUSIONS STILL CASCADE TO THE CHILDREN (#219)
const cascadingStoredSelections = (excludedObjectApiNamesByFolderName: Record<string, unknown>) => {
    const { chainLinkCascadeFolderNames: _notStoredBefore824, ...stored } = storedSelections(excludedObjectApiNamesByFolderName);
    return { ...stored, version: RECIPE_COCKPIT_OBJECT_SELECTION_VERSION_WITH_CHAIN_LINK_CASCADE };
};

// #219'S CASCADE, AS A FOLDER STORED BEFORE #824 KEEPS IT: WHAT THE CASCADE TESTS BELOW DRAW AND GENERATE FROM
const applyCascadingExclusions = (recipe: IRecipeCockpitRecipeViewModel, excludedObjectApiNamesByFolderName: Map<string, Set<string>>) => (
    RecipeCockpitTreeSelectionStore.applyObjectSelections(recipe, excludedObjectApiNamesByFolderName, undefined, undefined, undefined, undefined, undefined, new Set(excludedObjectApiNamesByFolderName.keys()))
);

const ACCOUNT_RATING_LOCK = { objects: [{ objectApiName: 'Account', excludedFieldApiNames: [] as string[], lockedFields: [{ fieldApiName: 'Rating__c', reason: 'controls Sub_Rating__c' }] }] };

const treeOf = (recipe: IRecipeCockpitRecipeViewModel, treeKey: string) => recipe.trees.find(tree => tree.treeKey === treeKey) as IRecipeCockpitTreeViewModel;

describe('RecipeCockpitService, excluding objects in the Treecipe tab (#219)', () => {

    describe('parseRecipeSource', () => {

        it('marks an object written twice with no nickname to tell the occurrences apart, and not one told apart by nickname', () => {

            const indistinct = RecipeCockpitModelBuild.parseRecipeSource('- object: Account\n  fields:\n    Name: a\n- object: Account\n  fields:\n    Name: b\n');
            const distinct = RecipeCockpitModelBuild.parseRecipeSource([
                '- object: Account', '  nickname: Account_NickName', '  fields:', '    Name: a', '  friends:',
                '    - object: Account', '      nickname: Account_child_NickName', '      fields:', '        ParentId: Account_NickName', ''
            ].join('\n'));

            expect(indistinct.get('Account')?.hasIndistinctOccurrences).toBeTrue();
            expect(distinct.get('Account')?.hasIndistinctOccurrences).toBeUndefined();
            expect(distinct.get('Account')?.iterations).toHaveLength(1);

        });

    });

    describe('applyObjectSelections', () => {

        it('leaves every card as it was when nothing is excluded, apart from the field locks #220 adds', () => {

            const recipe = loadRecipe();
            const before = JSON.parse(JSON.stringify(recipe));

            RecipeCockpitTreeSelectionStore.applyObjectSelections(recipe, new Map());

            const after = JSON.parse(JSON.stringify(recipe));
            // A DEPENDENT PICKLIST LOCKS ITS CONTROLLING FIELD, WHICH IS ALL A CARD WITH NOTHING UNTICKED SAYS ABOUT FIELDS
            after.trees.forEach((tree: IRecipeCockpitTreeViewModel) => {
                ( tree.fieldSelection?.objects ?? [] ).forEach(objectFieldSelection => expect(objectFieldSelection.excludedFieldApiNames).toEqual([]));
                delete tree.fieldSelection;
            });
            expect(after).toEqual(before);
            expect(recipe.trees.every(tree => !('objectSelection' in tree))).toBeTrue();

        });

        it('excludes the object, auto-excludes its only child, and counts only the objects the card draws', () => {

            const recipe = loadRecipe();

            applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])]]));

            expect(treeOf(recipe, ACCOUNT_TREE_KEY).objectSelection).toEqual({
                exclusions: [
                    { objectApiName: 'Contact', kind: 'excluded' },
                    { objectApiName: 'OtherChildObject__c', kind: 'autoExcluded', excludedParentObjectApiName: 'Contact' }
                ],
                disabledLookups: [],
                // User IS A LOOKUP TARGET WITH NO RECIPE: IN THE TREE, NOT DRAWN, NOT COUNTED
                includedObjectCount: 1,
                objectCount: 3
            });
            expect(treeOf(recipe, LEAD_TREE_KEY).objectSelection).toBeUndefined();

        });

        it('never counts a lookup target with no recipe as an included parent, so a child it alone would keep follows its other parent', () => {

            const recipe = loadRecipe();
            // Contact ALSO LOOKS UP User, WHICH THE TREE LISTS BUT NO RECIPE GENERATES
            treeOf(recipe, ACCOUNT_TREE_KEY).objects.find(treeObject => treeObject.objectApiName === 'Contact')!.parentLookups.push({ fieldApiName: 'Approver__c', parentObjectApiName: 'User' });

            applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Account'])]]));

            expect(RecipeCockpitTreeSelectionStore.listExcludedObjectApiNames(treeOf(recipe, ACCOUNT_TREE_KEY))).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

        });

        it('builds the cascade and the allow-lists of thousands of cards without a per-card scan of every object', () => {

            const recipe = loadRecipe();
            const cardCount = 11000;
            recipe.objects = Array.from({ length: cardCount }, (_, index) => ({ objectApiName: `Object${index}__c`, recipeFilePath: '', fields: [] }));
            recipe.trees = recipe.objects.map(objectViewModel => ({
                treeKey: `${objectViewModel.objectApiName}-ONLY`,
                title: objectViewModel.objectApiName,
                folderName: `${objectViewModel.objectApiName}-ONLY`,
                objects: [{ objectApiName: objectViewModel.objectApiName, parentLookups: [] }],
                fieldCount: 0
            }));
            const startedAt = Date.now();

            applyCascadingExclusions(recipe, new Map([['Object7__c-ONLY', new Set(['Object7__c'])]]));
            const allowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipe);

            // A PER-CARD REBUILD OF THE NAME MAP TOOK ABOUT 30 s HERE
            expect(Date.now() - startedAt).toBeLessThan(2000);
            expect(allowLists.selectableObjectKeys.size).toBe(cardCount);
            expect(treeOf(recipe, 'Object7__c-ONLY').objectSelection?.includedObjectCount).toBe(0);

        });

        it('drops a stale name silently, and never applies a selection to the ungrouped card', () => {

            const recipe = loadRecipe();
            recipe.trees.push(buildUngroupedTree());

            applyCascadingExclusions(recipe, new Map([
                [ACCOUNT_TREE_KEY, new Set(['Gone__c', 'User'])],
                ['', new Set(['Lead'])],
                ['Vanished-Tree', new Set(['Account'])]
            ]));

            expect(recipe.trees.every(tree => tree.objectSelection === undefined)).toBeTrue();

        });

        it('lists every excluded object of a card, the auto-excluded ones included', () => {

            const recipe = loadRecipe();
            applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Account'])]]));

            expect(RecipeCockpitTreeSelectionStore.listExcludedObjectApiNames(treeOf(recipe, ACCOUNT_TREE_KEY))).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
            expect(RecipeCockpitTreeSelectionStore.listExcludedObjectApiNames(treeOf(recipe, LEAD_TREE_KEY))).toEqual([]);

        });

    });

    describe('the folders that still cascade their chain links (#824)', () => {

        it('reads every folder a version 7 entry excluded an object in as cascading, and none of a version 8 entry that lists none', () => {

            const read = (storedValue: unknown) => RecipeCockpitTreeSelectionStore.readTreeSelections(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedValue })).chainLinkCascadeFolderNames;

            expect(read(cascadingStoredSelections({ [ACCOUNT_TREE_KEY]: ['Contact'], [LEAD_TREE_KEY]: [] }))).toEqual(new Set([ACCOUNT_TREE_KEY]));
            expect(read(storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }))).toEqual(new Set());

        });

        it('keeps a version 8 entry\'s list through a write, only for a folder that still excludes an object, and reads a list out of shape as none', async () => {

            const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: {
                ...storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact'], ['__proto__']: ['Lead'] }),
                chainLinkCascadeFolderNames: [ACCOUNT_TREE_KEY, '__proto__', LEAD_TREE_KEY, 7]
            } });

            expect(RecipeCockpitTreeSelectionStore.readTreeSelections(workspaceState).chainLinkCascadeFolderNames).toEqual(new Set([ACCOUNT_TREE_KEY, '__proto__']));

            await RecipeCockpitTreeSelectionStore.writeObjectSelections(workspaceState, new Map([['__proto__', new Set(['Lead'])]]));

            expect((workspaceState.storedValues.get(RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY) as any).chainLinkCascadeFolderNames).toEqual(['__proto__']);
            const readOutOfShape = (chainLinkCascadeFolderNames: unknown) => RecipeCockpitTreeSelectionStore.readTreeSelections(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: {
                ...storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }),
                chainLinkCascadeFolderNames: chainLinkCascadeFolderNames
            } })).chainLinkCascadeFolderNames;
            expect(readOutOfShape(ACCOUNT_TREE_KEY)).toEqual(new Set());
            expect(readOutOfShape({ [ACCOUNT_TREE_KEY]: true })).toEqual(new Set());

        });

        it('names each required lookup into the tree an unlink plans with, and no other required field nor a lookup only a page layout requires (#824)', () => {

            const recipe = loadRecipe();
            const objectsByApiName = RecipeCockpitTreeSelectionStore.buildObjectsByApiName(recipe);
            const contactFields = objectsByApiName.get('Contact')!.fields;
            const accountLookupField = contactFields.find(field => field.fieldApiName === 'AccountId')!;
            accountLookupField.requiredBy = 'field';
            contactFields.find(field => field.fieldApiName === 'LastName')!.requiredBy = 'field';
            const otherChildFields = objectsByApiName.get('OtherChildObject__c')!.fields;
            otherChildFields.filter(field => treeOf(recipe, ACCOUNT_TREE_KEY).objects.some(treeObject => treeObject.objectApiName === 'OtherChildObject__c'
                && treeObject.parentLookups.some(parentLookup => parentLookup.fieldApiName === field.fieldApiName)))
                .forEach(field => { field.requiredBy = 'layout'; });

            const unlinkInput = RecipeCockpitTreeSelectionStore.buildUnlinkInput(objectsByApiName, treeOf(recipe, ACCOUNT_TREE_KEY), undefined);

            expect(unlinkInput.requiredLookupKeys).toEqual(new Set(['Contact\nAccountId']));
            expect(unlinkInput.selectableObjectApiNames).toEqual(new Set(['Account', 'Contact', 'OtherChildObject__c']));
            expect(unlinkInput.treeObjects.map(treeObject => treeObject.objectApiName)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

        });

    });

    describe('readObjectSelections and writeObjectSelections', () => {

        it('writes what it reads back, a folder named __proto__ included', async () => {

            const workspaceState = buildWorkspaceState();
            const selections = new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])], ['__proto__', new Set(['Lead'])]]);

            await expect(RecipeCockpitTreeSelectionStore.writeObjectSelections(workspaceState, selections)).resolves.toBeTrue();

            expect(workspaceState.storedValues.get(RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY)).toEqual(storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact'], ['__proto__']: ['Lead'] }));
            expect(RecipeCockpitTreeSelectionStore.readObjectSelections(workspaceState)).toEqual(selections);

        });

        it('writes no entry for a folder with nothing excluded', async () => {

            const workspaceState = buildWorkspaceState();

            await RecipeCockpitTreeSelectionStore.writeObjectSelections(workspaceState, new Map([[ACCOUNT_TREE_KEY, new Set<string>()], [LEAD_TREE_KEY, new Set(['Lead'])]]));

            expect(workspaceState.storedValues.get(RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY)).toEqual(storedSelections({ [LEAD_TREE_KEY]: ['Lead'] }));

        });

        it('reads nothing from another shape or version, and drops every entry that is not a folder of object api names', () => {

            const read = (storedValue: unknown) => RecipeCockpitTreeSelectionStore.readObjectSelections(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedValue }));

            expect(read(undefined).size).toBe(0);
            expect(read('Contact').size).toBe(0);
            expect(read({ ...storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }), version: RECIPE_COCKPIT_OBJECT_SELECTION_VERSION + 1 }).size).toBe(0);
            expect(RecipeCockpitTreeSelectionStore.readObjectSelections({ get: () => { throw new Error('no state'); }, update: jest.fn() } as any).size).toBe(0);

            expect(read(storedSelections({
                [ACCOUNT_TREE_KEY]: ['Contact', 'Bad\nName', 7, ''],
                [LEAD_TREE_KEY]: 'Lead',
                '': ['Lead'],
                'Empty-Tree': []
            }))).toEqual(new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])]]));

        });

        it('reads a version 2 entry, written before record counts (#255), as the same exclusions and no counts, and keeps the stored counts on a write', async () => {

            const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: {
                version: RECIPE_COCKPIT_OBJECT_SELECTION_VERSION_WITHOUT_COUNTS,
                excludedObjectApiNamesByFolderName: { [ACCOUNT_TREE_KEY]: ['Contact'] },
                excludedFieldApiNamesByFolderName: {},
                objectCountsByFolderName: { [ACCOUNT_TREE_KEY]: { Account: 9 } }
            } });

            expect(RecipeCockpitTreeSelectionStore.readObjectSelections(workspaceState)).toEqual(new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])]]));
            expect(RecipeCockpitTreeSelectionStore.readTreeSelections(workspaceState).objectCountsByFolderName.size).toBe(0);

            workspaceState.storedValues.set(RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY, { ...storedSelections({}), objectCountsByFolderName: { [ACCOUNT_TREE_KEY]: { Account: 9 } } });
            await RecipeCockpitTreeSelectionStore.writeObjectSelections(workspaceState, new Map([[LEAD_TREE_KEY, new Set(['Lead'])]]));

            expect(workspaceState.storedValues.get(RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY)).toEqual({
                ...storedSelections({ [LEAD_TREE_KEY]: ['Lead'] }),
                objectCountsByFolderName: { [ACCOUNT_TREE_KEY]: { Account: 9 } }
            });

        });

        it('given no workspace state, or a write that fails, says so and answers false', async () => {

            const warningSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            const failingState = { get: jest.fn(), update: jest.fn(() => Promise.reject(new Error('[disk](command:x) full'))) };

            await expect(RecipeCockpitTreeSelectionStore.writeObjectSelections(undefined, new Map())).resolves.toBeFalse();
            await expect(RecipeCockpitTreeSelectionStore.writeObjectSelections(failingState as any, new Map())).resolves.toBeFalse();

            expect(warningSpy).toHaveBeenCalledTimes(2);
            expect(warningSpy.mock.calls[1][0]).not.toContain('[disk](command:x)');

        });

    });

    describe('routePanelMessage, setObjectIncluded', () => {

        const buildDrawnPanelState = (): IRecipeCockpitPanelState => {
            const panelState = RecipeCockpitService.buildInitialPanelState(HISTORY_WORKSPACE_ROOT);
            const recipe = loadRecipe();
            recipe.trees.push(buildUngroupedTree());
            panelState.recipeDataMessage = { command: 'recipeData', recipe: recipe, renderSequence: 4 };
            panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipe);
            return panelState;
        };

        it('allows each object a card with a folder draws, once, and nothing else', () => {

            expect([...RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(buildDrawnPanelState().recipeDataMessage!.recipe).selectableObjectKeys]).toEqual([
                `${ACCOUNT_TREE_KEY}\nAccount`,
                `${ACCOUNT_TREE_KEY}\nContact`,
                `${ACCOUNT_TREE_KEY}\nOtherChildObject__c`,
                `${LEAD_TREE_KEY}\nLead`
            ]);

        });

        it('leaves out an object written twice with no nickname to tell the occurrences apart', () => {

            const recipe = buildDrawnPanelState().recipeDataMessage!.recipe;
            recipe.objects.find(objectViewModel => objectViewModel.objectApiName === 'Contact')!.hasIndistinctOccurrences = true;

            expect([...RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipe).selectableObjectKeys]).not.toContain(`${ACCOUNT_TREE_KEY}\nContact`);

        });

        it('routes a drawn object to its folder, carrying whether it should now be included', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false }, buildDrawnPanelState()))
                .toEqual({ kind: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, folderName: ACCOUNT_TREE_KEY, objectApiName: 'Contact', isIncluded: false });
            expect(RecipeCockpitService.routePanelMessage({ command: 'setObjectIncluded', treeKey: LEAD_TREE_KEY, objectApiName: 'Lead', included: true }, buildDrawnPanelState()))
                .toMatchObject({ isIncluded: true });

        });

        it.each([
            ['an object the card does not draw', { treeKey: ACCOUNT_TREE_KEY, objectApiName: 'User', included: false }],
            ['an object of another card', { treeKey: LEAD_TREE_KEY, objectApiName: 'Contact', included: false }],
            ['the ungrouped card', { treeKey: '', objectApiName: 'Lead', included: false }],
            ['an included that is not a boolean', { treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: 'false' }],
            ['a tree key that is not a string', { treeKey: 7, objectApiName: 'Contact', included: false }],
            ['a nickname the object is not drawn with', { treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', nickname: 'Account_NickName', included: false }],
            ['a nickname that is not a string', { treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', nickname: 7, included: false }]
        ])('does nothing for %s', (_caseName, payload) => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'setObjectIncluded', ...payload } as any, buildDrawnPanelState())).toBeUndefined();

        });

        it('does nothing before "rendered", after "ready" or a failure to draw, or with no model', () => {

            const undrawnPanelState = buildDrawnPanelState();
            undrawnPanelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.buildEmptyTreeHistoryAllowLists();
            expect(RecipeCockpitService.routePanelMessage({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false }, undrawnPanelState)).toBeUndefined();

            const modelLessPanelState = buildDrawnPanelState();
            modelLessPanelState.recipeDataMessage = undefined;
            expect(RecipeCockpitService.routePanelMessage({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false }, modelLessPanelState)).toBeUndefined();

        });

        it('leaves an excluded object out of the whole-tree insert, the auto-excluded ones and a self-lookup\'s iteration included', () => {

            const panelState = buildDrawnPanelState();
            const recipe = panelState.recipeDataMessage!.recipe;
            treeOf(recipe, ACCOUNT_TREE_KEY).objects.push({ objectApiName: 'Account', parentLookups: [], iterationNickname: 'Account_child_NickName' });

            // User IS A LOOKUP TARGET WITH NO RECIPE, SO NOTHING INSERTS IT
            expect(RecipeCockpitTreecipeDataOrgs.listTreeInsertObjectApiNames(RecipeCockpitService, recipe, treeOf(recipe, ACCOUNT_TREE_KEY))).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

            applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])]]));

            expect(RecipeCockpitTreecipeDataOrgs.listTreeInsertObjectApiNames(RecipeCockpitService, recipe, treeOf(recipe, ACCOUNT_TREE_KEY))).toEqual(['Account']);
            expect(RecipeCockpitTreecipeDataOrgs.listTreeInsertObjectApiNames(RecipeCockpitService, recipe, treeOf(recipe, LEAD_TREE_KEY))).toEqual(['Lead']);

        });

    });

    describe('openRecipeCockpitPanel', () => {

        let receivedMessageHandler: (panelMessage: any) => Promise<void>;

        // THE Run Faker by Recipe CALL THE CARD'S INSERT MAKES (#375): THE RECIPE, AND ITS FILTERED COPY ONLY WHEN THE CARD LEAVES SOMETHING OUT
        const resolveRunFakerCall = (treeKey: string): any[] => {
            const panelState = (RecipeCockpitService as any).recipeCockpitPanelState;
            const recipeFilePath = panelState.treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.get(treeKey);
            const filteredRecipe = RecipeCockpitService.resolveRunFakerFilteredRecipe(panelState, treeKey, recipeFilePath, 'Nothing was generated or inserted for');
            return [RECIPE_COCKPIT_RUN_FAKER_COMMAND, recipeFilePath, ...( filteredRecipe ? [filteredRecipe] : [] )];
        };
        let disposeHandler: (() => void) | undefined;
        let postedPanelMessages: any[];

        const lastPosted = (command: string) => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === command);
        const executeCommand = vscode.commands.executeCommand as jest.Mock;

        const buildWebviewPanel = () => ({
            reveal: jest.fn(),
            dispose: jest.fn(),
            onDidDispose: jest.fn().mockImplementation((handler: () => void) => { disposeHandler = handler; return { dispose: jest.fn() }; }),
            webview: {
                html: '',
                postMessage: jest.fn().mockImplementation((hostMessage: any) => { postedPanelMessages.push(hostMessage); return Promise.resolve(true); }),
                onDidReceiveMessage: jest.fn().mockImplementation((messageHandler: (panelMessage: any) => Promise<void>) => {
                    receivedMessageHandler = messageHandler;
                    return { dispose: jest.fn() };
                })
            }
        });

        const openAndDraw = async (workspaceState: ReturnType<typeof buildWorkspaceState>) => {
            await RecipeCockpitService.openRecipeCockpitPanel(HISTORY_WORKSPACE_ROOT, workspaceState);
            await receivedMessageHandler({ command: 'ready' });
            const recipeDataMessage = lastPosted('recipeData');
            await receivedMessageHandler({ command: 'rendered', renderSequence: recipeDataMessage.renderSequence });
            return recipeDataMessage;
        };

        const storedOf = (workspaceState: ReturnType<typeof buildWorkspaceState>) => workspaceState.storedValues.get(RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY);

        beforeEach(() => {
            postedPanelMessages = [];
            executeCommand.mockReset();
            (vscode.window.createWebviewPanel as jest.Mock).mockImplementation(() => buildWebviewPanel());
            jest.spyOn(VSCodeWorkspaceService, 'createStatusBarPhaseItem').mockImplementation((initialMessage: string) => ({ text: initialMessage, dispose: jest.fn() }) as any);
        });

        afterEach(() => {
            disposeHandler?.();
            disposeHandler = undefined;
        });

        it('draws the exclusions workspaceState kept for the folder', async () => {

            const recipeDataMessage = await openAndDraw(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: cascadingStoredSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }) }));

            expect(treeOf(recipeDataMessage.recipe, ACCOUNT_TREE_KEY).objectSelection?.exclusions.map((exclusion: any) => exclusion.objectApiName)).toEqual(['Contact', 'OtherChildObject__c']);

        });

        it('asks which children go too before it stores an unlink (#824), and stores nothing for a child it did not offer', async () => {

            const workspaceState = buildWorkspaceState();
            const recipeDataMessage = await openAndDraw(workspaceState);

            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false });

            expect(storedOf(workspaceState)).toBeUndefined();
            expect(lastPosted('objectSelection')).toBeUndefined();
            expect(lastPosted('unlinkChildren')).toEqual({
                command: 'unlinkChildren',
                renderSequence: recipeDataMessage.renderSequence,
                treeKey: ACCOUNT_TREE_KEY,
                objectApiName: 'Contact',
                candidates: [{ objectApiName: 'OtherChildObject__c', unlinkingParentObjectApiNames: ['Contact'], requiredLookups: [] }]
            });

            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false, alsoUnlinked: ['Account'] });
            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false, alsoUnlinked: ['OtherChildObject__c', 'OtherChildObject__c'] });
            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: true, alsoUnlinked: [] });
            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false, alsoUnlinked: 'OtherChildObject__c' });
            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false, alsoUnlinked: ['__proto__ x'] });

            expect(storedOf(workspaceState)).toBeUndefined();

        });

        it('unlinks the object alone when the pop-up ticks nothing, keeping its child impacted (#824)', async () => {

            const workspaceState = buildWorkspaceState();
            const recipeDataMessage = await openAndDraw(workspaceState);

            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false, alsoUnlinked: [] });

            expect(storedOf(workspaceState)).toEqual(storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }));
            expect(lastPosted('objectSelection').objectSelection).toEqual({
                exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }],
                disabledLookups: [{ objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c', parentObjectApiName: 'Contact' }],
                includedObjectCount: 2,
                objectCount: 3
            });
            expect(lastPosted('objectSelection').renderSequence).toBe(recipeDataMessage.renderSequence);

        });

        it('a folder stored before #824 cascades until its next chain-link click, which stores what the cascade left out', async () => {

            const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: cascadingStoredSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }) });
            const recipeDataMessage = await openAndDraw(workspaceState);

            expect(RecipeCockpitTreeSelectionStore.listExcludedObjectApiNames(treeOf(recipeDataMessage.recipe, ACCOUNT_TREE_KEY))).toEqual(['Contact', 'OtherChildObject__c']);

            // UNLINKING ACCOUNT KEEPS WHAT THE CASCADE LEFT OUT, AND ASKS NOTHING: NO CHILD OF IT IS LEFT INCLUDED WITHOUT A PARENT
            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', included: false });

            expect(storedOf(workspaceState)).toEqual(storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact', 'OtherChildObject__c', 'Account'] }));
            expect(lastPosted('unlinkChildren')).toBeUndefined();

        });

        it('re-linking an object of a folder stored before #824 brings back what it alone cut off, as it did', async () => {

            const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: cascadingStoredSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }) });
            await openAndDraw(workspaceState);

            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: true });

            expect(storedOf(workspaceState)).toEqual(storedSelections({}));
            expect(lastPosted('objectSelection').objectSelection).toBeUndefined();

        });

        it('keeps a toggle, posts the selection back in place, and a reveal and a reopen both draw it', async () => {

            const workspaceState = buildWorkspaceState();
            const recipeDataMessage = await openAndDraw(workspaceState);

            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false, alsoUnlinked: ['OtherChildObject__c'] });

            expect(storedOf(workspaceState)).toEqual(storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact', 'OtherChildObject__c'] }));
            expect(lastPosted('objectSelection')).toEqual({
                command: 'objectSelection',
                renderSequence: recipeDataMessage.renderSequence,
                treeKey: ACCOUNT_TREE_KEY,
                objectSelection: {
                    exclusions: [
                        { objectApiName: 'Contact', kind: 'excluded' },
                        { objectApiName: 'OtherChildObject__c', kind: 'excluded' }
                    ],
                    disabledLookups: [],
                    includedObjectCount: 1,
                    objectCount: 3
                },
                // Sub_Rating__c DEPENDS ON Rating__c, SO THE FIELD LOCK RIDES ALONG (#220)
                fieldSelection: ACCOUNT_RATING_LOCK
            });

            // A REVEAL REPLAYS THE STORED MODEL, WHICH CARRIES THE SELECTION
            postedPanelMessages = [];
            await receivedMessageHandler({ command: 'ready' });
            expect(treeOf(lastPosted('recipeData').recipe, ACCOUNT_TREE_KEY).objectSelection?.includedObjectCount).toBe(1);

            // INCLUDING EACH AGAIN BRINGS IT BACK ALONE (#824)
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastPosted('recipeData').renderSequence });
            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: true });

            expect(storedOf(workspaceState)).toEqual(storedSelections({ [ACCOUNT_TREE_KEY]: ['OtherChildObject__c'] }));

            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'OtherChildObject__c', included: true });

            expect(storedOf(workspaceState)).toEqual(storedSelections({}));
            expect(lastPosted('objectSelection')).toEqual({ command: 'objectSelection', renderSequence: recipeDataMessage.renderSequence, treeKey: ACCOUNT_TREE_KEY, fieldSelection: ACCOUNT_RATING_LOCK });

        });

        it('given a write that fails, posts nothing and generates as before', async () => {

            const workspaceState = buildWorkspaceState();
            await openAndDraw(workspaceState);
            jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            workspaceState.update.mockImplementation(() => Promise.reject(new Error('read-only')));

            await receivedMessageHandler({ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: false });

            expect(lastPosted('objectSelection')).toBeUndefined();

        });

        it('runs a card with nothing excluded on its recipe exactly as before', async () => {

            await openAndDraw(buildWorkspaceState());

            expect(resolveRunFakerCall(ACCOUNT_TREE_KEY)).toEqual([RECIPE_COCKPIT_RUN_FAKER_COMMAND, ACCOUNT_RECIPE_FILE_PATH]);

        });

        it('runs a card with exclusions on a filtered copy, and never writes the recipe', async () => {

            const recipeBefore = fs.readFileSync(ACCOUNT_RECIPE_FILE_PATH, 'utf8');
            await openAndDraw(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact', 'OtherChildObject__c'] }) }));

            const runFakerCall = resolveRunFakerCall(ACCOUNT_TREE_KEY);
            expect(runFakerCall?.[1]).toBe(ACCOUNT_RECIPE_FILE_PATH);
            expect(runFakerCall?.[2].excludedObjectApiNames).toEqual(['Contact', 'OtherChildObject__c']);
            expect(runFakerCall?.[2].recipeText).toContain('- object: Account\n');
            expect(runFakerCall?.[2].recipeText).not.toContain('- object: Contact');
            expect(runFakerCall?.[2].recipeText).not.toContain('- object: OtherChildObject__c');
            expect(fs.readFileSync(ACCOUNT_RECIPE_FILE_PATH, 'utf8')).toBe(recipeBefore);

        });

        it('refuses to run, naming the tree, when nothing would be left to generate', async () => {

            await openAndDraw(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [ACCOUNT_TREE_KEY]: ['Account', 'Contact', 'OtherChildObject__c'] }) }));

            expect(resolveRunFakerCall(ACCOUNT_TREE_KEY)[2].refusalMessage).toStartWith('Nothing was generated or inserted for Account-thru-OtherChildObject__c: Every object in the recipe is excluded');

        });

        it('refuses to run, rather than generating the whole tree, when the recipe cannot be read', async () => {

            await openAndDraw(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [ACCOUNT_TREE_KEY]: ['Contact'] }) }));
            const realReadFileSync = fs.readFileSync;
            jest.spyOn(fs, 'readFileSync').mockImplementation(((filePath: fs.PathOrFileDescriptor, options?: any) => {
                if ( filePath === ACCOUNT_RECIPE_FILE_PATH ) { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); }
                return realReadFileSync(filePath, options);
            }) as typeof fs.readFileSync);

            const refusalMessage = resolveRunFakerCall(ACCOUNT_TREE_KEY)[2].refusalMessage;
            expect(refusalMessage).toContain('Account-thru-OtherChildObject__c: its recipe could not be read');
            expect(refusalMessage).toContain('EACCES');

        });

    });

    describe('the panel script', () => {

        const drawRecipe = (recipeChanges: (recipe: IRecipeCockpitRecipeViewModel) => void = () => undefined) => {
            const panel = runPanelScript();
            const recipe = loadRecipe();
            recipe.trees.push(buildUngroupedTree());
            recipeChanges(recipe);
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 3 });
            panel.postToPanel({ command: 'loadPhase', message: '' });
            panel.expandAllTrees();
            return panel;
        };

        const excludeContact = (recipe: IRecipeCockpitRecipeViewModel) => applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])]]));

        const objectNamed = (panel: ReturnType<typeof runPanelScript>, objectApiName: string) => panel.objectElements().find(objectElement => panel.objectNameOf(objectElement) === objectApiName);
        const includeOf = (panel: ReturnType<typeof runPanelScript>, objectApiName: string) => panel.findAll(objectNamed(panel, objectApiName).children[0], 'treeObjectInclude')[0];
        const glyphOf = (includeElement: any) => includeElement.children[0];
        const labelOf = (panel: ReturnType<typeof runPanelScript>, objectApiName: string) => panel.findAll(objectNamed(panel, objectApiName).children[0], 'treeExclusion')[0];
        const countOf = (panel: ReturnType<typeof runPanelScript>, cardIndex: number) => panel.findAll(panel.treeCards()[cardIndex], 'treeCount')[0].textContent;

        const pathOf = (includeElement: any) => glyphOf(includeElement).children[0].attributes.d;
        const leadingClassesOf = (panel: ReturnType<typeof runPanelScript>, objectElement: any) => objectElement.children[0].children.slice(0, 3)
            .map((child: any) => ['treeObjectInclude', 'treeObjectIncludeSpacer', 'treeObjectToggle', 'treeObjectName'].find(className => child.classList.contains(className)));

        it('draws every object included, a real button leading its row, with a joined chain link as inline SVG', () => {

            const panel = drawRecipe();
            const accountInclude = includeOf(panel, 'Account');
            const headerChildren = objectNamed(panel, 'Account').children[0].children;

            expect(accountInclude.tagName).toBe('button');
            // #257: THE LINK IS THE FIRST THING ON THE ROW, IN FRONT OF THE ▸ THAT SHOWS THE FIELDS
            expect(headerChildren[0]).toBe(accountInclude);
            expect(leadingClassesOf(panel, objectNamed(panel, 'Account'))).toEqual(['treeObjectInclude', 'treeObjectToggle', 'treeObjectName']);
            expect(accountInclude.attributes).toMatchObject({ 'aria-pressed': 'true', title: 'Included — click to exclude' });
            expect(accountInclude.disabled).toBeFalse();
            expect(glyphOf(accountInclude)).toMatchObject({ tagName: 'svg', namespaceURI: 'http://www.w3.org/2000/svg' });
            expect(glyphOf(accountInclude).attributes).toMatchObject({ class: 'treeGlyph included', 'aria-hidden': 'true', viewBox: '0 0 24 24' });
            expect(glyphOf(accountInclude).children).toHaveLength(1);
            expect(glyphOf(accountInclude).children[0]).toMatchObject({ tagName: 'path', namespaceURI: 'http://www.w3.org/2000/svg' });
            expect(glyphOf(accountInclude).children[0].attributes).toMatchObject({ d: RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH, transform: RECIPE_COCKPIT_TREE_GLYPH_TRANSFORM });
            expect(panel.objectElements().some(objectElement => objectElement.classList.contains('excluded'))).toBeFalse();
            expect(countOf(panel, 0)).toBe('3 objects · 13 fields');

        });

        it('keeps the link and the ▸ in front of it apart: one includes, the other only expands', () => {

            const panel = drawRecipe();
            const accountElement = objectNamed(panel, 'Account');
            const [toggleElement] = panel.findAll(accountElement.children[0], 'treeObjectToggle');

            toggleElement.dispatch('click');

            expect(panel.isHidden(panel.objectBodyOf(accountElement))).toBeFalse();
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'setObjectIncluded')).toEqual([]);

            includeOf(panel, 'Account').dispatch('click');

            expect(panel.isHidden(panel.objectBodyOf(accountElement))).toBeFalse();
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'setObjectIncluded')).toHaveLength(1);

        });

        it('draws no icon on the ungrouped card, which has no folder to keep a selection by', () => {

            const panel = drawRecipe(recipe => {
                const ungroupedTree = recipe.trees[recipe.trees.length - 1];
                ungroupedTree.objects = [{ objectApiName: 'Lead', parentLookups: [] }];
            });

            const ungroupedCard = panel.treeCards()[2];
            expect(panel.findAll(ungroupedCard, 'treeObject')).toHaveLength(1);
            expect(panel.findAll(ungroupedCard, 'treeObjectInclude')).toEqual([]);
            // THE SLOT STAYS, SO ITS ▸ LINES UP WITH EVERY OTHER CARD'S (#257)
            const [leadObject] = panel.findAll(ungroupedCard, 'treeObject');
            expect(leadingClassesOf(panel, leadObject)).toEqual(['treeObjectIncludeSpacer', 'treeObjectToggle', 'treeObjectName']);
            expect(leadObject.children[0].children[0].attributes['aria-hidden']).toBe('true');

        });

        it('turns every state of the link from the bottom right to the top left (#295)', () => {

            expect(RECIPE_COCKPIT_TREE_GLYPH_TRANSFORM).toBe('rotate(45 12 12)');

            const panel = drawRecipe(excludeContact);
            const transformOf = (includeElement: any) => glyphOf(includeElement).children[0].attributes.transform;

            expect(['Account', 'Contact', 'OtherChildObject__c'].map(objectApiName => transformOf(includeOf(panel, objectApiName))))
                .toEqual(['rotate(45 12 12)', 'rotate(45 12 12)', 'rotate(45 12 12)']);

        });

        it('draws the three states by shape, aria-pressed, disabled and title, with the overlay on every row left out', () => {

            const panel = drawRecipe(excludeContact);

            expect(pathOf(includeOf(panel, 'Account'))).toBe(RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH);

            const contactInclude = includeOf(panel, 'Contact');
            expect(glyphOf(contactInclude).attributes.class).toBe('treeGlyph excluded');
            expect(pathOf(contactInclude)).toBe(RECIPE_COCKPIT_TREE_BROKEN_GLYPH_PATH);
            expect(contactInclude.attributes).toMatchObject({ 'aria-pressed': 'false', title: 'Excluded — click to include' });
            expect(contactInclude.disabled).toBeFalse();
            expect(labelOf(panel, 'Contact').textContent).toBe('excluded');

            const otherInclude = includeOf(panel, 'OtherChildObject__c');
            expect(glyphOf(otherInclude).attributes.class).toBe('treeGlyph autoExcluded');
            expect(pathOf(otherInclude)).toBe(RECIPE_COCKPIT_TREE_BROKEN_GLYPH_PATH);
            expect(otherInclude.attributes).toMatchObject({ 'aria-pressed': 'false', title: 'Excluded because parent Contact is excluded' });
            expect(otherInclude.disabled).toBeTrue();
            expect(labelOf(panel, 'OtherChildObject__c').textContent).toBe('auto-excluded — parent Contact excluded');

            expect(['Account', 'Contact', 'OtherChildObject__c', 'Lead'].map(objectApiName => objectNamed(panel, objectApiName).classList.contains('excluded')))
                .toEqual([false, true, true, false]);
            expect(panel.isHidden(labelOf(panel, 'Account'))).toBeTrue();
            expect(countOf(panel, 0)).toBe('1 of 3 objects · 13 fields');
            expect(countOf(panel, 1)).toBe('1 object · 2 fields');

        });

        it('keeps an excluded row expandable: the overlay hides nothing, and the icon is outside the row\'s body', () => {

            const panel = drawRecipe(excludeContact);
            const contactElement = objectNamed(panel, 'Contact');

            panel.expandObject(contactElement);

            expect(panel.isHidden(panel.objectBodyOf(contactElement))).toBeFalse();
            expect(panel.visibleFieldNamesOf(contactElement)).toContain('LastName');
            expect(panel.findAll(panel.objectBodyOf(contactElement), 'treeObjectInclude')).toEqual([]);

        });

        it('posts the toggle as names, and the click neither expands the row nor decides what is excluded', () => {

            const panel = drawRecipe(excludeContact);

            includeOf(panel, 'Account').dispatch('click');
            includeOf(panel, 'Contact').dispatch('click');
            includeOf(panel, 'OtherChildObject__c').dispatch('click');

            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'setObjectIncluded')).toEqual([
                { command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', included: false },
                { command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', included: true }
            ]);
            expect(panel.isHidden(panel.objectBodyOf(objectNamed(panel, 'Account')))).toBeTrue();
            // NOTHING CHANGES UNTIL THE HOST ANSWERS
            expect(objectNamed(panel, 'Account').classList.contains('excluded')).toBeFalse();

        });

        it('redraws the card the host names in place, only for the model on screen', () => {

            const panel = drawRecipe();
            const recipe = loadRecipe();
            excludeContact(recipe);
            const objectSelection = treeOf(recipe, ACCOUNT_TREE_KEY).objectSelection;

            panel.postToPanel({ command: 'objectSelection', renderSequence: 2, treeKey: ACCOUNT_TREE_KEY, objectSelection: objectSelection });
            expect(objectNamed(panel, 'Contact').classList.contains('excluded')).toBeFalse();

            panel.postToPanel({ command: 'objectSelection', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY, objectSelection: objectSelection });
            expect(objectNamed(panel, 'Contact').classList.contains('excluded')).toBeTrue();
            // THE LINK BREAKS ON THE REDRAW -- A SHAPE, NOT ONLY A COLOUR (#257)
            expect(pathOf(includeOf(panel, 'Contact'))).toBe(RECIPE_COCKPIT_TREE_BROKEN_GLYPH_PATH);
            expect(countOf(panel, 0)).toBe('1 of 3 objects · 13 fields');
            // REDRAWN IN PLACE: THE CARD THE READER OPENED IS STILL OPEN
            expect(panel.isHidden(panel.findAll(panel.treeCards()[0], 'treeBody')[0])).toBeFalse();

            panel.postToPanel({ command: 'objectSelection', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY });
            expect(objectNamed(panel, 'Contact').classList.contains('excluded')).toBeFalse();
            expect(includeOf(panel, 'OtherChildObject__c').disabled).toBeFalse();
            expect(['Contact', 'OtherChildObject__c'].map(objectApiName => pathOf(includeOf(panel, objectApiName))))
                .toEqual([RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH, RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH]);
            expect(countOf(panel, 0)).toBe('3 objects · 13 fields');

        });

        it('lays the overlay on a self-lookup\'s iteration with its object, and gives the iteration no icon of its own', () => {

            const addIteration = (recipe: IRecipeCockpitRecipeViewModel) => {
                const accountObject = recipe.objects.find(objectViewModel => objectViewModel.objectApiName === 'Account')!;
                accountObject.nickname = 'Account_NickName';
                accountObject.iterations = [{ nickname: 'Account_child_NickName', lineNumber: 40, parentObjectApiName: 'Account', parentNickname: 'Account_NickName', fields: [] }];
                treeOf(recipe, ACCOUNT_TREE_KEY).objects.push({ objectApiName: 'Account', parentLookups: [], iterationNickname: 'Account_child_NickName' });
            };
            const panel = drawRecipe(recipe => {
                addIteration(recipe);
                applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Account'])]]));
            });

            const accountElements = panel.objectElements().filter(objectElement => panel.objectNameOf(objectElement) === 'Account');
            expect(accountElements).toHaveLength(2);
            expect(accountElements.map(objectElement => objectElement.classList.contains('excluded'))).toEqual([true, true]);
            expect(accountElements.map(objectElement => panel.findAll(objectElement.children[0], 'treeObjectInclude').length)).toEqual([1, 0]);
            expect(accountElements.map(objectElement => leadingClassesOf(panel, objectElement)[0])).toEqual(['treeObjectInclude', 'treeObjectIncludeSpacer']);
            // THE ICON POSTS THE NICKNAME THE OBJECT IS DRAWN WITH
            panel.findAll(accountElements[0].children[0], 'treeObjectInclude')[0].dispatch('click');
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'setObjectIncluded')).toEqual([
                { command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', included: true, nickname: 'Account_NickName' }
            ]);

        });

        it('says when a lookup of an included object points at an excluded parent', () => {

            const panel = drawRecipe(recipe => {
                treeOf(recipe, ACCOUNT_TREE_KEY).objectSelection = {
                    exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }],
                    disabledLookups: [{ objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c', parentObjectApiName: 'Contact' }],
                    includedObjectCount: 2,
                    objectCount: 3
                };
            });

            expect(panel.findAll(objectNamed(panel, 'OtherChildObject__c').children[0], 'treeLookups')[0].textContent).toBe('(Contact__c → Contact · parent excluded)');
            expect(panel.findAll(objectNamed(panel, 'Contact').children[0], 'treeLookups')[0].textContent).toBe('(AccountId → Account)');

        });

        it('refuses the icon of an object written twice with no nickname to tell the occurrences apart', () => {

            const panel = drawRecipe(recipe => { recipe.objects.find(objectViewModel => objectViewModel.objectApiName === 'Contact')!.hasIndistinctOccurrences = true; });
            const contactInclude = includeOf(panel, 'Contact');

            expect(contactInclude.disabled).toBeTrue();
            expect(contactInclude.attributes.title).toContain('written more than once');

            contactInclude.dispatch('click');
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'setObjectIncluded')).toEqual([]);

        });

        it('leaves an excluded object out of the tree\'s insert, and says so when every object is excluded', () => {

            const panel = drawRecipe(excludeContact);
            panel.postToPanel({ command: 'rendered' });
            panel.postToPanel({ command: 'dataOrgList', orgLabels: ['qa'], selectedOrgIndex: 0, noOrgsMessage: '', renderSequence: 3 });
            panel.postToPanel({ command: 'dataOrgSelection', orgIndex: 0, orgLabel: 'qa', orgTypeLabel: 'Sandbox', isSandbox: true, requestSequence: 5, renderSequence: 3 });
            // AN EXCLUDED OBJECT'S OWN READINESS NO LONGER MATTERS: THE INSERT NEVER SENDS IT
            panel.postToPanel({
                command: 'dataOrgReadiness',
                objects: ['Account', 'Contact', 'OtherChildObject__c', 'Lead'].map(objectApiName => ({
                    objectApiName: objectApiName,
                    disabledReason: objectApiName === 'Contact' ? 'Contact is not createable in this org.' : '',
                    requiredLookups: []
                })),
                createTargets: [],
                insertResults: [],
                requestSequence: 5,
                renderSequence: 3
            });

            const insertOf = (cardIndex: number) => panel.findAll(panel.treeCards()[cardIndex], 'treeInsert')[0];
            const insertReasonOf = (cardIndex: number) => panel.findAll(panel.treeCards()[cardIndex], 'treeInsertReason')[0].textContent;

            expect(insertOf(0).disabled).toBeFalse();
            expect(insertReasonOf(0)).toBe('');

            // INCLUDING CONTACT AGAIN PUTS IT BACK IN THE INSERT, WITH ITS OWN READINESS
            panel.postToPanel({ command: 'objectSelection', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY });
            expect(insertOf(0).disabled).toBeTrue();
            expect(insertOf(0).textContent).toBe('Generate fake data and insert');
            expect(insertReasonOf(0)).toBe('Can\'t insert: Contact is not createable in this org.');

            const recipe = loadRecipe();
            applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Account'])]]));
            panel.postToPanel({ command: 'objectSelection', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY, objectSelection: treeOf(recipe, ACCOUNT_TREE_KEY).objectSelection });
            expect(insertOf(0).disabled).toBeTrue();
            expect(insertReasonOf(0)).toBe('Can\'t insert: Every object of this tree is excluded.');
            expect(insertOf(1).disabled).toBeFalse();

        });

    });

    /*
        #449: an object the cascade keeps INCLUDED, because another parent is still included, but whose
        lookup to the excluded parent is left out, is drawn IMPACTED: its own glyph, label, title and
        aria-label, counted in the header and marked in the Insert order line. Drawn from the host's
        disabledLookups only; nothing new is posted or stored.
    */
    describe('the panel script, an included object whose lookup to an excluded parent is cut (#449)', () => {

        const drawRecipe = (recipeChanges: (recipe: IRecipeCockpitRecipeViewModel) => void = () => undefined) => {
            const panel = runPanelScript();
            const recipe = loadRecipe();
            recipeChanges(recipe);
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 3 });
            panel.postToPanel({ command: 'loadPhase', message: '' });
            panel.expandAllTrees();
            return panel;
        };

        const otherChildOf = (recipe: IRecipeCockpitRecipeViewModel) => treeOf(recipe, ACCOUNT_TREE_KEY).objects.find(treeObject => treeObject.objectApiName === 'OtherChildObject__c')!;
        const contactLookupFieldOf = (recipe: IRecipeCockpitRecipeViewModel) => otherChildOf(recipe).parentLookups.find(lookup => lookup.parentObjectApiName === 'Contact')!.fieldApiName;
        // OtherChildObject__c ALSO LOOKS UP TO Account, SO EXCLUDING Contact KEEPS IT AND CUTS ITS Contact LOOKUP
        const giveOtherChildAnAccountParent = (recipe: IRecipeCockpitRecipeViewModel) => {
            otherChildOf(recipe).parentLookups = [...otherChildOf(recipe).parentLookups, { fieldApiName: 'Account__c', parentObjectApiName: 'Account' }];
        };
        const excludeContact = (recipe: IRecipeCockpitRecipeViewModel) => {
            giveOtherChildAnAccountParent(recipe);
            applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])]]));
        };

        const objectNamed = (panel: ReturnType<typeof runPanelScript>, objectApiName: string) => panel.objectElements().find(objectElement => panel.objectNameOf(objectElement) === objectApiName);
        const includeOf = (panel: ReturnType<typeof runPanelScript>, objectApiName: string) => panel.findAll(objectNamed(panel, objectApiName).children[0], 'treeObjectInclude')[0];
        const glyphOf = (includeElement: any) => includeElement.children[0];
        const pathOf = (includeElement: any) => glyphOf(includeElement).children[0].attributes.d;
        const labelOf = (panel: ReturnType<typeof runPanelScript>, objectApiName: string) => panel.findAll(objectNamed(panel, objectApiName).children[0], 'treeExclusion')[0];
        const countOf = (panel: ReturnType<typeof runPanelScript>) => panel.findAll(panel.treeCards()[0], 'treeCount')[0].textContent;
        const insertOrderOf = (panel: ReturnType<typeof runPanelScript>) => panel.findAll(panel.findAll(panel.cockpitBodyElement, 'treePickerObjects')[0], 'treePickerObject').map((element: any) => element.textContent);

        it('draws the impacted object with its own glyph, label, title and aria-label, still included and clickable', () => {

            const recipe = loadRecipe();
            excludeContact(recipe);
            const contactLookupField = contactLookupFieldOf(recipe);
            const panel = drawRecipe(excludeContact);

            const otherInclude = includeOf(panel, 'OtherChildObject__c');
            expect(glyphOf(otherInclude).attributes.class).toBe('treeGlyph impacted');
            expect(pathOf(otherInclude)).toBe(RECIPE_COCKPIT_TREE_IMPACTED_GLYPH_PATH);
            const title = `Included — parent Contact excluded, so ${contactLookupField} is left out. Click to exclude`;
            expect(otherInclude.attributes).toMatchObject({ 'aria-pressed': 'true', title: title, 'aria-label': `OtherChildObject__c: ${title}` });
            expect(otherInclude.disabled).toBeFalse();
            expect(labelOf(panel, 'OtherChildObject__c').textContent).toBe('parent Contact excluded');
            expect(panel.isHidden(labelOf(panel, 'OtherChildObject__c'))).toBeFalse();
            expect(objectNamed(panel, 'OtherChildObject__c').classList.contains('excluded')).toBeFalse();

            // ACCOUNT LOST NOTHING: STILL THE JOINED LINK, NO LABEL
            expect(glyphOf(includeOf(panel, 'Account')).attributes.class).toBe('treeGlyph included');
            expect(pathOf(includeOf(panel, 'Account'))).toBe(RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH);
            expect(panel.isHidden(labelOf(panel, 'Account'))).toBeTrue();

            otherInclude.dispatch('click');
            expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'setObjectIncluded')).toEqual([
                { command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'OtherChildObject__c', included: false }
            ]);

        });

        it('counts the impacted objects in the header and marks them in the Insert order line, and adds nothing when none is', () => {

            const panel = drawRecipe(excludeContact);

            expect(countOf(panel)).toBe('2 of 3 objects · 1 impacted · 13 fields');
            expect(insertOrderOf(panel)).toEqual(['Account', 'Contact (excluded)', 'OtherChildObject__c (impacted)']);

            const untouched = drawRecipe(giveOtherChildAnAccountParent);
            expect(countOf(untouched)).toBe('3 objects · 13 fields');
            expect(insertOrderOf(untouched)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

        });

        it('never marks an auto-excluded object impacted, and puts the row back in place when the parent is included again', () => {

            const panel = drawRecipe(recipe => applyCascadingExclusions(recipe, new Map([[ACCOUNT_TREE_KEY, new Set(['Contact'])]])));
            expect(glyphOf(includeOf(panel, 'OtherChildObject__c')).attributes.class).toBe('treeGlyph autoExcluded');
            expect(labelOf(panel, 'OtherChildObject__c').textContent).toBe('auto-excluded — parent Contact excluded');

            const impacted = drawRecipe(excludeContact);
            impacted.postToPanel({ command: 'objectSelection', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY });
            const otherInclude = includeOf(impacted, 'OtherChildObject__c');
            expect(glyphOf(otherInclude).attributes.class).toBe('treeGlyph included');
            expect(pathOf(otherInclude)).toBe(RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH);
            expect(otherInclude.attributes.title).toBe('Included — click to exclude');
            expect(impacted.isHidden(labelOf(impacted, 'OtherChildObject__c'))).toBeTrue();
            expect(countOf(impacted)).toBe('3 objects · 13 fields');

        });

        it('lists every excluded parent and every cut lookup once, sorted, and marks only the object whose lookup was cut', () => {

            const panel = drawRecipe(recipe => {
                treeOf(recipe, ACCOUNT_TREE_KEY).objectSelection = {
                    exclusions: [{ objectApiName: 'Account', kind: 'excluded' }],
                    disabledLookups: [
                        { objectApiName: 'Contact', fieldApiName: 'Zeta__c', parentObjectApiName: 'Zeta__c' },
                        { objectApiName: 'Contact', fieldApiName: 'AccountId', parentObjectApiName: 'Account' },
                        { objectApiName: 'Contact', fieldApiName: 'AccountId', parentObjectApiName: 'Account' }
                    ],
                    includedObjectCount: 2,
                    objectCount: 3
                };
            });

            expect(labelOf(panel, 'Contact').textContent).toBe('parents Account, Zeta__c excluded');
            expect(includeOf(panel, 'Contact').attributes.title).toBe('Included — parents Account, Zeta__c excluded, so AccountId, Zeta__c are left out. Click to exclude');
            // OtherChildObject__c HANGS UNDER Contact ONLY: IT GENERATES AS BEFORE, SO IT IS NOT MARKED
            expect(glyphOf(includeOf(panel, 'OtherChildObject__c')).attributes.class).toBe('treeGlyph included');
            expect(countOf(panel)).toBe('2 of 3 objects · 1 impacted · 13 fields');

        });

        it('draws nothing impacted for a self-lookup, an excluded object or a malformed list, a __proto__ name included, and does not throw', () => {

            const panel = drawRecipe(recipe => {
                treeOf(recipe, ACCOUNT_TREE_KEY).objectSelection = {
                    exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }],
                    disabledLookups: [
                        { objectApiName: 'Account', fieldApiName: 'ParentId', parentObjectApiName: 'Account' },
                        { objectApiName: 'Contact', fieldApiName: 'AccountId', parentObjectApiName: 'Account' },
                        { objectApiName: 'OtherChildObject__c', fieldApiName: 7, parentObjectApiName: 'Contact' },
                        null,
                        'Account',
                        { objectApiName: '__proto__', fieldApiName: 'x__c', parentObjectApiName: 'Contact' },
                        { objectApiName: 'Gone__c', fieldApiName: 'Contact__c', parentObjectApiName: 'Contact' }
                    ] as any,
                    includedObjectCount: 2,
                    objectCount: 3
                };
            });

            expect(['Account', 'Contact', 'OtherChildObject__c'].map(objectApiName => glyphOf(includeOf(panel, objectApiName)).attributes.class))
                .toEqual(['treeGlyph included', 'treeGlyph excluded', 'treeGlyph included']);
            // A NAME THE CARD DOES NOT DRAW, __proto__ INCLUDED, IS NEVER COUNTED: THE HEADER AGREES WITH THE ROWS
            expect(countOf(panel)).toBe('2 of 3 objects · 13 fields');
            // AND A NON-STRING FIELD NEVER REACHES THE LOOKUPS LINE
            expect(panel.findAll(objectNamed(panel, 'OtherChildObject__c').children[0], 'treeLookups')[0].textContent).not.toContain('parent excluded');

            const notAList = drawRecipe(recipe => {
                treeOf(recipe, ACCOUNT_TREE_KEY).objectSelection = { exclusions: [], disabledLookups: 'Contact', includedObjectCount: 3, objectCount: 3 } as any;
            });
            expect(glyphOf(includeOf(notAList, 'OtherChildObject__c')).attributes.class).toBe('treeGlyph included');
            expect(countOf(notAList)).toBe('3 of 3 objects · 13 fields');

        });

        it('is a cascade the host already computes: the cut lookup is disabled, and a grandchild under the impacted object is not', () => {

            const objectSelection = RecipeCockpitObjectSelection.computeObjectSelection([
                { objectApiName: 'Root__c', parentLookups: [] },
                { objectApiName: 'Other__c', parentLookups: [] },
                { objectApiName: 'Child__c', parentLookups: [{ fieldApiName: 'Root__c', parentObjectApiName: 'Root__c' }, { fieldApiName: 'Other__c', parentObjectApiName: 'Other__c' }] },
                { objectApiName: 'Grandchild__c', parentLookups: [{ fieldApiName: 'Child__c', parentObjectApiName: 'Child__c' }] }
            ], ['Root__c']);

            expect(objectSelection.exclusions).toEqual([{ objectApiName: 'Root__c', kind: 'excluded' }]);
            expect(objectSelection.disabledLookups).toEqual([{ objectApiName: 'Child__c', fieldApiName: 'Root__c', parentObjectApiName: 'Root__c' }]);

        });

    });

});
