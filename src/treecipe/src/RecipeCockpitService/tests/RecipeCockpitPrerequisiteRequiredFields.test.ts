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

        it('keeps the object\'s own plans in their order, with a required field\'s plan in place of the record table\'s', () => {

            const requiredName = filledPlan('Name');
            const ownCode = filledPlan('Code__c');

            expect(RecipeCockpitPrerequisiteRequiredFields.withRequiredPlans([lockedPlan('Id', 'locked'), lockedPlan('Name', 'read from the recipe file'), ownCode], [requiredName]))
                .toEqual([lockedPlan('Id', 'locked'), requiredName, ownCode]);

        });

    });

    describe('listStepRequiredPlans', () => {

        it('leaves out a lookup the step sets itself, and a field the load left out of the object\'s columns because the org does not describe it', () => {

            const requiredName = filledPlan('Name');
            const columnPlans = [lockedPlan('Name', 'read from the recipe file'), lockedPlan('AccountId', 'a lookup')];

            expect(RecipeCockpitPrerequisiteRequiredFields.listStepRequiredPlans([requiredName, filledPlan('AccountId'), filledPlan('Not_Deployed__c')], columnPlans, ['AccountId']))
                .toEqual([requiredName]);

        });

    });

    describe('findUnfilledReason', () => {

        it('gives no reason when every required field is filled', () => {
            expect(RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason('Account', [filledPlan('Name')], ['Code__c', 'Name'])).toBeUndefined();
        });

        it('names the first required field with nothing to generate from, and what to do', () => {
            const planWithNoValue = { fieldApiName: 'Status__c', typing: filledPlan('Status__c').typing };
            expect(RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason('Account', [filledPlan('Name'), planWithNoValue], ['Name']))
                .toBe('Account.Status__c is required and its recipe has no faker value to generate from. Give it one on the Treecipe tab or in the recipe file, then load the records again.');
        });

        it('says why a required field is locked', () => {
            expect(RecipeCockpitPrerequisiteRequiredFields.findUnfilledReason('Account', [lockedPlan('Region__c', 'depends on Rating__c')], []))
                .toBe('Account.Region__c is required and the Treecipe Adapter cannot fill it: depends on Rating__c.');
        });

    });

});
