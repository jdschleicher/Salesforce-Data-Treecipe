import { RECIPE_COCKPIT_DATASET_NO_RECORDS_NOTE } from '../../RecipeCockpitDatasetsTabConstants';
import * as fs from 'fs';
import * as path from 'path';
import { RecipeCockpitJourney } from './RecipeCockpitJourney';
import {
    ACCOUNT_COUNT,
    ACCOUNT_IDS,
    ADAPTER_TAB_NAME,
    CONTACT_ID,
    INSERT_ATTEMPTS_FOLDER,
    OLD_CONTACT_TITLE,
    PARENT_WHERE,
    SNAPSHOT_FILE_PATTERN,
    UPDATE_ATTEMPTS_FOLDER,
    chooseParent,
    loadQueriesSent,
    updatesSent,
    writesSent
} from './AdapterWorkspace';
import { RECIPE_RELATIVE_PATH, TREE_NAME, expectEqual, readWorkspaceFile } from './TreecipeTabWorkspace';

/*
    The Treecipe Adapter's journeys (#580), each on a cockpit of its own: load what an org already holds
    for a tree, mark the rows to change and generate new values cell by cell (#721), update those
    records (old values saved first), and restore them -- and the three ways an update, a load and a restore must stop short. #566 moves
    this tab's host code, and these must pass unchanged across it.
*/

export interface IAdapterJourney {
    name: string;
    run(journey: RecipeCockpitJourney): Promise<void>;
}

const ONE_TIME_FRONTDOOR_URI = 'https://acme--qa.sandbox.my.salesforce.com/secur/frontdoor.jsp?otp=ONE-TIME-CODE';
const TYPED_CONTACT_TITLE = 'Head of Field Trials';
const ORG_WRITE_CALL = /^connection\.sobject\(.+\)\.(update|insert|create|delete)$/;
const confirmationTitle = (journey: RecipeCockpitJourney) => {
    const screen = journey.screen();
    return [...screen.findAll('dialog'), ...screen.findAll('alertdialog')].map(confirmation => confirmation.name);
};
// A RECORD AS SENT, WITHOUT THE attributes ENTRY jsforce READS ITS TYPE FROM
const fieldsOf = (record: Record<string, unknown>) => Object.fromEntries(Object.entries(record).filter(([fieldName]) => fieldName !== 'attributes'));
const adapterPanelLines = (journey: RecipeCockpitJourney) => journey.screen().lines(journey.screen().get('tabpanel', ADAPTER_TAB_NAME));

// LOAD, THEN ONE ACCOUNT AND THE CONTACT MARKED AND GIVEN A NEW VALUE EACH, AS EVERY UPDATE AND RESTORE NEEDS FIRST
async function loadAndChange(journey: RecipeCockpitJourney): Promise<void> {
    await chooseParent(journey);
    await journey.click('button', 'Load records');
    await journey.click('button', `Mark to update Account ${ACCOUNT_IDS[0]}`);
    await journey.click('button', `Generate a value for Region__c of Account ${ACCOUNT_IDS[0]}`);
    await journey.click('button', `Mark to update Contact ${CONTACT_ID}`);
    await journey.click('button', `Generate a value for Title__c of Contact ${CONTACT_ID}`);
}

const writtenSnapshotPath = (journey: RecipeCockpitJourney) => {
    const snapshotPaths = journey.fileChanges.filter(fileChange => fileChange.change === 'written' && SNAPSHOT_FILE_PATTERN.test(fileChange.relativePath)).map(fileChange => fileChange.relativePath);
    if ( snapshotPaths.length !== 1 ) {
        throw new Error(`expected one snapshot written, but found ${JSON.stringify(snapshotPaths)}. The notifications: ${JSON.stringify(journey.notifications.map(notification => `${notification.kind}: ${notification.text}`))}`);
    }
    return snapshotPaths[0];
};

// THE Generate new records VIEW OF Contact WITH 2 PER LOADED Account PREVIEWED (#722, #735): WHAT AN INSERT (#725) STARTS FROM
async function previewNewContacts(journey: RecipeCockpitJourney): Promise<void> {
    await chooseParent(journey);
    await journey.click('button', 'Load records');
    await journey.click('button', 'Generate new records of Contact');
    await journey.type('Contact records per loaded Account record', '2');
    await journey.click('button', 'Generate records of Contact');
    await journey.answerConfirmation('Generate records');
    await journey.waitForNotification(/^Generated \d+ new Contact records/, 0);
}

const insertResultsOf = (journey: RecipeCockpitJourney) => {
    const resultsPaths = journey.fileChanges.filter(fileChange => fileChange.relativePath.startsWith(`${INSERT_ATTEMPTS_FOLDER}/`) && fileChange.relativePath.endsWith('-Contact-insert-results.json')).map(fileChange => fileChange.relativePath);
    const distinctResultsPaths = [...new Set(resultsPaths)];
    if ( distinctResultsPaths.length !== 1 ) {
        throw new Error(`expected one insert results file, but found ${JSON.stringify(distinctResultsPaths)}.`);
    }
    return { relativePath: distinctResultsPaths[0], results: JSON.parse(readWorkspaceFile(journey, distinctResultsPaths[0])) };
};

const NEW_CONTACT_COUNT = ACCOUNT_COUNT * 2;
// A FAILED Insert records: WHAT WAS ROLLED BACK, AND THE DATA SET ROW THE RUN IS LISTED AS (#810)
const FAILED_INSERT_NOTIFICATION_PATTERN = /^The insert of new Contact records into qa · qa@example\.com\.qa stopped at a request the org refused, and all-or-none was chosen: 1 record had errors of its own, and the rest of that request were rolled back with it\. The 200 records it had inserted were deleted again, so the org holds none of them\. The run is listed under Previously Used Data Sets as (Account-thru-Visit__c-adapted-\d{8}-\d{6})\.$/;

// A LOAD THAT READS NO Contact, THEN Visit__c'S GENERATE VIEW WITH ONE Contact PER LOADED Account AND 2 Visit__c PER NEW Contact PREVIEWED (#751)
async function previewVisitsWithContacts(journey: RecipeCockpitJourney): Promise<void> {
    const adapterLoadAnswer = journey.org.queryAnswer;
    // THE ORG HOLDS NO Contact UNDER THE LOADED Accounts, SO THE LOAD READS NONE AND SKIPS Visit__c BELOW IT; THE INSERT'S OWN READS STILL ANSWER
    journey.org.queryAnswer = (username, soql) => /\bFROM Contact\b/.test(soql) && !/\bCreatedById\b/.test(soql) ? { totalSize: 0, done: true, records: [] } : adapterLoadAnswer(username, soql);
    await chooseParent(journey);
    await journey.click('button', 'Load records');
    await journey.click('button', 'Generate new records of Visit__c');
    await journey.type('Visit__c records per new Contact record', '2');
    await journey.click('button', 'Generate prerequisites and records of Visit__c');
    await journey.answerConfirmation('Generate records');
    await journey.waitForNotification(/^Generated \d+ new records/, 0);
}

// THE ONE RESULTS FILE OF AN OBJECT A RUN WROTE
const objectInsertResultsOf = (journey: RecipeCockpitJourney, objectApiName: string) => {
    const resultsPaths = [...new Set(journey.fileChanges.filter(fileChange => fileChange.relativePath.startsWith(`${INSERT_ATTEMPTS_FOLDER}/`) && fileChange.relativePath.endsWith(`-${objectApiName}-insert-results.json`)).map(fileChange => fileChange.relativePath))];
    if ( resultsPaths.length !== 1 ) {
        throw new Error(`expected one ${objectApiName} insert results file, but found ${JSON.stringify(resultsPaths)}.`);
    }
    return JSON.parse(readWorkspaceFile(journey, resultsPaths[0]));
};

export const ADAPTER_JOURNEYS: IAdapterJourney[] = [

    {
        name: 'load, mark, generate, update and restore: one SELECT per object narrowed to the parents with every recipe field, a paged table with clickable lookups, Change parent object asking first, rows marked and cells given new values or put back, the snapshot of the changed cells before any request, the adapted data set and recipe, and the old values sent back',
        run: async journey => {

            await chooseParent(journey);
            await journey.step('step 2 names the parent and its WHERE beside Change parent object, and says no row is marked', () => {
                const lines = adapterPanelLines(journey);
                expectEqual(lines.includes(`  text "Parent: Account · WHERE ${PARENT_WHERE}"`) && lines.includes('  button "Change parent object"') && lines.includes('  text "No rows marked to update"'), true, `The Adapter tab: ${lines.slice(0, 12).join(' | ')}`);
            });

            await journey.click('button', 'Load records');

            // 201 PARENT Ids DO NOT FIT ONE IN (…): THE CHILD QUERY GOES IN PARTS OF 150, EACH STILL NARROWED TO PARENTS' Ids
            await journey.step('a SELECT per object, each child narrowed to the Ids its parents were given, in parts of 150 Ids', () => {
                const queries = loadQueriesSent(journey);
                const inList = (accountIds: string[]) => accountIds.map(accountId => `'${accountId}'`).join(', ');
                expectEqual(queries.length, 4, `The load queries: ${JSON.stringify(queries.map(query => query.slice(0, 120)))}`);
                // EVERY FIELD THE TREECIPE LISTS IS READ (#720), WHATEVER IS TICKED: Id, THE LOOKUPS, THEN THE REST
                const selectedFieldsOf = (query: string) => /^SELECT (.+?) FROM /.exec(query)![1].split(', ');
                const fromOf = (query: string) => query.slice(query.indexOf(' FROM '));
                expectEqual(fromOf(queries[0]), ` FROM Account WHERE ${PARENT_WHERE}`, 'The parent query');
                expectEqual(fromOf(queries[1]), ` FROM Contact WHERE AccountId IN (${inList(ACCOUNT_IDS.slice(0, 150))})`, 'The Contact query for the first 150 Accounts');
                expectEqual(fromOf(queries[2]), ` FROM Contact WHERE AccountId IN (${inList(ACCOUNT_IDS.slice(150))})`, 'The Contact query for the other 51');
                expectEqual(fromOf(queries[3]), ` FROM Visit__c WHERE Contact__c IN ('${CONTACT_ID}')`, 'The Visit__c query');
                expectEqual(selectedFieldsOf(queries[0])[0] === 'Id' && selectedFieldsOf(queries[0]).includes('Region__c') && selectedFieldsOf(queries[0]).length > 3, true, `The Account fields read: ${JSON.stringify(selectedFieldsOf(queries[0]))}`);
                expectEqual(selectedFieldsOf(queries[1]).slice(0, 2), ['Id', 'AccountId'], 'The Contact query starts with its Id and its lookup to the parent');
                expectEqual(selectedFieldsOf(queries[1]).includes('Title__c'), true, `The Contact fields read: ${JSON.stringify(selectedFieldsOf(queries[1]))}`);
                expectEqual(new Set(selectedFieldsOf(queries[0])).size, selectedFieldsOf(queries[0]).length, 'Each Account field is read once');
                expectEqual(journey.notifications.map(notification => notification.text), [`Loaded ${ACCOUNT_COUNT + 1} records of ${TREE_NAME} from qa · qa@example.com.qa.`], 'The notifications');
            });

            await journey.step('each object\'s records are a table of 50 to a page with its page count, the mark column then Id, and the chip counts the parents loaded', () => {
                const screen = journey.screen();
                const adapterPanel = screen.get('tabpanel', ADAPTER_TAB_NAME);
                screen.get('text', `Parent: Account · WHERE ${PARENT_WHERE} · ${ACCOUNT_COUNT} records`, adapterPanel);
                screen.get('text', 'Page 1 of 5', adapterPanel);
                screen.get('text', 'Page 1 of 1', adapterPanel);
                const tables = screen.findAll('table', undefined, adapterPanel);
                expectEqual(tables.map(table => screen.findAll('columnheader', undefined, table).slice(0, 2).map(header => header.name)), [['Update', 'Id 🔒'], ['Update', 'Id 🔒']], 'The first columns of the Account and Contact tables: the mark, then the Id, which cannot be changed');
                expectEqual(screen.findAll('row', undefined, tables[0]).filter(row => screen.findAll('cell', undefined, row).length > 0).length, 50, 'The Account rows on page 1');
                expectEqual(screen.findAll('button', ACCOUNT_IDS[49], tables[0]).length + screen.findAll('button', ACCOUNT_IDS[50], tables[0]).length, 1, 'Page 1 ends at the 50th Account');
            });

            await journey.click('button', 'Next page of Account records');
            await journey.step('Next shows the 51st to the 100th Account, read from the records already loaded', () => {
                const screen = journey.screen();
                const adapterPanel = screen.get('tabpanel', ADAPTER_TAB_NAME);
                screen.get('text', 'Page 2 of 5', adapterPanel);
                const [accountTable] = screen.findAll('table', undefined, adapterPanel);
                screen.get('button', ACCOUNT_IDS[50], accountTable);
                screen.get('button', ACCOUNT_IDS[99], accountTable);
                expectEqual(screen.findAll('button', ACCOUNT_IDS[0], accountTable), [], 'The first Account on page 2');
                expectEqual(loadQueriesSent(journey).length, 4, 'Queries after paging');
            });

            // THE FIRST ACCOUNT IS NO LONGER IN ITS OWN TABLE (PAGE 2), SO THE ONLY LINK NAMED BY ITS Id IS THE CONTACT'S LOOKUP TO IT
            journey.org.callAnswer = (_username, call) => call === 'connection.requestGet' ? { frontdoor_uri: ONE_TIME_FRONTDOOR_URI } : undefined;
            await journey.click('button', ACCOUNT_IDS[0]);
            await journey.step('a lookup cell holding a whole Id opens that parent record in the org it was loaded from, through the one-time address', () => {
                const openedAddresses = journey.hostCalls.filter(hostCall => hostCall.call === 'env.openExternal').map(hostCall => String(hostCall.args[0]));
                expectEqual(openedAddresses, [`${ONE_TIME_FRONTDOOR_URI}&retURL=%2F${ACCOUNT_IDS[0]}`], 'The addresses opened');
            });

            await journey.click('button', 'Change parent object');
            await journey.waitForConfirmation();
            await journey.step('Change parent object asks before letting the loaded records go', () => {
                expectEqual(confirmationTitle(journey), [`Change the parent object of ${TREE_NAME}?`], 'The confirmation');
                journey.screen().get('text', `The ${ACCOUNT_COUNT + 1} loaded records are let go, and step 1 opens with the parent object and WHERE as they are. Nothing in the org changes.`);
            });
            await journey.answerConfirmation('Cancel');
            await journey.step('Cancel keeps step 2 and its records as they were', () => {
                const screen = journey.screen();
                const adapterPanel = screen.get('tabpanel', ADAPTER_TAB_NAME);
                screen.get('text', 'Page 2 of 5', adapterPanel);
                screen.get('text', `Parent: Account · WHERE ${PARENT_WHERE} · ${ACCOUNT_COUNT} records`, adapterPanel);
                expectEqual(screen.findAll('button', 'Next', adapterPanel), [], 'Step 1 on screen');
            });

            // PAGE 2 IS ON SCREEN: ITS FIRST TWO ACCOUNTS ARE MARKED, THE COLUMN'S 🎲 FILLS BOTH, AND ↺ PUTS ONE BACK
            const regionCellOf = (accountId: string) => {
                const screen = journey.screen();
                const [accountTable] = screen.findAll('table', undefined, screen.get('tabpanel', ADAPTER_TAB_NAME));
                const headers = screen.findAll('columnheader', undefined, accountTable).map(header => header.name);
                const accountRow = screen.findAll('row', undefined, accountTable).find(row => screen.findAll('button', accountId, row).length > 0)!;
                return screen.findAll('cell', undefined, accountRow)[headers.findIndex(header => header.startsWith('Region__c'))].name;
            };
            await journey.step('no row offers a new value before it is marked, and the column\'s 🎲 waits for a marked row', () => {
                const screen = journey.screen();
                expectEqual(screen.findAll('button', `Generate a value for Region__c of Account ${ACCOUNT_IDS[50]}`), [], 'The 🎲 of a row not marked');
                expectEqual(screen.get('button', 'Generate Region__c for every marked Account row').states.includes('disabled'), true, 'The column\'s 🎲 with no row marked');
            });

            await journey.click('button', `Mark to update Account ${ACCOUNT_IDS[50]}`);
            await journey.click('button', `Mark to update Account ${ACCOUNT_IDS[51]}`);
            await journey.click('button', 'Generate Region__c for every marked Account row');
            await journey.step('the column\'s 🎲 gives each marked row a new value from the recipe\'s own backend, with no confirmation, and nothing is sent', () => {
                expectEqual(confirmationTitle(journey), [], 'Confirmations on screen');
                expectEqual([ACCOUNT_IDS[50], ACCOUNT_IDS[51]].every(accountId => !regionCellOf(accountId).startsWith('EMEA') && regionCellOf(accountId) !== ''), true, `The marked rows' Region__c: ${JSON.stringify([regionCellOf(ACCOUNT_IDS[50]), regionCellOf(ACCOUNT_IDS[51])])}`);
                expectEqual(regionCellOf(ACCOUNT_IDS[52]).startsWith('EMEA'), true, `A row not marked keeps its value: ${regionCellOf(ACCOUNT_IDS[52])}`);
                journey.screen().get('text', '2 rows marked · 2 records to update: Region__c');
                expectEqual(journey.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)), [], 'Writes to the org');
            });

            await journey.click('button', `Put back the loaded Region__c of Account ${ACCOUNT_IDS[51]}`);
            await journey.step('↺ puts one cell back as loaded, so its record is no longer one to update', () => {
                expectEqual(regionCellOf(ACCOUNT_IDS[51]).startsWith('EMEA'), true, `The cell put back: ${regionCellOf(ACCOUNT_IDS[51])}`);
                journey.screen().get('text', '2 rows marked · 1 record to update: Region__c');
            });

            // ⌨ OPENS AN INPUT IN THE CELL: A VALUE THE FIELD CANNOT TAKE IS REFUSED BY NAME, AND ONE IT CAN IS THE CELL'S NEW VALUE
            await journey.click('button', `Mark to update Contact ${CONTACT_ID}`);
            await journey.click('button', `Type a value for Title__c of Contact ${CONTACT_ID}`);
            await journey.type(`New value for Title__c of Contact ${CONTACT_ID}`, TYPED_CONTACT_TITLE);
            await journey.click('button', 'Save');
            await journey.step('a value typed into a cell of a marked row is that cell\'s new value, and the Contact is one more record to update', () => {
                const screen = journey.screen();
                const contactTable = screen.findAll('table', undefined, screen.get('tabpanel', ADAPTER_TAB_NAME))[1];
                expectEqual(screen.findAll('cell', undefined, contactTable).some(cell => cell.name.startsWith(TYPED_CONTACT_TITLE)), true, `The Contact's cells: ${JSON.stringify(screen.findAll('cell', undefined, contactTable).map(cell => cell.name))}`);
                screen.get('text', '1 row marked · 1 record to update: Title__c');
            });
            await journey.step('the card counts the marked rows and the records an update would write, over both objects', () => {
                journey.screen().get('text', '3 rows marked · 2 records to update');
            });

            // THE SNAPSHOT MUST BE ON DISK BEFORE THE FIRST REQUEST: THE ORG'S ANSWER LOOKS FOR IT AS EACH UPDATE ARRIVES
            const snapshotFoundAtEachUpdate: boolean[] = [];
            journey.org.updateAnswer = () => {
                const attemptsFolder = path.join(journey.workspaceRoot, ...UPDATE_ATTEMPTS_FOLDER.split('/'));
                snapshotFoundAtEachUpdate.push(fs.existsSync(attemptsFolder) && fs.readdirSync(attemptsFolder).some(fileName => fileName.endsWith('-before.json')));
                return undefined;
            };

            await journey.click('button', /^Update \d+ records in qa · qa@example\.com\.qa$/);
            await journey.waitForConfirmation();
            await journey.step('the Update confirmation names the records, the tree and the sandbox', () => {
                expectEqual(confirmationTitle(journey), [`Update 2 records of ${TREE_NAME} in qa · qa@example.com.qa?`], 'The confirmation');
                expectEqual(updatesSent(journey), [], 'Updates before the confirmation is answered');
            });
            await journey.answerConfirmation('Update records');
            await journey.step('all-or-none is asked, as for an insert', () => {
                expectEqual(journey.prompts.filter(prompt => prompt.isWaiting).map(prompt => prompt.offeredLabels), [['AllOrNone: TRUE', 'AllOrNone: FALSE']], 'The prompt waiting');
            });
            await journey.answerQuickPick('AllOrNone: TRUE');
            await journey.waitForNotification(/ were updated in qa /, 0);

            const snapshotPath = writtenSnapshotPath(journey);

            await journey.step('the snapshot holds the old value of each changed cell only and was written before any request; the updates go parents first', () => {
                expectEqual(snapshotFoundAtEachUpdate.length > 0 && snapshotFoundAtEachUpdate.every(isFound => isFound), true, `The snapshot was on disk at each update: ${JSON.stringify(snapshotFoundAtEachUpdate)}`);
                const snapshotText = readWorkspaceFile(journey, snapshotPath);
                expectEqual([ACCOUNT_IDS[50], CONTACT_ID, OLD_CONTACT_TITLE].every(oldValuePart => snapshotText.includes(oldValuePart)), true, 'The snapshot holds the old values');
                expectEqual([ACCOUNT_IDS[0], ACCOUNT_IDS[51]].filter(untouchedId => snapshotText.includes(`"${untouchedId}"`)), [], 'Records in the snapshot that were not changed');
                const updates = updatesSent(journey);
                expectEqual(updates.map(update => `${update.objectApiName} × ${update.records.length}`), ['Account × 1', 'Contact × 1'], 'The update requests, in order');
                expectEqual(updates.every(update => JSON.stringify(update.options) === JSON.stringify({ allowRecursive: false, allOrNone: true })), true, 'Every request is all-or-none and never split');
                expectEqual(updates[0].records[0].Id === ACCOUNT_IDS[50] && Object.keys(fieldsOf(updates[0].records[0])).sort().join(',') === 'Id,Region__c', true, `An Account update carries its Id and the changed field only: ${JSON.stringify(updates[0].records[0])}`);
                expectEqual(fieldsOf(updates[1].records[0]), { Id: CONTACT_ID, Title__c: TYPED_CONTACT_TITLE }, 'The Contact update carries its Id and the value typed, and nothing else');
            });

            await journey.step('one notification names the snapshot and the adapted data set and recipe, which are written', () => {
                const snapshotFileName = path.basename(snapshotPath);
                const adaptedStamp = snapshotFileName.replace(/-before\.json$/, '');
                const updateNotification = journey.notifications.find(notification => notification.text.startsWith(`2 records of ${TREE_NAME} were updated`));
                expectEqual(updateNotification?.text, `2 records of ${TREE_NAME} were updated in qa · qa@example.com.qa. Their old values are in ${snapshotFileName}. The adapted data set is ${TREE_NAME}-adapted-${adaptedStamp}, and the adapted recipe recipe-fakerjs--${TREE_NAME}-2026-10-15T09-00-00-adapted-${adaptedStamp}.yml.`, 'The update notification');
                const adaptedFolder = `treecipe/FakeDataSets/${TREE_NAME}-adapted-${adaptedStamp}`;
                const adaptedRecipePath = `${adaptedFolder}/BaseArtifactFiles/recipe-fakerjs--${TREE_NAME}-2026-10-15T09-00-00-adapted-${adaptedStamp}.yml`;
                expectEqual(journey.fileChanges.some(fileChange => fileChange.relativePath === adaptedRecipePath) && journey.fileChanges.some(fileChange => fileChange.relativePath === `${adaptedFolder}/BaseArtifactFiles/datasetSource.json`), true, 'The adapted recipe and data set source are written');
                expectEqual(readWorkspaceFile(journey, adaptedRecipePath).includes('- object: Account'), true, 'The adapted recipe is a recipe of the tree');
            });

            const updateCountBefore = updatesSent(journey).length;
            await journey.click('button', `Restore previous values… ${path.basename(snapshotPath)}`);
            await journey.waitForConfirmation();
            await journey.step('the Restore confirmation names the snapshot', () => {
                expectEqual(confirmationTitle(journey).length, 1, 'Confirmations on screen');
                expectEqual(journey.screen().lines().some(screenLine => screenLine.includes(path.basename(snapshotPath))), true, 'The snapshot is named on screen');
            });
            const notificationCountBeforeRestore = journey.notifications.length;
            await journey.answerConfirmation('Restore values');
            await journey.answerQuickPick('AllOrNone: TRUE');
            await journey.waitForNotification(/ were restored in qa /, notificationCountBeforeRestore);

            await journey.step('the snapshot\'s old values are sent back, parents first, after the values they replace are saved in a snapshot of their own', () => {
                expectEqual(journey.notifications.slice(-1)[0]?.text.startsWith(`2 records of ${TREE_NAME} were restored in qa · qa@example.com.qa. Their old values are in `), true, `The restore notification: ${JSON.stringify(journey.notifications.slice(-1)[0]?.text)}`);
                const restores = updatesSent(journey).slice(updateCountBefore);
                expectEqual(restores.map(restore => `${restore.objectApiName} × ${restore.records.length}`), ['Account × 1', 'Contact × 1'], 'The restore requests, in order');
                expectEqual(fieldsOf(restores[0].records[0]), { Id: ACCOUNT_IDS[50], Region__c: 'EMEA' }, 'The changed Account gets its old value');
                expectEqual(fieldsOf(restores[1].records[0]), { Id: CONTACT_ID, Title__c: OLD_CONTACT_TITLE }, 'The Contact gets its old value');
            });

        }
    },

    {
        name: 'generate new records: an object below the parent has a header button to its generate view, a count per loaded parent makes count x parents records with the recipe\'s backend, each under a loaded parent, previewed in pages and written nowhere',
        run: async journey => {

            await chooseParent(journey);
            await journey.click('button', 'Load records');

            await journey.step('Contact, below the parent, has a Generate new records button on its header and opens on its loaded table; Account, the parent, has none', () => {
                const screen = journey.screen();
                const adapterPanel = screen.get('tabpanel', ADAPTER_TAB_NAME);
                expectEqual(screen.findAll('button', 'Generate new records of Account', adapterPanel).length, 0, 'The parent has no Generate new records button');
                expectEqual(screen.get('button', 'Generate new records of Contact', adapterPanel).states.includes('pressed'), false, 'A load opens Contact on its loaded table');
                screen.get('region', 'Edit existing records of Contact', adapterPanel);
            });

            await journey.click('button', 'Generate new records of Contact');
            await journey.step('the tab says what the new records go under, and offers the count and Generate records', () => {
                const screen = journey.screen();
                screen.get('text', `Add new Contact records under the ${ACCOUNT_COUNT} Account records loaded.`);
                expectEqual(screen.get('button', 'Generate records of Contact').states.includes('disabled'), false, 'Generate records with parents loaded');
            });
            await journey.step('Generate records and Insert records come first in the view, before what the records go under and the fields to fill (#839)', () => {
                const screen = journey.screen();
                const viewLines = screen.lines(screen.get('region', 'Generate new records of Contact')).map(viewLine => viewLine.trim());
                const lineIndexOf = (linePrefix: string) => viewLines.findIndex(viewLine => viewLine.startsWith(linePrefix));
                const generateLine = lineIndexOf('button "Generate records of Contact"');
                const insertLine = lineIndexOf('button "Insert records of Contact"');
                const headingLine = lineIndexOf(`text "Add new Contact records under`);
                const fieldsToFillLine = lineIndexOf('text "Fields to fill');
                expectEqual([generateLine >= 0, insertLine > generateLine, headingLine > insertLine, fieldsToFillLine > headingLine], [true, true, true, true],
                    `Generate, Insert, the heading and Fields to fill in that order, in ${JSON.stringify(viewLines.slice(0, 12))}`);
            });

            await journey.type('Contact records per loaded Account record', '2');
            await journey.click('button', 'Generate records of Contact');
            await journey.waitForConfirmation();
            await journey.step('the confirmation names the count, the parents and the total, and that nothing is written', () => {
                expectEqual(confirmationTitle(journey), [`Generate ${ACCOUNT_COUNT * 2} new Contact records under the loaded Account records?`], 'The confirmation');
                expectEqual(journey.screen().lines().some(screenLine => screenLine.includes(`2 per Account record, under ${ACCOUNT_COUNT} Account records: ${ACCOUNT_COUNT * 2} Contact records`)), true, 'The count, the parents and the total are on screen');
            });
            await journey.answerConfirmation('Generate records');
            await journey.waitForNotification(/^Generated \d+ new Contact records/, 0);

            await journey.step('the preview counts the records, shows 50 to a page with each record under a loaded Account in load order, and nothing reached the org', () => {
                const screen = journey.screen();
                const newRecordsPanel = screen.get('region', 'Generate new records of Contact');
                screen.get('text', `${ACCOUNT_COUNT * 2} new Contact records, 2 per Account record`, newRecordsPanel);
                screen.get('text', `Page 1 of ${Math.ceil(ACCOUNT_COUNT * 2 / 50)}`, newRecordsPanel);
                const [previewTable] = screen.findAll('table', undefined, newRecordsPanel);
                const previewRows = screen.findAll('row', undefined, previewTable).map(row => screen.findAll('cell', undefined, row).map(cell => cell.name)).filter(cells => cells.length > 0);
                expectEqual(previewRows.length, 50, 'Rows on the first page');
                expectEqual(previewRows.slice(0, 4).map(cells => cells[0]), [ACCOUNT_IDS[0], ACCOUNT_IDS[0], ACCOUNT_IDS[1], ACCOUNT_IDS[1]], 'The parent of the first four new records');
                expectEqual(journey.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)), [], 'Writes to the org');
                expectEqual(journey.notifications.slice(-1)[0]?.text, `Generated ${ACCOUNT_COUNT * 2} new Contact records, 2 per loaded Account record. Nothing was written to the org.`, 'The notification');
            });

            await journey.click('button', 'Next page of new Contact records');
            await journey.step('Next shows the second page, cut from the records the host holds', () => {
                const screen = journey.screen();
                screen.get('text', `Page 2 of ${Math.ceil(ACCOUNT_COUNT * 2 / 50)}`, screen.get('region', 'Generate new records of Contact'));
            });

            await journey.click('button', 'Generate new records of Contact');
            await journey.step('pressed again, the button goes back to the loaded table, still there, and the generate view is hidden', () => {
                const screen = journey.screen();
                screen.get('button', `Mark to update Contact ${CONTACT_ID}`);
                expectEqual(screen.findAll('region', 'Generate new records of Contact').length, 0, 'The generate view while the loaded table shows');
            });

        }
    },

    {
        name: 'generate new records on the Treecipe tab\'s field table (#748): All fields unticks this view\'s fields only, Required narrows the rows to the required LastName, and Generate records fills only what is ticked',
        run: async journey => {

            await chooseParent(journey);
            await journey.click('button', 'Load records');
            await journey.click('button', 'Generate new records of Contact');
            const fileChangeCountBefore = journey.fileChanges.length;

            await journey.click('checkbox', /^All fields of Contact: /);
            await journey.step('All fields unticks every field the view can untick, the locked ones stay as they were, and nothing is written', () => {
                const newRecordsPanel = journey.screen().get('region', 'Generate new records of Contact');
                expectEqual(journey.screen().get('checkbox', /^All fields of Contact: /, newRecordsPanel).states.includes('checked'), false, 'The All fields box');
                expectEqual(journey.screen().get('checkbox', /^Contact\.Title__c: /, newRecordsPanel).states.includes('checked'), false, 'Title__c');
                expectEqual(journey.screen().get('checkbox', /^Contact\.AccountId: /, newRecordsPanel).states.includes('disabled'), true, 'The locked lookup');
                expectEqual(journey.fileChanges.slice(fileChangeCountBefore), [], 'Files written');
            });

            await journey.click('checkbox', 'Required (Contact)');
            await journey.step('Required shows LastName, with its outlined R, and hides Title__c, which is not required', () => {
                const screen = journey.screen();
                const newRecordsPanel = screen.get('region', 'Generate new records of Contact');
                screen.get('img', 'LastName is required by Salesforce (standard field)', newRecordsPanel);
                expectEqual(screen.findAll('checkbox', /^Contact\.Title__c: /, newRecordsPanel).length, 0, 'Title__c while Required is ticked');
            });

            await journey.type('Contact records per loaded Account record', '1');
            await journey.click('button', 'Generate records of Contact');
            await journey.answerConfirmation('Generate records');
            await journey.waitForNotification(/^Generated \d+ new Contact records/, 0);
            await journey.step('the preview leaves the unticked Title__c out', () => {
                const screen = journey.screen();
                const [previewTable] = screen.findAll('table', undefined, screen.get('region', 'Generate new records of Contact'));
                expectEqual(screen.findAll('columnheader', undefined, previewTable).map(header => header.name).includes('Title__c'), false, 'Title__c among the preview\'s columns');
            });

        }
    },

    {
        name: 'generate new records for an object whose own query failed (#735): its header button still opens the generate view, and its new records go under the loaded Accounts and are inserted',
        run: async journey => {

            // THE ORG REFUSES THE LOAD'S Contact QUERY, AS IT WOULD A FIELD IT LACKS; THE INSERT'S OWN READ OF Contact STILL ANSWERS
            const adapterLoadAnswer = journey.org.queryAnswer;
            journey.org.queryAnswer = (username, soql) => {
                if ( /\bFROM Contact\b/.test(soql) && !/\bCreatedById\b/.test(soql) ) { throw new Error('No such column \'Foo__c\' on entity \'Contact\'.'); }
                return adapterLoadAnswer(username, soql);
            };

            await chooseParent(journey);
            await journey.click('button', 'Load records');
            await journey.click('button', 'Generate new records of Contact');

            await journey.step('the generate view offers the loaded Accounts, though no Contact was read', () => {
                const screen = journey.screen();
                expectEqual(screen.get('button', 'Generate new records of Contact').states.includes('pressed'), true, 'The header button while the generate view shows');
                const newRecordsPanel = screen.get('region', 'Generate new records of Contact');
                screen.get('text', `Add new Contact records under the ${ACCOUNT_COUNT} Account records loaded.`, newRecordsPanel);
                expectEqual(screen.get('button', 'Generate records of Contact').states.includes('disabled'), false, 'Generate records for a Contact the load could not read');
            });

            await journey.type('Contact records per loaded Account record', '1');
            await journey.click('button', 'Generate records of Contact');
            await journey.answerConfirmation('Generate records');
            await journey.waitForNotification(/^Generated \d+ new Contact records/, 0);
            await journey.click('button', 'Insert records of Contact');
            await journey.answerConfirmation('Insert records');
            await journey.answerQuickPick('AllOrNone: FALSE');
            await journey.waitForNotification(/ were inserted into qa /, 0);

            await journey.step('one new Contact under each loaded Account reached the org, and nothing was deleted', () => {
                const insertedRecords = writesSent(journey, 'insert').flatMap(insert => insert.records) as Array<Record<string, unknown>>;
                expectEqual(insertedRecords.map(record => record.AccountId), ACCOUNT_IDS, 'The parent of each new Contact, in load order');
                expectEqual(writesSent(journey, 'delete'), [], 'Deletes sent');
                expectEqual(insertResultsOf(journey).results.outcome, 'completed', 'The results file\'s outcome');
            });

        }
    },

    {
        name: 'insert new records: the records previewed are inserted under the loaded parents after a confirmation and the all-or-none question, their Ids written to a results file, and the tab says how many',
        run: async journey => {

            await previewNewContacts(journey);
            const recipeTextBefore = readWorkspaceFile(journey, RECIPE_RELATIVE_PATH);

            await journey.step('Insert records is offered once the object has a preview', () => {
                expectEqual(journey.screen().get('button', 'Insert records of Contact').states.includes('disabled'), false, 'Insert records with a preview');
            });

            await journey.click('button', 'Insert records of Contact');
            await journey.waitForConfirmation();
            await journey.step('the confirmation names the count and the sandbox, and nothing is sent before it is answered', () => {
                expectEqual(confirmationTitle(journey), [`Insert ${NEW_CONTACT_COUNT} new Contact records into qa · qa@example.com.qa?`], 'The confirmation');
                expectEqual(writesSent(journey, 'insert'), [], 'Inserts before the confirmation is answered');
            });
            await journey.answerConfirmation('Insert records');
            await journey.answerQuickPick('AllOrNone: FALSE');
            await journey.waitForNotification(/ were inserted into qa /, 0);

            await journey.step('the records go in requests of at most 200, each under a loaded Account in load order, and nothing is deleted', () => {
                const inserts = writesSent(journey, 'insert');
                expectEqual(inserts.map(insert => [insert.objectApiName, insert.records.length]), [['Contact', 200], ['Contact', 200], ['Contact', 2]], 'The insert requests');
                expectEqual(inserts[0].options, { allowRecursive: false, allOrNone: false }, 'The options of a request');
                expectEqual(inserts[0].records.slice(0, 3).map(record => (record as Record<string, unknown>).AccountId), [ACCOUNT_IDS[0], ACCOUNT_IDS[0], ACCOUNT_IDS[1]], 'The parents of the first three records');
                expectEqual(inserts.flatMap(insert => insert.records).every(record => ACCOUNT_IDS.includes(String((record as Record<string, unknown>).AccountId))), true, 'Every record is under a loaded Account');
                expectEqual(writesSent(journey, 'delete'), [], 'Deletes sent');
            });

            await journey.step('the results file holds the Id of every record inserted, and the one notification names it, the adapted data set and the adapted recipe', () => {
                const { relativePath, results } = insertResultsOf(journey);
                expectEqual([results.outcome, results.insertedRecordIds.length, results.failedRecordCount], ['completed', NEW_CONTACT_COUNT, 0], 'The results');
                const notification = journey.notifications.slice(-1)[0];
                expectEqual({ kind: notification?.kind, buttons: notification?.buttons }, { kind: 'information', buttons: ['View results', 'Open adapted recipe', 'Open data set'] }, 'The notification\'s kind and buttons');
                const expectedText = new RegExp(`^${NEW_CONTACT_COUNT} records of Contact were inserted into qa · qa@example\\.com\\.qa under the loaded Account records\\. Their Ids are in ${path.basename(relativePath).replace(/\./g, '\\.')}\\. Load records again to see them\\. The adapted data set is ${TREE_NAME}-adapted-\\d{8}-\\d{6}, and the adapted recipe \\S+-adapted-\\d{8}-\\d{6}\\.yml\\.$`);
                expectEqual(expectedText.test(notification?.text ?? ''), true, `The notification's text, which was: ${notification?.text}`);
            });

            await journey.step('the adapted data set holds the loaded Contact and the new ones under their org Ids, and the adapted recipe marks the Contact fields filled', () => {
                const { results } = insertResultsOf(journey);
                const writtenPaths = journey.fileChanges.filter(fileChange => fileChange.change === 'written').map(fileChange => fileChange.relativePath);
                const contactFilePath = writtenPaths.find(relativePath => new RegExp(`^treecipe/FakeDataSets/${TREE_NAME}-adapted-\\d{8}-\\d{6}/DatasetFilesForCollectionsApi/collectionsApi-Contact\\.json$`).test(relativePath));
                const adaptedRecipePath = writtenPaths.find(relativePath => relativePath.startsWith(`${RECIPE_RELATIVE_PATH.replace(/\.yml$/, '')}-adapted-`));
                expectEqual([contactFilePath !== undefined, adaptedRecipePath !== undefined], [true, true], 'The adapted Contact file and the adapted recipe were written');
                const contactRecords = JSON.parse(readWorkspaceFile(journey, contactFilePath!)).records as Array<{ attributes: { referenceId: string } }>;
                expectEqual(contactRecords.length, 1 + NEW_CONTACT_COUNT, 'Contacts in the adapted data set: the one loaded and the new ones');
                expectEqual(contactRecords.slice(1).map(record => record.attributes.referenceId.split('__').pop()), results.insertedRecordIds, 'Each new record is keyed by the Id the org gave it');
                const markedLines = readWorkspaceFile(journey, adaptedRecipePath!).split('\n').filter(recipeLine => / # ADAPTED \d{4}-\d{2}-\d{2} -- qa$/.test(recipeLine));
                expectEqual(markedLines.length > 0, true, 'Lines marked # ADAPTED in the adapted recipe');
            });

            await journey.step('the tab says how many were inserted where the preview was, Insert records has nothing left, and the recipe is untouched', () => {
                const screen = journey.screen();
                const newRecordsPanel = screen.get('region', 'Generate new records of Contact');
                screen.get('text', `${NEW_CONTACT_COUNT} new Contact records were inserted into the org. Load records again to see them.`, newRecordsPanel);
                expectEqual(screen.findAll('table', undefined, newRecordsPanel).length, 0, 'Preview tables left');
                expectEqual(screen.get('button', 'Insert records of Contact').states.includes('disabled'), true, 'Insert records with nothing previewed');
                expectEqual(readWorkspaceFile(journey, RECIPE_RELATIVE_PATH) === recipeTextBefore, true, 'The recipe is byte-identical');
            });

        }
    },

    {
        name: 'insert new records: a request that fails with all-or-none stops the run, every record it had inserted is deleted again, and the preview is kept',
        run: async journey => {

            await previewNewContacts(journey);

            // THE SECOND REQUEST FAILS WHOLE, AS ALL-OR-NONE ANSWERS: ONE RECORD'S OWN ERROR AND THE REST ROLLED BACK WITH IT
            let insertRequestCount = 0;
            journey.org.insertAnswer = (_username, _objectApiName, records) => ++insertRequestCount === 2
                ? records.map((_record, recordIndex) => ({ success: false, errors: [{ statusCode: recordIndex === 0 ? 'FIELD_CUSTOM_VALIDATION_EXCEPTION' : 'ALL_OR_NONE_OPERATION_ROLLED_BACK', message: 'A contact needs a title.', fields: [] }] }))
                : undefined;

            await journey.click('button', 'Insert records of Contact');
            await journey.answerConfirmation('Insert records');
            await journey.answerQuickPick('AllOrNone: TRUE');
            await journey.waitForNotification(/^The insert of new Contact records into qa /, 0);

            await journey.step('no third request is sent, and the delete names exactly the Ids the first request was answered with', () => {
                const inserts = writesSent(journey, 'insert');
                expectEqual(inserts.map(insert => insert.records.length), [200, 200], 'The insert requests');
                const { results } = insertResultsOf(journey);
                const deletes = writesSent(journey, 'delete');
                expectEqual(deletes.map(deleteRequest => [deleteRequest.objectApiName, deleteRequest.records.length]), [['Contact', 200]], 'The delete requests');
                expectEqual(deletes[0].records, results.rollback.deletedRecordIds, 'The Ids deleted are the Ids the results file says were rolled back');
                expectEqual([results.outcome, results.insertedRecordIds, results.failedRecordCount, results.rollback.failedRecords], ['stopped', [], 200, []], 'The results');
            });

            await journey.step('the one notification is an error that says what was rolled back and offers View errors, and the preview is still there to try again', () => {
                const notification = journey.notifications.slice(-1)[0];
                expectEqual([notification?.kind, notification?.buttons], ['error', ['View errors']], 'The notification\'s kind and buttons');
                expectEqual(FAILED_INSERT_NOTIFICATION_PATTERN.test(notification?.text ?? ''), true, `The notification's text, which was: ${notification?.text}`);
                const screen = journey.screen();
                screen.get('text', `${NEW_CONTACT_COUNT} new Contact records, 2 per Account record`, screen.get('region', 'Generate new records of Contact'));
                expectEqual(screen.get('button', 'Insert records of Contact').states.includes('disabled'), false, 'Insert records with the preview kept');
            });

            await journey.openTab('Previously Used Data Sets');
            await journey.step('the failed run is the first row of Previously Used Data Sets (#810): from the Adapter, its insert failed, it holds no records and cannot be inserted', () => {
                const failedRunFolderName = FAILED_INSERT_NOTIFICATION_PATTERN.exec(journey.notifications.slice(-1)[0].text)?.[1] as string;
                const screen = journey.screen();
                const tabLines = screen.lines(screen.get('tabpanel', 'Previously Used Data Sets'));
                const rowStart = tabLines.findIndex(tabLine => tabLine.includes(failedRunFolderName));
                const nextRowStart = tabLines.findIndex((tabLine, lineIndex) => lineIndex > rowStart && tabLine.includes('as a favorite'));
                const rowText = tabLines.slice(rowStart, nextRowStart > rowStart ? nextRowStart : undefined).join(' | ');
                expectEqual(rowStart >= 0, true, `A row names ${failedRunFolderName}: ${JSON.stringify(tabLines.slice(0, 20))}`);
                ['Adapter', 'Insert failed', RECIPE_COCKPIT_DATASET_NO_RECORDS_NOTE].forEach(expectedText => expectEqual(rowText.includes(expectedText), true, `The row says "${expectedText}": ${rowText}`));
                expectEqual(readWorkspaceFile(journey, `treecipe/FakeDataSets/${failedRunFolderName}/BaseArtifactFiles/datasetSource.json`).includes('-Contact-insert-results.json'), true, 'The data set source names the run\'s results file');
            });

        }
    },

    {
        name: 'an update against another sandbox than the records were loaded from is refused, naming both orgs, and nothing is sent',
        run: async journey => {

            // A SECOND SANDBOX, SO THE REFUSAL IS THE ADAPTER'S OWN RULE AND NOT THE SANDBOX-ONLY ONE
            journey.org.addAuthorization({ username: 'staging@example.com.staging', aliases: ['staging'], orgId: '00D000000000STGAAA', instanceUrl: 'https://acme--staging.sandbox.my.salesforce.com', isSandbox: true });
            await loadAndChange(journey);
            await journey.click('button', 'Refresh orgs: check the org connections again');
            await journey.pickOrg('staging');

            const notificationCountBeforeUpdate = journey.notifications.length;
            await journey.click('button', /^Update \d+ records in /);
            await journey.waitForNotification(/^Nothing was updated: /, notificationCountBeforeUpdate);

            // REFUSED BEFORE ANY CONFIRMATION: THE READER IS NOT ASKED TO CONFIRM AN UPDATE THAT CANNOT GO
            await journey.step('the update is refused with the reason, before any confirmation, and nothing reaches either org', () => {
                expectEqual(confirmationTitle(journey), [], 'Confirmations on screen');
                expectEqual(journey.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)), [], 'Writes to any org');
                expectEqual(journey.fileChanges.filter(fileChange => SNAPSHOT_FILE_PATTERN.test(fileChange.relativePath)), [], 'Snapshots written');
                const refusal = journey.notifications.slice(-1)[0];
                expectEqual({ kind: refusal?.kind, text: refusal?.text }, { kind: 'warning', text: `Nothing was updated: the records of ${TREE_NAME} were loaded from qa@example.com.qa, not staging · staging@example.com.staging. Load them again from the org selected now.` }, 'The refusal');
            });

        }
    },

    {
        name: 'a load whose WHERE holds FOR UPDATE is refused with the reason, and nothing is queried',
        run: async journey => {

            await chooseParent(journey, `${PARENT_WHERE} FOR UPDATE`);
            await journey.click('button', 'Load records');

            await journey.step('the reason is given, and no load query reaches the org', () => {
                expectEqual(journey.notifications.map(notification => ({ kind: notification.kind, text: notification.text })), [{
                    kind: 'warning',
                    text: 'Records were not loaded: The WHERE for Account holds FOR VIEW, FOR REFERENCE, FOR UPDATE, UPDATE TRACKING or UPDATE VIEWSTAT, which change or lock records, and a load only reads.'
                }], 'The notifications');
                expectEqual(loadQueriesSent(journey), [], 'Load queries sent');
            });

        }
    },

    {
        name: 'a restore from a snapshot edited by hand out of shape refuses the whole file, and nothing is sent',
        run: async journey => {

            await loadAndChange(journey);
            await journey.click('button', /^Update \d+ records in qa · qa@example\.com\.qa$/);
            await journey.answerConfirmation('Update records');
            await journey.answerQuickPick('AllOrNone: TRUE');
            await journey.waitForNotification(/ were updated in qa /, 0);
            const snapshotPath = writtenSnapshotPath(journey);
            const updateCountBefore = updatesSent(journey).length;

            // ONE RECORD OF THE SNAPSHOT LOSES ITS Id: THE REST WOULD STILL READ, BUT A SNAPSHOT IS RESTORED WHOLE OR NOT AT ALL
            const snapshotFilePath = path.join(journey.workspaceRoot, ...snapshotPath.split('/'));
            const snapshotText = fs.readFileSync(snapshotFilePath, 'utf8');
            fs.writeFileSync(snapshotFilePath, snapshotText.replace(`"${CONTACT_ID}"`, '"not-an-id"'));

            const notificationCountBeforeRestore = journey.notifications.length;
            await journey.click('button', `Restore previous values… ${path.basename(snapshotPath)}`);
            await journey.waitForNotification(/^Nothing was restored: /, notificationCountBeforeRestore);

            await journey.step('the whole snapshot is refused with the reason, before any confirmation, and no record is sent back', () => {
                expectEqual(confirmationTitle(journey), [], 'Confirmations on screen');
                expectEqual(updatesSent(journey).slice(updateCountBefore), [], 'Restore requests sent');
                const refusal = journey.notifications.slice(-1)[0];
                expectEqual({ kind: refusal?.kind, text: refusal?.text }, {
                    kind: 'warning',
                    text: `Nothing was restored: ${path.basename(snapshotPath)} was refused, because a record of Contact in it has no Salesforce Id or no values.`
                }, 'The refusal');
            });

        }
    },
    {
        name: 'generate and insert the parents an object needs first (#751): Visit__c with no Contact loaded lists Contact to create first, one Generate makes both, and one Insert sends the Contacts, then the Visits under the Ids the org gave them',
        run: async journey => {

            // THE ORG HOLDS NO Contact UNDER THE LOADED Accounts, SO THE LOAD READS NONE AND SKIPS Visit__c BELOW IT
            const adapterLoadAnswer = journey.org.queryAnswer;
            journey.org.queryAnswer = (username, soql) => /\bFROM Contact\b/.test(soql) && !/\bCreatedById\b/.test(soql) ? { totalSize: 0, done: true, records: [] } : adapterLoadAnswer(username, soql);

            await chooseParent(journey);
            await journey.click('button', 'Load records');
            await journey.click('button', 'Generate new records of Visit__c');

            await journey.step('the generate view says Visit__c goes under new Contacts, lists Contact to create first with a count, and offers one button for both', () => {
                const screen = journey.screen();
                const newRecordsPanel = screen.get('region', 'Generate new records of Visit__c');
                screen.get('text', 'Add new Visit__c records under new Contact records, created first.', newRecordsPanel);
                const prerequisites = screen.get('group', 'Created first, before Visit__c', newRecordsPanel);
                screen.get('text', 'Contact', prerequisites);
                screen.get('text', '0 loaded', prerequisites);
                screen.get('textbox', 'Contact records per Account record', prerequisites);
                expectEqual(screen.get('button', 'Generate prerequisites and records of Visit__c').states.includes('disabled'), false, 'Generate with a parent to create first');
            });

            await journey.type('Visit__c records per new Contact record', '2');
            await journey.click('button', 'Generate prerequisites and records of Visit__c');

            await journey.step('one confirmation counts both objects, parents first', () => {
                expectEqual(confirmationTitle(journey), [`Generate ${ACCOUNT_COUNT * 3} new records of 2 objects: Visit__c and the records it needs first?`], 'The confirmation');
            });

            await journey.answerConfirmation('Generate records');
            await journey.waitForNotification(/^Generated \d+ new records/, 0);

            await journey.step('the preview shows the new Contacts, each under a loaded Account, then the Visits under them; nothing reached the org', () => {
                const screen = journey.screen();
                const newRecordsPanel = screen.get('region', 'Generate new records of Visit__c');
                screen.get('text', `${ACCOUNT_COUNT} new Contact records, 1 per Account record, the first 50 shown`, newRecordsPanel);
                screen.get('text', `${ACCOUNT_COUNT * 2} new Visit__c records, 2 per Contact record`, newRecordsPanel);
                expectEqual(journey.notifications.slice(-1)[0]?.text, `Generated ${ACCOUNT_COUNT * 3} new records: ${ACCOUNT_COUNT} Contact, ${ACCOUNT_COUNT * 2} Visit__c. Nothing was written to the org.`, 'The notification');
                expectEqual(journey.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)).length, 0, 'Org writes');
            });

            await journey.click('button', 'Insert records of Visit__c');
            await journey.waitForConfirmation();
            await journey.step('one confirmation names every record and the sandbox, and nothing is sent before it is answered', () => {
                expectEqual(confirmationTitle(journey), [`Insert ${ACCOUNT_COUNT * 3} new records of 2 objects into qa · qa@example.com.qa?`], 'The confirmation');
                expectEqual(writesSent(journey, 'insert'), [], 'Inserts before the confirmation is answered');
            });
            await journey.answerConfirmation('Insert records');
            await journey.waitForNotification(/ were inserted into qa /, 0);

            await journey.step('the Contacts go first, all-or-none, each under a loaded Account; every Visit__c then names the Id the org gave a new Contact, two to each', () => {
                const inserts = writesSent(journey, 'insert');
                expectEqual(inserts.map(insert => [insert.objectApiName, insert.records.length]), [['Contact', 200], ['Contact', 1], ['Visit__c', 200], ['Visit__c', 200], ['Visit__c', 2]], 'The insert requests, parents first');
                expectEqual(inserts[0].options, { allowRecursive: false, allOrNone: true }, 'The options of a request');
                const contactInserts = inserts.filter(insert => insert.objectApiName === 'Contact').flatMap(insert => insert.records) as Array<Record<string, unknown>>;
                expectEqual(contactInserts.map(record => record.AccountId), ACCOUNT_IDS, 'The parent of each new Contact, in load order');
                // #809: LastName HAS NO FIELD FILE IN THE PROJECT, AS Account.Name HAS NONE IN MOST, AND SALESFORCE REQUIRES IT. FirstName IS READ FROM THE RECIPE FILE TOO AND IS NOT REQUIRED
                expectEqual(contactInserts.every(record => typeof record.LastName === 'string' && record.LastName !== ''), true, 'Every new Contact carries the LastName Salesforce requires');
                expectEqual(contactInserts.some(record => 'FirstName' in record), false, 'A new Contact carries a field that is not required and is read only from the recipe file');
                const newContactIds = objectInsertResultsOf(journey, 'Contact').insertedRecordIds as string[];
                const visitInserts = inserts.filter(insert => insert.objectApiName === 'Visit__c').flatMap(insert => insert.records) as Array<Record<string, unknown>>;
                const visitParentFieldName = Object.keys(visitInserts[0]).find(fieldName => newContactIds.includes(String(visitInserts[0][fieldName])));
                expectEqual(visitParentFieldName !== undefined, true, 'A Visit__c lookup holds a new Contact\'s Id');
                expectEqual(visitInserts.map(record => record[visitParentFieldName!]), newContactIds.flatMap(contactId => [contactId, contactId]), 'The parent of each new Visit__c');
                expectEqual(writesSent(journey, 'delete'), [], 'Deletes sent');
            });

            await journey.step('each object has a results file, the one notification counts both, and the adapted data set holds both under their org Ids', () => {
                const contactResults = objectInsertResultsOf(journey, 'Contact');
                const visitResults = objectInsertResultsOf(journey, 'Visit__c');
                expectEqual([contactResults.outcome, contactResults.insertedRecordIds.length, visitResults.outcome, visitResults.insertedRecordIds.length], ['completed', ACCOUNT_COUNT, 'completed', ACCOUNT_COUNT * 2], 'The results');
                const notification = journey.notifications.slice(-1)[0];
                expectEqual({ kind: notification?.kind, buttons: notification?.buttons }, { kind: 'information', buttons: ['View results', 'Open adapted recipe', 'Open data set'] }, 'The notification\'s kind and buttons');
                expectEqual((notification?.text ?? '').startsWith(`${ACCOUNT_COUNT * 3} records were inserted into qa · qa@example.com.qa, parents first: ${ACCOUNT_COUNT} Contact, ${ACCOUNT_COUNT * 2} Visit__c. Their Ids are in RunArtifacts/InsertAttempts, one file per object. Load records again to see them.`), true, `The notification's text, which was: ${notification?.text}`);
                const writtenPaths = journey.fileChanges.filter(fileChange => fileChange.change === 'written').map(fileChange => fileChange.relativePath);
                const adaptedFileOf = (objectApiName: string) => writtenPaths.find(relativePath => new RegExp(`^treecipe/FakeDataSets/${TREE_NAME}-adapted-\\d{8}-\\d{6}/DatasetFilesForCollectionsApi/collectionsApi-${objectApiName}\\.json$`).test(relativePath));
                const adaptedIdsOf = (objectApiName: string) => (JSON.parse(readWorkspaceFile(journey, adaptedFileOf(objectApiName)!)).records as Array<{ attributes: { referenceId: string } }>).map(record => record.attributes.referenceId.split('__').pop());
                expectEqual(adaptedIdsOf('Contact'), contactResults.insertedRecordIds, 'The new Contacts in the adapted data set, keyed by the Ids the org gave them');
                expectEqual(adaptedIdsOf('Visit__c'), visitResults.insertedRecordIds, 'The new Visits in the adapted data set');
            });

            await journey.step('the tab says how many were inserted where the preview was, and has nothing left to insert', () => {
                const screen = journey.screen();
                const newRecordsPanel = screen.get('region', 'Generate new records of Visit__c');
                screen.get('text', `${ACCOUNT_COUNT * 2} new Visit__c records were inserted into the org. Load records again to see them.`, newRecordsPanel);
                expectEqual(screen.get('button', 'Insert records of Visit__c').states.includes('disabled'), true, 'Insert records with nothing previewed');
            });

        }
    },

    {
        name: 'insert the parents an object needs first (#751): a Visit__c request the org refuses stops the run, and every Visit__c and every Contact it had inserted is deleted again, children first',
        run: async journey => {

            await previewVisitsWithContacts(journey);

            // THE SECOND Visit__c REQUEST FAILS WHOLE, AS ALL-OR-NONE ANSWERS: ONE RECORD'S OWN ERROR AND THE REST ROLLED BACK WITH IT
            let visitRequestCount = 0;
            journey.org.insertAnswer = (_username, objectApiName, records) => objectApiName === 'Visit__c' && ++visitRequestCount === 2
                ? records.map((_record, recordIndex) => ({ success: false, errors: [{ statusCode: recordIndex === 0 ? 'FIELD_CUSTOM_VALIDATION_EXCEPTION' : 'ALL_OR_NONE_OPERATION_ROLLED_BACK', message: 'A visit needs a date.', fields: [] }] }))
                : undefined;

            await journey.click('button', 'Insert records of Visit__c');
            await journey.answerConfirmation('Insert records');
            await journey.waitForNotification(/^The insert of new Visit__c records and the records they need first into qa /, 0);

            await journey.step('no third Visit__c request is sent; the Visits the first request saved are deleted, then every Contact', () => {
                const inserts = writesSent(journey, 'insert');
                expectEqual(inserts.map(insert => [insert.objectApiName, insert.records.length]), [['Contact', 200], ['Contact', 1], ['Visit__c', 200], ['Visit__c', 200]], 'The insert requests');
                const deletes = writesSent(journey, 'delete');
                expectEqual(deletes.map(deleteRequest => [deleteRequest.objectApiName, deleteRequest.records.length]), [['Visit__c', 200], ['Contact', 200], ['Contact', 1]], 'The delete requests, children first');
                const contactResults = objectInsertResultsOf(journey, 'Contact');
                const visitResults = objectInsertResultsOf(journey, 'Visit__c');
                expectEqual([visitResults.outcome, visitResults.insertedRecordIds, visitResults.rollback.deletedRecordIds.length], ['stopped', [], 200], 'The Visit__c results');
                expectEqual([contactResults.outcome, contactResults.insertedRecordIds, contactResults.rollback.deletedRecordIds.length, contactResults.rollback.failedRecords], ['rolledBack', [], ACCOUNT_COUNT, []], 'The Contact results');
                expectEqual(deletes.slice(1).flatMap(deleteRequest => deleteRequest.records), contactResults.rollback.deletedRecordIds, 'The Contact Ids deleted are the Ids its results file says were rolled back');
            });

            await journey.step('one error notification says where it stopped and that the org holds none of the run\'s records; the preview is kept, and the run is listed as a data set with no records (#810)', () => {
                const notification = journey.notifications.slice(-1)[0];
                expectEqual(notification?.kind, 'error', 'The notification\'s kind');
                expectEqual(/^The insert of new Visit__c records and the records they need first into qa · qa@example\.com\.qa stopped at Visit__c: the org refused a record\. The errors are in \d{8}-\d{6}-Visit__c-insert-results\.json\. The 401 records this run had inserted were deleted again, so the org holds none of them\. The run is listed under Previously Used Data Sets as Account-thru-Visit__c-adapted-\d{8}-\d{6}\.$/.test(notification?.text ?? ''), true, `The notification's text, which was: ${notification?.text}`);
                expectEqual(notification?.buttons, ['View errors'], 'The notification\'s buttons');
                const screen = journey.screen();
                screen.get('text', `${ACCOUNT_COUNT * 2} new Visit__c records, 2 per Contact record`, screen.get('region', 'Generate new records of Visit__c'));
                expectEqual(screen.get('button', 'Insert records of Visit__c').states.includes('disabled'), false, 'Insert records, for another try');
                expectEqual(journey.fileChanges.some(fileChange => fileChange.relativePath.startsWith('treecipe/FakeDataSets/') && fileChange.relativePath.includes('-adapted-') && fileChange.relativePath.endsWith('/BaseArtifactFiles/datasetSource.json')), true, 'The run\'s data set entry was written');
                expectEqual(journey.fileChanges.some(fileChange => fileChange.relativePath.startsWith('treecipe/FakeDataSets/') && fileChange.relativePath.includes('-adapted-') && /collectionsApi-.*\.json$/.test(fileChange.relativePath)), false, 'A record file was written for a run that left no records');
            });

        }
    },

    {
        name: 'insert the parents an object needs first (#751): a prerequisite this user cannot create in the org is refused before the confirmation, naming it, and nothing is sent',
        run: async journey => {

            await previewVisitsWithContacts(journey);

            const fixtureDescribeAnswer = journey.org.describeAnswer;
            journey.org.describeAnswer = (username, describedObjectApiName) => {
                const describe = fixtureDescribeAnswer(username, describedObjectApiName);
                return describe && describedObjectApiName === 'Contact' ? { ...describe, createable: false } : describe;
            };

            await journey.click('button', 'Insert records of Visit__c');
            await journey.waitForNotification(/^No new Visit__c records, and none of the records they need first, were inserted/, 0);

            await journey.step('the refusal names Contact and why, no confirmation was asked, nothing was sent, and the preview is kept', () => {
                const refusal = journey.notifications.slice(-1)[0];
                expectEqual({ kind: refusal?.kind, text: refusal?.text }, {
                    kind: 'warning',
                    text: 'No new Visit__c records, and none of the records they need first, were inserted: qa · qa@example.com.qa will not take the Contact records. Contact records cannot be created by this user in the org.'
                }, 'The refusal');
                expectEqual(confirmationTitle(journey), [], 'Confirmations asked');
                expectEqual(journey.org.calls.filter(orgCall => ORG_WRITE_CALL.test(orgCall.call)).length, 0, 'Org writes');
                expectEqual(journey.screen().get('button', 'Insert records of Visit__c').states.includes('disabled'), false, 'Insert records, for another try');
            });

        }
    }

];
