jest.mock('vscode', () => require('./acceptance/RecipeCockpitJourneyFakes').journeyVscodeModule, { virtual: true });
jest.mock('@salesforce/core', () => require('./acceptance/RecipeCockpitJourneyFakes').journeySalesforceCoreModule);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { performance } from 'perf_hooks';
import { RecipeCockpitJourney } from './acceptance/RecipeCockpitJourney';
import { ILargeProjectSize, LargeProjectFixture } from './mocks/largeProject/LargeProjectFixture';
import { RecipeCockpitLoadCache } from '../RecipeCockpitLoadCache';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { RECIPE_COCKPIT_GENERATE_TREECIPE_ACTION_LABEL, RECIPE_COCKPIT_RUN_PICKER_LABEL } from '../RecipeCockpitShellConstants';

/*
    How long the Recipe Cockpit's host takes to load a run (#802): a first open in a window, a reopen,
    and the reload "Save as new Treecipe" ends in, timed around loadRecipeIntoPanel on a project
    Generate Treecipe has just run on. The journey harness posts the model through
    copyAsVsCodeDelivers, so the time includes serializing it as VS Code does.

    By default it runs on a small project, so the journey keeps working, and asserts nothing about
    time. TREECIPE_LOAD_TIMING=1 runs it on 1000 objects of 150 fields (the project DESIGN.md's table
    was measured on) and holds the save's reload to its budget. Opening still builds and posts the
    whole run's model, so its budgets are logged, not held, until a load reads one tree at a time. The harness copies and hashes the workspace
    at every step, so that run takes a few minutes; only the timed loads count.
*/
const IS_TIMING_RUN = process.env.TREECIPE_LOAD_TIMING === '1';
const PROJECT_SIZE: ILargeProjectSize = IS_TIMING_RUN
    ? { objectCount: 1000, fieldsPerObject: 150, chainLength: 5 }
    : { objectCount: 10, fieldsPerObject: 6, chainLength: 5 };

// HOST MILLISECONDS ON THE 1000-OBJECT PROJECT; DESIGN.md "Load timing" HAS WHAT EACH WAS BEFORE
const LOAD_BUDGET_MS = { customTreecipeSave: 250 };
const LOGGED_OPEN_BUDGET_MS = { firstOpen: 2000, reopen: 1000 };

const FIRST_TREE_FOLDER_NAME = `${LargeProjectFixture.objectApiName(0)}-thru-${LargeProjectFixture.objectApiName(4)}`;

describe('Recipe Cockpit load timing (#802)', () => {

    let fixtureRoot: string;
    let journey: RecipeCockpitJourney | undefined;

    beforeAll(() => {
        fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-large-project-'));
        LargeProjectFixture.write(path.join(fixtureRoot, 'largeProject'), PROJECT_SIZE);
    });

    afterAll(async () => {
        await journey?.close();
        fs.rmSync(fixtureRoot, { recursive: true, force: true });
    });

    // HOW LONG EACH loadRecipeIntoPanel THE ACTION STARTED TOOK, IN ORDER
    async function timeLoads(timedAction: () => Promise<void>): Promise<number[]> {
        const loadMilliseconds: number[] = [];
        const realLoad = RecipeCockpitService.loadRecipeIntoPanel.bind(RecipeCockpitService);
        const loadSpy = jest.spyOn(RecipeCockpitService, 'loadRecipeIntoPanel').mockImplementation(async (...loadArguments) => {
            const startedAt = performance.now();
            try {
                return await realLoad(...loadArguments);
            } finally {
                loadMilliseconds.push(performance.now() - startedAt);
            }
        });
        try {
            await timedAction();
        } finally {
            loadSpy.mockRestore();
        }
        return loadMilliseconds;
    }

    test(`first open, reopen and the reload after Save as new Treecipe, on ${PROJECT_SIZE.objectCount} objects of ${PROJECT_SIZE.fieldsPerObject} fields`, async () => {

        journey = new RecipeCockpitJourney();
        journey.settings.set('salesforce-data-treecipe.selectedFakerService', 'faker-js');
        journey.settleStallLimitMs = 600000;
        await journey.open('largeProject', { fixtureRoot: fixtureRoot });
        await journey.click('button', RECIPE_COCKPIT_GENERATE_TREECIPE_ACTION_LABEL);

        RecipeCockpitLoadCache.clear();
        const [firstOpenMs] = await timeLoads(() => journey.reopen());
        const [reopenMs] = await timeLoads(() => journey.reopen());

        await journey.click('button', 'Customize and create new recipe');
        await journey.click('button', `Remove ${LargeProjectFixture.objectApiName(4)} from the new recipe`);
        await journey.click('button', 'Save as new Treecipe');
        const [customTreecipeSaveMs] = await timeLoads(() => journey.click('button', 'Save'));

        const runPicker = journey.screen().get('combobox', RECIPE_COCKPIT_RUN_PICKER_LABEL);
        expect(String(runPicker.value)).toMatch(new RegExp(` · custom-${FIRST_TREE_FOLDER_NAME}$`));

        const timings = { firstOpenMs: Math.round(firstOpenMs), reopenMs: Math.round(reopenMs), customTreecipeSaveMs: Math.round(customTreecipeSaveMs) };
        if ( IS_TIMING_RUN ) {
            console.log(`Recipe Cockpit load timing on ${PROJECT_SIZE.objectCount} × ${PROJECT_SIZE.fieldsPerObject}: ${JSON.stringify(timings)}, open budgets ${JSON.stringify(LOGGED_OPEN_BUDGET_MS)}`);
            expect(timings.customTreecipeSaveMs).toBeLessThanOrEqual(LOAD_BUDGET_MS.customTreecipeSave);
        }

    }, IS_TIMING_RUN ? 3600000 : 120000);

});
