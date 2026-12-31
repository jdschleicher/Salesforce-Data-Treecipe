import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    workspace: {
        workspaceFolders: undefined,
        getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }),
        fs: { readDirectory: jest.fn(), readFile: jest.fn() }
    },
    env: { openExternal: jest.fn(), clipboard: { writeText: jest.fn() } },
    window: {
        createWebviewPanel: jest.fn(),
        createQuickPick: jest.fn(),
        withProgress: jest.fn(),
        showWarningMessage: jest.fn(),
        showInformationMessage: jest.fn(),
        showErrorMessage: jest.fn(),
        showQuickPick: jest.fn(),
        showInputBox: jest.fn(),
        createOutputChannel: jest.fn(),
        createStatusBarItem: jest.fn().mockImplementation(() => ({ text: '', show: jest.fn(), dispose: jest.fn() }))
    },
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ProgressLocation: { Notification: 15, Window: 10 },
    InputBoxValidationSeverity: { Info: 1, Warning: 2, Error: 3 },
    ConfigurationTarget: { Workspace: 2 },
    FileType: { Directory: 2, File: 1, SymbolicLink: 64 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }), parse: (uriValue: string) => ({ toString: () => uriValue }) }
}), { virtual: true });

jest.mock('@salesforce/core', () => ({
    AuthInfo: { listAllAuthorizations: jest.fn() },
    StateAggregator: { clearInstance: jest.fn() },
    Org: { create: jest.fn() }
}));

jest.mock('child_process', () => ({ execFile: jest.fn(), exec: jest.fn() }));

import { AuthInfo, Org } from '@salesforce/core';
import { execFile } from 'child_process';

import {
    RecipeCockpitService,
    RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL
} from '../RecipeCockpitService';
import { RECIPE_COCKPIT_NEW_SCRATCH_ORG_LABEL } from '../RecipeCockpitDataOrgConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitPanelState } from '../RecipeCockpitViewModel';
import {
    RECIPE_COCKPIT_DATA_ORG_STATE_KEY,
    RECIPE_COCKPIT_SCRATCH_ORG_ALIAS_PLACEHOLDER,
    RECIPE_COCKPIT_SCRATCH_ORG_ALIAS_PROMPT,
    RECIPE_COCKPIT_SCRATCH_ORG_CONFIRM_LABEL,
    RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL,
    RECIPE_COCKPIT_SCRATCH_ORG_DEV_HUB_PLACEHOLDER,
    RECIPE_COCKPIT_SCRATCH_ORG_DURATION_PROMPT,
    RECIPE_COCKPIT_SCRATCH_ORG_LIBRARY_CONFIRM_LABEL,
    RECIPE_COCKPIT_SCRATCH_ORG_LIBRARY_CREATING_TEXT,
    RECIPE_COCKPIT_SCRATCH_ORG_VIEW_OUTPUT_LABEL,
    RecipeCockpitTreecipeDataOrgs
} from '../RecipeCockpitTreecipeDataOrgs';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { SalesforceOrgService, TARGET_DEV_HUB_ENVIRONMENT_VARIABLE } from '../../SalesforceOrgService/SalesforceOrgService';
import { answerOrgConnectionPings, CONNECTED_ORG_USERNAMES } from '../../SalesforceOrgService/tests/OrgConnectionPings';
import { ORG_OPERATIONS_FOLDER_NAME, ScratchOrgService } from '../../ScratchOrgService/ScratchOrgService';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { RecipeYamlScalar } from '../../RecipeYamlScalar/RecipeYamlScalar';
import { ErrorHandlingService } from '../../ErrorHandlingService/ErrorHandlingService';
import { answerInPanelConfirmationsThroughWarningMock } from './RecipeCockpitConfirmationAnswers';
import { isOrgPickerDisabled } from './RecipeCockpitOrgPickerProbe';
import { RecipeCockpitShell } from '../RecipeCockpitShell';

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const PROJECT_WORKSPACE_ROOT = path.join(__dirname, '..', '..', 'ScratchOrgService', 'tests', 'mocks', 'projectWorkspace');
const SCRATCH_ORG_MOCKS_PATH = path.join(__dirname, '..', '..', 'ScratchOrgService', 'tests', 'mocks');
const SALESFORCE_ORG_MOCKS_PATH = path.join(__dirname, '..', '..', 'SalesforceOrgService', 'tests', 'mocks');

const readJson = (filePath: string) => JSON.parse(fs.readFileSync(filePath, 'utf-8'));
const ORG_AUTHORIZATIONS = readJson(path.join(SALESFORCE_ORG_MOCKS_PATH, 'orgAuthorizations.json'));
const SCRATCH_CREATE_SUCCESS = fs.readFileSync(path.join(SCRATCH_ORG_MOCKS_PATH, 'scratchCreateSuccess.json'), 'utf-8');
const SCRATCH_CREATE_LIMIT_REACHED = fs.readFileSync(path.join(SCRATCH_ORG_MOCKS_PATH, 'scratchCreateLimitReached.json'), 'utf-8');

const NEW_SCRATCH_USERNAME = 'test-newscratch@example.com';
const CHOSEN_ALIAS = 'qa-accounts';

// THE ALIAS BOX AND THE LIFETIME BOX (#534) ARE BOTH showInputBox: EACH IS ANSWERED BY ITS OWN PROMPT
const answerScratchOrgInputBoxes = (alias: string | undefined, durationDays = '7') => {
    (vscode.window.showInputBox as jest.Mock).mockImplementation(async (inputBoxOptions: { prompt?: string }) => (
        inputBoxOptions?.prompt === RECIPE_COCKPIT_SCRATCH_ORG_DURATION_PROMPT ? durationDays : alias
    ));
};
const DEV_HUB_AUTHORIZATION = { username: 'hub@example.com', aliases: ['devhub'], isDevHub: true, instanceUrl: 'https://acme.my.salesforce.com' };
const LEAD_TREE_KEY = 'Lead-ONLY';

// THE ORG AS A DESCRIBE WOULD ANSWER IT: EVERY FIELD THE FIXTURE RECIPES SEND, SO A CREATE IS READY WHERE NOTHING ELSE STOPS IT
const RAW_DESCRIBES: Record<string, unknown> = {
    Lead: { name: 'Lead', createable: true, fields: [
        { name: 'Company', type: 'string', nillable: false, createable: true },
        { name: 'Status', type: 'picklist', nillable: true, createable: true }
    ] },
    Account: { name: 'Account', createable: true, fields: [{ name: 'Name', type: 'string', nillable: false, createable: true }] },
    Contact: { name: 'Contact', createable: true, fields: [{ name: 'LastName', type: 'string', nillable: false, createable: true }] },
    OtherChildObject__c: { name: 'OtherChildObject__c', createable: true, fields: [] }
};

function buildFakeConnection() {

    return {
        instanceUrl: 'https://ability-new-7.scratch.my.salesforce.com',
        describe: jest.fn().mockImplementation(async (objectApiName: string) => RAW_DESCRIBES[objectApiName]),
        query: jest.fn().mockImplementation(async (soql: string) => (
            soql.includes('FROM Organization')
                ? { records: [{ IsSandbox: true, OrganizationType: 'Developer Edition' }] }
                : Promise.reject(new Error(`The Treecipe tab sent a query it should not have: ${soql}`))
        )),
        sobject: jest.fn()
    };

}

type CliHandler = (argumentList: string[]) => { stdout: string; error?: unknown } | 'hold';


// THE ORG SHOWN WHILE THE CONNECTIONS ARE CHECKED (#305) IS READ FROM THE MACHINE'S OWN AUTHORIZATIONS, SO NO SUITE DEPENDS ON THEM
beforeEach(() => {
    jest.spyOn(SalesforceOrgService, 'readLocalDataOrgDetail').mockResolvedValue(undefined);
    jest.spyOn(SalesforceOrgService, 'readScratchOrgDetail').mockResolvedValue(undefined);
});

answerInPanelConfirmationsThroughWarningMock();

describe('RecipeCockpitService, "+ New scratch org" in the Treecipe tab (#200, #255)', () => {

    describe('routePanelMessage', () => {

        const buildRenderedPanelState = (): IRecipeCockpitPanelState => {
            const panelState = RecipeCockpitService.buildInitialPanelState('/workspace');
            panelState.recipeDataMessage = { command: 'recipeData', recipe: { runs: [], selectedRunFolderName: '', objects: [], trees: [], notices: [], emptyStateMessage: '' }, renderSequence: 3 };
            panelState.dataOrgObjectApiNames = new Set(['Lead']);
            panelState.dataOrgDetails = [{ targetOrgIdentifier: 'qa', username: 'qa@example.com.qa', alias: 'qa' }];
            return panelState;
        };

        const runningState = { command: 'scratchOrgState' as const, isRunning: true };

        it('routes a createScratchOrg beside a drawn picker, whatever else the message carries -- none of it is read', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'createScratchOrg' }, buildRenderedPanelState())).toEqual({ kind: 'createScratchOrg' });
            expect(RecipeCockpitService.routePanelMessage({ command: 'createScratchOrg', filePath: '/etc/passwd', orgIndex: 0 } as any, buildRenderedPanelState())).toEqual({ kind: 'createScratchOrg' });

        });

        it('answers a createScratchOrg before the model was drawn with a state that runs nothing', () => {

            const panelState = buildRenderedPanelState();
            panelState.dataOrgObjectApiNames = new Set();

            expect(RecipeCockpitService.routePanelMessage({ command: 'createScratchOrg' }, panelState)).toEqual({
                kind: 'postScratchOrgState',
                hostMessage: { command: 'scratchOrgState', isRunning: false }
            });

        });

        it('refuses a second createScratchOrg, and an insert, an org selection or ⟳, while one is running', () => {

            const panelState = buildRenderedPanelState();
            panelState.scratchOrgStateMessage = runningState;
            panelState.dataOrgSelection = { orgIndex: 0, orgDetail: panelState.dataOrgDetails[0], requestSequence: 1, orgTypeDetail: { isSandbox: true, organizationType: 'Developer Edition' } };
            panelState.insertableTreeKeys = new Set([LEAD_TREE_KEY]);
            panelState.treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.set(LEAD_TREE_KEY, '/workspace/lead.yml');

            expect(RecipeCockpitService.routePanelMessage({ command: 'createScratchOrg' }, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'selectDataOrg', orgIndex: 0 }, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'refreshDataOrgs' }, panelState)).toMatchObject({ kind: 'refuseDataOrgListing', hostMessage: { command: 'dataOrgListingRefused', message: expect.stringContaining('A new scratch org run') } });
            expect(RecipeCockpitService.routePanelMessage({ command: 'loadDataOrgs' }, panelState)).toMatchObject({ kind: 'refuseDataOrgListing', hostMessage: { command: 'dataOrgListingRefused', message: expect.stringContaining('A new scratch org run') } });
            expect(RecipeCockpitService.routePanelMessage({ command: 'insertTree', treeKey: LEAD_TREE_KEY }, panelState))
                .toEqual({ kind: 'postInsertState', hostMessage: { command: 'insertState', isRunning: false, treeKey: LEAD_TREE_KEY } });

            panelState.scratchOrgStateMessage = { ...runningState, isRunning: false };

            expect(RecipeCockpitService.routePanelMessage({ command: 'insertTree', treeKey: LEAD_TREE_KEY }, panelState))
                .toEqual({ kind: 'insertTree', treeKey: LEAD_TREE_KEY, recipeFilePath: '/workspace/lead.yml' });

        });

        it('refuses a createScratchOrg while an insert is in flight', () => {

            const panelState = buildRenderedPanelState();
            panelState.insertStateMessage = { command: 'insertState', isRunning: true, treeKey: LEAD_TREE_KEY };

            expect(RecipeCockpitService.routePanelMessage({ command: 'createScratchOrg' }, panelState)?.kind).toBe('postScratchOrgState');

        });

        // #301: "View output" IS THE NOTIFICATION'S BUTTON, SO THE PANEL HAS NO MESSAGE THAT OPENS A RESULT FILE
        it('routes nothing for a posted viewScratchOrgOutput', () => {

            const panelState = buildRenderedPanelState();

            expect(RecipeCockpitService.routePanelMessage({ command: 'viewScratchOrgOutput' }, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ command: 'viewScratchOrgOutput', filePath: '/etc/passwd' }, panelState)).toBeUndefined();

        });

        it('replays the run\'s status line to a reloaded document', () => {

            const panelState = buildRenderedPanelState();
            panelState.scratchOrgStateMessage = runningState;

            expect(RecipeCockpitService.buildReplayMessages(panelState)).toContainEqual(runningState);

        });

    });

    describe('the preview warning', () => {

        it('says the Treecipe tab can create a scratch org through the Dev Hub the reader picks', () => {

            expect(RECIPE_COCKPIT_PREVIEW_WARNING_DETAIL).toContain('"+ New scratch org" creates a scratch org through the Dev Hub you pick from the connected Dev Hubs (every time, even when there is only one)');

        });

    });

    describe('the host, against a faked Salesforce CLI', () => {

        let temporaryRoot: string;
        let workspaceRoot: string;
        let savedDevHubEnvironmentValue: string | undefined;
        let savedPathVariable: string | undefined;
        let receivedMessageHandler: (panelMessage: any) => Promise<void>;
        let postedPanelMessages: any[];
        let cliCalls: string[][];
        let devHubListingSpy: jest.SpyInstance;
        let devHubPromptSpy: jest.SpyInstance;
        const DEFAULT_DEV_HUB = { targetOrgIdentifier: 'devhub', username: 'hub@example.com', alias: 'devhub', configSource: 'project' as const };
        const OTHER_DEV_HUB = { targetOrgIdentifier: 'otherHub', username: 'other-hub@example.com', alias: 'otherHub' };
        let cliHandlers: Partial<Record<'create', CliHandler>>;
        let isNewOrgConnected: boolean;
        let isNewOrgAuthorized: boolean;
        let heldCliCallbacks: Array<() => void>;
        let cancellationListeners: Array<() => void>;
        let cancellationToken: { isCancellationRequested: boolean; onCancellationRequested: (listener: () => void) => void };
        let workspaceStateUpdate: jest.Mock;
        let openFileSpy: jest.SpyInstance;
        let notificationWarningSpy: jest.SpyInstance;

        const lastRenderSequence = () => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData')?.renderSequence;
        const postedNamed = (command: string) => postedPanelMessages.filter(hostMessage => hostMessage.command === command);
        // EVERY CLI CALL AND EVERY CONNECTION CHECK (#502), IN THE ORDER THEY STARTED
        let runSteps: string[];
        const cliCallKinds = () => runSteps;
        const lastScratchOrgState = () => postedNamed('scratchOrgState').at(-1);
        const flushAsyncWork = () => new Promise(resolve => setImmediate(resolve));
        // HOW A RUN ENDED (#301): EVERY NOTIFICATION THAT IS NOT A MODAL, AS [text, ...buttons]
        const runNotifications = (notify: unknown) => ( notify as jest.Mock ).mock.calls.filter(notificationCall => !notificationCall[1]?.inPanel);
        const runNotificationTexts = () => [vscode.window.showInformationMessage, vscode.window.showWarningMessage, vscode.window.showErrorMessage]
            .flatMap(notify => runNotifications(notify).map(notificationCall => notificationCall[0]));
        const aliasOf = (createArguments: string[]) => createArguments[createArguments.indexOf('--alias') + 1];


        const openRenderedCockpit = async () => {
            await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, { get: jest.fn(), update: workspaceStateUpdate });
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
        };

        beforeEach(() => {

            temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-scratch-'));
            workspaceRoot = path.join(temporaryRoot, 'workspace');
            fs.cpSync(TREE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });
            fs.cpSync(PROJECT_WORKSPACE_ROOT, workspaceRoot, { recursive: true });
            fs.mkdirSync(path.join(workspaceRoot, '.sf'));
            fs.writeFileSync(path.join(workspaceRoot, '.sf', 'config.json'), JSON.stringify({ 'target-dev-hub': 'devhub' }));
            fs.mkdirSync(path.join(temporaryRoot, 'home'));
            jest.spyOn(os, 'homedir').mockReturnValue(path.join(temporaryRoot, 'home'));
            fs.mkdirSync(path.join(temporaryRoot, 'installed', 'bin'), { recursive: true });
            ['sf', 'sf.cmd'].forEach(executableName => fs.writeFileSync(path.join(temporaryRoot, 'installed', 'bin', executableName), ''));
            savedPathVariable = process.env.PATH;
            process.env.PATH = path.join(temporaryRoot, 'installed', 'bin');
            savedDevHubEnvironmentValue = process.env[TARGET_DEV_HUB_ENVIRONMENT_VARIABLE];
            delete process.env[TARGET_DEV_HUB_ENVIRONMENT_VARIABLE];

            SalesforceOrgService.clearConnectedOrgStatusCache();
            SalesforceOrgService.clearDescribeCache();
            (RecipeCockpitTreecipeDataOrgs as any).isScratchOrgSetupInFlight = false;
            (RecipeCockpitTreecipeDataOrgs as any).scratchOrgRunStateMessage = undefined;

            postedPanelMessages = [];
            cliCalls = [];
            heldCliCallbacks = [];
            cancellationListeners = [];
            isNewOrgConnected = true;
            runSteps = [];
            isNewOrgAuthorized = false;
            cliHandlers = {
                create: () => ({ stdout: SCRATCH_CREATE_SUCCESS })
            };
            workspaceStateUpdate = jest.fn().mockResolvedValue(undefined);

            (execFile as unknown as jest.Mock).mockReset();
            (execFile as unknown as jest.Mock).mockImplementation((_command: string, argumentList: string[], _options: unknown, callback: any) => {
                cliCalls.push(argumentList);
                runSteps.push(argumentList.slice(0, 2).join(' '));
                const answerWith = (cliAnswer: { stdout: string; error?: unknown }) => setImmediate(() => callback(cliAnswer.error ?? null, cliAnswer.stdout, ''));
                if ( argumentList[0] !== 'org' ) {
                    // #358: THE RUN STARTS NO PROCESS BUT THE CREATE
                    answerWith({ stdout: '', error: new Error(`The scratch org run started a process it should not have: ${argumentList.join(' ')}`) });
                } else {
                    const cliAnswer = cliHandlers.create(argumentList);
                    if ( cliAnswer === 'hold' ) {
                        heldCliCallbacks.push(() => answerWith({ stdout: SCRATCH_CREATE_SUCCESS }));
                    } else {
                        if ( argumentList[0] === 'org' && !cliAnswer.error ) {
                            isNewOrgAuthorized = true;
                        }
                        answerWith(cliAnswer);
                    }
                }
                return { kill: jest.fn(() => undefined) };
            });

            (AuthInfo.listAllAuthorizations as jest.Mock).mockImplementation(async () => [
                ...ORG_AUTHORIZATIONS,
                DEV_HUB_AUTHORIZATION,
                ...( isNewOrgAuthorized ? [{ username: NEW_SCRATCH_USERNAME, aliases: ['new'], isScratchOrg: true, isExpired: false, instanceUrl: 'https://ability-new-7.scratch.my.salesforce.com' }] : [] )
            ]);
            answerOrgConnectionPings(Org.create as jest.Mock, username => CONNECTED_ORG_USERNAMES.includes(username) || ( isNewOrgConnected && username === NEW_SCRATCH_USERNAME ));
            const checkOrgConnections = SalesforceOrgService.checkOrgConnections.bind(SalesforceOrgService);
            jest.spyOn(SalesforceOrgService, 'checkOrgConnections').mockImplementation(authorizations => {
                runSteps.push('connection check');
                return checkOrgConnections(authorizations);
            });

            cancellationToken = { isCancellationRequested: false, onCancellationRequested: (listener: () => void) => { cancellationListeners.push(listener); } };
            (vscode.window.withProgress as jest.Mock).mockReset();
            (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, cancellationToken));
            (vscode.window.showWarningMessage as jest.Mock).mockReset();
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_CONFIRM_LABEL);
            (vscode.window.showErrorMessage as jest.Mock).mockReset();
            (vscode.window.showErrorMessage as jest.Mock).mockResolvedValue(undefined);
            (vscode.window.showInformationMessage as jest.Mock).mockReset();
            (vscode.window.showInputBox as jest.Mock).mockReset();
            answerScratchOrgInputBoxes(CHOSEN_ALIAS);

            (vscode.window.createWebviewPanel as jest.Mock).mockImplementation(() => ({
                reveal: jest.fn(),
                onDidDispose: jest.fn(),
                webview: {
                    html: '',
                    postMessage: jest.fn().mockImplementation((hostMessage: any) => { postedPanelMessages.push(hostMessage); return Promise.resolve(true); }),
                    onDidReceiveMessage: jest.fn().mockImplementation((messageHandler: any) => {
                        receivedMessageHandler = messageHandler;
                        return { dispose: jest.fn() };
                    })
                }
            }));

            jest.spyOn(VSCodeWorkspaceService, 'createStatusBarPhaseItem').mockImplementation(() => ({ text: '', dispose: jest.fn() }) as any);
            notificationWarningSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
            // THE LISTING ITSELF IS SalesforceOrgService's TO TEST; HERE THE READER PICKS THE FIRST DEV HUB IT OFFERS
            devHubListingSpy = jest.spyOn(SalesforceOrgService, 'listDevHubOrgDetailsForPicker').mockResolvedValue({
                orgDetails: [DEFAULT_DEV_HUB, OTHER_DEV_HUB],
                defaultUsername: DEFAULT_DEV_HUB.username,
                emptyListMessage: ''
            });
            devHubPromptSpy = jest.spyOn(VSCodeWorkspaceService, 'promptForAuthenticatedOrgDetailOnceListed')
                .mockImplementation(async (orgListing: Promise<any>) => (await orgListing).orgDetails[0]);
            openFileSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            jest.spyOn(SalesforceOrgService, 'getConnection').mockImplementation(async () => buildFakeConnection() as any);

            (RecipeCockpitService as any).recipeCockpitPanel = undefined;
            (RecipeCockpitService as any).recipeCockpitMessageSubscription = undefined;

        });

        afterEach(() => {

            process.env.PATH = savedPathVariable;

            if ( savedDevHubEnvironmentValue === undefined ) {
                delete process.env[TARGET_DEV_HUB_ENVIRONMENT_VARIABLE];
            } else {
                process.env[TARGET_DEV_HUB_ENVIRONMENT_VARIABLE] = savedDevHubEnvironmentValue;
            }

            fs.rmSync(temporaryRoot, { recursive: true, force: true });

        });

        it('names the Dev Hub, the definition file, the alias and 7 days in a modal, says nothing is deployed (#358), and Cancel starts no process', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const [modalMessage, modalOptions, modalAction] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
            expect(modalMessage).toBe('Create a scratch org through the Dev Hub devhub (hub@example.com)? Nothing is deployed to it.');
            expect(modalOptions.inPanel).toBe(true);
            expect(modalOptions.detail).toContain('Dev Hub: devhub (hub@example.com) — the Salesforce CLI\'s default, set by this project\'s .sf or .sfdx config');
            expect(modalOptions.detail).toContain('  Edition: Developer');
            expect(modalOptions.detail).toContain('The definition file, authored in this repository, decides who administers the new org.');
            expect(modalOptions.detail).toContain('Nothing is deployed to the new org: deploy what you need yourself once it is ready.');
            expect(modalOptions.detail).not.toContain('replacements');
            expect(modalOptions.detail).not.toContain('Package directories');
            expect(modalOptions.detail).toContain(`Definition file: ${path.join('config', 'project-scratch-def.json')}`);
            expect(modalOptions.detail).toContain(`Alias: ${CHOSEN_ALIAS}\n`);
            expect(modalOptions.detail).not.toContain('will move it');
            expect(modalOptions.detail).toContain('Duration: 7 days');
            expect(modalAction).toBe(RECIPE_COCKPIT_SCRATCH_ORG_CONFIRM_LABEL);

            expect(execFile).not.toHaveBeenCalled();
            expect(vscode.window.withProgress).not.toHaveBeenCalled();
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        describe('Salesforce CLI or @salesforce/core (#507)', () => {

            let libraryRunSpy: jest.SpyInstance;

            beforeEach(() => {
                libraryRunSpy = jest.spyOn(ScratchOrgService, 'runScratchOrgSetupWithLibrary').mockImplementation(async (_plan, setupHooks) => {
                    setupHooks.onPhase('creating');
                    isNewOrgAuthorized = true;
                    return { kind: 'created', username: NEW_SCRATCH_USERNAME };
                });
            });

            it('offers both buttons, CLI first, and says the library cannot be cancelled', async () => {

                (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
                await openRenderedCockpit();

                await receivedMessageHandler({ command: 'createScratchOrg' });

                const [, modalOptions, ...modalActions] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
                expect(modalActions).toEqual([RECIPE_COCKPIT_SCRATCH_ORG_CONFIRM_LABEL, RECIPE_COCKPIT_SCRATCH_ORG_LIBRARY_CONFIRM_LABEL]);
                expect(modalOptions.detail).toContain('It cannot be cancelled once it starts.');
                expect(libraryRunSpy).not.toHaveBeenCalled();
                expect(execFile).not.toHaveBeenCalled();

            });

            it('offers only the CLI, saying why, when the project sets what the library would not read', async () => {

                fs.writeFileSync(path.join(workspaceRoot, '.sf', 'config.json'), JSON.stringify({ 'target-dev-hub': 'devhub', 'org-api-version': '61.0' }));
                (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_LIBRARY_CONFIRM_LABEL);
                await openRenderedCockpit();

                await receivedMessageHandler({ command: 'createScratchOrg' });

                const [, modalOptions, ...modalActions] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
                expect(modalActions).toEqual([RECIPE_COCKPIT_SCRATCH_ORG_CONFIRM_LABEL]);
                expect(modalOptions.detail).toContain(`Create with @salesforce/core is not offered: ${path.join('.sf', 'config.json')} sets org-api-version.`);
                expect(libraryRunSpy).not.toHaveBeenCalled();
                expect(cliCalls.filter(argumentList => argumentList[1] === 'create')).toEqual([]);

            });

            it('creates with the library in a progress with no Cancel, starts no create process, and lists and selects the org like the CLI\'s', async () => {

                const progressMessages: string[] = [];
                (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: (progressReport: { message: string }) => progressMessages.push(progressReport.message) }, cancellationToken));
                (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_LIBRARY_CONFIRM_LABEL);
                await openRenderedCockpit();

                await receivedMessageHandler({ command: 'createScratchOrg' });

                expect(libraryRunSpy).toHaveBeenCalledTimes(1);
                expect(libraryRunSpy.mock.calls[0][0]).toMatchObject({ alias: CHOSEN_ALIAS, devHub: { username: DEFAULT_DEV_HUB.username } });
                expect((vscode.window.withProgress as jest.Mock).mock.calls[0][0]).toMatchObject({ cancellable: false });
                expect(progressMessages[0]).toBe(RECIPE_COCKPIT_SCRATCH_ORG_LIBRARY_CREATING_TEXT);
                expect(cliCalls.filter(argumentList => argumentList[1] === 'create')).toEqual([]);
                expect(workspaceStateUpdate).toHaveBeenCalledWith(RECIPE_COCKPIT_DATA_ORG_STATE_KEY, NEW_SCRATCH_USERNAME);
                expect(runNotifications(vscode.window.showInformationMessage)).toEqual([[
                    RecipeYamlScalar.escapeForNotification(`Scratch org ${CHOSEN_ALIAS} · ${NEW_SCRATCH_USERNAME} is ready. Nothing was deployed to it. It is selected in the Treecipe tab.`),
                    RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL
                ]]);
                expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

            });

            it('keeps and selects an org the library created whose setup stopped, as a warning', async () => {

                libraryRunSpy.mockImplementation(async () => {
                    isNewOrgAuthorized = true;
                    return { kind: 'created', username: NEW_SCRATCH_USERNAME, incompleteMessage: 'ProblemDeployingSettings: settings deploy failed' };
                });
                (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_LIBRARY_CONFIRM_LABEL);
                await openRenderedCockpit();

                await receivedMessageHandler({ command: 'createScratchOrg' });

                expect(workspaceStateUpdate).toHaveBeenCalledWith(RECIPE_COCKPIT_DATA_ORG_STATE_KEY, NEW_SCRATCH_USERNAME);
                expect(runNotifications(vscode.window.showInformationMessage)).toEqual([]);
                expect((vscode.window.showWarningMessage as jest.Mock).mock.calls.at(-1)).toEqual([
                    RecipeYamlScalar.escapeForNotification(`Scratch org ${CHOSEN_ALIAS} · ${NEW_SCRATCH_USERNAME} was created, but setting it up stopped: ProblemDeployingSettings: settings deploy failed. It is kept. Nothing was deployed to it. It is selected in the Treecipe tab.`),
                    RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL
                ]);

            });

        });

        it('asks for the alias after the Dev Hub and before the modal, in an empty box with no default (#279)', async () => {

            const promptOrder: string[] = [];
            devHubPromptSpy.mockImplementation(async (orgListing: Promise<any>) => { promptOrder.push('devHub'); return (await orgListing).orgDetails[0]; });
            (vscode.window.showInputBox as jest.Mock).mockImplementation(async (inputBoxOptions: { prompt?: string }) => {
                const isDurationBox = inputBoxOptions.prompt === RECIPE_COCKPIT_SCRATCH_ORG_DURATION_PROMPT;
                promptOrder.push(isDurationBox ? 'duration' : 'alias');
                return isDurationBox ? '7' : CHOSEN_ALIAS;
            });
            (vscode.window.showWarningMessage as jest.Mock).mockImplementation(async () => { promptOrder.push('modal'); return undefined; });
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(promptOrder).toEqual(['devHub', 'alias', 'duration', 'modal']);
            const [inputBoxOptions] = (vscode.window.showInputBox as jest.Mock).mock.calls[0];
            expect(inputBoxOptions).toMatchObject({ prompt: RECIPE_COCKPIT_SCRATCH_ORG_ALIAS_PROMPT, placeHolder: RECIPE_COCKPIT_SCRATCH_ORG_ALIAS_PLACEHOLDER, ignoreFocusOut: true });
            expect(inputBoxOptions.value).toBeUndefined();
            expect(inputBoxOptions.placeHolder).not.toContain('treecipe');

        });

        it('asks for the lifetime after the alias, stating the 1 to 30 day range, with 7 filled in (#534)', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const [durationBoxOptions] = (vscode.window.showInputBox as jest.Mock).mock.calls[1];
            expect(RECIPE_COCKPIT_SCRATCH_ORG_DURATION_PROMPT).toContain('1 to 30 days (Salesforce\'s maximum is 30)');
            expect(durationBoxOptions).toMatchObject({ prompt: RECIPE_COCKPIT_SCRATCH_ORG_DURATION_PROMPT, value: '7', ignoreFocusOut: true });
            const { validateInput } = durationBoxOptions;
            ['1', '7', '30'].forEach(typed => expect(validateInput(typed)).toBeUndefined());
            ['0', '31', '-1', '7.5', 'abc', '', ' 7', '7 '].forEach(typed => expect(validateInput(typed)).toBe('Enter a whole number of days from 1 to 30.'));

        });

        it('names the chosen lifetime in the confirmation and creates with it (#534)', async () => {

            answerScratchOrgInputBoxes(CHOSEN_ALIAS, '30');
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const [, modalOptions] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
            expect(modalOptions.detail).toContain('Duration: 30 days');
            expect(modalOptions.detail).not.toContain('Duration: 7 days');
            const createArguments = cliCalls.find(argumentList => argumentList[1] === 'create');
            expect(createArguments).toEqual(expect.arrayContaining(['--duration-days', '30']));

        });

        it('names a one-day lifetime in the singular (#534)', async () => {

            answerScratchOrgInputBoxes(CHOSEN_ALIAS, '1');
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const [, modalOptions] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
            expect(modalOptions.detail).toContain('Duration: 1 day\n');
            expect(modalOptions.detail).not.toContain('Duration: 1 days');

        });

        it('runs nothing and says nothing when the lifetime box is dismissed (#534)', async () => {

            (vscode.window.showInputBox as jest.Mock).mockImplementation(async (inputBoxOptions: { prompt?: string }) => (
                inputBoxOptions.prompt === RECIPE_COCKPIT_SCRATCH_ORG_DURATION_PROMPT ? undefined : CHOSEN_ALIAS
            ));
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(vscode.window.showInputBox).toHaveBeenCalledTimes(2);
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(notificationWarningSpy).not.toHaveBeenCalled();
            expect(execFile).not.toHaveBeenCalled();
            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', ORG_OPERATIONS_FOLDER_NAME))).toBe(false);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('runs nothing and says nothing when the alias box is dismissed (#279)', async () => {

            answerScratchOrgInputBoxes(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(notificationWarningSpy).not.toHaveBeenCalled();
            expect(execFile).not.toHaveBeenCalled();
            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', ORG_OPERATIONS_FOLDER_NAME))).toBe(false);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('refuses an empty or unusable alias while it is typed, warns on one another org holds, and accepts the rest (#279)', async () => {

            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const { validateInput } = (vscode.window.showInputBox as jest.Mock).mock.calls[0][0];
            expect(validateInput('')).toBe('Enter an alias for the new scratch org.');
            expect(validateInput('   ')).toBe('Enter an alias for the new scratch org.');
            expect(validateInput('-qa')).toContain('An alias is letters, digits');
            expect(validateInput('qa accounts')).toContain('An alias is letters, digits');
            expect(validateInput('me@example.com')).toContain('"@"');
            expect(validateInput(CHOSEN_ALIAS)).toBeUndefined();
            expect(validateInput(' uat ')).toEqual({
                message: RecipeYamlScalar.escapeForNotification('"uat" is currently uat@example.com.uat. Creating will move it to the new org.'),
                severity: vscode.InputBoxValidationSeverity.Warning
            });

        });

        it('lets the reader move an alias another org holds, saying so in the modal, and creates with it (#279)', async () => {

            answerScratchOrgInputBoxes(' uat ');
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const [, modalOptions] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
            expect(modalOptions.detail).toContain('Alias: uat — currently uat@example.com.uat; the Salesforce CLI will move it to the new org');
            const createArguments = cliCalls.find(argumentList => argumentList[1] === 'create');
            expect(aliasOf(createArguments)).toBe('uat');

        });

        it('refuses an alias the box should not have let through, before the modal and any process (#279)', async () => {

            answerScratchOrgInputBoxes('--json');
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(notificationWarningSpy).toHaveBeenCalledWith(RecipeYamlScalar.escapeForNotification('No scratch org was created: An alias is letters, digits and . _ + -, starts with a letter or digit, and does not end with ".".'));
            expect(execFile).not.toHaveBeenCalled();
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('still asks for the alias, without a warning to give, when the authorizations cannot be read (#279)', async () => {

            jest.spyOn(SalesforceOrgService, 'listAliasHolders').mockRejectedValue(new Error('auth files unreadable'));
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const { validateInput } = (vscode.window.showInputBox as jest.Mock).mock.calls[0][0];
            expect(validateInput('uat')).toBeUndefined();
            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls[0][1].detail).toContain(`Alias: ${CHOSEN_ALIAS}`);

        });

        it('only creates (#358), refreshes the connected-org cache, then selects the new org by username, remembers it, and checks the tree insert\'s readiness', async () => {

            await openRenderedCockpit();
            await receivedMessageHandler({ command: 'loadDataOrgs' });
            await flushAsyncWork();

            expect(cliCallKinds()).toEqual(['connection check']);

            const progressMessages: string[] = [];
            (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: (progressReport: { message: string }) => progressMessages.push(progressReport.message) }, cancellationToken));
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_VIEW_OUTPUT_LABEL);

            await receivedMessageHandler({ command: 'createScratchOrg' });
            await flushAsyncWork();

            expect(cliCallKinds()).toEqual(['connection check', 'org create', 'connection check']);
            const createArguments = cliCalls[0];
            const alias = createArguments[createArguments.indexOf('--alias') + 1];
            expect(alias).toBe(CHOSEN_ALIAS);
            expect(createArguments).toEqual([
                'org', 'create', 'scratch',
                '--definition-file', path.join('config', 'project-scratch-def.json'),
                '--alias', alias,
                '--duration-days', '7',
                '--target-dev-hub', 'hub@example.com',
                '--json'
            ]);

            const lastList = postedNamed('dataOrgList').at(-1);
            const newOrgIndex = lastList.orgLabels.indexOf('new');
            expect(newOrgIndex).toBeGreaterThanOrEqual(0);
            expect(lastList.selectedOrgIndex).toBe(newOrgIndex);
            expect(postedNamed('dataOrgSelection').at(-1)).toMatchObject({ orgIndex: newOrgIndex, isSandbox: true });
            expect(workspaceStateUpdate).toHaveBeenCalledWith(RECIPE_COCKPIT_DATA_ORG_STATE_KEY, NEW_SCRATCH_USERNAME);
            expect(postedNamed('dataOrgSelection').at(-1).failureMessage).toBe('');
            expect(postedNamed('dataOrgCounts')).toEqual([]);
            expect(postedNamed('dataOrgReadiness').at(-1).createTargets.find((readiness: any) => readiness.treeKey === LEAD_TREE_KEY && readiness.objectApiName === 'Lead'))
                .toMatchObject({ disabledReason: '' });

            // THE PHASES ARE THE PROGRESS NOTIFICATION'S, AND HOW IT ENDED IS A NOTIFICATION WITH "View output" (#301)
            expect(progressMessages).toEqual(['Creating scratch org…', 'Listing the new scratch org…']);
            expect(postedNamed('scratchOrgState')).toEqual([{ command: 'scratchOrgState', isRunning: true }, { command: 'scratchOrgState', isRunning: false }]);
            expect(runNotifications(vscode.window.showInformationMessage)).toEqual([[
                RecipeYamlScalar.escapeForNotification(`Scratch org ${alias} · ${NEW_SCRATCH_USERNAME} is ready. Nothing was deployed to it. It is selected in the Treecipe tab.`),
                RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL,
                RECIPE_COCKPIT_SCRATCH_ORG_VIEW_OUTPUT_LABEL
            ]]);
            const operationsFolderPath = path.join(path.resolve(workspaceRoot), 'treecipe', ORG_OPERATIONS_FOLDER_NAME, NEW_SCRATCH_USERNAME);
            const operationFileNames = fs.readdirSync(operationsFolderPath);
            expect(operationFileNames).toEqual([expect.stringMatching(/-scratch-create\.json$/)]);
            expect(openFileSpy).toHaveBeenCalledWith(path.join(operationsFolderPath, operationFileNames[0]));
            expect(vscode.env.clipboard.writeText).not.toHaveBeenCalled();
            expect(postedPanelMessages.indexOf(lastScratchOrgState())).toBeGreaterThan(postedPanelMessages.indexOf(postedNamed('dataOrgReadiness').at(-1)));

        });

        it('copies the deploy for the new USERNAME to the clipboard, and runs nothing, when Copy deploy command is clicked (#358)', async () => {

            (vscode.env.clipboard.writeText as jest.Mock).mockReset();
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });
            await flushAsyncWork();

            expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith(`sf project deploy start --target-org ${NEW_SCRATCH_USERNAME}`);
            expect(cliCallKinds()).toEqual(['org create', 'connection check']);
            expect(openFileSpy).not.toHaveBeenCalled();

            // THE PANEL HAS NO MESSAGE THAT OPENS A RESULT FILE
            await receivedMessageHandler({ command: 'viewScratchOrgOutput', filePath: '/etc/passwd' });

            expect(openFileSpy).not.toHaveBeenCalled();

        });

        it('ends quietly when the clipboard refuses the deploy command', async () => {

            (vscode.env.clipboard.writeText as jest.Mock).mockReset();
            (vscode.env.clipboard.writeText as jest.Mock).mockRejectedValue(new Error('clipboard unavailable'));
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });
            await flushAsyncWork();

            expect(vscode.env.clipboard.writeText).toHaveBeenCalledTimes(1);
            expect(vscode.window.showErrorMessage).not.toHaveBeenCalled();
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('selects no other org in its place when the refreshed list does not include the new org, and says it is not listed yet', async () => {

            isNewOrgConnected = false;
            await openRenderedCockpit();
            await receivedMessageHandler({ command: 'loadDataOrgs' });
            await receivedMessageHandler({ command: 'selectDataOrg', orgIndex: 0 });
            await flushAsyncWork();
            const selectionsBefore = postedNamed('dataOrgSelection').length;

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(cliCallKinds().indexOf('org create')).toBeLessThan(cliCallKinds().lastIndexOf('connection check'));
            expect(postedNamed('dataOrgSelection')).toHaveLength(selectionsBefore);
            expect(postedNamed('dataOrgList').at(-1).selectedOrgIndex).toBeNull();
            const [notListedText, notListedAction] = runNotifications(vscode.window.showWarningMessage).at(-1);
            expect(notListedText).toContain('did not answer the connection check yet');
            expect(notListedText).toContain('so no org was selected in its place');
            expect(notListedAction).toBe(RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL);
            expect(workspaceStateUpdate).not.toHaveBeenCalledWith(RECIPE_COCKPIT_DATA_ORG_STATE_KEY, undefined);

        });

        it('asks which Dev Hub to use before the modal, listing the connected Dev Hubs for this workspace (#243)', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(devHubListingSpy).toHaveBeenCalledWith(path.resolve(workspaceRoot));
            expect(devHubPromptSpy).toHaveBeenCalledTimes(1);
            expect(devHubPromptSpy.mock.calls[0][1]).toBe(RECIPE_COCKPIT_SCRATCH_ORG_DEV_HUB_PLACEHOLDER);
            expect(devHubPromptSpy.mock.invocationCallOrder[0]).toBeLessThan((vscode.window.showWarningMessage as jest.Mock).mock.invocationCallOrder[0]);

        });

        it('asks even when only one Dev Hub is connected, and never answers it for the reader (#243)', async () => {

            devHubListingSpy.mockResolvedValue({ orgDetails: [DEFAULT_DEV_HUB], defaultUsername: DEFAULT_DEV_HUB.username, emptyListMessage: '' });
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(devHubPromptSpy).toHaveBeenCalledTimes(1);
            expect(await devHubPromptSpy.mock.calls[0][0]).toEqual({ orgDetails: [DEFAULT_DEV_HUB], defaultUsername: 'hub@example.com', emptyListMessage: '' });

        });

        it('ends the run quietly when the Dev Hub picker is dismissed: no modal, no create, no result file, the button back (#243)', async () => {

            devHubPromptSpy.mockResolvedValue(undefined);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
            expect(cliCallKinds()).not.toContain('org create');
            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', 'OrgOperations'))).toBe(false);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });
            expect(notificationWarningSpy).not.toHaveBeenCalled();

        });

        it('checks the project before asking for a Dev Hub, so an undeployable project opens no picker', async () => {

            fs.rmSync(path.join(workspaceRoot, 'config', 'project-scratch-def.json'));
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(devHubPromptSpy).not.toHaveBeenCalled();
            expect(execFile).not.toHaveBeenCalled();
            expect(notificationWarningSpy).toHaveBeenCalledWith(expect.stringContaining('No scratch org definition file found'));
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('names a Dev Hub that is not the default without a "set by" line, and creates through its USERNAME (#243)', async () => {

            devHubPromptSpy.mockImplementation(async (orgListing: Promise<any>) => (await orgListing).orgDetails[1]);
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const [modalMessage, modalOptions] = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0];
            expect(modalMessage).toBe('Create a scratch org through the Dev Hub otherHub (other-hub@example.com)? Nothing is deployed to it.');
            expect(modalOptions.detail).toContain('Dev Hub: otherHub (other-hub@example.com)\n');
            expect(modalOptions.detail).not.toContain('default');
            expect(modalOptions.detail).not.toContain('set by');
            const createArguments = cliCalls.find(argumentList => argumentList[1] === 'create') as string[];
            expect(createArguments[createArguments.indexOf('--target-dev-hub') + 1]).toBe('other-hub@example.com');

        });

        it.each([
            ['a missing config/project-scratch-def.json', () => fs.rmSync(path.join(workspaceRoot, 'config', 'project-scratch-def.json')), 'No scratch org definition file found'],
            ['a missing sfdx-project.json', () => fs.rmSync(path.join(workspaceRoot, 'sfdx-project.json')), 'No "sfdx-project.json" found'],
            ['an unparseable sfdx-project.json', () => fs.writeFileSync(path.join(workspaceRoot, 'sfdx-project.json'), '{'), 'Could not parse']
        ])('refuses %s before any process', async (_label, breakWorkspace, expectedMessage) => {

            breakWorkspace();
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(execFile).not.toHaveBeenCalled();
            expect(notificationWarningSpy).toHaveBeenCalledWith(expect.stringContaining(expectedMessage));

        });

        it('says the Salesforce CLI is required when sf is not installed, and leaves nothing behind', async () => {

            cliHandlers.create = () => ({ stdout: '', error: Object.assign(new Error('spawn sf ENOENT'), { code: 'ENOENT' }) });
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(cliCallKinds()).toEqual(['org create']);
            // NO "View output": THERE IS NO OUTPUT
            expect((vscode.window.showErrorMessage as jest.Mock).mock.calls[0]).toEqual([
                RecipeYamlScalar.escapeForNotification(`The scratch org ${aliasOf(cliCalls[0])} was not created: ${ScratchOrgService.buildCliRequiredMessage()}`)
            ]);
            expect(fs.existsSync(path.join(workspaceRoot, 'treecipe', ORG_OPERATIONS_FOLDER_NAME))).toBe(false);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('shows the CLI\'s message escaped when the create fails, and offers its saved output', async () => {

            cliHandlers.create = () => ({ stdout: SCRATCH_CREATE_LIMIT_REACHED, error: Object.assign(new Error('exit 1'), { code: 1 }) });
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(cliCallKinds()).toEqual(['org create']);
            const [errorText, errorAction] = (vscode.window.showErrorMessage as jest.Mock).mock.calls[0];
            expect(errorText).toContain('has reached its active scratch org limit');
            expect(errorText).not.toContain('[Click](command:');
            expect(errorAction).toBe(RECIPE_COCKPIT_SCRATCH_ORG_VIEW_OUTPUT_LABEL);
            expect(errorText).not.toContain('deploy');
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

            const alias = aliasOf(cliCalls[0]);
            expect(fs.readdirSync(path.join(workspaceRoot, 'treecipe', ORG_OPERATIONS_FOLDER_NAME, alias))).toEqual([expect.stringMatching(/-scratch-create\.json$/)]);

        });

        it('reports a create that answered malformed JSON as a failure', async () => {

            cliHandlers.create = () => ({ stdout: '{"status":0,"result":{"username":"--json"}}' });
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(cliCallKinds()).toEqual(['org create']);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });
            expect(postedNamed('dataOrgSelection')).toHaveLength(0);

        });

        it('kills the create when cancelled and says a scratch org may still have been created', async () => {

            cliHandlers.create = () => {
                cancellationToken.isCancellationRequested = true;
                cancellationListeners.forEach(cancellationListener => cancellationListener());
                return { stdout: '', error: Object.assign(new Error('killed'), { code: null, signal: 'SIGTERM' }) };
            };
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect((execFile as unknown as jest.Mock).mock.results[0].value.kill).toHaveBeenCalled();
            expect(cliCallKinds()).toEqual(['org create']);
            expect(runNotificationTexts()).toEqual([expect.stringContaining('A scratch org may still have been created: check with "sf org list".')]);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('tells a panel closed and reopened mid-run where the run is, and its router refuses what the run holds', async () => {

            cliHandlers.create = () => 'hold';
            await openRenderedCockpit();
            const firstRun = receivedMessageHandler({ command: 'createScratchOrg' });
            await flushAsyncWork();
            await flushAsyncWork();

            // CLOSED: onDidDispose RESETS THE PANEL STATE, AND THE NEXT OPEN BUILDS A NEW PANEL
            const disposeHandler = (vscode.window.createWebviewPanel as jest.Mock).mock.results.at(-1).value.onDidDispose.mock.calls[0][0];
            disposeHandler();
            postedPanelMessages.length = 0;
            await openRenderedCockpit();

            expect((RecipeCockpitService as any).recipeCockpitPanelState.scratchOrgStateMessage).toEqual({ command: 'scratchOrgState', isRunning: true });
            expect(RecipeCockpitService.routePanelMessage({ command: 'selectDataOrg', orgIndex: 0 }, (RecipeCockpitService as any).recipeCockpitPanelState)).toBeUndefined();

            await receivedMessageHandler({ command: 'ready' });
            expect(postedPanelMessages.filter(hostMessage => hostMessage.command === 'scratchOrgState').at(-1)).toMatchObject({ isRunning: true });

            isNewOrgAuthorized = true;
            heldCliCallbacks.forEach(releaseCliCallback => releaseCliCallback());
            await firstRun;

            // THE RUN'S CLOSING STATE REACHES THE PANEL OPEN NOW, NOT THE ONE IT STARTED IN
            expect(lastScratchOrgState()).toMatchObject({ isRunning: false });
            expect((RecipeCockpitService as any).recipeCockpitPanelState.scratchOrgStateMessage).toMatchObject({ isRunning: false });

        });

        it('answers a panel that missed the run with the run\'s state rather than leaving its button disabled', async () => {

            cliHandlers.create = () => 'hold';
            await openRenderedCockpit();
            const firstRun = receivedMessageHandler({ command: 'createScratchOrg' });
            await flushAsyncWork();
            await flushAsyncWork();
            (RecipeCockpitService as any).recipeCockpitPanelState.scratchOrgStateMessage = undefined;
            postedPanelMessages.length = 0;

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(postedPanelMessages).toEqual([{ command: 'scratchOrgState', isRunning: true }]);

            heldCliCallbacks.forEach(releaseCliCallback => releaseCliCallback());
            await firstRun;

        });

        it('notes the definition\'s admin in the modal on a line of its own, and no replacements, which only a deploy applies (#358)', async () => {

            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(undefined);
            fs.writeFileSync(path.join(workspaceRoot, 'config', 'project-scratch-def.json'), JSON.stringify({ edition: 'Developer', adminEmail: 'author@example.com\nDev Hub: fake' }));
            const sfdxProject = readJson(path.join(workspaceRoot, 'sfdx-project.json'));
            fs.writeFileSync(path.join(workspaceRoot, 'sfdx-project.json'), JSON.stringify({ ...sfdxProject, replacements: [{ filename: 'a', stringToReplace: 'b', replaceWithFile: '/etc/hosts' }] }));
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            const modalDetail: string = (vscode.window.showWarningMessage as jest.Mock).mock.calls[0][1].detail;
            expect(modalDetail).toContain('  Admin email: author@example.com Dev Hub: fake');
            expect(modalDetail.split('\n').filter(detailLine => detailLine.startsWith('Dev Hub:'))).toHaveLength(1);
            expect(modalDetail).not.toContain('replacements');
            // #457: WHAT THE REPOSITORY DECIDES IS IN THE SUMMARY, NEVER ONLY IN A FOLDED SECTION
            expect((RecipeCockpitService.confirmInPanel as unknown as jest.Mock).mock.calls[0][1].summary).toContain('  Admin email: author@example.com Dev Hub: fake');

        });

        it('keeps, lists and selects the org when a cancel lands as the create succeeds', async () => {

            cliHandlers.create = () => {
                cancellationToken.isCancellationRequested = true;
                return { stdout: SCRATCH_CREATE_SUCCESS };
            };
            await openRenderedCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(cliCallKinds()).toEqual(['org create', 'connection check']);
            expect(runNotificationTexts()).toEqual([expect.stringContaining('is ready. Nothing was deployed to it.')]);
            expect(postedNamed('dataOrgSelection').at(-1).orgLabel).toBe('new');

        });

        it('runs one setup at a time whatever the panel sends, and replays its phase to a reloaded document', async () => {

            cliHandlers.create = () => 'hold';
            await openRenderedCockpit();

            const firstRun = receivedMessageHandler({ command: 'createScratchOrg' });
            await flushAsyncWork();
            await flushAsyncWork();

            expect(cliCallKinds()).toEqual(['org create']);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: true });

            await receivedMessageHandler({ command: 'createScratchOrg' });
            await receivedMessageHandler({ command: 'ready' });

            expect(cliCallKinds()).toEqual(['org create']);
            expect(vscode.window.withProgress).toHaveBeenCalledTimes(1);
            // THE LAST MESSAGE OF THE REPLAY ITSELF: THE FEATURE FLAGS (#867) FOLLOW EVERY REPLAY
            expect(postedPanelMessages.filter(hostMessage => hostMessage.command !== 'featureFlags').at(-1)).toEqual({ command: 'scratchOrgState', isRunning: true });

            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            isNewOrgAuthorized = true;
            heldCliCallbacks.forEach(releaseCliCallback => releaseCliCallback());
            await firstRun;

            expect(cliCallKinds()).toEqual(['org create', 'connection check']);
            expect(lastScratchOrgState()).toMatchObject({ isRunning: false });

        });

    });

    describe('the host, at its edges', () => {

        let receivedMessageHandler: (panelMessage: any) => Promise<void>;
        let postedPanelMessages: any[];
        let temporaryRoot: string;
        let workspaceRoot: string;

        const lastRenderSequence = () => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData')?.renderSequence;
        const lastScratchOrgState = () => postedPanelMessages.filter(hostMessage => hostMessage.command === 'scratchOrgState').at(-1);

        const openCockpit = async (isRendered = true) => {
            await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, { get: jest.fn(), update: jest.fn().mockResolvedValue(undefined) });
            await receivedMessageHandler({ command: 'ready' });
            if ( isRendered ) {
                await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            }
        };

        beforeEach(() => {

            temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-scratch-edges-'));
            workspaceRoot = path.join(temporaryRoot, 'workspace');
            fs.cpSync(TREE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });
            postedPanelMessages = [];
            (RecipeCockpitTreecipeDataOrgs as any).isScratchOrgSetupInFlight = false;
            (RecipeCockpitTreecipeDataOrgs as any).scratchOrgRunStateMessage = undefined;
            (RecipeCockpitService as any).recipeCockpitPanel = undefined;
            (RecipeCockpitService as any).recipeCockpitMessageSubscription = undefined;
            (execFile as unknown as jest.Mock).mockReset();
            (vscode.window.showWarningMessage as jest.Mock).mockReset();
            (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue(RECIPE_COCKPIT_SCRATCH_ORG_CONFIRM_LABEL);
            (vscode.window.showErrorMessage as jest.Mock).mockReset();
            (vscode.window.showInformationMessage as jest.Mock).mockReset();
            (vscode.window.createWebviewPanel as jest.Mock).mockImplementation(() => ({
                reveal: jest.fn(),
                onDidDispose: jest.fn(),
                webview: {
                    html: '',
                    postMessage: jest.fn().mockImplementation((hostMessage: any) => { postedPanelMessages.push(hostMessage); return Promise.resolve(true); }),
                    onDidReceiveMessage: jest.fn().mockImplementation((messageHandler: any) => {
                        receivedMessageHandler = messageHandler;
                        return { dispose: jest.fn() };
                    })
                }
            }));
            jest.spyOn(VSCodeWorkspaceService, 'createStatusBarPhaseItem').mockImplementation(() => ({ text: '', dispose: jest.fn() }) as any);
            jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);

        });

        afterEach(() => {
            fs.rmSync(temporaryRoot, { recursive: true, force: true });
        });

        const PLAN = {
            workspaceRoot: '',
            definitionFilePath: '/def.json',
            definitionFileRelativePath: 'config/project-scratch-def.json',
            devHub: { targetOrgIdentifier: 'hub@example.com', username: 'hub@example.com', configSource: 'global' as const },
            alias: 'qa-accounts',
            durationDays: 7,
            definitionSummary: {}
        };

        it('answers a click before the model was drawn with a state that runs nothing, through the executor', async () => {

            await openCockpit(false);

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

        });

        it('runs nothing while the window already has a run in flight, even for a panel state that does not know it', async () => {

            await openCockpit();
            (RecipeCockpitTreecipeDataOrgs as any).isScratchOrgSetupInFlight = true;
            const resolvePlanSpy = jest.spyOn(ScratchOrgService, 'resolveScratchOrgPlan');

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(resolvePlanSpy).not.toHaveBeenCalled();

        });

        it('names the Dev Hub by username alone when it has no alias, and offers only Copy deploy command with no result file', async () => {

            jest.spyOn(ScratchOrgService, 'resolveScratchOrgPlan').mockResolvedValue({ ...PLAN, workspaceRoot });
            jest.spyOn(ScratchOrgService, 'runScratchOrgSetup').mockResolvedValue({ kind: 'created', username: 'test-one@example.com' });
            jest.spyOn(SalesforceOrgService, 'listDataOrgDetails').mockResolvedValue({ orgDetails: [], hiddenOrgs: [], hiddenOrgReasonCounts: { production: 0, expired: 0, deleted: 0, notConnected: 0 }, hiddenOrgCount: 0 });
            (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, { isCancellationRequested: false, onCancellationRequested: jest.fn() }));
            await openCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect((vscode.window.showWarningMessage as jest.Mock).mock.calls[0][0]).toBe('Create a scratch org through the Dev Hub hub@example.com? Nothing is deployed to it.');
            // NOT LISTED, SO A WARNING; AND NO RESULT FILE, SO NO "View output"
            const readyNotifications = ( vscode.window.showWarningMessage as jest.Mock ).mock.calls.filter(notificationCall => !notificationCall[1]?.inPanel);
            expect(readyNotifications).toEqual([[expect.stringMatching(/^Scratch org qa-accounts · test-one@example\.com is ready\. Nothing was deployed to it\. /), RECIPE_COCKPIT_SCRATCH_ORG_COPY_DEPLOY_LABEL]]);
            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });

        });

        it('ends the run and reports an unexpected failure like any other error, leaving the panel usable', async () => {

            jest.spyOn(ScratchOrgService, 'resolveScratchOrgPlan').mockResolvedValue({ ...PLAN, workspaceRoot });
            (vscode.window.withProgress as jest.Mock).mockRejectedValue(new Error('progress broke'));
            const handleCapturedErrorSpy = jest.spyOn(ErrorHandlingService, 'handleCapturedError').mockImplementation(() => undefined as any);
            await openCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(lastScratchOrgState()).toEqual({ command: 'scratchOrgState', isRunning: false });
            expect(handleCapturedErrorSpy).toHaveBeenCalled();
            expect((RecipeCockpitTreecipeDataOrgs as any).isScratchOrgSetupInFlight).toBe(false);

        });

        it('opens no result file that has gone since the run wrote it, when its notification\'s View output is clicked', async () => {

            const openFileSpy = jest.spyOn(VSCodeWorkspaceService, 'openFileInEditor').mockResolvedValue(undefined);
            const goneFilePath = path.join(workspaceRoot, 'treecipe', ORG_OPERATIONS_FOLDER_NAME, 'gone', 'x-scratch-create.json');
            jest.spyOn(ScratchOrgService, 'resolveScratchOrgPlan').mockResolvedValue({ ...PLAN, workspaceRoot });
            jest.spyOn(ScratchOrgService, 'runScratchOrgSetup').mockResolvedValue({ kind: 'created', username: 'test-one@example.com', outputFilePath: goneFilePath });
            jest.spyOn(SalesforceOrgService, 'listDataOrgDetails').mockResolvedValue({ orgDetails: [], hiddenOrgs: [], hiddenOrgReasonCounts: { production: 0, expired: 0, deleted: 0, notConnected: 0 }, hiddenOrgCount: 0 });
            (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, { isCancellationRequested: false, onCancellationRequested: jest.fn() }));
            (vscode.window.showWarningMessage as jest.Mock).mockImplementation(async (_message: string, options?: { inPanel?: boolean }) => options?.inPanel
                ? RECIPE_COCKPIT_SCRATCH_ORG_CONFIRM_LABEL
                : RECIPE_COCKPIT_SCRATCH_ORG_VIEW_OUTPUT_LABEL);
            await openCockpit();

            await receivedMessageHandler({ command: 'createScratchOrg' });
            await new Promise(resolve => setImmediate(resolve));

            expect(openFileSpy).not.toHaveBeenCalled();
            expect(VSCodeWorkspaceService.showWarningMessage).toHaveBeenCalledWith('The scratch org result file no longer exists in this workspace.');

        });

        it('only remembers the new org, and asks the CLI whether it is listed, when the panel closed mid-run', async () => {

            const workspaceStateUpdate = jest.fn().mockResolvedValue(undefined);
            jest.spyOn(ScratchOrgService, 'resolveScratchOrgPlan').mockResolvedValue({ ...PLAN, workspaceRoot });
            jest.spyOn(ScratchOrgService, 'runScratchOrgSetup').mockImplementation(async () => {
                (RecipeCockpitService as any).recipeCockpitPanel = undefined;
                return { kind: 'created', username: 'test-closed@example.com' };
            });
            const listSpy = jest.spyOn(SalesforceOrgService, 'listDataOrgDetails').mockResolvedValue({
                orgDetails: [{ targetOrgIdentifier: 'closed', username: 'test-closed@example.com', alias: 'closed' }],
                hiddenOrgs: [], hiddenOrgReasonCounts: { production: 0, expired: 0, deleted: 0, notConnected: 0 }, hiddenOrgCount: 0
            });
            (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, { isCancellationRequested: false, onCancellationRequested: jest.fn() }));
            await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, { get: jest.fn(), update: workspaceStateUpdate });
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            const postedBefore = postedPanelMessages.length;

            await receivedMessageHandler({ command: 'createScratchOrg' });

            expect(listSpy).toHaveBeenCalledTimes(1);
            expect(workspaceStateUpdate).toHaveBeenCalledWith(RECIPE_COCKPIT_DATA_ORG_STATE_KEY, 'test-closed@example.com');
            expect(postedPanelMessages.slice(postedBefore).filter(hostMessage => hostMessage.command !== 'scratchOrgState' || hostMessage.isRunning)).toEqual([
                expect.objectContaining({ command: 'scratchOrgState', isRunning: true })
            ]);

        });

    });

    describe('validateScratchOrgAliasInput (#279)', () => {

        it('escapes the holder it names, since an input box renders [label](command:...) as a link', () => {

            const validationMessage = RecipeCockpitTreecipeDataOrgs.validateScratchOrgAliasInput('qa', new Map([['qa', '[click](command:workbench.action.terminal.new)']])) as vscode.InputBoxValidationMessage;

            expect(validationMessage.message).toBe(RecipeYamlScalar.escapeForNotification('"qa" is currently [click](command:workbench.action.terminal.new). Creating will move it to the new org.'));
            expect(validationMessage.message).not.toContain('](command:');

        });

        it('reads a missing value as an empty alias', () => {

            expect(RecipeCockpitTreecipeDataOrgs.validateScratchOrgAliasInput(undefined as unknown as string, new Map())).toBe('Enter an alias for the new scratch org.');

        });

        it('does not read an alias named __proto__ off a prototype', () => {

            expect(RecipeCockpitTreecipeDataOrgs.validateScratchOrgAliasInput('constructor', new Map())).toBeUndefined();
            expect(RecipeCockpitTreecipeDataOrgs.validateScratchOrgAliasInput('toString', new Map([['constructor', 'x@example.com']]))).toBeUndefined();

        });

    });

    describe('the panel script', () => {

        const loadTreeRecipe = () => {
            const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
            return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, 'recipe-2026-09-20T10-00-00').recipeViewModel;
        };

        const renderPanel = () => {
            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(), renderSequence: 1 });
            return panel;
        };

        const firstOf = (panel: ReturnType<typeof runPanelScript>, className: string) => panel.findAll(panel.cockpitBodyElement, className)[0];

        const selectOrgWithLeadReady = (panel: ReturnType<typeof runPanelScript>) => {
            panel.postToPanel({ command: 'dataOrgList', orgLabels: ['qa'], selectedOrgIndex: 0, noOrgsMessage: '', hiddenOrgCount: 0, hiddenOrgNote: '', forgottenOrgNotice: '', renderSequence: 1 });
            panel.postToPanel({ command: 'dataOrgSelection', orgIndex: 0, orgLabel: 'qa', orgTypeLabel: 'Sandbox', isSandbox: true, requestSequence: 5, renderSequence: 1 });
            panel.postToPanel({ command: 'dataOrgReadiness', objects: [{ objectApiName: 'Lead', disabledReason: '', requiredLookups: [] }], createTargets: [], requestSequence: 5, renderSequence: 1 });
        };

        const leadInsertButton = (panel: ReturnType<typeof runPanelScript>) => {
            const leadCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeName').some((nameElement: any) => nameElement.textContent.includes('Lead')))
                ?? panel.treeCards().at(-1);
            return panel.findAll(leadCard, 'treeInsert')[0];
        };

        it('draws "+ New scratch org" beside the org dropdown in the Target Org Manager section (#348, #355), never in a card, and posts a message that carries nothing', () => {

            const panel = renderPanel();

            expect(panel.findAll(panel.cockpitBodyElement, 'toolbar')).toEqual([]);

            panel.expandAllTrees();
            expect(panel.findAll(panel.cockpitBodyElement, 'dataOrgControls')).toHaveLength(1);
            const pickerElement = firstOf(panel, 'dataOrgControls');
            expect(pickerElement.parentNode.classList.contains('dataOrgView')).toBe(true);
            expect(pickerElement.parentNode.parentNode.attributes.id).toBe('cockpitOrgSectionBody');
            const newScratchElement = firstOf(panel, 'dataOrgNewScratch');

            expect(newScratchElement.textContent).toBe(RECIPE_COCKPIT_NEW_SCRATCH_ORG_LABEL);
            // #384: ➕ IS DRAWN BEFORE THE LABEL BY THE STYLESHEET, AND IT STAYS A PRIMARY BUTTON IN THE PINNED ROW
            expect(newScratchElement.className).toBe('sdtButton sdtButton-primary dataOrgNewScratch');
            expect(newScratchElement.parentNode).toBe(pickerElement);
            expect(pickerElement.children.indexOf(newScratchElement)).toBeGreaterThan(pickerElement.children.indexOf(firstOf(panel, 'dataOrgSelect')));

            panel.postToPanel({ command: 'rendered' });
            newScratchElement.dispatch('click');

            expect(panel.postedHostMessages.filter(hostMessage => hostMessage.command === 'createScratchOrg')).toEqual([{ command: 'createScratchOrg' }]);
            expect(newScratchElement.disabled).toBe(true);
            expect(isOrgPickerDisabled(firstOf(panel, 'dataOrgSelect'))).toBe(true);

            newScratchElement.dispatch('click');
            expect(panel.postedHostMessages.filter(hostMessage => hostMessage.command === 'createScratchOrg')).toHaveLength(1);

        });

        it('draws no button where there is no tree to count', () => {

            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: { runs: [], selectedRunFolderName: '', objects: [], trees: [], notices: [], emptyStateMessage: 'No runs.' }, renderSequence: 1 });

            expect(firstOf(panel, 'dataOrgNewScratch')).toBeUndefined();

        });

        it('disables the button, the dropdown, ⟳ and every tree insert while a run is in flight, and gives them back when it ends', () => {

            const panel = renderPanel();
            panel.expandAllTrees();
            selectOrgWithLeadReady(panel);

            expect(leadInsertButton(panel).disabled).toBe(false);

            panel.postToPanel({ command: 'scratchOrgState', isRunning: true });

            // #375: A RUN DISABLES THE INSERT, WHICH NEVER FALLS BACK TO GENERATING ONLY
            expect([leadInsertButton(panel).disabled, leadInsertButton(panel).textContent]).toEqual([true, 'Generate fake data and insert']);
            expect(firstOf(panel, 'dataOrgNewScratch').disabled).toBe(true);
            expect(isOrgPickerDisabled(firstOf(panel, 'dataOrgSelect'))).toBe(true);
            expect(firstOf(panel, 'dataOrgRefresh').disabled).toBe(true);

            // A LISTING THE RUN POSTS ON ITS WAY OUT DOES NOT RE-ENABLE WHAT THE RUN HOLDS
            panel.postToPanel({ command: 'dataOrgList', orgLabels: ['qa', 'new'], selectedOrgIndex: 1, noOrgsMessage: '', hiddenOrgCount: 0, hiddenOrgNote: '', forgottenOrgNotice: '', renderSequence: 1 });
            expect(isOrgPickerDisabled(firstOf(panel, 'dataOrgSelect'))).toBe(true);
            expect(firstOf(panel, 'dataOrgRefresh').disabled).toBe(true);

            panel.postToPanel({ command: 'scratchOrgState', isRunning: false });

            expect(firstOf(panel, 'dataOrgNewScratch').disabled).toBe(false);
            expect(isOrgPickerDisabled(firstOf(panel, 'dataOrgSelect'))).toBe(false);
            expect(firstOf(panel, 'dataOrgRefresh').disabled).toBe(false);

        });

        // #301: HOW A RUN WENT IS ITS NOTIFICATION'S, SO THE ORG PICKER GROWS NO LINE WHILE IT RUNS OR WHEN IT ENDS
        it('draws no status line and no View output, adding no node to the panel, while a run goes and when it ends', () => {

            const panel = renderPanel();
            panel.expandAllTrees();
            selectOrgWithLeadReady(panel);
            const pickerElement = panel.cockpitBodyElement;
            const descendantsOf = (element: any): any[] => [element, ...element.children.flatMap(descendantsOf)];
            const nodesBefore = descendantsOf(pickerElement);

            panel.postToPanel({ command: 'scratchOrgState', isRunning: true, statusText: 'Creating scratch org…', isFailure: false, hasOutput: false });
            expect(descendantsOf(pickerElement)).toEqual(nodesBefore);
            panel.postToPanel({ command: 'scratchOrgState', isRunning: false, statusText: 'Deploy failed', isFailure: true, hasOutput: true });
            expect(descendantsOf(pickerElement)).toEqual(nodesBefore);

            expect(panel.findAll(panel.cockpitBodyElement, 'scratchOrgStatus')).toEqual([]);
            expect(panel.findAll(panel.cockpitBodyElement, 'scratchOrgViewOutput')).toEqual([]);
            expect(JSON.stringify(descendantsOf(panel.cockpitBodyElement).map((element: any) => element.ownTextContent))).not.toContain('Deploy failed');

        });

        it('holds the button while a tree insert runs, and posts no org listing while a run is in flight', () => {

            const panel = renderPanel();
            panel.postToPanel({ command: 'rendered' });
            panel.postToPanel({ command: 'scratchOrgState', isRunning: true });
            panel.expandAllTrees();
            firstOf(panel, 'dataOrgLoad').dispatch('click');
            panel.treeCards().forEach((treeCard: any) => panel.openTab(treeCard, 'Treecipe'));

            expect(panel.postedHostMessages.filter(hostMessage => hostMessage.command === 'loadDataOrgs')).toHaveLength(0);

            panel.postToPanel({ command: 'scratchOrgState', isRunning: false });
            panel.postToPanel({ command: 'insertState', isRunning: true, treeKey: LEAD_TREE_KEY });

            panel.findAll(panel.cockpitBodyElement, 'dataOrgNewScratch').forEach((newScratchElement: any) => expect(newScratchElement.disabled).toBe(true));

            panel.postToPanel({ command: 'insertState', isRunning: false, treeKey: LEAD_TREE_KEY });
            panel.findAll(panel.cockpitBodyElement, 'dataOrgNewScratch').forEach((newScratchElement: any) => expect(newScratchElement.disabled).toBe(false));

        });

        it('draws a run replayed before the model is rendered again once the picker exists', () => {

            const panel = runPanelScript();
            panel.postToPanel({ command: 'scratchOrgState', isRunning: true });
            panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(), renderSequence: 1 });
            panel.expandAllTrees();

            expect(firstOf(panel, 'dataOrgNewScratch').disabled).toBe(true);

        });

        it('builds the shell from the nonce alone, so every new line reaches the panel through postMessage', () => {

            expect(RecipeCockpitShell.buildWebviewShellHtml.length).toBe(1);
            expect(RecipeCockpitShell.buildWebviewShellHtml('n')).not.toContain('Creating scratch org…');
            expect(ScratchOrgService.buildCliRequiredMessage()).toContain('Salesforce CLI');

        });

    });

});
