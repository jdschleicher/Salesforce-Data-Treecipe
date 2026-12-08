import { createButton, createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH,
    RECIPE_COCKPIT_FIXED_VALUE_NUMBER_FIELD_TYPES,
    RECIPE_COCKPIT_GEOLOCATION_COMPONENT_RANGES,
    RECIPE_COCKPIT_LOOKUP_ID_EDIT_HINT,
    RECIPE_COCKPIT_LOOKUP_ID_PLACEHOLDER,
    RECIPE_COCKPIT_VALUE_SOURCE_FAKER_EMPTY_HINT
} from '../../../RecipeCockpitTreecipeFieldEditorConstants';
import type { FieldEditorPanelMessage, IFieldEditResultMessage, ISetFieldFixedValueMessage, ITreeFieldState, ITreeObjectState, ITreeState, ITreecipeField, ITreecipeObject, ITreecipeTree } from './FieldEditorTypes';
import { renderPicklistChoiceResult } from './PicklistTiles';
import { drawFieldRowFixedValue, findEditorStartValue, findFixedValue, isExpressionValue, isLookupField } from '../fieldRows/FieldRowFixedValue';
import { occurrenceNicknameOf } from '../fieldRows/SelectionCascade';
import { findTreeState, renderedSequence } from '../../shell/PanelRender';
import { vscodeApi as cockpitVscodeApi } from '../../RecipeCockpitPanelConnection';
import { canOfferFakerPicker } from '../fakerPicker/TreecipeFakerPicker';
import { buildFieldValueSourceChoice } from './FieldValueSourceChoice';
import type { IFieldValueSourceChoice } from './FieldValueSourceChoice';

// THIS MODULE POSTS ONLY ITS OWN COMMANDS: THE TYPE HOLDS EVERY MESSAGE TO THEM
const vscodeApi: { postMessage(message: FieldEditorPanelMessage): void } = cockpitVscodeApi;

/*
    The Treecipe tab's inline field editor (#337, #356, #653); the field row that opens it is
    fieldRows/FieldRow.ts (#655).
*/

/*
    A field's inline editor (#337, one box since #356) under the row, with Save, Clear and
    Cancel. Enter saves and Escape cancels. Save posts the NAMES the edit button always posted
    plus what was typed; the host checks it against the field again and answers with
    fieldEditResult -- a refusal is written under the box with textContent and the editor stays
    open, a save closes it once the card has been redrawn. Clicking the button again closes it.
*/
export function toggleFieldEditor(treeObjectState: ITreeObjectState, fieldState: ITreeFieldState, edit: string): void {

    const isSameEditOpen = fieldState.editorEdit === edit;
    closeFieldEditor(fieldState);
    if (!isSameEditOpen) { openFieldEditor(treeObjectState, fieldState, edit); }
    drawFieldRowFixedValue(treeObjectState, fieldState);

}

export function closeFieldEditor(fieldState: ITreeFieldState): void {

    if (!fieldState.editorElement || !fieldState.editorEdit) { return; }

    const openerElement = fieldState.fixedValueButtonElement;
    if (fieldState.editorValueSourceChoice) { fieldState.editorValueSourceChoice.close(); }
    fieldState.editorValueSourceChoice = null;
    fieldState.editorElement.textContent = '';
    fieldState.editorElement.classList.add('hidden');
    fieldState.editorEdit = '';
    fieldState.editorRefusalElement = null;
    if (openerElement) {
        openerElement.setAttribute('aria-expanded', 'false');
        if (!openerElement.disabled && typeof openerElement.focus === 'function') { openerElement.focus(); }
    }

}

// THE ADAPTER'S EDITOR (#641) SAYS THE SAME, SO IT IMPORTS THIS
export function describeFixedValueForm(field: { fieldApiName: string; fieldType?: string; isPicklist?: boolean }): string {

    if (field.fieldType === 'Checkbox') { return 'Type true or false.'; }
    if (field.fieldType === 'Date') { return 'Type a date as YYYY-MM-DD, such as 2026-01-31.'; }
    if (field.fieldType === 'DateTime') { return 'Type a date and time as ISO 8601 with a zone, such as 2026-01-31T09:30:00Z.'; }
    if (RECIPE_COCKPIT_FIXED_VALUE_NUMBER_FIELD_TYPES.indexOf(String(field.fieldType)) !== -1) { return 'Type a plain number, such as 42, -7 or 3.25.'; }
    const geolocationComponent = field.fieldType === 'Text'
        ? Object.keys(RECIPE_COCKPIT_GEOLOCATION_COMPONENT_RANGES).find(function (componentKey) { return field.fieldApiName.endsWith(RECIPE_COCKPIT_GEOLOCATION_COMPONENT_RANGES[componentKey].suffix); })
        : undefined;
    if (geolocationComponent !== undefined) {
        const limit = RECIPE_COCKPIT_GEOLOCATION_COMPONENT_RANGES[geolocationComponent].limit;
        return 'Type a ' + geolocationComponent.toLowerCase() + ' from -' + limit + ' to ' + limit + '.';
    }
    if (field.fieldType === 'MultiselectPicklist') { return 'Type values this picklist declares, separated by ;.'; }
    if (field.isPicklist) { return 'Type a value this picklist declares.'; }
    return 'Type the text every record gets.';

}

export function buildFieldEditorInput(maxLength: number, value: string, ariaLabel: string, placeholder: string): HTMLInputElement {

    const inputElement = createElement('input', 'fieldEditorInput');
    inputElement.setAttribute('type', 'text');
    inputElement.setAttribute('maxlength', String(maxLength));
    inputElement.setAttribute('aria-label', ariaLabel);
    if (placeholder) { inputElement.setAttribute('placeholder', placeholder); }
    inputElement.value = value;

    return inputElement;

}

// "Faker?" (#734): ✎ OPENED, OR OPENED AGAIN, WITH THE EXPRESSION PICKED IN ITS BOX; NOTHING IS POSTED UNTIL Save
export function openFieldEditorWithValue(treeObjectState: ITreeObjectState, fieldState: ITreeFieldState, value: string): void {

    closeFieldEditor(fieldState);
    openFieldEditor(treeObjectState, fieldState, 'fixedValue', value);
    drawFieldRowFixedValue(treeObjectState, fieldState);

}

function openFieldEditor(treeObjectState: ITreeObjectState, fieldState: ITreeFieldState, edit: string, startValue?: string): void {

    if (!fieldState.rowElement) { return; }

    const field = fieldState.field;
    const tree = treeObjectState.tree;
    const object = treeObjectState.object;
    const fieldLabel = object.objectApiName + '.' + field.fieldApiName;

    if (!fieldState.editorElement) {
        fieldState.editorElement = createElement('div', 'fieldEditor hidden');
        fieldState.editorElement.setAttribute('role', 'group');
        // THE EDITOR EDITS THE FAKER VALUE, SO IT OPENS UNDER IT, ABOVE A PICKLIST'S EDIT VALUES (#398)
        fieldState.rowElement.insertBefore(fieldState.editorElement, fieldState.picklistSectionElement);
    }

    const editorElement = fieldState.editorElement;
    const inputsElement = createElement('div', 'fieldEditorInputs');

    // A LOOKUP (#627) TAKES ONE RECORD'S Id, SO IT STARTS FROM THE Id IT HOLDS, NEVER FROM ITS TODO OR NICKNAME
    const isLookup = isLookupField(tree, object.objectApiName, field);
    editorElement.setAttribute('aria-label', 'Edit ' + fieldLabel);
    const valueElement = isLookup
        ? buildFieldEditorInput(RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH, findFixedValue(tree, object.objectApiName, field.fieldApiName, occurrenceNicknameOf(object)) || '', 'Record Id for ' + fieldLabel, RECIPE_COCKPIT_LOOKUP_ID_PLACEHOLDER)
        : buildFieldEditorInput(RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH, startValue !== undefined ? startValue : findEditorStartValue(tree, object, field), 'Value or faker expression for ' + fieldLabel, '');
    inputsElement.appendChild(valueElement);
    const collectTypedValue = function (isClearing: boolean): string {
        const typedValue = String(valueElement.value);
        return isClearing ? '' : isLookup || isExpressionValue(typedValue.trim()) ? typedValue.trim() : typedValue;
    };

    let valueSourceChoice: IFieldValueSourceChoice | null = null;
    // THE HINT SAYS WHICH OF THE TWO SAVE WRITES, AS THE READER TYPES
    const describeEdit = function (): string {
        if (isLookup) { return RECIPE_COCKPIT_LOOKUP_ID_EDIT_HINT; }
        if (valueSourceChoice && valueSourceChoice.readSource() === 'faker' && String(valueElement.value).trim() === '') { return RECIPE_COCKPIT_VALUE_SOURCE_FAKER_EMPTY_HINT; }
        return ( isExpressionValue(String(valueElement.value).trim())
            ? 'Saved as a faker expression: one ${{ ... }} on one line. Change its arguments, or call another faker method.'
            : 'Saved as a fixed value. ' + describeFixedValueForm(field) + ' Start with ${{ to save a faker expression instead.' )
            + ' Save writes it into the recipe file; Clear puts back the lines the field had.';
    };
    const hintElement = createElement('div', 'fieldEditorHint muted', describeEdit());
    valueElement.addEventListener('input', function () { hintElement.textContent = describeEdit(); });
    // A LOOKUP TAKES A RECORD'S Id, NEITHER A FAKER FUNCTION NOR AN EXPRESSION, SO IT HAS NO CHOICE TO MAKE
    const fakerService = tree.fakerService;
    valueSourceChoice = isLookup ? null : buildFieldValueSourceChoice({
        fieldDisplayName: fieldLabel,
        fieldType: String(field.fieldType || ''),
        fakerList: fakerService && canOfferFakerPicker(treeObjectState, fieldState)
            ? { pickerField: { treeKey: tree.treeKey, objectApiName: object.objectApiName, nickname: object.nickname, fieldApiName: field.fieldApiName, fieldType: field.fieldType, fieldLabel: field.fieldLabel }, backend: fakerService }
            : null,
        valueElement: valueElement,
        isStartTextHeld: startValue !== undefined || findFixedValue(tree, object.objectApiName, field.fieldApiName, occurrenceNicknameOf(object)) !== null,
        onSourceChange: function () { hintElement.textContent = describeEdit(); }
    });
    hintElement.textContent = describeEdit();
    const refusalElement = createElement('div', 'fieldEditorRefusal hidden');
    refusalElement.setAttribute('role', 'alert');

    const post = function (isClearing: boolean): void {
        const message: ISetFieldFixedValueMessage = {
            command: 'setFieldFixedValue',
            treeKey: tree.treeKey,
            objectApiName: object.objectApiName,
            fieldApiName: field.fieldApiName,
            value: collectTypedValue(isClearing)
        };
        if (object.nickname) { message.nickname = object.nickname; }
        refusalElement.textContent = '';
        refusalElement.classList.add('hidden');
        vscodeApi.postMessage(message);
    };

    const actionsElement = createElement('div', 'fieldEditorActions');
    const saveElement = createButton('primary', 'fieldEditorSave', 'Save', 'compact');
    const clearElement = createButton('secondary', 'fieldEditorClear', 'Clear', 'compact');
    const cancelElement = createButton('secondary', 'fieldEditorCancel', 'Cancel', 'compact');
    saveElement.addEventListener('click', function (event) { event.stopPropagation(); post(false); });
    clearElement.addEventListener('click', function (event) { event.stopPropagation(); post(true); });
    cancelElement.addEventListener('click', function (event) { event.stopPropagation(); toggleFieldEditor(treeObjectState, fieldState, edit); });
    actionsElement.appendChild(saveElement);
    actionsElement.appendChild(clearElement);
    actionsElement.appendChild(cancelElement);

    valueElement.addEventListener('keydown', function (event) {
        // AN IME COMPOSING CJK TEXT CONFIRMS A CANDIDATE WITH ENTER, WHICH IS NOT A SAVE
        if (event.isComposing) { return; }
        if (event.key === 'Enter') { event.stopPropagation(); post(false); }
        if (event.key === 'Escape') { event.stopPropagation(); toggleFieldEditor(treeObjectState, fieldState, edit); }
    });

    editorElement.textContent = '';
    if (valueSourceChoice) { editorElement.appendChild(valueSourceChoice.element); }
    editorElement.appendChild(inputsElement);
    editorElement.appendChild(hintElement);
    editorElement.appendChild(refusalElement);
    editorElement.appendChild(actionsElement);
    editorElement.classList.remove('hidden');
    fieldState.editorEdit = edit;
    fieldState.editorRefusalElement = refusalElement;
    fieldState.editorValueSourceChoice = valueSourceChoice;

    if (valueSourceChoice) { valueSourceChoice.start(); } else if (typeof valueElement.focus === 'function') { valueElement.focus(); }

}

/*
    The Branches tab's field rows (#808) open this same editor on a field state of their own, for
    the card's object: an answer to their Save is found here as the card's own rows' is. Replaced
    on every draw of that tab, so a row no longer drawn is never answered.
*/
const fieldEditorsOutsideCardByTreeKey = new Map<string, Array<{ treeObjectState: ITreeObjectState; fieldState: ITreeFieldState }>>();

export function setFieldEditorsOutsideCard(treeKey: string, fieldEditors: Array<{ treeObjectState: ITreeObjectState; fieldState: ITreeFieldState }>): void {
    fieldEditorsOutsideCardByTreeKey.set(treeKey, fieldEditors);
}

// HOW AN INLINE EDIT ENDED (#337), FOR THE MODEL ON SCREEN: A REFUSAL UNDER THE BOXES, OR THE EDITOR CLOSED
export function renderFieldEditResult(fieldEditResultMessage: IFieldEditResultMessage): void {

    if (renderedSequence === null || fieldEditResultMessage.renderSequence !== renderedSequence) { return; }
    if (fieldEditResultMessage.edit === 'picklistValues') { renderPicklistChoiceResult(fieldEditResultMessage); return; }

    const treeState = findTreeState(fieldEditResultMessage.treeKey);
    if (!treeState) { return; }

    const fieldEditors: Array<{ treeObjectState: ITreeObjectState; fieldState: ITreeFieldState }> = treeState.objectStates.flatMap(function (treeObjectState: ITreeObjectState) {
        return treeObjectState.fieldStates.map(function (fieldState) { return { treeObjectState: treeObjectState, fieldState: fieldState }; });
    }).concat(fieldEditorsOutsideCardByTreeKey.get(treeState.tree.treeKey) || []);

    fieldEditors.forEach(function ({ treeObjectState, fieldState }) {
        if (treeObjectState.object.objectApiName !== fieldEditResultMessage.objectApiName) { return; }
        if (fieldState.field.fieldApiName !== fieldEditResultMessage.fieldApiName || fieldState.editorEdit !== fieldEditResultMessage.edit) { return; }
        if (typeof fieldEditResultMessage.refusal === 'string' && fieldState.editorRefusalElement) {
            fieldState.editorRefusalElement.textContent = fieldEditResultMessage.refusal;
            fieldState.editorRefusalElement.classList.remove('hidden');
            return;
        }
        toggleFieldEditor(treeObjectState, fieldState, fieldState.editorEdit);
    });

}

export function buildTreeFieldState(field: ITreecipeField): ITreeFieldState {

    return {
        field: field,
        typeSearchText: String(field.fieldTypeWithSize || field.fieldType || '').toLowerCase(),
        isMatch: true,
        rowElement: null,
        isPicklistExpanded: false,
        includeElement: null,
        noteElement: null,
        isIncluded: true,
        fixedValueButtonElement: null,
        fixedValueBadgeElement: null,
        fixedValueElement: null,
        expressionElement: null,
        fakerValueTestElement: null,
        fakerValueExampleElement: null,
        fakerPickerButtonElement: null,
        picklistSectionElement: null,
        validationRuleElement: null,
        isValidationRuleApplied: true,
        recordTypeDeveloperNames: null,
        todos: Array.isArray(field.todos) ? field.todos : [],
        editorElement: null,
        editorEdit: '',
        editorRefusalElement: null,
        editorValueSourceChoice: null,
        setPicklistExpanded: null,
        picklistRefusalElement: null,
        endPicklistSave: null
    };

}
