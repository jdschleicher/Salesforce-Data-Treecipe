import * as path from 'path';

jest.mock('vscode', () => ({}), { virtual: true });

import { RECIPE_COCKPIT_LAST_SEARCH_SCOPE_NOTE, RECIPE_COCKPIT_NO_OBJECTS_MATCH_NOTE, RECIPE_COCKPIT_SEARCH_SCOPES } from '../RecipeCockpitNavigationConstants';
import { RECIPE_COCKPIT_PANEL_PLACE_VERSION } from '../RecipeCockpitShellConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { RecipeCockpitPanelPlace } from '../RecipeCockpitPanelPlace';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #762: an object with nothing matching the card's search or checks is hidden, header included,
    and the search box's Field, Object and Faker boxes say what the search reads. The tree
    workspace's Account card holds Account (Rating__c, Sub_Rating__c, a Name of fake.Company),
    Contact (LastName, AccountId) and OtherChildObject__c (Score__c, Ratio__c, Contact__c).
*/

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const TREE_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const VALIDATION_RULE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'validationRuleWorkspace');
const SNOWFAKERY_RUN_FOLDER_NAME = 'recipe-2026-10-01T08-00-00';

const loadRun = (workspaceRoot: string, runFolderName: string): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes')),
    workspaceRoot,
    runFolderName
).recipeViewModel;

const loadTreeRecipe = () => loadRun(TREE_WORKSPACE_ROOT, TREE_RUN_FOLDER_NAME);

type Panel = ReturnType<typeof runPanelScript>;

const drawRecipe = (recipe: IRecipeCockpitRecipeViewModel = loadTreeRecipe(), savedState?: any): Panel => {
    const panel = runPanelScript(savedState ? { savedState } : {});
    panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 3 });
    panel.expandAllTrees();
    return panel;
};

const structureOf = (panel: Panel, treeCard: any) => panel.tabPanelOf(treeCard, 'treeStructure');
const matchCountOf = (panel: Panel, treeCard: any) => panel.findAll(structureOf(panel, treeCard), 'tabMatchCount')[0].textContent;
const noObjectsNoteOf = (panel: Panel, treeCard: any) => panel.findAll(structureOf(panel, treeCard), 'treeNoObjectsMatch')[0];
const objectNamed = (panel: Panel, treeCard: any, objectApiName: string) => panel.findAll(treeCard, 'treeObject').find((objectElement: any) => panel.objectNameOf(objectElement) === objectApiName);
const shownObjectNamesOf = (panel: Panel, treeCard: any) => panel.findAll(treeCard, 'treeObject')
    .filter((objectElement: any) => !panel.isHidden(objectElement))
    .map((objectElement: any) => panel.objectNameOf(objectElement));
const isObjectExpanded = (panel: Panel, objectElement: any) => !panel.isHidden(panel.objectBodyOf(objectElement));
const scopeBoxOf = (panel: Panel, treeCard: any, scopeLabel: string) => panel.findAll(structureOf(panel, treeCard), 'tabSearchScopeToggle')
    .find((toggleElement: any) => String(toggleElement.attributes['aria-label']).indexOf(scopeLabel + ' (') === 0);
const tickedScopesOf = (panel: Panel, treeCard: any) => RECIPE_COCKPIT_SEARCH_SCOPES
    .filter(searchScope => scopeBoxOf(panel, treeCard, searchScope.label).attributes['aria-checked'] === 'true')
    .map(searchScope => searchScope.label);
const tickOnly = (panel: Panel, treeCard: any, scopeLabel: string) => RECIPE_COCKPIT_SEARCH_SCOPES
    .filter(searchScope => searchScope.label !== scopeLabel)
    .forEach(searchScope => scopeBoxOf(panel, treeCard, searchScope.label).dispatch('click'));
const savedTreeOf = (panel: Panel) => (panel.savedState()?.trees ?? []).find((savedTree: any) => savedTree.treeKey === ACCOUNT_TREE_KEY);

const savedPlaceWith = (treePlace: Record<string, unknown>) => ({
    version: RECIPE_COCKPIT_PANEL_PLACE_VERSION,
    runFolderName: TREE_RUN_FOLDER_NAME,
    isOrgPickerInUse: false,
    isFavoritesOnly: false,
    scrollY: 0,
    trees: [{ treeKey: ACCOUNT_TREE_KEY, isExpanded: true, selectedTab: 'treecipe', searchQueries: { treecipe: '', datasets: '' }, expandedObjectKeys: [], openPicklistKeys: [], ...treePlace }]
});

describe('RecipeCockpitService, objects hidden by the Treecipe tab\'s search and checks (#762)', () => {

    it('hides an object with no matching field, header included, and keeps the ones that match', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];

        panel.typeIntoFilter('rating', accountCard);

        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Account']);
        expect(panel.visibleFieldNamesOf(objectNamed(panel, accountCard, 'Account'))).toEqual(['Rating__c', 'Sub_Rating__c']);
        expect(panel.isHidden(noObjectsNoteOf(panel, accountCard))).toBe(true);
        expect(matchCountOf(panel, accountCard)).toBe('2 of 13 fields');

    });

    it('keeps an object the search names, with all of its fields', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];

        panel.typeIntoFilter('contact', accountCard);

        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Contact', 'OtherChildObject__c']);
        expect(panel.visibleFieldNamesOf(objectNamed(panel, accountCard, 'Contact'))).toEqual(['LastName', 'AccountId']);
        expect(panel.visibleFieldNamesOf(objectNamed(panel, accountCard, 'OtherChildObject__c'))).toEqual(['Contact__c']);

    });

    it('says "No objects match" once when nothing in the card matches, and the count still reads "no matches"', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];

        panel.typeIntoFilter('nothing like it', accountCard);

        expect(shownObjectNamesOf(panel, accountCard)).toEqual([]);
        expect(panel.findAll(structureOf(panel, accountCard), 'treeNoObjectsMatch')).toHaveLength(1);
        expect(panel.isHidden(noObjectsNoteOf(panel, accountCard))).toBe(false);
        expect(noObjectsNoteOf(panel, accountCard).textContent).toBe(RECIPE_COCKPIT_NO_OBJECTS_MATCH_NOTE);
        expect(matchCountOf(panel, accountCard)).toBe('no matches');

    });

    it('brings every object back when the search is cleared, each opened or closed as the reader left it', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];
        panel.expandObject(objectNamed(panel, accountCard, 'Contact'));

        panel.typeIntoFilter('rating', accountCard);
        expect(isObjectExpanded(panel, objectNamed(panel, accountCard, 'Account'))).toBe(true);

        panel.typeIntoFilter('', accountCard);

        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
        expect(isObjectExpanded(panel, objectNamed(panel, accountCard, 'Account'))).toBe(false);
        expect(isObjectExpanded(panel, objectNamed(panel, accountCard, 'Contact'))).toBe(true);
        expect(isObjectExpanded(panel, objectNamed(panel, accountCard, 'OtherChildObject__c'))).toBe(false);
        expect(panel.isHidden(noObjectsNoteOf(panel, accountCard))).toBe(true);

    });

    it('under the card\'s "TODOs only", keeps an object whose only TODOs are on the object and hides one with none', () => {

        const panel = drawRecipe(loadRun(VALIDATION_RULE_WORKSPACE_ROOT, SNOWFAKERY_RUN_FOLDER_NAME));
        const card = panel.treeCards()[0];
        const objectElements = panel.findAll(card, 'treeObject');

        panel.findAll(structureOf(panel, card), 'treeTodosToggle')[0].dispatch('click');

        expect(panel.isHidden(objectNamed(panel, card, 'Gadget__c'))).toBe(false);
        objectElements.forEach((objectElement: any) => {
            expect(panel.isHidden(objectElement)).toBe(panel.objectCountOf(objectElement) === 'no TODOs');
        });

        panel.findAll(structureOf(panel, card), 'treeTodosToggle')[0].dispatch('click');
        expect(objectElements.some((objectElement: any) => panel.isHidden(objectElement))).toBe(false);

    });

    it('never hides an object for another object\'s own "TODOs only"', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];
        const contact = objectNamed(panel, accountCard, 'Contact');
        panel.expandObject(contact);

        panel.findAll(contact, 'treeObjectTodosToggle')[0].dispatch('click');

        expect(panel.visibleFieldNamesOf(contact)).toEqual(['AccountId']);
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

    });

    it('keeps an object its own "TODOs only" leaves empty while a search is on, switch included, whichever came first', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];
        const contact = objectNamed(panel, accountCard, 'Contact');

        panel.typeIntoFilter('lastname', accountCard);
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Contact']);
        panel.findAll(contact, 'treeObjectTodosToggle')[0].dispatch('click');

        expect(panel.visibleFieldNamesOf(contact)).toEqual([]);
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Contact']);
        expect(panel.isHidden(noObjectsNoteOf(panel, accountCard))).toBe(true);

        panel.typeIntoFilter('', accountCard);
        panel.typeIntoFilter('lastname', accountCard);
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Contact']);

        panel.findAll(contact, 'treeObjectTodosToggle')[0].dispatch('click');
        expect(panel.visibleFieldNamesOf(contact)).toEqual(['LastName']);

    });

    it('clears the card\'s search when a Treecipes search result opens an object it hides', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];
        panel.typeIntoFilter('rating', accountCard);
        expect(panel.isHidden(objectNamed(panel, accountCard, 'Contact'))).toBe(true);

        panel.typeIntoTreecipesSearch('Contact');
        const contactResult = panel.findAll(panel.cockpitBodyElement, 'treecipesResult')
            .find((resultElement: any) => panel.findAll(resultElement, 'treecipesResultText')[0].textContent === 'Contact');
        contactResult.dispatch('click');

        expect(panel.isHidden(objectNamed(panel, accountCard, 'Contact'))).toBe(false);
        expect(isObjectExpanded(panel, objectNamed(panel, accountCard, 'Contact'))).toBe(true);
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

    });

    it('shows a nested friend that matches on its own when the object it is nested under is hidden', () => {

        const recipe = loadTreeRecipe();
        const account = recipe.objects.find(objectViewModel => objectViewModel.objectApiName === 'Account');
        account.nickname = 'Account_NickName';
        account.iterations = [{
            nickname: 'Account_child_NickName',
            lineNumber: 30,
            parentObjectApiName: 'Account',
            parentNickname: 'Account_NickName',
            fields: [{ fieldApiName: 'Phone', lineNumber: 31, recipeValue: '${{fake.PhoneNumber}}' }]
        }] as any;
        const accountTree = recipe.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY);
        const accountTreeObject = accountTree.objects.find(treeObject => treeObject.objectApiName === 'Account');
        accountTree.objects.splice(1, 0, { ...accountTreeObject, iterationNickname: 'Account_child_NickName' });

        const panel = drawRecipe(recipe);
        const accountCard = panel.treeCards()[0];
        tickOnly(panel, accountCard, 'Faker');
        panel.typeIntoFilter('phonenumber', accountCard);

        const [firstAccount, nestedAccount] = panel.findAll(accountCard, 'treeObject');
        expect(panel.isHidden(firstAccount)).toBe(true);
        expect(panel.isHidden(nestedAccount)).toBe(false);
        expect(panel.visibleFieldNamesOf(nestedAccount)).toEqual(['Phone']);

    });

});

describe('RecipeCockpitService, the Treecipe search\'s Field, Object and Faker boxes (#762)', () => {

    it('draws the three boxes at the end of the search box, before its count, all ticked', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];
        const searchElement = panel.findAll(structureOf(panel, accountCard), 'tabSearch')[0];

        expect(searchElement.children.map((childElement: any) => childElement.className)).toEqual(['tabSearchField', 'tabSearchScopes', 'tabMatchCount muted']);
        expect(panel.findAll(searchElement, 'treeRecordTypeFieldsLabel').map((labelElement: any) => labelElement.textContent)).toEqual(['Field', 'Object', 'Faker']);
        expect(tickedScopesOf(panel, accountCard)).toEqual(['Field', 'Object', 'Faker']);
        expect(panel.savedState() ?? {}).not.toHaveProperty('trees.0.uncheckedSearchScopes');

    });

    it.each([
        ['Field', 'contact', ['OtherChildObject__c'], 'the Contact__c field, and not the object named Contact'],
        ['Field', 'random_number', [], 'no field name: the faker expressions are not read'],
        ['Object', 'contact', ['Contact'], 'the object named Contact, and not the Contact__c field'],
        ['Object', 'rating', [], 'no object name: the fields are not read'],
        ['Faker', 'fake.company', ['Account'], 'the Name whose recipe value is fake.Company'],
        ['Faker', 'contact', [], 'no recipe value: object and field names are not read']
    ])('with only %s ticked, "%s" shows %j: %s', (scopeLabel, searchText, expectedObjectNames) => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];

        tickOnly(panel, accountCard, scopeLabel);
        panel.typeIntoFilter(searchText, accountCard);

        expect(tickedScopesOf(panel, accountCard)).toEqual([scopeLabel]);
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(expectedObjectNames);

    });

    it('with only Faker ticked, shows only the fields whose recipe value holds the text', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];

        tickOnly(panel, accountCard, 'Faker');
        panel.typeIntoFilter('random_number', accountCard);

        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Account', 'OtherChildObject__c']);
        expect(panel.visibleFieldNamesOf(objectNamed(panel, accountCard, 'Account'))).toEqual(['Annual_Budget__c']);
        expect(panel.visibleFieldNamesOf(objectNamed(panel, accountCard, 'OtherChildObject__c'))).toEqual(['Score__c', 'Ratio__c']);

    });

    it('filters again when a box changes, without typing', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];
        panel.typeIntoFilter('contact', accountCard);

        scopeBoxOf(panel, accountCard, 'Object').dispatch('click');
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['OtherChildObject__c']);

        scopeBoxOf(panel, accountCard, 'Object').dispatch('click');
        expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Contact', 'OtherChildObject__c']);

    });

    it('keeps the last ticked box ticked, and says why on it', () => {

        const panel = drawRecipe();
        const accountCard = panel.treeCards()[0];
        tickOnly(panel, accountCard, 'Faker');

        scopeBoxOf(panel, accountCard, 'Faker').dispatch('click');

        expect(tickedScopesOf(panel, accountCard)).toEqual(['Faker']);
        expect(scopeBoxOf(panel, accountCard, 'Faker').attributes.title).toBe(RECIPE_COCKPIT_LAST_SEARCH_SCOPE_NOTE);
        expect(scopeBoxOf(panel, accountCard, 'Faker').attributes['aria-disabled']).toBe('true');
        expect(scopeBoxOf(panel, accountCard, 'Field').attributes).not.toHaveProperty('aria-disabled');
        expect(scopeBoxOf(panel, accountCard, 'Field').attributes.title).not.toBe(RECIPE_COCKPIT_LAST_SEARCH_SCOPE_NOTE);

    });

    describe('in the reader\'s place', () => {

        it('saves the unticked boxes on the card, and drops them once every box is ticked again', () => {

            const panel = drawRecipe();
            const accountCard = panel.treeCards()[0];

            scopeBoxOf(panel, accountCard, 'Object').dispatch('click');
            expect(savedTreeOf(panel).uncheckedSearchScopes).toEqual(['object']);

            scopeBoxOf(panel, accountCard, 'Object').dispatch('click');
            expect(savedTreeOf(panel) ?? {}).not.toHaveProperty('uncheckedSearchScopes');

        });

        it('restores the boxes and applies them to the restored search', () => {

            const panel = drawRecipe(loadTreeRecipe(), savedPlaceWith({ searchQueries: { treecipe: 'contact', datasets: '' }, uncheckedSearchScopes: ['field', 'faker'] }));
            const accountCard = panel.treeCards()[0];

            expect(tickedScopesOf(panel, accountCard)).toEqual(['Object']);
            expect(shownObjectNamesOf(panel, accountCard)).toEqual(['Contact']);

        });

        it.each([
            ['one known box', ['object'], ['object']],
            ['boxes out of order', ['faker', 'field'], ['field', 'faker']],
            ['an unknown box', ['object', 'label'], ['object']],
            ['a box named twice', ['faker', 'faker'], ['faker']],
            ['all three boxes', ['field', 'object', 'faker'], undefined],
            ['no box', [], undefined],
            ['a name in place of the list', 'object', undefined],
            ['non-names', [7, null, {}], undefined]
        ])('the host keeps uncheckedSearchScopes with %s as known boxes, never all three', (unusedCase, storedScopes, expectedScopes) => {

            const normalizedTree = RecipeCockpitPanelPlace.normalize(savedPlaceWith({ uncheckedSearchScopes: storedScopes }))?.trees[0];

            expect(normalizedTree?.uncheckedSearchScopes).toEqual(expectedScopes);

        });

        it('reads a place that unticks all three as all three ticked', () => {

            const panel = drawRecipe(loadTreeRecipe(), savedPlaceWith({ uncheckedSearchScopes: ['field', 'object', 'faker'] }));

            expect(tickedScopesOf(panel, panel.treeCards()[0])).toEqual(['Field', 'Object', 'Faker']);

        });

    });

});
