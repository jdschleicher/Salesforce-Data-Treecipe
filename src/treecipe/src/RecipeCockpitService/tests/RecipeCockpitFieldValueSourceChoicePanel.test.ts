import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn(), showInformationMessage: jest.fn(), showQuickPick: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RecipeCockpitDrawnModel } from '../RecipeCockpitDrawnModel';
import { RecipeFakerCatalog } from '../../RecipeFakerCatalog/RecipeFakerCatalog';
import {
    RECIPE_COCKPIT_VALUE_SOURCE_FAKER_EMPTY_HINT,
    RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL,
    RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL,
    RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_PREFIX,
    RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_SUFFIX
} from '../RecipeCockpitTreecipeFieldEditorConstants';
import { RECIPE_COCKPIT_FIXED_VALUE_UNTICKED_REASON, RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX } from '../RecipeCockpitFieldRowsConstants';
import { RECIPE_COCKPIT_PANEL_STYLESHEET } from '../RecipeCockpitPanelStylesheet.generated';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #808: ✎ first asks "Hard-coded value" or "Faker function". Faker function opens the "Faker?"
    list (#734) inside the editor; a pick fills the box, where the expression is fine-tuned before
    Save. Here: the Treecipe tab's field rows and the Branches tab's field rows, which open the
    same editor and post the same setFieldFixedValue. The Adapter's editors are in
    RecipeCockpitAdapterFakerPickerPanel.test.ts.
*/

const RUN_FOLDER_NAME = 'recipe-fakerjs-2026-12-08T00-00-00';
const TREE_KEY = 'Gizmo__c-ONLY';
const TODO_LINE = '### TODO -- REVIEW THIS LINE TO DETERMINE IF IT SHOULD BE REMOVED';
const NUMBER_EXPRESSION = '${{ faker.number.int({min: 0, max: 999}) }}';
const PICKLIST_EXPRESSION = '${{ faker.helpers.arrayElement([`cle`,`eastlake`]) }}';
const URL_ENTRY = RecipeFakerCatalog.findEntry('internet.url')!;

const GIZMO_RECIPE = [
    '- object: Gizmo__c',
    '  nickname: Gizmo__c_NickName',
    '  count: 1',
    '  fields:',
    `    Website__c: ${TODO_LINE}`,
    '    Billing_City__c: Cleveland',
    `    Q9__c: ${NUMBER_EXPRESSION}`,
    `    Status__c: ${PICKLIST_EXPRESSION}`,
    '    Account__c: Account_NickName',
    '    Total__c: READ ONLY -- formula',
    ''
].join('\n');

const posted = (panel: any, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);
const entryPickOf = (panel: any, pickerElement: any, label: string) => panel.findAll(pickerElement, 'fakerPickerEntry')
    .map((entryElement: any) => panel.findAll(entryElement, 'fakerPickerPick')[0])
    .find((pickElement: any) => pickElement.textContent === label);
const sourceButtonsOf = (panel: any, rootElement: any) => panel.findAll(rootElement, 'fieldValueSource');
const sourceButtonNamed = (panel: any, rootElement: any, label: string) => sourceButtonsOf(panel, rootElement).find((buttonElement: any) => buttonElement.textContent === label);
const pressedSourceOf = (panel: any, rootElement: any) => sourceButtonsOf(panel, rootElement)
    .filter((buttonElement: any) => buttonElement.attributes['aria-pressed'] === 'true').map((buttonElement: any) => buttonElement.textContent);

describe('RecipeCockpitService, ✎ asks "Hard-coded value" or "Faker function" (#808)', () => {

    describe('on the Treecipe tab', () => {

        let workspaceRoot: string;

        beforeEach(() => {

            workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-value-source-'));
            const runFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', RUN_FOLDER_NAME);
            fs.mkdirSync(path.join(runFolderPath, TREE_KEY), { recursive: true });
            const wrapperField = (fieldName: string, type: string, recipeValue: string, extra: Record<string, unknown> = {}) => ({ objectName: 'Gizmo__c', fieldName, fieldLabel: fieldName, type, recipeValue, ...extra });
            fs.writeFileSync(path.join(runFolderPath, 'treecipeObjectsWrapper-2026-12-08T00-00-00.json'), JSON.stringify({
                ObjectToObjectInfoMap: {
                    Gizmo__c: {
                        Fields: [
                            wrapperField('Website__c', 'Url', TODO_LINE),
                            wrapperField('Billing_City__c', 'Text', 'Cleveland', { length: 80 }),
                            wrapperField('Q9__c', 'Number', NUMBER_EXPRESSION, { precision: 3, scale: 0 }),
                            wrapperField('Status__c', 'Picklist', PICKLIST_EXPRESSION, { picklistValues: [{ fullName: 'cle' }, { fullName: 'eastlake' }] }),
                            wrapperField('Account__c', 'Lookup', 'Account_NickName', { referenceTo: 'Account' }),
                            wrapperField('Total__c', 'Currency', 'READ ONLY -- formula', { readOnlyReason: 'formula' })
                        ],
                        RelationshipDetail: { level: 0, parentObjectToFieldReferences: {} }
                    }
                },
                RecipeFiles: [{ objects: ['Gizmo__c'] }]
            }));
            fs.writeFileSync(path.join(runFolderPath, TREE_KEY, `recipe-fakerjs--${TREE_KEY}-2026-12-08T00-00-00.yml`), GIZMO_RECIPE);

        });

        afterEach(() => {
            fs.rmSync(workspaceRoot, { recursive: true, force: true });
        });

        const renderModel = (fakerService: 'faker-js' | 'snowfakery' | null = 'faker-js') => {
            const recipe = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);
            if ( fakerService ) { recipe.trees[0].fakerService = fakerService; }
            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe, renderSequence: 1 });
            panel.expandAllTrees();
            panel.objectElements().forEach((objectElement: any) => panel.expandObject(objectElement));
            return panel;
        };
        const rowOf = (panel: any, fieldApiName: string) => panel.fieldRowNamed(panel.objectElements()[0], fieldApiName);
        const editorOf = (panel: any, fieldApiName: string) => panel.findAll(rowOf(panel, fieldApiName), 'fieldEditor')[0];
        const inputOf = (panel: any, fieldApiName: string) => panel.findAll(editorOf(panel, fieldApiName), 'fieldEditorInput')[0];
        const hintOf = (panel: any, fieldApiName: string) => panel.findAll(editorOf(panel, fieldApiName), 'fieldEditorHint')[0].textContent;
        const listOf = (panel: any, fieldApiName: string) => panel.findAll(editorOf(panel, fieldApiName), 'fakerPicker')[0];
        const openPencil = (panel: any, fieldApiName: string) => panel.findAll(rowOf(panel, fieldApiName), 'treeFieldFixedValue')[0].dispatch('click');
        const saved = (panel: any) => posted(panel, 'setFieldFixedValue');

        test('a TODO field opens on Faker function with an empty box and the list open inside the editor, the keyboard in its search', () => {

            const panel = renderModel();
            openPencil(panel, 'Website__c');

            const groupElement = panel.findAll(editorOf(panel, 'Website__c'), 'fieldValueSourceButtons')[0];
            expect(groupElement.attributes).toMatchObject({ role: 'group', 'aria-label': 'Value source for Gizmo__c.Website__c' });
            expect(sourceButtonsOf(panel, editorOf(panel, 'Website__c')).map((buttonElement: any) => buttonElement.textContent)).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL, RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            expect(pressedSourceOf(panel, editorOf(panel, 'Website__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            expect(inputOf(panel, 'Website__c').value).toBe('');
            expect(hintOf(panel, 'Website__c')).toBe(RECIPE_COCKPIT_VALUE_SOURCE_FAKER_EMPTY_HINT);
            expect(listOf(panel, 'Website__c')).toBeDefined();
            expect(panel.activeElement()).toBe(panel.findAll(listOf(panel, 'Website__c'), 'fakerPickerSearch')[0]);
            expect(sourceButtonNamed(panel, editorOf(panel, 'Website__c'), RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL).attributes['aria-expanded']).toBe('true');
            // THE SUGGESTED ENTRIES' EXAMPLES ARE ASKED FOR AS THE "Faker?" LIST'S ARE
            expect(posted(panel, 'exampleFakerCatalogEntry')[0]).toMatchObject({ treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Website__c', catalogEntryId: URL_ENTRY.entryId });

        });

        test('a pick fills the box and closes the list; the expression is fine-tuned there, and Save posts it as typed', () => {

            const panel = renderModel();
            openPencil(panel, 'Website__c');
            entryPickOf(panel, listOf(panel, 'Website__c'), URL_ENTRY.label).dispatch('click');

            expect(listOf(panel, 'Website__c')).toBeUndefined();
            expect(inputOf(panel, 'Website__c').value).toBe(URL_ENTRY.expressions['faker-js']);
            expect(panel.activeElement()).toBe(inputOf(panel, 'Website__c'));
            expect(pressedSourceOf(panel, editorOf(panel, 'Website__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            expect(hintOf(panel, 'Website__c')).toStartWith('Saved as a faker expression');
            expect(saved(panel)).toEqual([]);

            const fineTuned = '${{faker.internet.url({ appendSlash: true })}}';
            inputOf(panel, 'Website__c').value = fineTuned;
            panel.findAll(editorOf(panel, 'Website__c'), 'fieldEditorSave')[0].dispatch('click');

            expect(saved(panel)).toEqual([{ command: 'setFieldFixedValue', treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Website__c', value: fineTuned }]);

        });

        test('a field holding a literal opens on Hard-coded value with it in the box, and no list', () => {

            const panel = renderModel();
            openPencil(panel, 'Billing_City__c');

            expect(pressedSourceOf(panel, editorOf(panel, 'Billing_City__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL]);
            expect(inputOf(panel, 'Billing_City__c').value).toBe('Cleveland');
            expect(listOf(panel, 'Billing_City__c')).toBeUndefined();
            expect(panel.activeElement()).toBe(inputOf(panel, 'Billing_City__c'));

        });

        test('a saved value starting with # is a literal, not a TODO: it opens on Hard-coded value in the box, and Save keeps it', () => {

            const recipe = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);
            recipe.trees[0].fakerService = 'faker-js';
            recipe.trees[0].fixedValues = [{ objectApiName: 'Gizmo__c', fieldApiName: 'Billing_City__c', value: '#FF0000', kind: 'text' }];
            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe, renderSequence: 1 });
            panel.expandAllTrees();
            panel.objectElements().forEach((objectElement: any) => panel.expandObject(objectElement));
            openPencil(panel, 'Billing_City__c');

            expect(pressedSourceOf(panel, editorOf(panel, 'Billing_City__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL]);
            expect(inputOf(panel, 'Billing_City__c').value).toBe('#FF0000');
            expect(listOf(panel, 'Billing_City__c')).toBeUndefined();

            panel.findAll(editorOf(panel, 'Billing_City__c'), 'fieldEditorSave')[0].dispatch('click');

            expect(saved(panel)).toEqual([{ command: 'setFieldFixedValue', treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Billing_City__c', value: '#FF0000' }]);

        });

        test('a field holding an expression opens on Faker function with it in the box; the list opens on a click of Faker function', () => {

            const panel = renderModel();
            openPencil(panel, 'Q9__c');
            const fakerButton = sourceButtonNamed(panel, editorOf(panel, 'Q9__c'), RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL);

            expect(pressedSourceOf(panel, editorOf(panel, 'Q9__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            expect(inputOf(panel, 'Q9__c').value).toBe(NUMBER_EXPRESSION);
            expect(listOf(panel, 'Q9__c')).toBeUndefined();
            expect(fakerButton.attributes['aria-expanded']).toBe('false');

            fakerButton.dispatch('click');
            expect(listOf(panel, 'Q9__c')).toBeDefined();
            expect(fakerButton.attributes['aria-expanded']).toBe('true');
            fakerButton.dispatch('click');
            expect(listOf(panel, 'Q9__c')).toBeUndefined();
            expect(inputOf(panel, 'Q9__c').value).toBe(NUMBER_EXPRESSION);

        });

        test('each choice keeps its own text until Save or Cancel; Hard-coded value closes the list', () => {

            const panel = renderModel();
            openPencil(panel, 'Billing_City__c');
            const hardCodedButton = sourceButtonNamed(panel, editorOf(panel, 'Billing_City__c'), RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL);
            const fakerButton = sourceButtonNamed(panel, editorOf(panel, 'Billing_City__c'), RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL);
            inputOf(panel, 'Billing_City__c').value = 'Austin';

            fakerButton.dispatch('click');
            expect(inputOf(panel, 'Billing_City__c').value).toBe('');
            expect(listOf(panel, 'Billing_City__c')).toBeDefined();
            inputOf(panel, 'Billing_City__c').value = '${{faker.location.city()}}';

            hardCodedButton.dispatch('click');
            expect(listOf(panel, 'Billing_City__c')).toBeUndefined();
            expect(pressedSourceOf(panel, editorOf(panel, 'Billing_City__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_HARD_CODED_LABEL]);
            expect(inputOf(panel, 'Billing_City__c').value).toBe('Austin');
            expect(panel.activeElement()).toBe(inputOf(panel, 'Billing_City__c'));

            fakerButton.dispatch('click');
            expect(inputOf(panel, 'Billing_City__c').value).toBe('${{faker.location.city()}}');

            // CANCEL CLOSES THE EDITOR AND ITS LIST; OPENED AGAIN, IT STARTS FROM WHAT THE FIELD HOLDS
            panel.findAll(editorOf(panel, 'Billing_City__c'), 'fieldEditorCancel')[0].dispatch('click');
            expect(panel.findAll(rowOf(panel, 'Billing_City__c'), 'fakerPicker')).toEqual([]);
            openPencil(panel, 'Billing_City__c');
            expect(inputOf(panel, 'Billing_City__c').value).toBe('Cleveland');
            expect(saved(panel)).toEqual([]);

        });

        test('Escape in the list closes only the list; the editor stays open with its text', () => {

            const panel = renderModel();
            openPencil(panel, 'Website__c');
            listOf(panel, 'Website__c').dispatch('keydown', { key: 'Escape' });

            expect(listOf(panel, 'Website__c')).toBeUndefined();
            expect(panel.isHidden(editorOf(panel, 'Website__c'))).toBeFalse();
            expect(panel.activeElement()).toBe(sourceButtonNamed(panel, editorOf(panel, 'Website__c'), RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL));

        });

        test('a refusal is written under the box, and the choice and the text stay as they were', () => {

            const panel = renderModel();
            openPencil(panel, 'Q9__c');
            inputOf(panel, 'Q9__c').value = '${{ a }} ${{ b }}';
            panel.findAll(editorOf(panel, 'Q9__c'), 'fieldEditorSave')[0].dispatch('click');
            panel.postToPanel({ command: 'fieldEditResult', renderSequence: 1, treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Q9__c', edit: 'fixedValue', refusal: 'Not saved: one ${{ ... }} only.' });

            const refusalElement = panel.findAll(editorOf(panel, 'Q9__c'), 'fieldEditorRefusal')[0];
            expect(panel.isHidden(refusalElement)).toBeFalse();
            expect(refusalElement.textContent).toBe('Not saved: one ${{ ... }} only.');
            expect(inputOf(panel, 'Q9__c').value).toBe('${{ a }} ${{ b }}');
            expect(pressedSourceOf(panel, editorOf(panel, 'Q9__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);

        });

        test('a picklist has no choice: a note says no function fits, and its box holds its expression as before', () => {

            const panel = renderModel();
            openPencil(panel, 'Status__c');

            expect(sourceButtonsOf(panel, editorOf(panel, 'Status__c'))).toEqual([]);
            expect(panel.findAll(editorOf(panel, 'Status__c'), 'fieldValueSourceNote')[0].textContent).toBe(RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_PREFIX + 'Picklist' + RECIPE_COCKPIT_VALUE_SOURCE_NO_FAKER_SUFFIX);
            expect(inputOf(panel, 'Status__c').value).toBe(PICKLIST_EXPRESSION);
            expect(panel.activeElement()).toBe(inputOf(panel, 'Status__c'));

        });

        test('a lookup keeps its record Id box, with no choice and no note', () => {

            const panel = renderModel();
            openPencil(panel, 'Account__c');

            expect(panel.findAll(editorOf(panel, 'Account__c'), 'fieldValueSourceChoice')).toEqual([]);
            expect(inputOf(panel, 'Account__c').attributes['aria-label']).toBe('Record Id for Gizmo__c.Account__c');

        });

        test('a card whose recipe\'s backend is not known has no list: the note says so', () => {

            const panel = renderModel(null);
            openPencil(panel, 'Website__c');

            expect(sourceButtonsOf(panel, editorOf(panel, 'Website__c'))).toEqual([]);
            expect(panel.findAll(editorOf(panel, 'Website__c'), 'fieldValueSourceNote')).toHaveLength(1);
            expect(inputOf(panel, 'Website__c').value).toBe(TODO_LINE);

        });

        test('a read-only field keeps ✎ locked with its reason', () => {

            const panel = renderModel();
            const pencilElement = panel.findAll(rowOf(panel, 'Total__c'), 'treeFieldFixedValue')[0];

            expect(pencilElement.disabled).toBeTrue();
            expect(pencilElement.attributes.title).toBe('Cannot be edited: ' + RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX + 'formula');

        });

        test('"Faker?" beside ✎ still opens ✎ with its pick, on Faker function', () => {

            const panel = renderModel();
            panel.findAll(rowOf(panel, 'Website__c'), 'treeFieldFakerPicker')[0].dispatch('click');
            const rowListElement = panel.findAll(rowOf(panel, 'Website__c'), 'fakerPicker')[0];
            entryPickOf(panel, rowListElement, URL_ENTRY.label).dispatch('click');

            expect(inputOf(panel, 'Website__c').value).toBe(URL_ENTRY.expressions['faker-js']);
            expect(pressedSourceOf(panel, editorOf(panel, 'Website__c'))).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            expect(listOf(panel, 'Website__c')).toBeUndefined();

        });

        test('the choice is styled from the palette: its buttons from createButton, the one in use filled', () => {

            const panel = renderModel();
            openPencil(panel, 'Billing_City__c');
            const [hardCodedButton, fakerButton] = sourceButtonsOf(panel, editorOf(panel, 'Billing_City__c'));

            expect(hardCodedButton.className.split(' ')).toIncludeAllMembers(['sdtButton', 'sdtButton-primary', 'sdtButton-compact']);
            expect(fakerButton.className.split(' ')).toIncludeAllMembers(['sdtButton', 'sdtButton-secondary', 'sdtButton-compact']);
            expect(RECIPE_COCKPIT_PANEL_STYLESHEET).toContain('.fieldValueSourceChoice');
            expect(/\.fieldValueSource[A-Za-z]*\s*\{[^}]*#[0-9a-fA-F]{3,6}/.test(RECIPE_COCKPIT_PANEL_STYLESHEET)).toBeFalse();

        });

    });

    describe('on the Branches tab', () => {

        const BRANCHES_ROOT = path.join(__dirname, 'mocks', 'branchesWorkspace');
        const BRANCHES_TREE_KEY = 'Account-thru-Case';

        const loadBranchesRecipe = () => {
            const recipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(BRANCHES_ROOT, 'treecipe', 'GeneratedRecipes')),
                BRANCHES_ROOT, 'recipe-2026-11-20T10-00-00').recipeViewModel;
            recipe.trees.forEach(tree => { tree.fakerService = 'snowfakery'; });
            return recipe;
        };
        const postCounts = (panel: any, renderSequence: number) => {
            panel.postToPanel({ command: 'treeBranchChoices', renderSequence, treeKey: BRANCHES_TREE_KEY, markedSharedObjectApiNames: [], markedNotSharedObjectApiNames: [] });
            panel.postToPanel({ command: 'treeBranchHeat', renderSequence, treeKey: BRANCHES_TREE_KEY, orgLabel: 'qa', rootObjectApiName: 'Account', whereClause: '', isRootSampled: false,
                objectCounts: [{ objectApiName: 'Account', status: 'counted', recordCount: 2, isUnderPartialSet: false }, { objectApiName: 'Case', status: 'counted', recordCount: 2, isUnderPartialSet: false }] });
            panel.postToPanel({ command: 'treeBranchFieldHeat', renderSequence, treeKey: BRANCHES_TREE_KEY, orgLabel: 'qa',
                objectCounts: [{ objectApiName: 'Case', status: 'counted', recordCount: 2, isUnderPartialSet: false, fieldCounts: [{ fieldApiName: 'Subject', status: 'counted', filledCount: 0 }] }] });
        };
        const openCaseFields = (beforeOpening: (panel: any) => void = () => undefined) => {
            const panel = runPanelScript({});
            panel.postToPanel({ command: 'recipeData', recipe: loadBranchesRecipe(), renderSequence: 3 });
            panel.postToPanel({ command: 'rendered' });
            panel.expandAllTrees();
            const card = () => panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeTitle')[0].textContent === BRANCHES_TREE_KEY);
            panel.openTab(card(), 'Branches');
            postCounts(panel, 3);
            beforeOpening(panel);
            const tabPanel = () => panel.tabPanelOf(card(), 'treeBranches');
            panel.findAll(tabPanel(), 'treeBranchFieldsToggle')[0].dispatch('click');
            const branchRowOf = (fieldApiName: string) => panel.findAll(tabPanel(), 'treeBranchFieldList')[0].children
                .find((rowElement: any) => panel.findAll(rowElement, 'treeFieldName')[0].textContent === fieldApiName);
            return { panel, card, tabPanel, branchRowOf };
        };

        test('a field row has ✎ and "Faker?" before its name, as the Treecipe tab\'s row does; a lookup has ✎ only', () => {

            const { panel, branchRowOf } = openCaseFields();
            const subjectHeader = branchRowOf('Subject').children[0];

            expect(subjectHeader.children[0].className.split(' ')).toContain('treeFieldFixedValue');
            expect(subjectHeader.children[1].className.split(' ')).toContain('treeFieldFakerPicker');
            expect(subjectHeader.children[0].disabled).toBeFalse();
            expect(panel.findAll(branchRowOf('AccountId'), 'treeFieldFixedValue')).toHaveLength(1);
            expect(panel.findAll(branchRowOf('AccountId'), 'treeFieldFakerPicker')).toEqual([]);

        });

        test('✎ opens the same editor under the Branches row, and Save posts the Treecipe tab\'s setFieldFixedValue with the card\'s names', () => {

            const { panel, branchRowOf } = openCaseFields();
            panel.findAll(branchRowOf('Subject'), 'treeFieldFixedValue')[0].dispatch('click');
            const editorElement = panel.findAll(branchRowOf('Subject'), 'fieldEditor')[0];

            expect(editorElement.attributes['aria-label']).toBe('Edit Case.Subject');
            expect(pressedSourceOf(panel, editorElement)).toEqual([RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL]);
            expect(panel.findAll(editorElement, 'fieldEditorInput')[0].value).toBe('${{fake.Sentence}}');

            panel.findAll(editorElement, 'fieldEditorInput')[0].value = '${{fake.Sentence(nb_words=4)}}';
            panel.findAll(editorElement, 'fieldEditorSave')[0].dispatch('click');

            expect(posted(panel, 'setFieldFixedValue')).toEqual([{ command: 'setFieldFixedValue', treeKey: BRANCHES_TREE_KEY, objectApiName: 'Case', fieldApiName: 'Subject', value: '${{fake.Sentence(nb_words=4)}}' }]);

        });

        test('Faker function lists the card\'s backend\'s entries inside the editor, and a pick fills the box', () => {

            const { panel, branchRowOf } = openCaseFields();
            panel.findAll(branchRowOf('Subject'), 'treeFieldFixedValue')[0].dispatch('click');
            const editorElement = panel.findAll(branchRowOf('Subject'), 'fieldEditor')[0];
            sourceButtonNamed(panel, editorElement, RECIPE_COCKPIT_VALUE_SOURCE_FAKER_LABEL).dispatch('click');
            const listElement = panel.findAll(editorElement, 'fakerPicker')[0];
            const [firstPick] = panel.findAll(listElement, 'fakerPickerPick');
            const pickedEntry = RecipeFakerCatalog.entries.find(entry => entry.label === firstPick.textContent)!;

            firstPick.dispatch('click');
            expect(panel.findAll(editorElement, 'fieldEditorInput')[0].value).toBe(pickedEntry.expressions.snowfakery);

        });

        test('a refusal is written under the Branches row\'s box', () => {

            const { panel, branchRowOf } = openCaseFields();
            panel.findAll(branchRowOf('Subject'), 'treeFieldFixedValue')[0].dispatch('click');
            panel.findAll(branchRowOf('Subject'), 'fieldEditorSave')[0].dispatch('click');
            panel.postToPanel({ command: 'fieldEditResult', renderSequence: 3, treeKey: BRANCHES_TREE_KEY, objectApiName: 'Case', fieldApiName: 'Subject', edit: 'fixedValue', refusal: 'Not saved: the recipe file changed.' });

            const refusalElement = panel.findAll(branchRowOf('Subject'), 'fieldEditorRefusal')[0];
            expect(panel.isHidden(refusalElement)).toBeFalse();
            expect(refusalElement.textContent).toBe('Not saved: the recipe file changed.');

        });

        test('✎ is locked with the Treecipe tab\'s reason on a field the reader unticked', () => {

            const { panel, branchRowOf } = openCaseFields(panelBeforeOpening => panelBeforeOpening.postToPanel({ command: 'objectSelection', treeKey: BRANCHES_TREE_KEY, renderSequence: 3,
                fieldSelection: { objects: [{ objectApiName: 'Case', excludedFieldApiNames: ['Subject'] }] } }));
            const pencilElement = panel.findAll(branchRowOf('Subject'), 'treeFieldFixedValue')[0];

            expect(pencilElement.disabled).toBeTrue();
            expect(pencilElement.attributes.title).toBe('Cannot be edited: ' + RECIPE_COCKPIT_FIXED_VALUE_UNTICKED_REASON);
            expect(panel.findAll(branchRowOf('Subject'), 'treeFieldFakerPicker')[0].disabled).toBeTrue();

        });

        test('the router takes a Branches row\'s Save as the Treecipe tab\'s, only for a field the rendered model draws', () => {

            const panelState = RecipeCockpitService.buildInitialPanelState(BRANCHES_ROOT);
            const recipe = loadBranchesRecipe();
            panelState.recipeDataMessage = { command: 'recipeData', recipe: recipe, renderSequence: 3 };
            panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(recipe);
            const branchSave = { command: 'setFieldFixedValue', treeKey: BRANCHES_TREE_KEY, objectApiName: 'Case', value: '${{fake.Sentence(nb_words=4)}}' };

            expect(RecipeCockpitService.routePanelMessage({ ...branchSave, fieldApiName: 'Subject' } as any, panelState)).toMatchObject({ kind: 'setFieldFixedValue', objectApiName: 'Case', fieldApiName: 'Subject' });
            expect(RecipeCockpitService.routePanelMessage({ ...branchSave, fieldApiName: 'Description' } as any, panelState)).toBeUndefined();
            expect(RecipeCockpitService.routePanelMessage({ ...branchSave, fieldApiName: 'Subject', objectApiName: 'Contact' } as any, panelState)).toBeUndefined();

        });

        test('after the model a save redraws, the opened field rows open again once the held counts are posted again', () => {

            const { panel, branchRowOf } = openCaseFields();
            panel.postToPanel({ command: 'recipeData', recipe: loadBranchesRecipe(), renderSequence: 4 });
            panel.postToPanel({ command: 'rendered' });
            postCounts(panel, 4);

            expect(branchRowOf('Subject')).toBeDefined();
            expect(panel.findAll(branchRowOf('Subject'), 'treeBranchFieldCount')[0].textContent).toBe('0 of 2 · 0%');

        });

        test('after the redraw a save brings, the Branches row and the Treecipe tab\'s row show the same edit', () => {

            const { panel, card, branchRowOf } = openCaseFields();
            const savedRecipe = loadBranchesRecipe();
            savedRecipe.trees.find(tree => tree.treeKey === BRANCHES_TREE_KEY)!.fixedValues = [{ objectApiName: 'Case', fieldApiName: 'Subject', value: '${{fake.Sentence(nb_words=4)}}', kind: 'expression' }];
            panel.postToPanel({ command: 'recipeData', recipe: savedRecipe, renderSequence: 4 });
            panel.postToPanel({ command: 'rendered' });
            postCounts(panel, 4);

            const caseObjectElement = panel.findAll(card(), 'treeObject').find((objectElement: any) => panel.objectNameOf(objectElement) === 'Case');
            panel.expandObject(caseObjectElement);
            const treecipePencil = panel.findAll(panel.fieldRowNamed(caseObjectElement, 'Subject'), 'treeFieldFixedValue')[0];
            const branchesPencil = panel.findAll(branchRowOf('Subject'), 'treeFieldFixedValue')[0];

            expect(branchesPencil.attributes['aria-pressed']).toBe('true');
            expect(branchesPencil.attributes['aria-pressed']).toBe(treecipePencil.attributes['aria-pressed']);
            expect(branchesPencil.attributes.title).toBe(treecipePencil.attributes.title);

        });

    });

});
