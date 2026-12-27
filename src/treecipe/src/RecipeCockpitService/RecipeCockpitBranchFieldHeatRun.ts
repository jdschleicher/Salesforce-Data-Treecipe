import * as vscode from 'vscode';
import type { Connection } from '@salesforce/core';

import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { SalesforceOrgService } from '../SalesforceOrgService/SalesforceOrgService';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    BranchFieldObjectCount,
    IBranchFieldHeatCounts,
    IBranchFieldHeatObject,
    RecipeCockpitBranchFieldHeatQuery
} from './RecipeCockpitBranchFieldHeatQuery';
import type { IBranchHeatCounts } from './RecipeCockpitBranchHeatQuery';
import {
    IBranchHeatDrawnTree,
    IHeldBranchHeatCounts,
    IRecipeCockpitHubForBranchHeat,
    RecipeCockpitBranchHeatRun
} from './RecipeCockpitBranchHeatRun';
import type { ITreeBranch } from './RecipeCockpitTreeBranches';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';
import type { IRecipeCockpitObjectViewModel, IRecipeCockpitPanelState, RecipeCockpitHostMessage } from './RecipeCockpitViewModel';

/*
    "Count field values" on a branch of the Branches tab (#769): the run. It reads the org the
    record counts held for the tree were read from -- still the Target Org Manager selection --
    and the records they read, counts each field of the branch's objects with
    RecipeCockpitBranchFieldHeatQuery behind a cancellable progress, and says how it went in ONE
    notification. It shares the record count's one run per window. The counts are held in memory
    beside the record counts they were read under, and let go with them; nothing is written.
*/

// WHILE isRunning EVERY "Count field values" AND "Count records" BUTTON IS DISABLED. STORED AND REPLAYED LIKE THE RECORD COUNT'S
export interface IRecipeCockpitTreeBranchFieldHeatStateMessage {
    command: 'treeBranchFieldHeatState';
    isRunning: boolean;
    treeKey: string;
}

// EVERY FIELD COUNT HELD FOR A TREE. renderSequence NAMES THE MODEL THEY ARE POSTED FOR; THE PANEL DRAWS THEM ONLY ON THAT MODEL
export interface IRecipeCockpitTreeBranchFieldHeatMessage {
    command: 'treeBranchFieldHeat';
    renderSequence: number;
    treeKey: string;
    orgLabel: string;
    objectCounts: BranchFieldObjectCount[];
}

const BRANCH_FIELD_HEAT_REFUSAL_PREFIX = 'The field values were not counted';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORD_COUNT_REFUSAL = `${BRANCH_FIELD_HEAT_REFUSAL_PREFIX}: count records in the org selected in Target Org Manager first, on the Branches tab. The field counts read the same records.`;

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_BUSY_REFUSAL = `${BRANCH_FIELD_HEAT_REFUSAL_PREFIX}: another count is running. Try again when it ends.`;

// THE FIELD COUNTS OF ONE TREE, AND THE RECORD COUNTS THEY WERE READ UNDER: WHEN THOSE ARE NO LONGER THE TREE'S, NEITHER ARE THESE
interface IHeldBranchFieldHeat {
    heatCounts: IBranchHeatCounts;
    objectCountsByApiName: Map<string, BranchFieldObjectCount>;
}

export class RecipeCockpitBranchFieldHeatRun {

    private static runStateMessage: IRecipeCockpitTreeBranchFieldHeatStateMessage | undefined;

    // BY WORKSPACE ROOT AND TREE FOLDER, AS THE RECORD COUNTS ARE. A Map, SO A FOLDER NAMED __proto__ IS A KEY LIKE ANY OTHER
    private static heldFieldHeatByTreeFolder = new Map<string, IHeldBranchFieldHeat>();

    static clearHeldCounts() {
        this.heldFieldHeatByTreeFolder.clear();
    }

    static adoptRunState(panelState: IRecipeCockpitPanelState) {

        if ( this.runStateMessage ) {
            panelState.treeBranchFieldHeatStateMessage = this.runStateMessage;
        }

    }

    static buildReplayMessages(panelState: IRecipeCockpitPanelState): RecipeCockpitHostMessage[] {
        return panelState.treeBranchFieldHeatStateMessage ? [panelState.treeBranchFieldHeatStateMessage] : [];
    }

    /*
        The field counts held for a tree, by object, while the record counts they were read under
        are still the ones held for the selected org and count root. Any other are let go.
    */
    static findHeldFieldCounts(panelState: IRecipeCockpitPanelState, drawnTree: IBranchHeatDrawnTree, rootObjectApiName: string | undefined):
            { heldCounts: IHeldBranchHeatCounts; objectCountsByApiName: Map<string, BranchFieldObjectCount> } | undefined {

        const treeFolderKey = RecipeCockpitBranchHeatRun.buildTreeFolderKey(panelState, drawnTree);
        const heldFieldHeat = this.heldFieldHeatByTreeFolder.get(treeFolderKey);

        if ( !heldFieldHeat ) {
            return undefined;
        }

        const heldCounts = RecipeCockpitBranchHeatRun.findHeldCounts(panelState, drawnTree, rootObjectApiName);

        if ( !heldCounts || heldCounts.heatCounts !== heldFieldHeat.heatCounts ) {
            // WITH NO ORG SELECTED THE RECORD COUNTS ARE KEPT, SO THESE ARE TOO; OTHERWISE THEY WERE READ UNDER COUNTS NO LONGER HELD
            if ( panelState.dataOrgSelection?.orgDetail.username !== undefined ) {
                this.heldFieldHeatByTreeFolder.delete(treeFolderKey);
            }
            return undefined;
        }

        return { heldCounts: heldCounts, objectCountsByApiName: heldFieldHeat.objectCountsByApiName };

    }

    static postHeldFieldCounts(hub: IRecipeCockpitHubForBranchHeat, cockpitPanel: vscode.WebviewPanel, drawnTree: IBranchHeatDrawnTree, rootObjectApiName: string | undefined, renderSequence: number) {

        const heldFieldCounts = this.findHeldFieldCounts(hub.recipeCockpitPanelState, drawnTree, rootObjectApiName);

        if ( heldFieldCounts ) {
            hub.postToPanel(cockpitPanel, this.buildFieldHeatMessage(drawnTree.treeKey, renderSequence, heldFieldCounts.heldCounts.orgLabel, heldFieldCounts.objectCountsByApiName));
        }

    }

    /*
        The objects of one branch, each with the fields the recipe lists for it. An object the
        recipe does not list is still asked about, with no field, so its row says how many records
        it has.
    */
    static listBranchFieldHeatObjects(branch: ITreeBranch, recipeObjects: readonly IRecipeCockpitObjectViewModel[]): IBranchFieldHeatObject[] {

        return branch.objectApiNames.map(objectApiName => ({
            objectApiName: objectApiName,
            fields: ( recipeObjects.find(recipeObject => recipeObject.objectApiName === objectApiName)?.fields ?? [] )
                .map(field => ({ fieldApiName: field.fieldApiName, fieldType: field.fieldType }))
        }));

    }

    static async countFromPanel(hub: IRecipeCockpitHubForBranchHeat, cockpitPanel: vscode.WebviewPanel, drawnTree: IBranchHeatDrawnTree,
                                rootObjectApiName: string | undefined, branch: ITreeBranch, fieldHeatObjects: readonly IBranchFieldHeatObject[]) {

        const notRunning: IRecipeCockpitTreeBranchFieldHeatStateMessage = { command: 'treeBranchFieldHeatState', isRunning: false, treeKey: drawnTree.treeKey };
        const heldCounts = RecipeCockpitBranchHeatRun.findHeldCounts(hub.recipeCockpitPanelState, drawnTree, rootObjectApiName);

        if ( !heldCounts ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORD_COUNT_REFUSAL));
            hub.postToPanel(cockpitPanel, notRunning);
            return;
        }

        if ( !RecipeCockpitBranchHeatRun.tryClaimCountRun() ) {
            VSCodeWorkspaceService.showWarningMessage(RECIPE_COCKPIT_BRANCH_FIELD_HEAT_BUSY_REFUSAL);
            hub.postToPanel(cockpitPanel, this.runStateMessage ?? notRunning);
            return;
        }

        this.setRunState(hub, { command: 'treeBranchFieldHeatState', isRunning: true, treeKey: drawnTree.treeKey });

        try {
            await this.performCount(hub, drawnTree, heldCounts, branch, fieldHeatObjects);
        } finally {
            RecipeCockpitBranchHeatRun.releaseCountRun();
            this.setRunState(hub, notRunning);
        }

    }

    private static async performCount(hub: IRecipeCockpitHubForBranchHeat, drawnTree: IBranchHeatDrawnTree, heldCounts: IHeldBranchHeatCounts,
                                      branch: ITreeBranch, fieldHeatObjects: readonly IBranchFieldHeatObject[]) {

        const panelState = hub.recipeCockpitPanelState;
        const renderSequence = panelState.recipeDataMessage?.renderSequence;
        const { orgUsername, orgLabel, heatCounts } = heldCounts;

        let fieldHeatCounts: IBranchFieldHeatCounts | undefined;
        try {
            fieldHeatCounts = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: counting the field values of branch ${branch.branchName} in ${orgLabel}`),
                cancellable: true
            }, async (_progress, cancellationToken) => {
                let connection: Connection;
                try {
                    connection = await SalesforceOrgService.getConnection(orgUsername);
                } catch {
                    return undefined;
                }
                return await RecipeCockpitBranchFieldHeatQuery.countFieldValues(SalesforceOrgService.toQuerySource(connection), drawnTree.objects,
                    heatCounts.rootObjectApiName, heatCounts.readRecordsByObjectApiName, fieldHeatObjects, () => cancellationToken.isCancellationRequested);
            });
        } catch (countError) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`Counting field values in ${orgLabel} failed: ${RecipeCockpitUntrustedValue.describeThrown(countError)}`));
            return;
        }

        // A CONNECTION THAT COULD NOT BE OPENED IS ONE FIXED WARNING: ITS ERROR CAN CARRY AN AUTH URL OR TOKEN TEXT
        if ( !fieldHeatCounts ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${BRANCH_FIELD_HEAT_REFUSAL_PREFIX}: ${orgLabel} could not be connected to. Choose another org in Target Org Manager, or authorize this one again.`));
            return;
        }

        if ( fieldHeatCounts.isCancelled ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`Counting field values in ${orgLabel} was cancelled, so no count was kept.`));
            return;
        }

        // THE RECORD COUNTS WERE REPLACED OR LET GO WHILE THE FIELDS WERE COUNTED: THESE WOULD BE DRAWN UNDER COUNTS OF OTHER RECORDS
        const currentHeldCounts = RecipeCockpitBranchHeatRun.findHeldCounts(hub.recipeCockpitPanelState, drawnTree, heatCounts.rootObjectApiName);
        if ( currentHeldCounts?.heatCounts !== heatCounts ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(
                `The field values were counted in ${orgLabel}, but the record counts they were read under are no longer held, so no count was kept. Count records, then field values, again.`));
            return;
        }

        const treeFolderKey = RecipeCockpitBranchHeatRun.buildTreeFolderKey(panelState, drawnTree);
        const heldFieldHeat = this.heldFieldHeatByTreeFolder.get(treeFolderKey);
        const objectCountsByApiName = heldFieldHeat?.heatCounts === heatCounts ? heldFieldHeat.objectCountsByApiName : new Map<string, BranchFieldObjectCount>();
        fieldHeatCounts.objectCounts.forEach(objectCount => objectCountsByApiName.set(objectCount.objectApiName, objectCount));
        this.heldFieldHeatByTreeFolder.set(treeFolderKey, { heatCounts: heatCounts, objectCountsByApiName: objectCountsByApiName });

        const currentPanel = hub.recipeCockpitPanel;
        if ( currentPanel && renderSequence !== undefined && hub.recipeCockpitPanelState.recipeDataMessage?.renderSequence === renderSequence ) {
            hub.postToPanel(currentPanel, this.buildFieldHeatMessage(drawnTree.treeKey, renderSequence, orgLabel, objectCountsByApiName));
        }

        this.showCountOutcome(fieldHeatCounts, branch, orgLabel);

    }

    private static showCountOutcome(fieldHeatCounts: IBranchFieldHeatCounts, branch: ITreeBranch, orgLabel: string) {

        const countedObjects = fieldHeatCounts.objectCounts.filter(objectCount => objectCount.status === 'counted');
        const failedCount = fieldHeatCounts.objectCounts.length - countedObjects.length;
        let emptyFieldCount = 0;
        let notReadableCount = 0;
        countedObjects.forEach(objectCount => {
            if ( objectCount.status !== 'counted' || objectCount.recordCount === 0 ) {
                return;
            }
            emptyFieldCount += objectCount.fieldCounts.filter(fieldCount => fieldCount.status === 'counted' && fieldCount.filledCount === 0).length;
            notReadableCount += objectCount.fieldCounts.filter(fieldCount => fieldCount.status === 'notReadable').length;
        });

        const outcomeText = `Counted the field values of ${countedObjects.length} ${countedObjects.length === 1 ? 'object' : 'objects'} of branch ${branch.branchName} in ${orgLabel}: `
            + `${emptyFieldCount} ${emptyFieldCount === 1 ? 'field holds' : 'fields hold'} no value.`;
        const problemText = [
            failedCount > 0 ? ` ${failedCount} ${failedCount === 1 ? 'object' : 'objects'} could not be counted` : '',
            notReadableCount > 0 ? ` ${notReadableCount} ${notReadableCount === 1 ? 'field is' : 'fields are'} not readable` : ''
        ].filter(problem => problem !== '').join(', and');

        if ( problemText ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${outcomeText}${problemText}: the Branches tab shows the reason on each row.`));
            return;
        }

        VSCodeWorkspaceService.showInformationMessage(RecipeYamlScalar.escapeForNotification(outcomeText));

    }

    private static buildFieldHeatMessage(treeKey: string, renderSequence: number, orgLabel: string, objectCountsByApiName: ReadonlyMap<string, BranchFieldObjectCount>): IRecipeCockpitTreeBranchFieldHeatMessage {

        return {
            command: 'treeBranchFieldHeat',
            renderSequence: renderSequence,
            treeKey: treeKey,
            orgLabel: orgLabel,
            objectCounts: [...objectCountsByApiName.values()]
        };

    }

    private static setRunState(hub: IRecipeCockpitHubForBranchHeat, runStateMessage: IRecipeCockpitTreeBranchFieldHeatStateMessage) {

        this.runStateMessage = runStateMessage.isRunning ? runStateMessage : undefined;
        hub.recipeCockpitPanelState.treeBranchFieldHeatStateMessage = runStateMessage;

        const currentPanel = hub.recipeCockpitPanel;
        if ( currentPanel ) {
            hub.postToPanel(currentPanel, runStateMessage);
        }

    }

}
