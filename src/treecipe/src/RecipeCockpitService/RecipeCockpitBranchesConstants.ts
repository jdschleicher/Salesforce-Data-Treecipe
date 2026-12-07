/*
    What the Branches tab's panel modules draw with (#765). It imports nothing, so the panel bundle
    can import it.
*/

export const RECIPE_COCKPIT_BRANCHES_TAB_LABEL = 'Branches';

export const RECIPE_COCKPIT_BRANCHES_INTRO = 'The objects this tree’s hierarchies share, and the branches that hang off them. Read from the tree’s lookups: no org is asked until you count records. Mark an object shared, or not shared, to redraw the branches; your marks are kept for this tree.';

export const RECIPE_COCKPIT_BRANCHES_READING_NOTE = 'Reading this tree’s shared object marks…';

export const RECIPE_COCKPIT_BRANCHES_SHARED_HEADING = 'Shared objects';

export const RECIPE_COCKPIT_BRANCHES_LIST_HEADING = 'Branches';

// WHY AN OBJECT IS LISTED AS SHARED, BY RecipeCockpitTreeBranches's BranchSharedReason
export const RECIPE_COCKPIT_BRANCHES_SHARED_REASON_LABELS: Readonly<Record<'suggested' | 'marked', string>> = Object.freeze({
    suggested: 'Suggested: it has no parent in this tree, and the tree splits without it',
    marked: 'Marked by you'
});

// WITH NO SHARED OBJECT: THE TREE NOTHING SPLITS, THE TREE ALREADY IN SEVERAL BRANCHES, THEN THE TREE WHOSE SUGGESTION THE READER TURNED DOWN
export const RECIPE_COCKPIT_BRANCHES_NOTHING_SPLITS_NOTE = 'No object splits this tree, so it is one branch. Mark an object shared to split it.';

export const RECIPE_COCKPIT_BRANCHES_ALREADY_APART_NOTE = 'No lookup ties these branches together, so no object is shared. Mark an object shared to split its branch.';

export const RECIPE_COCKPIT_BRANCHES_NONE_SHARED_NOTE = 'No object is marked shared. Mark an object shared to split the tree.';

export const RECIPE_COCKPIT_BRANCHES_NO_BRANCH_NOTE = 'Every object is shared, so no branch is left. Mark an object not shared to bring its branch back.';

// A BRANCH'S GROUP IS NAMED THIS, THEN ITS FIRST OBJECT
export const RECIPE_COCKPIT_BRANCHES_BRANCH_GROUP_LABEL = 'Branch';

export const RECIPE_COCKPIT_BRANCHES_MARK_SHARED_LABEL = 'Mark shared';

export const RECIPE_COCKPIT_BRANCHES_MARK_NOT_SHARED_LABEL = 'Mark not shared';

export const RECIPE_COCKPIT_BRANCHES_SHARED_COLUMNS = Object.freeze([
    Object.freeze({ key: 'object', label: 'Object' }),
    Object.freeze({ key: 'reason', label: 'Why' }),
    Object.freeze({ key: 'branches', label: 'Branches off it' }),
    Object.freeze({ key: 'records', label: 'Records' }),
    Object.freeze({ key: 'action', label: 'Shared' })
]);

export const RECIPE_COCKPIT_BRANCHES_BRANCH_COLUMNS = Object.freeze([
    Object.freeze({ key: 'object', label: 'Object, in insert order' }),
    Object.freeze({ key: 'records', label: 'Records' }),
    Object.freeze({ key: 'action', label: 'Shared' })
]);

/*
    The record counts (#766). A count's bucket is the last one it reaches; each bucket but the
    first has a --sdt-heat-* tint of its own, named by its key in the stylesheet
    (.treeBranchHeat-few, …).
*/
export type BranchHeatBucketKey = 'empty' | 'few' | 'tens' | 'hundreds' | 'thousands';

export const RECIPE_COCKPIT_BRANCH_HEAT_BUCKETS: readonly Readonly<{ key: BranchHeatBucketKey; atLeast: number; label: string }>[] = Object.freeze([
    Object.freeze({ key: 'empty', atLeast: 0, label: 'empty' }),
    Object.freeze({ key: 'few', atLeast: 1, label: '1 to 9' }),
    Object.freeze({ key: 'tens', atLeast: 10, label: '10 to 99' }),
    Object.freeze({ key: 'hundreds', atLeast: 100, label: '100 to 999' }),
    Object.freeze({ key: 'thousands', atLeast: 1000, label: '1,000 or more' })
]);

export const RECIPE_COCKPIT_BRANCH_HEAT_GROUP_LABEL = 'Record counts';

// THE BUTTON, WITH THE ORG CHOSEN IN TARGET ORG MANAGER AND WITH NONE: THE HOST THEN ASKS FOR ONE
export const RECIPE_COCKPIT_BRANCH_HEAT_COUNT_IN_ORG_LABEL = 'Count records in ';

export const RECIPE_COCKPIT_BRANCH_HEAT_COUNT_NO_ORG_LABEL = 'Count records…';

// AN OBJECT ROW'S BUTTON (#797): A COUNT WITH THAT OBJECT AS THE ROOT, AND NO WHERE
export const RECIPE_COCKPIT_BRANCH_COUNT_FROM_HERE_LABEL = 'Count from here';

export const RECIPE_COCKPIT_BRANCH_COUNT_FROM_HERE_TITLE = 'Counts in the selected org every record linked up to this object, with this object as the root: objects above it say Not under it. The WHERE box then narrows this object’s records. It only reads: nothing in the org is changed.';

export const RECIPE_COCKPIT_BRANCH_HEAT_COUNTING_LABEL = 'Counting…';

export const RECIPE_COCKPIT_BRANCH_HEAT_COUNT_TITLE = 'Counts each object’s records that are linked up to the root object, or, with a WHERE, those under the root records it matches. It only reads: nothing in the org is changed.';

// THE WHERE BOX IS NAMED THIS, THEN THE ROOT OBJECT
export const RECIPE_COCKPIT_BRANCH_HEAT_WHERE_LABEL = 'WHERE, optional, for ';

export const RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE = 'No records are counted yet. A count reads every record linked up to the first shared object. With a WHERE, it reads the first 200 records the WHERE matches and every object under them.';

export const RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_SIZE_TEXT = '200';

export const RECIPE_COCKPIT_BRANCH_HEAT_FAILED_PREFIX = 'Not counted: ';

export const RECIPE_COCKPIT_BRANCH_HEAT_NOT_UNDER_ROOT_PREFIX = 'Not under ';

/*
    A failed count's cell by RecipeCockpitBranchCountFailureKind (#798): a timeout says how to
    narrow the count ("Timed out. Add a WHERE above to narrow the Account records it counts
    under."), a refused read offers "Find permission set…", anything else keeps the org's reason.
*/
export const RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_PREFIX = 'Timed out. Add a WHERE above to narrow the ';

export const RECIPE_COCKPIT_BRANCH_HEAT_TIMED_OUT_SUFFIX = ' records it counts under.';

export const RECIPE_COCKPIT_BRANCH_HEAT_NOT_READABLE_PREFIX = 'Not readable: ';

export const RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_LABEL = 'Find permission set…';

export const RECIPE_COCKPIT_BRANCH_PERMISSION_SET_FIND_TITLE = 'Searches this project’s permission set source for one that grants Read on this object and the lookups the count follows to it. It only reads: nothing is assigned or written until you choose to in the notification.';

export const RECIPE_COCKPIT_BRANCH_HEAT_FLOOR_NOTE = 'or more: an object above it holds more records than the 2,000 this count reads under';

// WITH NO WHERE EVERY LINKED RECORD IS COUNTED (#789); AN OBJECT ONE QUERY CANNOT FOLLOW UP TO THE ROOT IS COUNTED UNDER THE SAMPLE, AND SAYS SO
export const RECIPE_COCKPIT_BRANCH_HEAT_LINKED_PREFIX = 'every record linked up to ';

export const RECIPE_COCKPIT_BRANCH_HEAT_LINKED_SAMPLE_PREFIX = ' What travels together is read from the ';

export const RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_FLOOR_NOTE = 'or more: one query cannot follow its lookups up to the root object, so it is counted under the 200 newest root records only';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_SAMPLED_TEXT = 'sampled ';

/*
    What a count says about a branch (#767), under its header. The line is composed from these and
    the count's numbers: "Data under 120 of 200 Account records. Travels with Case (92% shared).
    96% of them have Type = Customer."
*/
export const RECIPE_COCKPIT_BRANCH_AFFINITY_GROUP_LABEL = 'What the count says about branch';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_UNDER_PREFIX = 'Data under ';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_AT_LEAST = 'at least ';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_TOO_FEW_NOTE = 'Too few records to say.';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_TRAVELS_WITH_PREFIX = 'Travels with ';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_SHARED_SUFFIX = '% shared';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_HAVE_VALUE_TEXT = '% of them have ';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_RECORD_TYPE_LABEL = 'Record type';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_NO_VALUE_NOTE = 'No record type or picklist value explains this branch.';

// NOT EVERY RECORD OF THE BRANCH WAS PLACED UNDER A ROOT RECORD (THE 2,000 Id CAP): A SHARE OF THE PART READ COULD NAME WHAT THE WHOLE WOULD NOT
export const RECIPE_COCKPIT_BRANCH_AFFINITY_PARTIAL_NOTE = 'Not every record of this branch was read, so nothing is said about what travels with it or explains it. A WHERE that matches fewer records counts it whole.';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_LABEL = 'Use as the Adapter’s parent query';

export const RECIPE_COCKPIT_BRANCH_AFFINITY_USE_QUERY_TITLE = 'Opens the Treecipe Adapter on step 1 with this object as the parent and this value as its WHERE. Nothing is loaded until you press Load there.';

// A BRANCH HEADER'S BUTTON (#768): THE CUSTOMIZE MODAL, OPENED WITH THE SHARED OBJECTS AND THIS BRANCH KEPT
export const RECIPE_COCKPIT_BRANCH_CUSTOMIZE_LABEL = 'Customize from this branch';
export const RECIPE_COCKPIT_BRANCH_CUSTOMIZE_TITLE = 'Opens Customize and create new recipe with the shared objects and this branch kept and every other object removed. Nothing is saved until you press Save as new Treecipe there.';

/*
    The field counts (#769): a branch header's button, an object row's disclosure, and what each
    field row says beside its markers: "96 of 120 · 80%", or why it has no count.
*/
export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_LABEL = 'Count field values';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNTING_LABEL = 'Counting fields…';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_COUNT_TITLE = 'Counts, for each field of this branch’s objects, how many of the records under the root records the record count read hold a value. It only reads: nothing in the org is changed.';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NEEDS_RECORDS_TITLE = 'Count records in the selected org first: the field counts read the same records.';

// AN OBJECT ROW'S DISCLOSURE: "Fields: 14 of 38 empty"
export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FIELDS_PREFIX = 'Fields: ';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_EMPTY_SUFFIX = ' empty';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_LIST_LABEL = 'Field values of ';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_TEXT = 'no records';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NO_RECORDS_NOTE = 'No records under the sample, so nothing is said about its fields, and Customize keeps every one.';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_PART_NOTE = 'Counted under part of the records: an object above it holds more than the 2,000 a count reads under.';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NOT_COUNTED_PREFIX = 'not counted: ';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_NOT_READABLE_PREFIX = 'not readable: ';
export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_HIDDEN_FIELD_TEXT = 'not readable: probably hidden from you by field-level security';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_FAILED_PREFIX = 'Fields not counted: ';

// THE CUSTOMIZE MODAL'S NOTE WHEN IT STARTS WITH EMPTY FIELDS REMOVED: THIS, THEN THE ORG
export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_PREFIX = 'Fields no record fills in ';

export const RECIPE_COCKPIT_BRANCH_FIELD_HEAT_MODAL_NOTE_SUFFIX = ' start removed; locked and required fields and the lookups this branch needs stay. ↺ restores any of them.';
