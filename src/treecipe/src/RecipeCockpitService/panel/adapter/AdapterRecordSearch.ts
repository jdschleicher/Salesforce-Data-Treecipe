import { createButton, createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    LookupSourceReason,
    RECIPE_COCKPIT_UPDATER_CHOSEN_RECORD_LIMIT,
    RECIPE_COCKPIT_UPDATER_RECORD_CHOOSE_LABEL,
    RECIPE_COCKPIT_UPDATER_RECORD_CLEAR_LABEL,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_LABEL,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_NOTE,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_PLACEHOLDER,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCHING_LABEL
} from '../../RecipeCockpitAdapterConstants';
import { RecipeCockpitNewRecordPrerequisites } from '../../RecipeCockpitNewRecordPrerequisites';
import type { INewRecordLookupOffer } from '../../RecipeCockpitNewRecordPrerequisites';
import { drawUpdaterLoadButtons } from './AdapterLoadAndUpdate';
import { listNewRecordsStates } from './AdapterNewRecords';
import type { AdapterPanelMessage, IAdapterFoundRecord, IAdapterLookupChoicesMessage, IAdapterLookupSearchMessage, IAdapterLookupSearchState, IAdapterTreeState, IUpdaterNewRecordsState } from './AdapterTypes';
import { hasOwnKey } from '../RecipeCockpitOwnKey';
import { vscodeApi as cockpitVscodeApi } from '../RecipeCockpitPanelConnection';
import { runLocks } from '../RecipeCockpitRunLocks';
import { findTreeState, renderedSequence, treeStates } from '../shell/PanelRender';

// THIS MODULE POSTS ONLY ITS OWN COMMANDS: THE TYPE HOLDS EVERY MESSAGE TO THEM
const vscodeApi: { postMessage(message: AdapterPanelMessage): void } = cockpitVscodeApi;

/*
    "Choose existing records" (#822): under a lookup of Generate new records set to that source,
    a search of the org the records were loaded from, by name or Id, and the records it found,
    each with a tick. "Use ticked records" posts the ticks as INDEXES of the host's last answer,
    never an Id, and the host answers with every lookup's chosen records, which the Parents block
    then names and counts. The text typed and the ticks are this panel's own.
*/

const ONE_LOOKUP_SEARCH: IAdapterLookupSearchState = { searchText: '', isSearching: false, hasAnswer: false, records: [], failureText: '', tickedIndexes: Object.create(null) };

export function readLookupSearch(newRecordsState: IUpdaterNewRecordsState, fieldApiName: string): IAdapterLookupSearchState {
    if (!hasOwnKey(newRecordsState.lookupSearches, fieldApiName)) {
        newRecordsState.lookupSearches[fieldApiName] = { ...ONE_LOOKUP_SEARCH, tickedIndexes: Object.create(null) };
    }
    return newRecordsState.lookupSearches[fieldApiName];
}

// THE RECORDS THE HOST HOLDS AS CHOSEN FOR ONE LOOKUP OF THE OBJECT; NONE BEFORE ONE IS CHOSEN
export function readChosenRecords(treeState: IAdapterTreeState, objectApiName: string, fieldApiName: string): IAdapterFoundRecord[] {
    const lookupKey = RecipeCockpitNewRecordPrerequisites.buildLookupKey(objectApiName, fieldApiName);
    return hasOwnKey(treeState.adapterLookupChoices, lookupKey) ? treeState.adapterLookupChoices[lookupKey] : [];
}

/*
    The search block of one lookup, drawn when its source is Choose existing records: the box, its
    Search button, the answer's records with a tick each in a bordered row box, and the buttons that
    hand the ticks to the host. Every control is added to the Parents block's list, so a run in
    flight disables them with the rest.
*/
export function buildRecordSearch(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, lookupOffer: INewRecordLookupOffer): HTMLElement {

    const objectApiName = newRecordsState.objectApiName;
    const fieldApiName = lookupOffer.fieldApiName;
    const parentObjectApiName = lookupOffer.parentObjectApiName;
    const lookupSearch = readLookupSearch(newRecordsState, fieldApiName);
    const controlElements = newRecordsState.lookupSourceControlElements;
    const searchElement = createElement('div', 'updaterRecordSearch');

    const searchRowElement = createElement('div', 'updaterRecordSearchRow');
    const inputElement = createElement('input', 'updaterRecordSearchInput');
    inputElement.setAttribute('type', 'text');
    inputElement.setAttribute('maxlength', String(RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH));
    inputElement.setAttribute('placeholder', RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_PLACEHOLDER);
    inputElement.setAttribute('aria-label', 'Search ' + parentObjectApiName + ' records for ' + objectApiName + '.' + fieldApiName);
    inputElement.value = lookupSearch.searchText;
    const searchButtonElement = createButton('secondary', 'updaterRecordSearchButton', lookupSearch.isSearching ? RECIPE_COCKPIT_UPDATER_RECORD_SEARCHING_LABEL : RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_LABEL, 'compact');
    searchButtonElement.setAttribute('aria-label', 'Search ' + parentObjectApiName + ' records');
    const requestSearch = function (): void { requestLookupSearch(treeState, newRecordsState, fieldApiName); };
    inputElement.addEventListener('input', function () { lookupSearch.searchText = inputElement.value; });
    inputElement.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); requestSearch(); }
    });
    searchButtonElement.addEventListener('click', requestSearch);
    searchRowElement.appendChild(inputElement);
    searchRowElement.appendChild(searchButtonElement);
    controlElements.push(inputElement, searchButtonElement);
    searchElement.appendChild(searchRowElement);
    searchElement.appendChild(createElement('div', 'updaterRecordSearchNote muted', RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_NOTE));

    const failureElement = createElement('div', 'updaterRecordSearchFailure adapterChildRefusal', lookupSearch.failureText);
    failureElement.setAttribute('role', 'alert');
    setShown(failureElement, lookupSearch.failureText !== '');
    searchElement.appendChild(failureElement);

    if (lookupSearch.hasAnswer && lookupSearch.failureText === '') {
        if (lookupSearch.records.length === 0) {
            searchElement.appendChild(createElement('div', 'updaterRecordSearchEmpty muted', LookupSourceReason.describeNoSearchMatch(parentObjectApiName)));
        } else {
            const resultsElement = createElement('div', 'treeFieldsBox updaterRecordSearchResults');
            resultsElement.setAttribute('role', 'group');
            resultsElement.setAttribute('aria-label', parentObjectApiName + ' records found');
            lookupSearch.records.forEach(function (foundRecord, recordIndex) {
                const rowElement = createElement('label', 'treeField updaterRecordSearchResult');
                const boxElement = createElement('input', 'updaterRecordSearchBox');
                boxElement.setAttribute('type', 'checkbox');
                boxElement.setAttribute('aria-label', foundRecord.name + ' (' + foundRecord.recordId + ')');
                boxElement.checked = hasOwnKey(lookupSearch.tickedIndexes, String(recordIndex));
                // click, NOT change, AS EVERY COCKPIT CONTROL: THE TICK IS THE STATE'S, TOGGLED HERE AND DRAWN ON THE BOX
                boxElement.addEventListener('click', function () {
                    const isTicked = !hasOwnKey(lookupSearch.tickedIndexes, String(recordIndex));
                    if (isTicked) { lookupSearch.tickedIndexes[String(recordIndex)] = true; } else { delete lookupSearch.tickedIndexes[String(recordIndex)]; }
                    boxElement.checked = isTicked;
                });
                controlElements.push(boxElement);
                rowElement.appendChild(boxElement);
                rowElement.appendChild(createElement('span', 'updaterRecordSearchName', foundRecord.name));
                rowElement.appendChild(createElement('span', 'updaterRecordSearchId muted', foundRecord.recordId));
                resultsElement.appendChild(rowElement);
            });
            searchElement.appendChild(resultsElement);
        }
    }

    const chooseRowElement = createElement('div', 'updaterRecordChooseRow');
    if (lookupSearch.hasAnswer && lookupSearch.records.length > 0) {
        const chooseElement = createButton('secondary', 'updaterRecordChoose', RECIPE_COCKPIT_UPDATER_RECORD_CHOOSE_LABEL, 'compact');
        chooseElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_RECORD_CHOOSE_LABEL + ' for ' + objectApiName + '.' + fieldApiName);
        chooseElement.addEventListener('click', function () {
            const recordIndexes = Object.keys(lookupSearch.tickedIndexes).map(Number).sort(function (left, right) { return left - right; }).slice(0, RECIPE_COCKPIT_UPDATER_CHOSEN_RECORD_LIMIT);
            requestLookupChoice(treeState, newRecordsState, fieldApiName, recordIndexes);
        });
        controlElements.push(chooseElement);
        chooseRowElement.appendChild(chooseElement);
    }
    if (readChosenRecords(treeState, objectApiName, fieldApiName).length > 0) {
        const clearElement = createButton('secondary', 'updaterRecordClear', RECIPE_COCKPIT_UPDATER_RECORD_CLEAR_LABEL, 'compact');
        clearElement.setAttribute('aria-label', 'Clear the ' + parentObjectApiName + ' records chosen for ' + objectApiName + '.' + fieldApiName);
        clearElement.addEventListener('click', function () { requestLookupChoice(treeState, newRecordsState, fieldApiName, []); });
        controlElements.push(clearElement);
        chooseRowElement.appendChild(clearElement);
    }
    if (chooseRowElement.children.length > 0) { searchElement.appendChild(chooseRowElement); }

    return searchElement;

}

function requestLookupSearch(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, fieldApiName: string): void {
    const lookupSearch = readLookupSearch(newRecordsState, fieldApiName);
    if (renderedSequence === null || lookupSearch.isSearching || runLocks.updaterLoadRunningTreeKey !== null) { return; }
    lookupSearch.isSearching = true;
    drawUpdaterLoadButtons();
    vscodeApi.postMessage({
        command: 'searchAdapterLookupRecords', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence, objectApiName: newRecordsState.objectApiName, fieldApiName: fieldApiName,
        searchText: lookupSearch.searchText.slice(0, RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH)
    });
}

function requestLookupChoice(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, fieldApiName: string, recordIndexes: number[]): void {
    if (renderedSequence === null || runLocks.updaterLoadRunningTreeKey !== null) { return; }
    vscodeApi.postMessage({ command: 'chooseAdapterLookupRecords', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence, objectApiName: newRecordsState.objectApiName, fieldApiName: fieldApiName, recordIndexes: recordIndexes });
}

// EACH RECORD OF AN ANSWER WITH AN Id AND A NAME THAT ARE TEXT; ANYTHING ELSE IS DROPPED
function readFoundRecords(candidateRecords: unknown): IAdapterFoundRecord[] {
    const candidates: unknown[] = Array.isArray(candidateRecords) ? candidateRecords.slice(0, RECIPE_COCKPIT_UPDATER_CHOSEN_RECORD_LIMIT) : [];
    return candidates.flatMap(function (candidateRecord) {
        const foundRecord = (candidateRecord && typeof candidateRecord === 'object' ? candidateRecord : {}) as Record<string, unknown>;
        return typeof foundRecord.recordId === 'string' && typeof foundRecord.name === 'string' ? [{ recordId: foundRecord.recordId, name: foundRecord.name }] : [];
    });
}

// A SEARCH'S ANSWER, DRAWN UNDER ITS LOOKUP ONLY ON THE MODEL IT WAS ASKED ON; THE TICKS OF AN EARLIER ANSWER GO WITH IT
export function renderAdapterLookupSearch(searchMessage: IAdapterLookupSearchMessage): void {
    if (renderedSequence === null || searchMessage.renderSequence !== renderedSequence || typeof searchMessage.fieldApiName !== 'string') { return; }
    const treeState = findTreeState(searchMessage.treeKey);
    const newRecordsState = treeState ? listNewRecordsStates(treeState).find(function (candidateState) { return candidateState.objectApiName === searchMessage.objectApiName; }) : undefined;
    if (!newRecordsState) { return; }
    const lookupSearch = readLookupSearch(newRecordsState, searchMessage.fieldApiName);
    lookupSearch.isSearching = false;
    lookupSearch.hasAnswer = true;
    lookupSearch.records = readFoundRecords(searchMessage.records);
    lookupSearch.failureText = typeof searchMessage.failureText === 'string' ? searchMessage.failureText : '';
    lookupSearch.tickedIndexes = Object.create(null);
    drawUpdaterLoadButtons();
}

// EVERY LOOKUP'S CHOSEN RECORDS, REPLACING WHAT THE TREE HELD; A TREE NOT YET BUILT KEEPS THEM FOR WHEN IT IS
export function renderAdapterLookupChoices(choicesMessage: IAdapterLookupChoicesMessage): void {
    if (renderedSequence === null || choicesMessage.renderSequence !== renderedSequence) { return; }
    const treeState = findTreeState(choicesMessage.treeKey);
    if (!treeState) { return; }
    const adapterLookupChoices: Record<string, IAdapterFoundRecord[]> = Object.create(null);
    const candidateChoices: unknown[] = Array.isArray(choicesMessage.choices) ? choicesMessage.choices : [];
    candidateChoices.forEach(function (candidateChoice) {
        const lookupChoice = (candidateChoice && typeof candidateChoice === 'object' ? candidateChoice : {}) as Record<string, unknown>;
        if (typeof lookupChoice.objectApiName !== 'string' || typeof lookupChoice.fieldApiName !== 'string') { return; }
        const chosenRecords = readFoundRecords(lookupChoice.records);
        if (chosenRecords.length > 0) { adapterLookupChoices[RecipeCockpitNewRecordPrerequisites.buildLookupKey(lookupChoice.objectApiName, lookupChoice.fieldApiName)] = chosenRecords; }
    });
    treeState.adapterLookupChoices = adapterLookupChoices;
    drawUpdaterLoadButtons();
}

// A NEW LOAD, A PARENT CHANGE OR A SPENT UPDATE LETS THE SEARCHES AND THE CHOSEN RECORDS GO: THE HOST HOLDS NEITHER PAST THE LOAD
export function clearAdapterLookupRecords(): void {
    treeStates.forEach(function (treeState) {
        treeState.adapterLookupChoices = Object.create(null);
        listNewRecordsStates(treeState).forEach(function (newRecordsState) { newRecordsState.lookupSearches = Object.create(null); });
    });
}
