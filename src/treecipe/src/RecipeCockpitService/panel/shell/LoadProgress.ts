import { createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_LOAD_NOTES, RECIPE_COCKPIT_LOAD_RING_LABEL, type RecipeCockpitLoadKind } from '../../RecipeCockpitLoadProgressConstants';
import { cockpitBodyElement, loadStatusElement } from '../RecipeCockpitPanelConnection';

/*
    The loading section (#836): a ring that turns while a run loads, the step the host is on with its
    count where there is one, and what the reader can do meanwhile. While another run is opening, the
    cards on screen are dimmed and inert except the run picker, so they cannot be taken for the new
    run's. The ring is CSS alone and turns on the compositor, so drawing the cards does not stop it.
*/

interface ILoadProgressView {
    ringElement: HTMLElement;
    statusElement: HTMLElement;
    countElement: HTMLElement;
    noteElement: HTMLElement;
}

let loadProgressView: ILoadProgressView | null = null;
let replacedElements: HTMLElement[] = [];

// THE HELP SAYS NOTHING OF A RUN, SO IT CAN BE READ WHILE ONE OPENS
const NOT_REPLACED_CLASS_NAMES = ['helpSection'];

// BUILT ONCE AND WRITTEN INTO AFTER: A RING OR A LIVE REGION BUILT AGAIN PER STEP WOULD START OVER, AND NOT BE READ OUT
export function startLoadProgress(): void {

    if (!loadStatusElement) { return; }

    const connectingText = loadStatusElement.textContent || '';
    const ringElement = createElement('span', 'dataOrgSpinner loadProgressRing');
    const textElement = createElement('div', 'loadProgressText');
    const statusElement = createElement('span', 'loadProgressStatus', connectingText);
    const countElement = createElement('span', 'loadProgressCount hidden');
    const noteElement = createElement('div', 'loadProgressNote hidden');

    ringElement.setAttribute('role', 'progressbar');
    ringElement.setAttribute('aria-label', RECIPE_COCKPIT_LOAD_RING_LABEL);
    ringElement.setAttribute('aria-busy', 'true');
    // THE COUNT IS LEFT OUT OF THE LIVE REGION: A SCREEN READER HEARS EACH STEP, NOT EVERY RECIPE, AND READS THE COUNT ON THE RING
    statusElement.setAttribute('role', 'status');

    loadStatusElement.textContent = '';
    textElement.appendChild(statusElement);
    textElement.appendChild(countElement);
    textElement.appendChild(noteElement);
    loadStatusElement.appendChild(ringElement);
    loadStatusElement.appendChild(textElement);
    loadProgressView = { ringElement: ringElement, statusElement: statusElement, countElement: countElement, noteElement: noteElement };

}

function setTextWhenChanged(element: HTMLElement, text: string): void {
    if (element.textContent !== text) { element.textContent = text; }
    setShown(element, text !== '');
}

function isLoadKind(candidate: unknown): candidate is RecipeCockpitLoadKind {
    return candidate === 'open' || candidate === 'switch' || candidate === 'reload';
}

interface ICountedStep {
    doneCount: number;
    totalCount: number;
}

function readStepCount(hostMessage: Record<string, unknown>): ICountedStep | null {
    return typeof hostMessage.doneCount === 'number' && typeof hostMessage.totalCount === 'number'
        ? { doneCount: hostMessage.doneCount, totalCount: hostMessage.totalCount }
        : null;
}

function drawRingCount(ringElement: HTMLElement, stepCount: ICountedStep | null): void {

    if (!stepCount) {
        ['aria-valuemin', 'aria-valuenow', 'aria-valuemax'].forEach(function (attributeName) { ringElement.removeAttribute(attributeName); });
        return;
    }

    ringElement.setAttribute('aria-valuemin', '0');
    ringElement.setAttribute('aria-valuenow', String(stepCount.doneCount));
    ringElement.setAttribute('aria-valuemax', String(stepCount.totalCount));

}

export function renderLoadPhase(hostMessage: Record<string, unknown>, runPickerElement: HTMLElement | null): void {

    if (!hostMessage.message) {
        endLoadProgress();
        return;
    }

    if (!loadStatusElement || !loadProgressView) { return; }

    const loadKind = isLoadKind(hostMessage.loadKind) ? hostMessage.loadKind : 'open';
    const stepCount = readStepCount(hostMessage);
    const openingText = typeof hostMessage.runLabel === 'string' && hostMessage.runLabel ? 'Opening ' + hostMessage.runLabel + '. ' : '';

    loadStatusElement.classList.remove('failed');
    setShown(loadStatusElement, true);
    setShown(loadProgressView.ringElement, true);
    drawRingCount(loadProgressView.ringElement, stepCount);
    setTextWhenChanged(loadProgressView.statusElement, openingText + String(hostMessage.message));
    setTextWhenChanged(loadProgressView.countElement, stepCount ? ', ' + stepCount.doneCount + ' of ' + stepCount.totalCount : '');
    setTextWhenChanged(loadProgressView.noteElement, RECIPE_COCKPIT_LOAD_NOTES[loadKind]);

    if (loadKind !== 'switch') {
        releaseReplacedRun();
    } else if (replacedElements.length === 0) {
        holdReplacedRun(runPickerElement);
    }

}

export function endLoadProgress(): void {

    releaseReplacedRun();
    if (loadStatusElement) { setShown(loadStatusElement, false); }

}

export function failLoadProgress(failureMessage: unknown): void {

    releaseReplacedRun();
    if (!loadStatusElement || !loadProgressView) { return; }

    setShown(loadProgressView.ringElement, false);
    setTextWhenChanged(loadProgressView.statusElement, String(failureMessage));
    setTextWhenChanged(loadProgressView.countElement, '');
    setTextWhenChanged(loadProgressView.noteElement, '');
    loadStatusElement.classList.add('failed');
    setShown(loadStatusElement, true);

}

// EVERYTHING IN THE BODY BUT THE RUN PICKER: AT EACH LEVEL FROM IT UP TO THE BODY, ITS NEIGHBOURS
function holdReplacedRun(runPickerElement: HTMLElement | null): void {

    let keptElement: Element | null = runPickerElement;
    let levelElement: Element | null = runPickerElement ? runPickerElement.parentNode as Element | null : cockpitBodyElement;

    while (levelElement) {
        Array.from(levelElement.children).forEach(function (childElement) {
            if (childElement !== keptElement && !NOT_REPLACED_CLASS_NAMES.some(function (className) { return childElement.classList.contains(className); })) {
                replacedElements.push(childElement as HTMLElement);
            }
        });
        if (levelElement === cockpitBodyElement) { break; }
        keptElement = levelElement;
        levelElement = levelElement.parentNode as Element | null;
    }

    replacedElements.forEach(function (replacedElement) {
        replacedElement.classList.add('runBeingReplaced');
        replacedElement.setAttribute('inert', '');
    });
    cockpitBodyElement.setAttribute('aria-busy', 'true');

}

function releaseReplacedRun(): void {

    replacedElements.forEach(function (replacedElement) {
        replacedElement.classList.remove('runBeingReplaced');
        replacedElement.removeAttribute('inert');
    });
    replacedElements = [];
    cockpitBodyElement.removeAttribute('aria-busy');

}
