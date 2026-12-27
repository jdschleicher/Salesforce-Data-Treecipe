import type { IFieldValueSourceChoice } from '../treecipe/fieldEditor/FieldValueSourceChoice';
import type { FieldScopeCheckedState, IFieldSelection, IFieldValidationRules, IFixedValue } from '../treecipe/fieldRows/FieldRowTypes';
import type { RequiredBy } from '../../../ObjectInfoWrapper/StandardRequiredFields';
import type { FieldMarkerFilterKind } from '../../RecipeCockpitFieldRowsConstants';
import type { IActionCardView, ITabSearchView } from '../RecipeCockpitPanelBuilders';
import type { NewRecordLookupSource } from '../../RecipeCockpitNewRecordPrerequisites';

/*
    The shapes the Treecipe Adapter tab's panel modules work on (#641). A tree card's state is built
    by the card (treecipe/card/, #657) as one object that is every tab's view, so IAdapterTreeState
    names only what these modules read and write on it. What the host posts is read as untrusted: every leaf is unknown,
    and each is checked or converted where it is drawn. A tree's fixedValues is the field rows'
    IFixedValue[] (#655), since findFixedValue reads it for both tabs and converts each value with String.
*/

// THE PARTS OF A TREE'S MODEL THE TAB READS
export interface IAdapterParentLookup {
    fieldApiName: string;
    parentObjectApiName: string;
}

export interface IAdapterTreeObject {
    objectApiName: string;
    parentLookups: IAdapterParentLookup[];
}

// WHAT findFixedValue AND THE FIELD EDITOR READ; A NEW CHILD'S BLOCK (#447) BUILDS ONE WITH NO OBJECTS
export interface IAdapterTreeKey {
    treeKey: string;
    fixedValues?: IFixedValue[];
    // THE RECIPE'S BACKEND, WHOSE EXPRESSIONS "Faker?" (#734) LISTS; ABSENT, NO "Faker?" IS OFFERED
    fakerService?: 'faker-js' | 'snowfakery';
}

export interface IAdapterTree extends IAdapterTreeKey {
    objects: IAdapterTreeObject[];
    // THE TREECIPE TAB'S FIELD SELECTION, WHICH GENERATE NEW RECORDS' TICKS START FROM (#820)
    fieldSelection?: IFieldSelection;
}

export interface IAdapterField {
    fieldApiName: string;
    fieldLabel?: string;
    fieldType?: string;
    fieldTypeWithSize?: string;
    recipeValue?: string;
    controllingField?: string;
    isOnlyInRecipeFile?: boolean;
    // WHAT GENERATE NEW RECORDS' MARKERS AND DIE READ (#748): THE TREECIPE MODEL'S OWN FIELD CARRIES THEM; AN ORG-ONLY CHILD'S FIELD ONLY requiredBy
    lineNumber?: number;
    requiredBy?: RequiredBy;
    requiredByLayoutNames?: string[];
    validationRules?: IFieldValidationRules;
}

// A NEW CHILD'S BLOCK NAMES ITS OBJECT ONLY
export interface IAdapterObjectName {
    objectApiName: string;
}

export interface IAdapterObject extends IAdapterObjectName {
    fields: IAdapterField[];
    recipeFilePath: string;
    lineNumber: number;
    // THE TREECIPE MODEL'S OWN (#748): WHICH OCCURRENCE A FIELD'S SAMPLE DIE RUNS, AND WHETHER THE HOST OFFERS ITS FIELDS AT ALL
    nickname?: string;
    hasIndistinctOccurrences?: boolean;
}

// ONE OF THE TREECIPE TAB'S OBJECT STATES, AS THE ADAPTER READS IT
export interface IAdapterTreeObjectState {
    object: IAdapterObject;
    treeObject: IAdapterTreeObject;
    isIteration?: boolean;
}

// WHAT THE HOST POSTS: updaterRecords (#416), updaterValues (#417), updaterSnapshots (#419)
export interface IUpdaterPreviewObject {
    objectApiName?: unknown;
    recordCount?: unknown;
    failureMessage?: unknown;
    skippedReason?: unknown;
    columns?: unknown;
    rows?: unknown;
    hiddenColumnCount?: unknown;
    isTruncated?: unknown;
    totalSize?: unknown;
    recordLinks?: unknown;
    // A LOAD'S RECORD TABLE (#720): ITS PAGE COUNT, ITS LOOKUP CELLS THAT OPEN A RECORD, AND THE FIELDS LEFT OUT OF ITS QUERY
    pageCount?: unknown;
    lookupLinks?: unknown;
    unreadFieldApiNames?: unknown;
    // SET ONLY FOR AN OBJECT THE LOAD DESCRIBED (#837): ITS FIELDS READ ONLY FROM THE RECIPE FILE, AS THE ORG TYPES THEM
    describedRecipeFields?: unknown;
    // "Edit existing records" (#721): EACH COLUMN'S LOCK OR 🎲, THE PAGE'S MARKED ROWS AND CHANGED CELLS, AND THE OBJECT'S TOTALS
    columnEdits?: unknown;
    markedRowIndexes?: unknown;
    changedCells?: unknown;
    cutCells?: unknown;
    editSummary?: unknown;
    // "Generate new records" (#722, #735): EACH OBJECT NEW RECORDS CAN GO UNDER, ITS LOOKUP, HOW MANY OF IT WERE LOADED AND WHETHER IT WAS READ
    newRecordsParents?: unknown;
}

// AN OBJECT'S MARKS AND CHANGES AS THE HOST COUNTS THEM (#721), ONCE READ
export interface IUpdaterEditSummary {
    markedRecordCount: number;
    updatableRecordCount: number;
    changedFieldApiNames: string[];
    hasUnmarkedChanges: boolean;
}

// THE EDITS THIS TAB CAN ASK FOR; THE HOST HOLDS EACH TO RECIPE_COCKPIT_UPDATER_EDIT_RULES
// AN OBJECT'S TWO VIEWS (#735): ITS LOADED RECORDS TO EDIT, OR NEW RECORDS TO GENERATE; THE HEADER BUTTON SWITCHES BETWEEN THEM
export type UpdaterObjectView = 'edit' | 'new';

// ONE OBJECT NEW RECORDS CAN GO UNDER, ONCE READ FROM THE LOAD (OR, FOR AN ORG-ONLY CHILD, ITS BLOCK)
export interface INewRecordsParent {
    parentObjectApiName: string;
    lookupFieldApiName: string;
    parentRecordCount: number;
    isParentRead: boolean;
}

// AN OBJECT'S NEW RECORDS AS THE HOST POSTS THEM: THE COUNTS AND PAGE 0
export interface IUpdaterNewRecordsMessage {
    command: 'updaterNewRecords';
    renderSequence: unknown;
    treeKey: unknown;
    objectApiName: unknown;
    parentObjectApiName?: unknown;
    lookupFieldApiName?: unknown;
    countPerParent?: unknown;
    recordCount?: unknown;
    pageCount?: unknown;
    columns?: unknown;
    rows?: unknown;
    // SET ONCE THE RECORDS WERE INSERTED (#725): NO PREVIEW IS LEFT, ONLY HOW MANY THE ORG NOW HOLDS
    insertedRecordCount?: unknown;
    // SET ONLY FOR RECORDS GENERATED WITH THE PARENTS THEY NEED FIRST (#751): EACH PARENT'S NEW RECORDS, PARENTS FIRST
    prerequisites?: unknown;
}

// A RECORD OF THE ORG A SEARCH FOUND, OR ONE THE READER CHOSE AS A PARENT (#822), AS THE HOST POSTS IT
export interface IAdapterFoundRecord {
    recordId: string;
    name: string;
}

// WHAT A SEARCH FOR A LOOKUP'S PARENTS FOUND (#822), READ AS UNTRUSTED
export interface IAdapterLookupSearchMessage {
    command: 'adapterLookupSearch';
    renderSequence: unknown;
    treeKey: unknown;
    objectApiName: unknown;
    fieldApiName: unknown;
    records?: unknown;
    failureText?: unknown;
}

// EVERY LOOKUP'S CHOSEN RECORDS (#822), WHOLE, EACH TIME ONE CHANGES
export interface IAdapterLookupChoicesMessage {
    command: 'adapterLookupChoices';
    renderSequence: unknown;
    treeKey: unknown;
    choices?: unknown;
}

// THE OBJECTS WITH TEST RECORDS STILL IN THE ORG (#860), WHOLE, EACH TIME THEY CHANGE; READ AS UNTRUSTED
export interface IAdapterTestRecordsMessage {
    command: 'adapterTestRecords';
    testRecords?: unknown;
}

// AN OBJECT'S Test run AND Delete test records BUTTONS (#860), panel/adapter/AdapterTestRun.ts
export interface IAdapterTestRunState {
    treeKey: string;
    objectApiName: string;
    testRunElement: HTMLButtonElement;
    deleteElement: HTMLButtonElement;
}

// WHAT STEP 1'S QUICK START SEARCH FOUND (#822), AND THAT ITS LOAD LANDED, READ AS UNTRUSTED
export interface IAdapterQuickStartSearchMessage {
    command: 'adapterQuickStartSearch';
    renderSequence: unknown;
    treeKey: unknown;
    parentObjectApiName: unknown;
    records?: unknown;
    failureText?: unknown;
}

export interface IAdapterQuickStartReadyMessage {
    command: 'adapterQuickStartReady';
    renderSequence: unknown;
    treeKey: unknown;
    parentObjectApiName: unknown;
    objectApiName: unknown;
    parentWhereClause: unknown;
}

// STEP 1'S "Or start from one record" ON SCREEN (#822): THE SEARCH OF ONE PARENT OBJECT, THE RECORD PICKED BY INDEX, THE OBJECT TO GENERATE, AND THE ELEMENTS A REDRAW FILLS
export interface IAdapterQuickStartState {
    parentObjectApiName: string;
    search: IAdapterLookupSearchState;
    pickedIndex: number | null;
    objectApiName: string;
    resultsElement: HTMLElement;
    failureElement: HTMLElement;
    inputElement: HTMLInputElement;
    searchButtonElement: HTMLButtonElement;
    objectSelectElement: HTMLSelectElement;
    loadButtonElement: HTMLButtonElement;
    reasonElement: HTMLElement;
    pickElements: HTMLInputElement[];
    // WHAT THE OBJECT SELECT AND THE RESULTS LAST DREW, SO A REDRAW REBUILDS NEITHER WHEN NOTHING CHANGED
    drawnOptionsKey: string | null;
    drawnResultsKey: string;
    pickGroupPrefix: string;
}

// ONE LOOKUP'S SEARCH ON SCREEN (#822): THE TEXT TYPED, THE LAST ANSWER AND THE RECORDS TICKED IN IT, BY INDEX
export interface IAdapterLookupSearchState {
    searchText: string;
    isSearching: boolean;
    hasAnswer: boolean;
    records: IAdapterFoundRecord[];
    failureText: string;
    tickedIndexes: Record<string, true>;
}

export interface IUpdaterNewRecordsPageMessage {
    command: 'updaterNewRecordsPage';
    renderSequence: unknown;
    treeKey: unknown;
    objectApiName: unknown;
    pageIndex?: unknown;
    rows?: unknown;
}

// A CONTROL OF A Parents ROW OR ITS SEARCH: DISABLED WITH THE REST WHILE A RUN IS IN FLIGHT
export type AdapterLookupControlElement = HTMLInputElement | HTMLSelectElement | HTMLButtonElement;

/*
    The objects Generate records creates first (#751, #838), as the reader set them up: each one's
    Under and Parents sources and the count typed, kept by object name so they survive a redraw,
    and a chain that drops an object and brings it back, while the list changes.
*/
export interface IAdapterPrerequisiteStepsState {
    element: HTMLElement;
    totalElement: HTMLElement;
    controlElements: AdapterLookupControlElement[];
    stepChoices: Record<string, { underLookupFieldApiName?: string; lookupSources: Record<string, NewRecordLookupSource> }>;
    countTexts: Record<string, string>;
    // EACH STEP'S "= 6 records", BY OBJECT: REWRITTEN AS COUNTS ARE TYPED, WITHOUT DRAWING THE ROWS AGAIN
    totalTextElements: Record<string, HTMLElement>;
    drawnKey: string;
    // THE TOTALS AS THE LAST DRAW SAW THE CHAIN: CALLED AS A COUNT IS TYPED, HERE OR IN THE OBJECT'S OWN COUNT BOX
    redrawTotals: () => void;
}

// THE "Generate new records" TAB OF ONE OBJECT: ITS OWN TICKS, TYPED VALUES AND COUNT, AND THE PAGE OF ITS PREVIEW ON SCREEN
export interface IUpdaterNewRecordsState {
    objectApiName: string;
    // WHAT THE NEW RECORDS CAN GO UNDER, AS THE LAST LOAD (OR, FOR AN ORG-ONLY CHILD, ITS BLOCK) SAYS; EMPTY BEFORE A LOAD
    readParents: () => INewRecordsParent[];
    readUnreadFieldApiNames: () => string[];
    // THE LOOKUP THE READER CHOSE IN Under (#735); null FOLLOWS THE FIRST THE LOAD OFFERS
    chosenLookupFieldApiName: string | null;
    underRowElement: HTMLElement;
    underSelectElement: HTMLSelectElement;
    // WHAT THE FILTER NARROWS THE ROWS TO (#830), AND THE TWO GROUPS OF CONTROLS AROUND THE ROWS IT HIDES MEANWHILE; null FOR NO NARROWING
    narrowedToLowerFieldNames: Record<string, true> | null;
    // Generate records, Insert records, THEIR REASON AND THE HOST'S REFUSAL: FIRST IN THE VIEW, HELD UNDER THE PINNED BARS (#839)
    actionsElement: HTMLElement;
    setupElement: HTMLElement;
    runElement: HTMLElement;
    // "Tag with parent name" (#820), OFF UNTIL THE READER TICKS IT
    tagBoxElement: HTMLInputElement;
    // THE LOOKUPS Under WAS LAST DRAWN WITH, SO A LOAD THAT OFFERS THE SAME ONES LEAVES THE READER'S CHOICE ALONE
    drawnParentsKey: string;
    // THE PARENTS ITS RECORDS NEED FIRST (#751, #838): EACH ONE'S Under, Parents AND COUNT, panel/adapter/AdapterPrerequisiteSteps.ts
    prerequisiteSteps: IAdapterPrerequisiteStepsState;
    // Parents (#822): THE SOURCE PICKED FOR EACH LOOKUP BY FIELD NAME (NO KEY FOLLOWS THE RULE'S DEFAULT) AND ITS BLOCK; EACH LOOKUP'S SEARCH IS THE TREE'S
    lookupSources: Record<string, NewRecordLookupSource>;
    lookupSourcesElement: HTMLElement;
    lookupSourceControlElements: AdapterLookupControlElement[];
    drawnLookupSourcesKey: string;
    selectedView: UpdaterObjectView;
    // SET FOR A TREE OBJECT, WHOSE HEADER BUTTON SWITCHES ITS SECTION BETWEEN THE TWO VIEWS; AN ORG-ONLY CHILD'S BLOCK HAS NEITHER
    headerButtonElement?: HTMLButtonElement;
    viewElements?: Record<UpdaterObjectView, HTMLElement>;
    fieldTreeState: IUpdaterFieldTreeState;
    fieldStates: IUpdaterFieldRowState[];
    fieldObjectState: IUpdaterFieldObjectState;
    // EACH FIELD'S LOCK WITH NOTHING UNREAD: THE MODEL'S, OR THE ORG'S FOR A FIELD THE LAST LOAD DESCRIBED (#837); A LOAD THAT READS THE FIELD AGAIN PUTS IT BACK
    baseLockReasons: string[];
    describedFields: INewRecordsDescribedFieldsState;
    headingElement: HTMLElement;
    countInputElement: HTMLInputElement;
    countLabelElement: HTMLElement;
    refusalElement: HTMLElement;
    generateElement: HTMLButtonElement;
    insertElement: HTMLButtonElement;
    testRun: IAdapterTestRunState;
    reasonElement: HTMLElement;
    previewElement: HTMLElement;
    previewPageIndex: number;
    // THE ROWS OF A PAGE PAST THE FIRST; null WHILE PAGE 0 OF THE MESSAGE IS ON SCREEN
    previewRows: unknown[] | null;
    isPageRequested: boolean;
    pagerElements?: { previousElement: HTMLButtonElement; nextElement: HTMLButtonElement; isPreviousAtEnd: boolean; isNextAtEnd: boolean } | null;
    // THE TREECIPE TAB'S CONTROLS ROW (#748), PANEL-ONLY: THEY CHANGE ONLY THIS PANEL'S TICKS AND WHICH ROWS SHOW
    object: { objectApiName: string };
    selectAllCheckElement: HTMLElement;
    selectAllElement: HTMLButtonElement;
    selectAllCheckedState: FieldScopeCheckedState;
    selectStandardCheckElement: HTMLElement;
    selectStandardElement: HTMLButtonElement;
    selectStandardCheckedState: FieldScopeCheckedState;
    fieldsToFill: IAdapterFieldsToFillState;
    markerFilterKinds: FieldMarkerFilterKind[];
    markerFilterToggleElements?: Partial<Record<FieldMarkerFilterKind, HTMLButtonElement>>;
}

// GENERATE NEW RECORDS' TWO FIELD SECTIONS (#831): THE "Fields to fill" BOX AND "Other fields" BELOW IT, WHICH SHARE THE PANEL'S ROW ELEMENTS
export interface IAdapterFieldsToFillState {
    requiredElement: HTMLElement;
    // THE FIELD KEYS THE "Required and not filled" LINE WAS LAST DRAWN WITH, SO A REDRAW THAT CHANGES NONE LEAVES ITS BUTTONS ALONE
    drawnRequiredKey: string;
    noneNoteElement: HTMLElement;
    filledRowsElement: HTMLElement;
    otherToggleElement: HTMLButtonElement;
    otherRowsElement: HTMLElement;
    // WHAT THE READER LEFT "Other fields" AT, KEPT WHILE THE VIEWS ARE SWITCHED AND WHILE SOMETHING ELSE HOLDS IT OPEN
    isOtherFieldsOpen: boolean;
}

export type UpdaterEditKind = 'markRow' | 'unmarkRow' | 'generateCell' | 'generateColumn' | 'resetCell' | 'resetColumn' | 'resetObject' | 'typeCell' | 'catalogCell';

// ONE MORE PAGE OF ONE OBJECT'S RECORD TABLE (#720)
export interface IUpdaterRecordsPageMessage {
    renderSequence: unknown;
    treeKey: unknown;
    objectApiName?: unknown;
    pageIndex?: unknown;
    rows?: unknown;
    recordLinks?: unknown;
    lookupLinks?: unknown;
    markedRowIndexes?: unknown;
    changedCells?: unknown;
    cutCells?: unknown;
    editSummary?: unknown;
}

// THE HOST LET THE LOADED RECORDS GO: BACK TO STEP 1 (#720)
export interface IUpdaterParentChangeMessage {
    renderSequence: unknown;
    treeKey: unknown;
}

export interface IUpdaterRecordsMessage {
    renderSequence: unknown;
    treeKey: unknown;
    objects?: Array<IUpdaterPreviewObject | null>;
    orgLabel?: unknown;
    recordLinkSequence?: unknown;
    // THE TREE AS THE LOAD LEFT IT (#751), READ WITH RecipeCockpitNewRecordPrerequisites.readGraph
    prerequisiteGraph?: unknown;
}

export interface IUpdaterSnapshotsMessage {
    renderSequence: unknown;
    treeKey: unknown;
    snapshotNames?: unknown;
    hiddenSnapshotCount?: unknown;
    snapshotsSequence?: unknown;
}

// WHAT "Retrieve latest metadata" FOUND (#445), WITH WHAT THE HOST OFFERS FOR A FIELD ONLY THE ORG HOLDS (#446)
export interface IAdapterOrgOnlyOffer {
    fieldTypeWithSize?: unknown;
    expression?: unknown;
    note?: unknown;
    lockReason?: unknown;
}

export interface IAdapterFieldChange {
    fieldApiName?: unknown;
    fieldLabel?: unknown;
    fieldType?: unknown;
    status?: unknown;
    differences?: unknown;
    orgOnly?: IAdapterOrgOnlyOffer | null;
}

export interface IAdapterNewChildObject {
    childObjectApiName?: unknown;
    fieldApiName?: unknown;
}

export interface IAdapterObjectChanges {
    objectApiName?: unknown;
    fieldChanges?: Array<IAdapterFieldChange | null>;
    newChildObjects?: IAdapterNewChildObject[];
    moreNewChildObjectCount?: unknown;
    isRetrieved?: unknown;
}

export interface IAdapterChangesMessage {
    renderSequence?: unknown;
    treeKey?: unknown;
    objects?: Array<IAdapterObjectChanges | null>;
    orgLabel?: unknown;
    childObjectsNote?: unknown;
}

// "Add to data set" (#447): THE BLOCK THE HOST PREPARED, AND THE PREVIEW IT GENERATED
export interface IAdapterChildField {
    fieldApiName?: unknown;
    fieldLabel?: unknown;
    fieldTypeWithSize?: unknown;
    fieldType?: unknown;
    expression?: unknown;
    lockReason?: unknown;
    note?: unknown;
    isRequired?: unknown;
}

export interface IAdapterChildBlockMessage {
    renderSequence: unknown;
    treeKey: unknown;
    parentObjectApiName?: unknown;
    childObjectApiName?: unknown;
    lookupFieldApiName?: unknown;
    parentRecordCount?: unknown;
    orgLabel?: unknown;
    fakerService?: unknown;
    fields?: IAdapterChildField[];
    unreadableFieldCount?: unknown;
}

// A PREVIEW THAT CAN OPEN ITS RECORDS (#556): ITS ACK IS THE ONLY THING THAT MAKES THEM ROUTABLE
export interface IRecordLinksMessage {
    renderSequence?: unknown;
    recordLinkSequence?: unknown;
}

/*
    A field row the Adapter's own parts draw (buildUpdaterFieldRow): a recipe field, a field only the
    org holds that the host offered (#446), or a new child's field (#447). The elements are made when
    the row is drawn.
*/
export interface IUpdaterFieldRowState {
    field: IAdapterField;
    fieldKey: string;
    lockReason: string;
    orgOnlyNote?: string;
    // SET ONLY ON A FIELD READ ONLY FROM THE RECIPE FILE WHOSE OBJECT THE LAST LOAD DID NOT DESCRIBE (#837)
    orgNote?: string;
    fieldChange?: IAdapterFieldChange | null;
    childObject?: null;
    orgChange: IAdapterFieldChange | null;
    isMatch: boolean;
    rowElement: HTMLElement | null;
    chooseElement: HTMLButtonElement | null;
    editButtonElement: HTMLButtonElement | null;
    editBadgeElement: HTMLElement | null;
    editedValueElement: HTMLElement | null;
    expressionRowElement: HTMLElement | null;
    editorElement: HTMLElement | null;
    // GENERATE NEW RECORDS' SAMPLE DIE AND ITS EXAMPLE (#748), SET ONLY WHERE THE ROW DRAWS IT; HIDDEN WHILE THE ROW HOLDS A TYPED VALUE
    fakerValueTestElement?: HTMLButtonElement | null;
    fakerValueExampleElement?: HTMLElement | null;
    isEditorOpen: boolean;
    // THE OPEN EDITOR'S "Hard-coded value / Faker function" (#808), WHOSE LIST CLOSES WITH IT
    editorValueSourceChoice?: IFieldValueSourceChoice | null;
}

/*
    What Generate new records keeps of the fields the load's describe types (#837): each row's
    field and lock as the model gave them, the load they were last drawn for, and how a row is
    built again once its type or lock changes.
*/
export interface INewRecordsDescribedFieldsState {
    recipeFields: IAdapterField[];
    recipeLockReasons: string[];
    drawnForLoadedRecords: IUpdaterPreviewObject | null;
    readLoadedRecords: () => IUpdaterPreviewObject | null;
    rebuildFieldRow: (fieldState: IUpdaterFieldRowState) => void;
}

// A RECIPE FIELD'S ROW, WHICH THE FILTER READS
export interface IUpdaterRecipeFieldState extends IUpdaterFieldRowState {
    searchText: string;
    orgSearchText: string;
}

// A FIELD ONLY THE ORG HOLDS (#446): NO ROW SINCE #829, A MARK ON ITS COLUMN OR A NAME ON ITS OBJECT'S CHIP; THE FILTER FINDS IT
export interface IAdapterOrgOnlyFieldState extends Omit<IUpdaterFieldRowState, 'field'> {
    field: IAdapterField | null;
    fieldChange: IAdapterFieldChange;
    childObject: null;
    searchText: string;
    orgSearchText: string;
}

// A CUSTOM CHILD OBJECT ONLY THE ORG HOLDS, UNDER ITS PARENT, WITH "Add to data set" (#447)
export interface IAdapterChildObjectRowState {
    fieldChange: null;
    childObject: IAdapterNewChildObject;
    field?: undefined;
    searchText: string;
    isMatch: boolean;
    rowElement: HTMLElement | null;
    addElement?: HTMLButtonElement;
}

export type AdapterOrgOnlyRowState = IAdapterOrgOnlyFieldState | IAdapterChildObjectRowState;

// WHAT A FIELD ROW READS OF ITS OBJECT; A NEW CHILD'S BLOCK (#447) BUILDS ONE OF ITS OWN
export interface IUpdaterFieldObjectState {
    object: IAdapterObjectName;
    chosenFieldCount: number;
    countText: string;
    countElement: HTMLElement;
    loadedRecords: IUpdaterPreviewObject | null;
}

export interface IUpdaterObjectState extends IUpdaterFieldObjectState {
    object: IAdapterObject;
    element: HTMLElement;
    toggleElement: HTMLButtonElement;
    bodyElement: HTMLElement;
    orgChanges: IAdapterObjectChanges | null;
    orgChangesChipElement: HTMLElement;
    newChildObjectsElement: HTMLElement | null;
    orgOnlyFieldStates: AdapterOrgOnlyRowState[];
    // THE LOADED TABLE'S HEADER MARKS, ONE PER COLUMN, REPLACED WITH THE TABLE (#829)
    columnOrgMarks: Array<{ fieldApiName: string; element: HTMLElement }>;
    moreNewChildObjectCount?: number;
    objectSearchText: string;
    isBodyBuilt: boolean;
    isExpanded: boolean;
    isExpandedByReader: boolean;
    matchingFieldCount: number;
    // THE FIELDS THE FILTER FOUND, BY LOWER-CASED NAME (#830); null WHILE NOTHING OF THE OBJECT IS NARROWED: THE FILTER IS EMPTY OR FOUND THE OBJECT'S OWN NAME
    narrowedToLowerFieldNames: Record<string, true> | null;
    // THOSE NAMES JOINED, null FOR null: HOW THE FILTER TELLS A KEYSTROKE THAT CHANGED NOTHING FOR THIS OBJECT
    drawnNarrowingKey: string | null;
    // THE LOADED TABLE'S COLUMNS, EACH WITH ITS HEADER AND CELLS, REPLACED WITH THE TABLE: WHAT THE FILTER SHOWS AND HIDES
    recordColumns: Array<{ fieldApiName: string; elements: HTMLElement[] }>;
    recordsElement: HTMLElement | null;
    loadedRecordsLinkSequence?: unknown;
    // THE PAGE OF ITS RECORD TABLE ON SCREEN, AND THE ONE ASKED FOR AND NOT YET ANSWERED (#720)
    loadedRecordsPageIndex: number;
    requestedRecordsPageIndex: number | null;
    // isPreviousAtEnd / isNextAtEnd: WHAT THE PAGE ITSELF DISABLES, KEPT SO A RUN'S HOLD CAN BE LIFTED AGAIN
    recordsPagerElements?: { previousElement: HTMLButtonElement; nextElement: HTMLButtonElement; isPreviousAtEnd: boolean; isNextAtEnd: boolean } | null;
    // THE EDIT BUTTON LAST PRESSED (#721): WHERE THE KEYBOARD'S PLACE GOES BACK TO WHEN THE HOST'S ANSWER REDRAWS THE TABLE
    pressedEditKey?: string | null;
    // SET FOR AN OBJECT BELOW THE CHOSEN PARENT: THE HEADER BUTTON WITH ITS ROW (#735), THE GENERATE PANEL ONCE ITS SECTION IS BUILT (#722)
    newRecordsButtonElement?: HTMLButtonElement;
    newRecords?: IUpdaterNewRecordsState;
    // THE TABLE'S EDIT BUTTONS (#721), EACH WITH WHETHER THE EDITS THEMSELVES LEAVE IT NOTHING TO DO; ALL ARE HELD WHILE A RUN HOLDS THE RECORDS
    // editKey NAMES THE BUTTON BY WHAT IT DOES AND WHERE, SO THE KEYBOARD'S PLACE SURVIVES THE TABLE BEING REDRAWN
    editButtonElements?: Array<{ element: HTMLButtonElement; isDisabledByEdits: boolean; editKey: string }>;
    whereInputElement?: HTMLInputElement;
    fieldStates: IUpdaterRecipeFieldState[];
}

// WHAT A FIELD ROW READS AND WRITES OF ITS CARD; A NEW CHILD'S BLOCK (#447) KEEPS ONE OF ITS OWN, SO NOTHING IN IT TOUCHES THE CARD'S CHOICE
export interface IUpdaterFieldTreeState {
    tree: IAdapterTreeKey;
    // A NEW CHILD'S FIELDS ARE CHOSEN AND TYPED (#447); THE CARD'S OWN ARE CHANGED IN ITS RECORD TABLE (#721), SO ITS ROWS ONLY DESCRIBE THEM
    isFieldChoiceOffered: boolean;
    updaterChosenFieldKeys: Record<string, true>;
    updaterEditedValues: Record<string, string>;
    updaterObjectStates: IUpdaterObjectState[] | null;
    updaterSummaryElement?: HTMLElement | null;
}

export interface IAdapterChild {
    parentObjectApiName: string;
    childObjectApiName: string;
    lookupFieldApiName: string;
    editorElement: HTMLElement;
    // THE SAME PANEL A TREE OBJECT'S "Generate new records" TAB HOLDS (#722)
    newRecords: IUpdaterNewRecordsState;
}

export interface IUpdaterSnapshotButton {
    element: HTMLButtonElement;
    snapshotName: string;
}

/*
    The parts of a tree card's state this tab reads and writes; the card builds the rest. The
    elements are made by buildUpdaterTab, and every function that can run before it checks the
    element it draws on first.
*/
export interface IAdapterTreeState extends IUpdaterFieldTreeState {
    tree: IAdapterTree;
    objectStates: IAdapterTreeObjectState[];
    searchQueries: Record<string, string>;
    searchTexts: Record<string, string>;
    updaterCardObjectApiNames: string[];
    updaterStep: string;
    updaterParentObjectApiName: string;
    updaterParentWhereText: string;
    updaterWhereTexts: Record<string, string>;
    updaterExpandedObjectKeys: Record<string, true>;
    updaterRecordsMessage: IUpdaterRecordsMessage | null;
    // EACH OBJECT'S NEW RECORDS (#722) AS LAST POSTED, BY OBJECT NAME, WITH NO PROTOTYPE
    updaterNewRecordsMessages: Record<string, IUpdaterNewRecordsMessage>;
    // THE RECORDS THE HOST HOLDS AS CHOSEN FOR EACH LOOKUP (#822), BY "Object.Field", WITH NO PROTOTYPE
    adapterLookupChoices: Record<string, IAdapterFoundRecord[]>;
    // EACH LOOKUP'S "Choose existing records" SEARCH (#822, #838), BY "Object.Field", WITH NO PROTOTYPE: THE OBJECT GENERATED AND EACH ONE CREATED FIRST
    adapterLookupSearches: Record<string, IAdapterLookupSearchState>;
    adapterQuickStart: IAdapterQuickStartState | null;
    adapterChangesMessage: IAdapterChangesMessage | null;
    adapterChild: IAdapterChild | null;
    adapterChildBlockMessage: IAdapterChildBlockMessage | null;
    isUpdaterSnapshotsWanted?: boolean;
    updaterParentStepElement: HTMLElement;
    updaterStructureStepElement: HTMLElement;
    updaterStructureHeadingElement: HTMLElement;
    updaterParentSelectElement: HTMLSelectElement;
    updaterParentWhereInputElement: HTMLInputElement;
    updaterParentChipElement: HTMLElement;
    updaterChangeParentElement?: HTMLButtonElement;
    updaterSearch?: ITabSearchView;
    updaterRetrieveMetadataElement?: HTMLButtonElement;
    updaterOrgChangesNoteElement?: HTMLElement;
    updaterApplyRetrievedElement?: HTMLButtonElement;
    updaterLoadCard: IActionCardView;
    updaterLoadButtonElement?: HTMLButtonElement;
    updaterLoadNoteElement: HTMLElement;
    updaterUpdateCard?: IActionCardView;
    updaterUpdateButtonElement: HTMLButtonElement;
    // "Create Treecipe from loaded records" (#803) AND THE LINE THAT SAYS WHY IT IS OFF
    adapterCreateTreecipeElement?: HTMLButtonElement;
    adapterCreateTreecipeReasonElement?: HTMLElement;
    updaterObjectsElement: HTMLElement;
    updaterNoObjectsMatchElement: HTMLElement;
    updaterSnapshotListElement?: HTMLElement;
    updaterSnapshotButtonElements?: IUpdaterSnapshotButton[];
}

// WHAT THIS TAB POSTS; THE HOST'S ROUTER CHECKS EACH FIELD AGAIN (routePanelMessage)
export interface IUpdaterObjectRequest {
    objectApiName: string;
    whereClause: string;
}

export interface IAdapterChildFieldRequest {
    fieldApiName: string;
    value?: string;
}

export type AdapterPanelMessage =
    | { command: 'loadUpdaterRecords'; treeKey: string; renderSequence: number; parentObjectApiName: string; objects: IUpdaterObjectRequest[] }
    | { command: 'loadUpdaterRecordsPage'; treeKey: string; renderSequence: number; objectApiName: string; pageIndex: number }
    | { command: 'changeUpdaterParent'; treeKey: string; renderSequence: number }
    | { command: 'editUpdaterRecords'; treeKey: string; renderSequence: number; objectApiName: string; pageIndex: number; editKind: UpdaterEditKind; rowIndex?: number; columnIndex?: number; value?: string; catalogEntryId?: string }
    | { command: 'updateUpdaterRecords'; treeKey: string }
    | { command: 'loadUpdaterSnapshots'; treeKey: string; renderSequence: number }
    | { command: 'updaterSnapshotsRendered'; renderSequence: number; treeKey: string; snapshotsSequence: unknown }
    | { command: 'restoreUpdaterSnapshot'; treeKey: string; snapshotName: string }
    | { command: 'retrieveAdapterMetadata'; treeKey: string; renderSequence: number; parentObjectApiName: string }
    | { command: 'applyAdapterRetrievedFiles'; treeKey: string; renderSequence: unknown }
    | { command: 'prepareAdapterChild'; treeKey: string; renderSequence: number; parentObjectApiName: string; childObjectApiName: string; lookupFieldApiName: string }
    | { command: 'generateUpdaterNewRecords'; treeKey: string; renderSequence: number; objectApiName: string; lookupFieldApiName?: string; countPerParent: number; prerequisites?: Array<{ objectApiName: string; countPerParent: number }>; optionalLookupKeys?: string[]; lookupSources?: Record<string, NewRecordLookupSource>; stepChoices?: Record<string, { underLookupFieldApiName?: string; lookupSources: Record<string, NewRecordLookupSource> }>; tagWithParentName: boolean; fields: IAdapterChildFieldRequest[] }
    | { command: 'searchAdapterLookupRecords'; treeKey: string; renderSequence: number; objectApiName: string; fieldApiName: string; searchText: string }
    | { command: 'chooseAdapterLookupRecords'; treeKey: string; renderSequence: number; objectApiName: string; fieldApiName: string; recordIndexes: number[] }
    | { command: 'searchAdapterQuickStart'; treeKey: string; renderSequence: number; parentObjectApiName: string; searchText: string }
    | { command: 'quickStartAdapterLoad'; treeKey: string; renderSequence: number; parentObjectApiName: string; recordIndex: number; objectApiName: string }
    | { command: 'loadUpdaterNewRecordsPage'; treeKey: string; renderSequence: number; objectApiName: string; pageIndex: number }
    | { command: 'insertUpdaterNewRecords'; treeKey: string; renderSequence: number; objectApiName: string }
    // A TEST RUN (#860) POSTS WHAT Generate records DOES; THE HOST MAKES EVERY COUNT 1
    | { command: 'testRunUpdaterNewRecords'; treeKey: string; renderSequence: number; objectApiName: string; lookupFieldApiName?: string; countPerParent: number; prerequisites?: Array<{ objectApiName: string; countPerParent: number }>; optionalLookupKeys?: string[]; lookupSources?: Record<string, NewRecordLookupSource>; stepChoices?: Record<string, { underLookupFieldApiName?: string; lookupSources: Record<string, NewRecordLookupSource> }>; tagWithParentName: boolean; fields: IAdapterChildFieldRequest[] }
    | { command: 'searchAdapterLookupRecords'; treeKey: string; renderSequence: number; objectApiName: string; fieldApiName: string; searchText: string }
    | { command: 'chooseAdapterLookupRecords'; treeKey: string; renderSequence: number; objectApiName: string; fieldApiName: string; recordIndexes: number[] }
    | { command: 'searchAdapterQuickStart'; treeKey: string; renderSequence: number; parentObjectApiName: string; searchText: string }
    | { command: 'quickStartAdapterLoad'; treeKey: string; renderSequence: number; parentObjectApiName: string; recordIndex: number; objectApiName: string }
    | { command: 'deleteAdapterTestRecords'; treeKey: string; renderSequence: number; objectApiName: string };
