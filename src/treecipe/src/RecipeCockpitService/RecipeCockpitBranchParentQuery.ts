import * as vscode from 'vscode';

import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import { RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH } from './RecipeCockpitAdapterConstants';
import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import {
    IBranchAffinityCount,
    IBranchRootValueField,
    RecipeCockpitBranchAffinity
} from './RecipeCockpitBranchAffinity';
import { IBranchHeatCounts, RecipeCockpitBranchHeatQuery } from './RecipeCockpitBranchHeatQuery';
import {
    IBranchHeatDrawnTree,
    IRecipeCockpitHubForBranchHeat,
    RecipeCockpitBranchHeatRun
} from './RecipeCockpitBranchHeatRun';
import { ITreeBranches } from './RecipeCockpitTreeBranches';
import { RecipeCockpitTreeUpdaterQuery } from './RecipeCockpitTreeUpdaterQuery';

/*
    "Use as the Adapter's parent query" on a branch of the Branches tab (#767): the run. The panel
    names the value that explains the branch by its two indexes in the count; the host finds the
    value in the counts it holds, checks with the same rule that it explains a branch, writes the
    WHERE and hands it to the Treecipe Adapter's step 1. It reads no org and writes no file.
*/

// THE ADAPTER'S STEP 1 FOR THE TREE, FILLED IN: THE PANEL OPENS THE TAB ON IT. DRAWN ONLY ON THE MODEL IT WAS POSTED FOR
export interface IRecipeCockpitBranchParentQueryMessage {
    command: 'branchParentQuery';
    renderSequence: number;
    treeKey: string;
    parentObjectApiName: string;
    whereClause: string;
}

const BRANCH_PARENT_QUERY_REFUSAL_PREFIX = 'The parent query was not handed to the Treecipe Adapter';

// A VALUE WITH ONE OF THESE CANNOT BE WRITTEN AS ONE LINE OF SOQL
const UNWRITABLE_SOQL_VALUE_PATTERN = /[\p{Cc}\u2028\u2029]/u;

interface IBranchParentQueryRequest {
    panelState: IRecipeCockpitHubForBranchHeat['recipeCockpitPanelState'];
    drawnTree: IBranchHeatDrawnTree;
    treeBranches: ITreeBranches;
    heatCounts: IBranchHeatCounts | undefined;
    value: string | undefined;
    valueFieldIndex: number;
    valueIndex: number;
}

/*
    Why a value is not handed over, checked in this order. Each rule answers what to do, or
    nothing when it holds.
*/
const BRANCH_PARENT_QUERY_RULES: readonly { name: string; findRefusal: (request: IBranchParentQueryRequest) => string | undefined }[] = [
    {
        name: 'the counts are still held for the org selected',
        findRefusal: request => request.heatCounts
            ? undefined
            : 'the record counts it came from are no longer held. Count records again on the Branches tab.'
    },
    {
        name: 'the value is one the count read',
        findRefusal: request => request.value !== undefined
            ? undefined
            : 'the count holds no such value. Count records again on the Branches tab.'
    },
    {
        name: 'the value explains a branch as the tree is marked now',
        findRefusal: request => RecipeCockpitBranchParentQuery.isExplainingValue(request)
            ? undefined
            : 'the value no longer explains a branch. Count records again on the Branches tab.'
    },
    {
        name: 'the Adapter is not loading records',
        findRefusal: () => RecipeCockpitAdapterState.isUpdaterLoadInFlight
            ? 'the Treecipe Adapter is loading records, which belong to the parent they are loaded under. Try again when the load ends.'
            : undefined
    },
    {
        name: 'the Adapter holds no loaded records of the tree',
        findRefusal: request => RecipeCockpitBranchParentQuery.isAdapterHoldingLoad(request)
            ? `the Treecipe Adapter holds loaded records for ${request.drawnTree.folderName}. Choose "Change parent object" in the Treecipe Adapter first.`
            : undefined
    },
    {
        name: 'the value can be written as one line of SOQL',
        findRefusal: request => UNWRITABLE_SOQL_VALUE_PATTERN.test(request.value ?? '')
            ? 'the value holds a line break or control character, which a WHERE cannot hold.'
            : undefined
    }
];

export class RecipeCockpitBranchParentQuery {

    static useFromPanel(hub: IRecipeCockpitHubForBranchHeat, cockpitPanel: vscode.WebviewPanel, drawnTree: IBranchHeatDrawnTree, treeBranches: ITreeBranches,
                        rootObjectApiName: string | undefined, valueFieldIndex: number, valueIndex: number, renderSequence: number) {

        const panelState = hub.recipeCockpitPanelState;
        const heatCounts = RecipeCockpitBranchHeatRun.findHeldCounts(panelState, drawnTree, rootObjectApiName)?.heatCounts;
        const rootValueField = heatCounts?.rootValueFields[valueFieldIndex];
        const request: IBranchParentQueryRequest = {
            panelState: panelState,
            drawnTree: drawnTree,
            treeBranches: treeBranches,
            heatCounts: heatCounts,
            value: rootValueField?.values[valueIndex]?.value,
            valueFieldIndex: valueFieldIndex,
            valueIndex: valueIndex
        };

        const firstBrokenRule = BRANCH_PARENT_QUERY_RULES.find(rule => rule.findRefusal(request) !== undefined);
        // THE FIRST TWO RULES HOLD WHENEVER NONE IS BROKEN, SO THE COUNTS, FIELD AND VALUE ARE THERE
        const whereBuild = firstBrokenRule || !heatCounts || !rootValueField || request.value === undefined
            ? { refusal: firstBrokenRule?.findRefusal(request) ?? 'the count holds no such value.' }
            : this.buildWhereClause(drawnTree, heatCounts.rootObjectApiName, rootValueField, request.value, heatCounts.whereClause);

        if ( 'refusal' in whereBuild ) {
            VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(`${BRANCH_PARENT_QUERY_REFUSAL_PREFIX}: ${whereBuild.refusal}`));
            return;
        }

        RecipeCockpitAdapterState.handedBranchQueriesByTreeFolderName.set(drawnTree.folderName, whereBuild);

        hub.postToPanel(cockpitPanel, {
            command: 'branchParentQuery',
            renderSequence: renderSequence,
            treeKey: drawnTree.treeKey,
            parentObjectApiName: whereBuild.parentObjectApiName,
            whereClause: whereBuild.whereClause
        });

    }

    static isExplainingValue(request: Pick<IBranchParentQueryRequest, 'heatCounts' | 'treeBranches' | 'valueFieldIndex' | 'valueIndex'>): boolean {

        if ( !request.heatCounts ) {
            return false;
        }

        return RecipeCockpitBranchAffinity.describeTreeBranches(request.treeBranches, this.buildAffinityCount(request.heatCounts))
            .some(branchAffinity => branchAffinity.explainingValue?.valueFieldIndex === request.valueFieldIndex
                && branchAffinity.explainingValue.valueIndex === request.valueIndex);

    }

    static buildAffinityCount(heatCounts: IBranchHeatCounts): IBranchAffinityCount {

        const objectRootSets = new Map<string, { rootPositions: readonly number[]; isPartial: boolean }>();

        heatCounts.objectCounts.forEach(objectCount => {
            if ( objectCount.status === 'counted' ) {
                objectRootSets.set(objectCount.objectApiName, { rootPositions: objectCount.rootPositions, isPartial: objectCount.isRootSetPartial });
            }
        });

        return { sampledRootCount: heatCounts.sampledRootCount, rootValueFields: heatCounts.rootValueFields, objectRootSets: objectRootSets };

    }

    // ONE LOAD IS HELD PER WINDOW; IT IS THIS TREE'S WHEN ITS WORKSPACE AND FOLDER ARE
    static isAdapterHoldingLoad(request: Pick<IBranchParentQueryRequest, 'panelState' | 'drawnTree'>): boolean {

        const heldUpdaterRecords = RecipeCockpitAdapterState.heldUpdaterRecords;

        return heldUpdaterRecords !== undefined
            && heldUpdaterRecords.workspaceRoot === request.panelState.workspaceRoot
            && heldUpdaterRecords.folderName === request.drawnTree.folderName;

    }

    /*
        RecordType.DeveloperName = '<value>' or <Picklist> = '<value>', the value's backslashes and
        quotes escaped so it stays inside its literal. A count made under the reader's own WHERE
        found the value among THOSE records, so that WHERE is kept, in brackets, before it. The
        text is then held to the checks the Adapter's own load puts a typed WHERE through, so what
        lands in step 1 is a WHERE it sends.
    */
    static buildWhereClause(drawnTree: IBranchHeatDrawnTree, rootObjectApiName: string, rootValueField: IBranchRootValueField,
                            value: string, countWhereClause = ''): { parentObjectApiName: string; whereClause: string } | { refusal: string } {

        const rootObject = RecipeCockpitBranchHeatQuery.listTreeObjects(drawnTree.objects).find(treeObject => treeObject.objectApiName === rootObjectApiName);

        if ( !rootObject ) {
            return { refusal: `${rootObjectApiName} is not an object of this tree.` };
        }

        const valueFieldPath = rootValueField.kind === 'recordType' ? 'RecordType.DeveloperName' : rootValueField.fieldApiName;
        const valueCondition = `${valueFieldPath} = '${value.replace(/[\\']/g, escapedCharacter => `\\${escapedCharacter}`)}'`;
        const countCondition = countWhereClause.trim().replace(/^where\s+/i, '').trim();
        const whereClause = countCondition ? `(${countCondition}) AND ${valueCondition}` : valueCondition;

        if ( whereClause.length > RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH ) {
            return { refusal: `the count's WHERE and the value together are longer than the ${RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH} characters the Adapter's WHERE takes.` };
        }

        // THE FIELD IS CHECKED AS A SELECTED FIELD TOO: A PICKLIST NAME THAT IS NOT AN API NAME REFUSES HERE
        const queryBuild = RecipeCockpitTreeUpdaterQuery.buildObjectQuery(rootObject, {
            objectApiName: rootObjectApiName,
            fieldApiNames: rootValueField.kind === 'picklist' ? [rootValueField.fieldApiName] : [],
            whereClause: whereClause
        });

        return 'refusal' in queryBuild
            ? { refusal: queryBuild.refusal }
            : { parentObjectApiName: rootObjectApiName, whereClause: whereClause };

    }

}
