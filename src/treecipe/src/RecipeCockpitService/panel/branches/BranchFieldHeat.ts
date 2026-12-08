import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_TITLE,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNTING_LABEL,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_EMPTY_SUFFIX,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FAILED_PREFIX,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELDS_PREFIX,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_LIST_LABEL,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NEEDS_RECORDS_TITLE,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_NOTE,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_TEXT,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NOT_COUNTED_PREFIX,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NOT_READABLE_PREFIX,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_HIDDEN_FIELD_TEXT,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_PART_NOTE
} from '../../RecipeCockpitBranchesConstants';
import { RecipeCockpitBranchCountFailureKind } from '../../RecipeCockpitBranchCountFailureKind';
import { runLocks } from '../RecipeCockpitRunLocks';
import { buildFieldRowTrailing } from '../treecipe/fieldRows/FieldRowTrailing';
import type { ITreeBranch } from '../../RecipeCockpitTreeBranches';
import type {
    BranchFieldCount,
    BranchFieldObjectHeat,
    IBranchFieldHeat,
    IBranchFieldHeatView,
    IBranchFieldRowField,
    ITreeBranchFieldHeatMessage
} from './BranchesTypes';
import { formatRecordCount } from './BranchHeatCell';

/*
    A branch's field counts on the Branches tab (#769): the header's "Count field values", the
    host's counts read as untrusted, and under an object's row the disclosure that opens its field
    rows -- the shared field row header, its markers, then how many of the counted records fill the
    field. The button posts the branch's INDEX; the host names the objects, the fields and the org.
*/

const REASON_MAX_LENGTH = 300;

// WHAT THE HOST POSTED, FIELD BY FIELD: ANYTHING THAT IS NOT A COUNT OF A NAMED OBJECT OR FIELD IS LEFT OUT. Maps, SO A NAME LIKE __proto__ IS A KEY LIKE ANY OTHER
export function readBranchFieldHeat(fieldHeatMessage: ITreeBranchFieldHeatMessage): IBranchFieldHeat {

    const objectHeatsByApiName = new Map<string, BranchFieldObjectHeat>();
    const asRecord = function (posted: unknown): Record<string, unknown> { return ( typeof posted === 'object' && posted !== null ? posted : {} ) as Record<string, unknown>; };
    const isCount = function (posted: unknown): posted is number { return typeof posted === 'number' && Number.isSafeInteger(posted) && posted >= 0; };

    ( Array.isArray(fieldHeatMessage.objectCounts) ? fieldHeatMessage.objectCounts : [] ).forEach(function (postedObjectCount: unknown) {

        const objectCount = asRecord(postedObjectCount);
        if (typeof objectCount.objectApiName !== 'string') { return; }

        if (objectCount.status === 'failed') {
            objectHeatsByApiName.set(objectCount.objectApiName, { status: 'failed', failureReason: String(objectCount.failureReason || '').slice(0, REASON_MAX_LENGTH) });
            return;
        }

        if (objectCount.status !== 'counted' || !isCount(objectCount.recordCount)) { return; }

        const fieldCountsByApiName = new Map<string, BranchFieldCount>();
        ( Array.isArray(objectCount.fieldCounts) ? objectCount.fieldCounts : [] ).forEach(function (postedFieldCount: unknown) {
            const fieldCount = asRecord(postedFieldCount);
            if (typeof fieldCount.fieldApiName !== 'string') { return; }
            if (fieldCount.status === 'counted' && isCount(fieldCount.filledCount)) {
                fieldCountsByApiName.set(fieldCount.fieldApiName, { status: 'counted', filledCount: fieldCount.filledCount });
            }
            const reason = String(fieldCount.reason || '').slice(0, REASON_MAX_LENGTH);
            if (fieldCount.status === 'notCounted') {
                fieldCountsByApiName.set(fieldCount.fieldApiName, { status: 'notCounted', reason: reason });
            }
            if (fieldCount.status === 'notReadable') {
                fieldCountsByApiName.set(fieldCount.fieldApiName, {
                    status: 'notReadable', reason: reason, isHiddenField: RecipeCockpitBranchCountFailureKind.isFieldHidden(reason, fieldCount.fieldApiName)
                });
            }
        });

        objectHeatsByApiName.set(objectCount.objectApiName, {
            status: 'counted', recordCount: objectCount.recordCount, isUnderPartialSet: objectCount.isUnderPartialSet === true, fieldCountsByApiName: fieldCountsByApiName
        });

    });

    return { orgLabel: typeof fieldHeatMessage.orgLabel === 'string' ? fieldHeatMessage.orgLabel : '', objectHeatsByApiName: objectHeatsByApiName };

}

// THE HEADER'S BUTTON: OFF UNTIL RECORDS ARE COUNTED, AND WHILE EITHER COUNT RUNS IN THIS WINDOW
export function buildBranchFieldHeatButton(branch: ITreeBranch, branchIndex: number, treeKey: string, fieldHeatView: IBranchFieldHeatView): HTMLButtonElement {

    const countButton = createButton('secondary', 'treeBranchFieldHeatCount', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL, 'compact');
    const countFieldValues = fieldHeatView.countFieldValues;

    countButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL + ': ' + branch.branchName);
    if (countFieldValues) {
        countButton.addEventListener('click', function () { if (!countButton.disabled) { countFieldValues(branchIndex); } });
    }
    fieldHeatView.countButtons.push(countButton);
    drawBranchFieldHeatButton(countButton, treeKey, countFieldValues !== null);
    return countButton;

}

// DRAWN AGAIN IN PLACE WHEN A COUNT STARTS OR ENDS, SO A REDRAW NEVER TAKES FOCUS OFF A ROW
export function drawBranchFieldHeatButton(countButton: HTMLButtonElement, treeKey: string, hasRecordCounts: boolean): void {

    countButton.textContent = runLocks.branchFieldHeatRunningTreeKey === treeKey ? RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNTING_LABEL : RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL;
    countButton.setAttribute('title', hasRecordCounts ? RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_TITLE : RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NEEDS_RECORDS_TITLE);
    countButton.disabled = !hasRecordCounts || runLocks.isBranchHeatRunning || runLocks.branchFieldHeatRunningTreeKey !== null;

}

/*
    The row under an object's row with its field count: a disclosure naming how many of its fields
    no counted record fills, and the field rows it opens. null with no count for the object.
*/
export function buildObjectFieldHeatRow(objectApiName: string, columnCount: number, fieldHeatView: IBranchFieldHeatView, redraw: (toggledObjectApiName: string) => void): HTMLTableRowElement | null {

    const objectHeat = fieldHeatView.fieldHeat ? fieldHeatView.fieldHeat.objectHeatsByApiName.get(objectApiName) : undefined;
    if (!objectHeat) { return null; }

    const rowElement = createElement('tr', 'treeBranchFieldsRow');
    const cellElement = createElement('td', 'treeBranchFields');
    cellElement.setAttribute('colspan', String(columnCount));
    rowElement.appendChild(cellElement);

    if (objectHeat.status === 'failed') {
        cellElement.appendChild(createElement('div', 'treeBranchHeatFailed', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FAILED_PREFIX + objectHeat.failureReason));
        return rowElement;
    }

    const fields = fieldHeatView.listFields(objectApiName);
    const emptyFieldCount = fields.filter(function (field) {
        const fieldCount = objectHeat.fieldCountsByApiName.get(field.fieldApiName);
        return fieldCount !== undefined && fieldCount.status === 'counted' && fieldCount.filledCount === 0;
    }).length;
    const isOpen = fieldHeatView.openObjectApiNames.has(objectApiName);
    const summaryText = RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELDS_PREFIX + ( objectHeat.recordCount === 0
        ? RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_TEXT
        : emptyFieldCount + ' of ' + fields.length + RECIPE_COCKPIT_BRANCH_FIELD_HEAT_EMPTY_SUFFIX );
    const toggleButton = createButton('secondary', 'treeBranchFieldsToggle', ( isOpen ? '▾ ' : '▸ ' ) + summaryText, 'compact');

    toggleButton.setAttribute('aria-expanded', String(isOpen));
    toggleButton.setAttribute('aria-label', summaryText + ' · ' + objectApiName);
    toggleButton.addEventListener('click', function () {
        if (fieldHeatView.openObjectApiNames.has(objectApiName)) {
            fieldHeatView.openObjectApiNames.delete(objectApiName);
        } else {
            fieldHeatView.openObjectApiNames.add(objectApiName);
        }
        redraw(objectApiName);
    });
    fieldHeatView.toggleButtonsByObjectApiName.set(objectApiName, toggleButton);
    cellElement.appendChild(toggleButton);

    if (!isOpen) { return rowElement; }

    if (objectHeat.recordCount === 0) {
        cellElement.appendChild(createElement('div', 'treeBranchesNote muted', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_NOTE));
        return rowElement;
    }

    if (objectHeat.isUnderPartialSet) {
        cellElement.appendChild(createElement('div', 'treeBranchesNote muted', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_PART_NOTE));
    }

    const listElement = createElement('div', 'treeFieldsBox treeBranchFieldList');
    listElement.setAttribute('role', 'group');
    listElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_LIST_LABEL + objectApiName);
    fields.forEach(function (field) {
        listElement.appendChild(buildFieldHeatRow(objectApiName, field, objectHeat.fieldCountsByApiName.get(field.fieldApiName), objectHeat.recordCount, fieldHeatView));
    });
    cellElement.appendChild(listElement);
    return rowElement;

}

// THE SHARED FIELD ROW HEADER (#744, #748): ✎ AND "Faker?" (#808), NAME, TYPE, THEN THE MARKERS AND THE COUNT AT ITS RIGHT END
function buildFieldHeatRow(objectApiName: string, field: IBranchFieldRowField, fieldCount: BranchFieldCount | undefined, recordCount: number,
                           fieldHeatView: IBranchFieldHeatView): HTMLElement {

    const fieldRowElement = createElement('div', 'treeField');
    const fieldHeaderElement = createElement('div', 'treeFieldHeader');

    // WHERE THE TREECIPE TAB'S ROW HAS THEM: BEFORE THE NAME
    fieldHeatView.buildFieldEditButtons(objectApiName, field.fieldApiName, fieldRowElement).forEach(function (editButton) {
        fieldHeaderElement.appendChild(editButton);
    });
    fieldHeaderElement.appendChild(createElement('span', 'treeFieldName', field.fieldApiName));
    if (field.fieldTypeWithSize || field.fieldType) {
        fieldHeaderElement.appendChild(createElement('span', 'fieldType', field.fieldTypeWithSize || field.fieldType));
    }

    const trailingElement = buildFieldRowTrailing(field, null, null, buildFieldCountElement(fieldCount, recordCount));
    if (trailingElement) { fieldHeaderElement.appendChild(trailingElement); }

    fieldRowElement.appendChild(fieldHeaderElement);
    return fieldRowElement;

}

// "96 of 120 · 80%": THE SHARE IS ROUNDED DOWN, SO A FIELD SOME RECORD LEAVES EMPTY NEVER READS 100%
function buildFieldCountElement(fieldCount: BranchFieldCount | undefined, recordCount: number): HTMLElement {

    if (!fieldCount) {
        return createElement('span', 'treeBranchFieldCount muted', '');
    }

    if (fieldCount.status === 'notCounted') {
        return createElement('span', 'treeBranchFieldCount muted', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NOT_COUNTED_PREFIX + fieldCount.reason);
    }

    // A HIDDEN FIELD SAYS WHY IN WORDS A READER CAN ACT ON; THE ORG'S OWN TEXT STAYS IN THE TITLE
    if (fieldCount.status === 'notReadable' && fieldCount.isHiddenField) {
        const hiddenElement = createElement('span', 'treeBranchFieldCount treeBranchHeatFailed', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_HIDDEN_FIELD_TEXT);
        hiddenElement.setAttribute('title', fieldCount.reason);
        return hiddenElement;
    }

    if (fieldCount.status === 'notReadable') {
        return createElement('span', 'treeBranchFieldCount treeBranchHeatFailed', RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NOT_READABLE_PREFIX + fieldCount.reason);
    }

    const sharePercent = recordCount > 0 ? Math.floor(fieldCount.filledCount * 100 / recordCount) : 0;
    const countText = formatRecordCount(fieldCount.filledCount) + ' of ' + formatRecordCount(recordCount) + ' · ' + sharePercent + '%';
    return createElement('span', 'treeBranchFieldCount' + ( fieldCount.filledCount === 0 ? ' treeBranchFieldEmpty' : '' ), countText);

}
