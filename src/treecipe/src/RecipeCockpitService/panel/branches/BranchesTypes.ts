import type { IBranchAffinity, IBranchAffinityCount } from '../../RecipeCockpitBranchAffinity';
import type { BranchCountFailureKind } from '../../RecipeCockpitBranchCountFailureKind';
import type { IBranchSharedChoices, IBranchTreeObject, ITreeBranches } from '../../RecipeCockpitTreeBranches';
import type { IMarkedField } from '../treecipe/fieldRows/FieldRowMarkers';

// WHAT THIS TAB POSTS; THE HOST'S ROUTER CHECKS EACH FIELD AGAIN (RecipeCockpitBranchesHost.routePanelMessage)
export type BranchesPanelMessage =
    | { command: 'loadTreeBranchChoices'; treeKey: string; renderSequence: number }
    | { command: 'setBranchObjectShared'; treeKey: string; objectApiName: string; shared: boolean }
    | { command: 'countBranchRecords'; treeKey: string; rootWhereClause: string }
    | { command: 'countBranchRecordsFrom'; treeKey: string; objectApiName: string }
    | { command: 'useBranchParentQuery'; treeKey: string; valueFieldIndex: number; valueIndex: number }
    | { command: 'countBranchFieldValues'; treeKey: string; branchIndex: number }
    | { command: 'findBranchPermissionSet'; treeKey: string; objectApiName: string };

// WHAT THE HOST POSTS (IRecipeCockpitTreeBranchChoicesMessage), READ AS UNTRUSTED
export interface ITreeBranchChoicesMessage {
    renderSequence: unknown;
    treeKey: unknown;
    markedSharedObjectApiNames?: unknown;
    markedNotSharedObjectApiNames?: unknown;
    chosenCountRootObjectApiName?: unknown;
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

// WHAT THE HOST POSTS AFTER A FIELD COUNT (IRecipeCockpitTreeBranchFieldHeatMessage), READ AS UNTRUSTED BY readBranchFieldHeat
export interface ITreeBranchFieldHeatMessage {
    renderSequence: unknown;
    treeKey: unknown;
    orgLabel?: unknown;
    objectCounts?: unknown;
}

// ONE FIELD'S COUNT (#769), AS RecipeCockpitBranchFieldHeatQuery ANSWERS IT
export type BranchFieldCount =
    | { status: 'counted'; filledCount: number }
    | { status: 'notCounted'; reason: string }
    | { status: 'notReadable'; reason: string; isHiddenField: boolean };

export type BranchFieldObjectHeat =
    | { status: 'counted'; recordCount: number; isUnderPartialSet: boolean; fieldCountsByApiName: Map<string, BranchFieldCount> }
    | { status: 'failed'; failureReason: string };

// A TREE'S FIELD COUNTS ON SCREEN (#769), BY OBJECT
export interface IBranchFieldHeat {
    orgLabel: string;
    objectHeatsByApiName: Map<string, BranchFieldObjectHeat>;
}

// A FIELD AS THE CARD HOLDS IT: WHAT ITS ROW HEADER DRAWS
export interface IBranchFieldRowField extends IMarkedField {
    fieldType: string;
    fieldTypeWithSize?: string;
}

// A CLICK ON "Count field values" (#769): THE BRANCH'S PLACE IN THE LIST
export type CountBranchFieldValues = (branchIndex: number) => void;

// WHAT A BRANCH'S FIELD COUNT IS DRAWN WITH: THE COUNTS, THE CARD'S FIELDS, AND THE OBJECTS WHOSE LIST THE READER OPENED
export interface IBranchFieldHeatView {
    fieldHeat: IBranchFieldHeat | null;
    listFields(objectApiName: string): IBranchFieldRowField[];
    // ✎ AND "Faker?" FOR A FIELD ROW (#808), NONE WHERE THE TREECIPE TAB'S ROW HAS NONE
    buildFieldEditButtons(objectApiName: string, fieldApiName: string, rowElement: HTMLElement): HTMLButtonElement[];
    openObjectApiNames: Set<string>;
    // EACH OBJECT'S DISCLOSURE AS DRAWN, SO FOCUS RETURNS TO IT AFTER THE REDRAW IT CAUSES
    toggleButtonsByObjectApiName: Map<string, HTMLButtonElement>;
    // EVERY BRANCH'S "Count field values" AS DRAWN, SO A RUN STARTING OR ENDING REDRAWS THEM IN PLACE
    countButtons: HTMLButtonElement[];
    // null: NO RECORD COUNT IS HELD, SO THERE IS NOTHING TO COUNT FIELDS UNDER
    countFieldValues: CountBranchFieldValues | null;
}

// ONE OBJECT'S COUNT, AS RecipeCockpitBranchHeatQuery ANSWERS IT; A FAILURE'S KIND IS WORKED OUT ONCE, WHEN THE COUNT ARRIVES (#798)
export type BranchHeatObjectCount =
    | { status: 'counted'; recordCount: number; isUnderPartialSet: boolean; isUnderRootSample: boolean }
    | { status: 'failed'; failureReason: string; failureKind: BranchCountFailureKind; hiddenFieldApiName: string | undefined }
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

// "Count from here" (#797): WHAT A CLICK POSTS, AND EVERY BUTTON AS DRAWN, SO A RUN STARTING OR ENDING REDRAWS THEM IN PLACE
export interface IBranchCountRootView {
    countFromHere: (objectApiName: string) => void;
    buttonsByObjectApiName: Map<string, HTMLButtonElement>;
}

// A CLICK ON "Use as the Adapter's parent query": WHERE THE VALUE IS IN THE COUNT, NEVER THE VALUE
export type UseBranchParentQuery = (valueFieldIndex: number, valueIndex: number) => void;

// A CLICK ON "Find permission set…" (#798): THE OBJECT WHOSE READ WAS REFUSED, NEVER ITS LOOKUPS OR THE ORG
export type FindBranchPermissionSet = (objectApiName: string) => void;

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
    // THE ROOT THE READER CHOSE WITH "Count from here" (#797), AS THE HOST LAST ANSWERED; NULL WHILE THE MARKS PICK IT
    chosenCountRootObjectApiName: string | null;
    countRootButtonsByObjectApiName: Map<string, HTMLButtonElement>;
    // THE BRANCHES OF THE LAST ANSWER, KEPT SO A COUNT REDRAWS THEM WITHOUT WORKING THEM OUT AGAIN
    treeBranches: ITreeBranches | null;
    heat: IBranchHeat | null;
    // WHAT THE COUNT SAYS ABOUT EACH BRANCH (#767), WORKED OUT ONCE WHEN THE COUNT OR THE BRANCHES CHANGE; EMPTY WITH NO COUNT
    branchAffinities: IBranchAffinity[];
    // THE OBJECT WHOSE BUTTON WAS CLICKED: ITS ROW MOVES, AND FOCUS FOLLOWS IT
    markedObjectApiName: string | null;
    // THE FIELD COUNTS (#769), LET GO WITH THE RECORD COUNTS THEY WERE READ UNDER
    fieldHeat: IBranchFieldHeat | null;
    // THE OBJECTS WHOSE FIELD LIST THE READER OPENED, KEPT ACROSS A REDRAW
    openFieldObjectApiNames: Set<string>;
    fieldToggleButtonsByObjectApiName: Map<string, HTMLButtonElement>;
    fieldHeatCountButtons: HTMLButtonElement[];
}

// THE PARTS OF A TREE CARD'S STATE THIS TAB READS AND WRITES; THE CARD BUILDS THE REST
export interface IBranchesTreeState {
    tree: { treeKey: string; objects: IBranchTreeObject[] };
    // THE CARD'S OBJECTS, WHOSE FIELDS A FIELD COUNT'S ROWS DRAW (#769)
    objectStates?: readonly { object: { objectApiName: string; fields: IBranchFieldRowField[] } }[];
    branchesTab?: IBranchesTabState;
    isBranchChoicesWanted?: boolean;
}
