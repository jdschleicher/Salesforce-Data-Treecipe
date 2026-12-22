import type * as vscode from 'vscode';
import {
    IRecipeCockpitLoadStep,
    RECIPE_COCKPIT_LOAD_FAILED_ADVICE_WITH_RUN,
    RECIPE_COCKPIT_LOAD_FAILED_ADVICE_WITHOUT_RUN,
    RECIPE_COCKPIT_LOAD_STEPS,
    RecipeCockpitLoadKind,
    RecipeCockpitLoadStepName
} from './RecipeCockpitLoadProgressConstants';
import { RecipeCockpitDrawnModel } from './RecipeCockpitDrawnModel';
import { RecipeCockpitModelBuild } from './RecipeCockpitModelBuild';
import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';
import {
    IRecipeCockpitLoadPhaseMessage,
    IRecipeCockpitPanelState,
    IRecipeCockpitRunViewModel
} from './RecipeCockpitViewModel';

/*
    One load of the Recipe Cockpit, walked a step at a time (#836): each step is named in the panel
    and the status bar, and the host then yields, so the message is delivered and a run the reader
    chooses meanwhile is heard. A load a newer one replaced stops at its next step.
*/

// A COUNTED STEP IS POSTED AT MOST THIS OFTEN, SO A RUN OF HUNDREDS OF RECIPES IS NOT SLOWED BY SAYING SO
const COUNTED_STEP_POST_INTERVAL_MS = 100;

export interface IRecipeCockpitLoad {
    kind: RecipeCockpitLoadKind;
    runLabel?: string;
    panelState: IRecipeCockpitPanelState;
    loadStatusItem: Pick<vscode.StatusBarItem, 'text'>;
    postToPanel: (loadPhaseMessage: IRecipeCockpitLoadPhaseMessage) => void;
    isCurrentLoad: () => boolean;
}

export interface IRecipeCockpitLoadTarget {
    kind: RecipeCockpitLoadKind;
    runLabel?: string;
}

export class RecipeCockpitLoadProgress {

    /*
        What a load is, from the picker entry it opens and the one on screen. targetRun is undefined
        while the runs on disk are not listed yet and none was asked for by name.
    */
    static describeTarget(panelState: IRecipeCockpitPanelState, targetRun: IRecipeCockpitRunViewModel | undefined): IRecipeCockpitLoadTarget {

        const recipeOnScreen = panelState.recipeDataMessage?.recipe;

        if ( !recipeOnScreen?.selectedRunFolderName ) {
            return { kind: 'open', runLabel: targetRun?.label };
        }

        const isRunOnScreen = !!targetRun
            && RecipeCockpitDrawnModel.buildRunPickerKey(targetRun.runFolderName, targetRun.customTreeFolderName)
                === RecipeCockpitDrawnModel.buildRunPickerKey(recipeOnScreen.selectedRunFolderName, recipeOnScreen.selectedCustomTreeFolderName);

        return isRunOnScreen ? { kind: 'reload' } : { kind: 'switch', runLabel: targetRun?.label };

    }

    static buildStatusBarText(stepName: RecipeCockpitLoadStepName): string {

        return `$(sync~spin) Recipe Cockpit: ${RECIPE_COCKPIT_LOAD_STEPS[stepName]}…`;

    }

    // ANSWERS WHETHER THE LOAD IS STILL THE ONE THE PANEL IS WAITING FOR, ASKED AFTER THE HOST YIELDED
    static async reportStep(load: IRecipeCockpitLoad, step: IRecipeCockpitLoadStep): Promise<boolean> {

        const loadPhaseMessage: IRecipeCockpitLoadPhaseMessage = {
            command: 'loadPhase',
            message: RECIPE_COCKPIT_LOAD_STEPS[step.stepName],
            loadKind: load.kind,
            ...( load.runLabel ? { runLabel: load.runLabel } : {} ),
            ...( step.totalCount !== undefined ? { doneCount: step.doneCount, totalCount: step.totalCount } : {} )
        };

        load.panelState.loadPhaseMessage = loadPhaseMessage;
        // A FAILURE BEFORE THIS LOAD IS NOT THIS ONE'S, SO A REOPENED PANEL IS TOLD THE STEP INSTEAD
        load.panelState.loadFailedMessage = undefined;
        load.loadStatusItem.text = this.buildStatusBarText(step.stepName);
        load.postToPanel(loadPhaseMessage);

        await this.yieldToExtensionHost();

        return load.isCurrentLoad();

    }

    /*
        Runs a load's steps to its result, or to undefined once a newer load replaced it.

        A reload is read without yielding between its steps: its cards stay live, so an edit taken
        halfway would be missing from the model that then replaces them.
    */
    static async runSteps<TLoaded>(load: IRecipeCockpitLoad, loadSteps: Generator<IRecipeCockpitLoadStep, TLoaded>): Promise<TLoaded | undefined> {

        if ( load.kind === 'reload' ) {
            return await this.reportStep(load, { stepName: 'rereadingRun' }) ? RecipeCockpitModelBuild.runLoadStepsToEnd(loadSteps) : undefined;
        }

        let reportedStepName: RecipeCockpitLoadStepName | undefined;
        let reportedAt = 0;
        let nextStep = loadSteps.next();

        while ( nextStep.done !== true ) {

            const step = nextStep.value;
            const isWorthReporting = step.stepName !== reportedStepName
                || step.doneCount === step.totalCount
                || Date.now() - reportedAt >= COUNTED_STEP_POST_INTERVAL_MS;

            if ( isWorthReporting ) {
                reportedStepName = step.stepName;
                reportedAt = Date.now();
                if ( !await this.reportStep(load, step) ) {
                    return undefined;
                }
            }

            nextStep = loadSteps.next();

        }

        return nextStep.value;

    }

    static buildFailureMessage(loadError: unknown, isRunOnScreen: boolean): string {

        // THE ADVICE IS A SENTENCE OF ITS OWN, WHETHER OR NOT THE ERROR ENDED ITS OWN
        const failureText = RecipeCockpitUntrustedValue.describeThrown(loadError).replace(/[.\s]+$/, '');

        return `The Recipe Cockpit could not finish loading: ${failureText}. ${isRunOnScreen ? RECIPE_COCKPIT_LOAD_FAILED_ADVICE_WITH_RUN : RECIPE_COCKPIT_LOAD_FAILED_ADVICE_WITHOUT_RUN}`;

    }

    /*
        VS Code batches webview posts and status bar writes and flushes them when the event-loop
        turn ends, so a load that never yields narrates nothing however many steps it reports.
    */
    private static async yieldToExtensionHost(): Promise<void> {

        return new Promise<void>(resolveYield => setImmediate(resolveYield));

    }

}
