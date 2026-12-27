import { hasOwnKey } from '../RecipeCockpitOwnKey';
import { buildColumnOrgMarkElement, drawColumnOrgMarks } from './AdapterColumnOrgMark';
import { createFakerSampleButton, createPencilButton } from '../../../CockpitKit/panel/CockpitGlyphPanel';
import { createButton, createElement, focusElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_ADAPTER_CELL_EDITED_PICK_NOTE,
    RECIPE_COCKPIT_UPDATER_CUT_CELL_PLACEHOLDER,
    RECIPE_COCKPIT_UPDATER_EDIT_HEADING,
    RECIPE_COCKPIT_UPDATER_LOCKED_GLYPH,
    RECIPE_COCKPIT_UPDATER_MARK_COLUMN_LABEL,
    RECIPE_COCKPIT_UPDATER_UNCONFIRMED_COLUMN_LABEL,
    RECIPE_COCKPIT_UPDATER_RESET_ALL_LABEL,
    RECIPE_COCKPIT_UPDATER_RESET_GLYPH
} from '../../RecipeCockpitAdapterConstants';
import { RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH } from '../../RecipeCockpitTreecipeFieldEditorConstants';
import { buildFieldEditorInput } from '../treecipe/fieldEditor/FieldEditor';
import { buildRowTable } from '../RecipeCockpitPanelBuilders';
import { buildRecordLinkElement } from '../RecipeCockpitRecordTable';
import type { IRecordLinks } from '../RecipeCockpitRecordTable';
import type {
    AdapterPanelMessage,
    IAdapterTreeKey,
    IAdapterTreeState,
    IUpdaterEditSummary,
    IUpdaterObjectState,
    UpdaterEditKind
} from './AdapterTypes';
import { renderedSequence } from '../shell/PanelRender';
import { pluralize } from '../RecipeCockpitPanelShared';
import { vscodeApi as cockpitVscodeApi } from '../RecipeCockpitPanelConnection';
import { runLocks } from '../RecipeCockpitRunLocks';
import { closeFakerPicker, isFakerPickerOpenFor } from '../treecipe/fakerPicker/FakerPicker';
import { buildCellFakerPickerElement, canOfferAdapterFakerPicker } from './AdapterFakerPicker';
import type { IAdapterFakerPickerField } from './AdapterFakerPicker';
import { buildFieldValueSourceChoice } from '../treecipe/fieldEditor/FieldValueSourceChoice';
import { isExpressionValue } from '../treecipe/fieldRows/FieldRowFixedValue';

// A CELL WHOSE COLUMN HAS FAKER FUNCTIONS (#808): WHERE ITS LIST COMES FROM, AND THE ENTRY A "Faker?" PICK OPENED THE BOX WITH
interface ICellFakerList {
    tree: IAdapterTreeKey & { fakerService: 'faker-js' | 'snowfakery' };
    pickerField: IAdapterFakerPickerField;
    pickedEntry: { expression: string; entryId: string } | null;
}

// THIS MODULE POSTS ONLY ITS OWN COMMAND: THE TYPE HOLDS EVERY MESSAGE TO IT
const vscodeApi: { postMessage(message: AdapterPanelMessage): void } = cockpitVscodeApi;

/*
    "Edit existing records" (#721): an object's loaded records as a table the reader edits. A
    pencil at the start of a row marks it to update; a marked row's cell in a column that can be
    changed gets the faker sample die (#738), which asks the host for a value; a changed cell is
    highlighted with ↺, which puts its loaded value back. A column's header carries the same die and
    ↺ for every marked row. A marked row's cell has its own pencil, which opens an input in the
    cell for a value typed by hand; "Faker?" beside it (#734) opens the catalog's list, and a pick
    opens that input with the entry's expression.

    Nothing is decided here. Every button posts editUpdaterRecords with a POSITION -- the object's
    name, the page, the row and the column -- and the host answers with the page as it now reads.
    A typed value is posted with its position and is the host's to check; a pick saved as picked
    is posted as the catalog entry's id (catalogCell), never its text. The marks, the values and
    what an update writes are the host's.
*/

// WHAT THE HOST SAYS OF A COLUMN, READ AS UNTRUSTED
interface IColumnEdit {
    lockReason: string;
    canGenerate: boolean;
    fieldType: string;
    // WHY AN EDITABLE COLUMN TAKES ANY TEXT (#837); '' FOR EVERY OTHER
    note: string;
}

function readColumnEdits(candidateColumnEdits: unknown, columnCount: number): IColumnEdit[] {
    const columnEdits: unknown[] = Array.isArray(candidateColumnEdits) ? candidateColumnEdits : [];
    return Array.from({ length: columnCount }, function (_unused, columnIndex) {
        const columnEdit = columnEdits[columnIndex] as { lockReason?: unknown; canGenerate?: unknown; fieldType?: unknown; note?: unknown } | null | undefined;
        // A COLUMN THE HOST SAID NOTHING OF IS DRAWN AS TEXT ONLY, WITH NO BUTTON
        if (!columnEdit || typeof columnEdit !== 'object') { return { lockReason: ' ', canGenerate: false, fieldType: '', note: '' }; }
        return { lockReason: typeof columnEdit.lockReason === 'string' ? columnEdit.lockReason : '', canGenerate: columnEdit.canGenerate === true, fieldType: typeof columnEdit.fieldType === 'string' ? columnEdit.fieldType : '', note: typeof columnEdit.note === 'string' ? columnEdit.note : '' };
    });
}

export function readEditSummary(candidateSummary: unknown): IUpdaterEditSummary {
    const summary = (candidateSummary && typeof candidateSummary === 'object' ? candidateSummary : {}) as Record<string, unknown>;
    return {
        markedRecordCount: Number(summary.markedRecordCount) || 0,
        updatableRecordCount: Number(summary.updatableRecordCount) || 0,
        changedFieldApiNames: Array.isArray(summary.changedFieldApiNames) ? summary.changedFieldApiNames.map(String) : [],
        hasUnmarkedChanges: summary.hasUnmarkedChanges === true
    };
}

function requestUpdaterEdit(treeState: IAdapterTreeState, updaterObjectState: IUpdaterObjectState, editKind: UpdaterEditKind, position: { rowIndex?: number; columnIndex?: number; value?: string; catalogEntryId?: string }): void {

    if (renderedSequence === null || runLocks.updaterLoadRunningTreeKey !== null) { return; }

    // THE KEY ITS BUTTON WAS BUILT WITH: A ROW'S ✎ IS ONE BUTTON WHETHER IT MARKS OR UNMARKS
    updaterObjectState.pressedEditKey = [String(editKind === 'unmarkRow' ? 'markRow' : editKind)].concat(
        position.rowIndex === undefined ? [] : [String(position.rowIndex)], position.columnIndex === undefined ? [] : [String(position.columnIndex)]).join(':');

    vscodeApi.postMessage({
        command: 'editUpdaterRecords',
        treeKey: treeState.tree.treeKey,
        renderSequence: renderedSequence,
        objectApiName: updaterObjectState.object.objectApiName,
        pageIndex: updaterObjectState.loadedRecordsPageIndex,
        editKind: editKind,
        ...position
    });

}

// EVERY EDIT BUTTON OF THE TABLE ON SCREEN, AND ITS PAGER, IS HELD WHILE A RUN HOLDS THE RECORDS; drawUpdaterLoadButtons CALLS THIS
export function drawUpdaterEditControls(updaterObjectState: IUpdaterObjectState): void {
    const isHeld = runLocks.updaterLoadRunningTreeKey !== null;
    (updaterObjectState.editButtonElements || []).forEach(function (editButton) {
        editButton.element.disabled = isHeld || editButton.isDisabledByEdits;
        if (editButton.element.disabled && isFakerPickerOpenFor(editButton.element)) { closeFakerPicker(); }
    });
    // A PAGE TURNED WHILE 🎲 RUNS WOULD BE PULLED BACK BY THE RUN'S ANSWER, WHICH IS THE PAGE THE EDIT WAS MADE ON
    const pagerElements = updaterObjectState.recordsPagerElements;
    if (pagerElements) {
        pagerElements.previousElement.disabled = isHeld || pagerElements.isPreviousAtEnd;
        pagerElements.nextElement.disabled = isHeld || pagerElements.isNextAtEnd;
    }
}

// AFTER AN EDIT'S ANSWER REDRAWS THE TABLE, THE KEYBOARD'S PLACE GOES BACK TO THE BUTTON PRESSED. WHERE THE EDIT TOOK THAT BUTTON AWAY
// OR LEFT IT NOTHING TO DO (A ↺ ON A CELL NOW AS LOADED, Reset all), IT GOES TO THE CELL'S OR COLUMN'S 🎲, THE ROW'S ✎, THEN THE FIRST BUTTON THAT CAN BE PRESSED
export function focusEditButton(updaterObjectState: IUpdaterObjectState, editKey: string): void {
    const [editKind, firstIndex] = editKey.split(':');
    // A SAVED "Faker?" PICK (catalogCell, #734) GOES BACK TO ITS CELL'S "Faker?"
    const candidateKeys = [editKey, editKey.replace(/^reset(Cell|Column)/, 'generate$1'), editKey.replace(/^catalogCell/, 'fakerCell')].concat(editKind.endsWith('Cell') ? ['markRow:' + firstIndex] : []);
    const enabledButtons = (updaterObjectState.editButtonElements || []).filter(function (candidateButton) { return !candidateButton.element.disabled; });
    const keyedButton = candidateKeys.map(function (candidateKey) { return enabledButtons.find(function (candidateButton) { return candidateButton.editKey === candidateKey; }); })
        .find(function (candidateButton) { return candidateButton !== undefined; });
    const editButton = keyedButton || enabledButtons[0];
    if (editButton) { focusElement(editButton.element); }
}

// "2 rows marked · 1 record to update: Region__c", AND WHAT IS STILL MISSING BEFORE AN UPDATE HAS ANYTHING TO WRITE
export function describeEditSummary(editSummary: IUpdaterEditSummary): string {

    if (editSummary.markedRecordCount === 0) {
        return 'No row marked. Mark the rows to change with the pencil at the start of each row.'
            + (editSummary.hasUnmarkedChanges ? ' The changes on rows that are not marked are not written.' : '');
    }

    const markedText = pluralize(editSummary.markedRecordCount, 'row', 'rows') + ' marked';
    return (editSummary.updatableRecordCount === 0
        ? markedText + ', none changed yet. Change a cell with its sample die or its pencil.'
        : markedText + ' · ' + pluralize(editSummary.updatableRecordCount, 'record', 'records') + ' to update: ' + editSummary.changedFieldApiNames.join(', '))
        + (editSummary.hasUnmarkedChanges ? ' The changes on rows that are not marked are not written.' : '');

}

/*
    The input a cell's pencil opens: the cell's value to start from, Save and Cancel, Enter and
    Escape. Save hands the text to the caller, unless nothing was typed or the value is unchanged;
    either way the cell is as it was until the host's answer redraws the table. A cell the host
    says shows only part of its value starts empty: saving its text would cut the record's value.
    Opened by a "Faker?" pick (#734) it starts from the expression, which Save hands over as it is.
    A column with faker functions asks "Hard-coded value / Faker function" first (#808); Save hands
    over the entry picked when the box still holds its expression, as picked.
*/
function openCellEditor(cellElement: HTMLElement, openerElement: HTMLButtonElement, startText: string, placeholder: string, cellLabel: string,
                        saveTypedValue: (typedValue: string, pickedEntryId: string | null) => void, cellFakerList: ICellFakerList | null, isStartTextSavable = false): void {

    const cellChildren = Array.from(cellElement.children);
    const editorElement = createElement('div', 'updaterCellEditor');
    const inputElement = buildFieldEditorInput(RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH, startText, 'New value for ' + cellLabel, placeholder);
    // WHAT THE INPUT HOLDS BEFORE A KEY IS PRESSED, WHICH IS NOT ALWAYS WHAT IT WAS GIVEN
    const startValue = String(inputElement.value);
    const saveElement = createButton('primary', 'updaterCellSave', 'Save', 'compact');
    const cancelElement = createButton('secondary', 'updaterCellCancel', 'Cancel', 'compact');
    const editedPickNoteElement = createElement('div', 'updaterCellNote muted hidden', RECIPE_COCKPIT_ADAPTER_CELL_EDITED_PICK_NOTE);
    let pickedEntry = cellFakerList ? cellFakerList.pickedEntry : null;

    const readPickedEntryId = function (typedValue: string): string | null {
        return pickedEntry && valueSourceChoice && valueSourceChoice.readSource() === 'faker' && typedValue === pickedEntry.expression ? pickedEntry.entryId : null;
    };
    const drawEditedPickNote = function (): void {
        const typedValue = String(inputElement.value);
        setShown(editedPickNoteElement, !!valueSourceChoice && valueSourceChoice.readSource() === 'faker' && isExpressionValue(typedValue.trim()) && readPickedEntryId(typedValue) === null);
    };
    const valueSourceChoice = cellFakerList ? buildFieldValueSourceChoice({
        fieldDisplayName: cellLabel,
        fieldType: cellFakerList.pickerField.fieldType,
        fakerList: { pickerField: { treeKey: cellFakerList.tree.treeKey, ...cellFakerList.pickerField }, backend: cellFakerList.tree.fakerService, exampleSurface: 'adapter' },
        valueElement: inputElement,
        // A CELL HOLDS A RECORD'S VALUE, NEVER A RECIPE TODO
        isStartTextHeld: true,
        onSourceChange: drawEditedPickNote,
        onPick: function (expression, entryId) { pickedEntry = { expression: expression, entryId: entryId }; drawEditedPickNote(); }
    }) : null;

    const close = function (): void {
        if (valueSourceChoice) { valueSourceChoice.close(); }
        cellElement.removeChild(editorElement);
        cellChildren.forEach(function (cellChild) { cellChild.classList.remove('hidden'); });
        focusElement(openerElement);
    };
    const save = function (): void {
        // WHILE A RUN HOLDS THE RECORDS NOTHING CAN BE SAVED: THE TEXT TYPED STAYS IN ITS INPUT
        if (runLocks.updaterLoadRunningTreeKey !== null) { return; }
        const typedValue = String(inputElement.value);
        const pickedEntryId = readPickedEntryId(typedValue);
        close();
        if (typedValue !== '' && (isStartTextSavable || pickedEntryId !== null || typedValue !== startValue)) { saveTypedValue(typedValue, pickedEntryId); }
    };

    editorElement.setAttribute('role', 'group');
    editorElement.setAttribute('aria-label', 'New value for ' + cellLabel);
    saveElement.addEventListener('click', save);
    cancelElement.addEventListener('click', close);
    inputElement.addEventListener('input', drawEditedPickNote);
    inputElement.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); save(); }
        if (event.key === 'Escape') { event.preventDefault(); close(); }
    });

    cellChildren.forEach(function (cellChild) { cellChild.classList.add('hidden'); });
    if (valueSourceChoice) { editorElement.appendChild(valueSourceChoice.element); }
    editorElement.appendChild(inputElement);
    editorElement.appendChild(saveElement);
    editorElement.appendChild(cancelElement);
    editorElement.appendChild(editedPickNoteElement);
    cellElement.appendChild(editorElement);
    if (valueSourceChoice) { valueSourceChoice.start(); } else { focusElement(inputElement); }

}

// WHILE THE FILTER NARROWS THE OBJECT (#830), ONLY THE COLUMNS OF THE FIELDS IT FOUND SHOW; Id STAYS, SINCE IT SAYS WHICH RECORD A ROW IS
export function drawNarrowedColumns(updaterObjectState: IUpdaterObjectState): void {
    const narrowedToLowerFieldNames = updaterObjectState.narrowedToLowerFieldNames;
    // THE FIRST COLUMN SAYS WHICH RECORD A ROW IS: Id, OR A LOOKUP WHEN THE LOAD COULD NOT READ Id
    updaterObjectState.recordColumns.forEach(function (recordColumn, recordColumnIndex) {
        const isShown = !narrowedToLowerFieldNames || recordColumnIndex === 0 || hasOwnKey(narrowedToLowerFieldNames, recordColumn.fieldApiName.toLowerCase());
        recordColumn.elements.forEach(function (element) { setShown(element, isShown); });
    });
}

export function buildEditableRecordSection(treeState: IAdapterTreeState, updaterObjectState: IUpdaterObjectState): HTMLElement {

    const loadedRecords = updaterObjectState.loadedRecords || {};
    const objectApiName = updaterObjectState.object.objectApiName;
    const columns: string[] = Array.isArray(loadedRecords.columns) ? loadedRecords.columns.map(String) : [];
    const rows: unknown[] = Array.isArray(loadedRecords.rows) ? loadedRecords.rows : [];
    const columnEdits = readColumnEdits(loadedRecords.columnEdits, columns.length);
    const editSummary = readEditSummary(loadedRecords.editSummary);
    const pageIndex = updaterObjectState.loadedRecordsPageIndex;
    const recordLinkSequence = updaterObjectState.loadedRecordsLinkSequence;
    const markedRowIndexes = new Set<unknown>(Array.isArray(loadedRecords.markedRowIndexes) ? loadedRecords.markedRowIndexes : []);
    const changedCellKeys = new Set<string>((Array.isArray(loadedRecords.changedCells) ? loadedRecords.changedCells : [])
        .filter(function (changedCell: unknown) { return Array.isArray(changedCell); })
        .map(function (changedCell: unknown[]) { return changedCell[0] + ':' + changedCell[1]; }));
    const cutCellKeys = new Set<string>((Array.isArray(loadedRecords.cutCells) ? loadedRecords.cutCells : [])
        .filter(function (cutCell: unknown) { return Array.isArray(cutCell); })
        .map(function (cutCell: unknown[]) { return cutCell[0] + ':' + cutCell[1]; }));
    // A "Faker?" LIST OPEN IN THE TABLE BEING REPLACED GOES WITH IT
    if ((updaterObjectState.editButtonElements || []).some(function (editButton) { return isFakerPickerOpenFor(editButton.element); })) { closeFakerPicker(); }
    const editButtonElements: NonNullable<IUpdaterObjectState['editButtonElements']> = [];
    updaterObjectState.editButtonElements = editButtonElements;

    // AN EDIT OR TYPED VALUE IS THE KIT'S PENCIL, A FAKER VALUE ITS SAMPLE DIE (#738); ↺ KEEPS A GLYPH OF ITS OWN
    const resetButton = function (className: string): HTMLButtonElement { return createButton('icon', className, RECIPE_COCKPIT_UPDATER_RESET_GLYPH, 'compact'); };
    const editButton = function (editKey: string, buttonElement: HTMLButtonElement, label: string, isDisabledByEdits: boolean, onClick: () => void): HTMLButtonElement {
        buttonElement.setAttribute('aria-label', label);
        buttonElement.setAttribute('title', label);
        buttonElement.addEventListener('click', onClick);
        editButtonElements.push({ element: buttonElement, isDisabledByEdits: isDisabledByEdits, editKey: editKey });
        return buttonElement;
    };

    // EVERY LINK OF THE TABLE: THE Id COLUMN'S AND EACH LOOKUP COLUMN'S (#720)
    const linkedRowIndexesByColumnIndex = new Map<number, Set<unknown>>();
    if (typeof recordLinkSequence === 'number') {
        [loadedRecords.recordLinks as IRecordLinks | null | undefined].concat(Array.isArray(loadedRecords.lookupLinks) ? loadedRecords.lookupLinks as IRecordLinks[] : []).forEach(function (links) {
            if (links && Number.isInteger(links.columnIndex) && Array.isArray(links.rowIndexes)) { linkedRowIndexesByColumnIndex.set(links.columnIndex as number, new Set<unknown>(links.rowIndexes)); }
        });
    }
    const idColumnIndex = loadedRecords.recordLinks && Number.isInteger((loadedRecords.recordLinks as IRecordLinks).columnIndex) ? (loadedRecords.recordLinks as IRecordLinks).columnIndex as number : 0;

    const sectionElement = createElement('div', 'updaterRecordEdit');
    const toolbarElement = createElement('div', 'updaterRecordEditToolbar');
    // AN OBJECT WITH TABS (#722) NAMES THIS TABLE ON ITS TAB; THE PARENT, WHICH HAS NONE, NAMES IT HERE
    toolbarElement.appendChild(createElement('span', 'updaterRecordEditHeading', RECIPE_COCKPIT_UPDATER_EDIT_HEADING));
    toolbarElement.appendChild(createElement('span', 'updaterRecordEditSummary muted', describeEditSummary(editSummary)));
    const hasChanges = editSummary.updatableRecordCount > 0 || editSummary.hasUnmarkedChanges;
    const resetAllElement = createButton('secondary', 'updaterResetAll', RECIPE_COCKPIT_UPDATER_RESET_ALL_LABEL, 'compact');
    resetAllElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_RESET_ALL_LABEL + ' changes of ' + objectApiName);
    resetAllElement.addEventListener('click', function () { requestUpdaterEdit(treeState, updaterObjectState, 'resetObject', {}); });
    editButtonElements.push({ element: resetAllElement, isDisabledByEdits: !hasChanges, editKey: 'resetObject' });
    toolbarElement.appendChild(resetAllElement);
    sectionElement.appendChild(toolbarElement);

    // WHICH COLUMNS OFFER "Faker?" (#734) DEPENDS ON THE COLUMN ONLY, SO IT IS ASKED ONCE PER COLUMN, NOT PER CELL
    const fakerPickerFields = columns.map(function (column, columnIndex) {
        const pickerField = { objectApiName: objectApiName, fieldApiName: column, fieldType: columnEdits[columnIndex].fieldType };
        return canOfferAdapterFakerPicker(treeState.tree, pickerField) ? pickerField : null;
    });

    const rowTable = buildRowTable({
        className: 'treeQueryTable',
        hasPinnedColumns: true,
        columns: [{ key: 'mark', label: RECIPE_COCKPIT_UPDATER_MARK_COLUMN_LABEL }].concat(columns.map(function (column, columnIndex) { return { key: String(columnIndex), label: column }; }))
    });

    // Update AND Id STAY AT THE LEFT WHILE THE TABLE SCROLLS SIDEWAYS (#752). A LOAD THAT COULD NOT READ Id PUTS A LOOKUP FIRST, WHICH SCROLLS
    const isIdPinned = idColumnIndex === 0 && columns[0] === 'Id';
    const pinnedMarkClassName = 'updaterPinnedCell updaterPinnedMark' + (isIdPinned ? '' : ' updaterPinnedLast');
    const pinnedIdClassName = 'updaterPinnedCell updaterPinnedId updaterPinnedLast';
    rowTable.headerElements[0].className = (rowTable.headerElements[0].className + ' ' + pinnedMarkClassName).trim();
    if (isIdPinned) { rowTable.headerElements[1].className = (rowTable.headerElements[1].className + ' ' + pinnedIdClassName).trim(); }

    // A COLUMN HEADS WITH WHAT THE LAST RETRIEVE FOUND OF ITS FIELD (#829); ONE THAT CAN BE CHANGED WITH ITS 🎲 AND ↺ TOO; A LOCKED ONE SAYS WHY
    updaterObjectState.columnOrgMarks = [];
    const recordColumns = columns.map(function (column, columnIndex) { return { fieldApiName: column, elements: [rowTable.headerElements[columnIndex + 1]] }; });
    updaterObjectState.recordColumns = recordColumns;
    columns.forEach(function (column, columnIndex) {
        const headerElement = rowTable.headerElements[columnIndex + 1];
        const columnEdit = columnEdits[columnIndex];
        headerElement.appendChild(buildColumnOrgMarkElement(updaterObjectState, column));
        if (columnEdit.lockReason.trim()) {
            const lockElement = createElement('span', 'updaterColumnLock muted', RECIPE_COCKPIT_UPDATER_LOCKED_GLYPH);
            lockElement.setAttribute('title', 'Cannot be changed: ' + columnEdit.lockReason);
            lockElement.setAttribute('role', 'img');
            lockElement.setAttribute('aria-label', column + ' cannot be changed: ' + columnEdit.lockReason);
            headerElement.appendChild(lockElement);
            return;
        }
        if (columnEdit.lockReason) { return; }
        if (columnEdit.note) {
            const noteElement = createElement('span', 'updaterColumnNote muted', RECIPE_COCKPIT_UPDATER_UNCONFIRMED_COLUMN_LABEL);
            noteElement.setAttribute('title', column + ': ' + columnEdit.note);
            headerElement.appendChild(noteElement);
        }
        if (columnEdit.canGenerate) {
            headerElement.appendChild(editButton('generateColumn:' + columnIndex, createFakerSampleButton('updaterColumnGenerate'), 'Generate ' + column + ' for every marked ' + objectApiName + ' row',
                editSummary.markedRecordCount === 0, function () { requestUpdaterEdit(treeState, updaterObjectState, 'generateColumn', { columnIndex: columnIndex }); }));
        }
        headerElement.appendChild(editButton('resetColumn:' + columnIndex, resetButton('updaterColumnReset'), 'Put back the loaded ' + column + ' of every ' + objectApiName + ' row',
            editSummary.changedFieldApiNames.indexOf(column) === -1 && !editSummary.hasUnmarkedChanges, function () { requestUpdaterEdit(treeState, updaterObjectState, 'resetColumn', { columnIndex: columnIndex }); }));
    });

    rows.forEach(function (row, rowIndex) {

        const isMarked = markedRowIndexes.has(rowIndex);
        const rowName = Array.isArray(row) && row[idColumnIndex] ? String(row[idColumnIndex]) : 'row ' + (rowIndex + 1);
        const rowElement = createElement('tr', isMarked ? 'treeQueryRow updaterMarkedRow' : 'treeQueryRow');
        const markCellElement = createElement('td', 'updaterMarkCell ' + pinnedMarkClassName);
        const markElement = editButton('markRow:' + rowIndex, createPencilButton('updaterRowMark'), (isMarked ? 'Marked to update — click to leave ' : 'Mark to update ') + objectApiName + ' ' + rowName, false,
            function () { requestUpdaterEdit(treeState, updaterObjectState, isMarked ? 'unmarkRow' : 'markRow', { rowIndex: rowIndex }); });
        markElement.setAttribute('aria-pressed', isMarked ? 'true' : 'false');
        markCellElement.appendChild(markElement);
        rowElement.appendChild(markCellElement);

        columns.forEach(function (column, columnIndex) {

            const cellText = Array.isArray(row) && row[columnIndex] !== undefined ? String(row[columnIndex]) : '';
            const columnEdit = columnEdits[columnIndex];
            const isChanged = changedCellKeys.has(rowIndex + ':' + columnIndex);
            const isCut = cutCellKeys.has(rowIndex + ':' + columnIndex);
            const cellElement = createElement('td', isIdPinned && columnIndex === 0 ? pinnedIdClassName : isChanged ? 'updaterChangedCell' : '');
            const linkedRowIndexes = linkedRowIndexesByColumnIndex.get(columnIndex);

            if (linkedRowIndexes && linkedRowIndexes.has(rowIndex) && cellText !== '') {
                cellElement.appendChild(buildRecordLinkElement(cellText, { recordLinkSequence: recordLinkSequence, rowIndex: rowIndex, objectApiName: objectApiName, pageIndex: pageIndex, columnIndex: columnIndex === idColumnIndex ? undefined : columnIndex }));
            } else {
                cellElement.appendChild(createElement('span', 'updaterCellValue', cellText));
            }

            if (!columnEdit.lockReason) {
                if (isMarked) {
                    const pickerField = fakerPickerFields[columnIndex];
                    const fakerService = treeState.tree.fakerService;
                    const cellLabel = column + ' of ' + objectApiName + ' ' + rowName;
                    // THE PICK AS PICKED IS THE ENTRY'S ID; AN EXPRESSION CHANGED BY HAND IS TYPED TEXT, WHICH A CELL REFUSES
                    const saveCell = function (typedValue: string, pickedEntryId: string | null): void {
                        if (pickedEntryId !== null) {
                            requestUpdaterEdit(treeState, updaterObjectState, 'catalogCell', { rowIndex: rowIndex, columnIndex: columnIndex, catalogEntryId: pickedEntryId });
                        } else {
                            requestUpdaterEdit(treeState, updaterObjectState, 'typeCell', { rowIndex: rowIndex, columnIndex: columnIndex, value: typedValue });
                        }
                    };
                    const buildCellFakerList = function (pickedEntry: ICellFakerList['pickedEntry']): ICellFakerList | null {
                        return pickerField && fakerService ? { tree: { ...treeState.tree, fakerService: fakerService }, pickerField: pickerField, pickedEntry: pickedEntry } : null;
                    };
                    const typeElement = editButton('typeCell:' + rowIndex + ':' + columnIndex, createPencilButton('updaterCellType'), 'Type a value for ' + cellLabel, false,
                        function () {
                            openCellEditor(cellElement, typeElement, isCut ? '' : cellText, isCut ? RECIPE_COCKPIT_UPDATER_CUT_CELL_PLACEHOLDER : '', cellLabel, saveCell, buildCellFakerList(null));
                        });
                    cellElement.appendChild(typeElement);
                    if (pickerField) {
                        // A PICK'S EDITOR GIVES THE KEYBOARD BACK TO "Faker?", WHERE THE READER STARTED
                        const fakerElement: HTMLButtonElement = buildCellFakerPickerElement(treeState.tree, cellElement, pickerField, rowName, function (expression, entryId) {
                            openCellEditor(cellElement, fakerElement, expression, '', cellLabel, saveCell, buildCellFakerList({ expression: expression, entryId: entryId }), true);
                        });
                        editButtonElements.push({ element: fakerElement, isDisabledByEdits: false, editKey: 'fakerCell:' + rowIndex + ':' + columnIndex });
                        cellElement.appendChild(fakerElement);
                    }
                }
                if (isMarked && columnEdit.canGenerate) {
                    cellElement.appendChild(editButton('generateCell:' + rowIndex + ':' + columnIndex, createFakerSampleButton('updaterCellGenerate'), 'Generate a value for ' + column + ' of ' + objectApiName + ' ' + rowName, false,
                        function () { requestUpdaterEdit(treeState, updaterObjectState, 'generateCell', { rowIndex: rowIndex, columnIndex: columnIndex }); }));
                }
                if (isChanged) {
                    cellElement.appendChild(editButton('resetCell:' + rowIndex + ':' + columnIndex, resetButton('updaterCellReset'), 'Put back the loaded ' + column + ' of ' + objectApiName + ' ' + rowName, false,
                        function () { requestUpdaterEdit(treeState, updaterObjectState, 'resetCell', { rowIndex: rowIndex, columnIndex: columnIndex }); }));
                }
            }

            rowElement.appendChild(cellElement);
            recordColumns[columnIndex].elements.push(cellElement);

        });

        rowTable.bodyElement.appendChild(rowElement);

    });

    sectionElement.appendChild(rowTable.wrapElement);
    drawColumnOrgMarks(updaterObjectState);
    drawNarrowedColumns(updaterObjectState);
    drawUpdaterEditControls(updaterObjectState);

    return sectionElement;

}
