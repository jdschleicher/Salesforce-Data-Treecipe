import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RecipeCockpitBranchCountFailureKind } from '../../RecipeCockpitBranchCountFailureKind';
import {
    BranchHeatBucketKey,
    RECIPE_COCKPIT_BRANCH_HEAT_BUCKETS,
    RECIPE_COCKPIT_BRANCH_HEAT_FAILED_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_FLOOR_NOTE,
    RECIPE_COCKPIT_BRANCH_HEAT_NOT_READABLE_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_NOT_UNDER_ROOT_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_FLOOR_NOTE,
    RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_SUFFIX,
    RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL,
    RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_TITLE
} from '../../RecipeCockpitBranchesConstants';
import { readBranchAffinityCount } from './BranchAffinityLine';
import type { BranchHeatObjectCount, FindBranchPermissionSet, IBranchHeat, ITreeBranchHeatMessage } from './BranchesTypes';

/*
    A record count on the Branches tab (#766): the host's counts read as untrusted, the bucket a
    count falls in, the Records cell of an object's row, and a branch's total. A row with no count
    yet has an empty cell. A failed count's cell says why by its kind (#798).
*/

const FAILURE_REASON_MAX_LENGTH = 300;

// THE LOOKUPS A FAILED COUNT NAMES, HELD TO WHAT ONE OBJECT CAN HAVE
const FOLLOWED_LOOKUPS_MAX_COUNT = 100;

// WHAT THE HOST POSTED, FIELD BY FIELD: ANYTHING THAT IS NOT A COUNT OF A NAMED OBJECT IS LEFT OUT. A Map, SO AN OBJECT NAMED __proto__ IS A KEY LIKE ANY OTHER
export function readBranchHeat(heatMessage: ITreeBranchHeatMessage, countedOrgPickerLabel: string): IBranchHeat {

    const countsByObjectApiName = new Map<string, BranchHeatObjectCount>();

    ( Array.isArray(heatMessage.objectCounts) ? heatMessage.objectCounts : [] ).forEach(function (postedCount: unknown) {

        const candidateCount = ( typeof postedCount === 'object' && postedCount !== null ? postedCount : {} ) as Record<string, unknown>;
        const objectApiName = candidateCount.objectApiName;

        if (typeof objectApiName !== 'string') { return; }

        if (candidateCount.status === 'counted' && typeof candidateCount.recordCount === 'number' && Number.isInteger(candidateCount.recordCount) && candidateCount.recordCount >= 0) {
            countsByObjectApiName.set(objectApiName, {
                status: 'counted', recordCount: candidateCount.recordCount,
                isUnderPartialSet: candidateCount.isUnderPartialSet === true, isUnderRootSample: candidateCount.isUnderRootSample === true
            });
        }
        if (candidateCount.status === 'failed') {
            const failureReason = String(candidateCount.failureReason || '').slice(0, FAILURE_REASON_MAX_LENGTH);
            const followedLookupFieldApiNames = ( Array.isArray(candidateCount.followedLookupFieldApiNames) ? candidateCount.followedLookupFieldApiNames : [] )
                .slice(0, FOLLOWED_LOOKUPS_MAX_COUNT)
                .filter(function (fieldApiName: unknown): fieldApiName is string { return typeof fieldApiName === 'string'; });
            countsByObjectApiName.set(objectApiName, {
                status: 'failed', failureReason: failureReason,
                failureKind: RecipeCockpitBranchCountFailureKind.classify(failureReason, followedLookupFieldApiNames),
                hiddenFieldApiName: RecipeCockpitBranchCountFailureKind.findNamedField(failureReason, followedLookupFieldApiNames)
            });
        }
        if (candidateCount.status === 'notUnderRoot') {
            countsByObjectApiName.set(objectApiName, { status: 'notUnderRoot' });
        }

    });

    return {
        orgLabel: typeof heatMessage.orgLabel === 'string' ? heatMessage.orgLabel : '',
        rootObjectApiName: typeof heatMessage.rootObjectApiName === 'string' ? heatMessage.rootObjectApiName : '',
        whereClause: typeof heatMessage.whereClause === 'string' ? heatMessage.whereClause : '',
        isRootSampled: heatMessage.isRootSampled === true,
        isEveryLinkedRecordCounted: heatMessage.isEveryLinkedRecordCounted === true,
        countsByObjectApiName: countsByObjectApiName,
        affinityCount: readBranchAffinityCount(heatMessage),
        countedOrgPickerLabel: countedOrgPickerLabel
    };

}

export function findBranchHeatBucket(recordCount: number): { key: BranchHeatBucketKey; label: string } {
    return RECIPE_COCKPIT_BRANCH_HEAT_BUCKETS.filter(function (heatBucket) { return recordCount >= heatBucket.atLeast; }).slice(-1)[0];
}

// 1234567 AS 1,234,567: THE SAME ON EVERY MACHINE, WHICH toLocaleString IS NOT
export function formatRecordCount(recordCount: number): string {
    return String(recordCount).replace(/\B(?=(\d{3})+$)/g, ',');
}

export function buildBranchHeatCell(heat: IBranchHeat | null, objectApiName: string, findPermissionSet: FindBranchPermissionSet): HTMLTableCellElement {

    const objectCount = heat ? heat.countsByObjectApiName.get(objectApiName) : undefined;

    if (!heat || !objectCount) { return createElement('td', 'treeBranchHeat'); }

    if (objectCount.status === 'failed') {
        return buildFailedCell(objectCount, heat.rootObjectApiName, objectApiName, findPermissionSet);
    }

    if (objectCount.status === 'notUnderRoot') {
        return createElement('td', 'treeBranchHeat muted', RECIPE_COCKPIT_BRANCH_HEAT_NOT_UNDER_ROOT_PREFIX + heat.rootObjectApiName);
    }

    const heatBucket = findBranchHeatBucket(objectCount.recordCount);
    const floorNote = objectCount.isUnderRootSample ? RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_FLOOR_NOTE : objectCount.isUnderPartialSet ? RECIPE_COCKPIT_BRANCH_HEAT_FLOOR_NOTE : '';
    const countText = formatRecordCount(objectCount.recordCount) + ( floorNote ? '+' : '' );
    const cellElement = createElement('td', 'treeBranchHeat treeBranchHeat-' + heatBucket.key, countText);

    cellElement.setAttribute('title', floorNote ? formatRecordCount(objectCount.recordCount) + ' ' + floorNote : heatBucket.label);
    return cellElement;

}

// THE ORG'S OWN REASON STAYS IN THE TITLE OF A TIMEOUT OR A REFUSED READ, WHOSE CELL SAYS WHAT TO DO INSTEAD
function buildFailedCell(failedCount: Extract<BranchHeatObjectCount, { status: 'failed' }>, rootObjectApiName: string, objectApiName: string,
                         findPermissionSet: FindBranchPermissionSet): HTMLTableCellElement {

    if (failedCount.failureKind === 'timeout') {
        const timedOutCell = createElement('td', 'treeBranchHeat treeBranchHeatFailed', RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_PREFIX + rootObjectApiName + RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_SUFFIX);
        timedOutCell.setAttribute('title', failedCount.failureReason);
        return timedOutCell;
    }

    if (failedCount.failureKind === 'permission') {
        const notReadableName = objectApiName + ( failedCount.hiddenFieldApiName ? '.' + failedCount.hiddenFieldApiName : '' );
        const notReadableCell = createElement('td', 'treeBranchHeat treeBranchHeatFailed');
        const findButton = createButton('secondary', 'treeBranchFindPermissionSet', RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL, 'compact');
        notReadableCell.appendChild(createElement('span', '', RECIPE_COCKPIT_BRANCH_HEAT_NOT_READABLE_PREFIX + notReadableName + ' '));
        notReadableCell.setAttribute('title', failedCount.failureReason);
        findButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL + ': ' + notReadableName);
        findButton.setAttribute('title', RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_TITLE);
        findButton.addEventListener('click', function () { findPermissionSet(objectApiName); });
        notReadableCell.appendChild(findButton);
        return notReadableCell;
    }

    return createElement('td', 'treeBranchHeat treeBranchHeatFailed', RECIPE_COCKPIT_BRANCH_HEAT_FAILED_PREFIX + failedCount.failureReason);

}

// A BRANCH'S HEADER: ITS RECORDS IN ALL, AND HOW MANY OF ITS COUNTED OBJECTS HOLD NONE; EMPTY UNTIL ONE OF ITS OBJECTS IS COUNTED
export function describeBranchHeat(heat: IBranchHeat | null, objectApiNames: readonly string[]): string {

    let recordTotal = 0;
    let countedObjectCount = 0;
    let emptyObjectCount = 0;
    let isFloor = false;

    objectApiNames.forEach(function (objectApiName) {
        const objectCount = heat ? heat.countsByObjectApiName.get(objectApiName) : undefined;
        if (!objectCount || objectCount.status !== 'counted') { return; }
        countedObjectCount++;
        recordTotal += objectCount.recordCount;
        emptyObjectCount += objectCount.recordCount === 0 ? 1 : 0;
        isFloor = isFloor || objectCount.isUnderPartialSet || objectCount.isUnderRootSample;
    });

    if (countedObjectCount === 0) { return ''; }

    return formatRecordCount(recordTotal) + ( isFloor ? '+' : '' ) + ( recordTotal === 1 && !isFloor ? ' record' : ' records' )
        + ' · ' + emptyObjectCount + ' of ' + objectApiNames.length + ( objectApiNames.length === 1 ? ' object empty' : ' objects empty' );

}
