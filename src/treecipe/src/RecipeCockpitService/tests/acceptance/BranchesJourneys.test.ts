jest.mock('vscode', () => require('./RecipeCockpitJourneyFakes').journeyVscodeModule, { virtual: true });
jest.mock('@salesforce/core', () => require('./RecipeCockpitJourneyFakes').journeySalesforceCoreModule);

import { RecipeCockpitJourney } from './RecipeCockpitJourney';
import { BRANCHES_JOURNEYS, openBranchesJourney } from './BranchesJourneys';

/*
    #765's Branches tab journeys, each on a cockpit of its own, opened on the shared tree's Branches tab.
*/
describe('Recipe Cockpit journeys: the Branches tab (#765, #766, #767, #768)', () => {

    let journey: RecipeCockpitJourney | undefined;

    afterEach(async () => {
        await journey?.close();
        journey = undefined;
    });

    test.each(BRANCHES_JOURNEYS)('$name', async (branchesJourney) => {
        journey = await openBranchesJourney();
        await branchesJourney.run(journey);
    }, 60000);

});
