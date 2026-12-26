import * as fs from 'fs';
import * as path from 'path';
import { faker } from '@faker-js/faker';
import { RecipeFakerCatalog } from '../RecipeFakerCatalog';

/*
    The "Faker?" list's order (#734): only entries for the field's <type>; those whose keywords are in
    its api name or label first, under Suggested; the rest under Other, in catalog order.
*/

const entryIdsOf = (entries: Array<{ entryId: string }>) => entries.map(entry => entry.entryId);

describe('RecipeFakerCatalog ranking (#734)', () => {

    // THE PANEL BUNDLES IT, SO IT MUST STAY A LEAF
    test('imports nothing', () => {

        const source = fs.readFileSync(path.join(__dirname, '..', 'RecipeFakerCatalog.ts'), 'utf8');

        expect(source).not.toMatch(/^\s*import\s/m);
        expect(source).not.toMatch(/require\(/);

    });

    describe('splitNameIntoWords', () => {

        test.each([
            ['Billing_City__c', ['billing', 'city']],
            ['ns__Billing_City__c', ['ns', 'billing', 'city']],
            ['MailingPostalCode', ['mailing', 'postal', 'code']],
            ['URLPath__c', ['url', 'path']],
            ['Website', ['website']],
            ['Address2__c', ['address2']],
            ['Date of Birth', ['date', 'of', 'birth']],
            ['', []],
            [undefined as unknown as string, []]
        ])('%s', (name, expectedWords) => {

            expect(RecipeFakerCatalog.splitNameIntoWords(name)).toEqual(expectedWords);

        });

    });

    test('Account.Website (Url): internet.url is the first suggestion, and only Url entries are listed', () => {

        const ranking = RecipeFakerCatalog.rankForField({ fieldType: 'Url', fieldApiName: 'Website', fieldLabel: 'Website' });

        expect(ranking.suggestedEntries[0].entryId).toBe('internet.url');
        [...ranking.suggestedEntries, ...ranking.otherEntries].forEach(entry => expect(entry.fieldTypes).toContain('Url'));

    });

    test('a Text field named Billing_City__c suggests location.city', () => {

        const ranking = RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName: 'Billing_City__c', fieldLabel: 'Billing City' });

        expect(entryIdsOf(ranking.suggestedEntries)).toEqual(['location.city']);
        expect(entryIdsOf(ranking.otherEntries)).not.toContain('location.city');

    });

    test('a Phone field lists phone entries only', () => {

        const ranking = RecipeFakerCatalog.rankForField({ fieldType: 'Phone', fieldApiName: 'Fax', fieldLabel: 'Business Fax' });

        expect(entryIdsOf(ranking.suggestedEntries)).toEqual(['phone.number']);
        expect(entryIdsOf(ranking.otherEntries)).toEqual(['phone.digits']);

    });

    test('the label suggests too: a field whose api name says nothing', () => {

        expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'Date', fieldApiName: 'D1__c', fieldLabel: 'Date of Birth' }).suggestedEntries)).toEqual(['date.birthdate']);

    });

    test('a keyword of several words matches only where they follow each other', () => {

        expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName: 'Bank_Account_Number__c' }).suggestedEntries)).toEqual(['finance.accountNumber', 'company.name', 'finance.iban']);
        expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName: 'Account_Owner_Number__c' }).suggestedEntries)).not.toContain('finance.accountNumber');

    });

    test('more keywords matched rank first; a tie keeps catalog order', () => {

        const suggestedEntryIds = entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName: 'Name', fieldLabel: 'Account Name' }).suggestedEntries);

        expect(suggestedEntryIds[0]).toBe('company.name');
        expect(suggestedEntryIds).toContain('person.fullName');

    });

    test('a field whose name matches no keyword lists every entry for its type under Other, none suggested', () => {

        const ranking = RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName: 'Zzyzx__c', fieldLabel: 'Zzyzx' });

        expect(ranking.suggestedEntries).toEqual([]);
        expect(ranking.otherEntries).toEqual(RecipeFakerCatalog.entries.filter(entry => entry.fieldTypes.includes('Text')));

    });

    describe('dates and the recommended entries (#859)', () => {

        const isRecommendedOf = (entries: Array<{ isRecommended: boolean }>) => entries.map(entry => entry.isRecommended);
        const sortedCopy = (values: string[]) => values.slice().sort((first, second) => first < second ? -1 : first > second ? 1 : 0);

        test('the recommended entries are today, a near future and a past year for a Date field, now and a past year for a DateTime field', () => {

            expect(entryIdsOf(RecipeFakerCatalog.entries.filter(entry => entry.isRecommended))).toEqual(['date.today', 'date.next90Days', 'date.past', 'datetime.now', 'datetime.past']);

        });

        test('a Date field whose name suggests nothing lists the recommended entries first, then the rest in catalog order', () => {

            const ranking = RecipeFakerCatalog.rankForField({ fieldType: 'Date', fieldApiName: 'Zzyzx__c' });

            expect(ranking.suggestedEntries).toEqual([]);
            expect(entryIdsOf(ranking.otherEntries)).toEqual(['date.today', 'date.next90Days', 'date.past', 'date.recent', 'date.soon', 'date.future', 'date.past90Days', 'date.past5Years', 'date.thisMonth', 'date.thisYear', 'date.birthdate']);

        });

        test('Opportunity.CloseDate suggests the next 90 days first: more keywords matched outrank a recommendation, which only breaks a tie', () => {

            const ranking = RecipeFakerCatalog.rankForField({ fieldType: 'Date', fieldApiName: 'CloseDate', fieldLabel: 'Close Date' });

            expect(entryIdsOf(ranking.suggestedEntries)).toEqual(['date.next90Days', 'date.future']);
            expect(isRecommendedOf(ranking.otherEntries).slice(0, 3)).toEqual([true, true, false]);

            const tiedRanking = RecipeFakerCatalog.rankForField({ fieldType: 'DateTime', fieldApiName: 'Start_Time__c' });
            expect(entryIdsOf(tiedRanking.suggestedEntries)).toEqual(['datetime.past', 'datetime.next30Days']);

        });

        test('a DateTime field lists six entries, Now and the past year first', () => {

            expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'DateTime', fieldApiName: 'Zzyzx__c' }).otherEntries))
                .toEqual(['datetime.now', 'datetime.past', 'datetime.recent', 'datetime.future', 'datetime.past90Days', 'datetime.next30Days']);

        });

        describe('what the faker-js date ranges cover', () => {

            const drawDates = (entryId: string, drawCount: number): string[] => {
                const expression = RecipeFakerCatalog.findEntry(entryId)?.expressions['faker-js'] ?? '';
                const generateDate = new Function('faker', `return (${expression.slice('${{'.length, -'}}'.length)})`) as (fakerModule: typeof faker) => string;
                return Array.from({ length: drawCount }, () => generateDate(faker));
            };
            const sortedDistinct = (dates: string[]) => [...new Set(dates)].sort((first, second) => first < second ? -1 : 1);

            afterEach(() => {
                jest.useRealTimers();
            });

            test('Today is the date on this computer\'s clock, not the UTC date: 6 pm in Los Angeles on the 26th is the 26th', () => {

                jest.useFakeTimers().setSystemTime(new Date('2026-12-27T02:00:00Z'));
                jest.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(480);

                expect(drawDates('date.today', 1)).toEqual(['2026-12-26']);

            });

            test('this month runs from its first day to its last, and this year from 1 January to 31 December', () => {

                jest.useFakeTimers().setSystemTime(new Date('2026-12-15T12:00:00Z'));

                const monthDates = sortedDistinct(drawDates('date.thisMonth', 3000));
                const yearDates = sortedDistinct(drawDates('date.thisYear', 20000));

                expect(monthDates).toHaveLength(31);
                expect([monthDates[0], monthDates[30]]).toEqual(['2026-12-01', '2026-12-31']);
                expect([yearDates[0], yearDates[yearDates.length - 1]]).toEqual(['2026-01-01', '2026-12-31']);

            });

        });

        test('a date written as text is offered on a Text field only, and a Date entry never on a Text field named for a date', () => {

            const dateAsTextEntryIds = ['dateText.dayFirst', 'dateText.monthFirst', 'dateText.monthName'];
            const textRanking = RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName: 'Close_Date_Text__c' });
            const listedEntryIds = entryIdsOf(textRanking.suggestedEntries.concat(textRanking.otherEntries));

            expect(sortedCopy(entryIdsOf(textRanking.suggestedEntries).filter(entryId => entryId.startsWith('dateText.')))).toEqual(dateAsTextEntryIds);
            expect(listedEntryIds.filter(entryId => /^date(time)?\.(?!month$|weekday$)/.test(entryId))).toEqual([]);

            ['Date', 'DateTime'].forEach(fieldType => {
                const dateFieldEntryIds = entryIdsOf(RecipeFakerCatalog.listEntriesForField({ fieldType, fieldApiName: 'CloseDate' }));
                expect(dateFieldEntryIds.filter(entryId => entryId.startsWith('dateText.') || entryId === 'date.month' || entryId === 'date.weekday')).toEqual([]);
            });

        });

    });

    test.each([['Picklist'], ['Lookup'], ['MasterDetail'], ['']])('a %s field has no entry', (fieldType) => {

        expect(RecipeFakerCatalog.listEntriesForField({ fieldType, fieldApiName: 'Website' })).toEqual([]);
        expect(RecipeFakerCatalog.rankForField({ fieldType, fieldApiName: 'Website' })).toEqual({ suggestedEntries: [], otherEntries: [] });

    });

    describe('the entries faker 10 brought (#784)', () => {

        test('a Checkbox field lists only true-or-false entries: IsActive__c suggests True or false, Do_Not_Call__c suggests Mostly false', () => {

            const activeRanking = RecipeFakerCatalog.rankForField({ fieldType: 'Checkbox', fieldApiName: 'IsActive__c', fieldLabel: 'Active' });

            expect(entryIdsOf([...activeRanking.suggestedEntries, ...activeRanking.otherEntries]).sort()).toEqual(['datatype.boolean', 'datatype.boolean.mostlyFalse', 'datatype.boolean.mostlyTrue']);
            expect(entryIdsOf(activeRanking.suggestedEntries)[0]).toBe('datatype.boolean.mostlyTrue');
            expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'Checkbox', fieldApiName: 'Do_Not_Call__c' }).suggestedEntries)[0]).toBe('datatype.boolean.mostlyFalse');

        });

        test.each([
            ['Text', 'UPC__c', 'Product UPC', 'commerce.upc'],
            ['TextArea', 'Mailing_Address__c', 'Mailing Address', 'location.postalAddress'],
            ['Text', 'Routing_Number__c', 'Routing Number', 'finance.routingNumber'],
            ['Text', 'Currency_Name__c', 'Currency Name', 'finance.currencyName'],
            ['Text', 'Street_Name__c', 'Street Name', 'location.street'],
            ['Text', 'Country_ISO3__c', 'Country ISO3', 'location.countryCode.alpha3'],
            ['Text', 'Country_Code_Alpha_3__c', 'Country Code Alpha 3', 'location.countryCode.alpha3'],
            ['Text', 'VIN__c', 'Vehicle VIN', 'vehicle.vin'],
            ['Text', 'License_Plate__c', 'License Plate', 'vehicle.vrm'],
            ['Text', 'Middle_Name__c', 'Middle Name', 'person.middleName'],
            ['Text', 'Card_CVV__c', 'CVV', 'finance.creditCardCVV'],
            ['Number', 'Port__c', 'Port', 'internet.port'],
            ['Date', 'Upcoming_Reminder__c', 'Upcoming Reminder', 'date.soon']
        ])('a %s field named %s suggests its entry first', (fieldType, fieldApiName, fieldLabel, expectedEntryId) => {

            expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType, fieldApiName, fieldLabel }).suggestedEntries)[0]).toBe(expectedEntryId);

        });

        test.each([
            ['Phone_Extension__c', 'system.fileExt'],
            ['Ext__c', 'system.fileExt'],
            ['Vehicle_Type__c', 'vehicle.vin'],
            ['Registration_Status__c', 'vehicle.vrm']
        ])('a field named %s does not suggest %s, which only shares a word with it', (fieldApiName, unrelatedEntryId) => {

            expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName }).suggestedEntries)).not.toContain(unrelatedEntryId);

        });

        test('Card brand gives the same names in both backends', () => {

            const cardBrandEntry = RecipeFakerCatalog.findEntry('finance.creditCardIssuer')!;
            const brandsIn = (expression: string) => (expression.match(/'[^']+'|"[^"]+"/g) ?? []).map(quoted => quoted.slice(1, -1));

            expect(brandsIn(cardBrandEntry.expressions['faker-js'])).toEqual(brandsIn(cardBrandEntry.expressions.snowfakery));
            expect(brandsIn(cardBrandEntry.expressions['faker-js']).length).toBeGreaterThan(1);

        });

        test('"routing" suggests the routing number, no longer the SWIFT / BIC code', () => {

            expect(entryIdsOf(RecipeFakerCatalog.rankForField({ fieldType: 'Text', fieldApiName: 'Routing__c' }).suggestedEntries)).toEqual(['finance.routingNumber']);

        });

    });

    test('a geolocation component, typed Text but taking only a number in range, has no entry', () => {

        expect(RecipeFakerCatalog.listEntriesForField({ fieldType: 'Text', fieldApiName: 'Site__Latitude__s' })).toEqual([]);
        expect(RecipeFakerCatalog.listEntriesForField({ fieldType: 'Text', fieldApiName: 'Site__Longitude__s' })).toEqual([]);

    });

    test('findEntry and canFillField take only an id that names an entry, for a field of a type it lists', () => {

        const urlEntry = RecipeFakerCatalog.findEntry('internet.url');

        expect(urlEntry?.label).toBe('Website URL');
        expect(RecipeFakerCatalog.findEntry('__proto__')).toBeUndefined();
        expect(RecipeFakerCatalog.findEntry('constructor')).toBeUndefined();
        expect(RecipeFakerCatalog.findEntry(7)).toBeUndefined();
        expect(RecipeFakerCatalog.canFillField(urlEntry!, { fieldType: 'Url', fieldApiName: 'Website' })).toBeTrue();
        expect(RecipeFakerCatalog.canFillField(urlEntry!, { fieldType: 'Phone', fieldApiName: 'Website' })).toBeFalse();

    });

    describe('matchesSearch', () => {

        const cityEntry = RecipeFakerCatalog.findEntry('location.city')!;

        test.each([
            ['', true],
            ['  ', true],
            ['CITY', true],
            ['location', true],
            ['town', true],
            ['faker.location.city()', true],
            ['fake.city', false],
            ['zzz', false]
        ])('faker-js, "%s"', (searchText, isMatch) => {

            expect(RecipeFakerCatalog.matchesSearch(cityEntry, 'faker-js', searchText)).toBe(isMatch);

        });

        test('takes a missing search as no search', () => {

            expect(RecipeFakerCatalog.matchesSearch(cityEntry, 'faker-js', undefined as unknown as string)).toBeTrue();

        });

        test('matches the expression of the backend shown only', () => {

            expect(RecipeFakerCatalog.matchesSearch(cityEntry, 'snowfakery', 'fake.city')).toBeTrue();
            expect(RecipeFakerCatalog.matchesSearch(cityEntry, 'snowfakery', 'faker.location')).toBeFalse();

        });

    });

});
