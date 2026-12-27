import * as fs from 'fs';
import * as path from 'path';

import {
    RECIPE_COCKPIT_UPDATER_FORMULA_REASON,
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON,
    RECIPE_COCKPIT_UPDATER_NOT_UPDATEABLE_REASON,
    RECIPE_COCKPIT_UPDATER_RECORD_TYPE_REASON,
    RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON
} from '../RecipeCockpitAdapterConstants';
import { RecipeCockpitAdapterDescribedFieldType } from '../RecipeCockpitAdapterDescribedFieldType';
import {
    IAdapterDescribedFieldFacts,
    IAdapterFieldLockInput,
    RecipeCockpitAdapterFieldLocks
} from '../RecipeCockpitAdapterFieldLocks';
import { ReadOnlyFields } from '../../ObjectInfoWrapper/ReadOnlyFields';

const writableText: IAdapterDescribedFieldFacts = { fieldType: 'string', referenceTo: [], controllingField: '', isCalculated: false, isAutoNumber: false, isCreateable: true, isUpdateable: true };

// Opportunity.Name AS THE MODEL DRAWS IT: A RECIPE LINE, NO FIELD FILE, SO NO TYPE
const recipeOnlyName = { fieldApiName: 'Name', fieldType: '', recipeValue: '${{fake.Company}}', controllingField: '' };

const lockOf = (overrides: Partial<IAdapterFieldLockInput>) =>
    RecipeCockpitAdapterFieldLocks.findLockReason({ objectApiName: 'Opportunity', field: recipeOnlyName, isTreeLookup: false, ...overrides });
const describedAs = (facts: Partial<IAdapterDescribedFieldFacts>, writeKind: 'update' | 'insert' = 'update') =>
    lockOf({ orgAnswer: { describedField: { ...writableText, ...facts }, writeKind: writeKind } });

describe('RecipeCockpitAdapterFieldLocks, why the Treecipe Adapter does not write a field (#837)', () => {

    it('imports only host-free files, so the panel bundles the rule the host plans with', () => {
        const importedPaths = [...fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitAdapterFieldLocks.ts'), 'utf8').matchAll(/from '([^']+)'/g)].map(importMatch => importMatch[1]);
        expect(importedPaths).toEqual(['../ObjectInfoWrapper/ReadOnlyFields', '../ObjectInfoWrapper/StandardDerivedFields', './RecipeCockpitAdapterConstants', './RecipeCockpitFieldRowsConstants']);
        expect(fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitAdapterDescribedFieldType.ts'), 'utf8')).not.toMatch(/^import /m);
    });

    it('names every rule, in the order they are run', () => {
        expect(RecipeCockpitAdapterFieldLocks.rules.map(rule => rule.name)).toEqual([
            'recordType', 'lookup', 'derivedLookup', 'readOnlyRecipeLine', 'dependentPicklist', 'autoNumberOrRollUp', 'formulaInOrg', 'notWritableByThisUser'
        ]);
    });

    describe('a field read only from the recipe file', () => {

        it('is not locked before a load, with no describe, or when the org says this user can write it', () => {
            expect(lockOf({})).toBeUndefined();
            expect(describedAs({}, 'update')).toBeUndefined();
            expect(describedAs({}, 'insert')).toBeUndefined();
        });

        it('is locked by what the org says it is: a lookup, a dependent picklist, an auto number, a formula', () => {
            expect(describedAs({ fieldType: 'reference', referenceTo: ['Account'] })).toBe(RECIPE_COCKPIT_UPDATER_LOOKUP_REASON);
            expect(describedAs({ fieldType: 'picklist', controllingField: 'Type' })).toBe('depends on Type');
            expect(describedAs({ isAutoNumber: true })).toBe(RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON);
            expect(describedAs({ isCalculated: true, isUpdateable: false })).toBe(RECIPE_COCKPIT_UPDATER_FORMULA_REASON);
        });

        it('is locked for a loaded record when the user cannot update it, and for a new record when the user cannot create it', () => {
            expect(describedAs({ isUpdateable: false }, 'update')).toBe(RECIPE_COCKPIT_UPDATER_NOT_UPDATEABLE_REASON);
            expect(describedAs({ isUpdateable: false }, 'insert')).toBeUndefined();
            expect(describedAs({ isCreateable: false }, 'insert')).toBe(RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON);
            expect(describedAs({ isCreateable: false }, 'update')).toBeUndefined();
        });

    });

    describe('the locks the model alone decides, which #837 leaves as they were', () => {

        it('locks RecordTypeId, a lookup of the tree, a lookup by type, a derived lookup, a READ ONLY recipe line, a dependent picklist and an auto number or roll-up', () => {
            expect(lockOf({ field: { fieldApiName: 'RecordTypeId' } })).toBe(RECIPE_COCKPIT_UPDATER_RECORD_TYPE_REASON);
            expect(lockOf({ field: { fieldApiName: 'AccountId' }, isTreeLookup: true })).toBe(RECIPE_COCKPIT_UPDATER_LOOKUP_REASON);
            expect(lockOf({ field: { fieldApiName: 'Partner__c', fieldType: 'Lookup' } })).toBe(RECIPE_COCKPIT_UPDATER_LOOKUP_REASON);
            expect(lockOf({ objectApiName: 'Quote', field: { fieldApiName: 'AccountId' } })).toBe('set by Salesforce from OpportunityId');
            expect(lockOf({ field: { fieldApiName: 'Score__c', fieldType: 'Number', recipeValue: ReadOnlyFields.formatRecipeValue('formula') } })).toBe('read only: formula');
            expect(lockOf({ field: { fieldApiName: 'Sub_Type__c', fieldType: 'Picklist', controllingField: 'Type' } })).toBe('depends on Type');
            expect(lockOf({ field: { fieldApiName: 'Number__c', fieldType: 'AutoNumber' } })).toBe(RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON);
            expect(lockOf({ field: { fieldApiName: 'Total__c', fieldType: 'Summary' } })).toBe(RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON);
        });

        it('locks no other field with a field file', () => {
            expect(lockOf({ field: { fieldApiName: 'Legacy_Code__c', fieldType: 'Text', recipeValue: '${{fake.Word}}' } })).toBeUndefined();
        });

    });

});

describe('RecipeCockpitAdapterDescribedFieldType, the type the org\'s describe gives a field the recipe has none for (#837)', () => {

    const typeOf = (fieldType: string, size: { length?: number; precision?: number; scale?: number } = {}) =>
        RecipeCockpitAdapterDescribedFieldType.describeType({ fieldType: fieldType, length: 0, precision: 0, scale: 0, ...size });

    it('sizes text by its length and a number by its precision and scale', () => {
        expect(typeOf('string', { length: 120 })).toEqual({ fieldType: 'Text', fieldTypeWithSize: 'Text(120)' });
        expect(typeOf('currency', { precision: 16, scale: 2 })).toEqual({ fieldType: 'Currency', fieldTypeWithSize: 'Currency(16,2)' });
        expect(typeOf('double', { precision: 18, scale: 0 })).toEqual({ fieldType: 'Number', fieldTypeWithSize: 'Number(18,0)' });
        expect(typeOf('percent', { precision: 3, scale: 0 })).toEqual({ fieldType: 'Percent', fieldTypeWithSize: 'Percent(3,0)' });
    });

    it('gives the metadata type of every other describe type it knows, with no size', () => {
        expect([['picklist', { length: 255 }], ['multipicklist'], ['boolean'], ['date'], ['datetime'], ['email'], ['phone'], ['url'], ['reference'], ['int']].map(([fieldType, size]) => typeOf(fieldType as string, size as object).fieldTypeWithSize))
            .toEqual(['Picklist', 'MultiselectPicklist', 'Checkbox', 'Date', 'DateTime', 'Email', 'Phone', 'Url', 'Lookup', 'Number']);
    });

    it('gives no type for one it does not know, or one named like an Object.prototype key: the row is free text', () => {
        expect(typeOf('anyType')).toEqual({ fieldType: '', fieldTypeWithSize: '' });
        expect(typeOf('constructor')).toEqual({ fieldType: '', fieldTypeWithSize: '' });
    });

});
