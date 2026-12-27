import { createButton, createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_UNLINK_CHILDREN_MAX,
    RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_INFIX,
    RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_SUFFIX
} from '../../../RecipeCockpitFieldRowsConstants';
import { RecipeCockpitUnlinkChildren } from '../../../RecipeCockpitUnlinkChildren';
import type { IUnlinkCandidate, IUnlinkRequiredLookup } from '../../../RecipeCockpitUnlinkChildren';

/*
    The list of children an object would leave with no kept parent, each with a box to send it
    along (#824). The chain link's pop-up and the Customize modal's question (#840) both draw it, so
    a ticked child lists its own children the same way in both: through
    RecipeCockpitUnlinkChildren, the rule the host plans the offer with. Every box starts unticked.
    Its styles are UnlinkChildrenDialog.css beside it.
*/

export interface IUnlinkChildrenChoice {
    listElement: HTMLElement;
    // IN THE ORDER DRAWN; REBUILT BY EVERY TICK, SO READ WHEN NEEDED AND NEVER KEPT
    listCheckElements(): HTMLButtonElement[];
    listTickedObjectApiNames(): string[];
}

const isStringList = (postedValue: unknown): postedValue is string[] => Array.isArray(postedValue) && postedValue.every(function (listedValue) { return typeof listedValue === 'string'; });

// WHAT THE HOST POSTED, CHECKED FIELD BY FIELD: A CANDIDATE OUT OF SHAPE IS LEFT OUT, AND ITS CHILDREN ARE THEN NEVER OFFERED
export function readUnlinkCandidates(postedCandidates: unknown): IUnlinkCandidate[] {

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

// onTicked IS CALLED AFTER THE LIST IS REDRAWN, WITH THE PLACE OF THE BOX THAT WAS CLICKED: ITS CALLER PUTS FOCUS BACK ON THE BOX NOW THERE
export function buildUnlinkChildrenChoice(candidates: IUnlinkCandidate[], unlinkedObjectApiName: string, listLabel: string, onTicked: (checkIndex: number) => void): IUnlinkChildrenChoice {

    let tickedObjectApiNames = new Set<string>();
    let childCheckElements: HTMLButtonElement[] = [];
    const listElement = createElement('div', 'unlinkChildrenList');
    listElement.setAttribute('role', 'group');
    listElement.setAttribute('aria-label', listLabel);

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
                const checkIndex = childCheckElements.indexOf(checkElement);
                if (tickedObjectApiNames.has(offeredChild.objectApiName)) {
                    tickedObjectApiNames.delete(offeredChild.objectApiName);
                } else {
                    tickedObjectApiNames.add(offeredChild.objectApiName);
                }
                drawChildren();
                onTicked(checkIndex);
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

    return {
        listElement: listElement,
        listCheckElements: function () { return childCheckElements; },
        listTickedObjectApiNames: function () { return Array.from(tickedObjectApiNames); }
    };

}
