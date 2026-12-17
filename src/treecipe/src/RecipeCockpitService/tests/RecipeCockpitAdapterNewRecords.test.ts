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
import { RecipeCockpitAdapterRecordSearch, RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_BUSY_TEXT, RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_NO_NAME_TEXT } from '../RecipeCockpitAdapterRecordSearch';
import { RecipeCockpitAdapterState } from '../RecipeCockpitAdapterState';
import { RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL, RecipeCockpitAdapterNewRecords } from '../RecipeCockpitAdapterNewRecords';
import { NewRecordsReason, RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT, RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON } from '../RecipeCockpitAdapterConstants';
import { RecipeCockpitNewRecordPrerequisites } from '../RecipeCockpitNewRecordPrerequisites';
import { RECIPE_COCKPIT_UPDATER_QUICK_START_STALE_REFUSAL } from '../RecipeCockpitAdapterHost';
import { RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE } from '../RecipeCockpitAdapterEdits';
import { ReadOnlyFields } from '../../ObjectInfoWrapper/ReadOnlyFields';
import { RECIPE_COCKPIT_DERIVED_FIELD_REASON_PREFIX, RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX } from '../RecipeCockpitFieldRowsConstants';
import { RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH } from '../RecipeCockpitTreecipeFieldEditorConstants';
import {
    RECIPE_COCKPIT_UPDATER_ID_COLUMN_LOCK_REASON,
    RECIPE_COCKPIT_UPDATER_TYPED_NICKNAME_REFUSAL,
    RECIPE_COCKPIT_UPDATER_VALUE_POOL_SIZE,
    RecipeCockpitAdapterEdits
} from '../RecipeCockpitAdapterEdits';
import { RECIPE_COCKPIT_UPDATER_LOOKUP_REASON, RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON } from '../RecipeCockpitAdapterConstants';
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

answerInPanelConfirmationsThroughWarningMock();

// AN ORG SELECTED HERE HAS NO LOCAL AUTHORIZATION READ FOR ITS LABEL (#458, #499); RecipeCockpitDataByOrg.test.ts COVERS THE LABEL
beforeEach(() => {
    jest.spyOn(SalesforceOrgService, 'readScratchOrgDetail').mockResolvedValue(undefined);
});

describe('RecipeCockpitService, the Treecipe Adapter\'s Generate new records (#722)', () => {

    describe('the host, against a faked org, records and processor', () => {

        let temporaryRoot: string;
        let workspaceRoot: string;
        let receivedMessageHandler: (panelMessage: any) => Promise<void>;
        let postedPanelMessages: any[];
        let workspaceState: { get: jest.Mock; update: jest.Mock };
        let recordCountByObject: Record<string, number>;
        // AN OBJECT WHOSE QUERY THE FAKED ORG REFUSES, AS IT WOULD A FIELD IT LACKS (#735)
        let failingQueryObjectApiNames: Set<string>;
        let updateCalls: Array<{ objectApiName: string; records: any[]; options: any }>;
        let updateAnswer: (objectApiName: string, records: any[], callNumber: number) => unknown;
        let organizationAnswers: Array<{ IsSandbox: boolean; OrganizationType: string }>;
        let describeAnswers: Record<string, unknown>;
        let allOrNoneAnswer: boolean | undefined;
        let confirmationAnswers: Record<string, string | undefined>;
        let cancelAfterRequests: number | undefined;
        // "Tag with parent name" (#820): THE Name EACH LOADED Account ANSWERS WITH, AND WHETHER EACH LOADED Contact NAMES ITS Account; OFF, THE FAKED ORG ANSWERS AS IT ALWAYS DID
        let accountNames: unknown[] | undefined;
        let isContactLinkedToAccount: boolean;

        const lastRenderSequence = () => [...postedPanelMessages].reverse().find(hostMessage => hostMessage.command === 'recipeData')?.renderSequence;
        const postedNamed = (command: string) => postedPanelMessages.filter(hostMessage => hostMessage.command === command);
        const flushAsyncWork = () => new Promise(resolve => setImmediate(resolve));
        const panelState = (): IRecipeCockpitPanelState => (RecipeCockpitService as any).recipeCockpitPanelState;
        const warnings = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.filter(([, options]) => !options?.inPanel).map(([warningText]) => warningText);
        const confirmations = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.filter(([, options]) => options?.inPanel);
        // WHAT AN UPDATE THAT LANDED ADDS TO ITS NOTIFICATION (#448): THE ADAPTED DATA SET AND RECIPE IT WROTE

        const send = async (panelMessage: Record<string, unknown>) => {
            await receivedMessageHandler(panelMessage);
            await flushAsyncWork();
        };

        const selectOrg = (orgDetail: typeof SANDBOX_ORG, isSandbox = true) => {
            panelState().dataOrgDetails = [orgDetail];
            panelState().dataOrgSelection = { orgIndex: 0, orgDetail: orgDetail, requestSequence: 1, orgTypeDetail: { isSandbox: isSandbox, organizationType: isSandbox ? 'Developer Edition' : 'Enterprise Edition' } };
        };

        /*
            The records loaded, then the edits an update writes (#721), put on the host as its own
            edit actions leave them: every Account marked with a new Legacy_Code__c and Rating__c,
            every Contact with a new LastName. RecipeCockpitAdapterEdits.test.ts covers how a reader
            makes them; these tests are about what an update does with them.
        */

        // WHAT AN UPDATE WOULD WRITE NOW, AS THE HOST PLANS IT

        beforeEach(() => {

            temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-adapter-new-records-'));
            workspaceRoot = path.join(temporaryRoot, 'workspace');
            fs.cpSync(TREE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });

            (RecipeCockpitAdapterState as any).isUpdaterLoadInFlight = false;
            (RecipeCockpitAdapterState as any).updaterLoadRunStateMessage = undefined;
            RecipeCockpitAdapterState.clearHeldUpdaterRecords();
            SalesforceOrgService.clearDescribeCache();

            postedPanelMessages = [];
            recordCountByObject = { Account: 3, Contact: 2, OtherChildObject__c: 0 };
            failingQueryObjectApiNames = new Set();
            updateCalls = [];
            updateAnswer = (_objectApiName, records) => records.map(record => ({ id: record.Id, success: true, errors: [] }));
            organizationAnswers = [];
            allOrNoneAnswer = false;
            cancelAfterRequests = undefined;
            accountNames = undefined;
            isContactLinkedToAccount = false;
            confirmationAnswers = {
                'Update ': RECIPE_COCKPIT_UPDATER_UPDATE_CONFIRM_LABEL
            };
            describeAnswers = {
                Account: { name: 'Account', updateable: true, fields: [{ name: 'Legacy_Code__c', type: 'string', updateable: true }, { name: 'Rating__c', type: 'picklist', updateable: true }] },
                Contact: { name: 'Contact', updateable: true, fields: [{ name: 'LastName', type: 'string', updateable: true }] }
            };

            const storedWorkspaceState = new Map<string, unknown>();
            workspaceState = {
                get: jest.fn().mockImplementation((stateKey: string) => storedWorkspaceState.get(stateKey)),
                update: jest.fn().mockImplementation(async (stateKey: string, stateValue: unknown) => { storedWorkspaceState.set(stateKey, JSON.parse(JSON.stringify(stateValue))); })
            };

            (vscode.window.withProgress as jest.Mock).mockReset();
            (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask(
                { report: jest.fn() },
                { get isCancellationRequested() { return cancelAfterRequests !== undefined && updateCalls.length >= cancelAfterRequests; } }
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
                    if ( /FROM Organization/.test(soql) ) {
                        const organizationAnswer = organizationAnswers.shift() ?? { IsSandbox: true, OrganizationType: 'Developer Edition' };
                        return { totalSize: 1, done: true, records: [organizationAnswer] };
                    }
                    const objectApiName = /FROM (\w+)/.exec(soql)![1];
                    if ( failingQueryObjectApiNames.has(objectApiName) ) {
                        throw new Error(`No such column 'Foo__c' on entity '${objectApiName}'.`);
                    }
                    const records = Array.from({ length: recordCountByObject[objectApiName] ?? 0 }, (_value, recordIndex) => ({
                        attributes: { type: objectApiName },
                        Id: fakeRecordId(objectApiName, recordIndex),
                        Legacy_Code__c: `OLD-${recordIndex}`,
                        Rating__c: 'Warm',
                        LastName: `Old ${recordIndex}`,
                        ...( objectApiName === 'Account' && accountNames ? { Name: accountNames[recordIndex] } : {} ),
                        ...( objectApiName === 'Contact' && isContactLinkedToAccount ? { AccountId: fakeRecordId('Account', recordIndex % (recordCountByObject.Account ?? 1)) } : {} )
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

        // THE ORG DESCRIBES MORE OF Account HERE, SO THE TABLE HAS A LOCKED COLUMN OF EACH KIND AND ONE WITH NO EXPRESSION
        const describeWideAccount = () => {
            describeAnswers.Account = {
                name: 'Account',
                updateable: true,
                fields: ['Name', 'Legacy_Code__c', 'Rating__c', 'Sub_Rating__c', 'Regions__c', 'ParentId'].map(fieldApiName => ({ name: fieldApiName, type: 'string', updateable: true }))
            };
        };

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

        const loadedObject = (objectApiName: string) => postedNamed('updaterRecords').at(-1).objects.find((objectRecords: any) => objectRecords.objectApiName === objectApiName);
        const columnIndexOf = (objectApiName: string, fieldApiName: string): number => loadedObject(objectApiName).columns.indexOf(fieldApiName);
        const editMessage = (editKind: string, position: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) => ({
            command: 'editUpdaterRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Account', pageIndex: 0, editKind: editKind, ...position, ...overrides
        });
        const edit = (editKind: string, position: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) => send(editMessage(editKind, position, overrides));
        const lastPage = () => postedNamed('updaterRecordsPage').at(-1);
        const cellOf = (rowIndex: number, fieldApiName: string) => lastPage().rows[rowIndex][columnIndexOf('Account', fieldApiName)];
        const backendRuns = () => generateSpy.mock.calls.map(([, fakerService, objectApiName, valueCount, fields]) => ({ fakerService, objectApiName, valueCount, fields }));
        let generateSpy: jest.SpyInstance;

        beforeEach(() => {
            generateSpy = jest.spyOn(RecipeCockpitAdapterRecords, 'generateUpdaterObjectValues');
        });

        const generateMessage = (objectApiName: string, countPerParent: unknown, fields: unknown, overrides: Record<string, unknown> = {}) => ({
            command: 'generateUpdaterNewRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: objectApiName, countPerParent: countPerParent, fields: fields, ...overrides
        });
        const generate = (objectApiName: string, countPerParent: unknown, fields: unknown, overrides: Record<string, unknown> = {}) => send(generateMessage(objectApiName, countPerParent, fields, overrides));
        const heldNewRecords = (objectApiName: string) => RecipeCockpitAdapterState.heldUpdaterNewRecords?.byObjectApiName.get(objectApiName);
        const lastNewRecords = () => postedNamed('updaterNewRecords').at(-1);
        const informations = () => (vscode.window.showInformationMessage as jest.Mock).mock.calls.map(([informationText]) => informationText);

        beforeEach(() => {
            confirmationAnswers = { 'Generate ': RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL };
        });

        describe('what a load says of each object', () => {

            it('offers new records for every object below the parent, naming the object they go under, its lookup and how many were loaded, and never for the parent', async () => {

                await openCockpitAndLoad();

                expect(loadedObject('Account').newRecordsParents).toBeUndefined();
                expect(loadedObject('Contact').newRecordsParents).toEqual([{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 3, isParentRead: true }]);
                expect(loadedObject('OtherChildObject__c').newRecordsParents).toEqual([{ parentObjectApiName: 'Contact', lookupFieldApiName: 'Contact__c', parentRecordCount: 2, isParentRead: true }]);

            });

            it('offers new records for an object whose own query failed, and generates them under its loaded parents (#735)', async () => {

                failingQueryObjectApiNames = new Set(['Contact']);
                await openCockpitAndLoad();

                expect(loadedObject('Contact').failureMessage).toMatch(/No such column/);
                expect(loadedObject('Contact').newRecordsParents).toEqual([{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 3, isParentRead: true }]);
                // NOTHING UNDER IT WAS READ, AND THE CHILD SAYS SO, AS IT DID BEFORE
                expect(loadedObject('OtherChildObject__c').newRecordsParents).toEqual([{ parentObjectApiName: 'Contact', lookupFieldApiName: 'Contact__c', parentRecordCount: 0, isParentRead: false }]);

                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);
                expect(heldNewRecords('Contact')!.records.map(record => record.AccountId)).toEqual([0, 1, 2].map(recordIndex => fakeRecordId('Account', recordIndex)));
                // A FIELD THE ORG'S DESCRIBE LACKS IS NAMED FOR IT TOO, SO THE PANEL LOCKS IT RATHER THAN HAVE THE WHOLE REQUEST REFUSED
                expect(loadedObject('Contact').unreadFieldApiNames).toEqual(['AccountId']);
                expect(loadedObject('Contact').unreadFieldApiNames).not.toContain('LastName');

            });

            it('refuses a lookup the load did not offer for the object, and generates nothing (#735)', async () => {

                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }], { lookupFieldApiName: 'OwnerId' });
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }], { lookupFieldApiName: 42 });

                expect(generateSpy).not.toHaveBeenCalled();
                expect(heldNewRecords('Contact')).toBeUndefined();

            });

        });

        describe('Generate records', () => {

            it('generates count x loaded parents records with the recipe\'s own backend, each under a loaded parent in load order, and holds them without writing anything', async () => {

                await openCockpitAndLoad();
                await generate('Contact', 2, [{ fieldApiName: 'LastName' }]);

                const [[confirmationTitle, confirmationOptions]] = confirmations();
                expect(confirmationTitle).toBe('Generate 6 new Contact records under the loaded Account records?');
                expect(JSON.stringify(confirmationOptions)).toContain('2 per Account record, under 3 Account records: 6 Contact records');
                expect(backendRuns()).toEqual([expect.objectContaining({ fakerService: 'snowfakery', objectApiName: 'Contact', valueCount: 6, fields: [expect.objectContaining({ fieldApiName: 'LastName' })] })]);

                const accountIds = [0, 1, 2].map(recordIndex => fakeRecordId('Account', recordIndex));
                expect(heldNewRecords('Contact')).toMatchObject({ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', countPerParent: 2, columnFieldApiNames: ['AccountId', 'LastName'] });
                expect(heldNewRecords('Contact')!.records.map(record => record.AccountId)).toEqual([accountIds[0], accountIds[0], accountIds[1], accountIds[1], accountIds[2], accountIds[2]]);
                expect(heldNewRecords('Contact')!.records.map(record => (record.attributes as any).referenceId)).toEqual([1, 2, 3, 4, 5, 6].map(recordNumber => `Contact_Adapter_Reference_${recordNumber}`));

                expect(lastNewRecords()).toEqual({
                    command: 'updaterNewRecords', renderSequence: lastRenderSequence(), treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId',
                    countPerParent: 2, recordCount: 6, pageCount: 1, columns: ['AccountId', 'LastName'],
                    rows: [0, 1, 2, 3, 4, 5].map(recordIndex => [accountIds[Math.floor(recordIndex / 2)], `LastName-new-${recordIndex}`])
                });
                expect(informations().slice(-1)).toEqual(['Generated 6 new Contact records, 2 per loaded Account record. Nothing was written to the org.']);
                expect(updateCalls).toEqual([]);
                expect(panelState().updaterNewRecordsMessages).toEqual([lastNewRecords()]);

            });

            it('leaves an unticked field out of the records, and gives a fixed value as typed, as the kind its field takes, with no backend run for it', async () => {

                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName', value: 'Okafor' }]);

                expect(generateSpy).not.toHaveBeenCalled();
                expect(heldNewRecords('Contact')!.records.map(record => record.LastName)).toEqual(['Okafor', 'Okafor', 'Okafor']);
                expect(Object.keys(heldNewRecords('Contact')!.records[0]).sort()).toEqual(['AccountId', 'LastName', 'attributes']);

            });

            it('asks nothing of the backend and keeps nothing when the confirmation is not answered Generate records', async () => {

                confirmationAnswers = {};
                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);

                expect(generateSpy).not.toHaveBeenCalled();
                expect(heldNewRecords('Contact')).toBeUndefined();
                expect(postedNamed('updaterNewRecords')).toEqual([]);

            });

            it('keeps each object\'s records apart, and replaces an object\'s own when it is generated again', async () => {

                describeAnswers.OtherChildObject__c = { name: 'OtherChildObject__c', updateable: true, fields: [{ name: 'Name', type: 'string', updateable: true }] };
                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);
                await generate('Contact', 2, [{ fieldApiName: 'LastName' }]);

                expect(heldNewRecords('Contact')!.records).toHaveLength(6);
                expect(panelState().updaterNewRecordsMessages!.map(newRecordsMessage => [newRecordsMessage.objectApiName, newRecordsMessage.recordCount])).toEqual([['Contact', 6]]);

            });

            it.each([
                ['a count that is not a whole number of one or more', 0, [{ fieldApiName: 'LastName' }], 'No new Contact records were generated: the count per parent record must be a whole number of one or more.'],
                ['a count that is text', '2', [{ fieldApiName: 'LastName' }], 'No new Contact records were generated: the count per parent record must be a whole number of one or more.'],
                ['a count over the limit', 20000, [{ fieldApiName: 'LastName' }], 'No new Contact records were generated: 20000 per record under 3 Account records is more than the 50000 one block generates.'],
                ['the lookup to the parent, which is set by Id', 1, [{ fieldApiName: 'AccountId' }], 'No new Contact records were generated: Contact.AccountId cannot be filled: it was not read from the org, or it is a field the Adapter does not set. Untick it.'],
                ['a field the load did not read', 1, [{ fieldApiName: 'Gone__c' }], 'No new Contact records were generated: Contact.Gone__c cannot be filled: it was not read from the org, or it is a field the Adapter does not set. Untick it.'],
                ['a field named twice', 1, [{ fieldApiName: 'LastName' }, { fieldApiName: 'LastName' }], 'No new Contact records were generated: Contact.LastName cannot be filled: it was not read from the org, or it is a field the Adapter does not set. Untick it.'],
                ['a value that is not text', 1, [{ fieldApiName: 'LastName', value: 7 }], 'No new Contact records were generated: Contact.LastName cannot be filled: it was not read from the org, or it is a field the Adapter does not set. Untick it.']
            ])('refuses %s, with the reason, and generates nothing', async (_description: string, countPerParent: unknown, fields: unknown, expectedWarning: string) => {

                await openCockpitAndLoad();
                await generate('Contact', countPerParent, fields);

                expect(warnings()).toEqual([expectedWarning]);
                expect(confirmations()).toEqual([]);
                expect(generateSpy).not.toHaveBeenCalled();
                expect(postedNamed('updaterLoadState').at(-1)).toMatchObject({ isRunning: false, runKind: 'generateNew' });

            });

            it.each([
                ['the parent object, which has nothing above it', { objectApiName: 'Account' }],
                ['an object the load did not read', { objectApiName: 'Lead' }],
                ['an object named __proto__', { objectApiName: '__proto__' }],
                ['another card', { treeKey: 'Lead-ONLY' }],
                ['another model', { renderSequence: -1 }],
                ['fields that are not a list', { fields: 'LastName' }]
            ])('drops a request for %s without a word', async (_description: string, overrides: Record<string, unknown>) => {

                await openCockpitAndLoad();
                await send(generateMessage('Contact', 1, [{ fieldApiName: 'LastName' }], overrides));

                expect(warnings()).toEqual([]);
                expect(confirmations()).toEqual([]);
                expect(generateSpy).not.toHaveBeenCalled();

            });

            it('refuses when the load read no records of the object above, since there is nothing to add under', async () => {

                recordCountByObject = { Account: 0, Contact: 0, OtherChildObject__c: 0 };
                await openCockpitAndLoad();

                // THE LOAD SKIPS AN OBJECT WHOSE PARENT HAS NO RECORDS, AND STILL OFFERS THE PARENT: THE PANEL SAYS WHY NOTHING CAN GO UNDER IT (#735)
                expect(loadedObject('Contact').newRecordsParents).toEqual([{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 0, isParentRead: true }]);
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);
                // THE LOAD'S OWN PARENT IS NEVER A PREREQUISITE (#751): ITS WHERE DECIDES WHAT A LOAD READS
                expect(warnings().at(-1)).toBe(`No new Contact records were generated: ${NewRecordsReason.describeNoParents('Contact', 'Account')} Change the parent's WHERE in step 1 and load again, or choose existing Account records under Parents.`);
                expect(confirmations()).toEqual([]);
                expect(generateSpy).not.toHaveBeenCalled();

            });

            it('refuses an object whose parent the load read none of, naming the parent to create first, and posts the tree the reason is found from (#751)', async () => {

                recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                await openCockpitAndLoad();

                const prerequisiteGraph = postedNamed('updaterRecords').at(-1).prerequisiteGraph;
                expect(prerequisiteGraph.loadParentObjectApiName).toBe('Account');
                expect(prerequisiteGraph.objects.find((prerequisiteObject: any) => prerequisiteObject.objectApiName === 'Contact'))
                    .toMatchObject({ loadState: 'read', loadedRecordCount: 0, narrowingLookupFieldApiName: 'AccountId', isExcluded: false });
                // SKIPPED BECAUSE NO Contact WAS LOADED ABOVE IT: IT HOLDS NONE UNDER THIS LOAD, WHICH IS NOT THE SAME AS A QUERY THAT FAILED
                expect(prerequisiteGraph.objects.find((prerequisiteObject: any) => prerequisiteObject.objectApiName === 'OtherChildObject__c'))
                    .toMatchObject({ loadState: 'read', loadedRecordCount: 0, narrowingLookupFieldApiName: 'Contact__c' });

                await generate('OtherChildObject__c', 1, []);
                expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: OtherChildObject__c needs records the last load does not have. Create them first, in this order: Contact · 0 loaded.');
                expect(generateSpy).not.toHaveBeenCalled();

                // Contact ITSELF GOES UNDER THE LOADED Account RECORDS, AS BEFORE
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);
                expect(heldNewRecords('Contact')!.records).toHaveLength(3);

            });

            it('generates the parents an object needs first and then its own records, each lookup set to a loaded Id or to a new record of the run, in one confirmation (#751)', async () => {

                recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                await openCockpitAndLoad();
                await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 2 }] });

                expect(confirmations()).toHaveLength(1);
                expect(confirmations()[0][0]).toBe('Generate 12 new records of 2 objects: OtherChildObject__c and the records it needs first?');
                expect(confirmations()[0][1].detail).toContain('6 Contact records, 2 per loaded Account record under AccountId');
                expect(confirmations()[0][1].detail).toContain('6 OtherChildObject__c records, 1 per new Contact record under Contact__c');

                // Contact IS FILLED WITH THE FIELDS ITS OWN VIEW STARTS TICKED, BY THE RECIPE'S BACKEND; THE OBJECT ASKED ABOUT HAD NONE TICKED, SO NO BACKEND RAN FOR IT
                expect(backendRuns().map(backendRun => [backendRun.objectApiName, backendRun.valueCount])).toEqual([['Contact', 6]]);
                expect(backendRuns()[0].fields.map((field: any) => field.fieldApiName)).toContain('LastName');

                const held = heldNewRecords('OtherChildObject__c')!;
                const accountIds = [0, 1, 2].map(recordIndex => fakeRecordId('Account', recordIndex));
                expect(held.prerequisiteRun!.steps.map(step => [step.objectApiName, step.countPerParent, step.lookups])).toEqual([
                    ['Contact', 2, [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account', isNewParent: false }]]
                ]);
                expect(held.prerequisiteRun!.steps[0].records.map(record => record.AccountId)).toEqual(accountIds.flatMap(accountId => [accountId, accountId]));
                expect(held.prerequisiteRun!.objectLookups).toEqual([{ fieldApiName: 'Contact__c', parentObjectApiName: 'Contact', isNewParent: true }]);
                expect(held.records.map(record => record.Contact__c)).toEqual([1, 2, 3, 4, 5, 6].map(recordNumber => `Contact_Adapter_Reference_${recordNumber}`));
                expect(held.records.map(record => (record.attributes as any).referenceId)).toEqual([1, 2, 3, 4, 5, 6].map(recordNumber => `OtherChildObject__c_Adapter_Reference_${recordNumber}`));

                expect(lastNewRecords()).toMatchObject({ objectApiName: 'OtherChildObject__c', parentObjectApiName: 'Contact', lookupFieldApiName: 'Contact__c', recordCount: 6,
                    prerequisites: [{ objectApiName: 'Contact', recordCount: 6, countText: '2 per Account record' }] });
                expect(lastNewRecords().prerequisites[0].columns[0]).toBe('AccountId');
                expect(lastNewRecords().prerequisites[0].rows).toHaveLength(6);
                expect(informations().at(-1)).toBe('Generated 12 new records: 6 Contact, 6 OtherChildObject__c. Nothing was written to the org.');

                // NO Contact SET OF ITS OWN IS HELD: ITS RECORDS ARE THE CHAIN'S, INSERTED WITH IT
                expect(heldNewRecords('Contact')).toBeUndefined();

            });

            describe('existing org records chosen as the parents of new records (#822)', () => {

                const lookupMessage = (command: string, overrides: Record<string, unknown> = {}) => ({
                    command: command, treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c', ...overrides
                });
                const searchContacts = (searchText: unknown = 'Old', overrides: Record<string, unknown> = {}) => send(lookupMessage('searchAdapterLookupRecords', { searchText: searchText, ...overrides }));
                const chooseContacts = (recordIndexes: unknown, overrides: Record<string, unknown> = {}) => send(lookupMessage('chooseAdapterLookupRecords', { recordIndexes: recordIndexes, ...overrides }));
                const contactSearches = () => postedNamed('adapterLookupSearch');
                let searchQueries: string[];

                beforeEach(() => {
                    describeAnswers.Contact = { name: 'Contact', updateable: true, fields: [{ name: 'LastName', type: 'string', updateable: true, nameField: true }] };
                    searchQueries = [];
                    const getConnection = SalesforceOrgService.getConnection as jest.Mock;
                    const fakedConnection = getConnection.getMockImplementation()!;
                    getConnection.mockImplementation(async (...connectionArguments: unknown[]) => {
                        const connection = await fakedConnection(...connectionArguments);
                        const answerQuery = connection.query;
                        return { ...connection, query: async (soql: string) => { if ( / LIMIT 50$/.test(soql) ) { searchQueries.push(soql); } return await answerQuery(soql); } };
                    });
                });

                it('searches the org for records of the object a lookup points at, by the name field its describe names, and holds the answer on the host', async () => {

                    await openCockpitAndLoad();
                    await searchContacts('Old');

                    expect(searchQueries).toEqual(["SELECT Id, LastName FROM Contact WHERE LastName LIKE '%Old%' ORDER BY LastName LIMIT 50"]);
                    expect(contactSearches().at(-1)).toMatchObject({ objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c', parentObjectApiName: 'Contact',
                        records: [{ recordId: fakeRecordId('Contact', 0), name: 'Old 0' }, { recordId: fakeRecordId('Contact', 1), name: 'Old 1' }] });
                    expect(contactSearches().at(-1).failureText).toBeUndefined();

                });

                it('searches nothing for an object outside the load, a field that is no lookup, a stale render, or text too long', async () => {

                    await openCockpitAndLoad();
                    await searchContacts('Old', { objectApiName: 'Opportunity' });
                    await searchContacts('Old', { fieldApiName: 'Score__c' });
                    await searchContacts('Old', { renderSequence: -1 });
                    await searchContacts('x'.repeat(256));
                    await searchContacts(42);

                    expect(searchQueries).toEqual([]);
                    expect(postedNamed('adapterLookupSearch')).toEqual([]);

                });

                it('answers a search while the load\'s sandbox is not the org selected, so the panel stops waiting, and searches nothing', async () => {

                    await openCockpitAndLoad();
                    selectOrg(SANDBOX_ORG, false);
                    await searchContacts('Old');

                    expect(searchQueries).toEqual([]);
                    expect(contactSearches().at(-1)).toMatchObject({ fieldApiName: 'Contact__c', records: [],
                        failureText: `The records were loaded from ${SANDBOX_ORG.username}. Select that sandbox in Target Org Manager, then search again.` });

                });

                describe('step 1\'s quick start: one record searched for, then only the path to one object loaded', () => {

                    let allQueries: string[];
                    const quickSearch = (searchText: unknown = 'Ac', overrides: Record<string, unknown> = {}) => send({
                        command: 'searchAdapterQuickStart', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), parentObjectApiName: 'Account', searchText: searchText, ...overrides
                    });
                    const quickLoad = (recordIndex: unknown, objectApiName: unknown, overrides: Record<string, unknown> = {}) => send({
                        command: 'quickStartAdapterLoad', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), parentObjectApiName: 'Account', recordIndex: recordIndex, objectApiName: objectApiName, ...overrides
                    });
                    const openCockpit = async () => {
                        await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, workspaceState);
                        await receivedMessageHandler({ command: 'ready' });
                        await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
                        selectOrg(SANDBOX_ORG);
                    };

                    beforeEach(() => {
                        accountNames = ['Acme', 'Acorn', 'Ace'];
                        describeAnswers.Account = { name: 'Account', updateable: true, fields: [{ name: 'Name', type: 'string', updateable: true, nameField: true }, { name: 'Legacy_Code__c', type: 'string', updateable: true }] };
                        allQueries = [];
                        const getConnection = SalesforceOrgService.getConnection as jest.Mock;
                        const fakedConnection = getConnection.getMockImplementation()!;
                        getConnection.mockImplementation(async (...connectionArguments: unknown[]) => {
                            const connection = await fakedConnection(...connectionArguments);
                            return { ...connection, query: async (soql: string) => { if ( !/FROM Organization/.test(soql) ) { allQueries.push(soql); } return await connection.query(soql); } };
                        });
                    });

                    it('searches the parent object in the sandbox selected with nothing loaded, and holds the answer for the pick', async () => {

                        await openCockpit();
                        await quickSearch('Ac');

                        expect(allQueries).toEqual(["SELECT Id, Name FROM Account WHERE Name LIKE '%Ac%' ORDER BY Name LIMIT 50"]);
                        expect(postedNamed('adapterQuickStartSearch').at(-1)).toMatchObject({ treeKey: ACCOUNT_TREE_KEY, parentObjectApiName: 'Account',
                            records: [{ recordId: fakeRecordId('Account', 0), name: 'Acme' }, { recordId: fakeRecordId('Account', 1), name: 'Acorn' }, { recordId: fakeRecordId('Account', 2), name: 'Ace' }] });
                        expect(RecipeCockpitAdapterState.heldQuickStartSearch?.orgUsername).toBe(SANDBOX_ORG.username);

                    });

                    it('answers a search with why when no sandbox is selected, and searches nothing for a parent the card does not list, a stale render or text too long', async () => {

                        await openCockpit();
                        await quickSearch('Ac', { parentObjectApiName: 'Opportunity' });
                        await quickSearch('Ac', { renderSequence: -1 });
                        await quickSearch('x'.repeat(256));
                        expect(postedNamed('adapterQuickStartSearch')).toEqual([]);

                        selectOrg(SANDBOX_ORG, false);
                        await quickSearch('Ac');

                        expect(allQueries).toEqual([]);
                        expect(postedNamed('adapterQuickStartSearch').at(-1)).toMatchObject({ records: [],
                            failureText: 'Select a sandbox or scratch org in Target Org Manager, then search again: the Treecipe Adapter reads only from one.' });

                    });

                    it('loads the record picked by index under the host\'s WHERE and only the objects down to the one asked about, then opens its Generate new records', async () => {

                        await openCockpit();
                        await quickSearch('Ac');
                        allQueries = [];
                        await quickLoad(1, 'Contact');

                        expect(allQueries.filter(soql => !/LIMIT 50$/.test(soql)).map(soql => /FROM (\w+)/.exec(soql)![1])).toEqual(['Account', 'Contact']);
                        expect(allQueries.find(soql => /FROM Account /.test(soql))).toContain(`WHERE Id = '${fakeRecordId('Account', 1)}'`);
                        expect(loadedObject('OtherChildObject__c')).toMatchObject({ recordCount: 0, skippedReason: RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON });
                        expect(loadedObject('Contact').newRecordsParents).toEqual([{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 3, isParentRead: true }]);
                        expect(postedNamed('updaterRecords').at(-1).prerequisiteGraph.objects.find((graphObject: any) => graphObject.objectApiName === 'OtherChildObject__c').loadState).toBe('notInLoad');
                        expect(postedNamed('adapterQuickStartReady')).toEqual([{ command: 'adapterQuickStartReady', renderSequence: lastRenderSequence(), treeKey: ACCOUNT_TREE_KEY,
                            parentObjectApiName: 'Account', objectApiName: 'Contact', parentWhereClause: `Id = '${fakeRecordId('Account', 1)}'` }]);

                    });

                    it('refuses a pick that is not an index of the last search in the org selected, or an object not under the parent, and loads nothing', async () => {

                        await openCockpit();
                        await quickLoad(0, 'Contact');
                        await quickSearch('Ac');
                        allQueries = [];
                        await quickLoad(fakeRecordId('Account', 0), 'Contact');
                        await quickLoad(3, 'Contact');
                        await quickLoad(0, 'Account');
                        await quickLoad(0, 'Lead');
                        selectOrg({ ...SANDBOX_ORG, username: 'other@example.com.qa' });
                        await quickLoad(0, 'Contact');

                        expect(allQueries).toEqual([]);
                        expect(postedNamed('adapterQuickStartReady')).toEqual([]);
                        expect(warnings().filter(warningText => warningText === RECIPE_COCKPIT_UPDATER_QUICK_START_STALE_REFUSAL)).toHaveLength(6);
                        expect(postedNamed('updaterLoadState').at(-1)).toMatchObject({ isRunning: false, treeKey: ACCOUNT_TREE_KEY });

                    });

                    it('answers a search while another runs with why, and searches nothing', async () => {

                        await openCockpit();
                        RecipeCockpitAdapterRecordSearch.isSearchInFlight = true;
                        try {
                            await quickSearch('Ac');
                        } finally {
                            RecipeCockpitAdapterRecordSearch.isSearchInFlight = false;
                        }

                        expect(allQueries).toEqual([]);
                        expect(postedNamed('adapterQuickStartSearch').at(-1)).toMatchObject({ records: [], failureText: RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_BUSY_TEXT });

                    });

                    it('opens no Generate new records when the load of the record picked cannot reach the org', async () => {

                        await openCockpit();
                        await quickSearch('Ac');
                        (SalesforceOrgService.getConnection as jest.Mock).mockRejectedValue(new Error('INVALID_SESSION_ID'));
                        await quickLoad(0, 'Contact');

                        expect(postedNamed('adapterQuickStartReady')).toEqual([]);
                        expect(postedNamed('updaterLoadState').at(-1)).toMatchObject({ isRunning: false, treeKey: ACCOUNT_TREE_KEY });

                    });

                });

                it('takes the records ticked as indexes of the last search, never an Id the panel names, and clears them with none ticked', async () => {

                    await openCockpitAndLoad();
                    await chooseContacts([0]);
                    expect(postedNamed('adapterLookupChoices')).toEqual([]);

                    await searchContacts('Old');
                    await chooseContacts([fakeRecordId('Contact', 0)]);
                    await chooseContacts([2]);
                    expect(postedNamed('adapterLookupChoices')).toEqual([]);

                    await chooseContacts([1, 0]);
                    expect(postedNamed('adapterLookupChoices').at(-1).choices).toEqual([{ objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c', parentObjectApiName: 'Contact',
                        records: [{ recordId: fakeRecordId('Contact', 1), name: 'Old 1' }, { recordId: fakeRecordId('Contact', 0), name: 'Old 0' }] }]);
                    expect(panelState().adapterLookupChoicesMessage).toEqual(postedNamed('adapterLookupChoices').at(-1));

                    await chooseContacts([]);
                    expect(postedNamed('adapterLookupChoices').at(-1).choices).toEqual([]);

                });

                it('generates the records under the chosen records, N per chosen record, with no prerequisite and no backend run for the parent, naming the source in the confirmation', async () => {

                    await openCockpitAndLoad();
                    await searchContacts('Old');
                    await chooseContacts([0, 1]);
                    await generate('OtherChildObject__c', 3, [], { prerequisites: [], lookupSources: { Contact__c: 'chosen' } });

                    expect(confirmations()).toHaveLength(1);
                    expect(confirmations()[0][0]).toBe('Generate 6 new OtherChildObject__c records?');
                    expect(confirmations()[0][1].detail).toContain('Contact__c -- the Id of a chosen Contact record: Old 0, Old 1');
                    expect(confirmations()[0][1].detail).toContain('Parents of OtherChildObject__c · 1\n  Contact__c → Contact -- Choose existing records: Old 0, Old 1');
                    // NOTHING IS CREATED BEFORE IT, SO THE CONFIRMATION SPEAKS OF NO ORDER
                    expect(confirmations()[0][1].detail).not.toContain('parents first');
                    expect(backendRuns()).toEqual([]);

                    const held = heldNewRecords('OtherChildObject__c')!;
                    expect(held.prerequisiteRun!.steps).toEqual([]);
                    expect(held.prerequisiteRun!.objectLookups).toEqual([{ fieldApiName: 'Contact__c', parentObjectApiName: 'Contact', isNewParent: false,
                        chosenParents: [{ recordId: fakeRecordId('Contact', 0), name: 'Old 0' }, { recordId: fakeRecordId('Contact', 1), name: 'Old 1' }] }]);
                    expect(held.records.map(record => record.Contact__c)).toEqual([0, 0, 0, 1, 1, 1].map(recordIndex => fakeRecordId('Contact', recordIndex)));

                });

                it('generates nothing for a lookup set to chosen records when none is chosen, or for a source its offer does not have', async () => {

                    await openCockpitAndLoad();
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [], lookupSources: { Contact__c: 'chosen' } });
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [], lookupSources: { Contact__c: 'everything' } });
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [], lookupSources: 'chosen' });

                    expect(confirmations()).toEqual([]);
                    expect(heldNewRecords('OtherChildObject__c')).toBeUndefined();

                });

                it('answers a search it cannot make with why, never quoting the org: one already running, an org it cannot reach, an object it cannot describe, no name field, a refused query', async () => {

                    await openCockpitAndLoad();
                    const failureTextOf = () => postedNamed('adapterLookupSearch').at(-1).failureText;

                    RecipeCockpitAdapterRecordSearch.isSearchInFlight = true;
                    await searchContacts('Old');
                    expect(failureTextOf()).toBe(RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_BUSY_TEXT);
                    RecipeCockpitAdapterRecordSearch.isSearchInFlight = false;

                    const getConnection = SalesforceOrgService.getConnection as jest.Mock;
                    const workingConnection = getConnection.getMockImplementation()!;
                    getConnection.mockImplementationOnce(async () => { throw new Error('INVALID_SESSION_ID token=secret'); });
                    await searchContacts('Old');
                    expect(failureTextOf()).toBe('qa@example.com.qa could not be connected to. Check its authorization in Target Org Manager, then search again.');

                    describeAnswers.Contact = { name: 'Contact', updateable: true, fields: [{ name: 'LastName', type: 'string', updateable: true }] };
                    SalesforceOrgService.clearDescribeCache();
                    await searchContacts('Old');
                    expect(failureTextOf()).toBe(`Contact ${RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_NO_NAME_TEXT}`);

                    delete describeAnswers.Contact;
                    SalesforceOrgService.clearDescribeCache();
                    await searchContacts('Old');
                    expect(failureTextOf()).toBe('Contact could not be described in qa@example.com.qa, so its records cannot be searched.');

                    describeAnswers.Contact = { name: 'Contact', updateable: true, fields: [{ name: 'LastName', type: 'string', updateable: true, nameField: true }] };
                    SalesforceOrgService.clearDescribeCache();
                    getConnection.mockImplementation(async (...connectionArguments: unknown[]) => {
                        const connection = await workingConnection(...connectionArguments);
                        return { ...connection, query: async (soql: string) => { if ( / LIMIT 50$/.test(soql) ) { throw new Error('INVALID_FIELD secret'); } return await connection.query(soql); } };
                    });
                    await searchContacts('Old');
                    expect(failureTextOf()).toBe('qa@example.com.qa refused the search of Contact records. Check that you can read Contact, then search again.');
                    expect(postedNamed('adapterLookupSearch').every(searchMessage => searchMessage.records.length === 0)).toBe(true);

                });

                it('refuses a source the lookup does not offer, and says why when chosen records are missing', async () => {

                    recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                    await openCockpitAndLoad();
                    // NO Contact WAS LOADED, SO "Loaded records" IS NO SOURCE OF Contact__c
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [], lookupSources: { Contact__c: 'loaded' } });
                    expect(warnings()).toEqual([]);

                    await generate('OtherChildObject__c', 1, [], { prerequisites: [], lookupSources: { Contact__c: 'chosen' } });
                    expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: OtherChildObject__c.Contact__c is set to Choose existing records, and no Contact record is chosen. Search for one and tick it, or pick another source.');
                    expect(confirmations()).toEqual([]);

                });

                describe('the Under and Parents of each object created first (#838)', () => {

                    const searchAccounts = () => send(lookupMessage('searchAdapterLookupRecords', { objectApiName: 'Contact', fieldApiName: 'AccountId', searchText: 'Ac' }));
                    const chooseAccounts = (recordIndexes: number[]) => send(lookupMessage('chooseAdapterLookupRecords', { objectApiName: 'Contact', fieldApiName: 'AccountId', recordIndexes: recordIndexes }));

                    beforeEach(() => {
                        recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                        accountNames = ['Acme', 'Acorn', 'Ace'];
                        describeAnswers.Account = { name: 'Account', updateable: true, fields: [{ name: 'Name', type: 'string', updateable: true, nameField: true }] };
                    });

                    it('refuses step choices for an object the chain does not create first, a source or Under its step does not offer, or of another shape, without a word', async () => {

                        await openCockpitAndLoad();
                        const generateWithChoices = (stepChoices: unknown) => generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }], lookupSources: {}, stepChoices: stepChoices });

                        // Account IS THE OBJECT STEP 1 LOADS: NO NEW ONE IS OFFERED
                        await generateWithChoices({ Contact: { lookupSources: { AccountId: 'createNew' } } });
                        await generateWithChoices({ Contact: { underLookupFieldApiName: 'OwnerId', lookupSources: {} } });
                        await generateWithChoices({ Account: { lookupSources: {} } });
                        await generateWithChoices({ Contact: { lookupSources: { AccountId: 'everything' } } });
                        await generateWithChoices('Contact');
                        // STEP CHOICES COME ONLY BESIDE THE OBJECT'S OWN SOURCES
                        await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }], stepChoices: { Contact: { lookupSources: {} } } });

                        expect(confirmations()).toEqual([]);
                        expect(warnings()).toEqual([]);
                        expect(generateSpy).not.toHaveBeenCalled();

                    });

                    it('creates a prerequisite under the records chosen for its lookup, N per chosen record, naming its parent and count in the confirmation', async () => {

                        await openCockpitAndLoad();
                        await searchAccounts();
                        expect(postedNamed('adapterLookupSearch').at(-1)).toMatchObject({ objectApiName: 'Contact', fieldApiName: 'AccountId', parentObjectApiName: 'Account' });
                        await chooseAccounts([2]);
                        await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 2 }], lookupSources: {},
                            stepChoices: { Contact: { underLookupFieldApiName: 'AccountId', lookupSources: { AccountId: 'chosen' } } } });

                        expect(confirmations()).toHaveLength(1);
                        expect(confirmations()[0][0]).toBe('Generate 4 new records of 2 objects: OtherChildObject__c and the records it needs first?');
                        expect(confirmations()[0][1].detail).toContain('2 Contact records, 2 per chosen Account record under AccountId');
                        expect(confirmations()[0][1].detail).toContain('2 OtherChildObject__c records, 1 per new Contact record under Contact__c');
                        expect(confirmations()[0][1].detail).toContain('Parents of Contact · 1\n  AccountId → Account -- Choose existing records: Ace');

                        const held = heldNewRecords('OtherChildObject__c')!;
                        expect(held.prerequisiteRun!.steps.map(step => [step.objectApiName, step.lookups])).toEqual([
                            ['Contact', [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account', isNewParent: false, chosenParents: [{ recordId: fakeRecordId('Account', 2), name: 'Ace' }] }]]
                        ]);
                        expect(held.prerequisiteRun!.steps[0].records.map(record => record.AccountId)).toEqual([fakeRecordId('Account', 2), fakeRecordId('Account', 2)]);

                    });

                    it('holds the run\'s total to the limit again when the records counted at the run come to more than the router counted', async () => {

                        await openCockpitAndLoad();
                        await searchAccounts();
                        await chooseAccounts([2]);
                        // THE ROUTER COUNTS FIRST; MORE RECORDS CHOSEN BEFORE THE RUN PLANS AGAIN WOULD MULTIPLY A STEP'S RECORDS
                        const planRecordCounts = RecipeCockpitNewRecordPrerequisites.planRecordCounts.bind(RecipeCockpitNewRecordPrerequisites);
                        let planCallCount = 0;
                        jest.spyOn(RecipeCockpitNewRecordPrerequisites, 'planRecordCounts').mockImplementation((...planArguments) => {
                            planCallCount += 1;
                            const stepCounts = planRecordCounts(...planArguments);
                            return planCallCount === 1 || !stepCounts ? stepCounts : stepCounts.map(stepCount => ({ ...stepCount, recordCount: RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT }));
                        });
                        await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 2 }], lookupSources: {},
                            stepChoices: { Contact: { underLookupFieldApiName: 'AccountId', lookupSources: { AccountId: 'chosen' } } } });

                        expect(planCallCount).toBeGreaterThan(1);
                        expect(warnings().at(-1)).toContain('no longer the ones counted');
                        expect(confirmations()).toEqual([]);
                        expect(heldNewRecords('OtherChildObject__c')).toBeUndefined();

                    });

                    it('refuses with the rule\'s reason a step set to chosen records with none chosen', async () => {

                        await openCockpitAndLoad();
                        await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }], lookupSources: {}, stepChoices: { Contact: { lookupSources: { AccountId: 'chosen' } } } });

                        expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: Contact.AccountId is set to Choose existing records, and no Account record is chosen. Search for one and tick it, or pick another source.');
                        expect(confirmations()).toEqual([]);

                    });

                });

                it('forgets the search and the chosen records when the records are loaded again', async () => {

                    await openCockpitAndLoad();
                    await searchContacts('Old');
                    await chooseContacts([0]);
                    await send({ command: 'loadUpdaterRecords', parentObjectApiName: 'Account', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(),
                        objects: [{ objectApiName: 'Account', whereClause: '' }, { objectApiName: 'Contact', whereClause: '' }, { objectApiName: 'OtherChildObject__c', whereClause: '' }] });

                    expect(RecipeCockpitAdapterState.heldLookupSearch).toBeUndefined();
                    expect(RecipeCockpitAdapterState.heldChosenLookupRecords).toBeUndefined();
                    expect(panelState().adapterLookupChoicesMessage).toBeUndefined();

                });

            });

            /*
                "Tag with parent name" (#820): OtherChildObject__c is given a Name line in this copy
                of the workspace, read from the recipe file as Account.Name is in most projects, so
                it can be tagged. Contact's Name is the read-only compound of FirstName and LastName,
                so it is not, though its new records pass the tag down to theirs.
            */
            const giveOtherChildObjectAName = (nameValue = '${{fake.Word}}') => {
                const recipePath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', 'recipe-2026-09-20T10-00-00', ACCOUNT_TREE_KEY, `recipe--${ACCOUNT_TREE_KEY}-2026-09-20T10-00-00.yml`);
                fs.writeFileSync(recipePath, fs.readFileSync(recipePath, 'utf8').replace('    Score__c:', `    Name: ${nameValue}\n    Score__c:`));
                describeAnswers.OtherChildObject__c = { name: 'OtherChildObject__c', updateable: true, fields: [{ name: 'Name', type: 'string', updateable: true, createable: true }] };
            };
            const confirmationDetail = (): string => confirmations()[0][1].detail;
            const TAGGED_LINE = (objectApiNames: string) => `  Tagged: ${objectApiNames} -- each Name starts with the Name of the loaded Account record it sits under, cut to the Name's length`;
            const loadAccountsAndContacts = async () => {
                accountNames = ['Acme Corp', 'Globex', 'Initech'];
                isContactLinkedToAccount = true;
                giveOtherChildObjectAName();
                await openCockpitAndLoad();
            };

            it('tags nothing and says nothing of a tag when the box is not ticked: the records are as before (#820)', async () => {

                await loadAccountsAndContacts();
                await generate('OtherChildObject__c', 1, []);

                expect(confirmationDetail()).not.toContain('Tag with parent name');
                expect(heldNewRecords('OtherChildObject__c')!.records.map(record => record.Name)).toEqual([undefined, undefined]);
                expect(heldNewRecords('OtherChildObject__c')!.columnFieldApiNames).toEqual(['Contact__c']);

            });

            it('starts each new record\'s Name with its loaded top parent\'s Name, walking up through the loaded parent, after the recipe\'s own Name (#820)', async () => {

                await loadAccountsAndContacts();
                await generate('OtherChildObject__c', 1, [], { tagWithParentName: true });

                expect(heldNewRecords('OtherChildObject__c')!.records.map(record => record.Name)).toEqual(['Acme Corp – Name-new-0', 'Globex – Name-new-1']);
                expect(backendRuns()).toEqual([expect.objectContaining({ objectApiName: 'OtherChildObject__c', fields: [expect.objectContaining({ fieldApiName: 'Name' })] })]);
                expect(confirmationDetail()).toContain('  Name -- recipe expression: ${{fake.Word}}, after the Name of the loaded Account record it sits under');
                expect(confirmationDetail()).toContain(`Tag with parent name · 1\n${TAGGED_LINE('OtherChildObject__c')}`);
                expect(lastNewRecords().columns).toEqual(['Contact__c', 'Name']);
                // THE TAG IS NO RECIPE VALUE: THE ADAPTED RECIPE KEEPS THE FIELD'S OWN EXPRESSION
                expect(heldNewRecords('OtherChildObject__c')!.adaptedRecipeFields.find(adaptedField => adaptedField.fieldApiName === 'Name')!.valueText).not.toContain('Acme');

            });

            it('fills a Name the recipe has nothing to generate from with the tag alone (#820)', async () => {

                accountNames = ['Acme Corp', 'Globex', 'Initech'];
                isContactLinkedToAccount = true;
                giveOtherChildObjectAName('### TODO -- NO VALUE');
                await openCockpitAndLoad();
                await generate('OtherChildObject__c', 1, [], { tagWithParentName: true });

                expect(heldNewRecords('OtherChildObject__c')!.records.map(record => record.Name)).toEqual(['Acme Corp', 'Globex']);
                expect(heldNewRecords('OtherChildObject__c')!.columnFieldApiNames).toEqual(['Contact__c', 'Name']);
                expect(confirmationDetail()).toContain('  Name -- the Name of the loaded Account record it sits under');

            });

            it('leaves a Name only the tag fills out of the sent fields when a loaded parent has no Name, so the insert\'s required-field check still stops it (#820)', async () => {

                accountNames = ['Acme Corp', 42, 'Initech'];
                isContactLinkedToAccount = true;
                giveOtherChildObjectAName('### TODO -- NO VALUE');
                await openCockpitAndLoad();
                await generate('OtherChildObject__c', 1, [], { tagWithParentName: true });

                expect(heldNewRecords('OtherChildObject__c')!.records.map(record => record.Name)).toEqual(['Acme Corp', undefined]);
                expect(heldNewRecords('OtherChildObject__c')!.columnFieldApiNames).toEqual(['Contact__c']);

            });

            it('does not tag an object whose Name is read only, and the confirmation says why (#820)', async () => {

                accountNames = ['Acme Corp', 'Globex', 'Initech'];
                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }], { tagWithParentName: true });

                expect(confirmationDetail()).toContain(`Tag with parent name · 0\n${TAGGED_LINE('none')}\n  Not tagged: Contact -- its Name is read only, made from FirstName and LastName`);
                expect(heldNewRecords('Contact')!.records.every(record => record.Name === undefined)).toBe(true);

            });

            it('does not tag an object the recipe writes no Name for (#820)', async () => {

                accountNames = ['Acme Corp', 'Globex', 'Initech'];
                isContactLinkedToAccount = true;
                await openCockpitAndLoad();
                await generate('OtherChildObject__c', 1, [], { tagWithParentName: true });

                expect(confirmationDetail()).toContain('  Not tagged: OtherChildObject__c -- the recipe has no Name field for it');
                expect(heldNewRecords('OtherChildObject__c')!.records.every(record => record.Name === undefined)).toBe(true);

            });

            it('passes the tag down a chain through a new parent that is not tagged itself, keeps org text one line of plain text, and says which loaded parents have no Name (#820)', async () => {

                recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                accountNames = ['Acme Corp', 42, '  Line\u2028Break\n${{ evil }}  '];
                giveOtherChildObjectAName();
                await openCockpitAndLoad();
                await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }], tagWithParentName: true });

                expect(heldNewRecords('OtherChildObject__c')!.records.map(record => record.Name)).toEqual(['Acme Corp – Name-new-0', 'Name-new-1', 'Line Break ${{ evil }} – Name-new-2']);
                expect(heldNewRecords('OtherChildObject__c')!.prerequisiteRun!.steps[0].records.every(record => record.Name === undefined)).toBe(true);
                expect(confirmationDetail()).toContain([
                    TAGGED_LINE('OtherChildObject__c'),
                    '  Not tagged: Contact -- its Name is read only, made from FirstName and LastName',
                    '  1 of the 3 loaded Account records have no Name the load read: the records under them are not tagged'
                ].join('\n'));

            });

            it('does not tag an object whose Name the recipe marks read only, such as an auto number (#820)', async () => {

                accountNames = ['Acme Corp', 'Globex', 'Initech'];
                isContactLinkedToAccount = true;
                giveOtherChildObjectAName('READ ONLY -- auto number');
                await openCockpitAndLoad();
                await generate('OtherChildObject__c', 1, [], { tagWithParentName: true });

                expect(confirmationDetail()).toMatch(/ {2}Not tagged: OtherChildObject__c -- its Name cannot be set: .*auto number/);
                expect(heldNewRecords('OtherChildObject__c')!.records.every(record => record.Name === undefined)).toBe(true);

            });

            it.each(['faker-js', 'snowfakery'] as const)('tags the records %s generates the same way, after the backend has run (#820)', async fakerService => {

                jest.spyOn(RecipeCockpitService, 'readTreeFakerService').mockReturnValue(fakerService);
                await loadAccountsAndContacts();
                await generate('OtherChildObject__c', 1, [], { tagWithParentName: true });

                expect(backendRuns()[0].fakerService).toBe(fakerService);
                expect(heldNewRecords('OtherChildObject__c')!.records.map(record => record.Name)).toEqual(['Acme Corp – Name-new-0', 'Globex – Name-new-1']);

            });

            it('refuses a tag that is not true or false, and generates nothing (#820)', async () => {

                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }], { tagWithParentName: 'yes' });

                expect(generateSpy).not.toHaveBeenCalled();
                expect(heldNewRecords('Contact')).toBeUndefined();

            });

            /*
                A prerequisite always carries the fields its metadata requires (#809). Contact.LastName is
                on Salesforce's own required list. With no field file in the project it is a row read from
                the recipe file, which the record table locks: as Account.Name is in most projects.
            */
            describe('a prerequisite\'s required fields (#809)', () => {

                const wrapperPath = () => path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', 'recipe-2026-09-20T10-00-00', 'treecipeObjectsWrapper-2026-09-20T10-00-00.json');
                const recipePath = () => path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', 'recipe-2026-09-20T10-00-00', ACCOUNT_TREE_KEY, `recipe--${ACCOUNT_TREE_KEY}-2026-09-20T10-00-00.yml`);
                const rewriteFile = (filePath: string, rewrite: (fileText: string) => string) => fs.writeFileSync(filePath, rewrite(fs.readFileSync(filePath, 'utf8')));
                const leaveLastNameOutOfTheProject = () => rewriteFile(wrapperPath(), wrapperText => {
                    const wrapper = JSON.parse(wrapperText);
                    const contact = ( wrapper.ObjectToObjectInfoMap ?? wrapper ).Contact;
                    contact.Fields = contact.Fields.filter((field: any) => field.fieldName !== 'LastName');
                    return JSON.stringify(wrapper);
                });
                const generateChildWithContacts = async () => {
                    recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                    describeAnswers.Contact = { name: 'Contact', updateable: true, fields: [{ name: 'LastName', type: 'string', updateable: true, createable: true }, { name: 'AccountId', type: 'reference', updateable: true, createable: true }] };
                    await openCockpitAndLoad();
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }] });
                };

                // #837: THE SAME FIELD ON THE OBJECT THE READER GENERATES, WHERE ITS BOX IS TICKED AND ITS VALUE TYPED
                const describeContactLastName = (lastNameField: Record<string, unknown>) => {
                    describeAnswers.Contact = { name: 'Contact', updateable: true, fields: [{ name: 'LastName', type: 'string', length: 80, updateable: true, ...lastNameField }, { name: 'AccountId', type: 'reference', updateable: true, createable: true }] };
                };

                it.each(['faker-js', 'snowfakery'] as const)('generates a ticked field read only from the recipe file, and takes a value typed for it, in a %s recipe (#837)', async fakerService => {

                    jest.spyOn(RecipeCockpitService, 'readTreeFakerService').mockReturnValue(fakerService);
                    leaveLastNameOutOfTheProject();
                    describeContactLastName({ createable: true });
                    await openCockpitAndLoad();

                    await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);
                    expect(backendRuns().at(-1)).toMatchObject({ fakerService: fakerService, objectApiName: 'Contact', fields: [expect.objectContaining({ fieldApiName: 'LastName' })] });
                    expect(heldNewRecords('Contact')!.columnFieldApiNames).toContain('LastName');

                    await generate('Contact', 1, [{ fieldApiName: 'LastName', value: 'Okafor' }]);
                    expect(heldNewRecords('Contact')!.records.every(record => record.LastName === 'Okafor')).toBe(true);
                    expect(warnings()).toEqual([]);

                });

                it('holds a value typed for it to the size the org describes (#837)', async () => {

                    leaveLastNameOutOfTheProject();
                    describeContactLastName({ createable: true });
                    await openCockpitAndLoad();
                    await generate('Contact', 1, [{ fieldApiName: 'LastName', value: 'x'.repeat(81) }]);

                    expect(warnings()).toHaveLength(1);
                    expect(warnings()[0]).toContain('Contact.LastName');
                    expect(heldNewRecords('Contact')).toBeUndefined();

                });

                it('refuses it as any locked field is refused when the org does not let this user set it on a new record (#837)', async () => {

                    leaveLastNameOutOfTheProject();
                    describeContactLastName({ createable: false });
                    await openCockpitAndLoad();
                    await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);

                    expect(loadedObject('Contact').describedRecipeFields).toEqual([expect.objectContaining({ fieldApiName: 'LastName', newRecordLockReason: RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON })]);
                    expect(warnings()).toEqual(['No new Contact records were generated: Contact.LastName cannot be filled: it was not read from the org, or it is a field the Adapter does not set. Untick it.']);
                    expect(generateSpy).not.toHaveBeenCalled();

                });

                it('fills a required field read only from the recipe file with the recipe\'s own expression, and shows it in the confirmation and the preview', async () => {

                    leaveLastNameOutOfTheProject();
                    await generateChildWithContacts();

                    // THE RECORD TABLE TYPES IT FROM THE LOAD'S DESCRIBE (#837)
                    expect(loadedObject('Contact').columnEdits[loadedObject('Contact').columns.indexOf('LastName')]).toEqual({ canGenerate: true, fieldType: 'Text' });

                    expect(confirmations()[0][1].detail).toContain('LastName -- ');
                    expect(backendRuns()).toEqual([expect.objectContaining({ objectApiName: 'Contact', valueCount: 3, fields: [expect.objectContaining({ fieldApiName: 'LastName', valueText: expect.stringContaining('fake.LastName') })] })]);

                    const contactStep = heldNewRecords('OtherChildObject__c')!.prerequisiteRun!.steps[0];
                    expect(contactStep.columnFieldApiNames).toEqual(['AccountId', 'LastName']);
                    expect(contactStep.records.map(record => record.LastName)).toEqual(['LastName-new-0', 'LastName-new-1', 'LastName-new-2']);
                    expect(lastNewRecords().prerequisites[0].columns).toEqual(['AccountId', 'LastName']);

                });

                it('refuses before the confirmation when a required field has no faker value, naming the object, the field and what to do, and holds nothing', async () => {

                    leaveLastNameOutOfTheProject();
                    rewriteFile(recipePath(), recipeText => recipeText.replace('LastName: ${{fake.LastName}}', 'LastName: ### TODO -- NO VALUE YET'));
                    await generateChildWithContacts();

                    expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: Contact.LastName is required and its recipe has no faker value to generate from. Give it one on the Treecipe tab or in the recipe file, then load the records again.');
                    expect(confirmations()).toEqual([]);
                    expect(generateSpy).not.toHaveBeenCalled();
                    expect(heldNewRecords('OtherChildObject__c')).toBeUndefined();

                });

                it('does not put back a required field the load left out because the org does not describe it', async () => {

                    leaveLastNameOutOfTheProject();
                    recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                    describeAnswers.Contact = { name: 'Contact', updateable: true, fields: [{ name: 'AccountId', type: 'reference', updateable: true }] };
                    await openCockpitAndLoad();
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }] });

                    expect(heldNewRecords('OtherChildObject__c')!.prerequisiteRun!.steps[0].columnFieldApiNames).toEqual(['AccountId']);

                });

                it('leaves the object asked about with the fields the reader ticked, and no others', async () => {

                    leaveLastNameOutOfTheProject();
                    recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                    await openCockpitAndLoad();
                    await generate('Contact', 1, []);

                    expect(heldNewRecords('Contact')!.columnFieldApiNames).toEqual(['AccountId']);

                });

            });

            it('refuses counts for other objects than the chain\'s, a count that is no whole number, a lookup the chain does not offer, and counts for an object that needs none (#751)', async () => {

                recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                await openCockpitAndLoad();

                await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Account', countPerParent: 1 }] });
                expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: OtherChildObject__c needs records the last load does not have. Create them first, in this order: Contact · 0 loaded.');
                await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1.5 }] });
                expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: the count of each object to create first must be a whole number of one or more.');
                await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 20000 }] });
                expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: 120000 records in all, OtherChildObject__c and the objects to create first, is more than the 50000 one run generates.');

                const warningCount = warnings().length;
                await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }], optionalLookupKeys: ['OtherChildObject__c.Nothing__c'] });
                await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }], optionalLookupKeys: 'OtherChildObject__c.Contact__c' });
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }], { prerequisites: [{ objectApiName: 'Account', countPerParent: 1 }] });
                expect(warnings()).toHaveLength(warningCount);

                expect(confirmations()).toEqual([]);
                expect(generateSpy).not.toHaveBeenCalled();
                expect(RecipeCockpitAdapterState.heldUpdaterNewRecords).toBeUndefined();

            });

            describe('a chain that does not finish keeps none of its records (#751)', () => {

                const generateChain = async () => {
                    recordCountByObject = { Account: 3, Contact: 0, OtherChildObject__c: 0 };
                    await openCockpitAndLoad();
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }] });
                };
                const expectNothingKept = () => {
                    expect(RecipeCockpitAdapterState.heldUpdaterNewRecords).toBeUndefined();
                    expect(postedNamed('updaterNewRecords')).toEqual([]);
                    expect((RecipeCockpitAdapterState as any).isUpdaterLoadInFlight).toBe(false);
                };

                it('asks nothing of the backend when the confirmation is not answered Generate records', async () => {

                    confirmationAnswers = {};
                    await generateChain();

                    expect(generateSpy).not.toHaveBeenCalled();
                    expectNothingKept();

                });

                it('names the object the backend refused, and the one it answered another number of records for', async () => {

                    generateSpy.mockResolvedValueOnce({ refusal: 'snowfakery is not installed.' });
                    await generateChain();
                    expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: Contact could not be generated. snowfakery is not installed.');

                    generateSpy.mockResolvedValueOnce({ records: [{ LastName: 'Only one' }] });
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }] });
                    expect(warnings().at(-1)).toBe('No new OtherChildObject__c records were generated: snowfakery generated 1 Contact records where 3 were asked for.');

                    expectNothingKept();

                });

                it('says so when it is cancelled, and when the model on screen changed while it ran', async () => {

                    generateSpy.mockResolvedValueOnce({ isCancelled: true });
                    await generateChain();
                    expect(warnings().at(-1)).toBe('Generating the new OtherChildObject__c records and the records they need first was cancelled, so none were kept.');

                    generateSpy.mockImplementationOnce(async (_hub: unknown, _fakerService: unknown, objectApiName: string, valueCount: number) => {
                        panelState().recipeDataMessage = { ...panelState().recipeDataMessage! };
                        return { records: Array.from({ length: valueCount }, () => ({ attributes: { type: objectApiName }, LastName: 'New' })) };
                    });
                    await generate('OtherChildObject__c', 1, [], { prerequisites: [{ objectApiName: 'Contact', countPerParent: 1 }] });
                    expect(warnings().at(-1)).toBe('The new OtherChildObject__c records were not kept: the run on screen or its records changed while they were generated. Generate them again.');

                    expectNothingKept();

                });

            });

            it('refuses a typed value its field cannot take, and a ticked field with no expression and nothing typed, naming the field', async () => {

                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName', value: 'Contact_NickName' }]);

                expect(warnings().at(-1)).toMatch(/^No new Contact records were generated: Contact\.LastName: "Contact_NickName" is a nickname in this recipe/);
                expect(generateSpy).not.toHaveBeenCalled();

            });

            it('refuses a run that answers another number of records than asked for, and keeps none', async () => {

                await openCockpitAndLoad();
                generateSpy.mockResolvedValue({ records: [{ LastName: 'Only one' }] });
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);

                expect(warnings()).toEqual(['No new Contact records were generated: snowfakery generated 1 records where 3 were asked for.']);
                expect(heldNewRecords('Contact')).toBeUndefined();

            });

            it('says why when the backend refuses, and gives the run lock back', async () => {

                await openCockpitAndLoad();
                generateSpy.mockResolvedValue({ refusal: 'snowfakery is not installed.' });
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);

                expect(warnings()).toEqual(['No new Contact records were generated: snowfakery is not installed.']);
                expect((RecipeCockpitAdapterState as any).isUpdaterLoadInFlight).toBe(false);
                // THE STATE NAMES THE OBJECT, SO A REOPENED PANEL KNOWS WHOSE BUTTON IS RUNNING
                expect(postedNamed('updaterLoadState').map(stateMessage => [stateMessage.isRunning, stateMessage.runKind, stateMessage.objectApiName]).slice(-2)).toEqual([[true, 'generateNew', 'Contact'], [false, 'generateNew', 'Contact']]);

            });

        });

        describe('the preview\'s pages and what lets the records go', () => {

            const pageMessage = (pageIndex: unknown, overrides: Record<string, unknown> = {}) => ({ command: 'loadUpdaterNewRecordsPage', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Contact', pageIndex: pageIndex, ...overrides });

            it('cuts each page of 50 from the records held, and answers only for a page they have', async () => {

                await openCockpitAndLoad();
                await generate('Contact', 40, [{ fieldApiName: 'LastName' }]);

                expect(lastNewRecords()).toMatchObject({ recordCount: 120, pageCount: 3 });
                expect(lastNewRecords().rows).toHaveLength(RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE);

                await send(pageMessage(2));
                expect(postedNamed('updaterNewRecordsPage')).toEqual([{
                    command: 'updaterNewRecordsPage', renderSequence: lastRenderSequence(), treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', pageIndex: 2,
                    rows: Array.from({ length: 20 }, (_value, rowIndex) => [fakeRecordId('Account', 2), `LastName-new-${100 + rowIndex}`])
                }]);

                for ( const refusedMessage of [pageMessage(3), pageMessage(-1), pageMessage(0.5), pageMessage('1'), pageMessage(0, { objectApiName: 'Account' }), pageMessage(0, { treeKey: 'Lead-ONLY' }), pageMessage(0, { renderSequence: -1 })] ) {
                    expect(RecipeCockpitService.routePanelMessage(refusedMessage as any, panelState())).toBeUndefined();
                }

            });

            it('says in the Change parent object and Update records confirmations that the new records are let go too', async () => {

                confirmationAnswers = { 'Generate ': RECIPE_COCKPIT_UPDATER_NEW_RECORDS_CONFIRM_LABEL };
                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);

                await send({ command: 'changeUpdaterParent', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence() });
                expect(JSON.stringify(confirmations().at(-1))).toContain('The 5 loaded records, and the 3 new records generated under them are let go');

                await edit('markRow', { rowIndex: 0 });
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
                await send({ command: 'updateUpdaterRecords', treeKey: ACCOUNT_TREE_KEY });
                expect(JSON.stringify(confirmations().at(-1))).toContain('The 3 new records generated under the loaded records are let go when this update is sent: they are a preview and were not inserted.');
                // BOTH WERE LEFT UNANSWERED, SO THE RECORDS ARE STILL HELD
                expect(heldNewRecords('Contact')!.records).toHaveLength(3);

            });

            it('lets the new records go with the load they were generated under: a new load, and Change parent object', async () => {

                await openCockpitAndLoad();
                await generate('Contact', 1, [{ fieldApiName: 'LastName' }]);
                expect(heldNewRecords('Contact')).toBeDefined();

                await send({ command: 'loadUpdaterRecords', parentObjectApiName: 'Account', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(),
                    objects: [{ objectApiName: 'Account', whereClause: '' }, { objectApiName: 'Contact', whereClause: '' }, { objectApiName: 'OtherChildObject__c', whereClause: '' }] });

                expect(RecipeCockpitAdapterState.heldUpdaterNewRecords).toBeUndefined();
                expect(panelState().updaterNewRecordsMessages).toBeUndefined();
                expect(RecipeCockpitService.routePanelMessage(pageMessage(0) as any, panelState())).toBeUndefined();

            });

        });

    });

});

describe('RecipeCockpitService, the Treecipe Adapter offers every lookup to an object of the load (#735)', () => {

    const opportunityObject = {
        objectApiName: 'Opportunity',
        fieldApiNames: ['Name'],
        lookupFieldApiNames: ['ContactId', 'AccountId', 'CampaignId', 'Parent_Opportunity__c'],
        treeLookups: [
            { fieldApiName: 'AccountId', parentObjectApiName: 'Account' },
            { fieldApiName: 'ContactId', parentObjectApiName: 'Contact' },
            { fieldApiName: 'CampaignId', parentObjectApiName: 'Campaign' },
            { fieldApiName: 'Parent_Opportunity__c', parentObjectApiName: 'Opportunity' }
        ]
    };
    const loadRequests = ['Account', 'Contact', 'Opportunity'].map(objectApiName => ({ objectApiName: objectApiName, fieldApiNames: [], whereClause: '' }));

    afterEach(() => {
        RecipeCockpitAdapterState.heldUpdaterRecords = undefined;
    });

    it('lists the narrowing lookup first, then each other lookup to an object the load reads, never a self-lookup or one to an object outside the load', () => {

        expect(RecipeCockpitAdapterRecords.listNewRecordsParentLookups(opportunityObject, { fieldApiName: 'ContactId', parentObjectApiName: 'Contact' }, loadRequests))
            .toEqual([{ fieldApiName: 'ContactId', parentObjectApiName: 'Contact' }, { fieldApiName: 'AccountId', parentObjectApiName: 'Account' }]);

    });

    it('counts a lookup as required only when its field or Salesforce requires it, never a page layout, and lists a required lookup outside the tree with no parent (#751)', () => {

        const field = (fieldApiName: string, fieldType: string, requiredBy?: string) => ({ fieldApiName: fieldApiName, fieldType: fieldType, ...( requiredBy ? { requiredBy: requiredBy } : {} ) });
        const recipe = { objects: [{ objectApiName: 'Opportunity', fields: [
            field('AccountId', 'Lookup', 'standard'), field('ContactId', 'Lookup', 'layout'), field('CampaignId', 'Lookup'),
            field('Region__c', 'MasterDetail', 'field'), field('Territory__c', 'Lookup', 'layout'), field('Name', 'Text', 'standard')
        ] }] };
        const treeObject = { ...opportunityObject, treeLookups: opportunityObject.treeLookups.filter(treeLookup => treeLookup.parentObjectApiName !== 'Opportunity') };

        const [opportunity] = RecipeCockpitAdapterRecords.listPrerequisiteObjects(recipe as any, { objectSelection: { exclusions: [{ objectApiName: 'Opportunity' }] } } as any, [treeObject],
            [{ objectApiName: 'Opportunity', fieldApiNames: [], whereClause: '', narrowingLookup: { fieldApiName: 'AccountId', parentObjectApiName: 'Account' } }], new Map([['Opportunity', [{ Id: '006000000000001AAA' }]]]));

        expect(opportunity).toEqual({
            objectApiName: 'Opportunity', loadState: 'read', loadedRecordCount: 1, narrowingLookupFieldApiName: 'AccountId', isExcluded: true,
            lookups: [
                { fieldApiName: 'AccountId', parentObjectApiName: 'Account', isRequired: true },
                { fieldApiName: 'ContactId', parentObjectApiName: 'Contact', isRequired: false },
                { fieldApiName: 'CampaignId', parentObjectApiName: 'Campaign', isRequired: false },
                { fieldApiName: 'Region__c', isRequired: true },
                // A LOOKUP OUTSIDE THE TREE THAT NOTHING REQUIRES IS LISTED TOO (#822): THE READER CAN CHOOSE RECORDS FOR IT
                { fieldApiName: 'Territory__c', isRequired: false }
            ]
        });

    });

    it('names the object each lookup points at when the load\'s describe says it points at one, in the tree or not (#822)', () => {

        const field = (fieldApiName: string, fieldType: string, requiredBy?: string) => ({ fieldApiName: fieldApiName, fieldType: fieldType, ...( requiredBy ? { requiredBy: requiredBy } : {} ) });
        const recipe = { objects: [{ objectApiName: 'Opportunity', fields: [field('AccountId', 'Lookup', 'standard'), field('Pricebook2Id', 'Lookup', 'field'), field('OwnerId', 'Lookup')] }] };
        const treeObject = { ...opportunityObject, treeLookups: [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }] };

        const [opportunity] = RecipeCockpitAdapterRecords.listPrerequisiteObjects(recipe as any, {} as any, [treeObject],
            [{ objectApiName: 'Opportunity', fieldApiNames: [], whereClause: '', narrowingLookup: { fieldApiName: 'AccountId', parentObjectApiName: 'Account' } }], new Map([['Opportunity', []]]),
            new Map([['Opportunity.AccountId', 'Account'], ['Opportunity.Pricebook2Id', 'Pricebook2']]));

        expect(opportunity.lookups).toEqual([
            { fieldApiName: 'AccountId', parentObjectApiName: 'Account', referenceToObjectApiName: 'Account', isRequired: true },
            { fieldApiName: 'Pricebook2Id', referenceToObjectApiName: 'Pricebook2', isRequired: true },
            // POLYMORPHIC, OR NOT DESCRIBED: NO ONE OBJECT TO SEARCH
            { fieldApiName: 'OwnerId', isRequired: false }
        ]);

    });

    it('resolves the target by the lookup named, the first when none is, and none for a lookup it was not offered', () => {

        RecipeCockpitAdapterState.heldUpdaterRecords = {
            recordsByObjectApiName: new Map([['Account', [{ Id: '001000000000001AAA' }]], ['Contact', [{ Id: '003000000000001AAA' }, { Id: '003000000000002AAA' }]]]),
            newRecordsTargetsByObjectApiName: new Map([['Opportunity', { columnPlans: [], parentLookups: [{ fieldApiName: 'ContactId', parentObjectApiName: 'Contact' }, { fieldApiName: 'AccountId', parentObjectApiName: 'Account' }] }]])
        } as unknown as typeof RecipeCockpitAdapterState.heldUpdaterRecords;

        expect(RecipeCockpitAdapterNewRecords.resolveTarget('Opportunity', 'any tree')).toMatchObject({ lookupFieldApiName: 'ContactId', parentObjectApiName: 'Contact', parentRecordIds: ['003000000000001AAA', '003000000000002AAA'] });
        expect(RecipeCockpitAdapterNewRecords.resolveTarget('Opportunity', 'any tree', 'AccountId')).toMatchObject({ lookupFieldApiName: 'AccountId', parentObjectApiName: 'Account', parentRecordIds: ['001000000000001AAA'] });
        expect(RecipeCockpitAdapterNewRecords.resolveTarget('Opportunity', 'any tree', 'CampaignId')).toBeUndefined();
        expect(RecipeCockpitAdapterNewRecords.listParentRecordIds('Opportunity', 'CampaignId')).toBeUndefined();

    });

});
