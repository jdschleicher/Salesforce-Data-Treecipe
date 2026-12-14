import * as vscode from 'vscode';

import {
    RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_BUSY_TEXT,
    RecipeCockpitAdapterRecordSearch
} from './RecipeCockpitAdapterRecordSearch';
import { RecipeCockpitAdapterRecords } from './RecipeCockpitAdapterRecords';
import {
    IRecipeCockpitFoundRecord,
    RecipeCockpitAdapterRecordSearchQuery
} from './RecipeCockpitAdapterRecordSearchQuery';
import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import { RecipeCockpitTreeUpdaterQuery } from './RecipeCockpitTreeUpdaterQuery';
import { RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON } from './RecipeCockpitAdapterConstants';
// TYPES ONLY: THE TAB'S HOST IMPORTS THIS FILE, AND A HOST NEVER LOADS THE HUB'S CODE
import type {
    IRecipeCockpitHubForAdapterTab,
    RecipeCockpitAdapterPanelAction
} from './RecipeCockpitAdapterHost';
import type { IRecipeCockpitPanelState } from './RecipeCockpitViewModel';

/*
    Step 1's "Or start from one record" (#822): a quick start with no WHERE typed. The reader
    searches the parent object for one record in the sandbox selected, picks it, and names one
    object under it; the host loads that record and only the objects on the way down to that
    object (planPathLoad), through the ordinary load, then opens that object's Generate new records.
    The panel picks the record by INDEX of the host's search, so the WHERE Id = '…' is the host's.
*/

type QuickStartSearchAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'searchAdapterQuickStart' }>;
type QuickStartLoadAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'quickStartAdapterLoad' }>;

// WHAT A STEP 1 SEARCH FOUND: NAMES AND Ids OF THE PARENT OBJECT'S RECORDS, OR WHY NOTHING WAS SEARCHED
export interface IRecipeCockpitAdapterQuickStartSearchMessage {
    command: 'adapterQuickStartSearch';
    renderSequence: number;
    treeKey: string;
    parentObjectApiName: string;
    records: IRecipeCockpitFoundRecord[];
    failureText?: string;
}

// A QUICK START'S LOAD LANDED: THE PANEL OPENS THE OBJECT'S Generate new records, AND SHOWS THE HOST'S WHERE IN THE PARENT CHIP
export interface IRecipeCockpitAdapterQuickStartReadyMessage {
    command: 'adapterQuickStartReady';
    renderSequence: number;
    treeKey: string;
    parentObjectApiName: string;
    objectApiName: string;
    parentWhereClause: string;
}

export class RecipeCockpitAdapterQuickStart {

    static describeQuickStartOrgNotSandbox(): string {
        return 'Select a sandbox or scratch org in Target Org Manager, then search again: the Treecipe Adapter reads only from one.';
    }

    // THE WHERE THE HOST GIVES THE PARENT: THE PICKED RECORD'S Id, WHICH readSearchAnswer HELD TO THE Id PATTERN
    static buildParentWhereClause(record: IRecipeCockpitFoundRecord): string {
        return `Id = '${record.recordId}'`;
    }

    static async searchFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState, searchAction: QuickStartSearchAction) {

        const { treeKey, renderSequence, parentObjectApiName, searchText, orgUsername, refusalText } = searchAction;
        const answer = (records: IRecipeCockpitFoundRecord[], failureText?: string) => {
            if ( hub.recipeCockpitPanel !== cockpitPanel || hub.recipeCockpitPanelState !== panelState ) {
                return;
            }
            const searchMessage: IRecipeCockpitAdapterQuickStartSearchMessage = {
                command: 'adapterQuickStartSearch', renderSequence: renderSequence, treeKey: treeKey, parentObjectApiName: parentObjectApiName, records: records,
                ...( failureText === undefined ? {} : { failureText: failureText } )
            };
            hub.postToPanel(cockpitPanel, searchMessage);
        };

        if ( refusalText !== undefined || orgUsername === undefined ) {
            answer([], refusalText ?? this.describeQuickStartOrgNotSandbox());
            return;
        }
        if ( RecipeCockpitAdapterRecordSearch.isSearchInFlight ) {
            answer([], RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_BUSY_TEXT);
            return;
        }

        RecipeCockpitAdapterRecordSearch.isSearchInFlight = true;
        try {
            const searchOutcome = await RecipeCockpitAdapterRecordSearch.searchOrg(orgUsername, parentObjectApiName, searchText);
            RecipeCockpitAdapterState.heldQuickStartSearch = { treeKey: treeKey, renderSequence: renderSequence, parentObjectApiName: parentObjectApiName, orgUsername: orgUsername, records: searchOutcome.records };
            answer(searchOutcome.records, searchOutcome.failureText);
        } finally {
            RecipeCockpitAdapterRecordSearch.isSearchInFlight = false;
        }

    }

    /*
        The record picked, the path to the object asked about and every object step 2 draws that is
        not on it, all from the host's own state: the panel named a tree, a parent, an index and an
        object. Undefined when the pick is not of the last search made in this render and org.
    */
    static planQuickStart(panelState: IRecipeCockpitPanelState, treeKey: string, renderSequence: number, parentObjectApiName: string, recordIndex: unknown, objectApiName: string):
            { requests: QuickStartLoadAction['requests']; offPathObjectApiNames: string[]; parentWhereClause: string } | undefined {

        const heldSearch = RecipeCockpitAdapterState.heldQuickStartSearch;
        const recordIndexes = heldSearch && heldSearch.treeKey === treeKey && heldSearch.renderSequence === renderSequence && heldSearch.parentObjectApiName === parentObjectApiName
            ? RecipeCockpitAdapterRecordSearchQuery.readPickedIndexes([recordIndex], heldSearch.records.length)
            : undefined;
        const dataOrgSelection = panelState.dataOrgSelection;
        const recipeDataMessage = panelState.recipeDataMessage;
        const tree = recipeDataMessage?.recipe.trees.find(recipeTree => recipeTree.treeKey === treeKey);

        if ( !heldSearch || !recordIndexes || recordIndexes.length !== 1 || !recipeDataMessage || !tree
                || dataOrgSelection?.orgTypeDetail?.isSandbox !== true || dataOrgSelection.orgDetail.username !== heldSearch.orgUsername ) {
            return undefined;
        }

        const treeObjects = RecipeCockpitAdapterState.listUpdaterTreeObjects(recipeDataMessage.recipe, tree, RecipeCockpitAdapterState.readAdapterOrgOnlyFieldApiNames(panelState, treeKey));
        const pathPlan = RecipeCockpitTreeUpdaterQuery.planPathLoad(treeObjects, parentObjectApiName, objectApiName);
        const wholePlan = RecipeCockpitTreeUpdaterQuery.planLoad(treeObjects, parentObjectApiName);
        // THE OBJECT ASKED ABOUT GETS NEW RECORDS UNDER A LEVEL ABOVE IT, SO IT IS NEVER THE PARENT ITSELF
        if ( !pathPlan || !wholePlan || objectApiName === parentObjectApiName ) {
            return undefined;
        }

        const parentWhereClause = this.buildParentWhereClause(heldSearch.records[recordIndexes[0]]);
        return {
            requests: RecipeCockpitTreeUpdaterQuery.buildPathRequests(treeObjects, pathPlan, parentWhereClause),
            offPathObjectApiNames: wholePlan.filter(loadStep => !pathPlan.some(pathStep => pathStep.objectApiName === loadStep.objectApiName)).map(loadStep => loadStep.objectApiName),
            parentWhereClause: parentWhereClause
        };

    }

    // THE ORDINARY LOAD, OF THE PATH ONLY; ONCE IT HOLDS RECORDS FOR THIS RENDER, THE PANEL IS TOLD TO OPEN THE OBJECT'S Generate new records
    static async loadFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState, quickStartAction: QuickStartLoadAction) {

        const { treeKey, renderSequence, parentObjectApiName, objectApiName, requests, offPathObjectApiNames, parentWhereClause } = quickStartAction;

        await RecipeCockpitAdapterRecords.loadUpdaterRecordsFromPanel(hub, cockpitPanel, panelState, {
            kind: 'loadUpdaterRecords', treeKey: treeKey, renderSequence: renderSequence, requests: requests, isOrgPrompted: false,
            offPathObjects: { objectApiNames: offPathObjectApiNames, skippedReason: RECIPE_COCKPIT_UPDATER_QUICK_START_OFF_PATH_REASON }
        });

        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        if ( !heldRecords || heldRecords.renderSequence !== renderSequence || !heldRecords.newRecordsTargetsByObjectApiName.has(objectApiName)
                || hub.recipeCockpitPanel !== cockpitPanel || hub.recipeCockpitPanelState !== panelState ) {
            return;
        }

        const readyMessage: IRecipeCockpitAdapterQuickStartReadyMessage = {
            command: 'adapterQuickStartReady', renderSequence: renderSequence, treeKey: treeKey, parentObjectApiName: parentObjectApiName, objectApiName: objectApiName, parentWhereClause: parentWhereClause
        };
        hub.postToPanel(cockpitPanel, readyMessage);

    }

}
