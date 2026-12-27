import { createButton, createElement, focusElement, isMotionReduced } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_UNLINK_CHILDREN_CANCEL_LABEL,
    RECIPE_COCKPIT_UNLINK_CHILDREN_CONFIRM_LABEL,
    RECIPE_COCKPIT_UNLINK_CHILDREN_LIST_LABEL_PREFIX,
    RECIPE_COCKPIT_UNLINK_CHILDREN_NOTE,
    RECIPE_COCKPIT_UNLINK_CHILDREN_TITLE_PREFIX
} from '../../../RecipeCockpitFieldRowsConstants';
import type { IUnlinkCandidate } from '../../../RecipeCockpitUnlinkChildren';
import { cockpitBodyElement, cockpitDialogHostElement, cockpitMetaElement, loadStatusElement, vscodeApi as cockpitVscodeApi } from '../../RecipeCockpitPanelConnection';
import { findTreeState, renderedSequence } from '../../shell/PanelRender';
import type { ISetObjectIncludedMessage } from '../fieldRows/FieldRowTypes';
import { buildUnlinkChildrenChoice, describeRequiredLookup, readUnlinkCandidates } from './UnlinkChildrenChoice';

// THE FIELD ROWS SAY THE SAME WARNING ON A KEPT CHILD'S LOOKUP
export { describeRequiredLookup };

/*
    The pop-up a chain-link unlink opens (#824) when the host says some children would be left with
    no included parent. Its list of children is UnlinkChildrenChoice.ts, which the Customize modal
    draws too (#840). Unlink answers with names only; Cancel and Escape post nothing. Its styles are UnlinkChildrenDialog.css beside it.
*/

const vscodeApi: { postMessage(message: ISetObjectIncludedMessage): void } = cockpitVscodeApi;

// THE ONE POP-UP ON SCREEN, OR null, AND THE CHAIN LINK THAT OPENED IT
let unlinkOverlayElement: HTMLElement | null = null;
let unlinkOpenerElement: HTMLButtonElement | null = null;

// ONLY FOR THE MODEL ON SCREEN, AND ONLY FOR AN OBJECT ITS CARD DRAWS WITH A CHAIN LINK
export function renderUnlinkChildren(hostMessage: { renderSequence?: unknown; treeKey?: unknown; objectApiName?: unknown; candidates?: unknown }): void {

    if (renderedSequence === null || hostMessage.renderSequence !== renderedSequence) { return; }

    const treeState = findTreeState(hostMessage.treeKey);
    const objectState = treeState ? treeState.objectStates.filter(function (candidateState) {
        return candidateState.object.objectApiName === hostMessage.objectApiName && !!candidateState.includeElement;
    })[0] : undefined;
    const candidates = readUnlinkCandidates(hostMessage.candidates);
    if (!treeState || !objectState || candidates.length === 0) { return; }

    unlinkOpenerElement = objectState.includeElement || null;
    openUnlinkChildrenDialog(treeState.tree.treeKey, objectState.object.objectApiName, objectState.object.nickname, candidates);

}

function openUnlinkChildrenDialog(treeKey: string, unlinkedObjectApiName: string, nickname: string | undefined, candidates: IUnlinkCandidate[]): void {

    closeUnlinkChildrenDialog(false);

    const overlayElement = createElement('div', 'confirmOverlay unlinkChildrenOverlay');
    const dialogElement = createElement('div', 'confirmDialog unlinkChildrenDialog');
    const titleElement = createElement('h2', 'confirmTitle', RECIPE_COCKPIT_UNLINK_CHILDREN_TITLE_PREFIX + unlinkedObjectApiName);
    const bodyElement = createElement('div', 'confirmBody');
    const actionsElement = createElement('div', 'confirmActions');
    const choice = buildUnlinkChildrenChoice(candidates, unlinkedObjectApiName, RECIPE_COCKPIT_UNLINK_CHILDREN_LIST_LABEL_PREFIX + unlinkedObjectApiName, function (checkIndex) {
        focusElement(choice.listCheckElements()[checkIndex]);
    });
    const listElement = choice.listElement;

    titleElement.setAttribute('id', 'unlinkChildrenTitle');
    bodyElement.setAttribute('tabindex', '0');
    dialogElement.setAttribute('role', 'dialog');
    dialogElement.setAttribute('aria-modal', 'true');
    dialogElement.setAttribute('aria-labelledby', 'unlinkChildrenTitle');

    const confirmElement = createButton('primary', 'unlinkChildrenConfirm', RECIPE_COCKPIT_UNLINK_CHILDREN_CONFIRM_LABEL);
    const cancelElement = createButton('secondary', 'unlinkChildrenCancel', RECIPE_COCKPIT_UNLINK_CHILDREN_CANCEL_LABEL);

    confirmElement.addEventListener('click', function () {
        const unlinkMessage: ISetObjectIncludedMessage = { command: 'setObjectIncluded', treeKey: treeKey, objectApiName: unlinkedObjectApiName, included: false, alsoUnlinked: choice.listTickedObjectApiNames() };
        if (nickname) { unlinkMessage.nickname = nickname; }
        closeUnlinkChildrenDialog(true);
        vscodeApi.postMessage(unlinkMessage);
    });
    cancelElement.addEventListener('click', function () { closeUnlinkChildrenDialog(true); });

    bodyElement.appendChild(createElement('div', 'unlinkChildrenNote muted', RECIPE_COCKPIT_UNLINK_CHILDREN_NOTE));
    bodyElement.appendChild(listElement);
    actionsElement.appendChild(confirmElement);
    actionsElement.appendChild(cancelElement);
    dialogElement.appendChild(titleElement);
    dialogElement.appendChild(bodyElement);
    dialogElement.appendChild(actionsElement);
    overlayElement.appendChild(dialogElement);

    dialogElement.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            if (typeof event.preventDefault === 'function') { event.preventDefault(); }
            closeUnlinkChildrenDialog(true);
            return;
        }
        if (event.key !== 'Tab') { return; }
        const focusableElements: HTMLElement[] = ([bodyElement] as HTMLElement[]).concat(choice.listCheckElements(), [confirmElement, cancelElement]);
        const currentIndex = focusableElements.indexOf(document.activeElement as HTMLElement);
        const nextIndex = event.shiftKey
            ? (currentIndex <= 0 ? focusableElements.length - 1 : currentIndex - 1)
            : (currentIndex === -1 || currentIndex === focusableElements.length - 1 ? 0 : currentIndex + 1);
        if (typeof event.preventDefault === 'function') { event.preventDefault(); }
        focusElement(focusableElements[nextIndex]);
    });

    // A PRESS ON THE BACKDROP WOULD MOVE FOCUS OUT OF THE DIALOG, WHERE TAB IS NO LONGER KEPT INSIDE IT
    overlayElement.addEventListener('mousedown', function (event) {
        if (event.target === overlayElement && typeof event.preventDefault === 'function') { event.preventDefault(); }
    });

    [cockpitBodyElement, cockpitMetaElement, loadStatusElement].forEach(function (backgroundElement) {
        if (backgroundElement) { backgroundElement.setAttribute('inert', ''); }
    });

    if (!isMotionReduced()) { dialogElement.classList.add('motionReveal'); }
    cockpitDialogHostElement.appendChild(overlayElement);
    unlinkOverlayElement = overlayElement;

    focusElement(choice.listCheckElements()[0] || confirmElement);

}

// A NEW MODEL CLOSES THE POP-UP WITHOUT MOVING FOCUS: ITS CHAIN LINK WENT WITH THE OLD ROWS
export function closeUnlinkChildrenDialog(isFocusReturned: boolean): void {

    if (!unlinkOverlayElement) { return; }

    cockpitDialogHostElement.textContent = '';
    unlinkOverlayElement = null;

    [cockpitBodyElement, cockpitMetaElement, loadStatusElement].forEach(function (backgroundElement) {
        if (backgroundElement) { backgroundElement.removeAttribute('inert'); }
    });

    if (isFocusReturned && unlinkOpenerElement && !unlinkOpenerElement.disabled) { focusElement(unlinkOpenerElement); }
    if (isFocusReturned) { unlinkOpenerElement = null; }

}
