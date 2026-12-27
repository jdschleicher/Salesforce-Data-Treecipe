import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import { SfdxProjectService } from '../SfdxProjectService/SfdxProjectService';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    IRecipeCockpitBranchCustomizeStart,
    RecipeCockpitBranchCustomize
} from './RecipeCockpitBranchCustomize';
import { RecipeCockpitAdapterCustomize } from './RecipeCockpitAdapterCustomize';
import type {
    IObjectSelectionDisabledLookup,
    IObjectSelectionExclusion
} from './RecipeCockpitObjectSelection';
import {
    ICustomTreecipeDefinition,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_FILE_NAME,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_VERSION,
    RECIPE_COCKPIT_CUSTOM_TREE_NAME_MAX_LENGTH,
    RecipeCockpitCustomTreecipe
} from './RecipeCockpitCustomTreecipe';
import {
    RECIPE_COCKPIT_CUSTOM_TREECIPE_MAX_POSTED_NAMES,
    RECIPE_COCKPIT_CUSTOM_TREECIPE_OPEN_RECIPE_LABEL
} from './RecipeCockpitCustomTreecipeConstants';
// TYPES ONLY: THE HUB IMPORTS THIS FILE, AND A HOST NEVER LOADS THE HUB'S CODE
import type { RecipeCockpitService } from './RecipeCockpitService';
import type {
    IRecipeCockpitObjectCountViewModel,
    IRecipeCockpitPanelMessage,
    IRecipeCockpitPanelState,
    IRecipeCockpitRecipeViewModel,
    IRecipeCockpitTreeFieldSelectionViewModel,
    IRecipeCockpitTreeObjectSelectionViewModel,
    IRecipeCockpitTreeViewModel
} from './RecipeCockpitViewModel';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';
import { RecipeCockpitDrawnModel } from './RecipeCockpitDrawnModel';
import { RecipeCockpitTreeSelectionStore } from './RecipeCockpitTreeSelectionStore';
import {
    IUnlinkCandidate,
    RecipeCockpitUnlinkChildren
} from './RecipeCockpitUnlinkChildren';

/*
    "Customize and create new recipe" (#677), the host half: the modal's preview and its Save as new
    Treecipe, out of the hub the way #665–#668 moved each tab. The modal posts its removals by name;
    this file matches them against the drawn card, answers with the card's own rules, and writes
    the custom tree. A removed object goes alone (#840, as a chain link does since #824): which of its
    children go with it is the reader's choice, offered by planCustomTreecipeObjectRemoval. How a run then LOADS its custom trees is the hub's, since every run loads there;
    the names and customTreecipe.json rules both halves read are RecipeCockpitCustomTreecipe.ts.
*/

// WHAT THE CUSTOM TREECIPE HOST READS AND CALLS ON THE HUB, AND NOTHING ELSE
export type IRecipeCockpitHubForCustomTreecipe = Readonly<Pick<typeof RecipeCockpitService,
    'applyTreeObjectAndFieldSelection' |
    'buildObjectsByApiName' |
    'buildUnlinkInput' |
    'listExcludedObjectApiNames' |
    'loadRecipeIntoPanel' |
    'readCustomTreecipeDefinition' |
    'postToPanel' |
    'readTreeSelections' |
    'recipeCockpitPanel' |
    'recipeCockpitPanelState' |
    'recipeCockpitWorkspaceState' |
    'selectedCustomTreeFolderNameByRunFolderName' |
    'toSingleLine' |
    'writeTreeSelections'>>;

// THE PANEL COMMANDS AND ACTION KINDS THIS HOST OWNS: THE HUB HANDS EACH ONE HERE, AND NO OTHER FILE NAMES IT
export const RECIPE_COCKPIT_CUSTOM_TREECIPE_COMMANDS = [
    'previewCustomTreecipe',
    'previewCustomTreecipeFromBranch',
    'previewCustomTreecipeFromLoadedRecords',
    'planCustomTreecipeObjectRemoval',
    'saveCustomTreecipe'
] as const;

export const RECIPE_COCKPIT_CUSTOM_TREECIPE_ACTION_KINDS = [
    'previewCustomTreecipe',
    'previewCustomTreecipeFromBranch',
    'previewCustomTreecipeFromLoadedRecords',
    'planCustomTreecipeObjectRemoval',
    'saveCustomTreecipe'
] as const;

/*
    What "Customize and create new recipe" (#677) takes out of the new recipe, and what it leaves
    out of a run only. Every name was matched against the drawn card by the router.
*/
export interface IRecipeCockpitCustomTreecipeRemoval {
    removedObjectApiNames: string[];
    removedFieldApiNamesByObject: Map<string, Set<string>>;
    outOfRunObjectApiNames: string[];
}

/*
    The modal's state as the host computes it, by the card's own rules: objectSelection and
    fieldSelection are what the new recipe leaves out (its cascade, locks included),
    outOfRunExclusions what the chain links also leave out of a run. folderName is where Save would
    write; refusal says why it would not.
*/
export interface IRecipeCockpitCustomTreecipePreviewMessage {
    command: 'customTreecipePreview';
    renderSequence: number;
    previewSequence: number;
    treeKey: string;
    objectSelection?: IRecipeCockpitTreeObjectSelectionViewModel;
    fieldSelection?: IRecipeCockpitTreeFieldSelectionViewModel;
    outOfRunExclusions: IObjectSelectionExclusion[];
    // A KEPT OBJECT'S LOOKUP TO A REMOVED PARENT THAT A RECORD CANNOT BE SAVED WITHOUT (#840): THE ROW AND THE REVIEW WARN THAT AN INSERT FAILS; ABSENT WHEN THERE IS NONE
    requiredCutLookups?: IObjectSelectionDisabledLookup[];
    keptObjectCount: number;
    objectCount: number;
    folderName?: string;
    refusal?: string;
    // ONLY ON THE ANSWER TO "Customize from this branch" (#768): WHAT THE MODAL STARTS WITH, WHICH objectSelection ABOVE IS ALREADY WORKED OUT FROM
    branchStart?: IRecipeCockpitBranchCustomizeStart;
    // ONLY ON THE ANSWER TO "Create Treecipe from loaded records" (#803) WHEN THE LOAD IS NO LONGER HELD: THE MODAL CLOSES, AND THE HOST'S WARNING SAYS WHY
    isStartRefused?: true;
}

/*
    The children a ✕ on an object would leave with no kept parent (#840), for the modal's pop-up.
    Empty when there are none, so the modal removes the object without asking.
*/
export interface IRecipeCockpitCustomTreecipeChildrenMessage {
    command: 'customTreecipeChildren';
    renderSequence: number;
    offerSequence: number;
    treeKey: string;
    objectApiName: string;
    candidates: IUnlinkCandidate[];
}

export type RecipeCockpitCustomTreecipePanelAction =
    | { kind: 'planCustomTreecipeObjectRemoval'; treeKey: string; offerSequence: number; objectApiName: string; removal: IRecipeCockpitCustomTreecipeRemoval }
    | { kind: 'previewCustomTreecipe'; treeKey: string; previewSequence: number; removal: IRecipeCockpitCustomTreecipeRemoval }
    | { kind: 'previewCustomTreecipeFromBranch'; treeKey: string; previewSequence: number; branchIndex: number }
    | { kind: 'previewCustomTreecipeFromLoadedRecords'; treeKey: string; previewSequence: number }
    | { kind: 'saveCustomTreecipe'; treeKey: string; removal: IRecipeCockpitCustomTreecipeRemoval; name: string; isFromLoadedRecords: boolean; branchRootObjectApiName?: string };

export class RecipeCockpitCustomTreecipeHost {

    static isCustomTreecipeCommand(command: unknown): boolean {
        return RECIPE_COCKPIT_CUSTOM_TREECIPE_COMMANDS.some(ownedCommand => ownedCommand === command);
    }

    static isCustomTreecipePanelAction(panelAction: { kind: string }): panelAction is RecipeCockpitCustomTreecipePanelAction {
        return RECIPE_COCKPIT_CUSTOM_TREECIPE_ACTION_KINDS.some(ownedActionKind => ownedActionKind === panelAction.kind);
    }

    // PURE, LIKE THE HUB'S ROUTER IT IS PART OF: THE HUB'S CHECKS IT READS ARE FUNCTIONS OF THE STATE PASSED
    static routePanelMessage(panelMessage: IRecipeCockpitPanelMessage,
                                panelState: IRecipeCockpitPanelState,
                                hub: IRecipeCockpitHubForCustomTreecipe): RecipeCockpitCustomTreecipePanelAction | undefined {

        switch ( panelMessage.command ) {

            /*
                "Customize from this branch" (#768) posts a branch's INDEX on the Branches tab and
                no name: the removal is the host's, from the drawn card and the reader's marks. An
                index the tree has no branch at is refused here.
            */
            case 'previewCustomTreecipeFromBranch': {

                const { treeKey, renderSequence, previewSequence, branchIndex } = panelMessage;
                const tree = typeof treeKey === 'string' && this.isCustomizableTreeKey(panelState, treeKey, renderSequence)
                    ? panelState.recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === treeKey)
                    : undefined;

                return tree && this.isSequence(previewSequence) && this.isSequence(branchIndex)
                        && RecipeCockpitBranchCustomize.listStartingRemoval(hub.recipeCockpitWorkspaceState, panelState, tree, branchIndex)
                    ? { kind: 'previewCustomTreecipeFromBranch', treeKey: tree.treeKey, previewSequence: previewSequence, branchIndex: branchIndex }
                    : undefined;

            }

            /*
                "Create Treecipe from loaded records" (#803) posts the card and no name: the start
                is the host's, from the records the Adapter holds. Whether those are still held is
                answered by the executor, which says so to the reader, never by an empty modal.
            */
            case 'previewCustomTreecipeFromLoadedRecords': {

                const { treeKey, renderSequence, previewSequence } = panelMessage;
                return typeof treeKey === 'string' && this.isCustomizableTreeKey(panelState, treeKey, renderSequence) && this.isSequence(previewSequence)
                    ? { kind: 'previewCustomTreecipeFromLoadedRecords', treeKey: treeKey, previewSequence: previewSequence }
                    : undefined;

            }

            /*
                "Customize and create new recipe" (#677) posts NAMES, each one a key the confirmed-drawn
                model drew a chain link or a checkbox for on this card, so nothing it names is ever
                written raw. Only a card with its own recipe file can be copied.
            */
            case 'previewCustomTreecipe':
            case 'planCustomTreecipeObjectRemoval':
            case 'saveCustomTreecipe': {

                const { treeKey, renderSequence, previewSequence, name, fromLoadedRecords, fromBranchIndex, objectApiName, offerSequence } = panelMessage;

                if ( typeof treeKey !== 'string' || !this.isCustomizableTreeKey(panelState, treeKey, renderSequence) ) {
                    return undefined;
                }

                const removal = this.readCustomTreecipeRemoval(hub, panelMessage, panelState, treeKey);
                if ( !removal ) {
                    return undefined;
                }

                if ( panelMessage.command === 'previewCustomTreecipe' ) {
                    return this.isSequence(previewSequence)
                        ? { kind: 'previewCustomTreecipe', treeKey: treeKey, previewSequence: previewSequence, removal: removal }
                        : undefined;
                }

                // A ✕ ON A KEPT OBJECT OF THE CARD THAT IS NOT ITS ROOT (#840): THE ROOT HAS ITS OWN QUESTION, AND TAKES EVERY OBJECT WITH IT
                if ( panelMessage.command === 'planCustomTreecipeObjectRemoval' ) {
                    const drawnTree = panelState.recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === treeKey);
                    return typeof objectApiName === 'string' && this.isSequence(offerSequence)
                            && panelState.treeHistoryAllowLists.selectableObjectKeys.has(RecipeCockpitDrawnModel.buildSelectableObjectKey(treeKey, objectApiName))
                            && !removal.removedObjectApiNames.includes(objectApiName)
                            && objectApiName !== this.findRootObjectApiName(drawnTree)
                        ? { kind: 'planCustomTreecipeObjectRemoval', treeKey: treeKey, offerSequence: offerSequence, objectApiName: objectApiName, removal: removal }
                        : undefined;
                }

                // A SAVE FROM "Customize from this branch" NAMES THE BRANCH BY ITS INDEX (#810): THE HOST FINDS ITS ROOT OBJECT, AND AN INDEX THE TREE HAS NO BRANCH AT IS REFUSED
                const branchTree = panelState.recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === treeKey);
                const branchRootObjectApiName = this.isSequence(fromBranchIndex) && branchTree
                    ? RecipeCockpitBranchCustomize.findBranchRootObjectApiName(hub.recipeCockpitWorkspaceState, branchTree, fromBranchIndex)
                    : undefined;

                return typeof name === 'string' && name.length <= RECIPE_COCKPIT_CUSTOM_TREE_NAME_MAX_LENGTH
                        && ( fromLoadedRecords === undefined || typeof fromLoadedRecords === 'boolean' )
                        && ( fromBranchIndex === undefined || branchRootObjectApiName !== undefined )
                    ? {
                        kind: 'saveCustomTreecipe', treeKey: treeKey, removal: removal, name: name, isFromLoadedRecords: fromLoadedRecords === true,
                        ...( branchRootObjectApiName !== undefined ? { branchRootObjectApiName: branchRootObjectApiName } : {} )
                    }
                    : undefined;

            }

        }

        return undefined;

    }

    // A CARD OF THE MODEL ON SCREEN WITH ITS OWN RECIPE FILE: THE ONLY CARD A COPY IS BUILT FROM
    private static isCustomizableTreeKey(panelState: IRecipeCockpitPanelState, treeKey: string, renderSequence: unknown): boolean {

        return !!panelState.recipeDataMessage && renderSequence === panelState.recipeDataMessage.renderSequence
            && panelState.treeHistoryAllowLists.nameableTreeKeys.has(treeKey)
            && panelState.treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.has(treeKey);

    }

    private static isSequence(candidate: unknown): candidate is number {
        return typeof candidate === 'number' && Number.isSafeInteger(candidate) && candidate >= 0;
    }

    // THE FIRST OBJECT THE CARD DRAWS, WHICH THE MODAL LISTS FIRST AND ASKS ABOUT BEFORE REMOVING
    private static findRootObjectApiName(tree: IRecipeCockpitTreeViewModel | undefined): string | undefined {
        return tree?.objects.find(treeObject => treeObject.iterationNickname === undefined)?.objectApiName;
    }

    static async executePanelAction(hub: IRecipeCockpitHubForCustomTreecipe, cockpitPanel: vscode.WebviewPanel, panelAction: RecipeCockpitCustomTreecipePanelAction) {

        const panelState = hub.recipeCockpitPanelState;

        switch ( panelAction.kind ) {

            case 'previewCustomTreecipe':

                this.previewCustomTreecipe(hub, cockpitPanel, panelState, panelAction.treeKey, panelAction.previewSequence, panelAction.removal);
                return;

            case 'planCustomTreecipeObjectRemoval':

                this.offerChildrenOfRemovedObject(hub, cockpitPanel, panelState, panelAction);
                return;

            // THE MARKS ARE READ AGAIN HERE: THE REMOVAL ANSWERED IS THE ONE OF THE BRANCHES AS THEY STAND NOW
            case 'previewCustomTreecipeFromBranch': {

                const tree = panelState.recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === panelAction.treeKey);
                const branchStart = tree ? RecipeCockpitBranchCustomize.planStart(hub.recipeCockpitWorkspaceState, panelState, tree, panelAction.branchIndex) : undefined;

                if ( tree && branchStart ) {
                    this.previewCustomTreecipeStart(hub, cockpitPanel, panelState, tree, panelAction.previewSequence, branchStart);
                }
                return;

            }

            // THE LOAD IS LOOKED FOR AGAIN HERE: ONE LET GO SINCE THE CLICK IS ONE WARNING, AND THE WAITING MODAL CLOSES
            case 'previewCustomTreecipeFromLoadedRecords': {

                const recipeDataMessage = panelState.recipeDataMessage;
                const tree = recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === panelAction.treeKey);
                if ( !recipeDataMessage || !tree ) {
                    return;
                }

                const loadedRecordsPlan = RecipeCockpitAdapterCustomize.planStart(panelState, tree);
                if ( 'refusal' in loadedRecordsPlan ) {
                    VSCodeWorkspaceService.showWarningMessage(RecipeYamlScalar.escapeForNotification(
                        `No Treecipe was started from the loaded records of ${hub.toSingleLine(tree.customName ?? tree.title)}: ${loadedRecordsPlan.refusal}`));
                    hub.postToPanel(cockpitPanel, {
                        command: 'customTreecipePreview', renderSequence: recipeDataMessage.renderSequence, previewSequence: panelAction.previewSequence, treeKey: tree.treeKey,
                        outOfRunExclusions: [], keptObjectCount: 0, objectCount: 0, isStartRefused: true
                    });
                    return;
                }

                this.previewCustomTreecipeStart(hub, cockpitPanel, panelState, tree, panelAction.previewSequence, loadedRecordsPlan.start);
                return;

            }

            case 'saveCustomTreecipe':

                await this.saveCustomTreecipe(hub, cockpitPanel, panelState, panelAction);
                return;

        }

    }

    // A START MADE BY THE HOST (A BRANCH, #768, OR A LOAD, #803) IS ANSWERED AS THE REMOVAL IT MAKES, WITH THE START ITSELF FOR THE MODAL TO TAKE AS ITS OWN
    private static previewCustomTreecipeStart(hub: IRecipeCockpitHubForCustomTreecipe, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState,
                                              tree: IRecipeCockpitTreeViewModel, previewSequence: number, customizeStart: IRecipeCockpitBranchCustomizeStart) {

        if ( !panelState.recipeDataMessage ) {
            return;
        }

        const recipeViewModel = panelState.recipeDataMessage.recipe;
        const lockedStart = this.leaveOutLockedFields(hub, recipeViewModel, tree, customizeStart);
        const removedFieldApiNamesByObject = new Map<string, Set<string>>();
        ( lockedStart.removedFields ?? [] ).forEach(removedField => {
            removedFieldApiNamesByObject.set(removedField.objectApiName, ( removedFieldApiNamesByObject.get(removedField.objectApiName) ?? new Set<string>() ).add(removedField.fieldApiName));
        });

        // A START NAMES WHAT TO LEAVE OUT AND MEANS EVERYTHING BELOW IT TOO. THE MODAL'S OWN ✕ NO LONGER CASCADES (#840), SO THE START IS
        // WORKED OUT WITH THE CASCADE ON, AS IT ALWAYS WAS, AND EVERY OBJECT THAT TOOK OUT BECOMES A REMOVAL OF ITS OWN
        const cascadedTree: IRecipeCockpitTreeViewModel = { ...tree };
        delete cascadedTree.objectSelection;
        delete cascadedTree.fieldSelection;
        hub.applyTreeObjectAndFieldSelection(hub.buildObjectsByApiName(recipeViewModel), cascadedTree, new Set(lockedStart.removedObjectApiNames), removedFieldApiNamesByObject, true);
        const selectableObjectApiNames = hub.buildUnlinkInput(hub.buildObjectsByApiName(recipeViewModel), tree, undefined).selectableObjectApiNames;
        const startingStart = {
            ...lockedStart,
            removedObjectApiNames: hub.listExcludedObjectApiNames(cascadedTree).filter(objectApiName => selectableObjectApiNames.has(objectApiName))
        };
        this.previewCustomTreecipe(hub, cockpitPanel, panelState, tree.treeKey, previewSequence,
            { removedObjectApiNames: startingStart.removedObjectApiNames, removedFieldApiNamesByObject: removedFieldApiNamesByObject, outOfRunObjectApiNames: [] }, startingStart);

    }

    /*
        Which children a ✕ on one object would leave with no kept parent (#840), planned from the
        card with the modal's removals so far, exactly as a chain link plans its own (#824). It
        answers every ask, an empty list included, and changes nothing: the modal removes the
        object and the ticked children itself, and each name is matched again at preview and save.
    */
    private static offerChildrenOfRemovedObject(hub: IRecipeCockpitHubForCustomTreecipe, cockpitPanel: vscode.WebviewPanel, panelState: IRecipeCockpitPanelState,
                                                 panelAction: Extract<RecipeCockpitCustomTreecipePanelAction, { kind: 'planCustomTreecipeObjectRemoval' }>) {

        const recipeDataMessage = panelState.recipeDataMessage;
        const tree = recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === panelAction.treeKey);
        if ( !recipeDataMessage || !tree ) {
            return;
        }

        const { removal } = panelAction;
        const customTree = this.buildCustomTreecipeTree(hub, recipeDataMessage.recipe, tree, removal.removedObjectApiNames, removal.removedFieldApiNamesByObject);
        const unlinkInput = hub.buildUnlinkInput(hub.buildObjectsByApiName(recipeDataMessage.recipe), customTree, removal.removedFieldApiNamesByObject);
        const candidates = RecipeCockpitUnlinkChildren.planUnlink({ ...unlinkInput, directlyExcludedObjectApiNames: new Set(removal.removedObjectApiNames) }, panelAction.objectApiName)
            .filter(candidate => unlinkInput.selectableObjectApiNames.has(candidate.objectApiName));

        hub.postToPanel(cockpitPanel, {
            command: 'customTreecipeChildren',
            renderSequence: recipeDataMessage.renderSequence,
            offerSequence: panelAction.offerSequence,
            treeKey: panelAction.treeKey,
            objectApiName: panelAction.objectApiName,
            candidates: candidates
        });

    }

    /*
        A branch's empty fields (#769) start removed only where the card would let a reader's ✕
        remove them: a field the card locks (a lookup a kept object needs, a read-only field) stays,
        as its ✕ would be off. The locks are the card's own, worked out with the branch's objects
        removed.
    */
    private static leaveOutLockedFields(hub: IRecipeCockpitHubForCustomTreecipe, recipeViewModel: IRecipeCockpitRecipeViewModel,
                                        tree: IRecipeCockpitTreeViewModel, branchStart: IRecipeCockpitBranchCustomizeStart): IRecipeCockpitBranchCustomizeStart {

        if ( !branchStart.removedFields || branchStart.removedFields.length === 0 ) {
            return branchStart;
        }

        const objectsOnlyTree = this.buildCustomTreecipeTree(hub, recipeViewModel, tree, branchStart.removedObjectApiNames, new Map());
        const lockedFieldKeys = new Set(( objectsOnlyTree.fieldSelection?.objects ?? [] )
            .flatMap(objectFieldSelection => objectFieldSelection.lockedFields.map(lockedField => `${objectFieldSelection.objectApiName}\n${lockedField.fieldApiName}`)));

        return {
            ...branchStart,
            removedFields: branchStart.removedFields.filter(removedField => !lockedFieldKeys.has(`${removedField.objectApiName}\n${removedField.fieldApiName}`))
        };

    }

    /*
        The modal's removals as the router reads them: three lists of names, each name a key the
        drawn card has a chain link or a checkbox for. Anything else, or a list longer than the panel
        has keys for (and than the floor), and the whole message is refused: "Deselect all fields"
        on a big tree posts every field it draws (#711), and a forged list costs no more than that.
    */
    static readCustomTreecipeRemoval(hub: IRecipeCockpitHubForCustomTreecipe, panelMessage: IRecipeCockpitPanelMessage,
                                        panelState: IRecipeCockpitPanelState,
                                        treeKey: string): IRecipeCockpitCustomTreecipeRemoval | undefined {

        const { removedObjectApiNames, removedFields, outOfRunObjectApiNames } = panelMessage;
        const { selectableObjectKeys, selectableFieldKeys } = panelState.treeHistoryAllowLists;
        const maxPostedObjectNames = Math.max(RECIPE_COCKPIT_CUSTOM_TREECIPE_MAX_POSTED_NAMES, selectableObjectKeys.size);
        const maxPostedFields = Math.max(RECIPE_COCKPIT_CUSTOM_TREECIPE_MAX_POSTED_NAMES, selectableFieldKeys.size);
        const isDrawnObject = (objectApiName: unknown): objectApiName is string => typeof objectApiName === 'string'
            && selectableObjectKeys.has(RecipeCockpitDrawnModel.buildSelectableObjectKey(treeKey, objectApiName));
        const isDrawnObjectList = (candidate: unknown): candidate is string[] => Array.isArray(candidate)
            && candidate.length <= maxPostedObjectNames && candidate.every(isDrawnObject);

        if ( !isDrawnObjectList(removedObjectApiNames) || !isDrawnObjectList(outOfRunObjectApiNames)
                || !Array.isArray(removedFields) || removedFields.length > maxPostedFields ) {
            return undefined;
        }

        const removedFieldApiNamesByObject = new Map<string, Set<string>>();
        for ( const removedField of removedFields as unknown[] ) {
            if ( !RecipeCockpitUntrustedValue.isPlainRecord(removedField) ) {
                return undefined;
            }
            const { objectApiName, fieldApiName } = removedField;
            if ( typeof objectApiName !== 'string' || typeof fieldApiName !== 'string'
                    || !selectableFieldKeys.has(RecipeCockpitDrawnModel.buildSelectableFieldKey(treeKey, objectApiName, fieldApiName)) ) {
                return undefined;
            }
            removedFieldApiNamesByObject.set(objectApiName, ( removedFieldApiNamesByObject.get(objectApiName) ?? new Set<string>() ).add(fieldApiName));
        }

        const removedObjectApiNameSet = new Set(removedObjectApiNames);
        return {
            removedObjectApiNames: [...removedObjectApiNameSet],
            removedFieldApiNamesByObject: removedFieldApiNamesByObject,
            outOfRunObjectApiNames: [...new Set(outOfRunObjectApiNames)].filter(objectApiName => !removedObjectApiNameSet.has(objectApiName))
        };

    }

    /*
        The card as the new recipe will be (#677): a copy of it whose selection is ONLY the modal's
        removals, worked out by the card's own rules -- #679's removed lookups, #611's empty objects
        and the field locks -- and whose counts, fixed values and switched-off validation rules stay
        the card's, so the copy carries them. The card itself is not touched. A removed object goes
        alone (#840): a child it was the last kept parent of stays, without its lookup to it. The
        root is the exception, since nothing can be generated above it: removing it takes every
        object, as it always has.
    */
    static buildCustomTreecipeTree(hub: IRecipeCockpitHubForCustomTreecipe, recipeViewModel: IRecipeCockpitRecipeViewModel,
                                    tree: IRecipeCockpitTreeViewModel,
                                    removedObjectApiNames: readonly string[],
                                    removedFieldApiNamesByObject: ReadonlyMap<string, ReadonlySet<string>>): IRecipeCockpitTreeViewModel {

        const customTree: IRecipeCockpitTreeViewModel = { ...tree };
        delete customTree.objectSelection;
        delete customTree.fieldSelection;

        const rootObjectApiName = this.findRootObjectApiName(tree);
        const isRootRemoved = rootObjectApiName !== undefined && removedObjectApiNames.includes(rootObjectApiName);
        hub.applyTreeObjectAndFieldSelection(hub.buildObjectsByApiName(recipeViewModel), customTree, new Set(removedObjectApiNames), removedFieldApiNamesByObject, isRootRemoved);

        return customTree;

    }

    static buildCustomTreecipePreview(hub: IRecipeCockpitHubForCustomTreecipe, recipeViewModel: IRecipeCockpitRecipeViewModel,
                                        tree: IRecipeCockpitTreeViewModel,
                                        removal: IRecipeCockpitCustomTreecipeRemoval): Omit<IRecipeCockpitCustomTreecipePreviewMessage, 'command' | 'renderSequence' | 'previewSequence' | 'treeKey' | 'folderName' | 'refusal'> {

        const customTree = this.buildCustomTreecipeTree(hub, recipeViewModel, tree, removal.removedObjectApiNames, removal.removedFieldApiNamesByObject);
        const removedObjectApiNameSet = new Set(hub.listExcludedObjectApiNames(customTree));
        const outOfRunTree = this.buildCustomTreecipeTree(hub, recipeViewModel, tree, [...removal.removedObjectApiNames, ...removal.outOfRunObjectApiNames], removal.removedFieldApiNamesByObject);
        const drawnObjectApiNames = new Set(tree.objects.filter(treeObject => treeObject.iterationNickname === undefined).map(treeObject => treeObject.objectApiName));
        const requiredLookupKeys = hub.buildUnlinkInput(hub.buildObjectsByApiName(recipeViewModel), tree, undefined).requiredLookupKeys;
        const requiredCutLookups = ( customTree.objectSelection?.disabledLookups ?? [] )
            .filter(disabledLookup => requiredLookupKeys.has(RecipeCockpitUnlinkChildren.buildLookupKey(disabledLookup.objectApiName, disabledLookup.fieldApiName)));

        return {
            ...( customTree.objectSelection ? { objectSelection: customTree.objectSelection } : {} ),
            ...( customTree.fieldSelection ? { fieldSelection: customTree.fieldSelection } : {} ),
            outOfRunExclusions: ( outOfRunTree.objectSelection?.exclusions ?? [] ).filter(exclusion => !removedObjectApiNameSet.has(exclusion.objectApiName)),
            ...( requiredCutLookups.length > 0 ? { requiredCutLookups: requiredCutLookups } : {} ),
            keptObjectCount: [...drawnObjectApiNames].filter(objectApiName => !removedObjectApiNameSet.has(objectApiName)).length,
            objectCount: drawnObjectApiNames.size
        };

    }

    /*
        Where a card's custom copy goes, read from disk at the moment it is asked: the run folder
        that holds the card's own tree folder, the original generated tree it descends from, and the
        first free "custom-" folder name there. A card whose recipe is not in its own tree folder
        under a run cannot be copied.
    */
    static planCustomTreecipeLocation(hub: IRecipeCockpitHubForCustomTreecipe, recipeFilePath: string,
                                        tree: IRecipeCockpitTreeViewModel): { runFolderPath: string; sourceTreeFolderPath: string; originalTreeFolderName: string; folderName: string } | { refusal: string } {

        const sourceTreeFolderPath = path.dirname(recipeFilePath);
        if ( path.basename(sourceTreeFolderPath) !== tree.folderName || !RecipeCockpitCustomTreecipe.isTreeFolderName(tree.folderName) ) {
            return { refusal: `its recipe ${path.basename(recipeFilePath)} is not in a tree folder of its own.` };
        }

        const runFolderPath = path.dirname(sourceTreeFolderPath);
        const originalTreeFolderName = RecipeCockpitCustomTreecipe.resolveOriginalTreeFolderName(tree.folderName, hub.readCustomTreecipeDefinition(sourceTreeFolderPath));

        let takenFolderNames: Set<string>;
        try {
            takenFolderNames = new Set(fs.readdirSync(runFolderPath));
        } catch (readError) {
            return { refusal: `its run folder ${path.basename(runFolderPath)} could not be read: ${String(readError?.code ?? readError)}.` };
        }

        const folderName = RecipeCockpitCustomTreecipe.planCustomTreeFolderName(originalTreeFolderName, takenFolderNames);

        return folderName
            ? { runFolderPath: runFolderPath, sourceTreeFolderPath: sourceTreeFolderPath, originalTreeFolderName: originalTreeFolderName, folderName: folderName }
            : { refusal: `${path.basename(runFolderPath)} already holds every custom copy number of ${originalTreeFolderName}. Remove one you no longer need.` };

    }

    private static previewCustomTreecipe(hub: IRecipeCockpitHubForCustomTreecipe, cockpitPanel: vscode.WebviewPanel,
                                            panelState: IRecipeCockpitPanelState, treeKey: string, previewSequence: number,
                                            removal: IRecipeCockpitCustomTreecipeRemoval, branchStart?: IRecipeCockpitBranchCustomizeStart) {

        const recipeDataMessage = panelState.recipeDataMessage;
        const tree = recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === treeKey);
        const recipeFilePath = panelState.treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.get(treeKey);
        if ( !recipeDataMessage || !tree || !recipeFilePath ) {
            return;
        }

        const location = this.planCustomTreecipeLocation(hub, recipeFilePath, tree);

        hub.postToPanel(cockpitPanel, {
            command: 'customTreecipePreview',
            renderSequence: recipeDataMessage.renderSequence,
            previewSequence: previewSequence,
            treeKey: treeKey,
            ...this.buildCustomTreecipePreview(hub, recipeDataMessage.recipe, tree, removal),
            ...( 'refusal' in location ? { refusal: location.refusal } : { folderName: location.folderName } ),
            ...( branchStart ? { branchStart: branchStart } : {} )
        });

    }

    private static isCustomTreecipeSaveInFlight = false;

    // THE CARD'S CHANGED COUNTS WITH EACH LOADED COUNT IN PLACE OF THE CARD'S FOR THE SAME OCCURRENCE
    static mergeObjectCounts(cardObjectCounts: readonly IRecipeCockpitObjectCountViewModel[],
                             loadedObjectCounts: readonly IRecipeCockpitObjectCountViewModel[]): IRecipeCockpitObjectCountViewModel[] {

        const occurrenceKeyOf = (objectCount: IRecipeCockpitObjectCountViewModel) => `${objectCount.objectApiName}\n${objectCount.nickname ?? ''}`;
        const loadedOccurrenceKeys = new Set(loadedObjectCounts.map(occurrenceKeyOf));

        return [...cardObjectCounts.filter(objectCount => !loadedOccurrenceKeys.has(occurrenceKeyOf(objectCount))), ...loadedObjectCounts];

    }

    /*
        "Save as new Treecipe" (#677). The modal's save step is the confirmation, so the host plans
        everything again here: the card's copy by its own rules, the filtered recipe Run Faker would
        build from it, and a folder name free NOW. It writes only new things -- one folder, made
        non-recursively, and two files with "wx" -- and takes them back out if either write fails.
        The source recipe and its folder are never opened for writing.
    */
    private static async saveCustomTreecipe(hub: IRecipeCockpitHubForCustomTreecipe, cockpitPanel: vscode.WebviewPanel,
                                            panelState: IRecipeCockpitPanelState,
                                            panelAction: Extract<RecipeCockpitCustomTreecipePanelAction, { kind: 'saveCustomTreecipe' }>) {

        const recipeDataMessage = panelState.recipeDataMessage;
        const tree = recipeDataMessage?.recipe.trees.find(candidateTree => candidateTree.treeKey === panelAction.treeKey);
        const recipeFilePath = panelState.treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.get(panelAction.treeKey);
        if ( !recipeDataMessage || !tree || !recipeFilePath || this.isCustomTreecipeSaveInFlight ) {
            return;
        }

        const workspaceRoot = panelState.workspaceRoot;
        const treeLabel = RecipeYamlScalar.escapeForNotification(hub.toSingleLine(tree.customName ?? tree.title));
        const refuse = (reason: string) => {
            VSCodeWorkspaceService.showWarningMessage(`No new Treecipe was saved from ${treeLabel}: ${RecipeYamlScalar.escapeForNotification(reason)}`);
        };

        const { removal } = panelAction;
        if ( removal.removedObjectApiNames.length === 0 && removal.removedFieldApiNamesByObject.size === 0 ) {
            refuse('nothing was removed, so the new recipe would be the same as the source. Remove an object or a field with ✕ first.');
            return;
        }

        const customName = panelAction.name.trim() === '' ? undefined : RecipeCockpitCustomTreecipe.normalizeCustomTreeName(panelAction.name);
        if ( panelAction.name.trim() !== '' && !customName ) {
            refuse(`the name must be one line of at most ${RECIPE_COCKPIT_CUSTOM_TREE_NAME_MAX_LENGTH} characters.`);
            return;
        }

        // A RECIPE STARTED FROM LOADED RECORDS (#803) IS SAVED WITH THE LOAD'S COUNTS, WORKED OUT AGAIN NOW FROM THE LOAD STILL HELD
        let loadedObjectCounts: IRecipeCockpitObjectCountViewModel[] | undefined;
        if ( panelAction.isFromLoadedRecords ) {
            const loadedRecordsPlan = RecipeCockpitAdapterCustomize.planStart(panelState, tree);
            if ( 'refusal' in loadedRecordsPlan ) {
                refuse(`its counts come from the loaded records, and ${loadedRecordsPlan.refusal}`);
                return;
            }
            loadedObjectCounts = loadedRecordsPlan.objectCounts;
        }

        this.isCustomTreecipeSaveInFlight = true;
        try {

            const customTree = this.buildCustomTreecipeTree(hub, recipeDataMessage.recipe, tree, removal.removedObjectApiNames, removal.removedFieldApiNamesByObject);
            if ( loadedObjectCounts ) {
                customTree.objectCounts = this.mergeObjectCounts(customTree.objectCounts ?? [], loadedObjectCounts);
            }
            const removedObjectApiNames = hub.listExcludedObjectApiNames(customTree);
            const keptObjectApiNames = tree.objects
                .filter(treeObject => treeObject.iterationNickname === undefined && !removedObjectApiNames.includes(treeObject.objectApiName))
                .map(treeObject => treeObject.objectApiName);
            if ( keptObjectApiNames.length === 0 ) {
                refuse('every object was removed, so nothing is left to save.');
                return;
            }

            if ( !SfdxProjectService.isPathContainedInWorkspace(recipeFilePath, workspaceRoot) ) {
                refuse(`its recipe ${path.basename(recipeFilePath)} is not inside this workspace.`);
                return;
            }

            let recipeText: string;
            try {
                recipeText = fs.readFileSync(recipeFilePath, 'utf8');
            } catch (readError) {
                refuse(`its recipe ${path.basename(recipeFilePath)} could not be read: ${String(readError?.code ?? readError)}.`);
                return;
            }

            const filteredRecipe = RecipeCockpitDrawnModel.buildRunFakerFilteredRecipe(recipeText, customTree, panelState.objectLevelsByApiName, recipeDataMessage.recipe);
            if ( 'refusalMessage' in filteredRecipe ) {
                refuse(filteredRecipe.refusalMessage);
                return;
            }

            const location = this.planCustomTreecipeLocation(hub, recipeFilePath, tree);
            if ( 'refusal' in location ) {
                refuse(location.refusal);
                return;
            }
            if ( !SfdxProjectService.isPathContainedInWorkspace(location.runFolderPath, workspaceRoot) ) {
                refuse(`its run folder ${path.basename(location.runFolderPath)} is not inside this workspace.`);
                return;
            }

            const savedAt = new Date();
            const customTreeFolderPath = path.join(location.runFolderPath, location.folderName);
            const customRecipeFilePath = path.join(customTreeFolderPath, RecipeCockpitCustomTreecipe.buildRecipeFileName(location.folderName, path.basename(recipeFilePath), savedAt));
            const definition: ICustomTreecipeDefinition = {
                version: RECIPE_COCKPIT_CUSTOM_TREECIPE_VERSION,
                sourceRunFolderName: path.basename(location.runFolderPath),
                sourceTreeFolderName: tree.folderName,
                sourceRecipeFileName: path.basename(recipeFilePath),
                originalTreeFolderName: location.originalTreeFolderName,
                removedObjectApiNames: [...removal.removedObjectApiNames],
                removedFields: [...removal.removedFieldApiNamesByObject.entries()].map(([objectApiName, fieldApiNames]) => ({ objectApiName: objectApiName, fieldApiNames: [...fieldApiNames] })),
                outOfRunObjectApiNames: [...removal.outOfRunObjectApiNames],
                ...( customName ? { name: customName } : {} ),
                ...( panelAction.branchRootObjectApiName !== undefined ? { branchRootObjectApiName: panelAction.branchRootObjectApiName } : {} ),
                savedAt: savedAt.toISOString()
            };

            const writtenFilePaths: string[] = [];
            let isFolderMade = false;
            try {
                // NOT recursive: AN EXISTING FOLDER FAILS HERE, SO A COPY NEVER WRITES INTO ONE IT DID NOT MAKE
                fs.mkdirSync(customTreeFolderPath);
                isFolderMade = true;
                if ( !SfdxProjectService.isPathContainedInWorkspace(customTreeFolderPath, workspaceRoot) ) {
                    throw new Error(`${location.folderName} is not inside this workspace`);
                }
                fs.writeFileSync(customRecipeFilePath, filteredRecipe.recipeText, { encoding: 'utf8', flag: 'wx' });
                writtenFilePaths.push(customRecipeFilePath);
                const definitionFilePath = path.join(customTreeFolderPath, RECIPE_COCKPIT_CUSTOM_TREECIPE_FILE_NAME);
                fs.writeFileSync(definitionFilePath, RecipeCockpitCustomTreecipe.buildDefinitionText(definition), { encoding: 'utf8', flag: 'wx' });
                writtenFilePaths.push(definitionFilePath);
            } catch (writeError) {
                writtenFilePaths.forEach(writtenFilePath => fs.rmSync(writtenFilePath, { force: true }));
                // ONLY A FOLDER THIS SAVE MADE: ANOTHER WINDOW'S, MADE A MOMENT EARLIER, IS ITS OWN
                if ( isFolderMade ) {
                    try {
                        fs.rmdirSync(customTreeFolderPath);
                    } catch {
                        // NOT EMPTY: LEFT AS IT IS
                    }
                }
                refuse(`${location.folderName} could not be written in ${path.basename(location.runFolderPath)}: ${RecipeCockpitUntrustedValue.describeThrown(writeError)}. Nothing was left behind.`);
                return;
            }

            /*
                The new tree opens with the modal's chain links and name, keyed by its own folder like
                every card's. A folder name used before (a custom tree deleted by hand, then saved
                again) starts clean, so it never inherits that tree's unticked fields, counts or name.
            */
            const treeSelections = hub.readTreeSelections(hub.recipeCockpitWorkspaceState);
            treeSelections.excludedFieldApiNamesByFolderName.delete(location.folderName);
            treeSelections.objectCountsByFolderName.delete(location.folderName);
            treeSelections.fixedValuesByFolderName.delete(location.folderName);
            treeSelections.validationRulesOffByFolderName.delete(location.folderName);
            if ( removal.outOfRunObjectApiNames.length > 0 ) {
                treeSelections.excludedObjectApiNamesByFolderName.set(location.folderName, new Set(removal.outOfRunObjectApiNames));
            } else {
                treeSelections.excludedObjectApiNamesByFolderName.delete(location.folderName);
            }
            await hub.writeTreeSelections(hub.recipeCockpitWorkspaceState, treeSelections);
            const treePreferences = RecipeCockpitTreeSelectionStore.readTreePreferences(hub.recipeCockpitWorkspaceState);
            if ( customName ) {
                treePreferences.customNamesByFolderName.set(location.folderName, customName);
            } else {
                treePreferences.customNamesByFolderName.delete(location.folderName);
            }
            await RecipeCockpitTreeSelectionStore.writeTreePreferences(hub.recipeCockpitWorkspaceState, treePreferences);

            const relativeRecipeFilePath = path.relative(workspaceRoot, customRecipeFilePath).split(path.sep).join('/');
            Promise.resolve(vscode.window.showInformationMessage(
                RecipeYamlScalar.escapeForNotification(`Saved ${location.folderName}, a custom copy of ${hub.toSingleLine(tree.customName ?? tree.title)} with ${keptObjectApiNames.length} of ${keptObjectApiNames.length + removedObjectApiNames.length} objects: ${relativeRecipeFilePath}. Choose it in the Recipe run list to generate from it.`),
                RECIPE_COCKPIT_CUSTOM_TREECIPE_OPEN_RECIPE_LABEL
            )).then(async chosenAction => {
                if ( chosenAction === RECIPE_COCKPIT_CUSTOM_TREECIPE_OPEN_RECIPE_LABEL ) {
                    await VSCodeWorkspaceService.openWorkspaceResultFile(customRecipeFilePath, workspaceRoot, 'The custom recipe no longer exists in this workspace.');
                }
            }).catch(() => undefined);

            if ( hub.recipeCockpitPanel === cockpitPanel ) {
                hub.selectedCustomTreeFolderNameByRunFolderName.set(path.basename(location.runFolderPath), location.folderName);
                await hub.loadRecipeIntoPanel(cockpitPanel, workspaceRoot, path.basename(location.runFolderPath), { treeKey: location.folderName, tab: 'treecipe' });
            }

        } finally {
            this.isCustomTreecipeSaveInFlight = false;
        }

    }


}
