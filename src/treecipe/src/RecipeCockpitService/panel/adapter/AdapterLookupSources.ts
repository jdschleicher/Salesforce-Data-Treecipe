import { createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    LookupSourceReason,
    RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS,
    RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_REQUIRED_TAG,
    RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_UNDER_TAG,
    RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_HEADING,
    RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_NOTE
} from '../../RecipeCockpitAdapterConstants';
import type { INewRecordLookupOffer, INewRecordPrerequisiteChain, NewRecordLookupSource } from '../../RecipeCockpitNewRecordPrerequisites';
import { drawUpdaterLoadButtons } from './AdapterLoadAndUpdate';
import { buildRecordSearch, readChosenRecords, readLookupSearch } from './AdapterRecordSearch';
import type { IAdapterTreeState, IUpdaterNewRecordsState } from './AdapterTypes';
import { runLocks } from '../RecipeCockpitRunLocks';

/*
    Parents (#822): every lookup of the object Generate new records makes, each with where its
    parent comes from -- the records the last load read, new records created first, or records
    chosen from the org. The sources a lookup offers, and the one in use, are the rule's
    (RecipeCockpitNewRecordPrerequisites.findChain's lookupOffers), so the panel offers only what
    the host would accept. An optional lookup may also be left empty, as it was before.
*/

const LEAVE_EMPTY_VALUE = '';

// WHAT THE RULE IS HANDED FOR THE OBJECT: THE SOURCE PICKED FOR EACH LOOKUP, AND HOW MANY RECORDS THE HOST HOLDS AS CHOSEN FOR EACH
export function readLookupSourceInput(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState): { lookupSources: Record<string, NewRecordLookupSource>; chosenRecordCounts: Record<string, number> } {
    const chosenRecordCounts: Record<string, number> = Object.create(null);
    const lookupKeyPrefix = newRecordsState.objectApiName + '.';
    Object.keys(treeState.adapterLookupChoices).forEach(function (lookupKey) {
        if (lookupKey.indexOf(lookupKeyPrefix) === 0) { chosenRecordCounts[lookupKey.slice(lookupKeyPrefix.length)] = treeState.adapterLookupChoices[lookupKey].length; }
    });
    return { lookupSources: newRecordsState.lookupSources, chosenRecordCounts: chosenRecordCounts };
}

/*
    The block, one bordered row per lookup: its field and parent, a select of its sources and, for
    Choose existing records, the records chosen and the search. It is redrawn only when the offers,
    the chosen records or a search's answer change, so text being typed is not replaced.
*/
export function drawLookupSources(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, chain: INewRecordPrerequisiteChain | undefined): void {

    const lookupOffers = chain && chain.lookupOffers ? chain.lookupOffers : [];
    const lookupSourcesElement = newRecordsState.lookupSourcesElement;
    const isHeld = runLocks.updaterLoadRunningTreeKey !== null;

    // A SOURCE PICKED FOR A LOOKUP THAT NO LONGER OFFERS IT WOULD BE REFUSED BY THE HOST, SO IT IS LET GO
    Object.keys(newRecordsState.lookupSources).forEach(function (fieldApiName) {
        const lookupOffer = lookupOffers.find(function (candidateOffer) { return candidateOffer.fieldApiName === fieldApiName; });
        if (!lookupOffer || lookupOffer.sources.indexOf(newRecordsState.lookupSources[fieldApiName]) === -1) { delete newRecordsState.lookupSources[fieldApiName]; }
    });

    setShown(lookupSourcesElement, lookupOffers.length > 0);

    const lookupSourcesKey = JSON.stringify(lookupOffers.map(function (lookupOffer) {
        const lookupSearch = readLookupSearch(newRecordsState, lookupOffer.fieldApiName);
        return [lookupOffer, readChosenRecords(treeState, newRecordsState.objectApiName, lookupOffer.fieldApiName), lookupSearch.isSearching, lookupSearch.hasAnswer, lookupSearch.records, lookupSearch.failureText];
    }));

    if (lookupSourcesKey !== newRecordsState.drawnLookupSourcesKey) {

        newRecordsState.drawnLookupSourcesKey = lookupSourcesKey;
        newRecordsState.lookupSourceControlElements = [];
        lookupSourcesElement.textContent = '';

        if (lookupOffers.length > 0) {
            lookupSourcesElement.appendChild(createElement('div', 'updaterLookupSourcesHeading', RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_HEADING));
            lookupSourcesElement.appendChild(createElement('div', 'updaterLookupSourcesNote muted', RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCES_NOTE));
            const boxElement = createElement('div', 'treeFieldsBox updaterLookupSourcesBox');
            lookupOffers.forEach(function (lookupOffer) { boxElement.appendChild(buildLookupSourceRow(treeState, newRecordsState, lookupOffer)); });
            lookupSourcesElement.appendChild(boxElement);
        }

    }

    newRecordsState.lookupSourceControlElements.forEach(function (controlElement) { controlElement.disabled = isHeld; });

}

function buildLookupSourceRow(treeState: IAdapterTreeState, newRecordsState: IUpdaterNewRecordsState, lookupOffer: INewRecordLookupOffer): HTMLElement {

    const objectApiName = newRecordsState.objectApiName;
    const rowElement = createElement('div', 'treeField updaterLookupSource');
    const lineElement = createElement('div', 'updaterLookupSourceLine');
    lineElement.appendChild(createElement('span', 'updaterLookupSourceName', lookupOffer.fieldApiName + ' → ' + lookupOffer.parentObjectApiName));
    if (lookupOffer.isUnder || lookupOffer.isRequired) {
        lineElement.appendChild(createElement('span', 'updaterLookupSourceTag muted', lookupOffer.isUnder ? RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_UNDER_TAG : RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_REQUIRED_TAG));
    }

    const selectElement = createElement('select', 'updaterLookupSourceSelect');
    selectElement.setAttribute('aria-label', 'Parents of ' + objectApiName + '.' + lookupOffer.fieldApiName);
    const options: Array<{ value: string; label: string }> = lookupOffer.sources.map(function (source) { return { value: source, label: RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS[source] }; });
    if (!lookupOffer.isRequired && !lookupOffer.isUnder) { options.push({ value: LEAVE_EMPTY_VALUE, label: RECIPE_COCKPIT_UPDATER_LOOKUP_SOURCE_LABELS.empty }); }
    const sourceInUse = lookupOffer.source === undefined ? LEAVE_EMPTY_VALUE : lookupOffer.source;
    options.forEach(function (option) {
        const optionElement = createElement('option', '', option.label);
        optionElement.value = option.value;
        optionElement.selected = option.value === sourceInUse;
        selectElement.appendChild(optionElement);
    });
    selectElement.addEventListener('change', function () {
        const pickedSource = lookupOffer.sources.find(function (source) { return source === selectElement.value; });
        if (pickedSource) { newRecordsState.lookupSources[lookupOffer.fieldApiName] = pickedSource; } else { delete newRecordsState.lookupSources[lookupOffer.fieldApiName]; }
        drawUpdaterLoadButtons();
    });
    newRecordsState.lookupSourceControlElements.push(selectElement);
    lineElement.appendChild(selectElement);
    rowElement.appendChild(lineElement);

    if (lookupOffer.source === 'chosen') {
        const chosenRecords = readChosenRecords(treeState, objectApiName, lookupOffer.fieldApiName);
        rowElement.appendChild(createElement('div', 'updaterLookupSourceChosen' + (chosenRecords.length === 0 ? ' muted' : ''),
            LookupSourceReason.describeChosenLine(lookupOffer.parentObjectApiName, chosenRecords.map(function (chosenRecord) { return chosenRecord.name; }))));
        rowElement.appendChild(buildRecordSearch(treeState, newRecordsState, lookupOffer));
    }

    return rowElement;

}

// THE LOOKUP CHOSEN IN Under, WHEN ITS PARENTS ARE RECORDS THE READER CHOSE: THE COUNT IS THEN PER CHOSEN RECORD
export function findChosenUnderOffer(chain: INewRecordPrerequisiteChain | undefined): INewRecordLookupOffer | undefined {
    const lookupOffers = chain && chain.lookupOffers ? chain.lookupOffers : [];
    return lookupOffers.find(function (lookupOffer) { return lookupOffer.isUnder && lookupOffer.source === 'chosen'; });
}
