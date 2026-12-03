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

export const RECIPE_COCKPIT_BRANCH_HEAT_COUNTING_LABEL = 'Counting…';

export const RECIPE_COCKPIT_BRANCH_HEAT_COUNT_TITLE = 'Counts each object’s records under a sample of the root object’s records. It only reads: nothing in the org is changed.';

// THE WHERE BOX IS NAMED THIS, THEN THE ROOT OBJECT
export const RECIPE_COCKPIT_BRANCH_HEAT_WHERE_LABEL = 'WHERE, optional, for ';

export const RECIPE_COCKPIT_BRANCH_HEAT_NOT_COUNTED_NOTE = 'No records are counted yet. A count reads the 200 newest records of the first shared object, or those your WHERE matches, and every object under them.';

export const RECIPE_COCKPIT_BRANCH_HEAT_SAMPLE_SIZE_TEXT = '200';

export const RECIPE_COCKPIT_BRANCH_HEAT_FAILED_PREFIX = 'Not counted: ';

export const RECIPE_COCKPIT_BRANCH_HEAT_NOT_UNDER_ROOT_PREFIX = 'Not under ';

export const RECIPE_COCKPIT_BRANCH_HEAT_FLOOR_NOTE = 'or more: an object above it holds more records than the 2,000 this count reads under';
