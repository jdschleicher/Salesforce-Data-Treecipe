import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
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
import { RECIPE_COCKPIT_LOAD_STEPS } from '../RecipeCockpitLoadProgressConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import {
    RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY,
    RECIPE_COCKPIT_OBJECT_SELECTION_VERSION,
    RecipeCockpitTreeSelectionStore
} from '../RecipeCockpitTreeSelectionStore';
import { IRecipeCockpitTreeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { answerInPanelConfirmationsThroughWarningMock } from './RecipeCockpitConfirmationAnswers';

/*
    #835: tree selections are kept by tree FOLDER, so a tree of the next run with the same folder would
    take them over. Choosing another run clears those of the trees on screen, with no question (#399
    asked one), and the run that opens names them in a notice.
*/

const HISTORY_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const CURRENT_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const OLDER_RUN_FOLDER_NAME = 'recipe-2026-09-01T00-00-00';
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const LEAD_TREE_KEY = 'Lead-ONLY';
const OLDER_ACCOUNT_TREE_KEY = 'Account-thru-Contact';

answerInPanelConfirmationsThroughWarningMock();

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

const storedSelections = (objectCountsByFolderName: Record<string, unknown>, excludedObjectApiNamesByFolderName: Record<string, unknown> = {}) => ({
    version: RECIPE_COCKPIT_OBJECT_SELECTION_VERSION,
    excludedObjectApiNamesByFolderName: excludedObjectApiNamesByFolderName,
    excludedFieldApiNamesByFolderName: {},
    objectCountsByFolderName: objectCountsByFolderName,
    validationRulesOffByFolderName: {},
    chainLinkCascadeFolderNames: []
});

const treeOf = (recipe: { trees: IRecipeCockpitTreeViewModel[] }, treeKey: string) => recipe.trees.find(tree => tree.treeKey === treeKey);

const resetNoticesOf = (recipe: { notices: string[] }) => recipe.notices.filter(notice => notice.startsWith('Selections were reset'));

describe('RecipeCockpitService run switch (#835)', () => {

    let receivedMessageHandler: (panelMessage: any) => Promise<void>;
    let disposeHandler: (() => void) | undefined;
    let postedPanelMessages: any[];
    let onPanelPost: ((hostMessage: any) => void) | undefined;
    let createdStatusBarItems: { text: string; dispose: jest.Mock }[];

    const lastPosted = (command: string) => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === command);
    const showWarningMessage = vscode.window.showWarningMessage as jest.Mock;

    const buildWebviewPanel = () => ({
        reveal: jest.fn(),
        dispose: jest.fn(),
        visible: true,
        onDidDispose: jest.fn().mockImplementation((handler: () => void) => { disposeHandler = handler; return { dispose: jest.fn() }; }),
        webview: {
            html: '',
            postMessage: jest.fn().mockImplementation((hostMessage: any) => { postedPanelMessages.push(hostMessage); onPanelPost?.(hostMessage); return Promise.resolve(true); }),
            onDidReceiveMessage: jest.fn().mockImplementation((messageHandler: (panelMessage: any) => Promise<void>) => {
                receivedMessageHandler = messageHandler;
                return { dispose: jest.fn() };
            })
        }
    });

    const openAndDraw = async (workspaceState: ReturnType<typeof buildWorkspaceState>, workspaceRoot = HISTORY_WORKSPACE_ROOT) => {
        await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, workspaceState);
        await receivedMessageHandler({ command: 'ready' });
        const recipeDataMessage = lastPosted('recipeData');
        await receivedMessageHandler({ command: 'rendered', renderSequence: recipeDataMessage.renderSequence });
        expect(recipeDataMessage.recipe.selectedRunFolderName).toBe(CURRENT_RUN_FOLDER_NAME);
        postedPanelMessages = [];
        return recipeDataMessage;
    };

    const storedOf = (workspaceState: ReturnType<typeof buildWorkspaceState>) => workspaceState.storedValues.get(RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY);

    beforeEach(() => {
        postedPanelMessages = [];
        onPanelPost = undefined;
        createdStatusBarItems = [];
        showWarningMessage.mockReset();
        (vscode.window.createWebviewPanel as jest.Mock).mockImplementation(() => buildWebviewPanel());
        jest.spyOn(VSCodeWorkspaceService, 'createStatusBarPhaseItem').mockImplementation((initialMessage: string) => {
            const statusBarItem = { text: initialMessage, dispose: jest.fn() };
            createdStatusBarItems.push(statusBarItem);
            return statusBarItem as any;
        });
    });

    afterEach(() => {
        disposeHandler?.();
        disposeHandler = undefined;
    });

    it('given nothing stored, loads the chosen run with no question, as before', async () => {

        const workspaceState = buildWorkspaceState();
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(showWarningMessage).not.toHaveBeenCalled();
        // NO QUESTION, SO NOTHING EXTRA IS POSTED: ONLY THE LOAD'S STEPS (#836) AND THE MODEL
        expect(postedPanelMessages.map(hostMessage => hostMessage.command)).toEqual([...Array(postedPanelMessages.length - 1).fill('loadPhase'), 'recipeData']);
        expect([...new Set(postedPanelMessages.slice(0, -1).map(hostMessage => hostMessage.message))]).toEqual([
            RECIPE_COCKPIT_LOAD_STEPS.findingRuns,
            RECIPE_COCKPIT_LOAD_STEPS.readingObjectsWrapper,
            RECIPE_COCKPIT_LOAD_STEPS.readingRecipes,
            RECIPE_COCKPIT_LOAD_STEPS.readingLayoutsAndRules,
            RECIPE_COCKPIT_LOAD_STEPS.drawing
        ]);
        expect(lastPosted('recipeData').recipe.selectedRunFolderName).toBe(OLDER_RUN_FOLDER_NAME);
        expect(workspaceState.update).not.toHaveBeenCalled();

    });

    it('a switch says so at every step, with the run it opens, to the last one in the status bar (#836)', async () => {

        await openAndDraw(buildWorkspaceState());
        createdStatusBarItems = [];
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        const { recipe } = lastPosted('recipeData');
        const openedRunLabel = recipe.runs.find((run: any) => run.runFolderName === OLDER_RUN_FOLDER_NAME).label;
        postedPanelMessages.slice(0, -1).forEach(loadPhase => expect(loadPhase).toMatchObject({ loadKind: 'switch', runLabel: openedRunLabel }));
        const drawingItem = createdStatusBarItems[createdStatusBarItems.length - 1];
        expect(drawingItem.text).toContain(RECIPE_COCKPIT_LOAD_STEPS.drawing);
        createdStatusBarItems.forEach(statusBarItem => expect(statusBarItem.dispose).toHaveBeenCalled());

    });

    it('reads the run on screen again in one go: an edit is taken before the read or after the new model, never between (#836)', async () => {

        await openAndDraw(buildWorkspaceState());
        const events: string[] = [];
        onPanelPost = hostMessage => {
            events.push(hostMessage.message ?? hostMessage.command);
            if ( hostMessage.message === RECIPE_COCKPIT_LOAD_STEPS.rereadingRun ) {
                setImmediate(() => { events.push('edit before the read'); setImmediate(() => events.push('edit after the model')); });
            }
        };

        await receivedMessageHandler({ command: 'selectRun', runFolderName: CURRENT_RUN_FOLDER_NAME });
        await new Promise(resolve => setImmediate(() => setImmediate(resolve)));

        expect(events).toEqual([RECIPE_COCKPIT_LOAD_STEPS.findingRuns, RECIPE_COCKPIT_LOAD_STEPS.rereadingRun, 'edit before the read', 'recipeData', 'edit after the model']);
        postedPanelMessages.slice(0, -1).forEach(loadPhase => expect(loadPhase.loadKind).toBe('reload'));

    });

    it.each([
        RECIPE_COCKPIT_LOAD_STEPS.readingRecipes,
        RECIPE_COCKPIT_LOAD_STEPS.drawing
    ])('a run chosen while another is at "%s" is the only one that opens (#836)', async supersededAtStep => {

        await openAndDraw(buildWorkspaceState());
        let secondSwitch: Promise<void> | undefined;
        onPanelPost = hostMessage => {
            if ( hostMessage.message === supersededAtStep && !secondSwitch ) {
                secondSwitch = Promise.resolve().then(() => receivedMessageHandler({ command: 'selectRun', runFolderName: CURRENT_RUN_FOLDER_NAME }));
            }
        };
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });
        await secondSwitch;

        expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'recipeData').map(hostMessage => hostMessage.recipe.selectedRunFolderName)).toEqual([CURRENT_RUN_FOLDER_NAME]);
        createdStatusBarItems.forEach(statusBarItem => expect(statusBarItem.dispose).toHaveBeenCalled());

    });

    it('given a selection only on a folder not on screen, resets nothing and shows no notice', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [OLDER_ACCOUNT_TREE_KEY]: { Contact: 3 } }) });
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(showWarningMessage).not.toHaveBeenCalled();
        expect(workspaceState.update).not.toHaveBeenCalled();
        expect(lastPosted('recipeData').recipe.selectedRunFolderName).toBe(OLDER_RUN_FOLDER_NAME);
        expect(resetNoticesOf(lastPosted('recipeData').recipe)).toEqual([]);

    });

    it('clears every selection of the trees on screen with no question, keeps a folder not on screen, and opens the run clean', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: {
            ...storedSelections(
                { [LEAD_TREE_KEY]: { Lead: 3 }, [OLDER_ACCOUNT_TREE_KEY]: { Contact: 2 } },
                { [ACCOUNT_TREE_KEY]: ['OtherChildObject__c'] }
            ),
            excludedFieldApiNamesByFolderName: { [LEAD_TREE_KEY]: { Lead: ['Company'] } },
            validationRulesOffByFolderName: { [LEAD_TREE_KEY]: { Lead: ['Company'] } }
        } });
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(showWarningMessage).not.toHaveBeenCalled();
        expect(storedOf(workspaceState)).toEqual(storedSelections({ [OLDER_ACCOUNT_TREE_KEY]: { Contact: 2 } }));
        const recipe = lastPosted('recipeData').recipe;
        expect(recipe.selectedRunFolderName).toBe(OLDER_RUN_FOLDER_NAME);
        expect(treeOf(recipe, LEAD_TREE_KEY)).not.toHaveProperty('objectCounts');

    });

    it('names the trees it reset in one notice, by the name on their card, until the run is read again', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [ACCOUNT_TREE_KEY]: { Contact: 4 }, [LEAD_TREE_KEY]: { Lead: 3 } }) });
        const recipeOnScreen = (await openAndDraw(workspaceState)).recipe;
        treeOf(recipeOnScreen, LEAD_TREE_KEY)!.customName = 'Web leads';
        const accountTitle = treeOf(recipeOnScreen, ACCOUNT_TREE_KEY)!.title;

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        const [resetNotice, ...otherResetNotices] = resetNoticesOf(lastPosted('recipeData').recipe);
        expect(otherResetNotices).toEqual([]);
        expect(resetNotice).toInclude(accountTitle);
        expect(resetNotice).toInclude('Web leads');
        expect(resetNotice).toInclude(' and ');

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });
        expect(resetNoticesOf(lastPosted('recipeData').recipe)).toEqual([]);

    });

    it('a run that fails to load keeps the run on screen and its selections', async () => {

        const initialSelections = storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } });
        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: initialSelections });
        await openAndDraw(workspaceState);
        jest.spyOn(RecipeCockpitModelBuild, 'loadRecipeRunInSteps').mockImplementation(() => { throw new Error('unreadable run'); });

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME }).catch(() => undefined);

        expect(lastPosted('loadFailed').message).toContain('unreadable run');
        expect(lastPosted('recipeData')).toBeUndefined();
        expect(workspaceState.update).not.toHaveBeenCalled();
        expect(storedOf(workspaceState)).toEqual(initialSelections);

    });

    it('a run whose objects wrapper cannot be read clears nothing, so going back finds the selections', async () => {

        const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-unreadable-run-'));
        try {
            fs.cpSync(HISTORY_WORKSPACE_ROOT, workspaceRoot, { recursive: true });
            fs.writeFileSync(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', OLDER_RUN_FOLDER_NAME, 'treecipeObjectsWrapper-2026-09-01T00-00-00.json'), '{ not json');
            const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
            await openAndDraw(workspaceState, workspaceRoot);

            await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });
            const unreadableRun = lastPosted('recipeData');
            expect(unreadableRun.recipe.emptyStateMessage).toContain('could not be read');
            expect(resetNoticesOf(unreadableRun.recipe)).toEqual([]);
            await receivedMessageHandler({ command: 'rendered', renderSequence: unreadableRun.renderSequence });

            await receivedMessageHandler({ command: 'selectRun', runFolderName: CURRENT_RUN_FOLDER_NAME });
            expect(treeOf(lastPosted('recipeData').recipe, LEAD_TREE_KEY)?.objectCounts).toEqual([{ objectApiName: 'Lead', count: 3 }]);
            expect(workspaceState.update).not.toHaveBeenCalled();
        } finally {
            fs.rmSync(workspaceRoot, { recursive: true, force: true });
        }

    });

    it('a switch replaced by going back to the run on screen, even at its last step, clears nothing', async () => {

        const initialSelections = storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } });
        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: initialSelections });
        await openAndDraw(workspaceState);
        let secondSwitch: Promise<void> | undefined;
        onPanelPost = hostMessage => {
            if ( hostMessage.message === RECIPE_COCKPIT_LOAD_STEPS.drawing && !secondSwitch ) {
                secondSwitch = Promise.resolve().then(() => receivedMessageHandler({ command: 'selectRun', runFolderName: CURRENT_RUN_FOLDER_NAME }));
            }
        };

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });
        await secondSwitch;

        expect(storedOf(workspaceState)).toEqual(initialSelections);
        expect(lastPosted('recipeData').recipe.selectedRunFolderName).toBe(CURRENT_RUN_FOLDER_NAME);

    });

    it('a switch overtaken while its reset is being saved leaves the panel to the newer one', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
        await openAndDraw(workspaceState);
        let secondSwitch: Promise<void> | undefined;
        const saveSelections = workspaceState.update.getMockImplementation()!;
        workspaceState.update.mockImplementationOnce(async (key: string, value: unknown) => {
            await saveSelections(key, value);
            secondSwitch = receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });
            await secondSwitch;
        });

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(secondSwitch).toBeDefined();
        expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'recipeData')).toHaveLength(1);
        expect(lastPosted('runSwitchCancelled')).toBeUndefined();

    });

    it('a reset that cannot be saved keeps the run on screen, so the selections never reach the next run', async () => {

        const initialSelections = storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } });
        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: initialSelections });
        const recipeDataMessage = await openAndDraw(workspaceState);
        // AS VS CODE'S MEMENTO DOES: THE VALUE IS HELD IN MEMORY BEFORE THE STORE REFUSES IT
        workspaceState.update.mockImplementation((key: string, value: unknown) => {
            workspaceState.storedValues.set(key, value);
            return Promise.reject(new Error('disk full'));
        });

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(lastPosted('recipeData')).toBeUndefined();
        expect(lastPosted('runSwitchCancelled')).toBeDefined();
        expect(showWarningMessage).toHaveBeenCalledOnce();
        expect(showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('could not be saved: disk full'));
        expect(storedOf(workspaceState)).toEqual(initialSelections);

        // A REOPENED PANEL REPLAYS THE RUN STILL ON SCREEN, NOT THE LOAD THAT STOPPED
        postedPanelMessages = [];
        await receivedMessageHandler({ command: 'ready' });
        expect(lastPosted('recipeData').renderSequence).toBe(recipeDataMessage.renderSequence);
        expect(lastPosted('loadPhase')).toBeUndefined();

    });

    it('a custom Treecipe of the run on screen resets nothing: its folder is its own', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
        const { recipe } = await openAndDraw(workspaceState);
        const customTreecipe = { ...recipe, selectedCustomTreeFolderName: `custom-${LEAD_TREE_KEY}`, notices: [] };

        expect(await RecipeCockpitTreeSelectionStore.resetForRunSwitch(workspaceState, recipe, customTreecipe)).toBeTrue();
        expect(workspaceState.update).not.toHaveBeenCalled();
        expect(customTreecipe.notices).toEqual([]);

    });

    it('leaves every file of both runs as it was: fixed values and edited expressions are in the recipe files', async () => {

        const readRunFiles = () => (fs.readdirSync(path.join(HISTORY_WORKSPACE_ROOT, 'treecipe'), { recursive: true }) as string[])
            .map(relativePath => path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', relativePath))
            .filter(filePath => fs.statSync(filePath).isFile())
            .map(filePath => [filePath, fs.readFileSync(filePath, 'utf8')]);
        const filesBefore = readRunFiles();
        await openAndDraw(buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) }));

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(resetNoticesOf(lastPosted('recipeData').recipe)).toHaveLength(1);
        expect(readRunFiles()).toEqual(filesBefore);

    });

    it('resets nothing when the run chosen is the run on screen', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: CURRENT_RUN_FOLDER_NAME });

        expect(workspaceState.update).not.toHaveBeenCalled();
        expect(resetNoticesOf(lastPosted('recipeData').recipe)).toEqual([]);
        expect(treeOf(lastPosted('recipeData').recipe, LEAD_TREE_KEY)?.objectCounts).toEqual([{ objectApiName: 'Lead', count: 3 }]);

    });

    it('the router still refuses a run it did not offer', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: 'recipe-2099-01-01T00-00-00' });
        await receivedMessageHandler({ command: 'selectRun', runFolderName: '../recipe-2026-09-01T00-00-00' });

        expect(workspaceState.update).not.toHaveBeenCalled();
        expect(postedPanelMessages).toEqual([]);

    });

    describe('the panel script', () => {

        it('puts the dropdown back on the run on screen when the host says the switch did not happen', () => {

            const panel = runPanelScript();
            const recipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(
                RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes')),
                HISTORY_WORKSPACE_ROOT,
                CURRENT_RUN_FOLDER_NAME
            ).recipeViewModel;
            panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 1 });
            const runSelectElement = panel.findAll(panel.cockpitBodyElement, 'runSelect')[0];

            runSelectElement.value = OLDER_RUN_FOLDER_NAME;
            runSelectElement.dispatch('change');
            expect(panel.postedHostMessages).toContainEqual({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

            panel.postToPanel({ command: 'runSwitchCancelled' });

            expect(runSelectElement.value).toBe(CURRENT_RUN_FOLDER_NAME);

        });

    });

});
