/*
    The object row's metadata actions (#612, #806): the cog, the two ways its menu reads an org, and
    the kinds a dialog offers, as words the panel draws (#657). Imports nothing; the panel, the
    router and the host read the modes and their kinds from here.
*/

// THE COG AT THE END OF AN OBJECT ROW (#806) AND THE LINE ABOVE ITS MENU'S ENTRIES
export const RECIPE_COCKPIT_OBJECT_ACTIONS_LABEL = 'Metadata actions';
export const RECIPE_COCKPIT_OBJECT_ACTIONS_MENU_HINT = 'Get this object\'s metadata from an org:';

export type ObjectRefreshKind = 'fields' | 'validationRules' | 'recordTypes' | 'globalValueSets';

export const OBJECT_REFRESH_KINDS: readonly ObjectRefreshKind[] = Object.freeze(['fields', 'validationRules', 'recordTypes', 'globalValueSets'] as ObjectRefreshKind[]);

// THE SAME LABELS AS THE TROUBLESHOOTING TAB'S RETRIEVES, SO A KIND READS THE SAME IN BOTH PLACES
export const OBJECT_REFRESH_KIND_LABELS: Readonly<Record<ObjectRefreshKind, string>> = Object.freeze({
    fields: 'Fields',
    validationRules: 'Validation rules',
    recordTypes: 'Record types',
    globalValueSets: 'Global value sets'
});

/*
    What a run asks the org for (#806). "deltas" retrieves what the org's source tracking
    (SourceMember) names for the object, as a pull from a scratch org does. "existing" retrieves
    every field the org describes that the project has no file for, standard fields included.
    Both end in the same review: new or changed items, ticked to apply.
*/
export type ObjectRefreshMode = 'deltas' | 'existing';

export const OBJECT_REFRESH_MODES: readonly ObjectRefreshMode[] = Object.freeze(['deltas', 'existing'] as ObjectRefreshMode[]);

// THE MENU'S ENTRIES, AND EACH DIALOG'S TITLE
export const OBJECT_REFRESH_MODE_LABELS: Readonly<Record<ObjectRefreshMode, string>> = Object.freeze({
    deltas: 'Get latest metadata deltas',
    existing: 'Get existing metadata detail from org'
});

// A DESCRIBE LISTS FIELDS ONLY, SO "existing" OFFERS NO OTHER KIND
export const OBJECT_REFRESH_MODE_KINDS: Readonly<Record<ObjectRefreshMode, readonly ObjectRefreshKind[]>> = Object.freeze({
    deltas: OBJECT_REFRESH_KINDS,
    existing: Object.freeze(['fields'] as ObjectRefreshKind[])
});

export const OBJECT_REFRESH_MODE_INTROS: Readonly<Record<ObjectRefreshMode, string>> = Object.freeze({
    deltas: 'then what to compare with this project and the recipe. Only what the org\'s source tracking names as changed is retrieved.',
    existing: 'Every field the org has on it that this project has no file for is retrieved, standard fields included.'
});
