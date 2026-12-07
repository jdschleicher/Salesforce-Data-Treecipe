import { createButton } from '../../../CockpitKit/panel/CockpitPanelElements';
import {
    RECIPE_COCKPIT_BRANCH_COUNT_FROM_HERE_LABEL,
    RECIPE_COCKPIT_BRANCH_COUNT_FROM_HERE_TITLE
} from '../../RecipeCockpitBranchesConstants';
import { runLocks } from '../RecipeCockpitRunLocks';
import type { IBranchCountRootView } from './BranchesTypes';

/*
    "Count from here" (#797), beside an object row's Mark shared or Mark not shared, in both the
    Shared objects section and the branch list: it posts the object's NAME, and the host counts
    with that object as the root. Disabled while a record count or a field count runs, as the
    main count button is.
*/
export function buildCountRootButton(objectApiName: string, countRootView: IBranchCountRootView): HTMLButtonElement {

    const countButton = createButton('secondary', 'treeBranchCountFrom', RECIPE_COCKPIT_BRANCH_COUNT_FROM_HERE_LABEL, 'compact');

    countButton.setAttribute('aria-label', RECIPE_COCKPIT_BRANCH_COUNT_FROM_HERE_LABEL + ': ' + objectApiName);
    countButton.setAttribute('title', RECIPE_COCKPIT_BRANCH_COUNT_FROM_HERE_TITLE);
    countButton.addEventListener('click', function () { countRootView.countFromHere(objectApiName); });
    countRootView.buttonsByObjectApiName.set(objectApiName, countButton);
    drawCountRootButton(countButton);
    return countButton;

}

export function drawCountRootButton(countButton: HTMLButtonElement): void {
    countButton.disabled = runLocks.isBranchHeatRunning || runLocks.branchFieldHeatRunningTreeKey !== null;
}
