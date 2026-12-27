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
import { RecipeCockpitAdapterRunRecord } from './RecipeCockpitAdapterRunRecord';
import { RecipeCockpitAdapterEdits } from './RecipeCockpitAdapterEdits';
import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import { IDatasetSourceAdapterRunFile } from '../DatasetSourceService/DatasetSourceService';
import { RecipeCockpitAdapterPrerequisiteInsert } from './RecipeCockpitAdapterPrerequisiteInsert';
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
import {
    RECIPE_COCKPIT_QUERY_CONNECTION_FAILED_ADVICE,
    RecipeCockpitQuery
} from './RecipeCockpitQuery';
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
    finish -- a cancel, a request that fails with all-or-none, a request the org never answered, a
    results file that cannot be written, or a model or held record that changed under it -- deletes
    every record it inserted: the Ids the org answered this run's own requests with, never one the
    panel names. For a request the org never answered, the records under its parents that were not
    there before the run are searched for, and deleted only when no more are found than it sent.

    A run that completes leaves what an update leaves (#448): an adapted data set holding the
    loaded records and the new ones, and an adapted recipe beside the original, which is only read.
*/

export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_BUSY_REFUSAL = 'Nothing was inserted: another run is using the org selection. Try again when it ends.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESULTS_FAILED_REFUSAL = 'the results file the inserted Ids are written to could not be created in the tree\'s RunArtifacts folder, and nothing is inserted without it.';
export const RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNDO_LINES = [
    'The Id of each record inserted is written to RunArtifacts/InsertAttempts in the tree folder as it lands.',
    'If you cancel, or a request fails, every record this run inserted is deleted again.',
    'If the org never answers a request, its records are looked for under that request\'s parents, created by you and not there before the run, and deleted only when no more are found than were sent.'
];

// THE Ids A NOTIFICATION LISTS WHEN THE RESULTS FILE THAT SHOULD HOLD THEM COULD NOT BE WRITTEN
const UNRECORDED_ID_LIST_LIMIT = 10;

export type InsertNewRecordsAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'insertUpdaterNewRecords' }>;
// THE ONE REQUEST THE ORG DID NOT ANSWER WHOLE: HOW MANY OF ITS RECORDS HAVE NO KNOWN Id, AND THE PARENT OF EACH
interface IUncertainRequest {
    requestNumber: number;
    uncertainRecordCount: number;
    parentRecordIds: string[];
}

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
    // FALSE ONCE THE PANEL, THE MODEL OR THE HELD RECORDS ARE NO LONGER THE ONES CONFIRMED: NOTHING MORE IS SENT
    isStillCurrent: () => boolean;
    // CALLED AFTER EVERY REQUEST AND AFTER THE ROLLBACK, WITH THE RESULTS AS THEY STAND; false WHEN THE FILE COULD NOT BE WRITTEN
    saveResults: (results: INewRecordInsertResults) => boolean;
    // THE USER THE RUN IS AUTHORIZED AS AND THE RECORDS OF THE OBJECT IT HAD CREATED UNDER THE RUN'S PARENTS BEFORE THE FIRST REQUEST; undefined WHEN THEY COULD NOT BE READ
    recordsBeforeRun?: { createdByUserId: string; recordIds: ReadonlySet<string> };
}

// WHAT ONE OBJECT'S INSERT IS MADE OF, HANDED TO THE RUN THAT INSERTS SEVERAL IN A ROW (#751), SO THAT FILE LOADS NOTHING OF THIS ONE
export interface IRecipeCockpitNewRecordInsertSteps {
    resultsFileRefusal: string;
    readRecordsBeforeRun: typeof RecipeCockpitAdapterNewRecordsInsert.readRecordsBeforeRun;
    sendInsertRequests: typeof RecipeCockpitAdapterNewRecordsInsert.sendInsertRequests;
    rollBack: typeof RecipeCockpitAdapterNewRecordsInsert.rollBack;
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

    // ONE OBJECT'S INSERT AS A RUN OF SEVERAL IS HANDED IT: THE CHAIN INSERT (#751) AND THE TEST RUN (#860)
    static listInsertSteps(): IRecipeCockpitNewRecordInsertSteps {
        return {
            resultsFileRefusal: RECIPE_COCKPIT_UPDATER_NEW_RECORDS_RESULTS_FAILED_REFUSAL,
            readRecordsBeforeRun: this.readRecordsBeforeRun.bind(this),
            sendInsertRequests: this.sendInsertRequests.bind(this),
            rollBack: this.rollBack.bind(this)
        };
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

        // RECORDS GENERATED WITH THE PARENTS THEY NEED FIRST (#751) ARE INSERTED WITH THEM, PARENTS FIRST: A RUN OF ITS OWN
        if ( objectNewRecords.prerequisiteRun ) {
            await RecipeCockpitAdapterPrerequisiteInsert.performInsert(hub, cockpitPanel, panelState, insertAction, this.listInsertSteps());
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

        const loadedParentRecordIds = RecipeCockpitAdapterNewRecords.resolveTarget(objectApiName, treeKey, lookupFieldApiName)?.parentRecordIds ?? [];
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
        const objectDescribe = describeOutcome?.describe;
        const insertReason = RecipeCockpitNewRecordInsert.findInsertReason({
            objectApiName: objectApiName,
            sentFieldApiNames: columnFieldApiNames,
            describe: objectDescribe,
            describeFailureMessage: describeOutcome?.failureMessage
        });
        if ( insertReason ) {
            refuse(`${orgLabel} will not take them. ${insertReason}`);
            return;
        }
        const recipeOnlyFieldLock = RecipeCockpitAdapterEdits.findRecipeOnlyFieldLockAtWrite(clickedRecipeDataMessage.recipe, tree, objectApiName, columnFieldApiNames, objectDescribe, 'insert');
        if ( recipeOnlyFieldLock ) {
            refuse(`${objectApiName}.${recipeOnlyFieldLock.fieldApiName} is a field the Treecipe Adapter does not set: ${recipeOnlyFieldLock.lockReason}. Load the records again, then generate them again.`);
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

        /*
            Between requests the org selection is not compared: the run holds it, so nothing can
            change it, and a panel that reloads (hidden and shown again) clears it on the host
            without any change of org. The run writes on its own connection, checked below.
        */
        const isStillCurrent = () => hub.recipeCockpitPanel === cockpitPanel
                                    && hub.recipeCockpitPanelState === panelState
                                    && panelState.recipeDataMessage === clickedRecipeDataMessage
                                    && RecipeCockpitAdapterState.heldUpdaterRecords === heldRecords
                                    && RecipeCockpitAdapterState.heldUpdaterNewRecords === heldNewRecords
                                    && heldNewRecords.byObjectApiName.get(objectApiName) === objectNewRecords;

        if ( !isStillCurrent() || panelState.dataOrgSelection !== dataOrgSelection ) {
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

        const recordsBeforeRun = await this.readRecordsBeforeRun(connection, orgUsername, objectApiName, lookupFieldApiName, records.map(record => String(record[lookupFieldApiName])));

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
            saveResults: savedResults => {
                isResultsFileCurrent = RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, panelState.workspaceRoot, savedResults);
                return isResultsFileCurrent;
            },
            ...( recordsBeforeRun ? { recordsBeforeRun: recordsBeforeRun } : {} )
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
                lookupFieldApiName: lookupFieldApiName,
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

        const adaptedRun = await this.writeAdaptedRunAfterInsert(panelState, treeKey, tree.folderName, heldRecords, objectNewRecords, results, orgDetail, startedAt,
                                                                 RecipeCockpitAdapterRunRecord.toRunFiles('InsertAttempts', [isResultsFileCurrent ? resultsFilePath : undefined]));
        const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome([results]);
        if ( runOutcome ) {
            RecipeCockpitAdapterRunRecord.writeSummary(adaptedRun, runOutcome, 'adapterInsert', orgDetail, startedAt, new Date());
        }

        this.showInsertNotification(results, orgLabel, isResultsFileCurrent ? resultsFilePath : undefined, panelState.workspaceRoot, runArtifactsLocation, adaptedRun);

        RecipeCockpitAdapterRecords.postAdaptedDataset(hub, cockpitPanel, panelState, clickedRecipeDataMessage, adaptedRun);

    }

    /*
        After an insert completes with a record in the org (#725): the adapted data set -- every
        record the load read, and the object's new records with the Ids the org gave them -- and
        the adapted recipe. A tree object's fields are marked "# ADAPTED" where the recipe has
        them; an object only the org holds gets a block of its own, its lookup the parent's
        nickname, or the recipe's TODO for snowfakery, whose lookups the insert fills. A run that
        reached the org and left none of its records there is still listed (#810): its data set is
        an entry with no records and no recipe. A run that sent no request writes nothing.
    */
    static async writeAdaptedRunAfterInsert(panelState: IRecipeCockpitPanelState,
                                            treeKey: string,
                                            treeFolderName: string,
                                            heldRecords: NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>,
                                            objectNewRecords: HeldObjectNewRecords,
                                            results: INewRecordInsertResults,
                                            orgDetail: IAuthenticatedOrgDetail,
                                            adaptedAt: Date,
                                            runFiles: IDatasetSourceAdapterRunFile[] = []): Promise<RecipeCockpitAdaptedRunWrite | undefined> {

        // A RUN THAT SENT NO REQUEST NEVER REACHED THE ORG, AND LEAVES NOTHING
        const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome([results]);
        if ( !runOutcome ) {
            return undefined;
        }

        // AN INSERT THAT LEFT NOTHING IN THE ORG IS STILL LISTED (#810), AS AN ENTRY WITH NO RECORDS AND NO RECIPE
        const isNothingLanded = RecipeCockpitAdapterRunRecord.isNothingLanded(runOutcome);
        const adaptedRunRecipe = RecipeCockpitAdapterRecords.resolveAdaptedRunRecipe(panelState, treeKey);
        if ( 'refusal' in adaptedRunRecipe ) {
            return isNothingLanded ? undefined : { isWritten: false, refusal: adaptedRunRecipe.refusal };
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
                    // THE RECORDS THE ORG SAVED, SO THE RECIPE MAKES AS MANY AS THE ADAPTED DATA SET HOLDS
                    recordCount: insertedRecords.length,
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
                insertedRecordIdsByObject: { [objectApiName]: [...results.insertedRecordIds] },
                ...RecipeCockpitAdapterRecords.buildRunRecordFields(heldRecords, runFiles)
            },
            orgLabel: orgDetail.alias || orgDetail.username,
            ...( isNothingLanded ? { isNothingLanded: true as const } : {} )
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
        let uncertainRequest: IUncertainRequest | undefined;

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
                    requestResult.failureMessage = RecipeCockpitNewRecordInsert.capErrorText(String(( requestError as Error )?.message ?? requestError));
                }

                requestResult.results = recordResults ?? [];
                results.insertedRecordIds.push(...requestResult.results.flatMap(recordResult => recordResult.recordId === undefined ? [] : [recordResult.recordId]));
                results.failedRecordCount += requestResult.results.filter(recordResult => !recordResult.isSuccess && !recordResult.isUncertain).length;

                // THE ORG MAY HOLD RECORDS OF THIS REQUEST THAT THE RUN CANNOT NAME: IT STOPS HERE, KEEPING EVERY Id IT COULD READ
                const uncertainRecordIndexes = recordResults
                    ? recordResults.flatMap((recordResult, recordIndex) => recordResult.isUncertain ? [recordIndex] : [])
                    : requestRecords.map((_record, recordIndex) => recordIndex);
                if ( uncertainRecordIndexes.length > 0 ) {
                    requestResult.status = 'uncertain';
                    uncertainRequest = {
                        requestNumber: requestResult.requestNumber,
                        uncertainRecordCount: uncertainRecordIndexes.length,
                        parentRecordIds: uncertainRecordIndexes.map(recordIndex => String(requestRecords[recordIndex][lookupFieldApiName]))
                    };
                    results.outcome = 'stopped';
                    insertPlan.saveResults(results);
                    return;
                }

                // A RECORD THE ORG SAVED THAT NO FILE HOLDS CANNOT BE FOUND AGAIN, SO NOTHING MORE IS SENT
                if ( !insertPlan.saveResults(results) ) {
                    results.outcome = 'unrecorded';
                    return;
                }

                if ( isAllOrNone && requestResult.results.some(recordResult => !recordResult.isSuccess) ) {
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
                results.rollback = await this.rollBack(connection, insertPlan, results.insertedRecordIds, uncertainRequest);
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
        The records of the object under the run's parents that the user the run is authorized as had
        already created, read before the first request: what a search for an unanswered request's
        records leaves out. undefined when the user or any page cannot be read, or the list is cut
        at the query cap -- then no record of an unanswered request is deleted.
    */
    static async readRecordsBeforeRun(connection: Connection,
                                              orgUsername: string,
                                              objectApiName: string,
                                              lookupFieldApiName: string,
                                              parentRecordIds: readonly string[],
                                              knownCreatedByUserId?: string): Promise<{ createdByUserId: string; recordIds: ReadonlySet<string> } | undefined> {

        try {
            // A RUN OF SEVERAL OBJECTS (#751) READS THE USER ONCE AND HANDS IT IN
            const createdByUserId = knownCreatedByUserId ?? await SalesforceOrgService.queryUserId(SalesforceOrgService.toQuerySource(connection), orgUsername);
            const recordIds = await this.readOwnRecordIds(connection, objectApiName, lookupFieldApiName, parentRecordIds, createdByUserId);
            return recordIds ? { createdByUserId: createdByUserId, recordIds: new Set(recordIds) } : undefined;
        } catch {
            return undefined;
        }

    }

    // THE Ids OF THE OBJECT'S RECORDS UNDER THE PARENTS GIVEN THAT THE USER CREATED, EVERY PAGE READ, OR undefined
    private static async readOwnRecordIds(connection: Connection,
                                          objectApiName: string,
                                          lookupFieldApiName: string,
                                          parentRecordIds: readonly string[],
                                          createdByUserId: string): Promise<string[] | undefined> {

        const queries = RecipeCockpitNewRecordInsert.buildParentRecordQueries(objectApiName, lookupFieldApiName, parentRecordIds, createdByUserId);
        if ( !queries ) {
            return undefined;
        }

        const foundRecordIds: string[] = [];
        for ( const query of queries ) {
            const queryResult = await RecipeCockpitQuery.fetchQueryRecords({
                query: async (soql: string) => await connection.query(soql),
                queryMore: async (nextRecordsUrl: string) => await connection.queryMore(nextRecordsUrl)
            }, query);
            const pageRecordIds = queryResult.isTruncated || queryResult.isCancelled ? undefined : RecipeCockpitNewRecordInsert.readRecordIds(queryResult.records);
            if ( !pageRecordIds ) {
                return undefined;
            }
            foundRecordIds.push(...pageRecordIds);
        }

        return foundRecordIds;

    }

    /*
        Deletes every record this run inserted: the Ids the org answered its requests with, and, for
        the one request it never answered whole, the records under that request's parents that the
        run's user created and that were not there before the run -- only when the search finds no
        more than the request left unnamed, since anything more is not this run's alone. Each
        record is deleted on its own, so one that cannot be does not keep the others.
    */
    static async rollBack(connection: Connection,
                                  insertPlan: Pick<IRecipeCockpitNewRecordInsertPlan, 'objectApiName' | 'lookupFieldApiName' | 'recordsBeforeRun'>,
                                  insertedRecordIds: readonly string[],
                                  uncertainRequest: IUncertainRequest | undefined): Promise<INewRecordInsertRollback> {

        const rollback: INewRecordInsertRollback = { deletedRecordIds: [], failedRecords: [] };
        const recordIdsToDelete = [...insertedRecordIds];

        if ( uncertainRequest ) {

            const { requestNumber, uncertainRecordCount, parentRecordIds } = uncertainRequest;
            const recordsBeforeRun = insertPlan.recordsBeforeRun;
            rollback.uncertainRequest = { requestNumber: requestNumber, uncertainRecordCount: uncertainRecordCount };

            let foundRecordIds: string[] | undefined;
            try {
                foundRecordIds = recordsBeforeRun
                    ? await this.readOwnRecordIds(connection, insertPlan.objectApiName, insertPlan.lookupFieldApiName, parentRecordIds, recordsBeforeRun.createdByUserId)
                    : undefined;
            } catch {
                foundRecordIds = undefined;
            }
            const newRecordIds = foundRecordIds && recordsBeforeRun ? RecipeCockpitNewRecordInsert.selectNewRecordIds(foundRecordIds, recordsBeforeRun.recordIds, new Set(insertedRecordIds)) : undefined;

            if ( !recordsBeforeRun ) {
                rollback.uncertainRequest.leftAloneReason = 'the records already under its parents could not be read before the run, so new ones cannot be told apart from them';
            } else if ( !newRecordIds ) {
                rollback.uncertainRequest.leftAloneReason = 'they could not be searched for in the org';
            } else if ( newRecordIds.length > uncertainRecordCount ) {
                rollback.uncertainRequest.foundRecordCount = newRecordIds.length;
                rollback.uncertainRequest.leftAloneReason = `the search found ${newRecordIds.length} new records where the request left ${uncertainRecordCount} unnamed, so they are not this run's alone`;
            } else {
                rollback.uncertainRequest.foundRecordCount = newRecordIds.length;
                recordIdsToDelete.push(...newRecordIds);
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
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} stopped: the run on screen or the generated records changed while it ran.`;
        } else if ( results.outcome === 'unrecorded' ) {
            severity = 'error';
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} stopped: its results file could not be written, and nothing is inserted that it cannot record.`;
        } else if ( uncertainRequest ) {
            severity = 'error';
            // THE ORG'S OR THE CONNECTION'S OWN TEXT STAYS IN THE FILE: IT IS UNTRUSTED, AND CAN BE LONG
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} stopped: the org gave no readable answer for ${describeRecords(uncertainRequest.uncertainRecordCount)} of request ${uncertainRequest.requestNumber}. The error is in ${resultsFileName}.`;
        } else {
            severity = 'error';
            const ownFailureCount = results.requests.flatMap(requestResult => requestResult.results).filter(recordResult => RecipeCockpitNewRecordInsert.isOwnFailure(recordResult)).length;
            notificationText = `The insert of new ${objectApiName} records into ${orgLabel} stopped at a request the org refused, and all-or-none was chosen: ${describeRecords(ownFailureCount)} had errors of ${ownFailureCount === 1 ? 'its' : 'their'} own, and the rest of that request ${results.failedRecordCount - ownFailureCount === 1 ? 'was' : 'were'} rolled back with ${ownFailureCount === 1 ? 'it' : 'them'}.`;
        }

        if ( rollback ) {

            const deletedRecordCount = rollback.deletedRecordIds.length;
            const failedDeleteCount = rollback.failedRecords.length;

            if ( failedDeleteCount > 0 ) {
                severity = 'error';
                notificationText += ` ${describeRecords(deletedRecordCount)} it had inserted ${wasOrWere(deletedRecordCount)} deleted again, and ${describeRecords(failedDeleteCount)} could not be: ${failedDeleteCount === 1 ? 'its Id is' : 'their Ids are'} in ${resultsFileName}.`;
            } else if ( deletedRecordCount > 0 ) {
                notificationText += ` The ${describeRecords(deletedRecordCount)} it had inserted ${wasOrWere(deletedRecordCount)} deleted again, so the org holds none of them.`;
            } else if ( !uncertainRequest ) {
                notificationText += ' Nothing had been inserted.';
            }

            if ( uncertainRequest?.leftAloneReason ) {
                severity = 'error';
                notificationText += ` The ${describeRecords(uncertainRequest.uncertainRecordCount)} of the unanswered request ${wasOrWere(uncertainRequest.uncertainRecordCount)} not deleted, because ${uncertainRequest.leftAloneReason}: check ${objectApiName} in the org.`;
            } else if ( uncertainRequest && ( uncertainRequest.foundRecordCount ?? 0 ) < uncertainRequest.uncertainRecordCount ) {
                // FEWER FOUND THAN UNNAMED: THE REST WERE NOT SAVED, OR WERE SAVED IN A WAY THE SEARCH DOES NOT SEE, SO THE RUN CANNOT CONFIRM
                severity = 'error';
                notificationText += ` The search under the unanswered request's parents found ${uncertainRequest.foundRecordCount ?? 0} new ${uncertainRequest.foundRecordCount === 1 ? 'record' : 'records'} of the ${uncertainRequest.uncertainRecordCount} it left unnamed, so the rest could not be confirmed: check ${objectApiName} in the org.`;
            }

        }

        // NO FILE HOLDS THE Ids THE ORG STILL HAS, SO THE NOTIFICATION NAMES THEM
        if ( !resultsFilePath && insertedRecordCount > 0 ) {
            const listedRecordIds = results.insertedRecordIds.slice(0, UNRECORDED_ID_LIST_LIMIT).join(', ');
            notificationText += ` The org still holds ${describeRecords(insertedRecordCount)} this run inserted: ${listedRecordIds}${insertedRecordCount > UNRECORDED_ID_LIST_LIMIT ? ` and ${insertedRecordCount - UNRECORDED_ID_LIST_LIMIT} more` : ''}.`;
            severity = 'error';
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
