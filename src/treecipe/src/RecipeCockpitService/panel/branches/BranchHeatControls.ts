import { createButton, createElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH } from '../../RecipeCockpitAdapterConstants';
import {
    RECIPE_COCKPIT_BRANCH_HEAT_COUNT_IN_ORG_LABEL,
    RECIPE_COCKPIT_BRANCH_HEAT_COUNT_NO_ORG_LABEL,
    RECIPE_COCKPIT_BRANCH_HEAT_COUNT_TITLE,
    RECIPE_COCKPIT_BRANCH_HEAT_COUNTING_LABEL,
    RECIPE_COCKPIT_BRANCH_HEAT_GROUP_LABEL,
    RECIPE_COCKPIT_BRANCH_HEAT_LINKED_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_LINKED_SAMPLE_PREFIX,
    RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE,
    RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_SIZE_TEXT,
    RECIPE_COCKPIT_BRANCH_HEAT_WHERE_LABEL
} from '../../RecipeCockpitBranchesConstants';
import { runLocks } from '../RecipeCockpitRunLocks';
import type { IBranchHeat, IBranchHeatControls } from './BranchesTypes';
import { formatRecordCount } from './BranchHeatCell';

/*
    "Count records in <org>" (#766), above the Branches tab's lists: the button, the optional WHERE
    for the root object, and the line that says what the counts on screen were read from. The
    button posts the tree's KEY and the WHERE; the host names the root and the org.
*/
export function buildBranchHeatControls(countRecords: (rootWhereClause: string) => void): IBranchHeatControls {

    const controlsElement = createElement('div', 'treeBranchHeatControls');
    const whereInputElement = createElement('input', 'treeBranchHeatWhere');
    const countButton = createButton('secondary', 'treeBranchHeatCount', RECIPE_COCKPIT_BRANCH_HEAT_COUNT_NO_ORG_LABEL);
    const sampleElement = createElement('div', 'treeBranchHeatSample muted', RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE);
    const rowElement = createElement('div', 'treeBranchHeatRow');

    controlsElement.setAttribute('role', 'group');
    controlsElement.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_HEAT_GROUP_LABEL);
    whereInputElement.setAttribute('type', 'text');
    whereInputElement.setAttribute('maxlength', String(RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH));
    countButton.setAttribute('title', RECIPE_COCKPIT_BRANCH_HEAT_COUNT_TITLE);
    countButton.addEventListener('click', function () { countRecords(String(whereInputElement.value || '')); });

    rowElement.appendChild(whereInputElement);
    rowElement.appendChild(countButton);
    controlsElement.appendChild(rowElement);
    controlsElement.appendChild(sampleElement);

    return { controlsElement: controlsElement, whereInputElement: whereInputElement, countButton: countButton, sampleElement: sampleElement };

}

/*
    The button names the org chosen in Target Org Manager, and is disabled while a count runs in
    this window -- a record count or a branch's field count (#769) -- or the tree has no root to
    count under yet. The WHERE box names the root object.
*/
export function drawBranchHeatControls(heatControls: IBranchHeatControls, rootObjectApiName: string | undefined, orgPickerLabel: string, heat: IBranchHeat | null): void {

    const whereLabel = RECIPE_COCKPIT_BRANCH_HEAT_WHERE_LABEL + ( rootObjectApiName || '' );

    heatControls.whereInputElement.setAttribute('placeholder', whereLabel);
    heatControls.whereInputElement.setAttribute('aria-label', whereLabel);
    heatControls.countButton.textContent = runLocks.isBranchHeatRunning ? RECIPE_COCKPIT_BRANCH_HEAT_COUNTING_LABEL
        : orgPickerLabel ? RECIPE_COCKPIT_BRANCH_HEAT_COUNT_IN_ORG_LABEL + orgPickerLabel
        : RECIPE_COCKPIT_BRANCH_HEAT_COUNT_NO_ORG_LABEL;
    heatControls.countButton.disabled = runLocks.isBranchHeatRunning || runLocks.branchFieldHeatRunningTreeKey !== null || rootObjectApiName === undefined;
    heatControls.sampleElement.textContent = heat ? describeBranchHeatSample(heat) : RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE;

}

// WHAT THE COUNTS ON SCREEN WERE READ FROM: THE ORG, AND EVERY LINKED RECORD OR THE ROOT RECORDS THEY ARE UNDER, AND WHETHER THOSE ARE A SAMPLE
function describeBranchHeatSample(heat: IBranchHeat): string {

    if (heat.isEveryLinkedRecordCounted) {
        return 'Counted in ' + heat.orgLabel + ': ' + RECIPE_COCKPIT_BRANCH_HEAT_LINKED_PREFIX + heat.rootObjectApiName + '.'
            + ( heat.isRootSampled
                ? RECIPE_COCKPIT_BRANCH_HEAT_LINKED_SAMPLE_PREFIX + RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_SIZE_TEXT + ' newest ' + heat.rootObjectApiName + ' records.'
                : '' );
    }

    const rootCount = heat.countsByObjectApiName.get(heat.rootObjectApiName);
    const rootRecordCount = rootCount && rootCount.status === 'counted' ? rootCount.recordCount : 0;
    const whereText = heat.whereClause.trim() ? ' matching WHERE ' + heat.whereClause.trim() : '';
    const rootText = heat.isRootSampled
        ? 'A sample: the ' + RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_SIZE_TEXT + ' newest ' + heat.rootObjectApiName + ' records' + whereText + '. The org holds more.'
        : 'Every ' + heat.rootObjectApiName + ' record' + whereText + ': ' + formatRecordCount(rootRecordCount) + '.';

    return 'Counted in ' + heat.orgLabel + ', under ' + rootText.charAt(0).toLowerCase() + rootText.slice(1);

}
