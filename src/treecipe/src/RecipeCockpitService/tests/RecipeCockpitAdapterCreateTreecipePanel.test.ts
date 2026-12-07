import * as path from 'path';

jest.mock('vscode', () => ({}), { virtual: true });

import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import {
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_LABEL,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_LOAD_REASON,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_READING_NOTE,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_TITLE
} from '../RecipeCockpitAdapterConstants';

/*
    "Create Treecipe from loaded records" (#803), panel half, on the real panel script: the button
    under the Adapter's load, why it is off, and the Customize modal it opens, which posts the card
    alone and takes the host's start as its own.
*/

const HISTORY_FIXTURE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const RENDER_SEQUENCE = 3;

type Panel = ReturnType<typeof runPanelScript>;

const loadRecipe = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(HISTORY_FIXTURE_ROOT, 'treecipe', 'GeneratedRecipes')),
    HISTORY_FIXTURE_ROOT,
    'recipe-2026-09-20T10-00-00'
).recipeViewModel;

const openAdapter = () => {
    const panel = runPanelScript({});
    panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: RENDER_SEQUENCE });
    panel.postToPanel({ command: 'rendered' });
    const accountCard = panel.treeCards()[0];
    panel.chooseTreeCard(accountCard);
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    return { panel, accountCard };
};

const postLoad = (panel: Panel, accountRecordCount: number) => panel.postToPanel({
    command: 'updaterRecords', renderSequence: RENDER_SEQUENCE, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa · qa@acme.example',
    objects: [
        { objectApiName: 'Account', totalSize: accountRecordCount, recordCount: accountRecordCount, isTruncated: false, columns: [], rows: [], hiddenColumnCount: 0, pageCount: 0 },
        { objectApiName: 'Contact', totalSize: 0, recordCount: 0, isTruncated: false, columns: [], rows: [], hiddenColumnCount: 0, pageCount: 0 }
    ]
});

const createButtonOf = (panel: Panel, accountCard: any) => panel.findAll(accountCard, 'adapterCreateTreecipe')[0];
const reasonOf = (panel: Panel, accountCard: any) => panel.findAll(accountCard, 'adapterCreateTreecipeReason')[0].textContent;
const postedNamed = (panel: Panel, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);
const dialogText = (panel: Panel, className: string) => panel.findAll(panel.cockpitDialogHostElement, className).map((element: any) => element.textContent);

const openFromLoad = () => {
    const { panel, accountCard } = openAdapter();
    postLoad(panel, 2);
    createButtonOf(panel, accountCard).dispatch('click');
    return { panel, accountCard };
};

const answerStart = (panel: Panel, branchStart: Record<string, unknown>, answer: Record<string, unknown> = {}) => panel.postToPanel({
    command: 'customTreecipePreview', renderSequence: RENDER_SEQUENCE, treeKey: ACCOUNT_TREE_KEY,
    previewSequence: postedNamed(panel, 'previewCustomTreecipeFromLoadedRecords')[0].previewSequence,
    outOfRunExclusions: [], keptObjectCount: 2, objectCount: 3, folderName: `custom-${ACCOUNT_TREE_KEY}`,
    objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }], disabledLookups: [] },
    branchStart: branchStart, ...answer
});

describe('"Create Treecipe from loaded records" (#803), panel half', () => {

    beforeEach(() => {
        RecipeCockpitService.selectedCustomTreeFolderNameByRunFolderName.clear();
    });

    describe('the button', () => {

        it('is off until a load is held, saying to load records first', () => {

            const { panel, accountCard } = openAdapter();

            const buttonElement = createButtonOf(panel, accountCard);
            expect(buttonElement.textContent).toBe(RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_LABEL);
            expect(buttonElement.disabled).toBeTrue();
            expect(reasonOf(panel, accountCard)).toBe(RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_LOAD_REASON);
            expect(buttonElement.attributes['aria-describedby']).toBe(panel.findAll(accountCard, 'adapterCreateTreecipeReason')[0].attributes.id);

        });

        it('is off after a load of no parent records, naming the parent and what to do', () => {

            const { panel, accountCard } = openAdapter();

            postLoad(panel, 0);

            expect(createButtonOf(panel, accountCard).disabled).toBeTrue();
            expect(reasonOf(panel, accountCard)).toBe('The last load read no Account records: change the WHERE in step 1 and load again.');

        });

        it('is on after a load with parent records, and its click opens the modal reading the load, posting the card alone', () => {

            const { panel, accountCard } = openAdapter();
            postLoad(panel, 2);

            const buttonElement = createButtonOf(panel, accountCard);
            expect(buttonElement.disabled).toBeFalse();
            expect(reasonOf(panel, accountCard)).toBe('');
            expect(buttonElement.attributes.title).toBe(RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_TITLE);

            buttonElement.dispatch('click');

            expect(postedNamed(panel, 'previewCustomTreecipeFromLoadedRecords')).toEqual([
                { command: 'previewCustomTreecipeFromLoadedRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: RENDER_SEQUENCE, previewSequence: 1 }
            ]);
            expect(postedNamed(panel, 'previewCustomTreecipe')).toEqual([]);
            expect(dialogText(panel, 'customTreecipeReadingBranch')).toEqual([RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_READING_NOTE]);

        });

    });

    describe('the modal', () => {

        it('takes the host\'s start as its own and says where it came from', () => {

            const { panel } = openFromLoad();

            answerStart(panel, {
                removedObjectApiNames: ['Contact'], noRecordObjectApiNames: ['Contact'], noRecordOrgLabel: 'qa · qa@acme.example',
                removedFields: [{ objectApiName: 'Account', fieldApiName: 'Name' }], emptyFieldOrgLabel: 'qa · qa@acme.example', startSource: 'loadedRecords'
            });

            expect(dialogText(panel, 'customTreecipeReadingBranch')).toEqual([]);
            expect(dialogText(panel, 'customTreecipeSource')[0]).toContain('Started from the records the Treecipe Adapter loaded');
            expect(dialogText(panel, 'customTreecipeSource')[0]).not.toContain('sample');
            expect(dialogText(panel, 'customTreecipeStatus')[0]).toContain('Fields no record loaded from qa · qa@acme.example fills start removed');

            // THE START IS THE READER'S OWN REMOVAL NOW: Restore all BRINGS EVERY OBJECT AND FIELD BACK, AND ASKS FOR A PREVIEW BY NAME
            panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeRestoreAll')[0].dispatch('click');
            expect(postedNamed(panel, 'previewCustomTreecipe').at(-1)).toMatchObject({ removedObjectApiNames: [], removedFields: [] });

        });

        it('says it was made from a sample when the load stopped at its cap', () => {

            const { panel } = openFromLoad();

            answerStart(panel, { removedObjectApiNames: ['Contact'], noRecordObjectApiNames: [], sampledRecordCount: 2000, startSource: 'loadedRecords' });

            expect(dialogText(panel, 'customTreecipeSource')[0]).toContain('Started from a sample of 2000 loaded records: the load stopped at its cap.');

        });

        it('closes, with no rows drawn, when the host says the load is no longer held', () => {

            const { panel, accountCard } = openFromLoad();

            answerStart(panel, {}, { isStartRefused: true, branchStart: undefined });

            expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeDialog')).toEqual([]);
            expect(createButtonOf(panel, accountCard)).toBeDefined();

        });

        it('posts fromLoadedRecords with the save, so the host writes the load\'s counts', () => {

            const { panel } = openFromLoad();
            answerStart(panel, { removedObjectApiNames: ['Contact'], noRecordObjectApiNames: [], startSource: 'loadedRecords' });

            panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeSave')[0].dispatch('click');
            const lastPreview = [...panel.postedHostMessages].reverse().find((hostMessage: any) => hostMessage.command === 'previewCustomTreecipe' || hostMessage.command === 'previewCustomTreecipeFromLoadedRecords');
            panel.postToPanel({
                command: 'customTreecipePreview', renderSequence: RENDER_SEQUENCE, treeKey: ACCOUNT_TREE_KEY, previewSequence: lastPreview.previewSequence,
                outOfRunExclusions: [], keptObjectCount: 2, objectCount: 3, folderName: `custom-${ACCOUNT_TREE_KEY}`,
                objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }], disabledLookups: [] }
            });
            panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeConfirmSave')[0].dispatch('click');

            expect(postedNamed(panel, 'saveCustomTreecipe')).toEqual([expect.objectContaining({ treeKey: ACCOUNT_TREE_KEY, removedObjectApiNames: ['Contact'], fromLoadedRecords: true })]);

        });

        it('opened from the card\'s own button posts no fromLoadedRecords', () => {

            const { panel, accountCard } = openAdapter();
            panel.findAll(accountCard, 'treeCustomize')[0].dispatch('click');
            const firstPreview = postedNamed(panel, 'previewCustomTreecipe')[0];
            expect(firstPreview).toBeDefined();
            expect(firstPreview.fromLoadedRecords).toBeUndefined();

        });

    });

});
