import type { IBranchAffinity, IBranchAffinityCount } from '../../RecipeCockpitBranchAffinity';
import type { IBranchSharedChoices, IBranchTreeObject, ITreeBranches } from '../../RecipeCockpitTreeBranches';

// WHAT THIS TAB POSTS; THE HOST'S ROUTER CHECKS EACH FIELD AGAIN (RecipeCockpitBranchesHost.routePanelMessage)
export type BranchesPanelMessage =
    | { command: 'loadTreeBranchChoices'; treeKey: string; renderSequence: number }
    | { command: 'setBranchObjectShared'; treeKey: string; objectApiName: string; shared: boolean }
    | { command: 'countBranchRecords'; treeKey: string; rootWhereClause: string }
    | { command: 'useBranchParentQuery'; treeKey: string; valueFieldIndex: number; valueIndex: number };

// WHAT THE HOST POSTS (IRecipeCockpitTreeBranchChoicesMessage), READ AS UNTRUSTED
export interface ITreeBranchChoicesMessage {
    renderSequence: unknown;
    treeKey: unknown;
    markedSharedObjectApiNames?: unknown;
    markedNotSharedObjectApiNames?: unknown;
}

// WHAT THE HOST POSTS AFTER A COUNT (IRecipeCockpitTreeBranchHeatMessage), READ AS UNTRUSTED BY readBranchHeat
export interface ITreeBranchHeatMessage {
    renderSequence: unknown;
    treeKey: unknown;
    orgLabel?: unknown;
    rootObjectApiName?: unknown;
    whereClause?: unknown;
    isRootSampled?: unknown;
    isEveryLinkedRecordCounted?: unknown;
    objectCounts?: unknown;
    sampledRootCount?: unknown;
    rootValueFields?: unknown;
}

// ONE OBJECT'S COUNT, AS RecipeCockpitBranchHeatQuery ANSWERS IT
export type BranchHeatObjectCount =
    | { status: 'counted'; recordCount: number; isUnderPartialSet: boolean; isUnderRootSample: boolean }
    | { status: 'failed'; failureReason: string }
    | { status: 'notUnderRoot' };

// A TREE'S COUNTS ON SCREEN (#766)
export interface IBranchHeat {
    orgLabel: string;
    rootObjectApiName: string;
    whereClause: string;
    isRootSampled: boolean;
    // EVERY RECORD LINKED UP TO THE ROOT WAS COUNTED (#789): THE ROOT'S SAMPLE ONLY FEEDS THE BRANCH LINES
    isEveryLinkedRecordCounted: boolean;
    countsByObjectApiName: Map<string, BranchHeatObjectCount>;
    // WHAT THE BRANCH LINES ARE WORKED OUT FROM (#767): THE ROOT RECORDS EACH OBJECT HOLDS DATA UNDER, AND THE ROOT'S VALUES
    affinityCount: IBranchAffinityCount;
    // THE TARGET ORG MANAGER LABEL THEY ARRIVED UNDER: UNDER ANOTHER, THEY ARE ANOTHER ORG'S AND ARE LET GO
    countedOrgPickerLabel: string;
}

export interface IBranchHeatControls {
    controlsElement: HTMLElement;
    whereInputElement: HTMLInputElement;
    countButton: HTMLButtonElement;
    sampleElement: HTMLElement;
}

// A CLICK ON "Mark shared" OR "Mark not shared": THE SECTIONS DRAW THE BUTTON, THE TAB POSTS IT
export type MarkBranchObjectShared = (objectApiName: string, isShared: boolean) => void;

// A CLICK ON "Use as the Adapter's parent query": WHERE THE VALUE IS IN THE COUNT, NEVER THE VALUE
export type UseBranchParentQuery = (valueFieldIndex: number, valueIndex: number) => void;

// A CLICK ON "Customize from this branch" (#768): THE BRANCH'S PLACE IN THE LIST, AND THE BUTTON FOCUS RETURNS TO
export type CustomizeFromBranch = (branchIndex: number, openerElement: HTMLElement) => void;

// A SECTION'S MARK BUTTONS BY THE OBJECT EACH MARKS, SO THE TAB CAN PUT FOCUS BACK ON A ROW THAT MOVED
export interface IBranchMarkButton {
    objectApiName: string;
    buttonElement: HTMLButtonElement;
}

export interface IBranchesTabState {
    sharedObjectsElement: HTMLElement;
    branchListElement: HTMLElement;
    heatControls: IBranchHeatControls;
    // SET BY A HOST ANSWER; UNTIL THEN THE TAB SAYS IT IS READING
    sharedChoices: IBranchSharedChoices | null;
    // THE BRANCHES OF THE LAST ANSWER, KEPT SO A COUNT REDRAWS THEM WITHOUT WORKING THEM OUT AGAIN
    treeBranches: ITreeBranches | null;
    heat: IBranchHeat | null;
    // WHAT THE COUNT SAYS ABOUT EACH BRANCH (#767), WORKED OUT ONCE WHEN THE COUNT OR THE BRANCHES CHANGE; EMPTY WITH NO COUNT
    branchAffinities: IBranchAffinity[];
    // THE OBJECT WHOSE BUTTON WAS CLICKED: ITS ROW MOVES, AND FOCUS FOLLOWS IT
    markedObjectApiName: string | null;
}

// THE PARTS OF A TREE CARD'S STATE THIS TAB READS AND WRITES; THE CARD BUILDS THE REST
export interface IBranchesTreeState {
    tree: { treeKey: string; objects: IBranchTreeObject[] };
    branchesTab?: IBranchesTabState;
    isBranchChoicesWanted?: boolean;
}
