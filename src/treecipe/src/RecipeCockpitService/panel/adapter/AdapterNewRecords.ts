import { createButton, createElement, focusElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_UPDATER_EDIT_HEADING,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATE_LABEL,
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATING_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERTING_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_TITLE,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_PREVIEW_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PREVIEW_NOTE,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDER_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_TAG_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_TAG_TITLE,
    RECIPE_COCKPIT_UPDATER_NEXT_PAGE_LABEL,
    RECIPE_COCKPIT_UPDATER_PREVIOUS_PAGE_LABEL,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_GENERATE_LABEL,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_HEADING,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_INSERT_TITLE,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_NOTE,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_OPTIONAL_HEADING,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_STALE_PREVIEW_REASON,
    NewRecordsReason
} from '../../RecipeCockpitAdapterConstants';
import { buildRecordTable } from '../RecipeCockpitRecordTable';
import { drawUpdaterLoadButtons } from './AdapterLoadAndUpdate';
import { buildUpdaterFieldRow, drawUpdaterFieldChoice, drawUpdaterObjectCount } from './AdapterTab';
import { findFixedValue } from '../treecipe/fieldRows/FieldRowFixedValue';
import { buildResetTicksButton, isTickedOnTreecipeTab } from './AdapterNewRecordsStartingTicks';
import { buildScopeCheckElement, drawFieldScopeCheck, drawHideUnselectedCheck, isStandardFieldApiName } from '../treecipe/fieldRows/FieldScope';
import { buildFieldMarkerFilterChecks, describeNoFilteredFields, drawFieldMarkerFilterChecks, hasAnyFieldMarker, isFieldMarkerFilterMatch, readActiveMarkerFilterKinds } from '../treecipe/fieldRows/FieldMarkerFilters';
import { buildFieldRowTrailing } from '../treecipe/fieldRows/FieldRowTrailing';
import { buildFakerValueTestElements, canTestFakerValue } from '../treecipe/fieldRows/FieldRowFakerValueTest';
import type { IFakerValueTestObject } from '../treecipe/fieldRows/FieldRowFakerValueTest';
import { RECIPE_COCKPIT_HIDE_UNSELECTED_FIELDS_LABEL, RECIPE_COCKPIT_NO_UNSELECTED_FIELDS_NOTE, RECIPE_COCKPIT_SELECT_ALL_FIELDS_LABEL, RECIPE_COCKPIT_STANDARD_FIELDS_LABEL } from '../../RecipeCockpitFieldRowsConstants';
import { buildSourceLink } from '../RecipeCockpitPanelShared';
import type {
    AdapterPanelMessage,
    IAdapterChildFieldRequest,
    IAdapterTreeState,
    INewRecordsParent,
    IUpdaterFieldObjectState,
    IUpdaterFieldRowState,
    IUpdaterFieldTreeState,
    IUpdaterNewRecordsMessage,
    IUpdaterNewRecordsPageMessage,
    IUpdaterNewRecordsState,
    IUpdaterObjectState,
    UpdaterObjectView
} from './AdapterTypes';
import { hasOwnKey } from '../RecipeCockpitOwnKey';
import { RecipeCockpitNewRecordPrerequisites } from '../../RecipeCockpitNewRecordPrerequisites';
import type { INewRecordPrerequisiteChain, INewRecordPrerequisiteGraph } from '../../RecipeCockpitNewRecordPrerequisites';
import { findTreeState, renderedSequence, treeStates } from '../shell/PanelRender';
import { pluralize } from '../RecipeCockpitPanelShared';
import { vscodeApi as cockpitVscodeApi } from '../RecipeCockpitPanelConnection';
import { runLocks } from '../RecipeCockpitRunLocks';
import { drawLookupSources, findChosenUnderOffer, readLookupSourceInput } from './AdapterLookupSources';
import { clearAdapterLookupRecords, readChosenRecords } from './AdapterRecordSearch';

// THIS MODULE POSTS ONLY ITS OWN COMMANDS: THE TYPE HOLDS EVERY MESSAGE TO THEM
const vscodeApi: { postMessage(message: AdapterPanelMessage): void } = cockpitVscodeApi;

/*
    "Generate new records" (#722, #735): a button on the header of every object below the chosen
    parent switches its section from its loaded records ("Edit existing records") to this panel and
    back, and the block "Add to data set" opens for a child object only the org holds (#447) is the
    same panel. The reader picks which loaded object the records go under when there are two or
    more, ticks the object's fields, may type a value for one, sets a count per loaded parent
    record and presses Generate records; the host generates the records under the loaded parents
    and answers with a preview. The ticks, the typed values, the parent and the count are this
    panel's own and are posted only with Generate records; the records, and what a field generates
    from, are the host's. Insert records (#725) names the object and nothing else: the host inserts
    the records it holds for it.
*/

// EVERY OBJECT THE LAST LOAD SAID NEW RECORDS OF THIS ONE CAN GO UNDER (#735), READ AS UNTRUSTED; ONE THE LOAD DID NOT READ STAYS, SO ITS REASON CAN NAME IT
function readLoadedParents(updaterObjectState: IUpdaterObjectState): INewRecordsParent[] {
    const loadedRecords = updaterObjectState.loadedRecords;
    const candidateParents: unknown[] = loadedRecords && Array.isArray(loadedRecords.newRecordsParents) ? loadedRecords.newRecordsParents : [];
    return candidateParents.flatMap(function (candidateParent) {
        const parentRecord = (candidateParent && typeof candidateParent === 'object' ? candidateParent : {}) as Record<string, unknown>;
        return typeof parentRecord.parentObjectApiName === 'string' && typeof parentRecord.lookupFieldApiName === 'string'
            ? [{ parentObjectApiName: parentRecord.parentObjectApiName, lookupFieldApiName: parentRecord.lookupFieldApiName, parentRecordCount: Number(parentRecord.parentRecordCount) || 0, isParentRead: parentRecord.isParentRead === true }]
            : [];
    });
}

// THE PARENT THE READER CHOSE IN Under, OR THE FIRST THE LOAD OFFERS; null BEFORE A LOAD
function findChosenParent(newRecordsState: IUpdaterNewRecordsState): INewRecordsParent | null {
    const newRecordsParents = newRecordsState.readParents();
    const chosenParent = newRecordsParents.find(function (newRecordsParent) { return newRecordsParent.lookupFieldApiName === newRecordsState.chosenLookupFieldApiName; });
    return chosenParent || newRecordsParents[0] || null;
}

// EVERY Generate new records PANEL OF A CARD: EACH BUILT OBJECT BELOW THE PARENT, AND THE ORG-ONLY CHILD Add to data set OPENED
export function listNewRecordsStates(treeState: IAdapterTreeState): IUpdaterNewRecordsState[] {
    const newRecordsStates = (treeState.updaterObjectStates || []).flatMap(function (updaterObjectState) { return updaterObjectState.newRecords ? [updaterObjectState.newRecords] : []; });
    return treeState.adapterChild ? newRecordsStates.concat([treeState.adapterChild.newRecords]) : newRecordsStates;
}

function findNewRecordsState(treeState: IAdapterTreeState, objectApiName: unknown): IUpdaterNewRecordsState | undefined {
    return listNewRecordsStates(treeState).find(function (newRecordsState) { return newRecordsState.objectApiName === objectApiName; });
}

// SHOWS ONE VIEW OF AN OBJECT'S SECTION AND HIDES THE OTHER, SO EACH FIELD IS ON SCREEN ONCE; THE HEADER BUTTON IS PRESSED WHILE THE GENERATE VIEW SHOWS
export function selectUpdaterObjectView(newRecordsState: IUpdaterNewRecordsState, objectView: UpdaterObjectView): void {
    const viewElements = newRecordsState.viewElements;
    if (!viewElements) { return; }
    newRecordsState.selectedView = objectView;
    setShown(viewElements.edit, objectView === 'edit');
    setShown(viewElements.new, objectView === 'new');
    const headerButtonElement = newRecordsState.headerButtonElement;
    if (!headerButtonElement) { return; }
    headerButtonElement.setAttribute('aria-pressed', objectView === 'new' ? 'true' : 'false');
    if (objectView === 'new') { headerButtonElement.classList.add('selected'); } else { headerButtonElement.classList.remove('selected'); }
}

/*
    The two views of an object below the parent, built with its section (#735). editViewElement
    holds the loaded table as AdapterTab built it; the generate view is built here, and is the
    one place the object's fields are rows (#829). Both are kept while the other shows, so switching
    keeps what each holds. The header button, already on the object's row, switches them.
*/
export function buildUpdaterObjectViews(treeState: IAdapterTreeState, updaterObjectState: IUpdaterObjectState, editViewElement: HTMLElement, headerButtonElement: HTMLButtonElement): HTMLElement {

    const objectApiName = updaterObjectState.object.objectApiName;
    const newViewElement = createElement('div', 'updaterObjectView updaterObjectView-new');
    newViewElement.setAttribute('role', 'region');
    newViewElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL + ' of ' + objectApiName);
    editViewElement.setAttribute('role', 'region');
    editViewElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_EDIT_HEADING + ' of ' + objectApiName);

    const newRecordsState = buildNewRecordsPanel(treeState, {
        objectApiName: objectApiName,
        containerElement: newViewElement,
        fieldRows: updaterObjectState.fieldStates.map(function (recipeFieldState) {
            const fieldState: IUpdaterFieldRowState = {
                fieldChange: null, childObject: null, field: recipeFieldState.field, fieldKey: recipeFieldState.fieldKey,
                lockReason: recipeFieldState.lockReason === RECIPE_COCKPIT_UPDATER_LOOKUP_REASON ? RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON : recipeFieldState.lockReason,
                orgChange: null, isMatch: true, rowElement: null, chooseElement: null, editButtonElement: null, editBadgeElement: null,
                editedValueElement: null, expressionRowElement: null, editorElement: null, isEditorOpen: false
            };
            return { fieldState: fieldState, isTicked: isTickedOnTreecipeTab(treeState.tree, updaterObjectState.object, fieldState) };
        }),
        readTreecipeTick: function (fieldState: IUpdaterFieldRowState) { return isTickedOnTreecipeTab(treeState.tree, updaterObjectState.object, fieldState); },
        fixedValues: treeState.tree.fixedValues,
        recipeFilePath: updaterObjectState.object.recipeFilePath,
        // THE HOST RUNS A DIE ONLY FOR A FIELD IT OFFERS: NONE OF AN OBJECT WITH INDISTINCT OCCURRENCES, AS ON THE TREECIPE TAB (#757 review)
        fakerValueTestObject: { tree: { treeKey: treeState.tree.treeKey }, object: updaterObjectState.object, canSelectFields: !updaterObjectState.object.hasIndistinctOccurrences },
        readCardEditValue: function (fieldApiName: string) { return findFixedValue(treeState.tree, objectApiName, fieldApiName, updaterObjectState.object.nickname) ?? undefined; },
        readParents: function () { return readLoadedParents(updaterObjectState); },
        readUnreadFieldApiNames: function () {
            const loadedRecords = updaterObjectState.loadedRecords;
            return loadedRecords && Array.isArray(loadedRecords.unreadFieldApiNames) ? loadedRecords.unreadFieldApiNames.map(String) : [];
        }
    });

    newRecordsState.headerButtonElement = headerButtonElement;
    newRecordsState.viewElements = { edit: editViewElement, new: newViewElement };
    updaterObjectState.newRecords = newRecordsState;
    // A SECTION THE FILTER OPENED IS BUILT NARROWED
    narrowNewRecords(newRecordsState, updaterObjectState.narrowedToLowerFieldNames);
    selectUpdaterObjectView(newRecordsState, 'edit');

    return newViewElement;

}

// WHAT ONE Generate new records PANEL IS BUILT FROM: THE OBJECT, ITS FIELD ROWS AND WHICH START TICKED, AND WHERE IT READS WHAT A LOAD SAID
export interface INewRecordsPanelOptions {
    objectApiName: string;
    containerElement: HTMLElement;
    fieldRows: Array<{ fieldState: IUpdaterFieldRowState; isTicked: boolean; decorateRow?: (rowElement: HTMLElement) => void }>;
    fixedValues: IAdapterTreeState['tree']['fixedValues'];
    readParents: () => INewRecordsParent[];
    readUnreadFieldApiNames: () => string[];
    // A TREE OBJECT'S OWN (#748): ITS RECIPE FILE FOR ↗ yml AND THE TREE OBJECT ITS DIE RUNS; AN ORG-ONLY CHILD HAS NEITHER, SO NO ROW OF IT DRAWS EITHER
    recipeFilePath?: string;
    fakerValueTestObject?: IFakerValueTestObject;
    // THE CARD'S SAVED EDIT OF A FIELD ON THE TREECIPE TAB: A LITERAL ONE IS NOTHING THE DIE CAN RUN, SO ITS ROW DRAWS NONE
    readCardEditValue?: (fieldApiName: string) => string | undefined;
    // A TREE OBJECT'S OWN (#820): WHETHER THE TREECIPE TAB TICKS A FIELD NOW, WHICH "Reset to Treecipe selection" COPIES; AN ORG-ONLY CHILD HAS NO SELECTION, SO NO RESET
    readTreecipeTick?: (fieldState: IUpdaterFieldRowState) => boolean;
}

/*
    The panel itself: a heading, the count per loaded parent record, the object's fields with a
    box each, Generate records and the preview. The same for a tree object's tab and for an
    org-only child's block, which differ only in where their fields and their parent come from.
*/
export function buildNewRecordsPanel(treeState: IAdapterTreeState, panelOptions: INewRecordsPanelOptions): IUpdaterNewRecordsState {

    const objectApiName = panelOptions.objectApiName;
    const fieldTreeState: IUpdaterFieldTreeState = {
        tree: { treeKey: treeState.tree.treeKey, fixedValues: panelOptions.fixedValues, fakerService: treeState.tree.fakerService },
        updaterChosenFieldKeys: Object.create(null),
        isFieldChoiceOffered: true,
        updaterEditedValues: Object.create(null),
        updaterObjectStates: [],
        updaterSummaryElement: null
    };
    const fieldObjectState: IUpdaterFieldObjectState = { object: { objectApiName: objectApiName }, chosenFieldCount: 0, countText: '', countElement: createElement('span', 'updaterNewRecordsChosen muted'), loadedRecords: null };

    const headingElement = createElement('div', 'updaterNewRecordsHeading');
    // Under (#735): WHICH LOADED OBJECT THE RECORDS GO UNDER, SHOWN ONLY WHEN THE LOAD OFFERS TWO OR MORE
    const underRowElement = createElement('label', 'updaterNewRecordsUnder hidden');
    const underSelectElement = createElement('select', 'updaterNewRecordsUnderSelect');
    underRowElement.appendChild(createElement('span', 'updaterNewRecordsUnderText', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDER_LABEL));
    underRowElement.appendChild(underSelectElement);
    const countRowElement = createElement('div', 'adapterChildCount updaterNewRecordsCount');
    const countInputElement = createElement('input', 'adapterChildCountInput updaterNewRecordsCountInput');
    const countLabelElement = createElement('span', 'adapterChildCountText');
    countInputElement.setAttribute('type', 'text');
    countInputElement.setAttribute('inputmode', 'numeric');
    countInputElement.setAttribute('maxlength', '6');
    countInputElement.value = '1';
    countRowElement.appendChild(createElement('span', 'adapterChildCountText', 'Create'));
    countRowElement.appendChild(countInputElement);
    countRowElement.appendChild(countLabelElement);
    countRowElement.appendChild(fieldObjectState.countElement);
    // "Tag with parent name" (#820): OFF UNTIL TICKED, POSTED WITH Generate records; THE HOST DECIDES WHICH OBJECTS IT TAGS AND SAYS SO IN THE CONFIRMATION
    const tagRowElement = createElement('label', 'updaterNewRecordsTag');
    const tagBoxElement = createElement('input', 'updaterNewRecordsTagBox');
    tagBoxElement.setAttribute('type', 'checkbox');
    tagRowElement.setAttribute('title', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_TAG_TITLE);
    tagRowElement.appendChild(tagBoxElement);
    tagRowElement.appendChild(createElement('span', 'updaterNewRecordsTagText', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_TAG_LABEL));

    const fieldsElement = createElement('div', 'updaterNewRecordsFields');
    const fieldStates = panelOptions.fieldRows.map(function (fieldRow) {
        const fieldState = fieldRow.fieldState;
        if (!fieldState.lockReason && fieldRow.isTicked) {
            fieldTreeState.updaterChosenFieldKeys[fieldState.fieldKey] = true;
            fieldObjectState.chosenFieldCount++;
        }
        // A ROW OF ITS OWN KIND, TOLD APART FROM updaterField, A NEW CHILD OBJECT'S ROW AND ITS FIELDS
        const rowElement = buildUpdaterFieldRow(fieldTreeState, fieldObjectState, fieldState);
        rowElement.classList.remove('updaterField');
        rowElement.classList.add('updaterNewRecordsField');
        if (fieldRow.decorateRow) { fieldRow.decorateRow(rowElement); }
        appendNewRecordsFieldTrailing(panelOptions, fieldState, rowElement);
        fieldsElement.appendChild(rowElement);
        return fieldState;
    });
    drawUpdaterObjectCount(fieldObjectState);

    // THE TREECIPE TAB'S CONTROLS ROW (#748): ITS BOXES ACT ON THIS PANEL'S TICKS ONLY, POSTED WITH Generate records AS BEFORE
    const controlsRowElement = createElement('div', 'treeFieldSelectAllRow updaterNewRecordsControls');
    const selectAll = buildScopeCheckElement('treeFieldInclude updaterNewRecordsSelectAll', 'treeFieldSelectAllLabel', RECIPE_COCKPIT_SELECT_ALL_FIELDS_LABEL, function () { chooseFieldScope(newRecordsState, 'all'); });
    const selectStandard = buildScopeCheckElement('updaterNewRecordsSelectStandard', 'treeFieldSelectStandardLabel', RECIPE_COCKPIT_STANDARD_FIELDS_LABEL, function () { chooseFieldScope(newRecordsState, 'standard'); });
    const hideUnselected = buildScopeCheckElement('treeHideUnselectedToggle updaterNewRecordsHideUnselected', 'treeHideUnselectedLabel', RECIPE_COCKPIT_HIDE_UNSELECTED_FIELDS_LABEL, function () {
        newRecordsState.isHidingUnselected = !newRecordsState.isHidingUnselected;
        drawNewRecordsFieldTable(newRecordsState);
    });
    hideUnselected.toggleElement.setAttribute('aria-label', RECIPE_COCKPIT_HIDE_UNSELECTED_FIELDS_LABEL + ' (' + objectApiName + ')');
    hideUnselected.checkElement.classList.add('treeHideUnselectedCheck');
    [selectAll.checkElement, selectStandard.checkElement, hideUnselected.checkElement].forEach(function (checkElement) { controlsRowElement.appendChild(checkElement); });
    const emptyNoteElement = createElement('div', 'treeMarkerFilterEmptyNote muted hidden');

    const refusalElement = createElement('div', 'adapterChildRefusal updaterNewRecordsRefusal hidden');
    refusalElement.setAttribute('role', 'alert');
    const generateElement = createButton('primary', 'updaterNewRecordsGenerate', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATE_LABEL, 'compact');
    const reasonElement = createElement('span', 'updaterNewRecordsReason muted');
    const actionRowElement = createElement('div', 'updaterNewRecordsAction');
    const insertElement = createButton('secondary', 'updaterNewRecordsInsert', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL, 'compact');
    actionRowElement.appendChild(generateElement);
    actionRowElement.appendChild(insertElement);
    actionRowElement.appendChild(reasonElement);
    const previewElement = createElement('div', 'updaterNewRecordsPreview hidden');
    const lookupSourcesElement = createElement('div', 'updaterLookupSources hidden');
    lookupSourcesElement.setAttribute('role', 'group');
    lookupSourcesElement.setAttribute('aria-label', 'Parents of new ' + objectApiName + ' records');
    const prerequisitesElement = createElement('div', 'updaterPrerequisites hidden');
    prerequisitesElement.setAttribute('role', 'group');
    prerequisitesElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_PREREQUISITES_HEADING + ', before ' + objectApiName);

    // WHAT COMES BEFORE THE ROWS AND WHAT COMES AFTER ARE A GROUP EACH, SO THE FILTER HIDES AND SHOWS THEM WITHOUT TOUCHING WHAT EACH PART SHOWS ITSELF (#830)
    const setupElement = createElement('div', 'updaterNewRecordsSetup');
    [underRowElement, lookupSourcesElement, prerequisitesElement, countRowElement, tagRowElement, controlsRowElement].forEach(function (childElement) { setupElement.appendChild(childElement); });
    const runElement = createElement('div', 'updaterNewRecordsRun');
    [refusalElement, actionRowElement, createElement('div', 'adapterChildPreviewNote muted', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PREVIEW_NOTE), previewElement].forEach(function (childElement) { runElement.appendChild(childElement); });
    [headingElement, setupElement, fieldsElement, emptyNoteElement, runElement].forEach(function (childElement) { panelOptions.containerElement.appendChild(childElement); });

    const newRecordsState: IUpdaterNewRecordsState = {
        objectApiName: objectApiName,
        readParents: panelOptions.readParents,
        readUnreadFieldApiNames: panelOptions.readUnreadFieldApiNames,
        chosenLookupFieldApiName: null,
        underRowElement: underRowElement,
        underSelectElement: underSelectElement,
        narrowedToLowerFieldNames: null,
        setupElement: setupElement,
        runElement: runElement,
        tagBoxElement: tagBoxElement,
        drawnParentsKey: '',
        prerequisitesElement: prerequisitesElement,
        prerequisiteControlElements: [],
        prerequisiteCountTexts: Object.create(null),
        tickedOptionalLookupKeys: Object.create(null),
        drawnPrerequisitesKey: '',
        lookupSources: Object.create(null),
        lookupSourcesElement: lookupSourcesElement,
        lookupSourceControlElements: [],
        drawnLookupSourcesKey: '',
        lookupSearches: Object.create(null),
        selectedView: 'edit',
        fieldTreeState: fieldTreeState,
        fieldStates: fieldStates,
        fieldObjectState: fieldObjectState,
        baseLockReasons: fieldStates.map(function (fieldState) { return fieldState.lockReason; }),
        headingElement: headingElement,
        countInputElement: countInputElement,
        countLabelElement: countLabelElement,
        refusalElement: refusalElement,
        generateElement: generateElement,
        insertElement: insertElement,
        reasonElement: reasonElement,
        previewElement: previewElement,
        previewPageIndex: 0,
        previewRows: null,
        isPageRequested: false,
        object: { objectApiName: objectApiName },
        selectAllCheckElement: selectAll.checkElement,
        selectAllElement: selectAll.toggleElement,
        selectAllCheckedState: null,
        selectStandardCheckElement: selectStandard.checkElement,
        selectStandardElement: selectStandard.toggleElement,
        selectStandardCheckedState: null,
        hideUnselectedCheckElement: hideUnselected.checkElement,
        hideUnselectedElement: hideUnselected.toggleElement,
        hideUnselectedLabelElement: hideUnselected.labelElement,
        isHidingUnselected: false,
        markerFilterKinds: [],
        emptyNoteElement: emptyNoteElement
    };
    // Required, VR AND Formula: THE TREECIPE TAB'S OWN BOXES, REDRAWING ONLY THIS PANEL'S ROWS
    if (hasAnyFieldMarker(newRecordsState)) {
        buildFieldMarkerFilterChecks(newRecordsState, function () { drawNewRecordsFieldTable(newRecordsState); })
            .forEach(function (checkElement) { controlsRowElement.appendChild(checkElement); });
    }

    const readTreecipeTick = panelOptions.readTreecipeTick;
    if (readTreecipeTick) {
        controlsRowElement.appendChild(buildResetTicksButton(newRecordsState, readTreecipeTick, function () { drawNewRecordsFieldTable(newRecordsState); }));
    }

    generateElement.addEventListener('click', function () { requestNewRecords(treeState, newRecordsState); });
    insertElement.addEventListener('click', function () { requestNewRecordsInsert(treeState, newRecordsState); });
    underSelectElement.addEventListener('change', function () {
        newRecordsState.chosenLookupFieldApiName = underSelectElement.value;
        drawNewRecordsControls(treeState, newRecordsState);
    });
    countInputElement.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); requestNewRecords(treeState, newRecordsState); }
    });

    drawNewRecordsControls(treeState, newRecordsState);
    drawNewRecordsPreview(treeState, newRecordsState);

    return newRecordsState;

}

// WHY Generate records CANNOT RUN NOW, OR '': THE HOST HOLDS A REQUEST TO THE SAME RULES. AN OBJECT THE LOAD COULD NOT READ IS NO REASON (#735): ONLY ITS CHOSEN PARENT IS
function findNewRecordsReason(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, foundChain?: INewRecordPrerequisiteChain | null): string {
    if (runLocks.updaterLoadRunningTreeKey !== null) { return 'Records are being loaded, generated, updated or restored.'; }
    if (!treeState.updaterRecordsMessage) { return RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON; }
    const chosenParent = findChosenParent(newRecordsState);
    if (!chosenParent) { return RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON; }
    // THE PARENTS ITS RECORDS NEED FIRST (#751): A RULE THAT STOPS THE CHAIN IS THE REASON; A CHAIN THAT CAN BE CREATED IS NONE, SINCE Generate records MAKES IT
    const chain = foundChain === undefined ? findPrerequisiteChain(treeState, newRecordsState) : foundChain;
    if (chain && chain.blocker) { return chain.blocker.reason; }
    if (chain && RecipeCockpitNewRecordPrerequisites.isChainRun(chain)) { return ''; }
    if (!chosenParent.isParentRead) { return NewRecordsReason.describeParentNotRead(newRecordsState.objectApiName, chosenParent.parentObjectApiName); }
    if (chosenParent.parentRecordCount === 0) { return NewRecordsReason.describeNoParents(newRecordsState.objectApiName, chosenParent.parentObjectApiName); }
    return '';
}

// THE TREE A LOAD POSTED, CHECKED ONCE PER MESSAGE: EVERY OBJECT'S CONTROLS READ IT ON EVERY REDRAW, AND CHECKING IT EACH TIME MADE A REDRAW GROW WITH THE SQUARE OF THE TREE
const postedGraphsByMessage = new WeakMap<object, INewRecordPrerequisiteGraph | null>();
function readPostedGraph(updaterRecordsMessage: { prerequisiteGraph?: unknown }): INewRecordPrerequisiteGraph | undefined {
    if (!postedGraphsByMessage.has(updaterRecordsMessage)) {
        postedGraphsByMessage.set(updaterRecordsMessage, RecipeCockpitNewRecordPrerequisites.readGraph(updaterRecordsMessage.prerequisiteGraph) || null);
    }
    return postedGraphsByMessage.get(updaterRecordsMessage) || undefined;
}

// THE PARENTS THE OBJECT'S NEW RECORDS NEED FIRST (#751), FOUND FROM THE TREE THE LOAD POSTED BY THE RULES THE HOST HOLDS A REQUEST TO; undefined BEFORE A LOAD AND FOR AN ORG-ONLY CHILD
function findPrerequisiteChain(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState): INewRecordPrerequisiteChain | undefined {
    const chosenParent = findChosenParent(newRecordsState);
    const prerequisiteGraph = treeState.updaterRecordsMessage ? readPostedGraph(treeState.updaterRecordsMessage) : undefined;
    if (!chosenParent || !prerequisiteGraph) { return undefined; }
    return RecipeCockpitNewRecordPrerequisites.findChain({
        ...prerequisiteGraph,
        objectApiName: newRecordsState.objectApiName,
        chosenLookupFieldApiName: chosenParent.lookupFieldApiName,
        tickedOptionalLookupKeys: Object.keys(newRecordsState.tickedOptionalLookupKeys),
        // ALWAYS GIVEN (#822), SO THE CHAIN OFFERS EVERY LOOKUP ITS SOURCES UNDER Parents
        ...readLookupSourceInput(treeState, newRecordsState)
    });
}

/*
    The block that lists what Generate records creates first (#751): one row per prerequisite,
    parents first, with how many to create, and a box per optional lookup the chain offers. It is
    redrawn only when the chain or the offer changes, so a count being typed is not replaced; the
    counts and ticks are kept by name, so they survive a redraw that still lists their object.
*/
function drawNewRecordsPrerequisites(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, chain: INewRecordPrerequisiteChain | undefined): void {

    const prerequisites = chain && !chain.blocker ? chain.prerequisites : [];
    // A CHAIN A RULE STOPS STILL LISTS THE LOOKUPS TICKED, SO THE ONE THAT BROKE THE RULE CAN BE UNTICKED BESIDE THE REASON
    const optionalLookups = chain ? chain.optionalLookups : [];
    const prerequisitesElement = newRecordsState.prerequisitesElement;
    const isHeld = runLocks.updaterLoadRunningTreeKey !== null;
    const prerequisitesKey = JSON.stringify([prerequisites, optionalLookups]);

    setShown(prerequisitesElement, prerequisites.length > 0 || optionalLookups.length > 0);

    if (prerequisitesKey !== newRecordsState.drawnPrerequisitesKey) {

        newRecordsState.drawnPrerequisitesKey = prerequisitesKey;
        newRecordsState.prerequisiteControlElements = [];
        prerequisitesElement.textContent = '';

        if (prerequisites.length > 0) {
            prerequisitesElement.appendChild(createElement('div', 'updaterPrerequisitesHeading', RECIPE_COCKPIT_UPDATER_PREREQUISITES_HEADING));
            prerequisitesElement.appendChild(createElement('div', 'updaterPrerequisitesNote muted',
                RecipeCockpitNewRecordPrerequisites.describeChain(newRecordsState.objectApiName, prerequisites) + ' ' + RECIPE_COCKPIT_UPDATER_PREREQUISITES_NOTE));
            const boxElement = createElement('div', 'treeFieldsBox updaterPrerequisitesBox');
            prerequisites.forEach(function (prerequisite) {
                const rowElement = createElement('div', 'treeField updaterPrerequisite');
                const countLabel = RecipeCockpitNewRecordPrerequisites.describeStepCount(prerequisite);
                const countInputElement = createElement('input', 'adapterChildCountInput updaterPrerequisiteCountInput');
                countInputElement.setAttribute('type', 'text');
                countInputElement.setAttribute('inputmode', 'numeric');
                countInputElement.setAttribute('maxlength', '6');
                countInputElement.setAttribute('aria-label', countLabel);
                countInputElement.setAttribute('data-object-api-name', prerequisite.objectApiName);
                countInputElement.value = hasOwnKey(newRecordsState.prerequisiteCountTexts, prerequisite.objectApiName) ? newRecordsState.prerequisiteCountTexts[prerequisite.objectApiName] : '1';
                countInputElement.addEventListener('input', function () { newRecordsState.prerequisiteCountTexts[prerequisite.objectApiName] = countInputElement.value; });
                countInputElement.addEventListener('keydown', function (event) {
                    if (event.key === 'Enter') { event.preventDefault(); requestNewRecords(treeState, newRecordsState); }
                });
                newRecordsState.prerequisiteControlElements.push(countInputElement);
                rowElement.appendChild(createElement('span', 'updaterPrerequisiteName', prerequisite.objectApiName));
                rowElement.appendChild(createElement('span', 'updaterPrerequisiteState muted', RecipeCockpitNewRecordPrerequisites.describeLoadState(prerequisite.loadState)));
                rowElement.appendChild(createElement('span', 'adapterChildCountText', 'Create'));
                rowElement.appendChild(countInputElement);
                rowElement.appendChild(createElement('span', 'adapterChildCountText', countLabel));
                boxElement.appendChild(rowElement);
            });
            prerequisitesElement.appendChild(boxElement);
        }

        if (optionalLookups.length > 0) {
            const optionalElement = createElement('div', 'updaterPrerequisitesOptional');
            optionalElement.appendChild(createElement('span', 'updaterPrerequisitesOptionalHeading', RECIPE_COCKPIT_UPDATER_PREREQUISITES_OPTIONAL_HEADING));
            optionalLookups.forEach(function (optionalLookup) {
                const lookupKey = RecipeCockpitNewRecordPrerequisites.buildLookupKey(optionalLookup.objectApiName, optionalLookup.fieldApiName);
                const labelElement = createElement('label', 'updaterPrerequisitesOptionalLookup');
                const boxElement = createElement('input', 'updaterPrerequisitesOptionalBox');
                boxElement.setAttribute('type', 'checkbox');
                boxElement.checked = optionalLookup.isTicked;
                boxElement.addEventListener('change', function () {
                    if (boxElement.checked) { newRecordsState.tickedOptionalLookupKeys[lookupKey] = true; } else { delete newRecordsState.tickedOptionalLookupKeys[lookupKey]; }
                    drawUpdaterLoadButtons();
                });
                newRecordsState.prerequisiteControlElements.push(boxElement);
                labelElement.appendChild(boxElement);
                labelElement.appendChild(createElement('span', 'updaterPrerequisitesOptionalText', lookupKey + ' → new ' + optionalLookup.parentObjectApiName + ' records'));
                optionalElement.appendChild(labelElement);
            });
            prerequisitesElement.appendChild(optionalElement);
        }

    }

    // A TICK FOR A LOOKUP THE CHAIN NO LONGER OFFERS WOULD BE REFUSED BY THE HOST, SO IT IS LET GO
    Object.keys(newRecordsState.tickedOptionalLookupKeys).forEach(function (lookupKey) {
        const isOffered = optionalLookups.some(function (optionalLookup) { return RecipeCockpitNewRecordPrerequisites.buildLookupKey(optionalLookup.objectApiName, optionalLookup.fieldApiName) === lookupKey; });
        if (!isOffered) { delete newRecordsState.tickedOptionalLookupKeys[lookupKey]; }
    });

    newRecordsState.prerequisiteControlElements.forEach(function (controlElement) { controlElement.disabled = isHeld; });

}

// Under LISTS EACH LOOKUP THE LOAD OFFERS, "ContactId → Contact (12)"; REDRAWN ONLY WHEN A LOAD OFFERS OTHER LOOKUPS, SO THE READER'S CHOICE STAYS
function drawNewRecordsUnder(newRecordsState: IUpdaterNewRecordsState): void {
    const newRecordsParents = newRecordsState.readParents();
    const parentsKey = newRecordsParents.map(function (newRecordsParent) { return newRecordsParent.lookupFieldApiName + '\n' + newRecordsParent.parentObjectApiName + '\n' + newRecordsParent.parentRecordCount + '\n' + newRecordsParent.isParentRead; }).join('\n\n');
    setShown(newRecordsState.underRowElement, newRecordsParents.length > 1);
    if (parentsKey === newRecordsState.drawnParentsKey) { return; }
    newRecordsState.drawnParentsKey = parentsKey;
    const isChoiceOffered = newRecordsParents.some(function (newRecordsParent) { return newRecordsParent.lookupFieldApiName === newRecordsState.chosenLookupFieldApiName; });
    if (!isChoiceOffered) { newRecordsState.chosenLookupFieldApiName = null; }
    const chosenParent = findChosenParent(newRecordsState);
    const underSelectElement = newRecordsState.underSelectElement;
    underSelectElement.textContent = '';
    newRecordsParents.forEach(function (newRecordsParent) {
        const optionElement = createElement('option', '', newRecordsParent.lookupFieldApiName + ' → ' + newRecordsParent.parentObjectApiName + ' (' + (newRecordsParent.isParentRead ? String(newRecordsParent.parentRecordCount) : 'not read') + ')');
        optionElement.value = newRecordsParent.lookupFieldApiName;
        optionElement.selected = newRecordsParent === chosenParent;
        underSelectElement.appendChild(optionElement);
    });
    underSelectElement.setAttribute('aria-label', 'The loaded records new ' + newRecordsState.objectApiName + ' records go under');
}

// WHY Insert records CANNOT RUN NOW, OR '': ONLY RECORDS THE HOST HOLDS A PREVIEW OF ARE INSERTED
function findNewRecordsInsertReason(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, foundChain?: INewRecordPrerequisiteChain | null): string {
    const chain = foundChain === undefined ? findPrerequisiteChain(treeState, newRecordsState) || null : foundChain;
    const generateReason = findNewRecordsReason(treeState, newRecordsState, chain);
    if (generateReason !== '') { return generateReason; }
    const previewMessage = hasOwnKey(treeState.updaterNewRecordsMessages, newRecordsState.objectApiName) ? treeState.updaterNewRecordsMessages[newRecordsState.objectApiName] : null;
    if (!previewMessage || Number(previewMessage.recordCount) <= 0) { return RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_PREVIEW_REASON; }
    // A PREVIEW MADE WITH PREREQUISITES (#751) IS INSERTED ONLY WITH THE ONES LISTED NOW, PARENTS FIRST
    const previewPrerequisiteNames = readPreviewPrerequisites(previewMessage).map(function (previewPrerequisite) { return previewPrerequisite.objectApiName; });
    const chainPrerequisiteNames = chain && !chain.blocker ? chain.prerequisites.map(function (prerequisite) { return prerequisite.objectApiName; }) : [];
    if (previewPrerequisiteNames.join('\n') !== chainPrerequisiteNames.join('\n')) { return RECIPE_COCKPIT_UPDATER_PREREQUISITES_STALE_PREVIEW_REASON; }
    // THE OBJECT CHOSEN IN Under MAY BE ONE CREATED FIRST, SO Under NAMING ANOTHER LOOKUP IS STILL CHECKED BELOW
    // THE HOST INSERTS UNDER THE LOOKUP THE PREVIEW WAS GENERATED UNDER (#735), SO Under NAMING ANOTHER WOULD SAY ONE THING AND DO ANOTHER
    const chosenParent = findChosenParent(newRecordsState);
    const previewLookupFieldApiName = typeof previewMessage.lookupFieldApiName === 'string' ? previewMessage.lookupFieldApiName : null;
    return previewLookupFieldApiName !== null && chosenParent && chosenParent.lookupFieldApiName !== previewLookupFieldApiName
        ? NewRecordsReason.describePreviewUnderOtherLookup(previewLookupFieldApiName, chosenParent.lookupFieldApiName)
        : '';
}

// EACH PREREQUISITE'S NEW RECORDS OF A PREVIEW (#751), READ AS UNTRUSTED: AN ENTRY WITH NO NAME IS DROPPED
function readPreviewPrerequisites(previewMessage: IUpdaterNewRecordsMessage): Array<{ objectApiName: string; recordCount: number; countText: string; columns: string[]; rows: unknown[] }> {
    const candidatePrerequisites: unknown[] = Array.isArray(previewMessage.prerequisites) ? previewMessage.prerequisites : [];
    return candidatePrerequisites.flatMap(function (candidatePrerequisite) {
        const prerequisiteRecord = (candidatePrerequisite && typeof candidatePrerequisite === 'object' ? candidatePrerequisite : {}) as Record<string, unknown>;
        return typeof prerequisiteRecord.objectApiName === 'string'
            ? [{
                objectApiName: prerequisiteRecord.objectApiName,
                recordCount: Number(prerequisiteRecord.recordCount) || 0,
                countText: typeof prerequisiteRecord.countText === 'string' ? prerequisiteRecord.countText : '',
                columns: Array.isArray(prerequisiteRecord.columns) ? prerequisiteRecord.columns.map(String) : [],
                rows: Array.isArray(prerequisiteRecord.rows) ? prerequisiteRecord.rows : []
            }]
            : [];
    });
}

// THE HEADING, THE COUNT'S LABEL AND THE BUTTONS, AS THE LAST LOAD AND THE RUN IN FLIGHT LEAVE THEM; drawUpdaterLoadButtons CALLS THIS FOR EVERY OBJECT
export function drawNewRecordsControls(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState): void {

    const objectApiName = newRecordsState.objectApiName;
    drawNewRecordsUnder(newRecordsState);
    const newRecordsParent = findChosenParent(newRecordsState);
    const parentName = newRecordsParent ? newRecordsParent.parentObjectApiName : 'parent';
    const chain = findPrerequisiteChain(treeState, newRecordsState);
    const hasPrerequisites = !!chain && !chain.blocker && chain.prerequisites.length > 0;
    // THE OBJECT CHOSEN IN Under MAY ITSELF BE CREATED FIRST (#751): THE RECORDS THEN GO UNDER ITS NEW ONES
    const isParentCreatedFirst = hasPrerequisites && !!chain && chain.prerequisites.some(function (prerequisite) { return prerequisite.objectApiName === parentName; });
    // THE READER MAY CHOOSE THE RECORDS UNDER GOES UNDER FROM THE ORG (#822): THE COUNT IS THEN PER CHOSEN RECORD
    const chosenUnderOffer = findChosenUnderOffer(chain);
    const chosenUnderCount = chosenUnderOffer ? readChosenRecords(treeState, objectApiName, chosenUnderOffer.fieldApiName).length : 0;
    const countLabel = objectApiName + ' records per ' + (chosenUnderOffer ? 'chosen ' : isParentCreatedFirst ? 'new ' : 'loaded ') + parentName + ' record';
    const generateLabel = hasPrerequisites ? RECIPE_COCKPIT_UPDATER_PREREQUISITES_GENERATE_LABEL : RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATE_LABEL;
    drawLookupSources(treeState, newRecordsState, chain);
    drawNewRecordsPrerequisites(treeState, newRecordsState, chain);
    const reason = findNewRecordsReason(treeState, newRecordsState, chain || null);
    const isThisObjectRunning = runLocks.updaterLoadRunningTreeKey === treeState.tree.treeKey && runLocks.updaterNewRecordsObjectApiName === objectApiName;
    const isGenerating = runLocks.updaterRunKind === 'generateNew' && isThisObjectRunning;
    const isInserting = runLocks.updaterRunKind === 'insertNew' && isThisObjectRunning;
    const insertReason = findNewRecordsInsertReason(treeState, newRecordsState, chain || null);

    newRecordsState.headingElement.textContent = chosenUnderOffer
        ? 'Add new ' + objectApiName + ' records under the ' + pluralize(chosenUnderCount, parentName + ' record', parentName + ' records') + ' chosen.'
        : isParentCreatedFirst
            ? 'Add new ' + objectApiName + ' records under new ' + parentName + ' records, created first.'
            : newRecordsParent
                ? 'Add new ' + objectApiName + ' records under the ' + pluralize(newRecordsParent.parentRecordCount, parentName + ' record', parentName + ' records') + ' loaded.'
                : 'Add new ' + objectApiName + ' records under the records a load read of the object above it.';
    newRecordsState.countLabelElement.textContent = countLabel;
    newRecordsState.countInputElement.setAttribute('aria-label', countLabel);
    newRecordsState.generateElement.textContent = isGenerating ? RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATING_LABEL : generateLabel;
    newRecordsState.generateElement.setAttribute('aria-label', generateLabel + ' of ' + objectApiName);
    newRecordsState.generateElement.disabled = reason !== '';
    newRecordsState.generateElement.setAttribute('title', reason);
    newRecordsState.reasonElement.textContent = isGenerating || isInserting ? '' : reason;
    newRecordsState.insertElement.textContent = isInserting ? RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERTING_LABEL : RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL;
    newRecordsState.insertElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL + ' of ' + objectApiName);
    newRecordsState.insertElement.disabled = insertReason !== '';
    newRecordsState.insertElement.setAttribute('title', insertReason || (hasPrerequisites ? RECIPE_COCKPIT_UPDATER_PREREQUISITES_INSERT_TITLE : RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_TITLE));
    newRecordsState.underSelectElement.disabled = runLocks.updaterLoadRunningTreeKey !== null;
    newRecordsState.tagBoxElement.disabled = runLocks.updaterLoadRunningTreeKey !== null;

    // A FIELD THE LAST LOAD LEFT OUT IS LOCKED AND UNTICKED UNTIL A LOAD READS IT: THE HOST WOULD REFUSE THE WHOLE REQUEST FOR IT
    const unreadFieldApiNames = newRecordsState.readUnreadFieldApiNames();
    newRecordsState.fieldStates.forEach(function (fieldState, fieldIndex) {
        const lockReason = unreadFieldApiNames.indexOf(fieldState.field.fieldApiName) !== -1 ? RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON : newRecordsState.baseLockReasons[fieldIndex];
        if (lockReason === fieldState.lockReason) { return; }
        fieldState.lockReason = lockReason;
        if (lockReason && hasOwnKey(newRecordsState.fieldTreeState.updaterChosenFieldKeys, fieldState.fieldKey)) {
            delete newRecordsState.fieldTreeState.updaterChosenFieldKeys[fieldState.fieldKey];
            newRecordsState.fieldObjectState.chosenFieldCount--;
        }
        drawUpdaterFieldChoice(newRecordsState.fieldTreeState, newRecordsState.fieldObjectState, fieldState);
        drawUpdaterObjectCount(newRecordsState.fieldObjectState);
    });

    drawNewRecordsFieldTable(newRecordsState);

    const pagerElements = newRecordsState.pagerElements;
    if (pagerElements) {
        const isHeld = runLocks.updaterLoadRunningTreeKey !== null || newRecordsState.isPageRequested;
        pagerElements.previousElement.disabled = isHeld || pagerElements.isPreviousAtEnd;
        pagerElements.nextElement.disabled = isHeld || pagerElements.isNextAtEnd;
    }

}

// THE MARKERS, THE SAMPLE DIE AND ↗ yml AT A ROW'S RIGHT END (#748), AS THE TREECIPE TAB DRAWS THEM; THE DIE RUNS THE TREE FIELD'S OWN EXPRESSION
function appendNewRecordsFieldTrailing(panelOptions: INewRecordsPanelOptions, fieldState: IUpdaterFieldRowState, rowElement: HTMLElement): void {

    const field = fieldState.field;
    let fakerValueButtonElement: HTMLButtonElement | null = null;
    const cardEditValue = panelOptions.readCardEditValue ? panelOptions.readCardEditValue(field.fieldApiName) : undefined;
    if (panelOptions.fakerValueTestObject && field.recipeValue && canTestFakerValue(panelOptions.fakerValueTestObject, fieldState, cardEditValue)) {
        const fakerValueTestElements = buildFakerValueTestElements(panelOptions.fakerValueTestObject, fieldState);
        fieldState.fakerValueTestElement = fakerValueTestElements.buttonElement;
        fieldState.fakerValueExampleElement = fakerValueTestElements.exampleElement;
        fakerValueButtonElement = fakerValueTestElements.buttonElement;
    }
    const sourceLinkElement = panelOptions.recipeFilePath && field.lineNumber ? buildSourceLink('treeFieldSource', '↗ yml', panelOptions.recipeFilePath, field.lineNumber) : null;
    const trailingElement = buildFieldRowTrailing(field, fakerValueButtonElement, sourceLinkElement);

    if (trailingElement) { ( rowElement.firstChild as HTMLElement ).appendChild(trailingElement); }
    if (fieldState.fakerValueExampleElement) { rowElement.appendChild(fieldState.fakerValueExampleElement); }

}

/*
    "All fields" or "Standard fields" (#748): every unlocked field of the scope is ticked, or, when
    every one already is, unticked -- in this panel only. A locked field (the lookup Under sets, a
    read-only or derived field) is never in the count, as on the Treecipe tab.
*/
function chooseFieldScope(newRecordsState: IUpdaterNewRecordsState, fieldScope: 'all' | 'standard'): void {

    const checkedState = fieldScope === 'all' ? newRecordsState.selectAllCheckedState : newRecordsState.selectStandardCheckedState;
    const isChoosing = checkedState !== 'true';
    const chosenFieldKeys = newRecordsState.fieldTreeState.updaterChosenFieldKeys;

    newRecordsState.fieldStates.forEach(function (fieldState) {
        if (fieldState.lockReason || ( fieldScope === 'standard' && !isStandardFieldApiName(fieldState.field.fieldApiName) )) { return; }
        const isChosen = hasOwnKey(chosenFieldKeys, fieldState.fieldKey);
        if (isChoosing && !isChosen) {
            chosenFieldKeys[fieldState.fieldKey] = true;
            newRecordsState.fieldObjectState.chosenFieldCount++;
        } else if (!isChoosing && isChosen) {
            delete chosenFieldKeys[fieldState.fieldKey];
            newRecordsState.fieldObjectState.chosenFieldCount--;
        }
        drawUpdaterFieldChoice(newRecordsState.fieldTreeState, newRecordsState.fieldObjectState, fieldState);
    });

    drawUpdaterObjectCount(newRecordsState.fieldObjectState);
    drawNewRecordsFieldTable(newRecordsState);

}

/*
    The Adapter's filter narrows the panel to the rows of the fields it found (#830). Everything
    around the rows is hidden meanwhile, Generate records and Insert records included, so nothing
    acts on a row that is not on screen; each part keeps what it held, and is back when the
    filter is cleared.
*/
export function narrowNewRecords(newRecordsState: IUpdaterNewRecordsState, narrowedToLowerFieldNames: Record<string, true> | null): void {
    newRecordsState.narrowedToLowerFieldNames = narrowedToLowerFieldNames;
    setShown(newRecordsState.setupElement, !narrowedToLowerFieldNames);
    setShown(newRecordsState.runElement, !narrowedToLowerFieldNames);
    drawNewRecordsFieldTable(newRecordsState);
}

/*
    The controls row's boxes and which rows show (#748): All fields and Standard fields read this
    panel's ticks; Required, VR and Formula widen each other and Hide unselected then narrows them,
    as on the Treecipe tab. A locked row is not the reader's to untick, so Hide unselected keeps it.
*/
function drawNewRecordsFieldTable(newRecordsState: IUpdaterNewRecordsState): void {

    const objectApiName = newRecordsState.objectApiName;
    const chosenFieldKeys = newRecordsState.fieldTreeState.updaterChosenFieldKeys;
    const counts = { all: { untickable: 0, ticked: 0 }, standard: { untickable: 0, ticked: 0 } };

    newRecordsState.fieldStates.forEach(function (fieldState) {
        if (fieldState.lockReason) { return; }
        const isChosen = hasOwnKey(chosenFieldKeys, fieldState.fieldKey);
        counts.all.untickable++;
        if (isChosen) { counts.all.ticked++; }
        if (isStandardFieldApiName(fieldState.field.fieldApiName)) {
            counts.standard.untickable++;
            if (isChosen) { counts.standard.ticked++; }
        }
    });

    newRecordsState.selectAllCheckedState = drawFieldScopeCheck(newRecordsState.selectAllElement, newRecordsState.selectAllCheckElement, counts.all, false, objectApiName, RECIPE_COCKPIT_SELECT_ALL_FIELDS_LABEL, 'field', 'fields');
    newRecordsState.selectStandardCheckedState = drawFieldScopeCheck(newRecordsState.selectStandardElement, newRecordsState.selectStandardCheckElement, counts.standard, false, objectApiName, RECIPE_COCKPIT_STANDARD_FIELDS_LABEL, 'standard field', 'standard fields');

    // WITH NOTHING UNTICKED IT HIDES NOTHING, SO IT TURNS ITSELF OFF AND WAITS, AS THE TREECIPE TAB'S DOES
    const unselectedCount = counts.all.untickable - counts.all.ticked;
    if (unselectedCount === 0) { newRecordsState.isHidingUnselected = false; }
    drawHideUnselectedCheck({ toggleElement: newRecordsState.hideUnselectedElement, labelElement: newRecordsState.hideUnselectedLabelElement, checkElement: newRecordsState.hideUnselectedCheckElement },
        objectApiName, { reason: unselectedCount === 0 ? RECIPE_COCKPIT_NO_UNSELECTED_FIELDS_NOTE : '', unselectedCount: unselectedCount }, newRecordsState.isHidingUnselected);

    drawFieldMarkerFilterChecks(newRecordsState);
    const activeFilterKinds = readActiveMarkerFilterKinds(newRecordsState);
    const narrowedToLowerFieldNames = newRecordsState.narrowedToLowerFieldNames;
    let shownFieldCount = 0;
    newRecordsState.fieldStates.forEach(function (fieldState) {
        // WHILE THE ADAPTER'S FILTER NARROWS THE VIEW, ITS OWN BOXES ARE HIDDEN AND DO NOT APPLY: A ROW THE FILTER FOUND IS NEVER HIDDEN BY A BOX THE READER CANNOT SEE
        const isShown = narrowedToLowerFieldNames
            ? hasOwnKey(narrowedToLowerFieldNames, fieldState.field.fieldApiName.toLowerCase())
            : isFieldMarkerFilterMatch(activeFilterKinds, fieldState.field)
                && ( !newRecordsState.isHidingUnselected || !!fieldState.lockReason || hasOwnKey(chosenFieldKeys, fieldState.fieldKey) );
        if (fieldState.rowElement) { setShown(fieldState.rowElement, isShown); }
        if (isShown) { shownFieldCount++; }
    });

    const isEmpty = !narrowedToLowerFieldNames && activeFilterKinds.length > 0 && shownFieldCount === 0 && newRecordsState.fieldStates.length > 0;
    newRecordsState.emptyNoteElement.textContent = isEmpty
        ? describeNoFilteredFields(newRecordsState, newRecordsState.isHidingUnselected ? [RECIPE_COCKPIT_HIDE_UNSELECTED_FIELDS_LABEL] : [])
        : '';
    setShown(newRecordsState.emptyNoteElement, isEmpty);

}

function requestNewRecords(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState): void {

    if (renderedSequence === null || findNewRecordsReason(treeState, newRecordsState) !== '') { return; }

    const objectApiName = newRecordsState.objectApiName;
    const countText = String(newRecordsState.countInputElement.value || '').trim();
    const countPerParent = Number(countText);

    if (!/^[1-9][0-9]*$/.test(countText) || !Number.isSafeInteger(countPerParent)) {
        newRecordsState.refusalElement.textContent = 'The count per loaded record must be a whole number of one or more.';
        setShown(newRecordsState.refusalElement, true);
        return;
    }
    newRecordsState.refusalElement.textContent = '';
    setShown(newRecordsState.refusalElement, false);

    // EACH OBJECT TO CREATE FIRST (#751) WITH THE COUNT TYPED FOR IT, AS THE HOST'S OWN CHAIN LISTS THEM
    const chain = findPrerequisiteChain(treeState, newRecordsState);
    const chainPrerequisites = chain && !chain.blocker ? chain.prerequisites : [];
    const prerequisites: Array<{ objectApiName: string; countPerParent: number }> = [];
    for (let prerequisiteIndex = 0; prerequisiteIndex < chainPrerequisites.length; prerequisiteIndex++) {
        const prerequisiteObjectApiName = chainPrerequisites[prerequisiteIndex].objectApiName;
        const prerequisiteCountText = (hasOwnKey(newRecordsState.prerequisiteCountTexts, prerequisiteObjectApiName) ? newRecordsState.prerequisiteCountTexts[prerequisiteObjectApiName] : '1').trim();
        if (!/^[1-9][0-9]*$/.test(prerequisiteCountText) || !Number.isSafeInteger(Number(prerequisiteCountText))) {
            newRecordsState.refusalElement.textContent = 'The count of ' + prerequisiteObjectApiName + ' records to create first must be a whole number of one or more.';
            setShown(newRecordsState.refusalElement, true);
            return;
        }
        prerequisites.push({ objectApiName: prerequisiteObjectApiName, countPerParent: Number(prerequisiteCountText) });
    }

    const fields: IAdapterChildFieldRequest[] = [];
    newRecordsState.fieldStates.forEach(function (fieldState) {
        if (fieldState.lockReason || !hasOwnKey(newRecordsState.fieldTreeState.updaterChosenFieldKeys, fieldState.fieldKey)) { return; }
        const fieldRequest: IAdapterChildFieldRequest = { fieldApiName: fieldState.field.fieldApiName };
        if (hasOwnKey(newRecordsState.fieldTreeState.updaterEditedValues, fieldState.fieldKey)) { fieldRequest.value = newRecordsState.fieldTreeState.updaterEditedValues[fieldState.fieldKey]; }
        fields.push(fieldRequest);
    });

    runLocks.updaterLoadRunningTreeKey = treeState.tree.treeKey;
    runLocks.updaterRunKind = 'generateNew';
    runLocks.updaterNewRecordsObjectApiName = objectApiName;
    drawUpdaterLoadButtons();
    const chosenParent = findChosenParent(newRecordsState);
    vscodeApi.postMessage({
        command: 'generateUpdaterNewRecords', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence, objectApiName: objectApiName, lookupFieldApiName: chosenParent ? chosenParent.lookupFieldApiName : undefined, countPerParent: countPerParent,
        ...(chain && !chain.blocker && RecipeCockpitNewRecordPrerequisites.isChainRun(chain) ? { prerequisites: prerequisites, optionalLookupKeys: Object.keys(newRecordsState.tickedOptionalLookupKeys) } : {}),
        ...(chain && chain.lookupOffers ? { lookupSources: newRecordsState.lookupSources } : {}),
        tagWithParentName: newRecordsState.tagBoxElement.checked === true,
        fields: fields
    });

}

function requestNewRecordsInsert(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState): void {

    if (renderedSequence === null || findNewRecordsInsertReason(treeState, newRecordsState) !== '') { return; }

    runLocks.updaterLoadRunningTreeKey = treeState.tree.treeKey;
    runLocks.updaterRunKind = 'insertNew';
    runLocks.updaterNewRecordsObjectApiName = newRecordsState.objectApiName;
    drawUpdaterLoadButtons();
    vscodeApi.postMessage({ command: 'insertUpdaterNewRecords', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence, objectApiName: newRecordsState.objectApiName });

}

// AN OBJECT'S NEW RECORDS ARE DRAWN ONLY ON THE MODEL THEY WERE GENERATED ON; A TAB NOT YET BUILT DRAWS THEM WHEN IT IS
export function renderUpdaterNewRecords(newRecordsMessage: IUpdaterNewRecordsMessage): void {

    if (renderedSequence === null || newRecordsMessage.renderSequence !== renderedSequence || typeof newRecordsMessage.objectApiName !== 'string') { return; }

    const treeState = findTreeState(newRecordsMessage.treeKey);
    if (!treeState) { return; }

    treeState.updaterNewRecordsMessages[newRecordsMessage.objectApiName] = newRecordsMessage;
    const newRecordsState = findNewRecordsState(treeState, newRecordsMessage.objectApiName);
    if (newRecordsState) {
        newRecordsState.previewPageIndex = 0;
        newRecordsState.previewRows = null;
        newRecordsState.isPageRequested = false;
        drawNewRecordsPreview(treeState, newRecordsState);
    }

}

export function renderUpdaterNewRecordsPage(pageMessage: IUpdaterNewRecordsPageMessage): void {

    if (renderedSequence === null || pageMessage.renderSequence !== renderedSequence) { return; }

    const treeState = findTreeState(pageMessage.treeKey);
    const newRecordsState = treeState ? findNewRecordsState(treeState, pageMessage.objectApiName) : undefined;
    const pageIndex = Number(pageMessage.pageIndex);

    if (!treeState || !newRecordsState || !Number.isInteger(pageIndex) || pageIndex < 0 || !Array.isArray(pageMessage.rows)) { return; }

    const isMovingForward = pageIndex > newRecordsState.previewPageIndex;
    newRecordsState.previewPageIndex = pageIndex;
    newRecordsState.previewRows = pageMessage.rows;
    newRecordsState.isPageRequested = false;
    drawNewRecordsPreview(treeState, newRecordsState);

    // THE PAGER WAS REDRAWN WITH THE TABLE, SO THE KEYBOARD'S PLACE GOES BACK TO THE BUTTON PRESSED, OR TO THE OTHER AT AN END
    const pagerElements = newRecordsState.pagerElements;
    if (!pagerElements) { return; }
    const pressedElement = isMovingForward ? pagerElements.nextElement : pagerElements.previousElement;
    focusElement(pressedElement.disabled ? (isMovingForward ? pagerElements.previousElement : pagerElements.nextElement) : pressedElement);

}

// A NEW LOAD, A PARENT CHANGE OR A SPENT UPDATE LETS THE NEW RECORDS GO WITH THE LOADED ONES THEY WERE GENERATED UNDER
export function clearUpdaterNewRecords(): void {
    clearAdapterLookupRecords();
    treeStates.forEach(function (treeState) {
        treeState.updaterNewRecordsMessages = Object.create(null);
        listNewRecordsStates(treeState).forEach(function (newRecordsState) {
            newRecordsState.previewRows = null;
            newRecordsState.previewPageIndex = 0;
            drawNewRecordsPreview(treeState, newRecordsState);
        });
    });
}

function drawNewRecordsPreview(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState): void {

    const objectApiName = newRecordsState.objectApiName;
    const previewElement = newRecordsState.previewElement;
    const previewMessage = hasOwnKey(treeState.updaterNewRecordsMessages, objectApiName) ? treeState.updaterNewRecordsMessages[objectApiName] : null;
    previewElement.textContent = '';
    newRecordsState.pagerElements = null;

    if (!previewMessage) {
        setShown(previewElement, false);
        return;
    }

    // INSERTED (#725): THE HOST LET THE RECORDS GO, SO THE TAB SAYS HOW MANY THE ORG HOLDS WHERE THE PREVIEW WAS
    const insertedRecordCount = Number(previewMessage.insertedRecordCount) || 0;
    if (insertedRecordCount > 0) {
        previewElement.appendChild(createElement('div', 'updaterNewRecordsSummary updaterNewRecordsInserted muted',
            pluralize(insertedRecordCount, 'new ' + objectApiName + ' record was', 'new ' + objectApiName + ' records were') + ' inserted into the org. Load records again to see them.'));
        setShown(previewElement, true);
        drawNewRecordsControls(treeState, newRecordsState);
        return;
    }

    const columns: string[] = Array.isArray(previewMessage.columns) ? previewMessage.columns.map(String) : [];
    const pageIndex = newRecordsState.previewPageIndex;
    const rows: unknown[] = newRecordsState.previewRows || (Array.isArray(previewMessage.rows) ? previewMessage.rows : []);
    const recordCount = Number(previewMessage.recordCount) || 0;
    const pageCount = Math.max(Number(previewMessage.pageCount) || 0, 1);

    // THE RECORDS CREATED FIRST (#751), PARENTS FIRST, THE FIRST PAGE OF EACH: A LOOKUP TO A NEW RECORD SHOWS THAT RECORD'S REFERENCE UNTIL THE ORG GIVES IT AN Id
    readPreviewPrerequisites(previewMessage).forEach(function (previewPrerequisite) {
        const shownRowCount = previewPrerequisite.rows.length;
        previewElement.appendChild(createElement('div', 'updaterNewRecordsSummary updaterPrerequisiteSummary muted',
            pluralize(previewPrerequisite.recordCount, 'new ' + previewPrerequisite.objectApiName + ' record', 'new ' + previewPrerequisite.objectApiName + ' records') + ', ' + previewPrerequisite.countText
                + (shownRowCount < previewPrerequisite.recordCount ? ', the first ' + shownRowCount + ' shown' : '')));
        if (previewPrerequisite.columns.length > 0) { previewElement.appendChild(buildRecordTable(previewPrerequisite.columns, previewPrerequisite.rows)); }
    });

    previewElement.appendChild(createElement('div', 'updaterNewRecordsSummary muted',
        pluralize(recordCount, 'new ' + objectApiName + ' record', 'new ' + objectApiName + ' records') + ', ' + String(previewMessage.countPerParent) + ' per ' + String(previewMessage.parentObjectApiName) + ' record'));
    if (columns.length > 0) { previewElement.appendChild(buildRecordTable(columns, rows)); }

    const pagerElement = createElement('div', 'updaterRecordsPager');
    const pageLabelElement = createElement('span', 'updaterRecordsPageLabel muted', 'Page ' + (pageIndex + 1) + ' of ' + pageCount);
    // A NEW PAGE IS SAID ALOUD: THE TABLE IS REDRAWN UNDER THE READER
    pageLabelElement.setAttribute('aria-live', 'polite');

    if (pageCount > 1) {
        const previousElement = createButton('secondary', 'updaterNewRecordsPrevious', RECIPE_COCKPIT_UPDATER_PREVIOUS_PAGE_LABEL, 'compact');
        const nextElement = createButton('secondary', 'updaterNewRecordsNext', RECIPE_COCKPIT_UPDATER_NEXT_PAGE_LABEL, 'compact');
        previousElement.setAttribute('aria-label', 'Previous page of new ' + objectApiName + ' records');
        nextElement.setAttribute('aria-label', 'Next page of new ' + objectApiName + ' records');
        const requestPage = function (requestedPageIndex: number): void {
            if (renderedSequence === null || newRecordsState.isPageRequested || runLocks.updaterLoadRunningTreeKey !== null) { return; }
            newRecordsState.isPageRequested = true;
            drawNewRecordsControls(treeState, newRecordsState);
            vscodeApi.postMessage({ command: 'loadUpdaterNewRecordsPage', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence, objectApiName: objectApiName, pageIndex: requestedPageIndex });
        };
        previousElement.addEventListener('click', function () { requestPage(pageIndex - 1); });
        nextElement.addEventListener('click', function () { requestPage(pageIndex + 1); });
        pagerElement.appendChild(previousElement);
        pagerElement.appendChild(pageLabelElement);
        pagerElement.appendChild(nextElement);
        newRecordsState.pagerElements = { previousElement: previousElement, nextElement: nextElement, isPreviousAtEnd: pageIndex === 0, isNextAtEnd: pageIndex >= pageCount - 1 };
    } else {
        pagerElement.appendChild(pageLabelElement);
    }

    previewElement.appendChild(pagerElement);
    setShown(previewElement, true);
    drawNewRecordsControls(treeState, newRecordsState);

}
