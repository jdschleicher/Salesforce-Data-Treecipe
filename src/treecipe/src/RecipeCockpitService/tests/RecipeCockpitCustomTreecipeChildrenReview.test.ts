import * as path from 'path';

jest.mock('vscode', () => ({}), { virtual: true });

import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import {
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_ASK_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_HIDE_REMOVED_SEARCHING_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_STATUS_LABELS
} from '../RecipeCockpitCustomTreecipeConstants';

/*
    The panel half of #840 in "Customize and create new recipe", on the real panel script: ✕ on an
    object asks which of its children go with it, "Hide removed" takes removed rows off the list,
    and "Save as new Treecipe" opens a review of what changes in place of the list.
*/

const HISTORY_FIXTURE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const RENDER_SEQUENCE = 3;
const OTHER_CHILD_CANDIDATE = { objectApiName: 'OtherChildObject__c', unlinkingParentObjectApiNames: ['Contact'], requiredLookups: [{ fieldApiName: 'Contact__c', parentObjectApiName: 'Contact' }] };
const CONTACT_LOOKUP_CUT = { objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c' };

type Panel = ReturnType<typeof runPanelScript>;

const loadRecipe = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(HISTORY_FIXTURE_ROOT, 'treecipe', 'GeneratedRecipes')),
    HISTORY_FIXTURE_ROOT,
    'recipe-2026-09-20T10-00-00'
).recipeViewModel;

const dialogOf = (panel: Panel) => panel.cockpitDialogHostElement;
const first = (panel: Panel, className: string) => panel.findAll(dialogOf(panel), className)[0];
const posted = (panel: Panel, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);
const labelled = (panel: Panel, className: string, ariaLabel: string) => panel.findAll(dialogOf(panel), className).find((element: any) => element.attributes['aria-label'] === ariaLabel);
const objectNames = (panel: Panel) => panel.findAll(dialogOf(panel), 'customTreecipeObjectName').map((nameElement: any) => nameElement.textContent);
const objectRowOf = (panel: Panel, objectApiName: string) => panel.findAll(dialogOf(panel), 'customTreecipeObject')
    .find((rowElement: any) => panel.findAll(rowElement, 'customTreecipeObjectName')[0].textContent === objectApiName);
// THE FAKE DOM KEEPS EACH ELEMENT'S OWN TEXT ONLY, SO WHAT A READER SEES IN A BOX IS ITS TEXT AND ITS DESCENDANTS'
const allTextOf = (element: any): string => [element.textContent, ...element.children.map(allTextOf)].join(' ');
const textsIn = (panel: Panel, element: any, className: string) => panel.findAll(element, className).map((textElement: any) => textElement.textContent);

const answerPreview = (panel: Panel, answer: Record<string, unknown> = {}) => panel.postToPanel({
    command: 'customTreecipePreview', renderSequence: RENDER_SEQUENCE, treeKey: ACCOUNT_TREE_KEY, previewSequence: ( posted(panel, 'previewCustomTreecipe').at(-1) as any ).previewSequence,
    outOfRunExclusions: [], keptObjectCount: 3, objectCount: 3, folderName: `custom-${ACCOUNT_TREE_KEY}`,
    objectSelection: { exclusions: [], disabledLookups: [] }, ...answer
});

const openModal = () => {
    const panel = runPanelScript({});
    panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: RENDER_SEQUENCE });
    panel.postToPanel({ command: 'rendered' });
    const accountCard = panel.treeCards()[0];
    panel.chooseTreeCard(accountCard);
    panel.findAll(accountCard, 'treeCustomize')[0].dispatch('click');
    answerPreview(panel);
    return panel;
};

const clickRemove = (panel: Panel, objectApiName: string) => labelled(panel, 'customTreecipeRemove', `Remove ${objectApiName} from the new recipe`).dispatch('click');

const answerChildren = (panel: Panel, candidates: unknown[], overrides: Record<string, unknown> = {}) => {
    const childrenAsk = posted(panel, 'planCustomTreecipeObjectRemoval').at(-1) as any;
    panel.postToPanel({
        command: 'customTreecipeChildren', renderSequence: RENDER_SEQUENCE, treeKey: ACCOUNT_TREE_KEY,
        objectApiName: childrenAsk.objectApiName, offerSequence: childrenAsk.offerSequence, candidates: candidates, ...overrides
    });
};

// ✕ ON Contact, THE HOST OFFERING ITS ONE CHILD
const askAboutContact = () => {
    const panel = openModal();
    clickRemove(panel, 'Contact');
    answerChildren(panel, [OTHER_CHILD_CANDIDATE]);
    return panel;
};

const lastRemovedObjects = (panel: Panel) => ( posted(panel, 'previewCustomTreecipe').at(-1) as any ).removedObjectApiNames;

describe('the Customize modal: ✕ on an object asks about its children (#840)', () => {

    it('posts the object and the removals so far, and removes nothing until the host answers', () => {

        const panel = openModal();
        const previewsBefore = posted(panel, 'previewCustomTreecipe').length;

        clickRemove(panel, 'Contact');

        expect(posted(panel, 'planCustomTreecipeObjectRemoval')).toEqual([
            expect.objectContaining({ treeKey: ACCOUNT_TREE_KEY, renderSequence: RENDER_SEQUENCE, objectApiName: 'Contact', removedObjectApiNames: [], offerSequence: expect.any(Number) })
        ]);
        expect(posted(panel, 'previewCustomTreecipe')).toHaveLength(previewsBefore);
        expect(objectRowOf(panel, 'Contact').classList.contains('isRemoved')).toBeFalse();

    });

    it('an empty offer removes the object with no question', () => {

        const panel = openModal();

        clickRemove(panel, 'OtherChildObject__c');
        answerChildren(panel, []);

        expect(panel.findAll(dialogOf(panel), 'customTreecipeChildrenAsk')).toEqual([]);
        expect(lastRemovedObjects(panel)).toEqual(['OtherChildObject__c']);

    });

    it('draws the question with each child unticked, and a required lookup said beside a child that would be kept', () => {

        const panel = askAboutContact();

        const askElement = first(panel, 'customTreecipeChildrenAsk');
        expect(askElement.attributes['aria-label']).toBe('Remove Contact?');
        expect(allTextOf(askElement)).toContain(RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_ASK_NOTE);
        expect(panel.findAll(askElement, 'unlinkChildCheck').map((checkElement: any) => [checkElement.attributes['aria-label'], checkElement.attributes['aria-checked']])).toEqual([['OtherChildObject__c', 'false']]);
        expect(textsIn(panel, askElement, 'unlinkChildWarning')).toHaveLength(1);
        expect(textsIn(panel, askElement, 'unlinkChildWarning')[0]).toContain('Contact__c');
        expect([first(panel, 'customTreecipeKeepObject').textContent, first(panel, 'customTreecipeRemoveObject').textContent]).toEqual(['Keep Contact', 'Remove Contact']);
        expect(lastRemovedObjects(panel)).toEqual([]);

    });

    it('"Remove" with the child left unticked removes the object alone: the child stays', () => {

        const panel = askAboutContact();

        first(panel, 'customTreecipeRemoveObject').dispatch('click');

        expect(lastRemovedObjects(panel)).toEqual(['Contact']);
        expect(panel.findAll(dialogOf(panel), 'customTreecipeChildrenAsk')).toEqual([]);

    });

    it('"Remove" with the child ticked removes both, and ↺ on the object brings both back', () => {

        const panel = askAboutContact();

        first(panel, 'unlinkChildCheck').dispatch('click');
        expect(first(panel, 'unlinkChildCheck').attributes['aria-checked']).toBe('true');
        expect(textsIn(panel, first(panel, 'customTreecipeChildrenAsk'), 'unlinkChildWarning')).toEqual([]);
        first(panel, 'customTreecipeRemoveObject').dispatch('click');

        expect(lastRemovedObjects(panel)).toEqual(['Contact', 'OtherChildObject__c']);
        answerPreview(panel, { keptObjectCount: 1, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }, { objectApiName: 'OtherChildObject__c', kind: 'excluded' }], disabledLookups: [] } });

        labelled(panel, 'customTreecipeRestore', 'Restore Contact').dispatch('click');

        expect(lastRemovedObjects(panel)).toEqual([]);

    });

    it('↺ on the child first leaves the object removed, and ↺ on the object then restores only itself', () => {

        const panel = askAboutContact();
        first(panel, 'unlinkChildCheck').dispatch('click');
        first(panel, 'customTreecipeRemoveObject').dispatch('click');
        answerPreview(panel, { keptObjectCount: 1, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }, { objectApiName: 'OtherChildObject__c', kind: 'excluded' }], disabledLookups: [] } });

        labelled(panel, 'customTreecipeRestore', 'Restore OtherChildObject__c').dispatch('click');

        expect(lastRemovedObjects(panel)).toEqual(['Contact']);

    });

    it('a child restored and then removed on its own no longer comes back with the object', () => {

        const panel = askAboutContact();
        const bothRemoved = { keptObjectCount: 1, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }, { objectApiName: 'OtherChildObject__c', kind: 'excluded' }], disabledLookups: [] } };
        first(panel, 'unlinkChildCheck').dispatch('click');
        first(panel, 'customTreecipeRemoveObject').dispatch('click');
        answerPreview(panel, bothRemoved);
        labelled(panel, 'customTreecipeRestore', 'Restore OtherChildObject__c').dispatch('click');
        answerPreview(panel, { keptObjectCount: 2, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }], disabledLookups: [] } });
        clickRemove(panel, 'OtherChildObject__c');
        answerChildren(panel, []);
        answerPreview(panel, bothRemoved);

        labelled(panel, 'customTreecipeRestore', 'Restore Contact').dispatch('click');

        expect(lastRemovedObjects(panel)).toEqual(['OtherChildObject__c']);

    });

    it('answering the question puts focus back on the object\'s row: its ✕ after Keep, its ↺ after Remove', () => {

        const kept = askAboutContact();
        first(kept, 'customTreecipeKeepObject').focus();
        first(kept, 'customTreecipeKeepObject').dispatch('click');
        expect(kept.activeElement().attributes['aria-label']).toBe('Remove Contact from the new recipe');

        const removed = askAboutContact();
        first(removed, 'customTreecipeRemoveObject').focus();
        first(removed, 'customTreecipeRemoveObject').dispatch('click');
        expect(removed.activeElement().attributes['aria-label']).toBe('Restore Contact');

    });

    it('"Keep" closes the question and changes nothing', () => {

        const panel = askAboutContact();
        const previewsBefore = posted(panel, 'previewCustomTreecipe').length;

        first(panel, 'customTreecipeKeepObject').dispatch('click');

        expect(panel.findAll(dialogOf(panel), 'customTreecipeChildrenAsk')).toEqual([]);
        expect(posted(panel, 'previewCustomTreecipe')).toHaveLength(previewsBefore);
        expect(objectRowOf(panel, 'Contact').classList.contains('isRemoved')).toBeFalse();

    });

    it.each([
        ['another object', { objectApiName: 'OtherChildObject__c' }],
        ['an earlier ask', { offerSequence: -1 }],
        ['another card', { treeKey: 'Lead-ONLY' }]
    ])('an answer for %s is not drawn and removes nothing', (_what, overrides) => {

        const panel = openModal();
        clickRemove(panel, 'Contact');

        answerChildren(panel, [OTHER_CHILD_CANDIDATE], overrides);

        expect(panel.findAll(dialogOf(panel), 'customTreecipeChildrenAsk')).toEqual([]);
        expect(lastRemovedObjects(panel)).toEqual([]);

    });

    it('a candidate out of shape is not offered, so the object is removed alone', () => {

        const panel = openModal();
        clickRemove(panel, 'Contact');

        answerChildren(panel, [{ objectApiName: 7 }, 'OtherChildObject__c', null]);

        expect(panel.findAll(dialogOf(panel), 'customTreecipeChildrenAsk')).toEqual([]);
        expect(lastRemovedObjects(panel)).toEqual(['Contact']);

    });

    it('"Deselect all objects" asks nothing', () => {

        const panel = openModal();

        first(panel, 'customTreecipeDeselectObjects').dispatch('click');

        expect(posted(panel, 'planCustomTreecipeObjectRemoval')).toEqual([]);
        expect(lastRemovedObjects(panel)).toEqual(expect.arrayContaining(['Contact', 'OtherChildObject__c']));

    });

    it('a child kept without its parent says so on its row, with the warning when the lookup is required', () => {

        const panel = askAboutContact();
        first(panel, 'customTreecipeRemoveObject').dispatch('click');

        answerPreview(panel, {
            keptObjectCount: 2, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }], disabledLookups: [CONTACT_LOOKUP_CUT] }, requiredCutLookups: [CONTACT_LOOKUP_CUT]
        });

        const childRow = objectRowOf(panel, 'OtherChildObject__c');
        expect(childRow.classList.contains('isRemoved')).toBeFalse();
        expect(allTextOf(childRow)).toContain('Kept without Contact__c → Contact');
        expect(textsIn(panel, childRow, 'customTreecipeAskWarning')).toHaveLength(1);

    });

    it('a required mark for a lookup the preview did not cut is not read', () => {

        const panel = openModal();

        labelled(panel, 'customTreecipeRemove', 'Remove Contact.LastName from the new recipe').dispatch('click');
        answerPreview(panel, { requiredCutLookups: [CONTACT_LOOKUP_CUT, 7, null] });

        expect(textsIn(panel, objectRowOf(panel, 'OtherChildObject__c'), 'customTreecipeAskWarning')).toEqual([]);

    });

});

describe('the Customize modal: "Hide removed" (#840)', () => {

    const hideCheck = (panel: Panel) => first(panel, 'customTreecipeHideRemovedCheck');
    const hiddenCount = (panel: Panel) => first(panel, 'customTreecipeHideRemovedCount').textContent;
    const removeOtherChild = (panel: Panel) => {
        clickRemove(panel, 'OtherChildObject__c');
        answerChildren(panel, []);
        answerPreview(panel, { keptObjectCount: 2, objectSelection: { exclusions: [{ objectApiName: 'OtherChildObject__c', kind: 'excluded' }], disabledLookups: [] } });
    };

    it('starts unticked on the Treecipe tab: a removed object stays listed', () => {

        const panel = openModal();
        removeOtherChild(panel);

        expect(hideCheck(panel).attributes['aria-checked']).toBe('false');
        expect(objectNames(panel)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
        expect(hiddenCount(panel)).toBe('');

    });

    it('ticked, removed objects leave the list and the box counts them; unticked, they are back', () => {

        const panel = openModal();
        removeOtherChild(panel);

        hideCheck(panel).dispatch('click');

        expect(hideCheck(panel).attributes['aria-checked']).toBe('true');
        expect(objectNames(panel)).toEqual(['Account', 'Contact']);
        expect(hiddenCount(panel)).toBe('(1 object hidden)');
        // WHAT IS DRAWN CHANGES AND NOTHING ELSE: THE REMOVAL THE HOST WAS SENT IS THE SAME
        expect(lastRemovedObjects(panel)).toEqual(['OtherChildObject__c']);

        hideCheck(panel).dispatch('click');

        expect(objectNames(panel)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

    });

    it('ticked, a removed field leaves its object\'s open list and is counted', () => {

        const panel = openModal();
        labelled(panel, 'customTreecipeRemove', 'Remove Contact.LastName from the new recipe').dispatch('click');
        answerPreview(panel);

        hideCheck(panel).dispatch('click');

        expect(labelled(panel, 'customTreecipeRestore', 'Restore Contact.LastName')).toBeUndefined();
        expect(hiddenCount(panel)).toBe('(1 field hidden)');

    });

    it('a search shows the removed rows it matches, and the box says so', () => {

        const panel = openModal();
        removeOtherChild(panel);
        hideCheck(panel).dispatch('click');

        const searchElement = first(panel, 'customTreecipeSearch');
        searchElement.value = 'OtherChild';
        searchElement.dispatch('input');

        expect(objectNames(panel)).toContain('OtherChildObject__c');
        expect(hiddenCount(panel)).toBe(`(${RECIPE_COCKPIT_CUSTOM_TREECIPE_HIDE_REMOVED_SEARCHING_NOTE})`);

    });

});

describe('the Customize modal: the review "Save as new Treecipe" opens (#840)', () => {

    const statusOf = (panel: Panel, objectApiName: string) => textsIn(panel, panel.findAll(first(panel, 'customTreecipeReview'), 'customTreecipeReviewObject')
        .find((rowElement: any) => panel.findAll(rowElement, 'customTreecipeObjectName')[0].textContent === objectApiName), 'customTreecipeReviewStatus')[0];

    // Contact REMOVED WITH ITS CHILD KEPT
    const openReview = () => {
        const panel = askAboutContact();
        first(panel, 'customTreecipeRemoveObject').dispatch('click');
                answerPreview(panel, {
            keptObjectCount: 2, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }], disabledLookups: [CONTACT_LOOKUP_CUT] }, requiredCutLookups: [CONTACT_LOOKUP_CUT]
        });
        first(panel, 'customTreecipeSave').dispatch('click');
        return panel;
    };

    it('takes the place of the list and says what each changed object becomes', () => {

        const panel = openReview();

        const reviewElement = first(panel, 'customTreecipeReview');
        expect(first(panel, 'customTreecipeBody').children).toEqual([reviewElement]);
        expect(statusOf(panel, 'Contact')).toBe(RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_STATUS_LABELS.removed);
        expect(statusOf(panel, 'OtherChildObject__c')).toBe(RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_STATUS_LABELS.keptWithoutParent);
        expect(textsIn(panel, reviewElement, 'customTreecipeAskWarning')).toHaveLength(1);
        expect(first(panel, 'customTreecipeReviewTotals').textContent).toMatch(/^Keeps 2 of 3 objects and \d+ fields\. 1 object removed, 1 kept without a parent, \d+ fields? removed from kept objects\.$/);
        expect(allTextOf(reviewElement)).toContain(`custom-${ACCOUNT_TREE_KEY}`);

    });

    it('a kept object\'s removed fields open under it, the cut lookup among them', () => {

        const panel = openReview();

        expect(panel.findAll(dialogOf(panel), 'customTreecipeReviewFields')).toEqual([]);

        const closedToggle = labelled(panel, 'customTreecipeReviewFieldsToggle', 'Fields removed from OtherChildObject__c');
        closedToggle.focus();
        closedToggle.dispatch('click');

        const fieldsToggle = labelled(panel, 'customTreecipeReviewFieldsToggle', 'Fields removed from OtherChildObject__c');
        expect(fieldsToggle.attributes['aria-expanded']).toBe('true');
        expect(panel.activeElement()).toBe(fieldsToggle);
        expect(textsIn(panel, first(panel, 'customTreecipeReviewFields'), 'customTreecipeReviewName')).toEqual(['Contact__c']);

    });

    it('the unchanged objects are one list that starts closed', () => {

        const panel = openModal();
        labelled(panel, 'customTreecipeRemove', 'Remove Contact.LastName from the new recipe').dispatch('click');
        answerPreview(panel);
        first(panel, 'customTreecipeSave').dispatch('click');

        const unchangedToggle = first(panel, 'customTreecipeReviewUnchangedToggle');
        expect(unchangedToggle.textContent).toBe('▸ 2 objects kept as they are');
        expect(panel.findAll(dialogOf(panel), 'customTreecipeReviewUnchangedList')).toEqual([]);
        expect(statusOf(panel, 'Contact')).toBe(RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_STATUS_LABELS.fieldsRemoved);

        unchangedToggle.dispatch('click');

        expect(textsIn(panel, first(panel, 'customTreecipeReviewUnchangedList'), 'customTreecipeReviewName')).toEqual(['Account', 'OtherChildObject__c']);

    });

    it('Back returns to the list with the removals as they were', () => {

        const panel = openReview();

        first(panel, 'customTreecipeBack').dispatch('click');

        expect(panel.findAll(dialogOf(panel), 'customTreecipeReview')).toEqual([]);
        expect(objectRowOf(panel, 'Contact').classList.contains('isRemoved')).toBeTrue();

    });

    it('Save posts the removals the list held and the name typed', () => {

        const panel = openReview();
        const nameInput = first(panel, 'customTreecipeNameInput');
        nameInput.value = 'Orphans';
        nameInput.dispatch('input');

        first(panel, 'customTreecipeConfirmSave').dispatch('click');

        expect(posted(panel, 'saveCustomTreecipe')).toEqual([
            expect.objectContaining({ treeKey: ACCOUNT_TREE_KEY, renderSequence: RENDER_SEQUENCE, removedObjectApiNames: ['Contact'], name: 'Orphans' })
        ]);

    });

});
