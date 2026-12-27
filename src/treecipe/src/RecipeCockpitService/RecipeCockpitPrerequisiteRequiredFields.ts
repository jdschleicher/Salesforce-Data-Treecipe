import {
    PrerequisiteRequiredFieldReason,
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON
} from './RecipeCockpitAdapterConstants';
import { RecipeCockpitAdapterEdits } from './RecipeCockpitAdapterEdits';
import type { IRecipeCockpitUpdaterColumnOrgDescribe, IRecipeCockpitUpdaterColumnPlan } from './RecipeCockpitAdapterEdits';
import type {
    IRecipeCockpitPanelState,
    IRecipeCockpitRecipeViewModel,
    IRecipeCockpitTreeViewModel
} from './RecipeCockpitViewModel';

/*
    The fields a prerequisite's new records must carry (#809). A prerequisite is generated for the
    reader, who ticks none of its fields, so every field its metadata requires is filled: required
    by "field" or "standard" (#745), never by "layout", as #751 decided for lookups. Account.Name,
    a recipe line with no field file, is planned like any other field since #837.
*/
export class RecipeCockpitPrerequisiteRequiredFields {

    // PLANNED AT THE LOAD, WITH THE OBJECT'S OTHER COLUMNS. A LOOKUP IS LEFT OUT: THE CHAIN SETS EVERY LOOKUP IT NEEDS (#751)
    static planRequiredColumns(panelState: IRecipeCockpitPanelState,
                               recipe: IRecipeCockpitRecipeViewModel,
                               tree: IRecipeCockpitTreeViewModel,
                               objectApiName: string,
                               orgDescribe?: IRecipeCockpitUpdaterColumnOrgDescribe): IRecipeCockpitUpdaterColumnPlan[] {

        const requiredFieldApiNames = ( recipe.objects.find(recipeObject => recipeObject.objectApiName === objectApiName)?.fields ?? [] )
            .filter(recipeField => recipeField.requiredBy === 'field' || recipeField.requiredBy === 'standard')
            .map(recipeField => recipeField.fieldApiName);

        return RecipeCockpitAdapterEdits.planColumns(panelState, recipe, tree, objectApiName, requiredFieldApiNames, orgDescribe)
            .filter(requiredColumnPlan => requiredColumnPlan.lockReason !== RECIPE_COCKPIT_UPDATER_LOOKUP_REASON);

    }

    /*
        The required plans that apply to a step: not a lookup the step sets itself, and only a
        field among the object's own columns. A load leaves out a field the org does not describe
        (#720), and a field the org lacks is not one it requires.
    */
    static listStepRequiredPlans(requiredColumnPlans: readonly IRecipeCockpitUpdaterColumnPlan[],
                                 columnPlans: readonly IRecipeCockpitUpdaterColumnPlan[],
                                 stepLookupFieldApiNames: readonly string[]): IRecipeCockpitUpdaterColumnPlan[] {

        return requiredColumnPlans.filter(requiredColumnPlan => !stepLookupFieldApiNames.includes(requiredColumnPlan.fieldApiName)
                                                                && columnPlans.some(columnPlan => columnPlan.fieldApiName === requiredColumnPlan.fieldApiName));

    }

    // A PREREQUISITE'S COLUMN PLANS, IN THEIR ORDER, WITH EACH REQUIRED FIELD'S PLAN IN PLACE OF THE RECORD TABLE'S
    static withRequiredPlans(columnPlans: readonly IRecipeCockpitUpdaterColumnPlan[],
                             requiredColumnPlans: readonly IRecipeCockpitUpdaterColumnPlan[]): IRecipeCockpitUpdaterColumnPlan[] {

        return columnPlans.map(columnPlan => requiredColumnPlans.find(requiredColumnPlan => requiredColumnPlan.fieldApiName === columnPlan.fieldApiName) ?? columnPlan);

    }

    /*
        The plans a prerequisite is filled from. The reader ticks none of its fields, so it cannot
        untick one either: a field read only from the recipe file is carried only when required,
        as before #837 unlocked those fields for the objects whose fields the reader does tick.
    */
    static listFilledPlans(columnPlans: readonly IRecipeCockpitUpdaterColumnPlan[],
                           requiredColumnPlans: readonly IRecipeCockpitUpdaterColumnPlan[]): IRecipeCockpitUpdaterColumnPlan[] {

        return this.withRequiredPlans(columnPlans, requiredColumnPlans)
            .filter(columnPlan => columnPlan.typing?.fieldViewModel.isOnlyInRecipeFile !== true
                                    || requiredColumnPlans.some(requiredColumnPlan => requiredColumnPlan.fieldApiName === columnPlan.fieldApiName));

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
