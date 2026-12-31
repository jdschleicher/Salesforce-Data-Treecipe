import { createButton, createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_FEATURE_FLAGS, RecipeCockpitFeatureFlags } from '../../RecipeCockpitFeatureFlags';
import {
    RECIPE_COCKPIT_FEATURE_FLAGS_BACK_LABEL,
    RECIPE_COCKPIT_FEATURE_FLAGS_DEFAULT_OFF_NOTE,
    RECIPE_COCKPIT_FEATURE_FLAGS_DEFAULT_ON_NOTE,
    RECIPE_COCKPIT_FEATURE_FLAGS_ID_PREFIX,
    RECIPE_COCKPIT_FEATURE_FLAGS_INTRO,
    RECIPE_COCKPIT_FEATURE_FLAGS_OFF_LABEL,
    RECIPE_COCKPIT_FEATURE_FLAGS_ON_LABEL,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_LABEL,
    RECIPE_COCKPIT_FEATURE_FLAGS_TITLE
} from '../../RecipeCockpitFeatureFlagsConstants';
import { cockpitBodyElement, cockpitFeatureFlagsElement, vscodeApi } from '../RecipeCockpitPanelConnection';
import { buildFeatureFlagsButton, drawFeatureFlagsButton, focusFeatureFlagsButton } from './FeatureFlagsButton';

/*
    The Feature Flags page (#867): one row per flag of the registry, each with an On/Off switch,
    and "Reset all to defaults". It is drawn beside the cockpit's body, which is HIDDEN while the
    page is open and never redrawn for it, so Back shows the tab the reader left, where they left
    it. The page posts a flag's index and the value wanted; what it draws is always the host's
    answer, so a change that was not saved is never shown as if it were.
*/
type FeatureFlagsPanelMessage =
    | { command: 'setFeatureFlag'; flagIndex: number; isEnabled: boolean }
    | { command: 'resetFeatureFlags' };

interface IFeatureFlagsMessage {
    enabledByIndex?: unknown;
}

let enabledByIndex: boolean[] = RecipeCockpitFeatureFlags.listDefaults();
let isPageOpen = false;
let scrollYBeforeOpen = 0;
let pressedFlagIndex: number | null = null;
let isResetAsked = false;
let flagListElement: HTMLElement | null = null;
let resetElement: HTMLButtonElement | null = null;
let backElement: HTMLButtonElement | null = null;

function postToHost(panelMessage: FeatureFlagsPanelMessage): void {
    vscodeApi.postMessage(panelMessage);
}

// DRAWN ONCE, WITH THE TOP-RIGHT BUTTONS: THE PAGE OUTLIVES EVERY MODEL, EMPTY STATE AND FAILURE TO DRAW
export function buildFeatureFlagsToggle(): HTMLButtonElement {

    const toggleElement = buildFeatureFlagsButton(function () { setPageOpen(!isPageOpen); });
    buildPage();
    drawFeatureFlags();

    return toggleElement;

}

// ? DRAWS ITS HELP INSIDE THE BODY THIS PAGE HIDES, SO ? SHOWS THE BODY FIRST AND KEEPS THE FOCUS
export function closeFeatureFlagsPage(): void {
    if (isPageOpen) { setPageOpen(false, false); }
}

export function renderFeatureFlags(hostMessage: IFeatureFlagsMessage): void {
    enabledByIndex = RecipeCockpitFeatureFlags.readPostedEnabled(hostMessage.enabledByIndex);
    drawFeatureFlags();
}

function buildPage(): void {

    const pageElement = cockpitFeatureFlagsElement;
    if (!pageElement) { return; }

    pageElement.setAttribute('role', 'region');
    pageElement.setAttribute('aria-label', RECIPE_COCKPIT_FEATURE_FLAGS_TITLE);

    const headerElement = createElement('div', 'featureFlagsHeader');
    backElement = createButton('secondary', 'featureFlagsBack', RECIPE_COCKPIT_FEATURE_FLAGS_BACK_LABEL);
    backElement.setAttribute('type', 'button');
    backElement.addEventListener('click', function () { setPageOpen(false); });
    headerElement.appendChild(backElement);
    headerElement.appendChild(createElement('div', 'featureFlagsTitle', RECIPE_COCKPIT_FEATURE_FLAGS_TITLE));
    pageElement.appendChild(headerElement);
    pageElement.appendChild(createElement('p', 'featureFlagsIntro muted', RECIPE_COCKPIT_FEATURE_FLAGS_INTRO));

    flagListElement = createElement('div', 'featureFlagsList');
    pageElement.appendChild(flagListElement);

    resetElement = createButton('secondary', 'featureFlagsReset', RECIPE_COCKPIT_FEATURE_FLAGS_RESET_LABEL);
    resetElement.setAttribute('type', 'button');
    resetElement.addEventListener('click', function () {
        if (!resetElement || resetElement.disabled) { return; }
        isResetAsked = true;
        postToHost({ command: 'resetFeatureFlags' });
    });
    pageElement.appendChild(resetElement);

    pageElement.addEventListener('keydown', function (keyEvent) {
        if (keyEvent.key === 'Escape' && isPageOpen) { setPageOpen(false); }
    });

}

function drawFeatureFlags(): void {

    drawFeatureFlagsButton(enabledByIndex, isPageOpen);
    if (!flagListElement || !resetElement) { return; }

    const isShowingFlagIds = RecipeCockpitFeatureFlags.isEnabled('showFeatureFlagIds', enabledByIndex);
    // THE HOST'S ANSWER REDRAWS EVERY ROW, SO FOCUS GOES BACK TO THE SWITCH THE READER PRESSED
    const focusedFlagIndex = pressedFlagIndex;
    pressedFlagIndex = null;

    flagListElement.textContent = '';

    RECIPE_COCKPIT_FEATURE_FLAGS.forEach(function (featureFlag, flagIndex) {

        const isEnabled = enabledByIndex[flagIndex];
        const rowElement = createElement('div', 'sdtRowHeader featureFlagRow');
        const primaryElement = createElement('div', 'sdtRowHeaderPrimary');
        const detailElement = createElement('div', 'sdtRowHeaderDetail muted');
        const switchElement = createButton('secondary', 'featureFlagSwitch', isEnabled ? RECIPE_COCKPIT_FEATURE_FLAGS_ON_LABEL : RECIPE_COCKPIT_FEATURE_FLAGS_OFF_LABEL, 'compact');

        switchElement.setAttribute('type', 'button');
        switchElement.setAttribute('role', 'switch');
        switchElement.setAttribute('aria-checked', isEnabled ? 'true' : 'false');
        switchElement.setAttribute('aria-label', featureFlag.label);
        switchElement.addEventListener('click', function () {
            pressedFlagIndex = flagIndex;
            postToHost({ command: 'setFeatureFlag', flagIndex: flagIndex, isEnabled: !isEnabled });
        });

        primaryElement.appendChild(createElement('span', 'featureFlagLabel', featureFlag.label));
        primaryElement.appendChild(switchElement);
        detailElement.appendChild(createElement('span', 'featureFlagDescription', featureFlag.description));
        detailElement.appendChild(createElement('span', 'featureFlagDefault', featureFlag.isEnabledByDefault ? RECIPE_COCKPIT_FEATURE_FLAGS_DEFAULT_ON_NOTE : RECIPE_COCKPIT_FEATURE_FLAGS_DEFAULT_OFF_NOTE));
        if (isShowingFlagIds) {
            detailElement.appendChild(createElement('span', 'featureFlagId', RECIPE_COCKPIT_FEATURE_FLAGS_ID_PREFIX + featureFlag.flagId));
        }
        rowElement.appendChild(primaryElement);
        rowElement.appendChild(detailElement);
        (flagListElement as HTMLElement).appendChild(rowElement);

        if (flagIndex === focusedFlagIndex) { switchElement.focus(); }

    });

    resetElement.disabled = enabledByIndex.every(function (isEnabled, flagIndex) {
        return isEnabled === RECIPE_COCKPIT_FEATURE_FLAGS[flagIndex].isEnabledByDefault;
    });
    // A CONFIRMED RESET DISABLES THE BUTTON THE CONFIRMATION GAVE FOCUS BACK TO, SO FOCUS MOVES TO BACK
    if (isResetAsked && resetElement.disabled && backElement) { backElement.focus(); }
    isResetAsked = false;

}

function setPageOpen(isOpen: boolean, isReturningToPlace = true): void {

    if (!cockpitFeatureFlagsElement) { return; }

    if (isOpen) { scrollYBeforeOpen = typeof window.scrollY === 'number' ? window.scrollY : 0; }

    isPageOpen = isOpen;
    setShown(cockpitBodyElement, !isOpen);
    setShown(cockpitFeatureFlagsElement, isOpen);
    drawFeatureFlagsButton(enabledByIndex, isPageOpen);

    if (isOpen) {
        window.scrollTo(0, 0);
        if (backElement) { backElement.focus(); }
    } else if (isReturningToPlace) {
        window.scrollTo(0, scrollYBeforeOpen);
        focusFeatureFlagsButton();
    }

}
