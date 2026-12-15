import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn(), readFile: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RECIPE_COCKPIT_ADAPTER_CELL_EDITED_PICK_NOTE, RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_CELL_TITLE, RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_FIELD_TITLE } from '../RecipeCockpitAdapterConstants';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import {
    RECIPE_COCKPIT_FAKER_PICKER_LABEL,
    RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL,
    RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL
} from '../RecipeCockpitTreecipeFieldEditorConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeFakerCatalog } from '../../RecipeFakerCatalog/RecipeFakerCatalog';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #734, part 2: "Faker?" on the Treecipe Adapter, the panel half. In Generate new records it sits
    after a field row's ✎ and a pick opens ✎ with the expression; in Edit existing records it sits
    after a marked row's ⌨ and a pick opens the cell's box, whose Save posts the entry's id. The
    host half is RecipeCockpitAdapterEdits.test.ts; the list itself is RecipeCockpitFakerPicker.test.ts.
*/

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const LAST_NAME_ENTRY = RecipeFakerCatalog.findEntry('person.lastName')!;
const URL_ENTRY = RecipeFakerCatalog.findEntry('internet.url')!;
const NO_EDITS = { columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } };

const loadTreeRecipe = (fakerService: 'faker-js' | 'snowfakery' | null) => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    const recipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, 'recipe-2026-09-20T10-00-00').recipeViewModel;
    // THE HUB SETS IT FROM THE RECIPE'S PATH WHEN IT RENDERS (#734, part 1)
    recipe.trees.forEach(tree => { if ( fakerService ) { tree.fakerService = fakerService; } });
    return recipe;
};

const openAdapter = (fakerService: 'faker-js' | 'snowfakery' | null = 'snowfakery') => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(fakerService), renderSequence: 1 });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    const accountCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeObjectName').some((nameElement: any) => nameElement.textContent.includes('OtherChildObject__c')));
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    const updaterPanel = panel.findAll(accountCard, 'treeUpdater')[0];
    const objectNamed = (objectApiName: string) => panel.findAll(updaterPanel, 'updaterObject').find((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent === objectApiName);
    return { panel, updaterPanel, objectNamed };
};

const posted = (panel: any, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);
const sourceButtonNamed = (panel: any, rootElement: any, label: string) => panel.findAll(rootElement, 'fieldValueSource').find((buttonElement: any) => buttonElement.textContent === label);
const pressedSourceOf = (panel: any, rootElement: any) => panel.findAll(rootElement, 'fieldValueSource')
    .filter((buttonElement: any) => buttonElement.attributes['aria-pressed'] === 'true').map((buttonElement: any) => buttonElement.textContent);
const entryRowOf = (panel: any, pickerElement: any, label: string) => panel.findAll(pickerElement, 'fakerPickerEntry')
    .find((entryElement: any) => panel.findAll(entryElement, 'fakerPickerPick')[0].textContent === label);

describe('"Faker?" on the Treecipe Adapter, in the panel (#734, part 2)', () => {

    describe('Generate new records', () => {

        const contactRecords = {
            command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
            objects: [
                { objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [['001A']], ...NO_EDITS },
                { objectApiName: 'Contact', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id', 'AccountId'], rows: [['003A', '001A']], ...NO_EDITS,
                    newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 1, isParentRead: true }] }
            ]
        };

        const openGenerateView = (fakerService: 'faker-js' | 'snowfakery' | null = 'snowfakery') => {
            const adapter = openAdapter(fakerService);
            const contactObject = adapter.objectNamed('Contact');
            adapter.panel.findAll(contactObject.children[0], 'updaterObjectToggle')[0].dispatch('click');
            adapter.panel.postToPanel(contactRecords);
            adapter.panel.findAll(contactObject.children[0], 'updaterObjectNewRecords')[0].dispatch('click');
            const newPanel = adapter.panel.findAll(contactObject, 'updaterObjectView-new')[0];
            const rowNamed = (fieldApiName: string) => adapter.panel.findAll(newPanel, 'updaterNewRecordsField').find((rowElement: any) => adapter.panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);
            return { ...adapter, contactObject, rowNamed };
        };

        it('puts "Faker?" right after the pencil on a field whose type has entries, and none on a locked lookup', () => {

            const { panel, rowNamed } = openGenerateView();
            const headerButtons = panel.findAll(rowNamed('LastName'), 'updaterFieldHeader')[0].children.filter((childElement: any) => /^button$/i.test(childElement.tagName));
            const fakerButton = panel.findAll(rowNamed('LastName'), 'updaterFieldFakerPicker')[0];

            expect(headerButtons.map((buttonElement: any) => buttonElement.className.split(' ').find((className: string) => className.startsWith('updaterField')))).toEqual(['updaterFieldChoose', 'updaterFieldEdit', 'updaterFieldFakerPicker']);
            expect(fakerButton.textContent).toBe(RECIPE_COCKPIT_FAKER_PICKER_LABEL);
            expect(fakerButton.attributes).toMatchObject({ title: RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_FIELD_TITLE, 'aria-expanded': 'false', 'aria-label': `Faker? Contact.LastName: ${RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_FIELD_TITLE}` });
            expect(panel.findAll(rowNamed('AccountId'), 'updaterFieldFakerPicker')).toEqual([]);

        });

        it('offers no "Faker?" on a card whose recipe\'s backend is not known', () => {

            const { panel, contactObject } = openGenerateView(null);
            expect(panel.findAll(contactObject, 'updaterFieldFakerPicker')).toEqual([]);

        });

        it('opens the list under the row with the keyboard in its search box, and asks the Adapter host for the suggested entries\' examples', () => {

            const { panel, rowNamed } = openGenerateView();
            panel.findAll(rowNamed('LastName'), 'updaterFieldFakerPicker')[0].dispatch('click');
            const pickerElement = panel.findAll(rowNamed('LastName'), 'fakerPicker')[0];

            expect(pickerElement.attributes['aria-label']).toBe('Faker functions for Contact.LastName');
            expect(panel.activeElement()).toBe(panel.findAll(pickerElement, 'fakerPickerSearch')[0]);
            // THE snowfakery CARD'S EXPRESSION, NEVER faker-js'S
            expect(panel.findAll(entryRowOf(panel, pickerElement, LAST_NAME_ENTRY.label), 'fakerPickerExpression')[0].textContent).toBe(LAST_NAME_ENTRY.expressions.snowfakery);
            expect(posted(panel, 'exampleAdapterFakerCatalogEntry')).toEqual([{ command: 'exampleAdapterFakerCatalogEntry', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Contact', fieldApiName: 'LastName', catalogEntryId: LAST_NAME_ENTRY.entryId }]);
            expect(posted(panel, 'exampleFakerCatalogEntry')).toEqual([]);

            panel.postToPanel({ command: 'fakerCatalogExample', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', fieldApiName: 'LastName', catalogEntryId: LAST_NAME_ENTRY.entryId, exampleText: 'Okafor' });
            expect(panel.findAll(entryRowOf(panel, pickerElement, LAST_NAME_ENTRY.label), 'fakerPickerExample')[0].textContent).toBe('Example: Okafor');

        });

        it('draws the host\'s "No example" on the entry and asks for the next example, so a list never waits on an answer that will not come', () => {

            const { panel, rowNamed } = openGenerateView();
            panel.findAll(rowNamed('LastName'), 'updaterFieldFakerPicker')[0].dispatch('click');
            const pickerElement = panel.findAll(rowNamed('LastName'), 'fakerPicker')[0];
            const otherEntryRow = panel.findAll(pickerElement, 'fakerPickerEntry').find((entryElement: any) => panel.findAll(entryElement, 'fakerPickerPick')[0].textContent !== LAST_NAME_ENTRY.label);
            const otherPick = panel.findAll(otherEntryRow, 'fakerPickerPick')[0];
            otherPick.dispatch('focus');
            expect(posted(panel, 'exampleAdapterFakerCatalogEntry').map((request: any) => request.catalogEntryId)).toEqual([LAST_NAME_ENTRY.entryId]);

            panel.postToPanel({ command: 'fakerCatalogExample', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', fieldApiName: 'LastName', catalogEntryId: LAST_NAME_ENTRY.entryId, refusal: 'the loaded records changed since this list opened. Load records, then open the list again.' });

            expect(panel.findAll(entryRowOf(panel, pickerElement, LAST_NAME_ENTRY.label), 'fakerPickerExample')[0].textContent).toBe('No example: the loaded records changed since this list opened. Load records, then open the list again.');
            expect(posted(panel, 'exampleAdapterFakerCatalogEntry').map((request: any) => request.catalogEntryId)).toEqual([LAST_NAME_ENTRY.entryId, RecipeFakerCatalog.entries.find(entry => entry.label === otherPick.textContent)!.entryId]);

        });

        it('fills the pencil\'s box with the pick and keeps nothing until Save, which Generate records then posts as a typed expression is', () => {

            const { panel, contactObject, rowNamed } = openGenerateView();
            panel.findAll(rowNamed('LastName'), 'updaterFieldFakerPicker')[0].dispatch('click');
            panel.findAll(entryRowOf(panel, panel.findAll(rowNamed('LastName'), 'fakerPicker')[0], LAST_NAME_ENTRY.label), 'fakerPickerPick')[0].dispatch('click');

            expect(panel.findAll(rowNamed('LastName'), 'fakerPicker')).toEqual([]);
            const inputElement = panel.findAll(rowNamed('LastName'), 'fieldEditorInput')[0];
            expect(inputElement.value).toBe(LAST_NAME_ENTRY.expressions.snowfakery);
            expect(panel.isHidden(panel.findAll(rowNamed('LastName'), 'updaterEditedValue')[0])).toBe(true);

            panel.findAll(rowNamed('LastName'), 'fieldEditorSave')[0].dispatch('click');
            expect(panel.findAll(rowNamed('LastName'), 'updaterEditedValue')[0].textContent).toBe(LAST_NAME_ENTRY.expressions.snowfakery);

            panel.findAll(contactObject, 'updaterNewRecordsGenerate')[0].dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0].fields).toContainEqual({ fieldApiName: 'LastName', value: LAST_NAME_ENTRY.expressions.snowfakery });

        });

        it('a saved pick goes with its row when the field is unticked and ticked again (#831)', () => {

            const { panel, contactObject, rowNamed } = openGenerateView();
            const lastNameRow = rowNamed('LastName');
            const sectionOf = (rowElement: any) => rowElement.parentNode.className;
            panel.findAll(lastNameRow, 'updaterFieldFakerPicker')[0].dispatch('click');
            panel.findAll(entryRowOf(panel, panel.findAll(lastNameRow, 'fakerPicker')[0], LAST_NAME_ENTRY.label), 'fakerPickerPick')[0].dispatch('click');
            panel.findAll(lastNameRow, 'fieldEditorSave')[0].dispatch('click');
            expect(sectionOf(lastNameRow)).toContain('updaterFieldsToFillRows');

            panel.findAll(lastNameRow, 'updaterFieldChoose')[0].dispatch('click');
            expect(sectionOf(lastNameRow)).toContain('updaterOtherFieldsRows');
            expect(panel.findAll(lastNameRow, 'updaterEditedValue')[0].textContent).toBe(LAST_NAME_ENTRY.expressions.snowfakery);

            panel.findAll(lastNameRow, 'updaterFieldChoose')[0].dispatch('click');
            expect(sectionOf(lastNameRow)).toContain('updaterFieldsToFillRows');
            panel.findAll(contactObject, 'updaterNewRecordsGenerate')[0].dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0].fields).toContainEqual({ fieldApiName: 'LastName', value: LAST_NAME_ENTRY.expressions.snowfakery });

        });

        it('✎ asks Hard-coded value or Faker function (#808): it opens on the recipe\'s expression, Faker function lists inside the editor, and Hard-coded value keeps its own text', () => {

            const { panel, contactObject, rowNamed } = openGenerateView();
            panel.findAll(rowNamed('LastName'), 'updaterFieldEdit')[0].dispatch('click');
            const editorElement = panel.findAll(rowNamed('LastName'), 'updaterFieldEditor')[0];
            const inputElement = panel.findAll(editorElement, 'fieldEditorInput')[0];
            const recipeExpression = inputElement.value;

            expect(pressedSourceOf(panel, editorElement)).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            expect(recipeExpression).toStartWith('${{');
            expect(panel.findAll(editorElement, 'fakerPicker')).toEqual([]);

            sourceButtonNamed(panel, editorElement, RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL).dispatch('click');
            const pickerElement = panel.findAll(editorElement, 'fakerPicker')[0];
            expect(posted(panel, 'exampleAdapterFakerCatalogEntry')[0]).toMatchObject({ objectApiName: 'Contact', fieldApiName: 'LastName', catalogEntryId: LAST_NAME_ENTRY.entryId });
            panel.findAll(entryRowOf(panel, pickerElement, LAST_NAME_ENTRY.label), 'fakerPickerPick')[0].dispatch('click');
            expect(inputElement.value).toBe(LAST_NAME_ENTRY.expressions.snowfakery);

            sourceButtonNamed(panel, editorElement, RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL).dispatch('click');
            expect(inputElement.value).toBe('');
            inputElement.value = 'Okafor';
            panel.findAll(editorElement, 'fieldEditorSave')[0].dispatch('click');

            expect(panel.findAll(rowNamed('LastName'), 'updaterEditedValue')[0].textContent).toBe('Okafor');
            panel.findAll(contactObject, 'updaterNewRecordsGenerate')[0].dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0].fields).toContainEqual({ fieldApiName: 'LastName', value: 'Okafor' });

        });

        it('closes the list on Escape, and on a second click, giving the keyboard back to "Faker?"', () => {

            const { panel, rowNamed } = openGenerateView();
            const fakerButton = panel.findAll(rowNamed('LastName'), 'updaterFieldFakerPicker')[0];

            fakerButton.dispatch('click');
            panel.findAll(rowNamed('LastName'), 'fakerPicker')[0].dispatch('keydown', { key: 'Escape', stopPropagation: () => undefined });
            expect(panel.findAll(rowNamed('LastName'), 'fakerPicker')).toEqual([]);
            expect(panel.activeElement()).toBe(fakerButton);

            fakerButton.dispatch('click');
            expect(fakerButton.attributes['aria-expanded']).toBe('true');
            fakerButton.dispatch('click');
            expect(panel.findAll(rowNamed('LastName'), 'fakerPicker')).toEqual([]);
            expect(fakerButton.attributes['aria-expanded']).toBe('false');

        });

    });

    describe('Edit existing records', () => {

        const ONE_MARKED = { markedRowIndexes: [0], changedCells: [], cutCells: [], editSummary: { markedRecordCount: 1, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } };
        // A Url COLUMN, A MULTI-SELECT PICKLIST NO ENTRY FILLS, AND A LOCKED LOOKUP
        const accountRecords = {
            objectApiName: 'Account', totalSize: 2, recordCount: 2, isTruncated: false, hiddenColumnCount: 0,
            columns: ['Id', 'Website', 'Regions__c', 'ParentId'],
            columnEdits: [{ lockReason: 'a record\'s Id is never changed', canGenerate: false }, { canGenerate: true, fieldType: 'Url' }, { canGenerate: false, fieldType: 'MultiselectPicklist' }, { lockReason: 'it is a lookup', canGenerate: false }],
            rows: [['001A', 'https://acme.test', '', '001Z'], ['001B', '', '', '']],
            ...ONE_MARKED
        };

        const openLoadedTable = (fakerService: 'faker-js' | 'snowfakery' | null = 'faker-js') => {
            const adapter = openAdapter(fakerService);
            adapter.panel.postToPanel({ command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa', objects: [accountRecords] });
            return { ...adapter, accountObject: adapter.objectNamed('Account') };
        };
        const editsPosted = (panel: any) => posted(panel, 'editUpdaterRecords');
        const position = { command: 'editUpdaterRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Account', pageIndex: 0 };

        it('puts "Faker?" right after the pencil in a marked row\'s cell whose column type has entries, and nowhere else', () => {

            const { panel, accountObject } = openLoadedTable();
            const fakerButtons = panel.findAll(accountObject, 'updaterCellFakerPicker');

            expect(fakerButtons.map((buttonElement: any) => buttonElement.attributes['aria-label'])).toEqual([`Faker? Website of Account 001A: ${RECIPE_COCKPIT_ADAPTER_FAKER_PICKER_CELL_TITLE}`]);
            const cellButtons = fakerButtons[0].parentNode.children.filter((childElement: any) => /^button$/i.test(childElement.tagName));
            expect(cellButtons.map((buttonElement: any) => buttonElement.className.split(' ').find((className: string) => className.startsWith('updaterCell')))).toEqual(['updaterCellType', 'updaterCellFakerPicker', 'updaterCellGenerate']);

        });

        it('offers no "Faker?" in a cell on a card whose recipe\'s backend is not known', () => {

            const { panel, accountObject } = openLoadedTable(null);
            expect(panel.findAll(accountObject, 'updaterCellFakerPicker')).toEqual([]);
            expect(panel.findAll(accountObject, 'updaterCellType')).toHaveLength(2);

        });

        it('opens the cell\'s box with the pick, and Save posts the entry\'s id and the position, never the text', () => {

            const { panel, accountObject } = openLoadedTable();
            panel.findAll(accountObject, 'updaterCellFakerPicker')[0].dispatch('click');
            const pickerElement = panel.findAll(accountObject, 'fakerPicker')[0];
            expect(posted(panel, 'exampleAdapterFakerCatalogEntry')[0]).toEqual({ command: 'exampleAdapterFakerCatalogEntry', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Account', fieldApiName: 'Website', catalogEntryId: URL_ENTRY.entryId });

            panel.findAll(entryRowOf(panel, pickerElement, URL_ENTRY.label), 'fakerPickerPick')[0].dispatch('click');
            const editorElement = panel.findAll(accountObject, 'updaterCellEditor')[0];
            const inputElement = panel.findAll(editorElement, 'fieldEditorInput')[0];
            expect(panel.findAll(accountObject, 'fakerPicker')).toEqual([]);
            expect(inputElement.value).toBe(URL_ENTRY.expressions['faker-js']);
            expect(editsPosted(panel)).toEqual([]);

            panel.findAll(editorElement, 'updaterCellSave')[0].dispatch('click');
            expect(editsPosted(panel)).toEqual([{ ...position, editKind: 'catalogCell', rowIndex: 0, columnIndex: 1, catalogEntryId: URL_ENTRY.entryId }]);

            // THE ANSWER REDRAWS THE TABLE, AND THE KEYBOARD'S PLACE IS THE CELL'S "Faker?"
            panel.postToPanel({ command: 'updaterRecordsPage', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', pageIndex: 0, rows: accountRecords.rows, ...ONE_MARKED, changedCells: [[0, 1]] });
            expect(panel.activeElement()).toBe(panel.findAll(accountObject, 'updaterCellFakerPicker')[0]);

        });

        it('posts an expression changed by hand as typed text, which the host refuses as it does today', () => {

            const { panel, accountObject } = openLoadedTable();
            panel.findAll(accountObject, 'updaterCellFakerPicker')[0].dispatch('click');
            panel.findAll(entryRowOf(panel, panel.findAll(accountObject, 'fakerPicker')[0], URL_ENTRY.label), 'fakerPickerPick')[0].dispatch('click');
            const editorElement = panel.findAll(accountObject, 'updaterCellEditor')[0];
            panel.findAll(editorElement, 'fieldEditorInput')[0].value = '${{faker.internet.url({ protocol: "http" })}}';
            panel.findAll(editorElement, 'updaterCellSave')[0].dispatch('click');

            expect(editsPosted(panel)).toEqual([{ ...position, editKind: 'typeCell', rowIndex: 0, columnIndex: 1, value: '${{faker.internet.url({ protocol: "http" })}}' }]);

        });

        it('closes an open list and holds "Faker?" while a run holds the records', () => {

            const { panel, accountObject } = openLoadedTable();
            panel.findAll(accountObject, 'updaterCellFakerPicker')[0].dispatch('click');
            expect(panel.findAll(accountObject, 'fakerPicker')).toHaveLength(1);

            panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'generate' });
            expect(panel.findAll(accountObject, 'fakerPicker')).toEqual([]);
            expect(panel.findAll(accountObject, 'updaterCellFakerPicker')[0].disabled).toBe(true);

            panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY });
            expect(panel.findAll(accountObject, 'updaterCellFakerPicker')[0].disabled).toBe(false);

        });

        it('the cell\'s pencil asks Hard-coded value or Faker function (#808): a literal opens on Hard-coded value, and a pick inside the editor saves as the entry\'s id', () => {

            const { panel, accountObject } = openLoadedTable();
            panel.findAll(accountObject, 'updaterCellType')[0].dispatch('click');
            const editorElement = panel.findAll(accountObject, 'updaterCellEditor')[0];
            const inputElement = panel.findAll(editorElement, 'fieldEditorInput')[0];

            expect(panel.findAll(editorElement, 'fieldValueSourceButtons')[0].attributes['aria-label']).toBe('Value source for Website of Account 001A');
            expect(pressedSourceOf(panel, editorElement)).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL]);
            expect(inputElement.value).toBe('https://acme.test');

            sourceButtonNamed(panel, editorElement, RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL).dispatch('click');
            panel.findAll(entryRowOf(panel, panel.findAll(editorElement, 'fakerPicker')[0], URL_ENTRY.label), 'fakerPickerPick')[0].dispatch('click');
            expect(inputElement.value).toBe(URL_ENTRY.expressions['faker-js']);
            expect(panel.isHidden(panel.findAll(editorElement, 'updaterCellNote')[0])).toBeTrue();

            panel.findAll(editorElement, 'updaterCellSave')[0].dispatch('click');
            expect(editsPosted(panel)).toEqual([{ ...position, editKind: 'catalogCell', rowIndex: 0, columnIndex: 1, catalogEntryId: URL_ENTRY.entryId }]);

        });

        it('says before Save that a cell takes one value when a picked expression is changed by hand, and Hard-coded value saves typed text', () => {

            const { panel, accountObject } = openLoadedTable();
            panel.findAll(accountObject, 'updaterCellFakerPicker')[0].dispatch('click');
            panel.findAll(entryRowOf(panel, panel.findAll(accountObject, 'fakerPicker')[0], URL_ENTRY.label), 'fakerPickerPick')[0].dispatch('click');
            const editorElement = panel.findAll(accountObject, 'updaterCellEditor')[0];
            const inputElement = panel.findAll(editorElement, 'fieldEditorInput')[0];
            const noteElement = panel.findAll(editorElement, 'updaterCellNote')[0];

            expect(pressedSourceOf(panel, editorElement)).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            inputElement.value = '${{faker.internet.url({ appendSlash: true })}}';
            inputElement.dispatch('input');
            expect(panel.isHidden(noteElement)).toBeFalse();
            expect(noteElement.textContent).toBe(RECIPE_COCKPIT_ADAPTER_CELL_EDITED_PICK_NOTE);

            sourceButtonNamed(panel, editorElement, RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL).dispatch('click');
            expect(panel.isHidden(noteElement)).toBeTrue();
            inputElement.value = 'https://acme.example';
            panel.findAll(editorElement, 'updaterCellSave')[0].dispatch('click');
            expect(editsPosted(panel)).toEqual([{ ...position, editKind: 'typeCell', rowIndex: 0, columnIndex: 1, value: 'https://acme.example' }]);

        });

        // A CELL IS NARROW: WITH NO FUNCTION TO CHOOSE IT DRAWS NEITHER THE CHOICE NOR THE NOTE, ONLY THE BOX IT ALWAYS HAD
        it('a column no faker function fills has no choice in its cell, only the box', () => {

            const { panel, accountObject } = openLoadedTable();
            const regionsCell = panel.findAll(accountObject, 'updaterCellType')[0].parentNode.parentNode.children[3];
            panel.findAll(regionsCell, 'updaterCellType')[0].dispatch('click');

            expect(panel.findAll(regionsCell, 'fieldValueSourceChoice')).toEqual([]);
            expect(panel.findAll(regionsCell, 'fieldEditorInput')).toHaveLength(1);

        });

        it('closes an open list when the host\'s answer redraws the table', () => {

            const { panel, accountObject } = openLoadedTable();
            panel.findAll(accountObject, 'updaterCellFakerPicker')[0].dispatch('click');
            panel.findAll(accountObject, 'updaterRowMark')[1].dispatch('click');
            panel.postToPanel({ command: 'updaterRecordsPage', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Account', pageIndex: 0, rows: accountRecords.rows, ...ONE_MARKED, markedRowIndexes: [0, 1] });

            expect(panel.findAll(accountObject, 'fakerPicker')).toEqual([]);
            expect(panel.findAll(accountObject, 'updaterCellFakerPicker')).toHaveLength(2);
            expect(panel.findAll(accountObject, 'updaterCellFakerPicker').map((buttonElement: any) => buttonElement.attributes['aria-expanded'])).toEqual(['false', 'false']);

        });

    });

});
