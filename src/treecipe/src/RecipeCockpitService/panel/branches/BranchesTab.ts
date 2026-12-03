import { createElement, focusElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_BRANCHES_INTRO, RECIPE_COCKPIT_BRANCHES_READING_NOTE } from '../../RecipeCockpitBranchesConstants';
import { RecipeCockpitTreeBranches } from '../../RecipeCockpitTreeBranches';
import { vscodeApi as cockpitVscodeApi } from '../RecipeCockpitPanelConnection';
import { renderedSequence, treeStates } from '../shell/PanelRender';
import { buildBranchList, drawBranchList } from './BranchList';
import type { BranchesPanelMessage, IBranchesTreeState, ITreeBranchChoicesMessage } from './BranchesTypes';
import { buildSharedObjectsSection, drawSharedObjects } from './SharedObjectsSection';

// THIS MODULE POSTS ONLY ITS OWN COMMANDS: THE TYPE HOLDS EVERY MESSAGE TO THEM
const vscodeApi: { postMessage(message: BranchesPanelMessage): void } = cockpitVscodeApi;

/*
    The Branches tab (#765), on every card with a folder: the tree's shared objects and the
    branches that hang off them, worked out here from the lookups the card already holds
    (RecipeCockpitTreeBranches) and the marks the host keeps for the tree. A mark posts the tree's
    KEY and the object's NAME; the host stores it and posts every mark back, and that answer is
    the only thing that redraws the tab. No org is asked.
*/
export function buildBranchesTab(treeState: IBranchesTreeState, panelElement: HTMLElement): void {

    const sharedObjectsElement = buildSharedObjectsSection();
    const branchListElement = buildBranchList();

    panelElement.appendChild(createElement('div', 'treeBranchesIntro muted', RECIPE_COCKPIT_BRANCHES_INTRO));
    sharedObjectsElement.appendChild(createElement('div', 'treeBranchesNote muted', RECIPE_COCKPIT_BRANCHES_READING_NOTE));
    panelElement.appendChild(sharedObjectsElement);
    panelElement.appendChild(branchListElement);

    treeState.branchesTab = { sharedObjectsElement: sharedObjectsElement, branchListElement: branchListElement, sharedChoices: null, markedObjectApiName: null };

}

// ASKED EACH TIME THE TAB IS SELECTED; ONE SELECTED BEFORE THE MODEL WAS ACKNOWLEDGED (A RESTORE) ASKS ONCE IT IS
export function requestTreeBranchChoices(treeState: IBranchesTreeState): void {

    if (renderedSequence === null) {
        treeState.isBranchChoicesWanted = true;
        return;
    }

    treeState.isBranchChoicesWanted = false;
    vscodeApi.postMessage({ command: 'loadTreeBranchChoices', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence });

}

// THE BRANCHES ARE WORKED OUT ONCE PER ANSWER, HERE, AND HANDED TO BOTH SECTIONS
export function renderTreeBranchChoices(choicesMessage: ITreeBranchChoicesMessage): void {

    if (renderedSequence === null || choicesMessage.renderSequence !== renderedSequence) { return; }

    const treeState: IBranchesTreeState | undefined = treeStates.find(function (candidateTreeState) { return candidateTreeState.tree.treeKey === choicesMessage.treeKey; });
    const branchesTab = treeState ? treeState.branchesTab : undefined;
    if (!treeState || !branchesTab) { return; }

    const sharedChoices = {
        markedSharedObjectApiNames: readObjectApiNames(choicesMessage.markedSharedObjectApiNames),
        markedNotSharedObjectApiNames: readObjectApiNames(choicesMessage.markedNotSharedObjectApiNames)
    };
    const treeBranches = RecipeCockpitTreeBranches.findBranches(treeState.tree.objects, sharedChoices);
    const treeKey = treeState.tree.treeKey;
    const markObjectShared = function (objectApiName: string, isShared: boolean) {
        branchesTab.markedObjectApiName = objectApiName;
        vscodeApi.postMessage({ command: 'setBranchObjectShared', treeKey: treeKey, objectApiName: objectApiName, shared: isShared });
    };

    const markedObjectApiName = branchesTab.markedObjectApiName;

    branchesTab.sharedChoices = sharedChoices;
    branchesTab.markedObjectApiName = null;

    // A MARKED OBJECT'S ROW MOVES TO THE OTHER SECTION: A KEYBOARD READER STAYS ON IT RATHER THAN AT THE TOP OF THE PAGE
    drawSharedObjects(branchesTab.sharedObjectsElement, treeBranches, sharedChoices.markedNotSharedObjectApiNames.length > 0, markObjectShared)
        .concat(drawBranchList(branchesTab.branchListElement, treeBranches, markObjectShared))
        .filter(function (markButton) { return markButton.objectApiName === markedObjectApiName; })
        .forEach(function (markButton) { focusElement(markButton.buttonElement); });

}

function readObjectApiNames(postedNames: unknown): string[] {
    return Array.isArray(postedNames) ? postedNames.filter(function (postedName): postedName is string { return typeof postedName === 'string'; }) : [];
}
