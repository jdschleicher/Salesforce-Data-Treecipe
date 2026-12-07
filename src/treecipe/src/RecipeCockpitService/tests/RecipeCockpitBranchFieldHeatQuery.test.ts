import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import {
    IBranchFieldHeatObject,
    RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELD_CAP,
    RecipeCockpitBranchFieldHeatQuery
} from '../RecipeCockpitBranchFieldHeatQuery';
import type { IBranchHeatReadRecords, IBranchHeatTreeObject } from '../RecipeCockpitBranchHeatQuery';
import { RECIPE_COCKPIT_UPDATER_QUERY_ENCODED_MAX_LENGTH } from '../RecipeCockpitTreeUpdaterQuery';

const treeObject = (objectApiName: string, ...lookups: [string, string][]): IBranchHeatTreeObject => ({
    objectApiName: objectApiName,
    parentLookups: lookups.map(([fieldApiName, parentObjectApiName]) => ({ fieldApiName: fieldApiName, parentObjectApiName: parentObjectApiName }))
});

const SALES_TREE: IBranchHeatTreeObject[] = [
    treeObject('Account'),
    treeObject('Opportunity', ['AccountId', 'Account']),
    treeObject('OpportunityLineItem', ['OpportunityId', 'Opportunity']),
    treeObject('Lead')
];

const recordId = (prefix: string, index: number) => `${prefix}${String(index).padStart(15 - prefix.length, '0')}`;
const recordIds = (prefix: string, count: number) => Array.from({ length: count }, (_unused, index) => recordId(prefix, index));

const readRecords = (entries: [string, string[], boolean?][]): Map<string, IBranchHeatReadRecords> =>
    new Map(entries.map(([objectApiName, ids, isPartialSet]) => [objectApiName, { recordIds: ids, isPartialSet: isPartialSet === true }]));

const fieldObject = (objectApiName: string, ...fields: [string, string][]): IBranchFieldHeatObject => ({
    objectApiName: objectApiName,
    fields: fields.map(([fieldApiName, fieldType]) => ({ fieldApiName: fieldApiName, fieldType: fieldType }))
});

/*
    An org that answers each aggregate query from a table of filled counts per field, over a
    record count per query. refusedFieldApiNames makes any query naming one of them throw.
*/
const buildOrg = (recordCountPerQuery: number, filledCountByField: Record<string, number>, refusedFieldApiNames: string[] = []) => {
    const sentQueries: string[] = [];
    const orgSource = {
        query: async (soql: string) => {
            sentQueries.push(soql);
            const countedFields = [...soql.matchAll(/COUNT\((\w+)\) (f\d+)/g)];
            const refused = countedFields.find(([, fieldApiName]) => refusedFieldApiNames.includes(fieldApiName));
            if ( refused ) {
                throw Object.assign(new Error(`No such column '${refused[1]}' on entity`), { errorCode: 'INVALID_FIELD' });
            }
            const row: Record<string, unknown> = { attributes: { type: 'AggregateResult' }, recordCount: recordCountPerQuery };
            countedFields.forEach(([, fieldApiName, alias]) => { row[alias] = filledCountByField[fieldApiName] ?? 0; });
            return { totalSize: 1, done: true, records: [row] };
        }
    };
    return { orgSource, sentQueries };
};

describe('RecipeCockpitBranchFieldHeatQuery (#769)', () => {

    test('imports no vscode and no org service', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitBranchFieldHeatQuery.ts'), 'utf8');
        expect(source).not.toMatch(/from 'vscode'|SalesforceOrgService|SalesforceCli|child_process/);
    });

    test('counts the root through its sampled Ids, and a child through its lookup to the Ids read above it', async () => {

        const { orgSource, sentQueries } = buildOrg(2, { Name: 2, Industry: 1, StageName: 2, Amount: 0 });

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account',
            readRecords([['Account', recordIds('001', 2)], ['Opportunity', recordIds('006', 2)]]),
            [fieldObject('Account', ['Name', 'Text'], ['Industry', 'Picklist']), fieldObject('Opportunity', ['StageName', 'Picklist'], ['Amount', 'Currency'])]);

        expect(fieldCounts).toEqual({
            isCancelled: false,
            objectCounts: [
                { objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false, fieldCounts: [
                    { fieldApiName: 'Name', status: 'counted', filledCount: 2 },
                    { fieldApiName: 'Industry', status: 'counted', filledCount: 1 }
                ] },
                { objectApiName: 'Opportunity', status: 'counted', recordCount: 2, isUnderPartialSet: false, fieldCounts: [
                    { fieldApiName: 'StageName', status: 'counted', filledCount: 2 },
                    { fieldApiName: 'Amount', status: 'counted', filledCount: 0 }
                ] }
            ]
        });
        const accountIds = `'${recordId('001', 0)}', '${recordId('001', 1)}'`;
        expect(sentQueries).toEqual([
            `SELECT COUNT(Id) recordCount FROM Account WHERE Id IN (${accountIds})`,
            `SELECT COUNT(Id) recordCount, COUNT(Name) f0, COUNT(Industry) f1 FROM Account WHERE Id IN (${accountIds})`,
            `SELECT COUNT(Id) recordCount FROM Opportunity WHERE AccountId IN (${accountIds})`,
            `SELECT COUNT(Id) recordCount, COUNT(StageName) f0, COUNT(Amount) f1 FROM Opportunity WHERE AccountId IN (${accountIds})`
        ]);
        sentQueries.forEach(sentQuery => expect(sentQuery).toMatch(/^SELECT COUNT\(Id\) recordCount\b/));

    });

    test('a leaf is counted under the Ids of the object above it, and sums every part of those Ids', async () => {

        const { orgSource, sentQueries } = buildOrg(3, { Quantity: 3 });

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account',
            readRecords([['Account', recordIds('001', 1)], ['Opportunity', recordIds('006', 400), true]]),
            [fieldObject('OpportunityLineItem', ['Quantity', 'Number'])]);

        // 400 Ids ARE THREE PARTS OF 150, 150 AND 100: A COUNT EACH, THEN A FIELD COUNT EACH
        expect(sentQueries).toHaveLength(6);
        expect(sentQueries[0]).toStartWith('SELECT COUNT(Id) recordCount FROM OpportunityLineItem WHERE OpportunityId IN (');
        expect(fieldCounts.objectCounts).toEqual([
            { objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 9, isUnderPartialSet: true, fieldCounts: [{ fieldApiName: 'Quantity', status: 'counted', filledCount: 9 }] }
        ]);

    });

    test('long text, rich text, encrypted and compound fields are "not counted" with the reason, and no query names them', async () => {

        const { orgSource, sentQueries } = buildOrg(4, { Name: 4 });

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 4)]]),
            [fieldObject('Account', ['Name', 'Text'], ['Notes__c', 'LongTextArea'], ['Body__c', 'Html'], ['Secret__c', 'EncryptedText'], ['BillingAddress', 'Address'], ['Spot__c', 'Location'])]);

        const counted = fieldCounts.objectCounts[0];
        expect(counted.status === 'counted' && counted.fieldCounts.map(fieldCount => fieldCount.status)).toEqual(['counted', 'notCounted', 'notCounted', 'notCounted', 'notCounted', 'notCounted']);
        expect(counted.status === 'counted' && counted.fieldCounts[1]).toEqual({ fieldApiName: 'Notes__c', status: 'notCounted', reason: 'SOQL cannot count a Long Text Area field.' });
        sentQueries.forEach(sentQuery => expect(sentQuery).not.toMatch(/Notes__c|Body__c|Secret__c|BillingAddress|Spot__c/));

    });

    test('a field the org refuses is "not readable" with the org\'s reason, and the rest of its query still fill', async () => {

        const { orgSource, sentQueries } = buildOrg(5, { Name: 5, Industry: 2 }, ['Hidden__c']);

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 5)]]),
            [fieldObject('Account', ['Name', 'Text'], ['Hidden__c', 'Text'], ['Industry', 'Picklist'])]);

        expect(fieldCounts.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'counted', recordCount: 5, isUnderPartialSet: false, fieldCounts: [
            { fieldApiName: 'Name', status: 'counted', filledCount: 5 },
            { fieldApiName: 'Hidden__c', status: 'notReadable', reason: "No such column 'Hidden__c' on entity" },
            { fieldApiName: 'Industry', status: 'counted', filledCount: 2 }
        ] });
        // THE WHOLE PART, ITS HALVES UNTIL Hidden__c IS ALONE, THEN THE READABLE FIELDS TOGETHER
        expect(sentQueries.filter(sentQuery => sentQuery.includes(' f0'))).toEqual([
            expect.stringContaining('COUNT(Name) f0, COUNT(Hidden__c) f1, COUNT(Industry) f2'),
            expect.stringContaining('COUNT(Name) f0, COUNT(Hidden__c) f1 FROM'),
            expect.stringContaining('COUNT(Name) f0 FROM'),
            expect.stringContaining('COUNT(Hidden__c) f0 FROM'),
            expect.stringContaining('COUNT(Industry) f0 FROM'),
            expect.stringContaining('COUNT(Name) f0, COUNT(Industry) f1 FROM')
        ]);

    });

    test('one hidden field among hundreds is found by halves on the first part of the Ids, not asked about field by field over every part', async () => {

        const fieldApiNames = Array.from({ length: 340 }, (_unused, index) => `F${index}__c`);
        const { orgSource, sentQueries } = buildOrg(1, {}, ['F200__c']);

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 2000)]]),
            [fieldObject('Account', ...fieldApiNames.map((fieldApiName): [string, string] => [fieldApiName, 'Text']))]);

        const counted = fieldCounts.objectCounts[0];
        expect(counted.status === 'counted' && counted.fieldCounts.filter(fieldCount => fieldCount.status === 'notReadable').map(fieldCount => fieldCount.fieldApiName)).toEqual(['F200__c']);
        expect(counted.status === 'counted' && counted.fieldCounts.filter(fieldCount => fieldCount.status === 'counted')).toHaveLength(339);
        // 14 PARTS OF THE Ids: THEIR RECORD COUNTS, THE REFUSED PART ONCE, TWO PROBES PER HALVING, AND THE READABLE FIELDS OVER EVERY PART
        const fieldChunkCount = RecipeCockpitBranchFieldHeatQuery.planFieldChunks('Account', fieldApiNames, { narrowingFieldApiName: 'Id', recordIds: recordIds('001', 2000), isUnderPartialSet: false }).length;
        expect(sentQueries.length).toBeLessThanOrEqual(14 + fieldChunkCount * 14 + 2 * Math.ceil(Math.log2(340)) + 14);

    });

    test('an error that is not a field\'s (a session, a limit, the network) fails the object, and no field is asked about alone', async () => {

        const sentQueries: string[] = [];
        const expiredSessionOrg = {
            query: async (soql: string) => {
                sentQueries.push(soql);
                if ( soql.includes(' f0') ) {
                    throw Object.assign(new Error('Session expired or invalid'), { errorCode: 'INVALID_SESSION_ID' });
                }
                return { records: [{ recordCount: 3 }] };
            }
        };

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(expiredSessionOrg, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 3)]]),
            [fieldObject('Account', ['Name', 'Text'], ['Industry', 'Picklist'])]);

        expect(fieldCounts.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'failed', failureReason: 'Session expired or invalid' });
        expect(sentQueries.filter(sentQuery => sentQuery.includes(' f0'))).toHaveLength(1);

    });

    test('a lookup whose name is not an api name is failed with the reason and sends no query', async () => {

        const { orgSource, sentQueries } = buildOrg(1, {});
        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, [treeObject('Account'), treeObject('Opportunity', ['Account Id', 'Account'])], 'Account',
            readRecords([['Account', recordIds('001', 1)]]), [fieldObject('Opportunity', ['StageName', 'Picklist'])]);

        expect(fieldCounts.objectCounts[0]).toEqual({ objectApiName: 'Opportunity', status: 'failed', failureReason: 'Opportunity.Account Id is not an api name.' });
        expect(sentQueries).toEqual([]);

    });

    test('a session lost while the refused fields are searched for fails the object', async () => {

        let fieldQueryCount = 0;
        const sessionLostOrg = {
            query: async (soql: string) => {
                if ( !soql.includes(' f0') ) {
                    return { records: [{ recordCount: 2 }] };
                }
                fieldQueryCount += 1;
                throw fieldQueryCount === 1
                    ? Object.assign(new Error("No such column 'Hidden__c'"), { errorCode: 'INVALID_FIELD' })
                    : Object.assign(new Error('Session expired or invalid'), { errorCode: 'INVALID_SESSION_ID' });
            }
        };

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(sessionLostOrg, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 2)]]),
            [fieldObject('Account', ['Name', 'Text'], ['Hidden__c', 'Text'])]);

        expect(fieldCounts.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'failed', failureReason: 'Session expired or invalid' });

    });

    test('a cancel while fields are counted or searched for stops asking, and counts no field it did not finish', async () => {

        const cancelAfterFieldQueries = async (cancelAtFieldQuery: number, refusedFieldApiNames: string[]) => {
            const { orgSource, sentQueries } = buildOrg(1, { Name: 1, Industry: 1 }, refusedFieldApiNames);
            const isCancelled = () => sentQueries.filter(sentQuery => sentQuery.includes(' f0')).length >= cancelAtFieldQuery;
            const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 300)]]),
                [fieldObject('Account', ['Name', 'Text'], ['Hidden__c', 'Text'], ['Industry', 'Picklist'])], isCancelled);
            return { fieldCounts, fieldQueryCount: sentQueries.filter(sentQuery => sentQuery.includes(' f0')).length };
        };

        // CANCELLED AFTER THE FIRST OF TWO PARTS OF THE Ids: NO FIELD IS COUNTED
        const midSum = await cancelAfterFieldQueries(1, []);
        expect(midSum.fieldCounts.isCancelled).toBeTrue();
        expect(midSum.fieldQueryCount).toBe(1);
        expect(midSum.fieldCounts.objectCounts[0].status === 'counted' && midSum.fieldCounts.objectCounts[0].fieldCounts).toEqual([]);

        // CANCELLED WHILE THE REFUSED FIELD IS SEARCHED FOR: NO MORE PROBES
        const midSearch = await cancelAfterFieldQueries(2, ['Hidden__c']);
        expect(midSearch.fieldCounts.isCancelled).toBeTrue();
        expect(midSearch.fieldQueryCount).toBe(2);

    });

    test('fields read alone that the org then refuses together fail the object', async () => {

        const flakyOrg = {
            query: async (soql: string) => {
                const countedFields = [...soql.matchAll(/COUNT\((\w+)\) (f\d+)/g)];
                if ( countedFields.length > 1 ) {
                    throw Object.assign(new Error('MALFORMED_QUERY: too complicated'), { errorCode: 'MALFORMED_QUERY' });
                }
                const row: Record<string, unknown> = { recordCount: 2 };
                countedFields.forEach(([, , alias]) => { row[alias] = 1; });
                return { records: [row] };
            }
        };

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(flakyOrg, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 2)]]),
            [fieldObject('Account', ['Name', 'Text'], ['Industry', 'Picklist'], ['Type', 'Picklist'])]);

        expect(fieldCounts.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'failed', failureReason: 'MALFORMED_QUERY: too complicated' });

    });

    test('fields are split so each query, encoded, fits one GET', () => {

        const fieldApiNames = Array.from({ length: 400 }, (_unused, index) => `A_Long_Custom_Field_Name_${index}__c`);
        const narrowing = { narrowingFieldApiName: 'AccountId', recordIds: recordIds('001', 150), isUnderPartialSet: false };

        const fieldChunks = RecipeCockpitBranchFieldHeatQuery.planFieldChunks('Opportunity', fieldApiNames, narrowing);

        expect(fieldChunks.length).toBeGreaterThan(1);
        expect(fieldChunks.flat()).toEqual(fieldApiNames);
        fieldChunks.forEach(fieldChunk => expect(encodeURIComponent(RecipeCockpitBranchFieldHeatQuery.buildCountQuery('Opportunity', fieldChunk, 'AccountId', narrowing.recordIds)).length)
            .toBeLessThanOrEqual(RECIPE_COCKPIT_UPDATER_QUERY_ENCODED_MAX_LENGTH));
        // EACH PART IS FULL: ONE MORE FIELD WOULD NOT FIT
        fieldChunks.slice(0, -1).forEach((fieldChunk, chunkIndex) => expect(encodeURIComponent(RecipeCockpitBranchFieldHeatQuery.buildCountQuery('Opportunity',
            [...fieldChunk, fieldChunks[chunkIndex + 1][0]], 'AccountId', narrowing.recordIds)).length).toBeGreaterThan(RECIPE_COCKPIT_UPDATER_QUERY_ENCODED_MAX_LENGTH));

    });

    test('an object with no records asks about no field, and keeps every field uncounted', async () => {

        const { orgSource, sentQueries } = buildOrg(0, {});

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 1)]]),
            [fieldObject('Opportunity', ['StageName', 'Picklist'])]);

        expect(fieldCounts.objectCounts).toEqual([{ objectApiName: 'Opportunity', status: 'counted', recordCount: 0, isUnderPartialSet: false, fieldCounts: [] }]);
        expect(sentQueries).toHaveLength(1);

    });

    test('an object above with no Ids read sends no query', async () => {

        const { orgSource, sentQueries } = buildOrg(1, {});

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', []]]),
            [fieldObject('Opportunity', ['StageName', 'Picklist'])]);

        expect(fieldCounts.objectCounts).toEqual([{ objectApiName: 'Opportunity', status: 'counted', recordCount: 0, isUnderPartialSet: false, fieldCounts: [] }]);
        expect(sentQueries).toEqual([]);

    });

    test('an object not under the root, or under an object not read, is failed with the reason and sends no query', async () => {

        const { orgSource, sentQueries } = buildOrg(1, {});

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 1)]]),
            [fieldObject('Lead', ['Company', 'Text']), fieldObject('OpportunityLineItem', ['Quantity', 'Number'])]);

        expect(fieldCounts.objectCounts).toEqual([
            { objectApiName: 'Lead', status: 'failed', failureReason: 'Lead is not under Account, so the record count read none of its records.' },
            { objectApiName: 'OpportunityLineItem', status: 'failed', failureReason: 'Opportunity, above it, was not counted, so its records are not known.' }
        ]);
        expect(sentQueries).toEqual([]);

    });

    test('an Id that is not a record Id, or an answer without a count, fails the object and quotes nothing raw', async () => {

        const { orgSource, sentQueries } = buildOrg(1, {});
        const badIdCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', ["001') OR Name != ('"]]]),
            [fieldObject('Account', ['Name', 'Text'])]);
        expect(badIdCounts.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'failed', failureReason: expect.stringContaining('is not a record Id') });
        expect(sentQueries).toEqual([]);

        const noCountOrg = { query: async () => ({ records: [{ recordCount: '7' }] }) };
        const noCountCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(noCountOrg, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 1)]]),
            [fieldObject('Account', ['Name', 'Text'])]);
        expect(noCountCounts.objectCounts[0]).toEqual({ objectApiName: 'Account', status: 'failed', failureReason: 'The org answered without a count.' });

    });

    test('a field past the cap, or whose name is not an api name, is "not counted"', async () => {

        const { orgSource, sentQueries } = buildOrg(1, {});
        const manyFields = Array.from({ length: RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELD_CAP + 1 }, (_unused, index): [string, string] => [`F${index}__c`, 'Text']);

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(orgSource, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 1)]]),
            [fieldObject('Account', ['Name; DROP', 'Text'], ...manyFields)]);

        const counted = fieldCounts.objectCounts[0];
        expect(counted.status === 'counted' && counted.fieldCounts[0]).toEqual({ fieldApiName: 'Name; DROP', status: 'notCounted', reason: 'It is not a field api name.' });
        expect(counted.status === 'counted' && counted.fieldCounts.slice(-1)[0]).toEqual({ fieldApiName: `F${RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELD_CAP}__c`, status: 'notCounted', reason: expect.stringContaining('first 800 fields') });
        sentQueries.forEach(sentQuery => expect(sentQuery).not.toContain('DROP'));

    });

    test('a cancel between queries says so', async () => {

        const { orgSource } = buildOrg(1, { Name: 1 });
        let isCancelled = false;
        const cancellingOrg = { query: async (soql: string) => { isCancelled = true; return await orgSource.query(soql); } };

        const fieldCounts = await RecipeCockpitBranchFieldHeatQuery.countFieldValues(cancellingOrg, SALES_TREE, 'Account', readRecords([['Account', recordIds('001', 1)]]),
            [fieldObject('Account', ['Name', 'Text']), fieldObject('Opportunity', ['StageName', 'Picklist'])], () => isCancelled);

        expect(fieldCounts.isCancelled).toBeTrue();
        expect(fieldCounts.objectCounts.map(objectCount => objectCount.objectApiName)).toEqual(['Account']);

    });

});
