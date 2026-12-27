import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    window: { showWarningMessage: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import type { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import {
    RECIPE_COCKPIT_UNLINK_CHILDREN_LIST_LABEL_PREFIX,
    RECIPE_COCKPIT_UNLINK_CHILDREN_NOTE
} from '../RecipeCockpitFieldRowsConstants';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #824: the pop-up a chain-link unlink opens, driven through the real panel script. It draws the
    host's candidates through RecipeCockpitUnlinkChildren, answers with names only, and posts
    nothing on Cancel or Escape.
*/

const HISTORY_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const HISTORY_GENERATED_RECIPES_PATH = path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes');
const CURRENT_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const RENDER_SEQUENCE = 3;

// Account > Contact > OtherChildObject__c; CONTACT'S AccountId IS REQUIRED HERE, TO DRAW THE WARNING
const CANDIDATES = [
    { objectApiName: 'Contact', unlinkingParentObjectApiNames: ['Account'], requiredLookups: [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account' }] },
    { objectApiName: 'OtherChildObject__c', unlinkingParentObjectApiNames: ['Contact'], requiredLookups: [] }
];

const loadRecipe = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(HISTORY_GENERATED_RECIPES_PATH),
    HISTORY_WORKSPACE_ROOT,
    CURRENT_RUN_FOLDER_NAME
).recipeViewModel;

const drawRecipe = () => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: RENDER_SEQUENCE });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    return panel;
};

type Panel = ReturnType<typeof runPanelScript>;

const objectNamed = (panel: Panel, objectApiName: string) => panel.objectElements().find(objectElement => panel.objectNameOf(objectElement) === objectApiName);
const includeOf = (panel: Panel, objectApiName: string) => panel.findAll(objectNamed(panel, objectApiName).children[0], 'treeObjectInclude')[0];
const dialogsOf = (panel: Panel) => panel.findAll(panel.cockpitDialogHostElement, 'unlinkChildrenDialog');
const rowsOf = (panel: Panel) => panel.findAll(dialogsOf(panel)[0], 'unlinkChild');
const rowNamesOf = (panel: Panel) => panel.findAll(dialogsOf(panel)[0], 'unlinkChildLabel').map((labelElement: any) => labelElement.textContent);
const checkOf = (panel: Panel, objectApiName: string) => panel.findAll(dialogsOf(panel)[0], 'unlinkChildCheck').find((checkElement: any) => checkElement.attributes['aria-label'] === objectApiName);
const pressNamed = (panel: Panel, className: string) => panel.findAll(dialogsOf(panel)[0], className)[0].dispatch('click');
const unlinksPosted = (panel: Panel) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'setObjectIncluded');

const openPopUp = (panel: Panel, overrides: Record<string, unknown> = {}) => panel.postToPanel({
    command: 'unlinkChildren', renderSequence: RENDER_SEQUENCE, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', candidates: CANDIDATES, ...overrides
});

describe('Recipe Cockpit unlink pop-up, the panel script (#824)', () => {

    test('opens on the children the host offers, unticked, with a kept child\'s required lookup said beside it', () => {

        const panel = drawRecipe();
        openPopUp(panel);

        const [dialogElement] = dialogsOf(panel);
        expect(dialogElement.attributes).toMatchObject({ role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'unlinkChildrenTitle' });
        expect(panel.findAll(dialogElement, 'confirmTitle')[0].textContent).toBe('Unlink Account');
        expect(panel.findAll(dialogElement, 'unlinkChildrenNote')[0].textContent).toBe(RECIPE_COCKPIT_UNLINK_CHILDREN_NOTE);
        expect(panel.findAll(dialogElement, 'unlinkChildrenList')[0].attributes).toMatchObject({ role: 'group', 'aria-label': RECIPE_COCKPIT_UNLINK_CHILDREN_LIST_LABEL_PREFIX + 'Account' });
        expect(rowNamesOf(panel)).toEqual(['Contact']);
        expect(checkOf(panel, 'Contact').attributes).toMatchObject({ role: 'checkbox', 'aria-checked': 'false' });
        expect(panel.findAll(dialogElement, 'unlinkChildWarning').map((warningElement: any) => warningElement.textContent))
            .toEqual(['AccountId is required: an insert fails without its Account record']);
        expect(panel.activeElement()).toBe(checkOf(panel, 'Contact'));
        expect(panel.cockpitBodyElement.attributes.inert).toBe('');

    });

    test('ticking a child lists its own children under it, and unticking it drops their ticks', () => {

        const panel = drawRecipe();
        openPopUp(panel);

        checkOf(panel, 'Contact').dispatch('click');

        expect(rowNamesOf(panel)).toEqual(['Contact', 'OtherChildObject__c']);
        expect(rowsOf(panel)[1].classList.contains('unlinkChildDepth1')).toBeTrue();
        expect(checkOf(panel, 'Contact').attributes['aria-checked']).toBe('true');
        // A CHILD THAT GOES TOO IS NOT KEPT, SO ITS REQUIRED LOOKUP IS NO WARNING
        expect(panel.findAll(dialogsOf(panel)[0], 'unlinkChildWarning')).toEqual([]);
        expect(panel.activeElement()).toBe(checkOf(panel, 'Contact'));

        checkOf(panel, 'OtherChildObject__c').dispatch('click');
        checkOf(panel, 'Contact').dispatch('click');
        expect(rowNamesOf(panel)).toEqual(['Contact']);

        checkOf(panel, 'Contact').dispatch('click');
        expect(checkOf(panel, 'OtherChildObject__c').attributes['aria-checked']).toBe('false');

    });

    test('Unlink posts the object and the ticked children as names, closes, and gives focus back to the chain link', () => {

        const panel = drawRecipe();
        openPopUp(panel);
        checkOf(panel, 'Contact').dispatch('click');

        pressNamed(panel, 'unlinkChildrenConfirm');

        expect(unlinksPosted(panel)).toEqual([{ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', included: false, alsoUnlinked: ['Contact'] }]);
        expect(dialogsOf(panel)).toEqual([]);
        expect(panel.cockpitBodyElement.attributes.inert).toBeUndefined();
        expect(panel.activeElement()).toBe(includeOf(panel, 'Account'));

    });

    test('Unlink with nothing ticked answers an empty list, so the host unlinks the object alone', () => {

        const panel = drawRecipe();
        openPopUp(panel);

        pressNamed(panel, 'unlinkChildrenConfirm');

        expect(unlinksPosted(panel)).toEqual([{ command: 'setObjectIncluded', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', included: false, alsoUnlinked: [] }]);

    });

    test('Cancel and Escape close the pop-up and post nothing', () => {

        const panel = drawRecipe();
        openPopUp(panel);
        pressNamed(panel, 'unlinkChildrenCancel');

        expect(dialogsOf(panel)).toEqual([]);
        expect(panel.activeElement()).toBe(includeOf(panel, 'Account'));

        openPopUp(panel);
        dialogsOf(panel)[0].dispatch('keydown', { key: 'Escape' });

        expect(dialogsOf(panel)).toEqual([]);
        expect(unlinksPosted(panel)).toEqual([]);

    });

    test('keeps Tab inside the pop-up', () => {

        const panel = drawRecipe();
        openPopUp(panel);
        const [cancelElement] = panel.findAll(dialogsOf(panel)[0], 'unlinkChildrenCancel');

        cancelElement.focus();
        dialogsOf(panel)[0].dispatch('keydown', { key: 'Tab' });

        expect(panel.activeElement()).toBe(panel.findAll(dialogsOf(panel)[0], 'confirmBody')[0]);

    });

    test('opens nothing for another model, card or object, or for candidates out of shape', () => {

        const panel = drawRecipe();

        openPopUp(panel, { renderSequence: RENDER_SEQUENCE + 1 });
        openPopUp(panel, { treeKey: 'Not-a-tree' });
        openPopUp(panel, { objectApiName: 'Lead' });
        openPopUp(panel, { candidates: 'Contact' });
        openPopUp(panel, { candidates: [{ objectApiName: 'Contact' }, null, { objectApiName: 7, unlinkingParentObjectApiNames: [], requiredLookups: [] }] });

        expect(dialogsOf(panel)).toEqual([]);

    });

    test('leaves out a required lookup out of shape and still offers its child', () => {

        const panel = drawRecipe();
        openPopUp(panel, { candidates: [{ objectApiName: 'Contact', unlinkingParentObjectApiNames: ['Account'], requiredLookups: [null, { fieldApiName: 7 }] }] });

        expect(rowNamesOf(panel)).toEqual(['Contact']);
        expect(panel.findAll(dialogsOf(panel)[0], 'unlinkChildWarning')).toEqual([]);

    });

    test('a new model closes the pop-up', () => {

        const panel = drawRecipe();
        openPopUp(panel);

        panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: RENDER_SEQUENCE + 1 });

        expect(dialogsOf(panel)).toEqual([]);

    });

});
