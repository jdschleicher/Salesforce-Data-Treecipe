import { createButton } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RecipeFakerCatalog } from '../../../RecipeFakerCatalog/RecipeFakerCatalog';
import { RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_CELL_TITLE, RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_FIELD_TITLE } from '../../RecipeCockpitAdapterConstants';
import { RECIPE_COCKPIT_FAKER_PICKER_LABEL } from '../../RecipeCockpitTreecipeFieldEditorConstants';
import { toggleFakerPicker } from '../treecipe/fakerPicker/FakerPicker';
import { openUpdaterFieldEditorWithValue } from './AdapterFieldEditor';
import type { IAdapterTreeKey, IUpdaterFieldObjectState, IUpdaterFieldRowState, IUpdaterFieldTreeState } from './AdapterTypes';

/*
    The Treecipe Adapter's "Faker?" (#734): the Treecipe tab's list (FakerPicker), in two places.

    - Generate new records: right after a field row's pencil. A pick opens the pencil's editor with
      the expression in its box; Save keeps it in the panel for Generate records, as a typed
      expression is kept.
    - Edit existing records: right after the pencil in a marked row's cell. A pick opens the cell's box with
      the expression; Save posts the entry's id (catalogCell), and the host makes the cell's value.

    Offered only where the recipe's backend is known and its <type> has catalog entries. Examples
    are the Adapter host's to answer: the field must be one the load on screen holds.
*/

export interface IAdapterFakerPickerField {
    objectApiName: string;
    fieldApiName: string;
    fieldType: string;
    fieldLabel?: string;
}

export function canOfferAdapterFakerPicker(tree: IAdapterTreeKey, field: IAdapterFakerPickerField): boolean {
    return !!tree.fakerService && !!field.fieldType
        && RecipeFakerCatalog.listEntriesForField({ fieldType: field.fieldType, fieldApiName: field.fieldApiName }).length > 0;
}

function buildAdapterFakerPickerButton(className: string, field: IAdapterFakerPickerField, title: string): HTMLButtonElement {
    const buttonElement = createButton('secondary', className, RECIPE_COCKPIT_FAKER_PICKER_LABEL, 'compact');
    buttonElement.setAttribute('aria-expanded', 'false');
    buttonElement.setAttribute('title', title);
    buttonElement.setAttribute('aria-label', RECIPE_COCKPIT_FAKER_PICKER_LABEL + ' ' + field.objectApiName + '.' + field.fieldApiName + ': ' + title);
    return buttonElement;
}

export function buildUpdaterFieldFakerPickerElement(treeState: IUpdaterFieldTreeState, updaterObjectState: IUpdaterFieldObjectState, fieldState: IUpdaterFieldRowState): HTMLButtonElement {

    const field = fieldState.field;
    const pickerField: IAdapterFakerPickerField = { objectApiName: updaterObjectState.object.objectApiName, fieldApiName: field.fieldApiName, fieldType: String(field.fieldType || ''), fieldLabel: field.fieldLabel };
    const buttonElement = buildAdapterFakerPickerButton('updaterFieldFakerPicker', pickerField, RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_FIELD_TITLE);

    buttonElement.addEventListener('click', function () {
        const fakerService = treeState.tree.fakerService;
        if (buttonElement.disabled || !fieldState.rowElement || !fakerService) { return; }
        toggleFakerPicker(fieldState.rowElement, fieldState.editorElement, {
            field: { treeKey: treeState.tree.treeKey, ...pickerField },
            backend: fakerService,
            openerElement: buttonElement,
            exampleSurface: 'adapter',
            onPick: function (expression) { openUpdaterFieldEditorWithValue(treeState, updaterObjectState, fieldState, expression); }
        });
    });
    fieldState.fakerPickerButtonElement = buttonElement;

    return buttonElement;

}

// THE LIST OPENS IN THE CELL; A PICK HANDS BACK THE EXPRESSION AND THE ENTRY IT CAME FROM, FOR THE CELL'S EDITOR TO SAVE BY ID
export function buildCellFakerPickerElement(tree: IAdapterTreeKey, cellElement: HTMLElement, field: IAdapterFakerPickerField, rowName: string,
                                            onPick: (expression: string, entryId: string) => void): HTMLButtonElement {

    const buttonElement = buildAdapterFakerPickerButton('updaterCellFakerPicker', field, RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_CELL_TITLE);
    buttonElement.setAttribute('aria-label', RECIPE_COCKPIT_FAKER_PICKER_LABEL + ' ' + field.fieldApiName + ' of ' + field.objectApiName + ' ' + rowName + ': ' + RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_CELL_TITLE);

    buttonElement.addEventListener('click', function () {
        const fakerService = tree.fakerService;
        if (buttonElement.disabled || !fakerService) { return; }
        toggleFakerPicker(cellElement, null, {
            field: { treeKey: tree.treeKey, ...field },
            backend: fakerService,
            openerElement: buttonElement,
            exampleSurface: 'adapter',
            onPick: onPick
        });
    });

    return buttonElement;

}
