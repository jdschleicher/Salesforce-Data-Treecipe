import { RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY } from '../../RecipeCockpitBranchesHost';
import {
    RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE,
    RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS,
    RECIPE_COCKPIT_BRANCHES_TAB_LABEL
} from '../../RecipeCockpitBranchesConstants';
import { RecipeCockpitJourney } from './RecipeCockpitJourney';
import { expectEqual } from './TreecipeTabWorkspace';

/*
    The Branches tab's journeys (#765) on branchesWorkspace: one run whose Account-thru-Case tree has
    Account shared by three hierarchies (Opportunity > OpportunityLineItem, Claim__c, Case), and a
    Lead-ONLY tree nothing splits. The tab reads the tree's lookups and asks no org until
    "Count records" is pressed (#766).
*/

export interface IBranchesJourney {
    name: string;
    run(journey: RecipeCockpitJourney): Promise<void>;
}

export const BRANCHES_FIXTURE = 'branchesWorkspace';
const SHARED_TREE_NAME = 'Account-thru-Case';
const SINGLE_TREE_NAME = 'Lead-ONLY';
// WHAT OPENING THE COCKPIT DOES FOR THE TARGET ORG MANAGER'S PICKER, ON ANY TAB
const ORG_LISTING_CALLS = ['Org.create', 'org.refreshAuth'];
// WHAT CHOOSING AN ORG AND COUNTING MAY DO: LIST, CHECK THE CHOSEN ORG, AND QUERY. NOTHING THAT WRITES
const ORG_READ_CALLS = [...ORG_LISTING_CALLS, 'connection.query', 'connection.describe'];

export async function openBranchesJourney(): Promise<RecipeCockpitJourney> {
    const journey = new RecipeCockpitJourney();
    await journey.open(BRANCHES_FIXTURE);
    await journey.chooseTree(SHARED_TREE_NAME);
    await journey.openTab(RECIPE_COCKPIT_BRANCHES_TAB_LABEL);
    return journey;
}

// THE TAB AS A READER SEES IT: EACH SHARED OBJECT'S ROW, AND EACH BRANCH WITH ITS OBJECTS IN ORDER
function readBranchesTab(journey: RecipeCockpitJourney) {
    const screen = journey.screen();
    const tabPanel = screen.get('tabpanel', RECIPE_COCKPIT_BRANCHES_TAB_LABEL);
    const sharedGroup = screen.get('group', 'Shared objects', tabPanel);
    const rowsOf = (group: ReturnType<typeof screen.get>) => screen.findAll('row', undefined, group).slice(1).map(row => screen.findAll('cell', undefined, row).map(cell => cell.name));
    return {
        sharedRows: rowsOf(sharedGroup).map(cells => cells.slice(0, 3)),
        branches: screen.findAll('group', /^Branch /, tabPanel).map(branchGroup => ({ name: branchGroup.name, objects: rowsOf(branchGroup).map(cells => cells[0]) }))
    };
}

// EVERY QUERY A JOURNEY SENT, LEAVING OUT THE Organization ROW THE ORG PICKER READS
const queriesSent = (journey: RecipeCockpitJourney) => journey.org.calls
    .filter(orgCall => orgCall.call === 'connection.query' && !/\bFROM\s+Organization\b/.test(String(orgCall.args[0])))
    .map(orgCall => String(orgCall.args[0]));

const idRecords = (objectApiName: string, recordIds: string[]) => recordIds.map(recordId => ({ attributes: { type: objectApiName }, Id: recordId }));

// qa AS THE COUNT JOURNEY FINDS IT: 2 Accounts, 3 Opportunities UNDER THEM, AND A COUNT FOR EACH LEAF OBJECT
const ACCOUNT_IDS = ['001000000000001AAA', '001000000000002AAA'];
const OPPORTUNITY_IDS = ['006000000000001AAA', '006000000000002AAA', '006000000000003AAA'];
const LEAF_RECORD_COUNTS: Record<string, number> = { OpportunityLineItem: 12, Claim__c: 0, Case: 1500 };

function answerCountQuery(soql: string) {
    const objectApiName = ( /\bFROM (\w+)/.exec(soql) || [] )[1];
    if ( objectApiName === 'Account' ) { return { totalSize: ACCOUNT_IDS.length, done: true, records: idRecords('Account', ACCOUNT_IDS) }; }
    if ( objectApiName === 'Opportunity' ) { return { totalSize: OPPORTUNITY_IDS.length, done: true, records: idRecords('Opportunity', OPPORTUNITY_IDS) }; }
    if ( objectApiName in LEAF_RECORD_COUNTS ) { return { totalSize: LEAF_RECORD_COUNTS[objectApiName], done: true, records: [] }; }
    return undefined;
}

export const BRANCHES_JOURNEYS: IBranchesJourney[] = [

    {
        name: 'the Branches tab: Account is named shared with three branches off it, marking Opportunity shared splits its branch and is kept across a reopen, and no org is asked',
        run: async journey => {

            await journey.step('Account is suggested as shared, and three branches hang off it in insert order', () => {
                expectEqual(readBranchesTab(journey), {
                    sharedRows: [['Account', RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS.suggested, '3']],
                    branches: [
                        { name: 'Branch Opportunity', objects: ['Opportunity', 'OpportunityLineItem'] },
                        { name: 'Branch Claim__c', objects: ['Claim__c'] },
                        { name: 'Branch Case', objects: ['Case'] }
                    ]
                }, 'The Branches tab');
                const screen = journey.screen();
                screen.get('text', '2 objects', screen.get('group', 'Branch Opportunity'));
            });

            await journey.click('button', 'Mark shared: Opportunity');

            const withOpportunityShared = {
                sharedRows: [
                    ['Account', RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS.suggested, '2'],
                    ['Opportunity', RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS.marked, '1']
                ],
                branches: [
                    { name: 'Branch OpportunityLineItem', objects: ['OpportunityLineItem'] },
                    { name: 'Branch Claim__c', objects: ['Claim__c'] },
                    { name: 'Branch Case', objects: ['Case'] }
                ]
            };

            await journey.step('Opportunity joins the shared objects as marked, and its line items are a branch of their own', () => {
                expectEqual(readBranchesTab(journey), withOpportunityShared, 'The Branches tab after the mark');
            });

            await journey.reopen();
            await journey.chooseTree(SHARED_TREE_NAME);
            await journey.openTab(RECIPE_COCKPIT_BRANCHES_TAB_LABEL);

            await journey.step('the mark is kept across a reopen', () => {
                expectEqual(readBranchesTab(journey), withOpportunityShared, 'The Branches tab after a reopen');
            });

            await journey.click('button', 'Mark not shared: Opportunity');
            await journey.click('button', 'Mark not shared: Account');

            await journey.step('with Account marked not shared the tree is one branch, and only that mark is stored', () => {
                expectEqual(readBranchesTab(journey).branches,
                    [{ name: 'Branch Account', objects: ['Account', 'Opportunity', 'OpportunityLineItem', 'Claim__c', 'Case'] }], 'The branches');
                expectEqual(journey.workspaceStateValues.get(RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY), {
                    version: 1,
                    choicesByFolderName: { [SHARED_TREE_NAME]: { markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: ['Account'] } }
                }, 'The stored marks');
            });

            await journey.step('no org was asked anything beyond the Target Org Manager listing its orgs, and no file was written', () => {
                expectEqual(journey.org.calls.filter(orgCall => !ORG_LISTING_CALLS.includes(orgCall.call)), [], 'The org calls');
                expectEqual(journey.fileChanges, [], 'The file changes');
            });

        }
    },

    {
        name: 'the Branches tab: a tree no object splits is one branch, and says why',
        run: async journey => {

            await journey.chooseTree(SINGLE_TREE_NAME);
            await journey.openTab(RECIPE_COCKPIT_BRANCHES_TAB_LABEL);

            await journey.step('Lead-ONLY is one branch with no shared object', () => {
                const screen = journey.screen();
                screen.get('text', RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE, screen.get('group', 'Shared objects'));
                expectEqual(readBranchesTab(journey).branches, [{ name: 'Branch Lead', objects: ['Lead'] }], 'The branches');
            });

        }
    },

    {
        name: 'the Branches tab: Count records reads the tree under Account from the chosen org with SELECTs only, and each row shows its count',
        run: async journey => {

            journey.org.queryAnswer = (_username, soql) => answerCountQuery(soql);
            await journey.pickOrg('qa');

            await journey.step('choosing an org sends no query for this tab: nothing is counted until the button is pressed', () => {
                expectEqual(queriesSent(journey), [], 'The queries sent before a count');
            });

            const notificationCountBefore = journey.notifications.length;
            await journey.click('button', 'Count records in qa');
            await journey.waitForNotification(/Counted/, notificationCountBefore);

            await journey.step('only SELECTs were sent: the newest Accounts, the Opportunities under them by Id, and a COUNT() for each object with nothing below it', () => {
                const accountIdList = ACCOUNT_IDS.map(accountId => `'${accountId}'`).join(', ');
                const opportunityIdList = OPPORTUNITY_IDS.map(opportunityId => `'${opportunityId}'`).join(', ');
                expectEqual(queriesSent(journey), [
                    'SELECT Id FROM Account ORDER BY CreatedDate DESC LIMIT 201',
                    `SELECT Id FROM Opportunity WHERE AccountId IN (${accountIdList})`,
                    `SELECT COUNT() FROM OpportunityLineItem WHERE OpportunityId IN (${opportunityIdList})`,
                    `SELECT COUNT() FROM Claim__c WHERE Account__c IN (${accountIdList})`,
                    `SELECT COUNT() FROM Case WHERE AccountId IN (${accountIdList})`
                ], 'The queries sent');
                expectEqual(journey.org.calls.filter(orgCall => !ORG_READ_CALLS.includes(orgCall.call)).map(orgCall => orgCall.call), [], 'The org calls that are not reads');
                expectEqual(journey.fileChanges, [], 'The file changes');
            });

            await journey.step('each row shows its count, each branch its total, and the notification and the tab say what was counted', () => {
                const screen = journey.screen();
                const recordsOf = (groupName: string) => screen.findAll('row', undefined, screen.get('group', groupName)).slice(1)
                    .map(row => screen.findAll('cell', undefined, row).map(cell => cell.name))
                    .map(cells => [cells[0], cells[cells.length - 2]]);
                expectEqual({
                    shared: recordsOf('Shared objects'),
                    opportunity: recordsOf('Branch Opportunity'),
                    claim: recordsOf('Branch Claim__c'),
                    case: recordsOf('Branch Case')
                }, {
                    shared: [['Account', '2']],
                    opportunity: [['Opportunity', '3'], ['OpportunityLineItem', '12']],
                    claim: [['Claim__c', '0']],
                    case: [['Case', '1,500']]
                }, 'The Records column');
                screen.get('text', '15 records · 0 of 2 objects empty', screen.get('group', 'Branch Opportunity'));
                screen.get('text', '0 records · 1 of 1 object empty', screen.get('group', 'Branch Claim__c'));
                screen.get('text', '1,500 records · 0 of 1 object empty', screen.get('group', 'Branch Case'));
                expectEqual(journey.notifications.slice(notificationCountBefore).map(notification => ({ kind: notification.kind, text: notification.text })),
                    [{ kind: 'information', text: 'Counted 5 objects under 2 Account records in qa · qa@example.com.qa.' }], 'The notifications');
            });

        }
    }

];
