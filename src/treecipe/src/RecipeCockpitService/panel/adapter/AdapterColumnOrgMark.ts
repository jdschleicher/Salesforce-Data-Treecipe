import { createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_ADAPTER_CHANGED_IN_ORG_LABEL,
    RECIPE_COCKPIT_ADAPTER_COLUMN_EXPRESSION_PREFIX,
    RECIPE_COCKPIT_ADAPTER_FIELD_NOT_LOADED_REASON,
    RECIPE_COCKPIT_ADAPTER_FIELDS_WITHOUT_COLUMN_PREFIX,
    RECIPE_COCKPIT_ADAPTER_NEW_IN_ORG_LABEL,
    RECIPE_COCKPIT_ADAPTER_ORG_ONLY_FIELD_NOTE,
    RECIPE_COCKPIT_UPDATER_NO_EXPRESSION_NOTE
} from '../../RecipeCockpitAdapterConstants';
import type { IAdapterFieldChange, IUpdaterObjectState } from './AdapterTypes';
import { hasOwnKey } from '../RecipeCockpitOwnKey';

/*
    The mark on a loaded table's column header (#829): "new in org" or "changed in org", as the
    last "Retrieve latest metadata" found the column's field, with what changed in its tooltip.
    The object's fields are not listed as rows, so the header is where a field's mark is read.
    A field only the org holds that is no column of the table is named on the object's own chip.
*/

// "changed in org: type Text → Number; length 80 → 18"
export function describeAdapterFieldChange(fieldChange: IAdapterFieldChange): string {
    const differences: string[] = Array.isArray(fieldChange.differences) ? fieldChange.differences.map(String) : [];
    return (fieldChange.status === 'new' ? RECIPE_COCKPIT_ADAPTER_NEW_IN_ORG_LABEL : RECIPE_COCKPIT_ADAPTER_CHANGED_IN_ORG_LABEL) + (differences.length > 0 ? ': ' + differences.join('; ') : '');
}

// A FIELD ONLY THE ORG HOLDS HAS NO RECIPE LINE TO READ: ITS TOOLTIP SAYS SO, AND WHAT ITS SAMPLE DIE RUNS, OR THAT IT HAS NONE
function describeOrgOnlyColumn(fieldChange: IAdapterFieldChange): string {
    const orgOnly = fieldChange.orgOnly && typeof fieldChange.orgOnly === 'object' ? fieldChange.orgOnly : null;
    if (!orgOnly) { return RECIPE_COCKPIT_ADAPTER_ORG_ONLY_FIELD_NOTE; }
    return RECIPE_COCKPIT_ADAPTER_ORG_ONLY_FIELD_NOTE + ' ' + (typeof orgOnly.expression === 'string' && orgOnly.expression
        ? RECIPE_COCKPIT_ADAPTER_COLUMN_EXPRESSION_PREFIX + orgOnly.expression
        : RECIPE_COCKPIT_UPDATER_NO_EXPRESSION_NOTE);
}

// A HEADER'S MARK, HIDDEN UNTIL A RETRIEVE FINDS ITS FIELD; THE TABLE KEEPS IT SO A LATER RETRIEVE MARKS IT WITHOUT A REDRAW
export function buildColumnOrgMarkElement(updaterObjectState: IUpdaterObjectState, fieldApiName: string): HTMLElement {
    const markElement = createElement('span', 'updaterOrgChangeChip updaterColumnOrgMark hidden');
    markElement.setAttribute('role', 'img');
    updaterObjectState.columnOrgMarks.push({ fieldApiName: fieldApiName, element: markElement });
    return markElement;
}

// "Score_Formula__c (A formula field…)": A LOCKED FIELD IS NEVER LOADED, SO ITS REASON IS SAID HERE; ANOTHER IS A COLUMN AFTER THE NEXT LOAD
function describeFieldWithoutColumn(fieldChange: IAdapterFieldChange): string {
    const orgOnly = fieldChange.orgOnly && typeof fieldChange.orgOnly === 'object' ? fieldChange.orgOnly : null;
    if (!orgOnly) { return String(fieldChange.fieldApiName); }
    return String(fieldChange.fieldApiName) + ' (' + (typeof orgOnly.lockReason === 'string' && orgOnly.lockReason ? orgOnly.lockReason : RECIPE_COCKPIT_ADAPTER_FIELD_NOT_LOADED_REASON) + ')';
}

// THE OBJECT'S "N new in org" CHIP NAMES EACH FIELD ONLY THE ORG HOLDS THAT THE TABLE ON SCREEN HAS NO COLUMN FOR
function drawFieldsWithoutColumn(updaterObjectState: IUpdaterObjectState): void {
    const columnLowerNames: Record<string, true> = Object.create(null);
    updaterObjectState.columnOrgMarks.forEach(function (columnOrgMark) { columnLowerNames[columnOrgMark.fieldApiName.toLowerCase()] = true; });
    const fieldsWithoutColumn: string[] = [];
    updaterObjectState.orgOnlyFieldStates.forEach(function (orgOnlyRowState) {
        const fieldChange = orgOnlyRowState.fieldChange;
        if (fieldChange && !hasOwnKey(columnLowerNames, String(fieldChange.fieldApiName).toLowerCase())) { fieldsWithoutColumn.push(describeFieldWithoutColumn(fieldChange)); }
    });
    const chipElement = updaterObjectState.orgChangesChipElement;
    if (fieldsWithoutColumn.length === 0) { chipElement.removeAttribute('title'); return; }
    chipElement.setAttribute('title', RECIPE_COCKPIT_ADAPTER_FIELDS_WITHOUT_COLUMN_PREFIX + fieldsWithoutColumn.join('; '));
}

export function drawColumnOrgMarks(updaterObjectState: IUpdaterObjectState): void {

    drawFieldsWithoutColumn(updaterObjectState);
    if (updaterObjectState.columnOrgMarks.length === 0) { return; }

    // ONE INDEX PER DRAW, BY THE NAME AS SALESFORCE READS IT: A RECIPE FIELD'S CHANGE, THEN EACH FIELD ONLY THE ORG HOLDS
    const fieldChangesByLowerName: Record<string, IAdapterFieldChange> = Object.create(null);
    const orgOnlyLowerNames: Record<string, true> = Object.create(null);
    updaterObjectState.fieldStates.forEach(function (fieldState) {
        if (fieldState.orgChange) { fieldChangesByLowerName[fieldState.field.fieldApiName.toLowerCase()] = fieldState.orgChange; }
    });
    updaterObjectState.orgOnlyFieldStates.forEach(function (orgOnlyRowState) {
        if (!orgOnlyRowState.fieldChange) { return; }
        const lowerFieldName = String(orgOnlyRowState.fieldChange.fieldApiName).toLowerCase();
        fieldChangesByLowerName[lowerFieldName] = orgOnlyRowState.fieldChange;
        orgOnlyLowerNames[lowerFieldName] = true;
    });

    updaterObjectState.columnOrgMarks.forEach(function (columnOrgMark) {

        const lowerFieldName = columnOrgMark.fieldApiName.toLowerCase();
        const markElement = columnOrgMark.element;

        if (!hasOwnKey(fieldChangesByLowerName, lowerFieldName)) {
            markElement.textContent = '';
            markElement.removeAttribute('title');
            markElement.removeAttribute('aria-label');
            setShown(markElement, false);
            return;
        }

        const fieldChange = fieldChangesByLowerName[lowerFieldName];
        const tooltip = describeAdapterFieldChange(fieldChange) + (hasOwnKey(orgOnlyLowerNames, lowerFieldName) ? '. ' + describeOrgOnlyColumn(fieldChange) : '');
        markElement.textContent = fieldChange.status === 'new' ? RECIPE_COCKPIT_ADAPTER_NEW_IN_ORG_LABEL : RECIPE_COCKPIT_ADAPTER_CHANGED_IN_ORG_LABEL;
        markElement.setAttribute('title', tooltip);
        // THE HEADER CELL ALREADY SAYS THE FIELD'S NAME
        markElement.setAttribute('aria-label', tooltip);
        setShown(markElement, true);

    });

}
