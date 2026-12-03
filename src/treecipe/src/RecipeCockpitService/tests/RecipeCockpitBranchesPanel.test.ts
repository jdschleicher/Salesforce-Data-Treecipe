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
    RECIPE_COCKPIT_BRANCHES_ALREADY_APART_NOTE,
    RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL,
    RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL,
    RECIPE_COCKPIT_BRANCHES_NONE_SHARED_NOTE,
    RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE,
    RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE,
    RECIPE_COCKPIT_BRANCHES_READING_NOTE,
    RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS,
    RECIPE_COCKPIT_BRANCHES_TAB_LABEL
} from '../RecipeCockpitBranchesConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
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

});
