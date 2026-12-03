import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { IRecipeCockpitHubForTreecipeTab } from './RecipeCockpitTreecipeHost';
// TYPES ONLY: THE HUB IMPORTS THIS HOST, AND A HOST NEVER LOADS THE HUB'S CODE; IT CALLS IT THROUGH IRecipeCockpitHubForTreecipeTab
import type {
    IRecipeCockpitPanelState,
    RecipeCockpitPanelAction
} from './RecipeCockpitViewModel';
import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import { RecipeYamlScalar } from '../RecipeYamlScalar/RecipeYamlScalar';
import {
    ISelfReferenceRequest,
    RecipeSelfReferenceWriteResult,
    RecipeSelfReferenceWriter
} from '../RecipeWriter/RecipeSelfReferenceWriter';
import { RecipeCockpitModelBuild } from './RecipeCockpitModelBuild';
import {
    IRecipeCockpitSelfReferenceRead,
    RecipeCockpitSelfReferenceModel
} from './RecipeCockpitSelfReferenceModel';
import {
    RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL,
    RECIPE_COCKPIT_SELF_REFERENCE_RELOAD_ADVICE
} from './RecipeCockpitSelfReferenceConstants';
import { RecipeCockpitTreecipeRecipeEdits } from './RecipeCockpitTreecipeRecipeEdits';

/*
    "Set up self-reference" (#733), its host half: the modal's Save and Remove. Each is one recipe
    write under the lock a wiring holds. What the panel posted is only names the drawn model
    offered; what is written is planned here from the run's objects wrapper and the recipe file as
    they are NOW, once to word the confirmation and again after its answer, so a recipe or metadata
    changed in between is refused rather than written over. RecipeSelfReferenceWriter patches the
    lines.
*/

type SaveSelfReferenceAction = Extract<RecipeCockpitPanelAction, { kind: 'saveSelfReference' }>;
type RemoveSelfReferenceAction = Extract<RecipeCockpitPanelAction, { kind: 'removeSelfReference' }>;

// WHAT ONE WRITE WOULD DO, FROM THE FILES AS THEY ARE
interface ISelfReferenceWritePlan {
    recipeText: string;
    selfReference: IRecipeCockpitSelfReferenceRead;
    request: ISelfReferenceRequest;
    addedFriendLabels: string[];
    removedFriendLabels: string[];
}

export class RecipeCockpitTreecipeSelfReference {

    static async saveFromPanel(hub: IRecipeCockpitHubForTreecipeTab, cockpitPanel: vscode.WebviewPanel,
                                panelState: IRecipeCockpitPanelState,
                                saveAction: SaveSelfReferenceAction) {

        await RecipeCockpitTreecipeRecipeEdits.runRecipeLookupWrite(hub, cockpitPanel, panelState, saveAction.treeKey,
            () => this.writeSave(hub, panelState, saveAction));

    }

    static async removeFromPanel(hub: IRecipeCockpitHubForTreecipeTab, cockpitPanel: vscode.WebviewPanel,
                                    panelState: IRecipeCockpitPanelState,
                                    removeAction: RemoveSelfReferenceAction) {

        await RecipeCockpitTreecipeRecipeEdits.runRecipeLookupWrite(hub, cockpitPanel, panelState, removeAction.treeKey,
            () => this.writeRemoval(hub, panelState, removeAction));

    }

    // WHETHER THE FILE WAS WRITTEN; EVERY OTHER ENDING HAS ALREADY BEEN SAID TO THE READER, OR WAS THEIR OWN CANCEL
    private static async writeSave(hub: IRecipeCockpitHubForTreecipeTab, panelState: IRecipeCockpitPanelState, saveAction: SaveSelfReferenceAction): Promise<boolean> {

        const { recipeFilePath, objectApiName, objectNickname, isSetUp } = saveAction;
        const recipeFileLabel = RecipeYamlScalar.escapeForNotification(path.basename(recipeFilePath));
        const occurrenceLabel = `${objectApiName} (${objectNickname})`;
        const warnNotWritten = (reason: string) => VSCodeWorkspaceService.showWarningMessage(
            `The self-reference of ${occurrenceLabel} was not ${isSetUp ? 'set up' : 'changed'} in "${recipeFileLabel}": ${RecipeYamlScalar.escapeForNotification(reason)}`);

        const plan = this.planSave(hub, panelState, saveAction);
        if ( 'refusal' in plan ) {
            warnNotWritten(plan.refusal);
            return false;
        }

        if ( !isSetUp && plan.addedFriendLabels.length === 0 && plan.removedFriendLabels.length === 0 ) {
            VSCodeWorkspaceService.showInformationMessage(`The self-reference ${RecipeYamlScalar.escapeForNotification(plan.selfReference.copyNickname ?? '')} in "${recipeFileLabel}" already carries exactly those friends, so nothing was written.`);
            return false;
        }

        // THE DIALOG WRITES ITS TEXT WITH textContent (#349): NOT ESCAPED THERE, AS THE NOTIFICATIONS ARE
        const dialogRecipeFileLabel = path.basename(recipeFilePath);
        const selfLookupFieldNames = plan.request.selfLookupFieldApiNames.join(', ');
        const confirmation = await hub.confirmInPanel(
            isSetUp ? `Set up a self-reference for ${occurrenceLabel}?` : `Change the self-reference of ${occurrenceLabel}?`,
            {
                summary: [isSetUp
                    ? `This writes to "${dialogRecipeFileLabel}": a copy of the ${objectApiName} block with a nickname of its own, a count of 1 and ${selfLookupFieldNames} set to ${objectNickname}, and a copy of each friend below with its lookup to ${objectApiName} pointed at that copy. Every other line of the file is left as it is.`
                    : `This writes to "${dialogRecipeFileLabel}": the friends below are added to or removed from ${plan.selfReference.copyNickname}. The copy's own lines, the friends it keeps and every other line of the file are left as they are.`],
                sections: [
                    { title: isSetUp ? 'Friends the copy gets' : 'Friends added', count: plan.addedFriendLabels.length, lines: plan.addedFriendLabels },
                    { title: 'Friends removed', count: plan.removedFriendLabels.length, lines: plan.removedFriendLabels }
                ]
            },
            RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL
        );

        if ( confirmation !== RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_SAVE_LABEL ) {
            return false;
        }

        // PLANNED AGAIN AFTER THE ANSWER: THE RECIPE OR THE METADATA CAN HAVE CHANGED WHILE THE CONFIRMATION WAS OPEN
        const confirmedPlan = this.planSave(hub, panelState, saveAction);
        if ( 'refusal' in confirmedPlan ) {
            warnNotWritten(confirmedPlan.refusal);
            return false;
        }

        const writeResult = isSetUp
            ? RecipeSelfReferenceWriter.setUpSelfReference(confirmedPlan.recipeText, confirmedPlan.request)
            : RecipeSelfReferenceWriter.editSelfReference(confirmedPlan.recipeText, confirmedPlan.request);
        if ( !this.writeRecipe(recipeFilePath, writeResult, warnNotWritten) ) {
            return false;
        }

        // A NICKNAME IS WHATEVER THE RECIPE HOLDS AFTER "nickname:", SO EACH IS ESCAPED LIKE THE FILE NAME
        const copyNicknameLabel = RecipeYamlScalar.escapeForNotification(writeResult.copyNickname);
        VSCodeWorkspaceService.showInformationMessage(isSetUp
            ? `Set up the self-reference ${copyNicknameLabel} under ${occurrenceLabel} in "${recipeFileLabel}"${this.describeFriends(' with ', writeResult.addedFriendNicknames)}.`
            : `Changed the self-reference ${copyNicknameLabel} in "${recipeFileLabel}"${this.describeFriends(': added ', writeResult.addedFriendNicknames)}${this.describeFriends('; removed ', writeResult.removedFriendNicknames)}.`);

        return true;

    }

    private static async writeRemoval(hub: IRecipeCockpitHubForTreecipeTab, panelState: IRecipeCockpitPanelState, removeAction: RemoveSelfReferenceAction): Promise<boolean> {

        const { recipeFilePath, objectApiName, objectNickname } = removeAction;
        const recipeFileLabel = RecipeYamlScalar.escapeForNotification(path.basename(recipeFilePath));
        const occurrenceLabel = `${objectApiName} (${objectNickname})`;
        const warnNotWritten = (reason: string) => VSCodeWorkspaceService.showWarningMessage(
            `The self-reference of ${occurrenceLabel} was not removed from "${recipeFileLabel}": ${RecipeYamlScalar.escapeForNotification(reason)}`);

        const plan = this.planRemoval(hub, panelState, removeAction);
        if ( 'refusal' in plan ) {
            warnNotWritten(plan.refusal);
            return false;
        }

        const confirmation = await hub.confirmInPanel(
            `Remove the self-reference of ${occurrenceLabel}?`,
            {
                summary: [`This writes to "${path.basename(recipeFilePath)}": ${plan.selfReference.copyNickname} and everything nested under it are taken out. Every other line of the file is left as it is.`],
                sections: [{ title: 'Friends removed with it', count: plan.removedFriendLabels.length, lines: plan.removedFriendLabels }],
                isDestructive: true
            },
            RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL
        );

        if ( confirmation !== RECIPE_COCKPIT_SELF_REFERENCE_CONFIRM_REMOVE_LABEL ) {
            return false;
        }

        const confirmedPlan = this.planRemoval(hub, panelState, removeAction);
        if ( 'refusal' in confirmedPlan ) {
            warnNotWritten(confirmedPlan.refusal);
            return false;
        }

        const writeResult = RecipeSelfReferenceWriter.removeSelfReference(confirmedPlan.recipeText, confirmedPlan.request);
        if ( !this.writeRecipe(recipeFilePath, writeResult, warnNotWritten) ) {
            return false;
        }

        VSCodeWorkspaceService.showInformationMessage(`Removed the self-reference ${RecipeYamlScalar.escapeForNotification(writeResult.copyNickname)} from "${recipeFileLabel}"${this.describeFriends(', with ', writeResult.removedFriendNicknames)}.`);

        return true;

    }

    /*
        The rules a save is held to, in order, each read from the files as they are now. The first
        one broken is the reason nothing is written.
    */
    private static planSave(hub: IRecipeCockpitHubForTreecipeTab, panelState: IRecipeCockpitPanelState, saveAction: SaveSelfReferenceAction): ISelfReferenceWritePlan | { refusal: string } {

        const current = this.readCurrent(hub, panelState, saveAction);
        if ( 'refusal' in current ) {
            return current;
        }
        const { recipeText, selfReference } = current;
        const describeFriend = (friend: { objectApiName: string; nickname: string }) => `${friend.objectApiName} (${friend.nickname})`;

        if ( saveAction.isSetUp && selfReference.copyNickname !== undefined ) {
            return { refusal: `the recipe already holds the self-reference ${selfReference.copyNickname}. ${RECIPE_COCKPIT_SELF_REFERENCE_RELOAD_ADVICE}` };
        }
        if ( !saveAction.isSetUp && selfReference.copyNickname === undefined ) {
            return { refusal: `the recipe no longer holds a self-reference to change. ${RECIPE_COCKPIT_SELF_REFERENCE_RELOAD_ADVICE}` };
        }

        const chosenFriends = saveAction.friends.map(chosenFriend => (
            selfReference.friends.find(friend => friend.objectApiName === chosenFriend.objectApiName && friend.nickname === chosenFriend.nickname) ?? chosenFriend
        ));
        const goneFriend = chosenFriends.find(chosenFriend => !( 'lookupFieldApiNames' in chosenFriend ));
        if ( goneFriend ) {
            return { refusal: `the ${goneFriend.objectApiName} block ${goneFriend.nickname} is no longer a friend the recipe holds with a lookup to ${saveAction.objectApiName}. ${RECIPE_COCKPIT_SELF_REFERENCE_RELOAD_ADVICE}` };
        }
        const friends = chosenFriends.filter((chosenFriend): chosenFriend is IRecipeCockpitSelfReferenceRead['friends'][number] => 'lookupFieldApiNames' in chosenFriend);

        return {
            recipeText: recipeText,
            selfReference: selfReference,
            request: {
                ...selfReference.target,
                friends: friends.map(friend => ({ objectApiName: friend.objectApiName, nickname: friend.nickname, lookupFieldApiNames: friend.lookupFieldApiNames }))
            },
            addedFriendLabels: friends.filter(friend => !friend.isOnCopy).map(describeFriend),
            // WHAT THE WRITER REMOVES: EVERY FRIEND OF THE COPY WHOSE SOURCE IS NOT CHOSEN, ONE THE MODAL NO LONGER OFFERS INCLUDED
            removedFriendLabels: selfReference.copyFriends
                .filter(copyFriend => !friends.some(friend => friend.nickname === copyFriend.sourceNickname))
                .map(copyFriend => describeFriend({ objectApiName: copyFriend.objectApiName, nickname: copyFriend.sourceNickname ?? copyFriend.nickname }))
        };

    }

    private static planRemoval(hub: IRecipeCockpitHubForTreecipeTab, panelState: IRecipeCockpitPanelState, removeAction: RemoveSelfReferenceAction): ISelfReferenceWritePlan | { refusal: string } {

        const current = this.readCurrent(hub, panelState, removeAction);
        if ( 'refusal' in current ) {
            return current;
        }

        if ( current.selfReference.copyNickname === undefined ) {
            return { refusal: `the recipe no longer holds one. ${RECIPE_COCKPIT_SELF_REFERENCE_RELOAD_ADVICE}` };
        }

        return {
            recipeText: current.recipeText,
            selfReference: current.selfReference,
            request: { ...current.selfReference.target, friends: [] },
            addedFriendLabels: [],
            removedFriendLabels: current.selfReference.copyFriends.map(copyFriend => `${copyFriend.objectApiName} (${copyFriend.nickname})`)
        };

    }

    // THE RECIPE AND THE RUN'S LOOKUPS, READ AGAIN FROM DISK: NEITHER PATH IS THE PANEL'S, AND BOTH ARE CHECKED EACH TIME THEY ARE USED
    private static readCurrent(hub: IRecipeCockpitHubForTreecipeTab, panelState: IRecipeCockpitPanelState,
                                action: Pick<SaveSelfReferenceAction, 'treeKey' | 'recipeFilePath' | 'objectApiName' | 'objectNickname'>): { recipeText: string; selfReference: IRecipeCockpitSelfReferenceRead } | { refusal: string } {

        const { workspaceRoot, objectsWrapperFilePath } = panelState;
        const fakerService = hub.readTreeFakerService(panelState, action.treeKey);

        if ( !hub.isUsableWorkspacePath(action.recipeFilePath, workspaceRoot) || !fakerService ) {
            return { refusal: 'the recipe file no longer exists in this workspace. Re-open the Recipe Cockpit to load the runs currently on disk.' };
        }
        if ( !objectsWrapperFilePath || !hub.isUsableWorkspacePath(objectsWrapperFilePath, workspaceRoot) ) {
            return { refusal: 'the run\'s objects wrapper no longer exists in this workspace, so the lookups of its objects cannot be read. Run "Generate Treecipe" again.' };
        }

        let recipeText: string;
        let parsedObjectsWrapper: unknown;
        try {
            recipeText = fs.readFileSync(action.recipeFilePath, 'utf-8');
            parsedObjectsWrapper = JSON.parse(fs.readFileSync(objectsWrapperFilePath, 'utf-8'));
        } catch {
            return { refusal: 'the recipe file or the run\'s objects wrapper could not be read.' };
        }

        const selfReference = RecipeCockpitSelfReferenceModel.read(recipeText, RecipeCockpitSelfReferenceModel.layoutOf(fakerService), action.objectApiName, action.objectNickname,
                                                                    RecipeCockpitModelBuild.normalizeObjectsWrapper(parsedObjectsWrapper).parentLookupsByObjectApiName);

        return 'refusal' in selfReference ? selfReference : { recipeText: recipeText, selfReference: selfReference };

    }

    private static writeRecipe(recipeFilePath: string, writeResult: RecipeSelfReferenceWriteResult,
                                warnNotWritten: (reason: string) => void): writeResult is Extract<RecipeSelfReferenceWriteResult, { isApplied: true }> {

        if ( 'refusal' in writeResult ) {
            warnNotWritten(writeResult.refusal.message);
            return false;
        }

        fs.writeFileSync(recipeFilePath, writeResult.recipeText);
        return true;

    }

    private static describeFriends(prefix: string, friendNicknames: string[]): string {
        return friendNicknames.length > 0 ? `${prefix}${friendNicknames.map(friendNickname => RecipeYamlScalar.escapeForNotification(friendNickname)).join(', ')}` : '';
    }

}
