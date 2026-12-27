import { createButton, createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_CUSTOM_TREECIPE_HIDE_REMOVED_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_HIDE_REMOVED_SEARCHING_NOTE
} from '../../../RecipeCockpitCustomTreecipeConstants';

/*
    "Hide removed" in the Customize modal's toolbar (#840): ticked, removed objects and removed
    fields leave the list, so what is kept is not crowded out, and a count says how many are out of
    sight. It changes what is drawn and nothing else. A search shows what it matches, removed or
    not, so a hidden row can always be found and restored.
*/

export interface IHideRemovedCheck {
    element: HTMLElement;
    checkElement: HTMLButtonElement;
    countElement: HTMLElement;
}

export interface IHiddenRemovedCount {
    objectCount: number;
    fieldCount: number;
}

export function buildHideRemovedCheck(onToggle: () => void): IHideRemovedCheck {

    const element = createElement('span', 'customTreecipeHideRemoved');
    const checkElement = createButton('check', 'customTreecipeHideRemovedCheck');
    const labelElement = createElement('span', 'customTreecipeHideRemovedLabel', RECIPE_COCKPIT_CUSTOM_TREECIPE_HIDE_REMOVED_LABEL);
    const countElement = createElement('span', 'customTreecipeHideRemovedCount muted');

    checkElement.setAttribute('role', 'checkbox');
    checkElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_HIDE_REMOVED_LABEL);
    countElement.setAttribute('aria-live', 'polite');
    checkElement.addEventListener('click', onToggle);
    labelElement.addEventListener('click', function () { if (!checkElement.disabled) { onToggle(); } });

    element.appendChild(checkElement);
    element.appendChild(labelElement);
    element.appendChild(countElement);

    return { element: element, checkElement: checkElement, countElement: countElement };

}

// REMOVED ROWS ARE HIDDEN ONLY WHILE THE SEARCH BOX IS EMPTY
export function isRemovedHiddenNow(isRemovedHidden: boolean, searchText: string): boolean {
    return isRemovedHidden && searchText === '';
}

const describeCount = (count: number, singular: string) => count + ' ' + singular + (count === 1 ? '' : 's');

export function describeHiddenRemoved(hiddenCount: IHiddenRemovedCount): string {
    const parts: string[] = [];
    if (hiddenCount.objectCount > 0) { parts.push(describeCount(hiddenCount.objectCount, 'object')); }
    if (hiddenCount.fieldCount > 0) { parts.push(describeCount(hiddenCount.fieldCount, 'field')); }
    return parts.length === 0 ? '' : '(' + parts.join(', ') + ' hidden)';
}

export function drawHideRemovedCheck(check: IHideRemovedCheck, isRemovedHidden: boolean, isSearching: boolean, hiddenCount: IHiddenRemovedCount, isDisabled: boolean): void {
    check.checkElement.textContent = isRemovedHidden ? '✓' : '';
    check.checkElement.setAttribute('aria-checked', isRemovedHidden ? 'true' : 'false');
    check.checkElement.disabled = isDisabled;
    check.countElement.textContent = !isRemovedHidden ? ''
        : isSearching ? '(' + RECIPE_COCKPIT_CUSTOM_TREECIPE_HIDE_REMOVED_SEARCHING_NOTE + ')'
        : describeHiddenRemoved(hiddenCount);
}
