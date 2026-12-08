import * as matchers from 'jest-extended';
expect.extend(matchers);

import { OBJECT_REFRESH_KINDS } from '../RecipeCockpitObjectRefreshConstants';
import { OBJECT_REFRESH_SOURCE_MEMBER_ROW_LIMIT, RecipeCockpitObjectRefreshMembers } from '../RecipeCockpitObjectRefreshMembers';

const row = (memberType: unknown, memberName: unknown) => ({ MemberType: memberType, MemberName: memberName });

describe('RecipeCockpitObjectRefreshMembers (#806)', () => {

    describe('buildSourceMemberQuery', () => {

        it('asks for the object\'s own row, its children by name and the global value sets its picklists use, leaving deleted members out', () => {
            expect(RecipeCockpitObjectRefreshMembers.buildSourceMemberQuery('Account', ['Regions', 'Sizes', 'Bad\' OR MemberName != \''])).toBe(
                'SELECT MemberType, MemberName FROM SourceMember WHERE IsNameObsolete = false AND ('
                + '(MemberType = \'CustomObject\' AND MemberName = \'Account\')'
                + ' OR (MemberType IN (\'CustomField\', \'ValidationRule\', \'RecordType\') AND MemberName LIKE \'Account.%\')'
                + ' OR (MemberType = \'GlobalValueSet\' AND MemberName IN (\'Regions\', \'Sizes\'))'
                + `) ORDER BY MemberType, MemberName LIMIT ${OBJECT_REFRESH_SOURCE_MEMBER_ROW_LIMIT}`
            );
        });

        it('asks for no global value set when the object\'s picklists use none', () => {
            expect(RecipeCockpitObjectRefreshMembers.buildSourceMemberQuery('Account', [])).not.toContain('GlobalValueSet');
        });

        it('escapes the underscores of a custom object, which a LIKE reads as any one character', () => {
            expect(RecipeCockpitObjectRefreshMembers.buildSourceMemberQuery('Claim_Line__c', [])).toContain('MemberName LIKE \'Claim\\_Line\\_\\_c.%\'');
        });

        it('refuses a name that is not an api name, so nothing of it reaches the query', () => {
            expect(() => RecipeCockpitObjectRefreshMembers.buildSourceMemberQuery('Account\' OR MemberName != \'', [])).toThrow('is not an api name, so source tracking was not read.');
        });

    });

    describe('readTrackedMembers', () => {

        const trackedRows = { records: [
            row('CustomField', 'Account.Industry'),
            row('CustomField', 'Account.Score__c'),
            row('CustomField', 'Account.Score__c'),
            row('ValidationRule', 'Account.Score_Max'),
            row('RecordType', 'Account.Partner'),
            row('GlobalValueSet', 'regions'),
            row('GlobalValueSet', 'Unused_Set')
        ] };

        it('names a standard field as readily as a custom one, each member once, sorted with "<"', () => {
            expect(RecipeCockpitObjectRefreshMembers.readTrackedMembers(trackedRows, 'Account', OBJECT_REFRESH_KINDS, ['Regions'])).toEqual([
                { type: 'CustomField', member: 'Account.Industry' },
                { type: 'CustomField', member: 'Account.Score__c' },
                { type: 'GlobalValueSet', member: 'Regions' },
                { type: 'RecordType', member: 'Account.Partner' },
                { type: 'ValidationRule', member: 'Account.Score_Max' }
            ]);
        });

        it('names only the ticked kinds, and a global value set only when the object\'s project fields use it', () => {
            expect(RecipeCockpitObjectRefreshMembers.readTrackedMembers(trackedRows, 'Account', ['validationRules'], ['Regions']))
                .toEqual([{ type: 'ValidationRule', member: 'Account.Score_Max' }]);
            expect(RecipeCockpitObjectRefreshMembers.readTrackedMembers(trackedRows, 'Account', ['globalValueSets'], [])).toEqual([]);
        });

        it('names the object itself when its own row is tracked and a kind it brings is ticked', () => {
            const objectRow = { records: [row('CustomObject', 'account')] };
            expect(RecipeCockpitObjectRefreshMembers.readTrackedMembers(objectRow, 'Account', ['fields'], [])).toEqual([{ type: 'CustomObject', member: 'Account' }]);
            expect(RecipeCockpitObjectRefreshMembers.readTrackedMembers(objectRow, 'Account', ['globalValueSets'], [])).toEqual([]);
        });

        it('leaves out a row out of shape, for another object, of another type, or whose name is not an api name', () => {
            const hostileRows = { records: [
                null,
                'CustomField',
                row('CustomField', 7),
                row('CustomField', 'Contact.Industry'),
                row('CustomField', 'Account.Rating__c</members><members>*'),
                row('CustomField', 'Account'),
                row('CustomObject', 'Contact'),
                row('ApexClass', 'Account.Trigger'),
                row('constructor', 'Account.Name'),
                row('CustomField', 'Account.__proto__ x')
            ] };
            expect(RecipeCockpitObjectRefreshMembers.readTrackedMembers(hostileRows, 'Account', OBJECT_REFRESH_KINDS, [])).toEqual([]);
        });

        it('throws on an answer with no records list, so it is never read as "no change"', () => {
            expect(() => RecipeCockpitObjectRefreshMembers.readTrackedMembers({ totalSize: 0 }, 'Account', OBJECT_REFRESH_KINDS, [])).toThrow('no records list');
            expect(() => RecipeCockpitObjectRefreshMembers.readTrackedMembers(undefined, 'Account', OBJECT_REFRESH_KINDS, [])).toThrow('no records list');
        });

    });

    describe('listMissingDescribedFields and buildFieldComponents', () => {

        it('lists the described fields the project has no file for, whatever their case, sorted with "<"', () => {
            expect(RecipeCockpitObjectRefreshMembers.listMissingDescribedFields(['Phone', 'Name', 'Industry', 'AnnualRevenue', 'industry', 'Rating__c'], ['name', 'Rating__c']))
                .toEqual(['AnnualRevenue', 'Phone', 'industry']);
        });

        it('leaves out a described name that is not an api name', () => {
            expect(RecipeCockpitObjectRefreshMembers.listMissingDescribedFields(['Industry</members>', '', '../Phone'], [])).toEqual([]);
        });

        it('names each field as <Object>.<Field>, and refuses an object that is not an api name', () => {
            expect(RecipeCockpitObjectRefreshMembers.buildFieldComponents('Account', ['Phone', 'Industry', 'not a name'])).toEqual([
                { type: 'CustomField', member: 'Account.Industry' },
                { type: 'CustomField', member: 'Account.Phone' }
            ]);
            expect(() => RecipeCockpitObjectRefreshMembers.buildFieldComponents('Account.x', ['Phone'])).toThrow('is not an api name, so nothing was retrieved.');
        });

    });

});
