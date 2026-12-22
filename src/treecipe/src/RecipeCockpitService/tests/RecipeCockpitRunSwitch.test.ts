import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn(), showInputBox: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import {
    RecipeCockpitService,
    RECIPE_COCKPIT_RUN_SWITCH_APPLY_LABEL,
    RECIPE_COCKPIT_RUN_SWITCH_RESET_LABEL
} from '../RecipeCockpitService';
import { RECIPE_COCKPIT_LOAD_STEPS } from '../RecipeCockpitLoadProgressConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import {
    RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY,
    RECIPE_COCKPIT_OBJECT_SELECTION_VERSION
} from '../RecipeCockpitTreeSelectionStore';
import { IRecipeCockpitTreeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { answerInPanelConfirmationsThroughWarningMock } from './RecipeCockpitConfirmationAnswers';

/*
    #399: tree selections are kept by tree FOLDER, so switching runs used to carry them onto any tree of
    the next run with the same folder, unseen. When a tree on screen holds one, the host now asks:
    Reset selections, Apply same selections (only when a folder matches) or Cancel.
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

describe('RecipeCockpitService run switch (#399)', () => {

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

    const openAndDraw = async (workspaceState: ReturnType<typeof buildWorkspaceState>) => {
        await RecipeCockpitService.openRecipeCockpitPanel(HISTORY_WORKSPACE_ROOT, workspaceState);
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

    it('given a selection only on a folder not on screen, asks nothing', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [OLDER_ACCOUNT_TREE_KEY]: { Contact: 3 } }) });
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(showWarningMessage).not.toHaveBeenCalled();
        expect(lastPosted('recipeData').recipe.selectedRunFolderName).toBe(OLDER_RUN_FOLDER_NAME);

    });

    it('asks with Reset and Apply when a folder matches, naming how many trees match and that missing names are ignored', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [ACCOUNT_TREE_KEY]: { Contact: 4 }, [LEAD_TREE_KEY]: { Lead: 3 } }) });
        await openAndDraw(workspaceState);

        showWarningMessage.mockResolvedValueOnce(undefined);
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(showWarningMessage).toHaveBeenCalledTimes(1);
        const [message, confirmOptions, ...buttonLabels] = showWarningMessage.mock.calls[0];
        expect(message).toStartWith('Switch to ');
        expect(confirmOptions).toMatchObject({ inPanel: true });
        expect(confirmOptions.detail).toContain(`2 trees on screen have excluded objects, unticked fields, record counts or validation rules switched off.`);
        expect(confirmOptions.detail).toContain(`Trees with selections · 2\n${ACCOUNT_TREE_KEY}\n${LEAD_TREE_KEY}`);
        expect(confirmOptions.detail).toContain('1 tree of that run has the same folder name.');
        expect(confirmOptions.detail).toContain('a selection naming an object or field that run does not have is ignored');
        expect(confirmOptions.detail).toContain('Fixed values and edited expressions are written in each recipe file');
        expect(buttonLabels).toEqual([RECIPE_COCKPIT_RUN_SWITCH_RESET_LABEL, RECIPE_COCKPIT_RUN_SWITCH_APPLY_LABEL]);

    });

    it('Apply same selections loads the run with the matching folder\'s selection and writes nothing', async () => {

        const initialSelections = storedSelections({ [ACCOUNT_TREE_KEY]: { Contact: 4 }, [LEAD_TREE_KEY]: { Lead: 3 } });
        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: initialSelections });
        await openAndDraw(workspaceState);

        showWarningMessage.mockResolvedValueOnce(RECIPE_COCKPIT_RUN_SWITCH_APPLY_LABEL);
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        const recipe = lastPosted('recipeData').recipe;
        expect(recipe.selectedRunFolderName).toBe(OLDER_RUN_FOLDER_NAME);
        expect(treeOf(recipe, LEAD_TREE_KEY)?.objectCounts).toEqual([{ objectApiName: 'Lead', count: 3 }]);
        expect(treeOf(recipe, OLDER_ACCOUNT_TREE_KEY)).not.toHaveProperty('objectCounts');
        expect(workspaceState.update).not.toHaveBeenCalled();
        expect(storedOf(workspaceState)).toEqual(initialSelections);

    });

    it('Reset selections clears every folder on screen, keeps a folder not on screen, then loads the run clean', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections(
            { [ACCOUNT_TREE_KEY]: { Contact: 4 }, [LEAD_TREE_KEY]: { Lead: 3 }, [OLDER_ACCOUNT_TREE_KEY]: { Contact: 2 } },
            { [ACCOUNT_TREE_KEY]: ['OtherChildObject__c'] }
        ) });
        await openAndDraw(workspaceState);

        showWarningMessage.mockResolvedValueOnce(RECIPE_COCKPIT_RUN_SWITCH_RESET_LABEL);
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(storedOf(workspaceState)).toEqual(storedSelections({ [OLDER_ACCOUNT_TREE_KEY]: { Contact: 2 } }));
        const recipe = lastPosted('recipeData').recipe;
        expect(recipe.selectedRunFolderName).toBe(OLDER_RUN_FOLDER_NAME);
        expect(treeOf(recipe, LEAD_TREE_KEY)).not.toHaveProperty('objectCounts');

    });

    it('Cancel keeps the run on screen, writes nothing and tells the panel to put the dropdown back', async () => {

        const initialSelections = storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } });
        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: initialSelections });
        const recipeDataMessage = await openAndDraw(workspaceState);

        // THE STATUS BAR STOPS SAYING "READING" ONCE THE QUESTION IS UP, NOT ONLY ONCE IT IS ANSWERED
        let isSpinnerUpWhileAsked: boolean | undefined;
        showWarningMessage.mockImplementationOnce(() => {
            isSpinnerUpWhileAsked = createdStatusBarItems.some(statusBarItem => statusBarItem.dispose.mock.calls.length === 0);
            return Promise.resolve(undefined);
        });
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(isSpinnerUpWhileAsked).toBe(false);
        expect(lastPosted('recipeData')).toBeUndefined();
        expect(lastPosted('runSwitchCancelled')).toEqual({ command: 'runSwitchCancelled' });
        expect(lastPosted('loadPhase')).toEqual({ command: 'loadPhase', message: '' });
        expect(storedOf(workspaceState)).toEqual(initialSelections);

        // THE MODEL ON SCREEN IS STILL THE ONE ITS ACTIONS ARE MATCHED AGAINST
        postedPanelMessages = [];
        await receivedMessageHandler({ command: 'ready' });
        expect(lastPosted('recipeData').renderSequence).toBe(recipeDataMessage.renderSequence);
        expect(lastPosted('recipeData').recipe.selectedRunFolderName).toBe(CURRENT_RUN_FOLDER_NAME);

    });

    it('a switch overtaken while its question is open leaves the panel to the newer one', async () => {

        const initialSelections = storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } });
        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: initialSelections });
        await openAndDraw(workspaceState);

        // IN THE PANEL A NEWER QUESTION ANSWERS THE OPEN ONE CANCEL; HERE THE FIRST IS HELD UNTIL THE SECOND HAS DRAWN
        let answerFirstQuestion: (answer: string | undefined) => void = () => undefined;
        showWarningMessage
            .mockImplementationOnce(() => new Promise<string | undefined>(resolve => { answerFirstQuestion = resolve; }))
            .mockResolvedValueOnce(RECIPE_COCKPIT_RUN_SWITCH_APPLY_LABEL);

        const firstSwitch = receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });
        // THE LOAD YIELDS BETWEEN ITS PHASES, SO THE QUESTION IS ASKED A FEW TURNS LATER
        for ( let turn = 0; turn < 50 && showWarningMessage.mock.calls.length === 0; turn++ ) {
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        expect(showWarningMessage).toHaveBeenCalledTimes(1);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });
        const secondModel = lastPosted('recipeData');
        expect(secondModel.recipe.selectedRunFolderName).toBe(OLDER_RUN_FOLDER_NAME);

        answerFirstQuestion(undefined);
        await firstSwitch;

        expect(lastPosted('recipeData')).toBe(secondModel);
        expect(lastPosted('runSwitchCancelled')).toBeUndefined();
        expect(storedOf(workspaceState)).toEqual(initialSelections);

    });

    it('offers only Reset when no tree of the chosen run has a matching folder', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [ACCOUNT_TREE_KEY]: { Contact: 4 } }) });
        await openAndDraw(workspaceState);

        showWarningMessage.mockResolvedValueOnce(RECIPE_COCKPIT_RUN_SWITCH_APPLY_LABEL);
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        const [, confirmOptions, ...buttonLabels] = showWarningMessage.mock.calls[0];
        expect(buttonLabels).toEqual([RECIPE_COCKPIT_RUN_SWITCH_RESET_LABEL]);
        expect(confirmOptions.detail).toContain('No tree of that run has the same folder name');

        // AN ANSWER NAMING A BUTTON NOT OFFERED IS CANCEL
        expect(lastPosted('recipeData')).toBeUndefined();
        expect(lastPosted('runSwitchCancelled')).toBeDefined();

    });

    it('a failed reset keeps the run on screen, so the selections never reach the next run', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
        await openAndDraw(workspaceState);
        workspaceState.update.mockRejectedValueOnce(new Error('disk full'));

        showWarningMessage.mockResolvedValueOnce(RECIPE_COCKPIT_RUN_SWITCH_RESET_LABEL);
        await receivedMessageHandler({ command: 'selectRun', runFolderName: OLDER_RUN_FOLDER_NAME });

        expect(lastPosted('recipeData')).toBeUndefined();
        expect(lastPosted('runSwitchCancelled')).toBeDefined();
        expect(showWarningMessage).toHaveBeenCalledWith(expect.stringContaining('could not be saved: disk full'));

    });

    it('asks nothing when the run chosen is the run on screen', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: CURRENT_RUN_FOLDER_NAME });

        expect(showWarningMessage).not.toHaveBeenCalled();
        expect(treeOf(lastPosted('recipeData').recipe, LEAD_TREE_KEY)?.objectCounts).toEqual([{ objectApiName: 'Lead', count: 3 }]);

    });

    it('the router still refuses a run it did not offer', async () => {

        const workspaceState = buildWorkspaceState({ [RECIPE_COCKPIT_OBJECT_SELECTION_STATE_KEY]: storedSelections({ [LEAD_TREE_KEY]: { Lead: 3 } }) });
        await openAndDraw(workspaceState);

        await receivedMessageHandler({ command: 'selectRun', runFolderName: 'recipe-2099-01-01T00-00-00' });
        await receivedMessageHandler({ command: 'selectRun', runFolderName: '../recipe-2026-09-01T00-00-00' });

        expect(showWarningMessage).not.toHaveBeenCalled();
        expect(postedPanelMessages).toEqual([]);

    });

    describe('the panel script', () => {

        it('puts the dropdown back on the run on screen when the host says the switch was cancelled', () => {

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
