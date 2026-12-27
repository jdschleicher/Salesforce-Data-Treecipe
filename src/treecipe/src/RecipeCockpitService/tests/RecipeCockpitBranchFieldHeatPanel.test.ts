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
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_TITLE,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_PREFIX,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NEEDS_RECORDS_TITLE,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_NOTE,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_PART_NOTE,
    RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL,
    RECIPE_COCKPIT_BRANCHES_TAB_LABEL
} from '../RecipeCockpitBranchesConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    A branch's field counts on the Branches tab (#769), the panel half: the header's button, the
    disclosure under each object's row and the field rows it opens, and the Customize modal opened
    with the empty fields removed. The host half is RecipeCockpitBranchFieldHeatRun.test.ts.
*/

const BRANCHES_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
const SHARED_TREE_KEY = 'Account-thru-Case';
const RENDER_SEQUENCE = 1;
const ORG_LABEL = 'qa · qa@acme.example';

const loadRecipe = () => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, BRANCHES_WORKSPACE_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
};

const COUNTED = (objectApiName: string, recordCount: number) => ({ objectApiName, status: 'counted', recordCount, isUnderPartialSet: false });
const HEAT_COUNTS = [COUNTED('Account', 200), COUNTED('Opportunity', 120), COUNTED('OpportunityLineItem', 42), COUNTED('Claim__c', 0), COUNTED('Case', 7)];

const FIELD_COUNTS = [
    { objectApiName: 'Opportunity', status: 'counted', recordCount: 120, isUnderPartialSet: false, fieldCounts: [
        { fieldApiName: 'Name', status: 'counted', filledCount: 96 },
        { fieldApiName: 'AccountId', status: 'counted', filledCount: 0 }
    ] },
    { objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 42, isUnderPartialSet: true, fieldCounts: [
        { fieldApiName: 'Quantity', status: 'notReadable', reason: "No such column 'Quantity'" },
        { fieldApiName: 'OpportunityId', status: 'notCounted', reason: 'SOQL cannot count a Long Text Area field.' }
    ] }
];

const openBranchesTab = () => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: RENDER_SEQUENCE });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    const sharedCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeTitle')[0].textContent === SHARED_TREE_KEY);
    panel.openTab(sharedCard, RECIPE_COCKPIT_BRANCHES_TAB_LABEL);
    const tabPanel = () => panel.tabPanelOf(sharedCard, 'treeBranches');
    panel.postToPanel({ command: 'treeBranchChoices', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [] });
    const postHeat = () => panel.postToPanel({
        command: 'treeBranchHeat', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, orgLabel: ORG_LABEL,
        rootObjectApiName: 'Account', whereClause: '', isRootSampled: true, objectCounts: HEAT_COUNTS
    });
    const postFieldHeat = (objectCounts: unknown = FIELD_COUNTS, overrides: Record<string, unknown> = {}) => panel.postToPanel({
        command: 'treeBranchFieldHeat', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, orgLabel: ORG_LABEL, objectCounts: objectCounts, ...overrides
    });
    const fieldHeatButtons = () => panel.findAll(tabPanel(), 'treeBranchFieldHeatCount');
    const toggles = () => panel.findAll(tabPanel(), 'treeBranchFieldsToggle');
    const toggleOf = (objectApiName: string) => toggles().find((buttonElement: any) => String(buttonElement.attributes['aria-label']).endsWith(' · ' + objectApiName));
    const fieldRows = () => panel.findAll(tabPanel(), 'treeBranchFieldList').flatMap((listElement: any) => panel.findAll(listElement, 'treeField').map((rowElement: any) => ({
        name: panel.findAll(rowElement, 'treeFieldName')[0].textContent,
        count: panel.findAll(rowElement, 'treeBranchFieldCount')[0].textContent,
        markers: panel.findAll(rowElement, 'treeFieldTrailing')[0].children.length
    })));
    const posted = (command: string) => panel.postedHostMessages.filter(hostMessage => hostMessage.command === command);
    return { panel, tabPanel, postHeat, postFieldHeat, fieldHeatButtons, toggles, toggleOf, fieldRows, posted };
};

describe('A branch\'s field counts, panel half (#769)', () => {

    test('each branch header has "Count field values", off with the reason until records are counted', () => {

        const { postHeat, fieldHeatButtons } = openBranchesTab();

        expect(fieldHeatButtons().map((buttonElement: any) => [buttonElement.textContent, buttonElement.attributes['aria-label'], buttonElement.disabled, buttonElement.attributes.title])).toEqual(
            ['Opportunity', 'Claim__c', 'Case'].map(branchName => [RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL, `${RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL}: ${branchName}`, true, RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NEEDS_RECORDS_TITLE]));

        postHeat();

        expect(fieldHeatButtons().map((buttonElement: any) => [buttonElement.disabled, buttonElement.attributes.title])).toEqual(Array(3).fill([false, RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_TITLE]));

    });

    test('a click posts the tree key and the branch\'s index, and nothing else', () => {

        const { postHeat, fieldHeatButtons, posted } = openBranchesTab();

        postHeat();
        fieldHeatButtons()[0].dispatch('click');

        expect(posted('countBranchFieldValues')).toEqual([{ command: 'countBranchFieldValues', treeKey: SHARED_TREE_KEY, branchIndex: 0 }]);

    });

    test('while a field count runs, every count button is off and this tree\'s say so; a record count turns them off too', () => {

        const { panel, tabPanel, postHeat, fieldHeatButtons } = openBranchesTab();
        postHeat();

        panel.postToPanel({ command: 'treeBranchFieldHeatState', isRunning: true, treeKey: SHARED_TREE_KEY });
        expect(fieldHeatButtons().map((buttonElement: any) => [buttonElement.textContent, buttonElement.disabled])).toEqual(Array(3).fill(['Counting fields…', true]));
        expect(panel.findAll(tabPanel(), 'treeBranchHeatCount')[0].disabled).toBeTrue();

        panel.postToPanel({ command: 'treeBranchFieldHeatState', isRunning: false, treeKey: SHARED_TREE_KEY });
        expect(fieldHeatButtons().every((buttonElement: any) => !buttonElement.disabled)).toBeTrue();

        panel.postToPanel({ command: 'treeBranchHeatState', isRunning: true, treeKey: SHARED_TREE_KEY });
        expect(fieldHeatButtons().every((buttonElement: any) => buttonElement.disabled)).toBeTrue();

    });

    test('the counts put a closed disclosure under each counted object, saying how many fields are empty', () => {

        const { postHeat, postFieldHeat, toggles, fieldRows } = openBranchesTab();
        postHeat();

        postFieldHeat();

        expect(toggles().map((buttonElement: any) => [buttonElement.textContent, buttonElement.attributes['aria-expanded']])).toEqual([
            ['▸ Fields: 1 of 2 empty', 'false'],
            ['▸ Fields: 0 of 2 empty', 'false']
        ]);
        expect(fieldRows()).toEqual([]);

    });

    test('opened, the field rows are the shared row header with the count and its share after the markers; focus stays on the disclosure', () => {

        const { panel, tabPanel, postHeat, postFieldHeat, toggleOf, fieldRows } = openBranchesTab();
        postHeat();
        postFieldHeat();

        toggleOf('Opportunity').dispatch('click');

        expect(toggleOf('Opportunity').attributes['aria-expanded']).toBe('true');
        expect(panel.activeElement()).toBe(toggleOf('Opportunity'));
        expect(fieldRows()).toEqual([
            { name: 'Name', count: '96 of 120 · 80%', markers: expect.any(Number) },
            { name: 'AccountId', count: '0 of 120 · 0%', markers: expect.any(Number) }
        ]);
        expect(panel.findAll(tabPanel(), 'treeBranchFieldEmpty').map((countElement: any) => countElement.textContent)).toEqual(['0 of 120 · 0%']);

        toggleOf('OpportunityLineItem').dispatch('click');

        expect(panel.findAll(tabPanel(), 'treeBranchesNote').map((noteElement: any) => noteElement.textContent)).toContain(RECIPE_COCKPIT_BRANCH_FIELD_HEAT_PART_NOTE);
        expect(fieldRows().slice(2).map(row => row.count)).toEqual(['not readable: probably hidden from you by field-level security', 'not counted: SOQL cannot count a Long Text Area field.']);

    });

    test('a field hidden by field-level security says so, with the org\'s text in the title; any other refusal shows the org\'s text (#798)', () => {

        const { panel, tabPanel, postHeat, postFieldHeat, toggleOf, fieldRows } = openBranchesTab();
        const hiddenReason = "No such column 'Quantity' on entity 'OpportunityLineItem'. If you are attempting to use a custom field, be sure to append the '__c' after the custom field name.";
        postHeat();
        postFieldHeat([{ objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 42, isUnderPartialSet: false, fieldCounts: [
            { fieldApiName: 'Quantity', status: 'notReadable', reason: hiddenReason },
            { fieldApiName: 'OpportunityId', status: 'notReadable', reason: "MALFORMED_QUERY: unexpected token: 'WHERE'" }
        ] }]);

        toggleOf('OpportunityLineItem').dispatch('click');

        expect(fieldRows().map(row => row.count)).toEqual([
            'not readable: probably hidden from you by field-level security',
            "not readable: MALFORMED_QUERY: unexpected token: 'WHERE'"
        ]);
        expect(panel.findAll(tabPanel(), 'treeBranchFieldCount')[0].attributes.title).toBe(hiddenReason);

    });

    test('an object with no records says so and lists no field; a failed object shows its reason', () => {

        const { panel, tabPanel, postHeat, postFieldHeat, toggleOf, fieldRows } = openBranchesTab();
        postHeat();

        postFieldHeat([
            { objectApiName: 'Claim__c', status: 'counted', recordCount: 0, isUnderPartialSet: false, fieldCounts: [] },
            { objectApiName: 'Case', status: 'failed', failureReason: 'Account, above it, was not counted.' }
        ]);
        toggleOf('Claim__c').dispatch('click');

        expect(toggleOf('Claim__c').textContent).toBe('▾ Fields: no records');
        expect(panel.findAll(tabPanel(), 'treeBranchesNote').map((noteElement: any) => noteElement.textContent)).toContain(RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_NOTE);
        expect(fieldRows()).toEqual([]);
        expect(panel.findAll(panel.findAll(tabPanel(), 'treeBranchFields')[1], 'treeBranchHeatFailed').map((reasonElement: any) => reasonElement.textContent)).toEqual(['Fields not counted: Account, above it, was not counted.']);

    });

    test('reads the counts as untrusted, draws every name as text, and draws nothing for another model, tree or org', () => {

        const { postHeat, postFieldHeat, toggles, toggleOf, fieldRows } = openBranchesTab();

        postFieldHeat();
        expect(toggles()).toEqual([]);

        postHeat();
        postFieldHeat(FIELD_COUNTS, { renderSequence: 99 });
        postFieldHeat(FIELD_COUNTS, { treeKey: 'Lead-ONLY' });
        postFieldHeat(FIELD_COUNTS, { orgLabel: 'prod' });
        expect(toggles()).toEqual([]);

        postFieldHeat([
            { objectApiName: 'Opportunity', status: 'counted', recordCount: -1, fieldCounts: [] },
            { objectApiName: 'Case', status: 'counted', recordCount: 7, fieldCounts: [{ fieldApiName: 'Subject', status: 'counted', filledCount: '7' }, { fieldApiName: '<img src=x>', status: 'counted', filledCount: 1 }] },
            'Claim__c', null
        ]);
        expect(toggles().map((buttonElement: any) => buttonElement.textContent)).toEqual(['▸ Fields: 0 of 2 empty']);
        toggleOf('Case').dispatch('click');
        // THE CARD'S FIELDS ARE DRAWN; A COUNT THAT IS NOT A WHOLE NUMBER IS NO COUNT
        expect(fieldRows().map(row => [row.name, row.count])).toEqual([['Subject', ''], ['AccountId', '']]);

    });

    test('a new record count lets the field counts go', () => {

        const { postHeat, postFieldHeat, toggles } = openBranchesTab();
        postHeat();
        postFieldHeat();

        postHeat();

        expect(toggles()).toEqual([]);

    });

    test('Customize from this branch with field counts starts with the empty fields removed, says why, and ↺ restores one', () => {

        const { panel, tabPanel, postHeat } = openBranchesTab();
        postHeat();
        const dialog = panel.cockpitDialogHostElement;
        panel.findAll(tabPanel(), 'treeBranchCustomize').find((buttonElement: any) => buttonElement.attributes['aria-label'] === `${RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL}: Opportunity`).dispatch('click');
        const lastRequest = () => [...panel.postedHostMessages].reverse().find((hostMessage: any) => /^previewCustomTreecipe/.test(String(hostMessage.command)));
        const removal = ['Claim__c', 'Case'];

        panel.postToPanel({
            command: 'customTreecipePreview', renderSequence: RENDER_SEQUENCE, treeKey: SHARED_TREE_KEY, previewSequence: lastRequest().previewSequence,
            outOfRunExclusions: [], keptObjectCount: 3, objectCount: 5, folderName: `custom-${SHARED_TREE_KEY}`,
            objectSelection: { exclusions: removal.map(objectApiName => ({ objectApiName, kind: 'excluded' })), disabledLookups: [] },
            branchStart: {
                removedObjectApiNames: removal, noRecordObjectApiNames: [], emptyFieldOrgLabel: ORG_LABEL,
                // ONLY A FIELD THE MODAL LISTS ON A KEPT OBJECT IS READ
                removedFields: [{ objectApiName: 'Opportunity', fieldApiName: 'Name' }, { objectApiName: 'Case', fieldApiName: 'Subject' }, { objectApiName: 'Opportunity', fieldApiName: 'Nope__c' }, 'Name']
            }
        });

        expect(panel.findAll(dialog, 'customTreecipeStatus')[0].textContent).toStartWith(RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_PREFIX + ORG_LABEL);

        // A START FROM A BRANCH OPENS WITH "Hide removed" TICKED (#840): UNTICKED, THE REMOVED ROWS ARE LISTED
        panel.findAll(dialog, 'customTreecipeHideRemovedCheck')[0].dispatch('click');

        // THE FIRST CHANGE POSTS THE STARTING FIELD REMOVAL AS THE READER'S OWN
        panel.findAll(dialog, 'customTreecipeRestore').find((buttonElement: any) => buttonElement.attributes['aria-label'] === 'Restore Case').dispatch('click');
        expect(lastRequest()).toEqual(expect.objectContaining({ command: 'previewCustomTreecipe', removedObjectApiNames: ['Claim__c'], removedFields: [{ objectApiName: 'Opportunity', fieldApiName: 'Name' }] }));
        expect(panel.findAll(dialog, 'customTreecipeStatus')[0].textContent).not.toContain(RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_PREFIX);

    });

});
