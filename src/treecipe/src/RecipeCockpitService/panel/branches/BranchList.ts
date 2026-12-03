import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_BRANCHES_BRANCH_COLUMNS,
    RECIPE_COCKPIT_BRANCHES_BRANCH_GROUP_LABEL,
    RECIPE_COCKPIT_BRANCHES_LIST_HEADING,
    RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL,
    RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE
} from '../../RecipeCockpitBranchesConstants';
import type { ITreeBranch, ITreeBranches } from '../../RecipeCockpitTreeBranches';
import { buildRowTable } from '../RecipeCockpitPanelBuilders';
import { pluralize } from '../RecipeCockpitPanelShared';
import type { IBranchHeat, IBranchMarkButton, MarkBranchObjectShared } from './BranchesTypes';
import { buildBranchHeatCell, describeBranchHeat } from './BranchHeatCell';

/*
    The Branches tab's list of branches (#765): each branch under its name and object count, its
    objects in the tree's insert order, each with the button that marks it shared.
*/
export function buildBranchList(): HTMLElement {

    const listElement = createElement('div', 'treeBranchesList');
    listElement.setAttribute('role', 'group');
    listElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_LIST_HEADING);
    return listElement;

}

export function drawBranchList(listElement: HTMLElement, treeBranches: ITreeBranches, heat: IBranchHeat | null, markObjectShared: MarkBranchObjectShared): IBranchMarkButton[] {

    const markButtons: IBranchMarkButton[] = [];

    listElement.textContent = '';
    listElement.appendChild(createElement('div', 'treeBranchesHeading', RECIPE_COCKPIT_BRANCHES_LIST_HEADING + ' (' + treeBranches.branches.length + ')'));

    if (treeBranches.branches.length === 0) {
        listElement.appendChild(createElement('div', 'treeBranchesNote muted', RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE));
        return markButtons;
    }

    treeBranches.branches.forEach(function (branch) { listElement.appendChild(buildBranch(branch, heat, markObjectShared, markButtons)); });
    return markButtons;

}

function buildBranch(branch: ITreeBranch, heat: IBranchHeat | null, markObjectShared: MarkBranchObjectShared, markButtons: IBranchMarkButton[]): HTMLElement {

    const branchElement = createElement('div', 'treeBranch');
    const headerElement = createElement('div', 'treeBranchHeader');
    const branchTable = buildRowTable({ className: 'treeBranchTable', columns: RECIPE_COCKPIT_BRANCHES_BRANCH_COLUMNS });

    branchElement.setAttribute('role', 'group');
    branchElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_BRANCH_GROUP_LABEL + ' ' + branch.branchName);
    headerElement.appendChild(createElement('span', 'treeBranchName', branch.branchName));
    headerElement.appendChild(createElement('span', 'treeBranchCount muted', pluralize(branch.objectApiNames.length, 'object', 'objects')));

    headerElement.appendChild(createElement('span', 'treeBranchRecords muted', describeBranchHeat(heat, branch.objectApiNames)));

    branch.objectApiNames.forEach(function (objectApiName) {

        const rowElement = createElement('tr', '');
        const actionCellElement = createElement('td', '');
        const markButton = createButton('secondary', 'treeBranchesMark', RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL, 'compact');

        markButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL + ': ' + objectApiName);
        markButtons.push({ objectApiName: objectApiName, buttonElement: markButton });
        markButton.addEventListener('click', function () { markObjectShared(objectApiName, true); });
        actionCellElement.appendChild(markButton);

        rowElement.appendChild(createElement('td', 'treeBranchesObject', objectApiName));
        rowElement.appendChild(buildBranchHeatCell(heat, objectApiName));
        rowElement.appendChild(actionCellElement);
        branchTable.bodyElement.appendChild(rowElement);

    });

    branchElement.appendChild(headerElement);
    branchElement.appendChild(branchTable.wrapElement);
    return branchElement;

}
