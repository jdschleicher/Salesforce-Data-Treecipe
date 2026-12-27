import { RecipeCockpitBranchFieldHeatRun } from './RecipeCockpitBranchFieldHeatRun';
import type { BranchFieldObjectCount } from './RecipeCockpitBranchFieldHeatQuery';
import { RecipeCockpitBranchHeatRun } from './RecipeCockpitBranchHeatRun';
import { RecipeCockpitBranchesHost } from './RecipeCockpitBranchesHost';
import { RecipeCockpitDrawnModel } from './RecipeCockpitDrawnModel';
import { NO_BRANCH_SHARED_CHOICES, RecipeCockpitTreeBranches } from './RecipeCockpitTreeBranches';
import type {
    IRecipeCockpitFieldViewModel,
    IRecipeCockpitPanelState,
    IRecipeCockpitTreeViewModel,
    IRecipeCockpitWorkspaceState
} from './RecipeCockpitViewModel';

/*
    "Customize from this branch" on the Branches tab (#768): what the Customize modal starts with.
    The panel names a branch by its index; this file finds the branch among the tree's branches as
    the reader's marks stand NOW, and answers the objects the new recipe starts without: every
    object outside that branch, the shared objects and the parents a shared object needs to stay
    in the tree. It reads no org and writes nothing.
*/

/*
    What the modal is opened with. removedObjectApiNames are the reader's own removals from then on,
    so ↺ restores each. noRecordObjectApiNames are the objects the count held for the selected org
    found empty: the modal marks one while it is kept, so a removed object the reader restores says
    so too. None is removed for it, since an empty object is still part of the branch's shape.
*/
export interface IRecipeCockpitBranchCustomizeStart {
    removedObjectApiNames: string[];
    noRecordObjectApiNames: string[];
    // THE ORG THE COUNT WAS MADE IN; SET ONLY WITH A COUNT
    noRecordOrgLabel?: string;
    /*
        The fields no counted record fills (#769), removed like a reader's ✕ so ↺ restores each.
        Set only with field counts held under the same record counts; the Customize host leaves out
        the ones the card locks before it answers.
    */
    removedFields?: IRecipeCockpitBranchCustomizeField[];
    emptyFieldOrgLabel?: string;
    // SET ONLY ON A START FROM A TREECIPE ADAPTER LOAD THAT STOPPED AT ITS CAP (#803): THE MODAL SAYS IT WAS MADE FROM A SAMPLE OF THIS MANY RECORDS
    sampledRecordCount?: number;
}

export interface IRecipeCockpitBranchCustomizeField {
    objectApiName: string;
    fieldApiName: string;
}

// WHAT A FIELD AT ZERO IS CHECKED AGAINST BEFORE IT STARTS REMOVED
interface IEmptyFieldContext {
    treeKey: string;
    objectApiName: string;
    field: IRecipeCockpitFieldViewModel;
    branchLookupFieldApiNames: ReadonlySet<string>;
    selectableFieldKeys: ReadonlySet<string>;
}

/*
    A field no counted record fills still stays when any of these holds, in order. A locked field
    stays too; the Customize host knows the card's locks and leaves those out after this.
*/
const EMPTY_FIELD_KEPT_RULES: readonly { ruleName: string; reason: string; isKept(context: IEmptyFieldContext): boolean }[] = [
    {
        ruleName: 'required',
        reason: 'Salesforce, the field itself or a page layout requires it (a solid or outlined R): a record without it is refused',
        isKept: context => context.field.requiredBy !== undefined || ( context.field.requiredByLayoutNames?.length ?? 0 ) > 0
    },
    {
        ruleName: 'branch lookup',
        reason: 'it is the lookup to a parent the new recipe keeps, which ties the branch together',
        isKept: context => context.branchLookupFieldApiNames.has(context.field.fieldApiName)
    },
    {
        ruleName: 'not on the card',
        reason: 'the card draws no checkbox for it, so the modal could not post it back',
        isKept: context => !context.selectableFieldKeys.has(RecipeCockpitDrawnModel.buildSelectableFieldKey(context.treeKey, context.objectApiName, context.field.fieldApiName))
    }
];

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

    // THE BRANCH AT AN INDEX, BY ITS FIRST OBJECT IN INSERT ORDER, AS THE READER'S MARKS DRAW IT NOW; undefined WHEN THE TREE HAS NO SUCH BRANCH
    static findBranchRootObjectApiName(workspaceState: IRecipeCockpitWorkspaceState | undefined, tree: IRecipeCockpitTreeViewModel, branchIndex: number): string | undefined {

        const sharedChoices = RecipeCockpitBranchesHost.readBranchChoices(workspaceState).get(tree.folderName) ?? NO_BRANCH_SHARED_CHOICES;
        return RecipeCockpitTreeBranches.findBranches(tree.objects, sharedChoices).branches[branchIndex]?.branchName;

    }

    // isCountRead: THE ROUTER ASKS ONLY WHETHER THE TREE HAS THE BRANCH, AND READING THE HELD COUNTS LETS GO OF ANOTHER ORG'S
    static planStart(workspaceState: IRecipeCockpitWorkspaceState | undefined, panelState: IRecipeCockpitPanelState,
                     tree: IRecipeCockpitTreeViewModel, branchIndex: number, isCountRead = true): IRecipeCockpitBranchCustomizeStart | undefined {

        const sharedChoices = RecipeCockpitBranchesHost.readBranchChoices(workspaceState).get(tree.folderName) ?? NO_BRANCH_SHARED_CHOICES;
        const treeBranches = RecipeCockpitTreeBranches.findBranches(tree.objects, sharedChoices);
        const { selectableObjectKeys } = panelState.treeHistoryAllowLists;
        const removedObjectApiNames = RecipeCockpitTreeBranches.listObjectsOutsideBranch(tree.objects, treeBranches, branchIndex)
            ?.filter(objectApiName => selectableObjectKeys.has(RecipeCockpitDrawnModel.buildSelectableObjectKey(tree.treeKey, objectApiName)));

        if ( !removedObjectApiNames ) {
            return undefined;
        }

        const heldCounts = isCountRead
            ? RecipeCockpitBranchHeatRun.findHeldCounts(panelState, tree, RecipeCockpitBranchHeatRun.findCountRoot(panelState, tree, treeBranches))
            : undefined;

        if ( !heldCounts ) {
            return { removedObjectApiNames: removedObjectApiNames, noRecordObjectApiNames: [] };
        }

        const heldFieldCounts = RecipeCockpitBranchFieldHeatRun.findHeldFieldCounts(panelState, tree, heldCounts.heatCounts.rootObjectApiName);

        return {
            removedObjectApiNames: removedObjectApiNames,
            noRecordObjectApiNames: heldCounts.heatCounts.objectCounts
                .filter(objectCount => objectCount.status === 'counted' && objectCount.recordCount === 0)
                .map(objectCount => objectCount.objectApiName),
            noRecordOrgLabel: heldCounts.orgLabel,
            ...( heldFieldCounts ? {
                removedFields: this.listEmptyFields(panelState, tree, removedObjectApiNames, heldFieldCounts.objectCountsByApiName),
                emptyFieldOrgLabel: heldFieldCounts.heldCounts.orgLabel
            } : {} )
        };

    }

    /*
        Every field counted at zero on a kept object with records, unless a rule above keeps it.
        An object with no records keeps every field: zero of zero says nothing.
    */
    static listEmptyFields(panelState: IRecipeCockpitPanelState, tree: IRecipeCockpitTreeViewModel, removedObjectApiNames: readonly string[],
                           objectCountsByApiName: ReadonlyMap<string, BranchFieldObjectCount>): IRecipeCockpitBranchCustomizeField[] {

        const removedObjects = new Set(removedObjectApiNames);
        const emptyFieldApiNamesByObject = new Map<string, string[]>();

        objectCountsByApiName.forEach((objectCount, objectApiName) => {
            if ( objectCount.status !== 'counted' || objectCount.recordCount === 0 || removedObjects.has(objectApiName) ) {
                return;
            }
            emptyFieldApiNamesByObject.set(objectApiName, objectCount.fieldCounts
                .filter(fieldCount => fieldCount.status === 'counted' && fieldCount.filledCount === 0)
                .map(fieldCount => fieldCount.fieldApiName));
        });

        return this.leaveOutKeptEmptyFields(panelState, tree, removedObjectApiNames, emptyFieldApiNamesByObject);

    }

    /*
        The empty fields that may start removed: each one on a kept object that EMPTY_FIELD_KEPT_RULES
        does not keep. Shared by a branch's field counts (#769) and an Adapter load (#803), so both
        starts keep the same fields.
    */
    static leaveOutKeptEmptyFields(panelState: IRecipeCockpitPanelState, tree: IRecipeCockpitTreeViewModel, removedObjectApiNames: readonly string[],
                                   emptyFieldApiNamesByObject: ReadonlyMap<string, readonly string[]>): IRecipeCockpitBranchCustomizeField[] {

        const removedObjects = new Set(removedObjectApiNames);
        const recipeObjects = panelState.recipeDataMessage?.recipe.objects ?? [];
        const emptyFields: IRecipeCockpitBranchCustomizeField[] = [];

        emptyFieldApiNamesByObject.forEach((emptyFieldApiNames, objectApiName) => {

            if ( removedObjects.has(objectApiName) ) {
                return;
            }

            const branchLookupFieldApiNames = new Set(tree.objects
                .filter(treeObject => treeObject.objectApiName === objectApiName)
                .flatMap(treeObject => treeObject.parentLookups)
                .filter(parentLookup => !removedObjects.has(parentLookup.parentObjectApiName))
                .map(parentLookup => parentLookup.fieldApiName));
            const fields = recipeObjects.find(recipeObject => recipeObject.objectApiName === objectApiName)?.fields ?? [];

            emptyFieldApiNames.forEach(fieldApiName => {
                const field = fields.find(candidateField => candidateField.fieldApiName === fieldApiName);
                const context = field ? { treeKey: tree.treeKey, objectApiName: objectApiName, field: field, branchLookupFieldApiNames: branchLookupFieldApiNames,
                    selectableFieldKeys: panelState.treeHistoryAllowLists.selectableFieldKeys } : undefined;
                if ( context && !EMPTY_FIELD_KEPT_RULES.some(keptRule => keptRule.isKept(context)) ) {
                    emptyFields.push({ objectApiName: objectApiName, fieldApiName: fieldApiName });
                }
            });

        });

        return emptyFields;

    }

}
