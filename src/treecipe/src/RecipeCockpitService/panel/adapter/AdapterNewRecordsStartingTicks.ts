import { createButton } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESET_TICKS_LABEL, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESET_TICKS_TITLE } from '../../RecipeCockpitAdapterConstants';
import { findFixedValue, isExpressionValue } from '../treecipe/fieldRows/FieldRowFixedValue';
import { findObjectFieldSelection, isTreeFieldUnticked, occurrenceNicknameOf } from '../treecipe/fieldRows/SelectionCascade';
import { drawUpdaterFieldChoice, drawUpdaterObjectCount } from './AdapterTab';
import { hasOwnKey } from '../RecipeCockpitOwnKey';
import type { IAdapterObject, IAdapterTree, IUpdaterFieldRowState, IUpdaterNewRecordsState } from './AdapterTypes';

/*
    Where a tree object's Generate new records ticks start (#820): the fields the Treecipe tab has
    ticked for the object, COPIED, so ticking here never changes the card's selection or the recipe.
    A field ticked there that the host has nothing to generate from (a TODO, a literal typed into the
    recipe) still starts unticked: the host would refuse the whole run for it until a value is typed.
    "Reset to Treecipe selection" copies them again, from the selection on screen at the click.
*/

export function isTickedOnTreecipeTab(tree: IAdapterTree, object: IAdapterObject, fieldState: IUpdaterFieldRowState): boolean {

    const field = fieldState.field;
    const objectFieldSelection = findObjectFieldSelection(tree, object.objectApiName, occurrenceNicknameOf(object));
    if (objectFieldSelection?.isEveryFieldExcluded || isTreeFieldUnticked(objectFieldSelection, field.fieldApiName)) { return false; }

    const hasExpression = String(field.recipeValue || '').split('\n').some(function (valueLine) { return isExpressionValue(valueLine.trim()); });
    return hasExpression || findFixedValue(tree, object.objectApiName, field.fieldApiName, undefined) !== null;

}

export function buildResetTicksButton(newRecordsState: IUpdaterNewRecordsState, readTreecipeTick: (fieldState: IUpdaterFieldRowState) => boolean, redrawFieldTable: () => void): HTMLButtonElement {

    const resetElement = createButton('secondary', 'updaterNewRecordsResetTicks', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESET_TICKS_LABEL, 'compact');
    resetElement.setAttribute('title', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESET_TICKS_TITLE);
    resetElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESET_TICKS_LABEL + ' (' + newRecordsState.objectApiName + ')');
    resetElement.addEventListener('click', function () {
        const chosenFieldKeys = newRecordsState.fieldTreeState.updaterChosenFieldKeys;
        newRecordsState.fieldStates.forEach(function (fieldState) {
            if (fieldState.lockReason) { return; }
            const isTicked = readTreecipeTick(fieldState);
            if (isTicked === hasOwnKey(chosenFieldKeys, fieldState.fieldKey)) { return; }
            if (isTicked) {
                chosenFieldKeys[fieldState.fieldKey] = true;
                newRecordsState.fieldObjectState.chosenFieldCount++;
            } else {
                delete chosenFieldKeys[fieldState.fieldKey];
                newRecordsState.fieldObjectState.chosenFieldCount--;
            }
            drawUpdaterFieldChoice(newRecordsState.fieldTreeState, newRecordsState.fieldObjectState, fieldState);
        });
        drawUpdaterObjectCount(newRecordsState.fieldObjectState);
        redrawFieldTable();
    });

    return resetElement;

}
