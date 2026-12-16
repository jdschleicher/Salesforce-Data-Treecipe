import { isConfirmDialogOpen } from '../../../../CockpitKit/panel/CockpitConfirmDialogPanel';
import { SVG_NAMESPACE, createButton, createElement, focusElement, isMotionReduced } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_CUSTOMIZE_TREE_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CANCEL_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CLOSE_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_ASK_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_ASK_TITLE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_EMPTIES_ROOT_SUFFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_CONFIRM_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_KEEP_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_OBJECTS_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_SHOWN_FIELDS_ASK_TITLE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_SHOWN_FIELDS_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_SHOWN_OBJECTS_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_EVERY_FIELD_REMOVED_TEXT,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_KEPT_WITHOUT_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_MATCH_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_NOTHING_LEFT_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_NOTHING_REMOVED_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_OUT_OF_RUN_TEXT,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_OUT_OF_RUN_WITH_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_READING_BRANCH_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_TEXT,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_WITH_OBJECT_TEXT,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_WITH_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVE_EVERY_FIELD_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVE_SHOWN_FIELDS_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_RESTORED_ALONG_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_RESTORE_ALL_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_RESTORE_WITH_PATH_SUFFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_SAVE_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_SEARCH_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_SEARCH_PLACEHOLDER,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_SOURCE_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_TITLE
} from '../../../RecipeCockpitCustomTreecipeConstants';
import { readBranchStart } from './CustomTreecipeBranchStart';
import {
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_EMPTY_FIELDS_NOTE_PREFIX,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_EMPTY_FIELDS_NOTE_SUFFIX,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_READING_NOTE,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SAMPLE_NOTE_PREFIX,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SAMPLE_NOTE_SUFFIX,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SOURCE_NOTE
} from '../../../RecipeCockpitAdapterConstants';
import { RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_PREFIX, RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_SUFFIX } from '../../../RecipeCockpitBranchesConstants';
import { RECIPE_COCKPIT_TOGGLE_COLLAPSED_GLYPH_PATH, RECIPE_COCKPIT_TREE_BROKEN_GLYPH_PATH, RECIPE_COCKPIT_TREE_GLYPH_TRANSFORM, RECIPE_COCKPIT_TREE_GLYPH_VIEW_BOX, RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH } from '../../../RecipeCockpitPanelConstants';
import { cockpitBodyElement, cockpitDialogHostElement, cockpitMetaElement, loadStatusElement, vscodeApi } from '../../RecipeCockpitPanelConnection';
import { renderedSequence } from '../../shell/PanelRender';
import type { CardTreeState, ICardField, ICardTree } from '../card/CardTypes';
import { buildChildrenAskBox, openChildrenChoice, postChildrenAsk, readChildrenOffer, restoreObjectWithChildren } from './CustomTreecipeChildren';
import type { ICustomTreecipeChildrenAsk } from './CustomTreecipeChildren';
import { restoreFieldWithPath } from './CustomTreecipeFieldRestore';
import { buildHideRemovedCheck, drawHideRemovedCheck, isRemovedHiddenNow } from './CustomTreecipeHideRemoved';
import type { IHideRemovedCheck } from './CustomTreecipeHideRemoved';
import { buildCustomTreecipeReview, summarizeCustomTreecipeReview } from './CustomTreecipeReview';
import type { ICustomTreecipeReviewState } from './CustomTreecipeReview';
import { describeRequiredLookup } from '../unlinkChildren/UnlinkChildrenChoice';

/*
    The panel half of "Customize and create new recipe" (#677): a card's objects and fields in a
    modal, each with a red ✕ that takes it out of a new recipe, and Save as new Treecipe in the
    bottom right. The panel decides nothing: every ✕, ↺ and chain link posts the whole removal by
    NAME as previewCustomTreecipe, and the host answers with the card's own rules and locks
    (customTreecipePreview), which is all a row draws from. Save posts the same removal and a name;
    the host plans and writes again. Three sections have their own modules (#840): the question a
    ✕ asks about an object's children (CustomTreecipeChildren), "Hide removed"
    (CustomTreecipeHideRemoved) and the review Save opens (CustomTreecipeReview). Every host string is written with textContent. Its styles are
    CustomTreecipeDialog.css beside it, which the cockpit's stylesheet includes.
*/

interface IExclusion {
    objectApiName: string;
    kind: string;
    excludedParentObjectApiName?: string;
    removedLookupFieldApiName?: string;
}

interface ILockedField {
    fieldApiName: string;
    reason: string;
}

// WHAT THE HOST POSTS: EVERY FIELD IS CHECKED BEFORE IT IS READ
interface ICustomTreecipePreviewMessage {
    renderSequence?: unknown;
    previewSequence?: unknown;
    treeKey?: unknown;
    objectSelection?: { exclusions?: unknown; disabledLookups?: unknown };
    fieldSelection?: { objects?: unknown };
    outOfRunExclusions?: unknown;
    requiredCutLookups?: unknown;
    keptObjectCount?: unknown;
    objectCount?: unknown;
    folderName?: unknown;
    refusal?: unknown;
    branchStart?: unknown;
    isStartRefused?: unknown;
}

interface ICustomTreecipePreview {
    removedByObject: Map<string, IExclusion>;
    outOfRunByObject: Map<string, IExclusion>;
    cutLookupKeys: Set<string>;
    // THE CUT LOOKUPS A RECORD CANNOT BE SAVED WITHOUT (#840): THE ROW AND THE REVIEW WARN ABOUT THEM
    requiredCutLookupKeys: Set<string>;
    lockedFieldsByObject: Map<string, Map<string, string>>;
    keptObjectCount: number;
    objectCount: number;
    folderName: string | null;
    refusal: string | null;
}

interface IDialogObject {
    objectApiName: string;
    parentLookups: Array<{ fieldApiName: string; parentObjectApiName: string }>;
    fields: ICardField[];
}

interface ICustomTreecipeDialog {
    tree: ICardTree;
    objects: IDialogObject[];
    removedObjects: Set<string>;
    removedFields: Map<string, Set<string>>;
    outOfRunObjects: Set<string>;
    // THE QUESTION A ✕ IS WAITING ON OR SHOWING (#840), AND THE CHILDREN EACH ANSWER SENT WITH ITS OBJECT, SO ↺ BRINGS THEM BACK
    childrenAsk: ICustomTreecipeChildrenAsk | null;
    offerSequence: number;
    removedWithByObject: Map<string, string[]>;
    isRemovedHidden: boolean;
    review: ICustomTreecipeReviewState;
    /*
        Opened from a branch of the Branches tab (#768), or from the Treecipe Adapter's loaded records
        (#803): that start until the host's first answer names what it leaves out, then null. Until
        then the body says it is reading, since the rows would show every object kept. What that
        answer said about empty objects is kept for the modal's life.
    */
    pendingHostStart: CustomTreecipeHostStart | null;
    // STARTED FROM LOADED RECORDS (#803): THE SAVE ASKS THE HOST FOR THE LOAD'S COUNTS
    isFromLoadedRecords: boolean;
    // STARTED FROM A BRANCH (#768), BY ITS INDEX: THE SAVE NAMES IT, SO THE NEW TREE'S DATA SETS ARE LABELLED Branch (#810)
    fromBranchIndex: number | null;
    noRecordObjects: Set<string>;
    noRecordOrgLabel: string;
    expandedObjects: Set<string>;
    /*
        A removed object the reader opened to restore fields from (#715). A removal closes an object's list,
        so ✕ on the root rebuilds no list (#684); one opened here joins expandedObjects once it comes back.
    */
    openedRemovedObjects: Set<string>;
    // WHAT THE SEARCH BOX HOLDS, AND THE OBJECTS OPENED OR CLOSED WHILE IT DID: CLEARED WITH EVERY KEYSTROKE, SO expandedObjects IS AS IT WAS BEFORE THE SEARCH (#711)
    searchText: string;
    searchToggledObjects: Set<string>;
    isRootRemovalAsked: boolean;
    isEveryFieldRemovalAsked: boolean;
    // WHAT THE LAST FIELD ↺ BROUGHT BACK WITH IT (#715), SAID IN THE STATUS LINE UNTIL THE NEXT CHANGE
    restoredAlongNote: string;
    // OPENED FROM A BRANCH WITH FIELD COUNTS (#769): WHY FIELDS START REMOVED, SAID IN THE STATUS LINE UNTIL THE FIRST CHANGE
    branchStartNote: string;
    step: 'edit' | 'save';
    previewSequence: number;
    preview: ICustomTreecipePreview | null;
    overlayElement: HTMLElement;
    sourceElement: HTMLElement;
    summaryElement: HTMLElement;
    bodyElement: HTMLElement;
    statusElement: HTMLElement;
    cancelElement: HTMLButtonElement;
    saveElement: HTMLButtonElement;
    nameInputElement: HTMLInputElement | null;
    // WHAT THE READER TYPED ON THE SAVE STEP, KEPT ACROSS A REDRAW (A PREVIEW CAN LAND WHILE THEY TYPE)
    typedName: string;
    openerElement: HTMLElement | null;
    /*
        Every control drawn, in tab order, under a KEY naming what it acts on (the object or field),
        never its label: ✕ becomes ↺ on the same key, so a redraw puts focus back on the row the
        reader was on rather than at the top of the list. The focus trap reads this, not the DOM.
    */
    controls: Array<{ key: string; element: HTMLButtonElement | HTMLInputElement }>;
    frameControls: Array<{ key: string; element: HTMLButtonElement | HTMLInputElement }>;
    // THE TOOLBAR, IN TAB ORDER BETWEEN THE CLOSE ✕ AND THE BODY; DRAWN ONCE, ITS DISABLED STATES SET BY EVERY DRAW
    toolbar: ICustomTreecipeToolbar;
    // EACH OBJECT'S ROW, AND ITS FIELD LIST, AS LAST DRAWN, EACH UNDER THE SIGNATURE OF WHAT IT WAS DRAWN FROM
    rowsByObject: Map<string, IDrawnElement>;
    fieldListsByObject: Map<string, IDrawnElement>;
    // A LIST A SEARCH FILTERED, KEPT APART SO IT NEVER TAKES THE FULL LIST'S PLACE: CLEARING THE SEARCH PUTS THE FULL LISTS BACK AS THEY WERE
    filteredFieldListsByObject: Map<string, IDrawnElement>;
}

interface ICustomTreecipeToolbar {
    searchElement: HTMLInputElement;
    deselectObjectsElement: HTMLButtonElement;
    deselectFieldsElement: HTMLButtonElement;
    restoreAllElement: HTMLButtonElement;
    hideRemovedCheck: IHideRemovedCheck;
    controls: Array<{ key: string; element: HTMLButtonElement | HTMLInputElement }>;
}

// AN OBJECT THE SEARCH SHOWS: EVERY FIELD WHEN ITS NAME MATCHES, ELSE ONLY THE FIELDS THAT DO, WITH ITS LIST OPENED FOR THEM
interface IShownObject {
    dialogObject: IDialogObject;
    shownFields: ICardField[];
    isShownByFieldsOnly: boolean;
    // FALSE WHEN THE SEARCH LEFT SOME FIELDS OUT; "Hide removed" LEAVING SOME OUT DOES NOT COUNT
    isEveryFieldMatched: boolean;
}

/*
    An object's row or its field list, kept between redraws: a ✕ changes the rows of the object it was
    on and of what the cascade took with it, so every other object's rows -- hundreds of fields, for a
    tree with every object open -- are put back as they were rather than built again. The two are kept
    apart (#684) because a chain toggle or a ↺ changes rows but not the fields under them, and a field
    list stays kept while its object is closed or removed, ready for when it opens again.
*/
interface IDrawnElement {
    signature: string;
    element: HTMLElement;
    controls: Array<{ key: string; element: HTMLButtonElement | HTMLInputElement }>;
}

let customTreecipeDialog: ICustomTreecipeDialog | null = null;

// WHAT THE HOST WORKS A START OUT FROM: A BRANCH'S INDEX ON THE BRANCHES TAB (#768), OR THE RECORDS THE ADAPTER'S LAST LOAD HOLDS (#803)
export type CustomTreecipeHostStart = number | 'loadedRecords';

// THE CARD'S BUTTON: ONLY ON A CARD WITH ITS OWN RECIPE FILE, WHICH IS WHAT A COPY IS BUILT FROM
export function canCustomizeTree(tree: { folderName?: string; runFakerRecipeFileName?: string }): boolean {
    return !!tree.folderName && !!tree.runFakerRecipeFileName;
}

export function buildCustomizeTreeButton(treeState: CardTreeState): HTMLButtonElement | null {

    const tree = treeState.tree;
    if (!canCustomizeTree(tree)) { return null; }

    const buttonElement = createButton('secondary', 'treeCustomize', RECIPE_COCKPIT_CUSTOMIZE_TREE_LABEL);
    buttonElement.addEventListener('click', function () { openCustomTreecipeDialog(treeState, buttonElement); });
    return buttonElement;

}

function listDialogObjects(treeState: CardTreeState): IDialogObject[] {

    const seenObjectApiNames = new Set<string>();
    const dialogObjects: IDialogObject[] = [];

    treeState.tree.objects.forEach(function (treeObject) {
        if (treeObject.iterationNickname !== undefined || seenObjectApiNames.has(treeObject.objectApiName)) { return; }
        const objectState = treeState.objectStates.find(function (candidate) { return candidate.object.objectApiName === treeObject.objectApiName; });
        if (!objectState) { return; }
        seenObjectApiNames.add(treeObject.objectApiName);
        const seenFieldApiNames = new Set<string>();
        dialogObjects.push({
            objectApiName: treeObject.objectApiName,
            parentLookups: treeObject.parentLookups,
            // THE FIELDS THE CARD DRAWS A CHECKBOX FOR: THE ONES ITS RECIPE WRITES
            fields: objectState.object.fields.filter(function (field) {
                if (field.lineNumber === undefined || seenFieldApiNames.has(field.fieldApiName)) { return false; }
                seenFieldApiNames.add(field.fieldApiName);
                return true;
            })
        });
    });

    return dialogObjects;

}

// hostStart: A BRANCH OF THE BRANCHES TAB (#768) OR THE ADAPTER'S LOADED RECORDS (#803); WITHOUT ONE THE MODAL STARTS WITH NOTHING REMOVED
export function openCustomTreecipeDialog(treeState: CardTreeState, openerElement: HTMLElement | null, hostStart?: CustomTreecipeHostStart): void {

    if (renderedSequence === null || isConfirmDialogOpen()) { return; }
    closeCustomTreecipeDialog(false);

    const overlayElement = createElement('div', 'confirmOverlay customTreecipeOverlay');
    const dialogElement = createElement('div', 'confirmDialog customTreecipeDialog');
    const headerElement = createElement('div', 'customTreecipeHeader');
    const titleBlockElement = createElement('div');
    const titleElement = createElement('h2', 'confirmTitle', RECIPE_COCKPIT_CUSTOM_TREECIPE_TITLE);
    const sourceElement = createElement('p', 'customTreecipeSource muted', 'From ' + treeState.tree.folderName + '. ' + RECIPE_COCKPIT_CUSTOM_TREECIPE_SOURCE_NOTE);
    const closeElement = createButton('icon', 'customTreecipeClose', '✕');
    const summaryElement = createElement('p', 'customTreecipeSummary muted');
    const toolbar = buildToolbar();
    const bodyElement = createElement('div', 'confirmBody customTreecipeBody');
    const footerElement = createElement('div', 'confirmActions customTreecipeFooter');
    const statusElement = createElement('p', 'customTreecipeStatus muted');
    const cancelElement = createButton('secondary', 'customTreecipeCancel', RECIPE_COCKPIT_CUSTOM_TREECIPE_CANCEL_LABEL);
    const saveElement = createButton('primary', 'customTreecipeSave', RECIPE_COCKPIT_CUSTOM_TREECIPE_SAVE_LABEL);

    titleElement.setAttribute('id', 'customTreecipeTitle');
    closeElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_CLOSE_LABEL);
    closeElement.setAttribute('title', RECIPE_COCKPIT_CUSTOM_TREECIPE_CLOSE_LABEL);
    statusElement.setAttribute('aria-live', 'polite');
    dialogElement.setAttribute('role', 'dialog');
    dialogElement.setAttribute('aria-modal', 'true');
    dialogElement.setAttribute('aria-labelledby', 'customTreecipeTitle');

    titleBlockElement.appendChild(titleElement);
    titleBlockElement.appendChild(sourceElement);
    headerElement.appendChild(titleBlockElement);
    headerElement.appendChild(closeElement);
    footerElement.appendChild(statusElement);
    footerElement.appendChild(cancelElement);
    footerElement.appendChild(saveElement);
    dialogElement.appendChild(headerElement);
    dialogElement.appendChild(summaryElement);
    dialogElement.appendChild(toolbar.element);
    dialogElement.appendChild(bodyElement);
    dialogElement.appendChild(footerElement);
    overlayElement.appendChild(dialogElement);

    const objects = listDialogObjects(treeState);
    customTreecipeDialog = {
        tree: treeState.tree,
        objects: objects,
        removedObjects: new Set(),
        removedFields: new Map(),
        outOfRunObjects: new Set(),
        childrenAsk: null,
        offerSequence: 0,
        removedWithByObject: new Map(),
        // A START FROM A BRANCH OR A LOAD OPENS WITH MUCH ALREADY REMOVED, SO IT OPENS ON WHAT IS KEPT
        isRemovedHidden: hostStart !== undefined,
        review: { openedObjects: new Set(), isUnchangedOpen: false },
        pendingHostStart: hostStart === undefined ? null : hostStart,
        isFromLoadedRecords: hostStart === 'loadedRecords',
        fromBranchIndex: typeof hostStart === 'number' ? hostStart : null,
        noRecordObjects: new Set(),
        noRecordOrgLabel: '',
        expandedObjects: new Set(objects.length > 1 ? [objects[1].objectApiName] : []),
        openedRemovedObjects: new Set(),
        searchText: '',
        searchToggledObjects: new Set(),
        isRootRemovalAsked: false,
        isEveryFieldRemovalAsked: false,
        restoredAlongNote: '',
        branchStartNote: '',
        step: 'edit',
        previewSequence: 0,
        preview: null,
        overlayElement: overlayElement,
        sourceElement: sourceElement,
        summaryElement: summaryElement,
        bodyElement: bodyElement,
        statusElement: statusElement,
        cancelElement: cancelElement,
        saveElement: saveElement,
        nameInputElement: null,
        typedName: '',
        openerElement: openerElement,
        controls: [],
        rowsByObject: new Map(),
        fieldListsByObject: new Map(),
        filteredFieldListsByObject: new Map(),
        toolbar: toolbar.toolbar,
        frameControls: [
            { key: 'frame:close', element: closeElement },
            { key: 'frame:cancel', element: cancelElement },
            { key: 'frame:save', element: saveElement }
        ]
    };

    closeElement.addEventListener('click', function () { closeCustomTreecipeDialog(true); });
    cancelElement.addEventListener('click', function () { closeCustomTreecipeDialog(true); });
    saveElement.addEventListener('click', function () {
        if (!customTreecipeDialog || saveElement.disabled) { return; }
        customTreecipeDialog.step = 'save';
        drawCustomTreecipeDialog();
    });

    dialogElement.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            if (typeof event.preventDefault === 'function') { event.preventDefault(); }
            closeCustomTreecipeDialog(true);
            return;
        }
        if (event.key !== 'Tab' || !customTreecipeDialog) { return; }
        const enabledElements = [customTreecipeDialog.frameControls[0]].concat(customTreecipeDialog.toolbar.controls, customTreecipeDialog.controls, customTreecipeDialog.frameControls.slice(1))
            .map(function (control) { return control.element; })
            .filter(function (element) { return !element.disabled && !element.classList.contains('hidden'); });
        if (enabledElements.length === 0) { return; }
        const currentIndex = enabledElements.indexOf(document.activeElement as HTMLButtonElement);
        const nextIndex = event.shiftKey
            ? (currentIndex <= 0 ? enabledElements.length - 1 : currentIndex - 1)
            : (currentIndex === -1 || currentIndex === enabledElements.length - 1 ? 0 : currentIndex + 1);
        if (typeof event.preventDefault === 'function') { event.preventDefault(); }
        focusElement(enabledElements[nextIndex]);
    });

    [cockpitBodyElement, cockpitMetaElement, loadStatusElement].forEach(function (backgroundElement) {
        if (backgroundElement) { backgroundElement.setAttribute('inert', ''); }
    });

    if (!isMotionReduced()) { dialogElement.classList.add('motionReveal'); }
    cockpitDialogHostElement.appendChild(overlayElement);

    drawCustomTreecipeDialog();
    postCustomTreecipePreview();
    focusElement(closeElement);

}

export function closeCustomTreecipeDialog(isFocusReturned: boolean): void {

    if (!customTreecipeDialog) { return; }

    const openerElement = customTreecipeDialog.openerElement;
    cockpitDialogHostElement.textContent = '';
    customTreecipeDialog = null;

    [cockpitBodyElement, cockpitMetaElement, loadStatusElement].forEach(function (backgroundElement) {
        if (backgroundElement) { backgroundElement.removeAttribute('inert'); }
    });

    if (isFocusReturned && openerElement) { focusElement(openerElement); }

}

/*
    The toolbar (#711): a search over object and field API names, which changes only what is shown,
    and bulk ✕ and ↺ that change the same removals a row's ✕ and ↺ do, over what the search shows.
*/
function buildToolbar(): { element: HTMLElement; toolbar: ICustomTreecipeToolbar } {

    const toolbarElement = createElement('div', 'customTreecipeToolbar');
    const searchElement = createElement('input', 'customTreecipeSearch');
    searchElement.setAttribute('type', 'search');
    searchElement.setAttribute('maxlength', '80');
    searchElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_SEARCH_LABEL);
    searchElement.setAttribute('placeholder', RECIPE_COCKPIT_CUSTOM_TREECIPE_SEARCH_PLACEHOLDER);
    searchElement.addEventListener('input', function () {
        if (!customTreecipeDialog) { return; }
        customTreecipeDialog.searchText = searchElement.value;
        customTreecipeDialog.searchToggledObjects.clear();
        drawCustomTreecipeDialog();
    });
    searchElement.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && typeof event.preventDefault === 'function') { event.preventDefault(); }
        // Escape EMPTIES A SEARCH BEFORE IT CLOSES THE MODAL, SO CLEARING THE BOX NEVER LOSES THE READER'S REMOVALS
        if (event.key === 'Escape' && searchElement.value !== '' && customTreecipeDialog) {
            if (typeof event.preventDefault === 'function') { event.preventDefault(); }
            event.stopPropagation();
            searchElement.value = '';
            customTreecipeDialog.searchText = '';
            customTreecipeDialog.searchToggledObjects.clear();
            drawCustomTreecipeDialog();
        }
    });

    const deselectObjectsElement = createButton('secondary', 'customTreecipeDeselectObjects', RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_OBJECTS_LABEL, 'compact');
    deselectObjectsElement.addEventListener('click', function () {
        if (!customTreecipeDialog || deselectObjectsElement.disabled) { return; }
        const objectApiNames = listDeselectableObjectApiNames(customTreecipeDialog);
        changeRemoval(function (dialog) {
            objectApiNames.forEach(function (objectApiName) {
                dialog.removedObjects.add(objectApiName);
                dialog.outOfRunObjects.delete(objectApiName);
            });
        });
    });

    const deselectFieldsElement = createButton('secondary', 'customTreecipeDeselectFields', RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_LABEL, 'compact');
    deselectFieldsElement.addEventListener('click', function () {
        if (!customTreecipeDialog || deselectFieldsElement.disabled) { return; }
        customTreecipeDialog.isEveryFieldRemovalAsked = true;
        drawCustomTreecipeDialog();
        // THE QUESTION OPENS AT THE TOP OF A BODY THE READER MAY HAVE SCROLLED: FOCUS SCROLLS IT INTO VIEW
        const keepControl = customTreecipeDialog.controls.find(function (control) { return control.key === 'everyField:keep'; });
        if (keepControl) { focusElement(keepControl.element); }
    });

    const restoreAllElement = createButton('secondary', 'customTreecipeRestoreAll', RECIPE_COCKPIT_CUSTOM_TREECIPE_RESTORE_ALL_LABEL, 'compact');
    restoreAllElement.addEventListener('click', function () {
        if (!customTreecipeDialog || restoreAllElement.disabled) { return; }
        changeRemoval(function (dialog) {
            dialog.removedObjects.clear();
            dialog.removedWithByObject.clear();
            dialog.removedFields.clear();
            dialog.isRootRemovalAsked = false;
            dialog.isEveryFieldRemovalAsked = false;
        });
    });

    const hideRemovedCheck = buildHideRemovedCheck(function () {
        if (!customTreecipeDialog) { return; }
        customTreecipeDialog.isRemovedHidden = !customTreecipeDialog.isRemovedHidden;
        drawCustomTreecipeDialog();
    });

    [searchElement, deselectObjectsElement, deselectFieldsElement, restoreAllElement, hideRemovedCheck.element].forEach(function (element) { toolbarElement.appendChild(element); });

    return {
        element: toolbarElement,
        toolbar: {
            searchElement: searchElement,
            deselectObjectsElement: deselectObjectsElement,
            deselectFieldsElement: deselectFieldsElement,
            restoreAllElement: restoreAllElement,
            hideRemovedCheck: hideRemovedCheck,
            controls: [
                { key: 'toolbar:search', element: searchElement },
                { key: 'toolbar:deselectObjects', element: deselectObjectsElement },
                { key: 'toolbar:deselectFields', element: deselectFieldsElement },
                { key: 'toolbar:restoreAll', element: restoreAllElement },
                { key: 'toolbar:hideRemoved', element: hideRemovedCheck.checkElement }
            ]
        }
    };

}

function readSearchText(dialog: ICustomTreecipeDialog): string {
    return dialog.searchText.trim().toLowerCase();
}

function listShownObjects(dialog: ICustomTreecipeDialog): IShownObject[] {

    const searchText = readSearchText(dialog);
    const shownObjects: IShownObject[] = [];

    if (isRemovedHiddenNow(dialog.isRemovedHidden, searchText)) {
        dialog.objects.forEach(function (dialogObject) {
            if (isObjectRemoved(dialog, dialogObject.objectApiName)) { return; }
            const removedFields = removedFieldsOf(dialog, dialogObject.objectApiName);
            shownObjects.push({
                dialogObject: dialogObject,
                shownFields: removedFields.size === 0 ? dialogObject.fields : dialogObject.fields.filter(function (field) { return !removedFields.has(field.fieldApiName); }),
                isShownByFieldsOnly: false,
                isEveryFieldMatched: true
            });
        });
        return shownObjects;
    }

    dialog.objects.forEach(function (dialogObject) {
        if (searchText === '' || dialogObject.objectApiName.toLowerCase().indexOf(searchText) !== -1) {
            shownObjects.push({ dialogObject: dialogObject, shownFields: dialogObject.fields, isShownByFieldsOnly: false, isEveryFieldMatched: true });
            return;
        }
        const matchingFields = dialogObject.fields.filter(function (field) { return field.fieldApiName.toLowerCase().indexOf(searchText) !== -1; });
        if (matchingFields.length > 0) {
            shownObjects.push({ dialogObject: dialogObject, shownFields: matchingFields, isShownByFieldsOnly: true, isEveryFieldMatched: matchingFields.length === dialogObject.fields.length });
        }
    });

    return shownObjects;

}

function isObjectRemoved(dialog: ICustomTreecipeDialog, objectApiName: string): boolean {
    return dialog.removedObjects.has(objectApiName) || (!!dialog.preview && dialog.preview.removedByObject.has(objectApiName));
}

// OPEN WHEN THE READER OPENED IT, OR WHEN THE SEARCH SHOWS IT FOR ITS FIELDS; A CHEVRON CLICKED DURING A SEARCH TURNS THAT OVER UNTIL THE NEXT KEYSTROKE
function isFieldListShown(dialog: ICustomTreecipeDialog, shownObject: IShownObject): boolean {
    const objectApiName = shownObject.dialogObject.objectApiName;
    const openedObjects = isObjectRemoved(dialog, objectApiName) ? dialog.openedRemovedObjects : dialog.expandedObjects;
    if (readSearchText(dialog) === '') { return openedObjects.has(objectApiName); }
    const isOpenForSearch = openedObjects.has(objectApiName) || shownObject.isShownByFieldsOnly;
    return dialog.searchToggledObjects.has(objectApiName) ? !isOpenForSearch : isOpenForSearch;
}

// EVERY SHOWN OBJECT BUT THE ROOT THAT IS STILL KEPT: ONE THE CASCADE TOOK STAYS THE CASCADE'S, SO ↺ ON ITS PARENT STILL BRINGS IT BACK
function listDeselectableObjectApiNames(dialog: ICustomTreecipeDialog): string[] {
    const rootObjectApiName = dialog.objects.length > 0 ? dialog.objects[0].objectApiName : null;
    return listShownObjects(dialog)
        .map(function (shownObject) { return shownObject.dialogObject.objectApiName; })
        .filter(function (objectApiName) { return objectApiName !== rootObjectApiName && !isObjectRemoved(dialog, objectApiName); });
}

// A FIELD WHOSE ✕ IS ON: NOT REMOVED, NOT LOCKED BY THE CARD, NOT CUT WITH ITS PARENT
function isFieldRemovable(dialog: ICustomTreecipeDialog, objectApiName: string, fieldApiName: string): boolean {
    const preview = dialog.preview;
    const lockedFields = preview ? preview.lockedFieldsByObject.get(objectApiName) : undefined;
    return !removedFieldsOf(dialog, objectApiName).has(fieldApiName)
        && !(lockedFields && lockedFields.has(fieldApiName))
        && !(preview && preview.cutLookupKeys.has(objectApiName + '\n' + fieldApiName));
}

function listRemovableShownFieldApiNames(dialog: ICustomTreecipeDialog, shownObject: IShownObject): string[] {
    const objectApiName = shownObject.dialogObject.objectApiName;
    if (isObjectRemoved(dialog, objectApiName)) { return []; }
    return shownObject.shownFields
        .map(function (field) { return field.fieldApiName; })
        .filter(function (fieldApiName) { return isFieldRemovable(dialog, objectApiName, fieldApiName); });
}

function removeFields(dialog: ICustomTreecipeDialog, objectApiName: string, fieldApiNames: string[]): void {
    const removedFields = removedFieldsOf(dialog, objectApiName);
    fieldApiNames.forEach(function (fieldApiName) { removedFields.add(fieldApiName); });
    dialog.removedFields.set(objectApiName, removedFields);
}

function countRemovableShownFields(dialog: ICustomTreecipeDialog): number {
    return listShownObjects(dialog).reduce(function (total, shownObject) { return total + listRemovableShownFieldApiNames(dialog, shownObject).length; }, 0);
}

function buildEveryFieldConfirmation(dialog: ICustomTreecipeDialog): HTMLElement {

    const boxElement = createElement('div', 'customTreecipeAsk');
    boxElement.setAttribute('role', 'alert');
    const removableFieldCount = countRemovableShownFields(dialog);
    boxElement.appendChild(createElement('span', 'customTreecipeAskTitle', readSearchText(dialog) === '' ? RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_ASK_TITLE : RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_SHOWN_FIELDS_ASK_TITLE));
    boxElement.appendChild(createElement('span', '', 'Removes ' + removableFieldCount + ' field(s). ' + RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_ASK_NOTE));
    // AS THE ROOT'S OWN ✕ DOES, SAY SO WHEN THIS EMPTIES THE ROOT: ITS REMOVAL TAKES THE WHOLE TREE
    if (isRootEmptiedByEveryFieldRemoval(dialog)) {
        boxElement.appendChild(createElement('span', 'customTreecipeAskWarning', dialog.objects[0].objectApiName + RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_EMPTIES_ROOT_SUFFIX));
    }
    const actionsElement = createElement('div', 'customTreecipeAskActions');
    const keepElement = addControl(createButton('secondary', 'customTreecipeKeepFields', RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_KEEP_LABEL), 'everyField:keep');
    keepElement.addEventListener('click', function () {
        if (!customTreecipeDialog) { return; }
        customTreecipeDialog.isEveryFieldRemovalAsked = false;
        drawCustomTreecipeDialog();
    });
    const removeElement = addControl(createButton('secondary', 'customTreecipeRemoveFields', RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_CONFIRM_LABEL), 'everyField:remove');
    removeElement.disabled = removableFieldCount === 0;
    removeElement.addEventListener('click', function () {
        changeRemoval(function (changedDialog) {
            changedDialog.isEveryFieldRemovalAsked = false;
            listShownObjects(changedDialog).forEach(function (shownObject) {
                removeFields(changedDialog, shownObject.dialogObject.objectApiName, listRemovableShownFieldApiNames(changedDialog, shownObject));
            });
        });
    });
    actionsElement.appendChild(keepElement);
    actionsElement.appendChild(removeElement);
    boxElement.appendChild(actionsElement);
    return boxElement;

}

function isRootEmptiedByEveryFieldRemoval(dialog: ICustomTreecipeDialog): boolean {

    if (dialog.objects.length === 0 || isObjectRemoved(dialog, dialog.objects[0].objectApiName)) { return false; }
    const rootShownObject = listShownObjects(dialog).find(function (shownObject) { return shownObject.dialogObject === dialog.objects[0]; });
    if (!rootShownObject) { return false; }
    const rootObjectApiName = rootShownObject.dialogObject.objectApiName;
    const removableFieldApiNames = listRemovableShownFieldApiNames(dialog, rootShownObject);
    return rootShownObject.dialogObject.fields.every(function (field) {
        return removedFieldsOf(dialog, rootObjectApiName).has(field.fieldApiName) || removableFieldApiNames.indexOf(field.fieldApiName) !== -1;
    });

}

// WHAT "Hide removed" TAKES OFF THE LIST: EVERY REMOVED OBJECT, AND THE REMOVED FIELDS OF THE OBJECTS STILL LISTED
function countHiddenRemoved(dialog: ICustomTreecipeDialog): { objectCount: number; fieldCount: number } {
    let objectCount = 0;
    let fieldCount = 0;
    dialog.objects.forEach(function (dialogObject) {
        if (isObjectRemoved(dialog, dialogObject.objectApiName)) { objectCount += 1; return; }
        const removedFields = removedFieldsOf(dialog, dialogObject.objectApiName);
        fieldCount += dialogObject.fields.filter(function (field) { return removedFields.has(field.fieldApiName); }).length;
    });
    return { objectCount: objectCount, fieldCount: fieldCount };
}

function drawToolbar(dialog: ICustomTreecipeDialog): void {

    const toolbar = dialog.toolbar;
    const isSearching = readSearchText(dialog) !== '';
    toolbar.deselectObjectsElement.textContent = isSearching ? RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_SHOWN_OBJECTS_LABEL : RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_OBJECTS_LABEL;
    toolbar.deselectFieldsElement.textContent = isSearching ? RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_SHOWN_FIELDS_LABEL : RECIPE_COCKPIT_CUSTOM_TREECIPE_DESELECT_FIELDS_LABEL;
    // THE SAVE STEP IS ABOUT THE NAME: A SEARCH KEYSTROKE THERE WOULD REDRAW AND HAND FOCUS TO THE NAME BOX
    // THE SAME WHILE A BRANCH'S REMOVAL IS READ (#768): THERE IS NOTHING TO SEARCH OR REMOVE YET
    const isSaveStep = dialog.step === 'save' || dialog.pendingHostStart !== null;
    toolbar.searchElement.disabled = isSaveStep;
    toolbar.deselectObjectsElement.disabled = isSaveStep || listDeselectableObjectApiNames(dialog).length === 0;
    // UNTIL THE HOST'S FIRST PREVIEW, THE PANEL DOES NOT KNOW WHICH FIELDS ARE LOCKED
    toolbar.deselectFieldsElement.disabled = isSaveStep || !dialog.preview || dialog.isEveryFieldRemovalAsked || countRemovableShownFields(dialog) === 0;
    toolbar.restoreAllElement.disabled = isSaveStep || !hasRemovals(dialog);
    drawHideRemovedCheck(toolbar.hideRemovedCheck, dialog.isRemovedHidden, isSearching, countHiddenRemoved(dialog), isSaveStep);

}

function buildRemovalMessage(dialog: ICustomTreecipeDialog): Record<string, unknown> {

    const removedFields: Array<{ objectApiName: string; fieldApiName: string }> = [];
    dialog.removedFields.forEach(function (fieldApiNames, objectApiName) {
        fieldApiNames.forEach(function (fieldApiName) { removedFields.push({ objectApiName: objectApiName, fieldApiName: fieldApiName }); });
    });

    return {
        treeKey: dialog.tree.treeKey,
        renderSequence: renderedSequence,
        removedObjectApiNames: Array.from(dialog.removedObjects),
        removedFields: removedFields,
        outOfRunObjectApiNames: Array.from(dialog.outOfRunObjects)
    };

}

function postCustomTreecipePreview(): void {

    if (!customTreecipeDialog) { return; }
    customTreecipeDialog.previewSequence += 1;
    // FROM A BRANCH OR LOADED RECORDS, THE FIRST POST NAMES THE START (A BRANCH BY ITS INDEX) AND NO OBJECT: THE HOST ANSWERS WHAT IT LEAVES OUT
    const hostStart = customTreecipeDialog.pendingHostStart;
    const message = hostStart === null
        ? buildRemovalMessage(customTreecipeDialog)
        : hostStart === 'loadedRecords'
            ? { treeKey: customTreecipeDialog.tree.treeKey, renderSequence: renderedSequence }
            : { treeKey: customTreecipeDialog.tree.treeKey, renderSequence: renderedSequence, branchIndex: hostStart };
    message.command = hostStart === null ? 'previewCustomTreecipe' : hostStart === 'loadedRecords' ? 'previewCustomTreecipeFromLoadedRecords' : 'previewCustomTreecipeFromBranch';
    message.previewSequence = customTreecipeDialog.previewSequence;
    vscodeApi.postMessage(message);

}

// A CHANGE IS DRAWN AT ONCE FROM WHAT THE READER DID, AND AGAIN WHEN THE HOST'S CASCADE COMES BACK
function changeRemoval(applyChange: (dialog: ICustomTreecipeDialog) => void): void {

    if (!customTreecipeDialog) { return; }
    customTreecipeDialog.restoredAlongNote = '';
    customTreecipeDialog.branchStartNote = '';
    // A QUESTION ABOUT AN OBJECT'S CHILDREN WAS PLANNED FROM THE REMOVALS AS THEY WERE: ANY OTHER CHANGE DROPS IT
    customTreecipeDialog.childrenAsk = null;
    applyChange(customTreecipeDialog);
    drawCustomTreecipeDialog();
    postCustomTreecipePreview();

}

function readExclusions(candidate: unknown): IExclusion[] {

    if (!Array.isArray(candidate)) { return []; }
    return candidate.filter(function (exclusion): exclusion is IExclusion {
        return !!exclusion && typeof exclusion.objectApiName === 'string' && typeof exclusion.kind === 'string';
    });

}

// THE HOST'S ANSWER FOR THE LATEST CHANGE ON THE MODEL ON SCREEN; AN OLDER ONE IS DROPPED
export function renderCustomTreecipePreview(hostMessage: ICustomTreecipePreviewMessage): void {

    const dialog = customTreecipeDialog;
    if (!dialog || hostMessage.renderSequence !== renderedSequence || hostMessage.treeKey !== dialog.tree.treeKey || hostMessage.previewSequence !== dialog.previewSequence) { return; }

    // THE LOADED RECORDS ARE NO LONGER HELD (#803): THE HOST'S WARNING SAYS WHY, AND NO MODAL IS LEFT OPEN WITH NOTHING REMOVED
    if (dialog.pendingHostStart === 'loadedRecords' && hostMessage.isStartRefused === true) {
        closeCustomTreecipeDialog(true);
        return;
    }

    // THE START'S REMOVAL BECOMES THE READER'S OWN, ONCE: FROM HERE ✕, ↺, SEARCH AND THE BULK BUTTONS WORK ON IT AS ON ANY OTHER
    if (dialog.pendingHostStart !== null) {
        const branchStart = readBranchStart(hostMessage.branchStart, dialog.objects);
        const isLoadedRecordsStart = dialog.pendingHostStart === 'loadedRecords';
        dialog.pendingHostStart = null;
        dialog.removedObjects = branchStart.removedObjects;
        dialog.removedWithByObject.clear();
        dialog.removedFields = branchStart.removedFields;
        dialog.branchStartNote = branchStart.removedFields.size === 0 ? ''
            : isLoadedRecordsStart
                ? RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_EMPTY_FIELDS_NOTE_PREFIX + branchStart.emptyFieldOrgLabel + RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_EMPTY_FIELDS_NOTE_SUFFIX
                : RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_PREFIX + branchStart.emptyFieldOrgLabel + RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_SUFFIX;
        // WHERE THE START CAME FROM STAYS IN THE HEADER FOR THE MODAL'S LIFE: THE COUNTS THE SAVE WRITES COME FROM THE SAME LOAD
        if (isLoadedRecordsStart) {
            dialog.sourceElement.textContent = 'From ' + dialog.tree.folderName + '. ' + RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SOURCE_NOTE
                + (branchStart.sampledRecordCount > 0 ? ' ' + RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SAMPLE_NOTE_PREFIX + branchStart.sampledRecordCount + RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_SAMPLE_NOTE_SUFFIX : '');
        }
        dialog.noRecordObjects = branchStart.noRecordObjects;
        dialog.noRecordOrgLabel = branchStart.noRecordOrgLabel;
        // THE FIRST KEPT OBJECT AFTER THE ROOT OPENS, AS THE SECOND OBJECT DOES WITH NOTHING REMOVED
        const firstKeptObject = dialog.objects.slice(1).find(function (dialogObject) { return !branchStart.removedObjects.has(dialogObject.objectApiName); });
        dialog.expandedObjects = new Set(firstKeptObject ? [firstKeptObject.objectApiName] : []);
    }

    const removedByObject = new Map<string, IExclusion>();
    readExclusions(hostMessage.objectSelection && hostMessage.objectSelection.exclusions).forEach(function (exclusion) { removedByObject.set(exclusion.objectApiName, exclusion); });
    const outOfRunByObject = new Map<string, IExclusion>();
    readExclusions(hostMessage.outOfRunExclusions).forEach(function (exclusion) { outOfRunByObject.set(exclusion.objectApiName, exclusion); });

    const cutLookupKeys = new Set<string>();
    const disabledLookups = hostMessage.objectSelection && hostMessage.objectSelection.disabledLookups;
    if (Array.isArray(disabledLookups)) {
        disabledLookups.forEach(function (disabledLookup) {
            if (disabledLookup && typeof disabledLookup.objectApiName === 'string' && typeof disabledLookup.fieldApiName === 'string') {
                cutLookupKeys.add(disabledLookup.objectApiName + '\n' + disabledLookup.fieldApiName);
            }
        });
    }

    const requiredCutLookupKeys = new Set<string>();
    if (Array.isArray(hostMessage.requiredCutLookups)) {
        hostMessage.requiredCutLookups.forEach(function (requiredCutLookup: unknown) {
            const lookup = requiredCutLookup as { objectApiName?: unknown; fieldApiName?: unknown } | null;
            if (lookup && typeof lookup.objectApiName === 'string' && typeof lookup.fieldApiName === 'string' && cutLookupKeys.has(lookup.objectApiName + '\n' + lookup.fieldApiName)) {
                requiredCutLookupKeys.add(lookup.objectApiName + '\n' + lookup.fieldApiName);
            }
        });
    }

    const lockedFieldsByObject = new Map<string, Map<string, string>>();
    const fieldSelectionObjects = hostMessage.fieldSelection && hostMessage.fieldSelection.objects;
    if (Array.isArray(fieldSelectionObjects)) {
        fieldSelectionObjects.forEach(function (objectFieldSelection) {
            if (!objectFieldSelection || typeof objectFieldSelection.objectApiName !== 'string' || !Array.isArray(objectFieldSelection.lockedFields)) { return; }
            const lockedFields = lockedFieldsByObject.get(objectFieldSelection.objectApiName) || new Map<string, string>();
            (objectFieldSelection.lockedFields as unknown[]).forEach(function (lockedField) {
                const field = lockedField as ILockedField;
                if (field && typeof field.fieldApiName === 'string' && typeof field.reason === 'string') { lockedFields.set(field.fieldApiName, field.reason); }
            });
            lockedFieldsByObject.set(objectFieldSelection.objectApiName, lockedFields);
        });
    }

    dialog.preview = {
        removedByObject: removedByObject,
        outOfRunByObject: outOfRunByObject,
        cutLookupKeys: cutLookupKeys,
        requiredCutLookupKeys: requiredCutLookupKeys,
        lockedFieldsByObject: lockedFieldsByObject,
        keptObjectCount: typeof hostMessage.keptObjectCount === 'number' ? hostMessage.keptObjectCount : dialog.objects.length,
        objectCount: typeof hostMessage.objectCount === 'number' ? hostMessage.objectCount : dialog.objects.length,
        folderName: typeof hostMessage.folderName === 'string' ? hostMessage.folderName : null,
        refusal: typeof hostMessage.refusal === 'string' ? hostMessage.refusal : null
    };

    drawCustomTreecipeDialog();

}

function buildGlyph(className: string, pathData: string, transform?: string): SVGSVGElement {

    const glyphElement = document.createElementNS(SVG_NAMESPACE, 'svg');
    const pathElement = document.createElementNS(SVG_NAMESPACE, 'path');
    glyphElement.setAttribute('class', className);
    glyphElement.setAttribute('viewBox', RECIPE_COCKPIT_TREE_GLYPH_VIEW_BOX);
    glyphElement.setAttribute('aria-hidden', 'true');
    glyphElement.setAttribute('focusable', 'false');
    pathElement.setAttribute('d', pathData);
    if (transform) { pathElement.setAttribute('transform', transform); }
    glyphElement.appendChild(pathElement);
    return glyphElement;

}

// A CONTROL OF THE BODY, KEPT IN TAB ORDER UNDER ITS KEY
function addControl<ControlElement extends HTMLButtonElement | HTMLInputElement>(element: ControlElement, key: string): ControlElement {
    if (customTreecipeDialog) { customTreecipeDialog.controls.push({ key: key, element: element }); }
    return element;
}

function buildRoundButton(className: string, symbol: string, label: string, key: string, onClick: () => void): HTMLButtonElement {

    const buttonElement = createButton('icon', className, symbol);
    buttonElement.setAttribute('aria-label', label);
    buttonElement.setAttribute('title', label);
    buttonElement.addEventListener('click', onClick);
    return addControl(buttonElement, key);

}

function removedFieldsOf(dialog: ICustomTreecipeDialog, objectApiName: string): Set<string> {
    return dialog.removedFields.get(objectApiName) || new Set<string>();
}

function describeRemoval(exclusion: IExclusion): string {

    if (exclusion.kind === 'excluded') { return RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_TEXT; }
    if (exclusion.kind === 'noFieldsSelected') { return RECIPE_COCKPIT_CUSTOM_TREECIPE_EVERY_FIELD_REMOVED_TEXT; }
    if (exclusion.removedLookupFieldApiName) { return RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_WITH_PREFIX + exclusion.objectApiName + '.' + exclusion.removedLookupFieldApiName; }
    return RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_WITH_PREFIX + (exclusion.excludedParentObjectApiName || '');

}

function describeOutOfRun(exclusion: IExclusion): string {
    return exclusion.kind === 'excluded' ? RECIPE_COCKPIT_CUSTOM_TREECIPE_OUT_OF_RUN_TEXT : RECIPE_COCKPIT_CUSTOM_TREECIPE_OUT_OF_RUN_WITH_PREFIX + (exclusion.excludedParentObjectApiName || '');
}

// ✕ ON THE ROOT ASKS FIRST: WITHOUT IT NOTHING IS LEFT
function removeObject(objectApiName: string): void {

    if (!customTreecipeDialog) { return; }
    if (customTreecipeDialog.objects.length > 0 && customTreecipeDialog.objects[0].objectApiName === objectApiName) {
        customTreecipeDialog.isRootRemovalAsked = true;
        drawCustomTreecipeDialog();
        return;
    }
    // THE HOST SAYS WHICH CHILDREN THIS WOULD LEAVE WITH NO KEPT PARENT (#840); WITH NONE, ITS ANSWER REMOVES THE OBJECT AT ONCE
    customTreecipeDialog.offerSequence += 1;
    customTreecipeDialog.childrenAsk = { objectApiName: objectApiName, offerSequence: customTreecipeDialog.offerSequence, choice: null };
    postChildrenAsk(buildRemovalMessage(customTreecipeDialog), customTreecipeDialog.childrenAsk);
    drawCustomTreecipeDialog();

}

// THE QUESTION BOX IS GONE ONCE ANSWERED: FOCUS GOES BACK TO THE OBJECT IT WAS ABOUT, OR TO THE SEARCH BOX WHEN "Hide removed" TOOK ITS ROW OFF THE LIST
function focusObjectRow(objectApiName: string): void {
    if (!customTreecipeDialog) { return; }
    const rowControl = customTreecipeDialog.controls.find(function (control) { return !control.element.disabled && control.key.split(':')[1] === objectApiName; });
    focusWithoutScrolling(rowControl ? rowControl.element : customTreecipeDialog.toolbar.searchElement);
}

function applyObjectRemoval(objectApiName: string, alsoRemovedObjectApiNames: string[]): void {

    changeRemoval(function (dialog) {
        // A CHILD REMOVED ON ITS OWN SINCE AN EARLIER QUESTION NO LONGER COMES BACK WITH THAT QUESTION'S OBJECT
        dialog.removedWithByObject.delete(objectApiName);
        dialog.removedWithByObject.forEach(function (childObjectApiNames, parentObjectApiName) {
            dialog.removedWithByObject.set(parentObjectApiName, childObjectApiNames.filter(function (childObjectApiName) { return childObjectApiName !== objectApiName; }));
        });
        [objectApiName].concat(alsoRemovedObjectApiNames).forEach(function (removedObjectApiName) {
            dialog.removedObjects.add(removedObjectApiName);
            dialog.outOfRunObjects.delete(removedObjectApiName);
        });
        if (alsoRemovedObjectApiNames.length > 0) { dialog.removedWithByObject.set(objectApiName, alsoRemovedObjectApiNames); }
    });

}

// THE HOST'S ANSWER TO A ✕: NO CHILD TO ASK ABOUT REMOVES THE OBJECT, ELSE THE QUESTION OPENS AT THE TOP OF THE LIST
export function renderCustomTreecipeChildren(hostMessage: { renderSequence?: unknown; treeKey?: unknown; objectApiName?: unknown; offerSequence?: unknown; candidates?: unknown }): void {

    const dialog = customTreecipeDialog;
    if (!dialog || !dialog.childrenAsk || dialog.childrenAsk.choice || hostMessage.renderSequence !== renderedSequence) { return; }

    const childrenAsk = dialog.childrenAsk;
    const candidates = readChildrenOffer(hostMessage, childrenAsk, dialog.tree.treeKey);
    if (candidates === null) { return; }
    if (candidates.length === 0) {
        applyObjectRemoval(childrenAsk.objectApiName, []);
        return;
    }

    const focusCheck = function (checkIndex: number) {
        drawCustomTreecipeDialog();
        const checkElements = childrenAsk.choice ? childrenAsk.choice.listCheckElements() : [];
        if (checkElements[checkIndex]) { focusElement(checkElements[checkIndex]); }
    };
    openChildrenChoice(childrenAsk, candidates, focusCheck);
    focusCheck(0);

}

/*
    One object row: ✕ (or the ↺ that undoes what removed it), the chain link, the chevron, the name
    with its lookups and what happened to it, and its kept field count. A row removed by its own
    lookup or fields has its ↺ here, since its fields are folded away.
*/
function buildObjectRow(dialog: ICustomTreecipeDialog, shownObject: IShownObject, isListShown: boolean): HTMLElement {

    const dialogObject = shownObject.dialogObject;
    const objectApiName = dialogObject.objectApiName;
    const removal = dialog.preview ? dialog.preview.removedByObject.get(objectApiName) : undefined;
    const outOfRun = !removal && dialog.preview ? dialog.preview.outOfRunByObject.get(objectApiName) : undefined;
    const isDirectlyRemoved = dialog.removedObjects.has(objectApiName);
    // A TWO-LINE ROW HEADER (#558): LINE 1 ✕, 🔗, ›, THE NAME AND ITS COUNT; LINE 2 ITS LOOKUPS AND WHAT HAPPENED TO IT. THE › SITS BESIDE THE CHAIN, AS #677 ASKED
    const rowElement = createElement('div', 'customTreecipeObject sdtRowHeader' + (removal || isDirectlyRemoved ? ' isRemoved' : outOfRun ? ' isOutOfRun' : ''));
    const primaryElement = createElement('div', 'sdtRowHeaderPrimary customTreecipeObjectPrimary');
    const detailElement = createElement('div', 'sdtRowHeaderDetail customTreecipeObjectDetail');
    rowElement.appendChild(primaryElement);

    if (isDirectlyRemoved) {
        primaryElement.appendChild(buildRoundButton('customTreecipeRestore', '↺', 'Restore ' + objectApiName, 'object:' + objectApiName, function () {
            changeRemoval(function (changedDialog) { restoreObjectWithChildren(changedDialog.removedObjects, changedDialog.removedWithByObject, objectApiName); });
        }));
    } else if (removal && removal.removedLookupFieldApiName) {
        const lookupFieldApiName = removal.removedLookupFieldApiName;
        primaryElement.appendChild(buildRoundButton('customTreecipeRestore', '↺', 'Restore ' + objectApiName + '.' + lookupFieldApiName, 'object:' + objectApiName, function () {
            changeRemoval(function (changedDialog) { removedFieldsOf(changedDialog, objectApiName).delete(lookupFieldApiName); });
        }));
    } else if (removal && removal.kind === 'noFieldsSelected') {
        primaryElement.appendChild(buildRoundButton('customTreecipeRestore', '↺', 'Restore every field of ' + objectApiName, 'object:' + objectApiName, function () {
            changeRemoval(function (changedDialog) { changedDialog.removedFields.delete(objectApiName); });
        }));
    } else if (removal) {
        primaryElement.appendChild(createElement('span', 'customTreecipeSlot'));
    } else {
        primaryElement.appendChild(buildRoundButton('customTreecipeRemove', '✕', 'Remove ' + objectApiName + ' from the new recipe', 'object:' + objectApiName, function () { removeObject(objectApiName); }));
    }

    const isOutDirectly = dialog.outOfRunObjects.has(objectApiName);
    const chainElement = createButton('icon', 'customTreecipeChain');
    const chainLabel = isOutDirectly ? objectApiName + ': left out of a run. Click to include it' : objectApiName + ': included in a run. Click to leave it out';
    chainElement.setAttribute('aria-label', chainLabel);
    chainElement.setAttribute('title', chainLabel);
    chainElement.setAttribute('aria-pressed', isOutDirectly || outOfRun ? 'false' : 'true');
    chainElement.disabled = !!removal || isDirectlyRemoved || (!!outOfRun && !isOutDirectly);
    chainElement.appendChild(buildGlyph('treeGlyph', isOutDirectly || outOfRun || removal || isDirectlyRemoved ? RECIPE_COCKPIT_TREE_BROKEN_GLYPH_PATH : RECIPE_COCKPIT_TREE_LINKED_GLYPH_PATH, RECIPE_COCKPIT_TREE_GLYPH_TRANSFORM));
    chainElement.addEventListener('click', function () {
        changeRemoval(function (changedDialog) {
            if (isOutDirectly) { changedDialog.outOfRunObjects.delete(objectApiName); } else { changedDialog.outOfRunObjects.add(objectApiName); }
        });
    });
    primaryElement.appendChild(addControl(chainElement, 'chain:' + objectApiName));

    const isExpanded = isListShown;
    const chevronElement = createButton('icon', 'customTreecipeChevron' + (isExpanded ? ' isExpanded' : ''));
    const chevronLabel = (isExpanded ? 'Hide' : 'Show') + ' the fields of ' + objectApiName;
    chevronElement.setAttribute('aria-label', chevronLabel);
    chevronElement.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');
    chevronElement.appendChild(buildGlyph('customTreecipeChevronGlyph', RECIPE_COCKPIT_TOGGLE_COLLAPSED_GLYPH_PATH));
    chevronElement.addEventListener('click', function () {
        if (!customTreecipeDialog) { return; }
        const openedObjects = isObjectRemoved(customTreecipeDialog, objectApiName) ? customTreecipeDialog.openedRemovedObjects : customTreecipeDialog.expandedObjects;
        const toggledObjects = readSearchText(customTreecipeDialog) === '' ? openedObjects : customTreecipeDialog.searchToggledObjects;
        if (toggledObjects.has(objectApiName)) { toggledObjects.delete(objectApiName); } else { toggledObjects.add(objectApiName); }
        drawCustomTreecipeDialog();
    });
    primaryElement.appendChild(addControl(chevronElement, 'chevron:' + objectApiName));

    primaryElement.appendChild(createElement('span', 'customTreecipeObjectName', objectApiName));

    const keptFieldCount = removal || isDirectlyRemoved ? 0 : countKeptFields(dialog, dialogObject);
    primaryElement.appendChild(createElement('span', 'customTreecipeFieldCount muted', keptFieldCount + ' of ' + dialogObject.fields.length + ' fields'));

    // THE ROW'S BULK ✕ FOR ITS OPEN LIST (#711), LAST ON LINE 1 AS #558 PUTS A ROW'S ACTIONS: NO QUESTION, SINCE ONE ↺ ON THE OBJECT UNDOES IT
    if (isListShown && !removal && !isDirectlyRemoved) {
        const removableFieldApiNames = listRemovableShownFieldApiNames(dialog, shownObject);
        const removeEveryElement = addControl(createButton('secondary', 'customTreecipeRemoveEveryField', describeRemoveEveryField(shownObject), 'compact'), 'fields:' + objectApiName);
        removeEveryElement.disabled = !dialog.preview || removableFieldApiNames.length === 0;
        removeEveryElement.addEventListener('click', function () {
            changeRemoval(function (changedDialog) { removeFields(changedDialog, objectApiName, removableFieldApiNames); });
        });
        primaryElement.appendChild(removeEveryElement);
    }

    if (dialogObject.parentLookups.length > 0) {
        detailElement.appendChild(createElement('span', 'customTreecipeLookups muted', dialogObject.parentLookups.map(function (lookup) { return lookup.fieldApiName + ' → ' + lookup.parentObjectApiName; }).join(', ')));
    }
    if (removal || isDirectlyRemoved) {
        detailElement.appendChild(createElement('span', 'customTreecipeState', removal ? describeRemoval(removal) : RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_TEXT));
    } else if (outOfRun) {
        detailElement.appendChild(createElement('span', 'customTreecipeState', describeOutOfRun(outOfRun)));
    }
    // KEPT WHILE A PARENT IT LOOKS UP IS REMOVED (#840): SAID ON THE ROW, WITH THE WARNING WHEN A RECORD CANNOT BE SAVED WITHOUT THAT PARENT
    if (!removal && !isDirectlyRemoved) {
        const cutLookups = listCutLookups(dialog, dialogObject);
        if (cutLookups.length > 0) {
            detailElement.appendChild(createElement('span', 'customTreecipeState customTreecipeKeptWithout',
                RECIPE_COCKPIT_CUSTOM_TREECIPE_KEPT_WITHOUT_PREFIX + cutLookups.map(function (lookup) { return lookup.fieldApiName + ' → ' + lookup.parentObjectApiName; }).join(', ')));
        }
        cutLookups.filter(function (lookup) { return isRequiredCutLookup(dialog, objectApiName, lookup.fieldApiName); }).forEach(function (lookup) {
            detailElement.appendChild(createElement('span', 'customTreecipeAskWarning', describeRequiredLookup(lookup)));
        });
    }
    // KEPT, AND EMPTY IN THE ORG THE BRANCH WAS COUNTED IN (#768): SAID, NOT REMOVED
    if (!removal && !isDirectlyRemoved && dialog.noRecordObjects.has(objectApiName)) {
        detailElement.appendChild(createElement('span', 'customTreecipeNoRecords muted', RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX + dialog.noRecordOrgLabel));
    }
    if (detailElement.children.length > 0) { rowElement.appendChild(detailElement); }

    return rowElement;

}

function listCutLookups(dialog: ICustomTreecipeDialog, dialogObject: IDialogObject): Array<{ fieldApiName: string; parentObjectApiName: string }> {
    const preview = dialog.preview;
    return preview ? dialogObject.parentLookups.filter(function (lookup) { return preview.cutLookupKeys.has(dialogObject.objectApiName + '\n' + lookup.fieldApiName); }) : [];
}

function isRequiredCutLookup(dialog: ICustomTreecipeDialog, objectApiName: string, fieldApiName: string): boolean {
    return !!dialog.preview && dialog.preview.requiredCutLookupKeys.has(objectApiName + '\n' + fieldApiName);
}

function describeRemoveEveryField(shownObject: IShownObject): string {
    const prefix = shownObject.isEveryFieldMatched ? RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVE_EVERY_FIELD_PREFIX : RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVE_SHOWN_FIELDS_PREFIX;
    return prefix + shownObject.dialogObject.objectApiName;
}

function countKeptFields(dialog: ICustomTreecipeDialog, dialogObject: IDialogObject): number {

    const removedFields = removedFieldsOf(dialog, dialogObject.objectApiName);
    return dialogObject.fields.filter(function (field) {
        return !removedFields.has(field.fieldApiName) && !(dialog.preview && dialog.preview.cutLookupKeys.has(dialogObject.objectApiName + '\n' + field.fieldApiName));
    }).length;

}

/*
    How tall a field list not yet drawn is (#693): its field count rounded up to one of these, each a
    rule in CustomTreecipeDialog.css at 2.35rem a row: a one-line field row's 1.7rem ✕, its 0.25rem
    padding above and below, and the 0.15rem gap to the next. A class,
    since the panel sets no inline style; one height for every list would move the scroll bar under
    the reader, and one at most twice too tall does not.
*/
const CUSTOM_TREECIPE_FIELD_LIST_SIZE_FIELD_COUNTS = [8, 16, 32, 64, 128, 256, 512, 1024];

function customTreecipeFieldListSizeClassName(fieldCount: number): string {
    const sizeFieldCount = CUSTOM_TREECIPE_FIELD_LIST_SIZE_FIELD_COUNTS.find(function (candidate) { return fieldCount <= candidate; })
        || CUSTOM_TREECIPE_FIELD_LIST_SIZE_FIELD_COUNTS[CUSTOM_TREECIPE_FIELD_LIST_SIZE_FIELD_COUNTS.length - 1];
    return 'fieldCountUpTo' + sizeFieldCount;
}

// WHY A FIELD THE READER DID NOT REMOVE IS OUT OF THE NEW RECIPE: ITS OBJECT WENT, BY ITS OWN ✕ OR WITH WHAT IT LOOKS UP (#715)
function describeTakenWithObject(dialog: ICustomTreecipeDialog, objectApiName: string): string | null {

    if (dialog.removedObjects.has(objectApiName)) { return RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_WITH_OBJECT_TEXT; }
    const removal = dialog.preview ? dialog.preview.removedByObject.get(objectApiName) : undefined;
    if (!removal) { return null; }
    return removal.kind === 'autoExcluded' ? describeRemoval(removal) : RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_WITH_OBJECT_TEXT;

}

// ↺ ON ONE FIELD: THE FIELD, ITS OBJECT AND THE PATH UP TO A KEPT OBJECT COME BACK (#715); THE HOST'S PREVIEW STILL DECIDES WHAT IS KEPT
function restoreField(objectApiName: string, fieldApiName: string): void {

    changeRemoval(function (changedDialog) {
        const preview = changedDialog.preview;
        const removalKindByObject = new Map<string, string>();
        if (preview) { preview.removedByObject.forEach(function (exclusion, removedObjectApiName) { removalKindByObject.set(removedObjectApiName, exclusion.kind); }); }
        const restoredAlong = restoreFieldWithPath(
            changedDialog.objects.map(function (dialogObject) {
                return { objectApiName: dialogObject.objectApiName, parentLookups: dialogObject.parentLookups, fieldApiNames: dialogObject.fields.map(function (field) { return field.fieldApiName; }) };
            }),
            changedDialog,
            { removalKindByObject: removalKindByObject, lockedFieldsByObject: preview ? preview.lockedFieldsByObject : new Map() },
            objectApiName,
            fieldApiName
        );
        if (restoredAlong.length > 0) {
            changedDialog.restoredAlongNote = RECIPE_COCKPIT_CUSTOM_TREECIPE_RESTORED_ALONG_PREFIX
                + restoredAlong.map(function (restoredField) { return restoredField.objectApiName + '.' + restoredField.fieldApiName; }).join(', ') + '.';
        }
    });

}

// ONE OBJECT'S FIELDS, EACH WITH ITS ✕; A LOCK THE CARD HOLDS (RecordTypeId, A CONTROLLING FIELD) TURNS ITS ✕ OFF WITH THE REASON
function buildFieldList(dialog: ICustomTreecipeDialog, shownObject: IShownObject): HTMLElement {

    const dialogObject = shownObject.dialogObject;
    const objectApiName = dialogObject.objectApiName;
    // A BORDERED ROW BOX (#558): THE OBJECT'S FIELDS, EDITED IN PLACE UNDER IT
    const listElement = createElement('ul', 'treeFieldsBox customTreecipeFields ' + customTreecipeFieldListSizeClassName(shownObject.shownFields.length));
    listElement.setAttribute('aria-label', 'Fields of ' + objectApiName);
    const removedFields = removedFieldsOf(dialog, objectApiName);
    const lockedFields = dialog.preview ? dialog.preview.lockedFieldsByObject.get(objectApiName) : undefined;
    const takenWithObjectText = describeTakenWithObject(dialog, objectApiName);

    shownObject.shownFields.forEach(function (field) {

        const qualifiedName = objectApiName + '.' + field.fieldApiName;
        const isRemovedByReader = removedFields.has(field.fieldApiName);
        const isRemoved = isRemovedByReader || takenWithObjectText !== null;
        const isCut = !isRemoved && !!dialog.preview && dialog.preview.cutLookupKeys.has(objectApiName + '\n' + field.fieldApiName);
        const lockReason = !isRemoved && lockedFields ? lockedFields.get(field.fieldApiName) : undefined;
        const lookup = dialogObject.parentLookups.find(function (candidate) { return candidate.fieldApiName === field.fieldApiName; });
        const fieldElement = createElement('li', 'treeField customTreecipeField' + (isRemoved ? ' isRemoved' : isCut ? ' isCut' : ''));

        if (isRemoved) {
            const restoreLabel = 'Restore ' + qualifiedName + (takenWithObjectText !== null ? RECIPE_COCKPIT_CUSTOM_TREECIPE_RESTORE_WITH_PATH_SUFFIX : '');
            fieldElement.appendChild(buildRoundButton('customTreecipeRestore isSmall', '↺', restoreLabel, 'field:' + qualifiedName, function () { restoreField(objectApiName, field.fieldApiName); }));
        } else {
            const removeLabel = lockReason ? field.fieldApiName + ' cannot be removed: ' + lockReason
                : isCut ? field.fieldApiName + ' goes with ' + (lookup ? lookup.parentObjectApiName : 'its parent')
                : 'Remove ' + qualifiedName + ' from the new recipe';
            const removeElement = buildRoundButton('customTreecipeRemove isSmall', '✕', removeLabel, 'field:' + qualifiedName, function () {
                changeRemoval(function (changedDialog) {
                    changedDialog.removedFields.set(objectApiName, removedFieldsOf(changedDialog, objectApiName).add(field.fieldApiName));
                });
            });
            removeElement.disabled = !!lockReason || isCut;
            fieldElement.appendChild(removeElement);
        }

        const nameElement = createElement('span', 'customTreecipeFieldName');
        nameElement.appendChild(createElement('span', 'customTreecipeFieldApiName', field.fieldApiName));
        nameElement.appendChild(createElement('span', 'customTreecipeFieldType muted', (field.fieldTypeWithSize || field.fieldType) + (lookup ? ' → ' + lookup.parentObjectApiName : '')));
        fieldElement.appendChild(nameElement);
        fieldElement.appendChild(createElement('span', 'customTreecipeFieldState muted', isRemovedByReader ? 'Removed' : takenWithObjectText !== null ? takenWithObjectText : isCut ? 'Removed with ' + (lookup ? lookup.parentObjectApiName : 'its parent') : lockReason ? 'Kept: ' + lockReason : ''));

        listElement.appendChild(fieldElement);

    });

    return listElement;

}

function buildRootConfirmation(dialog: ICustomTreecipeDialog): HTMLElement {

    const rootObjectApiName = dialog.objects[0].objectApiName;
    const boxElement = createElement('div', 'customTreecipeAsk');
    boxElement.setAttribute('role', 'alert');
    boxElement.appendChild(createElement('span', 'customTreecipeAskTitle', 'Remove ' + rootObjectApiName + '?'));
    boxElement.appendChild(createElement('span', '', rootObjectApiName + ' is the root of this tree. Removing it removes every object under it, so nothing is left to save.'));
    const actionsElement = createElement('div', 'customTreecipeAskActions');
    const keepElement = addControl(createButton('secondary', 'customTreecipeKeepRoot', 'Keep ' + rootObjectApiName), 'root:keep');
    keepElement.addEventListener('click', function () {
        if (!customTreecipeDialog) { return; }
        customTreecipeDialog.isRootRemovalAsked = false;
        drawCustomTreecipeDialog();
    });
    const removeElement = addControl(createButton('secondary', 'customTreecipeRemoveRoot', 'Remove ' + rootObjectApiName), 'root:remove');
    removeElement.addEventListener('click', function () {
        changeRemoval(function (changedDialog) {
            changedDialog.isRootRemovalAsked = false;
            changedDialog.removedObjects.add(rootObjectApiName);
            changedDialog.outOfRunObjects.delete(rootObjectApiName);
        });
    });
    actionsElement.appendChild(keepElement);
    actionsElement.appendChild(removeElement);
    boxElement.appendChild(actionsElement);
    return boxElement;

}

function countRemovedFields(dialog: ICustomTreecipeDialog): number {
    let removedFieldCount = 0;
    dialog.removedFields.forEach(function (fieldApiNames) { removedFieldCount += fieldApiNames.size; });
    return removedFieldCount;
}

// THE REVIEW Save OPENS (#840), DRAWN FROM THE MODAL'S REMOVALS AND THE HOST'S LAST PREVIEW; SAVE POSTS THE SAME REMOVALS, AND THE HOST PLANS AGAIN
function buildReview(dialog: ICustomTreecipeDialog): HTMLElement {

    const preview = dialog.preview;
    const removalTextByObject = new Map<string, string>();
    dialog.objects.forEach(function (dialogObject) {
        const removal = preview ? preview.removedByObject.get(dialogObject.objectApiName) : undefined;
        if (removal) {
            removalTextByObject.set(dialogObject.objectApiName, describeRemoval(removal));
        } else if (dialog.removedObjects.has(dialogObject.objectApiName)) {
            removalTextByObject.set(dialogObject.objectApiName, RECIPE_COCKPIT_CUSTOM_TREECIPE_REMOVED_TEXT);
        }
    });

    const review = buildCustomTreecipeReview({
        reviewObjects: summarizeCustomTreecipeReview(
            dialog.objects.map(function (dialogObject) {
                return { objectApiName: dialogObject.objectApiName, parentLookups: dialogObject.parentLookups, fieldApiNames: dialogObject.fields.map(function (field) { return field.fieldApiName; }) };
            }),
            {
                removalTextByObject: removalTextByObject,
                removedFieldsByObject: dialog.removedFields,
                cutLookupKeys: preview ? preview.cutLookupKeys : new Set<string>(),
                requiredCutLookupKeys: preview ? preview.requiredCutLookupKeys : new Set<string>()
            }
        ),
        reviewState: dialog.review,
        folderName: preview ? preview.folderName : null,
        copyOfFolderName: dialog.tree.folderName || '',
        typedName: dialog.typedName,
        isSaveRefused: !preview || !preview.folderName || !!preview.refusal,
        addControl: addControl,
        onNameTyped: function (typedName) { if (customTreecipeDialog) { customTreecipeDialog.typedName = typedName; } },
        onToggled: drawCustomTreecipeDialog,
        onBack: function () {
            if (!customTreecipeDialog) { return; }
            customTreecipeDialog.step = 'edit';
            drawCustomTreecipeDialog();
        },
        onSave: function (typedName) {
            if (!customTreecipeDialog) { return; }
            const message = buildRemovalMessage(customTreecipeDialog);
            message.command = 'saveCustomTreecipe';
            message.name = typedName;
            if (customTreecipeDialog.isFromLoadedRecords) { message.fromLoadedRecords = true; }
            if (customTreecipeDialog.fromBranchIndex !== null) { message.fromBranchIndex = customTreecipeDialog.fromBranchIndex; }
            vscodeApi.postMessage(message);
            // THE HOST'S NOTIFICATION SAYS HOW IT ENDED, AND A SAVE OPENS THE NEW TREE IN ITS OWN ENTRY
            closeCustomTreecipeDialog(true);
        }
    });
    dialog.nameInputElement = review.nameInputElement;

    return review.element;

}

function focusWithoutScrolling(element: HTMLElement): void {
    if (typeof element.focus === 'function') { element.focus({ preventScroll: true }); }
}

/*
    The body's rows put in place with as little moved as possible: a row drawn last time stays where it
    is, a row no longer drawn is taken out, and a new or rebuilt one is put in at its place, so the
    browser lays out what changed rather than every row of every open object. Rows keep their order
    from draw to draw, so a kept row never has to move.
*/
function placeBodyElements(bodyElement: HTMLElement, nextElements: HTMLElement[]): void {

    const keptElements = new Set(nextElements);
    (Array.prototype.slice.call(bodyElement.children) as HTMLElement[]).forEach(function (previousElement) {
        if (!keptElements.has(previousElement)) { bodyElement.removeChild(previousElement); }
    });

    nextElements.forEach(function (element, elementIndex) {
        const elementAtIndex = bodyElement.children[elementIndex] as HTMLElement | undefined;
        if (elementAtIndex !== element) { bodyElement.insertBefore(element, elementAtIndex || null); }
    });

}

// EVERYTHING buildObjectRow READS: THE SAME SIGNATURE IS THE SAME ROW, SO IT IS REUSED
function signatureOfObjectRow(dialog: ICustomTreecipeDialog, shownObject: IShownObject, isListShown: boolean): string {

    const dialogObject = shownObject.dialogObject;
    const objectApiName = dialogObject.objectApiName;
    const preview = dialog.preview;

    return JSON.stringify([
        !!preview,
        dialog.removedObjects.has(objectApiName),
        dialog.outOfRunObjects.has(objectApiName),
        dialog.noRecordObjects.has(objectApiName),
        isListShown,
        preview ? preview.removedByObject.get(objectApiName) || null : null,
        preview ? preview.outOfRunByObject.get(objectApiName) || null : null,
        countKeptFields(dialog, dialogObject),
        listCutLookups(dialog, dialogObject).map(function (lookup) { return [lookup.fieldApiName, isRequiredCutLookup(dialog, objectApiName, lookup.fieldApiName)]; }),
        isListShown ? [describeRemoveEveryField(shownObject), listRemovableShownFieldApiNames(dialog, shownObject)] : null
    ]);

}

// EVERYTHING buildFieldList READS, AND NOTHING ELSE: A CHAIN LEAVES IT THE SAME, SO THE FIELDS UNDER IT ARE REUSED; AN OBJECT'S REMOVAL IS DRAWN ON ITS FIELDS SINCE #715
function signatureOfFieldList(dialog: ICustomTreecipeDialog, shownObject: IShownObject): string {

    const dialogObject = shownObject.dialogObject;
    const objectApiName = dialogObject.objectApiName;
    const preview = dialog.preview;
    const lockedFields = preview ? preview.lockedFieldsByObject.get(objectApiName) : undefined;

    return JSON.stringify([
        !!preview,
        describeTakenWithObject(dialog, objectApiName),
        Array.from(removedFieldsOf(dialog, objectApiName)).sort(),
        lockedFields ? Array.from(lockedFields.entries()).sort() : [],
        dialogObject.fields.filter(function (field) { return !!preview && preview.cutLookupKeys.has(objectApiName + '\n' + field.fieldApiName); }).map(function (field) { return field.fieldApiName; }),
        shownObject.shownFields.length === dialogObject.fields.length ? null : shownObject.shownFields.map(function (field) { return field.fieldApiName; })
    ]);

}

// THE ELEMENT DRAWN LAST TIME WHEN ITS SIGNATURE IS UNCHANGED, ELSE A NEW ONE; EITHER WAY ITS CONTROLS JOIN THE TAB ORDER HERE
function reuseOrBuild(dialog: ICustomTreecipeDialog, drawnByObject: Map<string, IDrawnElement>, objectApiName: string, signature: string, build: () => HTMLElement): HTMLElement {

    const drawnElement = drawnByObject.get(objectApiName);
    if (drawnElement && drawnElement.signature === signature) {
        drawnElement.controls.forEach(function (control) { dialog.controls.push(control); });
        return drawnElement.element;
    }

    const firstControlIndex = dialog.controls.length;
    const element = build();
    drawnByObject.set(objectApiName, { signature: signature, element: element, controls: dialog.controls.slice(firstControlIndex) });
    return element;

}

function hasRemovals(dialog: ICustomTreecipeDialog): boolean {
    return dialog.removedObjects.size > 0 || countRemovedFields(dialog) > 0;
}

function drawCustomTreecipeDialog(): void {

    const dialog = customTreecipeDialog;
    if (!dialog) { return; }

    const preview = dialog.preview;
    const keptObjectCount = preview ? preview.keptObjectCount : dialog.objects.length;
    const keptFieldCount = dialog.objects.reduce(function (total, dialogObject) {
        const isRemoved = dialog.removedObjects.has(dialogObject.objectApiName) || (!!preview && preview.removedByObject.has(dialogObject.objectApiName));
        return total + (isRemoved ? 0 : countKeptFields(dialog, dialogObject));
    }, 0);
    const totalFieldCount = dialog.objects.reduce(function (total, dialogObject) { return total + dialogObject.fields.length; }, 0);
    dialog.summaryElement.textContent = 'New recipe keeps ' + keptObjectCount + ' of ' + dialog.objects.length + ' objects · ' + keptFieldCount + ' of ' + totalFieldCount + ' fields';

    const focusedControl = dialog.controls.find(function (control) { return control.element === document.activeElement; });
    const focusedKey = focusedControl ? focusedControl.key : null;
    const focusedToolbarControl = dialog.toolbar.controls.find(function (control) { return control.element === document.activeElement; });
    const scrollTop = dialog.bodyElement.scrollTop;
    dialog.nameInputElement = null;
    dialog.controls = [];
    const nextElements: HTMLElement[] = [];

    const isReviewing = dialog.step === 'save';
    if (dialog.isRootRemovalAsked && !isReviewing) { nextElements.push(buildRootConfirmation(dialog)); }
    if (dialog.isEveryFieldRemovalAsked && !isReviewing) { nextElements.push(buildEveryFieldConfirmation(dialog)); }
    if (dialog.childrenAsk && !isReviewing) {
        const childrenAskElement = buildChildrenAskBox(dialog.childrenAsk, addControl,
            function (alsoRemovedObjectApiNames) {
                if (!customTreecipeDialog || !customTreecipeDialog.childrenAsk) { return; }
                const askedObjectApiName = customTreecipeDialog.childrenAsk.objectApiName;
                applyObjectRemoval(askedObjectApiName, alsoRemovedObjectApiNames);
                focusObjectRow(askedObjectApiName);
            },
            function () {
                if (!customTreecipeDialog || !customTreecipeDialog.childrenAsk) { return; }
                const askedObjectApiName = customTreecipeDialog.childrenAsk.objectApiName;
                customTreecipeDialog.childrenAsk = null;
                drawCustomTreecipeDialog();
                focusObjectRow(askedObjectApiName);
            });
        if (childrenAskElement) { nextElements.push(childrenAskElement); }
    }

    const isReadingBranch = dialog.pendingHostStart !== null;
    if (isReadingBranch) {
        nextElements.push(createElement('p', 'customTreecipeReadingBranch muted',
            dialog.pendingHostStart === 'loadedRecords' ? RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_READING_NOTE : RECIPE_COCKPIT_CUSTOM_TREECIPE_READING_BRANCH_NOTE));
    }

    // THE REVIEW TAKES THE WHOLE BODY (#840): THE LIST COMES BACK, AS IT WAS, WITH "Back to editing"
    const shownObjects = isReadingBranch || isReviewing ? [] : listShownObjects(dialog);
    if (shownObjects.length === 0 && !isReadingBranch && !isReviewing && readSearchText(dialog) !== '') {
        nextElements.push(createElement('p', 'customTreecipeNoMatch muted', RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_MATCH_PREFIX + '"' + dialog.searchText.trim() + '".'));
    }
    shownObjects.forEach(function (shownObject) {
        const dialogObject = shownObject.dialogObject;
        const objectApiName = dialogObject.objectApiName;
        if (dialog.openedRemovedObjects.has(objectApiName) && !isObjectRemoved(dialog, objectApiName)) {
            dialog.openedRemovedObjects.delete(objectApiName);
            dialog.expandedObjects.add(objectApiName);
        }
        const isListShown = isFieldListShown(dialog, shownObject);
        nextElements.push(reuseOrBuild(dialog, dialog.rowsByObject, objectApiName, signatureOfObjectRow(dialog, shownObject, isListShown), function () { return buildObjectRow(dialog, shownObject, isListShown); }));
        if (isListShown) {
            const fieldListCache = shownObject.shownFields.length === dialogObject.fields.length ? dialog.fieldListsByObject : dialog.filteredFieldListsByObject;
            nextElements.push(reuseOrBuild(dialog, fieldListCache, objectApiName, signatureOfFieldList(dialog, shownObject), function () { return buildFieldList(dialog, shownObject); }));
        }
    });

    if (isReviewing) { nextElements.push(buildReview(dialog)); }
    placeBodyElements(dialog.bodyElement, nextElements);
    drawToolbar(dialog);

    const isNothingLeft = keptObjectCount === 0;
    if (dialog.step === 'edit') { dialog.saveElement.classList.remove('hidden'); } else { dialog.saveElement.classList.add('hidden'); }
    dialog.saveElement.disabled = !hasRemovals(dialog) || isNothingLeft || !preview || !!preview.refusal;
    dialog.statusElement.textContent = (dialog.restoredAlongNote ? dialog.restoredAlongNote + ' ' : '') + (dialog.branchStartNote ? dialog.branchStartNote + ' ' : '') + (isNothingLeft ? RECIPE_COCKPIT_CUSTOM_TREECIPE_NOTHING_LEFT_NOTE
        : !hasRemovals(dialog) ? RECIPE_COCKPIT_CUSTOM_TREECIPE_NOTHING_REMOVED_NOTE
        : preview && preview.refusal ? preview.refusal
        : preview && preview.folderName ? 'Ready to save as ' + preview.folderName + '.'
        : '');

    // A REDRAW KEEPS THE READER'S PLACE: THE CONTROL THAT WAS FOCUSED, BY ITS KEY, OR THE NAME BOX ON THE SAVE STEP
    // THE BODY KEEPS ITS SCROLL, AND FOCUS RETURNS WITHOUT SCROLLING, SO A ✕ DEEP IN A LONG LIST LEAVES THE READER WHERE THEY WERE
    dialog.bodyElement.scrollTop = scrollTop;
    const isReviewControlFocused = !!focusedKey && (focusedKey.indexOf('review:') === 0 || focusedKey === 'save:back' || focusedKey === 'save:confirm');
    if (dialog.step === 'save' && dialog.nameInputElement && !isReviewControlFocused) {
        focusWithoutScrolling(dialog.nameInputElement);
    } else if ((focusedToolbarControl && focusedToolbarControl.element.disabled) || (focusedKey && focusedKey.indexOf('everyField:') === 0)) {
        focusWithoutScrolling(dialog.toolbar.searchElement);
    } else if (focusedKey) {
        const enabledControls = dialog.controls.filter(function (control) { return !control.element.disabled; });
        const sameControl = enabledControls.find(function (control) { return control.key === focusedKey; })
            || enabledControls.find(function (control) { return control.key.split(':')[1] === focusedKey.split(':')[1]; });
        focusWithoutScrolling(sameControl ? sameControl.element : dialog.saveElement);
    }

}

