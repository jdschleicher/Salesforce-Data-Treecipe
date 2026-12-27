import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { Connection } from '@salesforce/core';

import { ConfigurationService } from '../ConfigurationService/ConfigurationService';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import {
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
// TYPES ONLY: THE ONE-OBJECT INSERT LOADS THIS FILE AND HANDS IN ITS OWN STEPS, SO NEITHER FILE NEEDS THE OTHER TO LOAD
import type {
    IRecipeCockpitNewRecordInsertPlan,
    IRecipeCockpitNewRecordInsertSteps,
    InsertNewRecordsAction
} from './RecipeCockpitAdapterNewRecordsInsert';
import {
    IRecipeCockpitHeldPrerequisiteStep,
    RecipeCockpitAdapterState
} from './RecipeCockpitAdapterState';
import { RecipeCockpitAdapterEdits } from './RecipeCockpitAdapterEdits';
import { RecipeCockpitAdapterRunRecord } from './RecipeCockpitAdapterRunRecord';
import { RecipeCockpitAdapterNewRecords } from './RecipeCockpitAdapterNewRecords';
import {
    RECIPE_COCKPIT_INSERT_VIEW_ERRORS_LABEL,
    RECIPE_COCKPIT_INSERT_VIEW_RESULTS_LABEL
} from './RecipeCockpitDataOrgConstants';
import {
    INewRecordInsertResults,
    RecipeCockpitNewRecordInsert
} from './RecipeCockpitNewRecordInsert';
import {
    RECIPE_COCKPIT_QUERY_CONNECTION_FAILED_ADVICE,
    RecipeCockpitQuery
} from './RecipeCockpitQuery';
// TYPES ONLY: THE TAB'S HOST IMPORTS THIS FILE, AND A HOST NEVER LOADS THE HUB'S CODE
import type {
    IRecipeCockpitHubForAdapterTab,
    IRecipeCockpitUpdaterNewRecordsMessage
} from './RecipeCockpitAdapterHost';
import type { IRecipeCockpitPanelState } from './RecipeCockpitViewModel';

/*
    "Insert records" for new records generated with the parents they need first (#751, slice 3):
    every object of the chain inserted in one run, parents before children. A lookup to a new
    record holds its referenceId until the org answers that record's insert with an Id, which is
    what the child is then sent with.

    One object is sent by #725's own sendInsertRequests, with its results file, its cancel and its
    search for an unanswered request. What is different is the run around it: every request is
    all-or-none, and an object that does not complete deletes the records of every object before
    it too, children first, so the org holds the whole chain or none of it.
*/

export const RECIPE_COCKPIT_PREREQUISITE_INSERT_UNDO_LINES = [
    'Parents are inserted first, one object at a time, and every request is all-or-none.',
    'The Id of each record inserted is written to RunArtifacts/InsertAttempts in the tree folder as it lands, one file per object.',
    'If you cancel, or the org refuses a record of any object, every record this run inserted is deleted again, children first.',
    'If the org never answers a request, its records are looked for under that request\'s parents, created by you and not there before the run, and deleted only when no more are found than were sent.'
];

// THE Ids A NOTIFICATION LISTS FOR AN OBJECT WHOSE RESULTS FILE COULD NOT BE WRITTEN
const UNRECORDED_ID_LIST_LIMIT = 10;

type HeldRecords = NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>;

// ONE OBJECT OF THE RUN AS IT IS SENT AND AS IT ENDED
export interface IRecipeCockpitChainInsertStepRun {
    step: IRecipeCockpitHeldPrerequisiteStep;
    resultsFilePath: string;
    // THE FILE AS CREATED, OUTCOME running: WRITTEN AGAIN AS notSent WHEN THE RUN STOPS BEFORE THIS OBJECT
    createdResults: INewRecordInsertResults;
    // FALSE ONCE A WRITE OF THE FILE FAILED: IT NO LONGER HOLDS WHAT THE ORG DOES
    isResultsFileCurrent: boolean;
    insertPlan?: IRecipeCockpitNewRecordInsertPlan;
    results?: INewRecordInsertResults;
    // THE RECORDS AS SENT: EACH LOOKUP TO A NEW PARENT HOLDING THE Id THE ORG GAVE THAT PARENT
    sentRecords?: Record<string, unknown>[];
}

type DataOrgSelection = NonNullable<IRecipeCockpitPanelState['dataOrgSelection']>;
type RecipeDataMessage = NonNullable<IRecipeCockpitPanelState['recipeDataMessage']>;

// A CHAIN OF NEW RECORDS TO SEND, AND WHAT ITS CALLER SAYS AND CHECKS AROUND IT
export interface IRecipeCockpitChainInsertRun {
    objectApiName: string;
    renderSequence: number;
    // PARENTS FIRST, THE OBJECT ASKED ABOUT LAST
    steps: IRecipeCockpitHeldPrerequisiteStep[];
    tree: RecipeDataMessage['recipe']['trees'][number] & { folderName: string };
    clickedRecipeDataMessage: RecipeDataMessage;
    heldRecords: HeldRecords;
    refuse: (reason: string) => void;
    // ASKED ONCE EVERY OBJECT HAS PASSED ITS DESCRIBE; false SENDS NOTHING
    confirm: (dataOrgSelection: DataOrgSelection) => Promise<boolean>;
    // WHAT THE CALLER HOLDS BESIDE THE PANEL, THE MODEL AND THE LOAD, STILL AS CONFIRMED
    isStillCurrent: () => boolean;
    changedAfterConfirmAdvice: string;
}

export interface IRecipeCockpitChainInsertOutcome {
    stepRuns: IRecipeCockpitChainInsertStepRun[];
    // THE OBJECT THE RUN STOPPED AT, AFTER WHICH EVERYTHING BEFORE IT WAS DELETED AGAIN; undefined WHEN EVERY OBJECT COMPLETED
    stoppedStepRun: IRecipeCockpitChainInsertStepRun | undefined;
    startedAt: Date;
    orgDetail: DataOrgSelection['orgDetail'];
    orgLabel: string;
    runArtifactsLocation: ReturnType<IRecipeCockpitHubForAdapterTab['resolveTreeRunArtifactsLocation']>;
}

export class RecipeCockpitAdapterPrerequisiteInsert {

    // NO PARENTHESES: A NOTIFICATION ESCAPES THEM
    static buildOrgLabel(orgDetail: DataOrgSelection['orgDetail']): string {
        return orgDetail.alias ? `${orgDetail.alias} · ${orgDetail.username}` : orgDetail.username;
    }


    // THE CHAIN'S OBJECTS IN THE ORDER THEY ARE INSERTED: EACH PREREQUISITE, THEN THE OBJECT THEY WERE GENERATED FOR
    static listSteps(objectApiName: string, objectNewRecords: { countPerParent: number; columnFieldApiNames: string[]; records: Record<string, unknown>[];
                                                                 adaptedRecipeFields: IRecipeCockpitHeldPrerequisiteStep['adaptedRecipeFields'];
                                                                 prerequisiteRun?: { steps: IRecipeCockpitHeldPrerequisiteStep[]; objectLookups: IRecipeCockpitHeldPrerequisiteStep['lookups'] } }): IRecipeCockpitHeldPrerequisiteStep[] {

        const prerequisiteRun = objectNewRecords.prerequisiteRun;
        return prerequisiteRun
            ? [...prerequisiteRun.steps, {
                objectApiName: objectApiName,
                countPerParent: objectNewRecords.countPerParent,
                lookups: prerequisiteRun.objectLookups,
                columnFieldApiNames: objectNewRecords.columnFieldApiNames,
                records: objectNewRecords.records,
                adaptedRecipeFields: objectNewRecords.adaptedRecipeFields
            }]
            : [];

    }

    /*
        Why a step's records cannot be sent, or undefined: every lookup to a chosen parent (#822)
        must hold the Id of one of the records chosen for it, every lookup to a loaded parent the
        Id of a record the load holds NOW, and every lookup to a new parent the
        referenceId of a record of a step BEFORE it. Anything else would name another org's record,
        or one that will never exist.
    */
    static findLookupReason(steps: readonly IRecipeCockpitHeldPrerequisiteStep[], heldRecords: HeldRecords): string | undefined {

        const referenceIdsByObjectApiName = new Map<string, Set<string>>();

        for ( const step of steps ) {

            for ( const lookup of step.lookups ) {
                const parentIds = lookup.chosenParents ? new Set(lookup.chosenParents.map(chosenParent => chosenParent.recordId))
                    : lookup.isNewParent ? referenceIdsByObjectApiName.get(lookup.parentObjectApiName)
                    : new Set(( heldRecords.recordsByObjectApiName.get(lookup.parentObjectApiName) ?? [] ).map(loadedRecord => RecipeCockpitQuery.readLinkedRecordId(loadedRecord, 'Id')));
                if ( !parentIds || step.records.some(record => typeof record[lookup.fieldApiName] !== 'string' || !parentIds.has(record[lookup.fieldApiName] as string)) ) {
                    return `a ${step.objectApiName} record's ${lookup.fieldApiName} is not ${lookup.chosenParents ? `one of the ${lookup.parentObjectApiName} records chosen for it` : lookup.isNewParent ? `a new ${lookup.parentObjectApiName} record of this run` : `the Id of a loaded ${lookup.parentObjectApiName} record`}. Generate the records again.`;
                }
            }

            referenceIdsByObjectApiName.set(step.objectApiName, new Set(step.records.map((record, recordIndex) => RecipeCockpitNewRecordInsert.readReferenceId(record, recordIndex))));

        }

        return undefined;

    }

    /*
        Why a chosen parent can no longer be named (#822), or undefined: every record chosen for a
        lookup must still be a record of that lookup's object in the org written to, asked on the
        connection that inserts, after the confirmation. A record deleted since it was chosen, or
        an Id of another object, would fail the insert half-way or point at the wrong record.
    */
    static async findChosenParentReason(steps: readonly IRecipeCockpitHeldPrerequisiteStep[], connection: Pick<Connection, 'query'>, orgLabel: string): Promise<string | undefined> {

        for ( const lookup of steps.flatMap(step => step.lookups.map(stepLookup => ({ ...stepLookup, objectApiName: step.objectApiName })))) {
            const chosenParents = lookup.chosenParents ?? [];
            if ( chosenParents.length === 0 ) {
                continue;
            }
            let existingRecordIds: string[];
            try {
                existingRecordIds = await SalesforceOrgService.queryExistingRecordIds(SalesforceOrgService.toQuerySource(connection), lookup.parentObjectApiName, chosenParents.map(chosenParent => chosenParent.recordId));
            } catch {
                return `${orgLabel} could not be asked whether the ${lookup.parentObjectApiName} records chosen for ${lookup.objectApiName}.${lookup.fieldApiName} still exist. Try again.`;
            }
            const missingParent = chosenParents.find(chosenParent => !existingRecordIds.some(existingRecordId => SalesforceOrgService.isSameRecordId(existingRecordId, chosenParent.recordId)));
            if ( missingParent ) {
                return `the ${lookup.parentObjectApiName} record ${missingParent.name} chosen for ${lookup.objectApiName}.${lookup.fieldApiName} is no longer a ${lookup.parentObjectApiName} record in ${orgLabel}. Choose its records again, then generate the records again.`;
            }
        }

        return undefined;

    }

    // A STEP'S RECORDS WITH EACH LOOKUP TO A NEW PARENT SWAPPED FOR THE Id THE ORG GAVE IT; undefined WHEN A PARENT HAS NO Id, WHICH A COMPLETED ALL-OR-NONE STEP NEVER LEAVES
    static swapNewParentIds(step: IRecipeCockpitHeldPrerequisiteStep, recordIdsByReferenceIdByObjectApiName: ReadonlyMap<string, ReadonlyMap<string, string>>): Record<string, unknown>[] | undefined {

        const newParentLookups = step.lookups.filter(stepLookup => stepLookup.isNewParent);
        // A STEP UNDER LOADED PARENTS ONLY IS SENT AS IT IS HELD: A COPY OF EVERY RECORD WOULD DOUBLE WHAT A LARGE RUN HOLDS
        if ( newParentLookups.length === 0 ) {
            return step.records;
        }

        const sentRecords: Record<string, unknown>[] = [];

        for ( const record of step.records ) {
            const sentRecord = { ...record };
            for ( const lookup of newParentLookups ) {
                const parentRecordId = recordIdsByReferenceIdByObjectApiName.get(lookup.parentObjectApiName)?.get(String(record[lookup.fieldApiName]));
                if ( parentRecordId === undefined ) {
                    return undefined;
                }
                sentRecord[lookup.fieldApiName] = parentRecordId;
            }
            sentRecords.push(sentRecord);
        }

        return sentRecords;

    }

    /*
        The run both Insert records and a Test run (#860) are: every guard before a request, the
        caller's one confirmation, the org asked again that it is a sandbox, each object's results
        file, the requests parents first, and the rollback of every object before one that did not
        complete. Undefined when nothing was sent. What the run leaves behind is its caller's.
    */
    static async sendChain(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                           panelState: IRecipeCockpitPanelState,
                           chainRun: IRecipeCockpitChainInsertRun,
                           insertSteps: IRecipeCockpitNewRecordInsertSteps): Promise<IRecipeCockpitChainInsertOutcome | undefined> {

        const { objectApiName, renderSequence, steps, tree, clickedRecipeDataMessage, heldRecords, refuse } = chainRun;
        const describeRecords = (recordCount: number, describedObjectApiName: string) => `${recordCount} ${describedObjectApiName} ${recordCount === 1 ? 'record' : 'records'}`;

        const dataOrgSelection = panelState.dataOrgSelection;
        if ( dataOrgSelection?.orgTypeDetail?.isSandbox !== true ) {
            refuse('the org selected in Target Org Manager has not answered that it is a sandbox or scratch org.');
            return undefined;
        }

        const orgDetail = dataOrgSelection.orgDetail;
        const orgUsername = orgDetail.username;
        const orgLabel = this.buildOrgLabel(orgDetail);

        // THE ORG WRITTEN TO IS THE ORG READ FROM: ANOTHER ORG'S PARENT Ids WOULD NAME NOTHING THERE, OR SOMETHING ELSE
        if ( orgUsername !== heldRecords.orgUsername ) {
            refuse(`they were generated under records loaded from ${heldRecords.orgUsername}, not ${orgLabel}. Load the records again from the org selected now, then generate them again.`);
            return undefined;
        }

        const lookupReason = this.findLookupReason(steps, heldRecords);
        if ( lookupReason ) {
            refuse(lookupReason);
            return undefined;
        }

        let connection: Connection;
        try {
            connection = await SalesforceOrgService.getConnection(orgUsername);
        } catch {
            // ITS ERROR CAN CARRY AN AUTH URL OR TOKEN TEXT, SO IT IS NOT QUOTED
            refuse(`${orgLabel} could not be connected to. ${RECIPE_COCKPIT_QUERY_CONNECTION_FAILED_ADVICE}`);
            return undefined;
        }

        // READ FRESH, EVERY OBJECT BEFORE ANY IS SENT: ONE THE ORG WILL NOT TAKE WOULD OTHERWISE BE FOUND AFTER ITS PARENTS WERE INSERTED
        const stepObjectApiNames = steps.map(step => step.objectApiName);
        stepObjectApiNames.forEach(stepObjectApiName => SalesforceOrgService.clearDescribeCache(orgUsername, stepObjectApiName));
        const describeResult = await SalesforceOrgService.describeObjects(orgUsername, stepObjectApiNames, async () => connection);
        for ( const step of steps ) {
            const describeOutcome = describeResult.outcomes.find(candidateOutcome => candidateOutcome.objectApiName === step.objectApiName);
            const objectDescribe = describeOutcome?.describe;
            const insertReason = RecipeCockpitNewRecordInsert.findInsertReason({
                objectApiName: step.objectApiName,
                sentFieldApiNames: step.columnFieldApiNames,
                describe: objectDescribe,
                describeFailureMessage: describeOutcome?.failureMessage,
                ...( step.objectApiName === objectApiName ? {} : { isPrerequisite: true as const } )
            });
            if ( insertReason ) {
                refuse(`${orgLabel} will not take the ${step.objectApiName} records. ${insertReason}`);
                return undefined;
            }
            const recipeOnlyFieldLock = RecipeCockpitAdapterEdits.findRecipeOnlyFieldLockAtWrite(clickedRecipeDataMessage.recipe, tree, step.objectApiName, step.columnFieldApiNames, objectDescribe, 'insert');
            if ( recipeOnlyFieldLock ) {
                refuse(`${step.objectApiName}.${recipeOnlyFieldLock.fieldApiName} is a field the Treecipe Adapter does not set: ${recipeOnlyFieldLock.lockReason}. Load the records again, then generate them again.`);
                return undefined;
            }
        }

        if ( !( await chainRun.confirm(dataOrgSelection) ) ) {
            return undefined;
        }

        // AS #725: THE RUN HOLDS THE ORG SELECTION, SO IT IS COMPARED ONCE, HERE, AND NOT BETWEEN REQUESTS
        const isStillCurrent = () => hub.recipeCockpitPanel === cockpitPanel
                                    && hub.recipeCockpitPanelState === panelState
                                    && panelState.recipeDataMessage === clickedRecipeDataMessage
                                    && RecipeCockpitAdapterState.heldUpdaterRecords === heldRecords
                                    && chainRun.isStillCurrent();

        if ( !isStillCurrent() || panelState.dataOrgSelection !== dataOrgSelection || clickedRecipeDataMessage.renderSequence !== renderSequence ) {
            refuse(`the run, the org selection or the generated records changed after ${orgLabel} was confirmed. ${chainRun.changedAfterConfirmAdvice}`);
            return undefined;
        }

        // ASKED AGAIN, NOT READ FROM THE SELECTION: THIS IS THE ANSWER THE INSERT RELIES ON, ON THE CONNECTION IT INSERTS WITH
        const orgTypeDetail = await SalesforceOrgService.queryOrganizationType(SalesforceOrgService.toQuerySource(connection));
        if ( orgTypeDetail?.isSandbox !== true ) {
            refuse(`${orgLabel} answered ${SalesforceOrgService.buildOrgTypeLabel(orgTypeDetail)}, and the Treecipe Adapter inserts only into a sandbox or scratch org.`);
            return undefined;
        }

        const chosenParentReason = await this.findChosenParentReason(steps, connection, orgLabel);
        if ( chosenParentReason ) {
            refuse(chosenParentReason);
            return undefined;
        }

        // EVERY OBJECT'S RESULTS FILE EXISTS BEFORE THE FIRST REQUEST: A RECORD THE ORG SAVED THAT NO FILE CAN HOLD COULD NOT BE FOUND AGAIN
        const startedAt = new Date();
        const runArtifactsLocation = hub.resolveTreeRunArtifactsLocation(panelState.workspaceRoot, clickedRecipeDataMessage.recipe, tree);
        const stepRuns: IRecipeCockpitChainInsertStepRun[] = [];
        for ( const step of steps ) {
            const createdResults: INewRecordInsertResults = {
                orgUsername: orgUsername,
                treeFolderName: tree.folderName,
                objectApiName: step.objectApiName,
                parentObjectApiName: step.lookups[0]?.parentObjectApiName ?? '',
                lookupFieldApiName: step.lookups[0]?.fieldApiName ?? '',
                startedAt: startedAt.toISOString(),
                allOrNone: true,
                outcome: 'running',
                requestedRecordCount: step.records.length,
                failedRecordCount: 0,
                insertedRecordIds: [],
                requests: []
            };
            const resultsFilePath = runArtifactsLocation && RecipeCockpitNewRecordInsert.createResultsFile(runArtifactsLocation, createdResults, startedAt);
            if ( !resultsFilePath ) {
                this.closeUnsentResults(stepRuns, panelState.workspaceRoot);
                refuse(insertSteps.resultsFileRefusal);
                return undefined;
            }
            stepRuns.push({ step: step, resultsFilePath: resultsFilePath, createdResults: createdResults, isResultsFileCurrent: true });
        }

        let createdByUserId: string | undefined;
        try {
            createdByUserId = await SalesforceOrgService.queryUserId(SalesforceOrgService.toQuerySource(connection), orgUsername);
        } catch {
            createdByUserId = undefined;
        }

        const recordIdsByReferenceIdByObjectApiName = new Map<string, Map<string, string>>();
        let stoppedStepRun: IRecipeCockpitChainInsertStepRun | undefined;

        for ( const stepRun of stepRuns ) {

            const { step, resultsFilePath } = stepRun;
            const sentRecords = this.swapNewParentIds(step, recordIdsByReferenceIdByObjectApiName);
            if ( !sentRecords ) {
                stoppedStepRun = stepRun;
                break;
            }

            const underLookup = step.lookups[0];
            // WHAT A SEARCH FOR AN UNANSWERED REQUEST'S RECORDS LEAVES OUT, READ JUST BEFORE THIS OBJECT'S FIRST REQUEST: A PARENT THIS RUN CREATED CAN ALREADY HAVE RECORDS
            // UNDER IT, MADE BY THE ORG'S OWN AUTOMATION AS THE SAME USER. AN OBJECT WITH NO PARENT HAS NOWHERE TO SEARCH
            const recordsBeforeRun = !underLookup || createdByUserId === undefined
                ? undefined
                : await insertSteps.readRecordsBeforeRun(connection, orgUsername, step.objectApiName, underLookup.fieldApiName, sentRecords.map(sentRecord => String(sentRecord[underLookup.fieldApiName])), createdByUserId);

            const insertPlan: IRecipeCockpitNewRecordInsertPlan = {
                objectApiName: step.objectApiName,
                lookupFieldApiName: underLookup?.fieldApiName ?? '',
                fieldApiNames: step.columnFieldApiNames,
                records: sentRecords,
                orgUsername: orgUsername,
                isAllOrNone: true,
                progressTitle: `Recipe Cockpit: inserting ${describeRecords(step.records.length, `new ${step.objectApiName}`)} into ${orgLabel}, object ${stepRuns.indexOf(stepRun) + 1} of ${stepRuns.length}`,
                rollbackProgressTitle: `Recipe Cockpit: deleting the new ${step.objectApiName} records this run inserted into ${orgLabel}`,
                isStillCurrent: isStillCurrent,
                saveResults: savedResults => {
                    stepRun.isResultsFileCurrent = RecipeCockpitNewRecordInsert.rewriteResultsFile(resultsFilePath, panelState.workspaceRoot, savedResults);
                    return stepRun.isResultsFileCurrent;
                },
                ...( recordsBeforeRun ? { recordsBeforeRun: recordsBeforeRun } : {} )
            };
            stepRun.insertPlan = insertPlan;
            stepRun.sentRecords = sentRecords;
            stepRun.results = await insertSteps.sendInsertRequests(connection, insertPlan, {
                treeFolderName: tree.folderName,
                parentObjectApiName: underLookup?.parentObjectApiName ?? '',
                startedAt: startedAt
            });

            if ( stepRun.results.outcome !== 'completed' ) {
                stoppedStepRun = stepRun;
                break;
            }

            recordIdsByReferenceIdByObjectApiName.set(step.objectApiName, new Map(stepRun.results.requests.flatMap(requestResult => requestResult.results)
                .flatMap(recordResult => recordResult.recordId === undefined ? [] : [[recordResult.referenceId, recordResult.recordId] as const])));

        }

        // THE OBJECT THAT STOPPED HAS DELETED ITS OWN RECORDS; THE ONES BEFORE IT ARE DELETED HERE, CHILDREN FIRST, EACH RECORD ON ITS OWN
        if ( stoppedStepRun ) {
            const completedStepRuns = stepRuns.slice(0, stepRuns.indexOf(stoppedStepRun)).reverse();
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                title: RecipeYamlScalar.escapeForNotification(`Recipe Cockpit: deleting the records this run inserted into ${orgLabel} before ${stoppedStepRun.step.objectApiName}`),
                cancellable: false
            }, async () => {
                for ( const completedStepRun of completedStepRuns ) {
                    const { results, insertPlan } = completedStepRun;
                    if ( !results || !insertPlan ) {
                        continue;
                    }
                    results.rollback = await insertSteps.rollBack(connection, insertPlan, results.insertedRecordIds, undefined);
                    const deletedRecordIds = new Set(results.rollback.deletedRecordIds);
                    results.insertedRecordIds = results.insertedRecordIds.filter(recordId => !deletedRecordIds.has(recordId));
                    results.outcome = 'rolledBack';
                    insertPlan.saveResults(results);
                }
            });
        }

        this.closeUnsentResults(stepRuns, panelState.workspaceRoot);

        return { stepRuns: stepRuns, stoppedStepRun: stoppedStepRun, startedAt: startedAt, orgDetail: orgDetail, orgLabel: orgLabel, runArtifactsLocation: runArtifactsLocation };

    }

    static async performInsert(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel,
                               panelState: IRecipeCockpitPanelState,
                               insertAction: InsertNewRecordsAction,
                               insertSteps: IRecipeCockpitNewRecordInsertSteps) {

        const { treeKey, renderSequence, objectApiName } = insertAction;
        const clickedRecipeDataMessage = panelState.recipeDataMessage;
        const tree = clickedRecipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey);
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const heldNewRecords = RecipeCockpitAdapterState.heldUpdaterNewRecords;
        const objectNewRecords = heldRecords && heldNewRecords?.resultKey === heldRecords.resultKey ? heldNewRecords.byObjectApiName.get(objectApiName) : undefined;

        if ( !clickedRecipeDataMessage || !tree?.folderName || !heldRecords || !heldNewRecords || !objectNewRecords?.prerequisiteRun ) {
            return;
        }

        const steps = this.listSteps(objectApiName, objectNewRecords);
        const totalRecordCount = steps.reduce((total, step) => total + step.records.length, 0);
        const describeRecords = (recordCount: number, describedObjectApiName: string) => `${recordCount} ${describedObjectApiName} ${recordCount === 1 ? 'record' : 'records'}`;
        const refuse = (reason: string) => VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`No new ${objectApiName} records, and none of the records they need first, were inserted: ${reason}`));

        const chainOutcome = await this.sendChain(hub, cockpitPanel, panelState, {
            objectApiName: objectApiName,
            renderSequence: renderSequence,
            steps: steps,
            tree: { ...tree, folderName: tree.folderName },
            clickedRecipeDataMessage: clickedRecipeDataMessage,
            heldRecords: heldRecords,
            refuse: refuse,
            confirm: async dataOrgSelection => {
                const answer = await hub.confirmInPanel(
                    steps.length === 1
                        ? `Insert ${describeRecords(totalRecordCount, `new ${objectApiName}`)} into ${RecipeCockpitAdapterPrerequisiteInsert.buildOrgLabel(dataOrgSelection.orgDetail)}?`
                        : `Insert ${describeRecords(totalRecordCount, 'new')} of ${steps.length} objects into ${RecipeCockpitAdapterPrerequisiteInsert.buildOrgLabel(dataOrgSelection.orgDetail)}?`,
                    {
                        summary: [
                            ...steps.map(step => describeRecords(step.records.length, step.objectApiName)),
                            '',
                            steps.length === 1
                                ? 'These are the records previewed. They are not generated again. Each chosen parent is read again in the org before the first request.'
                                : `Inserted in this order, parents first: ${objectApiName} last. These are the records previewed. They are not generated again.`
                        ],
                        org: hub.buildConfirmOrg(dataOrgSelection.orgDetail),
                        badge: SalesforceOrgService.buildOrgTypeLabel(dataOrgSelection.orgTypeDetail, dataOrgSelection.scratchOrgDetail),
                        sections: [
                            ...steps.map(step => ({
                                title: `Fields of ${step.objectApiName}`,
                                count: step.columnFieldApiNames.length,
                                lines: step.columnFieldApiNames.map(fieldApiName => {
                                    const lookup = step.lookups.find(stepLookup => stepLookup.fieldApiName === fieldApiName);
                                    return lookup
                                        ? `  ${fieldApiName} -- ${lookup.isNewParent ? `the Id the org gives a new ${lookup.parentObjectApiName} record of this run` : RecipeCockpitAdapterNewRecords.describeHeldLookup(lookup)}`
                                        : `  ${fieldApiName}`;
                                })
                            })),
                            { title: 'How it can be undone', lines: RECIPE_COCKPIT_PREREQUISITE_INSERT_UNDO_LINES }
                        ],
                        isDestructive: true
                    },
                    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL
                );

                return answer === RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL;
            },
            isStillCurrent: () => RecipeCockpitAdapterState.heldUpdaterNewRecords === heldNewRecords && heldNewRecords.byObjectApiName.get(objectApiName) === objectNewRecords,
            changedAfterConfirmAdvice: 'Generate the records again.'
        }, insertSteps);
        if ( !chainOutcome ) {
            return;
        }
        const { stepRuns, stoppedStepRun, startedAt, orgDetail, orgLabel, runArtifactsLocation } = chainOutcome;

        const isCompleted = stoppedStepRun === undefined;
        const remainingRecordCount = stepRuns.reduce((total, stepRun) => total + ( stepRun.results?.insertedRecordIds.length ?? 0 ), 0);

        // RECORDS THE ORG HOLDS ARE NO LONGER A PREVIEW: INSERTING THEM AGAIN WOULD MAKE EACH ONE TWICE, SO THEY ARE LET GO
        if ( remainingRecordCount > 0 && RecipeCockpitAdapterState.heldUpdaterNewRecords === heldNewRecords && heldNewRecords.byObjectApiName.get(objectApiName) === objectNewRecords ) {

            heldNewRecords.byObjectApiName.delete(objectApiName);
            const insertedMessage: IRecipeCockpitUpdaterNewRecordsMessage = {
                command: 'updaterNewRecords',
                renderSequence: renderSequence,
                treeKey: treeKey,
                objectApiName: objectApiName,
                parentObjectApiName: objectNewRecords.parentObjectApiName,
                lookupFieldApiName: objectNewRecords.lookupFieldApiName,
                countPerParent: objectNewRecords.countPerParent,
                recordCount: 0,
                pageCount: 0,
                columns: [],
                rows: [],
                // THE OBJECT'S OWN RECORDS, WHICH IS WHAT THE TAB COUNTS; ONLY WHEN A ROLLBACK LEFT RECORDS OF ANOTHER OBJECT ALONE IS IT THE RUN'S
                insertedRecordCount: stepRuns[stepRuns.length - 1].results?.insertedRecordIds.length || remainingRecordCount
            };
            panelState.updaterNewRecordsMessages = [...( panelState.updaterNewRecordsMessages ?? [] ).filter(heldMessage => heldMessage.objectApiName !== objectApiName), insertedMessage];
            if ( hub.recipeCockpitPanel === cockpitPanel && hub.recipeCockpitPanelState === panelState && panelState.recipeDataMessage === clickedRecipeDataMessage ) {
                hub.postToPanel(cockpitPanel, insertedMessage);
            }

        }

        // A RUN THAT STOPPED HAS DELETED WHAT IT INSERTED: IT IS STILL LISTED (#810), AS AN ENTRY WITH NO RECORDS. ONE THAT SENT NO REQUEST LEAVES NOTHING
        const runOutcome = RecipeCockpitAdapterRunRecord.readInsertOutcome(stepRuns.map(stepRun => stepRun.results ?? stepRun.createdResults));
        const adaptedRun = runOutcome
            ? await this.writeAdaptedRun(panelState, treeKey, tree.folderName, heldRecords, stepRuns, orgDetail.username, orgDetail.alias || orgDetail.username, startedAt, !isCompleted)
            : undefined;
        if ( runOutcome ) {
            RecipeCockpitAdapterRunRecord.writeSummary(adaptedRun, runOutcome, 'adapterInsert', orgDetail, startedAt, new Date());
        }

        this.showNotification(objectApiName, stepRuns, stoppedStepRun, orgLabel, panelState.workspaceRoot,
                              !!runArtifactsLocation && RecipeCockpitRunArtifacts.isGitIgnored(runArtifactsLocation), adaptedRun);

        RecipeCockpitAdapterRecords.postAdaptedDataset(hub, cockpitPanel, panelState, clickedRecipeDataMessage, adaptedRun);

    }

    // AN OBJECT THE RUN NEVER SENT SAYS SO IN ITS FILE, WHICH WOULD OTHERWISE READ running FOR GOOD AND LOOK LIKE A RUN THAT DIED MID-REQUEST
    private static closeUnsentResults(stepRuns: readonly IRecipeCockpitChainInsertStepRun[], workspaceRoot: string) {
        stepRuns.filter(stepRun => stepRun.results === undefined).forEach(stepRun => {
            stepRun.isResultsFileCurrent = RecipeCockpitNewRecordInsert.rewriteResultsFile(stepRun.resultsFilePath, workspaceRoot, { ...stepRun.createdResults, outcome: 'notSent' });
        });
    }

    /*
        After every object completed: the adapted data set -- every record the load read, and each
        object's new records as they were sent, under the Ids the org gave them -- and the adapted
        recipe, which marks the fields filled of every object of the chain. An object the load did
        not reach joins the data set with its new records alone.
    */
    static async writeAdaptedRun(panelState: IRecipeCockpitPanelState,
                           treeKey: string,
                           treeFolderName: string,
                           heldRecords: HeldRecords,
                           stepRuns: readonly IRecipeCockpitChainInsertStepRun[],
                           orgUsername: string,
                           orgLabel: string,
                           adaptedAt: Date,
                           isNothingLanded = false): Promise<RecipeCockpitAdaptedRunWrite | undefined> {

        const adaptedRunRecipe = RecipeCockpitAdapterRecords.resolveAdaptedRunRecipe(panelState, treeKey);
        if ( 'refusal' in adaptedRunRecipe ) {
            return isNothingLanded ? undefined : { isWritten: false, refusal: adaptedRunRecipe.refusal };
        }

        const insertedRecordsByObjectApiName = new Map(stepRuns.map(stepRun => {
            const recordIdsByReferenceId = new Map(( stepRun.results?.requests ?? [] ).flatMap(requestResult => requestResult.results)
                .flatMap(recordResult => recordResult.recordId === undefined ? [] : [[recordResult.referenceId, recordResult.recordId] as const]));
            const insertedRecords = ( stepRun.sentRecords ?? [] ).flatMap((sentRecord, recordIndex) => {
                const recordId = recordIdsByReferenceId.get(RecipeCockpitNewRecordInsert.readReferenceId(sentRecord, recordIndex));
                return recordId === undefined ? [] : [{ Id: recordId, ...Object.fromEntries(stepRun.step.columnFieldApiNames.map(fieldApiName => [fieldApiName, sentRecord[fieldApiName] ?? null])) }];
            });
            return [stepRun.step.objectApiName, insertedRecords] as const;
        }));

        const objects: IAdaptedObjectRecords[] = [...heldRecords.recordsByObjectApiName.entries()].map(([loadedObjectApiName, loadedRecords]) => ({
            objectApiName: loadedObjectApiName,
            records: [...loadedRecords, ...( insertedRecordsByObjectApiName.get(loadedObjectApiName) ?? [] )]
        }));
        insertedRecordsByObjectApiName.forEach((insertedRecords, insertedObjectApiName) => {
            if ( !heldRecords.recordsByObjectApiName.has(insertedObjectApiName) ) {
                objects.push({ objectApiName: insertedObjectApiName, records: insertedRecords });
            }
        });

        return RecipeCockpitAdaptedDataset.writeAdaptedRun({
            workspaceRoot: panelState.workspaceRoot,
            fakeDataSetsFolderPath: path.join(panelState.workspaceRoot, ConfigurationService.getFakeDataSetsFolderPath()),
            generatedRecipesFolderPath: adaptedRunRecipe.generatedRecipesFolderPath,
            recipeFilePath: adaptedRunRecipe.recipeFilePath,
            treeFolderName: treeFolderName,
            fakerService: adaptedRunRecipe.fakerService,
            date: adaptedAt,
            objects: objects,
            adaptedFields: stepRuns.flatMap(stepRun => stepRun.step.adaptedRecipeFields),
            addedObjects: [],
            adaptation: {
                parentObjectApiName: heldRecords.parentObjectApiName,
                whereText: heldRecords.whereClausesByObjectApiName.get(heldRecords.parentObjectApiName) ?? '',
                orgUsername: orgUsername,
                updatedFieldsByObject: {},
                addedObjectApiNames: [],
                insertedRecordIdsByObject: Object.fromEntries(stepRuns.map(stepRun => [stepRun.step.objectApiName, [...( stepRun.results?.insertedRecordIds ?? [] )]])),
                ...RecipeCockpitAdapterRecords.buildRunRecordFields(heldRecords, RecipeCockpitAdapterRunRecord.toRunFiles('InsertAttempts',
                    stepRuns.map(stepRun => stepRun.isResultsFileCurrent ? stepRun.resultsFilePath : undefined)))
            },
            orgLabel: orgLabel,
            ...( isNothingLanded ? { isNothingLanded: true as const } : {} )
        });

    }

    /*
        How the run ended, as ONE notification: information when every object was inserted, an
        error when it stopped at one the org refused or left a record it could not delete,
        otherwise a warning. Its button opens the results file of the object the run ended at:
        the one that stopped it, or the object asked about. NOT AWAITED. Escaped whole.
    */
    static showNotification(objectApiName: string,
                            stepRuns: readonly IRecipeCockpitChainInsertStepRun[],
                            stoppedStepRun: IRecipeCockpitChainInsertStepRun | undefined,
                            orgLabel: string,
                            workspaceRoot: string,
                            isRunArtifactsGitIgnored: boolean,
                            adaptedRun?: RecipeCockpitAdaptedRunWrite) {

        const describeRecords = (recordCount: number) => `${recordCount} ${recordCount === 1 ? 'record' : 'records'}`;
        const shownStepRun = stoppedStepRun ?? stepRuns[stepRuns.length - 1];
        const resultsFileName = path.basename(shownStepRun.resultsFilePath);
        const remainingRecordCount = stepRuns.reduce((total, stepRun) => total + ( stepRun.results?.insertedRecordIds.length ?? 0 ), 0);
        let severity: 'information' | 'warning' | 'error' = 'warning';
        let notificationText: string;

        if ( !stoppedStepRun ) {

            severity = 'information';
            notificationText = `${describeRecords(remainingRecordCount)} were inserted into ${orgLabel}, parents first: ${stepRuns.map(stepRun => `${stepRun.results?.insertedRecordIds.length ?? 0} ${stepRun.step.objectApiName}`).join(', ')}. `
                + `Their Ids are in RunArtifacts/InsertAttempts, one file per object. Load records again to see them.`;

        } else {

            const stoppedObjectApiName = stoppedStepRun.step.objectApiName;
            const stoppedResults = stoppedStepRun.results;
            const uncertainRequest = stoppedResults?.rollback?.uncertainRequest;
            const stopReasons: Record<string, string> = {
                cancelled: 'it was cancelled',
                interrupted: 'the run on screen or the generated records changed while it ran',
                unrecorded: 'its results file could not be written, and nothing is inserted that it cannot record'
            };
            const stopReason = stoppedResults === undefined
                ? 'a record it goes under was given no Id by the org'
                : stopReasons[stoppedResults.outcome]
                    ?? ( uncertainRequest
                        ? `the org gave no readable answer for ${describeRecords(uncertainRequest.uncertainRecordCount)} of request ${uncertainRequest.requestNumber}`
                        : `the org refused a record. The errors are in ${resultsFileName}` );
            severity = stoppedResults?.outcome === 'cancelled' || stoppedResults?.outcome === 'interrupted' ? 'warning' : 'error';
            notificationText = `The insert of new ${objectApiName} records and the records they need first into ${orgLabel} stopped at ${stoppedObjectApiName}: ${stopReason}.`;

            const deletedRecordCount = stepRuns.reduce((total, stepRun) => total + ( stepRun.results?.rollback?.deletedRecordIds.length ?? 0 ), 0);
            if ( remainingRecordCount > 0 ) {
                severity = 'error';
                // A FILE THAT COULD NOT BE WRITTEN DOES NOT HOLD THE Ids THE ORG STILL HAS, SO THE NOTIFICATION NAMES THEM, AS #725 DOES
                const describeRemaining = (stepRun: IRecipeCockpitChainInsertStepRun) => {
                    const remainingRecordIds = stepRun.results?.insertedRecordIds ?? [];
                    return stepRun.isResultsFileCurrent
                        ? `${remainingRecordIds.length} ${stepRun.step.objectApiName} in ${path.basename(stepRun.resultsFilePath)}`
                        : `${remainingRecordIds.length} ${stepRun.step.objectApiName}, whose results file could not be written: ${remainingRecordIds.slice(0, UNRECORDED_ID_LIST_LIMIT).join(', ')}${remainingRecordIds.length > UNRECORDED_ID_LIST_LIMIT ? ` and ${remainingRecordIds.length - UNRECORDED_ID_LIST_LIMIT} more` : ''}`;
                };
                notificationText += ` ${describeRecords(deletedRecordCount)} this run had inserted ${deletedRecordCount === 1 ? 'was' : 'were'} deleted again, and ${describeRecords(remainingRecordCount)} could not be: `
                    + `${stepRuns.filter(stepRun => ( stepRun.results?.insertedRecordIds.length ?? 0 ) > 0).map(describeRemaining).join(', ')}.`;
            } else if ( deletedRecordCount > 0 ) {
                notificationText += ` The ${describeRecords(deletedRecordCount)} this run had inserted ${deletedRecordCount === 1 ? 'was' : 'were'} deleted again, so the org holds none of them.`;
            } else if ( !uncertainRequest ) {
                notificationText += ' Nothing had been inserted.';
            }
            if ( uncertainRequest?.leftAloneReason ) {
                severity = 'error';
                notificationText += ` The ${describeRecords(uncertainRequest.uncertainRecordCount)} of the unanswered request ${uncertainRequest.uncertainRecordCount === 1 ? 'was' : 'were'} not deleted, because ${uncertainRequest.leftAloneReason}: check ${stoppedObjectApiName} in the org.`;
            } else if ( uncertainRequest && ( uncertainRequest.foundRecordCount ?? 0 ) < uncertainRequest.uncertainRecordCount ) {
                severity = 'error';
                notificationText += ` The search under the unanswered request's parents found ${uncertainRequest.foundRecordCount ?? 0} of the ${uncertainRequest.uncertainRecordCount} it left unnamed, so the rest could not be confirmed: check ${stoppedObjectApiName} in the org.`;
            }

        }

        if ( !isRunArtifactsGitIgnored ) {
            notificationText += ` ${RECIPE_COCKPIT_RUN_ARTIFACTS_NOT_GIT_IGNORED_NOTE}`;
            severity = severity === 'information' ? 'warning' : severity;
        }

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
                    label: stoppedStepRun ? RECIPE_COCKPIT_INSERT_VIEW_ERRORS_LABEL : RECIPE_COCKPIT_INSERT_VIEW_RESULTS_LABEL,
                    filePath: fs.existsSync(shownStepRun.resultsFilePath) ? shownStepRun.resultsFilePath : undefined,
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
