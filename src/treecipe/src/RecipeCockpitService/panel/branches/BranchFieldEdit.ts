import { findTreeState } from '../shell/PanelRender';
import { buildTreeFieldState, setFieldEditorsOutsideCard } from '../treecipe/fieldEditor/FieldEditor';
import type { ITreeFieldState, ITreeObjectState } from '../treecipe/fieldEditor/FieldEditorTypes';
import { buildFieldFakerPickerElement, canOfferFakerPicker } from '../treecipe/fakerPicker/TreecipeFakerPicker';
import { buildFieldFixedValueElement, drawFieldRowFixedValue } from '../treecipe/fieldRows/FieldRowFixedValue';

/*
    ✎ and "Faker?" on a Branches tab field row (#808): the Treecipe tab's own editor and list, on a
    field state of the row's own for the card's object, so Save posts the same setFieldFixedValue
    with the same names -- tree key, object, the card's nickname for it, field -- and the host
    checks it against the rendered model as it checks the Treecipe tab's. A branch names an object,
    not one of its occurrences, so the row edits the occurrence the card draws first, as the
    Adapter does (#467). Locked, and with no list, exactly where the Treecipe tab's row is.
*/

export interface IBranchFieldEdit {
    buildEditButtons(objectApiName: string, fieldApiName: string, rowElement: HTMLElement): HTMLButtonElement[];
}

// ONCE PER DRAW OF THE TAB: THE CARD'S FIRST OCCURRENCE OF EACH OBJECT AND ITS FIELDS, INDEXED ONCE, NOT SEARCHED PER FIELD ROW
export function buildBranchFieldEdit(treeKey: string): IBranchFieldEdit {

    const cardTreeState = findTreeState(treeKey);
    const objectStatesByApiName = new Map<string, ITreeObjectState>();
    const fieldStatesByObjectApiName = new Map<string, Map<string, ITreeFieldState>>();
    ( cardTreeState ? cardTreeState.objectStates : [] ).forEach(function (treeObjectState: ITreeObjectState) {
        const objectApiName = treeObjectState.object.objectApiName;
        if (objectStatesByApiName.has(objectApiName)) { return; }
        objectStatesByApiName.set(objectApiName, treeObjectState);
        fieldStatesByObjectApiName.set(objectApiName, new Map(treeObjectState.fieldStates.map(function (fieldState): [string, ITreeFieldState] { return [fieldState.field.fieldApiName, fieldState]; })));
    });
    const fieldEditors: Array<{ treeObjectState: ITreeObjectState; fieldState: ITreeFieldState }> = [];
    setFieldEditorsOutsideCard(treeKey, fieldEditors);

    return {
        buildEditButtons: function (objectApiName, fieldApiName, rowElement) {

            const treeObjectState = objectStatesByApiName.get(objectApiName);
            const cardFieldState = fieldStatesByObjectApiName.get(objectApiName)?.get(fieldApiName);
            // THE TREECIPE TAB'S RULE: ONLY A FIELD WITH A LINE IN THE RECIPE, ON A CARD WHOSE FIELDS CAN BE CHOSEN
            if (!treeObjectState || !cardFieldState || !treeObjectState.canSelectFields || !cardFieldState.field.lineNumber) { return []; }

            const fieldState = buildTreeFieldState(cardFieldState.field);
            fieldState.rowElement = rowElement;
            fieldEditors.push({ treeObjectState: treeObjectState, fieldState: fieldState });

            const editButtons = [buildFieldFixedValueElement(treeObjectState, fieldState)];
            if (canOfferFakerPicker(treeObjectState, fieldState)) { editButtons.push(buildFieldFakerPickerElement(treeObjectState, fieldState)); }
            drawFieldRowFixedValue(treeObjectState, fieldState);
            return editButtons;

        }
    };

}
