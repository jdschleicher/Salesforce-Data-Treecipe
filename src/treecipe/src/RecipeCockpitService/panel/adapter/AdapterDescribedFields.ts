import {
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON,
    RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE
} from '../../RecipeCockpitAdapterConstants';
import { hasOwnKey } from '../RecipeCockpitOwnKey';
import { drawUpdaterObjectCount } from './AdapterTab';
import type { IAdapterField, IUpdaterFieldRowState, IUpdaterNewRecordsState, IUpdaterPreviewObject } from './AdapterTypes';

/*
    A field read only from the recipe file (Opportunity.Name: a recipe line, no field file) on
    Generate new records (#837). The model has no type for it, so its row starts as free text;
    the load's describe of its object then gives it a type, a label and, when the org does not
    let a new record set it, a lock. An object the load did not describe leaves its rows editable
    with a note. All of it is the host's answer: this module only reads it and draws it.
*/
interface IDescribedRecipeField {
    fieldLabel: string;
    fieldType: string;
    fieldTypeWithSize: string;
    newRecordLockReason: string;
}

// THE HOST'S LIST, READ AS UNTRUSTED AND ONCE PER LOAD; null WHEN THE LOAD DID NOT DESCRIBE THE OBJECT
const describedFieldsByLoadedRecords = new WeakMap<object, Record<string, IDescribedRecipeField> | null>();

function readDescribedRecipeFields(loadedRecords: IUpdaterPreviewObject): Record<string, IDescribedRecipeField> | null {

    const heldDescribedFields = describedFieldsByLoadedRecords.get(loadedRecords);
    if (heldDescribedFields !== undefined) { return heldDescribedFields; }

    const candidateFields: unknown = loadedRecords.describedRecipeFields;
    let describedFields: Record<string, IDescribedRecipeField> | null = null;
    if (Array.isArray(candidateFields)) {
        const readFields: Record<string, IDescribedRecipeField> = Object.create(null);
        candidateFields.forEach(function (candidateField: unknown) {
            const fieldRecord = (candidateField && typeof candidateField === 'object' ? candidateField : {}) as Record<string, unknown>;
            if (typeof fieldRecord.fieldApiName !== 'string') { return; }
            readFields[fieldRecord.fieldApiName] = {
                fieldLabel: typeof fieldRecord.fieldLabel === 'string' ? fieldRecord.fieldLabel : '',
                fieldType: typeof fieldRecord.fieldType === 'string' ? fieldRecord.fieldType : '',
                fieldTypeWithSize: typeof fieldRecord.fieldTypeWithSize === 'string' ? fieldRecord.fieldTypeWithSize : '',
                newRecordLockReason: typeof fieldRecord.newRecordLockReason === 'string' ? fieldRecord.newRecordLockReason : ''
            };
        });
        describedFields = readFields;
    }
    describedFieldsByLoadedRecords.set(loadedRecords, describedFields);

    return describedFields;

}

// A ROW IS BUILT AGAIN FROM NOTHING: WHETHER IT HAS A PENCIL AND "Faker?" FOLLOWS ITS LOCK AND ITS TYPE
function forgetRowElements(fieldState: IUpdaterFieldRowState): void {
    const rowElement = fieldState.rowElement;
    if (rowElement && rowElement.parentNode) { rowElement.parentNode.removeChild(rowElement); }
    fieldState.rowElement = null;
    fieldState.chooseElement = null;
    fieldState.editButtonElement = null;
    fieldState.editBadgeElement = null;
    fieldState.editedValueElement = null;
    fieldState.expressionRowElement = null;
    fieldState.editorElement = null;
    fieldState.editorValueSourceChoice = null;
    fieldState.fakerValueTestElement = null;
    fieldState.fakerValueExampleElement = null;
    fieldState.isEditorOpen = false;
}

/*
    Run by every redraw, and does its work once per load: the rows of the fields read only from
    the recipe file take the type, lock and note of the load on screen, or go back to the model's
    when it is let go. A field the load names unread keeps that lock, which says more.
*/
export function applyDescribedRecipeFields(newRecordsState: IUpdaterNewRecordsState): void {

    const describedState = newRecordsState.describedFields;
    const loadedRecords = describedState.readLoadedRecords();
    if (describedState.drawnForLoadedRecords === loadedRecords) { return; }
    describedState.drawnForLoadedRecords = loadedRecords;

    const describedFields = loadedRecords ? readDescribedRecipeFields(loadedRecords) : null;
    const unreadFieldApiNames = newRecordsState.readUnreadFieldApiNames();
    const chosenFieldKeys = newRecordsState.fieldTreeState.updaterChosenFieldKeys;

    newRecordsState.fieldStates.forEach(function (fieldState, fieldIndex) {

        const recipeField: IAdapterField = describedState.recipeFields[fieldIndex];
        if (!recipeField.isOnlyInRecipeFile) { return; }

        const describedField = describedFields && hasOwnKey(describedFields, recipeField.fieldApiName) ? describedFields[recipeField.fieldApiName] : null;
        const isUnread = unreadFieldApiNames.indexOf(recipeField.fieldApiName) !== -1;
        const describedLockReason = describedField ? describedField.newRecordLockReason : '';
        // A LOOKUP IS WORDED ON THIS VIEW AS EVERY OTHER LOOKUP ROW OF IT IS
        const baseLockReason = describedLockReason === RECIPE_COCKPIT_UPDATER_LOOKUP_REASON
            ? RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON
            : describedLockReason || describedState.recipeLockReasons[fieldIndex];

        fieldState.field = describedField
            ? { ...recipeField, fieldLabel: describedField.fieldLabel, fieldType: describedField.fieldType, fieldTypeWithSize: describedField.fieldTypeWithSize }
            : recipeField;
        fieldState.orgNote = loadedRecords && !describedField && !isUnread ? RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE : '';
        newRecordsState.baseLockReasons[fieldIndex] = baseLockReason;
        fieldState.lockReason = isUnread ? RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON : baseLockReason;
        if (fieldState.lockReason && hasOwnKey(chosenFieldKeys, fieldState.fieldKey)) {
            delete chosenFieldKeys[fieldState.fieldKey];
            newRecordsState.fieldObjectState.chosenFieldCount--;
        }

        forgetRowElements(fieldState);
        describedState.rebuildFieldRow(fieldState);

    });

    // "N chosen" COUNTS THE TICKS A LOCK JUST TOOK AWAY
    drawUpdaterObjectCount(newRecordsState.fieldObjectState);

}
