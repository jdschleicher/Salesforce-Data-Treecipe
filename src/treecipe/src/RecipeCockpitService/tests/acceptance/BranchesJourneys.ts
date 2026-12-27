import { RECIPE_COCKPIT_BRANCH_CHOICES_STATE_KEY } from '../../RecipeCockpitBranchesHost';
import {
    RECIPE_COCKPIT_UPDATER_NEXT_LABEL,
    RECIPE_COCKPIT_UPDATER_PARENT_WHERE_PLACEHOLDER
} from '../../RecipeCockpitAdapterConstants';
import {
    RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL,
    RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE,
    RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL,
    RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL,
    RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE,
    RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS,
    RECIPE_COCKPIT_BRANCHES_TAB_LABEL
} from '../../RecipeCockpitBranchesConstants';
import { RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX } from '../../RecipeCockpitCustomTreecipeConstants';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../../RecipeCockpitShellConstants';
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

const AFFINITY_GROUP_PATTERN = new RegExp(`^${RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL} `);
const NO_RECORDS_PATTERN = new RegExp(`^${RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX}`);
const USE_PARENT_QUERY_BUTTON_PATTERN = new RegExp(`^${RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL}`);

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

/*
    An org as a count finds it: Accounts with their Type, Opportunities each under an Account, and
    for each object with nothing below it, how many records each parent holds. A count's queries
    are answered from it: Ids with the lookup they were narrowed by, or a count grouped by it. Every
    record in it is linked up to an Account, so an object's whole count (#789) is all it holds.
*/
interface ICountedOrg {
    accounts: { Id: string; Type: string }[];
    opportunities: { Id: string; AccountId: string }[];
    recordCountsByParentId: Record<string, Record<string, number>>;
}

function answerCountQuery(countedOrg: ICountedOrg, soql: string) {
    const objectApiName = ( /\bFROM (\w+)/.exec(soql) || [] )[1];
    const lookupFieldApiName = ( /WHERE (\w+) IN \(/.exec(soql) || [] )[1];
    const narrowedToIds = [...soql.matchAll(/'(\w{18})'/g)].map(idMatch => idMatch[1]);
    if ( soql.startsWith('SELECT COUNT() FROM ') ) {
        const linkedRecordCount = objectApiName === 'Account' ? countedOrg.accounts.length
            : objectApiName === 'Opportunity' ? countedOrg.opportunities.length
            : Object.values(countedOrg.recordCountsByParentId[objectApiName] ?? {}).reduce((recordTotal, recordCount) => recordTotal + recordCount, 0);
        return { totalSize: linkedRecordCount, done: true, records: [] };
    }
    const records: Record<string, unknown>[] =
        objectApiName === 'Account' ? countedOrg.accounts.map(account => ({ attributes: { type: 'Account' }, ...account }))
        // NOT NARROWED: Opportunity IS THE ROOT, COUNTED FROM HERE (#797)
        : objectApiName === 'Opportunity' ? countedOrg.opportunities.filter(opportunity => !lookupFieldApiName || narrowedToIds.includes(opportunity.AccountId)).map(opportunity => ({ attributes: { type: 'Opportunity' }, ...opportunity }))
        : narrowedToIds.filter(parentId => ( countedOrg.recordCountsByParentId[objectApiName]?.[parentId] ?? 0 ) > 0)
            .map(parentId => ({ attributes: { type: 'AggregateResult' }, [lookupFieldApiName]: parentId, recordCount: countedOrg.recordCountsByParentId[objectApiName][parentId] }));
    return { totalSize: records.length, done: true, records: records };
}

// qa AS THE COUNT JOURNEY FINDS IT: 2 Accounts, 3 Opportunities UNDER THEM, AND RECORDS OF EACH LEAF OBJECT
const ACCOUNT_IDS = ['001000000000001AAA', '001000000000002AAA'];
const OPPORTUNITY_IDS = ['006000000000001AAA', '006000000000002AAA', '006000000000003AAA'];
const SMALL_ORG: ICountedOrg = {
    accounts: ACCOUNT_IDS.map(accountId => ({ Id: accountId, Type: 'Customer' })),
    opportunities: OPPORTUNITY_IDS.map((opportunityId, opportunityIndex) => ({ Id: opportunityId, AccountId: ACCOUNT_IDS[opportunityIndex % 2] })),
    recordCountsByParentId: {
        OpportunityLineItem: Object.fromEntries(OPPORTUNITY_IDS.map(opportunityId => [opportunityId, 4])),
        Case: { [ACCOUNT_IDS[0]]: 1000, [ACCOUNT_IDS[1]]: 500 }
    }
};

/*
    qa AS THE BRANCH LINE JOURNEY FINDS IT: 20 Accounts, the first 12 Customers and the rest
    Prospects. Every Customer has an Opportunity with a line item, the first 11 a Claim__c, and
    every Prospect a Case.
*/
const paddedId = (prefix: string, recordIndex: number) => `${prefix}${String(recordIndex).padStart(12, '0')}AAA`;
const SEGMENTED_ACCOUNT_IDS = Array.from({ length: 20 }, (_unused, accountIndex) => paddedId('001', accountIndex));
const CUSTOMER_ACCOUNT_IDS = SEGMENTED_ACCOUNT_IDS.slice(0, 12);
const SEGMENTED_ORG: ICountedOrg = {
    accounts: SEGMENTED_ACCOUNT_IDS.map((accountId, accountIndex) => ({ Id: accountId, Type: accountIndex < 12 ? 'Customer' : 'Prospect' })),
    opportunities: CUSTOMER_ACCOUNT_IDS.map((accountId, accountIndex) => ({ Id: paddedId('006', accountIndex), AccountId: accountId })),
    recordCountsByParentId: {
        OpportunityLineItem: Object.fromEntries(CUSTOMER_ACCOUNT_IDS.map((_accountId, accountIndex) => [paddedId('006', accountIndex), 1])),
        Claim__c: Object.fromEntries(CUSTOMER_ACCOUNT_IDS.slice(0, 11).map(accountId => [accountId, 1])),
        Case: Object.fromEntries(SEGMENTED_ACCOUNT_IDS.slice(12).map(accountId => [accountId, 2]))
    }
};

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

            journey.org.queryAnswer = (_username, soql) => answerCountQuery(SMALL_ORG, soql);
            await journey.pickOrg('qa');

            await journey.step('choosing an org sends no query for this tab: nothing is counted until the button is pressed', () => {
                expectEqual(queriesSent(journey), [], 'The queries sent before a count');
            });

            const notificationCountBefore = journey.notifications.length;
            await journey.click('button', 'Count records in qa');
            await journey.waitForNotification(/Counted/, notificationCountBefore);

            await journey.step('only SELECTs were sent: the walk under the newest Accounts, which says which Accounts hold data, then one count per object of every record linked up to Account', () => {
                const accountIdList = ACCOUNT_IDS.map(accountId => `'${accountId}'`).join(', ');
                const opportunityIdList = OPPORTUNITY_IDS.map(opportunityId => `'${opportunityId}'`).join(', ');
                expectEqual(queriesSent(journey), [
                    'SELECT Id, Type FROM Account ORDER BY CreatedDate DESC LIMIT 201',
                    `SELECT Id, AccountId FROM Opportunity WHERE AccountId IN (${accountIdList})`,
                    `SELECT OpportunityId, COUNT(Id) recordCount FROM OpportunityLineItem WHERE OpportunityId IN (${opportunityIdList}) GROUP BY OpportunityId`,
                    `SELECT Account__c, COUNT(Id) recordCount FROM Claim__c WHERE Account__c IN (${accountIdList}) GROUP BY Account__c`,
                    `SELECT AccountId, COUNT(Id) recordCount FROM Case WHERE AccountId IN (${accountIdList}) GROUP BY AccountId`,
                    'SELECT COUNT() FROM Account',
                    'SELECT COUNT() FROM Opportunity WHERE AccountId != null',
                    'SELECT COUNT() FROM OpportunityLineItem WHERE Opportunity.AccountId != null',
                    'SELECT COUNT() FROM Claim__c WHERE Account__c != null',
                    'SELECT COUNT() FROM Case WHERE AccountId != null'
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
                    [{ kind: 'information', text: 'Counted 5 objects in qa · qa@example.com.qa: every record linked up to Account.' }], 'The notifications');
                screen.get('text', 'Counted in qa · qa@example.com.qa: every record linked up to Account.');
            });

            await journey.step('under 2 Account records no branch claims anything', () => {
                const screen = journey.screen();
                ['Opportunity', 'Claim__c', 'Case'].forEach(branchName =>
                    screen.get('text', RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE, screen.get('group', `${RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL} ${branchName}`)));
                expectEqual(screen.findAll('button', USE_PARENT_QUERY_BUTTON_PATTERN).length, 0, 'The parent query buttons');
            });

        }
    },

    {
        name: 'the Branches tab: Count from here on Opportunity counts with Opportunity as the root, the objects above and beside it say they are not under it, and the WHERE box names it (#797)',
        run: async journey => {

            journey.org.queryAnswer = (_username, soql) => answerCountQuery(SMALL_ORG, soql);
            await journey.pickOrg('qa');

            const notificationCountBefore = journey.notifications.length;
            await journey.click('button', 'Count from here: Opportunity');
            await journey.waitForNotification(/Counted/, notificationCountBefore);

            await journey.step('only Opportunity and the line items under it were asked, with SELECTs only', () => {
                expectEqual(queriesSent(journey).filter(sentQuery => !/\bFROM (Opportunity|OpportunityLineItem)\b/.test(sentQuery)), [], 'The queries of objects not under Opportunity');
                expectEqual(queriesSent(journey)[0], 'SELECT Id FROM Opportunity ORDER BY CreatedDate DESC LIMIT 201', 'The first query');
                expectEqual(journey.org.calls.filter(orgCall => !ORG_READ_CALLS.includes(orgCall.call)).map(orgCall => orgCall.call), [], 'The org calls that are not reads');
            });

            await journey.step('each row says its count under Opportunity, and the tab and notification name Opportunity as the root', () => {
                const screen = journey.screen();
                const recordsOf = (groupName: string) => screen.findAll('row', undefined, screen.get('group', groupName)).slice(1)
                    .map(row => screen.findAll('cell', undefined, row).map(cell => cell.name))
                    .map(cells => [cells[0], cells[cells.length - 2]]);
                expectEqual({ shared: recordsOf('Shared objects'), opportunity: recordsOf('Branch Opportunity'), case: recordsOf('Branch Case') }, {
                    shared: [['Account', 'Not under Opportunity']],
                    opportunity: [['Opportunity', '3'], ['OpportunityLineItem', '12']],
                    case: [['Case', 'Not under Opportunity']]
                }, 'The Records column');
                screen.get('textbox', 'WHERE, optional, for Opportunity');
                screen.get('text', 'Counted in qa · qa@example.com.qa: every record linked up to Opportunity.');
                expectEqual(journey.notifications.slice(notificationCountBefore).map(notification => notification.text),
                    ['Counted 2 objects in qa · qa@example.com.qa: every record linked up to Opportunity.'], 'The notifications');
            });

        }
    },

    {
        name: 'the Branches tab: after a count each branch says what travels with it and the value that explains it, and its button opens the Adapter on step 1 with that value as the WHERE',
        run: async journey => {

            journey.org.queryAnswer = (_username, soql) => answerCountQuery(SEGMENTED_ORG, soql);
            await journey.pickOrg('qa');

            await journey.step('before a count no branch says anything, and no query was sent', () => {
                expectEqual(journey.screen().findAll('group', AFFINITY_GROUP_PATTERN).length, 0, 'The branch lines before a count');
                expectEqual(queriesSent(journey), [], 'The queries sent before a count');
            });

            const notificationCountBefore = journey.notifications.length;
            await journey.click('button', 'Count records in qa');
            await journey.waitForNotification(/Counted/, notificationCountBefore);
            const queryCountAfterCount = queriesSent(journey).length;

            await journey.step('Opportunity and Claim__c travel together under the Customers, and Case is under too few Accounts to say', () => {
                const screen = journey.screen();
                const lineOf = (branchName: string) => screen.findAll('text', undefined, screen.get('group', `${RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL} ${branchName}`)).map(text => text.name);
                expectEqual({ opportunity: lineOf('Opportunity'), claim: lineOf('Claim__c'), case: lineOf('Case') }, {
                    opportunity: ['Data under 12 of 20 Account records.', 'Travels with Claim__c (91% shared).', '100% of them have Type = Customer.'],
                    claim: ['Data under 11 of 20 Account records.', 'Travels with Opportunity (91% shared).', '100% of them have Type = Customer.'],
                    case: ['Data under 8 of 20 Account records.', RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE]
                }, 'The branch lines');
            });

            await journey.click('button', `${RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL}: Type = Customer`,
                { role: 'group', name: `${RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL} Opportunity` });

            await journey.step('the Treecipe Adapter opens on step 1 with Account as the parent and the value as its WHERE; no org was asked and no file written', () => {
                const screen = journey.screen();
                const adapterPanel = screen.get('tabpanel', RECIPE_COCKPIT_UPDATER_TAB_LABEL);
                expectEqual(screen.get('combobox', /^Parent object/, adapterPanel).value, 'Account', 'The parent object');
                expectEqual(screen.get('textbox', RECIPE_COCKPIT_UPDATER_PARENT_WHERE_PLACEHOLDER, adapterPanel).value, "Type = 'Customer'", 'The WHERE');
                expectEqual(queriesSent(journey).length, queryCountAfterCount, 'The queries sent since the count');
                expectEqual(journey.org.calls.filter(orgCall => !ORG_READ_CALLS.includes(orgCall.call)).map(orgCall => orgCall.call), [], 'The org calls that are not reads');
                expectEqual(journey.fileChanges, [], 'The file changes');
            });

            await journey.click('button', RECIPE_COCKPIT_UPDATER_NEXT_LABEL);

            await journey.step('step 2 names the parent and the WHERE it will load under', () => {
                journey.screen().get('text', "Parent: Account · WHERE Type = 'Customer'");
            });

        }
    },

    {
        name: 'the Branches tab: Customize from this branch opens the modal with the shared object and the branch kept, marks the object the count found empty, and saves a custom tree of them',
        run: async journey => {

            journey.org.queryAnswer = (_username, soql) => answerCountQuery(SMALL_ORG, soql);
            await journey.pickOrg('qa');
            const countNotificationsBefore = journey.notifications.length;
            await journey.click('button', 'Count records in qa');
            await journey.waitForNotification(/Counted/, countNotificationsBefore);

            await journey.click('button', `${RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL}: Claim__c`);

            await journey.step('the modal opens with "Hide removed" ticked: only the two kept objects are listed', () => {
                const screen = journey.screen();
                const dialog = screen.get('dialog', 'Customize and create new recipe');
                expectEqual(screen.get('checkbox', 'Hide removed', dialog).states.includes('checked'), true, 'Hide removed');
                expectEqual(screen.findAll('button', /^Restore [A-Z]/, dialog).map(button => button.name), [], 'The ↺ buttons while removed rows are hidden');
            });

            await journey.click('checkbox', 'Hide removed');

            await journey.step('the modal keeps Account and Claim__c, lists every other object as removed with ↺, and says Claim__c holds no records in the org counted', () => {
                const screen = journey.screen();
                const dialog = screen.get('dialog', 'Customize and create new recipe');
                screen.get('text', /^New recipe keeps 2 of 5 objects · /, dialog);
                expectEqual(screen.findAll('button', /^Restore [A-Z]/, dialog).map(button => button.name), ['Restore Opportunity', 'Restore OpportunityLineItem', 'Restore Case'], 'The ↺ buttons');
                expectEqual(screen.findAll('button', /^Remove \w+ from the new recipe$/, dialog).map(button => button.name),
                    ['Remove Account from the new recipe', 'Remove Claim__c from the new recipe'], 'The ✕ buttons of objects');
                expectEqual(screen.findAll('text', NO_RECORDS_PATTERN, dialog).map(text => text.name), [`${RECIPE_COCKPIT_CUSTOM_TREECIPE_NO_RECORDS_PREFIX}qa · qa@example.com.qa`], 'The no records marks');
                expectEqual(journey.fileChanges, [], 'The file changes before a save');
            });

            await journey.click('button', 'Restore Case');

            await journey.step('↺ on Case brings it back, and the other two stay removed', () => {
                const screen = journey.screen();
                screen.get('text', /^New recipe keeps 3 of 5 objects · /);
                expectEqual(screen.findAll('button', /^Restore [A-Z]/).map(button => button.name), ['Restore Opportunity', 'Restore OpportunityLineItem'], 'The ↺ buttons');
            });

            await journey.click('button', 'Remove Case from the new recipe');
            await journey.click('button', 'Save as new Treecipe');
            await journey.type('Name (optional)', 'Claims');
            const saveNotificationsBefore = journey.notifications.length;
            await journey.click('button', 'Save');
            await journey.waitForNotification(new RegExp(`^Saved custom-${SHARED_TREE_NAME}, `), saveNotificationsBefore);

            await journey.step('custom-<tree> holds the recipe of Account and Claim__c and its customTreecipe.json, and nothing else was written', () => {
                const customFolderRelativePath = `treecipe/GeneratedRecipes/recipe-2026-11-20T10-00-00/custom-${SHARED_TREE_NAME}/`;
                const writtenPaths = journey.fileChanges.map(fileChange => `${fileChange.change} ${fileChange.relativePath}`).sort();
                expectEqual(writtenPaths.length, 2, 'How many files were written');
                expectEqual(writtenPaths[0], `written ${customFolderRelativePath}customTreecipe.json`, 'The definition file');
                expectEqual(writtenPaths[1].startsWith(`written ${customFolderRelativePath}recipe--custom-${SHARED_TREE_NAME}-`), true, 'The recipe file');
                expectEqual(journey.org.calls.filter(orgCall => !ORG_READ_CALLS.includes(orgCall.call)).map(orgCall => orgCall.call), [], 'The org calls that are not reads');
            });

        }
    }

];
