import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }) },
    window: { showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn() },
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import * as vscode from 'vscode';

import { RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH } from '../RecipeCockpitAdapterConstants';
import {
    IRecipeCockpitHubForBranchesTab,
    RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY,
    RecipeCockpitBranchesHost
} from '../RecipeCockpitBranchesHost';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitTreeBranches } from '../RecipeCockpitTreeBranches';
import { IRecipeCockpitPanelState } from '../RecipeCockpitViewModel';

/*
    The Branches tab's host half (#765): what the router takes, what a mark stores, and what is posted
    back. The rule itself is RecipeCockpitTreeBranches.test.ts; the tab on screen is
    RecipeCockpitBranchesPanel.test.ts and acceptance/BranchesJourneys.
*/

const BRANCHES_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const SHARED_TREE_KEY = 'Account-thru-Case';
const RENDER_SEQUENCE = 7;

const loadRecipe = () => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, BRANCHES_WORKSPACE_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
};

// THE STATE OF A PANEL THAT CONFIRMED DRAWING THE FIXTURE'S RUN
const buildDrawnPanelState = (): IRecipeCockpitPanelState => {
    const recipeViewModel = loadRecipe();
    const panelState = RecipeCockpitService.buildInitialPanelState(BRANCHES_WORKSPACE_ROOT);
    panelState.recipeDataMessage = { command: 'recipeData', recipe: recipeViewModel, renderSequence: RENDER_SEQUENCE } as IRecipeCockpitPanelState['recipeDataMessage'];
    panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipeViewModel);
    return panelState;
};

const buildHub = (panelState: IRecipeCockpitPanelState, storedValues = new Map<string, unknown>()) => {
    const cockpitPanel = {} as vscode.WebviewPanel;
    const postedMessages: unknown[] = [];
    const hub: IRecipeCockpitHubForBranchesTab = {
        postToPanel: (_cockpitPanel, hostMessage) => { postedMessages.push(hostMessage); },
        recipeCockpitPanel: cockpitPanel,
        recipeCockpitPanelState: panelState,
        resolveSelectedReadOrg: jest.fn(),
        routePanelMessage: jest.fn(),
        runPanelAction: jest.fn(),
        recipeCockpitWorkspaceState: {
            get: <T>(stateKey: string) => storedValues.get(stateKey) as T | undefined,
            update: async (stateKey: string, stateValue: unknown) => { storedValues.set(stateKey, JSON.parse(JSON.stringify(stateValue))); }
        }
    };
    return { hub, cockpitPanel, postedMessages, storedValues };
};

describe('RecipeCockpitBranchesHost (#765)', () => {

    // THE MODULE MOCK'S jest.fn IS NO SPY, SO restoreMocks LEAVES ITS CALLS
    beforeEach(() => (vscode.window.showWarningMessage as jest.Mock).mockClear());

    test('the fixture tree has Account shared by three hierarchies, one two levels deep', () => {

        const sharedTree = loadRecipe().trees.find(tree => tree.treeKey === SHARED_TREE_KEY);

        expect(RecipeCockpitTreeBranches.findBranches(sharedTree?.objects ?? [])).toEqual({
            sharedObjects: [{ objectApiName: 'Account', reason: 'suggested', branchCount: 3 }],
            branches: [
                { branchName: 'Opportunity', objectApiNames: ['Opportunity', 'OpportunityLineItem'] },
                { branchName: 'Claim__c', objectApiNames: ['Claim__c'] },
                { branchName: 'Case', objectApiNames: ['Case'] }
            ],
            objectCount: 5,
            turnedDownSuggestionCount: 0
        });

    });

    test('imports no org service, CLI or file system: the tab reads the model and workspaceState only', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitBranchesHost.ts'), 'utf8');
        expect(source).not.toMatch(/SalesforceOrgService|SalesforceCli|@salesforce\/core|jsforce|child_process|from 'fs'/);
    });

    describe('routePanelMessage, through the hub', () => {

        test('loads a drawn tree\'s marks only for the model on screen', () => {

            const panelState = buildDrawnPanelState();

            expect(RecipeCockpitService.routePanelMessage({ command: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE }, panelState))
                .toEqual({ kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
            expect(RecipeCockpitService.routePanelMessage({ command: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE - 1 }, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'loadTreeBranchChoices', treeKey: 'Quote-ONLY', renderSequence: RENDER_SEQUENCE }, panelState)).toBeUndefined();

        });

        test('marks an object the drawn tree lists, by name', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', shared: true }, buildDrawnPanelState()))
                .toEqual({ kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', isShared: true });

        });

        test.each([
            ['an object of another tree', { treeKey: SHARED_TREE_KEY, objectApiName: 'Lead', shared: true }],
            ['an object no tree lists', { treeKey: SHARED_TREE_KEY, objectApiName: 'Quote', shared: true }],
            ['a name that is no api name', { treeKey: SHARED_TREE_KEY, objectApiName: 'Account\nCase', shared: true }],
            ['a prototype member', { treeKey: SHARED_TREE_KEY, objectApiName: 'constructor', shared: true }],
            ['a shared flag that is no boolean', { treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', shared: 'true' }],
            ['a tree that is not on screen', { treeKey: 'Quote-ONLY', objectApiName: 'Opportunity', shared: true }],
            ['a tree key that is no string', { treeKey: 7, objectApiName: 'Opportunity', shared: true }]
        ])('routes nothing for %s', (_case, messageFields) => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'setBranchObjectShared', ...messageFields }, buildDrawnPanelState())).toBeUndefined();

        });

        test('counts a drawn tree\'s records with the reader\'s WHERE, and nothing the panel names but the tree (#766)', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: "Industry = 'Energy'" }, buildDrawnPanelState()))
                .toEqual({ kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: "Industry = 'Energy'" });

        });

        test.each([
            ['a WHERE that is no text', { treeKey: SHARED_TREE_KEY, rootWhereClause: 7 }],
            ['no WHERE at all', { treeKey: SHARED_TREE_KEY }],
            ['a WHERE longer than the Adapter takes', { treeKey: SHARED_TREE_KEY, rootWhereClause: 'x'.repeat(RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH + 1) }],
            ['a tree that is not on screen', { treeKey: 'Quote-ONLY', rootWhereClause: '' }]
        ])('routes no count for %s', (_case, messageFields) => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'countBranchRecords', ...messageFields }, buildDrawnPanelState())).toBeUndefined();

        });

        test('counts from an object the drawn tree lists, by name, and nothing else the panel names (#797)', () => {

            const panelState = buildDrawnPanelState();
            const route = (objectApiName: unknown) => RecipeCockpitService.routePanelMessage({ command: 'countBranchRecordsFrom', treeKey: SHARED_TREE_KEY, objectApiName: objectApiName }, panelState);

            expect(route('Opportunity')).toEqual({ kind: 'countBranchRecordsFrom', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity' });
            expect(route('Lead')).toBeUndefined();
            expect(route('Quote')).toBeUndefined();
            expect(route('Account\nCase')).toBeUndefined();
            expect(route('constructor')).toBeUndefined();
            expect(route(undefined)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'countBranchRecordsFrom', treeKey: 'Quote-ONLY', objectApiName: 'Opportunity' }, panelState)).toBeUndefined();

        });

        test('routes nothing before the panel confirmed drawing the model', () => {

            const panelState = buildDrawnPanelState();
            panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.buildEmptyTreeHistoryAllowLists();

            expect(RecipeCockpitService.routePanelMessage({ command: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', shared: true }, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE }, panelState)).toBeUndefined();

        });

    });

    describe('executePanelAction', () => {

        test('a load posts the tree\'s stored marks, and nothing stored posts none', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());

            await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

            expect(postedMessages).toEqual([{ command: 'treeBranchChoices', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [] }]);

        });

        test('a mark is stored by the tree\'s folder and posted back; undoing it stores nothing', async () => {

            const { hub, cockpitPanel, postedMessages, storedValues } = buildHub(buildDrawnPanelState());

            await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', isShared: true });

            expect(storedValues.get(RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY)).toEqual({
                version: 1,
                choicesByFolderName: { [SHARED_TREE_KEY]: { markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] } }
            });
            expect(postedMessages.at(-1)).toMatchObject({ command: 'treeBranchChoices', treeKey: SHARED_TREE_KEY, markedSharedObjectApiNames: ['Opportunity'], markedNotSharedObjectApiNames: [] });

            await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', isShared: false });

            expect(storedValues.get(RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY)).toEqual({ version: 1, choicesByFolderName: {} });
            expect(postedMessages.at(-1)).toMatchObject({ markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [] });

        });

        test('a mark that could not be kept is said once, and the marks posted are the ones still stored', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
            const failingHub = { ...hub, recipeCockpitWorkspaceState: { get: () => undefined, update: async () => { throw new Error('disk [full](command:evil)'); } } };

            await RecipeCockpitBranchesHost.executePanelAction(failingHub, cockpitPanel, { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', isShared: true });

            expect(postedMessages.at(-1)).toMatchObject({ markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [] });
            const [[warningText]] = (vscode.window.showWarningMessage as jest.Mock).mock.calls;
            expect(warningText).toStartWith('The shared object mark could not be saved: ');
            expect(warningText).not.toContain('[full](command:evil)');

        });

        test('with no workspace to keep marks in, says so and stores nothing', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());

            await RecipeCockpitBranchesHost.executePanelAction({ ...hub, recipeCockpitWorkspaceState: undefined }, cockpitPanel,
                { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', isShared: true });

            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls).toEqual([['The Recipe Cockpit has no workspace to keep shared object marks in. Open a folder and re-open the cockpit.']]);
            expect(postedMessages.at(-1)).toMatchObject({ markedSharedObjectApiNames: [] });

        });

        test('posts nothing to a panel that was replaced, or for a tree no longer drawn', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());

            await RecipeCockpitBranchesHost.executePanelAction({ ...hub, recipeCockpitPanel: {} as vscode.WebviewPanel }, cockpitPanel,
                { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
            await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: 'Quote-ONLY', renderSequence: RENDER_SEQUENCE });

            expect(postedMessages).toEqual([]);

        });

    });

    describe('readBranchChoices', () => {

        const readStored = (storedValue: unknown) => RecipeCockpitBranchesHost.readBranchChoices({ get: <T>() => storedValue as T, update: async () => undefined });

        test('reads each folder\'s marks, and a folder named __proto__ is a folder like any other', () => {

            const storedValue = JSON.parse('{"version":1,"choicesByFolderName":{"__proto__":{"markedSharedObjectApiNames":["Case"],"markedNotSharedObjectApiNames":[]},"Account-thru-Case":{"markedSharedObjectApiNames":[],"markedNotSharedObjectApiNames":["Account"]}}}');

            expect([...readStored(storedValue)]).toEqual([
                ['__proto__', { markedSharedObjectApiNames: ['Case'], markedNotSharedObjectApiNames: [] }],
                ['Account-thru-Case', { markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account'] }]
            ]);

        });

        test.each([
            ['nothing stored', undefined],
            ['another version', { version: 2, choicesByFolderName: { 'Account-thru-Case': { markedSharedObjectApiNames: ['Case'] } } }],
            ['no folders', { version: 1, choicesByFolderName: ['Account-thru-Case'] }],
            ['a folder that is no record', { version: 1, choicesByFolderName: { 'Account-thru-Case': 'Case' } }],
            ['an empty folder name', { version: 1, choicesByFolderName: { '': { markedSharedObjectApiNames: ['Case'] } } }]
        ])('reads no marks from %s', (_case, storedValue) => {
            expect(readStored(storedValue).size).toBe(0);
        });

        test('drops a mark that is no api name, and keeps the rest', () => {

            const storedValue = { version: 1, choicesByFolderName: { 'Account-thru-Case': { markedSharedObjectApiNames: ['Case', 7, 'Account\nCase', null], markedNotSharedObjectApiNames: 'Account' } } };

            expect([...readStored(storedValue)]).toEqual([['Account-thru-Case', { markedSharedObjectApiNames: ['Case'], markedNotSharedObjectApiNames: [] }]]);

        });

        test('reads no marks from a store that throws', () => {
            expect(RecipeCockpitBranchesHost.readBranchChoices({ get: () => { throw new Error('locked'); }, update: async () => undefined }).size).toBe(0);
        });

    });

});
