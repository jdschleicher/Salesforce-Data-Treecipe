/*
    What the Recipe Cockpit says while a run loads (#836): each step's name, what the reader can do
    meanwhile, and what to do after a failure. Imports nothing, so the panel's loading section and
    the host that runs the steps read the same words.
*/

export const RECIPE_COCKPIT_LOAD_STEPS = {
    findingRuns: 'Finding generated recipe runs',
    readingObjectsWrapper: 'Reading the objects wrapper',
    readingRecipes: 'Reading recipes',
    readingLayoutsAndRules: 'Reading page layouts and validation rules',
    drawing: 'Drawing the cards',
    rereadingRun: 'Reading this run again'
} as const;

export type RecipeCockpitLoadStepName = keyof typeof RECIPE_COCKPIT_LOAD_STEPS;

// doneCount AND totalCount ONLY WHERE THE TOTAL IS KNOWN: A STEP WITHOUT THEM SHOWS NO MEASURE, NEVER A GUESSED ONE
export interface IRecipeCockpitLoadStep {
    stepName: RecipeCockpitLoadStepName;
    doneCount?: number;
    totalCount?: number;
}

/*
    open: no run on screen yet. switch: another run's cards are on screen and are being replaced.
    reload: the run on screen is read again after a change to it.
*/
export type RecipeCockpitLoadKind = 'open' | 'switch' | 'reload';

export const RECIPE_COCKPIT_LOAD_NOTES: Readonly<Record<RecipeCockpitLoadKind, string>> = Object.freeze({
    open: 'You can close this panel; the cockpit loads again when you reopen it.',
    switch: 'You can choose a different run or close this panel; edits are paused until it opens.',
    reload: ''
});

export const RECIPE_COCKPIT_LOAD_RING_LABEL = 'Loading the Recipe Cockpit';

export const RECIPE_COCKPIT_LOAD_NOT_DRAWN_MESSAGE = 'Loading stopped: this run could not be drawn.';

// THE RUN LIST ALREADY SHOWS A RELOADED RUN, SO CHOOSING IT AGAIN DOES NOTHING: ITS ADVICE NAMES THE COMMAND
export const RECIPE_COCKPIT_LOAD_FAILED_ADVICE: Readonly<Record<RecipeCockpitLoadKind, string>> = Object.freeze({
    open: 'Run "Open Recipe Cockpit" again, or "Generate Treecipe" to write a new run.',
    switch: 'The run on screen is unchanged and can still be used. Choose the run again to retry, or choose another one.',
    reload: 'The cards may not show your latest change. Run "Open Recipe Cockpit" to read this run again.'
});
