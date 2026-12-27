import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_BUSY_REASON,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_LABEL,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_LOAD_REASON,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_PARENT_RECORDS_REASON_PREFIX,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_PARENT_RECORDS_REASON_SUFFIX,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_RECIPE_FILE_REASON,
    RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_TITLE
} from '../../RecipeCockpitAdapterConstants';
import { runLocks } from '../RecipeCockpitRunLocks';
import { treeStates } from '../shell/PanelRender';
import { canCustomizeTree, openCustomTreecipeDialog } from '../treecipe/customTreecipe/CustomTreecipeDialog';
import type { IAdapterTreeState } from './AdapterTypes';

/*
    "Create Treecipe from loaded records" on the Treecipe Adapter tab (#803): a button under the
    load that opens the Customize modal (#677) with the host's start, made from the records the
    last load holds. The panel posts the card only; which objects and fields start removed, and the
    counts the save writes, are the host's, from the records it holds.
*/

export function buildAdapterCreateTreecipeElement(treeState: IAdapterTreeState): HTMLElement {

    const rowElement = createElement('div', 'adapterCreateTreecipeRow');
    const buttonElement = createButton('secondary', 'adapterCreateTreecipe', RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_LABEL);
    const reasonElement = createElement('span', 'adapterCreateTreecipeReason muted');
    const reasonElementId = 'adapterCreateTreecipeReason-' + treeState.tree.treeKey;
    reasonElement.setAttribute('id', reasonElementId);
    buttonElement.setAttribute('aria-describedby', reasonElementId);
    buttonElement.addEventListener('click', function () {
        const cardTreeState = findCardTreeState(treeState);
        if (buttonElement.disabled || !cardTreeState) { return; }
        openCustomTreecipeDialog(cardTreeState, buttonElement, 'loadedRecords');
    });

    treeState.adapterCreateTreecipeElement = buttonElement;
    treeState.adapterCreateTreecipeReasonElement = reasonElement;
    rowElement.appendChild(buttonElement);
    rowElement.appendChild(reasonElement);
    drawAdapterCreateTreecipeButton(treeState);
    return rowElement;

}

// THE CARD THE MODAL IS BUILT FROM: THE SAME TREE, AS THE TREECIPE TAB DRAWS IT
function findCardTreeState(treeState: IAdapterTreeState) {
    return treeStates.find(function (candidateTreeState) { return candidateTreeState.tree.treeKey === treeState.tree.treeKey; });
}

// WHY THE BUTTON IS OFF, OR '' WHEN A LOAD WITH PARENT RECORDS IS HELD FOR THIS CARD AND NOTHING RUNS
export function findAdapterCreateTreecipeReason(treeState: IAdapterTreeState): string {

    const cardTreeState = findCardTreeState(treeState);
    if (!cardTreeState || !canCustomizeTree(cardTreeState.tree)) { return RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_RECIPE_FILE_REASON; }
    if (runLocks.updaterLoadRunningTreeKey !== null) { return RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_BUSY_REASON; }

    const recordsMessage = treeState.updaterRecordsMessage;
    if (!recordsMessage) { return RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_LOAD_REASON; }

    const parentObjectApiName = treeState.updaterParentObjectApiName;
    const parentObject = (Array.isArray(recordsMessage.objects) ? recordsMessage.objects : [])
        .find(function (loadedObject) { return !!loadedObject && loadedObject.objectApiName === parentObjectApiName; });
    return parentObject && Number(parentObject.recordCount) > 0
        ? ''
        : RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_PARENT_RECORDS_REASON_PREFIX + parentObjectApiName + RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_NO_PARENT_RECORDS_REASON_SUFFIX;

}

export function drawAdapterCreateTreecipeButton(treeState: IAdapterTreeState): void {

    const buttonElement = treeState.adapterCreateTreecipeElement;
    const reasonElement = treeState.adapterCreateTreecipeReasonElement;
    if (!buttonElement || !reasonElement) { return; }

    const reason = findAdapterCreateTreecipeReason(treeState);
    buttonElement.disabled = reason !== '';
    buttonElement.setAttribute('title', reason || RECIPE_COCKPIT_ADAPTER_CREATE_TREECIPE_TITLE);
    reasonElement.textContent = reason;

}
