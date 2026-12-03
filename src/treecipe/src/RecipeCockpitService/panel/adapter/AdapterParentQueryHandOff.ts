import { focusElement } from '../../../CockpitKit/panel/CockpitPanelElements';
import { renderedSequence, treeStates } from '../shell/PanelRender';
import { selectTreeTab } from '../treecipe/card/TreeCardTabs';
import { fillUpdaterParentStep } from './AdapterTab';
import type { IAdapterTreeState } from './AdapterTypes';

// WHAT THE HOST POSTS (IRecipeCockpitBranchParentQueryMessage), READ AS UNTRUSTED
export interface IBranchParentQueryMessage {
    renderSequence: unknown;
    treeKey: unknown;
    parentObjectApiName?: unknown;
    whereClause?: unknown;
}

/*
    A parent query handed over from the Branches tab (#767): the Treecipe Adapter of the card it
    names opens on step 1 with the parent object and WHERE filled in, the WHERE focused so the
    reader sees what arrived. Nothing is posted, and nothing is loaded until Load is pressed there.
    Drawn only on the model the host posted it for.
*/
export function renderBranchParentQuery(parentQueryMessage: IBranchParentQueryMessage): void {

    const { parentObjectApiName, whereClause } = parentQueryMessage;

    if (renderedSequence === null || parentQueryMessage.renderSequence !== renderedSequence
            || typeof parentObjectApiName !== 'string' || typeof whereClause !== 'string') { return; }

    const treeState = treeStates.find(function (candidateTreeState: IAdapterTreeState) { return candidateTreeState.tree.treeKey === parentQueryMessage.treeKey; });
    if (!treeState) { return; }

    fillUpdaterParentStep(treeState, parentObjectApiName, whereClause);
    selectTreeTab(treeState, 'updater', true);
    focusElement(treeState.updaterParentWhereInputElement);

}
