import { createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_ADAPTER_CHANGED_IN_ORG_LABEL,
    RECIPE_COCKPIT_ADAPTER_COLUMN_EXPRESSION_PREFIX,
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
*/

// "changed in org: type Text → Number; length 80 → 18"
export function describeAdapterFieldChange(fieldChange: IAdapterFieldChange): string {
    const differences: string[] = Array.isArray(fieldChange.differences) ? fieldChange.differences.map(String) : [];
    return (fieldChange.status === 'new' ? RECIPE_COCKPIT_ADAPTER_NEW_IN_ORG_LABEL : RECIPE_COCKPIT_ADAPTER_CHANGED_IN_ORG_LABEL) + (differences.length > 0 ? ': ' + differences.join('; ') : '');
}

// A FIELD ONLY THE ORG HOLDS HAS NO RECIPE LINE TO READ: ITS TOOLTIP SAYS SO, AND FOR ONE THAT CAN BE CHANGED WHAT ITS SAMPLE DIE RUNS, OR THAT IT HAS NONE
function describeOrgOnlyColumn(fieldChange: IAdapterFieldChange): string {
    const orgOnly = fieldChange.orgOnly && typeof fieldChange.orgOnly === 'object' ? fieldChange.orgOnly : null;
    if (!orgOnly || (typeof orgOnly.lockReason === 'string' && orgOnly.lockReason)) { return RECIPE_COCKPIT_ADAPTER_ORG_ONLY_FIELD_NOTE; }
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

export function drawColumnOrgMarks(updaterObjectState: IUpdaterObjectState): void {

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
        markElement.setAttribute('aria-label', columnOrgMark.fieldApiName + ' ' + tooltip);
        setShown(markElement, true);

    });

}
