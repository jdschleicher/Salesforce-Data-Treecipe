import { createButton, createElement, focusElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_HEADING,
    RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_NONE_NOTE,
    RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_REQUIRED_PREFIX,
    RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_REQUIRED_TITLE_PREFIX,
    RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HEADING,
    RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HELD_OPEN_BY_FILTER_TITLE,
    RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HELD_OPEN_BY_NONE_TITLE
} from '../../RecipeCockpitAdapterConstants';
import { hasFieldMarker } from '../treecipe/fieldRows/FieldRowMarkers';
import { hasOwnKey } from '../RecipeCockpitOwnKey';
import type { IAdapterFieldsToFillState, IUpdaterFieldRowState, IUpdaterNewRecordsState } from './AdapterTypes';

/*
    The two sections Generate new records lists an object's fields in (#831): "Fields to fill", a
    bordered box of every ticked field, and "Other fields (N)" below it, closed until opened. Both
    hold the SAME row elements the panel built: a redraw moves a row to the section its tick puts
    it in, so its typed value, its Faker? pick and its example go with it. A field is in the box
    when it is ticked, or when it is the lookup the records go under, which is locked and set from
    the parent. Every other locked field is not the reader's to tick here (a read-only field, a
    lookup whose parent is chosen under Parents), so it stays under Other fields.
*/

let otherFieldsSectionCount = 0;

export function buildFieldsToFill(objectApiName: string, fieldsElement: HTMLElement, onChange: () => void): IAdapterFieldsToFillState {

    const boxElement = createElement('div', 'updaterFieldsToFill');
    boxElement.setAttribute('role', 'group');
    boxElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_HEADING + ' (' + objectApiName + ')');
    const requiredElement = createElement('div', 'updaterFieldsToFillRequired hidden');
    const noneNoteElement = createElement('div', 'updaterFieldsToFillNone muted hidden', RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_NONE_NOTE);
    const filledRowsElement = createElement('div', 'updaterFieldsToFillRows');
    [createElement('div', 'updaterFieldsToFillHeading', RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_HEADING), requiredElement, noneNoteElement, filledRowsElement]
        .forEach(function (childElement) { boxElement.appendChild(childElement); });

    otherFieldsSectionCount++;
    const otherElement = createElement('div', 'updaterOtherFields');
    const otherToggleElement = createButton('link', 'updaterOtherFieldsToggle');
    const otherRowsElement = createElement('div', 'updaterOtherFieldsRows hidden');
    otherRowsElement.setAttribute('id', 'updaterOtherFieldsRows' + otherFieldsSectionCount);
    otherRowsElement.setAttribute('role', 'group');
    otherRowsElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HEADING + ' (' + objectApiName + ')');
    otherToggleElement.setAttribute('aria-controls', 'updaterOtherFieldsRows' + otherFieldsSectionCount);
    otherElement.appendChild(otherToggleElement);
    otherElement.appendChild(otherRowsElement);

    fieldsElement.appendChild(boxElement);
    fieldsElement.appendChild(otherElement);

    const fieldsToFill: IAdapterFieldsToFillState = {
        requiredElement: requiredElement,
        drawnRequiredKey: '',
        noneNoteElement: noneNoteElement,
        filledRowsElement: filledRowsElement,
        otherToggleElement: otherToggleElement,
        otherRowsElement: otherRowsElement,
        isOtherFieldsOpen: false
    };
    otherToggleElement.addEventListener('click', function () {
        if (otherToggleElement.disabled) { return; }
        fieldsToFill.isOtherFieldsOpen = !fieldsToFill.isOtherFieldsOpen;
        onChange();
    });

    return fieldsToFill;

}

function isWithin(element: Element | null, ancestorElement: Element): boolean {
    for (let currentNode: Node | null = element; currentNode; currentNode = currentNode.parentNode) {
        if (currentNode === ancestorElement) { return true; }
    }
    return false;
}

export interface IFieldsToFillDrawOptions {
    // THE LOOKUP THE NEW RECORDS GO UNDER, WHOSE LOCKED ROW IS FILLED FROM THE PARENT; null BEFORE A LOAD
    parentLookupFieldApiName: string | null;
    // WHAT THE VIEW'S BOXES, OR THE ADAPTER'S FILTER, LEAVE ON SCREEN
    isRowShown: (fieldState: IUpdaterFieldRowState) => boolean;
    isNarrowedByFilter: boolean;
    // TICKS A FIELD FROM THE "Required and not filled" LINE, AS ITS OWN BOX WOULD
    tickField: (fieldState: IUpdaterFieldRowState) => void;
}

// PLACES EVERY ROW IN ITS SECTION AND DRAWS BOTH
export function drawFieldsToFill(newRecordsState: IUpdaterNewRecordsState, drawOptions: IFieldsToFillDrawOptions): void {

    const fieldsToFill = newRecordsState.fieldsToFill;
    const chosenFieldKeys = newRecordsState.fieldTreeState.updaterChosenFieldKeys;
    const fieldStates = newRecordsState.fieldStates;
    const focusedElement = document.activeElement;
    const requiredUnfilledStates: IUpdaterFieldRowState[] = [];
    let chosenFieldCount = 0;
    let shownOtherFieldCount = 0;
    let laterFilledRowElement: HTMLElement | null = null;
    let laterOtherRowElement: HTMLElement | null = null;
    let movedFocusedElement: Element | null = null;

    // LAST TO FIRST: EVERY LATER ROW IS ALREADY IN PLACE, SO A ROW THAT CHANGES SECTION GOES IN BEFORE THE NEXT ONE OF ITS NEW SECTION AND NO OTHER ROW MOVES
    for (let fieldIndex = fieldStates.length - 1; fieldIndex >= 0; fieldIndex--) {
        const fieldState = fieldStates[fieldIndex];
        const rowElement = fieldState.rowElement;
        const isChosen = hasOwnKey(chosenFieldKeys, fieldState.fieldKey);
        const isFilled = isChosen || ( !!fieldState.lockReason && fieldState.field.fieldApiName === drawOptions.parentLookupFieldApiName );
        const isShown = drawOptions.isRowShown(fieldState);
        if (isChosen) { chosenFieldCount++; }
        if (isShown && !isFilled) { shownOtherFieldCount++; }
        if (!isChosen && !fieldState.lockReason && hasFieldMarker(fieldState.field, 'required')) { requiredUnfilledStates.push(fieldState); }
        if (!rowElement) { continue; }

        const sectionElement = isFilled ? fieldsToFill.filledRowsElement : fieldsToFill.otherRowsElement;
        if (rowElement.parentNode !== sectionElement) {
            // A ROW MOVED IN THE DOCUMENT LOSES THE FOCUS, WHICH IS PUT BACK ONCE BOTH SECTIONS ARE DRAWN
            if (isWithin(focusedElement, rowElement)) { movedFocusedElement = focusedElement; }
            sectionElement.insertBefore(rowElement, isFilled ? laterFilledRowElement : laterOtherRowElement);
        }
        if (isFilled) { laterFilledRowElement = rowElement; } else { laterOtherRowElement = rowElement; }
        setShown(rowElement, isShown);
    }

    requiredUnfilledStates.reverse();
    const isNarrowedByFilter = drawOptions.isNarrowedByFilter;
    drawRequiredUnfilled(newRecordsState, isNarrowedByFilter ? [] : requiredUnfilledStates, drawOptions.tickField);
    const isNoneChosen = chosenFieldCount === 0 && !isNarrowedByFilter;
    setShown(fieldsToFill.noneNoteElement, isNoneChosen);

    // WITH NOTHING TICKED, OR WHILE THE FILTER SHOWS ONLY WHAT IT FOUND, THE ROWS BELOW ARE THE ONES TO ACT ON: THEY SHOW WHATEVER THE READER LEFT, WHICH IS KEPT
    const heldOpenTitle = isNarrowedByFilter ? RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HELD_OPEN_BY_FILTER_TITLE : isNoneChosen ? RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HELD_OPEN_BY_NONE_TITLE : '';
    const isOtherFieldsShown = fieldsToFill.isOtherFieldsOpen || heldOpenTitle !== '';
    const otherHeading = RECIPE_COCKPIT_UPDATER_OTHER_FIELDS_HEADING + ' (' + shownOtherFieldCount + ')';
    fieldsToFill.otherToggleElement.textContent = ( isOtherFieldsShown ? '▾ ' : '▸ ' ) + otherHeading;
    fieldsToFill.otherToggleElement.setAttribute('aria-label', otherHeading + ' of ' + newRecordsState.objectApiName);
    fieldsToFill.otherToggleElement.setAttribute('aria-expanded', isOtherFieldsShown ? 'true' : 'false');
    fieldsToFill.otherToggleElement.setAttribute('title', heldOpenTitle);
    fieldsToFill.otherToggleElement.disabled = heldOpenTitle !== '';
    setShown(fieldsToFill.otherRowsElement, isOtherFieldsShown);

    if (movedFocusedElement) { focusOnScreen(fieldsToFill, movedFocusedElement); }

}

// A BROWSER GIVES NO FOCUS TO AN ELEMENT THAT IS NOT DRAWN: A BOX WHOSE ROW WENT UNDER A CLOSED Other fields, OR THAT A MARKER BOX HIDES, HANDS THE FOCUS TO THE HEADING THAT OPENS IT
function focusOnScreen(fieldsToFill: IAdapterFieldsToFillState, wantedElement: Element | null): void {
    for (let currentNode: Node | null = wantedElement; currentNode; currentNode = currentNode.parentNode) {
        if (( currentNode as Element ).classList && ( currentNode as Element ).classList.contains('hidden')) {
            focusElement(fieldsToFill.otherToggleElement);
            return;
        }
    }
    focusElement(wantedElement);
}

// "Required and not filled: Name, CloseDate": ONE LINE IN THE BOX, EACH NAME A BUTTON THAT TICKS ITS FIELD; REBUILT ONLY WHEN THE NAMES CHANGE
function drawRequiredUnfilled(newRecordsState: IUpdaterNewRecordsState, requiredUnfilledStates: IUpdaterFieldRowState[], tickField: (fieldState: IUpdaterFieldRowState) => void): void {

    const fieldsToFill = newRecordsState.fieldsToFill;
    const requiredElement = fieldsToFill.requiredElement;
    const requiredKey = requiredUnfilledStates.map(function (fieldState) { return fieldState.fieldKey; }).join('\n');
    if (requiredKey === fieldsToFill.drawnRequiredKey) { return; }
    fieldsToFill.drawnRequiredKey = requiredKey;

    requiredElement.textContent = '';
    setShown(requiredElement, requiredUnfilledStates.length > 0);
    if (requiredUnfilledStates.length === 0) { return; }

    requiredElement.appendChild(createElement('span', 'updaterFieldsToFillRequiredText', RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_REQUIRED_PREFIX));
    requiredUnfilledStates.forEach(function (fieldState, requiredIndex) {
        const fieldApiName = fieldState.field.fieldApiName;
        const nameElement = createButton('link', 'updaterFieldsToFillRequiredName', fieldApiName);
        const title = RECIPE_COCKPIT_UPDATER_FIELDS_TO_FILL_REQUIRED_TITLE_PREFIX + newRecordsState.objectApiName + '.' + fieldApiName;
        nameElement.setAttribute('title', title);
        nameElement.setAttribute('aria-label', title);
        nameElement.addEventListener('click', function () {
            // THE PRESSED NAME LEAVES THE LINE WITH ITS FIELD TICKED: THE FOCUS GOES TO THAT FIELD'S BOX, NOW IN THE ROWS BELOW
            tickField(fieldState);
            focusOnScreen(newRecordsState.fieldsToFill, fieldState.chooseElement);
        });
        if (requiredIndex > 0) { requiredElement.appendChild(createElement('span', 'updaterFieldsToFillRequiredText', ', ')); }
        requiredElement.appendChild(nameElement);
    });

}
