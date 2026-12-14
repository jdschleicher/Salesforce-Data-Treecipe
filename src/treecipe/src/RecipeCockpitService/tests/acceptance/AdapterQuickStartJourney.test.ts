jest.mock('vscode', () => require('./RecipeCockpitJourneyFakes').journeyVscodeModule, { virtual: true });
jest.mock('@salesforce/core', () => require('./RecipeCockpitJourneyFakes').journeySalesforceCoreModule);

import { RecipeCockpitJourney } from './RecipeCockpitJourney';
import { PARENT_WHERE_BOX, loadQueriesSent, writesSent } from './AdapterWorkspace';
import { ACME_ACCOUNT_ID, ACME_EXPANSION_ID, ACME_RENEWAL_ID, openAdapterQuoteJourney } from './AdapterQuoteWorkspace';
import { expectEqual } from './TreecipeTabWorkspace';

/*
    #822's journey on the Account-thru-Quote tree: 1,000 Quotes under one Opportunity a reader searched
    for, reached from step 1's quick start with no WHERE typed. The typed-WHERE load beside it reads
    what it read before the quick start existed.
*/

const QUOTE_COUNT = 1000;
const ACME_RECORD = `Acme (${ACME_ACCOUNT_ID})`;
const ACME_RENEWAL_RECORD = `Acme Renewal (${ACME_RENEWAL_ID})`;
const ORG_WRITE_CALL = /^connection\.sobject\(.+\)\.(update|insert|create|delete)$/;

const confirmationOnScreen = (journey: RecipeCockpitJourney) => {
    const screen = journey.screen();
    const [confirmation] = [...screen.findAll('dialog'), ...screen.findAll('alertdialog')];
    return { title: confirmation?.name, lines: confirmation ? screen.lines(confirmation) : [] };
};

describe('Recipe Cockpit journeys: step 1\'s quick start (#822)', () => {

    let journey: RecipeCockpitJourney | undefined;

    afterEach(async () => {
        await journey?.close();
        journey = undefined;
    });

    test('1,000 Quotes under one chosen Opportunity: search Acme, Load and generate Quote, choose Acme Renewal for OpportunityId, and five requests of 200 go in, each Quote under it, no Account or Opportunity created', async () => {

        journey = await openAdapterQuoteJourney();

        await journey.type('Search the parent object for one record', 'Acme');
        await journey.click('button', 'Search for one parent record');
        await journey.click('radio', ACME_RECORD);
        await journey.chooseOption('Generate records of', 'Quote');
        await journey.click('button', 'Load and generate');

        await journey.step('the load read Acme by its Id and only the objects down to Quote, and opened Quote\'s Generate new records view', () => {
            // THE FIRST QUERY IS THE SEARCH FOR Acme; THE LOAD IS WHAT FOLLOWS IT
            const loadQueries = loadQueriesSent(journey!).slice(1);
            expectEqual(loadQueries.map(soql => /\bFROM (\w+)/.exec(soql)?.[1]), ['Account', 'Opportunity', 'Quote'], 'The objects read, parents first');
            expectEqual(loadQueries[0].endsWith(`FROM Account WHERE Id = '${ACME_ACCOUNT_ID}'`), true, `The Account query, which was: ${loadQueries[0]}`);
            expectEqual(loadQueries[2].endsWith(`WHERE OpportunityId IN ('${ACME_RENEWAL_ID}', '${ACME_EXPANSION_ID}')`), true, `The Quote query, which was: ${loadQueries[2]}`);
            const screen = journey!.screen();
            screen.get('text', `Parent: Account · WHERE Id = '${ACME_ACCOUNT_ID}' · 1 record`);
            screen.get('region', 'Generate new records of Quote');
        });

        await journey.chooseOption('Parents of Quote.OpportunityId', 'Choose existing records');
        await journey.type('Search Opportunity records for Quote.OpportunityId', 'Acme Renewal');
        await journey.click('button', 'Search Opportunity records');
        await journey.click('checkbox', ACME_RENEWAL_RECORD);
        await journey.click('button', 'Use ticked records for Quote.OpportunityId');
        await journey.type('Quote records per chosen Opportunity record', String(QUOTE_COUNT));
        await journey.click('button', 'Generate records of Quote');

        await journey.step('the generate confirmation counts 1,000 Quotes and names Acme Renewal as their parent', async () => {
            await journey!.click('button', /^Parents of Quote/);
            const confirmation = confirmationOnScreen(journey!);
            expectEqual(confirmation.title, `Generate ${QUOTE_COUNT} new Quote records?`, 'The confirmation');
            expectEqual(confirmation.lines.some(line => line.includes('OpportunityId → Opportunity -- Choose existing records: Acme Renewal')), true, 'The confirmation names the chosen Opportunity');
        });
        await journey.answerConfirmation('Generate records');
        await journey.waitForNotification(/^Generated \d+ new records/, 0);

        await journey.click('button', 'Insert records of Quote');
        await journey.waitForConfirmation();
        await journey.step('the insert confirmation names Acme Renewal, and nothing is sent before it is answered', async () => {
            await journey!.click('button', /^Fields of Quote/);
            const confirmation = confirmationOnScreen(journey!);
            expectEqual(confirmation.title, `Insert ${QUOTE_COUNT} new Quote records into qa · qa@example.com.qa?`, 'The confirmation');
            expectEqual(confirmation.lines.some(line => line.includes('OpportunityId -- the Id of a chosen Opportunity record: Acme Renewal')), true, 'The confirmation names the chosen Opportunity');
            expectEqual(journey!.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)).length, 0, 'Org writes before the confirmation is answered');
        });
        await journey.answerConfirmation('Insert records');
        await journey.waitForNotification(/ were inserted into qa /, 0);

        await journey.step('five all-or-none requests of 200 Quotes, every one under Acme Renewal, and nothing else written', () => {
            const inserts = writesSent(journey!, 'insert');
            expectEqual(inserts.map(insert => [insert.objectApiName, insert.records.length]), Array.from({ length: 5 }, () => ['Quote', 200]), 'The insert requests');
            expectEqual(inserts.every(insert => JSON.stringify(insert.options) === JSON.stringify({ allowRecursive: false, allOrNone: true })), true, 'Every request is all-or-none');
            const quoteRecords = inserts.flatMap(insert => insert.records) as Array<Record<string, unknown>>;
            expectEqual([...new Set(quoteRecords.map(record => record.OpportunityId))], [ACME_RENEWAL_ID], 'The parent of every new Quote');
            expectEqual(journey!.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call) && !/\(Quote\)\.insert$/.test(orgCall.call)).map(orgCall => orgCall.call), [], 'Writes other than the Quote inserts');
            const notificationText = journey!.notifications.slice(-1)[0]?.text ?? '';
            expectEqual(notificationText.startsWith(`${QUOTE_COUNT} records were inserted into qa · qa@example.com.qa, parents first: ${QUOTE_COUNT} Quote.`), true, `The notification, which was: ${notificationText}`);
        });

    }, 60000);

    test('the typed WHERE beside it loads as before: every object of the tree, the parent by the WHERE typed, and no generate view opened', async () => {

        journey = await openAdapterQuoteJourney();
        await journey.type(PARENT_WHERE_BOX, 'Name = \'Acme\'');
        await journey.click('button', 'Next');
        await journey.click('button', 'Load records');

        await journey.step('one SELECT per object, the Account one by the WHERE typed, and no generate view opened', () => {
            const loadQueries = loadQueriesSent(journey!);
            expectEqual(loadQueries.map(soql => /\bFROM (\w+)/.exec(soql)?.[1]), ['Account', 'Opportunity', 'Quote'], 'The objects read, parents first');
            expectEqual(loadQueries[0].endsWith('FROM Account WHERE Name = \'Acme\''), true, `The Account query, which was: ${loadQueries[0]}`);
            expectEqual(journey!.screen().findAll('region').some(region => region.name === 'Generate new records of Quote'), false, 'A generate view opened');
        });

    }, 60000);

});
