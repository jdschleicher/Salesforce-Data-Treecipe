import { createElement, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    PrerequisiteStepsText,
    RECIPE_COCKPIT_UPDATER_PREREQUISITE_UNDER_LABEL,
    RECIPE_COCKPIT_UPDATER_PREREQUISITE_UNDER_NONE_LABEL,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_COUNT_NOTE,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_HEADING,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_NOTE
} from '../../RecipeCockpitAdapterConstants';
import { RecipeCockpitNewRecordPrerequisites } from '../../RecipeCockpitNewRecordPrerequisites';
import type {
    INewRecordPrerequisiteChain,
    INewRecordPrerequisiteObject,
    INewRecordPrerequisiteStep,
    INewRecordStepChoice,
    NewRecordLookupSource
} from '../../RecipeCockpitNewRecordPrerequisites';
import { drawUpdaterLoadButtons } from './AdapterLoadAndUpdate';
import { buildLookupSourceRow, countChosenRecords, describeLookupOffersDrawn, listBlockedReasons } from './AdapterLookupSources';
import type { IAdapterPrerequisiteStepsState, IAdapterTreeState } from './AdapterTypes';
import { hasOwnKey } from '../RecipeCockpitOwnKey';
import { runLocks } from '../RecipeCockpitRunLocks';

/*
    "Created first" (#751, #838): one bordered row per object Generate records creates before the
    object generated, parents first. Each row has its own Under -- the lookup its count is per
    record of -- its own Parents rows (AdapterLookupSources, as the object generated has), its count
    and the records that count makes, and under the rows the total for the whole run. What the
    chain is, which sources a lookup offers, and how many records each count makes are the rule's
    (RecipeCockpitNewRecordPrerequisites), which the host runs again on Generate records, so the
    panel offers only what the host would accept.
*/

const COUNT_TEXT_PATTERN = /^[1-9][0-9]*$/;

export function buildPrerequisiteSteps(objectApiName: string): IAdapterPrerequisiteStepsState {
    const element = createElement('div', 'updaterPrerequisites hidden');
    element.setAttribute('role', 'group');
    element.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_PREREQUISITES_HEADING + ', before ' + objectApiName);
    return {
        element: element,
        totalElement: createElement('div', 'updaterPrerequisitesTotal'),
        controlElements: [],
        stepChoices: Object.create(null),
        countTexts: Object.create(null),
        totalTextElements: Object.create(null),
        drawnKey: '',
        redrawTotals: function () { /* SET BY EACH DRAW */ }
    };
}

// WHAT THE RULE IS HANDED: EACH OBJECT'S Under AND SOURCES, WITH HOW MANY RECORDS THE HOST HOLDS AS CHOSEN FOR ITS LOOKUPS
export function readStepChoices(treeState: IAdapterTreeState, stepsState: IAdapterPrerequisiteStepsState): Record<string, INewRecordStepChoice> {
    const stepChoices: Record<string, INewRecordStepChoice> = Object.create(null);
    Object.keys(stepsState.stepChoices).forEach(function (objectApiName) {
        stepChoices[objectApiName] = { ...stepsState.stepChoices[objectApiName], chosenRecordCounts: countChosenRecords(treeState, objectApiName) };
    });
    return stepChoices;
}

// WHAT Generate records POSTS: FOR EACH OBJECT THE CHAIN CREATES FIRST, ONLY THE Under AND SOURCES ITS STEP OFFERS NOW. THE ROUTER REFUSES ANY OTHER
export function listPostedStepChoices(stepsState: IAdapterPrerequisiteStepsState, prerequisites: readonly INewRecordPrerequisiteStep[]): Record<string, { underLookupFieldApiName?: string; lookupSources: Record<string, NewRecordLookupSource> }> {
    const postedChoices: Record<string, { underLookupFieldApiName?: string; lookupSources: Record<string, NewRecordLookupSource> }> = {};
    prerequisites.forEach(function (prerequisite) {
        if (!hasOwnKey(stepsState.stepChoices, prerequisite.objectApiName)) { return; }
        const stepChoice = stepsState.stepChoices[prerequisite.objectApiName];
        const lookupOffers = prerequisite.lookupOffers || [];
        const lookupSources: Record<string, NewRecordLookupSource> = {};
        Object.keys(stepChoice.lookupSources).forEach(function (fieldApiName) {
            const source = stepChoice.lookupSources[fieldApiName];
            if (lookupOffers.some(function (lookupOffer) { return lookupOffer.fieldApiName === fieldApiName && lookupOffer.sources.indexOf(source) !== -1; })) { lookupSources[fieldApiName] = source; }
        });
        const underLookupFieldApiName = stepChoice.underLookupFieldApiName;
        const isUnderOffered = underLookupFieldApiName !== undefined && lookupOffers.some(function (lookupOffer) { return lookupOffer.fieldApiName === underLookupFieldApiName; });
        postedChoices[prerequisite.objectApiName] = isUnderOffered ? { underLookupFieldApiName: underLookupFieldApiName, lookupSources: lookupSources } : { lookupSources: lookupSources };
    });
    return postedChoices;
}

function readCountText(stepsState: IAdapterPrerequisiteStepsState, objectApiName: string): string {
    return (hasOwnKey(stepsState.countTexts, objectApiName) ? stepsState.countTexts[objectApiName] : '1').trim();
}

// A COUNT AS TYPED, OR undefined FOR ONE THAT IS NOT A WHOLE NUMBER OF ONE OR MORE
export function readCount(countText: string): number | undefined {
    const trimmedText = countText.trim();
    return COUNT_TEXT_PATTERN.test(trimmedText) && Number.isSafeInteger(Number(trimmedText)) ? Number(trimmedText) : undefined;
}

// EACH OBJECT CREATED FIRST WITH THE COUNT TYPED FOR IT, PARENTS FIRST, OR WHY ONE CANNOT BE POSTED
export function readPrerequisiteCounts(stepsState: IAdapterPrerequisiteStepsState, prerequisites: readonly INewRecordPrerequisiteStep[]): { counts: Array<{ objectApiName: string; countPerParent: number }>; refusalText: string } {
    const counts: Array<{ objectApiName: string; countPerParent: number }> = [];
    for (let prerequisiteIndex = 0; prerequisiteIndex < prerequisites.length; prerequisiteIndex++) {
        const objectApiName = prerequisites[prerequisiteIndex].objectApiName;
        const countPerParent = readCount(readCountText(stepsState, objectApiName));
        if (countPerParent === undefined) { return { counts: [], refusalText: 'The count of ' + objectApiName + ' records to create first must be a whole number of one or more.' }; }
        counts.push({ objectApiName: objectApiName, countPerParent: countPerParent });
    }
    return { counts: counts, refusalText: '' };
}

/*
    The block, redrawn only when the steps, the rule a choice broke, or a step's chosen records or
    search change, so a count or search being typed is not replaced. A chain a rule stops still
    lists the steps it reached (blockedSteps), so the choice that broke it can be changed back on
    its own row. The totals are rewritten on every redraw and as a count is typed.
*/
export function drawPrerequisiteSteps(treeState: IAdapterTreeState, stepsState: IAdapterPrerequisiteStepsState, chain: INewRecordPrerequisiteChain | undefined,
                                      drawOptions: { objectApiName: string; objects: readonly INewRecordPrerequisiteObject[]; readObjectCountText: () => string; requestGenerate: () => void }): void {

    const steps = chain ? (chain.blocker ? chain.blockedSteps || [] : chain.prerequisites) : [];
    const element = stepsState.element;
    setShown(element, steps.length > 0);

    const drawnKey = JSON.stringify([steps, chain && chain.blocker ? chain.blocker : null,
        steps.map(function (step) { return describeLookupOffersDrawn(treeState, step.objectApiName, step.lookupOffers || []); })]);

    if (drawnKey !== stepsState.drawnKey) {

        stepsState.drawnKey = drawnKey;
        stepsState.controlElements = [];
        stepsState.totalTextElements = Object.create(null);
        element.textContent = '';

        if (steps.length > 0) {
            element.appendChild(createElement('div', 'updaterPrerequisitesHeading', RECIPE_COCKPIT_UPDATER_PREREQUISITES_HEADING));
            element.appendChild(createElement('div', 'updaterPrerequisitesNote muted',
                RecipeCockpitNewRecordPrerequisites.describeChain(drawOptions.objectApiName, steps) + ' ' + RECIPE_COCKPIT_UPDATER_PREREQUISITES_NOTE));
            const boxElement = createElement('div', 'treeFieldsBox updaterPrerequisitesBox');
            steps.forEach(function (step) { boxElement.appendChild(buildStepRow(treeState, stepsState, step, chain, drawOptions)); });
            element.appendChild(boxElement);
            element.appendChild(stepsState.totalElement);
        }

    }

    stepsState.redrawTotals = function () { drawStepTotals(stepsState, chain, drawOptions); };
    stepsState.redrawTotals();

    const isHeld = runLocks.updaterLoadRunningTreeKey !== null;
    stepsState.controlElements.forEach(function (controlElement) { controlElement.disabled = isHeld; });

}

function buildStepRow(treeState: IAdapterTreeState, stepsState: IAdapterPrerequisiteStepsState, step: INewRecordPrerequisiteStep, chain: INewRecordPrerequisiteChain | undefined,
                      drawOptions: { requestGenerate: () => void }): HTMLElement {

    const objectApiName = step.objectApiName;
    if (!hasOwnKey(stepsState.stepChoices, objectApiName)) { stepsState.stepChoices[objectApiName] = { lookupSources: Object.create(null) }; }
    const stepChoice = stepsState.stepChoices[objectApiName];
    const lookupOffers = step.lookupOffers || [];
    const rowElement = createElement('div', 'treeField updaterPrerequisite');

    // LINE 1: THE OBJECT, WHAT THE LOAD HAS OF IT, ITS COUNT AND THE RECORDS THAT COUNT MAKES
    const lineElement = createElement('div', 'updaterPrerequisiteLine');
    const countLabel = RecipeCockpitNewRecordPrerequisites.describeStepCount(step);
    const countInputElement = createElement('input', 'adapterChildCountInput updaterPrerequisiteCountInput');
    countInputElement.setAttribute('type', 'text');
    countInputElement.setAttribute('inputmode', 'numeric');
    countInputElement.setAttribute('maxlength', '6');
    countInputElement.setAttribute('aria-label', countLabel);
    countInputElement.setAttribute('data-object-api-name', objectApiName);
    countInputElement.value = hasOwnKey(stepsState.countTexts, objectApiName) ? stepsState.countTexts[objectApiName] : '1';
    countInputElement.addEventListener('input', function () {
        stepsState.countTexts[objectApiName] = countInputElement.value;
        stepsState.redrawTotals();
    });
    countInputElement.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); drawOptions.requestGenerate(); }
    });
    stepsState.controlElements.push(countInputElement);
    const totalTextElement = createElement('span', 'updaterPrerequisiteTotal muted');
    stepsState.totalTextElements[objectApiName] = totalTextElement;
    lineElement.appendChild(createElement('span', 'updaterPrerequisiteName', objectApiName));
    lineElement.appendChild(createElement('span', 'updaterPrerequisiteState muted', RecipeCockpitNewRecordPrerequisites.describeLoadState(step.loadState)));
    lineElement.appendChild(createElement('span', 'adapterChildCountText', 'Create'));
    lineElement.appendChild(countInputElement);
    lineElement.appendChild(createElement('span', 'adapterChildCountText', countLabel));
    lineElement.appendChild(totalTextElement);
    rowElement.appendChild(lineElement);

    if (lookupOffers.length > 0) {
        rowElement.appendChild(buildUnderLine(stepsState, step));
        const parentsElement = createElement('div', 'treeFieldsBox updaterLookupSourcesBox updaterPrerequisiteParents');
        parentsElement.setAttribute('role', 'group');
        parentsElement.setAttribute('aria-label', 'Parents of new ' + objectApiName + ' records');
        const blockedReasons = listBlockedReasons(chain, objectApiName);
        lookupOffers.forEach(function (lookupOffer) {
            parentsElement.appendChild(buildLookupSourceRow(treeState, objectApiName, lookupOffer, stepChoice.lookupSources, stepsState.controlElements,
                hasOwnKey(blockedReasons, lookupOffer.fieldApiName) ? blockedReasons[lookupOffer.fieldApiName] : ''));
        });
        rowElement.appendChild(parentsElement);
    }

    // A RULE BROKEN ON A LOOKUP NO Parents ROW OFFERS (ONE WITH NO OBJECT TO POINT AT) IS SAID ON THE STEP ITSELF
    const blocker = chain ? chain.blocker : undefined;
    if (blocker && blocker.objectApiName === objectApiName && !lookupOffers.some(function (lookupOffer) { return lookupOffer.fieldApiName === blocker.fieldApiName; })) {
        const reasonElement = createElement('div', 'updaterPrerequisiteReason adapterChildRefusal', blocker.reason);
        reasonElement.setAttribute('role', 'alert');
        rowElement.appendChild(reasonElement);
    }

    return rowElement;

}

// Under: THE LOOKUP THE STEP'S COUNT IS PER RECORD OF, AMONG THOSE IT OFFERS; "No parent" ONLY WHILE NO LOOKUP OF IT IS NEEDED
function buildUnderLine(stepsState: IAdapterPrerequisiteStepsState, step: INewRecordPrerequisiteStep): HTMLElement {

    const objectApiName = step.objectApiName;
    const stepChoice = stepsState.stepChoices[objectApiName];
    const lookupOffers = step.lookupOffers || [];
    const pickedUnder = stepChoice.underLookupFieldApiName;
    const selectedValue = pickedUnder !== undefined && lookupOffers.some(function (lookupOffer) { return lookupOffer.fieldApiName === pickedUnder; })
        ? pickedUnder
        : step.primaryLookupFieldApiName || '';
    const underLineElement = createElement('div', 'updaterPrerequisiteUnder');
    const selectElement = createElement('select', 'updaterLookupSourceSelect updaterPrerequisiteUnderSelect');
    selectElement.setAttribute('aria-label', RECIPE_COCKPIT_UPDATER_PREREQUISITE_UNDER_LABEL + ': the lookup new ' + objectApiName + ' records are counted per record of');
    const options = lookupOffers.map(function (lookupOffer) { return { value: lookupOffer.fieldApiName, label: lookupOffer.fieldApiName + ' → ' + lookupOffer.parentObjectApiName }; });
    if (selectedValue === '') { options.unshift({ value: '', label: RECIPE_COCKPIT_UPDATER_PREREQUISITE_UNDER_NONE_LABEL }); }
    options.forEach(function (option) {
        const optionElement = createElement('option', '', option.label);
        optionElement.value = option.value;
        optionElement.selected = option.value === selectedValue;
        selectElement.appendChild(optionElement);
    });
    selectElement.addEventListener('change', function () {
        if (selectElement.value === '') { delete stepChoice.underLookupFieldApiName; } else { stepChoice.underLookupFieldApiName = selectElement.value; }
        drawUpdaterLoadButtons();
    });
    stepsState.controlElements.push(selectElement);
    underLineElement.appendChild(createElement('span', 'adapterChildCountText', RECIPE_COCKPIT_UPDATER_PREREQUISITE_UNDER_LABEL));
    underLineElement.appendChild(selectElement);
    return underLineElement;

}

// EACH STEP'S "= 6 records" AND THE RUN'S TOTAL, FROM THE COUNTS AS TYPED; NONE WHILE A RULE STOPS THE CHAIN OR A COUNT IS NO WHOLE NUMBER
function drawStepTotals(stepsState: IAdapterPrerequisiteStepsState, chain: INewRecordPrerequisiteChain | undefined,
                        drawOptions: { objectApiName: string; objects: readonly INewRecordPrerequisiteObject[]; readObjectCountText: () => string }): void {

    const prerequisites = chain && !chain.blocker ? chain.prerequisites : [];
    const countsByObjectApiName = new Map<string, number>();
    prerequisites.forEach(function (prerequisite) {
        const countPerParent = readCount(readCountText(stepsState, prerequisite.objectApiName));
        if (countPerParent !== undefined) { countsByObjectApiName.set(prerequisite.objectApiName, countPerParent); }
    });
    const objectCount = readCount(drawOptions.readObjectCountText());
    if (objectCount !== undefined) { countsByObjectApiName.set(drawOptions.objectApiName, objectCount); }
    const stepCounts = chain && prerequisites.length > 0
        ? RecipeCockpitNewRecordPrerequisites.planRecordCounts(RecipeCockpitNewRecordPrerequisites.listSteps(drawOptions.objectApiName, chain), drawOptions.objects, countsByObjectApiName)
        : undefined;

    Object.keys(stepsState.totalTextElements).forEach(function (objectApiName) {
        const stepCount = stepCounts ? stepCounts.find(function (candidateCount) { return candidateCount.objectApiName === objectApiName; }) : undefined;
        stepsState.totalTextElements[objectApiName].textContent = stepCount ? PrerequisiteStepsText.describeStepTotal(stepCount.recordCount) : '';
    });
    stepsState.totalElement.textContent = stepCounts ? PrerequisiteStepsText.describeRunTotal(stepCounts) : prerequisites.length > 0 ? RECIPE_COCKPIT_UPDATER_PREREQUISITES_COUNT_NOTE : '';
    setShown(stepsState.totalElement, prerequisites.length > 0);

}
