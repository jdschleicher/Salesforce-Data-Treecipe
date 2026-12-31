import * as vscode from 'vscode';

import { VSCodeWorkspaceService } from '../VSCodeWorkspace/VSCodeWorkspaceService';
import {
    IRecipeCockpitStoredFeatureFlags,
    RECIPE_COCKPIT_FEATURE_FLAGS,
    RECIPE_COCKPIT_FEATURE_FLAGS_VERSION,
    RecipeCockpitFeatureFlagId,
    RecipeCockpitFeatureFlags
} from './RecipeCockpitFeatureFlags';
import {
    RECIPE_COCKPIT_FEATURE_FLAGS_NOT_SAVED_MESSAGE,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_BUTTON,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_SUMMARY,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_TITLE,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_NEEDS_LOAD_MESSAGE
} from './RecipeCockpitFeatureFlagsConstants';
// TYPES ONLY: THE HUB IMPORTS THIS HOST, AND A HOST NEVER LOADS THE HUB'S CODE; IT CALLS IT THROUGH IRecipeCockpitHubForFeatureFlags
import type { RecipeCockpitService } from './RecipeCockpitService';
import type {
    IRecipeCockpitPanelMessage,
    IRecipeCockpitWorkspaceState
} from './RecipeCockpitViewModel';

/*
    The Feature Flags page's host half (#867): a toggle and "Reset all to defaults", and the user's
    choices kept in the extension's GLOBAL state, so they follow the user across workspaces and no
    file of a cloned repository can turn a flag on.
*/

// EVERY FLAG'S VALUE IN REGISTRY ORDER, POSTED AFTER EVERY ready AND AFTER EVERY CHANGE
export interface IRecipeCockpitFeatureFlagsMessage {
    command: 'featureFlags';
    enabledByIndex: boolean[];
}

export const RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY = 'treecipe.recipeCockpit.featureFlags';

export type IRecipeCockpitHubForFeatureFlags = Readonly<Pick<typeof RecipeCockpitService,
    'confirmInPanel' |
    'postToPanel' |
    'recipeCockpitGlobalState' |
    'recipeCockpitPanelState'>>;

// THE PANEL COMMANDS AND ACTION KINDS THIS HOST OWNS: THE HUB HANDS EACH ONE HERE, AND NO OTHER FILE HAS A case FOR IT
export const RECIPE_COCKPIT_FEATURE_FLAGS_COMMANDS = ['setFeatureFlag', 'resetFeatureFlags'] as const;

export const RECIPE_COCKPIT_FEATURE_FLAGS_ACTION_KINDS = ['setFeatureFlag', 'resetFeatureFlags'] as const;

export type RecipeCockpitFeatureFlagsPanelAction =
    | { kind: 'setFeatureFlag'; flagIndex: number; isEnabled: boolean }
    | { kind: 'resetFeatureFlags' };

export class RecipeCockpitFeatureFlagsHost {

    static isFeatureFlagsCommand(command: unknown): boolean {
        return RECIPE_COCKPIT_FEATURE_FLAGS_COMMANDS.some(featureFlagsCommand => featureFlagsCommand === command);
    }

    static isFeatureFlagsPanelAction(panelAction: { kind: string }): panelAction is RecipeCockpitFeatureFlagsPanelAction {
        return RECIPE_COCKPIT_FEATURE_FLAGS_ACTION_KINDS.some(featureFlagsActionKind => featureFlagsActionKind === panelAction.kind);
    }

    /*
        Routed whatever is on screen, as the CHANGELOG button is: the page is open to the empty
        state and to a failed load too. A toggle names a flag by its INDEX in the registry, which is
        fixed in code, so the registry is the allow-list and no model is needed to check it against.
    */
    static routePanelMessage(panelMessage: IRecipeCockpitPanelMessage): RecipeCockpitFeatureFlagsPanelAction | undefined {

        switch ( panelMessage.command ) {

            case 'setFeatureFlag': {

                const { flagIndex, isEnabled } = panelMessage;

                return RecipeCockpitFeatureFlags.isFlagIndex(flagIndex) && typeof isEnabled === 'boolean'
                    ? { kind: 'setFeatureFlag', flagIndex: flagIndex, isEnabled: isEnabled }
                    : undefined;

            }

            case 'resetFeatureFlags':
                return { kind: 'resetFeatureFlags' };

        }

        return undefined;

    }

    static async executePanelAction(hub: IRecipeCockpitHubForFeatureFlags, cockpitPanel: vscode.WebviewPanel, panelAction: RecipeCockpitFeatureFlagsPanelAction) {

        if ( panelAction.kind === 'setFeatureFlag' ) {

            const choicesByFlagId = this.readChoices(hub.recipeCockpitGlobalState);
            choicesByFlagId[RECIPE_COCKPIT_FEATURE_FLAGS[panelAction.flagIndex].flagId] = panelAction.isEnabled;
            await this.saveAndPost(hub, cockpitPanel, { version: RECIPE_COCKPIT_FEATURE_FLAGS_VERSION, enabledByFlagId: { ...choicesByFlagId } });
            return;

        }

        // THE CONFIRMATION IS DRAWN ONLY OVER A COCKPIT THE PANEL HAS DRAWN, SO WITHOUT ONE THE READER IS TOLD WHY NOTHING WAS ASKED
        const panelState = hub.recipeCockpitPanelState;
        if ( !panelState.recipeDataMessage || panelState.acknowledgedRenderSequence !== panelState.recipeDataMessage.renderSequence ) {
            VSCodeWorkspaceService.showWarningMessage(RECIPE_COCKPIT_FEATURE_FLAGS_RESET_NEEDS_LOAD_MESSAGE);
            return;
        }

        const chosenLabel = await hub.confirmInPanel(RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_TITLE,
            { summary: [RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_SUMMARY] },
            RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_BUTTON);

        if ( chosenLabel === RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_BUTTON ) {
            await this.saveAndPost(hub, cockpitPanel, undefined);
        }

    }

    // WHETHER A FLAG IS ON FOR THIS USER: WHAT HOST CODE BEHIND A FLAG ASKS
    static isEnabled(globalState: IRecipeCockpitWorkspaceState | undefined, flagId: RecipeCockpitFeatureFlagId): boolean {
        return RecipeCockpitFeatureFlags.isEnabled(flagId, RecipeCockpitFeatureFlags.listEnabled(this.readChoices(globalState)));
    }

    static postFeatureFlags(hub: IRecipeCockpitHubForFeatureFlags, cockpitPanel: vscode.WebviewPanel) {
        hub.postToPanel(cockpitPanel, {
            command: 'featureFlags',
            enabledByIndex: RecipeCockpitFeatureFlags.listEnabled(this.readChoices(hub.recipeCockpitGlobalState))
        });
    }

    private static readChoices(globalState: IRecipeCockpitWorkspaceState | undefined): Record<string, boolean> {

        try {
            return RecipeCockpitFeatureFlags.readStoredChoices(globalState?.get<unknown>(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY));
        } catch {
            return RecipeCockpitFeatureFlags.readStoredChoices(undefined);
        }

    }

    // WHAT IS POSTED IS READ BACK FROM THE STORE, SO A WRITE THAT DID NOT LAND IS NEVER DRAWN AS IF IT HAD
    private static async saveAndPost(hub: IRecipeCockpitHubForFeatureFlags, cockpitPanel: vscode.WebviewPanel, storedFeatureFlags: IRecipeCockpitStoredFeatureFlags | undefined) {

        const globalState = hub.recipeCockpitGlobalState;
        let isSaved = false;

        try {
            if ( globalState ) {
                await globalState.update(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY, storedFeatureFlags);
                isSaved = true;
            }
        } catch {
            isSaved = false;
        }

        if ( !isSaved ) {
            VSCodeWorkspaceService.showWarningMessage(RECIPE_COCKPIT_FEATURE_FLAGS_NOT_SAVED_MESSAGE);
        }

        this.postFeatureFlags(hub, cockpitPanel);

    }

}
