import * as matchers from 'jest-extended';
expect.extend(matchers);

jest.mock('vscode', () => ({}), { virtual: true });

import { IRecipeCockpitLoad, RecipeCockpitLoadProgress } from '../RecipeCockpitLoadProgress';
import {
    IRecipeCockpitLoadStep,
    RECIPE_COCKPIT_LOAD_FAILED_ADVICE,
    RECIPE_COCKPIT_LOAD_STEPS,
    RecipeCockpitLoadKind
} from '../RecipeCockpitLoadProgressConstants';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { IRecipeCockpitLoadPhaseMessage } from '../RecipeCockpitViewModel';

describe('RecipeCockpitLoadProgress (#836)', () => {

    const buildLoad = (kind: RecipeCockpitLoadKind) => {
        const postedMessages: IRecipeCockpitLoadPhaseMessage[] = [];
        const load: IRecipeCockpitLoad = {
            kind: kind,
            runLabel: 'Sep 1',
            panelState: RecipeCockpitService.buildInitialPanelState('/workspace'),
            loadStatusItem: { text: '' },
            postToPanel: message => { postedMessages.push(message); },
            isCurrentLoad: () => true
        };
        return { load, postedMessages };
    };

    function* recipeSteps(recipeCount: number, stepsTaken: string[] = []): Generator<IRecipeCockpitLoadStep, string> {
        yield { stepName: 'readingObjectsWrapper' };
        stepsTaken.push('wrapper');
        for ( let doneCount = 1; doneCount <= recipeCount; doneCount++ ) {
            yield { stepName: 'readingRecipes', doneCount: doneCount, totalCount: recipeCount };
            stepsTaken.push(`recipe ${doneCount}`);
        }
        return 'loaded';
    }

    const describeStep = ({ message, doneCount, totalCount }: IRecipeCockpitLoadPhaseMessage) => totalCount === undefined ? message : `${message}, ${doneCount} of ${totalCount}`;

    it('posts each step with the run, a count only where the total is known, and answers the result', async () => {

        const { load, postedMessages } = buildLoad('switch');

        await expect(RecipeCockpitLoadProgress.runSteps(load, recipeSteps(1))).resolves.toBe('loaded');

        expect(postedMessages).toEqual([
            { command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.readingObjectsWrapper, loadKind: 'switch', runLabel: 'Sep 1' },
            { command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.readingRecipes, loadKind: 'switch', runLabel: 'Sep 1', doneCount: 1, totalCount: 1 }
        ]);
        expect(load.loadStatusItem.text).toBe(`$(sync~spin) Recipe Cockpit: ${RECIPE_COCKPIT_LOAD_STEPS.readingRecipes}…`);

    });

    it('posts the first and last count of a long step, and one every 100 ms between them', async () => {

        const { load, postedMessages } = buildLoad('open');
        let now = 1000;
        jest.spyOn(Date, 'now').mockImplementation(() => now);
        function* slowRecipes(): Generator<IRecipeCockpitLoadStep, void> {
            for ( let doneCount = 1; doneCount <= 8; doneCount++ ) {
                yield { stepName: 'readingRecipes', doneCount: doneCount, totalCount: 8 };
                now += 40;
            }
        }

        await RecipeCockpitLoadProgress.runSteps(load, slowRecipes());

        expect(postedMessages.map(describeStep)).toEqual([1, 4, 7, 8].map(doneCount => `Reading recipes, ${doneCount} of 8`));

    });

    it('lets the host take other messages at each step, and does no more work once a newer load replaced it', async () => {

        const { load } = buildLoad('switch');
        const stepsTaken: string[] = [];
        let isCurrent = true;
        load.isCurrentLoad = () => isCurrent;
        load.postToPanel = message => {
            // A MESSAGE FROM THE PANEL IS HEARD ONLY IF THE LOAD YIELDS TO THE EVENT LOOP
            if ( message.message === RECIPE_COCKPIT_LOAD_STEPS.readingRecipes ) { setImmediate(() => { isCurrent = false; }); }
        };
        // THE IMMEDIATE ABOVE IS QUEUED BEFORE THE STEP'S OWN YIELD
        await expect(RecipeCockpitLoadProgress.runSteps(load, recipeSteps(3, stepsTaken))).resolves.toBeUndefined();

        expect(stepsTaken).toEqual(['wrapper']);

    });

    it('reads a run again in one step, so an edit of its live cards cannot land halfway', async () => {

        const { load, postedMessages } = buildLoad('reload');

        await expect(RecipeCockpitLoadProgress.runSteps(load, recipeSteps(3))).resolves.toBe('loaded');

        expect(postedMessages.map(describeStep)).toEqual([RECIPE_COCKPIT_LOAD_STEPS.rereadingRun]);

    });

    it('does not start reading a run again once a newer load replaced it', async () => {

        const { load } = buildLoad('reload');
        const stepsTaken: string[] = [];
        load.isCurrentLoad = () => false;

        await expect(RecipeCockpitLoadProgress.runSteps(load, recipeSteps(3, stepsTaken))).resolves.toBeUndefined();

        expect(stepsTaken).toEqual([]);

    });

    it('is what a reopened panel is told, in place of an earlier load\'s failure', async () => {

        const { load, postedMessages } = buildLoad('open');
        load.panelState.loadFailedMessage = { command: 'loadFailed', message: 'disk' };

        await RecipeCockpitLoadProgress.reportStep(load, { stepName: 'drawing' });

        expect(RecipeCockpitService.buildReplayMessages(load.panelState)).toEqual(postedMessages);

    });

    describe('describeTarget', () => {

        const latestRun = { runFolderName: 'run-2', label: 'Latest' };
        const customTreeOfLatestRun = { runFolderName: 'run-2', label: 'Latest · custom-A', customTreeFolderName: 'custom-A' };

        const stateShowing = (selectedRunFolderName: string | undefined) => {
            const panelState = RecipeCockpitService.buildInitialPanelState('/workspace');
            if ( selectedRunFolderName !== undefined ) {
                panelState.recipeDataMessage = {
                    command: 'recipeData',
                    renderSequence: 1,
                    recipe: { runs: [], selectedRunFolderName: selectedRunFolderName, objects: [], trees: [], notices: [], emptyStateMessage: '' }
                };
            }
            return panelState;
        };

        it.each([
            ['nothing on screen', undefined, latestRun, { kind: 'open', runLabel: 'Latest' }],
            ['only the no-run notice on screen', '', latestRun, { kind: 'open', runLabel: 'Latest' }],
            ['another run on screen', 'run-1', latestRun, { kind: 'switch', runLabel: 'Latest' }],
            ['a custom tree of the run on screen', 'run-2', customTreeOfLatestRun, { kind: 'switch', runLabel: 'Latest · custom-A' }],
            ['the same run on screen', 'run-2', latestRun, { kind: 'reload' }]
        ])('given %s', (_situation, runOnScreen, targetRun, expectedTarget) => {
            expect(RecipeCockpitLoadProgress.describeTarget(stateShowing(runOnScreen), targetRun)).toEqual(expectedTarget);
        });

    });

    it('says what failed and what to do, for a run on screen and for none', () => {

        expect(RecipeCockpitLoadProgress.buildFailureMessage(new Error('EIO.'), 'switch')).toBe(`The Recipe Cockpit could not finish loading: EIO. ${RECIPE_COCKPIT_LOAD_FAILED_ADVICE.switch}`);
        expect(RecipeCockpitLoadProgress.buildFailureMessage('no disk', 'open')).toBe(`The Recipe Cockpit could not finish loading: no disk. ${RECIPE_COCKPIT_LOAD_FAILED_ADVICE.open}`);
        // THE RUN LIST ALREADY SHOWS A RELOADED RUN, SO IT CANNOT BE CHOSEN AGAIN
        expect(RecipeCockpitLoadProgress.buildFailureMessage('no disk', 'reload')).toEndWith('Run "Open Recipe Cockpit" to read this run again.');

    });

});
