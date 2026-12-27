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
import { RecipeCockpitBranchFieldHeatRun } from '../RecipeCockpitBranchFieldHeatRun';
import { RecipeCockpitBranchHeatRun } from '../RecipeCockpitBranchHeatRun';
import {
    IRecipeCockpitHubForBranchesTab,
    RecipeCockpitBranchesHost
} from '../RecipeCockpitBranchesHost';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { IRecipeCockpitPanelState } from '../RecipeCockpitViewModel';

/*
    "Count field values" on a branch (#769), the run: it reads the records the held record count
    read, in that count's org, posts the counts and keeps them beside it, and ends in one
    notification. The queries themselves are RecipeCockpitBranchFieldHeatQuery.test.ts.
*/

const BRANCHES_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const SHARED_TREE_KEY = 'Account-thru-Case';
const RENDER_SEQUENCE = 7;
const QA_ORG = { username: 'qa@acme.example', alias: 'qa' };
const OPPORTUNITY_BRANCH_INDEX = 0;

const buildDrawnPanelState = (): IRecipeCockpitPanelState => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    const recipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, BRANCHES_WORKSPACE_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
    const panelState = RecipeCockpitService.buildInitialPanelState(BRANCHES_WORKSPACE_ROOT);
    panelState.recipeDataMessage = { command: 'recipeData', recipe: recipeViewModel, renderSequence: RENDER_SEQUENCE } as IRecipeCockpitPanelState['recipeDataMessage'];
    panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipeViewModel);
    return panelState;
};

const selectOrg = (panelState: IRecipeCockpitPanelState, orgDetail = QA_ORG) => {
    panelState.dataOrgSelection = { orgIndex: 0, orgDetail: orgDetail, requestSequence: 1, orgTypeDetail: { isSandbox: true, organizationType: 'Developer Edition' } } as IRecipeCockpitPanelState['dataOrgSelection'];
};

const buildHub = (panelState: IRecipeCockpitPanelState) => {
    const cockpitPanel = {} as vscode.WebviewPanel;
    const postedMessages: any[] = [];
    const hub: IRecipeCockpitHubForBranchesTab = {
        postToPanel: (_cockpitPanel, hostMessage) => { postedMessages.push(hostMessage); },
        recipeCockpitPanel: cockpitPanel,
        recipeCockpitPanelState: panelState,
        resolveSelectedReadOrg: jest.fn().mockImplementation(async () => { selectOrg(panelState); return QA_ORG; }),
        routePanelMessage: jest.fn(),
        runPanelAction: jest.fn(),
        recipeCockpitWorkspaceState: { get: () => undefined, update: async () => undefined }
    };
    return { hub, cockpitPanel, postedMessages };
};

const idPage = (prefix: string, count: number) => ({
    totalSize: count, done: true, records: Array.from({ length: count }, (_unused, index) => ({ Id: `${prefix}${String(index).padStart(12, '0')}` }))
});

/*
    An org with 2 Accounts, 3 Opportunities under the first, and the rest counted. A field count
    is answered with recordCount and each field's filled count from FILLED_BY_FIELD; a field in
    refusedFields makes its query throw.
*/
const FILLED_BY_FIELD: Record<string, number> = { Name: 2, AccountId: 0, Quantity: 5, OpportunityId: 5 };
const connectOrg = (refusedFields: string[] = []) => {
    const connection = {
        query: jest.fn().mockImplementation(async (soql: string) => {
            if ( soql.startsWith('SELECT COUNT(Id) recordCount') ) {
                const countedFields = [...soql.matchAll(/COUNT\((\w+)\) (f\d+)/g)];
                if ( countedFields.some(([, fieldApiName]) => refusedFields.includes(fieldApiName)) ) {
                    throw Object.assign(new Error('No such column'), { errorCode: 'INVALID_FIELD' });
                }
                const row: Record<string, unknown> = { recordCount: /FROM Opportunity\b/.test(soql) ? 3 : 5 };
                countedFields.forEach(([, fieldApiName, alias]) => { row[alias] = FILLED_BY_FIELD[fieldApiName] ?? 0; });
                return { totalSize: 1, done: true, records: [row] };
            }
            const objectApiName = /\bFROM (\w+)/.exec(soql)?.[1] ?? '';
            const narrowing = /WHERE (\w+) IN \('([^']+)'/.exec(soql);
            if ( objectApiName === 'Account' ) { return idPage('001', 2); }
            if ( objectApiName === 'Opportunity' ) { return { ...idPage('006', 3), records: idPage('006', 3).records.map(record => ({ AccountId: narrowing?.[2], ...record })) }; }
            return { totalSize: 1, done: true, records: [{ [narrowing?.[1] ?? 'x']: narrowing?.[2], recordCount: 5 }] };
        }),
        queryMore: jest.fn(),
        insert: jest.fn(), update: jest.fn(), upsert: jest.fn(), destroy: jest.fn(), delete: jest.fn(), create: jest.fn(),
        request: jest.fn(), requestPost: jest.fn(), requestPatch: jest.fn(), requestDelete: jest.fn()
    };
    const getConnection = jest.spyOn(SalesforceOrgService, 'getConnection').mockResolvedValue(connection as never);
    return { connection, getConnection, sentQueries: () => connection.query.mock.calls.map(queryCall => queryCall[0] as string) };
};

const countRecords = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel) =>
    RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: '' });

const countFieldValues = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel, branchIndex = OPPORTUNITY_BRANCH_INDEX) =>
    RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchFieldValues', treeKey: SHARED_TREE_KEY, branchIndex: branchIndex });

const warnings = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.map(warningCall => warningCall[0]);
const informations = () => (vscode.window.showInformationMessage as jest.Mock).mock.calls.map(informationCall => informationCall[0]);

describe('RecipeCockpitBranchFieldHeatRun (#769)', () => {

    let cancellationToken: { isCancellationRequested: boolean };

    beforeEach(() => {
        cancellationToken = { isCancellationRequested: false };
        (vscode.window.showWarningMessage as jest.Mock).mockClear();
        (vscode.window.showInformationMessage as jest.Mock).mockClear();
        (vscode.window.withProgress as jest.Mock).mockReset();
        (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, cancellationToken));
        RecipeCockpitBranchHeatRun.clearHeldCounts();
        RecipeCockpitBranchFieldHeatRun.clearHeldCounts();
    });

    const countedSetup = async () => {
        const panelState = buildDrawnPanelState();
        const setup = buildHub(panelState);
        const org = connectOrg();
        await countRecords(setup.hub, setup.cockpitPanel);
        setup.postedMessages.length = 0;
        org.connection.query.mockClear();
        (vscode.window.showInformationMessage as jest.Mock).mockClear();
        return { panelState, ...setup, ...org };
    };

    test('counts each object of the branch over the records the record count read, posts the counts and says so once', async () => {

        const { hub, cockpitPanel, postedMessages, sentQueries, getConnection } = await countedSetup();

        await countFieldValues(hub, cockpitPanel);

        expect(getConnection).toHaveBeenLastCalledWith(QA_ORG.username);
        expect(sentQueries().every(sentQuery => sentQuery.startsWith('SELECT COUNT(Id) recordCount'))).toBeTrue();
        expect(sentQueries()).toContain("SELECT COUNT(Id) recordCount, COUNT(Name) f0, COUNT(AccountId) f1 FROM Opportunity WHERE AccountId IN ('001000000000000', '001000000000001')");
        expect(postedMessages).toEqual([
            { command: 'treeBranchFieldHeatState', isRunning: true, treeKey: SHARED_TREE_KEY },
            {
                command: 'treeBranchFieldHeat', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, orgLabel: 'qa · qa@acme.example',
                objectCounts: [
                    { objectApiName: 'Opportunity', status: 'counted', recordCount: 3, isUnderPartialSet: false, fieldCounts: [
                        { fieldApiName: 'Name', status: 'counted', filledCount: 2 }, { fieldApiName: 'AccountId', status: 'counted', filledCount: 0 }
                    ] },
                    { objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 5, isUnderPartialSet: false, fieldCounts: [
                        { fieldApiName: 'Quantity', status: 'counted', filledCount: 5 }, { fieldApiName: 'OpportunityId', status: 'counted', filledCount: 5 }
                    ] }
                ]
            },
            { command: 'treeBranchFieldHeatState', isRunning: false, treeKey: SHARED_TREE_KEY }
        ]);
        expect(informations()).toEqual(['Counted the field values of 2 objects of branch Opportunity in qa · qa@acme.example: 1 field holds no value.']);
        expect(warnings()).toEqual([]);

    });

    test('after "Count from here", counts under the chosen root: the record counts held under it are the ones read (#797)', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        connectOrg();
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecordsFrom', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity' });
        postedMessages.length = 0;
        (vscode.window.showWarningMessage as jest.Mock).mockClear();

        await countFieldValues(hub, cockpitPanel);

        expect(warnings()).toEqual([]);
        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchFieldHeatState', 'treeBranchFieldHeat', 'treeBranchFieldHeatState']);

    });

    test('a field the org refuses is a warning that names how many, and the rest still post', async () => {

        const { hub, cockpitPanel, postedMessages } = await countedSetup();
        const refusingOrg = connectOrg(['Quantity']);

        await countFieldValues(hub, cockpitPanel);

        expect(postedMessages.find(hostMessage => hostMessage.command === 'treeBranchFieldHeat').objectCounts[1].fieldCounts[0]).toEqual({ fieldApiName: 'Quantity', status: 'notReadable', reason: 'No such column' });
        expect(warnings()).toEqual([expect.stringContaining('1 field is not readable')]);
        expect(refusingOrg.sentQueries().length).toBeGreaterThan(0);

    });

    test('with no record count held for the selected org, says to count records first and asks no org', async () => {

        const panelState = buildDrawnPanelState();
        selectOrg(panelState);
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        const { getConnection } = connectOrg();

        await countFieldValues(hub, cockpitPanel);

        expect(getConnection).not.toHaveBeenCalled();
        expect(warnings()).toEqual([expect.stringContaining('count records in the org selected in Target Org Manager first')]);
        expect(postedMessages).toEqual([{ command: 'treeBranchFieldHeatState', isRunning: false, treeKey: SHARED_TREE_KEY }]);

    });

    test('shares the record count\'s one run per window', async () => {

        const { hub, cockpitPanel, getConnection } = await countedSetup();
        getConnection.mockClear();

        expect(RecipeCockpitBranchHeatRun.tryClaimCountRun()).toBeTrue();
        await countFieldValues(hub, cockpitPanel);
        RecipeCockpitBranchHeatRun.releaseCountRun();

        expect(getConnection).not.toHaveBeenCalled();
        expect(warnings()).toEqual([expect.stringContaining('another count is running')]);

    });

    test('a cancel keeps nothing, and posts no counts', async () => {

        const { hub, cockpitPanel, postedMessages, panelState } = await countedSetup();
        cancellationToken.isCancellationRequested = true;

        await countFieldValues(hub, cockpitPanel);

        expect(postedMessages.map(hostMessage => hostMessage.command)).toEqual(['treeBranchFieldHeatState', 'treeBranchFieldHeatState']);
        expect(warnings()).toEqual([expect.stringContaining('was cancelled, so no count was kept')]);
        expect(RecipeCockpitBranchFieldHeatRun.findHeldFieldCounts(panelState, panelState.recipeDataMessage!.recipe.trees.find(tree => tree.treeKey === SHARED_TREE_KEY)!, 'Account')).toBeUndefined();

    });

    test('the counts are held beside the record counts, posted again when the tab opens, and let go with them', async () => {

        const { hub, cockpitPanel, postedMessages, panelState } = await countedSetup();
        await countFieldValues(hub, cockpitPanel);
        postedMessages.length = 0;

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
        expect(postedMessages.map(hostMessage => hostMessage.command)).toEqual(['treeBranchChoices', 'treeBranchHeat', 'treeBranchFieldHeat']);

        // A NEW RECORD COUNT REPLACES THE COUNTS THE FIELDS WERE READ UNDER
        await countRecords(hub, cockpitPanel);
        postedMessages.length = 0;
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
        expect(postedMessages.map(hostMessage => hostMessage.command)).toEqual(['treeBranchChoices', 'treeBranchHeat']);
        expect(panelState.treeBranchFieldHeatStateMessage).toEqual({ command: 'treeBranchFieldHeatState', isRunning: false, treeKey: SHARED_TREE_KEY });

    });

    test('a connection that cannot be opened, or a run that throws, is one warning and keeps nothing', async () => {

        const { hub, cockpitPanel, getConnection, postedMessages } = await countedSetup();

        getConnection.mockRejectedValueOnce(new Error('token https://login.example/secret'));
        await countFieldValues(hub, cockpitPanel);
        expect(warnings()).toEqual([expect.stringContaining('could not be connected to')]);
        expect(warnings()[0]).not.toContain('secret');

        (vscode.window.withProgress as jest.Mock).mockRejectedValueOnce(new Error('socket hang up'));
        await countFieldValues(hub, cockpitPanel);
        expect(warnings()[1]).toContain('failed: socket hang up');
        expect(postedMessages.filter(hostMessage => hostMessage.command === 'treeBranchFieldHeat')).toEqual([]);

    });

    test('counts that finish after the record counts were let go, or another org chosen, are not kept', async () => {

        const { hub, cockpitPanel, postedMessages, panelState } = await countedSetup();
        (vscode.window.withProgress as jest.Mock).mockImplementationOnce(async (_options: unknown, progressTask: any) => {
            const fieldHeatCounts = await progressTask({ report: jest.fn() }, cancellationToken);
            selectOrg(panelState, { username: 'prod@acme.example', alias: 'prod' });
            return fieldHeatCounts;
        });

        await countFieldValues(hub, cockpitPanel);

        expect(warnings()).toEqual([expect.stringContaining('are no longer held, so no count was kept')]);
        expect(postedMessages.filter(hostMessage => hostMessage.command === 'treeBranchFieldHeat')).toEqual([]);

    });

    test('the router takes a branch index and nothing else, and an index the tree has no branch at counts nothing', async () => {

        const { panelState, hub, cockpitPanel, getConnection } = await countedSetup();
        panelState.treeHistoryAllowLists.nameableTreeKeys.add(SHARED_TREE_KEY);
        const route = (overrides: Record<string, unknown>) => RecipeCockpitBranchesHost.routePanelMessage({ command: 'countBranchFieldValues', treeKey: SHARED_TREE_KEY, ...overrides }, panelState);

        expect(route({ branchIndex: 2 })).toEqual({ kind: 'countBranchFieldValues', treeKey: SHARED_TREE_KEY, branchIndex: 2 });
        [-1, 1.5, '1', null, undefined, Number.MAX_VALUE].forEach(branchIndex => expect(route({ branchIndex })).toBeUndefined());
        expect(RecipeCockpitBranchesHost.routePanelMessage({ command: 'countBranchFieldValues', treeKey: 'Nope', branchIndex: 0 }, panelState)).toBeUndefined();

        getConnection.mockClear();
        await countFieldValues(hub, cockpitPanel, 9);
        expect(getConnection).not.toHaveBeenCalled();

    });

    test('a replayed panel is told a run is in flight', () => {

        const panelState = buildDrawnPanelState();
        panelState.treeBranchFieldHeatStateMessage = { command: 'treeBranchFieldHeatState', isRunning: true, treeKey: SHARED_TREE_KEY };

        expect(RecipeCockpitBranchesHost.buildReplayMessages(panelState)).toEqual([{ command: 'treeBranchFieldHeatState', isRunning: true, treeKey: SHARED_TREE_KEY }]);

    });

});
