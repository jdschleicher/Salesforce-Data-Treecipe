import * as vscode from 'vscode';
import { RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH } from './RecipeCockpitTreecipeFieldEditorConstants';
import {
    RECIPE_COCKPIT_ADAPTER_CHILD_NOT_LOADED_REASON,
    RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT,
    RECIPE_COCKPIT_ADAPTER_CHILD_NO_PARENTS_REASON,
    RECIPE_COCKPIT_ADAPTER_CHILD_PARENT_EXCLUDED_REASON_PREFIX,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL,
    RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH,
    NewRecordsReason
} from './RecipeCockpitAdapterConstants';
import { RecipeCockpitRecipeWriter } from '../RecipeWriter/RecipeCockpitRecipeWriter';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import { IRecipeCockpitPreviewRecordLinks } from './RecipeCockpitQuery';
import {
    IUpdateRecordResult,
    IUpdateRecordValues
} from './RecipeCockpitRecordUpdate';
import {
    IRecipeCockpitUpdaterObjectRequest,
    RecipeCockpitTreeUpdaterQuery
} from './RecipeCockpitTreeUpdaterQuery';
import {
    IOrgObjectChanges
} from './RecipeCockpitOrgChangeDetection';
import {
    RECIPE_COCKPIT_ADAPTER_APPLY_BUSY_REFUSAL,
    RecipeCockpitAdapterMetadata
} from './RecipeCockpitAdapterMetadata';
import { RecipeCockpitAdapterRecords } from './RecipeCockpitAdapterRecords';
import {
    RECIPE_COCKPIT_UPDATER_EDIT_RULES,
    RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE,
    RecipeCockpitAdapterEdits
} from './RecipeCockpitAdapterEdits';
import { RecipeCockpitAdapterNewRecords } from './RecipeCockpitAdapterNewRecords';
import {
    IRecipeCockpitAdapterTestRecordsMessage,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_AND_GENERATE_LABEL,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_AND_INSERT_LABEL,
    RecipeCockpitAdapterTestRun
} from './RecipeCockpitAdapterTestRun';
import {
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_BUSY_REFUSAL,
    RecipeCockpitAdapterNewRecordsInsert
} from './RecipeCockpitAdapterNewRecordsInsert';
import type {
    IRecipeCockpitDescribedRecipeFieldView,
    IRecipeCockpitUpdaterColumnEditView,
    IRecipeCockpitUpdaterEditSummary,
    RecipeCockpitUpdaterEditKind
} from './RecipeCockpitAdapterEdits';
import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import type { IRecipeCockpitHubForDatasetsTab } from './RecipeCockpitDatasetsHost';
import {
    INewRecordPrerequisiteGraph,
    INewRecordStepChoice,
    NewRecordLookupSource,
    RecipeCockpitNewRecordPrerequisites
} from './RecipeCockpitNewRecordPrerequisites';
import { RecipeCockpitAdapterQuickStart } from './RecipeCockpitAdapterQuickStart';
import { RecipeCockpitAdapterRecordSearch } from './RecipeCockpitAdapterRecordSearch';
import { RecipeCockpitAdapterRecordSearchQuery } from './RecipeCockpitAdapterRecordSearchQuery';
// TYPES ONLY: THE HUB IMPORTS THIS FILE'S TAB, AND A HOST NEVER LOADS THE HUB'S CODE
import type { IRecipeCockpitHubForTreecipeDataOrgs } from './RecipeCockpitTreecipeDataOrgs';
import type { RecipeCockpitService } from './RecipeCockpitService';
import type {
    IRecipeCockpitFieldViewModel,
    IRecipeCockpitPanelMessage,
    IRecipeCockpitPanelState
} from './RecipeCockpitViewModel';
import { RecipeCockpitTreecipeDataOrgs } from './RecipeCockpitTreecipeDataOrgs';
import { RecipeFakerCatalog } from '../RecipeFakerCatalog/RecipeFakerCatalog';
import { RecipeCockpitFieldExample } from './RecipeCockpitFieldExample';
import type { IRecipeCockpitFakerCatalogExampleMessage } from './RecipeCockpitViewModel';

/*
    The Treecipe Adapter tab's host half (moved out of the hub by #668, after #665's pattern): the
    messages it answers and the actions they route to. What a run does is
    RecipeCockpitAdapterMetadata (retrieve, apply, add child), RecipeCockpitAdapterRecords (load,
    update, restore) and RecipeCockpitAdapterEdits (marked rows and changed cells, #721); what they
    hold between clicks is RecipeCockpitAdapterState. They load one way: this file, then Metadata,
    then Records, then Edits, then State. The hub owns the panel, its state and
    every allow-list, and promotes the lists on the panel's acks.
*/

/*
    What the Treecipe Adapter's files read and call on the hub, and nothing else: the hub class itself,
    narrowed to these names and read-only, so a read after an await sees the panel and state open now.
    It is also the Data Sets tab's hub type, since an update that lands posts its adapted data set
    through RecipeCockpitDatasetsHost.postAddedDataset.
*/
export type IRecipeCockpitHubForAdapterTab = Readonly<Pick<typeof RecipeCockpitService,
    'buildConfirmOrg' |
    'confirmInPanel' |
    'isApplyHeldByAnotherRun' |
    'offerStagedField' |
    'postToPanel' |
    'readSourceApiVersion' |
    'readTreeFakerService' |
    'recipeCockpitPanel' |
    'recipeCockpitPanelState' |
    'resolveFixedValueKind' |
    'resolveTreeRunArtifactsLocation' |
    'resolveTreeSnapshotLocations' |
    'runCancellableRetrieve' |
    'showMetadataRetrieveNotification' |
    'validateFixedValueInput'>> & IRecipeCockpitHubForDatasetsTab & IRecipeCockpitHubForTreecipeDataOrgs;

export interface IRecipeCockpitUpdaterLoadStateMessage {
    command: 'updaterLoadState';
    isRunning: boolean;
    treeKey: string;
    // A VALUE GENERATION (#417), AN UPDATE (#418), A RESTORE (#419) AND A METADATA RETRIEVE (#445) SHARE THE LOAD'S ONE RUN PER WINDOW; ABSENT IS A LOAD
    // A NEW CHILD OBJECT'S RETRIEVE AND ITS GENERATION (#447) SHARE IT TOO
    runKind?: 'generate' | 'update' | 'restore' | 'retrieve' | 'apply' | 'prepareChild' | 'generateNew' | 'insertNew' | 'testRunNew' | 'deleteTestNew';
    // AN UPDATE OR A RESTORE THAT SENT A REQUEST ENDS WITH THIS: THE LOADED RECORDS AND THEIR VALUES ARE SPENT, SO THE PANEL LETS THEM GO
    isRecordsSpent?: true;
    // generateNew AND insertNew ONLY: THE OBJECT WHOSE NEW RECORDS ARE BEING GENERATED (#722) OR INSERTED (#725), SO A REOPENED PANEL KNOWS WHICH BUTTON IS RUNNING
    objectApiName?: string;
}

/*
    "Retrieve latest metadata" (#445): per object step 2 drew, whether the org's retrieve brought it
    and its fields that are new or changed against this project. Names, types, labels and one-line
    differences only; the staged files stay on the host.
*/
export interface IRecipeCockpitAdapterMetadataChangesMessage {
    command: 'adapterMetadataChanges';
    renderSequence: number;
    treeKey: string;
    orgLabel: string;
    objects: IOrgObjectChanges[];
    // WHY NEW CHILD OBJECTS ARE NOT LISTED FOR SOME OR ALL OBJECTS
    childObjectsNote?: string;
}

// ONE OBJECT NEW RECORDS CAN GO UNDER (#735): ITS LOOKUP, HOW MANY OF IT THE LOAD READ, AND WHETHER THE LOAD READ IT AT ALL
export interface IRecipeCockpitUpdaterNewRecordsParentView {
    parentObjectApiName: string;
    lookupFieldApiName: string;
    parentRecordCount: number;
    isParentRead: boolean;
}

// ONE OBJECT'S RECORDS AS THE PANEL IS SENT THEM: COUNTS AND A PREVIEW AS TEXT, OR WHY THEY COULD NOT BE READ
export interface IRecipeCockpitUpdaterObjectRecordsViewModel {
    objectApiName: string;
    totalSize: number;
    recordCount: number;
    isTruncated: boolean;
    columns: string[];
    rows: string[][];
    hiddenColumnCount: number;
    failureMessage?: string;
    // NOT QUERIED: THE LOAD HAD SPENT ITS RECORD CAP OR VALUE BUDGET ON THE OBJECTS BEFORE IT
    skippedReason?: string;
    // THE ROWS WHOSE Id OPENS THE RECORD (#556)
    recordLinks?: IRecipeCockpitPreviewRecordLinks;
    // HOW MANY PAGES ITS TABLE HAS (#720); rows IS PAGE 0, AND THE REST ARE ASKED FOR WITH loadUpdaterRecordsPage
    pageCount: number;
    // PER LOOKUP COLUMN, THE ROWS WHOSE CELL HOLDS A WHOLE RECORD Id (#720)
    lookupLinks?: IRecipeCockpitPreviewRecordLinks[];
    // RECIPE FIELDS THE ORG DOES NOT DESCRIBE TO THIS USER, LEFT OUT OF THE QUERY (#720)
    unreadFieldApiNames?: string[];
    // SET ONLY FOR AN OBJECT THE LOAD DESCRIBED (#837): ITS FIELDS READ ONLY FROM THE RECIPE FILE, AS THE ORG TYPES THEM
    describedRecipeFields?: IRecipeCockpitDescribedRecipeFieldView[];
    // "Edit existing records" (#721): PER COLUMN, WHY IT IS LOCKED OR WHETHER IT HAS A 🎲; THEN PAGE 0'S MARKED ROWS AND CHANGED CELLS, AND THE OBJECT'S TOTALS
    columnEdits?: IRecipeCockpitUpdaterColumnEditView[];
    markedRowIndexes?: number[];
    changedCells?: Array<[number, number]>;
    cutCells?: Array<[number, number]>;
    editSummary?: IRecipeCockpitUpdaterEditSummary;
    // "Generate new records" (#722, #735): SET FOR EVERY OBJECT BELOW THE PARENT, READ OR NOT -- EACH OBJECT ITS NEW RECORDS CAN GO UNDER, THE LOOKUP THAT HOLDS ITS Id,
    // HOW MANY OF IT WERE LOADED, AND WHETHER THE LOAD READ IT AT ALL; THE NARROWING LOOKUP FIRST
    newRecordsParents?: IRecipeCockpitUpdaterNewRecordsParentView[];
}

// ONE MORE PAGE OF ONE OBJECT'S TABLE (#720): ITS ROWS AND LINKS ONLY, SINCE THE COLUMNS ARE THE LOAD'S
export interface IRecipeCockpitUpdaterRecordsPageMessage {
    command: 'updaterRecordsPage';
    renderSequence: number;
    treeKey: string;
    objectApiName: string;
    pageIndex: number;
    rows: string[][];
    recordLinks?: IRecipeCockpitPreviewRecordLinks;
    lookupLinks?: IRecipeCockpitPreviewRecordLinks[];
    // THE PAGE AS IT READS NOW (#721): ITS MARKED ROWS, ITS CHANGED CELLS AND THE OBJECT'S TOTALS
    markedRowIndexes: number[];
    changedCells: Array<[number, number]>;
    cutCells: Array<[number, number]>;
    editSummary: IRecipeCockpitUpdaterEditSummary;
}

// AN OBJECT'S NEW RECORDS (#722) AS THE PANEL IS SENT THEM: THE COUNTS AND PAGE 0 AS TEXT, THE LOOKUP TO THE PARENT FIRST. THE RECORDS STAY ON THE HOST
export interface IRecipeCockpitUpdaterNewRecordsMessage {
    command: 'updaterNewRecords';
    renderSequence: number;
    treeKey: string;
    objectApiName: string;
    parentObjectApiName: string;
    // THE LOOKUP THE RECORDS WERE GENERATED UNDER (#735): THE PANEL REFUSES TO INSERT THEM WHILE Under NAMES ANOTHER
    lookupFieldApiName: string;
    countPerParent: number;
    recordCount: number;
    pageCount: number;
    columns: string[];
    rows: string[][];
    // SET ONCE THE RECORDS WERE INSERTED (#725): THE HOST HAS LET THEM GO, SO THERE IS NO PREVIEW, ONLY HOW MANY THE ORG NOW HOLDS
    insertedRecordCount?: number;
    // SET ONLY FOR RECORDS GENERATED WITH THE PARENTS THEY NEED FIRST (#751): EACH PREREQUISITE'S NEW RECORDS, PARENTS FIRST, THE FIRST PAGE OF EACH
    prerequisites?: IRecipeCockpitUpdaterPrerequisitePreview[];
}

export interface IRecipeCockpitUpdaterPrerequisitePreview {
    objectApiName: string;
    recordCount: number;
    // "1 per Account record", OR "3 in all" FOR AN OBJECT THAT NEEDS NO PARENT
    countText: string;
    columns: string[];
    rows: string[][];
}

export interface IRecipeCockpitUpdaterNewRecordsPageMessage {
    command: 'updaterNewRecordsPage';
    renderSequence: number;
    treeKey: string;
    objectApiName: string;
    pageIndex: number;
    rows: string[][];
}

// THE HOST LET THE LOADED RECORDS GO, OR HELD NONE: THE PANEL GOES BACK TO STEP 1 (#720)
export interface IRecipeCockpitUpdaterParentChangeMessage {
    command: 'updaterParentChange';
    renderSequence: number;
    treeKey: string;
}

/*
    The records a load read (#416), as counts and previews only: the records themselves stay on the
    host for the slices that update them. Drawn only on the model it was loaded on.
*/
export interface IRecipeCockpitUpdaterRecordsMessage {
    command: 'updaterRecords';
    renderSequence: number;
    treeKey: string;
    orgLabel: string;
    objects: IRecipeCockpitUpdaterObjectRecordsViewModel[];
    // EVERY OBJECT OF THE TREE AS THIS LOAD LEFT IT (#751): THE PANEL FINDS THE PARENTS AN OBJECT'S NEW RECORDS NEED FIRST FROM IT, AS THE HOST DOES
    prerequisiteGraph: INewRecordPrerequisiteGraph;
    // SET ONLY WHEN AN OBJECT'S PREVIEW LINKS A RECORD (#556)
    recordLinkSequence?: number;
}

/*
    A field only the org holds (#446), as the host holds it once a retrieve offered it: a field
    model drawn from its staged file, so the Updater's own rules (lock, fixed value kind) read it as
    they read a recipe field, its picklist values for a typed value's check, why it is locked, and
    the expression the recipe's backend writes for it. Never posted whole.
*/
export interface IRecipeCockpitAdapterOrgOnlyField {
    objectApiName: string;
    fieldViewModel: IRecipeCockpitFieldViewModel;
    picklistValues: string[];
    lockReason?: string;
    expression?: string;
}

/*
    A child object only the org holds, under the loaded parents (#447): every field its staged
    files hold, as the Treecipe Adapter offers it -- the expression the recipe's backend writes, why
    it is locked, or a fixed value only -- and whether the file says it is required. The lookup to
    the parent is locked: each record's is a loaded parent's Id. Names and one-line text only.
*/
export interface IRecipeCockpitAdapterChildFieldViewModel {
    fieldApiName: string;
    fieldLabel: string;
    fieldTypeWithSize: string;
    // THE BARE <type>, WHICH "Faker?" (#734) LISTS ENTRIES FOR
    fieldType: string;
    isRequired: boolean;
    lockReason?: string;
    expression?: string;
    note?: string;
}

export interface IRecipeCockpitAdapterChildBlockMessage {
    command: 'adapterChildBlock';
    renderSequence: number;
    treeKey: string;
    parentObjectApiName: string;
    childObjectApiName: string;
    lookupFieldApiName: string;
    parentRecordCount: number;
    orgLabel: string;
    fakerService: 'faker-js' | 'snowfakery';
    fields: IRecipeCockpitAdapterChildFieldViewModel[];
    unreadableFieldCount: number;
}

// ONE FIELD OF A NEW CHILD'S BLOCK AS THE PANEL POSTED IT: value ABSENT IS THE EXPRESSION THE RECIPE'S BACKEND WRITES FOR ITS TYPE
export interface IRecipeCockpitAdapterChildFieldRequest {
    fieldApiName: string;
    value?: string;
}

// ONE RECORD'S NEW VALUES, BY FIELD: ONLY THE FIELDS CHANGED ON IT (#721), HELD ON THE HOST FOR THE UPDATE (#418)
export interface IRecipeCockpitUpdaterRecordValues {
    recordId: string;
    fieldValues: Record<string, unknown>;
}

// HOW AN UPDATE'S REQUESTS ENDED (#418), WRITTEN TO THE RESULTS FILE AND SAID IN THE NOTIFICATION
// ONE OBJECT OF A RESTORE (#419): THE SNAPSHOT'S VALUES FOR THE RECORDS THE ORG STILL RETURNS, AND WHAT THOSE RECORDS HOLD NOW
export interface IRecipeCockpitUpdaterRestoreTarget {
    objectApiName: string;
    fieldApiNames: string[];
    recordValues: IUpdateRecordValues[];
    currentRecords: Record<string, unknown>[];
    missingRecordCount: number;
}

export interface IRecipeCockpitUpdaterSendResult {
    outcome: 'completed' | 'stopped' | 'cancelled';
    isAnyRequestSent: boolean;
    updatedRecordCount: number;
    failedRecordCount: number;
    objectResults: Array<{ objectApiName: string; results: IUpdateRecordResult[] }>;
    /*
        An all-or-none update that stopped or was cancelled: what setting the updated records back to
        their old values did. uncertainRecordCount is how many of them the org may not have saved (a
        request that threw or answered unreadably), set back all the same; requestFailureDetail is the
        first SET-BACK request that threw.
    */
    putBack?: {
        putBackRecordCount: number;
        failedRecordCount: number;
        uncertainRecordCount: number;
        objects: Array<{ objectApiName: string; results: IUpdateRecordResult[] }>;
        requestFailureDetail?: string;
    };
    // THE FIRST REQUEST THAT THREW, NAMED WITH ITS ERROR
    requestFailureDetail?: string;
}

/*
    The tree's snapshots (#419), by FILE NAME only: the paths stay on the host. snapshotsSequence is
    echoed by the panel's "updaterSnapshotsRendered", and only that ack offers Restore on them.
*/
export interface IRecipeCockpitUpdaterSnapshotsMessage {
    command: 'updaterSnapshots';
    renderSequence: number;
    treeKey: string;
    snapshotNames: string[];
    hiddenSnapshotCount: number;
    snapshotsSequence: number;
}

// THE ADAPTER'S WORDS THE PANEL DRAWS ARE RecipeCockpitAdapterConstants.ts (#641); THESE ARE THE HOST'S
export const RECIPE_COCKPIT_ADAPTER_RETRIEVE_BUSY_REFUSAL = 'Nothing was retrieved: another run is using the org selection. Try again when it ends.';
export { RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT };
export const RECIPE_COCKPIT_UPDATER_BUSY_REFUSAL = 'Records were not loaded: another run is changing the org selection. Try again when it ends.';
export const RECIPE_COCKPIT_UPDATER_QUICK_START_STALE_REFUSAL = 'Records were not loaded: the record picked is not one of the last search\'s in the sandbox selected now, or the object is not under its parent. Search again and pick a record.';
export const RECIPE_COCKPIT_UPDATER_UPDATE_BUSY_REFUSAL = 'Nothing was updated: another run is using the org selection. Try again when it ends.';
// "Faker?" (#734): AN EXAMPLE ASKED FOR A FIELD THE RECORDS HELD NOW DO NOT SET -- A LOAD, Change parent OR AN UPDATE LET THEM GO SINCE THE LIST OPENED
export const RECIPE_COCKPIT_ADAPTER_FAKER_EXAMPLE_STALE_REFUSAL = 'the loaded records changed since this list opened. Load records, then open the list again.';
export const RECIPE_COCKPIT_UPDATER_RESTORE_BUSY_REFUSAL = 'Nothing was restored: another run is using the org selection. Try again when it ends.';

// THE PANEL COMMANDS AND ACTION KINDS THIS HOST OWNS: THE HUB HANDS EACH ONE HERE, AND NO OTHER FILE NAMES IT
export const RECIPE_COCKPIT_ADAPTER_COMMANDS = [
    'loadUpdaterRecords',
    'loadUpdaterRecordsPage',
    'changeUpdaterParent',
    'retrieveAdapterMetadata',
    'applyAdapterRetrievedFiles',
    'prepareAdapterChild',
    'generateUpdaterNewRecords',
    'loadUpdaterNewRecordsPage',
    'insertUpdaterNewRecords',
    'testRunUpdaterNewRecords',
    'deleteAdapterTestRecords',
    'editUpdaterRecords',
    'updateUpdaterRecords',
    'loadUpdaterSnapshots',
    'restoreUpdaterSnapshot',
    'exampleAdapterFakerCatalogEntry',
    'searchAdapterLookupRecords',
    'chooseAdapterLookupRecords',
    'searchAdapterQuickStart',
    'quickStartAdapterLoad'
] as const;

export const RECIPE_COCKPIT_ADAPTER_ACTION_KINDS = [
    'loadUpdaterRecords',
    'postUpdaterRecordsPage',
    'changeUpdaterParent',
    'retrieveAdapterMetadata',
    'applyAdapterRetrievedFiles',
    'prepareAdapterChild',
    'generateUpdaterNewRecords',
    'postUpdaterNewRecordsPage',
    'insertUpdaterNewRecords',
    'testRunUpdaterNewRecords',
    'deleteAdapterTestRecords',
    'editUpdaterRecords',
    'updateUpdaterRecords',
    'loadUpdaterSnapshots',
    'restoreUpdaterSnapshot',
    'refuseUpdaterLoad',
    'exampleAdapterFakerCatalogEntry',
    'refuseAdapterFakerCatalogExample',
    'searchAdapterLookupRecords',
    'chooseAdapterLookupRecords',
    'searchAdapterQuickStart',
    'quickStartAdapterLoad'
] as const;

export type RecipeCockpitAdapterPanelAction =
    | { kind: 'loadUpdaterRecords'; treeKey: string; renderSequence: number; requests: IRecipeCockpitUpdaterObjectRequest[]; isOrgPrompted: boolean;
        // A QUICK START'S LOAD (#822): THE OBJECTS STEP 2 DRAWS THAT IT DOES NOT READ, EACH SAID SO WITH THIS REASON
        offPathObjects?: { objectApiNames: string[]; skippedReason: string } }
    | { kind: 'postUpdaterRecordsPage'; treeKey: string; renderSequence: number; objectApiName: string; pageIndex: number }
    | { kind: 'changeUpdaterParent'; treeKey: string; renderSequence: number }
    | { kind: 'refuseUpdaterLoad'; refusalText?: string; hostMessage: IRecipeCockpitUpdaterLoadStateMessage }
    | { kind: 'retrieveAdapterMetadata'; treeKey: string; renderSequence: number; objectApiNames: string[]; isOrgPrompted: boolean }
    | { kind: 'applyAdapterRetrievedFiles'; treeKey: string; renderSequence: number }
    | { kind: 'prepareAdapterChild'; treeKey: string; renderSequence: number; parentObjectApiName: string; childObjectApiName: string; lookupFieldApiName: string }
    | { kind: 'updateUpdaterRecords'; treeKey: string }
    | { kind: 'generateUpdaterNewRecords'; treeKey: string; renderSequence: number; objectApiName: string; lookupFieldApiName?: string; countPerParent: number; fieldRequests: IRecipeCockpitAdapterChildFieldRequest[];
        // SET ONLY WHEN THE OBJECT NEEDS PARENTS THE LOAD DOES NOT HAVE (#751): A COUNT FOR EACH, PARENTS FIRST, AND THE OPTIONAL LOOKUPS TICKED
        prerequisiteCounts?: Array<{ objectApiName: string; countPerParent: number }>; tickedOptionalLookupKeys?: string[];
        // SET ONLY FOR A PANEL THAT PICKS SOURCES (#822): EACH LOOKUP'S SOURCE BY FIELD; A CHOSEN LOOKUP'S RECORDS ARE THE HOST'S, READ WHEN THE RUN STARTS
        lookupSources?: Record<string, NewRecordLookupSource>;
        // SET ONLY FOR A PANEL THAT PICKS EACH STEP'S PARENTS (#838): EACH OBJECT TO CREATE FIRST'S Under AND SOURCES, BY OBJECT; NO CHOSEN COUNTS, THE HOST'S ARE READ WHEN THE RUN STARTS
        stepChoices?: Record<string, INewRecordStepChoice>;
        // "Tag with parent name" (#820): EACH NEW RECORD'S Name STARTS WITH ITS LOADED TOP PARENT'S
        isTaggedWithParentName?: true }
    | { kind: 'postUpdaterNewRecordsPage'; treeKey: string; renderSequence: number; objectApiName: string; pageIndex: number }
    | { kind: 'insertUpdaterNewRecords'; treeKey: string; renderSequence: number; objectApiName: string }
    // A TEST RUN (#860) IS A GENERATE AS THE ROUTER TAKES ONE, WITH EVERY COUNT 1; ITS DELETE NAMES THE OBJECT, AND THE Ids ARE THE HOST'S
    | { kind: 'testRunUpdaterNewRecords'; generateAction: Extract<RecipeCockpitAdapterPanelAction, { kind: 'generateUpdaterNewRecords' }> }
    | { kind: 'deleteAdapterTestRecords'; treeKey: string; renderSequence: number; objectApiName: string }
    | { kind: 'loadUpdaterSnapshots'; treeKey: string }
    | { kind: 'restoreUpdaterSnapshot'; treeKey: string; snapshotName: string }
    | { kind: 'editUpdaterRecords'; treeKey: string; renderSequence: number; objectApiName: string; pageIndex: number; editKind: RecipeCockpitUpdaterEditKind; rowIndex?: number; columnIndex?: number; value?: string; catalogEntryId?: string }
    // "Faker?" (#734): A FIELD OF THE LOAD ON SCREEN THE ADAPTER CAN SET, AND A CATALOG ENTRY THAT FILLS ITS <type>
    | { kind: 'exampleAdapterFakerCatalogEntry'; treeKey: string; renderSequence: number; objectApiName: string; fieldApiName: string; catalogEntryId: string }
    | { kind: 'refuseAdapterFakerCatalogExample'; hostMessage: IRecipeCockpitFakerCatalogExampleMessage }
    // "Choose existing records" (#822): A LOOKUP OF AN OBJECT THE LOAD CAN GENERATE RECORDS OF, THE OBJECT IT POINTS AT, AND THE TEXT TYPED; OR THE LAST SEARCH'S RECORDS TICKED, BY INDEX
    | { kind: 'searchAdapterLookupRecords'; treeKey: string; renderSequence: number; objectApiName: string; fieldApiName: string; parentObjectApiName: string; searchText: string; refusalText?: string }
    | { kind: 'chooseAdapterLookupRecords'; treeKey: string; renderSequence: number; objectApiName: string; fieldApiName: string; parentObjectApiName: string; recordIndexes: number[] }
    // STEP 1'S "Or start from one record" (#822): A PARENT OBJECT OF THE CARD AND THE TEXT TYPED, IN THE SANDBOX SELECTED; THEN A RECORD OF THAT SEARCH BY INDEX AND AN OBJECT UNDER THE PARENT
    | { kind: 'searchAdapterQuickStart'; treeKey: string; renderSequence: number; parentObjectApiName: string; searchText: string; orgUsername?: string; refusalText?: string }
    | { kind: 'quickStartAdapterLoad'; treeKey: string; renderSequence: number; parentObjectApiName: string; objectApiName: string; requests: IRecipeCockpitUpdaterObjectRequest[]; offPathObjectApiNames: string[]; parentWhereClause: string };

export class RecipeCockpitAdapterHost {

    // A RELOADED DOCUMENT IS TOLD AGAIN WHICH OBJECTS HAVE TEST RECORDS IN THE ORG (#860)
    static buildReplayMessages(panelState: IRecipeCockpitPanelState): IRecipeCockpitAdapterTestRecordsMessage[] {
        return RecipeCockpitAdapterState.heldAdapterTestRecords.length > 0 ? [RecipeCockpitAdapterTestRun.buildTestRecordsMessage(panelState)] : [];
    }

    /*
        Why a test run or its delete is not taken now, or undefined: both write to the org, so
        both need what an insert needs. Nothing else may hold the org selection, and the selection
        must have answered that it is a sandbox or scratch org.
    */
    private static findTestRecordsOrgRefusal(panelState: IRecipeCockpitPanelState): string | undefined {

        if ( panelState.insertStateMessage
                || panelState.isUpdaterOrgPromptOpen
                || panelState.isQueryOrgPromptOpen
                || panelState.isOrgPromptOpen
                || panelState.scratchOrgStateMessage?.isRunning
                || panelState.permissionSetAssignStateMessage?.isRunning
                || panelState.metadataDeployStateMessage?.isRunning ) {
            return 'another run is using the org selection. Try again when it ends.';
        }

        const dataOrgSelection = panelState.dataOrgSelection;
        if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true ) {
            return dataOrgSelection
                ? `${RecipeCockpitTreecipeDataOrgs.buildDataOrgLabel(dataOrgSelection.orgDetail)} ${dataOrgSelection.orgTypeDetail ? 'is not a sandbox or scratch org' : 'has not been checked yet'}, and a test run writes only to a sandbox or scratch org.`
                : 'choose a sandbox or scratch org in Target Org Manager.';
        }

        return undefined;

    }

    static isAdapterCommand(command: unknown): boolean {
        return RECIPE_COCKPIT_ADAPTER_COMMANDS.some(ownedCommand => ownedCommand === command);
    }

    static isAdapterPanelAction(panelAction: { kind: string }): panelAction is RecipeCockpitAdapterPanelAction {
        return RECIPE_COCKPIT_ADAPTER_ACTION_KINDS.some(ownedActionKind => ownedActionKind === panelAction.kind);
    }

    // PURE, LIKE THE HUB'S ROUTER IT IS PART OF: THE HUB'S CHECKS IT READS ARE FUNCTIONS OF THE STATE PASSED
    static routePanelMessage(panelMessage: IRecipeCockpitPanelMessage,
                                panelState: IRecipeCockpitPanelState,
                                hub: IRecipeCockpitHubForAdapterTab): RecipeCockpitAdapterPanelAction | undefined {

        switch ( panelMessage.command ) {

            case 'loadUpdaterRecords': {

                const { treeKey, renderSequence, objects, parentObjectApiName } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '' };

                // A RELOADED DOCUMENT MAY NOT KNOW A LOAD IS RUNNING: IT IS TOLD, AND THE LOAD'S OWN END GIVES THE BUTTONS BACK
                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                const recipeDataMessage = panelState.recipeDataMessage;
                const tree = typeof treeKey === 'string' ? recipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey) : undefined;

                if ( typeof treeKey !== 'string'
                        || !recipeDataMessage
                        || !tree
                        || renderSequence !== recipeDataMessage.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                // AN INSERT OR A RUN THAT IS ABOUT TO CHANGE THE SELECTION HOLDS THE ORG THE LOAD WOULD READ FROM, AS A QUERY'S OPEN PROMPT DOES (#439)
                if ( panelState.insertStateMessage
                        || panelState.isQueryOrgPromptOpen
                        || panelState.isOrgPromptOpen
                        || panelState.scratchOrgStateMessage?.isRunning
                        || panelState.permissionSetAssignStateMessage?.isRunning
                        || panelState.metadataDeployStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_UPDATER_BUSY_REFUSAL, hostMessage: notRunning };
                }

                const requestRead = RecipeCockpitTreeUpdaterQuery.readRequest(objects, RecipeCockpitAdapterState.listUpdaterTreeObjects(recipeDataMessage.recipe, tree, RecipeCockpitAdapterState.readAdapterOrgOnlyFieldApiNames(panelState, treeKey)), parentObjectApiName);

                if ( 'refusal' in requestRead ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: `Records were not loaded: ${requestRead.refusal}`, hostMessage: notRunning };
                }

                const dataOrgSelection = panelState.dataOrgSelection;

                if ( dataOrgSelection?.orgTypeDetail?.isSandbox === true ) {
                    return { kind: 'loadUpdaterRecords', treeKey: treeKey, renderSequence: renderSequence, requests: requestRead.requests, isOrgPrompted: false };
                }

                if ( dataOrgSelection ) {
                    return {
                        kind: 'refuseUpdaterLoad',
                        refusalText: `Records were not loaded: ${RecipeCockpitTreecipeDataOrgs.buildDataOrgLabel(dataOrgSelection.orgDetail)} ${dataOrgSelection.orgTypeDetail ? 'is not a sandbox or scratch org' : 'has not been checked yet'}, and the Treecipe Adapter reads only from a sandbox or scratch org.`,
                        hostMessage: notRunning
                    };
                }

                // NO ORG CHOSEN YET: ASKED FOR AS THE INSERT ASKS (#375), OVER THE OBJECTS THE CONFIRMED-DRAWN MODEL CHECKS
                if ( panelState.dataOrgObjectApiNames.size > 0 ) {
                    return { kind: 'loadUpdaterRecords', treeKey: treeKey, renderSequence: renderSequence, requests: requestRead.requests, isOrgPrompted: true };
                }

                return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };

            }

            /*
                Step 1's "Or start from one record" (#822). A search names a parent object the card's
                Adapter lists and the text typed; it runs in the sandbox selected, and is answered
                with why when none is, since the panel waits for an answer. A quick start names a
                record of that search by index and an object under the parent: the WHERE, the path
                and the record's Id are the host's, planned from what it holds.
            */
            case 'searchAdapterQuickStart':
            case 'quickStartAdapterLoad': {

                const { treeKey, renderSequence, parentObjectApiName } = panelMessage;
                const recipeDataMessage = panelState.recipeDataMessage;
                const tree = typeof treeKey === 'string' ? recipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey) : undefined;
                const isCardParent = !!recipeDataMessage && !!tree && typeof parentObjectApiName === 'string'
                    && RecipeCockpitAdapterState.listUpdaterTreeObjects(recipeDataMessage.recipe, tree, RecipeCockpitAdapterState.readAdapterOrgOnlyFieldApiNames(panelState, treeKey as string))
                        .some(treeObject => treeObject.objectApiName === parentObjectApiName);

                if ( typeof treeKey !== 'string'
                        || typeof parentObjectApiName !== 'string'
                        || typeof renderSequence !== 'number'
                        || !recipeDataMessage
                        || renderSequence !== recipeDataMessage.renderSequence
                        || !isCardParent
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return panelMessage.command === 'quickStartAdapterLoad'
                        ? { kind: 'refuseUpdaterLoad', hostMessage: { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '' } }
                        : undefined;
                }

                if ( panelMessage.command === 'searchAdapterQuickStart' ) {
                    const { searchText } = panelMessage;
                    if ( typeof searchText !== 'string' || searchText.length > RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH ) {
                        return undefined;
                    }
                    const dataOrgSelection = panelState.dataOrgSelection;
                    return { kind: 'searchAdapterQuickStart', treeKey: treeKey, renderSequence: renderSequence, parentObjectApiName: parentObjectApiName, searchText: searchText,
                        ...( dataOrgSelection?.orgTypeDetail?.isSandbox === true ? { orgUsername: dataOrgSelection.orgDetail.username } : { refusalText: RecipeCockpitAdapterQuickStart.describeQuickStartOrgNotSandbox() } ) };
                }

                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: treeKey };
                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }
                if ( panelState.insertStateMessage
                        || panelState.isQueryOrgPromptOpen
                        || panelState.isOrgPromptOpen
                        || panelState.scratchOrgStateMessage?.isRunning
                        || panelState.permissionSetAssignStateMessage?.isRunning
                        || panelState.metadataDeployStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_UPDATER_BUSY_REFUSAL, hostMessage: notRunning };
                }

                const { objectApiName, recordIndex } = panelMessage;
                const quickStartPlan = typeof objectApiName === 'string'
                    ? RecipeCockpitAdapterQuickStart.planQuickStart(panelState, treeKey, renderSequence, parentObjectApiName, recordIndex, objectApiName)
                    : undefined;
                if ( !quickStartPlan || typeof objectApiName !== 'string' ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_UPDATER_QUICK_START_STALE_REFUSAL, hostMessage: notRunning };
                }
                return { kind: 'quickStartAdapterLoad', treeKey: treeKey, renderSequence: renderSequence, parentObjectApiName: parentObjectApiName, objectApiName: objectApiName, ...quickStartPlan };

            }

            /*
                "Retrieve latest metadata" (#445): the card on screen and the parent step 1 chose,
                nothing else. What is retrieved is the host's -- the parent and the objects under it,
                planned as the load plans them -- and so is the org: the Target Org Manager
                selection once it answered it is a sandbox, or, with none, the load's own prompt.
            */
            /*
                Another page of an object's table (#720): only an object and a page of the records
                on screen, which the host still holds for this card and model. The panel names the
                object and the page, never a record.
            */
            case 'loadUpdaterRecordsPage': {

                const { treeKey, renderSequence, objectApiName, pageIndex } = panelMessage;
                const recordsMessage = panelState.updaterRecordsMessage;
                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
                const loadedObject = recordsMessage?.objects.find(objectRecords => objectRecords.objectApiName === objectApiName);

                if ( typeof treeKey !== 'string'
                        || !recordsMessage
                        || !loadedObject
                        || !heldRecords
                        || recordsMessage.treeKey !== treeKey
                        || recordsMessage.renderSequence !== renderSequence
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
                        || heldRecords.workspaceRoot !== panelState.workspaceRoot
                        || heldRecords.renderSequence !== renderSequence
                        || typeof pageIndex !== 'number'
                        || !Number.isInteger(pageIndex)
                        || pageIndex < 0
                        || pageIndex >= loadedObject.pageCount ) {
                    return undefined;
                }

                return { kind: 'postUpdaterRecordsPage', treeKey: treeKey, renderSequence: renderSequence, objectApiName: loadedObject.objectApiName, pageIndex: pageIndex };

            }

            // "Change parent object" WITH RECORDS ON SCREEN (#720): THE CARD'S KEY ONLY, AND NEVER WHILE A RUN HOLDS THOSE RECORDS
            case 'changeUpdaterParent': {

                const { treeKey, renderSequence } = panelMessage;

                if ( typeof treeKey !== 'string'
                        || typeof renderSequence !== 'number'
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
                        || panelState.updaterLoadStateMessage?.isRunning ) {
                    return undefined;
                }

                return { kind: 'changeUpdaterParent', treeKey: treeKey, renderSequence: renderSequence };

            }

            case 'retrieveAdapterMetadata': {

                const { treeKey, renderSequence, parentObjectApiName } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                const recipeDataMessage = panelState.recipeDataMessage;
                const tree = typeof treeKey === 'string' ? recipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey) : undefined;

                if ( typeof treeKey !== 'string'
                        || !recipeDataMessage
                        || !tree
                        || renderSequence !== recipeDataMessage.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                if ( panelState.insertStateMessage
                        || panelState.scratchOrgStateMessage?.isRunning
                        || panelState.permissionSetAssignStateMessage?.isRunning
                        || panelState.metadataDeployStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_ADAPTER_RETRIEVE_BUSY_REFUSAL, hostMessage: notRunning };
                }

                const loadPlan = typeof parentObjectApiName === 'string'
                    ? RecipeCockpitTreeUpdaterQuery.planLoad(RecipeCockpitAdapterState.listUpdaterTreeObjects(recipeDataMessage.recipe, tree), parentObjectApiName)
                    : undefined;

                if ( !loadPlan ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: 'Nothing was retrieved: the parent object is not an object of this treecipe.', hostMessage: notRunning };
                }

                const objectApiNames = loadPlan.map(loadStep => loadStep.objectApiName);
                const dataOrgSelection = panelState.dataOrgSelection;

                if ( dataOrgSelection?.orgTypeDetail?.isSandbox === true ) {
                    return { kind: 'retrieveAdapterMetadata', treeKey: treeKey, renderSequence: renderSequence, objectApiNames: objectApiNames, isOrgPrompted: false };
                }

                if ( dataOrgSelection ) {
                    return {
                        kind: 'refuseUpdaterLoad',
                        refusalText: `Nothing was retrieved: ${RecipeCockpitTreecipeDataOrgs.buildDataOrgLabel(dataOrgSelection.orgDetail)} ${dataOrgSelection.orgTypeDetail ? 'is not a sandbox or scratch org' : 'has not been checked yet'}, and the Treecipe Adapter reads only from a sandbox or scratch org.`,
                        hostMessage: notRunning
                    };
                }

                if ( panelState.dataOrgObjectApiNames.size > 0 ) {
                    return { kind: 'retrieveAdapterMetadata', treeKey: treeKey, renderSequence: renderSequence, objectApiNames: objectApiNames, isOrgPrompted: true };
                }

                return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };

            }

            /*
                "Apply retrieved files to project" (#445): only for the changes on screen, from the
                retrieve whose staged files the host still holds, and never while another run could
                read or write the project's metadata. The executor plans the copies again.
            */
            case 'applyAdapterRetrievedFiles': {

                const { treeKey, renderSequence } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                const changesMessage = panelState.adapterMetadataChangesMessage;

                if ( typeof treeKey !== 'string'
                        || !changesMessage
                        || changesMessage.treeKey !== treeKey
                        || renderSequence !== changesMessage.renderSequence
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || !panelState.adapterRetrieveStagingFolderPath
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                if ( hub.isApplyHeldByAnotherRun(panelState) ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_ADAPTER_APPLY_BUSY_REFUSAL, hostMessage: notRunning };
                }

                return { kind: 'applyAdapterRetrievedFiles', treeKey: treeKey, renderSequence: renderSequence };

            }

            /*
                "Add to data set" (#447): a child object only the org holds that the last retrieve
                listed under this parent, on the card and model on screen, under records the last
                load read from the sandbox still selected, and a parent the Treecipe tab does not
                exclude. The executor retrieves the child's metadata from that org.
            */
            case 'prepareAdapterChild': {

                const { treeKey, renderSequence, parentObjectApiName, childObjectApiName, lookupFieldApiName } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '', runKind: 'prepareChild' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                const recipeDataMessage = panelState.recipeDataMessage;
                const tree = typeof treeKey === 'string' ? recipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey) : undefined;
                const changesMessage = panelState.adapterMetadataChangesMessage;
                const isListedChild = changesMessage?.treeKey === treeKey
                                        && changesMessage.renderSequence === renderSequence
                                        && changesMessage.objects.some(objectChanges => objectChanges.objectApiName === parentObjectApiName
                                            && ( objectChanges.newChildObjects ?? [] ).some(childObject => childObject.childObjectApiName === childObjectApiName && childObject.fieldApiName === lookupFieldApiName));

                if ( typeof treeKey !== 'string'
                        || !recipeDataMessage
                        || !tree?.folderName
                        || renderSequence !== recipeDataMessage.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
                        || typeof parentObjectApiName !== 'string'
                        || typeof childObjectApiName !== 'string'
                        || typeof lookupFieldApiName !== 'string'
                        || !isListedChild ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                if ( RecipeCockpitAdapterState.isUpdaterSelectionBusy(panelState) ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_ADAPTER_RETRIEVE_BUSY_REFUSAL, hostMessage: notRunning };
                }

                const refuse = (reason: string) => ({ kind: 'refuseUpdaterLoad' as const, refusalText: `${childObjectApiName} was not added: ${reason}`, hostMessage: notRunning });
                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
                const exclusion = tree.objectSelection?.exclusions.find(objectExclusion => objectExclusion.objectApiName === parentObjectApiName);

                if ( exclusion ) {
                    return refuse(`${RECIPE_COCKPIT_ADAPTER_CHILD_PARENT_EXCLUDED_REASON_PREFIX}${parentObjectApiName}.`);
                }
                if ( !heldRecords || heldRecords.workspaceRoot !== panelState.workspaceRoot || heldRecords.renderSequence !== renderSequence || heldRecords.folderName !== tree.folderName ) {
                    return refuse(RECIPE_COCKPIT_ADAPTER_CHILD_NOT_LOADED_REASON);
                }
                if ( ( heldRecords.recordsByObjectApiName.get(parentObjectApiName) ?? [] ).length === 0 ) {
                    return refuse(RECIPE_COCKPIT_ADAPTER_CHILD_NO_PARENTS_REASON);
                }
                // A RETRIEVE LISTS A CHILD AGAINST THE PARENT CHOSEN THEN. AFTER ANOTHER PARENT AND A LOAD, THE SAME OBJECT CAN BE ONE OF THE LOAD'S:
                // ITS NEW RECORDS ARE ITS OWN HEADER BUTTON'S, UNDER THE LOAD'S RECORDS, AND ONE NAME CANNOT MEAN BOTH (#722, #735)
                if ( heldRecords.columnPlansByObjectApiName.has(childObjectApiName) || heldRecords.newRecordsTargetsByObjectApiName.has(childObjectApiName) ) {
                    return refuse(`${childObjectApiName} is an object of this treecipe below the parent in the last load. Use its ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL} button.`);
                }

                // THE CHILD IS READ FROM THE SANDBOX ITS PARENTS CAME FROM, AND NO OTHER
                const dataOrgSelection = panelState.dataOrgSelection;
                if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true || dataOrgSelection.orgDetail.username !== heldRecords.orgUsername ) {
                    return refuse('the org selected is not the sandbox or scratch org the parent records were loaded from. Load records again.');
                }

                return { kind: 'prepareAdapterChild', treeKey: treeKey, renderSequence: renderSequence, parentObjectApiName: parentObjectApiName, childObjectApiName: childObjectApiName, lookupFieldApiName: lookupFieldApiName };

            }

            /*
                "Generate records" of an object's Generate new records tab (#722). The panel names the
                object, a count per loaded parent record and the fields ticked, each with the value typed
                for it or none. The object must be one the last load read below the parent, on the model
                on screen; a field must be a column the load planned and did not lock, named once; and
                count x loaded parents is held to the limit one block generates. What a field generates
                from, and whether a typed value is one it takes, is decided when the action runs.
            */
            case 'generateUpdaterNewRecords': {

                const { treeKey, renderSequence, objectApiName, lookupFieldApiName, countPerParent, fields } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '', runKind: 'generateNew' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
                const recordsMessage = panelState.updaterRecordsMessage;
                // A LOOKUP NAMED IS ONE THE LOAD OFFERED FOR THE OBJECT (#735), OR NO TARGET IS FOUND
                const target = typeof objectApiName === 'string' && typeof treeKey === 'string' && ( lookupFieldApiName === undefined || typeof lookupFieldApiName === 'string' )
                    ? RecipeCockpitAdapterNewRecords.resolveTarget(objectApiName, treeKey, lookupFieldApiName as string | undefined)
                    : undefined;

                if ( typeof treeKey !== 'string'
                        || typeof objectApiName !== 'string'
                        || !heldRecords
                        || !recordsMessage
                        || !target
                        || recordsMessage.treeKey !== treeKey
                        || recordsMessage.renderSequence !== renderSequence
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || heldRecords.workspaceRoot !== panelState.workspaceRoot
                        || heldRecords.renderSequence !== renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                const refuse = (reason: string) => ({ kind: 'refuseUpdaterLoad' as const, refusalText: `No new ${objectApiName} records were generated: ${reason}`, hostMessage: notRunning });
                const parentRecordCount = target.parentRecordIds.length;

                if ( !RecipeCockpitRecipeWriter.isRecordCount(countPerParent) ) {
                    return refuse('the count per parent record must be a whole number of one or more.');
                }
                /*
                    The parents its records need first (#751), found again from the load the host
                    holds by the rules the panel drew them with. A rule that stops the chain is the
                    refusal. A chain that can be created must come with a count for each of its
                    objects and nothing else, and its optional lookups ticked must be ones it offers.
                */
                const { prerequisites, optionalLookupKeys } = panelMessage;
                const tickedOptionalLookupKeys = optionalLookupKeys === undefined ? [] : optionalLookupKeys;
                if ( !Array.isArray(tickedOptionalLookupKeys) || tickedOptionalLookupKeys.some(lookupKey => typeof lookupKey !== 'string') ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }
                // THE SOURCE PICKED FOR EACH LOOKUP (#822), EACH ONE ITS LOOKUP OFFERS; A CHOSEN LOOKUP COUNTS THE RECORDS THE HOST HOLDS FOR IT, NEVER A NUMBER THE PANEL SENDS
                const lookupSources = panelMessage.lookupSources === undefined ? undefined : RecipeCockpitNewRecordPrerequisites.readLookupSources(panelMessage.lookupSources);
                if ( panelMessage.lookupSources !== undefined && lookupSources === undefined ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }
                const chosenRecordCounts = RecipeCockpitAdapterRecordSearch.countChosenRecords(objectApiName);
                // EACH OBJECT TO CREATE FIRST'S Under AND SOURCES (#838), ONLY BESIDE THE OBJECT'S OWN SOURCES
                const stepChoices = panelMessage.stepChoices === undefined ? undefined : RecipeCockpitNewRecordPrerequisites.readStepChoices(panelMessage.stepChoices);
                if ( panelMessage.stepChoices !== undefined && ( stepChoices === undefined || lookupSources === undefined ) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }
                const prerequisiteGraph = heldRecords.prerequisiteGraph;
                const chain = RecipeCockpitNewRecordPrerequisites.findChain({ ...prerequisiteGraph, objectApiName: objectApiName, chosenLookupFieldApiName: target.lookupFieldApiName, tickedOptionalLookupKeys: tickedOptionalLookupKeys as string[],
                    ...( lookupSources ? { lookupSources: lookupSources, chosenRecordCounts: chosenRecordCounts } : {} ),
                    ...( stepChoices ? { stepChoices: RecipeCockpitAdapterRecordSearch.withChosenRecordCounts(stepChoices) } : {} ) });
                if ( lookupSources && Object.entries(lookupSources).some(([fieldApiName, source]) => !chain?.lookupOffers?.some(lookupOffer => lookupOffer.fieldApiName === fieldApiName && lookupOffer.sources.includes(source))) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }
                // A CHOICE FOR AN OBJECT THE CHAIN DOES NOT CREATE FIRST, OR A SOURCE OR Under ITS STEP DOES NOT OFFER, IS A PANEL DRAWN FROM ANOTHER CHAIN
                if ( stepChoices && !chain?.blocker && !RecipeCockpitNewRecordPrerequisites.isEveryStepChoiceOffered(chain?.prerequisites ?? [], stepChoices) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }
                if ( chain?.blocker ) {
                    return refuse(chain.blocker.reason);
                }
                const offeredTickedLookupKeys = new Set(( chain?.optionalLookups ?? [] ).filter(optionalLookup => optionalLookup.isTicked)
                    .map(optionalLookup => RecipeCockpitNewRecordPrerequisites.buildLookupKey(optionalLookup.objectApiName, optionalLookup.fieldApiName)));
                if ( ( tickedOptionalLookupKeys as string[] ).some(lookupKey => !offeredTickedLookupKeys.has(lookupKey)) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                let prerequisiteCounts: Array<{ objectApiName: string; countPerParent: number }> | undefined;

                if ( chain && RecipeCockpitNewRecordPrerequisites.isChainRun(chain) ) {

                    const requestedCounts = new Map<string, unknown>();
                    for ( const candidatePrerequisite of Array.isArray(prerequisites) ? prerequisites as unknown[] : [] ) {
                        const prerequisiteRecord = candidatePrerequisite && typeof candidatePrerequisite === 'object' ? candidatePrerequisite as Record<string, unknown> : undefined;
                        if ( typeof prerequisiteRecord?.objectApiName === 'string' ) {
                            requestedCounts.set(prerequisiteRecord.objectApiName, prerequisiteRecord.countPerParent);
                        }
                    }
                    // THE PANEL DREW ANOTHER CHAIN THAN THE HOST FINDS: THE REASON IS THE CHAIN AS IT IS NOW
                    if ( requestedCounts.size !== chain.prerequisites.length || chain.prerequisites.some(prerequisite => !requestedCounts.has(prerequisite.objectApiName)) ) {
                        return chain.prerequisites.length > 0
                            ? refuse(RecipeCockpitNewRecordPrerequisites.describeChain(objectApiName, chain.prerequisites))
                            : { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                    }
                    if ( chain.prerequisites.some(prerequisite => !RecipeCockpitRecipeWriter.isRecordCount(requestedCounts.get(prerequisite.objectApiName))) ) {
                        return refuse('the count of each object to create first must be a whole number of one or more.');
                    }

                    prerequisiteCounts = chain.prerequisites.map(prerequisite => ({ objectApiName: prerequisite.objectApiName, countPerParent: requestedCounts.get(prerequisite.objectApiName) as number }));
                    const stepCounts = RecipeCockpitNewRecordPrerequisites.planRecordCounts(RecipeCockpitNewRecordPrerequisites.listSteps(objectApiName, chain), prerequisiteGraph.objects,
                        new Map([...prerequisiteCounts.map(prerequisiteCount => [prerequisiteCount.objectApiName, prerequisiteCount.countPerParent] as const), [objectApiName, countPerParent]]), chosenRecordCounts);
                    const totalRecordCount = ( stepCounts ?? [] ).reduce((total, stepCount) => total + stepCount.recordCount, 0);
                    if ( !stepCounts || totalRecordCount > RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT ) {
                        return refuse(`${totalRecordCount} records in all, ${objectApiName} and the objects to create first, is more than the ${RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT} one run generates.`);
                    }

                } else {

                    if ( prerequisites !== undefined && !( Array.isArray(prerequisites) && prerequisites.length === 0 ) ) {
                        return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                    }
                    if ( parentRecordCount === 0 ) {
                        return refuse(NewRecordsReason.describeNoParents(objectApiName, target.parentObjectApiName));
                    }
                    if ( countPerParent * parentRecordCount > RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT ) {
                        return refuse(`${countPerParent} per record under ${parentRecordCount} ${target.parentObjectApiName} records is more than the ${RECIPE_COCKPIT_ADAPTER_CHILD_RECORD_LIMIT} one block generates.`);
                    }

                }
                if ( !Array.isArray(fields) || ( panelMessage.tagWithParentName !== undefined && typeof panelMessage.tagWithParentName !== 'boolean' ) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                const fieldRequests: IRecipeCockpitAdapterChildFieldRequest[] = [];
                for ( const candidateField of fields as unknown[] ) {
                    const fieldRecord = candidateField && typeof candidateField === 'object' ? candidateField as Record<string, unknown> : undefined;
                    const fieldApiName = fieldRecord?.fieldApiName;
                    const value = fieldRecord?.value;
                    const columnPlan = typeof fieldApiName === 'string' ? target.columnPlans.find(candidatePlan => candidatePlan.fieldApiName === fieldApiName) : undefined;
                    if ( typeof fieldApiName !== 'string'
                            || !columnPlan
                            || columnPlan.lockReason !== undefined
                            || fieldRequests.some(fieldRequest => fieldRequest.fieldApiName === fieldApiName)
                            || ( value !== undefined && ( typeof value !== 'string' || value.length === 0 || value.length > RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH ) ) ) {
                        return refuse(`${typeof fieldApiName === 'string' ? `${objectApiName}.${fieldApiName}` : 'a field'} cannot be filled: it was not read from the org, or it is a field the Adapter does not set. Untick it.`);
                    }
                    fieldRequests.push(value === undefined ? { fieldApiName: fieldApiName } : { fieldApiName: fieldApiName, value: value as string });
                }

                return {
                    kind: 'generateUpdaterNewRecords', treeKey: treeKey, renderSequence: renderSequence, objectApiName: objectApiName, lookupFieldApiName: target.lookupFieldApiName, countPerParent: countPerParent, fieldRequests: fieldRequests,
                    ...( prerequisiteCounts ? { prerequisiteCounts: prerequisiteCounts, tickedOptionalLookupKeys: tickedOptionalLookupKeys as string[] } : {} ),
                    ...( lookupSources ? { lookupSources: lookupSources } : {} ),
                    ...( stepChoices ? { stepChoices: stepChoices } : {} ),
                    ...( panelMessage.tagWithParentName === true ? { isTaggedWithParentName: true as const } : {} )
                };

            }

            /*
                "Choose existing records" (#822): a lookup of any object of the load on screen,
                the object asked about or one created first (#838), on the model on screen. The object searched is the one the
                host's load says the lookup points at, never one the panel names, and the org is the
                sandbox the records were loaded from. A pick names indexes of the last search of
                that same lookup and nothing else.
            */
            case 'searchAdapterLookupRecords':
            case 'chooseAdapterLookupRecords': {

                const { treeKey, renderSequence, objectApiName, fieldApiName } = panelMessage;
                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
                const recordsMessage = panelState.updaterRecordsMessage;
                const parentObjectApiName = heldRecords && typeof objectApiName === 'string' && typeof fieldApiName === 'string'
                    ? RecipeCockpitAdapterRecordSearch.findSearchableParent(heldRecords, objectApiName, fieldApiName)
                    : undefined;

                if ( typeof treeKey !== 'string'
                        || typeof objectApiName !== 'string'
                        || typeof fieldApiName !== 'string'
                        || typeof renderSequence !== 'number'
                        || !heldRecords
                        || !recordsMessage
                        || parentObjectApiName === undefined
                        || recordsMessage.treeKey !== treeKey
                        || recordsMessage.renderSequence !== renderSequence
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || heldRecords.renderSequence !== renderSequence
                        || heldRecords.workspaceRoot !== panelState.workspaceRoot
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return undefined;
                }

                if ( panelMessage.command === 'chooseAdapterLookupRecords' ) {
                    const heldSearch = RecipeCockpitAdapterState.heldLookupSearch;
                    const isLastSearch = heldSearch?.resultKey === heldRecords.resultKey && heldSearch.lookupKey === RecipeCockpitNewRecordPrerequisites.buildLookupKey(objectApiName, fieldApiName);
                    const recordIndexes = RecipeCockpitAdapterRecordSearchQuery.readPickedIndexes(panelMessage.recordIndexes, isLastSearch ? heldSearch.records.length : 0);
                    return recordIndexes === undefined
                        ? undefined
                        : { kind: 'chooseAdapterLookupRecords', treeKey: treeKey, renderSequence: renderSequence, objectApiName: objectApiName, fieldApiName: fieldApiName, parentObjectApiName: parentObjectApiName, recordIndexes: recordIndexes };
                }

                const { searchText } = panelMessage;
                if ( typeof searchText !== 'string' || searchText.length > RECIPE_COCKPIT_UPDATER_RECORD_SEARCH_MAX_LENGTH ) {
                    return undefined;
                }
                // A SEARCH OF ANOTHER ORG IS ANSWERED, NOT DROPPED: THE PANEL WAITS FOR AN ANSWER TO EVERY SEARCH IT POSTS
                const dataOrgSelection = panelState.dataOrgSelection;
                const isLoadOrgSelected = dataOrgSelection?.orgTypeDetail?.isSandbox === true && dataOrgSelection.orgDetail.username === heldRecords.orgUsername;
                return { kind: 'searchAdapterLookupRecords', treeKey: treeKey, renderSequence: renderSequence, objectApiName: objectApiName, fieldApiName: fieldApiName, parentObjectApiName: parentObjectApiName, searchText: searchText,
                    ...( isLoadOrgSelected ? {} : { refusalText: RecipeCockpitAdapterRecordSearch.describeLoadOrgNotSelected(heldRecords.orgUsername) } ) };

            }

            // ONE MORE PAGE OF AN OBJECT'S NEW RECORDS (#722): ONLY FOR RECORDS GENERATED UNDER THE LOAD ON SCREEN, AND A PAGE THEY HAVE
            case 'loadUpdaterNewRecordsPage': {

                const { treeKey, renderSequence, objectApiName, pageIndex } = panelMessage;
                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
                const heldNewRecords = RecipeCockpitAdapterState.heldUpdaterNewRecords;
                const objectNewRecords = typeof objectApiName === 'string' && heldRecords && heldNewRecords?.resultKey === heldRecords.resultKey ? heldNewRecords.byObjectApiName.get(objectApiName) : undefined;

                if ( typeof treeKey !== 'string'
                        || typeof objectApiName !== 'string'
                        || !heldRecords
                        || !objectNewRecords
                        || panelState.updaterRecordsMessage?.treeKey !== treeKey
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || heldRecords.workspaceRoot !== panelState.workspaceRoot
                        || heldRecords.renderSequence !== renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
                        || typeof pageIndex !== 'number'
                        || !Number.isInteger(pageIndex)
                        || pageIndex < 0
                        || pageIndex * RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE >= objectNewRecords.records.length ) {
                    return undefined;
                }

                return { kind: 'postUpdaterNewRecordsPage', treeKey: treeKey, renderSequence: renderSequence, objectApiName: objectApiName, pageIndex: pageIndex };

            }

            /*
                "Test run" (#860): the message Generate records posts, under another command. It is
                routed as that generate with every count 1, so a test record is planned by the rules
                a real one is, and it is taken only as an insert is: no run holding the org
                selection, and a selection that answered it is a sandbox or scratch org.
            */
            case 'testRunUpdaterNewRecords': {

                const { treeKey, objectApiName, prerequisites } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '', runKind: 'testRunNew' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }
                if ( typeof treeKey !== 'string' || typeof objectApiName !== 'string' ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                const generateAction = this.routePanelMessage({
                    ...panelMessage,
                    command: 'generateUpdaterNewRecords',
                    countPerParent: 1,
                    ...( Array.isArray(prerequisites)
                        ? { prerequisites: ( prerequisites as unknown[] ).map(prerequisite => prerequisite && typeof prerequisite === 'object' ? { ...prerequisite, countPerParent: 1 } : prerequisite) }
                        : {} )
                }, panelState, hub);

                if ( generateAction?.kind !== 'generateUpdaterNewRecords' ) {
                    return generateAction?.kind === 'refuseUpdaterLoad'
                        ? { ...generateAction, hostMessage: notRunning, ...( generateAction.refusalText === undefined ? {} : { refusalText: generateAction.refusalText.replace(`No new ${objectApiName} records were generated`, `No ${objectApiName} test record was inserted`) } ) }
                        : { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                // AFTER THE GENERATE'S OWN ROUTING, SO THE OBJECT NAMED IN THE REFUSAL IS ONE THE LOAD HOLDS
                const orgRefusal = this.findTestRecordsOrgRefusal(panelState);
                if ( orgRefusal ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: `No ${generateAction.objectApiName} test record was inserted: ${orgRefusal}`, hostMessage: notRunning };
                }

                return { kind: 'testRunUpdaterNewRecords', generateAction: generateAction };

            }

            // "Delete test records" (#860): THE PANEL NAMES THE OBJECT; THE RECORDS ARE THE ONES THE HOST HOLDS FOR IT, IN THE ORG THEY WERE INSERTED INTO
            case 'deleteAdapterTestRecords': {

                const { treeKey, renderSequence, objectApiName } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '', runKind: 'deleteTestNew' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                const tree = panelState.recipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey);

                if ( typeof treeKey !== 'string'
                        || typeof objectApiName !== 'string'
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || !tree?.folderName
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
                        || !RecipeCockpitAdapterState.findHeldTestRecords(panelState.workspaceRoot, tree.folderName, objectApiName) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                const orgRefusal = this.findTestRecordsOrgRefusal(panelState);
                if ( orgRefusal ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: `No ${objectApiName} test record was deleted: ${orgRefusal}`, hostMessage: notRunning };
                }

                return { kind: 'deleteAdapterTestRecords', treeKey: treeKey, renderSequence: renderSequence, objectApiName: objectApiName };

            }

            /*
                "Insert records" of an object's Generate new records panel (#725) posts the card's key
                and the object's NAME, and nothing else: which records, under which parents and into
                which org are the host's. The object must have records held under the load on screen,
                the org selected now must have answered that it is a sandbox, and no run that holds
                the selection may be in flight. Every other guard is the run's own, after the reader
                confirms.
            */
            case 'insertUpdaterNewRecords': {

                const { treeKey, renderSequence, objectApiName } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '', runKind: 'insertNew' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
                const heldNewRecords = RecipeCockpitAdapterState.heldUpdaterNewRecords;
                const objectNewRecords = typeof objectApiName === 'string' && heldRecords && heldNewRecords?.resultKey === heldRecords.resultKey ? heldNewRecords.byObjectApiName.get(objectApiName) : undefined;

                if ( typeof treeKey !== 'string'
                        || typeof objectApiName !== 'string'
                        || !heldRecords
                        || !objectNewRecords
                        || objectNewRecords.records.length === 0
                        || panelState.updaterRecordsMessage?.treeKey !== treeKey
                        || panelState.updaterRecordsMessage.renderSequence !== renderSequence
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || heldRecords.workspaceRoot !== panelState.workspaceRoot
                        || heldRecords.renderSequence !== renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                if ( panelState.insertStateMessage
                        || panelState.isUpdaterOrgPromptOpen
                        || panelState.isQueryOrgPromptOpen
                        || panelState.isOrgPromptOpen
                        || panelState.scratchOrgStateMessage?.isRunning
                        || panelState.permissionSetAssignStateMessage?.isRunning
                        || panelState.metadataDeployStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_BUSY_REFUSAL, hostMessage: notRunning };
                }

                const dataOrgSelection = panelState.dataOrgSelection;

                if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true ) {
                    return {
                        kind: 'refuseUpdaterLoad',
                        refusalText: dataOrgSelection
                            ? `No new ${objectApiName} records were inserted: ${RecipeCockpitTreecipeDataOrgs.buildDataOrgLabel(dataOrgSelection.orgDetail)} ${dataOrgSelection.orgTypeDetail ? 'is not a sandbox or scratch org' : 'has not been checked yet'}, and the Treecipe Adapter inserts only into a sandbox or scratch org.`
                            : `No new ${objectApiName} records were inserted: choose the sandbox or scratch org the records were loaded from in Target Org Manager.`,
                        hostMessage: notRunning
                    };
                }

                return { kind: 'insertUpdaterNewRecords', treeKey: treeKey, renderSequence: renderSequence, objectApiName: objectApiName };

            }

            /*
                One edit of the records on screen (#721): a row marked or unmarked, a value made for a
                cell or a column, or a reset. The panel names a position -- object, page, row, column --
                and never a value. The edit must be one of RECIPE_COCKPIT_UPDATER_EDIT_RULES and carry
                what its rule needs, the page must be one the host posted, the row a row of it, and the
                column one that can be changed (and, for a 🎲, one with a value to make). Anything else is
                dropped without a word, as is every edit while a run holds the records.
            */
            case 'editUpdaterRecords': {

                const { treeKey, renderSequence, objectApiName, pageIndex, editKind, rowIndex, columnIndex, value, catalogEntryId } = panelMessage;
                const recordsMessage = panelState.updaterRecordsMessage;
                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
                const loadedObject = recordsMessage?.objects.find(objectRecords => objectRecords.objectApiName === objectApiName);
                const editRule = typeof editKind === 'string' && Object.prototype.hasOwnProperty.call(RECIPE_COCKPIT_UPDATER_EDIT_RULES, editKind)
                    ? RECIPE_COCKPIT_UPDATER_EDIT_RULES[editKind as RecipeCockpitUpdaterEditKind]
                    : undefined;
                const isIndex = (candidateIndex: unknown): candidateIndex is number => typeof candidateIndex === 'number' && Number.isInteger(candidateIndex) && candidateIndex >= 0;

                if ( typeof treeKey !== 'string'
                        || !editRule
                        || !recordsMessage
                        || !loadedObject
                        || !heldRecords
                        || recordsMessage.treeKey !== treeKey
                        || recordsMessage.renderSequence !== renderSequence
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
                        || heldRecords.workspaceRoot !== panelState.workspaceRoot
                        || heldRecords.renderSequence !== renderSequence
                        || panelState.updaterLoadStateMessage?.isRunning
                        || !isIndex(pageIndex)
                        || !heldRecords.postedPageIndexesByObjectApiName.get(loadedObject.objectApiName)?.has(pageIndex) ) {
                    return undefined;
                }

                const columnEdit = isIndex(columnIndex) ? loadedObject.columnEdits?.[columnIndex] : undefined;
                const isRowOfPage = isIndex(rowIndex)
                    && rowIndex < RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE
                    && pageIndex * RECIPE_COCKPIT_UPDATER_RECORDS_PAGE_SIZE + rowIndex < loadedObject.recordCount;

                if ( ( editRule.needsRow ? !isRowOfPage : rowIndex !== undefined )
                        || ( editRule.needsColumn ? ( !columnEdit || columnEdit.lockReason !== undefined ) : columnIndex !== undefined )
                        || ( editRule.needsGeneration && !columnEdit?.canGenerate )
                        // THE ONE VALUE THE PANEL POSTS: TEXT THE EDITOR CAN HOLD, AND ONLY WITH THE EDIT THAT TAKES ONE
                        || ( editRule.needsValue ? ( typeof value !== 'string' || value.length === 0 || value.length > RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH ) : value !== undefined )
                        // THE COLUMN IS ONE OF THE TABLE'S AND NOT LOCKED: needsColumn ABOVE SAYS SO
                        || ( editRule.needsCatalogEntry ? !this.canCatalogEntryFillColumn(heldRecords, catalogEntryId, loadedObject.objectApiName, columnIndex as number) : catalogEntryId !== undefined ) ) {
                    return undefined;
                }

                return {
                    kind: 'editUpdaterRecords',
                    treeKey: treeKey,
                    renderSequence: renderSequence,
                    objectApiName: loadedObject.objectApiName,
                    pageIndex: pageIndex,
                    editKind: editKind as RecipeCockpitUpdaterEditKind,
                    ...( editRule.needsRow ? { rowIndex: rowIndex as number } : {} ),
                    ...( editRule.needsColumn ? { columnIndex: columnIndex as number } : {} ),
                    ...( editRule.needsValue ? { value: value as string } : {} ),
                    ...( editRule.needsCatalogEntry ? { catalogEntryId: catalogEntryId as string } : {} )
                };

            }

            /*
                "Faker?" (#734) on the Adapter posts a catalog entry's id and the field's names. The
                field must be one the load on screen holds a column of that the Adapter can set -- a
                loaded object's record table, or the object Generate new records makes records of --
                and the entry must fill its <type>; only then does anything run. The panel asks one
                example at a time and waits for its answer, so a request for the model on screen that
                fails those checks (the records were let go since the list opened) is answered "No
                example", never dropped; one for another model, or not text, is dropped.
            */
            case 'exampleAdapterFakerCatalogEntry': {

                const { treeKey, renderSequence, objectApiName, fieldApiName, catalogEntryId } = panelMessage;
                const recordsMessage = panelState.updaterRecordsMessage;
                const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;

                if ( typeof treeKey !== 'string' || typeof objectApiName !== 'string' || typeof fieldApiName !== 'string' || typeof catalogEntryId !== 'string'
                        || typeof renderSequence !== 'number'
                        || renderSequence !== panelState.recipeDataMessage?.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return undefined;
                }

                const catalogEntry = RecipeFakerCatalog.findEntry(catalogEntryId);
                const isLoadOnScreen = !!heldRecords && !!recordsMessage
                    && recordsMessage.treeKey === treeKey
                    && recordsMessage.renderSequence === renderSequence
                    && heldRecords.workspaceRoot === panelState.workspaceRoot
                    && heldRecords.renderSequence === renderSequence;
                const columnPlan = isLoadOnScreen ? this.listSettableColumnPlans(heldRecords, objectApiName, treeKey).find(candidatePlan => candidatePlan.fieldApiName === fieldApiName) : undefined;

                if ( !catalogEntry || !columnPlan?.typing || !RecipeFakerCatalog.canFillField(catalogEntry, { fieldType: columnPlan.typing.fieldViewModel.fieldType, fieldApiName: fieldApiName }) ) {
                    return {
                        kind: 'refuseAdapterFakerCatalogExample',
                        hostMessage: { command: 'fakerCatalogExample', renderSequence: renderSequence, treeKey: treeKey, objectApiName: objectApiName, fieldApiName: fieldApiName, catalogEntryId: catalogEntryId, refusal: RECIPE_COCKPIT_ADAPTER_FAKER_EXAMPLE_STALE_REFUSAL }
                    };
                }

                return { kind: 'exampleAdapterFakerCatalogEntry', treeKey: treeKey, renderSequence: renderSequence, objectApiName: objectApiName, fieldApiName: columnPlan.fieldApiName, catalogEntryId: catalogEntry.entryId };

            }

            /*
                "Update records" (#418) posts the card's KEY and nothing else: what is written, to which
                records and in which org are the host's -- the values it holds for the records it
                loaded. The key must be the card whose values the panel confirmed drawing, the org
                selected now must have answered that it is a sandbox, and no run that holds the
                selection may be in flight. The panel disabled the button on the click, so every
                refusal gives it back.
            */
            case 'updateUpdaterRecords': {

                const { treeKey } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '', runKind: 'update' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                // ONLY THE CARD WHOSE RECORDS ARE ON SCREEN, AND ONLY ONCE A MARKED ROW HOLDS A CHANGE (#721)
                if ( typeof treeKey !== 'string'
                        || !panelState.recipeDataMessage
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
                        || panelState.updaterRecordsMessage?.treeKey !== treeKey
                        || panelState.updaterRecordsMessage.renderSequence !== panelState.recipeDataMessage.renderSequence
                        || RecipeCockpitAdapterEdits.countUpdatableRecords() === 0 ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                if ( panelState.insertStateMessage
                        || panelState.isUpdaterOrgPromptOpen
                        || panelState.isQueryOrgPromptOpen
                        || panelState.isOrgPromptOpen
                        || panelState.scratchOrgStateMessage?.isRunning
                        || panelState.permissionSetAssignStateMessage?.isRunning
                        || panelState.metadataDeployStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_UPDATER_UPDATE_BUSY_REFUSAL, hostMessage: notRunning };
                }

                const dataOrgSelection = panelState.dataOrgSelection;

                if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true ) {
                    return {
                        kind: 'refuseUpdaterLoad',
                        refusalText: dataOrgSelection
                            ? `Nothing was updated: ${RecipeCockpitTreecipeDataOrgs.buildDataOrgLabel(dataOrgSelection.orgDetail)} ${dataOrgSelection.orgTypeDetail ? 'is not a sandbox or scratch org' : 'has not been checked yet'}, and the Treecipe Adapter updates only a sandbox or scratch org.`
                            : 'Nothing was updated: choose the sandbox or scratch org the records were loaded from in Target Org Manager.',
                        hostMessage: notRunning
                    };
                }

                return { kind: 'updateUpdaterRecords', treeKey: treeKey };

            }

            // THE UPDATER TAB ASKS FOR ITS CARD'S SNAPSHOTS (#419) EACH TIME IT IS SELECTED: A CARD WITH A FOLDER, ON THE MODEL ON SCREEN
            case 'loadUpdaterSnapshots': {

                const { treeKey, renderSequence } = panelMessage;

                if ( typeof treeKey !== 'string'
                        || !panelState.recipeDataMessage
                        || renderSequence !== panelState.recipeDataMessage.renderSequence
                        || !panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey) ) {
                    return undefined;
                }

                return { kind: 'loadUpdaterSnapshots', treeKey: treeKey };

            }

            /*
                "Restore previous values…" (#419) posts the card's key and a snapshot's FILE NAME, and
                nothing else: the name must be one the host listed for that card and the panel
                confirmed drawing, and it resolves through a host-only map, so no path is ever
                posted. The rest is the update's own routing: one run per window, no run that holds
                the selection, and a selection that answered it is a sandbox.
            */
            case 'restoreUpdaterSnapshot': {

                const { treeKey, snapshotName } = panelMessage;
                const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: typeof treeKey === 'string' ? treeKey : '', runKind: 'restore' };

                if ( panelState.updaterLoadStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: panelState.updaterLoadStateMessage };
                }

                if ( typeof treeKey !== 'string'
                        || typeof snapshotName !== 'string'
                        || !panelState.recipeDataMessage
                        || !panelState.restorableSnapshots.get(treeKey)?.has(snapshotName) ) {
                    return { kind: 'refuseUpdaterLoad', hostMessage: notRunning };
                }

                if ( panelState.insertStateMessage
                        || panelState.isUpdaterOrgPromptOpen
                        || panelState.isQueryOrgPromptOpen
                        || panelState.isOrgPromptOpen
                        || panelState.scratchOrgStateMessage?.isRunning
                        || panelState.permissionSetAssignStateMessage?.isRunning
                        || panelState.metadataDeployStateMessage?.isRunning ) {
                    return { kind: 'refuseUpdaterLoad', refusalText: RECIPE_COCKPIT_UPDATER_RESTORE_BUSY_REFUSAL, hostMessage: notRunning };
                }

                const dataOrgSelection = panelState.dataOrgSelection;

                if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true ) {
                    return {
                        kind: 'refuseUpdaterLoad',
                        refusalText: dataOrgSelection
                            ? `Nothing was restored: ${RecipeCockpitTreecipeDataOrgs.buildDataOrgLabel(dataOrgSelection.orgDetail)} ${dataOrgSelection.orgTypeDetail ? 'is not a sandbox or scratch org' : 'has not been checked yet'}, and the Treecipe Adapter restores only a sandbox or scratch org.`
                            : 'Nothing was restored: choose the sandbox or scratch org the update was made in, in Target Org Manager.',
                        hostMessage: notRunning
                    };
                }

                return { kind: 'restoreUpdaterSnapshot', treeKey: treeKey, snapshotName: snapshotName };

            }

        }

        return undefined;

    }

    static async executePanelAction(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, panelAction: RecipeCockpitAdapterPanelAction) {

        const panelState = hub.recipeCockpitPanelState;

        switch ( panelAction.kind ) {

            case 'loadUpdaterRecords':

                await RecipeCockpitAdapterRecords.loadUpdaterRecordsFromPanel(hub, cockpitPanel, panelState, panelAction);
                // TEST RECORDS (#860) OUTLIVE THE LOAD THEY WERE MADE UNDER: A GENERATE VIEW DRAWN FOR THIS LOAD IS TOLD OF THEM
                if ( hub.recipeCockpitPanel === cockpitPanel && hub.recipeCockpitPanelState === panelState && RecipeCockpitAdapterState.heldAdapterTestRecords.length > 0 ) {
                    RecipeCockpitAdapterTestRun.postTestRecords(hub, cockpitPanel, panelState);
                }
                return;

            case 'postUpdaterRecordsPage':

                RecipeCockpitAdapterRecords.postUpdaterRecordsPage(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'changeUpdaterParent':

                await RecipeCockpitAdapterRecords.changeUpdaterParentFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'retrieveAdapterMetadata':

                await RecipeCockpitAdapterMetadata.retrieveAdapterMetadataFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'applyAdapterRetrievedFiles':

                await RecipeCockpitAdapterMetadata.applyAdapterRetrievedFilesFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'prepareAdapterChild':

                await RecipeCockpitAdapterMetadata.prepareAdapterChildFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'generateUpdaterNewRecords':

                if ( !( await RecipeCockpitAdapterTestRun.deleteBeforeFullRun(hub, cockpitPanel, panelState, panelAction, RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_AND_GENERATE_LABEL, RecipeCockpitAdapterNewRecordsInsert.listInsertSteps()) ) ) {
                    return;
                }
                await RecipeCockpitAdapterNewRecords.generateFromPanel(hub, cockpitPanel, panelState, panelAction,
                    (fakerService, objectApiName, valueCount, fields, isCancelled, reportProgress) => RecipeCockpitAdapterRecords.generateUpdaterObjectValues(hub, fakerService, objectApiName, valueCount, fields, isCancelled, reportProgress, 'adapterChild'));
                return;

            case 'postUpdaterNewRecordsPage':

                RecipeCockpitAdapterNewRecords.postPage(hub, cockpitPanel, panelAction);
                return;

            case 'insertUpdaterNewRecords':

                if ( !( await RecipeCockpitAdapterTestRun.deleteBeforeFullRun(hub, cockpitPanel, panelState, panelAction, RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_AND_INSERT_LABEL, RecipeCockpitAdapterNewRecordsInsert.listInsertSteps()) ) ) {
                    return;
                }
                await RecipeCockpitAdapterNewRecordsInsert.insertFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'testRunUpdaterNewRecords':

                await RecipeCockpitAdapterTestRun.testRunFromPanel(hub, cockpitPanel, panelState, panelAction,
                    (fakerService, objectApiName, valueCount, fields, isCancelled, reportProgress) => RecipeCockpitAdapterRecords.generateUpdaterObjectValues(hub, fakerService, objectApiName, valueCount, fields, isCancelled, reportProgress, 'adapterChild'),
                    RecipeCockpitAdapterNewRecordsInsert.listInsertSteps());
                return;

            case 'deleteAdapterTestRecords':

                await RecipeCockpitAdapterTestRun.deleteFromPanel(hub, cockpitPanel, panelState, panelAction, RecipeCockpitAdapterNewRecordsInsert.listInsertSteps());
                return;

            case 'editUpdaterRecords':

                // THE BACKEND RUN IS THE RECORDS FILE'S, HANDED IN: THE EDITS FILE LOADS BELOW IT
                await RecipeCockpitAdapterEdits.applyEditFromPanel(hub, cockpitPanel, panelState, panelAction,
                    (fakerService, objectApiName, valueCount, fields, isCancelled) => RecipeCockpitAdapterRecords.generateUpdaterObjectValues(hub, fakerService, objectApiName, valueCount, fields, isCancelled));
                return;

            case 'updateUpdaterRecords':

                await RecipeCockpitAdapterRecords.updateUpdaterRecordsFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'loadUpdaterSnapshots':

                RecipeCockpitAdapterRecords.postUpdaterSnapshots(hub, cockpitPanel, panelState, panelAction.treeKey);
                return;

            case 'restoreUpdaterSnapshot':

                await RecipeCockpitAdapterRecords.restoreUpdaterSnapshotFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'exampleAdapterFakerCatalogEntry':

                await this.exampleFakerCatalogEntry(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'refuseAdapterFakerCatalogExample':

                hub.postToPanel(cockpitPanel, panelAction.hostMessage);
                return;

            case 'searchAdapterLookupRecords':

                await RecipeCockpitAdapterRecordSearch.searchFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'chooseAdapterLookupRecords':

                RecipeCockpitAdapterRecordSearch.chooseFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'searchAdapterQuickStart':

                await RecipeCockpitAdapterQuickStart.searchFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'quickStartAdapterLoad':

                await RecipeCockpitAdapterQuickStart.loadFromPanel(hub, cockpitPanel, panelState, panelAction);
                return;

            case 'refuseUpdaterLoad':

                if ( panelAction.refusalText ) {
                    VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(panelAction.refusalText));
                }
                hub.postToPanel(cockpitPanel, panelAction.hostMessage);
                return;

        }

    }


    // THE COLUMNS OF AN OBJECT THE LOAD HOLDS THAT THE ADAPTER SETS: ITS RECORD TABLE'S (#721), AND THOSE Generate new records FILLS (#722)
    private static listSettableColumnPlans(heldRecords: NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>, objectApiName: string, treeKey: string) {
        return [...( heldRecords.columnPlansByObjectApiName.get(objectApiName) ?? [] ), ...( RecipeCockpitAdapterNewRecords.resolveTarget(objectApiName, treeKey)?.columnPlans ?? [] )]
            .filter(columnPlan => columnPlan.lockReason === undefined);
    }

    // A "Faker?" PICK FOR A CELL (#734): AN ENTRY THE CATALOG HAS, WHOSE <type> THE COLUMN'S FIELD IS
    private static canCatalogEntryFillColumn(heldRecords: NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>, catalogEntryId: unknown, objectApiName: string, columnIndex: number): boolean {
        const catalogEntry = RecipeFakerCatalog.findEntry(catalogEntryId);
        const typing = heldRecords.columnPlansByObjectApiName.get(objectApiName)?.[columnIndex]?.typing;
        return !!catalogEntry && !!typing && RecipeFakerCatalog.canFillField(catalogEntry, { fieldType: typing.fieldViewModel.fieldType, fieldApiName: typing.fieldViewModel.fieldApiName });
    }

    /*
        One catalog entry's example for an Adapter field (#734), the Treecipe tab's way: the card's
        own backend, one run at a time, nothing written. The answer is the same fakerCatalogExample
        the Treecipe tab's list reads.
    */
    private static async exampleFakerCatalogEntry(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState,
                                                  exampleAction: Extract<RecipeCockpitAdapterPanelAction, { kind: 'exampleAdapterFakerCatalogEntry' }>) {

        const { treeKey, renderSequence, objectApiName, fieldApiName, catalogEntryId } = exampleAction;
        const isPanelStillOpen = () => hub.recipeCockpitPanel === cockpitPanel && hub.recipeCockpitPanelState === panelState;

        const example = await RecipeCockpitFieldExample.exampleCatalogEntry(() => hub.readTreeFakerService(panelState, treeKey), objectApiName, fieldApiName, catalogEntryId, isPanelStillOpen);
        if ( example === undefined || !isPanelStillOpen() ) {
            return;
        }

        const exampleMessage: IRecipeCockpitFakerCatalogExampleMessage = {
            command: 'fakerCatalogExample',
            renderSequence: renderSequence,
            treeKey: treeKey,
            objectApiName: objectApiName,
            fieldApiName: fieldApiName,
            catalogEntryId: catalogEntryId,
            ...example
        };
        hub.postToPanel(cockpitPanel, exampleMessage);

    }

}
