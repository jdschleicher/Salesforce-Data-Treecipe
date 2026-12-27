import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Connection } from '@salesforce/core';

import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import {
    RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE,
    RecipeCockpitRunArtifacts
} from '../RunArtifacts/RecipeCockpitRunArtifacts';
import { SalesforceOrgService } from '../SalesforceOrgService/SalesforceOrgService';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_HELD_REASON,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL
} from './RecipeCockpitAdapterConstants';
import {
    GenerateNewRecordsAction,
    RecipeCockpitAdapterNewRecords
} from './RecipeCockpitAdapterNewRecords';
// TYPES ONLY: THE HOST HANDS IN THE ONE-OBJECT INSERT'S STEPS, SO THIS FILE NEVER LOADS THAT ONE
import type { IRecipeCockpitNewRecordInsertSteps } from './RecipeCockpitAdapterNewRecordsInsert';
import {
    IRecipeCockpitChainInsertOutcome,
    RecipeCockpitAdapterPrerequisiteInsert
} from './RecipeCockpitAdapterPrerequisiteInsert';
import {
    IRecipeCockpitHeldTestRecords,
    RecipeCockpitAdapterState
} from './RecipeCockpitAdapterState';
import {
    RECIPE_COCKPIT_INSERT_VIEW_ERRORS_LABEL,
    RECIPE_COCKPIT_INSERT_VIEW_RESULTS_LABEL
} from './RecipeCockpitDataOrgConstants';
import {
    INewRecordInsertError,
    RecipeCockpitNewRecordInsert
} from './RecipeCockpitNewRecordInsert';
import { RECIPE_COCKPIT_QUERY_CONNECTION_FAILED_ADVICE } from './RecipeCockpitQuery';
import type { RecipeCockpitUpdaterValueGenerator } from './RecipeCockpitAdapterEdits';
// TYPES ONLY: THE TAB'S HOST IMPORTS THIS FILE, AND A HOST NEVER LOADS THE HUB'S CODE
import type {
    IRecipeCockpitHubForAdapterTab,
    IRecipeCockpitUpdaterLoadStateMessage,
    RecipeCockpitAdapterPanelAction
} from './RecipeCockpitAdapterHost';
import type { IRecipeCockpitPanelState } from './RecipeCockpitViewModel';

/*
    "Test run" on Generate new records (#860): one record of the object and one of each object it
    needs first, generated with the fields ticked and inserted parents first, to learn whether the
    org takes them before the whole count is generated. It is handed the generate's planning
    (generateTestRecords) and the chain insert's guards, requests and rollback (sendChain), so a
    test record is made and sent exactly as a real one. Nothing it generates is held as the
    object's preview, and it writes no adapted data set.

    The records that land stay in the org, their Ids held here per window until "Delete test
    records" deletes them, children first. A run that does not complete has already deleted its own.
*/

export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_UNDO_LINES = [
    'Parents are inserted first, one object at a time, and every request is all-or-none.',
    'If the org refuses a record of any object, every record this test inserted is deleted again, children first.',
    `The records that land stay in the org until you choose ${RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL}. Their Ids are written to RunArtifacts/InsertAttempts in the tree folder, one file per object.`,
    'The count boxes, the records generated for Insert records and every data set are left as they are.'
];
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_AND_GENERATE_LABEL = 'Delete test records, then generate';
export const RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_AND_INSERT_LABEL = 'Delete test records, then insert';

// THE Ids A NOTIFICATION LISTS FOR AN OBJECT WHOSE TEST RECORDS COULD NOT BE DELETED
const UNDELETED_ID_LIST_LIMIT = 10;

export interface IRecipeCockpitAdapterTestRecordsMessage {
    command: 'adapterTestRecords';
    // EVERY OBJECT WITH TEST RECORDS STILL IN THE ORG, BY THE TREE ON SCREEN; THE PANEL NEVER LEARNS AN Id
    testRecords: Array<{ treeKey: string; objectApiName: string; recordCount: number }>;
}

export type TestRunNewRecordsAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'testRunUpdaterNewRecords' }>;
export type DeleteTestRecordsAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'deleteAdapterTestRecords' }>;

const describeRecords = (recordCount: number, describedText: string) => `${recordCount} ${describedText} ${recordCount === 1 ? 'record' : 'records'}`;
const countHeldRecords = (heldTestRecords: IRecipeCockpitHeldTestRecords) => heldTestRecords.steps.reduce((total, step) => total + step.results.insertedRecordIds.length, 0);

export class RecipeCockpitAdapterTestRun {

    static async testRunFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                  panelState: IRecipeCockpitPanelState,
                                  testRunAction: TestRunNewRecordsAction,
                                  generateValues: RecipeCockpitUpdaterValueGenerator,
                                  insertSteps: IRecipeCockpitNewRecordInsertSteps) {

        const { treeKey, objectApiName } = testRunAction.generateAction;
        await this.runUnderLoadLock(hub, cockpitPanel, { command: 'updaterLoadState', isRunning: false, treeKey: treeKey, runKind: 'testRunNew', objectApiName: objectApiName },
                                    () => this.performTestRun(hub, cockpitPanel, panelState, testRunAction.generateAction, generateValues, insertSteps));

    }

    static async deleteFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                 panelState: IRecipeCockpitPanelState,
                                 deleteAction: Pick<DeleteTestRecordsAction, 'treeKey' | 'objectApiName'>,
                                 insertSteps: IRecipeCockpitNewRecordInsertSteps,
                                 confirmLabel: string = RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL) {

        await this.runUnderLoadLock(hub, cockpitPanel, { command: 'updaterLoadState', isRunning: false, treeKey: deleteAction.treeKey, runKind: 'deleteTestNew', objectApiName: deleteAction.objectApiName },
                                    () => this.performDelete(hub, cockpitPanel, panelState, deleteAction, insertSteps, confirmLabel));

    }

    /*
        Generate records and Insert records ask to delete an object's test records first: the full
        count would otherwise be inserted beside them. True when the object has none, or none are
        left once the reader agreed and they were deleted; false leaves the run unstarted.
    */
    static async deleteBeforeFullRun(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                      panelState: IRecipeCockpitPanelState,
                                     fullRunAction: Pick<GenerateNewRecordsAction, 'treeKey' | 'objectApiName'>,
                                     confirmLabel: string,
                                     insertSteps: IRecipeCockpitNewRecordInsertSteps): Promise<boolean> {

        const findHeld = () => {
            const tree = panelState.recipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === fullRunAction.treeKey);
            return tree?.folderName ? RecipeCockpitAdapterState.findHeldTestRecords(panelState.workspaceRoot, tree.folderName, fullRunAction.objectApiName) : undefined;
        };
        if ( !findHeld() ) {
            return true;
        }

        await this.deleteFromPanel(hub, cockpitPanel, panelState, fullRunAction, insertSteps, confirmLabel);
        return !findHeld();

    }

    // A TEST RUN AND ITS DELETE SHARE THE LOAD'S ONE RUN PER WINDOW, AS AN INSERT DOES
    private static async runUnderLoadLock(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                          notRunning: IRecipeCockpitUpdaterLoadStateMessage,
                                          run: () => Promise<void>) {

        if ( RecipeCockpitAdapterState.isUpdaterLoadInFlight ) {
            hub.postToPanel(cockpitPanel, RecipeCockpitAdapterState.updaterLoadRunStateMessage ?? notRunning);
            return;
        }

        RecipeCockpitAdapterState.isUpdaterLoadInFlight = true;
        RecipeCockpitAdapterState.setUpdaterLoadState(hub, { ...notRunning, isRunning: true });

        try {
            await run();
        } finally {
            RecipeCockpitAdapterState.isUpdaterLoadInFlight = false;
            RecipeCockpitAdapterState.setUpdaterLoadState(hub, notRunning);
        }

    }

    private static async performTestRun(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                        panelState: IRecipeCockpitPanelState,
                                        generateAction: GenerateNewRecordsAction,
                                        generateValues: RecipeCockpitUpdaterValueGenerator,
                                        insertSteps: IRecipeCockpitNewRecordInsertSteps) {

        const { treeKey, renderSequence, objectApiName } = generateAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const tree = clickedRecipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey);
        const treeFolderName = tree?.folderName;
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`No ${objectApiName} test record was inserted: ${reason}`));

        if ( !clickedRecipeDataMessage
                || clickedRecipeDataMessage.renderSequence !== renderSequence
                || !tree
                || !treeFolderName
                || !heldRecords
                || heldRecords.workspaceRoot !== panelState.workspaceRoot
                || heldRecords.renderSequence !== renderSequence
                || heldRecords.folderName !== treeFolderName ) {
            return;
        }

        if ( RecipeCockpitAdapterState.findHeldTestRecords(panelState.workspaceRoot, treeFolderName, objectApiName) ) {
            refuse(RECIPE_COCKPIT_ADAPTER_TEST_RUN_HELD_REASON);
            return;
        }

        // THE ORG IS NAMED IN THE ONE CONFIRMATION, WHICH COMES BEFORE ANY VALUE IS GENERATED; sendChain CHECKS IT AGAIN, AND ASKS THE ORG ITSELF
        const dataOrgSelection = panelState.dataOrgSelection;
        if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true ) {
            refuse('the org selected in Target Org Manager has not answered that it is a sandbox or scratch org.');
            return;
        }
        const confirmedOrgLabel = RecipeCockpitAdapterPrerequisiteInsert.buildOrgLabel(dataOrgSelection.orgDetail);

        const testRecords = await RecipeCockpitAdapterNewRecords.generateTestRecords(hub, cockpitPanel, panelState, generateAction, generateValues, {
            confirm: async planned => await hub.confirmInPanel(
                `Insert ${describeRecords(planned.recordLines.length, 'test')} into ${confirmedOrgLabel}?`,
                {
                    summary: [
                        ...planned.recordLines,
                        '',
                        'One record of each object, whatever the count boxes say, generated now with the fields ticked and inserted parents first.'
                    ],
                    org: hub.buildConfirmOrg(dataOrgSelection.orgDetail),
                    badge: SalesforceOrgService.buildOrgTypeLabel(dataOrgSelection.orgTypeDetail, dataOrgSelection.scratchOrgDetail),
                    warnings: planned.warnings,
                    sections: [...planned.sections, { title: 'How it can be undone', lines: RECIPE_COCKPIT_ADAPTER_TEST_RUN_UNDO_LINES }],
                    isDestructive: true
                },
                RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL
            ) === RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL
        });
        if ( !testRecords ) {
            return;
        }

        const chainOutcome = await RecipeCockpitAdapterPrerequisiteInsert.sendChain(hub, cockpitPanel, panelState, {
            objectApiName: objectApiName,
            renderSequence: renderSequence,
            steps: RecipeCockpitAdapterPrerequisiteInsert.listSteps(objectApiName, testRecords),
            tree: { ...tree, folderName: treeFolderName },
            clickedRecipeDataMessage: clickedRecipeDataMessage,
            heldRecords: heldRecords,
            refuse: refuse,
            // ALREADY ASKED, BEFORE THE VALUES WERE GENERATED: THE SELECTION MUST STILL BE THE ONE THE READER SAW NAMED
            confirm: async () => panelState.dataOrgSelection === dataOrgSelection,
            isStillCurrent: () => true,
            changedAfterConfirmAdvice: 'Run the test again.'
        }, insertSteps);
        if ( !chainOutcome ) {
            return;
        }

        // WHATEVER THE ORG STILL HOLDS IS A TEST RECORD TO DELETE: ALL OF THEM AFTER A RUN THAT COMPLETED, OR THE ONES A ROLLBACK COULD NOT DELETE
        const remainingSteps = chainOutcome.stepRuns.flatMap(stepRun => stepRun.results && stepRun.results.insertedRecordIds.length > 0
            ? [{ objectApiName: stepRun.step.objectApiName, resultsFilePath: stepRun.resultsFilePath, results: stepRun.results }]
            : []);
        if ( remainingSteps.length > 0 ) {
            RecipeCockpitAdapterState.heldAdapterTestRecords.push({
                workspaceRoot: panelState.workspaceRoot,
                treeFolderName: treeFolderName,
                orgUsername: chainOutcome.orgDetail.username,
                objectApiName: objectApiName,
                steps: remainingSteps
            });
            this.postTestRecords(hub, cockpitPanel, panelState);
        }

        this.showTestRunNotification(objectApiName, chainOutcome, panelState.workspaceRoot);

    }

    /*
        How the test ended, as ONE notification. A record the org refused is said with its object,
        its fields and the org's own error, since that is what the test was run to learn; the text
        is capped and escaped whole. Any other stop is the chain insert's, said in its words.
    */
    private static showTestRunNotification(objectApiName: string, chainOutcome: IRecipeCockpitChainInsertOutcome, workspaceRoot: string) {

        const { stepRuns, stoppedStepRun, orgLabel, runArtifactsLocation } = chainOutcome;
        const isRunArtifactsGitIgnored = !!runArtifactsLocation && RecipeCockpitRunArtifacts.isGitIgnored(runArtifactsLocation);
        const refusedError = stoppedStepRun?.results?.requests.flatMap(requestResult => requestResult.results)
            .find(recordResult => RecipeCockpitNewRecordInsert.isOwnFailure(recordResult))?.errors[0];
        const remainingRecordCount = stepRuns.reduce((total, stepRun) => total + ( stepRun.results?.insertedRecordIds.length ?? 0 ), 0);

        if ( stoppedStepRun && ( !refusedError || remainingRecordCount > 0 ) ) {
            RecipeCockpitAdapterPrerequisiteInsert.showNotification(objectApiName, stepRuns, stoppedStepRun, orgLabel, workspaceRoot, isRunArtifactsGitIgnored);
            return;
        }

        const shownStepRun = stoppedStepRun ?? stepRuns[stepRuns.length - 1];
        const notificationText = ( stoppedStepRun && refusedError
            ? `Test run: ${orgLabel} refused the ${stoppedStepRun.step.objectApiName} record. ${this.describeOrgError(refusedError)} Nothing is left in the org.`
            : `Test run: ${orgLabel} took ${stepRuns.map(stepRun => `${stepRun.results?.insertedRecordIds.length ?? 0} ${stepRun.step.objectApiName}`).join(', ')}, inserted parents first. `
                + `They stay in the org until you choose ${RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL}.` )
            + ( isRunArtifactsGitIgnored ? '' : ` ${RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE}` );

        VSCodeWorkspaceService.showNotificationWithWorkspaceFiles(
            stoppedStepRun ? 'error' : isRunArtifactsGitIgnored ? 'information' : 'warning',
            RecipeYamlScalar.escapeForNotification(notificationText),
            [{
                label: stoppedStepRun ? RECIPE_COCKPIT_INSERT_VIEW_ERRORS_LABEL : RECIPE_COCKPIT_INSERT_VIEW_RESULTS_LABEL,
                filePath: fs.existsSync(shownStepRun.resultsFilePath) ? shownStepRun.resultsFilePath : undefined,
                missingFileText: 'The test run\'s results file no longer exists in this workspace.'
            }],
            workspaceRoot
        );

    }

    // "Field StageName: REQUIRED_FIELD_MISSING -- Required fields are missing: [StageName]." THE ORG'S TEXT ON ONE LINE, CAPPED
    private static describeOrgError(orgError: INewRecordInsertError): string {
        // A REQUEST THAT FAILED CARRIES THE CONNECTION'S OWN ERROR, WHICH CAN HOLD AN ADDRESS OR TOKEN TEXT: IT STAYS IN THE RESULTS FILE
        if ( orgError.statusCode === 'REQUEST_FAILED' ) {
            return 'the request to the org failed.';
        }
        const fieldText = orgError.fields.length === 0 ? '' : `${orgError.fields.length === 1 ? 'Field' : 'Fields'} ${orgError.fields.join(', ')}: `;
        const messageText = RecipeCockpitNewRecordInsert.capErrorText(orgError.message).replace(/\s+/g, ' ').trim();
        return `${fieldText}${orgError.statusCode} -- ${messageText}${/[.!?]$/.test(messageText) ? '' : '.'}`;
    }

    private static async performDelete(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                       panelState: IRecipeCockpitPanelState,
                                       deleteAction: Pick<DeleteTestRecordsAction, 'treeKey' | 'objectApiName'>,
                                       insertSteps: IRecipeCockpitNewRecordInsertSteps,
                                       confirmLabel: string) {

        const { treeKey, objectApiName } = deleteAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const tree = clickedRecipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey);
        const heldTestRecords = tree?.folderName ? RecipeCockpitAdapterState.findHeldTestRecords(panelState.workspaceRoot, tree.folderName, objectApiName) : undefined;
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`No ${objectApiName} test record was deleted: ${reason}`));

        if ( !clickedRecipeDataMessage || !heldTestRecords ) {
            return;
        }

        const dataOrgSelection = panelState.dataOrgSelection;
        if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true || dataOrgSelection.orgDetail.username !== heldTestRecords.orgUsername ) {
            refuse(`they were inserted into ${heldTestRecords.orgUsername}. Select it in Target Org Manager, then choose ${RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL} again.`);
            return;
        }
        const orgLabel = RecipeCockpitAdapterPrerequisiteInsert.buildOrgLabel(dataOrgSelection.orgDetail);
        // CHILDREN FIRST: A PARENT WITH A CHILD STILL UNDER IT IS ONE THE ORG MAY REFUSE TO DELETE
        const stepsChildrenFirst = [...heldTestRecords.steps].reverse();
        const heldRecordCount = countHeldRecords(heldTestRecords);

        const answer = await hub.confirmInPanel(
            `Delete ${describeRecords(heldRecordCount, 'test')} from ${orgLabel}?`,
            {
                summary: [
                    ...stepsChildrenFirst.map(step => describeRecords(step.results.insertedRecordIds.length, step.objectApiName)),
                    '',
                    'These are the records the last test run inserted, deleted by their Ids, children first. No other record is touched.'
                ],
                org: hub.buildConfirmOrg(dataOrgSelection.orgDetail),
                badge: SalesforceOrgService.buildOrgTypeLabel(dataOrgSelection.orgTypeDetail, dataOrgSelection.scratchOrgDetail),
                isDestructive: true
            },
            confirmLabel
        );

        if ( answer !== confirmLabel ) {
            return;
        }
        if ( hub.recipeCockpitPanel !== cockpitPanel
                || hub.recipeCockpitPanelState !== panelState
                || panelState.dataOrgSelection !== dataOrgSelection
                || !RecipeCockpitAdapterState.heldAdapterTestRecords.includes(heldTestRecords) ) {
            refuse(`the org selection or the test records changed after ${orgLabel} was confirmed. Choose ${RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL} again.`);
            return;
        }

        let connection: Connection;
        try {
            connection = await SalesforceOrgService.getConnection(heldTestRecords.orgUsername);
        } catch {
            // ITS ERROR CAN CARRY AN AUTH URL OR TOKEN TEXT, SO IT IS NOT QUOTED
            refuse(`${orgLabel} could not be connected to. ${RECIPE_COCKPIT_QUERY_CONNECTION_FAILED_ADVICE}`);
            return;
        }

        // ASKED AGAIN, NOT READ FROM THE SELECTION: THIS IS THE ANSWER THE DELETE RELIES ON, ON THE CONNECTION IT DELETES WITH
        const orgTypeDetail = await SalesforceOrgService.queryOrganizationType(SalesforceOrgService.toQuerySource(connection));
        if ( orgTypeDetail?.isSandbox !== true ) {
            refuse(`${orgLabel} answered ${SalesforceOrgService.buildOrgTypeLabel(orgTypeDetail)}, and the Treecipe Adapter deletes only in a sandbox or scratch org.`);
            return;
        }

        let deletedRecordCount = 0;

        let alreadyDeletedRecordCount = 0;
        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: deleting ${describeRecords(heldRecordCount, 'test')} from ${orgLabel}`),
            cancellable: false
        }, async () => {
            for ( const step of stepsChildrenFirst ) {
                const { results } = step;
                results.rollback = await insertSteps.rollBack(connection, { objectApiName: step.objectApiName, lookupFieldApiName: results.lookupFieldApiName }, results.insertedRecordIds, undefined);
                const deletedRecordIds = new Set(results.rollback.deletedRecordIds);
                deletedRecordCount += deletedRecordIds.size;
                // DELETED IN THE ORG BY HAND SINCE THE TEST RUN: THE ORG NO LONGER HOLDS IT, SO NEITHER DOES THE BUTTON
                const alreadyDeletedRecordIds = new Set(results.rollback.failedRecords
                    .filter(failedRecord => failedRecord.errors.length > 0 && failedRecord.errors.every(deleteError => deleteError.statusCode === 'ENTITY_IS_DELETED'))
                    .map(failedRecord => failedRecord.recordId));
                alreadyDeletedRecordCount += alreadyDeletedRecordIds.size;
                results.insertedRecordIds = results.insertedRecordIds.filter(recordId => !deletedRecordIds.has(recordId) && !alreadyDeletedRecordIds.has(recordId));
                results.outcome = 'rolledBack';
                RecipeCockpitNewRecordInsert.rewriteResultsFile(step.resultsFilePath, heldTestRecords.workspaceRoot, results);
            }
        });

        // A RECORD THAT COULD NOT BE DELETED STAYS HELD, SO THE BUTTON STAYS AND CAN TRY IT AGAIN
        heldTestRecords.steps = heldTestRecords.steps.filter(step => step.results.insertedRecordIds.length > 0);
        if ( heldTestRecords.steps.length === 0 ) {
            RecipeCockpitAdapterState.heldAdapterTestRecords = RecipeCockpitAdapterState.heldAdapterTestRecords.filter(candidate => candidate !== heldTestRecords);
        }
        if ( hub.recipeCockpitPanel === cockpitPanel && hub.recipeCockpitPanelState === panelState ) {
            this.postTestRecords(hub, cockpitPanel, panelState);
        }

        const leftSteps = heldTestRecords.steps;
        const alreadyDeletedText = alreadyDeletedRecordCount === 0 ? '' : ` ${describeRecords(alreadyDeletedRecordCount, 'test')} had already been deleted in the org.`;
        if ( leftSteps.length === 0 ) {
            VSCodeWorkspaceService.showInformationMessage(RecipeYamlScalar.escapeForNotification(
                `${describeRecords(deletedRecordCount, 'test')} ${deletedRecordCount === 1 ? 'was' : 'were'} deleted from ${orgLabel}, children first.${alreadyDeletedText} The org holds none of them.`));
            return;
        }

        const describeLeft = (step: IRecipeCockpitHeldTestRecords['steps'][number]) => {
            const leftRecordIds = step.results.insertedRecordIds;
            const firstError = step.results.rollback?.failedRecords[0]?.errors[0];
            return `${leftRecordIds.length} ${step.objectApiName} (${leftRecordIds.slice(0, UNDELETED_ID_LIST_LIMIT).join(', ')}${leftRecordIds.length > UNDELETED_ID_LIST_LIMIT ? ` and ${leftRecordIds.length - UNDELETED_ID_LIST_LIMIT} more` : ''})`
                + `${firstError ? `: ${this.describeOrgError(firstError)}` : ''}, Ids in ${path.basename(step.resultsFilePath)}`;
        };
        VSCodeWorkspaceService.showNotificationWithWorkspaceFiles(
            'error',
            RecipeYamlScalar.escapeForNotification(
                `${describeRecords(countHeldRecords(heldTestRecords), 'test')} could not be deleted from ${orgLabel} and ${countHeldRecords(heldTestRecords) === 1 ? 'is' : 'are'} still in it: ${leftSteps.map(describeLeft).join('; ')}. `
                + `${describeRecords(deletedRecordCount, 'test')} ${deletedRecordCount === 1 ? 'was' : 'were'} deleted. ${RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL} tries the rest again.`),
            [{
                label: RECIPE_COCKPIT_INSERT_VIEW_ERRORS_LABEL,
                filePath: fs.existsSync(leftSteps[0].resultsFilePath) ? leftSteps[0].resultsFilePath : undefined,
                missingFileText: 'The test run\'s results file no longer exists in this workspace.'
            }],
            heldTestRecords.workspaceRoot
        );

    }

    // EVERY OBJECT OF THE TREES ON SCREEN WITH TEST RECORDS STILL IN THE ORG; POSTED WHOLE, SO AN OBJECT LEFT OUT HAS NONE
    static buildTestRecordsMessage(panelState: IRecipeCockpitPanelState): IRecipeCockpitAdapterTestRecordsMessage {
        const trees = panelState.recipeDataMessage?.recipe.trees ?? [];
        return {
            command: 'adapterTestRecords',
            testRecords: RecipeCockpitAdapterState.heldAdapterTestRecords.flatMap(heldTestRecords => {
                const tree = heldTestRecords.workspaceRoot === panelState.workspaceRoot ? trees.find(recipeTree => recipeTree.folderName === heldTestRecords.treeFolderName) : undefined;
                return tree ? [{ treeKey: tree.treeKey, objectApiName: heldTestRecords.objectApiName, recordCount: countHeldRecords(heldTestRecords) }] : [];
            })
        };
    }

    static postTestRecords(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState) {
        hub.postToPanel(cockpitPanel, this.buildTestRecordsMessage(panelState));
    }

}
