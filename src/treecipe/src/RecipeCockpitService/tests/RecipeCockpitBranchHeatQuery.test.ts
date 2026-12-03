import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import {
    IBranchHeatCounts,
    IBranchHeatOrgSource,
    IBranchHeatTreeObject,
    RECIPE_COCKPIT_BRANCH_HEAT_PARENT_ID_CAP,
    RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE,
    RecipeCockpitBranchHeatQuery
} from '../RecipeCockpitBranchHeatQuery';

const treeObject = (objectApiName: string, ...lookups: [string, string][]): IBranchHeatTreeObject => ({
    objectApiName: objectApiName,
    parentLookups: lookups.map(([fieldApiName, parentObjectApiName]) => ({ fieldApiName: fieldApiName, parentObjectApiName: parentObjectApiName }))
});

// Account shared by three hierarchies: sales (two levels), claims and service; Lead stands apart
const SHARED_ACCOUNT_TREE: IBranchHeatTreeObject[] = [
    treeObject('Account', ['ParentId', 'Account']),
    treeObject('Opportunity', ['AccountId', 'Account']),
    treeObject('OpportunityLineItem', ['OpportunityId', 'Opportunity']),
    treeObject('Claim__c', ['Account__c', 'Account']),
    treeObject('Case', ['AccountId', 'Account']),
    treeObject('Lead')
];

const recordId = (prefix: string, index: number) => `${prefix}${String(index).padStart(15 - prefix.length, '0')}`;
const idRecords = (prefix: string, count: number) => Array.from({ length: count }, (_unused, index) => ({ attributes: { type: 'x' }, Id: recordId(prefix, index) }));
const idPage = (prefix: string, count: number, totalSize = count) => ({ totalSize: totalSize, done: true, records: idRecords(prefix, count) });

/*
    An org that answers by the object a query reads FROM. Every query it was sent is kept, so a
    test reads exactly what reached the org.
*/
const buildOrg = (answersByObjectApiName: Record<string, (soql: string) => unknown>) => {
    const sentQueries: string[] = [];
    const answer = (soql: string) => {
        sentQueries.push(soql);
        const objectApiName = /\bFROM (\w+)/.exec(soql)?.[1] ?? '';
        if ( !answersByObjectApiName[objectApiName] ) {
            throw new Error(`No answer for ${objectApiName}`);
        }
        return answersByObjectApiName[objectApiName](soql);
    };
    const orgSource: IBranchHeatOrgSource = {
        query: async (soql: string) => answer(soql),
        queryMore: async () => { throw new Error('No second page'); },
        countRecords: async (countQuery: string) => answer(countQuery) as number
    };
    return { orgSource, sentQueries };
};

const countsOf = (heatCounts: IBranchHeatCounts | { refusal: string }) => {
    if ( 'refusal' in heatCounts ) {
        throw new Error(heatCounts.refusal);
    }
    return heatCounts;
};

describe('RecipeCockpitBranchHeatQuery (#766)', () => {

    test('imports no vscode and no org service', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitBranchHeatQuery.ts'), 'utf8');
        expect(source).not.toMatch(/from 'vscode'|SalesforceOrgService|SalesforceCli|child_process/);
    });

    describe('buildRootQuery', () => {

        test('reads the newest root Ids, one more than the sample', () => {
            expect(RecipeCockpitBranchHeatQuery.buildRootQuery(SHARED_ACCOUNT_TREE, 'Account', ''))
                .toEqual({ query: `SELECT Id FROM Account ORDER BY CreatedDate DESC LIMIT ${RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE + 1}` });
        });

        test('puts the reader\'s WHERE before the order, with or without its keyword', () => {
            expect(RecipeCockpitBranchHeatQuery.buildRootQuery(SHARED_ACCOUNT_TREE, 'Account', "where Industry = 'Energy'"))
                .toEqual({ query: `SELECT Id FROM Account WHERE Industry = 'Energy' ORDER BY CreatedDate DESC LIMIT 201` });
        });

        test.each([
            ['Name != null LIMIT 5'],
            ['Name != null order by Name'],
            ['Name != null GROUP BY Name'],
            ['Name != null OFFSET 3']
        ])('refuses a WHERE that brings its own order or limit: %s', whereClause => {
            expect(RecipeCockpitBranchHeatQuery.buildRootQuery(SHARED_ACCOUNT_TREE, 'Account', whereClause))
                .toEqual({ refusal: expect.stringContaining('ORDER BY, GROUP BY, LIMIT or OFFSET') });
        });

        test('a quoted value that names a clause is a value', () => {
            expect(RecipeCockpitBranchHeatQuery.buildRootQuery(SHARED_ACCOUNT_TREE, 'Account', "Name = 'No limit'"))
                .toEqual({ query: expect.stringContaining("WHERE Name = 'No limit' ORDER BY") });
        });

        test.each([
            ['Name != null FOR UPDATE', 'FOR UPDATE'],
            ["Name = 'a' UPDATE VIEWSTAT", 'UPDATE VIEWSTAT'],
            ["Name = 'a'; DELETE FROM Account", 'one statement']
        ])('holds the WHERE to the Adapter\'s checks: %s', (whereClause, refusalText) => {
            expect(RecipeCockpitBranchHeatQuery.buildRootQuery(SHARED_ACCOUNT_TREE, 'Account', whereClause))
                .toEqual({ refusal: expect.stringContaining(refusalText) });
        });

        test('refuses a root the tree does not list, and one that is no api name', () => {
            expect(RecipeCockpitBranchHeatQuery.buildRootQuery(SHARED_ACCOUNT_TREE, 'Quote', '')).toEqual({ refusal: 'Quote is not an object of this tree.' });
            expect(RecipeCockpitBranchHeatQuery.buildRootQuery([treeObject('Account; DROP')], 'Account; DROP', '')).toEqual({ refusal: expect.stringContaining('not an object api name') });
        });

    });

    describe('countTreeRecords', () => {

        test('counts each object under the records a level above, and reads only SELECTs', async () => {

            const { orgSource, sentQueries } = buildOrg({
                Account: () => idPage('001', 2),
                Opportunity: () => idPage('006', 3),
                OpportunityLineItem: () => 7,
                Claim__c: () => 0,
                Case: () => 4
            });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', ''));

            expect(heatCounts).toEqual({
                rootObjectApiName: 'Account',
                whereClause: '',
                isRootSampled: false,
                objectCounts: [
                    { objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false },
                    { objectApiName: 'Opportunity', status: 'counted', recordCount: 3, isUnderPartialSet: false },
                    { objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 7, isUnderPartialSet: false },
                    { objectApiName: 'Claim__c', status: 'counted', recordCount: 0, isUnderPartialSet: false },
                    { objectApiName: 'Case', status: 'counted', recordCount: 4, isUnderPartialSet: false },
                    { objectApiName: 'Lead', status: 'notUnderRoot' }
                ],
                isCancelled: false
            });
            expect(sentQueries).toEqual([
                'SELECT Id FROM Account ORDER BY CreatedDate DESC LIMIT 201',
                `SELECT Id FROM Opportunity WHERE AccountId IN ('${recordId('001', 0)}', '${recordId('001', 1)}')`,
                `SELECT COUNT() FROM OpportunityLineItem WHERE OpportunityId IN ('${recordId('006', 0)}', '${recordId('006', 1)}', '${recordId('006', 2)}')`,
                `SELECT COUNT() FROM Claim__c WHERE Account__c IN ('${recordId('001', 0)}', '${recordId('001', 1)}')`,
                `SELECT COUNT() FROM Case WHERE AccountId IN ('${recordId('001', 0)}', '${recordId('001', 1)}')`
            ]);
            sentQueries.forEach(sentQuery => expect(sentQuery).toMatch(/^SELECT /));

        });

        test('a root holding more than the sample is counted as the sample, and says so', async () => {

            const { orgSource } = buildOrg({
                Account: () => idPage('001', RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE + 1),
                Opportunity: () => idPage('006', 0),
                Claim__c: () => 0,
                Case: () => 0
            });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', ''));

            expect(heatCounts.isRootSampled).toBeTrue();
            expect(heatCounts.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'counted', recordCount: RECIPE_COCKPIT_BRANCH_HEAT_ROOT_SAMPLE_SIZE, isUnderPartialSet: false });

        });

        test('an object with no records above it is empty, and no query is sent for it', async () => {

            const { orgSource, sentQueries } = buildOrg({ Account: () => idPage('001', 0) });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', ''));

            expect(heatCounts.objectCounts.slice(0, 5).map(objectCount => objectCount.status === 'counted' ? objectCount.recordCount : objectCount.status)).toEqual([0, 0, 0, 0, 0]);
            expect(sentQueries).toHaveLength(1);

        });

        test('an object holding more records than its Ids are read for keeps its whole count, and the object below says it is a floor', async () => {

            const { orgSource } = buildOrg({
                Account: () => idPage('001', 1),
                Opportunity: () => idPage('006', RECIPE_COCKPIT_BRANCH_HEAT_PARENT_ID_CAP, 5000),
                OpportunityLineItem: () => 3,
                Claim__c: () => 0,
                Case: () => 0
            });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', ''));

            expect(heatCounts.objectCounts[1]).toEqual({ objectApiName: 'Opportunity', status: 'counted', recordCount: 5000, isUnderPartialSet: false });
            // 2,000 Opportunity Ids ARE 14 PARTS OF 150, EACH ANSWERED 3
            expect(heatCounts.objectCounts[2]).toEqual({ objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 42, isUnderPartialSet: true });

        });

        test('past the Id cap an object with objects below it is counted, not read', async () => {

            const middleTree = [treeObject('Account'), treeObject('Contact', ['AccountId', 'Account']), treeObject('Case', ['ContactId', 'Contact'])];
            let contactQueryCount = 0;
            const { orgSource, sentQueries } = buildOrg({
                Account: () => idPage('001', 200),
                // THE FIRST PART OF 150 ACCOUNTS ANSWERS 2,000 CONTACTS; THE SECOND IS ONLY COUNTED
                Contact: () => contactQueryCount++ === 0 ? idPage('003', RECIPE_COCKPIT_BRANCH_HEAT_PARENT_ID_CAP) : 11,
                Case: () => 1
            });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, middleTree, 'Account', ''));

            expect(heatCounts.objectCounts[1]).toEqual({ objectApiName: 'Contact', status: 'counted', recordCount: RECIPE_COCKPIT_BRANCH_HEAT_PARENT_ID_CAP + 11, isUnderPartialSet: false });
            expect(heatCounts.objectCounts[2]).toMatchObject({ objectApiName: 'Case', isUnderPartialSet: true });
            expect(sentQueries.filter(sentQuery => /FROM Contact/.test(sentQuery)).map(sentQuery => sentQuery.slice(0, 15))).toEqual(['SELECT Id FROM ', 'SELECT COUNT() ']);

        });

        test('an object the org refuses shows the org\'s reason, the objects below it say so, and the rest still fill', async () => {

            const { orgSource } = buildOrg({
                Account: () => idPage('001', 2),
                Opportunity: () => { throw new Error("sObject type 'Opportunity' is not supported. " + 'x'.repeat(400)); },
                Claim__c: () => 5,
                Case: () => 6
            });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', ''));
            const opportunityCount = heatCounts.objectCounts[1];

            expect(opportunityCount).toMatchObject({ objectApiName: 'Opportunity', status: 'failed' });
            expect(opportunityCount.status === 'failed' && opportunityCount.failureReason).toStartWith("sObject type 'Opportunity' is not supported.");
            expect(opportunityCount.status === 'failed' && opportunityCount.failureReason.length).toBe(300);
            expect(heatCounts.objectCounts[2]).toEqual({ objectApiName: 'OpportunityLineItem', status: 'failed', failureReason: 'Opportunity, above it, was not counted.' });
            expect(heatCounts.objectCounts.slice(3, 5)).toEqual([
                { objectApiName: 'Claim__c', status: 'counted', recordCount: 5, isUnderPartialSet: false },
                { objectApiName: 'Case', status: 'counted', recordCount: 6, isUnderPartialSet: false }
            ]);

        });

        test('a root the org refuses fails every object under it', async () => {

            const { orgSource } = buildOrg({ Account: () => { throw new Error('INVALID_FIELD: No such column'); } });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', 'Missing__c = 1'));

            expect(heatCounts.objectCounts.map(objectCount => objectCount.status)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed', 'notUnderRoot']);

        });

        test('an Id the org answers that is no record Id fails the object below, and is never quoted into a query', async () => {

            const { orgSource, sentQueries } = buildOrg({
                Account: () => ({ totalSize: 1, done: true, records: [{ Id: "001') OR (Name != '" }] }),
                Claim__c: () => 0,
                Case: () => 0
            });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', ''));

            expect(heatCounts.objectCounts[1]).toEqual({ objectApiName: 'Opportunity', status: 'failed', failureReason: expect.stringContaining('is not a record Id') });
            expect(sentQueries).toHaveLength(1);

        });

        test('cancelled, it stops sending queries and says so', async () => {

            let isCancelled = false;
            const { orgSource, sentQueries } = buildOrg({
                Account: () => idPage('001', 2),
                Opportunity: () => { isCancelled = true; return idPage('006', 1); }
            });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', '', () => isCancelled));

            expect(heatCounts.isCancelled).toBeTrue();
            expect(sentQueries).toHaveLength(2);

        });

        test('cancelled inside the last object\'s queries, the short count is not kept as a whole one', async () => {

            let isCancelled = false;
            const { orgSource } = buildOrg({
                Account: () => idPage('001', 200),
                Case: () => { isCancelled = true; return 1000; }
            });
            const accountThenCase = SHARED_ACCOUNT_TREE.filter(treeObject => ['Account', 'Case'].includes(treeObject.objectApiName));

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, accountThenCase, 'Account', '', () => isCancelled));

            expect(heatCounts.isCancelled).toBeTrue();

        });

        test('refuses before any query when the WHERE or the root is refused', async () => {

            const { orgSource, sentQueries } = buildOrg({});

            expect(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Account', 'Name != null LIMIT 1')).toEqual({ refusal: expect.any(String) });
            expect(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, SHARED_ACCOUNT_TREE, 'Quote', '')).toEqual({ refusal: 'Quote is not an object of this tree.' });
            expect(sentQueries).toEqual([]);

        });

        test('an object listed again for an iteration is counted once', async () => {

            const iterationTree = [...SHARED_ACCOUNT_TREE.slice(0, 2), { ...treeObject('Opportunity', ['AccountId', 'Account']), iterationNickname: 'Opportunity_2' }];
            const { orgSource } = buildOrg({ Account: () => idPage('001', 1), Opportunity: () => 9 });

            const heatCounts = countsOf(await RecipeCockpitBranchHeatQuery.countTreeRecords(orgSource, iterationTree, 'Account', ''));

            expect(heatCounts.objectCounts.map(objectCount => objectCount.objectApiName)).toEqual(['Account', 'Opportunity']);

        });

    });

});
