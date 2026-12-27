import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }) },
    window: { showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn(), withProgress: jest.fn() },
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import * as vscode from 'vscode';

import { SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';
import { RecipeCockpitAdapterState } from '../RecipeCockpitAdapterState';
import { RecipeCockpitBranchHeatRun } from '../RecipeCockpitBranchHeatRun';
import { RecipeCockpitBranchParentQuery } from '../RecipeCockpitBranchParentQuery';
import {
    IRecipeCockpitHubForBranchesTab,
    RecipeCockpitBranchesHost
} from '../RecipeCockpitBranchesHost';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { IRecipeCockpitPanelMessage, IRecipeCockpitPanelState } from '../RecipeCockpitViewModel';

/*
    "Use as the Adapter's parent query" (#767), the run: the value is found in the counts the host
    holds, checked with the rule the panel drew it by, written as a WHERE and posted for the
    Adapter's step 1. The rule itself is RecipeCockpitBranchAffinity.test.ts.

    The org of these tests holds 20 Accounts, Customer and Prospect in turn. Every Customer has an
    Opportunity and every Prospect two Cases, so Type = Customer explains the Opportunity branch
    and Type = Prospect the Case branch.
*/

const BRANCHES_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const SHARED_TREE_KEY = 'Account-thru-Case';
const RENDER_SEQUENCE = 7;
const SANDBOX_ORG = { username: 'qa@acme.example', alias: 'qa' };
const ACCOUNT_COUNT = 20;
const CUSTOMER_VALUE = { valueFieldIndex: 0, valueIndex: 0 };

const buildDrawnPanelState = (): IRecipeCockpitPanelState => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    const recipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, BRANCHES_WORKSPACE_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
    const panelState = RecipeCockpitService.buildInitialPanelState(BRANCHES_WORKSPACE_ROOT);
    panelState.recipeDataMessage = { command: 'recipeData', recipe: recipeViewModel, renderSequence: RENDER_SEQUENCE } as IRecipeCockpitPanelState['recipeDataMessage'];
    panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipeViewModel);
    return panelState;
};

const selectOrg = (panelState: IRecipeCockpitPanelState, orgDetail = SANDBOX_ORG) => {
    panelState.dataOrgSelection = { orgIndex: 0, orgDetail: orgDetail, requestSequence: 1, orgTypeDetail: { isSandbox: true, organizationType: 'Enterprise Edition' } } as IRecipeCockpitPanelState['dataOrgSelection'];
};

const buildHub = (panelState: IRecipeCockpitPanelState) => {
    const cockpitPanel = {} as vscode.WebviewPanel;
    const postedMessages: any[] = [];
    const hub: IRecipeCockpitHubForBranchesTab = {
        postToPanel: (_cockpitPanel, hostMessage) => { postedMessages.push(hostMessage); },
        recipeCockpitPanel: cockpitPanel,
        recipeCockpitPanelState: panelState,
        resolveSelectedReadOrg: jest.fn().mockImplementation(async () => { selectOrg(panelState); return SANDBOX_ORG; }),
        routePanelMessage: jest.fn(),
        runPanelAction: jest.fn(),
        recipeCockpitWorkspaceState: { get: () => undefined, update: async () => undefined }
    };
    return { hub, cockpitPanel, postedMessages };
};

const accountId = (accountIndex: number) => `001${String(accountIndex).padStart(12, '0')}`;
const listedIds = (soql: string) => [...soql.matchAll(/'(\w{15})'/g)].map(idMatch => idMatch[1]);

const connectOrg = (accountTypes: readonly string[] = ['Customer', 'Prospect'], isCaseUnderEveryAccount = false) => {
    const connection = {
        query: jest.fn().mockImplementation(async (soql: string) => {
            const objectApiName = /\bFROM (\w+)/.exec(soql)?.[1] ?? '';
            const isCustomer = (parentId: string) => Number(parentId.slice(3)) % 2 === 0;
            const records: Record<string, unknown>[] =
                objectApiName === 'Account' ? Array.from({ length: ACCOUNT_COUNT }, (_unused, accountIndex) => ({ Id: accountId(accountIndex), Type: accountTypes[accountIndex % 2] }))
                : objectApiName === 'Opportunity' ? listedIds(soql).filter(isCustomer).map(parentId => ({ Id: `006${parentId.slice(3)}`, AccountId: parentId }))
                : objectApiName === 'OpportunityLineItem' ? listedIds(soql).map(parentId => ({ OpportunityId: parentId, recordCount: 1 }))
                : objectApiName === 'Case' ? listedIds(soql).filter(parentId => isCaseUnderEveryAccount || !isCustomer(parentId)).map(parentId => ({ AccountId: parentId, recordCount: 2 }))
                : [];
            return { totalSize: records.length, done: true, records: records };
        }),
        queryMore: jest.fn()
    };
    jest.spyOn(SalesforceOrgService, 'getConnection').mockResolvedValue(connection as never);
    return connection;
};

const countRecords = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel) =>
    RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: '' });

const useParentQuery = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel, value = CUSTOMER_VALUE) =>
    RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'useBranchParentQuery', treeKey: SHARED_TREE_KEY, ...value });

const warnings = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.map(warningCall => warningCall[0]);
const parentQueryMessages = (postedMessages: any[]) => postedMessages.filter(postedMessage => postedMessage.command === 'branchParentQuery');

describe('RecipeCockpitBranchParentQuery (#767)', () => {

    beforeEach(() => {
        (vscode.window.showWarningMessage as jest.Mock).mockClear();
        (vscode.window.withProgress as jest.Mock).mockReset();
        (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, { isCancellationRequested: false }));
        RecipeCockpitBranchHeatRun.clearHeldCounts();
        RecipeCockpitAdapterState.heldUpdaterRecords = undefined;
        RecipeCockpitAdapterState.handedBranchQueriesByTreeFolderName.clear();
        RecipeCockpitAdapterState.isUpdaterLoadInFlight = false;
    });

    afterEach(() => {
        RecipeCockpitAdapterState.heldUpdaterRecords = undefined;
        RecipeCockpitAdapterState.isUpdaterLoadInFlight = false;
    });

    test('hands the value that explains a branch to the Adapter as the count root and a WHERE, and asks the org nothing', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        const connection = connectOrg();
        await countRecords(hub, cockpitPanel);
        const queriesSentByCount = connection.query.mock.calls.length;

        await useParentQuery(hub, cockpitPanel);
        await useParentQuery(hub, cockpitPanel, { valueFieldIndex: 0, valueIndex: 1 });

        expect(parentQueryMessages(postedMessages)).toEqual([
            { command: 'branchParentQuery', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, parentObjectApiName: 'Account', whereClause: "Type = 'Customer'" },
            { command: 'branchParentQuery', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, parentObjectApiName: 'Account', whereClause: "Type = 'Prospect'" }
        ]);
        expect(connection.query.mock.calls.length).toBe(queriesSentByCount);
        expect(warnings()).toEqual([]);

    });

    test('remembers the query it handed over, so a load that asks for exactly it is from the branch, and one that changed it is not (#810)', async () => {

        const { hub, cockpitPanel } = buildHub(buildDrawnPanelState());
        connectOrg();
        await countRecords(hub, cockpitPanel);
        await useParentQuery(hub, cockpitPanel);

        const [treeFolderName] = [...RecipeCockpitAdapterState.handedBranchQueriesByTreeFolderName.keys()];
        const findBranch = (parentObjectApiName: string, whereClause: string) => RecipeCockpitAdapterState.findLoadBranchRootObjectApiName(treeFolderName, parentObjectApiName, whereClause);

        expect(findBranch('Account', "Type = 'Customer'")).toBe('Account');
        expect(findBranch('Account', "  Type = 'Customer' ")).toBe('Account');
        expect(findBranch('Account', "Type = 'Customer' AND Name != null")).toBeUndefined();
        expect(findBranch('Contact', "Type = 'Customer'")).toBeUndefined();
        expect(RecipeCockpitAdapterState.findLoadBranchRootObjectApiName('AnotherTree', 'Account', "Type = 'Customer'")).toBeUndefined();

    });

    test('a refused hand-over is not remembered', async () => {

        const { hub, cockpitPanel } = buildHub(buildDrawnPanelState());
        await useParentQuery(hub, cockpitPanel);

        expect(RecipeCockpitAdapterState.handedBranchQueriesByTreeFolderName.size).toBe(0);

    });

    test('a quote or backslash in the value stays inside its literal', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg(["O'Brien \\ Sons' OR Name != '", 'Prospect']);
        await countRecords(hub, cockpitPanel);

        await useParentQuery(hub, cockpitPanel);

        expect(parentQueryMessages(postedMessages).map(parentQueryMessage => parentQueryMessage.whereClause))
            .toEqual(["Type = 'O\\'Brien \\\\ Sons\\' OR Name != \\''"]);

    });

    test('a value with a line break is refused: a WHERE is one line', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg(['Customer\nOR Id != null', 'Prospect']);
        await countRecords(hub, cockpitPanel);
        (vscode.window.showWarningMessage as jest.Mock).mockClear();

        await useParentQuery(hub, cockpitPanel);

        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings()).toEqual(['The parent query was not handed to the Treecipe Adapter: the value holds a line break or control character, which a WHERE cannot hold.']);

    });

    test('before a count there is nothing to hand over', async () => {

        const panelState = buildDrawnPanelState();
        selectOrg(panelState);
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);

        await useParentQuery(hub, cockpitPanel);

        expect(postedMessages).toEqual([]);
        expect(warnings()).toEqual(['The parent query was not handed to the Treecipe Adapter: the record counts it came from are no longer held. Count records again on the Branches tab.']);

    });

    test('after "Count from here", the counts held under the chosen root are the ones read, not refused as let go (#797)', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg();
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecordsFrom', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity' });
        (vscode.window.showWarningMessage as jest.Mock).mockClear();

        await useParentQuery(hub, cockpitPanel);

        // Opportunity IS READ WITH NO VALUE FIELD IN THIS FIXTURE: THE COUNTS ARE FOUND, AND HOLD NO SUCH VALUE
        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings()).toEqual(['The parent query was not handed to the Treecipe Adapter: the count holds no such value. Count records again on the Branches tab.']);

    });

    test('counts of another org than the one selected now are not used', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        connectOrg();
        await countRecords(hub, cockpitPanel);
        selectOrg(panelState, { username: 'uat@acme.example', alias: 'uat' });

        await useParentQuery(hub, cockpitPanel);

        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings()[0]).toContain('the record counts it came from are no longer held');

    });

    test('indexes the count does not hold are refused', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg();
        await countRecords(hub, cockpitPanel);

        await useParentQuery(hub, cockpitPanel, { valueFieldIndex: 0, valueIndex: 2 });
        await useParentQuery(hub, cockpitPanel, { valueFieldIndex: 1, valueIndex: 0 });

        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings()).toEqual(Array(2).fill('The parent query was not handed to the Treecipe Adapter: the count holds no such value. Count records again on the Branches tab.'));

    });

    test('a value the count read but that explains no branch is refused: the host applies the rule again', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        // EVERY ACCOUNT HAS CASES, SO Prospect, HALF OF THEM, EXPLAINS NO BRANCH
        connectOrg(['Customer', 'Prospect'], true);
        await countRecords(hub, cockpitPanel);

        await useParentQuery(hub, cockpitPanel, { valueFieldIndex: 0, valueIndex: 1 });

        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings()).toEqual(['The parent query was not handed to the Treecipe Adapter: the value no longer explains a branch. Count records again on the Branches tab.']);

    });

    test('a mark that leaves the tree with other branches is read before the value is handed over', async () => {

        const panelState = buildDrawnPanelState();
        const storedState = new Map<string, unknown>();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        const markingHub = { ...hub, recipeCockpitWorkspaceState: { get: (key: string) => storedState.get(key), update: async (key: string, value: unknown) => { storedState.set(key, value); } } } as IRecipeCockpitHubForBranchesTab;
        connectOrg();
        await countRecords(markingHub, cockpitPanel);

        // Account NO LONGER SHARED: THE COUNT ROOT MOVES OR GOES, SO THE HELD COUNTS ARE NOT THIS TREE'S ANY MORE
        await RecipeCockpitBranchesHost.executePanelAction(markingHub, cockpitPanel, { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Account', isShared: false });
        await RecipeCockpitBranchesHost.executePanelAction(markingHub, cockpitPanel, { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', isShared: true });
        await useParentQuery(markingHub, cockpitPanel);

        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings().length).toBe(1);

    });

    test('while the Adapter holds loaded records for the tree the hand-off is refused, and says what to do', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        connectOrg();
        await countRecords(hub, cockpitPanel);
        RecipeCockpitAdapterState.heldUpdaterRecords = { workspaceRoot: panelState.workspaceRoot, folderName: SHARED_TREE_KEY } as typeof RecipeCockpitAdapterState.heldUpdaterRecords;

        await useParentQuery(hub, cockpitPanel);

        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings()).toEqual([
            'The parent query was not handed to the Treecipe Adapter: the Treecipe Adapter holds loaded records for Account-thru-Case. Choose "Change parent object" in the Treecipe Adapter first.'
        ]);

        // A LOAD OF ANOTHER TREE IS NOT THIS TREE'S
        RecipeCockpitAdapterState.heldUpdaterRecords = { workspaceRoot: panelState.workspaceRoot, folderName: 'Lead-ONLY' } as typeof RecipeCockpitAdapterState.heldUpdaterRecords;
        await useParentQuery(hub, cockpitPanel);

        expect(parentQueryMessages(postedMessages).length).toBe(1);

    });

    test('while the Adapter is loading records the hand-off is refused: they belong to the parent they are loaded under', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg();
        await countRecords(hub, cockpitPanel);
        RecipeCockpitAdapterState.isUpdaterLoadInFlight = true;

        await useParentQuery(hub, cockpitPanel);

        expect(parentQueryMessages(postedMessages)).toEqual([]);
        expect(warnings()).toEqual([
            'The parent query was not handed to the Treecipe Adapter: the Treecipe Adapter is loading records, which belong to the parent they are loaded under. Try again when the load ends.'
        ]);

    });

    test('a count made under a WHERE keeps it: the value was found among those records', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg();
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: "where Name LIKE 'A%' OR Name LIKE 'B%'" });

        await useParentQuery(hub, cockpitPanel);

        expect(parentQueryMessages(postedMessages).map(parentQueryMessage => parentQueryMessage.whereClause)).toEqual(["(Name LIKE 'A%' OR Name LIKE 'B%') AND Type = 'Customer'"]);

    });

    test('a count\'s WHERE and the value that together pass the Adapter\'s WHERE length are refused', () => {

        const drawnTree = { treeKey: SHARED_TREE_KEY, folderName: SHARED_TREE_KEY, objects: [{ objectApiName: 'Account', parentLookups: [] }] };
        const longCountWhere = `Name IN ('${'a'.repeat(3990)}')`;

        expect(RecipeCockpitBranchParentQuery.buildWhereClause(drawnTree, 'Account', { kind: 'picklist', fieldApiName: 'Type', values: [] }, 'Customer', longCountWhere))
            .toEqual({ refusal: 'the count\'s WHERE and the value together are longer than the 4000 characters the Adapter\'s WHERE takes.' });

    });

    test('a record type is written by its developer name', () => {

        const drawnTree = { treeKey: SHARED_TREE_KEY, folderName: SHARED_TREE_KEY, objects: [{ objectApiName: 'Account', parentLookups: [] }] };

        expect(RecipeCockpitBranchParentQuery.buildWhereClause(drawnTree, 'Account', { kind: 'recordType', fieldApiName: '', values: [] }, 'Retail_Account'))
            .toEqual({ parentObjectApiName: 'Account', whereClause: "RecordType.DeveloperName = 'Retail_Account'" });
        expect(RecipeCockpitBranchParentQuery.buildWhereClause(drawnTree, 'Account', { kind: 'picklist', fieldApiName: 'Type; DROP', values: [] }, 'Retail'))
            .toEqual({ refusal: expect.stringContaining('is not a field api name') });
        expect(RecipeCockpitBranchParentQuery.buildWhereClause(drawnTree, 'Contact', { kind: 'recordType', fieldApiName: '', values: [] }, 'Retail'))
            .toEqual({ refusal: 'Contact is not an object of this tree.' });

    });

    describe('the router', () => {

        const route = (panelMessage: Record<string, unknown>) =>
            RecipeCockpitBranchesHost.routePanelMessage({ command: 'useBranchParentQuery', treeKey: SHARED_TREE_KEY, ...panelMessage } as IRecipeCockpitPanelMessage, buildDrawnPanelState());

        test('takes two indexes and nothing else: a value or WHERE the panel adds is not read', () => {

            expect(route({ valueFieldIndex: 0, valueIndex: 3, value: "x' OR Name != '", whereClause: 'Id != null', parentObjectApiName: 'User' }))
                .toEqual({ kind: 'useBranchParentQuery', treeKey: SHARED_TREE_KEY, valueFieldIndex: 0, valueIndex: 3 });

        });

        test.each([
            ['a missing index', { valueFieldIndex: 0 }],
            ['a negative index', { valueFieldIndex: -1, valueIndex: 0 }],
            ['a fraction', { valueFieldIndex: 0, valueIndex: 0.5 }],
            ['text', { valueFieldIndex: '0', valueIndex: 0 }],
            ['a tree the panel did not draw', { valueFieldIndex: 0, valueIndex: 0, treeKey: 'Another-Tree' }]
        ])('refuses %s', (_caseName, panelMessage) => {
            expect(route(panelMessage)).toBeUndefined();
        });

    });

});
