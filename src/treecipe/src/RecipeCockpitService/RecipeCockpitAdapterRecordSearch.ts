import * as vscode from 'vscode';
import type { Connection } from '@salesforce/core';

import { SalesforceOrgService } from '../SalesforceOrgService/SalesforceOrgService';
import { RECIPE_COCKPIT_UPDATER_CHOSEN_RECORD_LIMIT } from './RecipeCockpitAdapterConstants';
import {
    IRecipeCockpitFoundRecord,
    RecipeCockpitAdapterRecordSearchQuery
} from './RecipeCockpitAdapterRecordSearchQuery';
import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import {
    INewRecordStepChoice,
    RecipeCockpitNewRecordPrerequisites
} from './RecipeCockpitNewRecordPrerequisites';
// TYPES ONLY: THE TAB'S HOST IMPORTS THIS FILE, AND A HOST NEVER LOADS THE HUB'S CODE
import type {
    IRecipeCockpitHubForAdapterTab,
    RecipeCockpitAdapterPanelAction
} from './RecipeCockpitAdapterHost';
import type { IRecipeCockpitPanelState } from './RecipeCockpitViewModel';

/*
    "Choose existing records" (#822): the parents of a lookup of Generate new records, searched for
    in the org the records were loaded from and chosen by the reader. The search is read-only and
    runs one at a time; its records are held here, and the panel picks from them by INDEX, so it
    never names an Id the host did not find. What is chosen is held per lookup, beside the load it
    was chosen under and let go with it; Generate records reads it, and Insert records reads each
    Id again in the org after its confirmation.
*/

type SearchLookupAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'searchAdapterLookupRecords' }>;
type ChooseLookupAction = Extract<RecipeCockpitAdapterPanelAction, { kind: 'chooseAdapterLookupRecords' }>;
type HeldRecords = NonNullable<typeof RecipeCockpitAdapterState.heldUpdaterRecords>;

// WHAT A SEARCH FOUND, FOR THE LOOKUP SEARCHED: NAMES AND Ids, OR WHY NOTHING WAS SEARCHED
export interface IRecipeCockpitAdapterLookupSearchMessage {
    command: 'adapterLookupSearch';
    renderSequence: number;
    treeKey: string;
    objectApiName: string;
    fieldApiName: string;
    parentObjectApiName: string;
    records: IRecipeCockpitFoundRecord[];
    failureText?: string;
}

// EVERY LOOKUP'S CHOSEN RECORDS, WHOLE, EACH TIME ONE CHANGES: WHAT THE PICKER SHOWS AND COUNTS, AND WHAT A REOPENED PANEL IS SENT AGAIN
export interface IRecipeCockpitAdapterLookupChoicesMessage {
    command: 'adapterLookupChoices';
    renderSequence: number;
    treeKey: string;
    choices: Array<{ objectApiName: string; fieldApiName: string; parentObjectApiName: string; records: IRecipeCockpitFoundRecord[] }>;
}

export const RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_BUSY_TEXT = 'Another search is running. Search again when it ends.';
export const RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_NO_NAME_TEXT = 'has no name field to search, so type a record Id.';

export class RecipeCockpitAdapterRecordSearch {

    static isSearchInFlight = false;

    static describeLoadOrgNotSelected(orgUsername: string): string {
        return `The records were loaded from ${orgUsername}. Select that sandbox in Target Org Manager, then search again.`;
    }

    /*
        The object a lookup points at, when the reader may search for its records: a lookup the
        load's tree lists for one of its objects -- one Generate new records makes, or one it
        creates first (#838) -- pointing at another object the org's describe or the tree names.
        Pure: the router asks.
    */
    static findSearchableParent(heldRecords: HeldRecords, objectApiName: string, fieldApiName: string): string | undefined {
        const lookup = heldRecords.prerequisiteGraph.objects.find(object => object.objectApiName === objectApiName)?.lookups.find(objectLookup => objectLookup.fieldApiName === fieldApiName);
        const parentObjectApiName = lookup?.parentObjectApiName ?? lookup?.referenceToObjectApiName;
        return parentObjectApiName === objectApiName ? undefined : parentObjectApiName;
    }

    // WHAT GENERATE RECORDS IS HANDED FOR THE OBJECT: EACH LOOKUP'S CHOSEN RECORDS BY FIELD, UNDER THE LOAD HELD NOW ONLY
    static listChosenRecords(objectApiName: string): Map<string, IRecipeCockpitFoundRecord[]> {
        const heldChoices = RecipeCockpitAdapterState.heldChosenLookupRecords;
        const chosenRecordsByFieldApiName = new Map<string, IRecipeCockpitFoundRecord[]>();
        if ( !heldChoices || heldChoices.resultKey !== RecipeCockpitAdapterState.heldUpdaterRecords?.resultKey ) {
            return chosenRecordsByFieldApiName;
        }
        heldChoices.byLookupKey.forEach((lookupChoice, lookupKey) => {
            if ( lookupChoice.objectApiName === objectApiName ) {
                chosenRecordsByFieldApiName.set(lookupKey.slice(objectApiName.length + 1), lookupChoice.records);
            }
        });
        return chosenRecordsByFieldApiName;
    }

    // HOW MANY RECORDS ARE CHOSEN FOR EACH LOOKUP OF THE OBJECT, BY FIELD: WHAT THE CHAIN RULE COUNTS, NEVER A NUMBER THE PANEL SENT
    static countChosenRecords(objectApiName: string): Record<string, number> {
        return Object.fromEntries([...this.listChosenRecords(objectApiName)].map(([fieldApiName, chosenRecords]) => [fieldApiName, chosenRecords.length]));
    }

    // THE READER'S CHOICES FOR EACH OBJECT TO CREATE FIRST (#838), EACH WITH THE RECORDS THE HOST HOLDS AS CHOSEN FOR ITS LOOKUPS
    static withChosenRecordCounts(stepChoices: Readonly<Record<string, INewRecordStepChoice>>): Record<string, INewRecordStepChoice> {
        const countedChoices: Record<string, INewRecordStepChoice> = Object.create(null);
        Object.entries(stepChoices).forEach(([objectApiName, stepChoice]) => {
            countedChoices[objectApiName] = { ...stepChoice, chosenRecordCounts: this.countChosenRecords(objectApiName) };
        });
        return countedChoices;
    }

    static async searchFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState, searchAction: SearchLookupAction) {

        const { treeKey, renderSequence, objectApiName, fieldApiName, parentObjectApiName, searchText, refusalText } = searchAction;
        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const answer = (records: IRecipeCockpitFoundRecord[], failureText?: string) => {
            if ( hub.recipeCockpitPanel !== cockpitPanel || hub.recipeCockpitPanelState !== panelState ) {
                return;
            }
            const searchMessage: IRecipeCockpitAdapterLookupSearchMessage = {
                command: 'adapterLookupSearch', renderSequence: renderSequence, treeKey: treeKey, objectApiName: objectApiName, fieldApiName: fieldApiName, parentObjectApiName: parentObjectApiName, records: records,
                ...( failureText === undefined ? {} : { failureText: failureText } )
            };
            hub.postToPanel(cockpitPanel, searchMessage);
        };

        if ( !heldRecords ) {
            return;
        }
        if ( refusalText !== undefined ) {
            answer([], refusalText);
            return;
        }
        if ( this.isSearchInFlight ) {
            answer([], RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_BUSY_TEXT);
            return;
        }

        this.isSearchInFlight = true;
        try {
            const searchOutcome = await this.searchOrg(heldRecords.orgUsername, parentObjectApiName, searchText);
            // A LOAD THAT REPLACED THE ONE SEARCHED UNDER, OR LET IT GO, TAKES ITS SEARCHES WITH IT
            if ( RecipeCockpitAdapterState.heldUpdaterRecords !== heldRecords ) {
                return;
            }
            const lookupKey = RecipeCockpitNewRecordPrerequisites.buildLookupKey(objectApiName, fieldApiName);
            RecipeCockpitAdapterState.heldLookupSearch = { resultKey: heldRecords.resultKey, lookupKey: lookupKey, parentObjectApiName: parentObjectApiName, records: searchOutcome.records };
            answer(searchOutcome.records, searchOutcome.failureText);
        } finally {
            this.isSearchInFlight = false;
        }

    }

    // THE ORG'S RECORDS OF ONE OBJECT BY NAME OR Id: ITS NAME FIELD FROM A DESCRIBE ON THE SAME CONNECTION. AN ERROR IS NEVER QUOTED: IT CAN CARRY AUTH TEXT
    static async searchOrg(orgUsername: string, parentObjectApiName: string, searchText: string): Promise<{ records: IRecipeCockpitFoundRecord[]; failureText?: string }> {

        let connection: Connection;
        try {
            connection = await SalesforceOrgService.getConnection(orgUsername);
        } catch {
            return { records: [], failureText: `${orgUsername} could not be connected to. Check its authorization in Target Org Manager, then search again.` };
        }

        const describeResult = await SalesforceOrgService.describeObjects(orgUsername, [parentObjectApiName], async () => connection);
        const describe = describeResult.outcomes.find(describeOutcome => describeOutcome.objectApiName === parentObjectApiName)?.describe;
        if ( !describe ) {
            return { records: [], failureText: `${parentObjectApiName} could not be described in ${orgUsername}, so its records cannot be searched.` };
        }

        const nameFieldApiName = describe.fields.find(describedField => describedField.isNameField)?.fieldApiName;
        const searchQuery = RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery(parentObjectApiName, nameFieldApiName, searchText);
        if ( searchQuery === undefined ) {
            return { records: [], failureText: `${parentObjectApiName} ${RECIPE_COCKPIT_ADAPTER_RECORD_SEARCH_NO_NAME_TEXT}` };
        }

        try {
            const queryAnswer = await SalesforceOrgService.toQuerySource(connection).query(searchQuery);
            return { records: RecipeCockpitAdapterRecordSearchQuery.readSearchAnswer(queryAnswer, nameFieldApiName) };
        } catch {
            return { records: [], failureText: `${orgUsername} refused the search of ${parentObjectApiName} records. Check that you can read ${parentObjectApiName}, then search again.` };
        }

    }

    // THE RECORDS TICKED IN THE LAST SEARCH BECOME THE LOOKUP'S CHOSEN RECORDS, IN PLACE OF ANY BEFORE; NONE TICKED CLEARS THEM
    static chooseFromPanel(hub: IRecipeCockpitHubForAdapterTab, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState, chooseAction: ChooseLookupAction) {

        const heldRecords = RecipeCockpitAdapterState.heldUpdaterRecords;
        const heldSearch = RecipeCockpitAdapterState.heldLookupSearch;
        const lookupKey = RecipeCockpitNewRecordPrerequisites.buildLookupKey(chooseAction.objectApiName, chooseAction.fieldApiName);
        if ( !heldRecords ) {
            return;
        }

        if ( RecipeCockpitAdapterState.heldChosenLookupRecords?.resultKey !== heldRecords.resultKey ) {
            RecipeCockpitAdapterState.heldChosenLookupRecords = { resultKey: heldRecords.resultKey, byLookupKey: new Map() };
        }
        const byLookupKey = RecipeCockpitAdapterState.heldChosenLookupRecords.byLookupKey;
        const pickedRecords = heldSearch && heldSearch.lookupKey === lookupKey && heldSearch.resultKey === heldRecords.resultKey
            ? chooseAction.recordIndexes.map(recordIndex => heldSearch.records[recordIndex]).slice(0, RECIPE_COCKPIT_UPDATER_CHOSEN_RECORD_LIMIT)
            : [];
        if ( pickedRecords.length === 0 ) {
            byLookupKey.delete(lookupKey);
        } else {
            byLookupKey.set(lookupKey, { objectApiName: chooseAction.objectApiName, parentObjectApiName: chooseAction.parentObjectApiName, records: pickedRecords });
        }

        const choicesMessage: IRecipeCockpitAdapterLookupChoicesMessage = {
            command: 'adapterLookupChoices',
            renderSequence: chooseAction.renderSequence,
            treeKey: chooseAction.treeKey,
            choices: [...byLookupKey.entries()].map(([chosenLookupKey, lookupChoice]) => ({
                objectApiName: lookupChoice.objectApiName,
                fieldApiName: chosenLookupKey.slice(lookupChoice.objectApiName.length + 1),
                parentObjectApiName: lookupChoice.parentObjectApiName,
                records: lookupChoice.records
            }))
        };
        panelState.adapterLookupChoicesMessage = choicesMessage;
        hub.postToPanel(cockpitPanel, choicesMessage);

    }

}
