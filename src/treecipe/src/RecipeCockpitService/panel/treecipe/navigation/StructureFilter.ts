import { setShown, setShownWithMotion } from '../../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT, RECIPE_COCKPIT_AUTO_EXPAND_ROW_BUDGET } from '../../../RecipeCockpitNavigationConstants';
import { RECIPE_COCKPIT_TODOS_VIEWS } from '../../../RecipeCockpitTroubleshootingConstants';
import { selectTroubleshootingSubTab } from '../../troubleshooting/TroubleshootingTab';
import { selectTodosView } from '../../troubleshooting/TroubleshootingTodos';
import { applyTreeFieldVisibility, isFieldTextMatch } from '../fieldRows/FieldRow';
import { isObjectHidingUnselectedIn } from '../fieldRows/FieldScope';
import { describeNoFilteredFields, isFieldMarkerFilterMatch, readActiveMarkerFilterKinds } from '../fieldRows/FieldMarkerFilters';
import { RECIPE_COCKPIT_HIDE_UNSELECTED_FIELDS_LABEL, RECIPE_COCKPIT_NO_FILTERED_FIELDS_RECORD_TYPE_NAME, RECIPE_COCKPIT_NO_FILTERED_FIELDS_SEARCH_NAME } from '../../../RecipeCockpitFieldRowsConstants';
import { RECIPE_COCKPIT_OBJECT_TODOS_ONLY_LABEL } from '../../../RecipeCockpitRecordTypesConstants';
import { findObjectFieldSelection, isTreeFieldUnticked, occurrenceNicknameOf } from '../fieldRows/SelectionCascade';
import { drawRecordTypeFieldsToggle, isRecordTypeFieldsOnlyIn } from '../recordTypes/RecordTypeFieldsToggle';
import { applyRecordTypesFilter, setRecordTypesExpanded } from '../recordTypes/RecordTypesSection';
import { drawTodosToggle, isObjectTodosOnlyIn, isTodosOnlyIn } from '../recordTypes/TodosToggles';
import { applyTreecipesSearch } from './TreecipesSearch';
import { chooseTree, isHiddenByFavorites } from './TreePicker';
import { asNavigationObjectState, asNavigationTreeState } from './NavigationTypes';
import type { IFocusTree, INavigationObjectState, INavigationTreeState, ITreeObjectStateView, ITreeStateView, ScriptTreeState } from './NavigationTypes';
import { treeStates } from '../../shell/PanelRender';
import { pluralize } from '../../RecipeCockpitPanelShared';
import { savePanelPlace } from '../../shell/PanelPlace';
import { ensureTreeBodyBuilt, selectTreeTab } from '../card/TreeCardTabs';
import { setTreeObjectExpanded } from '../card/TreeObjectRow';
import { navigationState } from './NavigationState';
import { drawSearchScopeChecks, isSearchScopeOn } from './SearchScopes';

/*
    The Treecipe tab's own filter (its search, "Record type fields only", "TODOs only" and "Hide
    unselected"), how far a search may open rows, and the focus a reload or a link asks for (#256,
    #320, #354, #374, #477, #483). isFavoritesOnly is navigationState's, kept with the reader's
    place; the card, its tabs and rows are treecipe/card/'s.
*/

// THE TREECIPE TAB'S OWN SEARCH AND ITS TWO CHECKS, CLEARED SO A ROW THE READER ASKED TO SEE IS NOT HIDDEN BY THEM
export function clearStructureFilters(treeState: INavigationTreeState): void {

    treeState.searchTexts.treecipe = '';
    treeState.searchQueries.treecipe = '';
    treeState.isRecordTypeFieldsOnly = false;
    treeState.isTodosOnly = false;
    if (treeState.structureSearch) { treeState.structureSearch.inputElement.value = ''; }
    applyStructureFilter(treeState);

}

// A RELOAD THE HOST MADE AFTER A DATA SET WENT MISSING, OR A CREATE, RE-OPENS THE CARD AND TAB THE READER ACTED FROM
export function applyTreeFocus(focusTree: IFocusTree | null | undefined): boolean | undefined {

    if (!focusTree) { return; }

    const treeState = treeStates.find(function (candidateTreeState) { return candidateTreeState.tree.treeKey === focusTree.treeKey; });

    if (!treeState) { return; }

    // WHAT THE READER JUST ACTED ON IS CHOSEN IN THE DROPDOWN (#374), AND SHOWN EVEN WHEN IT IS NOT A FAVORITE;
    // TURNING THE FILTER OFF RUNS THE SECTION SEARCH AGAIN, SINCE IT SEARCHED THE FAVORITES ONLY
    if (isHiddenByFavorites(treeState)) {
        navigationState.isFavoritesOnly = false;
        applyTreecipesSearch();
    }
    chooseTree(treeState, false);

    selectTreeTab(treeState, focusTree.tab);

    // A FAILED INSERT'S "Open Troubleshooting" (#375) OPENS THE SUB-TAB ITS ERROR POINTS AT
    if (focusTree.tab === 'troubleshooting' && typeof focusTree.troubleshootingSubTab === 'string') {
        selectTroubleshootingSubTab(treeState, focusTree.troubleshootingSubTab, false);
        // A REMOVE OR A RESTORE (#391) RELOADS ONTO THE LIST IT WAS CLICKED IN
        if (focusTree.troubleshootingSubTab === 'todos' && focusTree.todosView !== undefined && RECIPE_COCKPIT_TODOS_VIEWS.indexOf(focusTree.todosView) !== -1) {
            treeState.todosView = focusTree.todosView;
            selectTodosView(treeState, focusTree.todosView, false);
        }
    }

    // A REGENERATE, AND "Change record types" (#196), RE-OPEN THE RECORD TYPES SECTION, SCROLLED TO THE OBJECT IT IS ABOUT
    if (!focusTree.recordTypes || typeof focusTree.recordTypes !== 'object') { return false; }

    setRecordTypesExpanded(treeState, true, false);
    savePanelPlace();

    const objectApiName = focusTree.recordTypes.objectApiName;
    const objectState = (treeState.recordTypeObjectStates || []).find(function (candidateState) { return candidateState.object.objectApiName === objectApiName; });
    if (!objectState || typeof objectState.element.scrollIntoView !== 'function') { return false; }

    // A SEARCH RESTORED FROM THE PLACE WOULD HIDE THE ROW THE READER ASKED TO SEE, SO IT IS CLEARED
    if (objectState.element.classList.contains('hidden') && treeState.searchQueries.treecipe) {
        treeState.searchTexts.treecipe = '';
        treeState.searchQueries.treecipe = '';
        if (treeState.structureSearch) { treeState.structureSearch.inputElement.value = ''; }
        applyStructureFilter(treeState);
        savePanelPlace();
    }

    objectState.element.scrollIntoView({ block: 'nearest' });
    return true;

}

// THE SAME FOCUS ON THE MODEL ALREADY DRAWN, SCROLLED TO THE CARD, SO NOTHING RELOADS
export function focusTreeInPlace(focusTree: unknown): void {

    if (!focusTree || typeof focusTree !== 'object' || typeof (focusTree as IFocusTree).treeKey !== 'string') { return; }

    const treeKey = (focusTree as IFocusTree).treeKey;
    const treeState = treeStates.find(function (candidateTreeState) { return candidateTreeState.tree.treeKey === treeKey; });
    if (!treeState) { return; }

    applyTreeFocus(focusTree as IFocusTree);
    savePanelPlace();
    if (typeof treeState.element.scrollIntoView === 'function') { treeState.element.scrollIntoView({ block: 'start' }); }

}

export function setTreeExpanded(treeState: INavigationTreeState, isExpanded: boolean, isAnimated?: boolean): void {

    if (isExpanded) { ensureTreeBodyBuilt(treeState); }
    setShownWithMotion(treeState.bodyElement, isExpanded, isAnimated === true);

    treeState.isExpanded = isExpanded;

}

/*
    What a search may open, under the RECIPE_COCKPIT_AUTO_EXPAND_* limits. Each search box
    spends its own budget, so a keystroke's cost is bounded by what it expands rather than by
    what it matches. A row with no match is closed.
*/
export function expandMatchesWithinBudget<RowState>(rowStates: RowState[], matchCountOf: (rowState: RowState) => number, rowCountOf: (rowState: RowState) => number,
                                                    setExpanded: (rowState: RowState, isExpanded: boolean) => void): void {

    let expandedObjectCount = 0;
    let expandedRowCount = 0;
    let isBudgetSpent = false;

    rowStates.forEach(function (rowState) {

        if (matchCountOf(rowState) === 0 || isBudgetSpent) {
            setExpanded(rowState, false);
            return;
        }

        const rowCount = rowCountOf(rowState);
        const fitsRowBudget = expandedObjectCount === 0 || expandedRowCount + rowCount <= RECIPE_COCKPIT_AUTO_EXPAND_ROW_BUDGET;

        if (expandedObjectCount >= RECIPE_COCKPIT_AUTO_EXPAND_OBJECT_LIMIT || !fitsRowBudget) {
            isBudgetSpent = true;
            setExpanded(rowState, false);
            return;
        }

        expandedObjectCount++;
        expandedRowCount += rowCount;
        setExpanded(rowState, true);

    });

}

/*
    The Treecipe tab's search and checks, over its own card only. An object with nothing matching
    is hidden, header included (#762), so the few that match are not buried; "No objects match"
    and the tab's count say a filter did it. A cleared search gives back every object, opened or
    closed as the reader left it.
*/
export function applyStructureFilter(treeStateView: ITreeStateView): void {

    const treeState = asNavigationTreeState(treeStateView);
    if (!treeState.structureSearch) { return; }

    drawRecordTypeFieldsToggle(treeState);
    drawTodosToggle(treeState);
    drawSearchScopeChecks(treeState);

    treeState.objectStates.forEach(function (treeObjectState) { filterTreeObjectRows(treeState, treeObjectState); });
    drawStructureMatchCount(treeState);

    applyRecordTypesFilter(treeState);

    if (!isStructureFilteredIn(treeState)) {
        treeState.objectStates.forEach(function (treeObjectState) { setTreeObjectExpanded(treeObjectState, treeObjectState.isExpandedByReader); });
        return;
    }

    expandMatchesWithinBudget(treeState.objectStates,
        function (treeObjectState) { return treeObjectState.matchingFieldCount + (treeObjectState.hasMatchingObjectTodos ? 1 : 0); },
        function (treeObjectState) { return treeObjectState.fieldStates.length; },
        setTreeObjectExpanded);

}

function isStructureFilteredIn(treeState: INavigationTreeState): boolean {
    return !!treeState.searchQueries.treecipe || isRecordTypeFieldsOnlyIn(treeState) || isTodosOnlyIn(treeState);
}

/*
    One object's rows and count under the card's filters and its own "TODOs only" (#477). The
    object's own filter calls this alone, never applyStructureFilter, so a click on one object
    neither folds nor opens any other.
*/
export function filterTreeObjectRows(treeStateView: ITreeStateView, treeObjectStateView: ITreeObjectStateView): void {

    const treeState = asNavigationTreeState(treeStateView);
    const treeObjectState = asNavigationObjectState(treeObjectStateView);
    const searchQuery = treeState.searchQueries.treecipe;
    // "Record type fields only" (#320) NARROWS WHAT THE SEARCH MATCHES: A FIELD SHOWS ONLY IF IT PASSES BOTH
    const isRecordTypeFieldsOnly = isRecordTypeFieldsOnlyIn(treeState);
    // "TODOs only" (#354), THE CARD'S OR THE OBJECT'S OWN, NARROWS THE SAME WAY, AND AN OBJECT'S OWN TODOS COUNT AS A MATCH SO IT STILL OPENS
    const isObjectTodosOnly = isTodosOnlyIn(treeState) || isObjectTodosOnlyIn(treeObjectState);
    // "Hide unselected" (#483) IS THE OBJECT'S OWN AND NARROWS THE SAME WAY
    const isHidingUnselected = isObjectHidingUnselectedIn(treeObjectState);
    // Required, VR AND Formula (#747) WIDEN EACH OTHER; WHAT THEY SHOW IS THEN NARROWED LIKE ANY OTHER ROW
    const activeMarkerFilterKinds = readActiveMarkerFilterKinds(treeObjectState);
    const isMarkerFiltered = activeMarkerFilterKinds.length > 0;
    const isObjectFiltered = !!searchQuery || isRecordTypeFieldsOnly || isObjectTodosOnly || isHidingUnselected || isMarkerFiltered;
    // Field, Object AND Faker (#762) SAY WHAT THE SEARCH READS; A NAME MATCH SHOWS EVERY FIELD OF ITS OBJECT
    const searchScopes = { isFieldOn: isSearchScopeOn(treeState, 'field'), isFakerOn: isSearchScopeOn(treeState, 'faker') };
    const isObjectNameMatch = !searchQuery
        || ( isSearchScopeOn(treeState, 'object') && (treeObjectState.objectSearchText.indexOf(searchQuery) !== -1 || treeObjectState.friendSearchText.indexOf(searchQuery) !== -1) );
    let objectMatchingFieldCount = 0;
    let selectedFieldCount = 0;
    // WHAT THE CARD'S SEARCH AND CHECKS ALONE MATCH, BEFORE THE OBJECT'S OWN FILTERS NARROW IT: THIS DECIDES WHETHER THE OBJECT IS HIDDEN (#762)
    const isCardTodosOnly = isTodosOnlyIn(treeState);
    let cardMatchingFieldCount = 0;
    const objectFieldSelection = isHidingUnselected ? findObjectFieldSelection(treeObjectState.tree, treeObjectState.object.objectApiName, occurrenceNicknameOf(treeObjectState.object)) : null;

    treeObjectState.fieldStates.forEach(function (fieldState) {
        const isSelected = !isHidingUnselected || !fieldState.field.lineNumber || !isTreeFieldUnticked(objectFieldSelection, fieldState.field.fieldApiName);
        if (isSelected) { selectedFieldCount++; }
        const isCardMatch = (!isRecordTypeFieldsOnly || fieldState.recordTypeDeveloperNames !== null)
            && (!isCardTodosOnly || fieldState.todos.length > 0)
            && (isObjectNameMatch || isFieldTextMatch(fieldState, searchQuery, searchScopes));
        if (isCardMatch) { cardMatchingFieldCount++; }
        fieldState.isMatch = isCardMatch
            && isSelected
            && isFieldMarkerFilterMatch(activeMarkerFilterKinds, fieldState.field)
            && (!isObjectTodosOnly || fieldState.todos.length > 0);
        if (fieldState.isMatch) { objectMatchingFieldCount++; }
        applyTreeFieldVisibility(fieldState);
    });

    const objectFieldCount = treeObjectState.fieldStates.length;
    const hasMatchingObjectTodos = isObjectTodosOnly && !isRecordTypeFieldsOnly && isObjectNameMatch && treeObjectState.objectTodos.length > 0;
    treeObjectState.matchingFieldCount = objectMatchingFieldCount;
    treeObjectState.hasMatchingObjectTodos = hasMatchingObjectTodos;
    treeObjectState.isFilteredByStructure = isObjectFiltered;

    /*
        Hidden only by the CARD's search and checks, counted before the object's own filters. An
        object its own Hide unselected, TODOs only, Required, VR or Formula leaves empty stays,
        search on or off: their switches are in its body, so hiding it would leave no way to turn
        them off.
    */
    const isCardFiltered = !!searchQuery || isRecordTypeFieldsOnly || isCardTodosOnly;
    const hasCardMatchingObjectTodos = isCardTodosOnly && !isRecordTypeFieldsOnly && isObjectNameMatch && treeObjectState.objectTodos.length > 0;
    const isKeptByNameAlone = !!searchQuery && isObjectNameMatch && !isRecordTypeFieldsOnly && !isCardTodosOnly;
    treeObjectState.isHiddenByStructure = isCardFiltered && cardMatchingFieldCount === 0 && !hasCardMatchingObjectTodos && !isKeptByNameAlone;
    setShown(treeObjectState.element, !treeObjectState.isHiddenByStructure);

    drawMarkerFilterEmptyNote(treeObjectState, isMarkerFiltered && objectMatchingFieldCount === 0 && !hasMatchingObjectTodos && objectFieldCount > 0, [
        { isOn: isHidingUnselected, label: RECIPE_COCKPIT_HIDE_UNSELECTED_FIELDS_LABEL },
        { isOn: isObjectTodosOnly, label: RECIPE_COCKPIT_OBJECT_TODOS_ONLY_LABEL },
        { isOn: isRecordTypeFieldsOnly, label: RECIPE_COCKPIT_NO_FILTERED_FIELDS_RECORD_TYPE_NAME },
        { isOn: !!searchQuery && !isObjectNameMatch, label: RECIPE_COCKPIT_NO_FILTERED_FIELDS_SEARCH_NAME }
    ]);

    if (!isObjectFiltered || (isObjectNameMatch && !isRecordTypeFieldsOnly && !isObjectTodosOnly && !isHidingUnselected && !isMarkerFiltered)) {
        treeObjectState.countElement.textContent = pluralize(objectFieldCount, 'field', 'fields');
    } else if (isObjectTodosOnly && treeObjectState.todoCount === 0) {
        treeObjectState.countElement.textContent = 'no TODOs';
    } else if (isObjectTodosOnly && !searchQuery && !isRecordTypeFieldsOnly && !isMarkerFiltered) {
        treeObjectState.countElement.textContent = pluralize(treeObjectState.todoCount, 'TODO', 'TODOs');
    } else if (objectMatchingFieldCount > 0) {
        treeObjectState.countElement.textContent = objectMatchingFieldCount + ' of ' + pluralize(objectFieldCount, 'field', 'fields');
    } else if (isRecordTypeFieldsOnly && treeObjectState.recordTypeFieldCount === 0) {
        treeObjectState.countElement.textContent = 'no record type fields';
    } else if (hasMatchingObjectTodos) {
        treeObjectState.countElement.textContent = pluralize(treeObjectState.objectTodos.length, 'TODO', 'TODOs') + ' on the object';
    } else if (isHidingUnselected && selectedFieldCount === 0) {
        treeObjectState.countElement.textContent = 'no selected fields';
    } else {
        treeObjectState.countElement.textContent = 'no matching fields';
    }

}

// AN EMPTY BODY UNDER Required, VR OR Formula (#747) SAYS WHICH FILTERS LEFT NO ROW, NAMING ONLY THOSE THAT ARE ON
function drawMarkerFilterEmptyNote(treeObjectState: INavigationObjectState, isShown: boolean, narrowingFilters: Array<{ isOn: boolean; label: string }>): void {

    const noteElement = treeObjectState.markerFilterEmptyNoteElement;
    if (!noteElement) { return; }

    noteElement.textContent = isShown
        ? describeNoFilteredFields(treeObjectState, narrowingFilters.filter(narrowingFilter => narrowingFilter.isOn).map(narrowingFilter => narrowingFilter.label))
        : '';
    if (isShown) { noteElement.classList.remove('hidden'); } else { noteElement.classList.add('hidden'); }

}

// THE TAB'S COUNT: "N of M fields" WHENEVER ANY FILTER, A CARD'S OR ONE OBJECT'S OWN, HIDES A ROW; AND "No objects match" WHEN EVERY OBJECT IS HIDDEN (#762)
export function drawStructureMatchCount(treeStateView: ITreeStateView): void {

    const treeState = asNavigationTreeState(treeStateView);
    let totalFieldCount = 0;
    let matchingFieldCount = 0;
    let isAnyObjectFiltered = false;

    treeState.objectStates.forEach(function (treeObjectState) {
        totalFieldCount += treeObjectState.fieldStates.length;
        matchingFieldCount += treeObjectState.matchingFieldCount;
        if (treeObjectState.isFilteredByStructure) { isAnyObjectFiltered = true; }
    });

    if (treeState.noObjectsMatchElement) {
        setShown(treeState.noObjectsMatchElement, treeState.objectStates.every(function (treeObjectState) { return treeObjectState.isHiddenByStructure === true; }));
    }

    ( treeState.structureSearch as NonNullable<INavigationTreeState['structureSearch']> ).matchCountElement.textContent = !isAnyObjectFiltered
        ? pluralize(totalFieldCount, 'field', 'fields')
        : matchingFieldCount > 0 ? matchingFieldCount + ' of ' + pluralize(totalFieldCount, 'field', 'fields') : 'no matches';

}

export function buildTreeObjectKey(treeKey: string, objectApiName: string): string {
    return treeKey + '\n' + objectApiName;
}
