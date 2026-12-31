jest.mock('vscode', () => require('./RecipeCockpitJourneyFakes').journeyVscodeModule, { virtual: true });
jest.mock('@salesforce/core', () => require('./RecipeCockpitJourneyFakes').journeySalesforceCoreModule);

import { RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY } from '../../RecipeCockpitFeatureFlagsHost';
import { RecipeCockpitJourney } from './RecipeCockpitJourney';

/*
    #867: a reader opens the Feature Flags page from the FF button, turns the sample flag on, finds
    it still on after closing and reopening the cockpit, resets it and goes back to the cockpit.
    One test per step on one open cockpit: each starts where the last one left the reader.
*/
describe('Recipe Cockpit journey: the Feature Flags page (#867)', () => {

    let journey: RecipeCockpitJourney;

    beforeAll(async () => {
        journey = await new RecipeCockpitJourney().open('historyWorkspace');
    });

    afterAll(async () => {
        await journey?.close();
    });

    test('the FF button says no flag is on, and opens the page in place of the cockpit', async () => {

        await journey.click('button', 'Feature flags, 0 of 1 on');

        const screen = journey.screen();
        const page = screen.get('region', 'Feature flags');
        expect(screen.get('switch', 'Show flag ids', page).states).not.toContain('checked');
        screen.get('text', 'Default: off', page);
        expect(screen.findAll('combobox').map(node => node.name)).not.toContain('Treecipe');
        expect(screen.findAll('text').filter(node => node.name.startsWith('Id: '))).toEqual([]);

    });

    test('turning the sample flag on shows each flag\'s id, and the button reads one flag on', async () => {

        await journey.click('switch', 'Show flag ids');

        const screen = journey.screen();
        expect(screen.get('switch', 'Show flag ids').states).toContain('checked');
        screen.get('text', 'Id: showFeatureFlagIds');
        screen.get('button', 'Feature flags, 1 of 1 on');
        expect(journey.workspaceStateValues.has(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY)).toBe(false);
        expect(journey.globalStateValues.get(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY)).toEqual({ version: 1, enabledByFlagId: { showFeatureFlagIds: true } });

    });

    test('the flag is still on after the cockpit is closed and opened again', async () => {

        await journey.reopen();

        journey.screen().get('button', 'Feature flags, 1 of 1 on');
        journey.screen().get('combobox', 'Treecipe');

    });

    test('"Reset all to defaults" asks first, then turns the flag off', async () => {

        await journey.click('button', 'Feature flags, 1 of 1 on');
        await journey.click('button', 'Reset all to defaults');
        await journey.waitForConfirmation();
        await journey.answerConfirmation('Reset');

        const screen = journey.screen();
        expect(screen.get('switch', 'Show flag ids').states).not.toContain('checked');
        screen.get('button', 'Feature flags, 0 of 1 on');
        expect(journey.globalStateValues.has(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY)).toBe(false);

    });

    test('Back shows the cockpit again', async () => {

        await journey.click('button', '← Back to the cockpit');

        const screen = journey.screen();
        expect(screen.findAll('region').map(node => node.name)).not.toContain('Feature flags');
        screen.get('combobox', 'Treecipe');

    });

});
