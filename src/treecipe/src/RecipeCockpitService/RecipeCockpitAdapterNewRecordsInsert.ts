import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Connection } from '@salesforce/core';

import { CollectionsApiService } from '../CollectionsApiService/CollectionsApiService';
import { ConfigurationService } from '../ConfigurationService/ConfigurationService';
import { REFERENCE_ID_REQUIRED_TODO } from '../RelationshipService/ReferenceIdRequiredTodo';
import { IAuthenticatedOrgDetail } from '../SalesforceCli/SalesforceCli';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import {
    IRecipeCockpitRunArtifactsLocation,
    RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE,
    RecipeCockpitRunArtifacts
} from '../RunArtifacts/RecipeCockpitRunArtifacts';
import { SalesforceOrgService } from '../SalesforceOrgService/SalesforceOrgService';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    IAdaptedObjectRecords,
    RecipeCockpitAdaptedDataset,
    RecipeCockpitAdaptedRunWrite
} from './RecipeCockpitAdaptedDataset';
import { RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL } from './RecipeCockpitAdapterConstants';
import {
    RECIPE_COCKPIT_ADAPTER_OPEN_ADAPTED_RECIPE_LABEL,
    RecipeCockpitAdapterRecords
} from './RecipeCockpitAdapterRecords';
import { RecipeCockpitAdapterNewRecords } from './RecipeCockpitAdapterNewRecords';
import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import {
    RECIPE_COCKPIT_INSERT_VIEW_ERRORS_LABEL,
    RECIPE_COCKPIT_INSERT_VIEW_RESULTS_LABEL
} from './RecipeCockpitDataOrgConstants';
import {
    INewRecordInsertRequestResult,
    INewRecordInsertResults,
    INewRecordInsertRollback,
    RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT,
    RecipeCockpitNewRecordInsert
} from './RecipeCockpitNewRecordInsert';
import { RECIPE_COCKPIT_QUERY_CONNECTION_FAILED_ADVICE } from './RecipeCockpitQuery';
// TYPES ONLY: THE TAB'S HOST IMPORTS THIS FILE, AND A HOST NEVER LOADS THE HUB'S CODE
import type {
    IRecipeCockpitHubForAdapterTab,
    IRecipeCockpitUpdaterLoadStateMessage,
    IRecipeCockpitUpdaterNewRecordsMessage,
    RecipeCockpitAdapterPanelAction
} from './RecipeCockpitAdapterHost';
import type { IRecipeCockpitPanelState } from './RecipeCockpitViewModel';

/*
    "Insert records" (#725, slice D of #719): the new records an object's Generate new records
    panel previewed (#722), inserted under the loaded parents in the sandbox they were loaded from.

    Only the records the host holds are sent, and only to the org they were generated under. The
    Id of every record inserted is written to a results file as it lands. A run that does not
    finish -- a cancel, a request that fails with all-or-none, a request the org never answered, or
    a model, org selection or held record that changed under it -- deletes every record it
    inserted, and no other: the Ids deleted are the ones the org answered this run's own requests
    with, never one the panel names.

    A run that completes leaves what an update leaves (#448): an adapted data set holding the
    loaded records and the new ones, and an adapted recipe beside the original, which is only read.
*/

export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_BUSY_REFUSAL = 'Nothing was inserted: another run is using the org selection. Try again when it ends.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESULTS_FAILED_REFUSAL = 'the results file the inserted Ids are written to could not be created in the tree\'s RunArtifacts folder, and nothing is inserted without it.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDO_LINES = [
    'The Id of each record inserted is written to RunArtifacts/InsertAttempts in the tree folder as it lands.',
    'If you cancel, or a request fails, every record this run inserted is deleted again. No other record is deleted.'
];

type InsertNewRecordsAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'insertUpdaterNewRecords' }>;
type HeldObjectNewRecords = NonNullable<ReturnType<NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterNewRecords>['byObjectApiName']['get']>>;

export interface IRecipeCockpitNewRecordInsertPlan {
    objectApiName: string;
    lookupFieldApiName: string;
    fieldApiNames: readonly string[];
    records: readonly Record<string, unknown>[];
    orgUsername: string;
    isAllOrNone: boolean;
    progressTitle: string;
    rollbackProgressTitle: string;
    // FALSE ONCE THE PANEL, THE MODEL, THE ORG SELECTION OR THE HELD RECORDS ARE NO LONGER THE ONES CONFIRMED: NOTHING MORE IS SENT
    isStillCurrent: () => boolean;
    // CALLED AFTER EVERY REQUEST AND AFTER THE ROLLBACK, WITH THE RESULTS AS THEY STAND
    saveResults: (results: INewRecordInsertResults) => void;
}

export class RecipeCockpitAdapterNewRecordsInsert {

    static async insertFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                 panelState: IRecipeCockpitPanelState,
                                 insertAction: InsertNewRecordsAction) {

        const notRunning: IRecipeCockpitUpdaterLoadStateMessage = { command: 'updaterLoadState', isRunning: false, treeKey: insertAction.treeKey, runKind: 'insertNew', objectApiName: insertAction.objectApiName };

        if ( RecipeCockpitAdapterState.isUpdaterLoadInFlight ) {
            hub.postToPanel(cockpitPanel, RecipeCockpitAdapterState.updaterLoadRunStateMessage ?? notRunning);
            return;
        }

        RecipeCockpitAdapterState.isUpdaterLoadInFlight = true;
        RecipeCockpitAdapterState.setUpdaterLoadState(hub, { ...notRunning, isRunning: true });

        try {
            await this.performInsert(hub, cockpitPanel, panelState, insertAction);
        } finally {
            RecipeCockpitAdapterState.isUpdaterLoadInFlight = false;
            RecipeCockpitAdapterState.setUpdaterLoadState(hub, notRunning);
        }

    }

    private static async performInsert(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                                       panelState: IRecipeCockpitPanelState,
                                       insertAction: InsertNewRecordsAction) {

        const { treeKey, renderSequence, objectApiName } = insertAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const tree = clickedRecipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey);
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const heldNewRecords = RecipeCockpitAdapterState.heldUpdaterNewRecords;
        const objectNewRecords = heldRecords && heldNewRecords?.resultKey === heldRecords.resultKey ? heldNewRecords.byObjectApiName.get(objectApiName) : undefined;

        if ( !clickedRecipeDataMessage
                || clickedRecipeDataMessage.renderSequence !== renderSequence
                || !tree?.folderName
                || !heldRecords
                || heldRecords.workspaceRoot !== panelState.workspaceRoot
                || heldRecords.renderSequence !== renderSequence
                || heldRecords.folderName !== tree.folderName
                || !heldNewRecords
                || !objectNewRecords
                || objectNewRecords.records.length === 0 ) {
            return;
        }

        const { parentObjectApiName, lookupFieldApiName, countPerParent, columnFieldApiNames, records } = objectNewRecords;
        const describeRecords = (recordCount: number, describedObjectApiName: string) => `${recordCount} ${describedObjectApiName} ${recordCount === 1 ? 'record' : 'records'}`;
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`No new ${objectApiName} records were inserted: ${reason}`));

        const dataOrgSelection = panelState.dataOrgSelection;
        if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true ) {
            refuse('the org selected in Target Org Manager has not answered that it is a sandbox or scratch org.');
            return;
        }

        const orgDetail = dataOrgSelection.orgDetail;
        const orgUsername = orgDetail.username;
        // NO PARENTHESES: A NOTIFICATION ESCAPES THEM
        const orgLabel = orgDetail.alias ? `${orgDetail.alias} · ${orgUsername}` : orgUsername;

        // THE ORG WRITTEN TO IS THE ORG READ FROM: ANOTHER ORG'S PARENT Ids WOULD NAME NOTHING THERE, OR SOMETHING ELSE
        if ( orgUsername !== heldRecords.orgUsername ) {
            refuse(`they were generated under records loaded from ${heldRecords.orgUsername}, not ${orgLabel}. Load the records again from the org selected now, then generate them again.`);
            return;
        }

        const loadedParentRecordIds = RecipeCockpitAdapterNewRecords.resolveTarget(objectApiName, treeKey)?.parentRecordIds ?? [];
        if ( !RecipeCockpitNewRecordInsert.isEveryParentLoaded(records, lookupFieldApiName, loadedParentRecordIds) ) {
            refuse(`a record's ${lookupFieldApiName} is not the Id of a loaded ${parentObjectApiName} record. Generate the records again.`);
            return;
        }

        let connection: Connection;
        try {
            connection = await SalesforceOrgService.getConnection(orgUsername);
        } catch {
            // ITS ERROR CAN CARRY AN AUTH URL OR TOKEN TEXT, SO IT IS NOT QUOTED
            refuse(`${orgLabel} could not be connected to. ${RECIPE_COCKPIT_QUERY_CONNECTION_FAILED_ADVICE}`);
            return;
        }

        // READ FRESH: A FIELD MADE REQUIRED SINCE THE LAST DESCRIBE WOULD FAIL EVERY RECORD
        SalesforceOrgService.clearDescribeCache(orgUsername, objectApiName);
        const describeResult = await SalesforceOrgService.describeObjects(orgUsername, [objectApiName], async () => connection);
        const describeOutcome = describeResult.outcomes.find(candidateOutcome => candidateOutcome.objectApiName === objectApiName);
        const insertReason = RecipeCockpitNewRecordInsert.findInsertReason({
            objectApiName: objectApiName,
            sentFieldApiNames: columnFieldApiNames,
            describe: describeOutcome?.describe,
            describeFailureMessage: describeOutcome?.failureMessage
        });
        if ( insertReason ) {
            refuse(`${orgLabel} will not take them. ${insertReason}`);
            return;
        }

        const parentRecordCount = new Set(records.map(record => record[lookupFieldApiName])).size;
        const requestCount = Math.ceil(records.length / RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT);
        const answer = await hub.confirmInPanel(
            `Insert ${describeRecords(records.length, `new ${objectApiName}`)} into ${orgLabel}?`,
            {
                summary: [
                    `${countPerParent} per ${parentObjectApiName} record, under the ${describeRecords(parentRecordCount, `loaded ${parentObjectApiName}`)}: ${describeRecords(records.length, objectApiName)}, in ${requestCount === 1 ? '1 request' : `${requestCount} requests`}.`,
                    'These are the records previewed. They are not generated again.'
                ],
                org: hub.buildConfirmOrg(orgDetail),
                badge: SalesforceOrgService.buildOrgTypeLabel(dataOrgSelection.orgTypeDetail, dataOrgSelection.scratchOrgDetail),
                sections: [
                    {
                        title: 'Fields',
                        count: columnFieldApiNames.length,
                        lines: columnFieldApiNames.map(fieldApiName => fieldApiName === lookupFieldApiName ? `  ${fieldApiName} -- the Id of a loaded ${parentObjectApiName} record` : `  ${fieldApiName}`)
                    },
                    { title: 'How it can be undone', lines: RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDO_LINES }
                ],
                isDestructive: true
            },
            RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL
        );

        if ( answer !== RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL ) {
            return;
        }

        // THE SAME QUESTION INSERT DATA SET BY DIRECTORY, THE TREE INSERT AND THE ADAPTER'S UPDATE ASK
        const isAllOrNone = await CollectionsApiService.promptForAllOrNoneInsertDecision();
        if ( isAllOrNone === undefined ) {
            return;
        }

        const isStillCurrent = () => hub.recipeCockpitPanel === cockpitPanel
                                    && hub.recipeCockpitPanelState === panelState
                                    && panelState.recipeDataMessage === clickedRecipeDataMessage
                                    && panelState.dataOrgSelection === dataOrgSelection
                                    && RecipeCockpitAdapterState.heldUpdaterRecords === heldRecords
                                    && RecipeCockpitAdapterState.heldUpdaterNewRecords === heldNewRecords
                                    && heldNewRecords.byObjectApiName.get(objectApiName) === objectNewRecords;

        if ( !isStillCurrent() ) {
            refuse(`the run, the org selection or the generated records changed after ${orgLabel} was confirmed. Generate the records again.`);
            return;
        }

        // ASKED AGAIN, NOT READ FROM THE SELECTION: THIS IS THE ANSWER THE INSERT RELIES ON, ON THE CONNECTION IT INSERTS WITH
        const orgTypeDetail = await SalesforceOrgService.queryOrganizationType(SalesforceOrgService.toQuerySource(connection));
        if ( orgTypeDetail?.isSandbox !== true ) {
            refuse(`${orgLabel} answered ${SalesforceOrgService.buildOrgTypeLabel(orgTypeDetail)}, and the Treecipe Adapter inserts only into a sandbox or scratch org.`);
            return;
        }

        const startedAt = new Date();
        const runArtifactsLocation = hub.resolveTreeRunArtifactsLocation(panelState.workspaceRoot, clickedRecipeDataMessage.recipe, tree);
        const resultsFilePath = runArtifactsLocation && RecipeCockpitNewRecordInsert.createResultsFile(runArtifactsLocation, {
            orgUsername: orgUsername,
            treeFolderName: tree.folderName,
            objectApiName: objectApiName,
            parentObjectApiName: parentObjectApiName,
            lookupFieldApiName: lookupFieldApiName,
            startedAt: startedAt.toISOString(),
            allOrNone: isAllOrNone,
            outcome: 'running',
            requestedRecordCount: records.length,
            failedRecordCount: 0,
            insertedRecordIds: [],
            requests: []
        }, startedAt);

        if ( !resultsFilePath ) {
            refuse(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESULTS_FAILED_REFUSAL);
            return;
        }

        let isResultsFileCurrent = true;
        const results = await this.sendInsertRequests(connection, {
            objectApiName: objectApiName,
            lookupFieldApiName: lookupFieldApiName,
            fieldApiNames: columnFieldApiNames,
            records: records,
            orgUsername: orgUsername,
            isAllOrNone: isAllOrNone,
            progressTitle: `Recipe Cockpit: inserting ${describeRecords(records.length, `new ${objectApiName}`)} into ${orgLabel}`,
            rollbackProgressTitle: `Recipe Cockpit: deleting the new ${objectApiName} records this run inserted into ${orgLabel}`,
            isStillCurrent: isStillCurrent,
            saveResults: savedResults => { isResultsFileCurrent = RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, panelState.workspaceRoot, savedResults); }
        }, {
            treeFolderName: tree.folderName,
            parentObjectApiName: parentObjectApiName,
            startedAt: startedAt
        });

        // RECORDS THE ORG HOLDS ARE NO LONGER A PREVIEW: INSERTING THEM AGAIN WOULD MAKE EACH ONE TWICE, SO THEY ARE LET GO
        if ( results.insertedRecordIds.length > 0 && RecipeCockpitAdapterState.heldUpdaterNewRecords === heldNewRecords && heldNewRecords.byObjectApiName.get(objectApiName) === objectNewRecords ) {

            heldNewRecords.byObjectApiName.delete(objectApiName);
            const insertedMessage: IRecipeCockpitUpdaterNewRecordsMessage = {
                command: 'updaterNewRecords',
                renderSequence: renderSequence,
                treeKey: treeKey,
                objectApiName: objectApiName,
                parentObjectApiName: parentObjectApiName,
                countPerParent: countPerParent,
                recordCount: 0,
                pageCount: 0,
                columns: [],
                rows: [],
                insertedRecordCount: results.insertedRecordIds.length
            };
            panelState.updaterNewRecordsMessages = [...( panelState.updaterNewRecordsMessages ?? [] ).filter(heldMessage => heldMessage.objectApiName !== objectApiName), insertedMessage];
            if ( hub.recipeCockpitPanel === cockpitPanel && hub.recipeCockpitPanelState === panelState && panelState.recipeDataMessage === clickedRecipeDataMessage ) {
                hub.postToPanel(cockpitPanel, insertedMessage);
            }

        }

        const adaptedRun = await this.writeAdaptedRunAfterInsert(panelState, treeKey, tree.folderName, heldRecords, objectNewRecords, results, orgDetail, startedAt);

        this.showInsertNotification(results, orgLabel, isResultsFileCurrent ? resultsFilePath : undefined, panelState.workspaceRoot, runArtifactsLocation, adaptedRun);

        RecipeCockpitAdapterRecords.postAdaptedDataset(hub, cockpitPanel, panelState, clickedRecipeDataMessage, adaptedRun);

    }

    /*
        After an insert completes with a record in the org (#725): the adapted data set -- every
        record the load read, and the object's new records with the Ids the org gave them -- and
        the adapted recipe. A tree object's fields are marked "# ADAPTED" where the recipe has
        them; an object only the org holds gets a block of its own, its lookup the parent's
        nickname, or the recipe's TODO for snowfakery, whose lookups the insert fills. Nothing is
        written for a run that rolled back: the org holds none of its records.
    */
    static async writeAdaptedRunAfterInsert(panelState: IRecipeCockpitPanelState,
                                            treeKey: string,
                                            treeFolderName: string,
                                            heldRecords: NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>,
                                            objectNewRecords: HeldObjectNewRecords,
                                            results: INewRecordInsertResults,
                                            orgDetail: IAuthenticatedOrgDetail,
                                            adaptedAt: Date): Promise<RecipeCockpitAdaptedRunWrite | undefined> {

        if ( results.outcome !== 'completed' || results.insertedRecordIds.length === 0 ) {
            return undefined;
        }

        const adaptedRunRecipe = RecipeCockpitAdapterRecords.resolveAdaptedRunRecipe(panelState, treeKey);
        if ( 'refusal' in adaptedRunRecipe ) {
            return { isWritten: false, refusal: adaptedRunRecipe.refusal };
        }

        const { objectApiName } = results;
        const { parentObjectApiName, lookupFieldApiName, columnFieldApiNames, adaptedRecipeFields } = objectNewRecords;

        // EACH RECORD THE ORG SAVED, AS IT WAS SENT, UNDER THE Id THE ORG GAVE IT
        const recordIdsByReferenceId = new Map(results.requests.flatMap(requestResult => requestResult.results)
            .flatMap(recordResult => recordResult.recordId === undefined ? [] : [[recordResult.referenceId, recordResult.recordId] as const]));
        const insertedRecords = objectNewRecords.records.flatMap((record, recordIndex) => {
            const recordId = recordIdsByReferenceId.get(RecipeCockpitNewRecordInsert.readReferenceId(record, recordIndex));
            return recordId === undefined ? [] : [{ Id: recordId, ...Object.fromEntries(columnFieldApiNames.map(fieldApiName => [fieldApiName, record[fieldApiName] ?? null])) }];
        });

        const objects: IAdaptedObjectRecords[] = [...heldRecords.recordsByObjectApiName.entries()].map(([loadedObjectApiName, loadedRecords]) => ({
            objectApiName: loadedObjectApiName,
            records: loadedObjectApiName === objectApiName ? [...loadedRecords, ...insertedRecords] : loadedRecords
        }));
        if ( !heldRecords.recordsByObjectApiName.has(objectApiName) ) {
            objects.push({ objectApiName: objectApiName, records: insertedRecords });
        }

        return RecipeCockpitAdaptedDataset.writeAdaptedRun({
            workspaceRoot: panelState.workspaceRoot,
            fakeDataSetsFolderPath: path.join(panelState.workspaceRoot, ConfigurationService.getFakeDataSetsFolderPath()),
            generatedRecipesFolderPath: adaptedRunRecipe.generatedRecipesFolderPath,
            recipeFilePath: adaptedRunRecipe.recipeFilePath,
            treeFolderName: treeFolderName,
            fakerService: adaptedRunRecipe.fakerService,
            date: adaptedAt,
            objects: objects,
            adaptedFields: objectNewRecords.isOrgOnlyObject ? [] : adaptedRecipeFields,
            addedObjects: objectNewRecords.isOrgOnlyObject
                ? [{
                    objectApiName: objectApiName,
                    recordCount: objectNewRecords.records.length,
                    lookup: {
                        fieldApiName: lookupFieldApiName,
                        parentObjectApiName: parentObjectApiName,
                        ...( adaptedRunRecipe.fakerService === 'snowfakery' ? { todoText: REFERENCE_ID_REQUIRED_TODO } : {} )
                    },
                    fields: adaptedRecipeFields.map(adaptedField => ({ fieldApiName: adaptedField.fieldApiName, valueText: adaptedField.valueText }))
                }]
                : [],
            adaptation: {
                parentObjectApiName: heldRecords.parentObjectApiName,
                whereText: heldRecords.whereClausesByObjectApiName.get(heldRecords.parentObjectApiName) ?? '',
                orgUsername: orgDetail.username,
                updatedFieldsByObject: {},
                addedObjectApiNames: objectNewRecords.isOrgOnlyObject ? [objectApiName] : [],
                insertedRecordIdsByObject: { [objectApiName]: [...results.insertedRecordIds] }
            },
            orgLabel: orgDetail.alias || orgDetail.username
        });

    }

    /*
        The records, at most RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT per request,
        cancellable between requests. The run ends 'completed' only when every request was sent and
        answered, and, with all-or-none, no record failed. Anything else -- a cancel, a failure
        with all-or-none, a request that threw or whose answer could not be read, or a change under
        the run -- sends nothing more and rolls back.
    */
    static async sendInsertRequests(connection: Connection,
                                    insertPlan: IRecipeCockpitNewRecordInsertPlan,
                                    recorded: { treeFolderName: string; parentObjectApiName: string; startedAt: Date }): Promise<INewRecordInsertResults> {

        const { objectApiName, lookupFieldApiName, fieldApiNames, records, isAllOrNone } = insertPlan;
        const results: INewRecordInsertResults = {
            orgUsername: insertPlan.orgUsername,
            treeFolderName: recorded.treeFolderName,
            objectApiName: objectApiName,
            parentObjectApiName: recorded.parentObjectApiName,
            lookupFieldApiName: lookupFieldApiName,
            startedAt: recorded.startedAt.toISOString(),
            allOrNone: isAllOrNone,
            outcome: 'running',
            requestedRecordCount: records.length,
            failedRecordCount: 0,
            insertedRecordIds: [],
            requests: []
        };
        const requests = RecipeCockpitNewRecordInsert.splitIntoRequests(records);
        let uncertainRequest: { requestResult: INewRecordInsertRequestResult; parentRecordIds: string[] } | undefined;

        await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: RecipeYamlScalar.escapeForNotification(insertPlan.progressTitle),
            cancellable: true
        }, async (progress, cancellationToken) => {

            for ( const [requestIndex, requestRecords] of requests.entries() ) {

                if ( cancellationToken.isCancellationRequested ) {
                    results.outcome = 'cancelled';
                    return;
                }
                if ( !insertPlan.isStillCurrent() ) {
                    results.outcome = 'interrupted';
                    return;
                }

                progress.report({ message: `request ${requestIndex + 1} of ${requests.length}` });
                const referenceIds = requestRecords.map((record, recordIndex) => RecipeCockpitNewRecordInsert.readReferenceId(record, requestIndex * RECIPE_COCKPIT_NEW_RECORD_INSERT_REQUEST_RECORD_LIMIT + recordIndex));
                const requestResult: INewRecordInsertRequestResult = { requestNumber: requestIndex + 1, recordCount: requestRecords.length, status: 'answered', results: [] };
                results.requests.push(requestResult);

                let recordResults: ReturnType<typeof RecipeCockpitNewRecordInsert.readRequestResults>;
                try {
                    recordResults = RecipeCockpitNewRecordInsert.readRequestResults(referenceIds, await CollectionsApiService.insertCollectionsApiCallout(
                        RecipeCockpitNewRecordInsert.buildRequestRecords(objectApiName, fieldApiNames, requestRecords), connection, isAllOrNone, objectApiName));
                    if ( !recordResults ) {
                        requestResult.failureMessage = 'The org\'s answer to this request could not be read.';
                    }
                } catch (requestError) {
                    requestResult.failureMessage = String(( requestError as Error )?.message ?? requestError);
                }

                // THE ORG MAY HOLD THIS REQUEST'S RECORDS, AND THE RUN CANNOT NAME THEM: IT STOPS HERE
                if ( !recordResults ) {
                    requestResult.status = 'uncertain';
                    uncertainRequest = { requestResult: requestResult, parentRecordIds: requestRecords.map(record => String(record[lookupFieldApiName])) };
                    results.outcome = 'stopped';
                    insertPlan.saveResults(results);
                    return;
                }

                requestResult.results = recordResults;
                results.insertedRecordIds.push(...recordResults.flatMap(recordResult => recordResult.recordId === undefined ? [] : [recordResult.recordId]));
                results.failedRecordCount += recordResults.filter(recordResult => !recordResult.isSuccess).length;
                insertPlan.saveResults(results);

                if ( isAllOrNone && recordResults.some(recordResult => !recordResult.isSuccess) ) {
                    results.outcome = 'stopped';
                    return;
                }

            }

            results.outcome = 'completed';

        });

        if ( results.outcome !== 'completed' ) {
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: RecipeYamlScalar.escapeForNotification(insertPlan.rollbackProgressTitle),
                cancellable: false
            }, async () => {
                results.rollback = await this.rollBack(connection, insertPlan, results.insertedRecordIds, uncertainRequest, recorded.startedAt);
                const deletedRecordIds = new Set(results.rollback.deletedRecordIds);
                // A RECORD THAT COULD NOT BE DELETED IS STILL IN THE ORG, SO ITS Id STAYS; ONE FOUND FOR THE UNANSWERED REQUEST AND NOT DELETED JOINS THEM
                results.insertedRecordIds = [...new Set([...results.insertedRecordIds, ...results.rollback.failedRecords.map(failedRecord => failedRecord.recordId)])]
                    .filter(recordId => !deletedRecordIds.has(recordId));
            });
        }

        insertPlan.saveResults(results);

        return results;

    }

    /*
        Deletes every record this run inserted: the Ids the org answered its requests with, and, for
        the one request it never answered, the records the search finds -- only when it finds no
        more than that request sent, since anything more is not this run's alone. Each record is
        deleted on its own, so one that cannot be does not keep the others.
    */
    private static async rollBack(connection: Connection,
                                  insertPlan: IRecipeCockpitNewRecordInsertPlan,
                                  insertedRecordIds: readonly string[],
                                  uncertainRequest: { requestResult: INewRecordInsertRequestResult; parentRecordIds: string[] } | undefined,
                                  runStartedAt: Date): Promise<INewRecordInsertRollback> {

        const rollback: INewRecordInsertRollback = { deletedRecordIds: [], failedRecords: [] };
        const recordIdsToDelete = [...insertedRecordIds];

        if ( uncertainRequest ) {

            const sentRecordCount = uncertainRequest.requestResult.recordCount;
            const foundRecordIds = await this.findUncertainRequestRecordIds(connection, insertPlan, uncertainRequest.parentRecordIds, new Set(insertedRecordIds), runStartedAt);
            rollback.uncertainRequest = { requestNumber: uncertainRequest.requestResult.requestNumber, sentRecordCount: sentRecordCount };

            if ( !foundRecordIds ) {
                rollback.uncertainRequest.leftAloneReason = 'they could not be searched for in the org';
            } else if ( foundRecordIds.length > sentRecordCount ) {
                rollback.uncertainRequest.foundRecordCount = foundRecordIds.length;
                rollback.uncertainRequest.leftAloneReason = `the search found ${foundRecordIds.length} records where the request sent ${sentRecordCount}, so they are not this run's alone`;
            } else {
                rollback.uncertainRequest.foundRecordCount = foundRecordIds.length;
                recordIdsToDelete.push(...foundRecordIds);
            }

        }

        for ( const requestRecordIds of RecipeCockpitNewRecordInsert.splitIntoRequests(recordIdsToDelete) ) {

            let deleteResults: ReturnType<typeof RecipeCockpitNewRecordInsert.readDeleteResults>;
            try {
                deleteResults = RecipeCockpitNewRecordInsert.readDeleteResults(requestRecordIds, await CollectionsApiService.deleteCollectionsApiCallout(requestRecordIds, connection, insertPlan.objectApiName));
            } catch (deleteError) {
                deleteResults = RecipeCockpitNewRecordInsert.failDeleteRequest(requestRecordIds, String(( deleteError as Error )?.message ?? deleteError));
            }

            deleteResults.forEach(deleteResult => {
                if ( deleteResult.isDeleted ) {
                    rollback.deletedRecordIds.push(deleteResult.recordId);
                } else {
                    rollback.failedRecords.push({ recordId: deleteResult.recordId, errors: deleteResult.errors });
                }
            });

        }

        return rollback;

    }

    // undefined WHEN THE USER, A QUERY OR AN ANSWER CANNOT BE READ: THEN NOTHING OF THAT REQUEST IS DELETED
    private static async findUncertainRequestRecordIds(connection: Connection,
                                                       insertPlan: IRecipeCockpitNewRecordInsertPlan,
                                                       parentRecordIds: readonly string[],
                                                       knownRecordIds: ReadonlySet<string>,
                                                       runStartedAt: Date): Promise<string[] | undefined> {

        try {
            const querySource = SalesforceOrgService.toQuerySource(connection);
            const createdByUserId = await SalesforceOrgService.queryUserId(querySource, insertPlan.orgUsername);
            const queries = RecipeCockpitNewRecordInsert.buildUncertainRequestQueries(insertPlan.objectApiName, insertPlan.lookupFieldApiName, parentRecordIds, createdByUserId, runStartedAt);
            if ( !queries ) {
                return undefined;
            }
            const queryAnswers: unknown[] = [];
            for ( const query of queries ) {
                queryAnswers.push(await querySource.query(query));
            }
            return RecipeCockpitNewRecordInsert.readUncertainRequestRecordIds(queryAnswers, knownRecordIds);
        } catch {
            return undefined;
        }

    }

    /*
        How the insert ended, as ONE notification: information when every record was inserted, an
        ERROR when it stopped at a failure or left a record it could not delete, otherwise a
        warning. "View errors" when a record failed or the run did not finish, "View results"
        otherwise; a results file that could not be written offers no button. NOT AWAITED. Escaped whole.
    */
    static showInsertNotification(results: INewRecordInsertResults,
                                  orgLabel: string,
                                  resultsFilePath: string | undefined,
                                  workspaceRoot: string,
                                  runArtifactsLocation?: IRecipeCockpitRunArtifactsLocation,
                                  adaptedRun?: RecipeCockpitAdaptedRunWrite) {

        const { objectApiName, parentObjectApiName, rollback } = results;
        const describeRecords = (recordCount: number) => `${recordCount} ${recordCount === 1 ? 'record' : 'records'}`;
        const wasOrWere = (recordCount: number) => recordCount === 1 ? 'was' : 'were';
        const resultsFileName = resultsFilePath ? path.basename(resultsFilePath) : 'the results file, which could not be written';
        const insertedRecordCount = results.insertedRecordIds.length;
        const uncertainRequest = rollback?.uncertainRequest;
        const hasErrors = results.outcome !== 'completed' || results.failedRecordCount > 0;
        let severity: 'information' | 'warning' | 'error' = 'warning';
        let notificationText: string;

        if ( results.outcome === 'completed' && results.failedRecordCount === 0 ) {
            severity = 'information';
            notificationText = `${describeRecords(insertedRecordCount)} of ${objectApiName} ${wasOrWere(insertedRecordCount)} inserted into ${orgLabel} under the loaded ${parentObjectApiName} records. Their Ids are in ${resultsFileName}. Load records again to see them.`;
        } else if ( results.outcome === 'completed' ) {
            notificationText = `${describeRecords(insertedRecordCount)} of ${objectApiName} ${wasOrWere(insertedRecordCount)} inserted into ${orgLabel} and ${results.failedRecordCount} failed. The Ids and the errors are in ${resultsFileName}.`;
        } else if ( results.outcome === 'cancelled' ) {
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} was cancelled.`;
        } else if ( results.outcome === 'interrupted' ) {
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} stopped: the run on screen, the org selection or the generated records changed while it ran.`;
        } else if ( uncertainRequest ) {
            severity = 'error';
            const failureMessage = results.requests.find(requestResult => requestResult.status === 'uncertain')?.failureMessage;
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} stopped: the org gave no readable answer to request ${uncertainRequest.requestNumber}${failureMessage ? ` -- ${failureMessage}` : '.'}`;
        } else {
            severity = 'error';
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} stopped at a request that failed, and all-or-none was chosen: ${describeRecords(results.failedRecordCount)} failed.`;
        }

        if ( rollback ) {

            const deletedRecordCount = rollback.deletedRecordIds.length;
            const failedDeleteCount = rollback.failedRecords.length;

            if ( failedDeleteCount > 0 ) {
                severity = 'error';
                notificationText += ` ${describeRecords(deletedRecordCount)} it had inserted ${wasOrWere(deletedRecordCount)} deleted again, and ${describeRecords(failedDeleteCount)} could not be: ${failedDeleteCount === 1 ? 'its Id is' : 'their Ids are'} in ${resultsFileName}.`;
            } else if ( deletedRecordCount > 0 ) {
                notificationText += ` The ${describeRecords(deletedRecordCount)} it had inserted ${wasOrWere(deletedRecordCount)} deleted again, so the org holds none of them.`;
            } else {
                notificationText += ' Nothing had been inserted.';
            }

            if ( uncertainRequest?.leftAloneReason ) {
                severity = 'error';
                notificationText += ` The ${describeRecords(uncertainRequest.sentRecordCount)} of the unanswered request ${wasOrWere(uncertainRequest.sentRecordCount)} not deleted, because ${uncertainRequest.leftAloneReason}: check ${objectApiName} in the org.`;
            }

        }

        if ( !runArtifactsLocation || !RecipeCockpitRunArtifacts.isGitIgnored(runArtifactsLocation) ) {
            notificationText += ` ${RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE}`;
            severity = severity === 'information' ? 'warning' : severity;
        }

        // THE ADAPTED COPY IS SAID IN THE SAME NOTIFICATION, WITH ITS TWO BUTTONS, AS AN UPDATE'S IS (#448)
        const adaptedRunNote = RecipeCockpitAdapterRecords.describeAdaptedRun(adaptedRun, workspaceRoot);
        notificationText += adaptedRunNote.text;
        if ( adaptedRunNote.isWarning ) {
            severity = severity === 'information' ? 'warning' : severity;
        }

        VSCodeWorkspaceService.showNotificationWithWorkspaceFiles(
            severity,
            RecipeYamlScalar.escapeForNotification(notificationText),
            [
                {
                    label: hasErrors ? RECIPE_COCKPIT_INSERT_VIEW_ERRORS_LABEL : RECIPE_COCKPIT_INSERT_VIEW_RESULTS_LABEL,
                    filePath: resultsFilePath && fs.existsSync(resultsFilePath) ? resultsFilePath : undefined,
                    missingFileText: 'The insert results file no longer exists in this workspace.'
                },
                {
                    label: RECIPE_COCKPIT_ADAPTER_OPEN_ADAPTED_RECIPE_LABEL,
                    filePath: adaptedRunNote.adaptedRecipeFilePath,
                    missingFileText: 'The adapted recipe no longer exists in this workspace.'
                }
            ],
            workspaceRoot,
            adaptedRunNote.otherActions
        );

    }

}
