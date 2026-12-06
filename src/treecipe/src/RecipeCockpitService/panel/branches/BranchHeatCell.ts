import { createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    BranchHeatBucketKey,
    RECIPE_COCKPIT_BRANCH_HEAT_BUCKETS,
    RECIPE_COCKPIT_BRANCH_HEAT_FAILED_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_FLOOR_NOTE,
    RECIPE_COCKPIT_BRANCH_HEAT_NOT_UNDER_ROOT_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_FLOOR_NOTE
} from '../../RecipeCockpitBranchesConstants';
import { readBranchAffinityCount } from './BranchAffinityLine';
import type { BranchHeatObjectCount, IBranchHeat, ITreeBranchHeatMessage } from './BranchesTypes';

/*
    A record count on the Branches tab (#766): the host's counts read as untrusted, the bucket a
    count falls in, the Records cell of an object's row, and a branch's total. A row with no count
    yet has an empty cell.
*/

const FAILURE_REASON_MAX_LENGTH = 300;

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
            countsByObjectApiName.set(objectApiName, { status: 'failed', failureReason: String(candidateCount.failureReason || '').slice(0, FAILURE_REASON_MAX_LENGTH) });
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

export function buildBranchHeatCell(heat: IBranchHeat | null, objectApiName: string): HTMLTableCellElement {

    const objectCount = heat ? heat.countsByObjectApiName.get(objectApiName) : undefined;

    if (!heat || !objectCount) { return createElement('td', 'treeBranchHeat'); }

    if (objectCount.status === 'failed') {
        return createElement('td', 'treeBranchHeat treeBranchHeatFailed', RECIPE_COCKPIT_BRANCH_HEAT_FAILED_PREFIX + objectCount.failureReason);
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
