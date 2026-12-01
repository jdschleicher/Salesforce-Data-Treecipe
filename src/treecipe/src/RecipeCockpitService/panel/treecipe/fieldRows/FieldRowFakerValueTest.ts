import { createFakerSampleButton } from '../../../../CockpitKit/panel/CockpitGlyphPanel';
import { createElement, setShown } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_FAKER_VALUE_EXAMPLE_PREFIX,
    RECIPE_COCKPIT_FAKER_VALUE_TEST_BUSY_TITLE,
    RECIPE_COCKPIT_FAKER_VALUE_TEST_LABEL_PREFIX,
    RECIPE_COCKPIT_FAKER_VALUE_TEST_TITLE
} from '../../../RecipeCockpitFieldRowsConstants';
import { RecipeCockpitFakerValueExample } from '../../../RecipeCockpitFakerValueExample';
import { vscodeApi as cockpitVscodeApi } from '../../RecipeCockpitPanelConnection';
import { hasOwnKey } from '../../RecipeCockpitOwnKey';
import { renderedSequence } from '../../shell/PanelRender';
import type { ITreeFieldState, ITreeObjectState } from '../fieldEditor/FieldEditorTypes';

/*
    "Test faker value" (#718): a button at the right end of a field row's header, after its markers
    and before ↗ yml (#747). It posts the row's names only; the host runs the expression the row
    shows and answers fakerValueExample, which draws "Example: <value>" under the expression with
    textContent, replacing the last one. The
    button is drawn only where RecipeCockpitFakerValueExample's rules hold. A saved expression edit
    (#739) keeps it, and a click runs the edit; a literal fixed value hides it.
*/

export interface ITestFakerValueMessage {
    command: 'testFakerValue';
    treeKey: string;
    objectApiName: string;
    fieldApiName: string;
    nickname?: string;
}

export interface IFakerValueExampleMessage {
    renderSequence: unknown;
    treeKey: unknown;
    objectApiName: unknown;
    nickname?: unknown;
    fieldApiName: unknown;
    exampleText?: unknown;
}

const vscodeApi: { postMessage(message: ITestFakerValueMessage): void } = cockpitVscodeApi;

// THE SAVED EDIT EACH BUTTON'S ROW SHOWS NOW (null FOR NONE): AN EXAMPLE OR LATE ANSWER FOR ANOTHER VALUE IS NOT THIS ONE'S
const shownEditByButton = new WeakMap<HTMLButtonElement, string | null>();

// THE ROWS WAITING FOR AN ANSWER, BY THE NAMES THEY POSTED; KEYED BY NAMES FROM DISK, SO NO PROTOTYPE
let pendingExampleRowsByKey: Record<string, Array<(exampleText: string | undefined) => void>> = Object.create(null);

function buildExampleKey(treeKey: unknown, objectApiName: unknown, nickname: unknown, fieldApiName: unknown): string {
    return JSON.stringify([treeKey, objectApiName, nickname || '', fieldApiName]);
}

// WHAT THE BUTTON READS OF A ROW: A TREECIPE TAB ROW, OR A ROW OF THE ADAPTER'S GENERATE NEW RECORDS (#748), WHICH RUNS THE SAME TREE FIELD
export interface IFakerValueTestObject {
    tree: { treeKey: string };
    object: { objectApiName: string; nickname?: string };
    canSelectFields?: boolean;
}

export interface IFakerValueTestField {
    field: { fieldApiName: string; lineNumber?: number; recipeValue?: string; controllingField?: string };
}

export function canTestFakerValue(treeObjectState: IFakerValueTestObject, fieldState: IFakerValueTestField, savedEditValue?: string): boolean {

    const field = fieldState.field;

    return !!treeObjectState.canSelectFields && !!field.lineNumber && typeof field.recipeValue === 'string'
        && RecipeCockpitFakerValueExample.findNoExampleReason({
            objectApiName: treeObjectState.object.objectApiName,
            fieldApiName: field.fieldApiName,
            recipeValue: field.recipeValue,
            controllingField: field.controllingField,
            savedEditValue: savedEditValue
        }) === undefined;

}

// THE BUTTON FOR THE ROW'S HEADER AND THE LINE UNDER ITS EXPRESSION; THE CALLER PLACES BOTH
export function buildFakerValueTestElements(treeObjectState: IFakerValueTestObject, fieldState: IFakerValueTestField): { buttonElement: HTMLButtonElement; exampleElement: HTMLElement } {

    const tree = treeObjectState.tree;
    const object = treeObjectState.object;
    const field = fieldState.field;
    const buttonElement = createFakerSampleButton('fakerValueTest');
    const exampleElement = createElement('div', 'fakerValueExample muted hidden');

    buttonElement.setAttribute('aria-label', RECIPE_COCKPIT_FAKER_VALUE_TEST_LABEL_PREFIX + object.objectApiName + '.' + field.fieldApiName);
    buttonElement.setAttribute('title', RECIPE_COCKPIT_FAKER_VALUE_TEST_TITLE);
    exampleElement.setAttribute('aria-live', 'polite');

    const setBusy = function (isBusy: boolean): void {
        buttonElement.disabled = isBusy;
        buttonElement.setAttribute('aria-busy', isBusy ? 'true' : 'false');
        buttonElement.setAttribute('title', isBusy ? RECIPE_COCKPIT_FAKER_VALUE_TEST_BUSY_TITLE : RECIPE_COCKPIT_FAKER_VALUE_TEST_TITLE);
    };

    buttonElement.addEventListener('click', function () {

        if (buttonElement.disabled) { return; }

        const askedEdit = shownEditByButton.get(buttonElement) ?? null;
        const exampleKey = buildExampleKey(tree.treeKey, object.objectApiName, object.nickname, field.fieldApiName);
        // A RUN FOR THE SAME FIELD IS ALREADY ASKED (THE TREECIPE TAB'S ROW AND THE ADAPTER'S, #748): THIS ROW WAITS FOR ITS ANSWER RATHER THAN ASKING AGAIN,
        // SINCE THE HOST REFUSES A SECOND RUN WITH AN EMPTY ANSWER THAT WOULD CLEAR BOTH ROWS (#757 review)
        const isAlreadyAsked = hasOwnKey(pendingExampleRowsByKey, exampleKey);
        if (!isAlreadyAsked) { pendingExampleRowsByKey[exampleKey] = []; }
        pendingExampleRowsByKey[exampleKey].push(function (exampleText) {
            setBusy(false);
            if (exampleText === undefined || ( shownEditByButton.get(buttonElement) ?? null ) !== askedEdit) { return; }
            exampleElement.textContent = RECIPE_COCKPIT_FAKER_VALUE_EXAMPLE_PREFIX + exampleText;
            setShown(exampleElement, true);
        });

        setBusy(true);
        if (isAlreadyAsked) { return; }
        const message: ITestFakerValueMessage = { command: 'testFakerValue', treeKey: tree.treeKey, objectApiName: object.objectApiName, fieldApiName: field.fieldApiName };
        if (object.nickname) { message.nickname = object.nickname; }
        vscodeApi.postMessage(message);

    });

    return { buttonElement: buttonElement, exampleElement: exampleElement };

}

// THE ROW'S SAVED EDIT, OR null: THE BUTTON SHOWS WHERE THE RULES HOLD FOR IT, AND AN EXAMPLE OF THE VALUE SHOWN BEFORE IS CLEARED
export function drawFakerValueTestForEdit(treeObjectState: ITreeObjectState, fieldState: ITreeFieldState, savedEditValue: string | null): void {

    const buttonElement = fieldState.fakerValueTestElement;
    if (!buttonElement) { return; }

    setShown(buttonElement, canTestFakerValue(treeObjectState, fieldState, savedEditValue ?? undefined));

    if (( shownEditByButton.get(buttonElement) ?? null ) !== savedEditValue && fieldState.fakerValueExampleElement) {
        fieldState.fakerValueExampleElement.textContent = '';
        setShown(fieldState.fakerValueExampleElement, false);
    }
    shownEditByButton.set(buttonElement, savedEditValue);

}

// A NEW MODEL DRAWS NEW ROWS, SO AN ANSWER FOR THE OLD ONES HAS NOWHERE TO GO
export function resetFakerValueExampleRequests(): void {
    pendingExampleRowsByKey = Object.create(null);
}

// DRAWN ONLY INTO A ROW OF THE MODEL ON SCREEN THAT ASKED
export function renderFakerValueExample(exampleMessage: IFakerValueExampleMessage): void {

    if (exampleMessage.renderSequence !== renderedSequence) { return; }

    const exampleKey = buildExampleKey(exampleMessage.treeKey, exampleMessage.objectApiName, exampleMessage.nickname, exampleMessage.fieldApiName);
    if (!hasOwnKey(pendingExampleRowsByKey, exampleKey)) { return; }

    const answerRows = pendingExampleRowsByKey[exampleKey];
    delete pendingExampleRowsByKey[exampleKey];
    const exampleText = typeof exampleMessage.exampleText === 'string' ? exampleMessage.exampleText : undefined;
    answerRows.forEach(function (answerRow) { answerRow(exampleText); });

}
