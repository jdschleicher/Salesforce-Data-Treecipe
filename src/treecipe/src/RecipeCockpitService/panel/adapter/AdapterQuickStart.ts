import { createButton, createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    LookupSourceReason,
    RECIPE_COCKPIT_UPDATER_QUICK_START_HEADING,
    RECIPE_COCKPIT_UPDATER_QUICK_START_LOAD_LABEL,
    RECIPE_COCKPIT_UPDATER_QUICK_START_LOADING_LABEL,
    RECIPE_COCKPIT_UPDATER_QUICK_START_NO_OBJECT_REASON,
    RECIPE_COCKPIT_UPDATER_QUICK_START_NO_RECORD_PICKED_REASON,
    RECIPE_COCKPIT_UPDATER_QUICK_START_NOTE,
    RECIPE_COCKPIT_UPDATER_QUICK_START_OBJECT_LABEL,
    RECIPE_COCKPIT_UPDATER_QUICK_START_SEARCH_BOX_NAME,
    RECIPE_COCKPIT_UPDATER_QUICK_START_SEARCH_BUTTON_NAME,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_LABEL,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_PLACEHOLDER,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCHING_LABEL
} from '../../RecipeCockpitAdapterConstants';
import { drawUpdaterParentChip, listUpdaterObjectsUnder, openUpdaterNewRecordsView, readUpdaterParentChoice, showUpdaterStructureStep } from './AdapterTab';
import type {
    AdapterPanelMessage,
    IAdapterFoundRecord,
    IAdapterQuickStartReadyMessage,
    IAdapterQuickStartSearchMessage,
    IAdapterQuickStartState,
    IAdapterTreeState
} from './AdapterTypes';
import { vscodeApi as cockpitVscodeApi } from '../RecipeCockpitPanelConnection';
import { runLocks } from '../RecipeCockpitRunLocks';
import { findTreeState, renderedSequence } from '../shell/PanelRender';

// THIS MODULE POSTS ONLY ITS OWN COMMANDS: THE TYPE HOLDS EVERY MESSAGE TO THEM
const vscodeApi: { postMessage(message: AdapterPanelMessage): void } = cockpitVscodeApi;

// AN ANSWER HOLDS AT MOST THE HOST'S SEARCH LIMIT; MORE IS NOT DRAWN
const QUICK_START_RECORD_LIMIT = 50;

/*
    Step 1's "Or start from one record" (#822): the parent object step 1's select names, searched
    for one record by name or Id in the sandbox selected, a radio per record found, the object to
    make new records of, and Load and generate. The panel posts the record's INDEX in the host's
    answer and the object's name; the host builds the WHERE, loads the path and answers with
    adapterQuickStartReady, which opens that object's Generate new records.
*/
export function buildAdapterQuickStart(treeState: IAdapterTreeState): HTMLElement {

    const treeKey = treeState.tree.treeKey;
    const quickStartElement = createElement('div', 'updaterQuickStart');
    quickStartElement.setAttribute('role', 'group');
    quickStartElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_QUICK_START_HEADING);
    quickStartElement.appendChild(createElement('div', 'updaterQuickStartHeading', RECIPE_COCKPIT_UPDATER_QUICK_START_HEADING));
    quickStartElement.appendChild(createElement('div', 'updaterQuickStartNote muted', RECIPE_COCKPIT_UPDATER_QUICK_START_NOTE));

    const searchRowElement = createElement('div', 'updaterRecordSearchRow');
    const inputElement = createElement('input', 'updaterRecordSearchInput');
    inputElement.setAttribute('type', 'text');
    inputElement.setAttribute('maxlength', String(RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH));
    inputElement.setAttribute('placeholder', RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_PLACEHOLDER);
    inputElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_QUICK_START_SEARCH_BOX_NAME);
    const searchButtonElement = createButton('secondary', 'updaterQuickStartSearch', RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_LABEL, 'compact');
    searchButtonElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_QUICK_START_SEARCH_BUTTON_NAME);
    searchRowElement.appendChild(inputElement);
    searchRowElement.appendChild(searchButtonElement);
    quickStartElement.appendChild(searchRowElement);

    const failureElement = createElement('div', 'updaterRecordSearchFailure adapterChildRefusal');
    failureElement.setAttribute('role', 'alert');
    quickStartElement.appendChild(failureElement);
    const resultsElement = createElement('div', 'updaterQuickStartResults');
    quickStartElement.appendChild(resultsElement);

    const objectRowElement = createElement('div', 'updaterQuickStartObjectRow');
    const cardIdPart = treeKey.replace(/[^A-Za-z0-9_-]/g, '_');
    const selectId = 'updaterQuickStartObject-' + cardIdPart;
    const objectLabelElement = createElement('label', 'updaterQuickStartObjectLabel', RECIPE_COCKPIT_UPDATER_QUICK_START_OBJECT_LABEL);
    objectLabelElement.setAttribute('for', selectId);
    const objectSelectElement = createElement('select', 'updaterQuickStartObject');
    objectSelectElement.setAttribute('id', selectId);
    const loadButtonElement = createButton('secondary', 'updaterQuickStartLoad', RECIPE_COCKPIT_UPDATER_QUICK_START_LOAD_LABEL, 'compact');
    objectRowElement.appendChild(objectLabelElement);
    objectRowElement.appendChild(objectSelectElement);
    objectRowElement.appendChild(loadButtonElement);
    quickStartElement.appendChild(objectRowElement);
    const reasonElement = createElement('div', 'updaterQuickStartReason muted');
    quickStartElement.appendChild(reasonElement);

    const quickStart: IAdapterQuickStartState = {
        parentObjectApiName: '',
        search: { searchText: '', isSearching: false, hasAnswer: false, records: [], failureText: '', tickedIndexes: Object.create(null) },
        pickedIndex: null,
        objectApiName: '',
        resultsElement: resultsElement,
        failureElement: failureElement,
        inputElement: inputElement,
        searchButtonElement: searchButtonElement,
        objectSelectElement: objectSelectElement,
        loadButtonElement: loadButtonElement,
        reasonElement: reasonElement,
        pickElements: [],
        drawnOptionsKey: null,
        drawnResultsKey: '',
        // ONE RADIO GROUP PER CARD: TWO CARDS ON THE SAME PARENT OBJECT MUST NOT CLEAR EACH OTHER'S PICK
        pickGroupPrefix: 'updaterQuickStartPick-' + cardIdPart + '-'
    };
    treeState.adapterQuickStart = quickStart;

    const requestSearch = function (): void { requestQuickStartSearch(treeState, quickStart); };
    inputElement.addEventListener('input', function () { quickStart.search.searchText = inputElement.value; });
    inputElement.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); requestSearch(); }
    });
    searchButtonElement.addEventListener('click', requestSearch);
    objectSelectElement.addEventListener('change', function () {
        quickStart.objectApiName = String(objectSelectElement.value || '');
        drawAdapterQuickStart(treeState);
    });
    loadButtonElement.addEventListener('click', function () { requestQuickStartLoad(treeState, quickStart); });

    drawAdapterQuickStart(treeState);
    return quickStartElement;

}

/*
    The row as the state holds it. A new parent in step 1's select lets the last search go, since
    its records are of another object; the object select lists what step 2 draws under the parent.
    Every control waits while a run holds the window or a search is out.
*/
export function drawAdapterQuickStart(treeState: IAdapterTreeState): void {

    const quickStart = treeState.adapterQuickStart;
    if (!quickStart) { return; }

    const parentObjectApiName = readUpdaterParentChoice(treeState);
    if (parentObjectApiName !== quickStart.parentObjectApiName) {
        quickStart.parentObjectApiName = parentObjectApiName;
        quickStart.search = { searchText: quickStart.search.searchText, isSearching: false, hasAnswer: false, records: [], failureText: '', tickedIndexes: Object.create(null) };
        quickStart.pickedIndex = null;
    }

    const objectApiNames = listUpdaterObjectsUnder(treeState, parentObjectApiName);
    if (objectApiNames.indexOf(quickStart.objectApiName) === -1) { quickStart.objectApiName = objectApiNames[0] || ''; }
    const optionsKey = objectApiNames.join(',');
    if (quickStart.drawnOptionsKey !== optionsKey) {
        quickStart.objectSelectElement.textContent = '';
        objectApiNames.forEach(function (objectApiName) {
            const optionElement = createElement('option', '', objectApiName);
            optionElement.value = objectApiName;
            quickStart.objectSelectElement.appendChild(optionElement);
        });
        quickStart.drawnOptionsKey = optionsKey;
    }
    quickStart.objectSelectElement.value = quickStart.objectApiName;

    const isBusy = runLocks.updaterLoadRunningTreeKey !== null || quickStart.search.isSearching;
    const isThisLoading = runLocks.updaterLoadRunningTreeKey === treeState.tree.treeKey && runLocks.updaterRunKind === 'load';
    quickStart.inputElement.disabled = isBusy;
    quickStart.searchButtonElement.disabled = isBusy;
    quickStart.searchButtonElement.textContent = quickStart.search.isSearching ? RECIPE_COCKPIT_UPDATER_RECORD_SEARCHING_LABEL : RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_LABEL;
    quickStart.objectSelectElement.disabled = isBusy || objectApiNames.length === 0;

    quickStart.failureElement.textContent = quickStart.search.failureText;
    setShown(quickStart.failureElement, quickStart.search.failureText !== '');
    drawQuickStartResults(quickStart, isBusy);

    const loadReason = objectApiNames.length === 0 ? RECIPE_COCKPIT_UPDATER_QUICK_START_NO_OBJECT_REASON
        : quickStart.pickedIndex === null ? RECIPE_COCKPIT_UPDATER_QUICK_START_NO_RECORD_PICKED_REASON : '';
    quickStart.loadButtonElement.disabled = isBusy || loadReason !== '';
    quickStart.loadButtonElement.textContent = isThisLoading ? RECIPE_COCKPIT_UPDATER_QUICK_START_LOADING_LABEL : RECIPE_COCKPIT_UPDATER_QUICK_START_LOAD_LABEL;
    quickStart.reasonElement.textContent = loadReason;
    setShown(quickStart.reasonElement, loadReason !== '');

}

// THE RECORDS FOUND, A RADIO EACH IN A BORDERED ROW BOX; REDRAWN ONLY WHEN THE ANSWER OR THE PICK CHANGES
function drawQuickStartResults(quickStart: IAdapterQuickStartState, isBusy: boolean): void {

    const search = quickStart.search;
    const resultsKey = JSON.stringify([quickStart.parentObjectApiName, search.hasAnswer, search.failureText, search.records, quickStart.pickedIndex]);
    if (quickStart.drawnResultsKey !== resultsKey) {
        quickStart.resultsElement.textContent = '';
        quickStart.drawnResultsKey = resultsKey;
        quickStart.pickElements = [];
        if (search.hasAnswer && search.failureText === '' && search.records.length === 0) {
            quickStart.resultsElement.appendChild(createElement('div', 'updaterRecordSearchEmpty muted', LookupSourceReason.describeNoSearchMatch(quickStart.parentObjectApiName)));
        } else if (search.hasAnswer && search.records.length > 0) {
            const boxElement = createElement('div', 'treeFieldsBox updaterRecordSearchResults');
            boxElement.setAttribute('role', 'radiogroup');
            boxElement.setAttribute('aria-label', quickStart.parentObjectApiName + ' records found');
            search.records.forEach(function (foundRecord, recordIndex) {
                const rowElement = createElement('label', 'treeField updaterRecordSearchResult');
                const radioElement = createElement('input', 'updaterQuickStartPick');
                radioElement.setAttribute('type', 'radio');
                radioElement.setAttribute('name', quickStart.pickGroupPrefix + quickStart.parentObjectApiName);
                radioElement.setAttribute('aria-label', foundRecord.name + ' (' + foundRecord.recordId + ')');
                radioElement.checked = quickStart.pickedIndex === recordIndex;
                // click, NOT change: A CLICK IS WHAT EVERY COCKPIT CONTROL LISTENS FOR, AND A RADIO'S IS FIRED ONCE IT IS CHECKED
                radioElement.addEventListener('click', function () {
                    quickStart.pickedIndex = recordIndex;
                    quickStart.pickElements.forEach(function (pickElement, pickIndex) { pickElement.checked = pickIndex === recordIndex; });
                    drawQuickStartLoadReason(quickStart);
                });
                quickStart.pickElements.push(radioElement);
                rowElement.appendChild(radioElement);
                rowElement.appendChild(createElement('span', 'updaterRecordSearchName', foundRecord.name));
                rowElement.appendChild(createElement('span', 'updaterRecordSearchId muted', foundRecord.recordId));
                boxElement.appendChild(rowElement);
            });
            quickStart.resultsElement.appendChild(boxElement);
        }
    }

    quickStart.pickElements.forEach(function (radioElement) { radioElement.disabled = isBusy; });

}

// A PICK ONLY CHANGES WHETHER Load and generate CAN BE PRESSED; THE RADIOS ALREADY SHOW IT
function drawQuickStartLoadReason(quickStart: IAdapterQuickStartState): void {
    const isBusy = runLocks.updaterLoadRunningTreeKey !== null || quickStart.search.isSearching;
    const loadReason = quickStart.objectApiName === '' ? RECIPE_COCKPIT_UPDATER_QUICK_START_NO_OBJECT_REASON : '';
    quickStart.loadButtonElement.disabled = isBusy || loadReason !== '';
    quickStart.reasonElement.textContent = loadReason;
    setShown(quickStart.reasonElement, loadReason !== '');
}

function requestQuickStartSearch(treeState: IAdapterTreeState, quickStart: IAdapterQuickStartState): void {
    if (renderedSequence === null || quickStart.search.isSearching || runLocks.updaterLoadRunningTreeKey !== null || quickStart.parentObjectApiName === '') { return; }
    quickStart.search.isSearching = true;
    drawAdapterQuickStart(treeState);
    vscodeApi.postMessage({
        command: 'searchAdapterQuickStart', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence, parentObjectApiName: quickStart.parentObjectApiName,
        searchText: quickStart.search.searchText.slice(0, RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH)
    });
}

// STEP 2 FOR THE PARENT FIRST, SO THE RECORDS THE LOAD SENDS ARE DRAWN ON ITS OBJECTS; THE RUN LOCK IS THE LOAD'S, GIVEN BACK BY THE HOST'S updaterLoadState
function requestQuickStartLoad(treeState: IAdapterTreeState, quickStart: IAdapterQuickStartState): void {
    if (renderedSequence === null || runLocks.updaterLoadRunningTreeKey !== null || quickStart.pickedIndex === null || quickStart.objectApiName === '') { return; }
    const parentObjectApiName = quickStart.parentObjectApiName;
    // THE TYPED WHERE STAYS UNTIL adapterQuickStartReady REPLACES IT: A REFUSED LOAD LEAVES IT AS IT WAS
    showUpdaterStructureStep(treeState, parentObjectApiName);
    runLocks.updaterLoadRunningTreeKey = treeState.tree.treeKey;
    runLocks.updaterRunKind = 'load';
    drawAdapterQuickStart(treeState);
    vscodeApi.postMessage({
        command: 'quickStartAdapterLoad', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence, parentObjectApiName: parentObjectApiName,
        recordIndex: quickStart.pickedIndex, objectApiName: quickStart.objectApiName
    });
}

// EACH RECORD OF AN ANSWER WITH AN Id AND A NAME THAT ARE TEXT; ANYTHING ELSE IS DROPPED
function readFoundRecords(candidateRecords: unknown): IAdapterFoundRecord[] {
    const candidates: unknown[] = Array.isArray(candidateRecords) ? candidateRecords.slice(0, QUICK_START_RECORD_LIMIT) : [];
    return candidates.flatMap(function (candidateRecord) {
        const foundRecord = (candidateRecord && typeof candidateRecord === 'object' ? candidateRecord : {}) as Record<string, unknown>;
        return typeof foundRecord.recordId === 'string' && typeof foundRecord.name === 'string' ? [{ recordId: foundRecord.recordId, name: foundRecord.name }] : [];
    });
}

// A SEARCH'S ANSWER, DRAWN ONLY ON THE MODEL AND THE PARENT IT WAS ASKED FOR; A NEW ANSWER LETS THE LAST PICK GO
export function renderAdapterQuickStartSearch(searchMessage: IAdapterQuickStartSearchMessage): void {
    if (renderedSequence === null || searchMessage.renderSequence !== renderedSequence) { return; }
    const treeState = findTreeState(searchMessage.treeKey);
    const quickStart = treeState ? treeState.adapterQuickStart : null;
    if (!treeState || !quickStart || searchMessage.parentObjectApiName !== quickStart.parentObjectApiName) { return; }
    quickStart.search.isSearching = false;
    quickStart.search.hasAnswer = true;
    quickStart.search.records = readFoundRecords(searchMessage.records);
    quickStart.search.failureText = typeof searchMessage.failureText === 'string' ? searchMessage.failureText : '';
    quickStart.pickedIndex = null;
    drawAdapterQuickStart(treeState);
}

// THE QUICK START'S LOAD LANDED: THE HOST'S WHERE BECOMES STEP 1'S, SO THE CHIP SAYS WHICH RECORD, AND THE OBJECT'S Generate new records OPENS
export function renderAdapterQuickStartReady(readyMessage: IAdapterQuickStartReadyMessage): void {
    if (renderedSequence === null || readyMessage.renderSequence !== renderedSequence
            || typeof readyMessage.objectApiName !== 'string' || typeof readyMessage.parentWhereClause !== 'string') { return; }
    const treeState = findTreeState(readyMessage.treeKey);
    if (!treeState || readyMessage.parentObjectApiName !== treeState.updaterParentObjectApiName) { return; }
    treeState.updaterParentWhereText = readyMessage.parentWhereClause;
    treeState.updaterParentWhereInputElement.value = readyMessage.parentWhereClause;
    drawUpdaterParentChip(treeState);
    openUpdaterNewRecordsView(treeState, readyMessage.objectApiName);
}
