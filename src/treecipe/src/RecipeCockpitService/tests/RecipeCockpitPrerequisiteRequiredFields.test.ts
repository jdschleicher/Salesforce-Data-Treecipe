import { RecipeCockpitPrerequisiteRequiredFields } from '../RecipeCockpitPrerequisiteRequiredFields';
import {
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON
} from '../RecipeCockpitAdapterConstants';
import type { IRecipeCockpitUpdaterColumnPlan } from '../RecipeCockpitAdapterEdits';
import type { IRecipeCockpitFieldViewModel, IRecipeCockpitTreeViewModel } from '../RecipeCockpitViewModel';

jest.mock('vscode', () => ({}), { virtual: true });

const fieldViewModel = (overrides: Partial<IRecipeCockpitFieldViewModel>): IRecipeCockpitFieldViewModel => ({
    fieldApiName: 'Name', fieldLabel: '', fieldType: '', fieldTypeWithSize: '', recipeValue: '${{fake.Company}}', controllingField: '', isOnlyInRecipeFile: true, ...overrides
});
const filledPlan = (fieldApiName: string): IRecipeCockpitUpdaterColumnPlan =>
    ({ fieldApiName: fieldApiName, typing: { fieldViewModel: fieldViewModel({ fieldApiName: fieldApiName }), declaredPicklistValues: undefined, recipeNicknames: [] }, generation: { source: 'recipe', valueText: '"x"' } });
const lockedPlan = (fieldApiName: string, lockReason: string): IRecipeCockpitUpdaterColumnPlan => ({ fieldApiName: fieldApiName, lockReason: lockReason });

describe('RecipeCockpitPrerequisiteRequiredFields, the fields a prerequisite\'s new records must carry (#809)', () => {

    const accountTree = { objects: [{ objectApiName: 'Contact', parentLookups: [{ fieldApiName: 'AccountId' }] }] } as unknown as IRecipeCockpitTreeViewModel;

    describe('findLockReason', () => {

        it('does not lock a field for being read from the recipe file: a prerequisite runs the recipe\'s expression and types no value', () => {
            expect(RecipeCockpitPrerequisiteRequiredFields.findLockReason(accountTree, 'Account', fieldViewModel({ fieldApiName: 'Name' }))).toBeUndefined();
        });

        it('keeps every other lock: a lookup of the tree, and a field Salesforce sets itself', () => {
            expect(RecipeCockpitPrerequisiteRequiredFields.findLockReason(accountTree, 'Contact', fieldViewModel({ fieldApiName: 'AccountId' }))).toBe(RECIPE_COCKPIT_UPDATER_LOOKUP_REASON);
            expect(RecipeCockpitPrerequisiteRequiredFields.findLockReason(accountTree, 'Account', fieldViewModel({ fieldApiName: 'Number__c', fieldType: 'AutoNumber', isOnlyInRecipeFile: false })))
                .toBe(RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON);
        });

    });

    describe('withRequiredPlans', () => {

        it('keeps the object\'s own plans in their order, puts a required field\'s plan in place of the record table\'s, and adds a required field the load did not list', () => {

            const requiredName = filledPlan('Name');
            const requiredStatus = filledPlan('Status__c');
            const ownCode = filledPlan('Code__c');

            expect(RecipeCockpitPrerequisiteRequiredFields.withRequiredPlans([lockedPlan('Id', 'locked'), lockedPlan('Name', 'read from the recipe file'), ownCode], [requiredName, requiredStatus]))
                .toEqual([lockedPlan('Id', 'locked'), requiredName, ownCode, requiredStatus]);

        });

    });

    describe('findUnfilledReason', () => {

        it('gives no reason when every required field is filled', () => {
            expect(RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason('Account', [filledPlan('Name')], ['Code__c', 'Name'])).toBeUndefined();
        });

        it('names the first required field with nothing to generate from, and what to do', () => {
            expect(RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason('Account', [filledPlan('Name'), filledPlan('Status__c')], ['Name']))
                .toBe('Account.Status__c is required and its recipe has no faker value to generate from. Give it one on the Treecipe tab or in the recipe file, then load the records again.');
        });

        it('says why a required field is locked', () => {
            expect(RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason('Account', [lockedPlan('Region__c', 'depends on Rating__c')], []))
                .toBe('Account.Region__c is required and the Treecipe Adapter cannot fill it: depends on Rating__c.');
        });

    });

});
