import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn(), readFile: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import {
    RECIPE_COCKPIT_BRANCH_AFFINITY_NO_VALUE_NOTE,
    RECIPE_COCKPIT_BRANCH_AFFINITY_PARTIAL_NOTE,
    RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL,
    RECIPE_COCKPIT_BRANCH_CUSTOMIZE_TITLE,
    RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE,
    RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL,
    RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE,
    RECIPE_COCKPIT_BRANCHES_ALREADY_APART_NOTE,
    RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL,
    RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL,
    RECIPE_COCKPIT_BRANCHES_NONE_SHARED_NOTE,
    RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE,
    RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE,
    RECIPE_COCKPIT_BRANCHES_READING_NOTE,
    RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS,
    RECIPE_COCKPIT_BRANCHES_TAB_LABEL,
    RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_FLOOR_NOTE,
    RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_SUFFIX,
    RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL
} from '../RecipeCockpitBranchesConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX, RECIPE_COCKPIT_CUSTOM_TREECIPE_READING_BRANCH_NOTE } from '../RecipeCockpitCustomTreecipeConstants';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    The Branches tab (#765), the panel half: what it draws from the tree's lookups and the host's
    marks, and what a click posts. The host half is RecipeCockpitBranchesHost.test.ts.
*/

const BRANCHES_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const SHARED_TREE_KEY = 'Account-thru-Case';
const RENDER_SEQUENCE = 1;

const loadRecipe = () => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, BRANCHES_WORKSPACE_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
};

// A RUN WHOSE OBJECTS WRAPPER HELD NO RELATIONSHIP TREE DATA: EVERY CARD OBJECT WITH NO LOOKUP
const loadRecipeWithoutLookups = () => {
    const recipe = loadRecipe();
    recipe.trees.forEach(tree => tree.objects.forEach(treeObject => { treeObject.parentLookups = []; }));
    return recipe;
};

const openCockpit = (recipe = loadRecipe()) => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: RENDER_SEQUENCE });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    const cardTitled = (treeTitle: string) => panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeTitle')[0].textContent === treeTitle);
    return { panel, sharedCard: cardTitled(SHARED_TREE_KEY), leadCard: cardTitled('Lead-ONLY') };
};

const openBranchesTab = (treeKey = SHARED_TREE_KEY, recipe = loadRecipe()) => {
    const cockpit = openCockpit(recipe);
    const treeCard = treeKey === SHARED_TREE_KEY ? cockpit.sharedCard : cockpit.leadCard;
    cockpit.panel.openTab(treeCard, RECIPE_COCKPIT_BRANCHES_TAB_LABEL);
    const { panel } = cockpit;
    const tabPanel = () => panel.tabPanelOf(treeCard, 'treeBranches');
    const postChoices = (markedShared: unknown = [], markedNotShared: unknown = [], overrides: Record<string, unknown> = {}) => panel.postToPanel({
        command: 'treeBranchChoices', renderSequence: RENDER_SEQUENCE, treeKey: treeKey, markedSharedObjectApiNames: markedShared, markedNotSharedObjectApiNames: markedNotShared, ...overrides
    });
    const textsOf = (className: string) => panel.findAll(tabPanel(), className).map((element: any) => element.textContent);
    const rowsOf = (rootElement: any) => panel.findAll(rootElement, 'sdtRowTable')
        .flatMap((tableElement: any) => tableElement.children[1].children.map((rowElement: any) => rowElement.children.map((cellElement: any) => cellElement.textContent)));
    const sharedRows = () => rowsOf(panel.findAll(tabPanel(), 'treeBranchesShared')[0]);
    const branches = () => panel.findAll(tabPanel(), 'treeBranch').map((branchElement: any) => ({
        name: panel.findAll(branchElement, 'treeBranchName')[0].textContent,
        count: panel.findAll(branchElement, 'treeBranchCount')[0].textContent,
        objects: rowsOf(branchElement).map((cells: string[]) => cells[0])
    }));
    const markButton = (ariaLabel: string) => panel.findAll(tabPanel(), 'treeBranchesMark').find((buttonElement: any) => buttonElement.attributes['aria-label'] === ariaLabel);
    const posted = (command: string) => panel.postedHostMessages.filter(hostMessage => hostMessage.command === command);
    return { panel, tabPanel, postChoices, textsOf, sharedRows, branches, markButton, posted };
};

describe('The Branches tab, panel half (#765)', () => {

    test('is the last tab of a card with a folder, builds nothing and asks nothing until it is opened', () => {

        const { panel, sharedCard } = openCockpit();

        expect(panel.findAll(sharedCard, 'treeTab').at(-1).textContent).toBe(RECIPE_COCKPIT_BRANCHES_TAB_LABEL);
        expect(panel.tabPanelOf(sharedCard, 'treeBranches').children).toEqual([]);
        expect(panel.postedHostMessages.filter(hostMessage => hostMessage.command === 'loadTreeBranchChoices')).toEqual([]);

    });

    test('opened, asks the host for the tree\'s marks by tree key and says it is reading', () => {

        const { posted, textsOf } = openBranchesTab();

        expect(posted('loadTreeBranchChoices')).toEqual([{ command: 'loadTreeBranchChoices', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE }]);
        expect(textsOf('treeBranchesNote')).toEqual([RECIPE_COCKPIT_BRANCHES_READING_NOTE]);

    });

    test('draws Account as the suggested shared object and the three branches off it, in insert order', () => {

        const { postChoices, sharedRows, branches, textsOf } = openBranchesTab();

        postChoices();

        expect(textsOf('treeBranchesHeading')).toEqual(['Shared objects (1)', 'Branches (3)']);
        expect(sharedRows().map((cells: string[]) => cells.slice(0, 3))).toEqual([['Account', RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS.suggested, '3']]);
        expect(textsOf('treeBranchesMark')).toEqual([RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL, ...Array(4).fill(RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL)]);
        expect(branches()).toEqual([
            { name: 'Opportunity', count: '2 objects', objects: ['Opportunity', 'OpportunityLineItem'] },
            { name: 'Claim__c', count: '1 object', objects: ['Claim__c'] },
            { name: 'Case', count: '1 object', objects: ['Case'] }
        ]);

    });

    test('a click posts the tree key, the object name and the choice, and draws nothing until the host answers', () => {

        const { postChoices, markButton, posted, branches } = openBranchesTab();

        postChoices();
        markButton(RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL + ': Opportunity').dispatch('click');

        expect(posted('setBranchObjectShared')).toEqual([{ command: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity', shared: true }]);
        expect(branches().map((branch: { name: string }) => branch.name)).toEqual(['Opportunity', 'Claim__c', 'Case']);

    });

    test('the host\'s answer redraws both sections, and focus follows the object that moved', () => {

        const { panel, postChoices, markButton, sharedRows, branches } = openBranchesTab();

        postChoices();
        markButton(RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL + ': Opportunity').dispatch('click');
        postChoices(['Opportunity']);

        expect(sharedRows().map((cells: string[]) => cells.slice(0, 3))).toEqual([
            ['Account', RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS.suggested, '2'],
            ['Opportunity', RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS.marked, '1']
        ]);
        expect(branches().map((branch: { name: string }) => branch.name)).toEqual(['OpportunityLineItem', 'Claim__c', 'Case']);
        expect(panel.activeElement()).toBe(markButton(RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL + ': Opportunity'));

    });

    test('"Mark not shared" posts the choice false', () => {

        const { postChoices, markButton, posted } = openBranchesTab();

        postChoices();
        markButton(RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL + ': Account').dispatch('click');

        expect(posted('setBranchObjectShared')).toEqual([{ command: 'setBranchObjectShared', treeKey: SHARED_TREE_KEY, objectApiName: 'Account', shared: false }]);

    });

    test('says which of the two reasons leaves no shared object: the reader\'s mark, or a tree nothing splits', () => {

        const sharedTab = openBranchesTab();
        sharedTab.postChoices([], ['Account']);

        expect(sharedTab.textsOf('treeBranchesNote')).toEqual([RECIPE_COCKPIT_BRANCHES_NONE_SHARED_NOTE]);
        expect(sharedTab.branches()).toEqual([{ name: 'Account', count: '5 objects', objects: ['Account', 'Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case'] }]);

        const leadTab = openBranchesTab('Lead-ONLY');
        leadTab.postChoices();

        expect(leadTab.textsOf('treeBranchesNote')).toEqual([RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE]);
        expect(leadTab.branches()).toEqual([{ name: 'Lead', count: '1 object', objects: ['Lead'] }]);

    });

    test('a tree with no lookups is every object its own branch, none suggested, and the note says why', () => {

        const { postChoices, textsOf, sharedRows, branches } = openBranchesTab(SHARED_TREE_KEY, loadRecipeWithoutLookups());

        postChoices();

        expect(sharedRows()).toEqual([]);
        expect(textsOf('treeBranchesNote')).toEqual([RECIPE_COCKPIT_BRANCHES_ALREADY_APART_NOTE]);
        expect(branches().map((branch: { name: string }) => branch.name)).toEqual(['Account', 'Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case']);

    });

    test('a not shared mark the tree no longer suggests does not change the note', () => {

        const { postChoices, textsOf } = openBranchesTab('Lead-ONLY');

        postChoices([], ['Lead', 'Gone__c']);

        expect(textsOf('treeBranchesNote')).toEqual([RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE]);

    });

    test('with every object shared, says no branch is left', () => {

        const { postChoices, textsOf, branches } = openBranchesTab();

        postChoices(['Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case']);

        expect(branches()).toEqual([]);
        expect(textsOf('treeBranchesNote')).toEqual([RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE]);

    });

    test('an answer for another model or another tree draws nothing', () => {

        const { postChoices, textsOf } = openBranchesTab();

        postChoices([], [], { renderSequence: RENDER_SEQUENCE + 1 });
        postChoices([], [], { treeKey: 'Quote-ONLY' });

        expect(textsOf('treeBranchesNote')).toEqual([RECIPE_COCKPIT_BRANCHES_READING_NOTE]);

    });

    test('reads the host\'s marks as untrusted: anything but a list of names is no mark', () => {

        const { postChoices, branches } = openBranchesTab();

        postChoices('Opportunity', [7, null, { objectApiName: 'Account' }]);

        expect(branches().map((branch: { name: string }) => branch.name)).toEqual(['Opportunity', 'Claim__c', 'Case']);

    });

    test('every name is drawn as text', () => {

        const { panel, postChoices, tabPanel } = openBranchesTab();

        postChoices();

        const visit = (element: any): any[] => [element, ...element.children.flatMap(visit)];
        expect(visit(tabPanel()).filter(element => element.innerHTML !== undefined && element.innerHTML !== '')).toEqual([]);
        expect(panel.findAll(tabPanel(), 'treeBranchesMark').every((buttonElement: any) => buttonElement.classList.contains('sdtButton-secondary'))).toBe(true);

    });

    describe('record counts (#766)', () => {

        const COUNTED = (objectApiName: string, recordCount: number, isUnderPartialSet = false) => ({ objectApiName, status: 'counted', recordCount, isUnderPartialSet });
        const HEAT_COUNTS = [COUNTED('Account', 200), COUNTED('Opportunity', 1234), COUNTED('OpportunityLineItem', 42, true), COUNTED('Claim__c', 0), COUNTED('Case', 7)];

        const openCountedTab = () => {
            const tab = openBranchesTab();
            const { panel, tabPanel } = tab;
            const postHeat = (objectCounts: unknown = HEAT_COUNTS, overrides: Record<string, unknown> = {}) => panel.postToPanel({
                command: 'treeBranchHeat', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, orgLabel: 'qa · qa@acme.example',
                rootObjectApiName: 'Account', whereClause: '', isRootSampled: true, objectCounts: objectCounts, ...overrides
            });
            const selectOrg = (orgIndex: number) => {
                panel.postToPanel({ command: 'dataOrgList', orgLabels: ['qa', 'prod (default)'], orgPickerLabels: ['qa', 'prod (default)'], selectedOrgIndex: orgIndex, noOrgsMessage: '', renderSequence: RENDER_SEQUENCE });
                panel.postToPanel({ command: 'dataOrgSelection', orgIndex: orgIndex, orgLabel: ['qa', 'prod (default)'][orgIndex], orgTypeLabel: '', isSandbox: null, failureMessage: '', requestSequence: orgIndex + 1, renderSequence: RENDER_SEQUENCE });
            };
            const countButton = () => panel.findAll(tabPanel(), 'treeBranchHeatCount')[0];
            const whereInput = () => panel.findAll(tabPanel(), 'treeBranchHeatWhere')[0];
            const heatCells = () => panel.findAll(tabPanel(), 'treeBranchHeat').map((cellElement: any) => ({ text: cellElement.textContent, className: cellElement.className }));
            return { ...tab, postHeat, selectOrg, countButton, whereInput, heatCells };
        };

        test('the button waits for the tree\'s marks, then names the root in the WHERE box and asks for an org when none is chosen', () => {

            const { postChoices, countButton, whereInput, textsOf } = openCountedTab();

            expect(countButton().disabled).toBeTrue();

            postChoices();

            expect(countButton().disabled).toBeFalse();
            expect(countButton().textContent).toBe('Count records…');
            expect(whereInput().attributes['aria-label']).toBe('WHERE, optional, for Account');
            expect(textsOf('treeBranchHeatSample')).toEqual([RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE]);

        });

        test('the button names the org chosen in Target Org Manager', () => {

            const { postChoices, selectOrg, countButton } = openCountedTab();

            postChoices();
            selectOrg(0);

            expect(countButton().textContent).toBe('Count records in qa');

        });

        test('a click posts the tree key and the WHERE, and nothing else; opening the tab posted no count', () => {

            const { postChoices, countButton, whereInput, posted } = openCountedTab();

            postChoices();
            expect(posted('countBranchRecords')).toEqual([]);

            whereInput().value = "Industry = 'Energy'";
            countButton().dispatch('click');

            expect(posted('countBranchRecords')).toEqual([{ command: 'countBranchRecords', treeKey: SHARED_TREE_KEY, rootWhereClause: "Industry = 'Energy'" }]);

        });

        test('while a count runs every count button says so and is disabled', () => {

            const { panel, postChoices, countButton } = openCountedTab();

            postChoices();
            panel.postToPanel({ command: 'treeBranchHeatState', isRunning: true, treeKey: SHARED_TREE_KEY });

            expect(countButton().disabled).toBeTrue();
            expect(countButton().textContent).toBe('Counting…');

            panel.postToPanel({ command: 'treeBranchHeatState', isRunning: false, treeKey: SHARED_TREE_KEY });

            expect(countButton().disabled).toBeFalse();

        });

        test('each object row shows its count on its bucket, a floor says so, and each branch its total and its empty objects', () => {

            const { postChoices, postHeat, heatCells, textsOf } = openCountedTab();

            postChoices();
            postHeat();

            expect(heatCells()).toEqual([
                { text: '200', className: 'treeBranchHeat treeBranchHeat-hundreds' },
                { text: '1,234', className: 'treeBranchHeat treeBranchHeat-thousands' },
                { text: '42+', className: 'treeBranchHeat treeBranchHeat-tens' },
                { text: '0', className: 'treeBranchHeat treeBranchHeat-empty' },
                { text: '7', className: 'treeBranchHeat treeBranchHeat-few' }
            ]);
            expect(textsOf('treeBranchRecords')).toEqual(['1,276+ records · 0 of 2 objects empty', '0 records · 1 of 1 object empty', '7 records · 0 of 1 object empty']);
            expect(textsOf('treeBranchHeatSample')).toEqual(['Counted in qa · qa@acme.example, under a sample: the 200 newest Account records. The org holds more.']);

        });

        test('a root that was read whole says how many records, and the WHERE it matched', () => {

            const { postChoices, postHeat, textsOf } = openCountedTab();

            postChoices();
            postHeat([COUNTED('Account', 3)], { isRootSampled: false, whereClause: "Industry = 'Energy'" });

            expect(textsOf('treeBranchHeatSample')).toEqual(["Counted in qa · qa@acme.example, under every Account record matching WHERE Industry = 'Energy': 3."]);

        });

        describe('with every linked record counted (#789)', () => {

            const WHOLE_COUNTS = [COUNTED('Account', 48000), COUNTED('Opportunity', 9100), { ...COUNTED('OpportunityLineItem', 42), isUnderRootSample: true }, COUNTED('Claim__c', 0), COUNTED('Case', 7)];

            test('the line under the button says every linked record was counted, and what the sample is still read for', () => {

                const { postChoices, postHeat, textsOf } = openCountedTab();

                postChoices();
                postHeat(WHOLE_COUNTS, { isEveryLinkedRecordCounted: true });

                expect(textsOf('treeBranchHeatSample'))
                    .toEqual(['Counted in qa · qa@acme.example: every record linked up to Account. What travels together is read from the 200 newest Account records.']);

            });

            test('a root the sample read whole says nothing of a sample', () => {

                const { postChoices, postHeat, textsOf } = openCountedTab();

                postChoices();
                postHeat(WHOLE_COUNTS, { isEveryLinkedRecordCounted: true, isRootSampled: false });

                expect(textsOf('treeBranchHeatSample')).toEqual(['Counted in qa · qa@acme.example: every record linked up to Account.']);

            });

            test('an object counted under the sample alone is a floor, says why, and makes its branch\'s total one', () => {

                const { panel, tabPanel, postChoices, postHeat, heatCells, textsOf } = openCountedTab();

                postChoices();
                postHeat(WHOLE_COUNTS, { isEveryLinkedRecordCounted: true });

                expect(heatCells().slice(0, 3)).toEqual([
                    { text: '48,000', className: 'treeBranchHeat treeBranchHeat-thousands' },
                    { text: '9,100', className: 'treeBranchHeat treeBranchHeat-thousands' },
                    { text: '42+', className: 'treeBranchHeat treeBranchHeat-tens' }
                ]);
                expect(panel.findAll(tabPanel(), 'treeBranchHeat')[2].attributes.title).toBe(`42 ${RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_FLOOR_NOTE}`);
                expect(textsOf('treeBranchRecords')[0]).toBe('9,142+ records · 0 of 2 objects empty');

            });

            test.each([['true'], [1], [{}]])('anything but true (%p) is read as counts under the root\'s records', isEveryLinkedRecordCounted => {

                const { postChoices, postHeat, textsOf } = openCountedTab();

                postChoices();
                postHeat([{ ...COUNTED('Account', 200), isUnderRootSample: 'yes' }], { isEveryLinkedRecordCounted: isEveryLinkedRecordCounted });

                expect(textsOf('treeBranchHeatSample')).toEqual(['Counted in qa · qa@acme.example, under a sample: the 200 newest Account records. The org holds more.']);
                expect(textsOf('treeBranchHeat')[0]).toBe('200');

            });

        });

        test('an object that failed shows its reason, one not under the root says so, and the rest still fill', () => {

            const { postChoices, postHeat, heatCells } = openCountedTab();

            postChoices();
            postHeat([
                COUNTED('Account', 2),
                { objectApiName: 'Opportunity', status: 'failed', failureReason: "MALFORMED_QUERY: unexpected token: 'WHERE'" },
                { objectApiName: 'OpportunityLineItem', status: 'failed', failureReason: 'Opportunity, above it, was not counted.' },
                { objectApiName: 'Claim__c', status: 'notUnderRoot' },
                COUNTED('Case', 5)
            ]);

            expect(heatCells().map((heatCell: { text: string }) => heatCell.text)).toEqual([
                '2',
                "Not counted: MALFORMED_QUERY: unexpected token: 'WHERE'",
                'Not counted: Opportunity, above it, was not counted.',
                'Not under Account',
                '5'
            ]);

        });

        describe('a failed count by its kind (#798)', () => {

            const FAILED = (objectApiName: string, failureReason: string, followedLookupFieldApiNames: unknown = ['AccountId']) =>
                ({ objectApiName, status: 'failed', failureReason, followedLookupFieldApiNames });
            const findButtons = (tab: ReturnType<typeof openCountedTab>) => tab.panel.findAll(tab.tabPanel(), 'treeBranchFindPermissionSet');

            test('a timeout says to narrow the root with a WHERE, with the org\'s reason in its title and no button', () => {

                const tab = openCountedTab();

                tab.postChoices();
                tab.postHeat([COUNTED('Account', 2), FAILED('Opportunity', 'QUERY_TIMEOUT: Your query request was running for too long.')]);

                const failedCell = tab.panel.findAll(tab.tabPanel(), 'treeBranchHeatFailed')[0];
                expect(failedCell.textContent).toBe(RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_PREFIX + 'Account' + RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_SUFFIX);
                expect(failedCell.attributes.title).toBe('QUERY_TIMEOUT: Your query request was running for too long.');
                expect(findButtons(tab)).toEqual([]);

            });

            test('a refused read names the object and draws "Find permission set…", which posts only the tree key and the object', () => {

                const tab = openCountedTab();

                tab.postChoices();
                tab.postHeat([
                    COUNTED('Account', 2),
                    FAILED('Opportunity', "INVALID_TYPE: sObject type 'Opportunity' is not supported."),
                    FAILED('Case', "INVALID_FIELD: No such column 'AccountId' on entity 'Case'."),
                    FAILED('Claim__c', "INVALID_FIELD: No such column 'Region__c' on entity 'Claim__c'.", ['Account__c'])
                ]);

                const buttons = findButtons(tab);
                expect(buttons.map((buttonElement: any) => buttonElement.attributes['aria-label']))
                    .toEqual([RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL + ': Opportunity', RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL + ': Case.AccountId']);
                expect(tab.panel.findAll(tab.tabPanel(), 'treeBranchHeatFailed').map((cellElement: any) => cellElement.children[0]?.textContent))
                    .toEqual(['Not readable: Opportunity ', undefined, 'Not readable: Case.AccountId ']);
                expect(buttons.every((buttonElement: any) => buttonElement.textContent === RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL && buttonElement.classList.contains('sdtButton-secondary'))).toBe(true);
                expect(tab.textsOf('treeBranchHeatFailed')).toContain("Not counted: INVALID_FIELD: No such column 'Region__c' on entity 'Claim__c'.");

                buttons[1].dispatch('click');
                expect(tab.posted('findBranchPermissionSet')).toEqual([{ command: 'findBranchPermissionSet', treeKey: SHARED_TREE_KEY, objectApiName: 'Case' }]);

            });

            test('reads the followed lookups as untrusted: anything but a list of names leaves an INVALID_FIELD as other', () => {

                const tab = openCountedTab();

                tab.postChoices();
                tab.postHeat([COUNTED('Account', 2), FAILED('Case', "INVALID_FIELD: No such column 'AccountId' on entity 'Case'.", 'AccountId')]);

                expect(findButtons(tab)).toEqual([]);

            });

        });

        test('reads the host\'s counts as untrusted: anything but a whole count of a named object is no count', () => {

            const { postChoices, postHeat, heatCells } = openCountedTab();

            postChoices();
            postHeat([
                { objectApiName: 'Account', status: 'counted', recordCount: '12' },
                { objectApiName: 'Opportunity', status: 'counted', recordCount: -1 },
                { objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 1.5 },
                { objectApiName: 7, status: 'counted', recordCount: 3 },
                null,
                { objectApiName: 'Case', status: 'other' }
            ]);

            expect(heatCells().map((heatCell: { text: string }) => heatCell.text)).toEqual(['', '', '', '', '']);

            postHeat('not a list');

            expect(heatCells().map((heatCell: { text: string }) => heatCell.text)).toEqual(['', '', '', '', '']);

        });

        test('counts for another model or another tree draw nothing, and a mark keeps the counts on the redrawn rows', () => {

            const { postChoices, postHeat, heatCells } = openCountedTab();

            postChoices();
            postHeat(HEAT_COUNTS, { renderSequence: RENDER_SEQUENCE + 1 });
            postHeat(HEAT_COUNTS, { treeKey: 'Quote-ONLY' });

            expect(heatCells().map((heatCell: { text: string }) => heatCell.text)).toEqual(['', '', '', '', '']);

            postHeat();
            postChoices(['Opportunity']);

            expect(heatCells().map((heatCell: { text: string }) => heatCell.text)).toEqual(['200', '1,234', '42+', '0', '7']);

        });

        test('marks that move the count root let the counts go, and counts under another root draw nothing', () => {

            const { postChoices, postHeat, heatCells, whereInput } = openCountedTab();

            postChoices();
            postHeat();
            postChoices(['Opportunity'], ['Account']);

            expect(whereInput().attributes['aria-label']).toBe('WHERE, optional, for Opportunity');
            expect(heatCells().every((heatCell: { text: string }) => heatCell.text === '')).toBeTrue();

            postHeat();

            expect(heatCells().every((heatCell: { text: string }) => heatCell.text === '')).toBeTrue();

        });

        describe('"Count from here" (#797)', () => {

            const countFromButtons = (tabPanelElement: any, panel: any) => panel.findAll(tabPanelElement, 'treeBranchCountFrom');
            const countFromButton = (tabPanelElement: any, panel: any, objectApiName: string) => countFromButtons(tabPanelElement, panel)
                .find((buttonElement: any) => buttonElement.attributes['aria-label'] === 'Count from here: ' + objectApiName);

            test('every object row has it, after its mark button, named for its object', () => {

                const { panel, tabPanel, postChoices } = openCountedTab();

                postChoices();

                expect(countFromButtons(tabPanel(), panel).map((buttonElement: any) => buttonElement.attributes['aria-label'])).toEqual([
                    'Count from here: Account', 'Count from here: Opportunity', 'Count from here: OpportunityLineItem', 'Count from here: Claim__c', 'Count from here: Case'
                ]);

            });

            test('a click posts the tree key and the object name, and nothing else', () => {

                const { panel, tabPanel, postChoices, posted, whereInput } = openCountedTab();

                postChoices();
                whereInput().value = "Industry = 'Energy'";
                countFromButton(tabPanel(), panel, 'Opportunity').dispatch('click');

                expect(posted('countBranchRecordsFrom')).toEqual([{ command: 'countBranchRecordsFrom', treeKey: SHARED_TREE_KEY, objectApiName: 'Opportunity' }]);
                expect(posted('countBranchRecords')).toEqual([]);

            });

            test('the host\'s chosen root names the WHERE box, and counts under it draw; the marks do not move it', () => {

                const { postChoices, postHeat, heatCells, whereInput } = openCountedTab();
                const OPPORTUNITY_COUNTS = [{ objectApiName: 'Account', status: 'notUnderRoot' }, COUNTED('Opportunity', 3), COUNTED('OpportunityLineItem', 7), { objectApiName: 'Claim__c', status: 'notUnderRoot' }, { objectApiName: 'Case', status: 'notUnderRoot' }];

                postChoices([], [], { chosenCountRootObjectApiName: 'Opportunity' });
                postHeat(OPPORTUNITY_COUNTS, { rootObjectApiName: 'Opportunity' });

                expect(whereInput().attributes['aria-label']).toBe('WHERE, optional, for Opportunity');
                expect(heatCells().map((heatCell: { text: string }) => heatCell.text)).toContain('Not under Opportunity');

                postChoices(['Case'], [], { chosenCountRootObjectApiName: 'Opportunity' });

                expect(whereInput().attributes['aria-label']).toBe('WHERE, optional, for Opportunity');
                expect(heatCells().some((heatCell: { text: string }) => heatCell.text !== '')).toBeTrue();

                // WITH NO CHOSEN ROOT THE MARKS PICK IT AGAIN, AND COUNTS UNDER Opportunity ARE NOT ITS COUNTS
                postChoices(['Case'], []);

                expect(whereInput().attributes['aria-label']).toBe('WHERE, optional, for Account');
                expect(heatCells().every((heatCell: { text: string }) => heatCell.text === '')).toBeTrue();

            });

            test('a chosen root that is no object of the tree, or no name, is not the root', () => {

                const { postChoices, whereInput } = openCountedTab();

                postChoices([], [], { chosenCountRootObjectApiName: 'Lead' });
                expect(whereInput().attributes['aria-label']).toBe('WHERE, optional, for Account');

                postChoices([], [], { chosenCountRootObjectApiName: { toString: () => 'Opportunity' } });
                expect(whereInput().attributes['aria-label']).toBe('WHERE, optional, for Account');

            });

            test('a WHERE typed for the root before is cleared when the root moves, and kept when it does not', () => {

                const { postChoices, whereInput } = openCountedTab();

                postChoices();
                whereInput().value = "Industry = 'Energy'";
                postChoices(['Case']);
                expect(whereInput().value).toBe("Industry = 'Energy'");

                postChoices(['Case'], [], { chosenCountRootObjectApiName: 'Opportunity' });
                expect(whereInput().value).toBe('');

                whereInput().value = "StageName = 'Closed Won'";
                postChoices([], ['Account'], { chosenCountRootObjectApiName: 'Opportunity' });
                expect(whereInput().value).toBe("StageName = 'Closed Won'");

            });

            test('a keyboard reader stays on the Count from here they pressed when the rows are drawn again', () => {

                const { panel, tabPanel, postChoices, postHeat } = openCountedTab();

                postChoices();
                countFromButton(tabPanel(), panel, 'Opportunity').focus();
                countFromButton(tabPanel(), panel, 'Opportunity').dispatch('click');
                postChoices([], [], { chosenCountRootObjectApiName: 'Opportunity' });

                expect(panel.activeElement()).toBe(countFromButton(tabPanel(), panel, 'Opportunity'));

                postHeat([COUNTED('Opportunity', 3)], { rootObjectApiName: 'Opportunity' });

                expect(panel.activeElement()).toBe(countFromButton(tabPanel(), panel, 'Opportunity'));

            });

            test('disabled while a record count or a field count runs, as the main button is', () => {

                const { panel, tabPanel, postChoices } = openCountedTab();
                const everyDisabled = () => countFromButtons(tabPanel(), panel).every((buttonElement: any) => buttonElement.disabled);
                const noneDisabled = () => countFromButtons(tabPanel(), panel).every((buttonElement: any) => !buttonElement.disabled);

                postChoices();
                expect(noneDisabled()).toBeTrue();

                panel.postToPanel({ command: 'treeBranchHeatState', isRunning: true, treeKey: SHARED_TREE_KEY });
                expect(everyDisabled()).toBeTrue();

                panel.postToPanel({ command: 'treeBranchHeatState', isRunning: false, treeKey: SHARED_TREE_KEY });
                expect(noneDisabled()).toBeTrue();

                panel.postToPanel({ command: 'treeBranchFieldHeatState', isRunning: true, treeKey: SHARED_TREE_KEY });
                expect(everyDisabled()).toBeTrue();

                // A REDRAW WHILE IT RUNS DRAWS THEM DISABLED TOO
                postChoices(['Case']);
                expect(everyDisabled()).toBeTrue();

            });

        });

        test('selecting another org in Target Org Manager lets the counts go', () => {

            const { postChoices, postHeat, selectOrg, heatCells, textsOf } = openCountedTab();

            postChoices();
            selectOrg(0);
            postHeat();
            selectOrg(0);

            expect(heatCells()[0].text).toBe('200');

            selectOrg(1);

            expect(heatCells().map((heatCell: { text: string }) => heatCell.text)).toEqual(['', '', '', '', '']);
            expect(textsOf('treeBranchHeatSample')).toEqual([RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE]);

        });

        test('every count and reason is drawn as text', () => {

            const { postChoices, postHeat, tabPanel, panel } = openCountedTab();

            postChoices();
            postHeat([{ objectApiName: 'Account', status: 'failed', failureReason: '<img src=x onerror=alert(1)>' }], { orgLabel: '<b>org</b>' });

            expect(panel.findAll(tabPanel(), 'treeBranchHeatFailed')[0].textContent).toBe('Not counted: <img src=x onerror=alert(1)>');
            expect(panel.findAll(tabPanel(), 'treeBranchHeatFailed')[0].children).toEqual([]);

        });

    });

    describe('what a count says about a branch (#767)', () => {

        const positions = (firstPosition: number, lastPosition: number) => Array.from({ length: lastPosition - firstPosition + 1 }, (_unused, index) => firstPosition + index);
        const UNDER = (objectApiName: string, rootPositions: number[], isRootSetPartial = false) =>
            ({ objectApiName, status: 'counted', recordCount: rootPositions.length, isUnderPartialSet: false, rootPositions, isRootSetPartial });
        /*
            20 Accounts counted. Opportunity holds data under the first 12, Claim__c under the first
            11 of those, Case under the last 8. Customer is the Type of the first 12.
        */
        const AFFINITY_COUNTS = [UNDER('Account', positions(0, 19)), UNDER('Opportunity', positions(0, 11)), UNDER('OpportunityLineItem', positions(0, 5)),
            UNDER('Claim__c', positions(0, 10)), UNDER('Case', positions(12, 19))];
        const TYPE_FIELD = { kind: 'picklist', fieldApiName: 'Type', values: [{ value: 'Customer', rootPositions: positions(0, 11) }, { value: 'Prospect', rootPositions: positions(12, 19) }] };

        const openAffinityTab = () => {
            const tab = openBranchesTab();
            const { panel, tabPanel } = tab;
            const postHeat = (overrides: Record<string, unknown> = {}) => panel.postToPanel({
                command: 'treeBranchHeat', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, orgLabel: 'qa · qa@acme.example',
                rootObjectApiName: 'Account', whereClause: '', isRootSampled: false, objectCounts: AFFINITY_COUNTS, sampledRootCount: 20, rootValueFields: [TYPE_FIELD], ...overrides
            });
            const lines = () => panel.findAll(tabPanel(), 'treeBranchAffinity').map((lineElement: any) => lineElement.children.map((childElement: any) => childElement.textContent));
            const useButtons = () => panel.findAll(tabPanel(), 'treeBranchUseParentQuery');
            const sharedCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeTitle')[0].textContent === SHARED_TREE_KEY);
            return { ...tab, postHeat, lines, useButtons, sharedCard };
        };

        test('before a count a branch says nothing', () => {

            const { postChoices, lines, useButtons } = openAffinityTab();

            postChoices();

            expect(lines()).toEqual([[], [], []]);
            expect(useButtons()).toEqual([]);

        });

        test('after a count each branch says the root records it is under, what travels with it and the value that explains it', () => {

            const { postChoices, postHeat, lines } = openAffinityTab();

            postChoices();
            postHeat();

            expect(lines()).toEqual([
                ['Data under 12 of 20 Account records.', 'Travels with Claim__c (91% shared).', '100% of them have Type = Customer.', RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL],
                ['Data under 11 of 20 Account records.', 'Travels with Opportunity (91% shared).', '100% of them have Type = Customer.', RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL],
                ['Data under 8 of 20 Account records.', RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE]
            ]);

        });

        test('under a sample of the root\'s records each branch says its root records are sampled', () => {

            const { postChoices, postHeat, lines } = openAffinityTab();

            postChoices();
            postHeat({ isRootSampled: true, isEveryLinkedRecordCounted: true });

            expect(lines().map(line => line[0])).toEqual([
                'Data under 12 of 20 sampled Account records.',
                'Data under 11 of 20 sampled Account records.',
                'Data under 8 of 20 sampled Account records.'
            ]);

        });

        test('the button posts the tree key and where the value is in the count, never the value', () => {

            const { postChoices, postHeat, useButtons, posted } = openAffinityTab();

            postChoices();
            postHeat();

            expect(useButtons().map((buttonElement: any) => buttonElement.attributes['aria-label']))
                .toEqual(Array(2).fill(RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL + ': Type = Customer'));

            useButtons()[0].dispatch('click');

            expect(posted('useBranchParentQuery')).toEqual([{ command: 'useBranchParentQuery', treeKey: SHARED_TREE_KEY, valueFieldIndex: 0, valueIndex: 0 }]);

        });

        test('a record type is named as one, and a branch no value explains says so', () => {

            const { postChoices, postHeat, lines } = openAffinityTab();

            postChoices();
            postHeat({ rootValueFields: [{ kind: 'recordType', fieldApiName: '', values: [{ value: 'Retail_Account', rootPositions: positions(0, 9) }] }] });

            expect(lines()[0]).toEqual(['Data under 12 of 20 Account records.', 'Travels with Claim__c (91% shared).', RECIPE_COCKPIT_BRANCH_AFFINITY_NO_VALUE_NOTE]);
            expect(lines()[1].slice(2)).toEqual(['90% of them have Record type = Retail_Account.', RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL]);

        });

        test('a branch not read whole says "at least" and why nothing more is said, and no other branch travels with it', () => {

            const { postChoices, postHeat, lines } = openAffinityTab();

            postChoices();
            postHeat({ objectCounts: [...AFFINITY_COUNTS.slice(0, 2), UNDER('OpportunityLineItem', positions(0, 5), true), ...AFFINITY_COUNTS.slice(3)] });

            expect(lines()[0]).toEqual(['Data under at least 12 of 20 Account records.', RECIPE_COCKPIT_BRANCH_AFFINITY_PARTIAL_NOTE]);
            expect(lines()[1]).not.toContain(RECIPE_COCKPIT_BRANCH_AFFINITY_PARTIAL_NOTE);
            expect(lines()[1].some((text: string) => text.startsWith('Travels with'))).toBeFalse();

        });

        test('a mark that keeps the count root redraws the lines for the new branches, and counts nothing again', () => {

            const { postChoices, postHeat, lines, posted, branches } = openAffinityTab();

            postChoices();
            postHeat();
            postChoices(['Opportunity']);

            expect(branches().map((branch: { name: string }) => branch.name)).toEqual(['OpportunityLineItem', 'Claim__c', 'Case']);
            expect(lines().map((line: string[]) => line[0])).toEqual([
                'Data under 6 of 20 Account records.', 'Data under 11 of 20 Account records.', 'Data under 8 of 20 Account records.'
            ]);
            expect(posted('countBranchRecords')).toEqual([]);

        });

        test('a tree with no shared object says nothing about its branches', () => {

            const { postChoices, postHeat, lines } = openAffinityTab();

            postChoices([], ['Account']);
            postHeat({ rootObjectApiName: 'Account' });

            lines().forEach((line: string[]) => expect(line).toEqual([]));

        });

        test('reads the root records and values as untrusted, and draws every value as text', () => {

            const { panel, tabPanel, postChoices, postHeat, lines } = openAffinityTab();

            postChoices();
            postHeat({
                sampledRootCount: 20,
                objectCounts: [UNDER('Opportunity', [...positions(0, 11), 20, -1, 1.5, '3' as never, 999999]), { objectApiName: 'Case', status: 'counted', recordCount: 3, rootPositions: 'all' }, null, 7],
                rootValueFields: [null, 'Type', { kind: 'picklist', fieldApiName: 'Type', values: [7, { value: 9 }, { value: '<img src=x onerror=alert(1)>', rootPositions: positions(0, 11) }] }]
            });

            expect(lines()[0]).toEqual(['Data under 12 of 20 Account records.', '100% of them have Type = <img src=x onerror=alert(1)>.', RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL]);
            panel.findAll(tabPanel(), 'treeBranchAffinityValue').forEach((valueElement: any) => expect(valueElement.children).toEqual([]));
            expect(lines()[2]).toEqual(['Data under 0 of 20 Account records.', RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE]);

            // THE VALUE KEPT ITS PLACE AMONG THE ONES LEFT OUT: ITS INDEXES ARE THE HOST'S
            panel.findAll(tabPanel(), 'treeBranchUseParentQuery')[0].dispatch('click');
            expect(panel.postedHostMessages.filter(hostMessage => hostMessage.command === 'useBranchParentQuery'))
                .toEqual([{ command: 'useBranchParentQuery', treeKey: SHARED_TREE_KEY, valueFieldIndex: 2, valueIndex: 2 }]);

            expect(() => postHeat({ sampledRootCount: 'many', rootValueFields: 'none', objectCounts: 'none' })).not.toThrow();

        });

        describe('the hand-off to the Treecipe Adapter', () => {

            const postParentQuery = (panel: any, overrides: Record<string, unknown> = {}) => panel.postToPanel({
                command: 'branchParentQuery', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, parentObjectApiName: 'Account', whereClause: "Type = 'Customer'", ...overrides
            });
            const selectedTab = (panel: any, treeCard: any) => panel.findAll(treeCard, 'treeTab').find((tabElement: any) => tabElement.attributes['aria-selected'] === 'true').textContent;
            const parentStep = (panel: any, treeCard: any) => ({
                where: panel.findAll(treeCard, 'updaterParentWhereInput')[0].value,
                parent: ['Account', 'Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case'][Number(panel.findAll(treeCard, 'updaterParentSelect')[0].value)],
                isShown: !panel.findAll(treeCard, 'updaterParentStep')[0].classList.contains('hidden')
            });

            test('opens the Adapter on step 1 with the parent and WHERE filled, and posts no load', () => {

                const { panel, sharedCard } = openAffinityTab();

                postParentQuery(panel);

                expect(selectedTab(panel, sharedCard)).toBe(RECIPE_COCKPIT_UPDATER_TAB_LABEL);
                expect(parentStep(panel, sharedCard)).toEqual({ where: "Type = 'Customer'", parent: 'Account', isShown: true });
                expect(panel.postedHostMessages.filter(hostMessage => /^(loadUpdater|updater)/.test(String(hostMessage.command)) && hostMessage.command !== 'loadUpdaterSnapshots')).toEqual([]);

            });

            test('an Adapter already on step 2 under another parent goes back to step 1 with the new one', () => {

                const { panel, sharedCard } = openAffinityTab();

                panel.openAdapterStructure(sharedCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
                postParentQuery(panel, { parentObjectApiName: 'Opportunity', whereClause: "StageName = 'Closed Won'" });

                expect(parentStep(panel, sharedCard)).toEqual({ where: "StageName = 'Closed Won'", parent: 'Opportunity', isShown: true });

            });

            test('while the Adapter is loading records its step 1 is left as it is', () => {

                const { panel, sharedCard } = openAffinityTab();

                panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: SHARED_TREE_KEY, runKind: 'load' });
                postParentQuery(panel);
                panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: SHARED_TREE_KEY });

                expect(parentStep(panel, sharedCard).where).toBe('');

            });

            test('a parent the card does not list leaves the parent chosen, and fills the WHERE', () => {

                const { panel, sharedCard } = openAffinityTab();

                panel.openAdapterStructure(sharedCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
                postParentQuery(panel, { parentObjectApiName: 'Contact' });

                expect(parentStep(panel, sharedCard)).toEqual({ where: "Type = 'Customer'", parent: 'Account', isShown: true });

            });

            test('one for another model, another tree or without text changes nothing', () => {

                const { panel, sharedCard } = openAffinityTab();

                postParentQuery(panel, { renderSequence: RENDER_SEQUENCE + 1 });
                postParentQuery(panel, { treeKey: 'Another-Tree' });
                postParentQuery(panel, { whereClause: 7 });

                expect(selectedTab(panel, sharedCard)).toBe(RECIPE_COCKPIT_BRANCHES_TAB_LABEL);

            });

        });

    });

    describe('"Customize from this branch" (#768)', () => {

        const dialog = (panel: any) => panel.cockpitDialogHostElement;
        const customizeButtons = (panel: any, tabPanel: () => any) => panel.findAll(tabPanel(), 'treeBranchCustomize');
        const fromBranchRequests = (panel: any) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'previewCustomTreecipeFromBranch');
        const nameRequests = (panel: any) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'previewCustomTreecipe');
        const lastRequest = (panel: any) => [...panel.postedHostMessages].reverse().find((hostMessage: any) => /^previewCustomTreecipe/.test(String(hostMessage.command)));
        const excluded = (objectApiNames: string[]) => ({ exclusions: objectApiNames.map(objectApiName => ({ objectApiName, kind: 'excluded' })), disabledLookups: [] });
        // THE HOST'S ANSWER TO THE LATEST REQUEST: THE REMOVALS IT WAS GIVEN, AND FOR THE FIRST ONE WHAT THE BRANCH LEAVES OUT
        const answer = (panel: any, removedObjectApiNames: string[], overrides: Record<string, unknown> = {}) => panel.postToPanel({
            command: 'customTreecipePreview', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, previewSequence: lastRequest(panel).previewSequence,
            outOfRunExclusions: [], keptObjectCount: 5 - removedObjectApiNames.length, objectCount: 5, folderName: `custom-${SHARED_TREE_KEY}`,
            objectSelection: excluded(removedObjectApiNames), ...overrides
        });
        const CLAIM_BRANCH_REMOVAL = ['Opportunity', 'OpportunityLineItem', 'Case'];
        // A START FROM A BRANCH OPENS WITH "Hide removed" TICKED (#840); THESE TESTS READ THE REMOVED ROWS, SO THEY UNTICK IT
        const showRemoved = (panel: any) => toolbarControl(panel, 'customTreecipeHideRemovedCheck').dispatch('click');
        const answerClaimBranchAsOpened = (panel: any, branchStart: Record<string, unknown> = {}) =>
            answer(panel, CLAIM_BRANCH_REMOVAL, { branchStart: { removedObjectApiNames: CLAIM_BRANCH_REMOVAL, noRecordObjectApiNames: [], ...branchStart } });
        const answerClaimBranch = (panel: any, branchStart: Record<string, unknown> = {}) => {
            answerClaimBranchAsOpened(panel, branchStart);
            showRemoved(panel);
        };
        const objectRows = (panel: any) => panel.findAll(dialog(panel), 'customTreecipeObject').map((rowElement: any) => ({
            name: panel.findAll(rowElement, 'customTreecipeObjectName')[0].textContent,
            isRemoved: rowElement.classList.contains('isRemoved'),
            restoreLabels: panel.findAll(rowElement, 'customTreecipeRestore').map((buttonElement: any) => buttonElement.attributes['aria-label']),
            noRecords: panel.findAll(rowElement, 'customTreecipeNoRecords').map((markElement: any) => markElement.textContent)
        }));
        const rowButton = (panel: any, ariaLabel: string) => [...panel.findAll(dialog(panel), 'customTreecipeRemove'), ...panel.findAll(dialog(panel), 'customTreecipeRestore')]
            .find((buttonElement: any) => buttonElement.attributes['aria-label'] === ariaLabel);
        const toolbarControl = (panel: any, className: string) => panel.findAll(dialog(panel), className)[0];
        const openFromClaimBranch = () => {
            const tab = openBranchesTab();
            tab.postChoices();
            customizeButtons(tab.panel, tab.tabPanel)[1].dispatch('click');
            return tab;
        };

        test('each branch\'s header ends with the button, named for its branch', () => {

            const { panel, tabPanel, postChoices } = openBranchesTab();

            postChoices();

            expect(customizeButtons(panel, tabPanel).map((buttonElement: any) => [buttonElement.textContent, buttonElement.attributes['aria-label'], buttonElement.attributes.title])).toEqual(
                ['Opportunity', 'Claim__c', 'Case'].map(branchName => [RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL, `${RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL}: ${branchName}`, RECIPE_COCKPIT_BRANCH_CUSTOMIZE_TITLE]));
            panel.findAll(tabPanel(), 'treeBranch').forEach((branchElement: any) =>
                expect(panel.findAll(branchElement.children[0], 'treeBranchCustomize')).toHaveLength(1));

        });

        test('a tree with no shared object has it on its one branch, and a card with no recipe file of its own has none', () => {

            const lead = openBranchesTab('Lead-ONLY');
            lead.postChoices();
            expect(customizeButtons(lead.panel, lead.tabPanel)).toHaveLength(1);

            const recipe = loadRecipe();
            recipe.trees.forEach(tree => { delete ( tree as { runFakerRecipeFileName?: string } ).runFakerRecipeFileName; });
            const withoutRecipeFile = openBranchesTab(SHARED_TREE_KEY, recipe);
            withoutRecipeFile.postChoices();
            expect(customizeButtons(withoutRecipeFile.panel, withoutRecipeFile.tabPanel)).toEqual([]);

        });

        test('a click opens the modal and posts the branch\'s index and no name; until the answer it says it is reading', () => {

            const { panel } = openFromClaimBranch();

            expect(fromBranchRequests(panel)).toEqual([{ command: 'previewCustomTreecipeFromBranch', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE, branchIndex: 1, previewSequence: 1 }]);
            expect(nameRequests(panel)).toEqual([]);
            expect(panel.findAll(dialog(panel), 'customTreecipeReadingBranch').map((noteElement: any) => noteElement.textContent)).toEqual([RECIPE_COCKPIT_CUSTOM_TREECIPE_READING_BRANCH_NOTE]);
            expect(objectRows(panel)).toEqual([]);
            expect(['customTreecipeSearch', 'customTreecipeDeselectObjects', 'customTreecipeDeselectFields', 'customTreecipeRestoreAll', 'customTreecipeSave']
                .map(className => toolbarControl(panel, className).disabled)).toEqual([true, true, true, true, true]);

        });

        test('the answer lists every object: the shared object and the branch kept, the rest removed with ↺, and Save is ready', () => {

            const { panel } = openFromClaimBranch();

            answerClaimBranch(panel);

            expect(panel.findAll(dialog(panel), 'customTreecipeReadingBranch')).toEqual([]);
            expect(objectRows(panel).map(row => [row.name, row.isRemoved, row.restoreLabels])).toEqual([
                ['Account', false, []],
                ['Opportunity', true, ['Restore Opportunity']],
                ['OpportunityLineItem', true, ['Restore OpportunityLineItem']],
                ['Claim__c', false, []],
                ['Case', true, ['Restore Case']]
            ]);
            expect(panel.findAll(dialog(panel), 'customTreecipeSummary')[0].textContent).toContain('New recipe keeps 2 of 5 objects');
            expect(toolbarControl(panel, 'customTreecipeSave').disabled).toBeFalse();
            // THE ANSWER IS DRAWN, NOT ASKED FOR AGAIN
            expect(nameRequests(panel)).toEqual([]);

        });

        test('the modal opens with "Hide removed" ticked: only the kept objects are listed, and the box says how many are out of sight (#840)', () => {

            const { panel } = openFromClaimBranch();

            answerClaimBranchAsOpened(panel);

            expect(objectRows(panel).map(row => row.name)).toEqual(['Account', 'Claim__c']);
            expect(toolbarControl(panel, 'customTreecipeHideRemovedCheck').attributes['aria-checked']).toBe('true');
            expect(toolbarControl(panel, 'customTreecipeHideRemovedCount').textContent).toBe('(3 objects hidden)');

            showRemoved(panel);

            expect(objectRows(panel).map(row => row.name)).toEqual(['Account', 'Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case']);
            expect(toolbarControl(panel, 'customTreecipeHideRemovedCount').textContent).toBe('');

        });

        test('↺ on a removed object restores it: the removal posted is the branch\'s without it, by name as before', () => {

            const { panel } = openFromClaimBranch();
            answerClaimBranch(panel);

            rowButton(panel, 'Restore Case').dispatch('click');

            expect(nameRequests(panel)).toEqual([{
                command: 'previewCustomTreecipe', treeKey: SHARED_TREE_KEY, renderSequence: RENDER_SEQUENCE, previewSequence: 2,
                removedObjectApiNames: ['Opportunity', 'OpportunityLineItem'], removedFields: [], outOfRunObjectApiNames: []
            }]);
            answer(panel, ['Opportunity', 'OpportunityLineItem']);
            expect(objectRows(panel).filter(row => !row.isRemoved).map(row => row.name)).toEqual(['Account', 'Claim__c', 'Case']);

        });

        test('✕, search and the bulk buttons work on the pre-filled removal', () => {

            const { panel } = openFromClaimBranch();
            answerClaimBranch(panel);

            const searchElement = toolbarControl(panel, 'customTreecipeSearch');
            searchElement.value = 'opportunity';
            searchElement.dispatch('input');
            expect(objectRows(panel).map(row => row.name)).toEqual(['Opportunity', 'OpportunityLineItem']);
            searchElement.value = '';
            searchElement.dispatch('input');

            rowButton(panel, 'Remove Claim__c from the new recipe').dispatch('click');
            // THE HOST ANSWERS THAT Claim__c LEAVES NO CHILD WITHOUT A KEPT PARENT, SO IT IS REMOVED WITH NO QUESTION (#840)
            const childrenAsk = panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'planCustomTreecipeObjectRemoval').at(-1);
            panel.postToPanel({ command: 'customTreecipeChildren', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, objectApiName: 'Claim__c', offerSequence: childrenAsk.offerSequence, candidates: [] });
            expect(nameRequests(panel).at(-1).removedObjectApiNames).toEqual([...CLAIM_BRANCH_REMOVAL, 'Claim__c']);
            answer(panel, [...CLAIM_BRANCH_REMOVAL, 'Claim__c']);

            toolbarControl(panel, 'customTreecipeRestoreAll').dispatch('click');
            expect(nameRequests(panel).at(-1)).toMatchObject({ removedObjectApiNames: [], removedFields: [] });
            answer(panel, []);
            expect(objectRows(panel).every(row => !row.isRemoved)).toBeTrue();

        });

        test('Deselect all objects and Deselect all fields work on the pre-filled removal', () => {

            const { panel } = openFromClaimBranch();
            answerClaimBranch(panel);

            expect(toolbarControl(panel, 'customTreecipeDeselectFields').disabled).toBeFalse();
            toolbarControl(panel, 'customTreecipeDeselectFields').dispatch('click');
            toolbarControl(panel, 'customTreecipeRemoveFields').dispatch('click');
            expect(nameRequests(panel).at(-1).removedObjectApiNames).toEqual(CLAIM_BRANCH_REMOVAL);
            expect(nameRequests(panel).at(-1).removedFields.length).toBeGreaterThan(0);
            answer(panel, CLAIM_BRANCH_REMOVAL);

            toolbarControl(panel, 'customTreecipeDeselectObjects').dispatch('click');
            expect(nameRequests(panel).at(-1).removedObjectApiNames).toEqual(expect.arrayContaining([...CLAIM_BRANCH_REMOVAL, 'Claim__c']));

        });

        test('↺ on one field of an object the branch left out restores the object and what links it to the tree (#715)', () => {

            const { panel } = openFromClaimBranch();
            answerClaimBranch(panel);
            const lineItemRow = panel.findAll(dialog(panel), 'customTreecipeObject')
                .find((rowElement: any) => panel.findAll(rowElement, 'customTreecipeObjectName')[0].textContent === 'OpportunityLineItem');

            panel.findAll(lineItemRow, 'customTreecipeChevron')[0].dispatch('click');
            panel.findAll(dialog(panel), 'customTreecipeRestore')
                .find((buttonElement: any) => /^Restore OpportunityLineItem\.\w+, and what links it to the tree$/.test(buttonElement.attributes['aria-label'])).dispatch('click');

            // THE PATH UP TO THE ROOT COMES BACK WITH IT: Opportunity, WHICH THE BRANCH ALSO LEFT OUT
            expect(nameRequests(panel).at(-1).removedObjectApiNames).toEqual(['Case']);

        });

        test('while a mark awaits the host\'s answer the button opens nothing: the host\'s branches are already renumbered', () => {

            const { panel, tabPanel, postChoices, markButton } = openBranchesTab();
            postChoices();

            markButton(RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL + ': Opportunity').dispatch('click');
            customizeButtons(panel, tabPanel)[1].dispatch('click');
            expect(fromBranchRequests(panel)).toEqual([]);

            postChoices(['Opportunity']);
            customizeButtons(panel, tabPanel)[1].dispatch('click');
            expect(fromBranchRequests(panel)).toEqual([expect.objectContaining({ branchIndex: 1 })]);

        });

        test('with a count, a kept object that holds no records says so and stays kept; a removed one says nothing', () => {

            const { panel } = openFromClaimBranch();

            answerClaimBranch(panel, { noRecordObjectApiNames: ['Claim__c', 'Case'], noRecordOrgLabel: 'qa · qa@acme.example' });

            expect(objectRows(panel).map(row => [row.name, row.isRemoved, row.noRecords])).toEqual([
                ['Account', false, []],
                ['Opportunity', true, []],
                ['OpportunityLineItem', true, []],
                ['Claim__c', false, [RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX + 'qa · qa@acme.example']],
                ['Case', true, []]
            ]);

            // RESTORED, IT IS KEPT AND STILL EMPTY IN THAT ORG: THE HOST NAMES EVERY EMPTY OBJECT, KEPT OR NOT
            rowButton(panel, 'Restore Case').dispatch('click');
            answer(panel, ['Opportunity', 'OpportunityLineItem']);
            expect(objectRows(panel).find(row => row.name === 'Case')?.noRecords).toEqual([RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX + 'qa · qa@acme.example']);

        });

        test('without a count no mark is drawn, and names the modal does not list or that are not text are not read', () => {

            const { panel } = openFromClaimBranch();

            answer(panel, ['Case'], { branchStart: { removedObjectApiNames: ['Case', 'Contact', 7, '<img src=x>'], noRecordObjectApiNames: ['Claim__c'], noRecordOrgLabel: 7 } });
            showRemoved(panel);

            expect(objectRows(panel).map(row => [row.name, row.isRemoved, row.noRecords.length])).toEqual([
                ['Account', false, 0], ['Opportunity', false, 0], ['OpportunityLineItem', false, 0], ['Claim__c', false, 0], ['Case', true, 0]
            ]);

        });

        test('an answer for another model or an older request leaves the modal reading', () => {

            const second = openFromClaimBranch();
            second.panel.postToPanel({
                command: 'customTreecipePreview', renderSequence: RENDER_SEQUENCE + 1, treeKey: SHARED_TREE_KEY, previewSequence: 1, outOfRunExclusions: [], keptObjectCount: 2, objectCount: 5,
                objectSelection: excluded(CLAIM_BRANCH_REMOVAL), branchStart: { removedObjectApiNames: CLAIM_BRANCH_REMOVAL, noRecordObjectApiNames: [] }
            });
            second.panel.postToPanel({
                command: 'customTreecipePreview', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, previewSequence: 0, outOfRunExclusions: [], keptObjectCount: 2, objectCount: 5,
                objectSelection: excluded(CLAIM_BRANCH_REMOVAL), branchStart: { removedObjectApiNames: CLAIM_BRANCH_REMOVAL, noRecordObjectApiNames: [] }
            });

            expect(objectRows(second.panel)).toEqual([]);
            expect(second.panel.findAll(dialog(second.panel), 'customTreecipeReadingBranch')).toHaveLength(1);

        });

        test('closing the modal puts focus back on the branch\'s button, and the card\'s own button still opens it with nothing removed', () => {

            const { panel, tabPanel } = openFromClaimBranch();
            answerClaimBranch(panel);

            panel.findAll(dialog(panel), 'customTreecipeCancel')[0].dispatch('click');
            expect(panel.activeElement()).toBe(customizeButtons(panel, tabPanel)[1]);

            panel.findAll(panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeTitle')[0].textContent === SHARED_TREE_KEY), 'treeCustomize')[0].dispatch('click');

            expect(nameRequests(panel)).toEqual([expect.objectContaining({ removedObjectApiNames: [], removedFields: [], outOfRunObjectApiNames: [] })]);
            expect(fromBranchRequests(panel)).toHaveLength(1);
            expect(objectRows(panel).map(row => row.isRemoved)).toEqual([false, false, false, false, false]);

        });

    });

});
