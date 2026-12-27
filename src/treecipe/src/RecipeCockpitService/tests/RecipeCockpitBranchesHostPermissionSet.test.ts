import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }) },
    env: { openExternal: jest.fn(), clipboard: { writeText: jest.fn() } },
    window: { showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn(), withProgress: jest.fn(), showQuickPick: jest.fn() },
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    ProgressLocation: { Notification: 15 },
    ViewColumn: { One: 1 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Workspace: 2 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }), parse: (uriValue: string) => ({ toString: () => uriValue }) }
}), { virtual: true });

import * as vscode from 'vscode';

import { SalesforceOrgService } from '../../SalesforceOrgService/SalesforceOrgService';
import { RecipeCockpitBranchHeatRun } from '../RecipeCockpitBranchHeatRun';
import { RecipeCockpitBranchPermissionSetSearch } from '../RecipeCockpitBranchPermissionSetSearch';
import {
    IRecipeCockpitHubForBranchesTab,
    RecipeCockpitBranchesHost
} from '../RecipeCockpitBranchesHost';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { IRecipeCockpitPanelMessage, IRecipeCockpitPanelState } from '../RecipeCockpitViewModel';

/*
    "Find permission set…" (#798), the Branches host's half: the router takes a drawn tree's key
    and an object it lists, and the executor hands the search only an object whose held count the
    org refused to read. The search itself is RecipeCockpitBranchPermissionSetSearch.test.ts.

    The org of these tests refuses Case as an unsupported type, times out on Opportunity, and
    counts the rest.
*/

const BRANCHES_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const SHARED_TREE_KEY = 'Account-thru-Case';
const RENDER_SEQUENCE = 7;
const SANDBOX_ORG = { username: 'qa@acme.example', alias: 'qa' };

const buildDrawnPanelState = (): IRecipeCockpitPanelState => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    const recipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, BRANCHES_WORKSPACE_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
    const panelState = RecipeCockpitService.buildInitialPanelState(BRANCHES_WORKSPACE_ROOT);
    panelState.recipeDataMessage = { command: 'recipeData', recipe: recipeViewModel, renderSequence: RENDER_SEQUENCE } as IRecipeCockpitPanelState['recipeDataMessage'];
    panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipeViewModel);
    return panelState;
};

const selectOrg = (panelState: IRecipeCockpitPanelState, isSandbox: boolean) => {
    panelState.dataOrgSelection = { orgIndex: 0, orgDetail: SANDBOX_ORG, requestSequence: 1, orgTypeDetail: { isSandbox: isSandbox, organizationType: 'Enterprise Edition' } } as IRecipeCockpitPanelState['dataOrgSelection'];
};

const buildHub = (panelState: IRecipeCockpitPanelState, isSandbox = true) => {
    const cockpitPanel = {} as vscode.WebviewPanel;
    const hub: IRecipeCockpitHubForBranchesTab = {
        postToPanel: jest.fn(),
        recipeCockpitPanel: cockpitPanel,
        recipeCockpitPanelState: panelState,
        resolveSelectedReadOrg: jest.fn().mockImplementation(async () => { selectOrg(panelState, isSandbox); return SANDBOX_ORG; }),
        routePanelMessage: jest.fn(),
        runPanelAction: jest.fn(),
        recipeCockpitWorkspaceState: { get: () => undefined, update: async () => undefined }
    };
    return { hub, cockpitPanel };
};

const connectOrg = (caseRefusal = "INVALID_TYPE: sObject type 'Case' is not supported.") => {
    const connection = {
        query: jest.fn().mockImplementation(async (soql: string) => {
            const objectApiName = /\bFROM (\w+)/.exec(soql)?.[1] ?? '';
            if ( objectApiName === 'Case' ) { throw new Error(caseRefusal); }
            if ( objectApiName === 'Opportunity' ) { throw new Error('QUERY_TIMEOUT: Your query request was running for too long.'); }
            const records = objectApiName === 'Account' ? [{ Id: '001000000000001' }] : [];
            return { totalSize: records.length, done: true, records: records };
        }),
        queryMore: jest.fn()
    };
    jest.spyOn(SalesforceOrgService, 'getConnection').mockResolvedValue(connection as never);
};

const route = (panelState: IRecipeCockpitPanelState, panelMessage: IRecipeCockpitPanelMessage) => RecipeCockpitService.routePanelMessage(panelMessage, panelState);

const findPermissionSet = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel, objectApiName: string) =>
    RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'findBranchPermissionSet', treeKey: SHARED_TREE_KEY, objectApiName: objectApiName });

describe('RecipeCockpitBranchesHost: Find permission set… (#798)', () => {

    beforeEach(() => {
        (vscode.window.showWarningMessage as jest.Mock).mockClear();
        (vscode.window.withProgress as jest.Mock).mockReset();
        (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, { isCancellationRequested: false }));
        RecipeCockpitBranchHeatRun.clearHeldCounts();
    });

    test('routes a drawn tree\'s key and an object it lists, and nothing else the panel names', () => {

        const panelState = buildDrawnPanelState();

        expect(route(panelState, { command: 'findBranchPermissionSet', treeKey: SHARED_TREE_KEY, objectApiName: 'Case', orgUsername: 'x', lookups: ['y'] } as IRecipeCockpitPanelMessage))
            .toEqual({ kind: 'findBranchPermissionSet', treeKey: SHARED_TREE_KEY, objectApiName: 'Case' });
        expect(route(panelState, { command: 'findBranchPermissionSet', treeKey: SHARED_TREE_KEY, objectApiName: 'Gadget__c' })).toBeUndefined();
        expect(route(panelState, { command: 'findBranchPermissionSet', treeKey: SHARED_TREE_KEY, objectApiName: 'Case\nAccount' })).toBeUndefined();
        expect(route(panelState, { command: 'findBranchPermissionSet', treeKey: 'Not-A-Tree', objectApiName: 'Case' })).toBeUndefined();
        expect(route(panelState, { command: 'findBranchPermissionSet', treeKey: SHARED_TREE_KEY })).toBeUndefined();

    });

    test('hands the search an object the org refused to read, with its followed lookups and the counted org', async () => {

        connectOrg();
        const searchSpy = jest.spyOn(RecipeCockpitBranchPermissionSetSearch, 'searchFromPanel').mockResolvedValue();
        const { hub, cockpitPanel } = buildHub(buildDrawnPanelState());

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: '' });
        await findPermissionSet(hub, cockpitPanel, 'Case');

        expect(searchSpy).toHaveBeenCalledTimes(1);
        expect(searchSpy.mock.calls[0].slice(2)).toEqual([SHARED_TREE_KEY, 'Case', ['AccountId'], undefined, { orgUsername: 'qa@acme.example', orgLabel: 'qa · qa@acme.example', isSandbox: true }]);

    });

    test.each([
        ["No such column 'AccountId' on entity 'Case'. If you are attempting to use a custom field, be sure to append the '__c' after the custom field name."],
        ["Didn't understand relationship 'Account' in field path. If you are attempting to use a custom relationship, be sure to append the '__r' after the custom relationship name."]
    ])('a whole count refused with the org\'s words for a hidden lookup hands the search that field: %s', async (caseRefusal) => {

        connectOrg(caseRefusal);
        const searchSpy = jest.spyOn(RecipeCockpitBranchPermissionSetSearch, 'searchFromPanel').mockResolvedValue();
        const { hub, cockpitPanel } = buildHub(buildDrawnPanelState());

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: '' });
        await findPermissionSet(hub, cockpitPanel, 'Case');

        expect(searchSpy.mock.calls[0].slice(3, 6)).toEqual(['Case', ['AccountId'], 'AccountId']);

    });

    test('says the counted org is production when the selection answered so', async () => {

        connectOrg();
        const searchSpy = jest.spyOn(RecipeCockpitBranchPermissionSetSearch, 'searchFromPanel').mockResolvedValue();
        const { hub, cockpitPanel } = buildHub(buildDrawnPanelState(), false);

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: '' });
        await findPermissionSet(hub, cockpitPanel, 'Case');

        expect(searchSpy.mock.calls[0][6]).toMatchObject({ isSandbox: false });

    });

    test('searches nothing for a timeout, a counted object, or with no count held', async () => {

        connectOrg();
        const searchSpy = jest.spyOn(RecipeCockpitBranchPermissionSetSearch, 'searchFromPanel').mockResolvedValue();
        const { hub, cockpitPanel } = buildHub(buildDrawnPanelState());

        await findPermissionSet(hub, cockpitPanel, 'Case');
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: '' });
        await findPermissionSet(hub, cockpitPanel, 'Opportunity');
        await findPermissionSet(hub, cockpitPanel, 'Account');

        expect(searchSpy).not.toHaveBeenCalled();

    });

});
