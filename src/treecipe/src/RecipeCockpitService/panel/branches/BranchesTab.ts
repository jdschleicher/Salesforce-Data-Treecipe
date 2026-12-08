import { createElement, focusElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_BRANCHES_INTRO, RECIPE_COCKPIT_BRANCHES_READING_NOTE } from '../../RecipeCockpitBranchesConstants';
import { RecipeCockpitBranchAffinity } from '../../RecipeCockpitBranchAffinity';
import { RecipeCockpitTreeBranches } from '../../RecipeCockpitTreeBranches';
import { vscodeApi as cockpitVscodeApi } from '../RecipeCockpitPanelConnection';
import { renderedSequence, treeStates } from '../shell/PanelRender';
import { canCustomizeTree, openCustomTreecipeDialog } from '../treecipe/customTreecipe/CustomTreecipeDialog';
import { findSelectedDataOrgLabel } from '../treecipe/dataOrg/DataOrgPickerState';
import { drawBranchFieldHeatButton, readBranchFieldHeat } from './BranchFieldHeat';
import { buildBranchList, drawBranchList } from './BranchList';
import { drawCountRootButton } from './BranchCountRootButton';
import { buildBranchFieldEdit } from './BranchFieldEdit';
import type {
    BranchesPanelMessage,
    IBranchesTabState,
    IBranchesTreeState,
    IBranchCountRootView,
    IBranchFieldHeatView,
    IBranchFieldRowField,
    IBranchMarkButton,
    ITreeBranchChoicesMessage,
    ITreeBranchFieldHeatMessage,
    ITreeBranchHeatMessage
} from './BranchesTypes';
import { readBranchHeat } from './BranchHeatCell';
import { buildBranchHeatControls, drawBranchHeatControls } from './BranchHeatControls';
import { buildSharedObjectsSection, drawSharedObjects } from './SharedObjectsSection';

// THIS MODULE POSTS ONLY ITS OWN COMMANDS: THE TYPE HOLDS EVERY MESSAGE TO THEM
const vscodeApi: { postMessage(message: BranchesPanelMessage): void } = cockpitVscodeApi;

/*
    The Branches tab (#765), on every card with a folder: the tree's shared objects and the
    branches that hang off them, worked out here from the lookups the card already holds
    (RecipeCockpitTreeBranches) and the marks the host keeps for the tree. A mark posts the tree's
    KEY and the object's NAME; the host stores it and posts every mark back, and that answer
    redraws the tab. No org is asked until "Count records" is pressed (#766), which posts the
    tree's KEY and the reader's WHERE; the counts the host answers with are drawn on the same rows.
    What the counts say about each branch (#767) is worked out here with RecipeCockpitBranchAffinity
    whenever the counts or the marks change, so a mark needs no new count. A branch's field counts
    (#769) are asked for by its index once records are counted, and let go with those counts. An
    object row's "Count from here" (#797) posts the object's NAME; the host answers with the marks
    and the root it now counts under, then with the counts.
*/
export function buildBranchesTab(treeState: IBranchesTreeState, panelElement: HTMLElement): void {

    const sharedObjectsElement = buildSharedObjectsSection();
    const branchListElement = buildBranchList();
    const heatControls = buildBranchHeatControls(function (rootWhereClause) {
        vscodeApi.postMessage({ command: 'countBranchRecords', treeKey: treeState.tree.treeKey, rootWhereClause: rootWhereClause });
    });

    panelElement.appendChild(createElement('div', 'treeBranchesIntro muted', RECIPE_COCKPIT_BRANCHES_INTRO));
    panelElement.appendChild(heatControls.controlsElement);
    sharedObjectsElement.appendChild(createElement('div', 'treeBranchesNote muted', RECIPE_COCKPIT_BRANCHES_READING_NOTE));
    panelElement.appendChild(sharedObjectsElement);
    panelElement.appendChild(branchListElement);

    treeState.branchesTab = {
        sharedObjectsElement: sharedObjectsElement,
        branchListElement: branchListElement,
        heatControls: heatControls,
        sharedChoices: null,
        chosenCountRootObjectApiName: null,
        countRootButtonsByObjectApiName: new Map(),
        treeBranches: null,
        heat: null,
        branchAffinities: [],
        markedObjectApiName: null,
        fieldHeat: null,
        openFieldObjectApiNames: findOpenFieldObjectApiNames(treeState.tree.treeKey),
        fieldToggleButtonsByObjectApiName: new Map(),
        fieldHeatCountButtons: []
    };
    drawBranchHeatControls(heatControls, undefined, findSelectedDataOrgLabel(), null);

}

// ASKED EACH TIME THE TAB IS SELECTED; ONE SELECTED BEFORE THE MODEL WAS ACKNOWLEDGED (A RESTORE) ASKS ONCE IT IS
export function requestTreeBranchChoices(treeState: IBranchesTreeState): void {

    if (renderedSequence === null) {
        treeState.isBranchChoicesWanted = true;
        return;
    }

    treeState.isBranchChoicesWanted = false;
    vscodeApi.postMessage({ command: 'loadTreeBranchChoices', treeKey: treeState.tree.treeKey, renderSequence: renderedSequence });

}

// THE BRANCHES ARE WORKED OUT ONCE PER ANSWER, HERE, AND HANDED TO BOTH SECTIONS
export function renderTreeBranchChoices(choicesMessage: ITreeBranchChoicesMessage): void {

    const treeState = findDrawnTreeState(choicesMessage);
    const branchesTab = treeState ? treeState.branchesTab : undefined;
    if (!treeState || !branchesTab) { return; }

    const sharedChoices = {
        markedSharedObjectApiNames: readObjectApiNames(choicesMessage.markedSharedObjectApiNames),
        markedNotSharedObjectApiNames: readObjectApiNames(choicesMessage.markedNotSharedObjectApiNames)
    };
    const markedObjectApiName = branchesTab.markedObjectApiName;
    const countRootBefore = findCountRootObjectApiName(branchesTab);

    branchesTab.sharedChoices = sharedChoices;
    branchesTab.chosenCountRootObjectApiName = typeof choicesMessage.chosenCountRootObjectApiName === 'string' ? choicesMessage.chosenCountRootObjectApiName : null;
    branchesTab.treeBranches = RecipeCockpitTreeBranches.findBranches(treeState.tree.objects, sharedChoices);
    branchesTab.markedObjectApiName = null;

    // A WHERE TYPED FOR THE ROOT BEFORE WOULD BE SENT UNDER THE NEW ONE, WHICH SELDOM HAS ITS FIELDS (#797)
    if (countRootBefore !== undefined && countRootBefore !== findCountRootObjectApiName(branchesTab)) {
        branchesTab.heatControls.whereInputElement.value = '';
    }

    // COUNTS UNDER A ROOT THE MARKS OR "Count from here" MOVED ARE NOT COUNTS OF THIS VIEW (#766, #797)
    if (branchesTab.heat && branchesTab.heat.rootObjectApiName !== findCountRootObjectApiName(branchesTab)) {
        branchesTab.heat = null;
        branchesTab.fieldHeat = null;
    }
    deriveBranchAffinities(branchesTab);

    // A MARKED OBJECT'S ROW MOVES TO THE OTHER SECTION: A KEYBOARD READER STAYS ON IT RATHER THAN AT THE TOP OF THE PAGE
    drawBranchesTab(treeState, branchesTab)
        .filter(function (markButton) { return markButton.objectApiName === markedObjectApiName; })
        .forEach(function (markButton) { focusElement(markButton.buttonElement); });

}

// A COUNT'S ANSWER (#766), DRAWN ON THE ROWS ALREADY THERE; ONE THAT ARRIVES BEFORE THE TREE'S MARKS WAITS FOR THEM
export function renderTreeBranchHeat(heatMessage: ITreeBranchHeatMessage): void {

    const treeState = findDrawnTreeState(heatMessage);
    const branchesTab = treeState ? treeState.branchesTab : undefined;
    if (!treeState || !branchesTab) { return; }

    const heat = readBranchHeat(heatMessage, findSelectedDataOrgLabel());

    // COUNTED UNDER A ROOT THE READER'S MARKS HAVE SINCE MOVED: NOT COUNTS OF THE BRANCHES ON SCREEN
    if (branchesTab.treeBranches && heat.rootObjectApiName !== findCountRootObjectApiName(branchesTab)) { return; }

    branchesTab.heat = heat;
    // FIELD COUNTS READ UNDER EARLIER RECORD COUNTS ARE LET GO; THE HOST POSTS ANY STILL HELD UNDER THESE RIGHT AFTER THEM
    branchesTab.fieldHeat = null;
    deriveBranchAffinities(branchesTab);
    drawBranchesTab(treeState, branchesTab);

}

// A FIELD COUNT'S ANSWER (#769), DRAWN UNDER THE OBJECT ROWS ALREADY THERE; ONLY WHILE THE RECORD COUNTS IT WAS READ UNDER ARE ON SCREEN
export function renderTreeBranchFieldHeat(fieldHeatMessage: ITreeBranchFieldHeatMessage): void {

    const treeState = findDrawnTreeState(fieldHeatMessage);
    const branchesTab = treeState ? treeState.branchesTab : undefined;
    if (!treeState || !branchesTab || !branchesTab.heat) { return; }

    const fieldHeat = readBranchFieldHeat(fieldHeatMessage);
    if (fieldHeat.orgLabel !== branchesTab.heat.orgLabel) { return; }

    branchesTab.fieldHeat = fieldHeat;
    drawBranchesTab(treeState, branchesTab);

}

// A FIELD COUNT STARTING OR ENDING: EVERY COUNT BUTTON IS DRAWN AGAIN IN PLACE, AS A RECORD COUNT'S ARE
export function drawBranchFieldHeatState(): void {
    drawBranchHeat();
}

/*
    Every Branches tab's count button and counts, redrawn when a count starts or ends and when the
    Target Org Manager selection is drawn: the button names the org, and counts that arrived under
    another org's label are another org's, so they are let go.
*/
export function drawBranchHeat(): void {

    const orgPickerLabel = findSelectedDataOrgLabel();

    treeStates.forEach(function (treeState: IBranchesTreeState) {

        const branchesTab = treeState.branchesTab;
        if (!branchesTab) { return; }

        if (branchesTab.heat && orgPickerLabel && branchesTab.heat.countedOrgPickerLabel && orgPickerLabel !== branchesTab.heat.countedOrgPickerLabel) {
            branchesTab.heat = null;
            branchesTab.fieldHeat = null;
            deriveBranchAffinities(branchesTab);
            drawBranchesTab(treeState, branchesTab);
            return;
        }

        drawBranchHeatControls(branchesTab.heatControls, findCountRootObjectApiName(branchesTab), orgPickerLabel, branchesTab.heat);
        drawFieldHeatCountButtons(treeState, branchesTab);
        branchesTab.countRootButtonsByObjectApiName.forEach(drawCountRootButton);

    });

}

function drawFieldHeatCountButtons(treeState: IBranchesTreeState, branchesTab: IBranchesTabState): void {
    branchesTab.fieldHeatCountButtons.forEach(function (countButton) { drawBranchFieldHeatButton(countButton, treeState.tree.treeKey, branchesTab.heat !== null); });
}

function drawBranchesTab(treeState: IBranchesTreeState, branchesTab: IBranchesTabState): IBranchMarkButton[] {

    const treeKey = treeState.tree.treeKey;
    const markObjectShared = function (objectApiName: string, isShared: boolean) {
        branchesTab.markedObjectApiName = objectApiName;
        vscodeApi.postMessage({ command: 'setBranchObjectShared', treeKey: treeKey, objectApiName: objectApiName, shared: isShared });
    };

    // THE OBJECT'S NAME ONLY: THE HOST FINDS ITS LOOKUPS, ITS FAILURE AND THE ORG IN THE COUNT IT HOLDS (#798)
    const findPermissionSet = function (objectApiName: string) {
        vscodeApi.postMessage({ command: 'findBranchPermissionSet', treeKey: treeKey, objectApiName: objectApiName });
    };

    const useParentQuery = function (valueFieldIndex: number, valueIndex: number) {
        vscodeApi.postMessage({ command: 'useBranchParentQuery', treeKey: treeKey, valueFieldIndex: valueFieldIndex, valueIndex: valueIndex });
    };

    // THE MODAL POSTS THE INDEX ITSELF, WITH ITS OWN PREVIEW SEQUENCE; ONLY A CARD WITH ITS OWN RECIPE FILE HAS THE BUTTON, AS ON THE CARD (#768)
    const cardTreeState = treeStates.find(function (candidateTreeState) { return candidateTreeState.tree.treeKey === treeKey; });
    const customizeFromBranch = cardTreeState && canCustomizeTree(cardTreeState.tree) ? function (branchIndex: number, openerElement: HTMLElement) {
        // A MARK NOT YET ANSWERED RENUMBERS THE BRANCHES ON THE HOST: THE INDEX DRAWN HERE WOULD NAME ANOTHER BRANCH, OR NONE
        if (branchesTab.markedObjectApiName !== null) { return; }
        openCustomTreecipeDialog(cardTreeState, openerElement, branchIndex);
    } : null;

    // EVERY ROW IS DRAWN AGAIN: A KEYBOARD READER ON A "Count from here" STAYS ON ITS OBJECT'S NEW BUTTON (#797)
    const focusedCountRootObjectApiName = [...branchesTab.countRootButtonsByObjectApiName]
        .filter(function ([, countButton]) { return countButton === document.activeElement; })
        .map(function ([objectApiName]) { return objectApiName; })[0];
    const countRootView: IBranchCountRootView = {
        countFromHere: function (objectApiName: string) {
            vscodeApi.postMessage({ command: 'countBranchRecordsFrom', treeKey: treeKey, objectApiName: objectApiName });
        },
        buttonsByObjectApiName: new Map()
    };
    branchesTab.countRootButtonsByObjectApiName = countRootView.buttonsByObjectApiName;

    // A BRANCH'S INDEX, AS "Customize from this branch" POSTS IT; NOT WHILE A MARK AWAITS ITS ANSWER, FOR THE SAME REASON
    const fieldHeatView: IBranchFieldHeatView = {
        fieldHeat: branchesTab.fieldHeat,
        listFields: function (objectApiName) { return listCardFields(treeState, objectApiName); },
        buildFieldEditButtons: buildBranchFieldEdit(treeKey).buildEditButtons,
        openObjectApiNames: branchesTab.openFieldObjectApiNames,
        toggleButtonsByObjectApiName: new Map(),
        countButtons: [],
        countFieldValues: branchesTab.heat ? function (branchIndex: number) {
            if (branchesTab.markedObjectApiName !== null) { return; }
            vscodeApi.postMessage({ command: 'countBranchFieldValues', treeKey: treeKey, branchIndex: branchIndex });
        } : null
    };
    // AN OPENED OR CLOSED FIELD LIST REDRAWS THE TAB: A KEYBOARD READER STAYS ON THE OBJECT'S DISCLOSURE
    const redraw = function (toggledObjectApiName: string) {
        drawBranchesTab(treeState, branchesTab);
        focusElement(branchesTab.fieldToggleButtonsByObjectApiName.get(toggledObjectApiName) || null);
    };
    branchesTab.fieldToggleButtonsByObjectApiName = fieldHeatView.toggleButtonsByObjectApiName;
    branchesTab.fieldHeatCountButtons = fieldHeatView.countButtons;

    drawBranchHeatControls(branchesTab.heatControls, findCountRootObjectApiName(branchesTab), findSelectedDataOrgLabel(), branchesTab.heat);

    if (!branchesTab.treeBranches) { return []; }

    const markButtons = drawSharedObjects(branchesTab.sharedObjectsElement, branchesTab.treeBranches, branchesTab.heat, markObjectShared, countRootView, findPermissionSet)
        .concat(drawBranchList(branchesTab.branchListElement, treeKey, branchesTab.treeBranches, branchesTab.heat, branchesTab.branchAffinities,
            markObjectShared, useParentQuery, customizeFromBranch, fieldHeatView, redraw, countRootView, findPermissionSet));

    if (focusedCountRootObjectApiName !== undefined) {
        focusElement(countRootView.buttonsByObjectApiName.get(focusedCountRootObjectApiName) || null);
    }
    return markButtons;

}

// ONCE PER COUNT AND PER ANSWER OF MARKS, NEVER PER DRAW: THE HOST APPLIES THE SAME RULE WHEN A VALUE IS HANDED TO THE ADAPTER
function deriveBranchAffinities(branchesTab: IBranchesTabState): void {
    branchesTab.branchAffinities = branchesTab.heat && branchesTab.treeBranches
        ? RecipeCockpitBranchAffinity.describeTreeBranches(branchesTab.treeBranches, branchesTab.heat.affinityCount)
        : [];
}

// THE ROOT THE HOST WILL COUNT UNDER, BY THE SAME RULE, READ FROM THE BRANCHES ALREADY WORKED OUT AND THE ROOT THE READER CHOSE; UNKNOWN UNTIL THE TREE'S MARKS ARE READ
function findCountRootObjectApiName(branchesTab: IBranchesTabState): string | undefined {
    return branchesTab.treeBranches
        ? RecipeCockpitTreeBranches.findCountRootOfBranches(branchesTab.treeBranches, branchesTab.chosenCountRootObjectApiName ?? undefined)
        : undefined;
}

// THE CARD AN ANSWER NAMES, ONLY ON THE MODEL IT WAS POSTED FOR
function findDrawnTreeState(hostMessage: { renderSequence: unknown; treeKey: unknown }): IBranchesTreeState | undefined {

    if (renderedSequence === null || hostMessage.renderSequence !== renderedSequence) { return undefined; }

    return treeStates.find(function (candidateTreeState: IBranchesTreeState) { return candidateTreeState.tree.treeKey === hostMessage.treeKey; });

}

/*
    The objects whose field rows the reader opened, per tree: kept when a new model redraws the
    tab, as a Save in a field row's ✎ does (#808), so the rows stay open while the held counts are
    posted again.
*/
const openFieldObjectApiNamesByTreeKey = new Map<string, Set<string>>();

function findOpenFieldObjectApiNames(treeKey: string): Set<string> {
    const openFieldObjectApiNames = openFieldObjectApiNamesByTreeKey.get(treeKey) || new Set<string>();
    openFieldObjectApiNamesByTreeKey.set(treeKey, openFieldObjectApiNames);
    return openFieldObjectApiNames;
}

// THE FIELDS THE CARD DRAWS FOR AN OBJECT, IN THE CARD'S ORDER: THE FIELD ROWS OF A FIELD COUNT
function listCardFields(treeState: IBranchesTreeState, objectApiName: string): IBranchFieldRowField[] {
    const objectState = ( treeState.objectStates || [] ).find(function (candidateState) { return candidateState.object.objectApiName === objectApiName; });
    return objectState ? objectState.object.fields : [];
}

function readObjectApiNames(postedNames: unknown): string[] {
    return Array.isArray(postedNames) ? postedNames.filter(function (postedName): postedName is string { return typeof postedName === 'string'; }) : [];
}
