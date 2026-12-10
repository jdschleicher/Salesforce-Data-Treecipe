import { createButton, createElement, focusElement, isMotionReduced } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_UNLINK_CHILDREN_CANCEL_LABEL,
    RECIPE_COCKPIT_UNLINK_CHILDREN_CONFIRM_LABEL,
    RECIPE_COCKPIT_UNLINK_CHILDREN_LIST_LABEL_PREFIX,
    RECIPE_COCKPIT_UNLINK_CHILDREN_MAX,
    RECIPE_COCKPIT_UNLINK_CHILDREN_NOTE,
    RECIPE_COCKPIT_UNLINK_CHILDREN_TITLE_PREFIX,
    RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_INFIX,
    RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_SUFFIX
} from '../../../RecipeCockpitFieldRowsConstants';
import { RecipeCockpitUnlinkChildren } from '../../../RecipeCockpitUnlinkChildren';
import type { IUnlinkCandidate, IUnlinkRequiredLookup } from '../../../RecipeCockpitUnlinkChildren';
import { cockpitBodyElement, cockpitDialogHostElement, cockpitMetaElement, loadStatusElement, vscodeApi as cockpitVscodeApi } from '../../RecipeCockpitPanelConnection';
import { findTreeState, renderedSequence } from '../../shell/PanelRender';
import type { ISetObjectIncludedMessage } from '../fieldRows/FieldRowTypes';

/*
    The pop-up a chain-link unlink opens (#824) when the host says some children would be left with
    no included parent. It draws the host's candidates through RecipeCockpitUnlinkChildren -- the
    rule the host checks the answer with -- so ticking a child lists its own children under it, and
    unticking one drops theirs. Every box starts unticked. Unlink answers with names only; Cancel
    and Escape post nothing. Its styles are UnlinkChildrenDialog.css beside it.
*/

const vscodeApi: { postMessage(message: ISetObjectIncludedMessage): void } = cockpitVscodeApi;

// THE ONE POP-UP ON SCREEN, OR null, AND THE CHAIN LINK THAT OPENED IT
let unlinkOverlayElement: HTMLElement | null = null;
let unlinkOpenerElement: HTMLButtonElement | null = null;

const isStringList = (postedValue: unknown): postedValue is string[] => Array.isArray(postedValue) && postedValue.every(function (listedValue) { return typeof listedValue === 'string'; });

// WHAT THE HOST POSTED, CHECKED FIELD BY FIELD: A CANDIDATE OUT OF SHAPE IS LEFT OUT, AND ITS CHILDREN ARE THEN NEVER OFFERED
function readUnlinkCandidates(postedCandidates: unknown): IUnlinkCandidate[] {

    if (!Array.isArray(postedCandidates) || postedCandidates.length > RECIPE_COCKPIT_UNLINK_CHILDREN_MAX) { return []; }

    const candidates: IUnlinkCandidate[] = [];
    postedCandidates.forEach(function (postedCandidate: unknown) {
        if (typeof postedCandidate !== 'object' || postedCandidate === null) { return; }
        const candidate = postedCandidate as { objectApiName?: unknown; unlinkingParentObjectApiNames?: unknown; requiredLookups?: unknown };
        if (typeof candidate.objectApiName !== 'string' || !isStringList(candidate.unlinkingParentObjectApiNames) || !Array.isArray(candidate.requiredLookups)) { return; }
        const requiredLookups: IUnlinkRequiredLookup[] = [];
        candidate.requiredLookups.forEach(function (postedLookup: unknown) {
            const requiredLookup = postedLookup as { fieldApiName?: unknown; parentObjectApiName?: unknown } | null;
            if (requiredLookup && typeof requiredLookup.fieldApiName === 'string' && typeof requiredLookup.parentObjectApiName === 'string') {
                requiredLookups.push({ fieldApiName: requiredLookup.fieldApiName, parentObjectApiName: requiredLookup.parentObjectApiName });
            }
        });
        candidates.push({ objectApiName: candidate.objectApiName, unlinkingParentObjectApiNames: candidate.unlinkingParentObjectApiNames.slice(), requiredLookups: requiredLookups });
    });

    return candidates;

}

export function describeRequiredLookup(requiredLookup: IUnlinkRequiredLookup): string {
    return requiredLookup.fieldApiName + RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_INFIX + requiredLookup.parentObjectApiName + RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_SUFFIX;
}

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

    let tickedObjectApiNames = new Set<string>();
    let childCheckElements: HTMLButtonElement[] = [];

    const overlayElement = createElement('div', 'confirmOverlay unlinkChildrenOverlay');
    const dialogElement = createElement('div', 'confirmDialog unlinkChildrenDialog');
    const titleElement = createElement('h2', 'confirmTitle', RECIPE_COCKPIT_UNLINK_CHILDREN_TITLE_PREFIX + unlinkedObjectApiName);
    const bodyElement = createElement('div', 'confirmBody');
    const actionsElement = createElement('div', 'confirmActions');
    const listElement = createElement('div', 'unlinkChildrenList');

    titleElement.setAttribute('id', 'unlinkChildrenTitle');
    bodyElement.setAttribute('tabindex', '0');
    dialogElement.setAttribute('role', 'dialog');
    dialogElement.setAttribute('aria-modal', 'true');
    dialogElement.setAttribute('aria-labelledby', 'unlinkChildrenTitle');
    listElement.setAttribute('role', 'group');
    listElement.setAttribute('aria-label', RECIPE_COCKPIT_UNLINK_CHILDREN_LIST_LABEL_PREFIX + unlinkedObjectApiName);

    const drawChildren = function () {

        listElement.textContent = '';
        childCheckElements = [];

        const resolution = RecipeCockpitUnlinkChildren.resolveOffer(candidates, unlinkedObjectApiName, tickedObjectApiNames);
        // UNTICKING A CHILD DROPS THE TICKS UNDER IT, SO TICKING IT AGAIN LISTS ITS CHILDREN UNTICKED
        tickedObjectApiNames = new Set(resolution.unlinkedChildObjectApiNames);

        resolution.offeredChildren.forEach(function (offeredChild) {
            const rowElement = createElement('div', 'unlinkChild unlinkChildDepth' + Math.min(offeredChild.depth, 4));
            const checkElement = createButton('check', 'unlinkChildCheck', offeredChild.isTicked ? '✓' : '');
            const labelElement = createElement('span', 'unlinkChildLabel', offeredChild.objectApiName);
            const toggleChild = function () {
                const childIndex = childCheckElements.indexOf(checkElement);
                if (tickedObjectApiNames.has(offeredChild.objectApiName)) {
                    tickedObjectApiNames.delete(offeredChild.objectApiName);
                } else {
                    tickedObjectApiNames.add(offeredChild.objectApiName);
                }
                drawChildren();
                focusElement(childCheckElements[childIndex]);
            };
            checkElement.setAttribute('role', 'checkbox');
            checkElement.setAttribute('aria-checked', offeredChild.isTicked ? 'true' : 'false');
            checkElement.setAttribute('aria-label', offeredChild.objectApiName);
            checkElement.addEventListener('click', toggleChild);
            labelElement.addEventListener('click', toggleChild);
            rowElement.appendChild(checkElement);
            rowElement.appendChild(labelElement);
            // A KEPT CHILD IS GENERATED WITHOUT ITS PARENT: A LOOKUP ITS RECORD CANNOT BE SAVED WITHOUT IS SAID BESIDE IT
            if (!offeredChild.isTicked) {
                offeredChild.requiredLookups.forEach(function (requiredLookup) {
                    rowElement.appendChild(createElement('span', 'unlinkChildWarning', describeRequiredLookup(requiredLookup)));
                });
            }
            listElement.appendChild(rowElement);
            childCheckElements.push(checkElement);
        });

    };
    drawChildren();

    const confirmElement = createButton('primary', 'unlinkChildrenConfirm', RECIPE_COCKPIT_UNLINK_CHILDREN_CONFIRM_LABEL);
    const cancelElement = createButton('secondary', 'unlinkChildrenCancel', RECIPE_COCKPIT_UNLINK_CHILDREN_CANCEL_LABEL);

    confirmElement.addEventListener('click', function () {
        const unlinkMessage: ISetObjectIncludedMessage = { command: 'setObjectIncluded', treeKey: treeKey, objectApiName: unlinkedObjectApiName, included: false, alsoUnlinked: Array.from(tickedObjectApiNames) };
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
        const focusableElements: HTMLElement[] = ([bodyElement] as HTMLElement[]).concat(childCheckElements, [confirmElement, cancelElement]);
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

    focusElement(childCheckElements[0] || confirmElement);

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
