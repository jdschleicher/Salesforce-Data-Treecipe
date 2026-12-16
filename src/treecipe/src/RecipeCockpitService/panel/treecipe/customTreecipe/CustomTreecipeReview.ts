import { createButton, createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_CUSTOM_TREECIPE_BACK_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_CONFIRM_SAVE_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_KEPT_WITHOUT_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_NAME_LABEL,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_NAME_PLACEHOLDER,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_CHANGED_HEADING,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_REMOVED_FIELDS_LABEL_PREFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_STATUS_LABELS,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_UNCHANGED_SUFFIX,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_SAVE_LABEL
} from '../../../RecipeCockpitCustomTreecipeConstants';
import {
    RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_INFIX,
    RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_SUFFIX
} from '../../../RecipeCockpitFieldRowsConstants';

/*
    The review "Save as new Treecipe" opens (#840), in place of the modal's list: where the new
    recipe goes, its optional name, totals, then every object that changes -- removed, kept
    without a parent, or with fields removed -- each opening to its removed fields, and the
    unchanged objects as one list that starts closed. It draws what the modal already holds and
    the host's last preview; Save posts the same removals, and the host plans and writes again.
*/

export type CustomTreecipeReviewStatus = keyof typeof RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_STATUS_LABELS;

export interface ICustomTreecipeReviewLookup {
    fieldApiName: string;
    parentObjectApiName: string;
}

export interface ICustomTreecipeReviewSource {
    objectApiName: string;
    fieldApiNames: string[];
    parentLookups: ICustomTreecipeReviewLookup[];
}

// WHAT THE MODAL HOLDS WHEN THE REVIEW OPENS: ITS OWN REMOVALS AND THE HOST'S LAST PREVIEW
export interface ICustomTreecipeReviewRemovals {
    // WHY EACH REMOVED OBJECT IS OUT, AS ITS ROW SAYS IT
    removalTextByObject: ReadonlyMap<string, string>;
    removedFieldsByObject: ReadonlyMap<string, ReadonlySet<string>>;
    // "<Object>\n<Field>" OF A KEPT OBJECT'S LOOKUP TO A REMOVED PARENT, AND THOSE OF THEM A RECORD CANNOT BE SAVED WITHOUT
    cutLookupKeys: ReadonlySet<string>;
    requiredCutLookupKeys: ReadonlySet<string>;
}

export interface ICustomTreecipeReviewObject {
    objectApiName: string;
    status: CustomTreecipeReviewStatus;
    detail: string;
    warnings: string[];
    fieldCount: number;
    keptFieldCount: number;
    // OF A KEPT OBJECT ONLY: A REMOVED OBJECT'S FIELDS ALL GO WITH IT
    removedFieldApiNames: string[];
}

export interface ICustomTreecipeReviewState {
    openedObjects: Set<string>;
    isUnchangedOpen: boolean;
}

type AddControl = <ControlElement extends HTMLButtonElement | HTMLInputElement>(element: ControlElement, key: string) => ControlElement;

export interface ICustomTreecipeReviewSettings {
    reviewObjects: ICustomTreecipeReviewObject[];
    reviewState: ICustomTreecipeReviewState;
    folderName: string | null;
    copyOfFolderName: string;
    typedName: string;
    isSaveRefused: boolean;
    addControl: AddControl;
    onNameTyped: (typedName: string) => void;
    onToggled: () => void;
    onBack: () => void;
    onSave: (typedName: string) => void;
}

// EACH OBJECT'S STATUS IS THE FIRST OF THESE THAT HOLDS, IN THE ORDER A READER CARES: GONE, KEPT BUT ORPHANED, TRIMMED, UNTOUCHED
export function summarizeCustomTreecipeReview(sources: readonly ICustomTreecipeReviewSource[], removals: ICustomTreecipeReviewRemovals): ICustomTreecipeReviewObject[] {

    return sources.map(function (source) {

        const objectApiName = source.objectApiName;
        const removalText = removals.removalTextByObject.get(objectApiName);
        if (removalText !== undefined) {
            return { objectApiName: objectApiName, status: 'removed' as const, detail: removalText, warnings: [], fieldCount: source.fieldApiNames.length, keptFieldCount: 0, removedFieldApiNames: [] };
        }

        const removedFields = removals.removedFieldsByObject.get(objectApiName);
        const cutLookups = source.parentLookups.filter(function (lookup) { return removals.cutLookupKeys.has(objectApiName + '\n' + lookup.fieldApiName); });
        const removedFieldApiNames = source.fieldApiNames.filter(function (fieldApiName) {
            return (!!removedFields && removedFields.has(fieldApiName)) || removals.cutLookupKeys.has(objectApiName + '\n' + fieldApiName);
        });

        return {
            objectApiName: objectApiName,
            status: cutLookups.length > 0 ? 'keptWithoutParent' as const : removedFieldApiNames.length > 0 ? 'fieldsRemoved' as const : 'unchanged' as const,
            detail: cutLookups.length > 0
                ? RECIPE_COCKPIT_CUSTOM_TREECIPE_KEPT_WITHOUT_PREFIX + cutLookups.map(function (lookup) { return lookup.fieldApiName + ' → ' + lookup.parentObjectApiName; }).join(', ')
                : '',
            warnings: cutLookups
                .filter(function (lookup) { return removals.requiredCutLookupKeys.has(objectApiName + '\n' + lookup.fieldApiName); })
                .map(function (lookup) { return lookup.fieldApiName + RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_INFIX + lookup.parentObjectApiName + RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_SUFFIX; }),
            fieldCount: source.fieldApiNames.length,
            keptFieldCount: source.fieldApiNames.length - removedFieldApiNames.length,
            removedFieldApiNames: removedFieldApiNames
        };

    });

}

const describeCount = (count: number, singular: string) => count + ' ' + singular + (count === 1 ? '' : 's');

export function describeCustomTreecipeReviewTotals(reviewObjects: readonly ICustomTreecipeReviewObject[]): string {

    const countWith = function (status: CustomTreecipeReviewStatus) { return reviewObjects.filter(function (reviewObject) { return reviewObject.status === status; }).length; };
    const keptObjects = reviewObjects.filter(function (reviewObject) { return reviewObject.status !== 'removed'; });
    const keptFieldCount = keptObjects.reduce(function (total, reviewObject) { return total + reviewObject.keptFieldCount; }, 0);
    const removedFieldCount = keptObjects.reduce(function (total, reviewObject) { return total + reviewObject.removedFieldApiNames.length; }, 0);

    return 'Keeps ' + keptObjects.length + ' of ' + describeCount(reviewObjects.length, 'object') + ' and ' + describeCount(keptFieldCount, 'field') + '. '
        + describeCount(countWith('removed'), 'object') + ' removed, ' + countWith('keptWithoutParent') + ' kept without a parent, '
        + describeCount(removedFieldCount, 'field') + ' removed from kept objects.';

}

function buildNameList(className: string, label: string, names: readonly string[]): HTMLElement {
    // A BORDERED ROW BOX (#558), AS AN OBJECT'S FIELDS ARE LISTED EVERYWHERE ELSE
    const listElement = createElement('ul', 'treeFieldsBox ' + className);
    listElement.setAttribute('aria-label', label);
    names.forEach(function (name) { listElement.appendChild(createElement('li', 'treeField customTreecipeReviewName', name)); });
    return listElement;
}

function buildToggle(className: string, isOpen: boolean, label: string): HTMLButtonElement {
    const toggleElement = createButton('secondary', className, (isOpen ? '▾ ' : '▸ ') + label, 'compact');
    toggleElement.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    return toggleElement;
}

// ONE CHANGED OBJECT, A TWO-LINE ROW HEADER (#558): ITS NAME, WHAT HAPPENED AND ITS FIELD COUNT, THEN WHY; ITS REMOVED FIELDS OPEN UNDER IT
function buildChangedObjectRow(reviewObject: ICustomTreecipeReviewObject, settings: ICustomTreecipeReviewSettings): HTMLElement[] {

    const objectApiName = reviewObject.objectApiName;
    const rowElement = createElement('div', 'customTreecipeObject customTreecipeReviewObject sdtRowHeader' + (reviewObject.status === 'removed' ? ' isRemoved' : ''));
    const primaryElement = createElement('div', 'sdtRowHeaderPrimary customTreecipeObjectPrimary');
    primaryElement.appendChild(createElement('span', 'customTreecipeObjectName', objectApiName));
    primaryElement.appendChild(createElement('span', 'customTreecipeState customTreecipeReviewStatus', RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_STATUS_LABELS[reviewObject.status]));
    primaryElement.appendChild(createElement('span', 'customTreecipeFieldCount muted', reviewObject.keptFieldCount + ' of ' + reviewObject.fieldCount + ' fields'));
    rowElement.appendChild(primaryElement);

    const isOpen = settings.reviewState.openedObjects.has(objectApiName);
    const detailElement = createElement('div', 'sdtRowHeaderDetail customTreecipeObjectDetail');
    if (reviewObject.detail) { detailElement.appendChild(createElement('span', 'customTreecipeState', reviewObject.detail)); }
    reviewObject.warnings.forEach(function (warning) { detailElement.appendChild(createElement('span', 'customTreecipeAskWarning', warning)); });
    if (reviewObject.removedFieldApiNames.length > 0) {
        const toggleElement = settings.addControl(
            buildToggle('customTreecipeReviewFieldsToggle', isOpen, describeCount(reviewObject.removedFieldApiNames.length, 'field') + ' removed'), 'review:fields:' + objectApiName);
        toggleElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_REMOVED_FIELDS_LABEL_PREFIX + objectApiName);
        toggleElement.addEventListener('click', function () {
            if (isOpen) { settings.reviewState.openedObjects.delete(objectApiName); } else { settings.reviewState.openedObjects.add(objectApiName); }
            settings.onToggled();
        });
        detailElement.appendChild(toggleElement);
    }
    if (detailElement.children.length > 0) { rowElement.appendChild(detailElement); }

    return isOpen && reviewObject.removedFieldApiNames.length > 0
        ? [rowElement, buildNameList('customTreecipeReviewFields', RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_REMOVED_FIELDS_LABEL_PREFIX + objectApiName, reviewObject.removedFieldApiNames)]
        : [rowElement];

}

export function buildCustomTreecipeReview(settings: ICustomTreecipeReviewSettings): { element: HTMLElement; nameInputElement: HTMLInputElement } {

    // A REGION, NOT A <form>: A FORM'S Enter WOULD TRY TO NAVIGATE THE WEBVIEW, WHICH ITS CSP REFUSES
    const reviewElement = createElement('div', 'customTreecipeReview');
    reviewElement.setAttribute('role', 'region');
    reviewElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_SAVE_LABEL);
    reviewElement.appendChild(createElement('span', 'customTreecipeAskTitle', RECIPE_COCKPIT_CUSTOM_TREECIPE_SAVE_LABEL));

    const detailsElement = createElement('dl', 'customTreecipeSaveDetails');
    [['Folder', settings.folderName || '—'], ['Copy of', settings.copyOfFolderName]].forEach(function (pair) {
        detailsElement.appendChild(createElement('dt', 'muted', pair[0]));
        detailsElement.appendChild(createElement('dd', '', pair[1]));
    });
    const nameLabelElement = createElement('dt', 'muted', RECIPE_COCKPIT_CUSTOM_TREECIPE_NAME_LABEL);
    const nameCellElement = createElement('dd');
    const nameInputElement = createElement('input', 'customTreecipeNameInput');
    nameInputElement.setAttribute('id', 'customTreecipeName');
    nameInputElement.setAttribute('maxlength', '80');
    nameInputElement.setAttribute('placeholder', RECIPE_COCKPIT_CUSTOM_TREECIPE_NAME_PLACEHOLDER);
    nameInputElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_NAME_LABEL);
    nameInputElement.value = settings.typedName;
    nameInputElement.addEventListener('input', function () { settings.onNameTyped(nameInputElement.value); });
    nameLabelElement.setAttribute('id', 'customTreecipeNameLabel');
    nameCellElement.appendChild(settings.addControl(nameInputElement, 'save:name'));
    detailsElement.appendChild(nameLabelElement);
    detailsElement.appendChild(nameCellElement);
    reviewElement.appendChild(detailsElement);

    reviewElement.appendChild(createElement('p', 'customTreecipeReviewTotals', describeCustomTreecipeReviewTotals(settings.reviewObjects)));

    const changedObjects = settings.reviewObjects.filter(function (reviewObject) { return reviewObject.status !== 'unchanged'; });
    const unchangedObjects = settings.reviewObjects.filter(function (reviewObject) { return reviewObject.status === 'unchanged'; });

    if (changedObjects.length > 0) {
        const changedElement = createElement('div', 'customTreecipeReviewChanged');
        changedElement.setAttribute('role', 'group');
        changedElement.setAttribute('aria-label', RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_CHANGED_HEADING);
        changedElement.appendChild(createElement('span', 'customTreecipeReviewHeading', RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_CHANGED_HEADING));
        changedObjects.forEach(function (reviewObject) {
            buildChangedObjectRow(reviewObject, settings).forEach(function (element) { changedElement.appendChild(element); });
        });
        reviewElement.appendChild(changedElement);
    }

    if (unchangedObjects.length > 0) {
        const unchangedLabel = describeCount(unchangedObjects.length, 'object') + RECIPE_COCKPIT_CUSTOM_TREECIPE_REVIEW_UNCHANGED_SUFFIX;
        const unchangedToggleElement = settings.addControl(buildToggle('customTreecipeReviewUnchangedToggle', settings.reviewState.isUnchangedOpen, unchangedLabel), 'review:unchanged');
        unchangedToggleElement.addEventListener('click', function () {
            settings.reviewState.isUnchangedOpen = !settings.reviewState.isUnchangedOpen;
            settings.onToggled();
        });
        const unchangedElement = createElement('div', 'customTreecipeReviewUnchanged');
        unchangedElement.appendChild(unchangedToggleElement);
        if (settings.reviewState.isUnchangedOpen) {
            unchangedElement.appendChild(buildNameList('customTreecipeReviewUnchangedList', unchangedLabel, unchangedObjects.map(function (reviewObject) { return reviewObject.objectApiName; })));
        }
        reviewElement.appendChild(unchangedElement);
    }

    const actionsElement = createElement('div', 'customTreecipeAskActions');
    const backElement = settings.addControl(createButton('secondary', 'customTreecipeBack', RECIPE_COCKPIT_CUSTOM_TREECIPE_BACK_LABEL), 'save:back');
    backElement.setAttribute('type', 'button');
    backElement.addEventListener('click', settings.onBack);
    const confirmElement = settings.addControl(createButton('primary', 'customTreecipeConfirmSave', RECIPE_COCKPIT_CUSTOM_TREECIPE_CONFIRM_SAVE_LABEL), 'save:confirm');
    confirmElement.setAttribute('type', 'button');
    confirmElement.disabled = settings.isSaveRefused;
    actionsElement.appendChild(backElement);
    actionsElement.appendChild(confirmElement);
    reviewElement.appendChild(actionsElement);

    const save = function () { if (!confirmElement.disabled) { settings.onSave(nameInputElement.value); } };
    confirmElement.addEventListener('click', save);
    nameInputElement.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') { return; }
        if (typeof event.preventDefault === 'function') { event.preventDefault(); }
        save();
    });

    return { element: reviewElement, nameInputElement: nameInputElement };

}
