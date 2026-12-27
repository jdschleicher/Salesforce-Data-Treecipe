import { createButton, setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_TITLE,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETING_LABEL,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_HELD_REASON,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_RUNNING_LABEL,
    RECIPE_COCKPIT_ADAPTER_TEST_RUN_TITLE
} from '../../RecipeCockpitAdapterConstants';
import { hasOwnKey } from '../RecipeCockpitOwnKey';
import { vscodeApi as cockpitVscodeApi } from '../RecipeCockpitPanelConnection';
import { pluralize } from '../RecipeCockpitPanelShared';
import { runLocks } from '../RecipeCockpitRunLocks';
import { renderedSequence } from '../shell/PanelRender';
import { drawUpdaterLoadButtons } from './AdapterLoadAndUpdate';
import type { AdapterPanelMessage, IAdapterTestRecordsMessage, IAdapterTestRunState } from './AdapterTypes';

// THIS MODULE POSTS ONLY ITS OWN COMMAND: THE TEST RUN ITSELF IS POSTED BY THE GENERATE VIEW, WHOSE TICKS AND PARENTS IT SENDS
const vscodeApi: { postMessage(message: AdapterPanelMessage): void } = cockpitVscodeApi;

/*
    "Test run" and "Delete test records" on an object's Generate new records view (#860). Test run
    posts what Generate records would, so the view hands in how to post it. The test records are
    the host's: this module is told only how many of an object's are still in the org, which is
    what shows Delete test records and holds Test run until they are deleted.
*/

// HOW MANY TEST RECORDS OF EACH OBJECT THE ORG STILL HOLDS, BY TREE AND OBJECT. THEY OUTLIVE A LOAD AND A REDRAWN MODEL, SO THEY ARE NOT A TREE STATE'S
let testRecordCountsByKey: Record<string, number> = Object.create(null);

const buildTestRecordsKey = (treeKey: string, objectApiName: string): string => treeKey + '\n' + objectApiName;

function readTestRecordCount(treeKey: string, objectApiName: string): number {
    const testRecordsKey = buildTestRecordsKey(treeKey, objectApiName);
    return hasOwnKey(testRecordCountsByKey, testRecordsKey) ? testRecordCountsByKey[testRecordsKey] : 0;
}

export function buildTestRunButtons(treeKey: string, objectApiName: string, requestTestRun: () => void): IAdapterTestRunState {

    const testRunElement = createButton('secondary', 'updaterNewRecordsTestRun', RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL, 'compact');
    const deleteElement = createButton('secondary', 'updaterNewRecordsDeleteTest hidden', RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL, 'compact');
    testRunElement.addEventListener('click', requestTestRun);
    deleteElement.addEventListener('click', function () {
        if (renderedSequence === null || runLocks.updaterLoadRunningTreeKey !== null || readTestRecordCount(treeKey, objectApiName) === 0) { return; }
        runLocks.updaterLoadRunningTreeKey = treeKey;
        runLocks.updaterRunKind = 'deleteTestNew';
        runLocks.updaterNewRecordsObjectApiName = objectApiName;
        drawUpdaterLoadButtons();
        vscodeApi.postMessage({ command: 'deleteAdapterTestRecords', treeKey: treeKey, renderSequence: renderedSequence, objectApiName: objectApiName });
    });

    return { treeKey: treeKey, objectApiName: objectApiName, testRunElement: testRunElement, deleteElement: deleteElement };

}

// WHY Test run IS OFF, OR '': WHATEVER HOLDS Generate records, THEN TEST RECORDS OF THIS OBJECT STILL IN THE ORG
export function findTestRunReason(testRunState: IAdapterTestRunState, generateReason: string): string {
    if (generateReason !== '') { return generateReason; }
    return readTestRecordCount(testRunState.treeKey, testRunState.objectApiName) > 0 ? 'Not yet: ' + RECIPE_COCKPIT_ADAPTER_TEST_RUN_HELD_REASON : '';
}

export function drawTestRunButtons(testRunState: IAdapterTestRunState, generateReason: string): void {

    const { treeKey, objectApiName, testRunElement, deleteElement } = testRunState;
    const isThisObjectRunning = runLocks.updaterLoadRunningTreeKey === treeKey && runLocks.updaterNewRecordsObjectApiName === objectApiName;
    const testRunReason = findTestRunReason(testRunState, generateReason);
    const testRecordCount = readTestRecordCount(treeKey, objectApiName);
    const busyReason = runLocks.updaterLoadRunningTreeKey !== null ? generateReason : '';

    testRunElement.textContent = isThisObjectRunning && runLocks.updaterRunKind === 'testRunNew' ? RECIPE_COCKPIT_ADAPTER_TEST_RUN_RUNNING_LABEL : RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL;
    testRunElement.setAttribute('aria-label', RECIPE_COCKPIT_ADAPTER_TEST_RUN_LABEL + ' of ' + objectApiName);
    testRunElement.disabled = testRunReason !== '';
    testRunElement.setAttribute('title', testRunReason || RECIPE_COCKPIT_ADAPTER_TEST_RUN_TITLE);

    setShown(deleteElement, testRecordCount > 0);
    deleteElement.textContent = isThisObjectRunning && runLocks.updaterRunKind === 'deleteTestNew'
        ? RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETING_LABEL
        : RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL + ' (' + testRecordCount + ')';
    deleteElement.setAttribute('aria-label', RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_LABEL + ' of ' + objectApiName + ': ' + pluralize(testRecordCount, 'record', 'records'));
    deleteElement.disabled = runLocks.updaterLoadRunningTreeKey !== null;
    deleteElement.setAttribute('title', busyReason || RECIPE_COCKPIT_ADAPTER_TEST_RUN_DELETE_TITLE);

}

// THE HOST'S LIST, WHOLE, READ AS UNTRUSTED: AN ENTRY WITH NO TREE, NO OBJECT OR NO WHOLE COUNT ABOVE ZERO IS DROPPED, AND AN OBJECT LEFT OUT HAS NONE
export function renderAdapterTestRecords(testRecordsMessage: IAdapterTestRecordsMessage): void {

    const candidateEntries: unknown[] = Array.isArray(testRecordsMessage.testRecords) ? testRecordsMessage.testRecords : [];
    testRecordCountsByKey = Object.create(null);
    candidateEntries.forEach(function (candidateEntry) {
        const entryRecord = (candidateEntry && typeof candidateEntry === 'object' ? candidateEntry : {}) as Record<string, unknown>;
        const recordCount = entryRecord.recordCount;
        if (typeof entryRecord.treeKey === 'string' && typeof entryRecord.objectApiName === 'string' && typeof recordCount === 'number' && Number.isSafeInteger(recordCount) && recordCount > 0) {
            testRecordCountsByKey[buildTestRecordsKey(entryRecord.treeKey, entryRecord.objectApiName)] = recordCount;
        }
    });
    drawUpdaterLoadButtons();

}
