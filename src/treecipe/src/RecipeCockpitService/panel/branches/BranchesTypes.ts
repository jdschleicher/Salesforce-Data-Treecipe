import type { IBranchSharedChoices, IBranchTreeObject } from '../../RecipeCockpitTreeBranches';

// WHAT THIS TAB POSTS; THE HOST'S ROUTER CHECKS EACH FIELD AGAIN (RecipeCockpitBranchesHost.routePanelMessage)
export type BranchesPanelMessage =
    | { command: 'loadTreeBranchChoices'; treeKey: string; renderSequence: number }
    | { command: 'setBranchObjectShared'; treeKey: string; objectApiName: string; shared: boolean };

// WHAT THE HOST POSTS (IRecipeCockpitTreeBranchChoicesMessage), READ AS UNTRUSTED
export interface ITreeBranchChoicesMessage {
    renderSequence: unknown;
    treeKey: unknown;
    markedSharedObjectApiNames?: unknown;
    markedNotSharedObjectApiNames?: unknown;
}

// A CLICK ON "Mark shared" OR "Mark not shared": THE SECTIONS DRAW THE BUTTON, THE TAB POSTS IT
export type MarkBranchObjectShared = (objectApiName: string, isShared: boolean) => void;

// A SECTION'S MARK BUTTONS BY THE OBJECT EACH MARKS, SO THE TAB CAN PUT FOCUS BACK ON A ROW THAT MOVED
export interface IBranchMarkButton {
    objectApiName: string;
    buttonElement: HTMLButtonElement;
}

export interface IBranchesTabState {
    sharedObjectsElement: HTMLElement;
    branchListElement: HTMLElement;
    // SET BY A HOST ANSWER; UNTIL THEN THE TAB SAYS IT IS READING
    sharedChoices: IBranchSharedChoices | null;
    // THE OBJECT WHOSE BUTTON WAS CLICKED: ITS ROW MOVES, AND FOCUS FOLLOWS IT
    markedObjectApiName: string | null;
}

// THE PARTS OF A TREE CARD'S STATE THIS TAB READS AND WRITES; THE CARD BUILDS THE REST
export interface IBranchesTreeState {
    tree: { treeKey: string; objects: IBranchTreeObject[] };
    branchesTab?: IBranchesTabState;
    isBranchChoicesWanted?: boolean;
}
