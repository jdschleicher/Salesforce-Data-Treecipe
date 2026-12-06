import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import { IBranchHeatCounts, IBranchHeatTreeObject } from '../RecipeCockpitBranchHeatQuery';
import {
    IBranchLinkedCounts,
    RECIPE_COCKPIT_BRANCH_LINKED_COUNT_PATH_LIMIT,
    RECIPE_COCKPIT_BRANCH_LINKED_COUNT_RELATIONSHIP_LIMIT,
    RecipeCockpitBranchLinkedCountQuery
} from '../RecipeCockpitBranchLinkedCountQuery';

/*
    The Branches tab's whole counts (#789): the one SELECT COUNT() each object is asked, which
    objects are left to the walk and why, what an org's answer is read as, and how the whole
    counts take the place of the walk's. The run that sends them is RecipeCockpitBranchHeatRun.test.ts.
*/

const treeObject = (objectApiName: string, ...lookups: [string, string][]): IBranchHeatTreeObject => ({
    objectApiName: objectApiName,
    parentLookups: lookups.map(([fieldApiName, parentObjectApiName]) => ({ fieldApiName: fieldApiName, parentObjectApiName: parentObjectApiName }))
});

// Account shared by three hierarchies: sales (two levels), claims (two levels, custom lookups) and service; Lead stands apart
const SHARED_ACCOUNT_TREE: IBranchHeatTreeObject[] = [
    treeObject('Account', ['ParentId', 'Account']),
    treeObject('Opportunity', ['AccountId', 'Account']),
    treeObject('OpportunityLineItem', ['OpportunityId', 'Opportunity']),
    treeObject('Claim__c', ['Account__c', 'Account']),
    treeObject('ClaimLine__c', ['Claim__c', 'Claim__c']),
    treeObject('Case', ['AccountId', 'Account']),
    treeObject('Lead')
];

// Level1__c UNDER Account, EACH NEXT LEVEL UNDER THE ONE BEFORE
const buildChainTree = (levelCount: number): IBranchHeatTreeObject[] => [
    treeObject('Account'),
    ...Array.from({ length: levelCount }, (_unused, levelIndex) =>
        treeObject(`Level${levelIndex + 1}__c`, levelIndex === 0 ? ['Account__c', 'Account'] : [`Level${levelIndex}__c`, `Level${levelIndex}__c`]))
];

// AN ORG THAT ANSWERS A COUNT BY THE OBJECT IT READS FROM, AND KEEPS EVERY QUERY IT WAS SENT
const buildOrg = (answersByObjectApiName: Record<string, () => unknown>) => {
    const sentQueries: string[] = [];
    return {
        sentQueries,
        orgSource: {
            query: async (soql: string) => {
                sentQueries.push(soql);
                return answersByObjectApiName[/\bFROM (\w+)/.exec(soql)?.[1] ?? '']();
            }
        }
    };
};

const countAnswer = (recordCount: number) => () => ({ totalSize: recordCount, done: true, records: [] });

describe('RecipeCockpitBranchLinkedCountQuery (#789)', () => {

    test('imports no vscode and no org service', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitBranchLinkedCountQuery.ts'), 'utf8');
        expect(source).not.toMatch(/from 'vscode'|SalesforceOrgService|SalesforceCli|child_process/);
    });

    describe('planLinkedCounts', () => {

        test('the root is counted whole, and each object below by the lookups that reach the root, standard and custom', () => {
            expect(RecipeCockpitBranchLinkedCountQuery.planLinkedCounts(SHARED_ACCOUNT_TREE, 'Account')).toEqual([
                { objectApiName: 'Account', countQuery: 'SELECT COUNT() FROM Account' },
                { objectApiName: 'Opportunity', countQuery: 'SELECT COUNT() FROM Opportunity WHERE AccountId != null' },
                { objectApiName: 'OpportunityLineItem', countQuery: 'SELECT COUNT() FROM OpportunityLineItem WHERE Opportunity.AccountId != null' },
                { objectApiName: 'Claim__c', countQuery: 'SELECT COUNT() FROM Claim__c WHERE Account__c != null' },
                { objectApiName: 'ClaimLine__c', countQuery: 'SELECT COUNT() FROM ClaimLine__c WHERE Claim__r.Account__c != null' },
                { objectApiName: 'Case', countQuery: 'SELECT COUNT() FROM Case WHERE AccountId != null' }
            ]);
        });

        test('an object with two lookup paths to the root is counted when either is filled, in one query (#793)', () => {
            expect(RecipeCockpitBranchLinkedCountQuery.planLinkedCounts([
                treeObject('Account'),
                treeObject('Contact', ['AccountId', 'Account']),
                treeObject('Case', ['AccountId', 'Account'], ['ContactId', 'Contact'])
            ], 'Account')).toEqual([
                { objectApiName: 'Account', countQuery: 'SELECT COUNT() FROM Account' },
                { objectApiName: 'Contact', countQuery: 'SELECT COUNT() FROM Contact WHERE AccountId != null' },
                { objectApiName: 'Case', countQuery: 'SELECT COUNT() FROM Case WHERE AccountId != null OR Contact.AccountId != null' }
            ]);
        });

        const planOf = (objectApiName: string, tree: IBranchHeatTreeObject[]) =>
            RecipeCockpitBranchLinkedCountQuery.planLinkedCounts(tree, 'Account')?.find(planStep => planStep.objectApiName === objectApiName);

        test('paths are listed shortest first, then by name, whatever order the tree lists the lookups in, and each once (#793)', () => {

            const visitPlan = planOf('Visit__c', [
                treeObject('Account'),
                treeObject('Contact', ['AccountId', 'Account']),
                treeObject('Asset', ['AccountId', 'Account']),
                treeObject('Visit__c', ['Contact__c', 'Contact'], ['Site__c', 'Account'], ['Asset__c', 'Asset'], ['Billing__c', 'Account'], ['Asset__c', 'Asset'])
            ]);

            expect(visitPlan).toEqual({
                objectApiName: 'Visit__c',
                countQuery: 'SELECT COUNT() FROM Visit__c WHERE Billing__c != null OR Site__c != null OR Asset__r.AccountId != null OR Contact__r.AccountId != null'
            });

        });

        test.each([
            ['a lookup that can name several objects', ['WhatId', 'Account']],
            ['a name that is no api name', ['AccountId != null OR Name', 'Account']],
            ['a parent whose lookup gives no relationship name', ['RootAccount', 'Asset']]
        ] as [string, [string, string]][])('a path through %s is left out, and the object is still counted through its other path (#793)', (_caseName, unfollowableLookup) => {

            const taskPlan = planOf('Task', [
                treeObject('Account'),
                treeObject('Asset', ['RootAccount', 'Account']),
                treeObject('Task', unfollowableLookup, ['AccountId', 'Account'])
            ]);

            expect(taskPlan).toEqual({ objectApiName: 'Task', countQuery: 'SELECT COUNT() FROM Task WHERE AccountId != null' });

        });

        test('a path with more relationships than SOQL follows is left out, and the object is counted through its shorter path (#793)', () => {

            const deepLevel = RECIPE_COCKPIT_BRANCH_LINKED_COUNT_RELATIONSHIP_LIMIT + 2;
            const chainTree = buildChainTree(deepLevel);
            chainTree[deepLevel] = treeObject(`Level${deepLevel}__c`, [`Level${deepLevel - 1}__c`, `Level${deepLevel - 1}__c`], ['Account__c', 'Account']);

            expect(planOf(`Level${deepLevel}__c`, chainTree)).toEqual({ objectApiName: 'Level7__c', countQuery: 'SELECT COUNT() FROM Level7__c WHERE Account__c != null' });

        });

        test('an object none of whose paths can be followed is left to the walk, with the rule its shortest path breaks (#793)', () => {

            const followupPlan = planOf('Followup__c', [
                treeObject('Account'),
                treeObject('Task', ['WhatId', 'Account']),
                treeObject('Asset', ['RootAccount', 'Account']),
                treeObject('Visit__c', ['RootAccount', 'Asset']),
                treeObject('Followup__c', ['Visit__c', 'Visit__c'], ['Activity__c', 'Task'])
            ]);

            expect(followupPlan).toEqual({ objectApiName: 'Followup__c', leftToWalkRuleName: 'polymorphicLookup' });

        });

        test('a lookup from an object to itself adds no path, and a cycle between objects ends the path (#793)', () => {

            const cycleTree = [
                treeObject('Account', ['ParentId', 'Account']),
                treeObject('Contact', ['AccountId', 'Account'], ['ReportsToId', 'Contact'], ['Sponsor__c', 'Case']),
                treeObject('Case', ['ContactId', 'Contact'], ['ParentId', 'Case'])
            ];

            expect(RecipeCockpitBranchLinkedCountQuery.planLinkedCounts(cycleTree, 'Account')).toEqual([
                { objectApiName: 'Account', countQuery: 'SELECT COUNT() FROM Account' },
                { objectApiName: 'Contact', countQuery: 'SELECT COUNT() FROM Contact WHERE AccountId != null' },
                { objectApiName: 'Case', countQuery: 'SELECT COUNT() FROM Case WHERE Contact.AccountId != null' }
            ]);

        });

        test('past the cap on paths in one filter, the shortest are kept (#793)', () => {

            const directLookups = Array.from({ length: RECIPE_COCKPIT_BRANCH_LINKED_COUNT_PATH_LIMIT - 1 }, (_unused, lookupIndex): [string, string] => [`Site${lookupIndex}__c`, 'Account']);
            const visitPlan = planOf('Visit__c', [
                treeObject('Account'),
                treeObject('Contact', ['AccountId', 'Account']),
                treeObject('Asset', ['AccountId', 'Account']),
                treeObject('Visit__c', ['Contact__c', 'Contact'], ['Asset__c', 'Asset'], ...directLookups)
            ]);

            expect(visitPlan).toEqual({
                objectApiName: 'Visit__c',
                countQuery: `SELECT COUNT() FROM Visit__c WHERE ${[...directLookups.map(([fieldApiName]) => `${fieldApiName} != null`), 'Asset__r.AccountId != null'].join(' OR ')}`
            });

        });

        test('a tree dense with lookups is planned without listing every path it holds (#793)', () => {

            // 40 OBJECTS, EACH WITH A LOOKUP TO EVERY OBJECT BEFORE IT: MORE PATHS OF SIX LOOKUPS THAN COULD BE LISTED
            const denseTree = [treeObject('Account'), ...Array.from({ length: 40 }, (_unused, objectIndex) => treeObject(`Dense${objectIndex}__c`,
                ['Account__c', 'Account'], ...Array.from({ length: objectIndex }, (_alsoUnused, parentIndex): [string, string] => [`Dense${parentIndex}__c`, `Dense${parentIndex}__c`])))];

            const lastPlan = planOf('Dense39__c', denseTree);

            expect(lastPlan && 'countQuery' in lastPlan && lastPlan.countQuery.split(' OR ')).toHaveLength(RECIPE_COCKPIT_BRANCH_LINKED_COUNT_PATH_LIMIT);
            expect(lastPlan).toMatchObject({ countQuery: expect.stringMatching(/^SELECT COUNT\(\) FROM Dense39__c WHERE Account__c != null OR Dense0__r\.Account__c != null OR Dense10__r\.Account__c != null/) });

        });

        test('with more unfinished paths than are followed, the shortest path is still kept, whatever order the tree lists the lookups in (#793)', () => {

            // Visit__c LOOKS UP TO 40 PARENTS: 39 REACH Account IN FOUR MORE LOOKUPS THROUGH 30 OBJECTS EACH, ONE IN TWO MORE
            const range = (count: number) => Array.from({ length: count }, (_unused, index) => index);
            const buildTree = (visitLookups: [string, string][]) => [
                treeObject('Account'),
                treeObject('Region__c', ['Account__c', 'Account']),
                treeObject('Site__c', ['Region__c', 'Region__c']),
                ...range(30).map(siteIndex => treeObject(`Room${siteIndex}__c`, ['Site__c', 'Site__c'])),
                ...range(39).map(parentIndex => treeObject(`Far${parentIndex}__c`, ...range(30).map((roomIndex): [string, string] => [`Room${roomIndex}__c`, `Room${roomIndex}__c`]))),
                treeObject('Near__c', ['Region__c', 'Region__c']),
                treeObject('Visit__c', ...visitLookups)
            ];
            const visitLookups: [string, string][] = [...range(39).map((parentIndex): [string, string] => [`Far${parentIndex}__c`, `Far${parentIndex}__c`]), ['Near__c', 'Near__c']];

            const visitPlan = planOf('Visit__c', buildTree(visitLookups));

            expect(visitPlan).toMatchObject({ countQuery: expect.stringMatching(/^SELECT COUNT\(\) FROM Visit__c WHERE Near__r\.Region__r\.Account__c != null OR Far0__r\.Room0__r\.Site__r\.Region__r\.Account__c != null OR /) });
            expect(planOf('Visit__c', buildTree([...visitLookups].reverse()))).toEqual(visitPlan);

        });

        test('an object no lookup ties to the root is not planned, and neither is a root the tree does not list', () => {
            const plannedObjectApiNames = RecipeCockpitBranchLinkedCountQuery.planLinkedCounts(SHARED_ACCOUNT_TREE, 'Account')?.map(planStep => planStep.objectApiName);
            expect(plannedObjectApiNames).not.toContain('Lead');
            expect(RecipeCockpitBranchLinkedCountQuery.planLinkedCounts(SHARED_ACCOUNT_TREE, 'Contact')).toBeUndefined();
        });

        test('a path follows as many relationships as SOQL allows, and an object one level deeper is left to the walk', () => {

            const deepestCountedLevel = RECIPE_COCKPIT_BRANCH_LINKED_COUNT_RELATIONSHIP_LIMIT + 1;
            const linkedCountPlan = RecipeCockpitBranchLinkedCountQuery.planLinkedCounts(buildChainTree(deepestCountedLevel + 1), 'Account') ?? [];

            expect(linkedCountPlan[deepestCountedLevel]).toEqual({
                objectApiName: 'Level6__c',
                countQuery: 'SELECT COUNT() FROM Level6__c WHERE Level5__r.Level4__r.Level3__r.Level2__r.Level1__r.Account__c != null'
            });
            expect(linkedCountPlan[deepestCountedLevel + 1]).toEqual({ objectApiName: 'Level7__c', leftToWalkRuleName: 'tooManyRelationships' });

        });

        test.each([
            ['WhatId', 'Task'],
            ['WhoId', 'Event']
        ])('a lookup that can name several objects (%s) is left to the walk, and so is every object under it', (polymorphicFieldApiName, activityObjectApiName) => {

            const linkedCountPlan = RecipeCockpitBranchLinkedCountQuery.planLinkedCounts([
                treeObject('Account'),
                treeObject(activityObjectApiName, [polymorphicFieldApiName, 'Account']),
                treeObject('Followup__c', ['Activity__c', activityObjectApiName])
            ], 'Account');

            expect(linkedCountPlan?.slice(1)).toEqual([
                { objectApiName: activityObjectApiName, leftToWalkRuleName: 'polymorphicLookup' },
                { objectApiName: 'Followup__c', leftToWalkRuleName: 'polymorphicLookup' }
            ]);

        });

        test('a standard lookup whose name gives no relationship is counted itself, and the objects under it are left to the walk', () => {

            const linkedCountPlan = RecipeCockpitBranchLinkedCountQuery.planLinkedCounts([
                treeObject('Account'),
                treeObject('Asset', ['RootAccount', 'Account']),
                treeObject('Visit__c', ['Asset__c', 'Asset']),
                treeObject('VisitNote__c', ['RootAccount', 'Asset'])
            ], 'Account');

            expect(linkedCountPlan?.slice(1)).toEqual([
                { objectApiName: 'Asset', countQuery: 'SELECT COUNT() FROM Asset WHERE RootAccount != null' },
                { objectApiName: 'Visit__c', countQuery: 'SELECT COUNT() FROM Visit__c WHERE Asset__r.RootAccount != null' },
                { objectApiName: 'VisitNote__c', leftToWalkRuleName: 'noRelationshipName' }
            ]);

        });

        test('a name that is not an api name never reaches a query', () => {

            const linkedCountPlan = RecipeCockpitBranchLinkedCountQuery.planLinkedCounts([
                treeObject('Account'),
                treeObject('Claim__c', ['Account__c != null OR Name', 'Account'])
            ], 'Account');

            expect(linkedCountPlan?.[1]).toEqual({ objectApiName: 'Claim__c', leftToWalkRuleName: 'notAnApiName' });
            expect(RecipeCockpitBranchLinkedCountQuery.planLinkedCounts([treeObject('Account'), treeObject('Claim__c WHERE Name', ['Account__c', 'Account'])], 'Account')?.[1])
                .toEqual({ objectApiName: 'Claim__c WHERE Name', leftToWalkRuleName: 'notAnApiName' });

        });

    });

    describe('countLinkedRecords', () => {

        test('each planned count is sent once and read from totalSize; an object left to the walk is not asked', async () => {

            const { orgSource, sentQueries } = buildOrg({ Account: countAnswer(48000), Task: countAnswer(9), Case: countAnswer(0) });

            const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource,
                [treeObject('Account'), treeObject('Task', ['WhatId', 'Account']), treeObject('Case', ['AccountId', 'Account'])], 'Account');

            expect(sentQueries).toEqual(['SELECT COUNT() FROM Account', 'SELECT COUNT() FROM Case WHERE AccountId != null']);
            expect([...linkedCounts.countsByObjectApiName]).toEqual([
                ['Account', { status: 'counted', recordCount: 48000 }],
                ['Case', { status: 'counted', recordCount: 0 }]
            ]);
            expect(linkedCounts.isCancelled).toBeFalse();

        });

        test.each([
            ['no totalSize', { done: true, records: [] }],
            ['a totalSize that is not a whole number', { totalSize: 12.5, done: true, records: [] }],
            ['a negative totalSize', { totalSize: -1, done: true, records: [] }],
            ['no answer', undefined]
        ])('an answer with %s fails that object, never read as "no records"', async (_caseName, orgAnswer) => {

            const { orgSource } = buildOrg({ Account: countAnswer(5), Opportunity: () => orgAnswer });

            const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource, SHARED_ACCOUNT_TREE.slice(0, 2), 'Account');

            expect(linkedCounts.countsByObjectApiName.get('Opportunity')).toEqual({ status: 'failed', failureReason: 'The org\'s answer to the count could not be read.' });
            expect(linkedCounts.countsByObjectApiName.get('Account')).toEqual({ status: 'counted', recordCount: 5 });

        });

        test('a Case with an Account and no Contact is counted, and so is one whose Contact has an Account; one with neither is not (#793)', async () => {

            const cases: Record<string, unknown>[] = [
                { Id: '500AccountOnly', AccountId: '001A', Contact: null },
                { Id: '500ContactWithAccount', AccountId: null, Contact: { AccountId: '001A' } },
                { Id: '500Neither', AccountId: null, Contact: null }
            ];
            const readPath = (record: unknown, pathParts: string[]): unknown =>
                pathParts.reduce<unknown>((value, pathPart) => (value as Record<string, unknown> | null | undefined)?.[pathPart], record);
            const sentCaseQueries: string[] = [];
            const orgSource = {
                query: async (soql: string) => {
                    const [, objectApiName, filter] = /^SELECT COUNT\(\) FROM (\w+)(?: WHERE (.+))?$/.exec(soql) ?? [];
                    if ( objectApiName !== 'Case' ) {
                        return { totalSize: 1, done: true, records: [] };
                    }
                    sentCaseQueries.push(soql);
                    const lookupPaths = filter.split(' OR ').map(pathFilter => /^([\w.]+) != null$/.exec(pathFilter)[1]);
                    const linkedCases = cases.filter(caseRecord => lookupPaths.some(lookupPath => ( readPath(caseRecord, lookupPath.split('.')) ?? null ) !== null));
                    return { totalSize: linkedCases.length, done: true, records: [] };
                }
            };

            const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource, [
                treeObject('Account'),
                treeObject('Contact', ['AccountId', 'Account']),
                treeObject('Case', ['AccountId', 'Account'], ['ContactId', 'Contact'])
            ], 'Account');

            expect(sentCaseQueries).toEqual(['SELECT COUNT() FROM Case WHERE AccountId != null OR Contact.AccountId != null']);
            expect(linkedCounts.countsByObjectApiName.get('Case')).toEqual({ status: 'counted', recordCount: 2 });

        });

        test('a record whose lookups do not reach the root is not counted, at any level', async () => {

            // AN ORG OF RECORDS THAT ANSWERS A COUNT BY FOLLOWING THE QUERY'S PATH RECORD BY RECORD, AS SOQL DOES
            const recordsByObjectApiName: Record<string, Record<string, unknown>[]> = {
                Account: [{ Id: '001A' }, { Id: '001B' }],
                Opportunity: [{ Id: '006A', AccountId: '001A' }, { Id: '006B', AccountId: '001B' }, { Id: '006Unlinked', AccountId: null }],
                OpportunityLineItem: [
                    { Id: '00kA', Opportunity: { AccountId: '001A' } },
                    { Id: '00kUnderUnlinked', Opportunity: { AccountId: null } },
                    { Id: '00kNoOpportunity', Opportunity: null }
                ]
            };
            const readPath = (record: unknown, pathParts: string[]): unknown =>
                pathParts.reduce<unknown>((value, pathPart) => (value as Record<string, unknown> | null | undefined)?.[pathPart], record);
            const orgSource = {
                query: async (soql: string) => {
                    const [, objectApiName, , lookupPath] = /^SELECT COUNT\(\) FROM (\w+)( WHERE ([\w.]+) != null)?$/.exec(soql) ?? [];
                    const linkedRecords = recordsByObjectApiName[objectApiName]
                        .filter(record => lookupPath === undefined || (readPath(record, lookupPath.split('.')) ?? null) !== null);
                    return { totalSize: linkedRecords.length, done: true, records: [] };
                }
            };

            const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource, SHARED_ACCOUNT_TREE.slice(0, 3), 'Account', () => false);

            expect([...linkedCounts.countsByObjectApiName]).toEqual([
                ['Account', { status: 'counted', recordCount: 2 }],
                ['Opportunity', { status: 'counted', recordCount: 2 }],
                ['OpportunityLineItem', { status: 'counted', recordCount: 1 }]
            ]);

        });

        test('a count the org refuses is that object\'s failure with the org\'s reason, held to a length, and the rest are still asked', async () => {

            const { orgSource, sentQueries } = buildOrg({
                Account: countAnswer(5),
                Opportunity: () => { throw new Error(`QUERY_TIMEOUT ${'x'.repeat(400)}`); },
                OpportunityLineItem: countAnswer(31)
            });

            const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource, SHARED_ACCOUNT_TREE.slice(0, 3), 'Account');

            const opportunityCount = linkedCounts.countsByObjectApiName.get('Opportunity');
            expect(opportunityCount).toMatchObject({ status: 'failed', failureReason: expect.stringMatching(/^QUERY_TIMEOUT x+$/) });
            expect(opportunityCount?.status === 'failed' && opportunityCount.failureReason.length).toBe(300);
            expect(linkedCounts.countsByObjectApiName.get('OpportunityLineItem')).toEqual({ status: 'counted', recordCount: 31 });
            expect(sentQueries).toHaveLength(3);

        });

        test('cancelled between counts, it stops asking and says so', async () => {

            let isCancelled = false;
            const { orgSource, sentQueries } = buildOrg({ Account: () => { isCancelled = true; return countAnswer(5)(); }, Opportunity: countAnswer(9) });

            const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource, SHARED_ACCOUNT_TREE.slice(0, 2), 'Account', () => isCancelled);

            expect(sentQueries).toEqual(['SELECT COUNT() FROM Account']);
            expect(linkedCounts.isCancelled).toBeTrue();

        });

        test('a root the tree does not list asks nothing', async () => {
            const { orgSource, sentQueries } = buildOrg({});
            const linkedCounts = await RecipeCockpitBranchLinkedCountQuery.countLinkedRecords(orgSource, SHARED_ACCOUNT_TREE, 'Contact');
            expect(sentQueries).toEqual([]);
            expect(linkedCounts.countsByObjectApiName.size).toBe(0);
        });

    });

    describe('applyLinkedCounts', () => {

        const walkCounted = (objectApiName: string, recordCount: number, rootPositions: number[], isUnderPartialSet = false) =>
            ({ objectApiName: objectApiName, status: 'counted' as const, recordCount: recordCount, isUnderPartialSet: isUnderPartialSet, rootPositions: rootPositions, isRootSetPartial: isUnderPartialSet });

        const buildWalkCounts = (isRootSampled: boolean): IBranchHeatCounts => ({
            rootObjectApiName: 'Account',
            whereClause: '',
            isRootSampled: isRootSampled,
            sampledRootCount: 3,
            rootValueFields: [],
            objectCounts: [
                walkCounted('Account', 3, [0, 1, 2]),
                walkCounted('Opportunity', 4, [0, 2]),
                walkCounted('OpportunityLineItem', 10, [0], true),
                walkCounted('Task', 6, [1]),
                { objectApiName: 'Case', status: 'failed', failureReason: 'The grouping was refused.' },
                walkCounted('Claim__c', 2, [1]),
                { objectApiName: 'Lead', status: 'notUnderRoot' }
            ],
            isCancelled: false,
            readRecordsByObjectApiName: new Map([['Account', { recordIds: ['001000000000001', '001000000000002', '001000000000003'], isPartialSet: false }]])
        });

        const LINKED_COUNTS: IBranchLinkedCounts = {
            countsByObjectApiName: new Map([
                ['Account', { status: 'counted', recordCount: 48000 }],
                ['Opportunity', { status: 'counted', recordCount: 9100 }],
                ['OpportunityLineItem', { status: 'counted', recordCount: 31000 }],
                ['Case', { status: 'counted', recordCount: 77 }],
                ['Claim__c', { status: 'failed', failureReason: 'QUERY_TIMEOUT' }]
            ]),
            isCancelled: false
        };

        test('a whole count takes the walk\'s place and is no floor, while the walk still says which root records hold data', () => {

            const heatCounts = RecipeCockpitBranchLinkedCountQuery.applyLinkedCounts(buildWalkCounts(true), LINKED_COUNTS);

            expect(heatCounts.isEveryLinkedRecordCounted).toBeTrue();
            expect(heatCounts.objectCounts.slice(0, 3)).toEqual([
                { objectApiName: 'Account', status: 'counted', recordCount: 48000, isUnderPartialSet: false, rootPositions: [0, 1, 2], isRootSetPartial: false },
                { objectApiName: 'Opportunity', status: 'counted', recordCount: 9100, isUnderPartialSet: false, rootPositions: [0, 2], isRootSetPartial: false },
                // PAST THE WALK'S Id CAP ITS COUNT WAS A FLOOR; THE WHOLE COUNT IS NOT, BUT ITS ROOT RECORDS ARE STILL A PART
                { objectApiName: 'OpportunityLineItem', status: 'counted', recordCount: 31000, isUnderPartialSet: false, rootPositions: [0], isRootSetPartial: true }
            ]);

        });

        test('an object left to the walk keeps the walk\'s count, a floor only when the root was sampled', () => {
            expect(RecipeCockpitBranchLinkedCountQuery.applyLinkedCounts(buildWalkCounts(true), LINKED_COUNTS).objectCounts[3])
                .toEqual({ ...walkCounted('Task', 6, [1]), isUnderRootSample: true });
            expect(RecipeCockpitBranchLinkedCountQuery.applyLinkedCounts(buildWalkCounts(false), LINKED_COUNTS).objectCounts[3])
                .toEqual(walkCounted('Task', 6, [1]));
        });

        test('an object only the walk failed on has its whole count and names no root record; one whose whole count failed says the org\'s reason', () => {

            const objectCounts = RecipeCockpitBranchLinkedCountQuery.applyLinkedCounts(buildWalkCounts(true), LINKED_COUNTS).objectCounts;

            expect(objectCounts[4]).toEqual({ objectApiName: 'Case', status: 'counted', recordCount: 77, isUnderPartialSet: false, rootPositions: [], isRootSetPartial: true });
            expect(objectCounts[5]).toEqual({ objectApiName: 'Claim__c', status: 'failed', failureReason: 'QUERY_TIMEOUT' });
            expect(objectCounts[6]).toEqual({ objectApiName: 'Lead', status: 'notUnderRoot' });

        });

        test('the walk\'s read records are kept, so a field count (#769) still reads under the sampled root records', () => {
            const walkCounts = buildWalkCounts(true);
            expect(RecipeCockpitBranchLinkedCountQuery.applyLinkedCounts(walkCounts, LINKED_COUNTS).readRecordsByObjectApiName).toBe(walkCounts.readRecordsByObjectApiName);
        });

        test('whole counts that were cancelled make the counts cancelled, so none is kept', () => {
            expect(RecipeCockpitBranchLinkedCountQuery.applyLinkedCounts(buildWalkCounts(true), { ...LINKED_COUNTS, isCancelled: true }).isCancelled).toBeTrue();
        });

    });

});
