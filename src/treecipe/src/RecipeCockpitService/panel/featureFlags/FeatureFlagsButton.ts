import { createButton } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ANY_ON_LABEL,
    RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ARIA_OF,
    RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ARIA_PREFIX,
    RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ARIA_SUFFIX,
    RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_NONE_ON_LABEL,
    RECIPE_COCKPIT_FEATURE_FLAGS_PAGE_ID
} from '../../RecipeCockpitFeatureFlagsConstants';

/*
    The FF button at the top right (#867): FF+ while any flag is on, FF− while none is, and its
    accessible name says how many. It opens and closes the Feature Flags page, whose module hands
    it the click and tells it what to draw.
*/
let featureFlagsButtonElement: HTMLButtonElement | null = null;

export function buildFeatureFlagsButton(onClick: () => void): HTMLButtonElement {

    const buttonElement = createButton('secondary', 'featureFlagsToggle');
    featureFlagsButtonElement = buttonElement;
    buttonElement.setAttribute('type', 'button');
    buttonElement.setAttribute('aria-controls', RECIPE_COCKPIT_FEATURE_FLAGS_PAGE_ID);
    buttonElement.addEventListener('click', onClick);

    return buttonElement;

}

export function drawFeatureFlagsButton(enabledByIndex: readonly boolean[], isPageOpen: boolean): void {

    if (!featureFlagsButtonElement) { return; }

    const enabledCount = enabledByIndex.filter(function (isEnabled) { return isEnabled; }).length;
    const label = RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ARIA_PREFIX + enabledCount + RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ARIA_OF
        + enabledByIndex.length + RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ARIA_SUFFIX;

    featureFlagsButtonElement.textContent = enabledCount > 0 ? RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_ANY_ON_LABEL : RECIPE_COCKPIT_FEATURE_FLAGS_BUTTON_NONE_ON_LABEL;
    featureFlagsButtonElement.setAttribute('aria-label', label);
    featureFlagsButtonElement.setAttribute('title', label);
    featureFlagsButtonElement.setAttribute('aria-expanded', isPageOpen ? 'true' : 'false');

}

export function focusFeatureFlagsButton(): void {
    if (featureFlagsButtonElement) { featureFlagsButtonElement.focus(); }
}
