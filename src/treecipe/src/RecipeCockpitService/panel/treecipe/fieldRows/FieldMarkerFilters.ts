import { createButton, createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS,
    RECIPE_COCKPIT_FORMULA_FILTER_LABEL,
    RECIPE_COCKPIT_NO_FILTERED_FIELDS_PREFIX,
    RECIPE_COCKPIT_NO_FORMULA_FIELD_SUFFIX,
    RECIPE_COCKPIT_NO_REQUIRED_FIELD_SUFFIX,
    RECIPE_COCKPIT_NO_VALIDATION_RULE_FIELD_SUFFIX,
    RECIPE_COCKPIT_REQUIRED_FILTER_LABEL,
    RECIPE_COCKPIT_VALIDATION_RULE_FILTER_LABEL
} from '../../../RecipeCockpitFieldRowsConstants';
import { hasFieldMarker } from './FieldRowMarkers';
import type { FieldMarkerFilterKind } from '../../../RecipeCockpitFieldRowsConstants';
import type { IFieldRowField } from './FieldRowTypes';
import { drawStructureMatchCount, filterTreeObjectRows } from '../navigation/StructureFilter';
import type { ITreeObjectStateView, ITreeStateView } from '../navigation/NavigationTypes';
import { savePanelPlace } from '../../shell/PanelPlace';

/*
    An object's Required, VR and Formula filters (#747): panel-only boxes after "TODOs only". They
    WIDEN each other -- a field matching any ticked one is shown -- and "Hide unselected", "TODOs
    only" and the search then narrow that (StructureFilter.filterTreeObjectRows). A box with no
    matching field on the object is disabled, saying so. Nothing is posted and no selection changes.
*/

export interface IFieldMarkerFilter {
    filterKind: FieldMarkerFilterKind;
    label: string;
    noMatchSuffix: string;
}

// KEYED BY EVERY KIND RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS NAMES, SO A KIND WITHOUT ITS BOX DOES NOT COMPILE
const FIELD_MARKER_FILTER_WORDS_BY_KIND: Readonly<Record<FieldMarkerFilterKind, Omit<IFieldMarkerFilter, 'filterKind'>>> = {
    required: { label: RECIPE_COCKPIT_REQUIRED_FILTER_LABEL, noMatchSuffix: RECIPE_COCKPIT_NO_REQUIRED_FIELD_SUFFIX },
    validationRule: { label: RECIPE_COCKPIT_VALIDATION_RULE_FILTER_LABEL, noMatchSuffix: RECIPE_COCKPIT_NO_VALIDATION_RULE_FIELD_SUFFIX },
    formula: { label: RECIPE_COCKPIT_FORMULA_FILTER_LABEL, noMatchSuffix: RECIPE_COCKPIT_NO_FORMULA_FIELD_SUFFIX }
};

export const FIELD_MARKER_FILTERS: readonly IFieldMarkerFilter[] = RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS.map(filterKind => ({ filterKind: filterKind, ...FIELD_MARKER_FILTER_WORDS_BY_KIND[filterKind] }));

// WHAT THESE FILTERS READ AND KEEP ON AN OBJECT'S STATE; THE FULL STATE IS StructureFilter's AND FieldScope's
export interface IFieldMarkerFilterObjectState extends ITreeObjectStateView {
    fieldStates: Array<{ field: IFieldRowField }>;
    treeState: (ITreeStateView & { structureSearch?: unknown }) | null;
    // THE TICKED BOXES, IN FIELD_MARKER_FILTERS ORDER; PANEL-ONLY AND KEPT IN THE READER'S PLACE
    markerFilterKinds?: FieldMarkerFilterKind[];
    markerFilterToggleElements?: Partial<Record<FieldMarkerFilterKind, HTMLButtonElement>>;
}

export function countFieldsWithMarker(treeObjectState: IFieldMarkerFilterObjectState, filterKind: FieldMarkerFilterKind): number {
    return treeObjectState.fieldStates.filter(fieldState => hasFieldMarker(fieldState.field, filterKind)).length;
}

// A BOX STAYS TICKED ONLY WHILE THE OBJECT HAS A FIELD IT MATCHES, SO A RESTORED PLACE NEVER HIDES EVERY ROW BEHIND A DISABLED BOX
export function readActiveMarkerFilterKinds(treeObjectState: IFieldMarkerFilterObjectState): FieldMarkerFilterKind[] {
    return ( treeObjectState.markerFilterKinds || [] ).filter(filterKind => countFieldsWithMarker(treeObjectState, filterKind) > 0);
}

export function isFieldMarkerFilterMatch(activeFilterKinds: readonly FieldMarkerFilterKind[], field: IFieldRowField): boolean {
    return activeFilterKinds.length === 0 || activeFilterKinds.some(filterKind => hasFieldMarker(field, filterKind));
}

export function hasAnyFieldMarker(treeObjectState: IFieldMarkerFilterObjectState): boolean {
    return FIELD_MARKER_FILTERS.some(markerFilter => countFieldsWithMarker(treeObjectState, markerFilter.filterKind) > 0);
}

// "No field of Account matches Required or VR with TODOs only.": THE TICKED BOXES, THEN WHAT NARROWS THEM
export function describeNoFilteredFields(treeObjectState: IFieldMarkerFilterObjectState, narrowingFilterLabels: string[]): string {

    const activeFilterKinds = readActiveMarkerFilterKinds(treeObjectState);
    const markerFilterLabels = FIELD_MARKER_FILTERS
        .filter(markerFilter => activeFilterKinds.indexOf(markerFilter.filterKind) !== -1)
        .map(markerFilter => markerFilter.label);

    return RECIPE_COCKPIT_NO_FILTERED_FIELDS_PREFIX + treeObjectState.object.objectApiName + ' matches ' + markerFilterLabels.join(' or ')
        + ( narrowingFilterLabels.length > 0 ? ' with ' + narrowingFilterLabels.join(' and ') : '' ) + '.';

}

export function buildFieldMarkerFilterChecks(treeObjectState: IFieldMarkerFilterObjectState): HTMLElement[] {

    const objectApiName = treeObjectState.object.objectApiName;
    treeObjectState.markerFilterToggleElements = {};

    return FIELD_MARKER_FILTERS.map(function (markerFilter) {

        const matchingFieldCount = countFieldsWithMarker(treeObjectState, markerFilter.filterKind);
        const checkElement = createElement('span', 'treeFieldSelectAllCheck treeMarkerFilterCheck');
        const toggleElement = createButton('check', 'treeMarkerFilterToggle treeMarkerFilterToggle-' + markerFilter.filterKind);
        const labelElement = createElement('span', 'treeMarkerFilterLabel', matchingFieldCount > 0 ? markerFilter.label + ' (' + matchingFieldCount + ')' : markerFilter.label);
        toggleElement.setAttribute('role', 'checkbox');
        toggleElement.setAttribute('aria-label', markerFilter.label + ' (' + objectApiName + ')');

        if (matchingFieldCount > 0) {
            const title = 'Show the fields of ' + objectApiName + ' marked ' + markerFilter.label + ', with any other of Required, VR and Formula ticked';
            const toggleMarkerFilter = function (): void {
                if (toggleElement.disabled) { return; }
                const markerFilterKinds = treeObjectState.markerFilterKinds || [];
                treeObjectState.markerFilterKinds = markerFilterKinds.indexOf(markerFilter.filterKind) === -1
                    ? FIELD_MARKER_FILTERS.map(filter => filter.filterKind).filter(filterKind => filterKind === markerFilter.filterKind || markerFilterKinds.indexOf(filterKind) !== -1)
                    : markerFilterKinds.filter(filterKind => filterKind !== markerFilter.filterKind);
                const treeState = treeObjectState.treeState;
                if (treeState && treeState.structureSearch) {
                    filterTreeObjectRows(treeState, treeObjectState);
                    drawStructureMatchCount(treeState);
                }
                drawFieldMarkerFilterChecks(treeObjectState);
                savePanelPlace();
            };
            toggleElement.setAttribute('title', title);
            labelElement.setAttribute('title', title);
            toggleElement.addEventListener('click', toggleMarkerFilter);
            labelElement.addEventListener('click', toggleMarkerFilter);
        } else {
            const reason = objectApiName + markerFilter.noMatchSuffix;
            toggleElement.disabled = true;
            toggleElement.setAttribute('title', reason);
            labelElement.setAttribute('title', reason);
            checkElement.classList.add('disabled');
        }

        ( treeObjectState.markerFilterToggleElements as Partial<Record<FieldMarkerFilterKind, HTMLButtonElement>> )[markerFilter.filterKind] = toggleElement;
        checkElement.appendChild(toggleElement);
        checkElement.appendChild(labelElement);
        return checkElement;

    });

}

export function drawFieldMarkerFilterChecks(treeObjectState: IFieldMarkerFilterObjectState): void {

    const toggleElements = treeObjectState.markerFilterToggleElements;
    if (!toggleElements) { return; }

    const activeFilterKinds = readActiveMarkerFilterKinds(treeObjectState);
    FIELD_MARKER_FILTERS.forEach(function (markerFilter) {
        const toggleElement = toggleElements[markerFilter.filterKind];
        if (!toggleElement) { return; }
        const isChecked = activeFilterKinds.indexOf(markerFilter.filterKind) !== -1;
        toggleElement.textContent = isChecked ? '✓' : '';
        toggleElement.setAttribute('aria-checked', isChecked ? 'true' : 'false');
    });

}
