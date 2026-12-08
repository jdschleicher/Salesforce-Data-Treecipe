import {
    PrerequisiteRequiredFieldReason,
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON
} from './RecipeCockpitAdapterConstants';
import { RecipeCockpitAdapterEdits } from './RecipeCockpitAdapterEdits';
import { RecipeCockpitAdapterState } from './RecipeCockpitAdapterState';
import type { IRecipeCockpitUpdaterColumnPlan } from './RecipeCockpitAdapterEdits';
import type {
    IRecipeCockpitFieldViewModel,
    IRecipeCockpitPanelState,
    IRecipeCockpitRecipeViewModel,
    IRecipeCockpitTreeViewModel
} from './RecipeCockpitViewModel';

/*
    The fields a prerequisite's new records must carry (#809). A prerequisite is generated for the
    reader, who ticks none of its fields, so every field its metadata requires is filled: required
    by "field" or "standard" (#745), never by "layout", as #751 decided for lookups.

    Account.Name is why this is a rule of its own. A standard field with no file in the project
    is a row read from the recipe file, which the record table locks because its type is not
    known. A prerequisite types no value for it: it runs the recipe's own expression, as Run
    Faker does, so that one lock does not hold here. Every other lock does.
*/
export class RecipeCockpitPrerequisiteRequiredFields {

    // PLANNED AT THE LOAD, WITH THE OBJECT'S OTHER COLUMNS. A LOOKUP IS LEFT OUT: THE CHAIN SETS EVERY LOOKUP IT NEEDS (#751)
    static planRequiredColumns(panelState: IRecipeCockpitPanelState,
                               recipe: IRecipeCockpitRecipeViewModel,
                               tree: IRecipeCockpitTreeViewModel,
                               objectApiName: string): IRecipeCockpitUpdaterColumnPlan[] {

        const requiredFieldApiNames = ( recipe.objects.find(recipeObject => recipeObject.objectApiName === objectApiName)?.fields ?? [] )
            .filter(recipeField => recipeField.requiredBy === 'field' || recipeField.requiredBy === 'standard')
            .map(recipeField => recipeField.fieldApiName);

        return RecipeCockpitAdapterEdits.planColumns(panelState, recipe, tree, objectApiName, requiredFieldApiNames, this.findLockReason)
            .filter(requiredColumnPlan => requiredColumnPlan.lockReason !== RECIPE_COCKPIT_UPDATER_LOOKUP_REASON);

    }

    // THE RECORD TABLE'S LOCKS, LESS "READ FROM THE RECIPE FILE"
    static findLockReason(tree: IRecipeCockpitTreeViewModel, objectApiName: string, fieldViewModel: IRecipeCockpitFieldViewModel): string | undefined {

        return RecipeCockpitAdapterState.findUpdaterFieldLockReason(tree, objectApiName, { ...fieldViewModel, isOnlyInRecipeFile: false });

    }

    // A PREREQUISITE'S COLUMN PLANS: ITS OWN IN THEIR ORDER, EACH REQUIRED FIELD'S PLAN IN PLACE OF THE RECORD TABLE'S, THEN ANY REQUIRED FIELD THE LOAD DID NOT LIST
    static withRequiredPlans(columnPlans: readonly IRecipeCockpitUpdaterColumnPlan[],
                             requiredColumnPlans: readonly IRecipeCockpitUpdaterColumnPlan[]): IRecipeCockpitUpdaterColumnPlan[] {

        const findRequiredPlan = (fieldApiName: string) => requiredColumnPlans.find(requiredColumnPlan => requiredColumnPlan.fieldApiName === fieldApiName);
        const listedFieldApiNames = new Set(columnPlans.map(columnPlan => columnPlan.fieldApiName));

        return [
            ...columnPlans.map(columnPlan => findRequiredPlan(columnPlan.fieldApiName) ?? columnPlan),
            ...requiredColumnPlans.filter(requiredColumnPlan => !listedFieldApiNames.has(requiredColumnPlan.fieldApiName))
        ];

    }

    // THE FIRST REQUIRED FIELD THE RECORDS WOULD LACK, AS A REASON A PERSON CAN ACT ON; undefined WHEN EVERY ONE IS FILLED OR SET BY THE CHAIN AS A LOOKUP
    static findUnfilledReason(objectApiName: string,
                              requiredColumnPlans: readonly IRecipeCockpitUpdaterColumnPlan[],
                              filledFieldApiNames: readonly string[]): string | undefined {

        const unfilledColumnPlan = requiredColumnPlans.find(requiredColumnPlan => !filledFieldApiNames.includes(requiredColumnPlan.fieldApiName));

        if ( !unfilledColumnPlan ) {
            return undefined;
        }

        return unfilledColumnPlan.lockReason === undefined
            ? PrerequisiteRequiredFieldReason.describeNoValue(objectApiName, unfilledColumnPlan.fieldApiName)
            : PrerequisiteRequiredFieldReason.describeLocked(objectApiName, unfilledColumnPlan.fieldApiName, unfilledColumnPlan.lockReason);

    }

}
