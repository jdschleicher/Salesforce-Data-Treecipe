/*
    What the Treecipe tab's field rows and the object/field selection cascade draw (#655): a field
    box's reasons, the object's "All fields", "Standard fields" and "Hide unselected" boxes, a
    field's fixed-value badge and pencil reasons, and its validation-rule box. It imports nothing,
    so the panel bundle can import it; every importer reads its names here (#671), and the host
    gives the same reasons when it re-derives a lock before it writes.
*/

// WHY A FIELD'S CHECKBOX IS DISABLED (#220); THE HOST'S ANSWER, WHICH THE PANEL DRAWS
export const RECIPE_COCKPIT_FIELD_PARENT_EXCLUDED_REASON = 'parent excluded';
// A CONTROLLING FIELD WHOSE TICKED DEPENDENTS NEED IT; THE DEPENDENTS' NAMES FOLLOW
export const RECIPE_COCKPIT_FIELD_CONTROLS_REASON_PREFIX = 'controls ';

export const RECIPE_COCKPIT_SELECT_ALL_FIELDS_LABEL = 'All fields';
// THE OBJECT'S "Standard fields" BOX (#477): EVERY FIELD WHOSE API NAME DOES NOT END IN THE CUSTOM SUFFIX
export const RECIPE_COCKPIT_STANDARD_FIELDS_LABEL = 'Standard fields';
export const RECIPE_COCKPIT_CUSTOM_FIELD_SUFFIX = '__c';
export const RECIPE_COCKPIT_STANDARD_FIELDS_SCOPE = 'standard';
// THE OBJECT'S OWN "Hide unselected" FILTER (#483), BESIDE ITS "All fields" BOX
export const RECIPE_COCKPIT_HIDE_UNSELECTED_FIELDS_LABEL = 'Hide unselected';
export const RECIPE_COCKPIT_NO_UNSELECTED_FIELDS_NOTE = 'Every field of this object is ticked, so there is nothing to hide.';

/*
    Why a field's fixed-value pin is disabled (#262). The panel draws the same rule from what the
    model already carries, and the host re-derives it before it writes, so the reasons are shared.
    A lock of #220 (RecordTypeId, a controlling field, a parent-excluded lookup) gives its own reason.
*/
export const RECIPE_COCKPIT_FIXED_VALUE_OBJECT_EXCLUDED_REASON = 'object excluded';
export const RECIPE_COCKPIT_FIXED_VALUE_UNTICKED_REASON = 'unticked';
export const RECIPE_COCKPIT_FIXED_VALUE_RECORD_TYPE_REASON = 'the record type is chosen by name';
export const RECIPE_COCKPIT_FIXED_VALUE_DEPENDENT_REASON_PREFIX = 'depends on ';
// A FIELD SALESFORCE SETS FROM ANOTHER LOOKUP (Quote.AccountId FROM OpportunityId, #680): READ ONLY, AND NEVER INSERTED
export const RECIPE_COCKPIT_DERIVED_FIELD_REASON_PREFIX = 'set by Salesforce from ';
export const RECIPE_COCKPIT_DERIVED_FIELD_BADGE_LABEL = 'read only';
export const RECIPE_COCKPIT_DERIVED_FIELD_NOT_INSERTED_SUFFIX = ', so it is never inserted';
// A FIELD SALESFORCE CALCULATES OR SETS ITSELF (#685): ITS RECIPE VALUE IS "READ ONLY -- <reason>", AND ITS PENCIL SAYS WHY
export const RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX = 'read only: ';
export const RECIPE_COCKPIT_READ_ONLY_FORMULA_PREFIX = 'formula: ';
// A FORMULA IS WORKSPACE TEXT; SALESFORCE ALLOWS 3,900 CHARACTERS, SO ANYTHING LONGER IS NOT POSTED
export const RECIPE_COCKPIT_READ_ONLY_FORMULA_MAXIMUM_LENGTH = 3900;
// A FORMULA LONGER THAN THIS IS CLAMPED TO TWO LINES (#706), WITH A BUTTON THAT SHOWS IT ALL; A SHORTER ONE IS DRAWN AS IT ALWAYS WAS
export const RECIPE_COCKPIT_READ_ONLY_FORMULA_CLAMP_LENGTH = 120;
export const RECIPE_COCKPIT_READ_ONLY_FORMULA_SHOW_LABEL = 'Show formula';
export const RECIPE_COCKPIT_READ_ONLY_FORMULA_HIDE_LABEL = 'Hide formula';
export const RECIPE_COCKPIT_FIXED_VALUE_LOOKUP_FIELD_TYPES = ['Lookup', 'MasterDetail', 'Hierarchy'];
// A VALUE THAT STARTS WITH THIS IS SAVED AS AN EDITED FAKER EXPRESSION (#356), ANYTHING ELSE AS A LITERAL
export const RECIPE_COCKPIT_EXPRESSION_OPENER = '${{';

export const RECIPE_COCKPIT_FIXED_VALUE_BADGE_LABEL = 'fixed';
export const RECIPE_COCKPIT_EDITED_EXPRESSION_BADGE_LABEL = 'edited';
export const RECIPE_COCKPIT_ORG_RECORD_BADGE_PREFIX = 'org record · ';
export const RECIPE_COCKPIT_PICKLIST_EDIT_VALUES_LABEL = 'Edit values';

/*
    A field's validation-rule checkbox (#325), at the end of its row: checked while the rules #324
    applied shape the field, unticked to generate the value it had before them. One box covers every
    rule on the field. A field whose rules were all not applied draws a muted note instead.
*/
export const RECIPE_COCKPIT_VALIDATION_RULE_FIXED_VALUE_REASON = 'an edit replaces it';
export const RECIPE_COCKPIT_VALIDATION_RULE_NOT_APPLIED_LABEL = 'rule not applied';
// A RULE'S FILE LINK (#560): ON A FIELD ROW IT NAMES THE RULE, SINCE A FIELD CAN HAVE SEVERAL; A LIST ROW ALREADY DOES
export const RECIPE_COCKPIT_VALIDATION_RULE_SOURCE_LINK_PREFIX = '↗ ';

// AN OBJECT WITH NO FIELD TICKED IS NOT GENERATED (#611, REVERSING #220'S RECORDS WITH NO FIELDS SET): THE ROW SAYS THIS IN PLACE OF ITS CONTROLS
export const RECIPE_COCKPIT_NO_FIELDS_SELECTED_MESSAGE = 'NO FIELDS SELECTED SO NO RECORDS WILL BE GENERATED';

export const RECIPE_COCKPIT_RESET_SELECTION_LABEL = 'Reset Selections';

/*
    "Test faker value" (#718): a button at the right end of a field row's header (#747), drawn as the
    kit's faker sample die (#738), that runs its expression once and shows the value under it. The words name the
    field, so a screen reader tells rows apart.
*/
export const RECIPE_COCKPIT_FAKER_VALUE_TEST_LABEL_PREFIX = 'Test the faker value of ';
export const RECIPE_COCKPIT_FAKER_VALUE_TEST_TITLE = 'Generate one example value from this expression';
export const RECIPE_COCKPIT_FAKER_VALUE_TEST_BUSY_TITLE = 'Generating an example…';
export const RECIPE_COCKPIT_FAKER_VALUE_EXAMPLE_PREFIX = 'Example: ';

/*
    A field row's markers (#747): R, VR and F at the right end of its header, before the faker
    sample die and ↗ yml. Each title names the field and why, and is the marker's accessible name.
*/
export const RECIPE_COCKPIT_REQUIRED_BY_FIELD_TITLE_SUFFIX = ' is required by its field definition';
export const RECIPE_COCKPIT_REQUIRED_BY_STANDARD_TITLE_SUFFIX = ' is required by Salesforce (standard field)';
// A PAGE LAYOUT (#746): THE TITLE NAMES EVERY LAYOUT THAT REQUIRES THE FIELD, AND SO DOES A FIELD REQUIRED ANOTHER WAY TOO
export const RECIPE_COCKPIT_REQUIRED_BY_LAYOUT_TITLE_INFIX = ' is required by layout: ';
export const RECIPE_COCKPIT_ALSO_REQUIRED_BY_LAYOUT_TITLE_INFIX = '; also required by layout: ';
export const RECIPE_COCKPIT_VALIDATION_RULE_MARKER_TITLE_INFIX = ' is named by ';
export const RECIPE_COCKPIT_FORMULA_MARKER_TITLE_SUFFIX = ' is a formula field: Salesforce calculates it';

/*
    An object's Required, VR and Formula filters (#747): panel-only boxes that widen each other
    (a field matching any ticked one is shown), then "Hide unselected" and "TODOs only" narrow that.
*/
export const RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS = ['required', 'validationRule', 'formula'] as const;
export type FieldMarkerFilterKind = typeof RECIPE_COCKPIT_FIELD_MARKER_FILTER_KINDS[number];
export const RECIPE_COCKPIT_REQUIRED_FILTER_LABEL = 'Required';
export const RECIPE_COCKPIT_VALIDATION_RULE_FILTER_LABEL = 'VR';
export const RECIPE_COCKPIT_FORMULA_FILTER_LABEL = 'Formula';
export const RECIPE_COCKPIT_NO_REQUIRED_FIELD_SUFFIX = ' has no required field';
export const RECIPE_COCKPIT_NO_VALIDATION_RULE_FIELD_SUFFIX = ' has no field an active validation rule names';
export const RECIPE_COCKPIT_NO_FORMULA_FIELD_SUFFIX = ' has no formula field';
export const RECIPE_COCKPIT_NO_FILTERED_FIELDS_PREFIX = 'No field of ';
// WHAT THE EMPTY NOTE CALLS THE CARD'S OTHER FILTERS WHEN THEY NARROW Required, VR OR Formula TO NO ROW
export const RECIPE_COCKPIT_NO_FILTERED_FIELDS_RECORD_TYPE_NAME = 'Record type fields only';
export const RECIPE_COCKPIT_NO_FILTERED_FIELDS_SEARCH_NAME = 'the search';

/*
    The pop-up a chain-link unlink opens when some children would be left with no included parent
    (#824). Every box starts unticked: by default only the clicked object is unlinked.
*/
export const RECIPE_COCKPIT_UNLINK_CHILDREN_TITLE_PREFIX = 'Unlink ';
export const RECIPE_COCKPIT_UNLINK_CHILDREN_NOTE = 'These objects would be left with no included parent. A child you leave unticked stays in the Treecipe and is generated without its lookup to the unlinked parent. Tick a child to unlink it too, and its own children are listed under it.';
export const RECIPE_COCKPIT_UNLINK_CHILDREN_LIST_LABEL_PREFIX = 'Children to unlink with ';
export const RECIPE_COCKPIT_UNLINK_CHILDREN_CONFIRM_LABEL = 'Unlink';
export const RECIPE_COCKPIT_UNLINK_CHILDREN_CANCEL_LABEL = 'Cancel';
// "<Field> is required: an insert fails without its <Parent> record"
export const RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_INFIX = ' is required: an insert fails without its ';
export const RECIPE_COCKPIT_UNLINK_REQUIRED_LOOKUP_SUFFIX = ' record';
// THE MOST CHILDREN ONE ANSWER MAY NAME: A TREE IS THOUSANDS OF OBJECTS AT MOST (#219'S MEASURED SCALE)
export const RECIPE_COCKPIT_UNLINK_CHILDREN_MAX = 20000;
