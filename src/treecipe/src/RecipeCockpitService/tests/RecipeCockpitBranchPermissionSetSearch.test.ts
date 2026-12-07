import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }) },
    env: { openExternal: jest.fn(), clipboard: { writeText: jest.fn() } },
    window: { createWebviewPanel: jest.fn(), showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showErrorMessage: jest.fn(), showQuickPick: jest.fn() },
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ProgressLocation: { Notification: 15, Window: 10 },
    ConfigurationTarget: { Workspace: 2 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }), parse: (uriValue: string) => ({ toString: () => uriValue }) }
}), { virtual: true });

import {
    IBranchPermissionSetCountedOrg,
    IRecipeCockpitHubForBranchPermissionSetSearch,
    RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL,
    RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL,
    RecipeCockpitBranchPermissionSetSearch
} from '../RecipeCockpitBranchPermissionSetSearch';
import { RecipeCockpitPermissionSetAssign } from '../RecipeCockpitPermissionSetAssign';
import { RecipeCockpitService } from '../RecipeCockpitService';
import type { IRecipeCockpitPanelState, RecipeCockpitPanelAction } from '../RecipeCockpitViewModel';

const WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchPermissionSetWorkspace');
const BROKEN_PATH = 'force-app/main/default/permissionsets/Broken.permissionset-meta.xml';
const SANDBOX_ORG: IBranchPermissionSetCountedOrg = { orgUsername: 'qa@acme.example', orgLabel: 'qa · qa@acme.example', isSandbox: true };
const PRODUCTION_ORG: IBranchPermissionSetCountedOrg = { orgUsername: 'admin@acme.example', orgLabel: 'prod · admin@acme.example', isSandbox: false };

const showInformationMessage = vscode.window.showInformationMessage as jest.Mock;
const showWarningMessage = vscode.window.showWarningMessage as jest.Mock;

// A PANEL STATE WHOSE RECIPE HOLDS Gadget__c, ITS LOOKUP TO Account AND A MASTER-DETAIL TO Widget__c
const buildPanelState = (workspaceRoot = WORKSPACE_ROOT): IRecipeCockpitPanelState => {
    const panelState = RecipeCockpitService.buildInitialPanelState(workspaceRoot);
    panelState.recipeDataMessage = {
        command: 'recipeData', renderSequence: 1,
        recipe: { objects: [{ objectApiName: 'Gadget__c', fields: [
            { fieldApiName: 'Account__c', fieldType: 'Lookup' },
            { fieldApiName: 'Widget__c', fieldType: 'MasterDetail' },
            { fieldApiName: 'Owner__c', fieldType: 'Lookup', requiredBy: 'field' }
        ] }] }
    } as unknown as IRecipeCockpitPanelState['recipeDataMessage'];
    panelState.dataOrgSelection = { orgIndex: 0, orgDetail: { username: SANDBOX_ORG.orgUsername }, requestSequence: 1 } as IRecipeCockpitPanelState['dataOrgSelection'];
    return panelState;
};

const buildHub = (panelState = buildPanelState(), routedAction?: RecipeCockpitPanelAction) => {
    const cockpitPanel = {} as vscode.WebviewPanel;
    const routedMessages: unknown[] = [];
    const ranActions: RecipeCockpitPanelAction[] = [];
    const hub: IRecipeCockpitHubForBranchPermissionSetSearch = {
        recipeCockpitPanel: cockpitPanel,
        recipeCockpitPanelState: panelState,
        routePanelMessage: (panelMessage) => { routedMessages.push(panelMessage); return routedAction; },
        runPanelAction: async (_cockpitPanel, panelAction) => { ranActions.push(panelAction); }
    };
    return { hub, cockpitPanel, routedMessages, ranActions };
};

// THE NOTIFICATION'S HAND-OFF IS NOT AWAITED BY THE RUN: LET ITS PROMISE CHAIN SETTLE
const settle = () => new Promise(resolve => setImmediate(resolve));

describe('RecipeCockpitBranchPermissionSetSearch (#798)', () => {

    // THE MODULE MOCK'S jest.fn IS NO SPY, SO restoreMocks LEAVES ITS CALLS
    beforeEach(() => {
        showInformationMessage.mockReset().mockResolvedValue(undefined);
        showWarningMessage.mockReset().mockResolvedValue(undefined);
    });

    describe('which permission sets grant the read', () => {

        test('keeps the set that grants Read on the object and its lookup, not one that grants only Create, nor one without the lookup', async () => {

            const discovery = await RecipeCockpitPermissionSetAssign.discoverPermissionSets(['Gadget__c'], WORKSPACE_ROOT, ['force-app']);

            expect(discovery.permissionSets.map(permissionSet => permissionSet.name)).toEqual(['Gadget_Creator', 'Gadget_Object_Only', 'Gadget_Reader']);
            expect(discovery.unparseableFilePaths).toEqual([BROKEN_PATH]);
            expect(RecipeCockpitBranchPermissionSetSearch.listGrantingPermissionSets(discovery.permissionSets, 'Gadget__c', ['Account__c']).map(permissionSet => permissionSet.name))
                .toEqual(['Gadget_Reader']);
            expect(RecipeCockpitBranchPermissionSetSearch.listGrantingPermissionSets(discovery.permissionSets, 'gadget__C', []).map(permissionSet => permissionSet.name))
                .toEqual(['Gadget_Object_Only', 'Gadget_Reader']);

        });

        test('asks no Read of a Master-Detail or required lookup, which a permission set cannot name', () => {

            expect(RecipeCockpitBranchPermissionSetSearch.listLookupsNeedingRead(['Account__c', 'Widget__c', 'Owner__c', 'Account__c', 'Unlisted__c'], [
                { fieldApiName: 'Account__c', fieldType: 'Lookup' },
                { fieldApiName: 'Widget__c', fieldType: 'MasterDetail' },
                { fieldApiName: 'Owner__c', fieldType: 'Lookup', requiredBy: 'standard' }
            ])).toEqual(['Account__c', 'Unlisted__c']);

        });

    });

    describe('the one notification', () => {

        test('names the sets found and offers Assign in a sandbox, which opens the assignment with them ticked', async () => {

            const assignAction: RecipeCockpitPanelAction = { kind: 'assignTreePermissionSets', treeKey: 'Gadgets', isSelectedOrg: true };
            const { hub, cockpitPanel, routedMessages, ranActions } = buildHub(buildPanelState(), assignAction);
            showInformationMessage.mockResolvedValue(RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL);

            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c', 'Widget__c'], undefined, SANDBOX_ORG);
            await settle();

            expect(showInformationMessage).toHaveBeenCalledTimes(1);
            expect(showInformationMessage.mock.calls[0]).toEqual([
                expect.stringContaining('Read on Gadget__c and its lookup Account__c is granted by the permission set Gadget_Reader.'),
                RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL
            ]);
            expect(showInformationMessage.mock.calls[0][0]).toContain('Broken.permissionset-meta.xml');
            expect(routedMessages).toEqual([{ command: 'assignTreePermissionSets', treeKey: 'Gadgets', orgIndex: 0 }]);
            expect(ranActions).toEqual([{ ...assignAction, preselectedPermissionSetNames: ['Gadget_Reader'] }]);

        });

        test('a field the org named as hidden is the one Read asked for, object and field together', async () => {

            const assignAction: RecipeCockpitPanelAction = { kind: 'assignTreePermissionSets', treeKey: 'Gadgets', isSelectedOrg: true };
            const { hub, cockpitPanel } = buildHub(buildPanelState(), assignAction);

            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c', 'Widget__c'], 'Account__c', SANDBOX_ORG);
            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c', 'Widget__c'], 'Widget__c', SANDBOX_ORG);
            await settle();

            expect(showInformationMessage.mock.calls[0][0]).toStartWith('Read on Gadget__c.Account__c is granted by the permission set Gadget_Reader.');
            expect(showWarningMessage.mock.calls.map(call => call[0])).toEqual([expect.stringMatching(/^No permission set in this project grants Read on Gadget__c\.Widget__c\. /)]);

        });

        test('in production it says assigning is not offered there, and offers no button', async () => {

            const { hub, cockpitPanel, ranActions } = buildHub();

            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c'], undefined, PRODUCTION_ORG);
            await settle();

            expect(showInformationMessage.mock.calls[0]).toHaveLength(1);
            expect(showInformationMessage.mock.calls[0][0]).toContain('Assigning is not offered in prod · admin@acme.example: it is production.');
            expect(ranActions).toEqual([]);

        });

        test('with no set found it says none grants Read, and offers Generate permission set…', async () => {

            const generateAction: RecipeCockpitPanelAction = { kind: 'generateTreePermissionSet', treeKey: 'Gadgets' };
            const { hub, cockpitPanel, routedMessages, ranActions } = buildHub(buildPanelState(), generateAction);
            showWarningMessage.mockResolvedValue(RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL);

            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Widget__c', [], undefined, SANDBOX_ORG);
            await settle();

            expect(showWarningMessage.mock.calls[0][0]).toContain('No permission set in this project grants Read on Widget__c.');
            expect(showWarningMessage.mock.calls[0][1]).toBe(RECIPE_COCKPIT_BRANCH_PERMISSION_SET_GENERATE_LABEL);
            expect(showInformationMessage).not.toHaveBeenCalled();
            expect(routedMessages).toEqual([{ command: 'generateTreePermissionSet', treeKey: 'Gadgets' }]);
            expect(ranActions).toEqual([generateAction]);

        });

        test('a project with no package directories says so, and searches nothing', async () => {

            const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'branch-permission-set-'));
            fs.writeFileSync(path.join(workspaceRoot, 'sfdx-project.json'), JSON.stringify({ packageDirectories: [] }));
            const { hub, cockpitPanel } = buildHub(buildPanelState(workspaceRoot));

            try {
                await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', [], undefined, SANDBOX_ORG);
            } finally {
                fs.rmSync(workspaceRoot, { recursive: true, force: true });
            }

            expect(showWarningMessage).toHaveBeenCalledTimes(1);
            expect(showWarningMessage.mock.calls[0][0]).toMatch(/^No permission set was searched for Gadget__c: No "packageDirectories" entries found/);
            expect(showInformationMessage).not.toHaveBeenCalled();

        });

        test('a button clicked after the panel closed hands off nothing', async () => {

            const { hub, cockpitPanel, ranActions } = buildHub(buildPanelState(), { kind: 'assignTreePermissionSets', treeKey: 'Gadgets', isSelectedOrg: true });
            showInformationMessage.mockResolvedValue(RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL);

            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel({ ...hub, recipeCockpitPanel: undefined }, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c'], undefined, SANDBOX_ORG);
            await settle();

            expect(ranActions).toEqual([]);

        });

        test('a second click while a search reads the project is let go, and a button the router refuses runs nothing', async () => {

            const { hub, cockpitPanel, ranActions } = buildHub(buildPanelState(), undefined);
            showInformationMessage.mockResolvedValue(RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL);

            await Promise.all([
                RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c'], undefined, SANDBOX_ORG),
                RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c'], undefined, SANDBOX_ORG)
            ]);
            await settle();

            expect(showInformationMessage).toHaveBeenCalledTimes(1);
            expect(ranActions).toEqual([]);

        });

        test('Assign clicked after Target Org Manager moved to another org assigns nothing, and says which org was counted', async () => {

            const assignAction: RecipeCockpitPanelAction = { kind: 'assignTreePermissionSets', treeKey: 'Gadgets', isSelectedOrg: true };
            const panelState = buildPanelState();
            const { hub, cockpitPanel, routedMessages, ranActions } = buildHub(panelState, assignAction);
            showInformationMessage.mockImplementation(async () => {
                panelState.dataOrgSelection = { orgIndex: 1, orgDetail: { username: 'prod@acme.example' }, requestSequence: 2 } as IRecipeCockpitPanelState['dataOrgSelection'];
                return RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL;
            });

            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c'], undefined, SANDBOX_ORG);
            await settle();

            expect(routedMessages).toEqual([]);
            expect(ranActions).toEqual([]);
            expect(showWarningMessage.mock.calls.map(call => call[0])).toEqual([expect.stringContaining(`no longer has ${SANDBOX_ORG.orgLabel} selected`)]);

        });

        test('a router refusal is run as it is, with no ticks added to it', async () => {

            const refusal = { kind: 'refusePermissionSetAssign', hostMessage: { command: 'permissionSetAssignState', isRunning: false, treeKey: 'Gadgets' } } as RecipeCockpitPanelAction;
            const { hub, cockpitPanel, ranActions } = buildHub(buildPanelState(), refusal);
            showInformationMessage.mockResolvedValue(RECIPE_COCKPIT_BRANCH_PERMISSION_SET_ASSIGN_LABEL);

            await RecipeCockpitBranchPermissionSetSearch.searchFromPanel(hub, cockpitPanel, 'Gadgets', 'Gadget__c', ['Account__c'], undefined, SANDBOX_ORG);
            await settle();

            expect(ranActions).toEqual([refusal]);

        });

    });

    test('says an org that has not answered it is a sandbox is not offered assigning, nor any button', () => {

        const outcome = RecipeCockpitBranchPermissionSetSearch.buildOutcome('Gadget__c', [], [{ name: 'Gadget_Reader', relativeFilePath: 'x', coveredObjectApiNames: [], grantedObjectApiNames: [] }], [],
            { ...SANDBOX_ORG, isSandbox: undefined });

        expect(outcome.actionLabel).toBeUndefined();
        expect(outcome.notificationText).toContain('it has not answered that it is a sandbox');

    });

    test('names ten skipped files and counts the rest', () => {

        const skippedFilePaths = Array.from({ length: 12 }, (_unused, index) => `ps/Bad${index}.permissionset-meta.xml`);
        const outcome = RecipeCockpitBranchPermissionSetSearch.buildOutcome('Gadget__c', [], [], skippedFilePaths, SANDBOX_ORG);

        expect(outcome.notificationText).toContain('Skipped 12 permission set files');
        expect(outcome.notificationText).toContain('ps/Bad9.permissionset-meta.xml and 2 more.');
        expect(outcome.notificationText).not.toContain('Bad10');

    });

});
