import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL,
    RECIPE_COCKPIT_BRANCH_CUSTOMIZE_TITLE,
    RECIPE_COCKPIT_BRANCHES_BRANCH_COLUMNS,
    RECIPE_COCKPIT_BRANCHES_BRANCH_GROUP_LABEL,
    RECIPE_COCKPIT_BRANCHES_LIST_HEADING,
    RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL,
    RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE
} from '../../RecipeCockpitBranchesConstants';
import type { IBranchAffinity } from '../../RecipeCockpitBranchAffinity';
import type { ITreeBranch, ITreeBranches } from '../../RecipeCockpitTreeBranches';
import { buildRowTable } from '../RecipeCockpitPanelBuilders';
import { pluralize } from '../RecipeCockpitPanelShared';
import { buildBranchAffinityLine } from './BranchAffinityLine';
import { buildBranchFieldHeatButton, buildObjectFieldHeatRow } from './BranchFieldHeat';
import { buildCountRootButton } from './BranchCountRootButton';
import type {
    CustomizeFromBranch,
    FindBranchPermissionSet,
    IBranchCountRootView,
    IBranchFieldHeatView,
    IBranchHeat,
    IBranchMarkButton,
    MarkBranchObjectShared,
    UseBranchParentQuery
} from './BranchesTypes';
import { buildBranchHeatCell, describeBranchHeat } from './BranchHeatCell';

/*
    The Branches tab's list of branches (#765): each branch under its name and object count, its
    objects in the tree's insert order, each with the button that marks it shared and "Count from
    here" (#797). After a count,
    a branch's header is followed by what the count says about it (#767, BranchAffinityLine). A
    branch of a card that can be customized ends its header with "Customize from this branch"
    (#768), which names the branch by its index, after "Count field values" (#769), whose counts
    open under each object's row (BranchFieldHeat).
*/
export function buildBranchList(): HTMLElement {

    const listElement = createElement('div', 'treeBranchesList');
    listElement.setAttribute('role', 'group');
    listElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_LIST_HEADING);
    return listElement;

}

// branchAffinities: ONE PER BRANCH IN THE BRANCHES' ORDER, OR NONE WHEN NO COUNT SAYS ANYTHING ABOUT THEM. customizeFromBranch: NULL ON A CARD NO COPY CAN BE BUILT FROM
export function drawBranchList(listElement: HTMLElement, treeKey: string, treeBranches: ITreeBranches, heat: IBranchHeat | null, branchAffinities: readonly IBranchAffinity[],
                               markObjectShared: MarkBranchObjectShared, useParentQuery: UseBranchParentQuery, customizeFromBranch: CustomizeFromBranch | null,
                               fieldHeatView: IBranchFieldHeatView, redraw: (toggledObjectApiName: string) => void, countRootView: IBranchCountRootView, findPermissionSet: FindBranchPermissionSet): IBranchMarkButton[] {

    const markButtons: IBranchMarkButton[] = [];

    listElement.textContent = '';
    listElement.appendChild(createElement('div', 'treeBranchesHeading', RECIPE_COCKPIT_BRANCHES_LIST_HEADING + ' (' + treeBranches.branches.length + ')'));

    if (treeBranches.branches.length === 0) {
        listElement.appendChild(createElement('div', 'treeBranchesNote muted', RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE));
        return markButtons;
    }

    treeBranches.branches.forEach(function (branch, branchIndex) {
        const affinityLineElement = buildBranchAffinityLine(heat, branchAffinities[branchIndex], useParentQuery);
        const headerButtons = [buildBranchFieldHeatButton(branch, branchIndex, treeKey, fieldHeatView)]
            .concat(customizeFromBranch ? [buildCustomizeButton(branch, branchIndex, customizeFromBranch)] : []);
        listElement.appendChild(buildBranch(branch, heat, affinityLineElement, headerButtons, markObjectShared, markButtons, fieldHeatView, redraw, countRootView, findPermissionSet));
    });
    return markButtons;

}

function buildCustomizeButton(branch: ITreeBranch, branchIndex: number, customizeFromBranch: CustomizeFromBranch): HTMLButtonElement {

    const customizeButton = createButton('secondary', 'treeBranchCustomize', RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL, 'compact');

    customizeButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL + ': ' + branch.branchName);
    customizeButton.setAttribute('title', RECIPE_COCKPIT_BRANCH_CUSTOMIZE_TITLE);
    customizeButton.addEventListener('click', function () { customizeFromBranch(branchIndex, customizeButton); });
    return customizeButton;

}

function buildBranch(branch: ITreeBranch, heat: IBranchHeat | null, affinityLineElement: HTMLElement, headerButtons: HTMLButtonElement[],
                     markObjectShared: MarkBranchObjectShared, markButtons: IBranchMarkButton[], fieldHeatView: IBranchFieldHeatView, redraw: (toggledObjectApiName: string) => void,
                     countRootView: IBranchCountRootView, findPermissionSet: FindBranchPermissionSet): HTMLElement {

    const branchElement = createElement('div', 'treeBranch');
    const headerElement = createElement('div', 'treeBranchHeader');
    const branchTable = buildRowTable({ className: 'treeBranchTable', columns: RECIPE_COCKPIT_BRANCHES_BRANCH_COLUMNS });

    branchElement.setAttribute('role', 'group');
    branchElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_BRANCH_GROUP_LABEL + ' ' + branch.branchName);
    headerElement.appendChild(createElement('span', 'treeBranchName', branch.branchName));
    headerElement.appendChild(createElement('span', 'treeBranchCount muted', pluralize(branch.objectApiNames.length, 'object', 'objects')));

    headerElement.appendChild(createElement('span', 'treeBranchRecords muted', describeBranchHeat(heat, branch.objectApiNames)));
    headerButtons.forEach(function (headerButton) { headerElement.appendChild(headerButton); });

    branch.objectApiNames.forEach(function (objectApiName) {

        const rowElement = createElement('tr', '');
        const actionCellElement = createElement('td', '');
        const markButton = createButton('secondary', 'treeBranchesMark', RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL, 'compact');

        markButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL + ': ' + objectApiName);
        markButtons.push({ objectApiName: objectApiName, buttonElement: markButton });
        markButton.addEventListener('click', function () { markObjectShared(objectApiName, true); });
        actionCellElement.appendChild(markButton);
        actionCellElement.appendChild(buildCountRootButton(objectApiName, countRootView));

        rowElement.appendChild(createElement('td', 'treeBranchesObject', objectApiName));
        rowElement.appendChild(buildBranchHeatCell(heat, objectApiName, findPermissionSet));
        rowElement.appendChild(actionCellElement);
        branchTable.bodyElement.appendChild(rowElement);

        const fieldHeatRowElement = buildObjectFieldHeatRow(objectApiName, RECIPE_COCKPIT_BRANCHES_BRANCH_COLUMNS.length, fieldHeatView, redraw);
        if (fieldHeatRowElement) { branchTable.bodyElement.appendChild(fieldHeatRowElement); }

    });

    branchElement.appendChild(headerElement);
    branchElement.appendChild(affinityLineElement);
    branchElement.appendChild(branchTable.wrapElement);
    return branchElement;

}
