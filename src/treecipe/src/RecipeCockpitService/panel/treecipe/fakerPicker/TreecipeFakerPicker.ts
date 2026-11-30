import { createButton } from '../../../../CockpitKit/panel/CockpitPanelElements';
import { RecipeFakerCatalog } from '../../../../RecipeFakerCatalog/RecipeFakerCatalog';
import { RECIPE_COCKPIT_FAKER_PICKER_LABEL } from '../../../RecipeCockpitTreecipeFieldEditorConstants';
import { openFieldEditorWithValue } from '../fieldEditor/FieldEditor';
import type { ITreeFieldState, ITreeObjectState } from '../fieldEditor/FieldEditorTypes';
import { isLookupField } from '../fieldRows/FieldRowFixedValue';
import { toggleFakerPicker } from './FakerPicker';

/*
    The Treecipe tab's "Faker?" (#734): right after a field row's ✎, on a row whose type has catalog
    entries, of a card whose recipe's backend is known. A lookup takes a record Id, so it has none.
    It is locked whenever ✎ is, with ✎'s reason (drawFieldRowFixedValue calls drawFakerPickerLock).
    A pick opens ✎ with the expression in its box; Save writes it as a typed expression is (#356).
*/

export function canOfferFakerPicker(treeObjectState: ITreeObjectState, fieldState: ITreeFieldState): boolean {

    const field = fieldState.field;

    return !!treeObjectState.canSelectFields && !!field.lineNumber && !!treeObjectState.tree.fakerService
        && !isLookupField(treeObjectState.tree, treeObjectState.object.objectApiName, field)
        && RecipeFakerCatalog.listEntriesForField({ fieldType: field.fieldType, fieldApiName: field.fieldApiName }).length > 0;

}

export function buildFieldFakerPickerElement(treeObjectState: ITreeObjectState, fieldState: ITreeFieldState): HTMLButtonElement {

    const buttonElement = createButton('secondary', 'treeFieldFakerPicker', RECIPE_COCKPIT_FAKER_PICKER_LABEL, 'compact');
    buttonElement.setAttribute('aria-expanded', 'false');

    buttonElement.addEventListener('click', function () {
        const fakerService = treeObjectState.tree.fakerService;
        if (buttonElement.disabled || !fieldState.rowElement || !fakerService) { return; }
        const object = treeObjectState.object;
        const field = fieldState.field;
        toggleFakerPicker(fieldState.rowElement, fieldState.picklistSectionElement, {
            field: { treeKey: treeObjectState.tree.treeKey, objectApiName: object.objectApiName, nickname: object.nickname, fieldApiName: field.fieldApiName, fieldType: field.fieldType, fieldLabel: field.fieldLabel },
            backend: fakerService,
            openerElement: buttonElement,
            onPick: function (expression) { openFieldEditorWithValue(treeObjectState, fieldState, expression); }
        });
    });
    fieldState.fakerPickerButtonElement = buttonElement;

    return buttonElement;

}
