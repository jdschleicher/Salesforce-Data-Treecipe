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
    RECIPE_COCKPIT_UPDATER_QUICK_START_LOADING_LABEL,
    RECIPE_COCKPIT_UPDATER_QUICK_START_NO_RECORD_PICKED_REASON,
    RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON
} from '../RecipeCockpitAdapterConstants';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    Step 1's "Or start from one record" (#822), the panel half: the row under the WHERE, what it
    posts (a parent object, the text typed, then an INDEX and an object, never an Id), and what the
    host's answers draw. The host half is the quick start describe in
    RecipeCockpitAdapterNewRecords.test.ts.
*/

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const ACCOUNT_IDS = ['001000000000001AAA', '001000000000002AAA'];

const loadTreeRecipe = () => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, 'recipe-2026-09-20T10-00-00').recipeViewModel;
};

const posted = (panel: any, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);

const openStepOne = () => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(), renderSequence: 1 });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    const accountCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeObjectName').some((nameElement: any) => nameElement.textContent.includes('OtherChildObject__c')));
    panel.openTab(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    const updaterPanel = panel.findAll(accountCard, 'treeUpdater')[0];
    const quickStart = panel.findAll(updaterPanel, 'updaterQuickStart')[0];
    const searchInput = panel.findAll(quickStart, 'updaterRecordSearchInput')[0];
    const searchButton = panel.findAll(quickStart, 'updaterQuickStartSearch')[0];
    const objectSelect = panel.findAll(quickStart, 'updaterQuickStartObject')[0];
    const loadButton = panel.findAll(quickStart, 'updaterQuickStartLoad')[0];
    const picks = () => panel.findAll(quickStart, 'updaterQuickStartPick');
    const search = (searchText: string) => { searchInput.value = searchText; searchInput.dispatch('input'); searchButton.dispatch('click'); };
    const answer = (overrides: Record<string, unknown> = {}) => panel.postToPanel({
        command: 'adapterQuickStartSearch', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, parentObjectApiName: 'Account',
        records: [{ recordId: ACCOUNT_IDS[0], name: 'Acme' }, { recordId: ACCOUNT_IDS[1], name: 'Acorn' }], ...overrides
    });
    return { panel, updaterPanel, quickStart, objectSelect, loadButton, searchButton, picks, search, answer };
};

describe('step 1\'s "Or start from one record" in the panel (#822)', () => {

    it('searches step 1\'s parent object for the text typed, and holds its buttons until the answer comes', () => {

        const { panel, search, searchButton, loadButton, quickStart } = openStepOne();

        expect(loadButton.disabled).toBe(true);
        expect(panel.findAll(quickStart, 'updaterQuickStartReason')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_QUICK_START_NO_RECORD_PICKED_REASON);
        search('Ac');

        expect(posted(panel, 'searchAdapterQuickStart')).toEqual([{ command: 'searchAdapterQuickStart', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, parentObjectApiName: 'Account', searchText: 'Ac' }]);
        expect(searchButton.disabled).toBe(true);

    });

    it('draws each record found with a radio, name and Id in a bordered row box, and a pick posts its index and the object, never the Id', () => {

        const { panel, search, answer, picks, objectSelect, loadButton } = openStepOne();
        search('Ac');
        answer();

        expect(picks()).toHaveLength(2);
        expect(picks()[1].attributes['aria-label']).toBe(`Acorn (${ACCOUNT_IDS[1]})`);
        picks()[1].dispatch('click');
        expect(loadButton.disabled).toBe(false);
        objectSelect.value = 'OtherChildObject__c';
        objectSelect.dispatch('change');
        loadButton.dispatch('click');

        expect(posted(panel, 'quickStartAdapterLoad')).toEqual([{ command: 'quickStartAdapterLoad', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, parentObjectApiName: 'Account', recordIndex: 1, objectApiName: 'OtherChildObject__c' }]);
        expect(JSON.stringify(posted(panel, 'quickStartAdapterLoad'))).not.toContain(ACCOUNT_IDS[1]);
        expect(loadButton.textContent).toBe(RECIPE_COCKPIT_UPDATER_QUICK_START_LOADING_LABEL);

    });

    it('names each card\'s radio group for its tree, so two cards on the same parent object never clear each other\'s pick', () => {

        const { search, answer, picks } = openStepOne();
        search('Ac');
        answer();

        expect(picks().map((pickElement: any) => pickElement.attributes.name)).toEqual(['updaterQuickStartPick-Account-thru-OtherChildObject__c-Account', 'updaterQuickStartPick-Account-thru-OtherChildObject__c-Account']);

    });

    it('keeps the WHERE typed in step 1 when the host refuses the quick start\'s load', () => {

        const { panel, updaterPanel, search, answer, picks, loadButton } = openStepOne();
        const whereInput = panel.findAll(updaterPanel, 'updaterParentWhereInput')[0];
        whereInput.value = "Name LIKE 'Ac%'";
        whereInput.dispatch('input');
        search('Ac');
        answer();
        picks()[0].dispatch('click');
        loadButton.dispatch('click');
        panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY });

        expect(whereInput.value).toBe("Name LIKE 'Ac%'");
        expect(panel.findAll(updaterPanel, 'updaterParentChip')[0].textContent).toContain("Name LIKE 'Ac%'");

    });

    it('lists only the objects under the parent to make records of, and lets a search go when the parent changes', () => {

        const { panel, updaterPanel, search, answer, picks, objectSelect } = openStepOne();
        const parentSelect = panel.findAll(updaterPanel, 'updaterParentSelect')[0];

        expect(objectSelect.children.map((optionElement: any) => optionElement.textContent)).not.toContain('Account');
        search('Ac');
        answer();
        expect(picks()).toHaveLength(2);

        parentSelect.value = String([...parentSelect.children].findIndex((optionElement: any) => optionElement.textContent === 'Contact'));
        parentSelect.dispatch('change');

        expect(picks()).toHaveLength(0);
        expect(objectSelect.children.map((optionElement: any) => optionElement.textContent)).not.toContain('Contact');

    });

    it('shows why a search found nothing, and drops an answer for another parent or render', () => {

        const { panel, search, answer, picks, quickStart } = openStepOne();
        search('Ac');
        answer({ parentObjectApiName: 'Contact' });
        answer({ renderSequence: 9 });
        expect(picks()).toHaveLength(0);

        answer({ records: [], failureText: 'Select a sandbox or scratch org in Target Org Manager, then search again.' });

        const failureElement = panel.findAll(quickStart, 'updaterRecordSearchFailure')[0];
        expect(failureElement.textContent).toBe('Select a sandbox or scratch org in Target Org Manager, then search again.');
        expect(panel.isHidden(failureElement)).toBe(false);

    });

    it('goes to step 2 for the parent on Load and generate, and on the host\'s ready opens the object\'s Generate new records with the host\'s WHERE in the chip', () => {

        const { panel, updaterPanel, search, answer, picks, loadButton } = openStepOne();
        search('Ac');
        answer();
        picks()[0].dispatch('click');
        loadButton.dispatch('click');

        expect(panel.isHidden(panel.findAll(updaterPanel, 'updaterStructureStep')[0])).toBe(false);

        panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY });
        panel.postToPanel({
            command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
            objects: [
                { objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [[ACCOUNT_IDS[0]]], columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [] },
                { objectApiName: 'Contact', totalSize: 0, recordCount: 0, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [], columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [],
                    newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 1, isParentRead: true }] },
                { objectApiName: 'OtherChildObject__c', totalSize: 0, recordCount: 0, isTruncated: false, hiddenColumnCount: 0, columns: [], rows: [], pageCount: 0, skippedReason: RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON }
            ]
        });
        panel.postToPanel({ command: 'adapterQuickStartReady', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, parentObjectApiName: 'Account', objectApiName: 'Contact', parentWhereClause: `Id = '${ACCOUNT_IDS[0]}'` });

        expect(panel.findAll(updaterPanel, 'updaterParentChip')[0].textContent).toContain(`Id = '${ACCOUNT_IDS[0]}'`);
        const contactObject = panel.findAll(updaterPanel, 'updaterObject').find((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent === 'Contact');
        expect(panel.isHidden(panel.findAll(contactObject, 'updaterObjectView-new')[0])).toBe(false);
        expect(panel.findAll(contactObject.children[0], 'updaterObjectNewRecords')[0].attributes['aria-pressed']).toBe('true');
        const otherChildObject = panel.findAll(updaterPanel, 'updaterObject').find((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent === 'OtherChildObject__c');
        panel.findAll(otherChildObject.children[0], 'updaterObjectToggle')[0].dispatch('click');
        expect(panel.findAll(otherChildObject, 'updaterRecordsSkipped').map((skippedElement: any) => skippedElement.textContent)).toEqual([RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON]);

    });

});
