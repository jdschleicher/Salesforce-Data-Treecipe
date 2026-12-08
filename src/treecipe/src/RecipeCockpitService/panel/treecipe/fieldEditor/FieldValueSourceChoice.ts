import { createButton, createElement, focusElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import type { RecipeFakerBackend } from '../../../../RecipeFakerCatalog/RecipeFakerCatalog';
import {
    RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL,
    RECIPE_COCKPIT_VALUE_SOURCE_FAKER_TITLE,
    RECIPE_COCKPIT_VALUE_SOURCE_GROUP_LABEL_PREFIX,
    RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL,
    RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_TITLE,
    RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_PREFIX,
    RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_SUFFIX
} from '../../../RecipeCockpitTreecipeFieldEditorConstants';
import { closeFakerPicker, isFakerPickerOpenFor, toggleFakerPicker } from '../fakerPicker/FakerPicker';
import type { IFakerPickerField } from '../fakerPicker/FakerPicker';
import { isExpressionValue } from '../fieldRows/FieldRowFixedValue';

/*
    ✎'s first question (#808): "Hard-coded value" or "Faker function", above the editor's one box,
    in every editor -- the Treecipe tab's, the Adapter's Generate new records and record table
    cells, and the Branches tab's field rows. Faker function opens the "Faker?" list (#734) inside
    the editor; a pick fills the box, where the expression can be fine-tuned before Save. Each
    choice keeps its own text while the editor is open. Nothing is posted here: the editor that
    holds the box saves it, and the host checks it, as it checks anything typed.
*/

export type FieldValueSource = 'hardCoded' | 'faker';

export interface IFieldValueSourceFakerList {
    pickerField: IFakerPickerField;
    backend: RecipeFakerBackend;
    exampleSurface?: 'treecipe' | 'adapter';
}

export interface IFieldValueSourceChoiceOptions {
    fieldDisplayName: string;
    fieldType: string;
    // null WHEN NO CATALOG ENTRY FITS THE FIELD OR ITS BACKEND IS UNKNOWN: NO CHOICE, ONLY A NOTE, AND THE BOX AS ✎'S WAS
    fakerList: IFieldValueSourceFakerList | null;
    valueElement: HTMLInputElement;
    // THE BOX STARTS FROM A VALUE THE READER SAVED (AN EDIT, A RECORD'S CELL), NOT FROM THE RECIPE'S LINES: NEVER A TODO, ALWAYS KEPT
    isStartTextHeld: boolean;
    onSourceChange: () => void;
    onPick?: (expression: string, entryId: string) => void;
}

export interface IFieldValueSourceChoice {
    element: HTMLElement;
    readSource(): FieldValueSource;
    // THE KEYBOARD'S FIRST STOP: THE LIST, FOR A FIELD WITH NOTHING TO FINE-TUNE YET, ELSE THE BOX
    start(): void;
    // THE EDITOR IS CLOSING: ITS LIST GOES WITH IT
    close(): void;
}

/*
    Where ✎ opens: a field holding a literal opens on Hard-coded value; one holding an expression,
    nothing, or the TODO Generate Treecipe wrote opens on Faker function -- when a function fits.
    Only the recipe's own lines can be a TODO: a saved "#FF0000" is a literal like any other.
*/
export function chooseStartingSource(startValue: string, hasFakerList: boolean, isStartTextHeld: boolean): FieldValueSource {

    if (!hasFakerList) { return 'hardCoded'; }

    const trimmedValue = startValue.trim();
    const isRecipeTodo = !isStartTextHeld && trimmedValue.charAt(0) === '#';

    return trimmedValue === '' || isRecipeTodo || isExpressionValue(trimmedValue) ? 'faker' : 'hardCoded';

}

export function buildFieldValueSourceChoice(options: IFieldValueSourceChoiceOptions): IFieldValueSourceChoice {

    const valueElement = options.valueElement;
    const fakerList = options.fakerList;
    let source = chooseStartingSource(String(valueElement.value), fakerList !== null, options.isStartTextHeld);

    const choiceElement = createElement('div', 'fieldValueSourceChoice');

    // ONE CHOICE IS NO CHOICE: THE BOX WORKS AS ✎'S ALWAYS DID, AND THE NOTE SAYS WHY THERE IS NO LIST
    if (!fakerList) {
        choiceElement.appendChild(createElement('div', 'fieldValueSourceNote muted',
            RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_PREFIX + options.fieldType + RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_SUFFIX));
        return {
            element: choiceElement,
            readSource: function () { return 'hardCoded'; },
            start: function () { focusElement(valueElement); },
            close: function () { /* NO LIST TO CLOSE */ }
        };
    }

    const buttonsElement = createElement('div', 'fieldValueSourceButtons');
    buttonsElement.setAttribute('role', 'group');
    buttonsElement.setAttribute('aria-label', RECIPE_COCKPIT_VALUE_SOURCE_GROUP_LABEL_PREFIX + options.fieldDisplayName);
    choiceElement.appendChild(buttonsElement);
    const hardCodedElement = buildSourceButton(RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL, RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_TITLE);
    buttonsElement.appendChild(hardCodedElement);
    const fakerElement = buildSourceButton(RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL, RECIPE_COCKPIT_VALUE_SOURCE_FAKER_TITLE);
    fakerElement.setAttribute('aria-expanded', 'false');
    buttonsElement.appendChild(fakerElement);

    // A TODO LINE IS NOT AN EXPRESSION TO FINE-TUNE: FAKER FUNCTION STARTS FROM AN EMPTY BOX
    const startText = String(valueElement.value);
    const textsBySource: Record<FieldValueSource, string> = {
        hardCoded: source === 'hardCoded' ? startText : '',
        faker: source === 'faker' && isExpressionValue(startText.trim()) ? startText : ''
    };
    valueElement.value = textsBySource[source];

    const drawSource = function (): void {
        drawPressed(hardCodedElement, source === 'hardCoded');
        drawPressed(fakerElement, source === 'faker');
    };
    const switchTo = function (nextSource: FieldValueSource): void {
        if (nextSource === source) { return; }
        textsBySource[source] = String(valueElement.value);
        source = nextSource;
        valueElement.value = textsBySource[source];
        drawSource();
        options.onSourceChange();
    };
    const toggleList = function (): void {
        toggleFakerPicker(choiceElement, null, {
            field: fakerList.pickerField,
            backend: fakerList.backend,
            openerElement: fakerElement,
            exampleSurface: fakerList.exampleSurface,
            onPick: function (expression, entryId) {
                switchTo('faker');
                valueElement.value = expression;
                options.onSourceChange();
                if (options.onPick) { options.onPick(expression, entryId); }
                focusElement(valueElement);
            }
        });
    };
    const closeList = function (): void {
        if (isFakerPickerOpenFor(fakerElement)) { closeFakerPicker(); }
    };

    hardCodedElement.addEventListener('click', function (event) {
        event.stopPropagation();
        closeList();
        switchTo('hardCoded');
        focusElement(valueElement);
    });
    fakerElement.addEventListener('click', function (event) {
        event.stopPropagation();
        switchTo('faker');
        toggleList();
    });
    drawSource();

    return {
        element: choiceElement,
        readSource: function () { return source; },
        start: function () {
            if (source === 'faker' && String(valueElement.value).trim() === '') { toggleList(); return; }
            focusElement(valueElement);
        },
        close: closeList
    };

}

function buildSourceButton(label: string, title: string): HTMLButtonElement {
    const buttonElement = createButton('secondary', 'fieldValueSource', label, 'compact');
    buttonElement.setAttribute('title', title);
    return buttonElement;
}

// THE CHOICE IN USE IS SAID BY aria-pressed AND A FILLED BUTTON, NEVER BY COLOUR ALONE
function drawPressed(buttonElement: HTMLButtonElement, isPressed: boolean): void {
    buttonElement.setAttribute('aria-pressed', isPressed ? 'true' : 'false');
    buttonElement.classList.remove(isPressed ? 'sdtButton-secondary' : 'sdtButton-primary');
    buttonElement.classList.add(isPressed ? 'sdtButton-primary' : 'sdtButton-secondary');
}
