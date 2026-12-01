import * as fs from 'fs';
import * as path from 'path';
import { StandardRequiredFields } from '../StandardRequiredFields';
import { SalesforceApiName } from '../../SalesforceApiName/SalesforceApiName';

describe('StandardRequiredFields (#745)', () => {

    test('holds exactly the confirmed set, so a new entry is a decision made in a test', () => {

        expect(StandardRequiredFields.listStandardRequiredObjectFields().sort()).toEqual([
            'Account.Name',
            'Asset.Name',
            'Campaign.Name',
            'Case.Status',
            'Contact.LastName',
            'Contract.AccountId',
            'Contract.Status',
            'Lead.Company',
            'Lead.LastName',
            'Lead.Status',
            'Opportunity.CloseDate',
            'Opportunity.Name',
            'Opportunity.StageName',
            'Pricebook2.Name',
            'Product2.Name'
        ]);

    });

    test('every listed object and field is a Salesforce api name', () => {

        StandardRequiredFields.listStandardRequiredObjectFields().forEach(objectField => {
            const [objectApiName, fieldApiName] = objectField.split('.');
            expect(SalesforceApiName.isApiName(objectApiName)).toBe(true);
            expect(SalesforceApiName.isApiName(fieldApiName)).toBe(true);
            expect(StandardRequiredFields.isStandardRequiredField(objectApiName, fieldApiName)).toBe(true);
        });

    });

    test.each([
        ['Account', 'Rating'],
        ['account', 'Name'],
        ['Account', 'name'],
        ['Contact', 'FirstName'],
        ['constructor', ''],
        ['__proto__', ''],
        ['Account', 'toString'],
        ['Account', 'hasOwnProperty']
    ])('%s.%s is not on the list', (objectApiName, fieldApiName) => {

        expect(StandardRequiredFields.isStandardRequiredField(objectApiName, fieldApiName)).toBe(false);

    });

    describe('resolveRequiredBy', () => {

        test.each([
            ['field', 'Widget__c', 'Serial__c', 'field'],
            ['field', 'Account', 'Name', 'field'],
            [undefined, 'Account', 'Name', 'standard'],
            ['standard', 'Account', 'Name', 'standard'],
            ['layout', 'Account', 'Name', 'standard'],
            [undefined, 'Widget__c', 'Serial__c', undefined],
            ['standard', 'Widget__c', 'Serial__c', undefined],
            [true, 'Widget__c', 'Serial__c', undefined],
            [undefined, '__proto__', '', undefined]
        ])('recorded %p, %s.%s is required by %s', (recordedRequiredBy, objectApiName, fieldApiName, expectedRequiredBy) => {

            expect(StandardRequiredFields.resolveRequiredBy(recordedRequiredBy, objectApiName, fieldApiName)).toBe(expectedRequiredBy);

        });

    });

    test.each([
        ['Account', 'Name', 'standard'],
        ['Account', 'Rating', undefined],
        ['__proto__', '', undefined]
    ])('resolveStandardRequiredBy: %s.%s is required by %s', (objectApiName, fieldApiName, expectedRequiredBy) => {

        expect(StandardRequiredFields.resolveStandardRequiredBy(objectApiName, fieldApiName)).toBe(expectedRequiredBy);

    });

    describe('readRequiredBy', () => {

        test.each(['field', 'standard', 'layout'])('reads "%s" back', requiredBy => {

            expect(StandardRequiredFields.readRequiredBy(requiredBy)).toBe(requiredBy);

        });

        test.each([['page layout'], ['FIELD'], [''], [1], [true], [null], [undefined], [{}], [['field']]])('reads %p as nothing', candidate => {

            expect(StandardRequiredFields.readRequiredBy(candidate)).toBeUndefined();

        });

    });

    test('imports nothing, so the panel bundle can read it', () => {

        const source = fs.readFileSync(path.join(__dirname, '..', 'StandardRequiredFields.ts'), 'utf-8');

        expect(source).not.toMatch(/^\s*import\b/m);
        expect(source).not.toMatch(/\brequire\(/);

    });

});
