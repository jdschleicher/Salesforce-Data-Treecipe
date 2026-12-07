import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_BRANCHES_ALREADY_APART_NOTE,
    RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL,
    RECIPE_COCKPIT_BRANCHES_NONE_SHARED_NOTE,
    RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE,
    RECIPE_COCKPIT_BRANCHES_SHARED_COLUMNS,
    RECIPE_COCKPIT_BRANCHES_SHARED_HEADING,
    RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS
} from '../../RecipeCockpitBranchesConstants';
import type { ITreeBranches } from '../../RecipeCockpitTreeBranches';
import { buildRowTable } from '../RecipeCockpitPanelBuilders';
import { buildCountRootButton } from './BranchCountRootButton';
import type { FindBranchPermissionSet, IBranchCountRootView, IBranchHeat, IBranchMarkButton, MarkBranchObjectShared } from './BranchesTypes';
import { buildBranchHeatCell } from './BranchHeatCell';

/*
    The Branches tab's Shared objects section (#765): each object the tree's branches hang off, why
    it is listed, how many branches hang off it, the button that takes it out of the list, and
    "Count from here" (#797).
*/
export function buildSharedObjectsSection(): HTMLElement {

    const sectionElement = createElement('div', 'treeBranchesShared');
    sectionElement.setAttribute('role', 'group');
    sectionElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_SHARED_HEADING);
    return sectionElement;

}

export function drawSharedObjects(sectionElement: HTMLElement, treeBranches: ITreeBranches, heat: IBranchHeat | null, markObjectShared: MarkBranchObjectShared,
                                  countRootView: IBranchCountRootView, findPermissionSet: FindBranchPermissionSet): IBranchMarkButton[] {

    const markButtons: IBranchMarkButton[] = [];

    sectionElement.textContent = '';
    sectionElement.appendChild(createElement('div', 'treeBranchesHeading', RECIPE_COCKPIT_BRANCHES_SHARED_HEADING + ' (' + treeBranches.sharedObjects.length + ')'));

    if (treeBranches.sharedObjects.length === 0) {
        const noSharedObjectNote = treeBranches.turnedDownSuggestionCount > 0 ? RECIPE_COCKPIT_BRANCHES_NONE_SHARED_NOTE
            : treeBranches.branches.length > 1 ? RECIPE_COCKPIT_BRANCHES_ALREADY_APART_NOTE
            : RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE;
        sectionElement.appendChild(createElement('div', 'treeBranchesNote muted', noSharedObjectNote));
        return markButtons;
    }

    const sharedTable = buildRowTable({ className: 'treeBranchesSharedTable', columns: RECIPE_COCKPIT_BRANCHES_SHARED_COLUMNS });

    treeBranches.sharedObjects.forEach(function (sharedObject) {

        const rowElement = createElement('tr', '');
        const actionCellElement = createElement('td', '');
        const markButton = createButton('secondary', 'treeBranchesMark', RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL, 'compact');

        markButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL + ': ' + sharedObject.objectApiName);
        markButtons.push({ objectApiName: sharedObject.objectApiName, buttonElement: markButton });
        markButton.addEventListener('click', function () { markObjectShared(sharedObject.objectApiName, false); });
        actionCellElement.appendChild(markButton);
        actionCellElement.appendChild(buildCountRootButton(sharedObject.objectApiName, countRootView));

        rowElement.appendChild(createElement('td', 'treeBranchesObject', sharedObject.objectApiName));
        rowElement.appendChild(createElement('td', '', RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS[sharedObject.reason]));
        rowElement.appendChild(createElement('td', '', String(sharedObject.branchCount)));
        rowElement.appendChild(buildBranchHeatCell(heat, sharedObject.objectApiName, findPermissionSet));
        rowElement.appendChild(actionCellElement);
        sharedTable.bodyElement.appendChild(rowElement);

    });

    sectionElement.appendChild(sharedTable.wrapElement);
    return markButtons;

}
