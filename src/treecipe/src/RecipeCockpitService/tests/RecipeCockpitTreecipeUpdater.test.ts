import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: {
        workspaceFolders: undefined,
        getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }),
        fs: { readDirectory: jest.fn(), readFile: jest.fn() }
    },
    env: { openExternal: jest.fn() },
    window: {
        createWebviewPanel: jest.fn(),
        createQuickPick: jest.fn(),
        withProgress: jest.fn(),
        showWarningMessage: jest.fn(),
        showInformationMessage: jest.fn(),
        showErrorMessage: jest.fn(),
        showQuickPick: jest.fn(),
        createOutputChannel: jest.fn(),
        createStatusBarItem: jest.fn().mockImplementation(() => ({ text: '', show: jest.fn(), dispose: jest.fn() }))
    },
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ProgressLocation: { Notification: 15, Window: 10 },
    ConfigurationTarget: { Workspace: 2 },
    FileType: { Directory: 2, File: 1, SymbolicLink: 64 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }), parse: (uriValue: string) => ({ toString: () => uriValue }) }
}), { virtual: true });

jest.mock('@salesforce/core', () => ({
    AuthInfo: { listAllAuthorizations: jest.fn() },
    StateAggregator: { clearInstance: jest.fn() },
    Org: { create: jest.fn() }
}));

jest.mock('child_process', () => ({ execFile: jest.fn(), exec: jest.fn() }));

import { RecipeCockpitService } from '../RecipeCockpitService';
import { RECIPE_COCKPIT_FIXED_VALUE_DEPENDENT_REASON_PREFIX } from '../RecipeCockpitFieldRowsConstants';
import {
    RECIPE_COCKPIT_OPTIONAL_SEARCH_TABS,
    RECIPE_COCKPIT_PANEL_PLACE_VERSION,
    RECIPE_COCKPIT_TREE_TABS,
    RECIPE_COCKPIT_UPDATER_TAB_LABEL
} from '../RecipeCockpitShellConstants';
import {
    RECIPE_COCKPIT_UPDATER_CHANGE_PARENT_TITLE,
    RECIPE_COCKPIT_UPDATER_NO_ROWS_MARKED,
    RECIPE_COCKPIT_UPDATER_NO_RECORDS_LOADED_REASON,
    RECIPE_COCKPIT_UPDATER_RECORD_TYPE_REASON,
    RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON,
    RECIPE_COCKPIT_UPDATER_PARENT_STEP_HEADING,
    RECIPE_COCKPIT_UPDATER_PARENT_WHERE_PLACEHOLDER,
    RECIPE_COCKPIT_UPDATER_RETRIEVE_METADATA_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NO_RECORDS_LOADED_NOTE,
    RECIPE_COCKPIT_UPDATER_RETRIEVE_METADATA_TITLE,
    RECIPE_COCKPIT_UPDATER_SEARCH_PLACEHOLDER,
    RECIPE_COCKPIT_UPDATER_STRUCTURE_STEP_HEADING_PREFIX
} from '../RecipeCockpitAdapterConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitPanelPlace } from '../RecipeCockpitPanelPlace';
import { RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH } from '../RecipeCockpitTreeUpdaterQuery';
import { RECIPE_COCKPIT_UPDATER_NO_OBJECTS_MATCH_NOTE } from '../RecipeCockpitNavigationConstants';
import { IPanelScriptOptions, runPanelScript } from './RecipeCockpitPanelHarness';

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const TREE_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';

type Panel = ReturnType<typeof runPanelScript>;

const loadTreeRecipe = () => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, TREE_RUN_FOLDER_NAME).recipeViewModel;
};

const drawRecipe = (recipe: any, panelScriptOptions: IPanelScriptOptions = {}) => {
    const panel = runPanelScript(panelScriptOptions);
    panel.postToPanel({ command: 'recipeData', recipe: recipe, renderSequence: 1 });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    return panel;
};

const accountCardOf = (panel: Panel) => panel.treeCards()
    .find((treeCard: any) => panel.findAll(treeCard, 'treeObjectName').some((nameElement: any) => nameElement.textContent.includes('OtherChildObject__c')));

const updaterPanelOf = (panel: Panel, treeCard: any) => panel.findAll(treeCard, 'treeUpdater')[0];

const updaterObjectsOf = (panel: Panel, treeCard: any) => panel.findAll(updaterPanelOf(panel, treeCard), 'updaterObject');

const updaterObjectNamed = (panel: Panel, treeCard: any, objectApiName: string) => updaterObjectsOf(panel, treeCard)
    .find((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent === objectApiName);

const expandUpdaterObject = (panel: Panel, objectElement: any) => panel.findAll(objectElement.children[0], 'updaterObjectToggle')[0].dispatch('click');

const chooseBoxOf = (panel: Panel, rowElement: any) => panel.findAll(rowElement, 'updaterFieldChoose')[0];

// AN OBJECT BELOW THE PARENT LISTS ITS FIELDS ONLY IN ITS Generate new records VIEW (#829)
const openGenerateView = (panel: Panel, objectElement: any) => {
    panel.findAll(objectElement.children[0], 'updaterObjectNewRecords')[0].dispatch('click');
    return panel.findAll(objectElement, 'updaterObjectView-new')[0];
};

const generateRowNamed = (panel: Panel, generateView: any, fieldApiName: string) => panel.findAll(generateView, 'updaterNewRecordsField')
    .filter((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName).pop();

const modelOf = (recipe: any, objectApiName: string): any => recipe.objects.find((object: any) => object.objectApiName === objectApiName);

const openUpdaterOn = (recipe: any) => {
    const panel = drawRecipe(recipe);
    const accountCard = accountCardOf(panel);
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    return { panel, accountCard };
};

const commandsOf = (panel: Panel) => panel.postedHostMessages.map((hostMessage: any) => hostMessage.command);

const openUpdater = (panelScriptOptions: IPanelScriptOptions = {}) => {
    const panel = drawRecipe(loadTreeRecipe(), panelScriptOptions);
    const accountCard = accountCardOf(panel);
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    return { panel, accountCard };
};

describe('RecipeCockpitService, the Treecipe Adapter tab (#415)', () => {

    describe('the tab', () => {

        it('is a tab a saved place can name, keeping its search only when there is one', () => {

            expect(RECIPE_COCKPIT_TREE_TABS).toEqual(['treecipe', 'datasets', 'troubleshooting', 'query', 'updater', 'branches']);
            expect(RECIPE_COCKPIT_OPTIONAL_SEARCH_TABS).toContain('updater');

        });

        it('is drawn after Query on a card with a folder, and builds nothing until it is opened', () => {

            const panel = drawRecipe(loadTreeRecipe());
            const accountCard = accountCardOf(panel);

            expect(panel.findAll(accountCard, 'treeTab').map((tabElement: any) => tabElement.textContent))
                .toEqual(['Treecipe', 'Previously Used Data Sets', 'Troubleshooting', 'Query', RECIPE_COCKPIT_UPDATER_TAB_LABEL, 'Branches']);
            expect(updaterPanelOf(panel, accountCard).children).toEqual([]);

            panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);

            expect(panel.isHidden(updaterPanelOf(panel, accountCard))).toBe(false);
            expect(panel.findAll(updaterPanelOf(panel, accountCard), 'updaterIntro')).toEqual([]);
            expect(panel.findAll(updaterPanelOf(panel, accountCard), 'updaterSummary')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_NO_ROWS_MARKED);

        });

        it('is not drawn on a card with no folder', () => {

            const recipe = loadTreeRecipe();
            recipe.trees.forEach((tree: any) => { delete tree.folderName; });
            const panel = drawRecipe(recipe);

            panel.treeCards().forEach((treeCard: any) => {
                expect(panel.findAll(treeCard, 'treeTab').map((tabElement: any) => tabElement.textContent)).not.toContain(RECIPE_COCKPIT_UPDATER_TAB_LABEL);
            });

        });

        it('draws each object once, in insert order, with its lookups, and none of the Treecipe tab\'s controls', () => {

            const { panel, accountCard } = openUpdater();
            const updaterPanel = updaterPanelOf(panel, accountCard);

            const objectNames = updaterObjectsOf(panel, accountCard).map((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent);
            const treecipeObjectNames = panel.findAll(panel.findAll(accountCard, 'treeStructure')[0], 'treeObjectName')
                .map((nameElement: any) => nameElement.textContent);
            expect(objectNames).toEqual(treecipeObjectNames.filter((objectName: string, index: number) => treecipeObjectNames.indexOf(objectName) === index));
            expect(objectNames).toEqual(['Account', 'Contact', 'OtherChildObject__c']);

            const contactObject = updaterObjectNamed(panel, accountCard, 'Contact');
            expect(panel.findAll(contactObject, 'treeLookups')[0].textContent).toBe('(AccountId → Account)');

            ['treeObjectInclude', 'treeRecordCountInput', 'treeRecordCountButton', 'treeFieldInclude', 'treeFieldFixedValue', 'treeObject'].forEach(className => {
                expect(panel.findAll(updaterPanel, className)).toEqual([]);
            });

        });

        it('lists no field of an object it opens before a load, and says how to load its records (#829)', () => {

            const { panel, accountCard } = openUpdater();
            const accountObject = updaterObjectNamed(panel, accountCard, 'Account');
            const toggleElement = panel.findAll(accountObject.children[0], 'updaterObjectToggle')[0];

            expect(toggleElement.attributes['aria-label']).toBe('Show or hide the records of Account');

            expandUpdaterObject(panel, accountObject);

            expect(panel.findAll(accountObject, 'updaterField')).toEqual([]);
            expect(panel.findAll(accountObject, 'expression')).toEqual([]);
            expect(panel.findAll(accountObject, 'updaterRecordsNotLoaded').map((noteElement: any) => noteElement.textContent)).toEqual([RECIPE_COCKPIT_UPDATER_NO_RECORDS_LOADED_NOTE]);
            expect(toggleElement.attributes['aria-expanded']).toBe('true');

        });

    });

    describe('an object\'s fields (#829: listed only as its loaded table\'s columns and as the rows of Generate new records)', () => {

        it('draws no field row beside the loaded table, for the parent or in an object\'s Edit existing records view', () => {

            const { panel, accountCard } = openUpdater();
            const accountObject = updaterObjectNamed(panel, accountCard, 'Account');
            const contactObject = updaterObjectNamed(panel, accountCard, 'Contact');
            expandUpdaterObject(panel, accountObject);
            expandUpdaterObject(panel, contactObject);

            panel.postToPanel({ command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa', objects: [
                { objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, columns: ['Id', 'Legacy_Code__c'], rows: [['001A', 'abc']], hiddenColumnCount: 0, pageCount: 1 },
                { objectApiName: 'Contact', totalSize: 1, recordCount: 1, isTruncated: false, columns: ['Id', 'AccountId'], rows: [['003A', '001A']], hiddenColumnCount: 0, pageCount: 1 }
            ] });

            expect(panel.findAll(accountObject, 'updaterField')).toEqual([]);
            expect(panel.findAll(accountObject, 'updaterRecordsNotLoaded')).toEqual([]);
            expect(panel.findAll(accountObject, 'treeQueryTable')).toHaveLength(1);
            const contactEditView = panel.findAll(contactObject, 'updaterObjectView-edit')[0];
            expect(panel.findAll(contactEditView, 'updaterField')).toEqual([]);
            expect(panel.findAll(contactEditView, 'treeQueryTable')).toHaveLength(1);
            expect(panel.findAll(updaterPanelOf(panel, accountCard), 'updaterSummary')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_NO_ROWS_MARKED);
            expect(panel.findAll(accountObject.children[0], 'updaterObjectCount')[0].textContent).not.toMatch(/chosen/);

        });

        it('says only the reason on an object the load could not read, or skipped', () => {

            const { panel, accountCard } = openUpdater();
            const accountObject = updaterObjectNamed(panel, accountCard, 'Account');
            const contactObject = updaterObjectNamed(panel, accountCard, 'Contact');
            expandUpdaterObject(panel, accountObject);
            expandUpdaterObject(panel, contactObject);

            panel.postToPanel({ command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa', objects: [
                { objectApiName: 'Account', failureMessage: 'INVALID_FIELD' },
                { objectApiName: 'Contact', skippedReason: 'Its parent could not be read.' }
            ] });

            expect(panel.findAll(accountObject, 'updaterRecordsFailure').map((noteElement: any) => noteElement.textContent)).toEqual(['Could not be read: INVALID_FIELD']);
            expect(panel.findAll(accountObject, 'updaterField')).toEqual([]);
            expect(panel.findAll(accountObject, 'treeQueryTable')).toEqual([]);
            const contactEditView = panel.findAll(contactObject, 'updaterObjectView-edit')[0];
            expect(panel.findAll(contactEditView, 'updaterRecordsSkipped').map((noteElement: any) => noteElement.textContent)).toEqual(['Its parent could not be read.']);
            expect(panel.findAll(contactEditView, 'updaterField')).toEqual([]);
            expect(panel.findAll(contactEditView, 'treeQueryTable')).toEqual([]);

        });

        it('says on a Generate new records row why a lookup, a dependent picklist, a field Salesforce sets, RecordTypeId and a field read only from the recipe file cannot be chosen', () => {

            const recipe = loadTreeRecipe();
            const contactModel = modelOf(recipe, 'Contact');
            contactModel.fields.push({ fieldApiName: 'Sub_Tier__c', fieldType: 'Picklist', fieldLabel: 'Sub tier', fieldTypeWithSize: 'Picklist', recipeValue: '', controllingField: 'Tier__c', isOnlyInRecipeFile: false });
            contactModel.fields.push({ fieldApiName: 'Contact_Number__c', fieldType: 'AutoNumber', fieldLabel: 'Contact Number', fieldTypeWithSize: 'AutoNumber', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false });
            contactModel.fields.push({ fieldApiName: 'Total_Score__c', fieldType: 'Summary', fieldLabel: 'Total Score', fieldTypeWithSize: 'Summary', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false });
            contactModel.fields.push({ fieldApiName: 'Recipe_Only__c', fieldType: 'Text', fieldLabel: '', fieldTypeWithSize: 'Text', recipeValue: 'x', controllingField: '', isOnlyInRecipeFile: true });
            contactModel.fields.push({ fieldApiName: 'RecordTypeId', fieldType: 'Text', lineNumber: 1 });

            const { panel, accountCard } = openUpdaterOn(recipe);
            const generateView = openGenerateView(panel, updaterObjectNamed(panel, accountCard, 'Contact'));

            const lockReasonOf = (fieldApiName: string) => {
                const rowElement = generateRowNamed(panel, generateView, fieldApiName);
                expect(chooseBoxOf(panel, rowElement).disabled).toBe(true);
                return panel.findAll(rowElement, 'updaterFieldNote')[0].textContent;
            };

            expect(lockReasonOf('AccountId')).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON);
            expect(lockReasonOf('Sub_Tier__c')).toBe(RECIPE_COCKPIT_FIXED_VALUE_DEPENDENT_REASON_PREFIX + 'Tier__c');
            expect(lockReasonOf('Contact_Number__c')).toBe(RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON);
            expect(lockReasonOf('Total_Score__c')).toBe(RECIPE_COCKPIT_UPDATER_SYSTEM_VALUE_REASON);
            // A FIELD READ ONLY FROM THE RECIPE FILE IS NO LOCK (#837)
            expect(chooseBoxOf(panel, generateRowNamed(panel, generateView, 'Recipe_Only__c')).disabled).toBe(false);
            expect(lockReasonOf('RecordTypeId')).toBe(RECIPE_COCKPIT_UPDATER_RECORD_TYPE_REASON);

        });

        it('draws a field\'s label beside its name on a Generate new records row when the two differ, and the filter finds its object by the label', () => {

            const recipe = loadTreeRecipe();
            const contactModel = modelOf(recipe, 'Contact');
            contactModel.fields.push({ fieldApiName: 'Region_Code__c', fieldType: 'Text', fieldLabel: 'Region code', fieldTypeWithSize: 'Text(10)', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false });
            contactModel.fields.push({ fieldApiName: 'Same', fieldType: 'Text', fieldLabel: 'Same', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false });

            const { panel, accountCard } = openUpdaterOn(recipe);
            const contactObject = updaterObjectNamed(panel, accountCard, 'Contact');
            const generateView = openGenerateView(panel, contactObject);

            expect(panel.findAll(generateRowNamed(panel, generateView, 'Region_Code__c'), 'updaterFieldLabel').map((labelElement: any) => labelElement.textContent)).toEqual(['Region code']);
            expect(panel.findAll(generateRowNamed(panel, generateView, 'Same'), 'updaterFieldLabel')).toEqual([]);

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'region code');
            expect(panel.isHidden(contactObject)).toBe(false);
            expect(panel.isHidden(updaterObjectNamed(panel, accountCard, 'Account'))).toBe(true);

        });

        it('writes a field name from the model as text, never as markup', () => {

            const recipe = loadTreeRecipe();
            modelOf(recipe, 'Contact').fields.push({ fieldApiName: '<img src=x onerror=alert(1)>', fieldType: 'Text', recipeValue: '<script>x</script>' });

            const { panel, accountCard } = openUpdaterOn(recipe);
            const generateView = openGenerateView(panel, updaterObjectNamed(panel, accountCard, 'Contact'));

            const hostileRow = generateRowNamed(panel, generateView, '<img src=x onerror=alert(1)>');
            expect(panel.findAll(hostileRow, 'expression')[0].textContent).toBe('<script>x</script>');
            expect(panel.findAll(hostileRow, 'img')).toEqual([]);

        });

    });

    describe('names from a hand-edited wrapper or a saved place', () => {

        it('keeps an object or field named __proto__ or constructor an ordinary name, drawn, saved and restored', () => {

            const recipe = loadTreeRecipe();
            const contactModel = modelOf(recipe, 'Contact');
            contactModel.fields.push({ fieldApiName: '__proto__', fieldType: 'Text', fieldLabel: '', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false });
            contactModel.fields.push({ fieldApiName: 'constructor', fieldType: 'Text', fieldLabel: '', fieldTypeWithSize: 'Text', recipeValue: '', controllingField: '', isOnlyInRecipeFile: false });

            const { panel, accountCard } = openUpdaterOn(recipe);
            const generateView = openGenerateView(panel, updaterObjectNamed(panel, accountCard, 'Contact'));

            // EACH IS A ROW OF ITS OWN, NAMED AS TEXT, AND THE PLACE SAVES THE OPENED OBJECT WITH NOTHING ADDED
            ['__proto__', 'constructor'].forEach(fieldApiName => {
                expect(panel.findAll(generateRowNamed(panel, generateView, fieldApiName), 'updaterFieldName')[0].textContent).toBe(fieldApiName);
            });
            expect(({} as any).polluted).toBeUndefined();

            const savedTree = panel.savedState().trees.find((treePlace: any) => treePlace.treeKey === ACCOUNT_TREE_KEY);
            expect(savedTree.updaterExpandedObjectKeys).toEqual(['Contact']);
            expect(savedTree).not.toHaveProperty('updaterChosenFieldKeys');

        });

    });

    describe('its search', () => {

        it('finds objects by field name, label or type, hides an object with no matching field (#762), and counts what matches', () => {

            const { panel, accountCard } = openUpdater();
            const updaterPanel = updaterPanelOf(panel, accountCard);

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'score');

            expect(updaterObjectsOf(panel, accountCard)).toHaveLength(3);
            const otherObject = updaterObjectNamed(panel, accountCard, 'OtherChildObject__c');
            const accountObject = updaterObjectNamed(panel, accountCard, 'Account');
            expect(panel.isHidden(otherObject.children[1])).toBe(false);
            expect(panel.isHidden(accountObject)).toBe(true);
            expect(panel.isHidden(otherObject)).toBe(false);
            expect(panel.isHidden(panel.findAll(updaterPanel, 'treeNoObjectsMatch')[0])).toBe(true);
            expect(panel.findAll(updaterPanel, 'tabMatchCount')[0].textContent).toMatch(/^1 of \d+ fields$/);

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'percent');
            expect(panel.isHidden(otherObject)).toBe(false);
            expect(panel.isHidden(accountObject)).toBe(true);

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'nothing like it');
            expect(updaterObjectsOf(panel, accountCard).every((objectElement: any) => panel.isHidden(objectElement))).toBe(true);
            expect(panel.isHidden(panel.findAll(updaterPanel, 'treeNoObjectsMatch')[0])).toBe(false);
            expect(panel.findAll(updaterPanel, 'treeNoObjectsMatch')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_NO_OBJECTS_MATCH_NOTE);

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', '');
            expect(updaterObjectsOf(panel, accountCard).some((objectElement: any) => panel.isHidden(objectElement))).toBe(false);
            expect(panel.isHidden(panel.findAll(updaterPanel, 'treeNoObjectsMatch')[0])).toBe(true);
            expect(panel.isHidden(otherObject.children[1])).toBe(true);

        });

        it('keeps a row the reader closed during a search closed when records arrive', () => {

            const { panel, accountCard } = openUpdater();

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'e');
            const accountObject = updaterObjectNamed(panel, accountCard, 'Account');
            const otherObject = updaterObjectNamed(panel, accountCard, 'OtherChildObject__c');
            expect(panel.isHidden(accountObject.children[1])).toBe(false);
            expect(panel.isHidden(otherObject.children[1])).toBe(false);

            expandUpdaterObject(panel, otherObject);
            expect(panel.isHidden(otherObject.children[1])).toBe(true);

            panel.postToPanel({ command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa', objects: [{ objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, columns: ['Id'], rows: [['001A']], hiddenColumnCount: 0, pageCount: 1 }] });

            expect(panel.isHidden(otherObject.children[1])).toBe(true);
            expect(panel.isHidden(accountObject.children[1])).toBe(false);

        });

        it('matches a field\'s faker expression', () => {

            const recipe = loadTreeRecipe();
            const accountModel: any = recipe.objects.find((object: any) => object.objectApiName === 'Account');
            accountModel.fields.push({ fieldApiName: 'Motto__c', fieldType: 'Text', fieldLabel: 'Motto', fieldTypeWithSize: 'Text', recipeValue: '${{ faker.company.catchPhrase() }}', controllingField: '', isOnlyInRecipeFile: false });

            const panel = drawRecipe(recipe);
            const accountCard = accountCardOf(panel);
            panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'catchphrase');

            const accountObject = updaterObjectNamed(panel, accountCard, 'Account');
            expect(panel.isHidden(accountObject)).toBe(false);
            expect(panel.findAll(updaterPanelOf(panel, accountCard), 'tabMatchCount')[0].textContent).toMatch(/^1 of \d+ fields$/);

        });

        it('leaves the Treecipe tab\'s search alone', () => {

            const { panel, accountCard } = openUpdater();

            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'score');

            expect(panel.findAll(panel.findAll(accountCard, 'treeStructure')[0], 'tabSearchInput')[0].value).toBe('');

        });

    });

    describe('the place', () => {

        it('saves the tab, its search and the opened objects, and restores them in the next document', () => {

            const { panel, accountCard } = openUpdater();
            const accountObject = updaterObjectNamed(panel, accountCard, 'Account');
            expandUpdaterObject(panel, accountObject);
            panel.typeIntoTabSearch(accountCard, 'treeUpdater', 'legacy');

            const savedPlace = panel.savedState();
            const savedTree = savedPlace.trees.find((treePlace: any) => treePlace.treeKey === ACCOUNT_TREE_KEY);
            expect(savedTree).toMatchObject({ selectedTab: 'updater', updaterExpandedObjectKeys: ['Account'] });
            expect(savedTree).not.toHaveProperty('updaterChosenFieldKeys');
            expect(savedTree.searchQueries.updater).toBe('legacy');

            const restoredPanel = drawRecipe(loadTreeRecipe(), { savedState: savedPlace });
            const restoredCard = accountCardOf(restoredPanel);

            expect(restoredPanel.isHidden(updaterPanelOf(restoredPanel, restoredCard))).toBe(false);
            expect(restoredPanel.findAll(updaterPanelOf(restoredPanel, restoredCard), 'tabSearchInput')[0].value).toBe('legacy');
            expect(restoredPanel.isHidden(updaterObjectNamed(restoredPanel, restoredCard, 'Account').children[1])).toBe(false);

        });

        it('reads no chosen field from a place saved before #721, and drops an opened object the tree no longer has', () => {

            const { panel } = openUpdater();
            const savedPlace = panel.savedState();
            const savedTree = savedPlace.trees.find((treePlace: any) => treePlace.treeKey === ACCOUNT_TREE_KEY);
            savedTree.updaterChosenFieldKeys = ['Account\nParentId', 'Account\nGone__c', 'Contact\nLastName'];
            savedTree.updaterExpandedObjectKeys = ['Gone__c', 'Contact'];

            const restoredPanel = drawRecipe(loadTreeRecipe(), { savedState: savedPlace });
            const restoredCard = accountCardOf(restoredPanel);

            expect(restoredPanel.findAll(updaterPanelOf(restoredPanel, restoredCard), 'updaterSummary')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_NO_ROWS_MARKED);
            const restoredContact = updaterObjectNamed(restoredPanel, restoredCard, 'Contact');
            expect(restoredPanel.findAll(restoredContact.children[0], 'updaterObjectCount')[0].textContent).not.toMatch(/chosen/);
            expandUpdaterObject(restoredPanel, updaterObjectNamed(restoredPanel, restoredCard, 'Account'));
            const restoredTree = restoredPanel.savedState().trees.find((treePlace: any) => treePlace.treeKey === ACCOUNT_TREE_KEY);
            expect(restoredTree).not.toHaveProperty('updaterChosenFieldKeys');
            expect(restoredTree.updaterExpandedObjectKeys).toEqual(['Contact', 'Account']);

        });

        it('keeps the Updater\'s fields on the host only when each is a list with a name, and the place version did not change', () => {

            const treePlace = (extraFields: Record<string, unknown>) => ({
                version: RECIPE_COCKPIT_PANEL_PLACE_VERSION,
                runFolderName: TREE_RUN_FOLDER_NAME,
                scrollY: 0,
                trees: [{ treeKey: ACCOUNT_TREE_KEY, isExpanded: true, selectedTab: 'updater', searchQueries: { treecipe: '', datasets: '', updater: 'score' }, expandedObjectKeys: [], openPicklistKeys: [], ...extraFields }]
            });

            // A PLACE SAVED BEFORE #721 NAMES CHOSEN FIELDS, WHICH THE HOST NO LONGER KEEPS
            const normalizedTree = RecipeCockpitPanelPlace.normalize(treePlace({
                updaterChosenFieldKeys: ['Account\nLegacy_Code__c'],
                updaterExpandedObjectKeys: ['Account', 7, '']
            }))?.trees[0];
            expect(normalizedTree).toMatchObject({
                selectedTab: 'updater',
                searchQueries: { updater: 'score' },
                updaterExpandedObjectKeys: ['Account']
            });
            expect(normalizedTree).not.toHaveProperty('updaterChosenFieldKeys');

            const olderTree = RecipeCockpitPanelPlace.normalize(treePlace({ updaterExpandedObjectKeys: 'Account' }))?.trees[0];
            expect(olderTree).not.toHaveProperty('updaterExpandedObjectKeys');

            const withoutSearch = RecipeCockpitPanelPlace.normalize(treePlace({}));
            expect(withoutSearch?.version).toBe(RECIPE_COCKPIT_PANEL_PLACE_VERSION);
            const noUpdaterSearch = { ...treePlace({}), trees: [{ ...treePlace({}).trees[0], searchQueries: { treecipe: '', datasets: '' } }] };
            expect(RecipeCockpitPanelPlace.normalize(noUpdaterSearch)?.trees[0].searchQueries).not.toHaveProperty('updater');

        });

    });

    describe('the two steps (#443)', () => {

        const parentStepOf = (panel: Panel, treeCard: any) => panel.findAll(updaterPanelOf(panel, treeCard), 'updaterParentStep')[0];
        const structureStepOf = (panel: Panel, treeCard: any) => panel.findAll(updaterPanelOf(panel, treeCard), 'updaterStructureStep')[0];
        const parentSelectOf = (panel: Panel, treeCard: any) => panel.findAll(parentStepOf(panel, treeCard), 'updaterParentSelect')[0];
        const parentWhereOf = (panel: Panel, treeCard: any) => panel.findAll(parentStepOf(panel, treeCard), 'updaterParentWhereInput')[0];
        const optionLabelsOf = (selectElement: any) => selectElement.children.map((optionElement: any) => optionElement.textContent);
        const drawnObjectNamesOf = (panel: Panel, treeCard: any) => updaterObjectsOf(panel, treeCard)
            .map((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent);

        const openParentStep = (panelScriptOptions: IPanelScriptOptions = {}) => {
            const panel = drawRecipe(loadTreeRecipe(), panelScriptOptions);
            const accountCard = accountCardOf(panel);
            panel.openTab(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
            return { panel, accountCard };
        };

        const chooseParent = (panel: Panel, treeCard: any, objectApiName: string, whereText?: string) => {
            const selectElement = parentSelectOf(panel, treeCard);
            selectElement.value = String(optionLabelsOf(selectElement).indexOf(objectApiName));
            if (whereText !== undefined) {
                const whereElement = parentWhereOf(panel, treeCard);
                whereElement.value = whereText;
                whereElement.dispatch('input');
            }
            panel.findAll(parentStepOf(panel, treeCard), 'updaterNext')[0].dispatch('click');
        };

        it('opens on step 1, listing the card\'s objects once each in insert order and starting on the root, and draws no object yet', () => {

            const { panel, accountCard } = openParentStep();
            const parentStep = parentStepOf(panel, accountCard);

            expect(panel.isHidden(parentStep)).toBe(false);
            expect(panel.isHidden(structureStepOf(panel, accountCard))).toBe(true);
            expect(panel.findAll(parentStep, 'updaterStepHeading')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_PARENT_STEP_HEADING);
            expect(optionLabelsOf(parentSelectOf(panel, accountCard))).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
            expect(parentSelectOf(panel, accountCard).value).toBe('0');
            expect(parentWhereOf(panel, accountCard).attributes.placeholder).toBe(RECIPE_COCKPIT_UPDATER_PARENT_WHERE_PLACEHOLDER);
            expect(panel.findAll(parentStep, 'updaterNext')[0].className).toBe('sdtButton sdtButton-primary updaterNext');
            expect(updaterObjectsOf(panel, accountCard)).toEqual([]);

        });

        it('draws the root and every descendant on Next, posting nothing', () => {

            const { panel, accountCard } = openParentStep();
            const commandsBefore = commandsOf(panel).filter((command: string) => command !== 'savePlace').length;

            chooseParent(panel, accountCard, 'Account');

            expect(panel.isHidden(parentStepOf(panel, accountCard))).toBe(true);
            expect(panel.isHidden(structureStepOf(panel, accountCard))).toBe(false);
            expect(drawnObjectNamesOf(panel, accountCard)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
            expect(panel.findAll(structureStepOf(panel, accountCard), 'updaterStepHeading')[0].textContent)
                .toBe(RECIPE_COCKPIT_UPDATER_STRUCTURE_STEP_HEADING_PREFIX + 'Account');
            expect(commandsOf(panel).filter((command: string) => command !== 'savePlace')).toHaveLength(commandsBefore);

        });

        it('roots the tree at a child, drawing it and its descendants only, and a leaf alone', () => {

            const { panel, accountCard } = openParentStep();

            chooseParent(panel, accountCard, 'Contact');
            expect(drawnObjectNamesOf(panel, accountCard)).toEqual(['Contact', 'OtherChildObject__c']);

            panel.findAll(structureStepOf(panel, accountCard), 'updaterChangeParent')[0].dispatch('click');
            chooseParent(panel, accountCard, 'OtherChildObject__c');
            expect(drawnObjectNamesOf(panel, accountCard)).toEqual(['OtherChildObject__c']);

        });

        it('never follows a self-lookup, so a child pointing only at itself is not under another parent', () => {

            const recipe = loadTreeRecipe();
            const accountCardModel: any = recipe.trees.find((tree: any) => tree.treeKey === ACCOUNT_TREE_KEY);
            const contactTreeObject = accountCardModel.objects.find((treeObject: any) => treeObject.objectApiName === 'Contact');
            contactTreeObject.parentLookups = [{ fieldApiName: 'ReportsToId', parentObjectApiName: 'Contact' }];
            const otherTreeObject = accountCardModel.objects.find((treeObject: any) => treeObject.objectApiName === 'OtherChildObject__c');
            otherTreeObject.parentLookups = [{ fieldApiName: 'Contact__c', parentObjectApiName: 'Contact' }];

            const panel = drawRecipe(recipe);
            const accountCard = accountCardOf(panel);
            panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);

            expect(drawnObjectNamesOf(panel, accountCard)).toEqual(['Account']);

        });

        it('goes back to step 1 with Change parent object, keeping the parent and the WHERE typed, and an object opened before is open again', () => {

            const { panel, accountCard } = openParentStep();
            chooseParent(panel, accountCard, 'Account', 'Name LIKE \'Acme%\'');
            expandUpdaterObject(panel, updaterObjectNamed(panel, accountCard, 'Contact'));

            panel.findAll(structureStepOf(panel, accountCard), 'updaterChangeParent')[0].dispatch('click');

            expect(panel.isHidden(parentStepOf(panel, accountCard))).toBe(false);
            expect(parentSelectOf(panel, accountCard).value).toBe('0');
            expect(parentWhereOf(panel, accountCard).value).toBe('Name LIKE \'Acme%\'');

            chooseParent(panel, accountCard, 'Account');
            expect(panel.isHidden(updaterObjectNamed(panel, accountCard, 'Contact').children[1])).toBe(false);

        });

        it('draws the filter with the retrieve button beside it, and a chip with the parent and the WHERE its records come from (#720)', () => {

            const { panel, accountCard } = openParentStep();
            chooseParent(panel, accountCard, 'Account');
            const structureStep = structureStepOf(panel, accountCard);
            const filterRow = panel.findAll(structureStep, 'updaterFilterRow')[0];

            expect(panel.findAll(filterRow, 'tabSearchInput')[0].attributes.placeholder).toBe(RECIPE_COCKPIT_UPDATER_SEARCH_PLACEHOLDER);
            const retrieveButton = panel.findAll(filterRow, 'updaterRetrieveMetadata')[0];
            expect(retrieveButton.textContent).toBe(RECIPE_COCKPIT_UPDATER_RETRIEVE_METADATA_LABEL);
            expect(retrieveButton.disabled).toBe(false);
            expect(retrieveButton.attributes.title).toBe(RECIPE_COCKPIT_UPDATER_RETRIEVE_METADATA_TITLE);
            expect(retrieveButton.className).toBe('sdtButton sdtButton-secondary updaterRetrieveMetadata');
            const parentChip = () => panel.findAll(structureStep, 'updaterParentChip')[0].textContent;
            expect(parentChip()).toBe('Parent: Account · every record');

            panel.findAll(structureStep, 'updaterChangeParent')[0].dispatch('click');
            chooseParent(panel, accountCard, 'Account', ' Name = \'Acme\' ');
            expect(parentChip()).toBe('Parent: Account · WHERE Name = \'Acme\'');

            // A WHERE TYPED WITH ITS KEYWORD SAYS IT ONCE, AND A PARENT BELOW THE ROOT IS NAMED
            panel.findAll(structureStep, 'updaterChangeParent')[0].dispatch('click');
            chooseParent(panel, accountCard, 'Contact', 'where LastName != null');
            expect(parentChip()).toBe('Parent: Contact · WHERE LastName != null');

        });

        describe('the parent chip and Change parent object (#720)', () => {

            const loadedMessage = (accountRecords: Record<string, unknown>) => ({
                command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa · qa@example.com.qa',
                objects: [{ objectApiName: 'Account', totalSize: 12, recordCount: 12, isTruncated: false, columns: ['Id'], rows: [['001A']], hiddenColumnCount: 0, pageCount: 1, ...accountRecords }]
            });

            const openStructure = (whereText = 'Name LIKE \'Acme%\'') => {
                const { panel, accountCard } = openParentStep();
                chooseParent(panel, accountCard, 'Account', whereText);
                const structureStep = structureStepOf(panel, accountCard);
                return { panel, accountCard, structureStep, changeButton: panel.findAll(structureStep, 'updaterChangeParent')[0], parentChip: () => panel.findAll(structureStep, 'updaterParentChip')[0].textContent };
            };

            const changePosts = (panel: any) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'changeUpdaterParent');

            it('adds the loaded parent count to the chip once a load read the parent, and takes it away when the records go', () => {

                const { panel, parentChip } = openStructure();
                expect(parentChip()).toBe('Parent: Account · WHERE Name LIKE \'Acme%\'');

                panel.postToPanel(loadedMessage({}));
                expect(parentChip()).toBe('Parent: Account · WHERE Name LIKE \'Acme%\' · 12 records');

                panel.postToPanel(loadedMessage({ recordCount: 1 }));
                expect(parentChip()).toBe('Parent: Account · WHERE Name LIKE \'Acme%\' · 1 record');

                // A PARENT THAT COULD NOT BE READ HAS NO COUNT TO SHOW
                panel.postToPanel(loadedMessage({ recordCount: 0, failureMessage: 'No such column' }));
                expect(parentChip()).toBe('Parent: Account · WHERE Name LIKE \'Acme%\'');

                panel.postToPanel(loadedMessage({}));
                panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY });
                expect(parentChip()).toBe('Parent: Account · WHERE Name LIKE \'Acme%\'');

            });

            it('writes the parent and the WHERE as text', () => {

                const { panel, structureStep, parentChip } = openStructure('Name = \'<b>x</b>\'');

                expect(parentChip()).toBe('Parent: Account · WHERE Name = \'<b>x</b>\'');
                expect(panel.findAll(structureStep, 'b')).toEqual([]);

            });

            it('draws Change parent object as a highlighted button made by createButton, beside the chip', () => {

                const { panel, structureStep, changeButton } = openStructure();

                expect(changeButton.textContent).toBe('Change parent object');
                expect(changeButton.tagName).toBe('button');
                expect(changeButton.className).toBe('sdtButton sdtButton-primary sdtButton-compact updaterChangeParent');
                expect(changeButton.attributes.title).toBe(RECIPE_COCKPIT_UPDATER_CHANGE_PARENT_TITLE);
                expect(panel.findAll(structureStep, 'updaterParentRow')[0].children.map((childElement: any) => childElement.className.split(' ').pop())).toEqual(['updaterParentChip', 'updaterChangeParent']);

            });

            it('goes back to step 1 and posts nothing while no records are loaded', () => {

                const { panel, accountCard, changeButton } = openStructure();
                changeButton.dispatch('click');

                expect(panel.isHidden(parentStepOf(panel, accountCard))).toBe(false);
                expect(changePosts(panel)).toEqual([]);

            });

            it('with records loaded, asks the host with the card\'s key alone and stays on step 2 until it answers', () => {

                const { panel, accountCard, structureStep, changeButton } = openStructure();
                panel.postToPanel(loadedMessage({}));
                changeButton.dispatch('click');

                expect(changePosts(panel)).toEqual([{ command: 'changeUpdaterParent', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1 }]);
                expect(panel.isHidden(structureStep)).toBe(false);
                expect(panel.isHidden(parentStepOf(panel, accountCard))).toBe(true);

                // AN ANSWER FOR ANOTHER MODEL OR CARD CHANGES NOTHING
                panel.postToPanel({ command: 'updaterParentChange', renderSequence: 2, treeKey: ACCOUNT_TREE_KEY });
                panel.postToPanel({ command: 'updaterParentChange', renderSequence: 1, treeKey: 'No-Such-Tree' });
                expect(panel.isHidden(structureStep)).toBe(false);

                panel.postToPanel({ command: 'updaterParentChange', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY });

                expect(panel.isHidden(parentStepOf(panel, accountCard))).toBe(false);
                expect(parentSelectOf(panel, accountCard).value).toBe('0');
                expect(parentWhereOf(panel, accountCard).value).toBe('Name LIKE \'Acme%\'');
                // THE RECORDS ARE GONE FROM THE SCREEN AS THEY ARE FROM THE HOST: THE NEXT CHANGE IS NAVIGATION AGAIN
                chooseParent(panel, accountCard, 'Account', 'Name LIKE \'Acme%\'');
                expect(panel.findAll(structureStep, 'updaterParentChip')[0].textContent).toBe('Parent: Account · WHERE Name LIKE \'Acme%\'');
                panel.findAll(structureStep, 'updaterChangeParent')[0].dispatch('click');
                expect(changePosts(panel)).toHaveLength(1);

            });

            it('is held, saying why, while a load, generation, update or restore runs', () => {

                const { panel, changeButton } = openStructure();
                panel.postToPanel(loadedMessage({}));
                panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'generate' });

                expect(changeButton.disabled).toBe(true);
                expect(changeButton.attributes.title).toBe('Records are being loaded, generated, updated or restored.');

                panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'generate' });
                expect(changeButton.disabled).toBe(false);

            });

        });

        it('loads only the objects step 2 draws, the parent with step 1\'s WHERE and no WHERE box of its own', () => {

            const { panel, accountCard } = openParentStep();
            chooseParent(panel, accountCard, 'Contact', 'LastName = \'Smith\'');
            const contactObject = updaterObjectNamed(panel, accountCard, 'Contact');
            const otherObject = updaterObjectNamed(panel, accountCard, 'OtherChildObject__c');
            expandUpdaterObject(panel, contactObject);
            expandUpdaterObject(panel, otherObject);

            expect(panel.findAll(contactObject, 'updaterWhereInput')).toEqual([]);
            const otherWhere = panel.findAll(otherObject, 'updaterWhereInput')[0];
            otherWhere.value = 'Name != null';
            otherWhere.dispatch('input');

            panel.findAll(updaterPanelOf(panel, accountCard), 'updaterLoad')[0].dispatch('click');

            const loadMessage = panel.postedHostMessages.find((hostMessage: any) => hostMessage.command === 'loadUpdaterRecords');
            expect(loadMessage.parentObjectApiName).toBe('Contact');
            expect(loadMessage.objects.map((object: any) => [object.objectApiName, object.whereClause]))
                .toEqual([['Contact', 'LastName = \'Smith\''], ['OtherChildObject__c', 'Name != null']]);

        });

        it('disables Update records with the reason when the last load read 0 records (#444)', () => {

            const { panel, accountCard } = openParentStep();
            chooseParent(panel, accountCard, 'Account', 'Name = \'Nobody\'');
            panel.postToPanel({
                command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
                objects: ['Account', 'Contact', 'OtherChildObject__c'].map(objectApiName => ({ objectApiName, totalSize: 0, recordCount: 0, isTruncated: false, columns: [], rows: [], hiddenColumnCount: 0 }))
            });

            const cardElement = panel.findAll(updaterPanelOf(panel, accountCard), 'updaterUpdate')[0];
            expect(cardElement.disabled).toBe(true);
            expect(panel.findAll(cardElement, 'actionCardReason')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_NO_RECORDS_LOADED_REASON);
            expect(panel.findAll(updaterPanelOf(panel, accountCard), 'updaterGenerate')).toEqual([]);

        });

        it('keeps the step, the parent and its WHERE in the place, and restores them in the next document', () => {

            const { panel, accountCard } = openParentStep();
            chooseParent(panel, accountCard, 'Contact', 'LastName = \'Smith\'');

            const savedPlace = panel.savedState();
            const savedTree = savedPlace.trees.find((treePlace: any) => treePlace.treeKey === ACCOUNT_TREE_KEY);
            expect(savedTree).toMatchObject({ selectedTab: 'updater', updaterStep: 'structure', updaterParentObjectApiName: 'Contact', updaterParentWhereText: 'LastName = \'Smith\'' });
            expect(savedPlace.version).toBe(RECIPE_COCKPIT_PANEL_PLACE_VERSION);

            const restoredPanel = drawRecipe(loadTreeRecipe(), { savedState: savedPlace });
            const restoredCard = accountCardOf(restoredPanel);

            expect(restoredPanel.isHidden(structureStepOf(restoredPanel, restoredCard))).toBe(false);
            expect(drawnObjectNamesOf(restoredPanel, restoredCard)).toEqual(['Contact', 'OtherChildObject__c']);
            expect(parentWhereOf(restoredPanel, restoredCard).value).toBe('LastName = \'Smith\'');
            expect(parentSelectOf(restoredPanel, restoredCard).value).toBe('1');

        });

        it('keeps step 1 and the WHERE typed in the place before Next', () => {

            const { panel, accountCard } = openParentStep();
            const whereElement = parentWhereOf(panel, accountCard);
            whereElement.value = 'Industry = \'Energy\'';
            whereElement.dispatch('input');

            const restoredPanel = drawRecipe(loadTreeRecipe(), { savedState: panel.savedState() });
            const restoredCard = accountCardOf(restoredPanel);

            expect(restoredPanel.isHidden(parentStepOf(restoredPanel, restoredCard))).toBe(false);
            expect(parentWhereOf(restoredPanel, restoredCard).value).toBe('Industry = \'Energy\'');

        });

        it('opens a place saved before the steps, or naming a parent the card no longer lists, on step 1 at the root', () => {

            const { panel } = openParentStep();
            const olderPlace = panel.savedState();

            const olderPanel = drawRecipe(loadTreeRecipe(), { savedState: olderPlace });
            const olderCard = accountCardOf(olderPanel);
            expect(olderPanel.isHidden(updaterPanelOf(olderPanel, olderCard))).toBe(false);
            expect(olderPanel.isHidden(parentStepOf(olderPanel, olderCard))).toBe(false);

            const stalePlace = panel.savedState();
            const staleTree = stalePlace.trees.find((treePlace: any) => treePlace.treeKey === ACCOUNT_TREE_KEY);
            staleTree.updaterStep = 'structure';
            staleTree.updaterParentObjectApiName = 'Gone__c';

            const stalePanel = drawRecipe(loadTreeRecipe(), { savedState: stalePlace });
            const staleCard = accountCardOf(stalePanel);
            expect(stalePanel.isHidden(parentStepOf(stalePanel, staleCard))).toBe(false);
            expect(parentSelectOf(stalePanel, staleCard).value).toBe('0');
            expect(updaterObjectsOf(stalePanel, staleCard)).toEqual([]);

        });

        it('keeps a place\'s parent only when it is an api name, its WHERE only within the WHERE limit, and the step only with a parent', () => {

            const normalizedTree = (treePlace: any) => RecipeCockpitPanelPlace.normalize({
                version: RECIPE_COCKPIT_PANEL_PLACE_VERSION, runFolderName: TREE_RUN_FOLDER_NAME, scrollY: 0,
                trees: [{ treeKey: ACCOUNT_TREE_KEY, selectedTab: 'updater', ...treePlace }]
            })!.trees[0];

            expect(normalizedTree({ updaterStep: 'structure', updaterParentObjectApiName: 'Contact', updaterParentWhereText: 'Name = \'A\'' }))
                .toMatchObject({ updaterStep: 'structure', updaterParentObjectApiName: 'Contact', updaterParentWhereText: 'Name = \'A\'' });
            expect(normalizedTree({ updaterStep: 'structure', updaterParentObjectApiName: 'Contact\n- object: x' })).not.toHaveProperty('updaterParentObjectApiName');
            expect(normalizedTree({ updaterStep: 'structure' })).not.toHaveProperty('updaterStep');
            expect(normalizedTree({ updaterStep: 'parent', updaterParentObjectApiName: 'Contact' })).not.toHaveProperty('updaterStep');
            expect(normalizedTree({ updaterParentWhereText: 'x'.repeat(RECIPE_COCKPIT_UPDATER_WHERE_MAX_LENGTH + 1) })).not.toHaveProperty('updaterParentWhereText');
            expect(normalizedTree({ updaterParentWhereText: 42 })).not.toHaveProperty('updaterParentWhereText');
            expect(normalizedTree({ updaterParentWhereText: '' })).not.toHaveProperty('updaterParentWhereText');

        });

    });

});
