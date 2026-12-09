import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as path from 'path';

import {
    RECIPE_COCKPIT_PARENT_NAME_DEFAULT_LENGTH,
    RecipeCockpitAdapterParentNameTag
} from '../RecipeCockpitAdapterParentNameTag';

// "Tag with parent name" (#820): which objects are tagged, each loaded record's top parent Name, and the tagged Name cut to length
describe('RecipeCockpitAdapterParentNameTag', () => {

    const namePlan = (overrides: Record<string, unknown> = {}) => ({ fieldApiName: 'Name', typing: { fieldViewModel: { fieldTypeWithSize: 'Text(120)' } }, ...overrides });

    describe('planObject', () => {

        it('tags an object whose Name can be set, to the length its metadata gives', () => {
            expect(RecipeCockpitAdapterParentNameTag.planObject('Quote', [namePlan()])).toEqual({ isTagged: true, nameLength: 120 });
        });

        it.each([
            ['a Name read from the recipe file, whose type is not known', ''],
            ['a type with no size', 'Text'],
            ['a size of 0', 'Text(0)']
        ])('gives the default length for %s', (_case, fieldTypeWithSize) => {
            expect(RecipeCockpitAdapterParentNameTag.planObject('Quote', [namePlan({ typing: { fieldViewModel: { fieldTypeWithSize } } })]))
                .toEqual({ isTagged: true, nameLength: RECIPE_COCKPIT_PARENT_NAME_DEFAULT_LENGTH });
        });

        it.each([
            ['a person name object', 'Contact', [namePlan()], 'its Name is read only, made from FirstName and LastName'],
            ['an object the recipe writes no Name for', 'OtherChildObject__c', [{ fieldApiName: 'Score__c' }], 'the recipe has no Name field for it'],
            ['a Name the record table locks', 'Case__c', [namePlan({ lockReason: 'read only: auto number', typing: undefined })], 'its Name cannot be set: read only: auto number'],
            ['a Name with nothing to check a value against', 'Quote', [{ fieldApiName: 'Name' }], 'its Name cannot be set']
        ])('does not tag %s, and says why', (_case, objectApiName, columnPlans, reason) => {
            expect(RecipeCockpitAdapterParentNameTag.planObject(objectApiName, columnPlans as any)).toEqual({ isTagged: false, reason: reason });
        });

    });

    describe('listNameColumnPlans', () => {

        const recipe = { objects: [{ objectApiName: 'Quote', fields: [{ fieldApiName: 'Name' }] }, { objectApiName: 'Line__c', fields: [{ fieldApiName: 'Score__c' }] }] };

        it('plans the Name column of an object whose recipe writes one, and nothing for one whose recipe does not', () => {
            const planColumns = jest.fn().mockImplementation((fieldApiNames: string[]) => fieldApiNames.map(fieldApiName => ({ fieldApiName })));
            expect(RecipeCockpitAdapterParentNameTag.listNameColumnPlans(recipe, 'Quote', planColumns)).toEqual([{ fieldApiName: 'Name' }]);
            expect(RecipeCockpitAdapterParentNameTag.listNameColumnPlans(recipe, 'Line__c', planColumns)).toEqual([]);
            expect(RecipeCockpitAdapterParentNameTag.listNameColumnPlans(recipe, 'Missing__c', planColumns)).toEqual([]);
            expect(planColumns).toHaveBeenCalledTimes(1);
        });

    });

    describe('indexTopParentNames', () => {

        const readLinkedRecordId = (record: Record<string, unknown>, fieldApiName: string) => typeof record[fieldApiName] === 'string' ? record[fieldApiName] as string : undefined;
        const narrowingLookups: Record<string, { fieldApiName: string; parentObjectApiName: string }> = {
            Opportunity: { fieldApiName: 'AccountId', parentObjectApiName: 'Account' },
            Quote: { fieldApiName: 'OpportunityId', parentObjectApiName: 'Opportunity' }
        };
        const index = (recordsByObjectApiName: Map<string, Record<string, unknown>[]>) => RecipeCockpitAdapterParentNameTag.indexTopParentNames({
            rootObjectApiName: 'Account',
            recordsByObjectApiName: recordsByObjectApiName,
            findNarrowingLookup: objectApiName => narrowingLookups[objectApiName],
            readLinkedRecordId: readLinkedRecordId
        });

        it('gives every loaded record its top parent\'s Name, two levels down, whatever order the objects were read in', () => {
            const topParentNames = index(new Map([
                ['Quote', [{ Id: 'Q1', OpportunityId: 'O1' }, { Id: 'Q2', OpportunityId: 'O2' }]],
                ['Opportunity', [{ Id: 'O1', AccountId: 'A1' }, { Id: 'O2', AccountId: 'A2' }]],
                ['Account', [{ Id: 'A1', NAME: 'Acme Corp' }, { Id: 'A2', Name: 'Globex' }]]
            ]));
            expect([...topParentNames]).toEqual([['A1', 'Acme Corp'], ['A2', 'Globex'], ['O1', 'Acme Corp'], ['O2', 'Globex'], ['Q1', 'Acme Corp'], ['Q2', 'Globex']]);
        });

        it('leaves out a record whose way up is broken or whose top parent has no Name the load read', () => {
            const topParentNames = index(new Map([
                ['Account', [{ Id: 'A1', Name: 42 }, { Id: 'A2', Name: '   ' }, { Id: 'A3', Name: 'Initech' }]],
                ['Opportunity', [{ Id: 'O1', AccountId: 'A1' }, { Id: 'O2' }, { Id: 'O3', AccountId: 'A9' }, { Id: 'O4', AccountId: 'A3' }]],
                ['Orphan__c', [{ Id: 'X1' }]]
            ]));
            expect([...topParentNames]).toEqual([['A3', 'Initech'], ['O4', 'Initech']]);
        });

        it('turns line breaks and control characters in org text into spaces, and keeps everything else as plain text', () => {
            const topParentNames = index(new Map([['Account', [{ Id: 'A1', Name: '\u0000Acme\nCorp\u2028Inc\u2029${{ fake.Name }} << x >> ' }]]]));
            expect(topParentNames.get('A1')).toBe('Acme Corp Inc ${{ fake.Name }} << x >>');
        });

        it('drops bidi controls from org text, so a parent name cannot reorder the generated text after it', () => {
            const topParentNames = index(new Map([['Account', [{ Id: 'A1', Name: 'Acme\u202eCorp\u2066Inc\u2069\u200f' }]]]));
            expect(topParentNames.get('A1')).toBe('Acme Corp Inc');
        });

        it('counts the root\'s records with no Name the tag can use', () => {
            expect(RecipeCockpitAdapterParentNameTag.countRootRecordsWithoutName([{ Name: 'Acme' }, { Name: '' }, {}, { Name: null }])).toBe(3);
        });

    });

    describe('composeTaggedName', () => {

        it('puts the tag before the generated Name, or gives the tag alone when there is none', () => {
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName('Acme Corp', 'Quote 000123', 80)).toBe('Acme Corp – Quote 000123');
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName('Acme Corp', 123, 80)).toBe('Acme Corp – 123');
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName('Acme Corp', null, 80)).toBe('Acme Corp');
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName('Acme Corp', '  ', 80)).toBe('Acme Corp');
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName('Acme Corp', { toString: () => 'x' }, 80)).toBe('Acme Corp');
        });

        it('cuts the whole Name to the field\'s length, the tag kept first, never splitting a surrogate pair', () => {
            const longParentName = 'A'.repeat(100);
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName(longParentName, 'Quote', 80)).toBe('A'.repeat(80));
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName('Acme', 'Quote 000123', 10)).toBe('Acme – Quo');
            expect(RecipeCockpitAdapterParentNameTag.composeTaggedName('Acme😀', 'Quote', 5)).toBe('Acme');
        });

    });

    it('imports only files that import nothing, so it holds no vscode, Node module or host service', () => {
        const sourceText = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitAdapterParentNameTag.ts'), 'utf8');
        expect(sourceText.match(/^import .*$/gm)).toEqual(["import { PersonNameObjects } from '../ObjectInfoWrapper/PersonNameObjects';"]);
    });

});
