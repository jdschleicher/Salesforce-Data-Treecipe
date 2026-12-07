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
import { RecipeCockpitBranchHeatRun } from '../RecipeCockpitBranchHeatRun';
import { RecipeCockpitBranchLinkedCountQuery } from '../RecipeCockpitBranchLinkedCountQuery';
import { RecipeCockpitBranchHeatQuery } from '../RecipeCockpitBranchHeatQuery';
import {
    IRecipeCockpitHubForBranchesTab,
    RecipeCockpitBranchesHost
} from '../RecipeCockpitBranchesHost';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { IRecipeCockpitPanelState } from '../RecipeCockpitViewModel';

/*
    "Count records in <org>" (#766), the run: which org it reads, what it sends, what it posts and
    keeps, and the one notification it ends in. The queries themselves are
    RecipeCockpitBranchHeatQuery.test.ts; the tab on screen is RecipeCockpitBranchesPanel.test.ts.
*/

const BRANCHES_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const SHARED_TREE_KEY = 'Account-thru-Case';
const RENDER_SEQUENCE = 7;
// A PRODUCTION ORG: A COUNT ONLY READS, SO IT IS NOT HELD TO A SANDBOX
const PRODUCTION_ORG = { username: 'admin@acme.example', alias: 'prod' };

const buildDrawnPanelState = (): IRecipeCockpitPanelState => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    const recipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, BRANCHES_WORKSPACE_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
    const panelState = RecipeCockpitService.buildInitialPanelState(BRANCHES_WORKSPACE_ROOT);
    panelState.recipeDataMessage = { command: 'recipeData', recipe: recipeViewModel, renderSequence: RENDER_SEQUENCE } as IRecipeCockpitPanelState['recipeDataMessage'];
    panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipeViewModel);
    return panelState;
};

const selectOrg = (panelState: IRecipeCockpitPanelState, orgDetail = PRODUCTION_ORG) => {
    panelState.dataOrgSelection = { orgIndex: 0, orgDetail: orgDetail, requestSequence: 1, orgTypeDetail: { isSandbox: false, organizationType: 'Enterprise Edition' } } as IRecipeCockpitPanelState['dataOrgSelection'];
};

const buildHub = (panelState: IRecipeCockpitPanelState, resolvedOrg: unknown = PRODUCTION_ORG) => {
    const cockpitPanel = {} as vscode.WebviewPanel;
    const postedMessages: any[] = [];
    const resolveSelectedReadOrg = jest.fn().mockImplementation(async () => {
        if ( resolvedOrg ) { selectOrg(panelState, resolvedOrg as typeof PRODUCTION_ORG); }
        return resolvedOrg ?? undefined;
    });
    const hub: IRecipeCockpitHubForBranchesTab = {
        postToPanel: (_cockpitPanel, hostMessage) => { postedMessages.push(hostMessage); },
        recipeCockpitPanel: cockpitPanel,
        recipeCockpitPanelState: panelState,
        resolveSelectedReadOrg: resolveSelectedReadOrg,
        routePanelMessage: jest.fn(),
        runPanelAction: jest.fn(),
        recipeCockpitWorkspaceState: { get: () => undefined, update: async () => undefined }
    };
    return { hub, cockpitPanel, postedMessages, resolveSelectedReadOrg };
};

// ACCOUNTS CARRY THE PICKLIST THE FIXTURE'S TREE LISTS: Customer, THEN Prospect, IN TURN
const idPage = (prefix: string, count: number) => ({
    totalSize: count, done: true, records: Array.from({ length: count }, (_unused, index) => ({
        Id: `${prefix}${String(index).padStart(12, '0')}`,
        ...( prefix === '001' ? { Type: index % 2 === 0 ? 'Customer' : 'Prospect' } : {} )
    }))
});

/*
    A connection that answers by the object a query reads FROM, and holds every method a write
    would call, so a test can say none was.
*/
const connectOrg = (answersByObjectApiName: Record<string, (soql: string) => unknown>) => {
    const connection = {
        query: jest.fn().mockImplementation(async (soql: string) => {
            const objectApiName = /\bFROM (\w+)/.exec(soql)?.[1] ?? '';
            const answer = answersByObjectApiName[objectApiName](soql) as number | { records?: Record<string, unknown>[] };
            // A WHOLE COUNT (#789) IS THE NUMBER GIVEN, OR EVERY RECORD OF THE PAGE GIVEN: IN THESE ORGS EVERY RECORD IS LINKED UP TO THE ROOT
            if ( soql.startsWith('SELECT COUNT() FROM ') ) {
                return { totalSize: typeof answer === 'number' ? answer : answer.records?.length ?? 0, done: true, records: [] };
            }
            // EVERY RECORD BELOW THE ROOT IS PUT UNDER THE FIRST PARENT THE QUERY NAMES
            const narrowing = /WHERE (\w+) IN \('([^']+)'/.exec(soql);
            if ( typeof answer === 'number' ) {
                return { totalSize: answer > 0 ? 1 : 0, done: true, records: answer > 0 && narrowing ? [{ [narrowing[1]]: narrowing[2], recordCount: answer }] : [] };
            }
            return narrowing && Array.isArray(answer.records)
                ? { ...answer, records: answer.records.map(record => ({ [narrowing[1]]: narrowing[2], ...record })) }
                : answer;
        }),
        queryMore: jest.fn(),
        insert: jest.fn(), update: jest.fn(), upsert: jest.fn(), destroy: jest.fn(), delete: jest.fn(), create: jest.fn(),
        request: jest.fn(), requestPost: jest.fn(), requestPatch: jest.fn(), requestDelete: jest.fn()
    };
    const getConnection = jest.spyOn(SalesforceOrgService, 'getConnection').mockResolvedValue(connection as never);
    return { connection, getConnection, sentQueries: () => connection.query.mock.calls.map(queryCall => queryCall[0] as string) };
};

const FILLED_ORG = { Account: () => idPage('001', 2), Opportunity: () => idPage('006', 3), OpportunityLineItem: () => 7, Claim__c: () => 0, Case: () => 4 };

const countRecords = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel, rootWhereClause = '') =>
    RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: rootWhereClause });

const warnings = () => (vscode.window.showWarningMessage as jest.Mock).mock.calls.map(warningCall => warningCall[0]);
const informations = () => (vscode.window.showInformationMessage as jest.Mock).mock.calls.map(informationCall => informationCall[0]);

describe('RecipeCockpitBranchHeatRun (#766)', () => {

    let cancellationToken: { isCancellationRequested: boolean };

    beforeEach(() => {
        cancellationToken = { isCancellationRequested: false };
        (vscode.window.showWarningMessage as jest.Mock).mockClear();
        (vscode.window.showInformationMessage as jest.Mock).mockClear();
        (vscode.window.withProgress as jest.Mock).mockReset();
        (vscode.window.withProgress as jest.Mock).mockImplementation(async (_options: unknown, progressTask: any) => await progressTask({ report: jest.fn() }, cancellationToken));
        RecipeCockpitBranchHeatRun.clearHeldCounts();
    });

    test('counts under the suggested shared object in the org chosen, a production org included, and posts every object\'s count', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages, resolveSelectedReadOrg } = buildHub(panelState);
        const { getConnection, sentQueries } = connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel);

        expect(resolveSelectedReadOrg).toHaveBeenCalledTimes(1);
        expect(getConnection).toHaveBeenCalledWith(PRODUCTION_ORG.username);
        expect(sentQueries()[0]).toBe('SELECT Id, Type FROM Account ORDER BY CreatedDate DESC LIMIT 201');
        expect(postedMessages).toEqual([
            { command: 'treeBranchHeatState', isRunning: true, treeKey: SHARED_TREE_KEY },
            {
                command: 'treeBranchHeat',
                renderSequence: RENDER_SEQUENCE,
                treeKey: SHARED_TREE_KEY,
                orgLabel: 'prod · admin@acme.example',
                rootObjectApiName: 'Account',
                whereClause: '',
                isRootSampled: false,
                isEveryLinkedRecordCounted: true,
                objectCounts: [
                    { objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false, rootPositions: [0, 1], isRootSetPartial: false },
                    { objectApiName: 'Opportunity', status: 'counted', recordCount: 3, isUnderPartialSet: false, rootPositions: [0], isRootSetPartial: false },
                    { objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 7, isUnderPartialSet: false, rootPositions: [0], isRootSetPartial: false },
                    { objectApiName: 'Claim__c', status: 'counted', recordCount: 0, isUnderPartialSet: false, rootPositions: [], isRootSetPartial: false },
                    { objectApiName: 'Case', status: 'counted', recordCount: 4, isUnderPartialSet: false, rootPositions: [0], isRootSetPartial: false }
                ],
                // WHAT THE BRANCH LINES ARE WORKED OUT FROM (#767): THE SAMPLE'S SIZE AND THE ROOT'S PICKLIST VALUES
                sampledRootCount: 2,
                rootValueFields: [{ kind: 'picklist', fieldApiName: 'Type', values: [{ value: 'Customer', rootPositions: [0] }, { value: 'Prospect', rootPositions: [1] }] }]
            },
            { command: 'treeBranchHeatState', isRunning: false, treeKey: SHARED_TREE_KEY }
        ]);
        expect(informations()).toEqual(['Counted 5 objects in prod · admin@acme.example: every record linked up to Account.']);
        expect(warnings()).toEqual([]);

    });

    test('sends only SELECTs, and calls nothing that writes', async () => {

        const { hub, cockpitPanel } = buildHub(buildDrawnPanelState());
        const { connection, sentQueries } = connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel, "Industry = 'Energy'");

        expect(sentQueries().length).toBeGreaterThan(1);
        sentQueries().forEach(sentQuery => expect(sentQuery).toMatch(/^SELECT (Id(, \w+)?|\w+, COUNT\(Id\) recordCount) FROM \w+/));
        expect(sentQueries()[0]).toContain("WHERE Industry = 'Energy' ORDER BY");
        ['insert', 'update', 'upsert', 'destroy', 'delete', 'create', 'request', 'requestPost', 'requestPatch', 'requestDelete']
            .forEach(writeMethod => expect(connection[writeMethod as 'insert']).not.toHaveBeenCalled());

    });

    test('opening the tab, and marking an object, send no query: nothing is counted until the button is pressed', async () => {

        const panelState = buildDrawnPanelState();
        selectOrg(panelState);
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        const { getConnection } = connectOrg(FILLED_ORG);

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', isShared: true });

        expect(getConnection).not.toHaveBeenCalled();
        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices', 'treeBranchChoices']);

    });

    test('a WHERE the checks refuse is said before any org is asked', async () => {

        const { hub, cockpitPanel, postedMessages, resolveSelectedReadOrg } = buildHub(buildDrawnPanelState());
        const { getConnection } = connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel, 'Name != null LIMIT 5');

        expect(resolveSelectedReadOrg).not.toHaveBeenCalled();
        expect(getConnection).not.toHaveBeenCalled();
        expect(warnings()).toEqual([expect.stringContaining('The records were not counted: The WHERE for Account holds ORDER BY, GROUP BY, LIMIT or OFFSET')]);
        expect(postedMessages).toEqual([{ command: 'treeBranchHeatState', isRunning: false, treeKey: SHARED_TREE_KEY }]);

    });

    test('with no org chosen and none picked, nothing is counted', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState(), null);
        const { getConnection } = connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel);

        expect(getConnection).not.toHaveBeenCalled();
        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchHeatState', 'treeBranchHeatState']);

    });

    test('a connection that cannot be opened is one fixed warning that carries none of its error', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        jest.spyOn(SalesforceOrgService, 'getConnection').mockRejectedValue(new Error('access_token=00Dxx!secret'));

        await countRecords(hub, cockpitPanel);

        expect(warnings()).toEqual(['The records were not counted: prod · admin@acme.example could not be connected to. Choose another org in Target Org Manager, or authorize this one again.']);
        expect(postedMessages.some(postedMessage => postedMessage.command === 'treeBranchHeat')).toBeFalse();

    });

    test('orgs that cannot be listed are one warning, and nothing is counted', async () => {

        const { hub, cockpitPanel, postedMessages, resolveSelectedReadOrg } = buildHub(buildDrawnPanelState());
        resolveSelectedReadOrg.mockRejectedValue(new Error('The Salesforce orgs could not be listed.'));
        const { getConnection } = connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel);

        expect(warnings()).toEqual(['The records were not counted: The Salesforce orgs could not be listed.']);
        expect(getConnection).not.toHaveBeenCalled();
        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchHeatState', 'treeBranchHeatState']);

    });

    test('a root object the org refuses is on its row with the org\'s reason, and no object under it is queried', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        const { sentQueries } = connectOrg({ ...FILLED_ORG, Account: () => { throw new Error('INSUFFICIENT_ACCESS: Account'); } });

        await countRecords(hub, cockpitPanel);

        const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
        // ONCE WITH THE ROOT'S PICKLIST, ONCE WITHOUT
        expect(sentQueries()).toEqual(['SELECT Id, Type FROM Account ORDER BY CreatedDate DESC LIMIT 201', 'SELECT Id FROM Account ORDER BY CreatedDate DESC LIMIT 201']);
        expect(heatMessage.objectCounts.slice(0, 2)).toEqual([
            { objectApiName: 'Account', status: 'failed', failureReason: 'INSUFFICIENT_ACCESS: Account', followedLookupFieldApiNames: [] },
            { objectApiName: 'Opportunity', status: 'failed', failureReason: 'Account, above it, was not counted.', followedLookupFieldApiNames: ['AccountId'] }
        ]);
        expect(warnings()).toEqual(['The records were not counted: Account could not be read in prod · admin@acme.example: INSUFFICIENT_ACCESS: Account']);

    });

    test('a count that throws, or that the query rules refuse once connected, is one warning and posts no count', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg(FILLED_ORG);
        const countTreeRecords = jest.spyOn(RecipeCockpitBranchHeatQuery, 'countTreeRecords');

        countTreeRecords.mockRejectedValueOnce(new Error('socket hang up'));
        await countRecords(hub, cockpitPanel);
        countTreeRecords.mockResolvedValueOnce({ refusal: 'Account is not an object of this tree.' });
        await countRecords(hub, cockpitPanel);

        expect(warnings()).toEqual([
            'Counting records in prod · admin@acme.example failed: socket hang up',
            'The records were not counted: Account is not an object of this tree.'
        ]);
        expect(postedMessages.some(postedMessage => postedMessage.command === 'treeBranchHeat')).toBeFalse();

    });

    test('an object the org refuses is on its row, the rest are posted, and the notification says how many', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg({ ...FILLED_ORG, Case: () => { throw new Error("sObject type 'Case' is not supported."); } });

        await countRecords(hub, cockpitPanel);

        const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
        expect(heatMessage.objectCounts[4]).toEqual({ objectApiName: 'Case', status: 'failed', failureReason: "sObject type 'Case' is not supported.", followedLookupFieldApiNames: ['AccountId'] });
        expect(heatMessage.objectCounts[3]).toMatchObject({ objectApiName: 'Claim__c', status: 'counted' });
        expect(warnings()).toEqual(['Counted 4 objects in prod · admin@acme.example: every record linked up to Account. 1 could not be counted: the Branches tab shows the reason on each row.']);

    });

    test('cancelled, it keeps and posts no count', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        connectOrg({ ...FILLED_ORG, Account: () => { cancellationToken.isCancellationRequested = true; return idPage('001', 2); } });

        await countRecords(hub, cockpitPanel);
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

        expect(postedMessages.some(postedMessage => postedMessage.command === 'treeBranchHeat')).toBeFalse();
        expect(warnings()).toEqual(['Counting records in prod · admin@acme.example was cancelled, so no count was kept.']);

    });

    test('with a WHERE, a root holding more than the sample says the sample in the notification, and no whole count is asked for', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        const { sentQueries } = connectOrg({ ...FILLED_ORG, Account: () => idPage('001', 201), Opportunity: () => idPage('006', 0) });

        await countRecords(hub, cockpitPanel, "Industry = 'Energy'");

        const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
        expect(heatMessage.isRootSampled).toBeTrue();
        expect(heatMessage).not.toHaveProperty('isEveryLinkedRecordCounted');
        expect(heatMessage.objectCounts[0]).toMatchObject({ objectApiName: 'Account', recordCount: 200 });
        expect(sentQueries().filter(sentQuery => sentQuery.startsWith('SELECT COUNT()'))).toEqual([]);
        expect(informations()).toEqual(['Counted 5 objects under the 200 newest Account records in prod · admin@acme.example.']);

    });

    describe('with no WHERE, every record linked up to the root is counted (#789)', () => {

        // THE ORG HOLDS MORE THAN THE WALK FINDS UNDER ITS 200 NEWEST ACCOUNTS: A WHOLE COUNT ANSWERS WITH THESE
        const WHOLE_COUNTS: Record<string, number> = { Account: 48000, Opportunity: 9100, OpportunityLineItem: 31000, Claim__c: 12, Case: 0 };
        const answerWholeCountOr = (walkAnswer: () => unknown, objectApiName: string) => (soql: string) => soql.startsWith('SELECT COUNT()') ? WHOLE_COUNTS[objectApiName] : walkAnswer();
        const LARGE_ORG = {
            Account: answerWholeCountOr(() => idPage('001', 201), 'Account'),
            Opportunity: answerWholeCountOr(() => idPage('006', 3), 'Opportunity'),
            OpportunityLineItem: answerWholeCountOr(() => 7, 'OpportunityLineItem'),
            Claim__c: answerWholeCountOr(() => 0, 'Claim__c'),
            Case: answerWholeCountOr(() => 4, 'Case')
        };

        test('each object is asked once for its records whose lookups reach the root, after the walk, and the counts posted are the whole ones', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
            const { connection, sentQueries } = connectOrg(LARGE_ORG);

            await countRecords(hub, cockpitPanel);

            expect(sentQueries().slice(-5)).toEqual([
                'SELECT COUNT() FROM Account',
                'SELECT COUNT() FROM Opportunity WHERE AccountId != null',
                'SELECT COUNT() FROM OpportunityLineItem WHERE Opportunity.AccountId != null',
                'SELECT COUNT() FROM Claim__c WHERE Account__c != null',
                'SELECT COUNT() FROM Case WHERE AccountId != null'
            ]);
            sentQueries().forEach(sentQuery => expect(sentQuery).toMatch(/^SELECT /));
            ['insert', 'update', 'upsert', 'destroy', 'delete', 'create', 'request', 'requestPost', 'requestPatch', 'requestDelete']
                .forEach(writeMethod => expect(connection[writeMethod as 'insert']).not.toHaveBeenCalled());

            const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
            expect(heatMessage.isEveryLinkedRecordCounted).toBeTrue();
            expect(heatMessage.isRootSampled).toBeTrue();
            expect(heatMessage.sampledRootCount).toBe(200);
            expect(heatMessage.objectCounts.map((objectCount: { objectApiName: string; recordCount: number }) => [objectCount.objectApiName, objectCount.recordCount]))
                .toEqual([['Account', 48000], ['Opportunity', 9100], ['OpportunityLineItem', 31000], ['Claim__c', 12], ['Case', 0]]);
            // THE WALK STILL SAYS WHICH SAMPLED ACCOUNTS HOLD DATA (THE FIRST OF EACH PART OF Ids IT ASKED UNDER): THE BRANCH LINES READ THESE
            expect(heatMessage.objectCounts[1]).toMatchObject({ rootPositions: [0, 150], isUnderPartialSet: false });
            expect(informations()).toEqual(['Counted 5 objects in prod · admin@acme.example: every record linked up to Account.']);

        });

        test('an object with two lookup paths to the root is asked one count of either path, and its row fills (#793)', async () => {

            const panelState = buildDrawnPanelState();
            const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
            const { sentQueries } = connectOrg(LARGE_ORG);
            panelState.recipeDataMessage.recipe.trees.find(tree => tree.treeKey === SHARED_TREE_KEY).objects
                .find(drawnObject => drawnObject.objectApiName === 'Case').parentLookups.push({ fieldApiName: 'Opportunity__c', parentObjectApiName: 'Opportunity' } as never);

            await countRecords(hub, cockpitPanel);

            expect(sentQueries().filter(sentQuery => sentQuery.startsWith('SELECT COUNT() FROM Case')))
                .toEqual(['SELECT COUNT() FROM Case WHERE AccountId != null OR Opportunity__r.AccountId != null']);
            const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
            expect(heatMessage.objectCounts.find((objectCount: { objectApiName: string }) => objectCount.objectApiName === 'Case')).toMatchObject({ status: 'counted', recordCount: 0 });

        });

        test('a whole count the org refuses is on its row with the org\'s reason, and the others are still whole', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
            connectOrg({ ...LARGE_ORG, Case: (soql: string) => { if ( soql.startsWith('SELECT COUNT()') ) { throw new Error('QUERY_TIMEOUT: Your query request was running for too long.'); } return 4; } });

            await countRecords(hub, cockpitPanel);

            const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
            expect(heatMessage.objectCounts[4]).toEqual({ objectApiName: 'Case', status: 'failed', failureReason: 'QUERY_TIMEOUT: Your query request was running for too long.', followedLookupFieldApiNames: ['AccountId'] });
            expect(heatMessage.objectCounts[2]).toMatchObject({ objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 31000 });
            expect(warnings()).toEqual(['Counted 4 objects in prod · admin@acme.example: every record linked up to Account. 1 could not be counted: the Branches tab shows the reason on each row.']);

        });

        test('cancelled among the whole counts, it keeps and posts no count', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
            connectOrg({ ...LARGE_ORG, Opportunity: (soql: string) => {
                if ( soql.startsWith('SELECT COUNT()') ) { cancellationToken.isCancellationRequested = true; return 9100; }
                return idPage('006', 3);
            } });

            await countRecords(hub, cockpitPanel);

            expect(postedMessages.some(postedMessage => postedMessage.command === 'treeBranchHeat')).toBeFalse();
            expect(warnings()).toEqual(['Counting records in prod · admin@acme.example was cancelled, so no count was kept.']);

        });

        test('a root only the whole count failed on is one row\'s failure: the objects under it are counted and said so', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
            connectOrg({ ...LARGE_ORG, Account: (soql: string) => { if ( soql.startsWith('SELECT COUNT()') ) { throw new Error('QUERY_TIMEOUT'); } return idPage('001', 201); } });

            await countRecords(hub, cockpitPanel);

            const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
            expect(heatMessage.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'failed', failureReason: 'QUERY_TIMEOUT', followedLookupFieldApiNames: [] });
            expect(heatMessage.objectCounts[1]).toMatchObject({ objectApiName: 'Opportunity', status: 'counted', recordCount: 9100 });
            expect(warnings()).toEqual(['Counted 4 objects in prod · admin@acme.example: every record linked up to Account. 1 could not be counted: the Branches tab shows the reason on each row.']);

        });

        test('an object no one query follows up to the root keeps the walk\'s count, and the outcome says it is under the sample', async () => {

            const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
            connectOrg(LARGE_ORG);
            const countLinkedRecords = jest.spyOn(RecipeCockpitBranchLinkedCountQuery, 'countLinkedRecords');
            countLinkedRecords.mockImplementation(async (...countArguments) => {
                countLinkedRecords.mockRestore();
                const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(...countArguments);
                linkedCounts.countsByObjectApiName.delete('Case');
                return linkedCounts;
            });

            await countRecords(hub, cockpitPanel);

            const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
            // THE WALK'S COUNT: 4 UNDER EACH OF THE TWO PARTS OF Ids IT ASKED UNDER
            expect(heatMessage.objectCounts[4]).toMatchObject({ objectApiName: 'Case', status: 'counted', recordCount: 8, isUnderRootSample: true });
            expect(informations()).toEqual(['Counted 5 objects in prod · admin@acme.example: every record linked up to Account. '
                + '1 could not be followed up to Account in one query and is counted under its 200 newest records: shown with +.']);

        });

        test('a root the org refuses is said once, and no whole count is asked for', async () => {

            const { hub, cockpitPanel } = buildHub(buildDrawnPanelState());
            const { sentQueries } = connectOrg({ ...LARGE_ORG, Account: () => { throw new Error('INSUFFICIENT_ACCESS'); } });

            await countRecords(hub, cockpitPanel);

            expect(sentQueries().filter(sentQuery => sentQuery.startsWith('SELECT COUNT()'))).toEqual([]);
            expect(warnings()).toEqual([expect.stringContaining('Account could not be read in prod · admin@acme.example: INSUFFICIENT_ACCESS')]);

        });

    });

    test('the counts are held for the window: a tab opened again is sent them, while the org is still the one selected', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        const { connection } = connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel);
        const queryCountAfterRun = connection.query.mock.calls.length;
        postedMessages.length = 0;

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices', 'treeBranchHeat']);
        expect(connection.query).toHaveBeenCalledTimes(queryCountAfterRun);

    });

    test('a picklist the org lacks does not cost the count: the outcome says no branch names a value, and why', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        connectOrg({ ...FILLED_ORG, Account: soql => {
            if ( soql.includes('Type') ) { throw new Error("INVALID_FIELD: No such column 'Type' on entity 'Account'"); }
            return idPage('001', 2);
        } });

        await countRecords(hub, cockpitPanel);

        const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
        expect(heatMessage.objectCounts.map((objectCount: { status: string }) => objectCount.status)).toEqual(['counted', 'counted', 'counted', 'counted', 'counted']);
        expect(heatMessage.rootValueFields).toEqual([]);
        expect(warnings()).toEqual([expect.stringMatching(
            /No branch names a record type or picklist value: Account could not be read with them in prod · admin@acme\.example: INVALID_FIELD: No such column 'Type' on entity 'Account'$/)]);

    });

    test('with no org selected the counts are not used, and are still there when the same org is selected again', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel);
        const countedSelection = panelState.dataOrgSelection;
        postedMessages.length = 0;
        panelState.dataOrgSelection = undefined;

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
        panelState.dataOrgSelection = countedSelection;
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices', 'treeBranchChoices', 'treeBranchHeat']);

    });

    test('selecting another org lets the counts go', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel);
        postedMessages.length = 0;
        selectOrg(panelState, { username: 'dev@acme.example', alias: 'dev' });

        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
        selectOrg(panelState);
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices', 'treeBranchChoices']);

    });

    test('marks that move the count root let the counts go, and a mark is answered with the marks alone', async () => {

        const panelState = buildDrawnPanelState();
        const { hub: hubWithoutStore, cockpitPanel, postedMessages } = buildHub(panelState);
        const storedValues = new Map<string, unknown>();
        const hub: IRecipeCockpitHubForBranchesTab = {
            ...hubWithoutStore,
            recipeCockpitWorkspaceState: { get: (stateKey: string) => storedValues.get(stateKey), update: async (stateKey: string, value: unknown) => { storedValues.set(stateKey, value); } } as never
        };
        connectOrg(FILLED_ORG);
        const mark = (objectApiName: string, isShared: boolean) => RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel,
            { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: objectApiName, isShared: isShared });

        await countRecords(hub, cockpitPanel);
        postedMessages.length = 0;

        // A MARK'S ANSWER CARRIES NO COUNTS: A SECOND REDRAW WOULD TAKE FOCUS OFF THE MARKED ROW
        await mark('Opportunity', true);
        expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices']);

        // Account NO LONGER SHARED: Opportunity IS THE ROOT NOW, AND THE COUNTS UNDER Account ARE NOT ITS COUNTS
        await mark('Account', false);
        postedMessages.length = 0;
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });
        await mark('Account', true);
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

        expect(postedMessages.some(postedMessage => postedMessage.command === 'treeBranchHeat')).toBeFalse();

    });

    test('another org chosen while one is counted keeps and posts no count, and says so', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        connectOrg({ ...FILLED_ORG, Case: () => { selectOrg(panelState, { username: 'dev@acme.example', alias: 'dev' }); return 4; } });

        await countRecords(hub, cockpitPanel);
        selectOrg(panelState);
        await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

        expect(postedMessages.some(postedMessage => postedMessage.command === 'treeBranchHeat')).toBeFalse();
        expect(warnings()).toEqual(['The records were counted in prod · admin@acme.example, but another org is selected now, so no count was kept. Count again for the org selected.']);

    });

    test('one count per window: a second click while one runs starts nothing and is told the run\'s state', async () => {

        const { hub, cockpitPanel, postedMessages } = buildHub(buildDrawnPanelState());
        const { connection } = connectOrg(FILLED_ORG);
        let secondClick: Promise<void> | undefined;
        connection.query.mockImplementationOnce(async () => {
            secondClick = countRecords(hub, cockpitPanel);
            await secondClick;
            return idPage('001', 0);
        });

        await countRecords(hub, cockpitPanel);

        expect(secondClick).toBeDefined();
        expect(postedMessages.filter(postedMessage => postedMessage.command === 'treeBranchHeatState').map(postedMessage => postedMessage.isRunning)).toEqual([true, true, false]);
        expect(postedMessages.filter(postedMessage => postedMessage.command === 'treeBranchHeat')).toHaveLength(1);

    });

    test('the run\'s state is adopted by a reopened panel and replayed to a reloaded document', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel } = buildHub(panelState);
        const { connection } = connectOrg(FILLED_ORG);
        const reopenedPanelState = RecipeCockpitService.buildInitialPanelState(BRANCHES_WORKSPACE_ROOT);
        connection.query.mockImplementationOnce(async () => {
            RecipeCockpitBranchesHost.adoptRunState(reopenedPanelState);
            return idPage('001', 0);
        });

        await countRecords(hub, cockpitPanel);

        expect(reopenedPanelState.treeBranchHeatStateMessage).toEqual({ command: 'treeBranchHeatState', isRunning: true, treeKey: SHARED_TREE_KEY });
        expect(RecipeCockpitService.buildReplayMessages(reopenedPanelState)).toContainEqual({ command: 'treeBranchHeatState', isRunning: true, treeKey: SHARED_TREE_KEY });
        expect(RecipeCockpitService.buildReplayMessages(panelState)).toContainEqual({ command: 'treeBranchHeatState', isRunning: false, treeKey: SHARED_TREE_KEY });

    });

    test('an object marked shared ahead of the suggestion is not the root: the first shared object in insert order is', async () => {

        const panelState = buildDrawnPanelState();
        const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
        hub.recipeCockpitWorkspaceState.get = (() => ({ version: 1, choicesByFolderName: { [SHARED_TREE_KEY]: { markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account'] } } })) as never;
        connectOrg(FILLED_ORG);

        await countRecords(hub, cockpitPanel);

        expect(postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat').rootObjectApiName).toBe('Account');

    });

    describe('"Count from here" counts with the clicked object as the root (#797)', () => {

        const countFrom = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel, objectApiName: string) =>
            RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'countBranchRecordsFrom', treeKey: SHARED_TREE_KEY, objectApiName: objectApiName });
        const loadChoices = (hub: IRecipeCockpitHubForBranchesTab, cockpitPanel: vscode.WebviewPanel) =>
            RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE });

        test('names the chosen root to the tab before the org is asked, then counts under it: objects above it are not under it', async () => {

            const panelState = buildDrawnPanelState();
            const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
            const { sentQueries } = connectOrg(FILLED_ORG);

            await countFrom(hub, cockpitPanel, 'Opportunity');

            expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices', 'treeBranchHeatState', 'treeBranchHeat', 'treeBranchHeatState']);
            expect(postedMessages[0]).toEqual({
                command: 'treeBranchChoices', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY,
                markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [], chosenCountRootObjectApiName: 'Opportunity'
            });
            expect(sentQueries()[0]).toMatch(/^SELECT Id\b.* FROM Opportunity ORDER BY CreatedDate DESC LIMIT 201$/);
            expect(sentQueries().some(sentQuery => /FROM (Account|Claim__c|Case)\b/.test(sentQuery))).toBeFalse();

            const heatMessage = postedMessages.find(postedMessage => postedMessage.command === 'treeBranchHeat');
            expect(heatMessage.rootObjectApiName).toBe('Opportunity');
            expect(heatMessage.whereClause).toBe('');
            expect(heatMessage.objectCounts).toContainEqual({ objectApiName: 'Account', status: 'notUnderRoot' });
            expect(heatMessage.objectCounts).toContainEqual(expect.objectContaining({ objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 7 }));
            expect(informations()).toEqual(['Counted 2 objects in prod · admin@acme.example: every record linked up to Opportunity.']);

        });

        test('the main count button then counts under the chosen root, with the reader\'s WHERE', async () => {

            const panelState = buildDrawnPanelState();
            const { hub, cockpitPanel } = buildHub(panelState);
            const { connection, sentQueries } = connectOrg(FILLED_ORG);

            await countFrom(hub, cockpitPanel, 'Opportunity');
            connection.query.mockClear();
            await countRecords(hub, cockpitPanel, "StageName = 'Closed Won'");

            expect(sentQueries()[0]).toBe("SELECT Id FROM Opportunity WHERE StageName = 'Closed Won' ORDER BY CreatedDate DESC LIMIT 201");

        });

        test('choosing the root the marks pick stores nothing, so the root follows the marks again', async () => {

            const panelState = buildDrawnPanelState();
            const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
            const { sentQueries } = connectOrg(FILLED_ORG);

            await countFrom(hub, cockpitPanel, 'Opportunity');
            postedMessages.length = 0;
            await countFrom(hub, cockpitPanel, 'Account');

            expect(postedMessages[0]).not.toHaveProperty('chosenCountRootObjectApiName');
            expect(sentQueries().filter(sentQuery => sentQuery.endsWith('ORDER BY CreatedDate DESC LIMIT 201')).pop()).toMatch(/ FROM Account ORDER BY/);

        });

        test('a tab opened again is sent the chosen root and its counts; a mark keeps both', async () => {

            const panelState = buildDrawnPanelState();
            const { hub: hubWithoutStore, cockpitPanel, postedMessages } = buildHub(panelState);
            const storedValues = new Map<string, unknown>();
            const hub: IRecipeCockpitHubForBranchesTab = {
                ...hubWithoutStore,
                recipeCockpitWorkspaceState: { get: (stateKey: string) => storedValues.get(stateKey), update: async (stateKey: string, value: unknown) => { storedValues.set(stateKey, value); } } as never
            };
            connectOrg(FILLED_ORG);

            await countFrom(hub, cockpitPanel, 'Opportunity');
            // A MARK THAT WOULD MOVE THE DEFAULT ROOT DOES NOT MOVE A CHOSEN ONE
            await RecipeCockpitBranchesHost.executePanelAction(hub, cockpitPanel, { kind: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Account', isShared: false });
            postedMessages.length = 0;
            await loadChoices(hub, cockpitPanel);

            expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices', 'treeBranchHeat']);
            expect(postedMessages[0].chosenCountRootObjectApiName).toBe('Opportunity');
            expect(postedMessages[1].rootObjectApiName).toBe('Opportunity');

        });

        test('a cancelled count from here keeps no count, and the root stays the one chosen: counting again needs one click (#797)', async () => {

            const panelState = buildDrawnPanelState();
            const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
            connectOrg(FILLED_ORG);
            cancellationToken.isCancellationRequested = true;

            await countFrom(hub, cockpitPanel, 'Opportunity');
            postedMessages.length = 0;
            await loadChoices(hub, cockpitPanel);

            expect(warnings()).toEqual(['Counting records in prod · admin@acme.example was cancelled, so no count was kept.']);
            expect(postedMessages.map(postedMessage => postedMessage.command)).toEqual(['treeBranchChoices']);
            expect(postedMessages[0].chosenCountRootObjectApiName).toBe('Opportunity');

        });

        test('a click while a count runs chooses nothing, and is told the run\'s state', async () => {

            const panelState = buildDrawnPanelState();
            const { hub, cockpitPanel, postedMessages } = buildHub(panelState);
            const { connection } = connectOrg(FILLED_ORG);
            let secondClick: Promise<void> | undefined;
            connection.query.mockImplementationOnce(async () => {
                secondClick = countFrom(hub, cockpitPanel, 'Opportunity');
                return idPage('001', 2);
            });

            await countRecords(hub, cockpitPanel);
            await secondClick;

            expect(postedMessages.some(postedMessage => postedMessage.command === 'treeBranchChoices')).toBeFalse();
            expect(RecipeCockpitBranchHeatRun.findChosenCountRoot(panelState, { treeKey: SHARED_TREE_KEY, folderName: SHARED_TREE_KEY, objects: [] })).toBeUndefined();
            expect(postedMessages.filter(postedMessage => postedMessage.command === 'treeBranchHeat').map(postedMessage => postedMessage.rootObjectApiName)).toEqual(['Account']);

        });

    });

});
