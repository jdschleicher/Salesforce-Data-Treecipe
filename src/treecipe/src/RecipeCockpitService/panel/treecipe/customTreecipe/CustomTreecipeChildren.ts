import { createButton, createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_ASK_NOTE,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_KEEP_LABEL_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_LIST_LABEL_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_REMOVE_LABEL_PREFIX
} from '../../../RecipeCockpitCustomTreecipeConstants';
import type { IUnlinkCandidate } from '../../../RecipeCockpitUnlinkChildren';
import { vscodeApi } from '../../RecipeCockpitPanelConnection';
import { buildUnlinkChildrenChoice, readUnlinkCandidates } from '../unlinkChildren/UnlinkChildrenChoice';
import type { IUnlinkChildrenChoice } from '../unlinkChildren/UnlinkChildrenChoice';

/*
    What the Customize modal asks when a ✕ would leave an object's children with no kept parent
    (#840). The modal posts the object and its removals so far; the host plans the children, as it
    does for a chain link (#824), and this draws them in the modal's own question box with the
    list the chain link's pop-up uses. A child left unticked stays in the new recipe. Nothing is
    stored: the answer only changes the modal's removals, which the host reads again at every
    preview and at Save.
*/

export interface ICustomTreecipeChildrenAsk {
    objectApiName: string;
    // WHICH ASK THE HOST'S ANSWER IS FOR: A LATER ✕ MAKES AN EARLIER ANSWER STALE
    offerSequence: number;
    // null UNTIL THE HOST ANSWERS WITH CHILDREN TO CHOOSE FROM
    choice: IUnlinkChildrenChoice | null;
}

type AddControl = <ControlElement extends HTMLButtonElement | HTMLInputElement>(element: ControlElement, key: string) => ControlElement;

export function postChildrenAsk(removalMessage: Record<string, unknown>, childrenAsk: ICustomTreecipeChildrenAsk): void {
    removalMessage.command = 'planCustomTreecipeObjectRemoval';
    removalMessage.objectApiName = childrenAsk.objectApiName;
    removalMessage.offerSequence = childrenAsk.offerSequence;
    vscodeApi.postMessage(removalMessage);
}

// THE CHILDREN THE HOST OFFERS FOR THIS ASK, READ AS UNTRUSTED; null WHEN THE ANSWER IS FOR ANOTHER ASK OR ANOTHER CARD
export function readChildrenOffer(hostMessage: { treeKey?: unknown; objectApiName?: unknown; offerSequence?: unknown; candidates?: unknown },
                                  childrenAsk: ICustomTreecipeChildrenAsk, treeKey: string): IUnlinkCandidate[] | null {

    if (hostMessage.treeKey !== treeKey || hostMessage.objectApiName !== childrenAsk.objectApiName || hostMessage.offerSequence !== childrenAsk.offerSequence) { return null; }
    return readUnlinkCandidates(hostMessage.candidates);

}

export function openChildrenChoice(childrenAsk: ICustomTreecipeChildrenAsk, candidates: IUnlinkCandidate[], onTicked: (checkIndex: number) => void): void {
    childrenAsk.choice = buildUnlinkChildrenChoice(candidates, childrenAsk.objectApiName, RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_LIST_LABEL_PREFIX + childrenAsk.objectApiName, onTicked);
}

// THE QUESTION BOX, BUILT AGAIN BY EVERY DRAW AROUND THE SAME LIST, SO THE TICKS OUTLAST A PREVIEW THAT LANDS WHILE IT IS OPEN
export function buildChildrenAskBox(childrenAsk: ICustomTreecipeChildrenAsk, addControl: AddControl,
                                    onRemove: (alsoRemovedObjectApiNames: string[]) => void, onKeep: () => void): HTMLElement | null {

    const choice = childrenAsk.choice;
    if (!choice) { return null; }

    const objectApiName = childrenAsk.objectApiName;
    const boxElement = createElement('div', 'customTreecipeAsk customTreecipeChildrenAsk');
    boxElement.setAttribute('role', 'group');
    boxElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_REMOVE_LABEL_PREFIX + objectApiName + '?');
    boxElement.appendChild(createElement('span', 'customTreecipeAskTitle', RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_REMOVE_LABEL_PREFIX + objectApiName + '?'));
    boxElement.appendChild(createElement('span', '', RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_ASK_NOTE));
    boxElement.appendChild(choice.listElement);
    choice.listCheckElements().forEach(function (checkElement, checkIndex) { addControl(checkElement, 'children:check:' + checkIndex); });

    const actionsElement = createElement('div', 'customTreecipeAskActions');
    const keepElement = addControl(createButton('secondary', 'customTreecipeKeepObject', RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_KEEP_LABEL_PREFIX + objectApiName), 'children:keep');
    keepElement.addEventListener('click', onKeep);
    const removeElement = addControl(createButton('secondary', 'customTreecipeRemoveObject', RECIPE_COCKPIT_CUSTOM_TREECIPE_CHILDREN_REMOVE_LABEL_PREFIX + objectApiName), 'children:remove');
    removeElement.addEventListener('click', function () { onRemove(choice.listTickedObjectApiNames()); });
    actionsElement.appendChild(keepElement);
    actionsElement.appendChild(removeElement);
    boxElement.appendChild(actionsElement);

    return boxElement;

}

// ↺ ON AN OBJECT BRINGS BACK THE CHILDREN ITS QUESTION SENT WITH IT, UNLESS THE READER HAS SINCE RESTORED THEM
export function restoreObjectWithChildren(removedObjects: Set<string>, removedWithByObject: Map<string, string[]>, objectApiName: string): void {
    removedObjects.delete(objectApiName);
    (removedWithByObject.get(objectApiName) || []).forEach(function (childObjectApiName) { removedObjects.delete(childObjectApiName); });
    removedWithByObject.delete(objectApiName);
}
