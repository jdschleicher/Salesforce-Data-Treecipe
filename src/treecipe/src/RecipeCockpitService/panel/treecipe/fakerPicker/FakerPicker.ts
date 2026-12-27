import { createButton, createElement, focusElement, setShown } from '../../../../CockpitKit/panel/CockpitPanelElements';
import { IRecipeFakerCatalogEntry, RecipeFakerBackend, RecipeFakerCatalog } from '../../../../RecipeFakerCatalog/RecipeFakerCatalog';
import {
    RECIPE_COCKPIT_FAKER_PICKER_EXAMPLE_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_GENERATING,
    RECIPE_COCKPIT_FAKER_PICKER_LABEL,
    RECIPE_COCKPIT_FAKER_PICKER_LIST_LABEL_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_LOCKED_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_NO_EXAMPLE_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_MIDDLE,
    RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_SUFFIX,
    RECIPE_COCKPIT_FAKER_PICKER_OTHER_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_OTHER_SUFFIX,
    RECIPE_COCKPIT_FAKER_PICKER_PICK_LABEL_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_RECOMMENDED_LABEL,
    RECIPE_COCKPIT_FAKER_PICKER_RECOMMENDED_TITLE,
    RECIPE_COCKPIT_FAKER_PICKER_SEARCH_PLACEHOLDER,
    RECIPE_COCKPIT_FAKER_PICKER_SUGGESTED_PREFIX,
    RECIPE_COCKPIT_FAKER_PICKER_TITLE
} from '../../../RecipeCockpitTreecipeFieldEditorConstants';
import { vscodeApi as cockpitVscodeApi } from '../../RecipeCockpitPanelConnection';
import { renderedSequence } from '../../shell/PanelRender';

/*
    "Faker?" (#734): the list of RecipeFakerCatalog entries for one field, opened under its row. A
    search box at the top filters by label, category, keyword and expression; the entries that suit
    the field's name come first under "Suggested for <Field>", the rest under "Other <type>
    functions". Each entry is a two-line row header (#558): its label, which picks it, and its
    category; then the backend's expression and its example.

    The example is asked of the host by the entry's id and the field's names only, one at a time:
    the suggested entries when the list opens, any other when its button takes focus. The Treecipe
    tab's host answers for its rows, the Adapter's for its editors (exampleSurface). The host runs
    it through "Test faker value"'s path (#718) and answers fakerCatalogExample, which is kept while
    the list stays open. A pick hands the expression to the caller, which fills ✎'s box: nothing is
    written here. One list is open at a time; a new model closes it.
*/

export interface IExampleFakerCatalogEntryMessage {
    command: 'exampleFakerCatalogEntry';
    treeKey: string;
    objectApiName: string;
    nickname?: string;
    fieldApiName: string;
    catalogEntryId: string;
}

// THE TREECIPE ADAPTER'S LISTS (#734): A FIELD OF THE LOAD ON SCREEN, SO THE MODEL IT WAS DRAWN FROM IS NAMED
export interface IExampleAdapterFakerCatalogEntryMessage {
    command: 'exampleAdapterFakerCatalogEntry';
    treeKey: string;
    renderSequence: number;
    objectApiName: string;
    fieldApiName: string;
    catalogEntryId: string;
}

// WHAT THE HOST ANSWERS (IRecipeCockpitFakerCatalogExampleMessage), READ AS UNTRUSTED
export interface IFakerCatalogExampleMessage {
    renderSequence?: unknown;
    treeKey?: unknown;
    objectApiName?: unknown;
    nickname?: unknown;
    fieldApiName?: unknown;
    catalogEntryId?: unknown;
    exampleText?: unknown;
    refusal?: unknown;
}

export interface IFakerPickerField {
    treeKey: string;
    objectApiName: string;
    nickname?: string;
    fieldApiName: string;
    fieldType: string;
    fieldLabel?: string;
}

export interface IFakerPickerOptions {
    field: IFakerPickerField;
    backend: RecipeFakerBackend;
    // THE BUTTON THAT OPENED IT: aria-expanded, AND WHERE THE KEYBOARD GOES BACK ON CLOSE
    openerElement: HTMLButtonElement;
    onPick: (expression: string, entryId: string) => void;
    // WHICH HOST ANSWERS FOR AN EXAMPLE: THE TREECIPE TAB'S (THE DEFAULT) OR THE ADAPTER'S
    exampleSurface?: 'treecipe' | 'adapter';
}

type ExampleState = { status: 'generating' } | { status: 'example'; exampleText: string } | { status: 'failed'; refusal: string };

interface IOpenFakerPicker {
    fieldKey: string;
    options: IFakerPickerOptions;
    pickerElement: HTMLElement;
    searchElement: HTMLInputElement;
    // KEYED BY CATALOG ID, WHICH IS OURS, NOT THE WORKSPACE'S
    exampleStatesByEntryId: Map<string, ExampleState>;
    exampleElementsByEntryId: Map<string, HTMLElement>;
    queuedEntryIds: string[];
}

const vscodeApi: { postMessage(message: IExampleFakerCatalogEntryMessage | IExampleAdapterFakerCatalogEntryMessage): void } = cockpitVscodeApi;

let openPicker: IOpenFakerPicker | null = null;
// THE ONE EXAMPLE ASKED FOR AND NOT YET ANSWERED, WHICHEVER LIST ASKED: ANOTHER WAITS FOR IT
let exampleInFlight: { fieldKey: string; entryId: string } | null = null;

function buildFieldKey(treeKey: unknown, objectApiName: unknown, nickname: unknown, fieldApiName: unknown): string {
    return JSON.stringify([treeKey, objectApiName, nickname || '', fieldApiName]);
}

export function isFakerPickerOpenFor(openerElement: HTMLButtonElement): boolean {
    return !!openPicker && openPicker.options.openerElement === openerElement;
}

export function toggleFakerPicker(hostElement: HTMLElement, beforeElement: Element | null, options: IFakerPickerOptions): void {
    const isSameListOpen = isFakerPickerOpenFor(options.openerElement);
    closeFakerPicker();
    if (!isSameListOpen) { openFakerPicker(hostElement, beforeElement, options); }
}

export function closeFakerPicker(): void {

    if (!openPicker) { return; }

    const closingPicker = openPicker;
    openPicker = null;
    if (closingPicker.pickerElement.parentNode) { closingPicker.pickerElement.parentNode.removeChild(closingPicker.pickerElement); }
    closingPicker.options.openerElement.setAttribute('aria-expanded', 'false');
    if (!closingPicker.options.openerElement.disabled) { focusElement(closingPicker.options.openerElement); }

}

// "Faker?" IS LOCKED WHENEVER THE ✎ BESIDE IT IS, SAYING ✎'S REASON; A LIST OPEN FROM IT CLOSES
export function drawFakerPickerLock(buttonElement: HTMLButtonElement | null, fieldApiName: string, lockReason: string): void {

    if (!buttonElement) { return; }

    buttonElement.disabled = !!lockReason;
    const title = lockReason ? RECIPE_COCKPIT_FAKER_PICKER_LOCKED_PREFIX + lockReason : RECIPE_COCKPIT_FAKER_PICKER_TITLE;
    buttonElement.setAttribute('title', title);
    buttonElement.setAttribute('aria-label', RECIPE_COCKPIT_FAKER_PICKER_LABEL + ' ' + fieldApiName + ': ' + title);
    if (buttonElement.disabled && isFakerPickerOpenFor(buttonElement)) { closeFakerPicker(); }

}

// A NEW MODEL DRAWS NEW ROWS: THE LIST AND ANY ANSWER IT WAITS FOR WERE THE OLD ONE'S
export function resetFakerPickerRequests(): void {
    openPicker = null;
    exampleInFlight = null;
}

function describeExample(exampleState: ExampleState | undefined): string {
    if (!exampleState) { return ''; }
    if (exampleState.status === 'generating') { return RECIPE_COCKPIT_FAKER_PICKER_GENERATING; }
    if (exampleState.status === 'example') { return RECIPE_COCKPIT_FAKER_PICKER_EXAMPLE_PREFIX + exampleState.exampleText; }
    return RECIPE_COCKPIT_FAKER_PICKER_NO_EXAMPLE_PREFIX + exampleState.refusal;
}

function drawExample(picker: IOpenFakerPicker, entryId: string): void {
    const exampleElement = picker.exampleElementsByEntryId.get(entryId);
    if (!exampleElement) { return; }
    const exampleState = picker.exampleStatesByEntryId.get(entryId);
    exampleElement.textContent = describeExample(exampleState);
    setShown(exampleElement, !!exampleState);
}

// THE NEXT EXAMPLE THE OPEN LIST WAITS FOR, ONCE NONE IS IN FLIGHT
function postNextExampleRequest(): void {

    if (!openPicker || exampleInFlight || renderedSequence === null) { return; }

    // AN ENTRY ANSWERED SINCE IT WAS QUEUED (A LIST REOPENED WHILE ITS EXAMPLE RAN) IS NOT ASKED AGAIN
    while (openPicker.queuedEntryIds.length > 0 && openPicker.exampleStatesByEntryId.get(openPicker.queuedEntryIds[0])?.status !== 'generating') {
        openPicker.queuedEntryIds.shift();
    }
    const entryId = openPicker.queuedEntryIds.shift();
    if (entryId === undefined) { return; }

    const field = openPicker.options.field;
    exampleInFlight = { fieldKey: openPicker.fieldKey, entryId: entryId };
    if (openPicker.options.exampleSurface === 'adapter') {
        vscodeApi.postMessage({ command: 'exampleAdapterFakerCatalogEntry', treeKey: field.treeKey, renderSequence: renderedSequence, objectApiName: field.objectApiName, fieldApiName: field.fieldApiName, catalogEntryId: entryId });
        return;
    }
    const message: IExampleFakerCatalogEntryMessage = { command: 'exampleFakerCatalogEntry', treeKey: field.treeKey, objectApiName: field.objectApiName, fieldApiName: field.fieldApiName, catalogEntryId: entryId };
    if (field.nickname) { message.nickname = field.nickname; }
    vscodeApi.postMessage(message);

}

// EACH ENTRY'S EXAMPLE IS MADE ONCE WHILE THE LIST IS OPEN: ASKED AGAIN, IT IS THE ONE KEPT
function requestExample(picker: IOpenFakerPicker, entryId: string): void {

    if (picker.exampleStatesByEntryId.has(entryId)) { return; }

    picker.exampleStatesByEntryId.set(entryId, { status: 'generating' });
    picker.queuedEntryIds.push(entryId);
    drawExample(picker, entryId);
    postNextExampleRequest();

}

export function renderFakerCatalogExample(exampleMessage: IFakerCatalogExampleMessage): void {

    if (exampleMessage.renderSequence !== renderedSequence) { return; }

    const fieldKey = buildFieldKey(exampleMessage.treeKey, exampleMessage.objectApiName, exampleMessage.nickname, exampleMessage.fieldApiName);
    const entryId = exampleMessage.catalogEntryId;
    if (!exampleInFlight || exampleInFlight.fieldKey !== fieldKey || exampleInFlight.entryId !== entryId) { return; }
    exampleInFlight = null;

    if (openPicker && openPicker.fieldKey === fieldKey) {
        openPicker.exampleStatesByEntryId.set(entryId, typeof exampleMessage.exampleText === 'string'
            ? { status: 'example', exampleText: exampleMessage.exampleText }
            : { status: 'failed', refusal: typeof exampleMessage.refusal === 'string' ? exampleMessage.refusal : '' });
        drawExample(openPicker, entryId);
    }

    postNextExampleRequest();

}

function buildEntryRow(picker: IOpenFakerPicker, entry: IRecipeFakerCatalogEntry, fieldDisplayName: string): { rowElement: HTMLElement; pickElement: HTMLButtonElement } {

    const expression = entry.expressions[picker.options.backend];
    const rowElement = createElement('div', 'fakerPickerEntry sdtRowHeader');
    const primaryElement = createElement('div', 'sdtRowHeaderPrimary');
    const detailElement = createElement('div', 'sdtRowHeaderDetail');
    const pickElement = createButton('link', 'fakerPickerPick', entry.label);
    const exampleElement = createElement('span', 'fakerPickerExample muted hidden');

    pickElement.setAttribute('aria-label', RECIPE_COCKPIT_FAKER_PICKER_PICK_LABEL_PREFIX + entry.label + ' (' + expression + ') for ' + fieldDisplayName);
    pickElement.addEventListener('focus', function () { requestExample(picker, entry.entryId); });
    pickElement.addEventListener('click', function () {
        const onPick = picker.options.onPick;
        closeFakerPicker();
        onPick(expression, entry.entryId);
    });
    exampleElement.setAttribute('aria-live', 'polite');
    picker.exampleElementsByEntryId.set(entry.entryId, exampleElement);

    primaryElement.appendChild(pickElement);
    primaryElement.appendChild(createElement('span', 'fakerPickerCategory muted', entry.category));
    if ( entry.isRecommended ) {
        const recommendedElement = primaryElement.appendChild(createElement('span', 'fakerPickerRecommended', RECIPE_COCKPIT_FAKER_PICKER_RECOMMENDED_LABEL));
        recommendedElement.title = RECIPE_COCKPIT_FAKER_PICKER_RECOMMENDED_TITLE;
    }
    detailElement.appendChild(createElement('code', 'fakerPickerExpression', expression));
    detailElement.appendChild(exampleElement);
    rowElement.appendChild(primaryElement);
    rowElement.appendChild(detailElement);

    return { rowElement: rowElement, pickElement: pickElement };

}

function openFakerPicker(hostElement: HTMLElement, beforeElement: Element | null, options: IFakerPickerOptions): void {

    const field = options.field;
    const fieldDisplayName = field.objectApiName + '.' + field.fieldApiName;
    const ranking = RecipeFakerCatalog.rankForField({ fieldType: field.fieldType, fieldApiName: field.fieldApiName, fieldLabel: field.fieldLabel });
    const pickerElement = createElement('div', 'fakerPicker');
    const searchElement = createElement('input', 'fakerPickerSearch');
    const listElement = createElement('div', 'fakerPickerList');
    const noMatchElement = createElement('div', 'fakerPickerNoMatch muted hidden');

    pickerElement.setAttribute('role', 'group');
    pickerElement.setAttribute('aria-label', RECIPE_COCKPIT_FAKER_PICKER_LIST_LABEL_PREFIX + fieldDisplayName);
    searchElement.setAttribute('type', 'search');
    searchElement.setAttribute('placeholder', RECIPE_COCKPIT_FAKER_PICKER_SEARCH_PLACEHOLDER);
    searchElement.setAttribute('aria-label', RECIPE_COCKPIT_FAKER_PICKER_SEARCH_PLACEHOLDER + ' for ' + fieldDisplayName);
    noMatchElement.setAttribute('role', 'status');

    const picker: IOpenFakerPicker = {
        fieldKey: buildFieldKey(field.treeKey, field.objectApiName, field.nickname, field.fieldApiName),
        options: options,
        pickerElement: pickerElement,
        searchElement: searchElement,
        exampleStatesByEntryId: new Map(),
        exampleElementsByEntryId: new Map(),
        queuedEntryIds: []
    };

    const groups = [
        { headingText: RECIPE_COCKPIT_FAKER_PICKER_SUGGESTED_PREFIX + field.fieldApiName, entries: ranking.suggestedEntries },
        { headingText: RECIPE_COCKPIT_FAKER_PICKER_OTHER_PREFIX + field.fieldType + RECIPE_COCKPIT_FAKER_PICKER_OTHER_SUFFIX, entries: ranking.otherEntries }
    ].filter(group => group.entries.length > 0).map(function (group) {
        const headingElement = listElement.appendChild(createElement('div', 'fakerPickerHeading', group.headingText));
        const rows = group.entries.map(function (entry) {
            const entryRow = buildEntryRow(picker, entry, fieldDisplayName);
            listElement.appendChild(entryRow.rowElement);
            return { entry: entry, rowElement: entryRow.rowElement, pickElement: entryRow.pickElement };
        });
        return { headingElement: headingElement, rows: rows };
    });

    const listVisiblePickElements = function (): HTMLButtonElement[] {
        return groups.flatMap(group => group.rows.filter(row => !row.rowElement.classList.contains('hidden')).map(row => row.pickElement));
    };

    searchElement.addEventListener('input', function () {
        const searchText = String(searchElement.value);
        groups.forEach(function (group) {
            group.rows.forEach(row => setShown(row.rowElement, RecipeFakerCatalog.matchesSearch(row.entry, options.backend, searchText)));
            setShown(group.headingElement, group.rows.some(row => !row.rowElement.classList.contains('hidden')));
        });
        const hasMatch = listVisiblePickElements().length > 0;
        noMatchElement.textContent = hasMatch ? '' : RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_PREFIX + searchText.trim() + RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_MIDDLE + field.fieldType + RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_SUFFIX;
        setShown(noMatchElement, !hasMatch);
    });

    // ARROWS MOVE BETWEEN THE SEARCH BOX AND THE ENTRIES SHOWN; ESCAPE CLOSES AND GIVES THE KEYBOARD BACK TO "Faker?"
    pickerElement.addEventListener('keydown', function (event: KeyboardEvent) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            closeFakerPicker();
            return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') { return; }
        event.stopPropagation();
        if (typeof event.preventDefault === 'function') { event.preventDefault(); }
        const stops: HTMLElement[] = [searchElement as HTMLElement].concat(listVisiblePickElements());
        const currentIndex = stops.indexOf(event.target as HTMLElement);
        const nextIndex = event.key === 'ArrowDown' ? Math.min(currentIndex + 1, stops.length - 1) : Math.max(currentIndex - 1, 0);
        focusElement(stops[nextIndex]);
    });

    pickerElement.appendChild(searchElement);
    pickerElement.appendChild(listElement);
    pickerElement.appendChild(noMatchElement);
    hostElement.insertBefore(pickerElement, beforeElement && beforeElement.parentNode === hostElement ? beforeElement : null);

    openPicker = picker;
    options.openerElement.setAttribute('aria-expanded', 'true');
    focusElement(searchElement);
    ranking.suggestedEntries.forEach(entry => requestExample(picker, entry.entryId));

}
