import { RecipeCockpitBranchHeatRun } from './RecipeCockpitBranchHeatRun';
import { RecipeCockpitBranchesHost } from './RecipeCockpitBranchesHost';
import { RecipeCockpitDrawnModel } from './RecipeCockpitDrawnModel';
import { NO_BRANCH_SHARED_CHOICES, RecipeCockpitTreeBranches } from './RecipeCockpitTreeBranches';
import type {
    IRecipeCockpitPanelState,
    IRecipeCockpitTreeViewModel,
    IRecipeCockpitWorkspaceState
} from './RecipeCockpitViewModel';

/*
    "Customize from this branch" on the Branches tab (#768): what the Customize modal starts with.
    The panel names a branch by its index; this file finds the branch among the tree's branches as
    the reader's marks stand NOW, and answers the objects the new recipe starts without: every
    object outside that branch and the shared objects. It reads no org and writes nothing.
*/

/*
    What the modal is opened with. removedObjectApiNames are the reader's own removals from then on,
    so ↺ restores each. noRecordObjectApiNames are kept objects the count held for the selected org
    found empty: marked, never removed, since an empty object is still part of the branch's shape.
*/
export interface IRecipeCockpitBranchCustomizeStart {
    removedObjectApiNames: string[];
    noRecordObjectApiNames: string[];
    // THE ORG THE COUNT WAS MADE IN; SET ONLY WITH A COUNT
    noRecordOrgLabel?: string;
}

export class RecipeCockpitBranchCustomize {

    /*
        The starting removal of one branch, or nothing when the tree has no such branch. Only an
        object the card drew a chain link for is removed: those are the names the modal may post
        back, and one it could not post would refuse every later change. The marks are read once.
    */
    static listStartingRemoval(workspaceState: IRecipeCockpitWorkspaceState | undefined, panelState: IRecipeCockpitPanelState,
                               tree: IRecipeCockpitTreeViewModel, branchIndex: number): string[] | undefined {

        return this.planStart(workspaceState, panelState, tree, branchIndex, false)?.removedObjectApiNames;

    }

    // isCountRead: THE ROUTER ASKS ONLY WHETHER THE TREE HAS THE BRANCH, AND READING THE HELD COUNTS LETS GO OF ANOTHER ORG'S
    static planStart(workspaceState: IRecipeCockpitWorkspaceState | undefined, panelState: IRecipeCockpitPanelState,
                     tree: IRecipeCockpitTreeViewModel, branchIndex: number, isCountRead = true): IRecipeCockpitBranchCustomizeStart | undefined {

        const sharedChoices = RecipeCockpitBranchesHost.readBranchChoices(workspaceState).get(tree.folderName) ?? NO_BRANCH_SHARED_CHOICES;
        const treeBranches = RecipeCockpitTreeBranches.findBranches(tree.objects, sharedChoices);
        const { selectableObjectKeys } = panelState.treeHistoryAllowLists;
        const removedObjectApiNames = RecipeCockpitTreeBranches.listObjectsOutsideBranch(treeBranches, branchIndex, RecipeCockpitTreeBranches.listTreeObjectApiNames(tree.objects))
            ?.filter(objectApiName => selectableObjectKeys.has(RecipeCockpitDrawnModel.buildSelectableObjectKey(tree.treeKey, objectApiName)));

        if ( !removedObjectApiNames ) {
            return undefined;
        }

        const heldCounts = isCountRead
            ? RecipeCockpitBranchHeatRun.findHeldCounts(panelState, tree, RecipeCockpitTreeBranches.findCountRootOfBranches(treeBranches))
            : undefined;

        if ( !heldCounts ) {
            return { removedObjectApiNames: removedObjectApiNames, noRecordObjectApiNames: [] };
        }

        const removedObjectApiNameSet = new Set(removedObjectApiNames);

        return {
            removedObjectApiNames: removedObjectApiNames,
            noRecordObjectApiNames: heldCounts.heatCounts.objectCounts
                .filter(objectCount => objectCount.status === 'counted' && objectCount.recordCount === 0 && !removedObjectApiNameSet.has(objectCount.objectApiName))
                .map(objectCount => objectCount.objectApiName),
            noRecordOrgLabel: heldCounts.orgLabel
        };

    }

}
