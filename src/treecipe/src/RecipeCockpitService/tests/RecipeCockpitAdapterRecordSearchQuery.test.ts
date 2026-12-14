import { RecipeCockpitAdapterRecordSearchQuery, RECIPE_COCKPIT_RECORD_SEARCH_LIMIT } from '../RecipeCockpitAdapterRecordSearchQuery';

describe('RecipeCockpitAdapterRecordSearchQuery: what "Choose existing records" asks the org (#822)', () => {

    describe('buildSearchQuery', () => {

        it('matches the object\'s name field by the typed text, ordered by name and capped', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Pricebook2', 'Name', 'Standard'))
                .toBe(`SELECT Id, Name FROM Pricebook2 WHERE Name LIKE '%Standard%' ORDER BY Name LIMIT ${RECIPE_COCKPIT_RECORD_SEARCH_LIMIT}`);
        });

        it('searches 18 letters and digits by name alone when their last three are not an Id\'s suffix, since the org refuses such an Id', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account', 'Name', 'ABCDEFGHIJKLMNOPQR'))
                .toBe(`SELECT Id, Name FROM Account WHERE Name LIKE '%ABCDEFGHIJKLMNOPQR%' ORDER BY Name LIMIT ${RECIPE_COCKPIT_RECORD_SEARCH_LIMIT}`);
            expect(RecipeCockpitAdapterRecordSearchQuery.hasValidIdSuffix('0015g00000AbCdEFGH')).toBe(false);
            expect(RecipeCockpitAdapterRecordSearchQuery.hasValidIdSuffix('0015g00000AbCdEAAV')).toBe(true);
            expect(RecipeCockpitAdapterRecordSearchQuery.hasValidIdSuffix('0015g00000AbCdEaav')).toBe(true);
        });

        it('also matches the record with that Id when the text could be one, 15 or 18 characters', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account', 'Name', '001000000000001AAA'))
                .toBe(`SELECT Id, Name FROM Account WHERE Id = '001000000000001AAA' OR Name LIKE '%001000000000001AAA%' ORDER BY Name LIMIT ${RECIPE_COCKPIT_RECORD_SEARCH_LIMIT}`);
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account', 'Name', '001000000000001'))
                .toContain(`Id = '001000000000001' OR`);
        });

        it('lists the first records by name when nothing is typed', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account', 'Name', '   '))
                .toBe(`SELECT Id, Name FROM Account ORDER BY Name LIMIT ${RECIPE_COCKPIT_RECORD_SEARCH_LIMIT}`);
        });

        it('searches an object with no name field by Id only, and builds nothing for other text', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Region__c', undefined, 'a01000000000001'))
                .toBe(`SELECT Id FROM Region__c WHERE Id = 'a01000000000001' ORDER BY Id LIMIT ${RECIPE_COCKPIT_RECORD_SEARCH_LIMIT}`);
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Region__c', undefined, 'North')).toBeUndefined();
        });

        it('escapes the reader\'s quote, backslash and LIKE wildcards, so the text is only ever a value', () => {
            const query = RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account', 'Name', `O'Brien\\ 100%_x' OR Name != '`);
            expect(query).toBe(`SELECT Id, Name FROM Account WHERE Name LIKE '%O\\'Brien\\\\ 100\\%\\_x\\' OR Name != \\'%' ORDER BY Name LIMIT ${RECIPE_COCKPIT_RECORD_SEARCH_LIMIT}`);
        });

        it('makes the text one line before it reaches the query', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account', 'Name', 'Acme\nCorp Ltd'))
                .toContain(`Name LIKE '%Acme Corp Ltd%'`);
        });

        it('builds nothing for an object or name field the api-name rule refuses', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account WHERE Id != null', 'Name', 'x')).toBeUndefined();
            expect(RecipeCockpitAdapterRecordSearchQuery.buildSearchQuery('Account', 'Name, (SELECT Id FROM Contacts)', 'x')).toBeUndefined();
        });

    });

    describe('readSearchAnswer', () => {

        it('reads each record\'s Id and name, an Id once, and names a nameless record by its Id', () => {
            const answer = { records: [
                { Id: '01s000000000001AAA', Name: 'Standard Price Book' },
                { Id: '01s000000000001AAA', Name: 'Again' },
                { Id: '01s000000000002AAA', Name: '' },
                { Id: '01s000000000003AAA', Name: 'Line\nbreak‮flip' }
            ] };
            expect(RecipeCockpitAdapterRecordSearchQuery.readSearchAnswer(answer, 'Name')).toEqual([
                { recordId: '01s000000000001AAA', name: 'Standard Price Book' },
                { recordId: '01s000000000002AAA', name: '01s000000000002AAA' },
                { recordId: '01s000000000003AAA', name: 'Line break flip' }
            ]);
        });

        it('treats the answer as untrusted: skips a record with no Id or an Id of another shape, caps names and the count', () => {
            const tooMany = Array.from({ length: RECIPE_COCKPIT_RECORD_SEARCH_LIMIT + 5 }, (_unused, index) => ({ Id: `001${String(index).padStart(12, '0')}`, Name: 'x'.repeat(400) }));
            const read = RecipeCockpitAdapterRecordSearchQuery.readSearchAnswer({ records: [null, 'text', { Id: 42 }, { Id: "001' OR ''='" }, ...tooMany] }, 'Name');
            expect(read).toHaveLength(RECIPE_COCKPIT_RECORD_SEARCH_LIMIT - 4);
            expect(read[0].name).toHaveLength(255);
            expect(RecipeCockpitAdapterRecordSearchQuery.readSearchAnswer(undefined, 'Name')).toEqual([]);
            expect(RecipeCockpitAdapterRecordSearchQuery.readSearchAnswer({ records: 'nope' }, 'Name')).toEqual([]);
        });

        it('names every record by its Id when the object has no name field', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.readSearchAnswer({ records: [{ Id: 'a01000000000001', Name: 'ignored' }] }, undefined))
                .toEqual([{ recordId: 'a01000000000001', name: 'a01000000000001' }]);
        });

    });

    describe('readPickedIndexes', () => {

        it('reads indexes of the last search, each once', () => {
            expect(RecipeCockpitAdapterRecordSearchQuery.readPickedIndexes([2, 0], 3)).toEqual([2, 0]);
            expect(RecipeCockpitAdapterRecordSearchQuery.readPickedIndexes([], 3)).toEqual([]);
        });

        it.each([
            ['not a list', '0'],
            ['out of range', [3]],
            ['negative', [-1]],
            ['not whole', [0.5]],
            ['repeated', [1, 1]],
            ['an Id instead of an index', ['001000000000001AAA']]
        ])('refuses the whole pick when one index is %s', (_case, candidate) => {
            expect(RecipeCockpitAdapterRecordSearchQuery.readPickedIndexes(candidate, 3)).toBeUndefined();
        });

    });

});
