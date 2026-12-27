/*
    What the Treecipe tab's field editor, picklist tiles and lookup wiring draw with (#653). It
    imports nothing, so the panel bundle can import it; every importer reads its names here
    (#671), and the host's checks read the same values from there.
*/

/*
    Why "Create <Parent> in recipe" is disabled: the writer's CreateParentRefusalReason, spelled out
    rather than imported, because tsconfig.panel.json would then type check the whole writer.
    RecipeCockpitService.ts fails to compile if the two drift apart.
*/
export type RecipeCockpitCreateParentRefusalReason = 'no-parent-template' | 'parent-object-already-exists' | 'parent-not-inserted-first';

export const RECIPE_COCKPIT_FIXED_VALUE_NUMBER_FIELD_TYPES = ['Number', 'Currency', 'Percent'];
export const RECIPE_COCKPIT_FIXED_VALUE_MAX_LENGTH = 32768;
export const RECIPE_COCKPIT_LOOKUP_ID_PLACEHOLDER = '15- or 18-character Salesforce Id';
export const RECIPE_COCKPIT_LOOKUP_ID_EDIT_HINT = 'Saved as the Id of an existing record: every record generated points at it, and the tree insert checks the org it inserts into holds it, unless the lookup can point at more than one object. Save writes it into the recipe file; Clear puts back the lines the field had.';
// A CUSTOM GEOLOCATION FIELD'S COMPONENTS: THE WRAPPER TYPES THEM Text, BUT THE INSERT TAKES ONLY A NUMBER IN RANGE (#342)
export const RECIPE_COCKPIT_GEOLOCATION_COMPONENT_RANGES: Readonly<Record<string, { suffix: string; limit: number }>> = {
    Latitude: { suffix: '__Latitude__s', limit: 90 },
    Longitude: { suffix: '__Longitude__s', limit: 180 }
};

export const RECIPE_COCKPIT_PICKLIST_RESET_LABEL = 'Reset to generated';
export const RECIPE_COCKPIT_PICKLIST_CHOICE_EMPTY_REASON = 'Tick at least one value to save.';
export const RECIPE_COCKPIT_PICKLIST_OTHER_EDIT_NOTE = 'This field has an edit that is not a choice of its values. Saving a choice replaces it.';

export const RECIPE_COCKPIT_WIRE_LOOKUP_ACTION_LABEL = 'Wire to…';
// AN EMPTY LOOKUP'S TWO DECISIONS (#421), EACH NAMING THE PARENT BETWEEN ITS PREFIX AND SUFFIX
export const RECIPE_COCKPIT_CREATE_PARENT_ACTION_PREFIX = 'Create ';
export const RECIPE_COCKPIT_CREATE_PARENT_ACTION_SUFFIX = ' in recipe';
export const RECIPE_COCKPIT_USE_ORG_RECORD_ACTION_PREFIX = 'Use existing ';
export const RECIPE_COCKPIT_USE_ORG_RECORD_ACTION_SUFFIX = ' from org…';
// WHY "Create <Parent> in recipe" IS DISABLED, BY THE WRITER'S CODE; {parent} AND {object} ARE FILLED IN BY THE PANEL
export const RECIPE_COCKPIT_CREATE_PARENT_REFUSAL_TEXTS: Readonly<Record<RecipeCockpitCreateParentRefusalReason, string>> = {
    'no-parent-template': 'There is no minimum required fields template for {parent}, so it cannot be added to the recipe.',
    'parent-object-already-exists': 'The recipe already has a "- object: {parent}" block; point this lookup at it with Wire to… or by hand.',
    'parent-not-inserted-first': '{parent} is not at a lower relationship level than {object}, so the insert would not send it first.'
};
export const RECIPE_COCKPIT_WIRE_ALL_LOOKUPS_ACTION_LABEL = 'Wire TODO lookups';

// "Faker?" (#734): A FIELD'S LIST OF RecipeFakerCatalog ENTRIES FOR ITS <type> AND NAME, EACH WITH AN EXAMPLE; A PICK FILLS THE PENCIL'S BOX
export const RECIPE_COCKPIT_FAKER_PICKER_LABEL = 'Faker?';
export const RECIPE_COCKPIT_FAKER_PICKER_TITLE = 'Pick a faker function that fits this field’s type and name, with an example of each. It fills the pencil’s box; Save writes it.';
export const RECIPE_COCKPIT_FAKER_PICKER_LOCKED_PREFIX = 'Cannot be edited: ';
export const RECIPE_COCKPIT_FAKER_PICKER_LIST_LABEL_PREFIX = 'Faker functions for ';
export const RECIPE_COCKPIT_FAKER_PICKER_SEARCH_PLACEHOLDER = 'Search faker functions';
export const RECIPE_COCKPIT_FAKER_PICKER_SUGGESTED_PREFIX = 'Suggested for ';
export const RECIPE_COCKPIT_FAKER_PICKER_OTHER_PREFIX = 'Other ';
export const RECIPE_COCKPIT_FAKER_PICKER_OTHER_SUFFIX = ' functions';
// THE MARK ON AN ENTRY THE CATALOG RECOMMENDS (#859), AFTER ITS CATEGORY
export const RECIPE_COCKPIT_FAKER_PICKER_RECOMMENDED_LABEL = 'Recommended';
export const RECIPE_COCKPIT_FAKER_PICKER_RECOMMENDED_TITLE = 'A good first choice for this field. Salesforce accepts the value it generates as written.';
export const RECIPE_COCKPIT_FAKER_PICKER_PICK_LABEL_PREFIX = 'Use ';
export const RECIPE_COCKPIT_FAKER_PICKER_GENERATING = 'Generating…';
export const RECIPE_COCKPIT_FAKER_PICKER_EXAMPLE_PREFIX = 'Example: ';
export const RECIPE_COCKPIT_FAKER_PICKER_NO_EXAMPLE_PREFIX = 'No example: ';
// 'No faker function matches "<text>" for a <type> field.'
export const RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_PREFIX = 'No faker function matches "';
export const RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_MIDDLE = '" for a ';
export const RECIPE_COCKPIT_FAKER_PICKER_NO_MATCH_SUFFIX = ' field.';

// ✎'s TWO WAYS TO GIVE A FIELD ITS VALUE (#808), IN EVERY EDITOR: THE TREECIPE TAB, THE ADAPTER'S AND THE BRANCHES TAB
export const RECIPE_COCKPIT_VALUE_SOURCE_GROUP_LABEL_PREFIX = 'Value source for ';
export const RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL = 'Hard-coded value';
export const RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_TITLE = 'Type the one value every record gets.';
export const RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL = 'Faker function';
export const RECIPE_COCKPIT_VALUE_SOURCE_FAKER_TITLE = 'Pick a faker function that fits this field, then fine-tune its expression in the box.';
// 'No faker function in the list fits a <type> field: type a value, or edit or type an expression starting with ${{.'
export const RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_PREFIX = 'No faker function in the list fits a ';
export const RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_SUFFIX = ' field: type a value, or edit or type an expression starting with ${{.';
export const RECIPE_COCKPIT_VALUE_SOURCE_FAKER_EMPTY_HINT = 'Pick a function from the list, then fine-tune its expression here, or type one starting with ${{.';
