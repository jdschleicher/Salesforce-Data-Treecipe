import { createButton, createElement, focusElement, isMotionReduced } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_SELF_REFERENCE_CANCEL_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_CHOOSE_FRIENDS_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_CHOOSE_NOTE,
    RECIPE_COCKPIT_SELF_REFERENCE_EDIT_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_FRIENDS_ADDED_NOTE,
    RECIPE_COCKPIT_SELF_REFERENCE_MODES_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_NO_FRIENDS_NOTE,
    RECIPE_COCKPIT_SELF_REFERENCE_REMOVE_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_SAME_STRUCTURE_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_SAVE_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_SET_UP_LABEL
} from '../../../RecipeCockpitSelfReferenceConstants';
import { cockpitBodyElement, cockpitDialogHostElement, cockpitMetaElement, loadStatusElement, vscodeApi } from '../../RecipeCockpitPanelConnection';
import { runLocks } from '../../RecipeCockpitRunLocks';
import { setWireLookupRunning } from '../fieldEditor/LookupWiring';

/*
    The panel half of "Set up self-reference" (#733): the object row's button and the modal it
    opens. The modal is drawn from what the model posted for the row and answers with names only --
    the card, the object, its nickname and the friends ticked -- which the host matches against the
    model it drew. Save and Remove close the modal and hand over to the host's confirmation. Its
    styles are SelfReferenceDialog.css beside it, which the cockpit's stylesheet includes (#644).
*/

interface ISelfReferenceFriendChoice {
    objectApiName: string;
    nickname: string;
    nestedUnderNickname?: string;
    isOnCopy: boolean;
    // HOW MANY CHOICES IT IS NESTED UNDER, WHICH IS ITS INDENT IN THE TREE
    depth: number;
}

// WHAT THE ROW'S MODAL DRAWS FROM, CHECKED FIELD BY FIELD BY readSelfReference
interface ISelfReference {
    hasCopy: boolean;
    friendChoices: ISelfReferenceFriendChoice[];
}

type SelfReferenceMode = 'sameStructure' | 'chooseFriends';

type SelfReferencePanelMessage =
    | { command: 'saveSelfReference'; treeKey: string; objectApiName: string; objectNickname: string; friends: { objectApiName: string; nickname: string }[] }
    | { command: 'removeSelfReference'; treeKey: string; objectApiName: string; objectNickname: string };

// THE ONE MODAL ON SCREEN, OR null, AND THE BUTTON THAT OPENED IT
let selfReferenceOverlayElement: HTMLElement | null = null;
let selfReferenceOpenerElement: HTMLButtonElement | null = null;

// WHAT THE HOST POSTED FOR THE ROW: EVERY FIELD IS CHECKED BEFORE IT IS DRAWN, AND A CHOICE OUT OF SHAPE IS LEFT OUT
function readSelfReference(postedSelfReference: unknown): ISelfReference | null {

    if (typeof postedSelfReference !== 'object' || postedSelfReference === null) { return null; }
    const posted = postedSelfReference as { copyNickname?: unknown; friendChoices?: unknown };
    if (!Array.isArray(posted.friendChoices)) { return null; }

    const friendChoices: ISelfReferenceFriendChoice[] = [];
    posted.friendChoices.forEach(function (postedChoice: unknown) {
        if (typeof postedChoice !== 'object' || postedChoice === null) { return; }
        const choice = postedChoice as { objectApiName?: unknown; nickname?: unknown; nestedUnderNickname?: unknown; isOnCopy?: unknown };
        if (typeof choice.objectApiName !== 'string' || typeof choice.nickname !== 'string') { return; }
        const parentChoice = typeof choice.nestedUnderNickname === 'string'
            ? friendChoices.filter(function (candidate) { return candidate.nickname === choice.nestedUnderNickname; })[0]
            : undefined;
        friendChoices.push({
            objectApiName: choice.objectApiName,
            nickname: choice.nickname,
            nestedUnderNickname: parentChoice ? parentChoice.nickname : undefined,
            isOnCopy: choice.isOnCopy === true,
            depth: parentChoice ? parentChoice.depth + 1 : 0
        });
    });

    return { hasCopy: typeof posted.copyNickname === 'string' && posted.copyNickname !== '', friendChoices: friendChoices };

}

function describeFriendChoice(friendChoice: ISelfReferenceFriendChoice): string {
    return friendChoice.objectApiName + ' · ' + friendChoice.nickname;
}

/*
    The row's button, or null for a row the host offers none on: the host sets selfReference only
    on an object's top occurrence, on a card with a folder, with a self-lookup it can write.
*/
export function buildSelfReferenceButton(treeKey: string, object: { objectApiName: string; nickname?: string; recipeNickname?: string; selfReference?: unknown }): HTMLButtonElement | null {

    const selfReference = readSelfReference(object.selfReference);
    const objectNickname = object.nickname || object.recipeNickname;
    if (!selfReference || !objectNickname) { return null; }

    const label = selfReference.hasCopy ? RECIPE_COCKPIT_SELF_REFERENCE_EDIT_LABEL : RECIPE_COCKPIT_SELF_REFERENCE_SET_UP_LABEL;
    const buttonElement = createButton('secondary', 'treeSelfReference', label, 'compact');

    // THE NAME STARTS WITH THE VISIBLE LABEL (WCAG 2.5.3) AND SAYS WHICH ROW
    buttonElement.setAttribute('aria-label', label + ' for ' + object.objectApiName + ' · ' + objectNickname);
    buttonElement.setAttribute('title', selfReference.hasCopy
        ? 'Change which friends the copy of ' + object.objectApiName + ' under ' + objectNickname + ' gets, or remove the copy from the recipe'
        : 'Add a copy of ' + object.objectApiName + ' to the recipe whose lookup to ' + object.objectApiName + ' points at ' + objectNickname + ', with the friends you choose');
    buttonElement.addEventListener('click', function () {
        if (runLocks.isWireLookupRunning) { return; }
        selfReferenceOpenerElement = buttonElement;
        openSelfReferenceDialog(treeKey, object.objectApiName, objectNickname, label, selfReference);
    });

    return buttonElement;

}

function postSelfReference(panelMessage: SelfReferencePanelMessage): void {

    // ONE RECIPE WRITE AT A TIME: THE HOST'S wireLookupState GIVES THE BUTTONS BACK, WHATEVER THE WRITE ENDS IN
    setWireLookupRunning(true);
    closeSelfReferenceDialog(false);
    vscodeApi.postMessage(panelMessage);

}

function openSelfReferenceDialog(treeKey: string, objectApiName: string, objectNickname: string, label: string, selfReference: ISelfReference): void {

    closeSelfReferenceDialog(false);

    const friendChoices = selfReference.friendChoices;
    const isEveryFriendOnCopy = friendChoices.every(function (friendChoice) { return friendChoice.isOnCopy; });
    // AN EDIT OPENS ON WHAT THE COPY CARRIES NOW; A SETUP ON THE WHOLE STRUCTURE
    let mode: SelfReferenceMode = selfReference.hasCopy && !isEveryFriendOnCopy ? 'chooseFriends' : 'sameStructure';
    const tickedNicknames: string[] = friendChoices
        .filter(function (friendChoice) { return selfReference.hasCopy ? friendChoice.isOnCopy : true; })
        .map(function (friendChoice) { return friendChoice.nickname; });

    const overlayElement = createElement('div', 'confirmOverlay selfReferenceOverlay');
    const dialogElement = createElement('div', 'confirmDialog selfReferenceDialog');
    const titleElement = createElement('h2', 'confirmTitle', label + ': ' + objectApiName + ' · ' + objectNickname);
    const bodyElement = createElement('div', 'confirmBody');
    const actionsElement = createElement('div', 'confirmActions');
    const modeGroupElement = createElement('div', 'selfReferenceModes');
    const friendsElement = createElement('div', 'selfReferenceFriends');

    titleElement.setAttribute('id', 'selfReferenceTitle');
    bodyElement.setAttribute('tabindex', '0');
    dialogElement.setAttribute('role', 'dialog');
    dialogElement.setAttribute('aria-modal', 'true');
    dialogElement.setAttribute('aria-labelledby', 'selfReferenceTitle');
    modeGroupElement.setAttribute('role', 'radiogroup');
    modeGroupElement.setAttribute('aria-label', RECIPE_COCKPIT_SELF_REFERENCE_MODES_LABEL);

    const modeLabels: Record<SelfReferenceMode, string> = { sameStructure: RECIPE_COCKPIT_SELF_REFERENCE_SAME_STRUCTURE_LABEL, chooseFriends: RECIPE_COCKPIT_SELF_REFERENCE_CHOOSE_FRIENDS_LABEL };
    const modeNames: SelfReferenceMode[] = ['sameStructure', 'chooseFriends'];
    const radioElements: HTMLButtonElement[] = [];
    let friendCheckElements: HTMLButtonElement[] = [];

    const isTicked = function (friendChoice: ISelfReferenceFriendChoice): boolean { return tickedNicknames.indexOf(friendChoice.nickname) !== -1; };
    const isNestedUnder = function (friendChoice: ISelfReferenceFriendChoice, ancestorNickname: string): boolean {
        let parentNickname = friendChoice.nestedUnderNickname;
        while (parentNickname !== undefined) {
            if (parentNickname === ancestorNickname) { return true; }
            const currentParentNickname = parentNickname;
            parentNickname = friendChoices.filter(function (candidate) { return candidate.nickname === currentParentNickname; })[0].nestedUnderNickname;
        }
        return false;
    };

    const drawFriends = function () {

        friendsElement.textContent = '';
        friendCheckElements = [];

        if (friendChoices.length === 0) {
            friendsElement.appendChild(createElement('div', 'selfReferenceNote muted', RECIPE_COCKPIT_SELF_REFERENCE_NO_FRIENDS_NOTE));
            return;
        }

        friendsElement.appendChild(createElement('div', 'selfReferenceNote muted', mode === 'sameStructure' ? RECIPE_COCKPIT_SELF_REFERENCE_FRIENDS_ADDED_NOTE : RECIPE_COCKPIT_SELF_REFERENCE_CHOOSE_NOTE));

        const listElement = createElement('div', 'selfReferenceFriendList');
        listElement.setAttribute('role', 'group');
        listElement.setAttribute('aria-label', 'Friends of ' + objectApiName);

        friendChoices.forEach(function (friendChoice) {
            const rowElement = createElement('div', 'selfReferenceFriend selfReferenceFriendDepth' + Math.min(friendChoice.depth, 4));
            const friendLabel = describeFriendChoice(friendChoice);
            if (mode === 'chooseFriends') {
                const checkElement = createButton('check', 'selfReferenceFriendCheck', isTicked(friendChoice) ? '✓' : '');
                const labelElement = createElement('span', 'selfReferenceFriendLabel', friendLabel);
                const toggleFriend = function () {
                    if (isTicked(friendChoice)) {
                        // UNTICKING A FRIEND UNTICKS WHAT IS NESTED UNDER IT
                        friendChoices
                            .filter(function (candidate) { return candidate === friendChoice || isNestedUnder(candidate, friendChoice.nickname); })
                            .forEach(function (candidate) {
                                const tickedIndex = tickedNicknames.indexOf(candidate.nickname);
                                if (tickedIndex !== -1) { tickedNicknames.splice(tickedIndex, 1); }
                            });
                    } else {
                        tickedNicknames.push(friendChoice.nickname);
                    }
                    const friendIndex = friendChoices.indexOf(friendChoice);
                    drawFriends();
                    focusElement(friendCheckElements[friendIndex]);
                };
                checkElement.setAttribute('role', 'checkbox');
                checkElement.setAttribute('aria-checked', isTicked(friendChoice) ? 'true' : 'false');
                checkElement.setAttribute('aria-label', friendLabel);
                checkElement.addEventListener('click', toggleFriend);
                labelElement.addEventListener('click', toggleFriend);
                rowElement.appendChild(checkElement);
                rowElement.appendChild(labelElement);
                friendCheckElements.push(checkElement);
            } else {
                rowElement.appendChild(createElement('span', 'selfReferenceFriendLabel', friendLabel));
            }
            listElement.appendChild(rowElement);
        });

        friendsElement.appendChild(listElement);

    };

    const drawModes = function () {
        radioElements.forEach(function (radioElement, modeIndex) {
            const isChosen = modeNames[modeIndex] === mode;
            radioElement.setAttribute('aria-checked', isChosen ? 'true' : 'false');
            radioElement.textContent = isChosen ? '●' : '';
        });
        drawFriends();
    };

    modeNames.forEach(function (modeName) {
        const rowElement = createElement('div', 'confirmModeRow');
        const radioElement = createButton('check', 'confirmModeRadio');
        const labelElement = createElement('span', 'confirmModeLabel', modeLabels[modeName]);
        const chooseMode = function () { mode = modeName; drawModes(); };
        radioElement.setAttribute('role', 'radio');
        radioElement.setAttribute('aria-label', modeLabels[modeName]);
        radioElement.addEventListener('click', chooseMode);
        labelElement.addEventListener('click', chooseMode);
        rowElement.appendChild(radioElement);
        rowElement.appendChild(labelElement);
        modeGroupElement.appendChild(rowElement);
        radioElements.push(radioElement);
    });
    drawModes();

    const saveElement = createButton('primary', 'selfReferenceSave', RECIPE_COCKPIT_SELF_REFERENCE_SAVE_LABEL);
    const removeElement = selfReference.hasCopy ? createButton('secondary', 'selfReferenceRemove', RECIPE_COCKPIT_SELF_REFERENCE_REMOVE_LABEL) : null;
    const cancelElement = createButton('secondary', 'selfReferenceCancel', RECIPE_COCKPIT_SELF_REFERENCE_CANCEL_LABEL);

    saveElement.addEventListener('click', function () {
        postSelfReference({
            command: 'saveSelfReference',
            treeKey: treeKey,
            objectApiName: objectApiName,
            objectNickname: objectNickname,
            friends: friendChoices
                .filter(function (friendChoice) { return mode === 'sameStructure' || isTicked(friendChoice); })
                .map(function (friendChoice) { return { objectApiName: friendChoice.objectApiName, nickname: friendChoice.nickname }; })
        });
    });
    if (removeElement) {
        removeElement.addEventListener('click', function () {
            postSelfReference({ command: 'removeSelfReference', treeKey: treeKey, objectApiName: objectApiName, objectNickname: objectNickname });
        });
    }
    cancelElement.addEventListener('click', function () { closeSelfReferenceDialog(true); });

    bodyElement.appendChild(modeGroupElement);
    bodyElement.appendChild(friendsElement);
    actionsElement.appendChild(saveElement);
    if (removeElement) { actionsElement.appendChild(removeElement); }
    actionsElement.appendChild(cancelElement);
    dialogElement.appendChild(titleElement);
    dialogElement.appendChild(bodyElement);
    dialogElement.appendChild(actionsElement);
    overlayElement.appendChild(dialogElement);

    dialogElement.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            if (typeof event.preventDefault === 'function') { event.preventDefault(); }
            closeSelfReferenceDialog(true);
            return;
        }
        if (event.key !== 'Tab') { return; }
        const focusableElements: HTMLElement[] = ([bodyElement] as HTMLElement[]).concat(radioElements, friendCheckElements, [saveElement], removeElement ? [removeElement] : [], [cancelElement]);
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
    selfReferenceOverlayElement = overlayElement;

    focusElement(saveElement);

}

// A NEW MODEL CLOSES THE MODAL WITHOUT MOVING FOCUS: ITS BUTTON WENT WITH THE OLD ROWS
export function closeSelfReferenceDialog(isFocusReturned: boolean): void {

    if (!selfReferenceOverlayElement) { return; }

    cockpitDialogHostElement.textContent = '';
    selfReferenceOverlayElement = null;

    [cockpitBodyElement, cockpitMetaElement, loadStatusElement].forEach(function (backgroundElement) {
        if (backgroundElement) { backgroundElement.removeAttribute('inert'); }
    });

    if (isFocusReturned && selfReferenceOpenerElement && !selfReferenceOpenerElement.disabled) { focusElement(selfReferenceOpenerElement); }
    if (isFocusReturned) { selfReferenceOpenerElement = null; }

}
