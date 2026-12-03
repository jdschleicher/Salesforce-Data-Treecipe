/*
    What the Branches tab's panel modules draw with (#765). It imports nothing, so the panel bundle
    can import it.
*/

export const RECIPE_COCKPIT_BRANCHES_TAB_LABEL = 'Branches';

export const RECIPE_COCKPIT_BRANCHES_INTRO = 'The objects this tree’s hierarchies share, and the branches that hang off them. Read from the tree’s lookups: no org is asked. Mark an object shared, or not shared, to redraw the branches; your marks are kept for this tree.';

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
    Object.freeze({ key: 'action', label: 'Shared' })
]);

export const RECIPE_COCKPIT_BRANCHES_BRANCH_COLUMNS = Object.freeze([
    Object.freeze({ key: 'object', label: 'Object, in insert order' }),
    Object.freeze({ key: 'action', label: 'Shared' })
]);
