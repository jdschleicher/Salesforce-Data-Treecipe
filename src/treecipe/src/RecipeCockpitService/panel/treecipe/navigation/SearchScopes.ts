import { createButton, createElement } from '../../../../CockpitKit/panel/CockpitPanelElements';
import { RECIPE_COCKPIT_LAST_SEARCH_SCOPE_NOTE, RECIPE_COCKPIT_SEARCH_SCOPES, RECIPE_COCKPIT_SEARCH_SCOPES_GROUP_LABEL } from '../../../RecipeCockpitNavigationConstants';
import type { RecipeCockpitSearchScope } from '../../../RecipeCockpitNavigationConstants';
import { displayTitleOf } from './TreePicker';
import type { INavigationTreeState, ISearchScopeCheck } from './NavigationTypes';

/*
    Field, Object and Faker (#762): the three boxes at the end of the Treecipe tab's search box
    that say what the search reads. Per card and panel-only, kept in the reader's place as the
    boxes that are UNTICKED, so a card nobody touched saves nothing and reads as all three.
*/

export function isSearchScopeOn(treeState: INavigationTreeState, searchScope: RecipeCockpitSearchScope): boolean {
    return (treeState.uncheckedSearchScopes || []).indexOf(searchScope) === -1;
}

export function buildSearchScopeChecks(treeState: INavigationTreeState, onChange: () => void): HTMLElement {

    const groupElement = createElement('span', 'tabSearchScopes');
    groupElement.setAttribute('role', 'group');
    groupElement.setAttribute('aria-label', RECIPE_COCKPIT_SEARCH_SCOPES_GROUP_LABEL + ' (' + displayTitleOf(treeState.tree) + ')');

    treeState.searchScopeChecks = RECIPE_COCKPIT_SEARCH_SCOPES.map(function (searchScope): ISearchScopeCheck {

        const checkElement = createElement('span', 'treeRecordTypeFieldsCheck tabSearchScope');
        const toggleElement = createButton('check', 'treeFieldInclude tabSearchScopeToggle');
        const labelElement = createElement('span', 'treeRecordTypeFieldsLabel', searchScope.label);
        const toggleScope = function () {
            const isOn = isSearchScopeOn(treeState, searchScope.scope);
            const uncheckedSearchScopes = (treeState.uncheckedSearchScopes || []).filter(function (scope) { return scope !== searchScope.scope; });
            if (isOn) { uncheckedSearchScopes.push(searchScope.scope); }
            // THE LAST TICKED BOX STAYS TICKED
            if (uncheckedSearchScopes.length === RECIPE_COCKPIT_SEARCH_SCOPES.length) { return; }
            treeState.uncheckedSearchScopes = uncheckedSearchScopes;
            onChange();
        };

        toggleElement.setAttribute('role', 'checkbox');
        toggleElement.setAttribute('aria-label', searchScope.label + ' (' + displayTitleOf(treeState.tree) + ')');
        toggleElement.addEventListener('click', toggleScope);
        labelElement.addEventListener('click', toggleScope);
        checkElement.appendChild(toggleElement);
        checkElement.appendChild(labelElement);
        groupElement.appendChild(checkElement);

        return { scope: searchScope.scope, title: searchScope.title, toggleElement: toggleElement, labelElement: labelElement };

    });

    drawSearchScopeChecks(treeState);
    return groupElement;

}

export function drawSearchScopeChecks(treeState: INavigationTreeState): void {

    const searchScopeChecks = treeState.searchScopeChecks || [];
    const tickedCount = searchScopeChecks.filter(function (scopeCheck) { return isSearchScopeOn(treeState, scopeCheck.scope); }).length;

    searchScopeChecks.forEach(function (scopeCheck) {
        const isOn = isSearchScopeOn(treeState, scopeCheck.scope);
        const title = isOn && tickedCount === 1 ? RECIPE_COCKPIT_LAST_SEARCH_SCOPE_NOTE : scopeCheck.title;
        scopeCheck.toggleElement.textContent = isOn ? '✓' : '';
        scopeCheck.toggleElement.setAttribute('aria-checked', isOn ? 'true' : 'false');
        // THE LAST TICKED BOX DOES NOTHING WHEN CLICKED, AND SAYS SO TO A SCREEN READER TOO
        if (isOn && tickedCount === 1) { scopeCheck.toggleElement.setAttribute('aria-disabled', 'true'); } else { scopeCheck.toggleElement.removeAttribute('aria-disabled'); }
        scopeCheck.toggleElement.setAttribute('title', title);
        scopeCheck.labelElement.setAttribute('title', title);
    });

}
