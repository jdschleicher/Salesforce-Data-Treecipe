import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import type { IBranchAffinity, IBranchAffinityCount, IBranchRootValueField } from '../../RecipeCockpitBranchAffinity';
import {
    RECIPE_COCKPIT_BRANCH_AFFINITY_AT_LEAST,
    RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL,
    RECIPE_COCKPIT_BRANCH_AFFINITY_HAVE_VALUE_TEXT,
    RECIPE_COCKPIT_BRANCH_AFFINITY_NO_VALUE_NOTE,
    RECIPE_COCKPIT_BRANCH_AFFINITY_PARTIAL_NOTE,
    RECIPE_COCKPIT_BRANCH_AFFINITY_RECORD_TYPE_LABEL,
    RECIPE_COCKPIT_BRANCH_AFFINITY_SAMPLED_TEXT,
    RECIPE_COCKPIT_BRANCH_AFFINITY_SHARED_SUFFIX,
    RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE,
    RECIPE_COCKPIT_BRANCH_AFFINITY_TRAVELS_WITH_PREFIX,
    RECIPE_COCKPIT_BRANCH_AFFINITY_UNDER_PREFIX,
    RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL,
    RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_TITLE
} from '../../RecipeCockpitBranchesConstants';
import type { IBranchHeat, ITreeBranchHeatMessage, UseBranchParentQuery } from './BranchesTypes';

/*
    What a record count says about a branch (#767), drawn under the branch's header: how many of
    the root records counted it holds data under, the branches that travel with it, and the record
    type or picklist value that explains it, with the button that hands the value to the Treecipe
    Adapter. The rule is RecipeCockpitBranchAffinity; this module reads the count's root records as
    untrusted and draws the answer.
*/

// THE MOST ROOT RECORDS A COUNT SAMPLES IS 200; ANYTHING PAST THESE BOUNDS IS NOT A COUNT THE HOST SENDS
const SAMPLED_ROOT_COUNT_MAX = 1000;
const ROOT_VALUE_FIELD_MAX = 50;
const ROOT_VALUE_MAX = 1000;
const ROOT_VALUE_TEXT_MAX_LENGTH = 255;

// THE HOST'S COUNT AS THE RULE READS IT, FIELD BY FIELD. A VALUE OR POSITION THAT IS NOT ONE IS LEFT OUT; A FIELD KEEPS ITS PLACE, SINCE ITS INDEX IS WHAT THE BUTTON POSTS
export function readBranchAffinityCount(heatMessage: ITreeBranchHeatMessage): IBranchAffinityCount {

    const sampledRootCount = typeof heatMessage.sampledRootCount === 'number' && Number.isInteger(heatMessage.sampledRootCount)
        ? Math.min(Math.max(heatMessage.sampledRootCount, 0), SAMPLED_ROOT_COUNT_MAX) : 0;
    const readRootPositions = function (postedPositions: unknown): number[] {
        return ( Array.isArray(postedPositions) ? postedPositions.slice(0, SAMPLED_ROOT_COUNT_MAX) : [] )
            .filter(function (postedPosition): postedPosition is number {
                return typeof postedPosition === 'number' && Number.isInteger(postedPosition) && postedPosition >= 0 && postedPosition < sampledRootCount;
            });
    };
    const asRecord = function (postedValue: unknown): Record<string, unknown> {
        return ( typeof postedValue === 'object' && postedValue !== null ? postedValue : {} ) as Record<string, unknown>;
    };
    const objectRootSets = new Map<string, { rootPositions: number[]; isPartial: boolean }>();

    ( Array.isArray(heatMessage.objectCounts) ? heatMessage.objectCounts : [] ).forEach(function (postedCount: unknown) {
        const candidateCount = asRecord(postedCount);
        if (typeof candidateCount.objectApiName !== 'string' || candidateCount.status !== 'counted') { return; }
        objectRootSets.set(candidateCount.objectApiName, { rootPositions: readRootPositions(candidateCount.rootPositions), isPartial: candidateCount.isRootSetPartial === true });
    });

    const rootValueFields: IBranchRootValueField[] = ( Array.isArray(heatMessage.rootValueFields) ? heatMessage.rootValueFields.slice(0, ROOT_VALUE_FIELD_MAX) : [] )
        .map(function (postedField: unknown) {
            const candidateField = asRecord(postedField);
            return {
                kind: candidateField.kind === 'recordType' ? 'recordType' as const : 'picklist' as const,
                fieldApiName: typeof candidateField.fieldApiName === 'string' ? candidateField.fieldApiName.slice(0, ROOT_VALUE_TEXT_MAX_LENGTH) : '',
                // A VALUE KEEPS ITS PLACE TOO: ONE THAT IS NOT TEXT IS READ AS HELD BY NO RECORD, SO IT EXPLAINS NOTHING
                values: ( Array.isArray(candidateField.values) ? candidateField.values.slice(0, ROOT_VALUE_MAX) : [] ).map(function (postedValue: unknown) {
                    const candidateValue = asRecord(postedValue);
                    return typeof candidateValue.value === 'string'
                        ? { value: candidateValue.value.slice(0, ROOT_VALUE_TEXT_MAX_LENGTH), rootPositions: readRootPositions(candidateValue.rootPositions) }
                        : { value: '', rootPositions: [] };
                })
            };
        });

    return { sampledRootCount: sampledRootCount, rootValueFields: rootValueFields, objectRootSets: objectRootSets };

}

// EMPTY UNTIL A COUNT SAYS SOMETHING ABOUT THE BRANCH
export function buildBranchAffinityLine(heat: IBranchHeat | null, branchAffinity: IBranchAffinity | undefined, useParentQuery: UseBranchParentQuery): HTMLElement {

    const lineElement = createElement('div', 'treeBranchAffinity muted');

    if (!heat || !branchAffinity) { return lineElement; }

    lineElement.setAttribute('role', 'group');
    lineElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL + ' ' + branchAffinity.branchName);
    lineElement.appendChild(createElement('span', 'treeBranchAffinityUnder', RECIPE_COCKPIT_BRANCH_AFFINITY_UNDER_PREFIX
        + ( branchAffinity.isPartial ? RECIPE_COCKPIT_BRANCH_AFFINITY_AT_LEAST : '' )
        + branchAffinity.rootRecordCount + ' of ' + heat.affinityCount.sampledRootCount + ' '
        + ( heat.isRootSampled ? RECIPE_COCKPIT_BRANCH_AFFINITY_SAMPLED_TEXT : '' ) + heat.rootObjectApiName
        + ( heat.affinityCount.sampledRootCount === 1 ? ' record.' : ' records.' )));

    if (branchAffinity.isTooFew) {
        lineElement.appendChild(createElement('span', 'treeBranchAffinityTooFew', RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE));
        return lineElement;
    }

    if (branchAffinity.isPartial) {
        lineElement.appendChild(createElement('span', 'treeBranchAffinityPartial', RECIPE_COCKPIT_BRANCH_AFFINITY_PARTIAL_NOTE));
        return lineElement;
    }

    if (branchAffinity.travelsWith.length > 0) {
        lineElement.appendChild(createElement('span', 'treeBranchAffinityTravels', RECIPE_COCKPIT_BRANCH_AFFINITY_TRAVELS_WITH_PREFIX
            + branchAffinity.travelsWith.map(function (otherBranch) {
                return otherBranch.branchName + ' (' + otherBranch.sharedPercent + RECIPE_COCKPIT_BRANCH_AFFINITY_SHARED_SUFFIX + ')';
            }).join(', ') + '.'));
    }

    const explainingValue = branchAffinity.explainingValue;

    if (!explainingValue) {
        lineElement.appendChild(createElement('span', 'treeBranchAffinityValue', RECIPE_COCKPIT_BRANCH_AFFINITY_NO_VALUE_NOTE));
    } else {
        const valueFieldLabel = explainingValue.kind === 'recordType' ? RECIPE_COCKPIT_BRANCH_AFFINITY_RECORD_TYPE_LABEL : explainingValue.fieldApiName;
        const valueText = valueFieldLabel + ' = ' + explainingValue.value;
        const useButton = createButton('secondary', 'treeBranchUseParentQuery', RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL, 'compact');

        lineElement.appendChild(createElement('span', 'treeBranchAffinityValue', explainingValue.sharePercent + RECIPE_COCKPIT_BRANCH_AFFINITY_HAVE_VALUE_TEXT + valueText + '.'));
        useButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL + ': ' + valueText);
        useButton.setAttribute('title', RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_TITLE);
        useButton.addEventListener('click', function () { useParentQuery(explainingValue.valueFieldIndex, explainingValue.valueIndex); });
        lineElement.appendChild(useButton);
    }

    return lineElement;

}
