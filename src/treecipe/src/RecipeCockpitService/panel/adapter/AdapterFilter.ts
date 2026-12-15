import { setShown } from '../../../CockpitKit/panel/CockpitPanelElements';
import { pluralize } from '../RecipeCockpitPanelShared';
import { expandMatchesWithinBudget } from '../treecipe/navigation/StructureFilter';
import { narrowNewRecords } from './AdapterNewRecords';
import { drawNarrowedColumns } from './AdapterRecordEdit';
import { drawUpdaterObjectCount, setUpdaterObjectExpanded } from './AdapterTab';
import type { IAdapterTreeState } from './AdapterTypes';

/*
    The Treecipe Adapter's filter (#762, #830). While it holds text, only what matches is on
    screen: an object with no match is hidden, and a matching one is narrowed to its matching
    fields, as the columns of its loaded table and the rows of Generate new records, whose
    controls around the rows are hidden until the filter is cleared. An object found by its own
    name is shown whole. What matches is worked out here once per keystroke; the table and the
    generate view read it from the object's state, so a table built later is narrowed too.
*/
export function applyUpdaterFilter(treeState: IAdapterTreeState): void {

    const updaterSearch = treeState.updaterSearch;
    const updaterObjectStates = treeState.updaterObjectStates;
    if (!updaterSearch || !updaterObjectStates) { return; }

    const searchQuery = treeState.searchQueries.updater;
    let totalFieldCount = 0;
    let matchingFieldCount = 0;
    let shownObjectCount = 0;

    updaterObjectStates.forEach(function (updaterObjectState) {

        const isObjectNameMatch = !searchQuery || updaterObjectState.objectSearchText.indexOf(searchQuery) !== -1;
        const matchingLowerFieldNames: Record<string, true> = Object.create(null);
        let objectMatchingFieldCount = 0;
        let hasMatchingOrgOnlyField = false;

        updaterObjectState.fieldStates.forEach(function (fieldState) {
            const isMatch = isObjectNameMatch || fieldState.searchText.indexOf(searchQuery) !== -1 || (fieldState.orgSearchText !== '' && fieldState.orgSearchText.indexOf(searchQuery) !== -1);
            if (!isMatch) { return; }
            objectMatchingFieldCount++;
            matchingLowerFieldNames[fieldState.field.fieldApiName.toLowerCase()] = true;
        });

        // A FIELD ONLY THE ORG HOLDS (#445) IS FOUND BY THE SAME SEARCH, AND COUNTED APART FROM THE RECIPE'S FIELDS; A NEW CHILD OBJECT'S ROW IS SHOWN OR HIDDEN BY IT
        updaterObjectState.orgOnlyFieldStates.forEach(function (orgOnlyFieldState) {
            orgOnlyFieldState.isMatch = isObjectNameMatch || orgOnlyFieldState.searchText.indexOf(searchQuery) !== -1;
            if (orgOnlyFieldState.rowElement) { setShown(orgOnlyFieldState.rowElement, orgOnlyFieldState.isMatch); }
            if (!orgOnlyFieldState.isMatch) { return; }
            hasMatchingOrgOnlyField = true;
            if (orgOnlyFieldState.fieldChange) { matchingLowerFieldNames[String(orgOnlyFieldState.fieldChange.fieldApiName).toLowerCase()] = true; }
        });

        const isObjectShown = isObjectNameMatch || objectMatchingFieldCount > 0 || hasMatchingOrgOnlyField;
        setShown(updaterObjectState.element, isObjectShown);
        if (isObjectShown) { shownObjectCount++; }

        /*
            AN OBJECT FOUND BY ITS OWN NAME, AND EVERY OBJECT WHILE THE FILTER IS EMPTY, IS SHOWN WHOLE.
            So is one found only by a field the org holds or a new child object: none of its own
            fields matched, and narrowing would leave a table of Ids.
            Its table and generate view are redrawn only when what matches changed, and never while
            the object is hidden: showing and hiding every cell of a wide table costs a keystroke
            tens of milliseconds. A hidden object keeps the narrowing it was last drawn with.
        */
        const isShownWhole = isObjectNameMatch || objectMatchingFieldCount === 0;
        const narrowingKey = isShownWhole ? null : Object.keys(matchingLowerFieldNames).join(',');
        if (isObjectShown && narrowingKey !== updaterObjectState.drawnNarrowingKey) {
            updaterObjectState.drawnNarrowingKey = narrowingKey;
            updaterObjectState.narrowedToLowerFieldNames = isShownWhole ? null : matchingLowerFieldNames;
            drawNarrowedColumns(updaterObjectState);
            if (updaterObjectState.newRecords) { narrowNewRecords(updaterObjectState.newRecords, updaterObjectState.narrowedToLowerFieldNames); }
        }

        const objectFieldCount = updaterObjectState.fieldStates.length;
        updaterObjectState.matchingFieldCount = objectMatchingFieldCount;
        totalFieldCount += objectFieldCount;
        matchingFieldCount += objectMatchingFieldCount;

        updaterObjectState.countText = isObjectNameMatch
            ? pluralize(objectFieldCount, 'field', 'fields')
            : objectMatchingFieldCount > 0 ? objectMatchingFieldCount + ' of ' + pluralize(objectFieldCount, 'field', 'fields') : 'no matching fields';
        drawUpdaterObjectCount(updaterObjectState);

    });

    updaterSearch.matchCountElement.textContent = !searchQuery
        ? pluralize(totalFieldCount, 'field', 'fields')
        : matchingFieldCount > 0 ? matchingFieldCount + ' of ' + pluralize(totalFieldCount, 'field', 'fields') : 'no matches';

    setShown(treeState.updaterNoObjectsMatchElement, updaterObjectStates.length > 0 && shownObjectCount === 0);

    if (!searchQuery) {
        updaterObjectStates.forEach(function (updaterObjectState) {
            setUpdaterObjectExpanded(treeState, updaterObjectState, updaterObjectState.isExpandedByReader, false);
        });
        return;
    }

    expandMatchesWithinBudget(updaterObjectStates,
        function (updaterObjectState) { return updaterObjectState.matchingFieldCount; },
        function (updaterObjectState) { return updaterObjectState.fieldStates.length; },
        function (updaterObjectState, isExpanded) { setUpdaterObjectExpanded(treeState, updaterObjectState, isExpanded, false); });

}
