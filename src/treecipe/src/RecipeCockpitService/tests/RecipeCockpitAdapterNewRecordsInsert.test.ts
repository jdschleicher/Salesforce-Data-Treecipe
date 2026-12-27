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

import { DatasetInsertAttemptService } from '../../DatasetInsertAttemptService/DatasetInsertAttemptService';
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
        // WHAT THE FAKED ORG HOLDS OF THE RUN USER'S CONTACTS: EVERY RECORD AN INSERT SAVED, AND ANY PUT THERE BY A TEST
        let orgOwnRecordIds: string[];
        // THE RECORDS AN INSERT REQUEST THAT THROWS HAS SAVED ALL THE SAME, AS A TIMED-OUT REQUEST CAN
        let landedWithoutAnswer: (callNumber: number) => string[];
        let ownRecordsQueryCount: number;
        let failingOwnRecordsQueryNumber: number | undefined;
        // THE ORG ANSWERS THE OWN-RECORDS SEARCH A RECORD AT A TIME, AS IT DOES PAST 2,000 RECORDS
        let isOwnRecordsPaged: boolean;
        // A RECORD THE OWN-RECORDS SEARCH ANSWERS WITH THAT HAS NO SALESFORCE Id
        let unreadableOwnRecord: unknown;
        let beforeInsertRequest: (callNumber: number) => void | Promise<void>;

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
            orgOwnRecordIds = [];
            landedWithoutAnswer = () => [];
            ownRecordsQueryCount = 0;
            failingOwnRecordsQueryNumber = undefined;
            isOwnRecordsPaged = false;
            unreadableOwnRecord = undefined;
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
                        if ( ++ownRecordsQueryCount === failingOwnRecordsQueryNumber ) { throw new Error('INVALID_SESSION_ID'); }
                        const ownRecords = [...orgOwnRecordIds.map(recordId => ({ attributes: { type: 'Contact' }, Id: recordId })), ...( unreadableOwnRecord === undefined ? [] : [unreadableOwnRecord] )];
                        return isOwnRecordsPaged && ownRecords.length > 1
                            ? { totalSize: ownRecords.length, done: false, nextRecordsUrl: `/next/${ownRecords.length - 1}`, records: ownRecords.slice(0, 1) }
                            : { totalSize: ownRecords.length, done: true, records: ownRecords };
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
                // THE REST OF A PAGED OWN-RECORDS SEARCH, IN ONE MORE PAGE; NO OTHER QUERY OF THESE TESTS IS PAGED
                queryMore: async (nextRecordsUrl: string) => {
                    const ownRecords = orgOwnRecordIds.map(recordId => ({ attributes: { type: 'Contact' }, Id: recordId }));
                    if ( !/^\/next\/\d+$/.test(nextRecordsUrl) ) { throw new Error('no more pages'); }
                    return { totalSize: ownRecords.length, done: true, records: ownRecords.slice(1) };
                },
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
                        await beforeInsertRequest(insertCalls.length + 1);
                        insertCalls.push({ objectApiName: objectApiName, records: records, options: options });
                        const answer = insertAnswer(records, insertCalls.length);
                        orgOwnRecordIds.push(...landedWithoutAnswer(insertCalls.length));
                        if ( answer instanceof Error ) { throw answer; }
                        if ( Array.isArray(answer) ) {
                            orgOwnRecordIds.push(...answer.flatMap((entry: any) => entry?.success === true && typeof entry.id === 'string' ? [entry.id] : []));
                        }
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

            it('lists a run that rolled back as an entry with no records and no recipe, its outcome cancelled (#810)', async () => {

                await openLoadAndGenerate(67);
                cancelAfterRequests = 1;
                await insert('Contact');

                expect(adaptedDatasetFolderPaths()).toHaveLength(1);
                expect(fs.readdirSync(path.join(adaptedDatasetFolderPaths()[0], 'DatasetFilesForCollectionsApi'))).toEqual([]);
                expect(adaptedRecipeFileNames()).toEqual([]);
                expect(readDatasetJson('BaseArtifactFiles', 'datasetSource.json').adaptation).toMatchObject({
                    adaptedRecipeFileName: null,
                    insertedRecordIdsByObject: { Contact: [] },
                    runFiles: [{ kind: 'InsertAttempts', fileName: expect.stringMatching(/^\d{8}-\d{6}-Contact-insert-results\.json$/) }]
                });
                expect(DatasetInsertAttemptService.readLatestAttempt(adaptedDatasetFolderPaths()[0]).lastInsert).toMatchObject({ status: 'cancelled', savedRecordCount: 0, adapterStep: 'adapterInsert' });
                expect(warnings().at(-1)).toContain(` The run is listed under Previously Used Data Sets as ${path.basename(adaptedDatasetFolderPaths()[0])}.`);
                expect(notificationButtons(vscode.window.showWarningMessage)).toEqual(['View errors']);

            });

            it('writes the outcome of a run that landed into its adapted data set (#810)', async () => {

                await openLoadAndGenerate();
                await insert('Contact');

                expect(DatasetInsertAttemptService.readLatestAttempt(adaptedDatasetFolderPaths()[0]).lastInsert).toMatchObject({ status: 'succeeded', failedRecordCount: 0, orgLabel: 'qa', adapterStep: 'adapterInsert' });
                expect(readDatasetJson('BaseArtifactFiles', 'datasetSource.json').adaptation.runFiles).toHaveLength(1);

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

                expect(warnings().at(-1)).toContain('Contact.Email is required in the org and is not in the generated records. Tick it in Generate new records and generate them again.');
                expectNothingSent();
                expect(insertConfirmations()).toEqual([]);

            });

            // #837: THE MODEL HAS NO TYPE FOR A FIELD READ ONLY FROM THE RECIPE FILE, SO THE ORG IS ASKED WHAT IT IS ON THE INSERT'S OWN DESCRIBE
            const readLastNameOnlyFromTheRecipeFile = () => {
                panelState().recipeDataMessage!.recipe.objects.find(object => object.objectApiName === 'Contact')!.fields.find(field => field.fieldApiName === 'LastName')!.isOnlyInRecipeFile = true;
            };

            it('refuses records carrying a field read only from the recipe file once the org says it is a dependent picklist, and leaves the lookup to the parent alone', async () => {

                await openLoadAndGenerate();
                readLastNameOnlyFromTheRecipeFile();
                await insert('Contact');
                expect(insertConfirmations()).toHaveLength(1);

                await openLoadAndGenerate();
                readLastNameOnlyFromTheRecipeFile();
                const describedLastName = (describeAnswers.Contact as any).fields.find((describedField: any) => describedField.name === 'LastName');
                describedLastName.type = 'picklist';
                describedLastName.controllerName = 'Salutation';
                await insert('Contact');

                expect(warnings().at(-1)).toBe('No new Contact records were inserted: Contact.LastName is a field the Treecipe Adapter does not set: depends on Salutation. Load the records again, then generate them again.');
                expect(insertConfirmations()).toHaveLength(1);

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
                expect(errors().at(-1)).toContain('stopped at a request the org refused, and all-or-none was chosen: 1 record had errors of its own, and the rest of that request were rolled back with it. The 200 records it had inserted were deleted again');
                expect(notificationButtons(vscode.window.showErrorMessage)).toEqual(['View errors']);

            });

            it('says nothing had been inserted when it is cancelled before the first request', async () => {

                await openLoadAndGenerate();
                cancelAfterRequests = 0;
                await insert('Contact');

                expect(insertCalls).toEqual([]);
                expect(deleteCalls).toEqual([]);
                expect(warnings().at(-1)).toContain('was cancelled. Nothing had been inserted.');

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
                expect(warnings().at(-1)).toContain('stopped: the run on screen or the generated records changed while it ran.');

            });

            it('goes on when the panel is hidden and shown again, which clears the org selection on the host without any change of org', async () => {

                await openLoadAndGenerate(67);
                beforeInsertRequest = async callNumber => {
                    if ( callNumber === 2 ) {
                        await receivedMessageHandler({ command: 'ready' });
                    }
                };
                await insert('Contact');

                expect(panelState().dataOrgSelection).toBeUndefined();
                expect(insertCalls).toHaveLength(2);
                expect(deleteCalls).toEqual([]);
                expect(readResults()).toMatchObject({ outcome: 'completed' });
                expect(readResults().insertedRecordIds).toHaveLength(201);

            });

            it('stops and rolls back when the results file can no longer be written, and names the Ids a failed delete leaves in the org', async () => {

                await openLoadAndGenerate(67);
                jest.spyOn(RecipeCockpitNewRecordInsert, 'rewriteResultsFile').mockReturnValue(false);
                deleteAnswer = recordIds => recordIds.map((recordId, recordIndex) => recordIndex === 0
                    ? { id: recordId, success: false, errors: [{ statusCode: 'DELETE_FAILED', message: 'A trigger blocked the delete', fields: [] }] }
                    : { id: recordId, success: true, errors: [] });
                await insert('Contact');

                expect(insertCalls).toHaveLength(1);
                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual(firstRequestIds());
                expect(errors().at(-1)).toContain('stopped: its results file could not be written, and nothing is inserted that it cannot record.');
                expect(errors().at(-1)).toContain(`The org still holds 1 record this run inserted: ${insertedId(1, 0)}.`);
                expect(notificationButtons(vscode.window.showErrorMessage)).toEqual([]);

            });

        });

        describe('a request the org never answered', () => {

            const failSecondRequest = () => {
                insertAnswer = (records, callNumber) => callNumber === 2
                    ? new Error('socket hang up')
                    : records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
            };
            const firstRequestIds = () => Array.from({ length: 200 }, (_value, recordIndex) => insertedId(1, recordIndex));
            const foundIds = (count: number) => Array.from({ length: count }, (_value, recordIndex) => `003UNCERTAIN${String(recordIndex).padStart(6, '0')}`);

            const earlierRunRecordId = '003EARLIERRUN00001';

            it('stops the run even without all-or-none, and deletes the records the unanswered request saved, never one that was there before the run', async () => {

                await openLoadAndGenerate(67);
                // AN EARLIER INSERT LEFT A CONTACT UNDER THE SAME PARENT, BY THE SAME USER: THE SEARCH MUST NOT TAKE IT FOR THIS RUN'S
                orgOwnRecordIds = [earlierRunRecordId];
                failSecondRequest();
                landedWithoutAnswer = callNumber => callNumber === 2 ? [foundIds(1)[0]] : [];
                await insert('Contact');

                expect(insertCalls).toHaveLength(2);
                const ownRecordQueries = queries.filter(soql => /CreatedById/.test(soql));
                // ONE BEFORE THE FIRST REQUEST, UNDER EVERY PARENT; ONE FOR THE UNANSWERED REQUEST, UNDER ITS OWN; NEITHER BOUND BY A TIME
                expect(ownRecordQueries).toEqual([
                    `SELECT Id FROM Contact WHERE AccountId IN ('${accountIds().join('\', \'')}') AND CreatedById = '${RUN_USER_ID}'`,
                    `SELECT Id FROM Contact WHERE AccountId IN ('${fakeRecordId('Account', 2)}') AND CreatedById = '${RUN_USER_ID}'`
                ]);
                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual([...firstRequestIds(), foundIds(1)[0]]);
                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).not.toContain(earlierRunRecordId);

                const results = readResults();
                expect(results).toMatchObject({ outcome: 'stopped', insertedRecordIds: [] });
                expect(results.requests[1]).toMatchObject({ requestNumber: 2, recordCount: 1, status: 'uncertain', results: [] });
                expect(results.requests[1].failureMessage).toContain('socket hang up');
                expect(results.rollback.uncertainRequest).toEqual({ requestNumber: 2, uncertainRecordCount: 1, foundRecordCount: 1 });
                expect(errors().at(-1)).toContain('stopped: the org gave no readable answer for 1 record of request 2. The error is in ');
                // THE CONNECTION'S OWN TEXT STAYS IN THE FILE
                expect(errors().at(-1)).not.toContain('socket hang up');
                expect(errors().at(-1)).toContain('The 201 records it had inserted were deleted again');

            });

            it('keeps the Ids a partly readable answer names, and searches only for the record it could not read', async () => {

                await openLoadAndGenerate();
                insertAnswer = (records, callNumber) => records.map((_record, recordIndex) => recordIndex === 3
                    ? { success: true }
                    : { id: insertedId(callNumber, recordIndex), success: true, errors: [] });
                landedWithoutAnswer = () => [foundIds(1)[0]];
                await insert('Contact');

                const readableIds = [0, 1, 2, 4, 5].map(recordIndex => insertedId(1, recordIndex));
                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual([...readableIds, foundIds(1)[0]]);
                const results = readResults();
                expect(results.requests[0].results.filter((recordResult: any) => recordResult.recordId).map((recordResult: any) => recordResult.recordId)).toEqual(readableIds);
                expect(results.requests[0].results[3]).toMatchObject({ referenceId: 'Contact_Adapter_Reference_4', isUncertain: true });
                expect(results.rollback.uncertainRequest).toEqual({ requestNumber: 1, uncertainRecordCount: 1, foundRecordCount: 1 });
                expect(results.failedRecordCount).toBe(0);

            });

            it('treats an answer it cannot read at all the same way, and says it could not confirm when the search finds fewer than it sent', async () => {

                await openLoadAndGenerate();
                insertAnswer = () => ({ unexpected: true });
                await insert('Contact');

                expect(readResults().requests[0]).toMatchObject({ status: 'uncertain', failureMessage: 'The org\'s answer to this request could not be read.' });
                expect(readResults().rollback.uncertainRequest).toEqual({ requestNumber: 1, uncertainRecordCount: 6, foundRecordCount: 0 });
                expect(deleteCalls).toEqual([]);
                expect(errors().at(-1)).toContain('found 0 new records of the 6 it left unnamed, so the rest could not be confirmed: check Contact in the org.');
                expect(errors().at(-1)).not.toContain('Nothing had been inserted');
                expect(heldNewRecords('Contact')!.records).toHaveLength(6);

            });

            it('deletes none of that request\'s records when the search finds more new ones than it left unnamed, and says to check the org', async () => {

                await openLoadAndGenerate(67);
                failSecondRequest();
                landedWithoutAnswer = callNumber => callNumber === 2 ? foundIds(2) : [];
                await insert('Contact');

                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual(firstRequestIds());
                expect(readResults().rollback.uncertainRequest).toEqual({
                    requestNumber: 2, uncertainRecordCount: 1, foundRecordCount: 2,
                    leftAloneReason: 'the search found 2 new records where the request left 1 unnamed, so they are not this run\'s alone'
                });
                expect(errors().at(-1)).toContain('The 1 record of the unanswered request was not deleted, because the search found 2 new records where the request left 1 unnamed');
                expect(errors().at(-1)).toContain('check Contact in the org.');

            });

            it('reads every page of the searches before and after, and still tells the records apart', async () => {

                await openLoadAndGenerate(67);
                isOwnRecordsPaged = true;
                orgOwnRecordIds = [earlierRunRecordId, '003EARLIERRUN00002'];
                failSecondRequest();
                landedWithoutAnswer = callNumber => callNumber === 2 ? [foundIds(1)[0]] : [];
                await insert('Contact');

                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual([...firstRequestIds(), foundIds(1)[0]]);
                expect(readResults().rollback.uncertainRequest).toEqual({ requestNumber: 2, uncertainRecordCount: 1, foundRecordCount: 1 });

            });

            it('deletes none of that request\'s records when the search answers with a record it cannot read', async () => {

                await openLoadAndGenerate(67);
                failSecondRequest();
                insertAnswer = (records, callNumber) => {
                    if ( callNumber === 2 ) {
                        unreadableOwnRecord = { attributes: { type: 'Contact' }, Id: 'not-an-id' };
                        return new Error('socket hang up');
                    }
                    return records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
                };
                await insert('Contact');

                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual(firstRequestIds());
                expect(readResults().rollback.uncertainRequest).toEqual({ requestNumber: 2, uncertainRecordCount: 1, leftAloneReason: 'they could not be searched for in the org' });

            });

            it('deletes none of that request\'s records when the search itself fails', async () => {

                await openLoadAndGenerate(67);
                failSecondRequest();
                failingOwnRecordsQueryNumber = 2;
                await insert('Contact');

                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toHaveLength(200);
                expect(readResults().rollback.uncertainRequest).toEqual({ requestNumber: 2, uncertainRecordCount: 1, leftAloneReason: 'they could not be searched for in the org' });

            });

            it('still inserts when the records already there cannot be read first, and then deletes none of an unanswered request\'s records', async () => {

                await openLoadAndGenerate(67);
                failingOwnRecordsQueryNumber = 1;
                failSecondRequest();
                landedWithoutAnswer = callNumber => callNumber === 2 ? [foundIds(1)[0]] : [];
                await insert('Contact');

                expect(insertCalls).toHaveLength(2);
                expect(deleteCalls.flatMap(deleteCall => deleteCall.recordIds)).toEqual(firstRequestIds());
                expect(readResults().rollback.uncertainRequest).toEqual({
                    requestNumber: 2, uncertainRecordCount: 1,
                    leftAloneReason: 'the records already under its parents could not be read before the run, so new ones cannot be told apart from them'
                });

            });

        });

        /*
            Records generated with the parents they need first (#751): the load read 3 Accounts and
            no Contact, so OtherChildObject__c needs Contacts created first. One Contact per
            Account and one child per new Contact: 3 and 3, each object in one request.
        */
        describe('an object generated under existing records the reader chose (#822)', () => {

            const CHILD = 'OtherChildObject__c';
            const chosenContactIds = () => [0, 1].map(recordIndex => fakeRecordId('Contact', recordIndex));
            const lookupMessage = (command: string, overrides: Record<string, unknown>) => ({
                command: command, treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: CHILD, fieldApiName: 'Contact__c', ...overrides
            });

            const openLoadChooseAndGenerate = async () => {
                recordCountByObject = { Account: 3, Contact: 2, OtherChildObject__c: 0 };
                describeAnswers.Contact = { name: 'Contact', createable: true, fields: [{ name: 'LastName', type: 'string', createable: true, nameField: true }] };
                describeAnswers[CHILD] = { name: CHILD, createable: true, fields: [{ name: 'Contact__c', type: 'reference', referenceTo: ['Contact'], nillable: true, createable: true }] };
                confirmationAnswers['Generate '] = 'Generate records';
                confirmationAnswers['Insert '] = RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL;
                await openCockpitAndLoad();
                await send(lookupMessage('searchAdapterLookupRecords', { searchText: '' }));
                await send(lookupMessage('chooseAdapterLookupRecords', { recordIndexes: [0, 1] }));
                await generate(CHILD, 2, [], { prerequisites: [], lookupSources: { Contact__c: 'chosen' } });
                expect(heldNewRecords(CHILD)!.records.map(record => record.Contact__c)).toEqual(chosenContactIds().flatMap(contactId => [contactId, contactId]));
                (vscode.window.showInformationMessage as jest.Mock).mockClear();
            };

            it('asks the writing org that every chosen record still exists, then inserts the records under them, naming the chosen records in the confirmation', async () => {

                await openLoadChooseAndGenerate();
                await insert(CHILD);

                expect(insertConfirmations()).toHaveLength(1);
                expect(insertConfirmations()[0][1].detail).toContain(`Contact__c -- the Id of a chosen Contact record: Old 0, Old 1`);
                expect(queries.some(soql => /FROM Contact WHERE Id IN/.test(soql))).toBe(true);
                expect(insertCalls.map(insertCall => [insertCall.objectApiName, insertCall.records.map(record => record.Contact__c)])).toEqual([[CHILD, chosenContactIds().flatMap(contactId => [contactId, contactId])]]);

            });

            it('sends nothing when a chosen record is gone from the org by the time of the insert, naming it', async () => {

                await openLoadChooseAndGenerate();
                recordCountByObject.Contact = 1;
                await insert(CHILD);

                expect(insertCalls).toEqual([]);
                expect(warnings().at(-1)).toContain(`the Contact record Old 1 chosen for ${CHILD}.Contact__c is no longer a Contact record in qa · qa@example.com.qa.`);
                expect(findResultsFilePaths()).toEqual([]);

            });

            it('never deletes a chosen record when the run is refused and rolled back: it deletes only what it inserted', async () => {

                await openLoadChooseAndGenerate();
                insertAnswer = records => records.map(() => ({ success: false, errors: [{ statusCode: 'FIELD_CUSTOM_VALIDATION_EXCEPTION', message: 'No', fields: [] }] }));
                await insert(CHILD);

                expect(insertCalls.map(insertCall => insertCall.objectApiName)).toEqual([CHILD]);
                expect(deleteCalls).toEqual([]);
                expect(errors().at(-1)).toContain('Nothing had been inserted.');

            });

        });

        describe('an object generated with the parents it needs first (#751)', () => {

            const CHILD = 'OtherChildObject__c';
            const resultsOf = (objectApiName: string) => {
                const resultsFilePaths = findResultsFilePaths().filter(resultsFilePath => resultsFilePath.endsWith(`-${objectApiName}-insert-results.json`));
                expect(resultsFilePaths).toHaveLength(1);
                return JSON.parse(fs.readFileSync(resultsFilePaths[0], 'utf8'));
            };
            const contactIds = () => [0, 1, 2].map(recordIndex => insertedId(1, recordIndex));
            const expectNothingSent = () => {
                expect(insertCalls).toEqual([]);
                expect(deleteCalls).toEqual([]);
                expect(heldNewRecords(CHILD)!.prerequisiteRun!.steps[0].records).toHaveLength(3);
            };

            const openLoadAndGenerateChain = async () => {
                recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                describeAnswers[CHILD] = { name: CHILD, createable: true, fields: [{ name: 'Contact__c', type: 'reference', referenceTo: ['Contact'], nillable: true, createable: true }] };
                confirmationAnswers['Generate '] = 'Generate records';
                confirmationAnswers['Insert '] = RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL;
                await openCockpitAndLoad();
                await generate(CHILD, 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }] });
                expect(heldNewRecords(CHILD)!.prerequisiteRun!.steps.map(step => step.objectApiName)).toEqual(['Contact']);
                (vscode.window.showInformationMessage as jest.Mock).mockClear();
            };

            it('inserts the parents first, all-or-none and with no all-or-none question, then the object under the Ids the org gave its new parents', async () => {

                await openLoadAndGenerateChain();
                await insert(CHILD);

                expect(insertConfirmations()).toHaveLength(1);
                expect(insertConfirmations()[0][0]).toBe('Insert 6 new records of 2 objects into qa · qa@example.com.qa?');
                expect(insertConfirmations()[0][1].detail).toContain('Inserted in this order, parents first: OtherChildObject__c last.');
                expect(CollectionsApiService.promptForAllOrNoneInsertDecision).not.toHaveBeenCalled();

                expect(insertCalls.map(insertCall => [insertCall.objectApiName, insertCall.records.length, insertCall.options.allOrNone])).toEqual([['Contact', 3, true], [CHILD, 3, true]]);
                expect(insertCalls[0].records.map(record => record.AccountId)).toEqual(accountIds());
                expect(insertCalls[1].records.map(record => record.Contact__c)).toEqual(contactIds());
                expect(deleteCalls).toEqual([]);

                expect([resultsOf('Contact').outcome, resultsOf('Contact').insertedRecordIds]).toEqual(['completed', contactIds()]);
                expect([resultsOf(CHILD).outcome, resultsOf(CHILD).insertedRecordIds.length, resultsOf(CHILD).allOrNone]).toEqual(['completed', 3, true]);
                expect(informations().at(-1)).toContain('6 records were inserted into qa · qa@example.com.qa, parents first: 3 Contact, 3 OtherChildObject__c. Their Ids are in RunArtifacts/InsertAttempts, one file per object.');
                expect(notificationButtons(vscode.window.showInformationMessage)).toContain('View results');

                // THE ORG HOLDS THEM, SO THEY ARE NO LONGER A PREVIEW; THE HELD RECORDS KEPT THEIR REFERENCES WHILE THE RUN SENT COPIES
                expect(heldNewRecords(CHILD)).toBeUndefined();
                expect(lastNewRecords()).toMatchObject({ objectApiName: CHILD, recordCount: 0, insertedRecordCount: 3 });

            });

            it('writes one adapted data set holding the new records of every object under their org Ids', async () => {

                await openLoadAndGenerateChain();
                await insert(CHILD);

                const fakeDataSetsFolderPath = path.join(workspaceRoot, 'treecipe', 'FakeDataSets');
                const adaptedFolderName = fs.readdirSync(fakeDataSetsFolderPath).find(folderName => folderName.includes('-adapted-'))!;
                const adaptedRecordsOf = (objectApiName: string) => JSON.parse(fs.readFileSync(path.join(fakeDataSetsFolderPath, adaptedFolderName, 'DatasetFilesForCollectionsApi', `collectionsApi-${objectApiName}.json`), 'utf8')).records;

                expect(adaptedRecordsOf('Contact').map((record: any) => record.attributes.referenceId.split('__').pop())).toEqual(contactIds());
                expect(adaptedRecordsOf(CHILD)).toHaveLength(3);
                const source = JSON.parse(fs.readFileSync(path.join(fakeDataSetsFolderPath, adaptedFolderName, 'BaseArtifactFiles', 'datasetSource.json'), 'utf8'));
                expect(Object.keys(source.adaptation.insertedRecordIdsByObject)).toEqual(['Contact', CHILD]);

            });

            it('deletes the parents it inserted, each record on its own, when the object itself is refused, and keeps the preview for another try', async () => {

                await openLoadAndGenerateChain();
                insertAnswer = (records, callNumber) => callNumber === 2
                    ? records.map((_record, recordIndex) => ({ success: false, errors: [{ statusCode: recordIndex === 0 ? 'FIELD_CUSTOM_VALIDATION_EXCEPTION' : 'ALL_OR_NONE_OPERATION_ROLLED_BACK', message: 'Needs a date', fields: [] }] }))
                    : records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
                await insert(CHILD);

                expect(deleteCalls).toEqual([{ objectApiName: 'Contact', recordIds: contactIds() }]);
                expect([resultsOf(CHILD).outcome, resultsOf(CHILD).insertedRecordIds]).toEqual(['stopped', []]);
                expect(resultsOf('Contact')).toMatchObject({ outcome: 'rolledBack', insertedRecordIds: [], rollback: { deletedRecordIds: contactIds(), failedRecords: [] } });
                expect(errors().at(-1)).toMatch(/^The insert of new OtherChildObject__c records and the records they need first into qa · qa@example\.com\.qa stopped at OtherChildObject__c: the org refused a record\. The errors are in \d{8}-\d{6}-OtherChildObject__c-insert-results\.json\. The 3 records this run had inserted were deleted again, so the org holds none of them\./);
                expect(notificationButtons(vscode.window.showErrorMessage)).toEqual(['View errors']);

                expect(heldNewRecords(CHILD)!.records.map(record => record.Contact__c)).toEqual([1, 2, 3].map(recordNumber => `Contact_Adapter_Reference_${recordNumber}`));
                // THE RUN REACHED THE ORG, SO IT IS LISTED (#810): AN ENTRY WITH NO RECORDS, ITS OUTCOME FAILED AND ROLLED BACK
                const fakeDataSetsFolderPath = path.join(workspaceRoot, 'treecipe', 'FakeDataSets');
                const listedFolderNames = fs.readdirSync(fakeDataSetsFolderPath).filter(folderName => folderName.includes('-adapted-'));
                expect(listedFolderNames).toHaveLength(1);
                expect(fs.readdirSync(path.join(fakeDataSetsFolderPath, listedFolderNames[0], 'DatasetFilesForCollectionsApi'))).toEqual([]);
                expect(DatasetInsertAttemptService.readLatestAttempt(path.join(fakeDataSetsFolderPath, listedFolderNames[0])).lastInsert).toMatchObject({ status: 'failed', savedRecordCount: 0, adapterStep: 'adapterInsert' });
                expect(JSON.parse(fs.readFileSync(path.join(fakeDataSetsFolderPath, listedFolderNames[0], 'BaseArtifactFiles', 'datasetSource.json'), 'utf8')).adaptation.runFiles).toHaveLength(2);

            });

            it('says nothing had been inserted when the first object is refused, and sends no other', async () => {

                await openLoadAndGenerateChain();
                insertAnswer = records => records.map(() => ({ success: false, errors: [{ statusCode: 'REQUIRED_FIELD_MISSING', message: 'Missing', fields: ['Email'] }] }));
                await insert(CHILD);

                expect(insertCalls.map(insertCall => insertCall.objectApiName)).toEqual(['Contact']);
                expect(deleteCalls).toEqual([]);
                expect(errors().at(-1)).toContain('stopped at Contact: the org refused a record.');
                expect(errors().at(-1)).toContain('Nothing had been inserted.');
                // ITS FILE WAS CREATED BEFORE THE FIRST REQUEST AND NEVER GOT ONE, AND SAYS SO RATHER THAN READ running FOR GOOD
                expect(resultsOf(CHILD)).toMatchObject({ outcome: 'notSent', requests: [], insertedRecordIds: [] });

            });

            it('warns when it is cancelled after the parents landed, and deletes them', async () => {

                await openLoadAndGenerateChain();
                cancelAfterRequests = 1;
                await insert(CHILD);

                expect(insertCalls.map(insertCall => insertCall.objectApiName)).toEqual(['Contact']);
                expect(deleteCalls).toEqual([{ objectApiName: 'Contact', recordIds: contactIds() }]);
                expect(warnings().at(-1)).toContain('stopped at OtherChildObject__c: it was cancelled. The 3 records this run had inserted were deleted again, so the org holds none of them.');
                expect(errors()).toEqual([]);

            });

            it('names the parents a rollback could not delete with their file, as an error, and lets the preview go since the org holds them', async () => {

                await openLoadAndGenerateChain();
                cancelAfterRequests = 1;
                deleteAnswer = recordIds => recordIds.map((recordId, recordIndex) => recordIndex === 0
                    ? { id: recordId, success: false, errors: [{ statusCode: 'DELETE_FAILED', message: 'A trigger blocked the delete', fields: [] }] }
                    : { id: recordId, success: true, errors: [] });
                await insert(CHILD);

                expect(resultsOf('Contact')).toMatchObject({ outcome: 'rolledBack', insertedRecordIds: [contactIds()[0]] });
                expect(errors().at(-1)).toMatch(/2 records this run had inserted were deleted again, and 1 record could not be: 1 Contact in \d{8}-\d{6}-Contact-insert-results\.json\./);
                expect(heldNewRecords(CHILD)).toBeUndefined();
                expect(lastNewRecords()).toMatchObject({ objectApiName: CHILD, insertedRecordCount: 1 });

            });

            it('stops at a request of the object the org never answered, says it could not confirm its records, and still deletes the parents', async () => {

                await openLoadAndGenerateChain();
                insertAnswer = (records, callNumber) => callNumber === 2
                    ? new Error('socket hang up')
                    : records.map((_record, recordIndex) => ({ id: insertedId(callNumber, recordIndex), success: true, errors: [] }));
                // THE FAKED ORG ANSWERS A SEARCH WITH EVERY RECORD THE RUN'S USER MADE, WHATEVER THE OBJECT: THE Contacts ARE NOT RECORDS UNDER THE NEW Contacts
                beforeInsertRequest = callNumber => { if ( callNumber === 2 ) { orgOwnRecordIds.length = 0; } };
                await insert(CHILD);

                expect(deleteCalls).toEqual([{ objectApiName: 'Contact', recordIds: contactIds() }]);
                // EACH OBJECT'S OWN RECORDS UNDER ITS PARENTS ARE READ JUST BEFORE ITS FIRST REQUEST, UNDER THE NEW Contacts TOO: THE ORG'S AUTOMATION CAN HAVE MADE SOME ALREADY
                const ownRecordSearches = queries.filter(soql => /CreatedById/.test(soql));
                expect(ownRecordSearches.map(soql => /FROM (\w+)/.exec(soql)![1])).toEqual(['Contact', 'OtherChildObject__c', 'OtherChildObject__c']);
                expect(contactIds().every(contactId => ownRecordSearches[1].includes(contactId) && ownRecordSearches[2].includes(contactId))).toBe(true);
                // THE USER IS READ ONCE FOR THE WHOLE RUN
                expect(queries.filter(soql => /FROM User /.test(soql))).toHaveLength(1);
                expect(resultsOf(CHILD).rollback.uncertainRequest).toMatchObject({ requestNumber: 1, uncertainRecordCount: 3, foundRecordCount: 0 });
                expect(errors().at(-1)).toContain('stopped at OtherChildObject__c: the org gave no readable answer for 3 records of request 1.');
                expect(errors().at(-1)).toContain('check OtherChildObject__c in the org.');

            });

            it('refuses, before any request, another org, a lookup that names no loaded record or no new record of the run, and an org that cannot be connected to', async () => {

                await openLoadAndGenerateChain();
                const refusalStart = 'No new OtherChildObject__c records, and none of the records they need first, were inserted: ';

                selectOrg({ targetOrgIdentifier: 'uat', username: 'uat@example.com.uat', alias: 'uat' });
                await insert(CHILD);
                expect(warnings().at(-1)).toContain(`${refusalStart}they were generated under records loaded from qa@example.com.qa, not uat · uat@example.com.uat.`);
                selectOrg(SANDBOX_ORG);

                const contactStep = heldNewRecords(CHILD)!.prerequisiteRun!.steps[0];
                const loadedAccountId = contactStep.records[1].AccountId;
                contactStep.records[1].AccountId = fakeRecordId('Account', 9);
                await insert(CHILD);
                expect(warnings().at(-1)).toBe(`${refusalStart}a Contact record's AccountId is not the Id of a loaded Account record. Generate the records again.`);
                contactStep.records[1].AccountId = loadedAccountId;

                heldNewRecords(CHILD)!.records[0].Contact__c = 'Contact_Adapter_Reference_9';
                await insert(CHILD);
                expect(warnings().at(-1)).toBe(`${refusalStart}a OtherChildObject__c record's Contact__c is not a new Contact record of this run. Generate the records again.`);
                heldNewRecords(CHILD)!.records[0].Contact__c = 'Contact_Adapter_Reference_1';

                (SalesforceOrgService.getConnection as jest.Mock).mockRejectedValueOnce(new Error('expired access token 00D!secret'));
                await insert(CHILD);
                expect(warnings().at(-1)).toContain(`${refusalStart}qa · qa@example.com.qa could not be connected to.`);
                expect(warnings().at(-1)).not.toContain('secret');

                expect(insertConfirmations()).toEqual([]);
                expectNothingSent();
                expect(findResultsFilePaths()).toEqual([]);

            });

            it('refuses a parent this user cannot create, and a field of the object the org lacks, on a fresh describe of every object, before the confirmation', async () => {

                await openLoadAndGenerateChain();
                describeAnswers.Contact = { ...( describeAnswers.Contact as object ), createable: false };
                await insert(CHILD);
                expect(warnings().at(-1)).toContain('qa · qa@example.com.qa will not take the Contact records. Contact records cannot be created by this user in the org.');

                describeAnswers.Contact = { ...( describeAnswers.Contact as object ), createable: true };
                describeAnswers[CHILD] = { name: CHILD, createable: true, fields: [] };
                await insert(CHILD);
                expect(warnings().at(-1)).toContain('qa · qa@example.com.qa will not take the OtherChildObject__c records. OtherChildObject__c.Contact__c is not in the org.');

                expect(insertConfirmations()).toEqual([]);
                expectNothingSent();

            });

            it('refuses a parent carrying a field read only from the recipe file once the org says it is a dependent picklist (#837)', async () => {

                await openLoadAndGenerateChain();
                panelState().recipeDataMessage!.recipe.objects.find(object => object.objectApiName === 'Contact')!.fields.find(field => field.fieldApiName === 'LastName')!.isOnlyInRecipeFile = true;
                const describedLastName = (describeAnswers.Contact as any).fields.find((describedField: any) => describedField.name === 'LastName');
                describedLastName.type = 'picklist';
                describedLastName.controllerName = 'Salutation';
                await insert(CHILD);

                expect(warnings().at(-1)).toContain('Contact.LastName is a field the Treecipe Adapter does not set: depends on Salutation. Load the records again, then generate them again.');
                expect(insertConfirmations()).toEqual([]);
                expectNothingSent();

            });

            it('refuses a parent the org requires another field of, with advice that names no box to tick, since a prerequisite has none (#809)', async () => {

                await openLoadAndGenerateChain();
                (describeAnswers.Contact as any).fields.push({ name: 'Email', type: 'email', nillable: false, createable: true });
                await insert(CHILD);

                expect(warnings().at(-1)).toContain('qa · qa@example.com.qa will not take the Contact records. Contact.Email is required in the org and is not in the generated records. '
                    + 'Give it a faker value on the Treecipe tab or in the recipe file, load the records again and generate them again.');
                expect(insertConfirmations()).toEqual([]);
                expectNothingSent();

            });

            it('sends nothing when the confirmation is not answered, when the org answers that it is not a sandbox after it, and when a results file cannot be created', async () => {

                await openLoadAndGenerateChain();
                confirmationAnswers['Insert '] = undefined;
                await insert(CHILD);
                expect(postedNamed('updaterLoadState').at(-1)).toMatchObject({ isRunning: false, runKind: 'insertNew' });

                confirmationAnswers['Insert '] = RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL;
                organizationAnswers = [{ IsSandbox: false, OrganizationType: 'Enterprise Edition' }];
                await insert(CHILD);
                expect(warnings().at(-1)).toContain('the Treecipe Adapter inserts only into a sandbox or scratch org.');

                // THE SECOND OBJECT'S FILE CANNOT BE CREATED: NOT EVEN THE FIRST OBJECT IS SENT, AND ITS FILE SAYS SO
                const createResultsFile = RecipeCockpitNewRecordInsert.createResultsFile.bind(RecipeCockpitNewRecordInsert);
                jest.spyOn(RecipeCockpitNewRecordInsert, 'createResultsFile').mockImplementation((runArtifactsLocation, results, date) => results.objectApiName === CHILD ? undefined : createResultsFile(runArtifactsLocation, results, date));
                await insert(CHILD);
                expect(warnings().at(-1)).toContain(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESULTS_FAILED_REFUSAL);
                expect(resultsOf('Contact')).toMatchObject({ outcome: 'notSent', requests: [] });

                expectNothingSent();

            });

            it('names the Ids the org still holds when the results file that should hold them can no longer be written', async () => {

                await openLoadAndGenerateChain();
                jest.spyOn(RecipeCockpitNewRecordInsert, 'rewriteResultsFile').mockReturnValue(false);
                deleteAnswer = recordIds => recordIds.map(recordId => ({ id: recordId, success: false, errors: [{ statusCode: 'DELETE_FAILED', message: 'A trigger blocked the delete', fields: [] }] }));
                await insert(CHILD);

                expect(insertCalls.map(insertCall => insertCall.objectApiName)).toEqual(['Contact']);
                expect(errors().at(-1)).toContain('stopped at Contact: its results file could not be written, and nothing is inserted that it cannot record.');
                expect(errors().at(-1)).toContain(`3 records could not be: 3 Contact, whose results file could not be written: ${contactIds().join(', ')}.`);

            });

            it('sends nothing when the records were generated again while the confirmation was open', async () => {

                await openLoadAndGenerateChain();
                (vscode.window.showWarningMessage as jest.Mock).mockImplementation((message: string, options?: { inPanel?: boolean }) => {
                    if ( options?.inPanel && message.startsWith('Insert ') ) {
                        const heldByObject = RecipeCockpitAdapterState.heldUpdaterNewRecords!.byObjectApiName;
                        heldByObject.set(CHILD, { ...heldByObject.get(CHILD)! });
                        return Promise.resolve(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL);
                    }
                    return Promise.resolve(undefined);
                });
                await insert(CHILD);

                expect(warnings().at(-1)).toContain('the run, the org selection or the generated records changed after qa · qa@example.com.qa was confirmed.');
                expect(insertCalls).toEqual([]);

            });

            it('holds its own guards when the run is started past the router: a stale model and a selection that is not a sandbox', async () => {

                await openLoadAndGenerateChain();
                const cockpitPanel = (RecipeCockpitService as any).recipeCockpitPanel;
                const insertAction = { kind: 'insertUpdaterNewRecords' as const, treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: CHILD };

                await RecipeCockpitAdapterNewRecordsInsert.insertFromPanel(RecipeCockpitService, cockpitPanel, panelState(), { ...insertAction, treeKey: 'No-such-tree' });
                expect(warnings()).toEqual([]);

                panelState().dataOrgSelection = { ...panelState().dataOrgSelection!, orgTypeDetail: { isSandbox: false, organizationType: 'Enterprise Edition' } };
                await RecipeCockpitAdapterNewRecordsInsert.insertFromPanel(RecipeCockpitService, cockpitPanel, panelState(), insertAction);
                expect(warnings().at(-1)).toContain('the org selected in Target Org Manager has not answered that it is a sandbox or scratch org.');

                expect(insertConfirmations()).toEqual([]);
                expectNothingSent();

            });

            it('warns when the tree\'s RunArtifacts folder is not ignored by git, since the results hold org record Ids', async () => {

                await openLoadAndGenerateChain();
                jest.spyOn(RecipeCockpitRunArtifacts, 'isGitIgnored').mockReturnValue(false);
                await insert(CHILD);

                expect(warnings().at(-1)).toContain('6 records were inserted into qa · qa@example.com.qa, parents first');
                expect(warnings().at(-1)).toContain(RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE);

            });

        });

    });

});
