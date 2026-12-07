import * as vscode from 'vscode';
import type { Connection } from '@salesforce/core';

import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { SalesforceOrgService } from '../SalesforceOrgService/SalesforceOrgService';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    BranchHeatObjectCount,
    IBranchHeatCounts,
    IBranchHeatRootValueRequest,
    IBranchHeatTreeObject,
    RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE,
    RecipeCockpitBranchHeatQuery
} from './RecipeCockpitBranchHeatQuery';
import { RecipeCockpitBranchLinkedCountQuery } from './RecipeCockpitBranchLinkedCountQuery';
// TYPES ONLY: THE BRANCHES HOST CALLS THIS RUN, AND A RUN NEVER LOADS THE HUB'S CODE
import type { RecipeCockpitService } from './RecipeCockpitService';
import type { IBranchRootValueField } from './RecipeCockpitBranchAffinity';
import { ITreeBranches, RecipeCockpitTreeBranches } from './RecipeCockpitTreeBranches';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';
import type { IRecipeCockpitPanelState, RecipeCockpitHostMessage } from './RecipeCockpitViewModel';

/*
    "Count records in <org>" on the Branches tab (#766): the run. It reads the org chosen in Target
    Org Manager -- any org, since every query is a SELECT -- counts the tree with
    RecipeCockpitBranchHeatQuery behind a cancellable progress, and says how it went in ONE
    notification. With no WHERE typed, RecipeCockpitBranchLinkedCountQuery then counts every record
    linked up to the root (#789), so the sample only says which root records hold data. One count
    per window. The counts are held in memory for the window, per tree folder and for the org they
    were read from, and written nowhere.
*/

// ONE COUNT PER WINDOW: WHILE isRunning EVERY COUNT BUTTON IS DISABLED. STORED AND REPLAYED LIKE A QUERY RUN'S
export interface IRecipeCockpitTreeBranchHeatStateMessage {
    command: 'treeBranchHeatState';
    isRunning: boolean;
    treeKey: string;
}

// A TREE'S COUNTS. renderSequence NAMES THE MODEL THEY ARE POSTED FOR; THE PANEL DRAWS THEM ONLY ON THAT MODEL
export interface IRecipeCockpitTreeBranchHeatMessage {
    command: 'treeBranchHeat';
    renderSequence: number;
    treeKey: string;
    orgLabel: string;
    rootObjectApiName: string;
    whereClause: string;
    isRootSampled: boolean;
    // PRESENT ONLY WHEN TRUE (#789): THE COUNTS ARE EVERY RECORD LINKED UP TO THE ROOT, NOT THOSE UNDER THE SAMPLED ROOT RECORDS
    isEveryLinkedRecordCounted?: boolean;
    objectCounts: BranchHeatPostedObjectCount[];
    // WHAT THE PANEL SAYS ABOUT BRANCHES FROM (#767): HOW MANY ROOT RECORDS WERE SAMPLED, AND THE VALUES READ WITH THEM
    sampledRootCount: number;
    rootValueFields: IBranchRootValueField[];
}

// A FAILED COUNT ALSO NAMES THE LOOKUPS IT WAS REACHED THROUGH (#798), SO THE PANEL CAN TELL A HIDDEN LOOKUP FROM ANY OTHER INVALID_FIELD
export type BranchHeatPostedObjectCount = BranchHeatObjectCount | ( Extract<BranchHeatObjectCount, { status: 'failed' }> & { followedLookupFieldApiNames: string[] } );

export const RECIPE_COCKPIT_BRANCH_HEAT_ORG_PLACEHOLDER = 'Select the org to count records in; it becomes the Target Org Manager selection';

export const RECIPE_COCKPIT_BRANCH_HEAT_BUSY_REFUSAL = 'The records were not counted: another run is using the org selection. Choose an org in Target Org Manager, or try again when it ends.';

export const RECIPE_COCKPIT_BRANCH_HEAT_CONNECTION_FAILED_ADVICE = 'Choose another org in Target Org Manager, or authorize this one again.';

const BRANCH_HEAT_REFUSAL_PREFIX = 'The records were not counted';

export type IRecipeCockpitHubForBranchHeat = Readonly<Pick<typeof RecipeCockpitService,
    'postToPanel' |
    'recipeCockpitPanel' |
    'recipeCockpitPanelState' |
    'resolveSelectedReadOrg'>>;

export interface IBranchHeatDrawnTree {
    treeKey: string;
    folderName: string;
    objects: readonly IBranchHeatTreeObject[];
}

export interface IHeldBranchHeatCounts {
    orgUsername: string;
    orgLabel: string;
    heatCounts: IBranchHeatCounts;
}

export class RecipeCockpitBranchHeatRun {

    private static isCountInFlight = false;

    private static runStateMessage: IRecipeCockpitTreeBranchHeatStateMessage | undefined;

    // BY WORKSPACE ROOT AND TREE FOLDER: THE ONE IDENTITY A TREE KEEPS ACROSS RUNS. A Map, SO A FOLDER NAMED __proto__ IS A KEY LIKE ANY OTHER
    private static heldCountsByTreeFolder = new Map<string, IHeldBranchHeatCounts>();

    // THE ROOT THE READER CHOSE WITH "Count from here" (#797), BY THE SAME KEY. KEPT WHEN ITS COUNTS ARE LET GO: IT IS THE READER'S CHOICE, NOT THE ORG'S ANSWER
    private static chosenCountRootByTreeFolder = new Map<string, string>();

    // ONE ORG RUN OF THE TAB PER WINDOW: A RECORD COUNT OR A FIELD COUNT (#769), WHICH CLAIMS IT HERE
    static tryClaimCountRun(): boolean {

        if ( this.isCountInFlight ) {
            return false;
        }

        this.isCountInFlight = true;
        return true;

    }

    static isCountRunning(): boolean {
        return this.isCountInFlight;
    }

    static releaseCountRun() {
        this.isCountInFlight = false;
    }

    static clearHeldCounts() {
        this.heldCountsByTreeFolder.clear();
        this.chosenCountRootByTreeFolder.clear();
    }

    static findChosenCountRoot(panelState: IRecipeCockpitPanelState, drawnTree: IBranchHeatDrawnTree): string | undefined {
        return this.chosenCountRootByTreeFolder.get(this.buildTreeFolderKey(panelState, drawnTree));
    }

    // CHOOSING THE ROOT THE MARKS WOULD PICK ANYWAY STORES NOTHING, SO THE ROOT FOLLOWS THE MARKS AGAIN
    static chooseCountRoot(panelState: IRecipeCockpitPanelState, drawnTree: IBranchHeatDrawnTree, treeBranches: ITreeBranches, rootObjectApiName: string) {

        const treeFolderKey = this.buildTreeFolderKey(panelState, drawnTree);

        if ( RecipeCockpitTreeBranches.findCountRootOfBranches(treeBranches) === rootObjectApiName ) {
            this.chosenCountRootByTreeFolder.delete(treeFolderKey);
        } else {
            this.chosenCountRootByTreeFolder.set(treeFolderKey, rootObjectApiName);
        }

    }

    // THE ROOT A COUNT OF THIS TREE STARTS FROM NOW: THE READER'S CHOICE WHILE THE TREE LISTS IT, OTHERWISE THE MARKS'
    static findCountRoot(panelState: IRecipeCockpitPanelState, drawnTree: IBranchHeatDrawnTree, treeBranches: ITreeBranches): string | undefined {
        return RecipeCockpitTreeBranches.findCountRootOfBranches(treeBranches, this.findChosenCountRoot(panelState, drawnTree));
    }

    static adoptRunState(panelState: IRecipeCockpitPanelState) {

        if ( this.isCountInFlight && this.runStateMessage ) {
            panelState.treeBranchHeatStateMessage = this.runStateMessage;
        }

    }

    static buildReplayMessages(panelState: IRecipeCockpitPanelState): RecipeCockpitHostMessage[] {
        return panelState.treeBranchHeatStateMessage ? [panelState.treeBranchHeatStateMessage] : [];
    }

    /*
        The counts held for a tree, posted when its Branches tab is opened: only while the org they
        were read from is still the Target Org Manager selection, and the object they were counted
        under is still the tree's count root. Counts of another org or another root are let go.
    */
    static postHeldCounts(hub: IRecipeCockpitHubForBranchHeat, cockpitPanel: vscode.WebviewPanel, drawnTree: IBranchHeatDrawnTree, rootObjectApiName: string | undefined, renderSequence: number) {

        const heldCounts = this.findHeldCounts(hub.recipeCockpitPanelState, drawnTree, rootObjectApiName);

        if ( heldCounts ) {
            hub.postToPanel(cockpitPanel, this.buildHeatMessage(drawnTree, renderSequence, heldCounts));
        }

    }

    // THE COUNTS HELD FOR A TREE WHILE THEY ARE STILL ITS OWN: THE SELECTED ORG'S, UNDER ITS COUNT ROOT. ANY OTHER ARE LET GO
    static findHeldCounts(panelState: IRecipeCockpitPanelState, drawnTree: IBranchHeatDrawnTree, rootObjectApiName: string | undefined): IHeldBranchHeatCounts | undefined {

        const treeFolderKey = this.buildTreeFolderKey(panelState, drawnTree);
        const heldCounts = this.heldCountsByTreeFolder.get(treeFolderKey);

        if ( !heldCounts ) {
            return undefined;
        }

        const selectedOrgUsername = panelState.dataOrgSelection?.orgDetail.username;

        // WITH NO ORG SELECTED (THE PICKER IS STILL LISTING, OR A NEW MODEL WAS JUST DRAWN) THE COUNTS ARE NOT USED, AND NOT LET GO: THE SAME ORG MAY BE CHOSEN AGAIN
        if ( selectedOrgUsername === undefined ) {
            return undefined;
        }

        if ( selectedOrgUsername !== heldCounts.orgUsername || heldCounts.heatCounts.rootObjectApiName !== rootObjectApiName ) {
            this.heldCountsByTreeFolder.delete(treeFolderKey);
            return undefined;
        }

        return heldCounts;

    }

    static async countFromPanel(hub: IRecipeCockpitHubForBranchHeat, cockpitPanel: vscode.WebviewPanel, drawnTree: IBranchHeatDrawnTree, rootObjectApiName: string, whereClause: string,
                                rootValueRequest: IBranchHeatRootValueRequest) {

        const notRunning: IRecipeCockpitTreeBranchHeatStateMessage = { command: 'treeBranchHeatState', isRunning: false, treeKey: drawnTree.treeKey };

        if ( this.isCountInFlight ) {
            hub.postToPanel(cockpitPanel, this.runStateMessage ?? notRunning);
            return;
        }

        const rootQueryBuild = RecipeCockpitBranchHeatQuery.buildRootQuery(drawnTree.objects, rootObjectApiName, whereClause, rootValueRequest);

        if ( 'refusal' in rootQueryBuild ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${BRANCH_HEAT_REFUSAL_PREFIX}: ${rootQueryBuild.refusal}`));
            hub.postToPanel(cockpitPanel, notRunning);
            return;
        }

        this.isCountInFlight = true;
        this.setRunState(hub, { command: 'treeBranchHeatState', isRunning: true, treeKey: drawnTree.treeKey });

        try {
            await this.performCount(hub, cockpitPanel, drawnTree, rootObjectApiName, whereClause, rootValueRequest);
        } finally {
            this.isCountInFlight = false;
            this.setRunState(hub, notRunning);
        }

    }

    private static async performCount(hub: IRecipeCockpitHubForBranchHeat, cockpitPanel: vscode.WebviewPanel, drawnTree: IBranchHeatDrawnTree,
                                      rootObjectApiName: string, whereClause: string, rootValueRequest: IBranchHeatRootValueRequest) {

        const panelState = hub.recipeCockpitPanelState;
        const renderSequence = panelState.recipeDataMessage?.renderSequence;

        let orgDetail: Awaited<ReturnType<typeof hub.resolveSelectedReadOrg>>;
        try {
            orgDetail = await hub.resolveSelectedReadOrg(cockpitPanel, panelState, BRANCH_HEAT_REFUSAL_PREFIX, RECIPE_COCKPIT_BRANCH_HEAT_ORG_PLACEHOLDER,
                RECIPE_COCKPIT_BRANCH_HEAT_BUSY_REFUSAL, RECIPE_COCKPIT_BRANCH_HEAT_CONNECTION_FAILED_ADVICE, 'isQueryOrgPromptOpen');
        } catch (listError) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${BRANCH_HEAT_REFUSAL_PREFIX}: ${RecipeCockpitUntrustedValue.describeThrown(listError)}`));
            return;
        }

        if ( !orgDetail ) {
            return;
        }

        const orgUsername = orgDetail.username;
        // NO PARENTHESES: A NOTIFICATION ESCAPES THEM
        const orgLabel = orgDetail.alias ? `${orgDetail.alias} · ${orgUsername}` : orgUsername;

        let heatCounts: IBranchHeatCounts | { refusal: string } | undefined;
        try {
            heatCounts = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: counting records under ${rootObjectApiName} in ${orgLabel}`),
                cancellable: true
            }, async (_progress, cancellationToken) => {
                let connection: Connection;
                try {
                    connection = await SalesforceOrgService.getConnection(orgUsername);
                } catch {
                    return undefined;
                }
                const querySource = SalesforceOrgService.toQuerySource(connection);
                const orgSource = {
                    query: querySource.query,
                    queryMore: async (nextRecordsUrl: string) => await connection.queryMore(nextRecordsUrl),
                    countRecordsByField: (groupedCountQuery: string) => SalesforceOrgService.queryRecordCountsByField(querySource, groupedCountQuery)
                };
                const isCancellationRequested = () => cancellationToken.isCancellationRequested;
                const walkCounts = await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, drawnTree.objects, rootObjectApiName, whereClause, isCancellationRequested, rootValueRequest);

                // A WHERE NARROWS THE ROOT'S RECORDS, SO ITS COUNTS STAY THE WALK'S; A ROOT THE ORG REFUSED IS SAID ONCE, WITH NOTHING MORE ASKED
                if ( whereClause.trim() !== '' || 'refusal' in walkCounts || walkCounts.isCancelled
                        || walkCounts.objectCounts.find(objectCount => objectCount.objectApiName === rootObjectApiName)?.status !== 'counted' ) {
                    return walkCounts;
                }

                return RecipeCockpitBranchLinkedCountQuery.applyLinkedCounts(walkCounts,
                    await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource, drawnTree.objects, rootObjectApiName, isCancellationRequested));
            });
        } catch (countError) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`Counting records in ${orgLabel} failed: ${RecipeCockpitUntrustedValue.describeThrown(countError)}`));
            return;
        }

        // A CONNECTION THAT COULD NOT BE OPENED IS ONE FIXED WARNING: ITS ERROR CAN CARRY AN AUTH URL OR TOKEN TEXT
        if ( !heatCounts ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${BRANCH_HEAT_REFUSAL_PREFIX}: ${orgLabel} could not be connected to. ${RECIPE_COCKPIT_BRANCH_HEAT_CONNECTION_FAILED_ADVICE}`));
            return;
        }

        if ( 'refusal' in heatCounts ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${BRANCH_HEAT_REFUSAL_PREFIX}: ${heatCounts.refusal}`));
            return;
        }

        if ( heatCounts.isCancelled ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`Counting records in ${orgLabel} was cancelled, so no count was kept.`));
            return;
        }

        // ANOTHER ORG CHOSEN WHILE THIS ONE WAS COUNTED: ITS COUNTS WOULD BE DRAWN UNDER THE NEW SELECTION, SO NONE IS KEPT
        if ( hub.recipeCockpitPanelState.dataOrgSelection?.orgDetail.username !== orgUsername ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(
                `The records were counted in ${orgLabel}, but another org is selected now, so no count was kept. Count again for the org selected.`));
            return;
        }

        const heldCounts: IHeldBranchHeatCounts = { orgUsername: orgUsername, orgLabel: orgLabel, heatCounts: heatCounts };
        this.heldCountsByTreeFolder.set(this.buildTreeFolderKey(panelState, drawnTree), heldCounts);

        // DRAWN ONLY ON THE MODEL IT WAS COUNTED FOR: A RELOAD SINCE IS ANOTHER MODEL, WHOSE TAB ASKS FOR THE HELD COUNTS WHEN IT OPENS
        const currentPanel = hub.recipeCockpitPanel;
        if ( currentPanel && renderSequence !== undefined && hub.recipeCockpitPanelState.recipeDataMessage?.renderSequence === renderSequence ) {
            hub.postToPanel(currentPanel, this.buildHeatMessage(drawnTree, renderSequence, heldCounts));
        }

        this.showCountOutcome(heatCounts, orgLabel);

    }

    private static showCountOutcome(heatCounts: IBranchHeatCounts, orgLabel: string) {

        const countedCount = heatCounts.objectCounts.filter(objectCount => objectCount.status === 'counted').length;
        const failedCount = heatCounts.objectCounts.filter(objectCount => objectCount.status === 'failed').length;
        const rootCount = heatCounts.objectCounts.find(objectCount => objectCount.objectApiName === heatCounts.rootObjectApiName);

        // WITH NO ROOT RECORDS READ, NOTHING UNDER THEM WAS ASKED FOR: SAY THE ONE REASON, NOT "0 OBJECTS UNDER 0 RECORDS".
        // A ROOT WHOSE WHOLE COUNT ALONE FAILED (#789) WAS READ BY THE WALK, AND THE OBJECTS UNDER IT ARE COUNTED
        if ( rootCount?.status === 'failed' && !heatCounts.isEveryLinkedRecordCounted ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(
                `${BRANCH_HEAT_REFUSAL_PREFIX}: ${heatCounts.rootObjectApiName} could not be read in ${orgLabel}: ${rootCount.failureReason}`));
            return;
        }

        const rootRecordCount = rootCount?.status === 'counted' ? rootCount.recordCount : 0;
        const sampleText = heatCounts.isRootSampled
            ? `the ${RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE} newest ${heatCounts.rootObjectApiName} records`
            : `${rootRecordCount} ${heatCounts.rootObjectApiName} ${rootRecordCount === 1 ? 'record' : 'records'}`;
        const objectsText = `${countedCount} ${countedCount === 1 ? 'object' : 'objects'}`;
        const outcomeText = heatCounts.isEveryLinkedRecordCounted
            ? `Counted ${objectsText} in ${orgLabel}: every record linked up to ${heatCounts.rootObjectApiName}.`
            : `Counted ${objectsText} under ${sampleText} in ${orgLabel}.`;

        const underRootSampleCount = heatCounts.objectCounts.filter(objectCount => objectCount.status === 'counted' && objectCount.isUnderRootSample).length;
        const underRootSampleText = underRootSampleCount > 0
            ? ` ${underRootSampleCount} could not be followed up to ${heatCounts.rootObjectApiName} in one query and ${underRootSampleCount === 1 ? 'is' : 'are'} counted under its ${RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE} newest records: shown with +.`
            : '';
        const failedText = failedCount > 0 ? ` ${failedCount} could not be counted: the Branches tab shows the reason on each row.` : '';
        const rootValuesText = heatCounts.rootValuesFailureReason !== undefined
            ? ` No branch names a record type or picklist value: ${heatCounts.rootObjectApiName} could not be read with them in ${orgLabel}: ${heatCounts.rootValuesFailureReason}`
            : '';

        if ( failedText || rootValuesText ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${outcomeText}${underRootSampleText}${failedText}${rootValuesText}`));
            return;
        }

        VSCodeWorkspaceService.showInformationMessage(RecipeYamlScalar.escapeForNotification(`${outcomeText}${underRootSampleText}`));

    }

    private static buildHeatMessage(drawnTree: IBranchHeatDrawnTree, renderSequence: number, heldCounts: IHeldBranchHeatCounts): IRecipeCockpitTreeBranchHeatMessage {

        const rootObjectApiName = heldCounts.heatCounts.rootObjectApiName;

        return {
            command: 'treeBranchHeat',
            renderSequence: renderSequence,
            treeKey: drawnTree.treeKey,
            orgLabel: heldCounts.orgLabel,
            rootObjectApiName: heldCounts.heatCounts.rootObjectApiName,
            whereClause: heldCounts.heatCounts.whereClause,
            isRootSampled: heldCounts.heatCounts.isRootSampled,
            ...( heldCounts.heatCounts.isEveryLinkedRecordCounted ? { isEveryLinkedRecordCounted: true } : {} ),
            objectCounts: heldCounts.heatCounts.objectCounts.map((objectCount): BranchHeatPostedObjectCount => objectCount.status === 'failed'
                ? { ...objectCount, followedLookupFieldApiNames: RecipeCockpitBranchHeatQuery.listFollowedLookups(drawnTree.objects, rootObjectApiName, objectCount.objectApiName).map(followedLookup => followedLookup.fieldApiName) }
                : objectCount),
            sampledRootCount: heldCounts.heatCounts.sampledRootCount,
            rootValueFields: heldCounts.heatCounts.rootValueFields
        };

    }

    static buildTreeFolderKey(panelState: IRecipeCockpitPanelState, drawnTree: IBranchHeatDrawnTree): string {
        return JSON.stringify([panelState.workspaceRoot, drawnTree.folderName]);
    }

    private static setRunState(hub: IRecipeCockpitHubForBranchHeat, runStateMessage: IRecipeCockpitTreeBranchHeatStateMessage) {

        this.runStateMessage = runStateMessage.isRunning ? runStateMessage : undefined;
        hub.recipeCockpitPanelState.treeBranchHeatStateMessage = runStateMessage;

        const currentPanel = hub.recipeCockpitPanel;
        if ( currentPanel ) {
            hub.postToPanel(currentPanel, runStateMessage);
        }

    }

}
