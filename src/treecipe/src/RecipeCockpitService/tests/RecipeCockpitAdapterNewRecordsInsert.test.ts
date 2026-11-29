import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    workspace: {
        workspaceFolders: undefined,
        getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }),
        fs: { readDirectory: jest.fn(), readFile: jest.fn() }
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
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }), parse: (uriValue: string) => ({ toString: () => uriValue }) }
}), { virtual: true });

jest.mock('@salesforce/core', () => ({
    AuthInfo: { listAllAuthorizations: jest.fn() },
    StateAggregator: { clearInstance: jest.fn() },
    Org: { create: jest.fn() },
    SfError: class SfError extends Error {}
}));

jest.mock('child_process', () => ({ ...jest.requireActual('child_process'), execFile: jest.fn(), exec: jest.fn() }));

import { RecipeCockpitService } from '../RecipeCockpitService';
import { IRecipeCockpitPanelState } from '../RecipeCockpitViewModel';
import {
    RECIPE_COCKPIT_UPDATER_UPDATE_CONFIRM_LABEL,
    RecipeCockpitAdapterRecords
} from '../RecipeCockpitAdapterRecords';
import { RecipeCockpitAdapterState } from '../RecipeCockpitAdapterState';
import { RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL } from '../RecipeCockpitAdapterNewRecords';
import {
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_BUSY_REFUSAL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESULTS_FAILED_REFUSAL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDO_LINES,
    RecipeCockpitAdapterNewRecordsInsert
} from '../RecipeCockpitAdapterNewRecordsInsert';
import { RecipeCockpitNewRecordInsert } from '../RecipeCockpitNewRecordInsert';
import {
    RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE,
    RecipeCockpitRunArtifacts
} from '../../RunArtifacts/RecipeCockpitRunArtifacts';
import { RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL } from '../RecipeCockpitAdapterConstants';
import { answerInPanelConfirmationsThroughWarningMock } from './RecipeCockpitConfirmationAnswers';
import { CollectionsApiService } from '../../CollectionsApiService/CollectionsApiService';
import { SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';
import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { IFakerRecipeProcessor } from '../../FakerRecipeProcessor/IFakerRecipeProcessor';

// A RECORD Id OF THE SALESFORCE SHAPE, SINCE THE LOAD NARROWS A CHILD ONLY BY Ids THAT ARE (#444)
const fakeRecordId = (objectApiName: string, recordIndex: number) =>
    `${({ Account: '001', Contact: '003', OtherChildObject__c: 'a01' } as Record<string, string>)[objectApiName] ?? 'a99'}${String(recordIndex).padStart(15, '0')}`;

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const SANDBOX_ORG = { targetOrgIdentifier: 'qa', username: 'qa@example.com.qa', alias: 'qa' };
const RUN_USER_ID = '005000000000000001';
// THE Id THE FAKED ORG GIVES THE n-TH RECORD OF A RUN'S n-TH INSERT REQUEST
const insertedId = (callNumber: number, recordIndex: number) => `003${String(callNumber).padStart(5, '0')}${String(recordIndex).padStart(10, '0')}`;

answerInPanelConfirmationsThroughWarningMock();

// AN ORG SELECTED HERE HAS NO LOCAL AUTHORIZATION READ FOR ITS LABEL (#458, #499); RecipeCockpitDataByOrg.test.ts COVERS THE LABEL
beforeEach(() => {
    jest.spyOn(SalesforceOrgService, 'readScratchOrgDetail').mockResolvedValue(undefined);
});

describe('RecipeCockpitService, the Treecipe Adapter\'s Insert records of the new records it generated (#725)', () => {

    describe('the host, against a faked org, records and processor', () => {

        let temporaryRoot: string;
        let workspaceRoot: string;
        let receivedMessageHandler: (panelMessage: any) => Promise<void>;
        let postedPanelMessages: any[];
        let workspaceState: { get: jest.Mock; update: jest.Mock };
        let recordCountByObject: Record<string, number>;
        let updateCalls: Array<{ objectApiName: string; records: any[]; options: any }>;
        let updateAnswer: (objectApiName: string, records: any[], callNumber: number) => unknown;
        let organizationAnswers: Array<{ IsSandbox: boolean; OrganizationType: string }>;
        let describeAnswers: Record<string, unknown>;
        let allOrNoneAnswer: boolean | undefined;
        let confirmationAnswers: Record<string, string | undefined>;
        let cancelAfterRequests: number | undefined;
        let insertCalls: Array<{ objectApiName: string; records: any[]; options: any }>;
        let insertAnswer: (records: any[], callNumber: number) => unknown;
        let deleteCalls: Array<{ objectApiName: string; recordIds: string[] }>;
        let deleteAnswer: (recordIds: string[]) => unknown;
        let queries: string[];
        let uncertainSearchAnswer: unknown;
        let beforeInsertRequest: (callNumber: number) => void;

        const lastRenderSequence = () => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData')?.renderSequence;
        const postedNamed = (command: string) => postedPanelMessages.filter(hostMessage => hostMessage.command === command);
        const flushAsyncWork = () => new Promise(resolve => setImmediate(resolve));
        const panelState = (): IRecipeCockpitPanelState => (RecipeCockpitService as any).recipeCockpitPanelState;
        const warnings = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.filter(([, options]) => !options?.inPanel).map(([warningText]) => warningText);
        const confirmations = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.filter(([, options]) => options?.inPanel);

        const send = async (panelMessage: Record<string, unknown>) => {
            await receivedMessageHandler(panelMessage);
            await flushAsyncWork();
        };

        const selectOrg = (orgDetail: typeof SANDBOX_ORG, isSandbox = true) => {
            panelState().dataOrgDetails = [orgDetail];
            panelState().dataOrgSelection = { orgIndex: 0, orgDetail: orgDetail, requestSequence: 1, orgTypeDetail: { isSandbox: isSandbox, organizationType: isSandbox ? 'Developer Edition' : 'Enterprise Edition' } };
        };

        beforeEach(() => {

            temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-adapter-insert-new-records-'));
            workspaceRoot = path.join(temporaryRoot, 'workspace');
            fs.cpSync(TREE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });

            (RecipeCockpitAdapterState as any).isUpdaterLoadInFlight = false;
            (RecipeCockpitAdapterState as any).updaterLoadRunStateMessage = undefined;
            RecipeCockpitAdapterState.clearHeldUpdaterRecords();
            SalesforceOrgService.clearDescribeCache();

            postedPanelMessages = [];
            recordCountByObject = { Account: 3, Contact: 2, OtherChildObject__c: 0 };
            updateCalls = [];
            insertCalls = [];
            // EVERY RECORD SAVED, EACH WITH AN Id OF ITS OWN ACROSS THE RUN
            insertAnswer = (records, callNumber) => records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
            deleteCalls = [];
            deleteAnswer = recordIds => recordIds.map(recordId => ({ id: recordId, success: true, errors: [] }));
            queries = [];
            uncertainSearchAnswer = { totalSize: 0, done: true, records: [] };
            beforeInsertRequest = () => undefined;
            updateAnswer = (_objectApiName, records) => records.map(record => ({ id: record.Id, success: true, errors: [] }));
            organizationAnswers = [];
            allOrNoneAnswer = false;
            cancelAfterRequests = undefined;
            confirmationAnswers = {
                'Update ': RECIPE_COCKPIT_UPDATER_UPDATE_CONFIRM_LABEL
            };
            describeAnswers = {
                Account: { name: 'Account', updateable: true, fields: [{ name: 'Legacy_Code__c', type: 'string', updateable: true }, { name: 'Rating__c', type: 'picklist', updateable: true }] },
                Contact: {
                    name: 'Contact',
                    updateable: true,
                    createable: true,
                    fields: [
                        { name: 'AccountId', type: 'reference', referenceTo: ['Account'], nillable: true, createable: true, updateable: true },
                        { name: 'LastName', type: 'string', nillable: false, createable: true, updateable: true }
                    ]
                }
            };

            const storedWorkspaceState = new Map<string, unknown>();
            workspaceState = {
                get: jest.fn().mockImplementation((stateKey: string) => storedWorkspaceState.get(stateKey)),
                update: jest.fn().mockImplementation(async (stateKey: string, stateValue: unknown) => { storedWorkspaceState.set(stateKey, JSON.parse(JSON.stringify(stateValue))); })
            };

            (vscode.window.withProgress as jest.Mock).mockReset();
            (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask(
                { report: jest.fn() },
                { get isCancellationRequested() { return cancelAfterRequests !== undefined && insertCalls.length >= cancelAfterRequests; } }
            ));
            (vscode.window.showWarningMessage as jest.Mock).mockReset();
            (vscode.window.showWarningMessage as jest.Mock).mockImplementation((message: string, options?: { inPanel?: boolean }) => {
                if ( !options?.inPanel ) { return Promise.resolve(undefined); }
                const answerKey = Object.keys(confirmationAnswers).find(titlePrefix => message.startsWith(titlePrefix));
                return Promise.resolve(answerKey ? confirmationAnswers[answerKey] : undefined);
            });
            (vscode.window.showInformationMessage as jest.Mock).mockReset();
            (vscode.window.showErrorMessage as jest.Mock).mockReset();

            (vscode.window.createWebviewPanel as jest.Mock).mockImplementation(() => ({
                reveal: jest.fn(),
                visible: true,
                onDidDispose: jest.fn(),
                onDidChangeViewState: jest.fn(),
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
            jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation((warningText: string) => { vscode.window.showWarningMessage(warningText); });
            jest.spyOn(VSCodeWorkspaceService, 'showInformationMessage').mockImplementation((informationText: string) => { vscode.window.showInformationMessage(informationText); });
            jest.spyOn(CollectionsApiService, 'promptForAllOrNoneInsertDecision').mockImplementation(async () => allOrNoneAnswer);
            jest.spyOn(SalesforceOrgService, 'getConnection').mockImplementation(async () => ({
                query: async (soql: string) => {
                    queries.push(soql);
                    if ( /FROM User /.test(soql) ) {
                        return { totalSize: 1, done: true, records: [{ Id: RUN_USER_ID }] };
                    }
                    if ( /CreatedById/.test(soql) ) {
                        if ( uncertainSearchAnswer instanceof Error ) { throw uncertainSearchAnswer; }
                        return uncertainSearchAnswer;
                    }
                    if ( /FROM Organization/.test(soql) ) {
                        const organizationAnswer = organizationAnswers.shift() ?? { IsSandbox: true, OrganizationType: 'Developer Edition' };
                        return { totalSize: 1, done: true, records: [organizationAnswer] };
                    }
                    const objectApiName = /FROM (\w+)/.exec(soql)![1];
                    const records = Array.from({ length: recordCountByObject[objectApiName] ?? 0 }, (_value, recordIndex) => ({
                        attributes: { type: objectApiName },
                        Id: fakeRecordId(objectApiName, recordIndex),
                        Legacy_Code__c: `OLD-${recordIndex}`,
                        Rating__c: 'Warm',
                        LastName: `Old ${recordIndex}`
                    }));
                    return { totalSize: records.length, done: true, records: records };
                },
                queryMore: async () => { throw new Error('no more pages'); },
                describe: async (objectApiName: string) => {
                    if ( !Object.prototype.hasOwnProperty.call(describeAnswers, objectApiName) ) {
                        throw Object.assign(new Error('The requested resource does not exist'), { errorCode: 'NOT_FOUND' });
                    }
                    return describeAnswers[objectApiName];
                },
                sobject: (objectApiName: string) => ({
                    update: async (records: any[], options: any) => {
                        updateCalls.push({ objectApiName: objectApiName, records: records, options: options });
                        return updateAnswer(objectApiName, records, updateCalls.length);
                    },
                    insert: async (records: any[], options: any) => {
                        beforeInsertRequest(insertCalls.length + 1);
                        insertCalls.push({ objectApiName: objectApiName, records: records, options: options });
                        const answer = insertAnswer(records, insertCalls.length);
                        if ( answer instanceof Error ) { throw answer; }
                        return answer;
                    },
                    delete: async (recordIds: string[]) => {
                        deleteCalls.push({ objectApiName: objectApiName, recordIds: recordIds });
                        const answer = deleteAnswer(recordIds);
                        if ( answer instanceof Error ) { throw answer; }
                        return answer;
                    }
                })
            }) as any);

            const standInProcessor: IFakerRecipeProcessor = {
                generateFakeDataBySelectedRecipeFile: async (recipePath: string) => fs.readFileSync(recipePath, 'utf8'),
                transformFakerJsonDataToCollectionApiFormattedFilesBySObject: (recipeText: string) => {
                    const [recipe] = yaml.load(recipeText) as any[];
                    return new Map([[recipe.object, {
                        allOrNone: true,
                        records: Array.from({ length: recipe.count }, (_value, recordIndex) => ({
                            attributes: { type: recipe.object },
                            ...Object.fromEntries(Object.keys(recipe.fields).map(fieldApiName => [fieldApiName, `${fieldApiName}-new-${recordIndex}`]))
                        }))
                    }]]);
                }
            } as unknown as IFakerRecipeProcessor;
            jest.spyOn(RecipeCockpitAdapterRecords, 'createUpdaterRecipeProcessor').mockReturnValue(standInProcessor);

            (RecipeCockpitService as any).recipeCockpitPanel = undefined;
            (RecipeCockpitService as any).recipeCockpitMessageSubscription = undefined;

        });

        afterEach(() => {
            fs.rmSync(temporaryRoot, { recursive: true, force: true });
        });

        const openCockpitAndLoad = async () => {
            await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, workspaceState);
            await receivedMessageHandler({ command: 'ready' });
            await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
            selectOrg(SANDBOX_ORG);
            await send({
                command: 'loadUpdaterRecords',
                parentObjectApiName: 'Account',
                treeKey: ACCOUNT_TREE_KEY,
                renderSequence: lastRenderSequence(),
                objects: [{ objectApiName: 'Account', whereClause: '' }, { objectApiName: 'Contact', whereClause: '' }, { objectApiName: 'OtherChildObject__c', whereClause: '' }]
            });
        };

        const generateMessage = (objectApiName: string, countPerParent: unknown, fields: unknown, overrides: Record<string, unknown> = {}) => ({
            command: 'generateUpdaterNewRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: objectApiName, countPerParent: countPerParent, fields: fields, ...overrides
        });
        const generate = (objectApiName: string, countPerParent: unknown, fields: unknown, overrides: Record<string, unknown> = {}) => send(generateMessage(objectApiName, countPerParent, fields, overrides));
        const heldNewRecords = (objectApiName: string) => RecipeCockpitAdapterState.heldUpdaterNewRecords?.byObjectApiName.get(objectApiName);
        const lastNewRecords = () => postedNamed('updaterNewRecords').at(-1);
        const informations = () => (vscode.window.showInformationMessage as jest.Mock).mock.calls.map(([informationText]) => informationText);

        beforeEach(() => {
            confirmationAnswers = { 'Generate ': RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL, 'Insert ': RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL };
        });


        beforeEach(() => {
            (vscode.window.showInformationMessage as jest.Mock).mockResolvedValue(undefined);
            (vscode.window.showErrorMessage as jest.Mock).mockResolvedValue(undefined);
        });

        const insertMessage = (objectApiName: string, overrides: Record<string, unknown> = {}) => ({
            command: 'insertUpdaterNewRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: objectApiName, ...overrides
        });
        const insert = (objectApiName: string, overrides: Record<string, unknown> = {}) => send(insertMessage(objectApiName, overrides));
        const errors = () => (vscode.window.showErrorMessage as jest.Mock).mock.calls.map(([errorText]) => errorText);
        const notificationButtons = (notificationMock: unknown) => (notificationMock as jest.Mock).mock.calls.at(-1)!.slice(1);
        const insertConfirmations = () => confirmations().filter(([confirmationTitle]) => String(confirmationTitle).startsWith('Insert '));
        const accountIds = () => [0, 1, 2].map(recordIndex => fakeRecordId('Account', recordIndex));

        const findResultsFilePaths = (folderPath: string = workspaceRoot): string[] => fs.readdirSync(folderPath, { withFileTypes: true }).flatMap(entry =>
            entry.isDirectory() ? findResultsFilePaths(path.join(folderPath, entry.name)) : entry.name.endsWith('-insert-results.json') ? [path.join(folderPath, entry.name)] : []);
        const readResults = () => {
            const resultsFilePaths = findResultsFilePaths();
            expect(resultsFilePaths).toHaveLength(1);
            return JSON.parse(fs.readFileSync(resultsFilePaths[0], 'utf8'));
        };

        // THE RECORDS PREVIEWED: countPerParent CONTACTS UNDER EACH OF THE 3 LOADED ACCOUNTS
        const openLoadAndGenerate = async (countPerParent = 2) => {
            await openCockpitAndLoad();
            await generate('Contact', countPerParent, [{ fieldApiName: 'LastName' }]);
            (vscode.window.showInformationMessage as jest.Mock).mockClear();
        };

        describe('a run that lands', () => {

            it('inserts the records held, each under a loaded parent, into the org they were loaded from, and writes their Ids to the results file', async () => {

                await openLoadAndGenerate();
                const previewedRecords = heldNewRecords('Contact')!.records.map(record => ({ ...record }));
                await insert('Contact');

                expect(insertCalls).toHaveLength(1);
                expect(insertCalls[0].objectApiName).toBe('Contact');
                expect(insertCalls[0].options).toEqual({ allowRecursive: false, allOrNone: false });
                expect(insertCalls[0].records).toEqual(previewedRecords.map(record => ({ attributes: { type: 'Contact' }, AccountId: record.AccountId, LastName: record.LastName })));
                expect(insertCalls[0].records.map(record => record.AccountId)).toEqual(accountIds().flatMap(accountId => [accountId, accountId]));
                expect(deleteCalls).toEqual([]);

                const results = readResults();
                expect(results).toMatchObject({
                    orgUsername: SANDBOX_ORG.username, objectApiName: 'Contact', parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId',
                    allOrNone: false, outcome: 'completed', requestedRecordCount: 6, failedRecordCount: 0
                });
                expect(results.insertedRecordIds).toEqual([0, 1, 2, 3, 4, 5].map(recordIndex => insertedId(1, recordIndex)));
                expect(results.requests[0].results[0]).toEqual({ referenceId: 'Contact_Adapter_Reference_1', isSuccess: true, recordId: insertedId(1, 0), errors: [] });
                expect(results.rollback).toBeUndefined();
                expect(path.relative(workspaceRoot, findResultsFilePaths()[0])).toContain(path.join('RunArtifacts', 'InsertAttempts'));

            });

            it('asks one destructive confirmation that names the count, the org and how it is undone, then the all-or-none question', async () => {

                await openLoadAndGenerate();
                await insert('Contact');

                const [[confirmationTitle, confirmationOptions]] = insertConfirmations();
                expect(confirmationTitle).toBe('Insert 6 new Contact records into qa · qa@example.com.qa?');
                expect(JSON.stringify(confirmationOptions)).toContain('2 per Account record, under the 3 loaded Account records: 6 Contact records, in 1 request.');
                expect(JSON.stringify(confirmationOptions)).toContain('AccountId -- the Id of a loaded Account record');
                expect(JSON.stringify(confirmationOptions)).toContain(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDO_LINES[1]);
                expect(CollectionsApiService.promptForAllOrNoneInsertDecision).toHaveBeenCalledTimes(1);

            });

            it('says so in one notification with View results, lets the preview go and tells the tab how many were inserted', async () => {

                await openLoadAndGenerate();
                await insert('Contact');

                expect(informations()).toHaveLength(1);
                expect(informations()[0]).toContain('6 records of Contact were inserted into qa · qa@example.com.qa under the loaded Account records.');
                expect(informations()[0]).toContain(`Their Ids are in ${path.basename(findResultsFilePaths()[0])}.`);
                expect(notificationButtons(vscode.window.showInformationMessage)).toEqual(['View results', 'Open adapted recipe', 'Open data set']);
                expect(warnings().filter(warningText => /insert/i.test(warningText))).toEqual([]);

                expect(heldNewRecords('Contact')).toBeUndefined();
                expect(lastNewRecords()).toMatchObject({ objectApiName: 'Contact', recordCount: 0, rows: [], insertedRecordCount: 6 });
                expect(panelState().updaterNewRecordsMessages).toEqual([lastNewRecords()]);
                expect(postedNamed('updaterLoadState').at(-1)).toMatchObject({ isRunning: false, runKind: 'insertNew', objectApiName: 'Contact' });

                // THE RECORDS ARE GONE FROM THE HOST, SO A SECOND CLICK INSERTS NOTHING
                await insert('Contact');
                expect(insertCalls).toHaveLength(1);

            });

            it('sends at most 200 records in one request, with all-or-none as chosen', async () => {

                allOrNoneAnswer = true;
                await openLoadAndGenerate(67);
                await insert('Contact');

                expect(insertCalls.map(insertCall => insertCall.records.length)).toEqual([200, 1]);
                expect(insertCalls.map(insertCall => insertCall.options.allOrNone)).toEqual([true, true]);
                expect(readResults().insertedRecordIds).toHaveLength(201);

            });

            it('keeps the records the org saved when all-or-none is off and others failed, and says how many of each', async () => {

                await openLoadAndGenerate();
                insertAnswer = (records, callNumber) => records.map((_record, recordIndex) => recordIndex === 1
                    ? { success: false, errors: [{ statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'Last name is taken', fields: ['LastName'] }] }
                    : { id: insertedId(callNumber, recordIndex), success: true, errors: [] });
                await insert('Contact');

                const results = readResults();
                expect(results).toMatchObject({ outcome: 'completed', failedRecordCount: 1 });
                expect(results.insertedRecordIds).toHaveLength(5);
                expect(results.requests[0].results[1]).toEqual({ referenceId: 'Contact_Adapter_Reference_2', isSuccess: false, errors: [{ statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'Last name is taken', fields: ['LastName'] }] });
                expect(deleteCalls).toEqual([]);
                expect(warnings().at(-1)).toContain('5 records of Contact were inserted into qa · qa@example.com.qa and 1 failed.');
                expect(notificationButtons(vscode.window.showWarningMessage)).toEqual(['View errors', 'Open adapted recipe', 'Open data set']);
                expect(lastNewRecords().insertedRecordCount).toBe(5);

            });

            it('warns when the tree\'s RunArtifacts folder is not ignored by git, since the results hold org record Ids', async () => {

                await openLoadAndGenerate();
                jest.spyOn(RecipeCockpitRunArtifacts, 'isGitIgnored').mockReturnValue(false);
                await insert('Contact');

                expect(informations()).toEqual([]);
                expect(warnings().at(-1)).toContain('6 records of Contact were inserted into qa · qa@example.com.qa');
                expect(warnings().at(-1)).toContain(RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE);

            });

            it('holds the org selection while it runs', async () => {

                await openLoadAndGenerate();
                let wasSelectionHeld: boolean | undefined;
                let holdingRun: string | undefined;
                beforeInsertRequest = () => {
                    wasSelectionHeld = RecipeCockpitService.isSelectionHeldByPromptOrUpdater(panelState());
                    holdingRun = RecipeCockpitService.describeSelectionHoldingRun(panelState());
                };
                await insert('Contact');

                expect(wasSelectionHeld).toBe(true);
                expect(holdingRun).toBe('A Treecipe Adapter insert of new records is using the selected org');
                expect(RecipeCockpitService.isSelectionHeldByPromptOrUpdater(panelState())).toBe(false);

            });

        });

        describe('what a run that lands leaves in the workspace (#448)', () => {

            const recipeFilePath = () => panelState().treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.get(ACCOUNT_TREE_KEY)!;
            const adaptedDatasetFolderPaths = () => {
                const fakeDataSetsFolderPath = path.join(workspaceRoot, 'treecipe', 'FakeDataSets');
                return fs.existsSync(fakeDataSetsFolderPath)
                    ? fs.readdirSync(fakeDataSetsFolderPath).filter(folderName => folderName.includes('-adapted-')).map(folderName => path.join(fakeDataSetsFolderPath, folderName))
                    : [];
            };
            const adaptedRecipeFileNames = () => fs.readdirSync(path.dirname(recipeFilePath())).filter(fileName => /-adapted-\d{8}-\d{6}\.yml$/.test(fileName));
            const readDatasetJson = (...pathSegments: string[]) => JSON.parse(fs.readFileSync(path.join(adaptedDatasetFolderPaths()[0], ...pathSegments), 'utf8'));

            it('writes an adapted data set holding the loaded records and the new ones, each new record under the Id the org gave it and its loaded parent', async () => {

                await openLoadAndGenerate();
                await insert('Contact');

                expect(adaptedDatasetFolderPaths()).toHaveLength(1);
                const contactRecords = readDatasetJson('DatasetFilesForCollectionsApi', 'collectionsApi-Contact.json').records;
                expect(contactRecords).toHaveLength(2 + 6);
                const newRecords = contactRecords.slice(2);
                expect(newRecords.map((record: any) => record.attributes.referenceId)).toEqual([0, 1, 2, 3, 4, 5].map(recordIndex => `Contact_Reference_${recordIndex + 3}__${insertedId(1, recordIndex)}`));
                expect(newRecords.map((record: any) => record.AccountId)).toEqual(accountIds().flatMap(accountId => [accountId, accountId]));
                expect(newRecords[0].LastName).toBe('LastName-new-0');
                expect(readDatasetJson('DatasetFilesForCollectionsApi', 'collectionsApi-Account.json').records).toHaveLength(3);

                const datasetSource = readDatasetJson('BaseArtifactFiles', 'datasetSource.json');
                expect(datasetSource.origin).toBe('adapt');
                expect(datasetSource.adaptation).toMatchObject({
                    parentObjectApiName: 'Account',
                    orgUsername: SANDBOX_ORG.username,
                    updatedFieldsByObject: {},
                    addedObjectApiNames: [],
                    insertedRecordIdsByObject: { Contact: [0, 1, 2, 3, 4, 5].map(recordIndex => insertedId(1, recordIndex)) }
                });
                expect(datasetSource.adaptation.adaptedRecipeFileName).toBe(adaptedRecipeFileNames()[0]);
                expect(informations()[0]).toContain(`The adapted data set is ${path.basename(adaptedDatasetFolderPaths()[0])}, and the adapted recipe ${adaptedRecipeFileNames()[0]}.`);
                // LISTED UNDER Previously Used Data Sets IN PLACE, WITHOUT A RELOAD
                expect(postedNamed('datasetAdded')).toHaveLength(1);

            });

            it('writes an adapted recipe beside the original with the object\'s filled field marked # ADAPTED, and leaves the original byte-identical', async () => {

                await openCockpitAndLoad();
                const recipeBefore = fs.readFileSync(recipeFilePath());
                await generate('Contact', 2, [{ fieldApiName: 'LastName' }]);
                await insert('Contact');

                expect(fs.readFileSync(recipeFilePath()).equals(recipeBefore)).toBe(true);
                expect(adaptedRecipeFileNames()).toHaveLength(1);

                const adaptedLines = fs.readFileSync(path.join(path.dirname(recipeFilePath()), adaptedRecipeFileNames()[0]), 'utf8').split('\n');
                const originalLines = recipeBefore.toString('utf8').split('\n');
                const markedLines = adaptedLines.filter(recipeLine => / # ADAPTED \d{4}-\d{2}-\d{2} -- qa$/.test(recipeLine));
                expect(markedLines.length).toBeGreaterThan(0);
                markedLines.forEach(markedLine => expect(markedLine.trim()).toMatch(/^LastName: /));
                // WITH THE MARK TAKEN OFF, EVERY LINE IS THE ORIGINAL'S: THE RECIPE'S OWN VALUE KEEPS ITS LINE
                expect(adaptedLines.map(recipeLine => recipeLine.replace(/ # ADAPTED \d{4}-\d{2}-\d{2} -- qa$/, ''))).toEqual(originalLines.map(recipeLine => recipeLine.trimEnd()));
                expect((yaml.load(adaptedLines.join('\n')) as any[]).map(recipeObject => recipeObject.object)).toEqual((yaml.load(recipeBefore.toString('utf8')) as any[]).map(recipeObject => recipeObject.object));

            });

            it('writes neither for a run that rolled back, since the org holds none of its records', async () => {

                await openLoadAndGenerate(67);
                cancelAfterRequests = 1;
                await insert('Contact');

                expect(adaptedDatasetFolderPaths()).toEqual([]);
                expect(adaptedRecipeFileNames()).toEqual([]);
                expect(notificationButtons(vscode.window.showWarningMessage)).toEqual(['View errors']);

            });

            it('holds only the records the org saved when others failed without all-or-none', async () => {

                await openLoadAndGenerate();
                insertAnswer = (records, callNumber) => records.map((_record, recordIndex) => recordIndex === 1
                    ? { success: false, errors: [{ statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'Last name is taken', fields: ['LastName'] }] }
                    : { id: insertedId(callNumber, recordIndex), success: true, errors: [] });
                await insert('Contact');

                const newRecords = readDatasetJson('DatasetFilesForCollectionsApi', 'collectionsApi-Contact.json').records.slice(2);
                expect(newRecords.map((record: any) => record.LastName)).toEqual([0, 2, 3, 4, 5].map(recordIndex => `LastName-new-${recordIndex}`));

            });

            it('says why when the card has no single recipe file to adapt, and still reports the insert', async () => {

                await openLoadAndGenerate();
                panelState().treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.delete(ACCOUNT_TREE_KEY);
                await insert('Contact');

                expect(warnings().at(-1)).toContain('6 records of Contact were inserted into qa · qa@example.com.qa');
                expect(warnings().at(-1)).toContain('No adapted data set was written: this card has no single recipe file whose backend can be told.');
                expect(adaptedDatasetFolderPaths()).toEqual([]);

            });

        });

        describe('what is refused before any request', () => {

            const expectNothingSent = () => {
                expect(insertCalls).toEqual([]);
                expect(deleteCalls).toEqual([]);
                expect(findResultsFilePaths()).toEqual([]);
                expect(heldNewRecords('Contact')!.records).toHaveLength(6);
            };

            it('refuses an object with no records previewed, and one of another model', async () => {

                await openCockpitAndLoad();
                await insert('Contact');
                await generate('Contact', 2, [{ fieldApiName: 'LastName' }]);
                await insert('Contact', { renderSequence: lastRenderSequence() + 1 });
                await insert('Account');

                expectNothingSent();
                expect(insertConfirmations()).toEqual([]);

            });

            it('refuses a production org, and a selection that has not answered that it is a sandbox', async () => {

                await openLoadAndGenerate();
                panelState().dataOrgSelection = { ...panelState().dataOrgSelection!, orgTypeDetail: { isSandbox: false, organizationType: 'Enterprise Edition' } };
                await insert('Contact');
                expect(warnings().at(-1)).toContain('is not a sandbox or scratch org, and the Treecipe Adapter inserts only into a sandbox or scratch org.');

                panelState().dataOrgSelection = { ...panelState().dataOrgSelection!, orgTypeDetail: undefined };
                await insert('Contact');
                expect(warnings().at(-1)).toContain('has not been checked yet');

                expectNothingSent();
                expect(insertConfirmations()).toEqual([]);

            });

            it('refuses when the org answers that it is not a sandbox on the connection that would insert, after the confirmation', async () => {

                await openLoadAndGenerate();
                organizationAnswers = [{ IsSandbox: false, OrganizationType: 'Enterprise Edition' }];
                await insert('Contact');

                expect(insertConfirmations()).toHaveLength(1);
                expect(warnings().at(-1)).toContain('No new Contact records were inserted: qa · qa@example.com.qa answered');
                expect(warnings().at(-1)).toContain('the Treecipe Adapter inserts only into a sandbox or scratch org.');
                expectNothingSent();

            });

            it('refuses another org than the one the records were loaded from', async () => {

                await openLoadAndGenerate();
                selectOrg({ targetOrgIdentifier: 'uat', username: 'uat@example.com.uat', alias: 'uat' });
                await insert('Contact');

                expect(warnings().at(-1)).toContain('they were generated under records loaded from qa@example.com.qa, not uat · uat@example.com.uat.');
                expectNothingSent();
                expect(insertConfirmations()).toEqual([]);

            });

            it('refuses a record whose lookup is not the Id of a loaded parent', async () => {

                await openLoadAndGenerate();
                heldNewRecords('Contact')!.records[3].AccountId = fakeRecordId('Account', 9);
                await insert('Contact');

                expect(warnings().at(-1)).toContain('a record\'s AccountId is not the Id of a loaded Account record.');
                expectNothingSent();

            });

            it('refuses a required field that is missing from the records, naming the object and the field, on a fresh describe', async () => {

                await openLoadAndGenerate();
                (describeAnswers.Contact as any).fields.push({ name: 'Email', type: 'email', nillable: false, createable: true });
                await insert('Contact');

                expect(warnings().at(-1)).toContain('Contact.Email is required in the org and is not in the generated records.');
                expectNothingSent();
                expect(insertConfirmations()).toEqual([]);

            });

            it('refuses another lookup the org requires, and an object the user cannot create', async () => {

                await openLoadAndGenerate();
                (describeAnswers.Contact as any).fields.push({ name: 'Campaign__c', type: 'reference', referenceTo: ['Campaign'], nillable: false, createable: true });
                await insert('Contact');
                expect(warnings().at(-1)).toContain('Contact.Campaign__c is a lookup the org requires');

                (describeAnswers.Contact as any).createable = false;
                await insert('Contact');
                expect(warnings().at(-1)).toContain('Contact records cannot be created by this user in the org.');

                expectNothingSent();

            });

            it('sends nothing when the confirmation or the all-or-none question is not answered', async () => {

                await openLoadAndGenerate();
                confirmationAnswers['Insert '] = undefined;
                await insert('Contact');
                expect(CollectionsApiService.promptForAllOrNoneInsertDecision).not.toHaveBeenCalled();

                confirmationAnswers['Insert '] = RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL;
                allOrNoneAnswer = undefined;
                await insert('Contact');

                expectNothingSent();
                expect(postedNamed('updaterLoadState').at(-1)).toMatchObject({ isRunning: false, runKind: 'insertNew' });

            });

            it('sends nothing when the records were generated again while the confirmation was open', async () => {

                await openLoadAndGenerate();
                jest.spyOn(CollectionsApiService, 'promptForAllOrNoneInsertDecision').mockImplementation(async () => {
                    const heldRecords = RecipeCockpitAdapterState.heldUpdaterNewRecords!.byObjectApiName;
                    heldRecords.set('Contact', { ...heldRecords.get('Contact')! });
                    return false;
                });
                await insert('Contact');

                expect(warnings().at(-1)).toContain('the run, the org selection or the generated records changed after qa · qa@example.com.qa was confirmed.');
                expect(insertCalls).toEqual([]);

            });

            it('sends nothing when the results file cannot be created', async () => {

                await openLoadAndGenerate();
                jest.spyOn(RecipeCockpitNewRecordInsert, 'createResultsFile').mockReturnValue(undefined);
                await insert('Contact');

                expect(warnings().at(-1)).toContain(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESULTS_FAILED_REFUSAL);
                expectNothingSent();

            });

            it('refuses when the org cannot be connected to, without quoting the connection\'s error', async () => {

                await openLoadAndGenerate();
                (SalesforceOrgService.getConnection as jest.Mock).mockRejectedValueOnce(new Error('expired access token 00D!secret'));
                await insert('Contact');

                expect(warnings().at(-1)).toContain('No new Contact records were inserted: qa · qa@example.com.qa could not be connected to.');
                expect(warnings().at(-1)).not.toContain('secret');
                expectNothingSent();

            });

            it('holds its own guards when the run is started past the router: a stale model, a selection that is not a sandbox, a run in flight', async () => {

                await openLoadAndGenerate();
                const cockpitPanel = (RecipeCockpitService as any).recipeCockpitPanel;
                const insertAction = { kind: 'insertUpdaterNewRecords' as const, treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Contact' };

                await RecipeCockpitAdapterNewRecordsInsert.insertFromPanel(RecipeCockpitService, cockpitPanel, panelState(), { ...insertAction, renderSequence: insertAction.renderSequence + 1 });
                expect(insertConfirmations()).toEqual([]);

                panelState().dataOrgSelection = { ...panelState().dataOrgSelection!, orgTypeDetail: { isSandbox: false, organizationType: 'Enterprise Edition' } };
                await RecipeCockpitAdapterNewRecordsInsert.insertFromPanel(RecipeCockpitService, cockpitPanel, panelState(), insertAction);
                expect(warnings().at(-1)).toContain('the org selected in Target Org Manager has not answered that it is a sandbox or scratch org.');

                RecipeCockpitAdapterState.isUpdaterLoadInFlight = true;
                const stateMessageCount = postedNamed('updaterLoadState').length;
                await RecipeCockpitAdapterNewRecordsInsert.insertFromPanel(RecipeCockpitService, cockpitPanel, panelState(), insertAction);
                expect(postedNamed('updaterLoadState')).toHaveLength(stateMessageCount + 1);
                expect(RecipeCockpitAdapterState.isUpdaterLoadInFlight).toBe(true);

                expectNothingSent();

            });

            it('refuses while another run holds the org selection, and while an Adapter run is in flight', async () => {

                await openLoadAndGenerate();
                panelState().isOrgPromptOpen = true;
                await insert('Contact');
                expect(warnings().at(-1)).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_BUSY_REFUSAL);
                panelState().isOrgPromptOpen = false;

                panelState().updaterLoadStateMessage = { command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'update' };
                await insert('Contact');

                expectNothingSent();
                expect(postedNamed('updaterLoadState').at(-1)).toMatchObject({ isRunning: true, runKind: 'update' });

            });

        });

        describe('a run that does not finish leaves no record of its own in the org', () => {

            const firstRequestIds = () => Array.from({ length: 200 }, (_value, recordIndex) => insertedId(1, recordIndex));

            it('deletes what it inserted when it is cancelled between requests, and says what was rolled back', async () => {

                await openLoadAndGenerate(67);
                cancelAfterRequests = 1;
                await insert('Contact');

                expect(insertCalls).toHaveLength(1);
                expect(deleteCalls).toEqual([{ objectApiName: 'Contact', recordIds: firstRequestIds() }]);

                const results = readResults();
                expect(results.outcome).toBe('cancelled');
                expect(results.insertedRecordIds).toEqual([]);
                expect(results.rollback).toEqual({ deletedRecordIds: firstRequestIds(), failedRecords: [] });
                expect(warnings().at(-1)).toContain('The insert of new Contact records into qa · qa@example.com.qa was cancelled. The 200 records it had inserted were deleted again, so the org holds none of them.');
                expect(notificationButtons(vscode.window.showWarningMessage)).toEqual(['View errors']);

                // NOTHING WAS LEFT IN THE ORG, SO THE PREVIEW IS KEPT FOR ANOTHER TRY
                expect(heldNewRecords('Contact')!.records).toHaveLength(201);
                expect(lastNewRecords().insertedRecordCount).toBeUndefined();

            });

            it('stops at a request that fails with all-or-none and deletes the records of the requests before it', async () => {

                allOrNoneAnswer = true;
                await openLoadAndGenerate(134);
                insertAnswer = (records, callNumber) => callNumber === 2
                    ? records.map((_record, recordIndex) => ({ success: false, errors: [{ statusCode: recordIndex === 0 ? 'REQUIRED_FIELD_MISSING' : 'ALL_OR_NONE_OPERATION_ROLLED_BACK', message: 'failed', fields: [] }] }))
                    : records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
                await insert('Contact');

                expect(insertCalls).toHaveLength(2);
                expect(deleteCalls).toEqual([{ objectApiName: 'Contact', recordIds: firstRequestIds() }]);
                expect(readResults()).toMatchObject({ outcome: 'stopped', failedRecordCount: 200, insertedRecordIds: [] });
                expect(errors().at(-1)).toContain('stopped at a request that failed, and all-or-none was chosen: 200 records failed. The 200 records it had inserted were deleted again');
                expect(notificationButtons(vscode.window.showErrorMessage)).toEqual(['View errors']);

            });

            it('reports each record a rollback could not delete, keeps its Id in the results file and lets the preview go', async () => {

                await openLoadAndGenerate(67);
                cancelAfterRequests = 1;
                deleteAnswer = recordIds => recordIds.map((recordId, recordIndex) => recordIndex < 2
                    ? { id: recordId, success: false, errors: [{ statusCode: 'DELETE_FAILED', message: 'A trigger blocked the delete', fields: [] }] }
                    : { id: recordId, success: true, errors: [] });
                await insert('Contact');

                const results = readResults();
                expect(results.insertedRecordIds).toEqual([insertedId(1, 0), insertedId(1, 1)]);
                expect(results.rollback.deletedRecordIds).toHaveLength(198);
                expect(results.rollback.failedRecords).toEqual([0, 1].map(recordIndex => ({
                    recordId: insertedId(1, recordIndex), errors: [{ statusCode: 'DELETE_FAILED', message: 'A trigger blocked the delete', fields: [] }]
                })));
                expect(errors().at(-1)).toContain('198 records it had inserted were deleted again, and 2 records could not be: their Ids are in');

                expect(heldNewRecords('Contact')).toBeUndefined();
                expect(lastNewRecords().insertedRecordCount).toBe(2);

            });

            it('keeps every Id when the delete request itself fails', async () => {

                await openLoadAndGenerate(67);
                cancelAfterRequests = 1;
                deleteAnswer = () => new Error('socket hang up');
                await insert('Contact');

                const results = readResults();
                expect(results.insertedRecordIds).toEqual(firstRequestIds());
                expect(results.rollback.failedRecords).toHaveLength(200);
                expect(results.rollback.failedRecords[0].errors[0].statusCode).toBe('REQUEST_FAILED');

            });

            it('sends nothing more and rolls back when the model on screen changes during the run', async () => {

                await openLoadAndGenerate(67);
                beforeInsertRequest = callNumber => {
                    if ( callNumber === 1 ) { return; }
                    throw new Error('a second request was sent');
                };
                insertAnswer = (records, callNumber) => {
                    panelState().recipeDataMessage = { ...panelState().recipeDataMessage! };
                    return records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
                };
                await insert('Contact');

                expect(insertCalls).toHaveLength(1);
                expect(deleteCalls).toEqual([{ objectApiName: 'Contact', recordIds: firstRequestIds() }]);
                expect(readResults()).toMatchObject({ outcome: 'interrupted', insertedRecordIds: [] });
                expect(warnings().at(-1)).toContain('stopped: the run on screen, the org selection or the generated records changed while it ran.');

            });

            it('sends nothing more and rolls back when the org selection changes during the run', async () => {

                await openLoadAndGenerate(67);
                insertAnswer = (records, callNumber) => {
                    selectOrg({ targetOrgIdentifier: 'uat', username: 'uat@example.com.uat', alias: 'uat' });
                    return records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
                };
                await insert('Contact');

                expect(insertCalls).toHaveLength(1);
                expect(readResults()).toMatchObject({ outcome: 'interrupted', insertedRecordIds: [] });

            });

        });

        describe('a request the org never answered', () => {

            const failSecondRequest = () => {
                insertAnswer = (records, callNumber) => callNumber === 2
                    ? new Error('socket hang up')
                    : records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
            };
            const foundIds = (count: number) => Array.from({ length: count }, (_value, recordIndex) => `003UNCERTAIN${String(recordIndex).padStart(6, '0')}`);

            it('stops the run, even without all-or-none, looks for that request\'s records and deletes them with the rest', async () => {

                await openLoadAndGenerate(67);
                failSecondRequest();
                uncertainSearchAnswer = { totalSize: 1, done: true, records: [{ Id: foundIds(1)[0] }, { Id: insertedId(1, 0) }] };
                await insert('Contact');

                expect(insertCalls).toHaveLength(2);
                const searchQuery = queries.find(soql => /CreatedById/.test(soql))!;
                expect(searchQuery).toMatch(new RegExp(`^SELECT Id FROM Contact WHERE AccountId IN \\('${fakeRecordId('Account', 2)}'\\) AND CreatedById = '${RUN_USER_ID}' AND CreatedDate >= \\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}Z$`));
                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual([...Array.from({ length: 200 }, (_value, recordIndex) => insertedId(1, recordIndex)), foundIds(1)[0]]);

                const results = readResults();
                expect(results).toMatchObject({ outcome: 'stopped', insertedRecordIds: [] });
                expect(results.requests[1]).toMatchObject({ requestNumber: 2, recordCount: 1, status: 'uncertain', results: [] });
                expect(results.requests[1].failureMessage).toContain('socket hang up');
                expect(results.rollback.uncertainRequest).toEqual({ requestNumber: 2, sentRecordCount: 1, foundRecordCount: 1 });
                expect(errors().at(-1)).toContain('stopped: the org gave no readable answer to request 2');
                expect(errors().at(-1)).toContain('The 201 records it had inserted were deleted again');

            });

            it('treats an answer it cannot read the same way', async () => {

                await openLoadAndGenerate();
                insertAnswer = () => ({ unexpected: true });
                await insert('Contact');

                expect(readResults().requests[0]).toMatchObject({ status: 'uncertain', failureMessage: 'The org\'s answer to this request could not be read.' });
                expect(queries.filter(soql => /CreatedById/.test(soql))).toHaveLength(1);
                expect(heldNewRecords('Contact')!.records).toHaveLength(6);

            });

            it('deletes none of that request\'s records when the search finds more than it sent, and says to check the org', async () => {

                await openLoadAndGenerate(67);
                failSecondRequest();
                uncertainSearchAnswer = { totalSize: 2, done: true, records: foundIds(2).map(recordId => ({ Id: recordId })) };
                await insert('Contact');

                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual(Array.from({ length: 200 }, (_value, recordIndex) => insertedId(1, recordIndex)));
                expect(readResults().rollback.uncertainRequest).toEqual({
                    requestNumber: 2, sentRecordCount: 1, foundRecordCount: 2,
                    leftAloneReason: 'the search found 2 records where the request sent 1, so they are not this run\'s alone'
                });
                expect(errors().at(-1)).toContain('The 1 record of the unanswered request was not deleted, because the search found 2 records where the request sent 1');
                expect(errors().at(-1)).toContain('check Contact in the org.');

            });

            it('deletes none of that request\'s records when the search itself fails', async () => {

                await openLoadAndGenerate(67);
                failSecondRequest();
                uncertainSearchAnswer = new Error('INVALID_SESSION_ID');
                await insert('Contact');

                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toHaveLength(200);
                expect(readResults().rollback.uncertainRequest).toEqual({ requestNumber: 2, sentRecordCount: 1, leftAloneReason: 'they could not be searched for in the org' });

            });

        });

    });

});
