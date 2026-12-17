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
import { RecipeCockpitFieldExample } from '../RecipeCockpitFieldExample';
import { RecipeFakerCatalog } from '../../RecipeFakerCatalog/RecipeFakerCatalog';
import { ReadOnlyFields } from '../../ObjectInfoWrapper/ReadOnlyFields';
import { RECIPE_COCKPIT_DERIVED_FIELD_REASON_PREFIX, RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX } from '../RecipeCockpitFieldRowsConstants';
import { RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH } from '../RecipeCockpitTreecipeFieldEditorConstants';
import {
    RECIPE_COCKPIT_UPDATER_ID_COLUMN_LOCK_REASON,
    RECIPE_COCKPIT_UPDATER_TYPED_NICKNAME_REFUSAL,
    RECIPE_COCKPIT_UPDATER_VALUE_POOL_SIZE,
    RecipeCockpitAdapterEdits
} from '../RecipeCockpitAdapterEdits';
import {
    RECIPE_COCKPIT_UPDATER_FORMULA_REASON,
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON,
    RECIPE_COCKPIT_UPDATER_NOT_UPDATEABLE_REASON,
    RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON,
    RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE
} from '../RecipeCockpitAdapterConstants';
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

describe('RecipeCockpitService, the Treecipe Adapter\'s edits of existing records (#721)', () => {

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

            temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-updater-update-'));
            workspaceRoot = path.join(temporaryRoot, 'workspace');
            fs.cpSync(TREE_WORKSPACE_ROOT, workspaceRoot, { recursive: true });

            (RecipeCockpitAdapterState as any).isUpdaterLoadInFlight = false;
            (RecipeCockpitAdapterState as any).updaterLoadRunStateMessage = undefined;
            RecipeCockpitAdapterState.clearHeldUpdaterRecords();
            SalesforceOrgService.clearDescribeCache();

            postedPanelMessages = [];
            recordCountByObject = { Account: 3, Contact: 2, OtherChildObject__c: 0 };
            updateCalls = [];
            updateAnswer = (_objectApiName, records) => records.map(record => ({ id: record.Id, success: true, errors: [] }));
            organizationAnswers = [];
            allOrNoneAnswer = false;
            cancelAfterRequests = undefined;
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

        describe('what a load says of each column', () => {

            it('locks the Id, a lookup and a dependent picklist, each with its reason, types a field read only from the recipe file from the describe (#837), and gives 🎲 only to a field with an expression', async () => {

                describeWideAccount();
                await openCockpitAndLoad();

                const account = loadedObject('Account');
                expect(Object.fromEntries(account.columns.map((column: string, columnIndex: number) => [column, account.columnEdits[columnIndex]]))).toEqual({
                    Id: { lockReason: RECIPE_COCKPIT_UPDATER_ID_COLUMN_LOCK_REASON, canGenerate: false },
                    ParentId: { lockReason: RECIPE_COCKPIT_UPDATER_LOOKUP_REASON, canGenerate: false },
                    Name: { canGenerate: true, fieldType: 'Text' },
                    // THE <type> "Faker?" (#734) LISTS ENTRIES FOR: ONLY ON A COLUMN THAT CAN BE CHANGED
                    Legacy_Code__c: { canGenerate: true, fieldType: 'Text' },
                    Rating__c: { canGenerate: true, fieldType: 'Picklist' },
                    Sub_Rating__c: { lockReason: 'depends on Rating__c', canGenerate: false },
                    // A TODO IN THE RECIPE: NO EXPRESSION TO GENERATE FROM, AND NOT LOCKED
                    Regions__c: { canGenerate: false, fieldType: 'MultiselectPicklist' }
                });
                expect(account).toMatchObject({ markedRowIndexes: [], changedCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } });

            });

            // Account.Name: A RECIPE LINE AND NO FIELD FILE, SO THE MODEL HAS NO TYPE FOR IT (#837)
            describe('a field read only from the recipe file', () => {

                const describeName = (nameField: Record<string, unknown>) => {
                    describeAnswers.Account = { name: 'Account', updateable: true, fields: [{ name: 'Name', updateable: true, ...nameField }, { name: 'Legacy_Code__c', type: 'string', updateable: true }] };
                };
                const nameColumn = () => loadedObject('Account').columnEdits[columnIndexOf('Account', 'Name')];
                const typeName = async (value: string) => {
                    await edit('markRow', { rowIndex: 0 });
                    await edit('typeCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Name'), value: value });
                };

                it('is asked about again on the describe taken at the write, and only for what the org alone can say of it', () => {

                    const recipe = panelState().recipeDataMessage!.recipe;
                    const accountTree = recipe.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY)!;
                    const lockAtWrite = (objectApiName: string, fieldApiNames: string[], describedFields: Record<string, unknown>[] | undefined, writeKind: 'update' | 'insert' = 'update') =>
                        RecipeCockpitAdapterEdits.findRecipeOnlyFieldLockAtWrite(recipe, accountTree, objectApiName, fieldApiNames, describedFields ? { fields: describedFields as any } : undefined, writeKind);
                    const describedName = (overrides: Record<string, unknown>) =>
                        ({ fieldApiName: 'name', fieldType: 'string', referenceTo: [], controllingField: '', isCalculated: false, isAutoNumber: false, isCreateable: true, isUpdateable: true, ...overrides });

                    expect(lockAtWrite('Account', ['Name'], [describedName({})])).toBeUndefined();
                    expect(lockAtWrite('Account', ['Name'], [describedName({ fieldType: 'reference', referenceTo: ['User'] })])).toEqual({ fieldApiName: 'Name', lockReason: RECIPE_COCKPIT_UPDATER_LOOKUP_REASON });
                    // AN UPDATE ASKS WHETHER THE USER CAN UPDATE IT, AN INSERT WHETHER THEY CAN CREATE IT
                    expect(lockAtWrite('Account', ['Name'], [describedName({ isCreateable: false })], 'update')).toBeUndefined();
                    expect(lockAtWrite('Account', ['Name'], [describedName({ isCreateable: false })], 'insert')).toEqual({ fieldApiName: 'Name', lockReason: RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON });
                    // NO DESCRIBE, A FIELD WITH A FIELD FILE, A FIELD OR AN OBJECT THE MODEL DOES NOT HAVE: NOT THIS CHECK'S
                    expect(lockAtWrite('Account', ['Name'], undefined)).toBeUndefined();
                    expect(lockAtWrite('Account', ['Legacy_Code__c', 'Bogus__c'], [describedName({ fieldApiName: 'Legacy_Code__c', fieldType: 'reference' })])).toBeUndefined();
                    expect(lockAtWrite('Opportunity', ['Name'], [describedName({ fieldType: 'reference' })])).toBeUndefined();

                });

                it('is typed and labelled by the load\'s describe, and the panel is told what a new record may do with it', async () => {

                    describeName({ type: 'string', length: 255, label: 'Account Name', createable: true });
                    await openCockpitAndLoad();

                    expect(nameColumn()).toEqual({ canGenerate: true, fieldType: 'Text' });
                    expect(loadedObject('Account').describedRecipeFields).toEqual([{ fieldApiName: 'Name', fieldLabel: 'Account Name', fieldType: 'Text', fieldTypeWithSize: 'Text(255)' }]);

                    await typeName('Acme Holdings');
                    expect(cellOf(0, 'Name')).toBe('Acme Holdings');
                    expect(warnings()).toEqual([]);

                });

                it('holds a typed value to the picklist values the org lists as active', async () => {

                    describeName({ type: 'picklist', picklistValues: [{ value: 'Hot', active: true }, { value: 'Retired', active: false }] });
                    await openCockpitAndLoad();
                    expect(nameColumn()).toEqual({ canGenerate: true, fieldType: 'Picklist' });

                    await typeName('Retired');
                    expect(warnings()).toEqual(['Account.Name was not changed: "Retired" is not a value this picklist declares.']);
                    expect(lastPage()).toMatchObject({ changedCells: [] });

                });

                it.each([
                    ['a formula', { type: 'string', calculated: true, updateable: false }, RECIPE_COCKPIT_UPDATER_FORMULA_REASON],
                    ['an auto number', { type: 'string', autoNumber: true, updateable: false }, RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON],
                    ['a lookup', { type: 'reference', referenceTo: ['Account'] }, RECIPE_COCKPIT_UPDATER_LOOKUP_REASON],
                    ['a field this user cannot change', { type: 'string', updateable: false }, RECIPE_COCKPIT_UPDATER_NOT_UPDATEABLE_REASON]
                ])('is locked when the org says it is %s, and a forged edit of it changes nothing', async (_description: string, nameField: Record<string, unknown>, expectedReason: string) => {

                    describeName(nameField);
                    await openCockpitAndLoad();
                    expect(nameColumn()).toEqual({ lockReason: expectedReason, canGenerate: false });

                    await typeName('Forged');
                    expect(lastPage()).toMatchObject({ changedCells: [], editSummary: { updatableRecordCount: 0 } });

                });

                it('says a new record cannot set one the user cannot create, while a loaded record\'s stays editable', async () => {

                    describeName({ type: 'string', length: 80, label: 'Name', createable: false });
                    await openCockpitAndLoad();

                    expect(nameColumn()).toEqual({ canGenerate: true, fieldType: 'Text' });
                    expect(loadedObject('Account').describedRecipeFields).toEqual([{ fieldApiName: 'Name', fieldLabel: 'Name', fieldType: 'Text', fieldTypeWithSize: 'Text(80)', newRecordLockReason: RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON }]);

                });

                it('stays editable as free text, with a note, when the org did not describe its object', async () => {

                    delete describeAnswers.Account;
                    await openCockpitAndLoad();

                    expect(nameColumn()).toEqual({ canGenerate: true, fieldType: '', note: RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE });
                    expect(loadedObject('Account').describedRecipeFields).toBeUndefined();

                    await typeName('Anything at all');
                    expect(cellOf(0, 'Name')).toBe('Anything at all');

                });

            });

        });

        describe('marking rows', () => {

            it('marks and unmarks a row by its position, answering with the page and the object\'s totals, and changing nothing in the org', async () => {

                await openCockpitAndLoad();

                await edit('markRow', { rowIndex: 1 });
                expect(lastPage()).toMatchObject({ command: 'updaterRecordsPage', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', pageIndex: 0, markedRowIndexes: [1], changedCells: [], editSummary: { markedRecordCount: 1, updatableRecordCount: 0 } });
                expect(lastPage()).not.toHaveProperty('columns');

                await edit('markRow', { rowIndex: 0 });
                await edit('markRow', { rowIndex: 0 });
                expect(lastPage().markedRowIndexes).toEqual([0, 1]);

                await edit('unmarkRow', { rowIndex: 1 });
                expect(lastPage()).toMatchObject({ markedRowIndexes: [0], editSummary: { markedRecordCount: 1 } });
                expect(updateCalls).toEqual([]);
                expect(generateSpy).not.toHaveBeenCalled();

            });

            it('keeps a reopened panel\'s first page as the host holds it', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 2 });
                await edit('generateCell', { rowIndex: 2, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                const replayedAccount = panelState().updaterRecordsMessage!.objects.find(objectRecords => objectRecords.objectApiName === 'Account')!;
                expect(replayedAccount).toMatchObject({ markedRowIndexes: [2], changedCells: [[2, columnIndexOf('Account', 'Legacy_Code__c')]], editSummary: { markedRecordCount: 1, updatableRecordCount: 1, changedFieldApiNames: ['Legacy_Code__c'] } });
                expect(replayedAccount.rows[2][columnIndexOf('Account', 'Legacy_Code__c')]).toBe('Legacy_Code__c-new-0');
                expect(replayedAccount.columns).toEqual(['Id', 'Legacy_Code__c', 'Rating__c']);

            });

        });

        describe('🎲 on a cell and on a column', () => {

            it('makes a value for one cell of a marked row from the recipe\'s own expression, with the recipe\'s backend, and changes no other cell', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 1 });
                await edit('generateCell', { rowIndex: 1, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Legacy_Code__c')])).toEqual(['OLD-0', 'Legacy_Code__c-new-0', 'OLD-2']);
                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Rating__c')])).toEqual(['Warm', 'Warm', 'Warm']);
                expect(lastPage()).toMatchObject({ changedCells: [[1, columnIndexOf('Account', 'Legacy_Code__c')]], editSummary: { markedRecordCount: 1, updatableRecordCount: 1, changedFieldApiNames: ['Legacy_Code__c'], hasUnmarkedChanges: false } });
                // THE FIXTURE'S RECIPE IS A SNOWFAKERY ONE, AND THE EXPRESSION IS THE RECIPE'S OWN
                expect(backendRuns()).toEqual([{ fakerService: 'snowfakery', objectApiName: 'Account', valueCount: RECIPE_COCKPIT_UPDATER_VALUE_POOL_SIZE, fields: [{ fieldApiName: 'Legacy_Code__c', valueText: '"${{fake.Word}}"' }] }]);
                expect(confirmations()).toEqual([]);
                expect(updateCalls).toEqual([]);

            });

            it('runs a faker-js recipe\'s expression with faker-js', async () => {

                await openCockpitAndLoad();
                jest.spyOn(RecipeCockpitService, 'readTreeFakerService').mockReturnValue('faker-js');
                await edit('markRow', { rowIndex: 0 });
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                expect(backendRuns().map(backendRun => backendRun.fakerService)).toEqual(['faker-js']);
                expect(RecipeCockpitAdapterRecords.createUpdaterRecipeProcessor).toHaveBeenCalledWith('faker-js');
                expect(cellOf(0, 'Legacy_Code__c')).toBe('Legacy_Code__c-new-0');

            });

            it('hands out one run\'s values a click at a time, and runs the backend again only when they are used up', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                const legacyColumnIndex = columnIndexOf('Account', 'Legacy_Code__c');

                for ( let clickNumber = 1; clickNumber <= RECIPE_COCKPIT_UPDATER_VALUE_POOL_SIZE; clickNumber++ ) {
                    await edit('generateCell', { rowIndex: 0, columnIndex: legacyColumnIndex });
                }
                expect(generateSpy).toHaveBeenCalledTimes(1);
                expect(cellOf(0, 'Legacy_Code__c')).toBe(`Legacy_Code__c-new-${RECIPE_COCKPIT_UPDATER_VALUE_POOL_SIZE - 1}`);

                await edit('generateCell', { rowIndex: 0, columnIndex: legacyColumnIndex });
                expect(generateSpy).toHaveBeenCalledTimes(2);
                expect(cellOf(0, 'Legacy_Code__c')).toBe('Legacy_Code__c-new-0');

                // ANOTHER FIELD HAS VALUES OF ITS OWN
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Rating__c') });
                expect(generateSpy).toHaveBeenCalledTimes(3);
                expect(cellOf(0, 'Rating__c')).toBe('Rating__c-new-0');

            });

            it('makes no value for a cell of a row that is not marked', async () => {

                await openCockpitAndLoad();
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                expect(generateSpy).not.toHaveBeenCalled();
                expect(lastPage().changedCells).toEqual([]);

            });

            it('fills a column for the marked rows only, in one run, and leaves the rows that are not marked as loaded', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await edit('markRow', { rowIndex: 2 });
                await edit('generateColumn', { columnIndex: columnIndexOf('Account', 'Rating__c') });

                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Rating__c')])).toEqual(['Rating__c-new-0', 'Warm', 'Rating__c-new-1']);
                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Legacy_Code__c')])).toEqual(['OLD-0', 'OLD-1', 'OLD-2']);
                expect(lastPage().editSummary).toEqual({ markedRecordCount: 2, updatableRecordCount: 2, changedFieldApiNames: ['Rating__c'], hasUnmarkedChanges: false });
                expect(generateSpy).toHaveBeenCalledTimes(1);

            });

            it('fills a column of more marked rows than one run\'s values in a single run of that many, behind a progress that can cancel', async () => {

                recordCountByObject = { Account: 120, Contact: 0, OtherChildObject__c: 0 };
                await openCockpitAndLoad();
                const accountEdits = RecipeCockpitAdapterEdits.readObjectEdits(RecipeCockpitAdapterState.heldUpdaterRecords!, 'Account');
                Array.from({ length: 120 }, (_unused, recordIndex) => accountEdits.markedRecordIds.add(fakeRecordId('Account', recordIndex)));
                (vscode.window.withProgress as jest.Mock).mockClear();

                await edit('generateColumn', { columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                expect(backendRuns().map(backendRun => backendRun.valueCount)).toEqual([120]);
                expect((vscode.window.withProgress as jest.Mock).mock.calls.map(([options]) => options)).toEqual([expect.objectContaining({ title: 'Recipe Cockpit: generating 120 values for Account.Legacy_Code__c with snowfakery', cancellable: true })]);
                expect(lastPage().editSummary).toMatchObject({ markedRecordCount: 120, updatableRecordCount: 120 });

                // THE SECOND PAGE SHOWS ITS OWN MARKS AND VALUES
                await send({ command: 'loadUpdaterRecordsPage', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Account', pageIndex: 1 });
                expect(lastPage()).toMatchObject({ pageIndex: 1, markedRowIndexes: Array.from({ length: 50 }, (_unused, rowIndex) => rowIndex) });
                expect(lastPage().rows[0][columnIndexOf('Account', 'Legacy_Code__c')]).toBe('Legacy_Code__c-new-50');

            });

            it('uses a fixed value from the Treecipe tab as it is, for a cell and for a column, and runs nothing for it', async () => {

                await RecipeCockpitService.openRecipeCockpitPanel(workspaceRoot, workspaceState);
                await receivedMessageHandler({ command: 'ready' });
                await receivedMessageHandler({ command: 'rendered', renderSequence: lastRenderSequence() });
                selectOrg(SANDBOX_ORG);
                const accountTree = panelState().recipeDataMessage!.recipe.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY)!;
                accountTree.fixedValues = [{ objectApiName: 'Account', fieldApiName: 'Rating__c', value: 'Hot', kind: 'text' } as any];
                await send({ command: 'loadUpdaterRecords', parentObjectApiName: 'Account', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(),
                    objects: [{ objectApiName: 'Account', whereClause: '' }, { objectApiName: 'Contact', whereClause: '' }, { objectApiName: 'OtherChildObject__c', whereClause: '' }] });

                await edit('markRow', { rowIndex: 0 });
                await edit('markRow', { rowIndex: 1 });
                await edit('generateColumn', { columnIndex: columnIndexOf('Account', 'Rating__c') });

                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Rating__c')])).toEqual(['Hot', 'Hot', 'Warm']);
                expect(generateSpy).not.toHaveBeenCalled();

            });

            it('counts a value equal to the one loaded as no change, so an update never writes a record its own value', async () => {

                await openCockpitAndLoad();
                generateSpy.mockResolvedValue({ records: Array.from({ length: RECIPE_COCKPIT_UPDATER_VALUE_POOL_SIZE }, () => ({ Rating__c: 'Warm' })) });
                await edit('markRow', { rowIndex: 0 });
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Rating__c') });

                expect(lastPage()).toMatchObject({ changedCells: [], editSummary: { markedRecordCount: 1, updatableRecordCount: 0 } });

            });

            it('says once why no value was made, names the field, changes no cell and gives the buttons back', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                generateSpy.mockResolvedValueOnce({ refusal: 'snowfakery is not installed.' });
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                expect(warnings()).toEqual(['No value was generated for Account.Legacy_Code__c: snowfakery is not installed.']);
                expect(lastPage().changedCells).toEqual([]);
                expect(postedNamed('updaterLoadState').slice(-2)).toEqual([
                    { command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'generate' },
                    { command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'generate' }
                ]);

                // A BACKEND THAT THREW, AND A CARD WHOSE BACKEND CANNOT BE TOLD
                generateSpy.mockRejectedValueOnce(new Error('spawn ENOENT'));
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
                expect(warnings().at(-1)).toBe('No value was generated for Account.Legacy_Code__c: spawn ENOENT');

                jest.spyOn(RecipeCockpitService, 'readTreeFakerService').mockReturnValue(undefined);
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
                expect(warnings().at(-1)).toBe('No value was generated for Account.Legacy_Code__c: this card has no single recipe file whose faker backend can be told.');
                expect(RecipeCockpitAdapterState.isUpdaterLoadInFlight).toBe(false);

            });

            it('keeps no value made for records that were let go, or replaced, while the backend ran', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                const pageCount = postedNamed('updaterRecordsPage').length;
                generateSpy.mockImplementationOnce(async () => {
                    RecipeCockpitAdapterState.clearHeldUpdaterRecords();
                    return { records: [{ Legacy_Code__c: 'LATE' }] };
                });
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                expect(postedNamed('updaterRecordsPage')).toHaveLength(pageCount);
                expect(RecipeCockpitAdapterState.heldUpdaterEdits).toBeUndefined();

            });

        });

        describe('a value typed into a cell (#721, part 2)', () => {

            const describeTypedAccount = () => {
                describeAnswers.Account = {
                    name: 'Account',
                    updateable: true,
                    fields: ['Name', 'Legacy_Code__c', 'Annual_Budget__c', 'Rating__c', 'Regions__c', 'ParentId'].map(fieldApiName => ({ name: fieldApiName, type: 'string', updateable: true }))
                };
            };
            const typeCell = (rowIndex: number, fieldApiName: string, value: unknown) => edit('typeCell', { rowIndex: rowIndex, columnIndex: columnIndexOf('Account', fieldApiName), value: value });
            const plannedAccountValues = () => RecipeCockpitAdapterEdits.planUpdate(RecipeCockpitAdapterState.heldUpdaterRecords!, ['Account']).valuesByObjectApiName.get('Account');

            it('puts the value typed in one cell of a marked row, as the kind its field takes, and runs no backend', async () => {

                describeTypedAccount();
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 1 });
                await typeCell(1, 'Legacy_Code__c', 'LEG-7');
                await typeCell(1, 'Annual_Budget__c', '1250.5');

                expect(cellOf(1, 'Legacy_Code__c')).toBe('LEG-7');
                expect(cellOf(0, 'Legacy_Code__c')).toBe('OLD-0');
                expect(lastPage().editSummary).toMatchObject({ markedRecordCount: 1, updatableRecordCount: 1, changedFieldApiNames: ['Legacy_Code__c', 'Annual_Budget__c'] });
                // A NUMBER FIELD'S VALUE GOES TO THE ORG AS A NUMBER, A TEXT FIELD'S AS THE TEXT TYPED
                expect(plannedAccountValues()).toEqual([{ recordId: fakeRecordId('Account', 1), fieldValues: { Legacy_Code__c: 'LEG-7', Annual_Budget__c: 1250.5 } }]);
                expect(generateSpy).not.toHaveBeenCalled();
                expect(warnings()).toEqual([]);

            });

            it('takes a value for a field with no faker expression, which has no 🎲', async () => {

                describeTypedAccount();
                await openCockpitAndLoad();
                expect(loadedObject('Account').columnEdits[columnIndexOf('Account', 'Regions__c')]).toEqual({ canGenerate: false, fieldType: 'MultiselectPicklist' });

                await edit('markRow', { rowIndex: 0 });
                await typeCell(0, 'Regions__c', 'EMEA');

                expect(cellOf(0, 'Regions__c')).toBe('EMEA');
                expect(plannedAccountValues()).toEqual([{ recordId: fakeRecordId('Account', 0), fieldValues: { Regions__c: 'EMEA' } }]);

            });

            it.each([
                ['a value that is not a number for a number field', 'Annual_Budget__c', 'plenty', 'Account.Annual_Budget__c was not changed: Type a plain number, such as 42, -7 or 3.25.'],
                ['a picklist value its field does not declare', 'Rating__c', 'Tepid', 'Account.Rating__c was not changed: "Tepid" is not a value this picklist declares.'],
                ['an expression, which a cell does not take', 'Legacy_Code__c', '${{ fake.Word }}', 'Account.Legacy_Code__c was not changed: a cell takes a value, not a faker expression. Use the cell\'s sample die for a generated one.']
            ])('refuses %s, naming the field, and changes no cell', async (_description: string, fieldApiName: string, value: string, expectedWarning: string | RegExp) => {

                describeTypedAccount();
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await typeCell(0, fieldApiName, value);

                expect(warnings()).toHaveLength(1);
                expect(warnings()[0]).toMatch(expectedWarning instanceof RegExp ? expectedWarning : new RegExp(`^${expectedWarning.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
                expect(lastPage()).toMatchObject({ changedCells: [], editSummary: { updatableRecordCount: 0 } });

            });

            it('types nothing into a row that is not marked', async () => {

                describeTypedAccount();
                await openCockpitAndLoad();
                await typeCell(0, 'Legacy_Code__c', 'LEG-7');

                expect(lastPage()).toMatchObject({ changedCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0 } });

            });

            it.each([
                ['a value that is not text', { value: 7 }],
                ['no value', {}],
                ['an empty value', { value: '' }],
                ['a value longer than the editor holds', { value: 'x'.repeat(RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH + 1) }]
            ])('drops a typeCell with %s without a word', async (_description: string, valuePart: Record<string, unknown>) => {

                describeTypedAccount();
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                const typeMessage = editMessage('typeCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c'), ...valuePart });

                expect(RecipeCockpitService.routePanelMessage(typeMessage as any, panelState())).toBeUndefined();
                await send(typeMessage);
                expect(lastPage().changedCells).toEqual([]);
                expect(warnings()).toEqual([]);

            });

            it('drops a value posted with an edit that takes none, and a typed value for a locked column', async () => {

                describeTypedAccount();
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });

                expect(RecipeCockpitService.routePanelMessage(editMessage('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c'), value: 'LEG-7' }) as any, panelState())).toBeUndefined();
                expect(RecipeCockpitService.routePanelMessage(editMessage('typeCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'ParentId'), value: fakeRecordId('Account', 2) }) as any, panelState())).toBeUndefined();
                expect(RecipeCockpitService.routePanelMessage(editMessage('typeCell', { rowIndex: 0, columnIndex: 0, value: fakeRecordId('Account', 2) }) as any, panelState())).toBeUndefined();

            });

            it('writes the adapted recipe a typed field as the one value typed, and keeps the expression of a field typed differently per record', async () => {

                describeTypedAccount();
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await edit('markRow', { rowIndex: 1 });
                await typeCell(0, 'Rating__c', 'Hot');
                await typeCell(1, 'Rating__c', 'Hot');
                await typeCell(0, 'Legacy_Code__c', 'LEG-A');
                await typeCell(1, 'Legacy_Code__c', 'LEG-B');
                await typeCell(0, 'Regions__c', 'EMEA');
                await typeCell(1, 'Regions__c', 'APAC');

                const adaptedFields = RecipeCockpitAdapterEdits.planUpdate(RecipeCockpitAdapterState.heldUpdaterRecords!, ['Account']).adaptedRecipeFields;
                expect(adaptedFields.map(adaptedField => [adaptedField.fieldApiName, adaptedField.valueText, adaptedField.isRecipeValue === true])).toEqual([
                    ['Legacy_Code__c', '"${{fake.Word}}"', true],
                    ['Rating__c', '"Hot"', false],
                    // NO EXPRESSION AND NO ONE VALUE: THE FIRST RECORD'S, SO THE FIELD IS STILL NAMED AS UPDATED
                    ['Regions__c', '"EMEA"', false]
                ]);

            });

            it('names the cells whose text on screen is not their whole value, so no editor starts from a cut or one-line copy of it', async () => {

                describeTypedAccount();
                const getConnection = (SalesforceOrgService.getConnection as jest.Mock).getMockImplementation()!;
                jest.spyOn(SalesforceOrgService, 'getConnection').mockImplementation(async (...connectionArguments: any[]) => {
                    const connection = await (getConnection as any)(...connectionArguments);
                    return { ...connection, query: async (soql: string) => {
                        const answer = await connection.query(soql);
                        if ( /FROM Account/.test(soql) ) {
                            answer.records[0].Legacy_Code__c = 'x'.repeat(5000);
                            answer.records[1].Legacy_Code__c = 'first line\nsecond line';
                        }
                        return answer;
                    } };
                });
                await openCockpitAndLoad();
                const legacyColumnIndex = columnIndexOf('Account', 'Legacy_Code__c');

                expect(loadedObject('Account').cutCells).toEqual([[0, legacyColumnIndex], [1, legacyColumnIndex]]);

                // A VALUE TYPED OVER ONE IS SHOWN WHOLE, SO IT IS NO LONGER CUT
                await edit('markRow', { rowIndex: 0 });
                await typeCell(0, 'Legacy_Code__c', 'LEG-7');
                expect(lastPage().cutCells).toEqual([[1, legacyColumnIndex]]);

            });

            it('refuses a value that is a nickname of the recipe, which the adapted recipe would read as a reference', async () => {

                describeTypedAccount();
                await openCockpitAndLoad();
                const nickname = 'Contact_NickName';
                await edit('markRow', { rowIndex: 0 });
                await typeCell(0, 'Legacy_Code__c', nickname);

                expect(warnings()).toEqual([`Account.Legacy_Code__c was not changed: "${nickname}" ${RECIPE_COCKPIT_UPDATER_TYPED_NICKNAME_REFUSAL}`]);
                expect(lastPage().changedCells).toEqual([]);

            });

            it('lets 🎲 and ↺ replace a typed value, which then no longer counts as typed', async () => {

                describeTypedAccount();
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await typeCell(0, 'Rating__c', 'Hot');
                await edit('resetCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Rating__c') });
                expect(cellOf(0, 'Rating__c')).toBe('Warm');

                await typeCell(0, 'Legacy_Code__c', 'LEG-A');
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
                expect(cellOf(0, 'Legacy_Code__c')).toBe('Legacy_Code__c-new-0');
                const adaptedFields = RecipeCockpitAdapterEdits.planUpdate(RecipeCockpitAdapterState.heldUpdaterRecords!, ['Account']).adaptedRecipeFields;
                expect(adaptedFields).toEqual([expect.objectContaining({ fieldApiName: 'Legacy_Code__c', isRecipeValue: true })]);

            });

        });

        describe('↺ reset', () => {

            const loadMarkAndFill = async () => {
                // THE SECOND ACCOUNT WAS LOADED WITH NO Rating__c AT ALL
                const queryRecords = (SalesforceOrgService.getConnection as jest.Mock).getMockImplementation()!;
                (SalesforceOrgService.getConnection as jest.Mock).mockImplementation(async (...connectionArguments: unknown[]) => {
                    const connection = await queryRecords(...connectionArguments);
                    return { ...connection, query: async (soql: string) => {
                        const answer = await connection.query(soql);
                        if ( /FROM Account/.test(soql) ) { answer.records[1].Rating__c = null; }
                        return answer;
                    } };
                });
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await edit('markRow', { rowIndex: 1 });
                await edit('generateColumn', { columnIndex: columnIndexOf('Account', 'Rating__c') });
                await edit('generateColumn', { columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
            };

            it('puts one cell back to the value it was loaded with, null included, and leaves the others changed', async () => {

                await loadMarkAndFill();
                expect(cellOf(1, 'Rating__c')).toBe('Rating__c-new-1');

                await edit('resetCell', { rowIndex: 1, columnIndex: columnIndexOf('Account', 'Rating__c') });

                expect(cellOf(1, 'Rating__c')).toBe('');
                expect(cellOf(0, 'Rating__c')).toBe('Rating__c-new-0');
                expect(lastPage().changedCells).toEqual([[0, 1], [0, 2], [1, 1]]);
                expect(RecipeCockpitAdapterEdits.planUpdate(RecipeCockpitAdapterState.heldUpdaterRecords!, ['Account']).valuesByObjectApiName.get('Account')).toEqual([
                    { recordId: fakeRecordId('Account', 0), fieldValues: { Legacy_Code__c: 'Legacy_Code__c-new-0', Rating__c: 'Rating__c-new-0' } },
                    { recordId: fakeRecordId('Account', 1), fieldValues: { Legacy_Code__c: 'Legacy_Code__c-new-1' } }
                ]);

            });

            it('puts a whole column back, on marked and unmarked rows alike, and Reset all clears every change of the object but keeps its marks', async () => {

                await loadMarkAndFill();
                await edit('unmarkRow', { rowIndex: 1 });
                await edit('resetColumn', { columnIndex: columnIndexOf('Account', 'Rating__c') });

                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Rating__c')])).toEqual(['Warm', '', 'Warm']);
                expect(lastPage().changedCells).toEqual([[0, 1], [1, 1]]);

                await edit('resetObject');
                expect(lastPage()).toMatchObject({ changedCells: [], markedRowIndexes: [0], editSummary: { markedRecordCount: 1, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } });
                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Legacy_Code__c')])).toEqual(['OLD-0', 'OLD-1', 'OLD-2']);

            });

            it('keeps an unmarked row\'s changes on screen, leaves them out of the update, and says so', async () => {

                await loadMarkAndFill();
                await edit('unmarkRow', { rowIndex: 1 });

                expect(cellOf(1, 'Legacy_Code__c')).toBe('Legacy_Code__c-new-1');
                expect(lastPage()).toMatchObject({ markedRowIndexes: [0], editSummary: { markedRecordCount: 1, updatableRecordCount: 1, hasUnmarkedChanges: true } });
                expect(RecipeCockpitAdapterEdits.planUpdate(RecipeCockpitAdapterState.heldUpdaterRecords!, ['Account']).plannedObjects.map(plannedObject => plannedObject.recordValues.map(recordValue => recordValue.recordId)))
                    .toEqual([[fakeRecordId('Account', 0)]]);

                // MARKED AGAIN, ITS CHANGES ARE WRITTEN AGAIN
                await edit('markRow', { rowIndex: 1 });
                expect(lastPage().editSummary).toMatchObject({ updatableRecordCount: 2, hasUnmarkedChanges: false });

            });

        });

        describe('what the router refuses', () => {

            const route = (editKind: unknown, position: Record<string, unknown> = {}, overrides: Record<string, unknown> = {}) =>
                RecipeCockpitService.routePanelMessage(editMessage(editKind as string, position, overrides) as any, panelState());

            it('routes an edit with exactly the position its rule needs, and the object\'s name as the host holds it', async () => {

                describeWideAccount();
                await openCockpitAndLoad();
                const legacyColumnIndex = columnIndexOf('Account', 'Legacy_Code__c');

                expect(route('markRow', { rowIndex: 2 })).toEqual({ kind: 'editUpdaterRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Account', pageIndex: 0, editKind: 'markRow', rowIndex: 2 });
                expect(route('generateColumn', { columnIndex: legacyColumnIndex })).toMatchObject({ editKind: 'generateColumn', columnIndex: legacyColumnIndex });
                expect(route('generateColumn', { columnIndex: legacyColumnIndex })).not.toHaveProperty('rowIndex');
                expect(route('resetCell', { rowIndex: 0, columnIndex: legacyColumnIndex })).toMatchObject({ editKind: 'resetCell', rowIndex: 0, columnIndex: legacyColumnIndex });
                expect(route('resetObject')).toMatchObject({ editKind: 'resetObject' });
                // A FIELD WITH NO EXPRESSION CAN STILL BE RESET, AND HAS NO 🎲
                expect(route('resetColumn', { columnIndex: columnIndexOf('Account', 'Regions__c') })).toMatchObject({ editKind: 'resetColumn' });
                expect(route('generateColumn', { columnIndex: columnIndexOf('Account', 'Regions__c') })).toBeUndefined();

            });

            it.each([
                ['an edit that is not one of the rules', 'deleteRow', { rowIndex: 0 }, {}],
                ['an edit named after an object\'s own property', 'constructor', { rowIndex: 0 }, {}],
                ['an edit that is not text', 7, { rowIndex: 0 }, {}],
                ['a row edit with no row', 'markRow', {}, {}],
                ['a row past the records loaded', 'markRow', { rowIndex: 3 }, {}],
                ['a row past the page', 'markRow', { rowIndex: 50 }, {}],
                ['a row that is not a whole number', 'markRow', { rowIndex: 0.5 }, {}],
                ['a negative row', 'markRow', { rowIndex: -1 }, {}],
                ['a row on an edit that takes none', 'generateColumn', { rowIndex: 0, columnIndex: 1 }, {}],
                ['a column on an edit that takes none', 'markRow', { rowIndex: 0, columnIndex: 1 }, {}],
                ['a column edit with no column', 'generateColumn', {}, {}],
                ['a column past the table', 'resetColumn', { columnIndex: 99 }, {}],
                ['the Id column', 'generateCell', { rowIndex: 0, columnIndex: 0 }, {}],
                ['a locked column, even to reset it', 'resetCell', { rowIndex: 0, columnIndex: 'ParentId' }, {}],
                ['a column with no expression to generate from', 'generateCell', { rowIndex: 0, columnIndex: 'Regions__c' }, {}],
                ['a page the host did not post', 'markRow', { rowIndex: 0 }, { pageIndex: 1 }],
                ['a page that is not a whole number', 'markRow', { rowIndex: 0 }, { pageIndex: '0' }],
                ['an object the load did not read', 'markRow', { rowIndex: 0 }, { objectApiName: 'Lead' }],
                ['an object named __proto__', 'markRow', { rowIndex: 0 }, { objectApiName: '__proto__' }],
                ['another card', 'markRow', { rowIndex: 0 }, { treeKey: 'Lead-ONLY' }],
                ['another model', 'markRow', { rowIndex: 0 }, { renderSequence: -1 }]
            ])('drops %s without a word', async (_description: string, editKind: unknown, position: { rowIndex?: number; columnIndex?: number | string }, overrides: Record<string, unknown>) => {

                describeWideAccount();
                await openCockpitAndLoad();
                const namedPosition = typeof position.columnIndex === 'string' ? { ...position, columnIndex: columnIndexOf('Account', position.columnIndex) } : position;

                expect(route(editKind, namedPosition, overrides)).toBeUndefined();
                await send(editMessage(editKind as string, namedPosition, overrides));
                expect(postedNamed('updaterRecordsPage')).toEqual([]);
                expect(warnings()).toEqual([]);

            });

            it('drops every edit while a run holds the records, and once they are let go', async () => {

                await openCockpitAndLoad();
                panelState().updaterLoadStateMessage = { command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'update' };
                expect(route('markRow', { rowIndex: 0 })).toBeUndefined();

                panelState().updaterLoadStateMessage = undefined;
                expect(route('markRow', { rowIndex: 0 })).toBeDefined();
                RecipeCockpitAdapterState.clearHeldUpdaterRecords();
                expect(route('markRow', { rowIndex: 0 })).toBeUndefined();

            });

        });

        describe('a "Faker?" pick saved into a cell (#734, part 2)', () => {

            const URL_ENTRY = RecipeFakerCatalog.findEntry('internet.url')!;
            const EMAIL_ENTRY = RecipeFakerCatalog.findEntry('internet.email')!;
            const pickCell = (rowIndex: number, fieldApiName: string, catalogEntryId: unknown) =>
                edit('catalogCell', { rowIndex: rowIndex, columnIndex: columnIndexOf('Account', fieldApiName) }, { catalogEntryId: catalogEntryId });
            const route = (editKind: string, position: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
                RecipeCockpitService.routePanelMessage(editMessage(editKind, position, overrides) as any, panelState());

            it('makes the cell\'s value from the entry\'s expression in the card\'s backend, from a pool of its own, and changes no other cell', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 1 });
                await pickCell(1, 'Legacy_Code__c', URL_ENTRY.entryId);

                expect(lastPage().rows.map((row: string[]) => row[columnIndexOf('Account', 'Legacy_Code__c')])).toEqual(['OLD-0', 'Legacy_Code__c-new-0', 'OLD-2']);
                expect(lastPage()).toMatchObject({ changedCells: [[1, columnIndexOf('Account', 'Legacy_Code__c')]], editSummary: { updatableRecordCount: 1, changedFieldApiNames: ['Legacy_Code__c'] } });
                // THE FIXTURE'S RECIPE IS A SNOWFAKERY ONE: THE CATALOG'S snowfakery EXPRESSION, NEVER THE RECIPE'S OWN
                expect(backendRuns()).toEqual([{ fakerService: 'snowfakery', objectApiName: 'Account', valueCount: RECIPE_COCKPIT_UPDATER_VALUE_POOL_SIZE, fields: [{ fieldApiName: 'Legacy_Code__c', valueText: '"${{fake.url}}"' }] }]);
                expect(confirmations()).toEqual([]);
                expect(warnings()).toEqual([]);

                // THE SAME ENTRY AGAIN TAKES THE NEXT VALUE OF ITS POOL; 🎲 AND ANOTHER ENTRY EACH RUN THEIR OWN
                await pickCell(1, 'Legacy_Code__c', URL_ENTRY.entryId);
                expect(cellOf(1, 'Legacy_Code__c')).toBe('Legacy_Code__c-new-1');
                await edit('generateCell', { rowIndex: 1, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
                await pickCell(1, 'Legacy_Code__c', EMAIL_ENTRY.entryId);
                expect(backendRuns().map(backendRun => backendRun.fields[0].valueText)).toEqual(['"${{fake.url}}"', '"${{fake.Word}}"', '"${{fake.email}}"']);
                expect(updateCalls).toEqual([]);

            });

            it('runs a faker-js card\'s pick with the entry\'s faker-js expression', async () => {

                await openCockpitAndLoad();
                jest.spyOn(RecipeCockpitService, 'readTreeFakerService').mockReturnValue('faker-js');
                await edit('markRow', { rowIndex: 0 });
                await pickCell(0, 'Legacy_Code__c', URL_ENTRY.entryId);

                expect(backendRuns()).toEqual([expect.objectContaining({ fakerService: 'faker-js', fields: [{ fieldApiName: 'Legacy_Code__c', valueText: '"${{faker.internet.url()}}"' }] })]);

            });

            it('writes the adapted recipe the entry\'s expression for a field every updated record took from one entry', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await edit('markRow', { rowIndex: 1 });
                await pickCell(0, 'Legacy_Code__c', URL_ENTRY.entryId);
                await pickCell(1, 'Legacy_Code__c', URL_ENTRY.entryId);

                const adaptedFields = RecipeCockpitAdapterEdits.planUpdate(RecipeCockpitAdapterState.heldUpdaterRecords!, ['Account']).adaptedRecipeFields;
                expect(adaptedFields).toEqual([{ objectApiName: 'Account', fieldApiName: 'Legacy_Code__c', valueText: '"${{fake.url}}"' }]);

                // A CELL THEN GIVEN 🎲'S VALUE IS NO LONGER THE ENTRY'S: THE FIELD KEEPS THE RECIPE'S OWN EXPRESSION
                await edit('generateCell', { rowIndex: 1, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
                expect(RecipeCockpitAdapterEdits.planUpdate(RecipeCockpitAdapterState.heldUpdaterRecords!, ['Account']).adaptedRecipeFields)
                    .toEqual([{ objectApiName: 'Account', fieldApiName: 'Legacy_Code__c', valueText: '"${{fake.Word}}"', isRecipeValue: true }]);

            });

            it('makes no value for a row that is not marked, and none when the card\'s backend cannot be told, saying so once', async () => {

                await openCockpitAndLoad();
                await pickCell(0, 'Legacy_Code__c', URL_ENTRY.entryId);
                expect(generateSpy).not.toHaveBeenCalled();
                expect(lastPage().changedCells).toEqual([]);

                await edit('markRow', { rowIndex: 0 });
                jest.spyOn(RecipeCockpitService, 'readTreeFakerService').mockReturnValue(undefined);
                await pickCell(0, 'Legacy_Code__c', URL_ENTRY.entryId);
                expect(generateSpy).not.toHaveBeenCalled();
                expect(warnings()).toEqual(['Account.Legacy_Code__c was not changed: this card has no single recipe file whose faker backend can be told.']);
                expect(lastPage().changedCells).toEqual([]);

            });

            it('says once why no value was made when the backend refuses, and changes no cell', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                generateSpy.mockResolvedValue({ refusal: 'snowfakery is not installed' });
                await pickCell(0, 'Legacy_Code__c', URL_ENTRY.entryId);

                expect(warnings()).toEqual(['No value was generated for Account.Legacy_Code__c: snowfakery is not installed']);
                expect(lastPage().changedCells).toEqual([]);

            });

            it('routes a pick as the entry\'s id and the position, never a value', async () => {

                await openCockpitAndLoad();
                const legacyColumnIndex = columnIndexOf('Account', 'Legacy_Code__c');

                expect(route('catalogCell', { rowIndex: 0, columnIndex: legacyColumnIndex }, { catalogEntryId: URL_ENTRY.entryId })).toEqual({
                    kind: 'editUpdaterRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Account', pageIndex: 0,
                    editKind: 'catalogCell', rowIndex: 0, columnIndex: legacyColumnIndex, catalogEntryId: URL_ENTRY.entryId
                });

            });

            it.each([
                ['a forged entry id', 'catalogCell', { catalogEntryId: 'internet.urlz' }, 'Legacy_Code__c'],
                ['an entry id named after an object\'s own property', 'catalogCell', { catalogEntryId: '__proto__' }, 'Legacy_Code__c'],
                ['an entry id that is not text', 'catalogCell', { catalogEntryId: 7 }, 'Legacy_Code__c'],
                ['no entry id', 'catalogCell', {}, 'Legacy_Code__c'],
                ['an entry for another <type>: a number on a picklist', 'catalogCell', { catalogEntryId: 'number.int.rating' }, 'Rating__c'],
                ['an entry on a locked column', 'catalogCell', { catalogEntryId: 'internet.url' }, 'ParentId'],
                ['an entry on the Id column', 'catalogCell', { catalogEntryId: 'internet.url' }, 'Id'],
                ['a value with the pick', 'catalogCell', { catalogEntryId: 'internet.url', value: '${{ fake.url }}' }, 'Legacy_Code__c'],
                ['an entry id with a typed value', 'typeCell', { catalogEntryId: 'internet.url', value: 'LEG-7' }, 'Legacy_Code__c'],
                ['an entry id with 🎲', 'generateCell', { catalogEntryId: 'internet.url' }, 'Legacy_Code__c']
            ])('drops %s without a word, and runs nothing', async (_description: string, editKind: string, overrides: Record<string, unknown>, fieldApiName: string) => {

                describeWideAccount();
                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                const position = { rowIndex: 0, columnIndex: columnIndexOf('Account', fieldApiName) };

                expect(route(editKind, position, overrides)).toBeUndefined();
                await send(editMessage(editKind, position, overrides));
                expect(generateSpy).not.toHaveBeenCalled();
                expect(lastPage().changedCells).toEqual([]);
                expect(warnings()).toEqual([]);

            });

        });

        describe('a "Faker?" list\'s examples (#734, part 2)', () => {

            const exampleMessage = (overrides: Record<string, unknown> = {}) => ({
                command: 'exampleAdapterFakerCatalogEntry', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Account', fieldApiName: 'Legacy_Code__c', catalogEntryId: 'internet.url', ...overrides
            });

            it('routes a field the load holds a settable column of and an entry for its type, and answers with the entry\'s example in the card\'s backend', async () => {

                await openCockpitAndLoad();
                const exampleSpy = jest.spyOn(RecipeCockpitFieldExample, 'generateFieldExample').mockResolvedValue({ exampleText: 'https://example.test' });

                expect(RecipeCockpitService.routePanelMessage(exampleMessage() as any, panelState())).toEqual({
                    kind: 'exampleAdapterFakerCatalogEntry', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(), objectApiName: 'Account', fieldApiName: 'Legacy_Code__c', catalogEntryId: 'internet.url'
                });
                await send(exampleMessage());

                expect(exampleSpy).toHaveBeenCalledWith('snowfakery', 'Account', 'Legacy_Code__c', '${{fake.url}}');
                expect(postedNamed('fakerCatalogExample')).toEqual([{ command: 'fakerCatalogExample', renderSequence: lastRenderSequence(), treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', fieldApiName: 'Legacy_Code__c', catalogEntryId: 'internet.url', exampleText: 'https://example.test' }]);
                // AN EXAMPLE CHANGES NOTHING: NO CELL, NO RECORD, NO RUN OF THE ADAPTER'S BACKEND
                expect(RecipeCockpitAdapterState.heldUpdaterEdits).toBeUndefined();
                expect(generateSpy).not.toHaveBeenCalled();

            });

            it('answers nothing to a panel closed while the example ran', async () => {

                await openCockpitAndLoad();
                jest.spyOn(RecipeCockpitFieldExample, 'generateFieldExample').mockImplementation(async () => {
                    (RecipeCockpitService as any).recipeCockpitPanel = undefined;
                    return { exampleText: 'https://example.test' };
                });

                await send(exampleMessage());

                expect(postedNamed('fakerCatalogExample')).toEqual([]);

            });

            it('answers a backend\'s refusal on the entry, cut as an example is', async () => {

                await openCockpitAndLoad();
                jest.spyOn(RecipeCockpitFieldExample, 'generateFieldExample').mockResolvedValue({ refusal: 'snowfakery is not installed' });

                await send(exampleMessage());

                expect(postedNamed('fakerCatalogExample').at(-1)).toMatchObject({ catalogEntryId: 'internet.url', refusal: 'snowfakery is not installed' });
                expect(postedNamed('fakerCatalogExample').at(-1)).not.toHaveProperty('exampleText');

            });

            const STALE_REFUSAL = 'the loaded records changed since this list opened. Load records, then open the list again.';

            it.each([
                ['a forged entry id', { catalogEntryId: 'internet.urlz' }],
                ['an entry id named after an object\'s own property', { catalogEntryId: '__proto__' }],
                ['an entry for another <type>', { fieldApiName: 'Rating__c', catalogEntryId: 'number.int.rating' }],
                ['a locked column', { fieldApiName: 'ParentId' }],
                ['the Id column', { fieldApiName: 'Id' }],
                ['a field the load did not read', { fieldApiName: 'Hologram__c' }],
                ['an object the load did not read', { objectApiName: 'Lead' }]
            ])('answers %s with "No example" and runs nothing, so the panel can ask for the next', async (_description: string, overrides: Record<string, unknown>) => {

                describeWideAccount();
                await openCockpitAndLoad();
                const exampleSpy = jest.spyOn(RecipeCockpitFieldExample, 'generateFieldExample');

                expect(RecipeCockpitService.routePanelMessage(exampleMessage(overrides) as any, panelState())).toMatchObject({ kind: 'refuseAdapterFakerCatalogExample' });
                await send(exampleMessage(overrides));
                expect(exampleSpy).not.toHaveBeenCalled();
                expect(postedNamed('fakerCatalogExample')).toEqual([{ ...exampleMessage(overrides), command: 'fakerCatalogExample', refusal: STALE_REFUSAL }]);

            });

            // A LIST OPEN IN GENERATE NEW RECORDS WAITS FOR ITS NEXT EXAMPLE WHILE A LOAD LETS THE RECORDS GO: A DROPPED ASK WOULD STALL EVERY LIST
            it('answers "No example" for a field of records let go since the list opened', async () => {

                await openCockpitAndLoad();
                RecipeCockpitAdapterState.clearHeldUpdaterRecords();
                const exampleSpy = jest.spyOn(RecipeCockpitFieldExample, 'generateFieldExample');

                await send(exampleMessage());

                expect(exampleSpy).not.toHaveBeenCalled();
                expect(postedNamed('fakerCatalogExample')).toEqual([expect.objectContaining({ fieldApiName: 'Legacy_Code__c', catalogEntryId: 'internet.url', refusal: STALE_REFUSAL })]);

            });

            it.each([
                ['another model', { renderSequence: -1 }],
                ['a card that is not on screen', { treeKey: 'Nope-ONLY' }],
                ['an entry id that is not text', { catalogEntryId: 7 }],
                ['a field name that is not text', { fieldApiName: ['Legacy_Code__c'] }]
            ])('drops %s without a word, and runs nothing', async (_description: string, overrides: Record<string, unknown>) => {

                await openCockpitAndLoad();
                const exampleSpy = jest.spyOn(RecipeCockpitFieldExample, 'generateFieldExample');

                expect(RecipeCockpitService.routePanelMessage(exampleMessage(overrides) as any, panelState())).toBeUndefined();
                await send(exampleMessage(overrides));
                expect(exampleSpy).not.toHaveBeenCalled();
                expect(postedNamed('fakerCatalogExample')).toEqual([]);

            });

        });

        describe('what lets the edits go', () => {

            it('starts a new load with no row marked and no cell changed, and takes no value made for the load before it', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });

                await send({ command: 'loadUpdaterRecords', parentObjectApiName: 'Account', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence(),
                    objects: [{ objectApiName: 'Account', whereClause: '' }, { objectApiName: 'Contact', whereClause: '' }, { objectApiName: 'OtherChildObject__c', whereClause: '' }] });

                expect(RecipeCockpitAdapterState.heldUpdaterEdits).toBeUndefined();
                expect(loadedObject('Account')).toMatchObject({ markedRowIndexes: [], changedCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0 } });
                expect(RecipeCockpitAdapterEdits.countUpdatableRecords()).toBe(0);

            });

            it('names the unwritten changes when Change parent object asks, and lets them go with the records', async () => {

                await openCockpitAndLoad();
                await edit('markRow', { rowIndex: 0 });
                await edit('generateCell', { rowIndex: 0, columnIndex: columnIndexOf('Account', 'Legacy_Code__c') });
                confirmationAnswers['Change the parent object'] = 'Change parent object';

                await send({ command: 'changeUpdaterParent', treeKey: ACCOUNT_TREE_KEY, renderSequence: lastRenderSequence() });

                expect(confirmations().at(-1)[1].detail).toContain('The 5 loaded records and the changes made to them, which were not written to the org are let go');
                expect(RecipeCockpitAdapterState.heldUpdaterRecords).toBeUndefined();
                expect(RecipeCockpitAdapterState.heldUpdaterEdits).toBeUndefined();

            });

        });

    });

    describe('rules read without a cockpit', () => {

        it.each([
            ['2026-01-31T09:30:00.000+0000', '2026-01-31T09:30:00.000+00:00'],
            ['2026-01-31T09:30:00-0530', '2026-01-31T09:30:00-05:30'],
            ['2026-01-31T09:30:00.000Z', '2026-01-31T09:30:00.000Z'],
            ['2026-01-31', '2026-01-31'],
            ['Order +0000', 'Order +0000']
        ])('reads a date and time typed as %s, the way an org answers one, as %s', (typedValue, expectedText) => {
            expect(RecipeCockpitAdapterEdits.normalizeTypedText(typedValue)).toBe(expectedText);
        });

        it.each([
            ['a formula', { fieldApiName: 'Score__c', fieldType: 'Number', recipeValue: ReadOnlyFields.formatRecipeValue('formula') }, 'Account', `${RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX}formula`],
            ['a field Salesforce sets from another lookup', { fieldApiName: 'AccountId', fieldType: 'Text', recipeValue: 'Opportunity_NickName.AccountId' }, 'Quote', `${RECIPE_COCKPIT_DERIVED_FIELD_REASON_PREFIX}OpportunityId`]
        ])('locks %s, as the Treecipe tab does, so no cell of it is typed into', (_description, fieldViewModel, objectApiName, expectedReason) => {
            expect(RecipeCockpitAdapterState.findUpdaterFieldLockReason({ objects: [] } as any, objectApiName, fieldViewModel as any)).toBe(expectedReason);
        });

    });

});
