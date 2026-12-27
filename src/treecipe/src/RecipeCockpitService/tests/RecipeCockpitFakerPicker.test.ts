import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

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
import { RecipeCockpitTreecipeHost } from '../RecipeCockpitTreecipeHost';
import { RecipeCockpitFakerValueGeneration } from '../RecipeCockpitFakerValueGeneration';
import { RecipeFakerCatalog } from '../../RecipeFakerCatalog/RecipeFakerCatalog';
import { SnowfakeryRecipeProcessor } from '../../FakerRecipeProcessor/SnowfakeryRecipeProcessor/SnowfakeryRecipeProcessor';
import {
    RECIPE_COCKPIT_FAKER_PICKER_LABEL,
    RECIPE_COCKPIT_FAKER_PICKER_LOCKED_PREFIX
} from '../RecipeCockpitTreecipeFieldEditorConstants';
import { RECIPE_COCKPIT_FIXED_VALUE_UNTICKED_REASON, RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX } from '../RecipeCockpitFieldRowsConstants';
import { RECIPE_COCKPIT_PANEL_STYLESHEET } from '../RecipeCockpitPanelStylesheet.generated';
import { IRecipeCockpitPanelState, IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #734: a "Faker?" button right after a field row's ✎ lists the RecipeFakerCatalog entries for the
    field's type, those its name suits first, each with an example its card's own backend generates
    through "Test faker value"'s path (#718). A pick fills ✎'s box; nothing is written until Save.
*/

const RUN_FOLDER_NAME = 'recipe-fakerjs-2026-11-30T00-00-00';
const TREE_KEY = 'Gizmo__c-ONLY';

const URL_EXPRESSION = '${{ faker.internet.url() }}';
const TEXT_EXPRESSION = '${{ faker.lorem.text(5).substring(0, 255) }}';
const PHONE_EXPRESSION = "${{ faker.phone.number({style:'national'}) }}";
const NUMBER_EXPRESSION = '${{ faker.number.int({min: 0, max: 999}) }}';
const DATE_EXPRESSION = "${{ faker.date.past({ years: 1 }).toISOString().split('T')[0] }}";
const PICKLIST_EXPRESSION = '${{ faker.helpers.arrayElement([`cle`,`eastlake`]) }}';

const GIZMO_RECIPE = [
    '- object: Gizmo__c',
    '  nickname: Gizmo__c_NickName',
    '  count: 1',
    '  fields:',
    `    Website__c: ${URL_EXPRESSION}`,
    `    Billing_City__c: ${TEXT_EXPRESSION}`,
    '    Fax__c: |',
    `      ${PHONE_EXPRESSION}`,
    `    Q9__c: ${NUMBER_EXPRESSION}`,
    '    Close_Date__c: |',
    `      ${DATE_EXPRESSION}`,
    `    Status__c: ${PICKLIST_EXPRESSION}`,
    '    Account__c: Account_NickName',
    '    Total__c: READ ONLY -- formula',
    ''
].join('\n');

describe('RecipeCockpitService, "Faker?" beside a field row\'s ✎ (#734)', () => {

    let workspaceRoot: string;
    let recipeFilePath: string;

    beforeEach(() => {

        workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-faker-picker-'));
        const runFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', RUN_FOLDER_NAME);
        fs.mkdirSync(path.join(runFolderPath, TREE_KEY), { recursive: true });

        const wrapperField = (fieldName: string, fieldLabel: string, type: string, recipeValue: string, extra: Record<string, unknown> = {}) => ({ objectName: 'Gizmo__c', fieldName, fieldLabel, type, recipeValue, ...extra });
        fs.writeFileSync(path.join(runFolderPath, 'treecipeObjectsWrapper-2026-11-30T00-00-00.json'), JSON.stringify({
            ObjectToObjectInfoMap: {
                Gizmo__c: {
                    Fields: [
                        wrapperField('Website__c', 'Website', 'Url', URL_EXPRESSION),
                        wrapperField('Billing_City__c', 'Billing City', 'Text', TEXT_EXPRESSION, { length: 80 }),
                        wrapperField('Fax__c', 'Fax', 'Phone', PHONE_EXPRESSION),
                        wrapperField('Q9__c', 'Q9', 'Number', NUMBER_EXPRESSION, { precision: 3, scale: 0 }),
                        wrapperField('Close_Date__c', 'Close Date', 'Date', DATE_EXPRESSION),
                        wrapperField('Status__c', 'Status', 'Picklist', PICKLIST_EXPRESSION, { picklistValues: [{ fullName: 'cle' }, { fullName: 'eastlake' }] }),
                        wrapperField('Account__c', 'Account', 'Lookup', 'Account_NickName', { referenceTo: 'Account' }),
                        wrapperField('Total__c', 'Total', 'Currency', 'READ ONLY -- formula', { readOnlyReason: 'formula' })
                    ],
                    RelationshipDetail: { level: 0, parentObjectToFieldReferences: {} }
                }
            },
            RecipeFiles: [{ objects: ['Gizmo__c'] }]
        }));
        recipeFilePath = path.join(runFolderPath, TREE_KEY, `recipe-fakerjs--${TREE_KEY}-2026-11-30T00-00-00.yml`);
        fs.writeFileSync(recipeFilePath, GIZMO_RECIPE);

    });

    afterEach(() => {
        fs.rmSync(workspaceRoot, { recursive: true, force: true });
    });

    const loadModel = (fakerService: 'faker-js' | 'snowfakery' | null = 'faker-js'): IRecipeCockpitRecipeViewModel => {
        const recipe = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);
        if ( fakerService ) { recipe.trees[0].fakerService = fakerService; }
        return recipe;
    };

    const buildDrawnPanelState = (recipeChanges: (recipe: IRecipeCockpitRecipeViewModel) => void = () => undefined): IRecipeCockpitPanelState => {
        const loadedRecipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes')), workspaceRoot, RUN_FOLDER_NAME);
        const panelState = RecipeCockpitService.buildInitialPanelState(workspaceRoot);
        recipeChanges(loadedRecipe.recipeViewModel);
        panelState.recipeDataMessage = { command: 'recipeData', recipe: loadedRecipe.recipeViewModel, renderSequence: 4 };
        panelState.treeHistoryTargets = loadedRecipe.treeHistoryTargets;
        panelState.treeHistoryAllowLists = RecipeCockpitDrawnModel.collectTreeHistoryAllowLists(loadedRecipe.recipeViewModel);
        return panelState;
    };

    describe('the card\'s backend on the posted model', () => {

        test('a faker-js run\'s card says faker-js, read from its recipe\'s path; a card with no recipe to run says nothing', () => {

            const panelState = RecipeCockpitService.buildInitialPanelState(workspaceRoot);
            const fakePanel = { webview: { postMessage: jest.fn() } } as any;
            const previousPanel = ( RecipeCockpitService as any ).recipeCockpitPanel;
            const previousPanelState = ( RecipeCockpitService as any ).recipeCockpitPanelState;
            const previousWorkspaceState = ( RecipeCockpitService as any ).recipeCockpitWorkspaceState;
            ( RecipeCockpitService as any ).recipeCockpitPanel = fakePanel;
            ( RecipeCockpitService as any ).recipeCockpitPanelState = panelState;
            ( RecipeCockpitService as any ).recipeCockpitWorkspaceState = { get: () => undefined, update: async () => undefined };

            try {
                const loadedRecipe = RecipeCockpitModelBuild.loadRecipeRunByRuns(RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes')), workspaceRoot, RUN_FOLDER_NAME);
                expect(loadedRecipe.recipeViewModel.trees[0]).not.toHaveProperty('fakerService');
                ( RecipeCockpitService as any ).renderRecipeModel(fakePanel, loadedRecipe);
                expect(panelState.recipeDataMessage?.recipe.trees[0].fakerService).toBe('faker-js');

                loadedRecipe.treeHistoryTargets.runFakerRecipeFilePathsByTreeKey.delete(TREE_KEY);
                delete loadedRecipe.recipeViewModel.trees[0].fakerService;
                ( RecipeCockpitService as any ).renderRecipeModel(fakePanel, loadedRecipe);
                expect(panelState.recipeDataMessage?.recipe.trees[0]).not.toHaveProperty('fakerService');
            } finally {
                ( RecipeCockpitService as any ).recipeCockpitPanel = previousPanel;
                ( RecipeCockpitService as any ).recipeCockpitPanelState = previousPanelState;
                ( RecipeCockpitService as any ).recipeCockpitWorkspaceState = previousWorkspaceState;
            }

        });

    });

    describe('the panel script', () => {

        const renderModel = (fakerService: 'faker-js' | 'snowfakery' | null = 'faker-js') => {
            const panel = runPanelScript();
            panel.postToPanel({ command: 'recipeData', recipe: loadModel(fakerService), renderSequence: 1 });
            panel.expandAllTrees();
            panel.objectElements().forEach((objectElement: any) => panel.expandObject(objectElement));
            return panel;
        };
        const gizmoRow = (panel: any, fieldApiName: string) => panel.fieldRowNamed(panel.objectElements()[0], fieldApiName);
        const fakerButtonOf = (panel: any, fieldApiName: string) => panel.findAll(gizmoRow(panel, fieldApiName), 'treeFieldFakerPicker')[0];
        const pencilOf = (panel: any, fieldApiName: string) => panel.findAll(gizmoRow(panel, fieldApiName), 'treeFieldFixedValue')[0];
        const pickerOf = (panel: any, fieldApiName: string) => panel.findAll(gizmoRow(panel, fieldApiName), 'fakerPicker')[0];
        const typeIntoPickerSearch = (panel: any, fieldApiName: string, searchText: string) => {
            const searchElement = panel.findAll(pickerOf(panel, fieldApiName), 'fakerPickerSearch')[0];
            searchElement.value = searchText;
            searchElement.dispatch('input');
        };
        const visiblePickLabels = (panel: any, fieldApiName: string) => panel.findAll(pickerOf(panel, fieldApiName), 'fakerPickerEntry')
            .filter((entryElement: any) => !panel.isHidden(entryElement))
            .map((entryElement: any) => panel.findAll(entryElement, 'fakerPickerPick')[0].textContent);
        const headingsOf = (panel: any, fieldApiName: string) => panel.findAll(pickerOf(panel, fieldApiName), 'fakerPickerHeading')
            .filter((headingElement: any) => !panel.isHidden(headingElement)).map((headingElement: any) => headingElement.textContent);
        const exampleRequests = (panel: any) => panel.postedHostMessages.filter((message: any) => message.command === 'exampleFakerCatalogEntry');
        const entryRowOf = (panel: any, fieldApiName: string, label: string) => panel.findAll(pickerOf(panel, fieldApiName), 'fakerPickerEntry')
            .find((entryElement: any) => panel.findAll(entryElement, 'fakerPickerPick')[0].textContent === label);
        const exampleTextOf = (panel: any, fieldApiName: string, label: string) => {
            const exampleElement = panel.findAll(entryRowOf(panel, fieldApiName, label), 'fakerPickerExample')[0];
            return panel.isHidden(exampleElement) ? '' : exampleElement.textContent;
        };
        const answer = (panel: any, fieldApiName: string, catalogEntryId: string, outcome: { exampleText?: string; refusal?: string }, renderSequence = 1) =>
            panel.postToPanel({ command: 'fakerCatalogExample', renderSequence, treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName, catalogEntryId, ...outcome });
        const openPicker = (panel: any, fieldApiName: string) => fakerButtonOf(panel, fieldApiName).dispatch('click');

        test('draws a "Faker?" button right after ✎, from createButton, on each field whose type has entries', () => {

            const panel = renderModel();

            ['Website__c', 'Billing_City__c', 'Fax__c', 'Q9__c'].forEach(fieldApiName => {
                const buttonElement = fakerButtonOf(panel, fieldApiName);
                const headerElement = pencilOf(panel, fieldApiName).parentNode;
                expect(headerElement.children[headerElement.children.indexOf(pencilOf(panel, fieldApiName)) + 1]).toBe(buttonElement);
                expect(buttonElement.tagName).toBe('button');
                expect(buttonElement.classList.contains('sdtButton')).toBeTrue();
                expect(buttonElement.textContent).toBe(RECIPE_COCKPIT_FAKER_PICKER_LABEL);
                expect(buttonElement.disabled).toBeFalse();
                expect(buttonElement.attributes['aria-expanded']).toBe('false');
            });

        });

        test.each([['Status__c', 'a picklist'], ['Account__c', 'a lookup']])('draws none on %s (%s): no entry fills its type', (fieldApiName) => {

            const panel = renderModel();

            expect(pencilOf(panel, fieldApiName)).toBeDefined();
            expect(fakerButtonOf(panel, fieldApiName)).toBeUndefined();

        });

        test('draws none on a card whose recipe\'s backend is not known', () => {

            const panel = renderModel(null);

            expect(fakerButtonOf(panel, 'Website__c')).toBeUndefined();

        });

        test('is locked where ✎ is, with ✎\'s reason: a read-only field, and a field the reader unticked', () => {

            const panel = renderModel();
            const totalButton = fakerButtonOf(panel, 'Total__c');

            expect(totalButton.disabled).toBeTrue();
            expect(pencilOf(panel, 'Total__c').disabled).toBeTrue();
            expect(totalButton.attributes.title).toBe(RECIPE_COCKPIT_FAKER_PICKER_LOCKED_PREFIX + RECIPE_COCKPIT_READ_ONLY_REASON_PREFIX + 'formula');

            openPicker(panel, 'Website__c');
            expect(pickerOf(panel, 'Website__c')).toBeDefined();
            panel.postToPanel({ command: 'objectSelection', treeKey: TREE_KEY, renderSequence: 1, fieldSelection: { objects: [{ objectApiName: 'Gizmo__c', excludedFieldApiNames: ['Website__c'] }] } });

            expect(fakerButtonOf(panel, 'Website__c').disabled).toBeTrue();
            expect(fakerButtonOf(panel, 'Website__c').attributes.title).toBe(RECIPE_COCKPIT_FAKER_PICKER_LOCKED_PREFIX + RECIPE_COCKPIT_FIXED_VALUE_UNTICKED_REASON);
            expect(pickerOf(panel, 'Website__c')).toBeUndefined();

        });

        test('opens under the row with keyboard focus in its search box; Website suggests the website URL first, of Url entries only', () => {

            const panel = renderModel();
            openPicker(panel, 'Website__c');
            const pickerElement = pickerOf(panel, 'Website__c');
            const searchElement = panel.findAll(pickerElement, 'fakerPickerSearch')[0];

            expect(pickerElement.parentNode).toBe(gizmoRow(panel, 'Website__c'));
            expect(pickerElement.attributes['aria-label']).toBe('Faker functions for Gizmo__c.Website__c');
            expect(panel.activeElement()).toBe(searchElement);
            expect(fakerButtonOf(panel, 'Website__c').attributes['aria-expanded']).toBe('true');
            expect(headingsOf(panel, 'Website__c')).toEqual(['Suggested for Website__c', 'Other Url functions']);
            expect(visiblePickLabels(panel, 'Website__c')).toEqual(RecipeFakerCatalog.rankForField({ fieldType: 'Url', fieldApiName: 'Website__c', fieldLabel: 'Website' })
                .suggestedEntries.concat(RecipeFakerCatalog.rankForField({ fieldType: 'Url', fieldApiName: 'Website__c', fieldLabel: 'Website' }).otherEntries).map(entry => entry.label));
            expect(visiblePickLabels(panel, 'Website__c')[0]).toBe('Website URL');

        });

        test('a Phone field lists phone entries only; a field whose name matches nothing has no Suggested heading', () => {

            const panel = renderModel();
            openPicker(panel, 'Fax__c');
            expect(visiblePickLabels(panel, 'Fax__c')).toEqual(['Phone number', 'Phone number, digits only']);

            openPicker(panel, 'Q9__c');
            expect(pickerOf(panel, 'Fax__c')).toBeUndefined();
            expect(headingsOf(panel, 'Q9__c')).toEqual(['Other Number functions']);
            expect(exampleRequests(panel).filter((message: any) => message.fieldApiName === 'Q9__c')).toEqual([]);

        });

        test('shows the card\'s own backend\'s expression only', () => {

            const fakerJsPanel = renderModel('faker-js');
            openPicker(fakerJsPanel, 'Billing_City__c');
            const fakerJsExpressions = fakerJsPanel.findAll(pickerOf(fakerJsPanel, 'Billing_City__c'), 'fakerPickerExpression').map((element: any) => element.textContent);

            const snowfakeryPanel = renderModel('snowfakery');
            openPicker(snowfakeryPanel, 'Billing_City__c');
            const snowfakeryExpressions = snowfakeryPanel.findAll(pickerOf(snowfakeryPanel, 'Billing_City__c'), 'fakerPickerExpression').map((element: any) => element.textContent);

            expect(fakerJsExpressions[0]).toBe('${{faker.location.city()}}');
            expect(snowfakeryExpressions[0]).toBe('${{fake.city}}');
            expect(fakerJsExpressions.every((expression: string) => expression.startsWith('${{faker.'))).toBeTrue();
            expect(snowfakeryExpressions.some((expression: string) => expression.includes('faker.'))).toBeFalse();

        });

        test('each entry is a two-line row header: label and category, then expression and example', () => {

            const panel = renderModel();
            openPicker(panel, 'Billing_City__c');
            const entryElement = entryRowOf(panel, 'Billing_City__c', 'City');

            expect(entryElement.classList.contains('sdtRowHeader')).toBeTrue();
            expect(entryElement.children.map((child: any) => child.className)).toEqual(['sdtRowHeaderPrimary', 'sdtRowHeaderDetail']);
            expect(entryElement.children[0].children.map((child: any) => child.textContent)).toEqual(['City', 'Location']);
            expect(entryElement.children[1].children[0].textContent).toBe('${{faker.location.city()}}');
            expect(panel.findAll(entryElement, 'fakerPickerPick')[0].attributes['aria-label']).toBe('Use City (${{faker.location.city()}}) for Gizmo__c.Billing_City__c');

        });

        test('a recommended entry carries the "Recommended" mark after its category, and comes first among the others; no other entry carries it (#859)', () => {

            const panel = renderModel();
            openPicker(panel, 'Close_Date__c');
            const todayElement = entryRowOf(panel, 'Close_Date__c', 'Today');
            const recommendedElement = panel.findAll(todayElement, 'fakerPickerRecommended')[0];

            expect(todayElement.children[0].children.map((child: any) => child.textContent)).toEqual(['Today', 'Date', 'Recommended']);
            expect(recommendedElement.title).toBe('A good first choice for this field. Salesforce accepts the value it generates as written.');
            expect(panel.findAll(entryRowOf(panel, 'Close_Date__c', 'Date in this month'), 'fakerPickerRecommended')).toEqual([]);
            expect(visiblePickLabels(panel, 'Close_Date__c').slice(0, 5)).toEqual(['Date in the next 90 days', 'Date in the next year', 'Today', 'Date in the past year', 'Date in the past 30 days']);

            openPicker(panel, 'Billing_City__c');
            expect(panel.findAll(pickerOf(panel, 'Billing_City__c'), 'fakerPickerRecommended')).toEqual([]);

        });

        test('asks for the suggested entries\' examples one at a time, showing "Generating…" until each is answered', () => {

            const panel = renderModel();
            openPicker(panel, 'Website__c');
            const suggestedEntryIds = RecipeFakerCatalog.rankForField({ fieldType: 'Url', fieldApiName: 'Website__c', fieldLabel: 'Website' }).suggestedEntries.map(entry => entry.entryId);

            expect(suggestedEntryIds.length).toBeGreaterThan(0);
            expect(exampleRequests(panel)).toEqual([{ command: 'exampleFakerCatalogEntry', treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Website__c', catalogEntryId: suggestedEntryIds[0] }]);
            expect(exampleTextOf(panel, 'Website__c', 'Website URL')).toBe('Generating…');
            expect(exampleTextOf(panel, 'Website__c', 'Domain name')).toBe('');

            answer(panel, 'Website__c', 'internet.url', { exampleText: '<b>https://cle.example</b>' });

            const urlExampleElement = panel.findAll(entryRowOf(panel, 'Website__c', 'Website URL'), 'fakerPickerExample')[0];
            expect(urlExampleElement.textContent).toBe('Example: <b>https://cle.example</b>');
            expect(urlExampleElement.children).toEqual([]);
            expect(exampleRequests(panel).map((message: any) => message.catalogEntryId)).toEqual(suggestedEntryIds.slice(0, 2));

        });

        test('a failed example says why and the entry stays pickable; an answer for another model, field or entry is ignored', () => {

            const panel = renderModel();
            openPicker(panel, 'Billing_City__c');

            answer(panel, 'Billing_City__c', 'location.city', { exampleText: 'Lakewood' }, 2);
            answer(panel, 'Website__c', 'location.city', { exampleText: 'Lakewood' });
            answer(panel, 'Billing_City__c', 'location.state', { exampleText: 'Ohio' });
            expect(exampleTextOf(panel, 'Billing_City__c', 'City')).toBe('Generating…');

            answer(panel, 'Billing_City__c', 'location.city', { refusal: 'faker-js could not generate the values of Gizmo__c: boom' });
            expect(exampleTextOf(panel, 'Billing_City__c', 'City')).toBe('No example: faker-js could not generate the values of Gizmo__c: boom');

            panel.findAll(entryRowOf(panel, 'Billing_City__c', 'City'), 'fakerPickerPick')[0].dispatch('click');
            expect(panel.findAll(gizmoRow(panel, 'Billing_City__c'), 'fieldEditorInput')[0].value).toBe('${{faker.location.city()}}');

        });

        test('another entry\'s example is asked for when its button takes focus, after the one in flight, and kept while the list is open', () => {

            const panel = renderModel();
            openPicker(panel, 'Fax__c');
            const digitsPick = panel.findAll(entryRowOf(panel, 'Fax__c', 'Phone number, digits only'), 'fakerPickerPick')[0];

            digitsPick.dispatch('focus');
            expect(exampleRequests(panel).map((message: any) => message.catalogEntryId)).toEqual(['phone.number']);
            expect(exampleTextOf(panel, 'Fax__c', 'Phone number, digits only')).toBe('Generating…');

            answer(panel, 'Fax__c', 'phone.number', { exampleText: '(216) 555-0100' });
            expect(exampleRequests(panel).map((message: any) => message.catalogEntryId)).toEqual(['phone.number', 'phone.digits']);
            answer(panel, 'Fax__c', 'phone.digits', { exampleText: '2165550100' });

            digitsPick.dispatch('focus');
            expect(exampleRequests(panel)).toHaveLength(2);
            expect(exampleTextOf(panel, 'Fax__c', 'Phone number, digits only')).toBe('Example: 2165550100');

        });

        test('a list closed while its example runs waits for that answer before the next list asks', () => {

            const panel = renderModel();
            openPicker(panel, 'Website__c');
            openPicker(panel, 'Billing_City__c');

            expect(exampleRequests(panel).map((message: any) => message.fieldApiName)).toEqual(['Website__c']);

            answer(panel, 'Website__c', 'internet.url', { exampleText: 'https://x.example' });
            expect(exampleRequests(panel).map((message: any) => [message.fieldApiName, message.catalogEntryId])).toEqual([['Website__c', 'internet.url'], ['Billing_City__c', 'location.city']]);

        });

        test('a list reopened while one of its examples runs takes that answer and does not ask for it again', () => {

            const panel = renderModel();
            openPicker(panel, 'Fax__c');
            openPicker(panel, 'Fax__c');
            openPicker(panel, 'Fax__c');
            expect(exampleRequests(panel).map((message: any) => message.catalogEntryId)).toEqual(['phone.number']);

            answer(panel, 'Fax__c', 'phone.number', { exampleText: '(216) 555-0100' });

            expect(exampleTextOf(panel, 'Fax__c', 'Phone number')).toBe('Example: (216) 555-0100');
            expect(exampleRequests(panel).map((message: any) => message.catalogEntryId)).toEqual(['phone.number']);

        });

        test('typing filters the entries by label, category, keyword and expression; no match says so', () => {

            const panel = renderModel();
            openPicker(panel, 'Billing_City__c');

            typeIntoPickerSearch(panel, 'Billing_City__c', 'zip');
            expect(visiblePickLabels(panel, 'Billing_City__c')).toEqual(['Zip code']);
            expect(headingsOf(panel, 'Billing_City__c')).toEqual(['Other Text functions']);

            typeIntoPickerSearch(panel, 'Billing_City__c', 'town');
            expect(visiblePickLabels(panel, 'Billing_City__c')).toEqual(['City']);
            expect(headingsOf(panel, 'Billing_City__c')).toEqual(['Suggested for Billing_City__c']);

            typeIntoPickerSearch(panel, 'Billing_City__c', 'faker.lorem');
            expect(visiblePickLabels(panel, 'Billing_City__c').length).toBeGreaterThan(1);

            typeIntoPickerSearch(panel, 'Billing_City__c', ' zzz ');
            const noMatchElement = panel.findAll(pickerOf(panel, 'Billing_City__c'), 'fakerPickerNoMatch')[0];
            expect(visiblePickLabels(panel, 'Billing_City__c')).toEqual([]);
            expect(headingsOf(panel, 'Billing_City__c')).toEqual([]);
            expect(panel.isHidden(noMatchElement)).toBeFalse();
            expect(noMatchElement.textContent).toBe('No faker function matches "zzz" for a Text field.');

            typeIntoPickerSearch(panel, 'Billing_City__c', '');
            expect(panel.isHidden(noMatchElement)).toBeTrue();

        });

        test('the arrows move between the search box and the entries shown; Escape and a second click close it and give the keyboard back', () => {

            const panel = renderModel();
            openPicker(panel, 'Fax__c');
            const searchElement = panel.findAll(pickerOf(panel, 'Fax__c'), 'fakerPickerSearch')[0];
            const [numberPick, digitsPick] = panel.findAll(pickerOf(panel, 'Fax__c'), 'fakerPickerPick');

            searchElement.dispatch('keydown', { key: 'ArrowDown' });
            expect(panel.activeElement()).toBe(numberPick);
            numberPick.dispatch('keydown', { key: 'ArrowDown' });
            expect(panel.activeElement()).toBe(digitsPick);
            digitsPick.dispatch('keydown', { key: 'ArrowDown' });
            expect(panel.activeElement()).toBe(digitsPick);
            digitsPick.dispatch('keydown', { key: 'ArrowUp' });
            numberPick.dispatch('keydown', { key: 'ArrowUp' });
            expect(panel.activeElement()).toBe(searchElement);

            searchElement.dispatch('keydown', { key: 'Escape' });
            expect(pickerOf(panel, 'Fax__c')).toBeUndefined();
            expect(panel.activeElement()).toBe(fakerButtonOf(panel, 'Fax__c'));
            expect(fakerButtonOf(panel, 'Fax__c').attributes['aria-expanded']).toBe('false');

            openPicker(panel, 'Fax__c');
            openPicker(panel, 'Fax__c');
            expect(pickerOf(panel, 'Fax__c')).toBeUndefined();

        });

        test('a pick opens ✎ with the expression in its box and closes the list; nothing is posted until Save, which writes it as a typed expression is', () => {

            const panel = renderModel();
            openPicker(panel, 'Billing_City__c');
            const postedBeforePick = panel.postedHostMessages.length;

            panel.findAll(entryRowOf(panel, 'Billing_City__c', 'City'), 'fakerPickerPick')[0].dispatch('click');

            const inputElement = panel.findAll(gizmoRow(panel, 'Billing_City__c'), 'fieldEditorInput')[0];
            expect(pickerOf(panel, 'Billing_City__c')).toBeUndefined();
            expect(inputElement.value).toBe('${{faker.location.city()}}');
            expect(panel.activeElement()).toBe(inputElement);
            expect(pencilOf(panel, 'Billing_City__c').attributes['aria-expanded']).toBe('true');
            expect(panel.postedHostMessages.slice(postedBeforePick).filter((message: any) => message.command === 'setFieldFixedValue')).toEqual([]);

            panel.findAll(gizmoRow(panel, 'Billing_City__c'), 'fieldEditorSave')[0].dispatch('click');
            expect(panel.postedHostMessages.filter((message: any) => message.command === 'setFieldFixedValue')).toEqual([
                { command: 'setFieldFixedValue', treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Billing_City__c', value: '${{faker.location.city()}}' }
            ]);

        });

        test('a pick replaces what an open editor held', () => {

            const panel = renderModel();
            pencilOf(panel, 'Website__c').dispatch('click');
            panel.findAll(gizmoRow(panel, 'Website__c'), 'fieldEditorInput')[0].value = 'typed by hand';

            openPicker(panel, 'Website__c');
            panel.findAll(entryRowOf(panel, 'Website__c', 'Domain name'), 'fakerPickerPick')[0].dispatch('click');

            expect(panel.findAll(gizmoRow(panel, 'Website__c'), 'fieldEditorInput')).toHaveLength(1);
            expect(panel.findAll(gizmoRow(panel, 'Website__c'), 'fieldEditorInput')[0].value).toBe('${{faker.internet.domainName()}}');

        });

        test('a new model closes the list, and an answer for the old one is dropped', () => {

            const panel = renderModel();
            openPicker(panel, 'Website__c');

            panel.postToPanel({ command: 'recipeData', recipe: loadModel(), renderSequence: 2 });
            answer(panel, 'Website__c', 'internet.url', { exampleText: 'https://old.example' }, 1);
            panel.expandAllTrees();
            panel.objectElements().forEach((objectElement: any) => panel.expandObject(objectElement));

            expect(pickerOf(panel, 'Website__c')).toBeUndefined();
            openPicker(panel, 'Website__c');
            expect(exampleRequests(panel)).toHaveLength(2);

        });

        test('styles the list from the palette, its rows from the row standard', () => {

            const [pickerRule] = RECIPE_COCKPIT_PANEL_STYLESHEET.match(/\.fakerPicker\s*\{[^}]*\}/) ?? [];

            expect(pickerRule).toContain('var(--sdt-surface)');
            expect(pickerRule).toContain('var(--sdt-border)');
            expect(RECIPE_COCKPIT_PANEL_STYLESHEET).not.toMatch(/\.fakerPicker[A-Za-z]*\s*\{[^}]*#[0-9a-fA-F]{3,6}/);
            expect(RECIPE_COCKPIT_PANEL_STYLESHEET.match(/\.fakerPickerRecommended\s*\{[^}]*\}/)?.[0]).toContain('var(--sdt-chip-bg)');

        });

    });

    describe('routePanelMessage exampleFakerCatalogEntry', () => {

        const route = (payload: Record<string, unknown>, panelState = buildDrawnPanelState()) =>
            RecipeCockpitService.routePanelMessage({ command: 'exampleFakerCatalogEntry', treeKey: TREE_KEY, objectApiName: 'Gizmo__c', ...payload } as any, panelState);

        test('routes a drawn field and an entry that fills its type, with the entry\'s id only', () => {

            expect(route({ fieldApiName: 'Website__c', catalogEntryId: 'internet.url', expression: '${{ process.exit() }}' })).toEqual({
                kind: 'exampleFakerCatalogEntry', treeKey: TREE_KEY, renderSequence: 4, objectApiName: 'Gizmo__c', fieldApiName: 'Website__c', catalogEntryId: 'internet.url'
            });

        });

        test.each([
            ['a forged entry id', { fieldApiName: 'Website__c', catalogEntryId: 'internet.urlx' }],
            ['an id that is a prototype key', { fieldApiName: 'Website__c', catalogEntryId: '__proto__' }],
            ['an id that is not a string', { fieldApiName: 'Website__c', catalogEntryId: { entryId: 'internet.url' } }],
            ['an entry for another type', { fieldApiName: 'Fax__c', catalogEntryId: 'internet.url' }],
            ['a picklist', { fieldApiName: 'Status__c', catalogEntryId: 'lorem.word' }],
            ['a lookup', { fieldApiName: 'Account__c', catalogEntryId: 'lorem.word' }],
            ['a read-only field, which ✎ locks', { fieldApiName: 'Total__c', catalogEntryId: 'finance.amount.small' }],
            ['a field the model does not draw', { fieldApiName: 'Missing__c', catalogEntryId: 'lorem.word' }],
            ['a name that is not an api name', { fieldApiName: 'Website__c; x', catalogEntryId: 'internet.url' }],
            ['another card', { fieldApiName: 'Website__c', catalogEntryId: 'internet.url', treeKey: 'Other__c-ONLY' }],
            ['a nickname that is not a string', { fieldApiName: 'Website__c', catalogEntryId: 'internet.url', nickname: 7 }]
        ])('refuses %s, and nothing runs', (unusedCase, payload) => {

            expect(route(payload as Record<string, unknown>)).toBeUndefined();

        });

        test('refuses a field the reader unticked, and a card with no recipe to run', () => {

            expect(route({ fieldApiName: 'Website__c', catalogEntryId: 'internet.url' }, buildDrawnPanelState(recipe => {
                recipe.trees[0].fieldSelection = { objects: [{ objectApiName: 'Gizmo__c', excludedFieldApiNames: ['Website__c'], lockedFields: [] }] } as any;
            }))).toBeUndefined();
            expect(route({ fieldApiName: 'Website__c', catalogEntryId: 'internet.url' }, buildDrawnPanelState(recipe => { delete recipe.trees[0].runFakerRecipeFileName; }))).toBeUndefined();

        });

        test('refuses everything before a model is drawn', () => {

            expect(route({ fieldApiName: 'Website__c', catalogEntryId: 'internet.url' }, RecipeCockpitService.buildInitialPanelState(workspaceRoot))).toBeUndefined();

        });

    });

    describe('the run', () => {

        const showWarningMessage = vscode.window.showWarningMessage as jest.Mock;

        const runExample = async (fieldApiName: string, catalogEntryId: string, fakerService: 'faker-js' | 'snowfakery' | 'unknown' = 'faker-js') => {
            const panelState = buildDrawnPanelState();
            const cockpitPanel = {} as any;
            const postToPanel = jest.fn();
            const hub = { recipeCockpitPanel: cockpitPanel, recipeCockpitPanelState: panelState, readTreeFakerService: () => ( fakerService === 'unknown' ? undefined : fakerService ), postToPanel } as any;
            await RecipeCockpitTreecipeHost.executePanelAction(hub, cockpitPanel, { kind: 'exampleFakerCatalogEntry', treeKey: TREE_KEY, renderSequence: 4, objectApiName: 'Gizmo__c', fieldApiName, catalogEntryId });
            return postToPanel.mock.calls.map(call => call[1]);
        };

        beforeEach(() => showWarningMessage.mockReset());

        test('faker-js: the catalog\'s expression runs once in the card\'s backend, its value is the answer, and nothing is written', async () => {

            const recipeBefore = fs.readFileSync(recipeFilePath, 'utf8');
            const generateSpy = jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords');

            const [urlAnswer] = await runExample('Website__c', 'internet.url');
            const [phoneAnswer] = await runExample('Fax__c', 'phone.digits');

            expect(urlAnswer).toEqual({ command: 'fakerCatalogExample', renderSequence: 4, treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Website__c', catalogEntryId: 'internet.url', exampleText: expect.stringMatching(/^https?:\/\//) });
            expect(phoneAnswer.exampleText).toMatch(/^\d{10}$/);
            expect(generateSpy.mock.calls[0][4]).toContain('Website__c: "${{faker.internet.url()}}"');
            expect(showWarningMessage).not.toHaveBeenCalled();
            expect(fs.readFileSync(recipeFilePath, 'utf8')).toBe(recipeBefore);

        });

        test('snowfakery: the entry\'s snowfakery expression is what runs', async () => {

            let recipeRun = '';
            jest.spyOn(SnowfakeryRecipeProcessor.prototype, 'generateFakeDataBySelectedRecipeFile').mockImplementation(async (temporaryRecipePath: string) => {
                recipeRun = fs.readFileSync(temporaryRecipePath, 'utf8');
                return JSON.stringify([{ id: 1, _table: 'Gizmo__c', Billing_City__c: 'Lakewood' }]);
            });

            const [answer] = await runExample('Billing_City__c', 'location.city', 'snowfakery');

            expect(recipeRun).toContain('Billing_City__c: "${{fake.city}}"');
            expect(answer.exampleText).toBe('Lakewood');

        });

        test.each([
            ['a run that fails', 'snowfakery', 'snowfakery could not generate the values of Gizmo__c: The snowfakery CLI could not be started (ENOENT).'],
            ['a card whose backend cannot be told', 'unknown', 'the card\'s recipe file could not be read to tell which faker backend it was written for.']
        ])('%s: the entry is answered with the reason, and no notification', async (unusedCase, fakerService, expectedRefusal) => {

            jest.spyOn(SnowfakeryRecipeProcessor.prototype, 'generateFakeDataBySelectedRecipeFile').mockRejectedValue(new Error('The snowfakery CLI could not be started (ENOENT).'));

            const answers = await runExample('Billing_City__c', 'location.city', fakerService as any);

            expect(answers).toEqual([{ command: 'fakerCatalogExample', renderSequence: 4, treeKey: TREE_KEY, objectApiName: 'Gizmo__c', fieldApiName: 'Billing_City__c', catalogEntryId: 'location.city', refusal: expectedRefusal }]);
            expect(showWarningMessage).not.toHaveBeenCalled();

        });

        test('an entry the catalog does not hold is answered with that reason, and nothing runs', async () => {

            const generateSpy = jest.spyOn(RecipeCockpitFakerValueGeneration, 'generateObjectRecords');

            const [answer] = await runExample('Billing_City__c', 'location.cityx');

            expect(answer.refusal).toBe('"location.cityx" is not a faker function this extension lists.');
            expect(generateSpy).not.toHaveBeenCalled();

        });

        test('a backend\'s long error is cut as an example is', async () => {

            jest.spyOn(SnowfakeryRecipeProcessor.prototype, 'generateFakeDataBySelectedRecipeFile').mockRejectedValue(new Error('x'.repeat(2000)));

            const [answer] = await runExample('Billing_City__c', 'location.city', 'snowfakery');

            expect(answer.refusal.length).toBe(501);
            expect(answer.refusal.endsWith('…')).toBeTrue();

        });

        test('a run queued for a panel replaced before its turn does not run', async () => {

            const finishRuns: Array<(generatedJson: string) => void> = [];
            jest.spyOn(SnowfakeryRecipeProcessor.prototype, 'generateFakeDataBySelectedRecipeFile').mockImplementation(() => new Promise(resolve => { finishRuns.push(resolve); }));
            const cockpitPanel = {} as any;
            const postToPanel = jest.fn();
            const hub = { recipeCockpitPanel: cockpitPanel, recipeCockpitPanelState: buildDrawnPanelState(), readTreeFakerService: () => 'snowfakery', postToPanel } as any;
            const exampleAction = { kind: 'exampleFakerCatalogEntry' as const, treeKey: TREE_KEY, renderSequence: 4, objectApiName: 'Gizmo__c', fieldApiName: 'Billing_City__c', catalogEntryId: 'location.city' };

            const firstRun = RecipeCockpitTreecipeHost.executePanelAction(hub, cockpitPanel, exampleAction);
            const secondRun = RecipeCockpitTreecipeHost.executePanelAction(hub, cockpitPanel, { ...exampleAction, catalogEntryId: 'location.state' });
            await new Promise(resolve => setImmediate(resolve));
            hub.recipeCockpitPanelState = buildDrawnPanelState();
            finishRuns[0](JSON.stringify([{ id: 1, _table: 'Gizmo__c', Billing_City__c: 'Lakewood' }]));
            await firstRun;
            await secondRun;

            expect(finishRuns).toHaveLength(1);
            expect(postToPanel).not.toHaveBeenCalled();

        });

        test('one example runs at a time: the second waits for the first, and a panel closed meanwhile is not posted to', async () => {

            const finishRuns: Array<(generatedJson: string) => void> = [];
            jest.spyOn(SnowfakeryRecipeProcessor.prototype, 'generateFakeDataBySelectedRecipeFile').mockImplementation(() => new Promise(resolve => { finishRuns.push(resolve); }));
            const panelState = buildDrawnPanelState();
            const cockpitPanel = {} as any;
            const postToPanel = jest.fn();
            const hub = { recipeCockpitPanel: cockpitPanel, recipeCockpitPanelState: panelState, readTreeFakerService: () => 'snowfakery', postToPanel } as any;
            const exampleAction = { kind: 'exampleFakerCatalogEntry' as const, treeKey: TREE_KEY, renderSequence: 4, objectApiName: 'Gizmo__c', fieldApiName: 'Billing_City__c', catalogEntryId: 'location.city' };
            const flushAsyncWork = () => new Promise(resolve => setImmediate(resolve));

            const firstRun = RecipeCockpitTreecipeHost.executePanelAction(hub, cockpitPanel, exampleAction);
            const secondRun = RecipeCockpitTreecipeHost.executePanelAction(hub, cockpitPanel, { ...exampleAction, catalogEntryId: 'location.state' });
            await flushAsyncWork();
            expect(finishRuns).toHaveLength(1);

            finishRuns[0](JSON.stringify([{ id: 1, _table: 'Gizmo__c', Billing_City__c: 'Lakewood' }]));
            await firstRun;
            await flushAsyncWork();
            expect(finishRuns).toHaveLength(2);

            hub.recipeCockpitPanel = undefined;
            finishRuns[1](JSON.stringify([{ id: 1, _table: 'Gizmo__c', Billing_City__c: 'Ohio' }]));
            await secondRun;

            expect(postToPanel.mock.calls.map(call => call[1].exampleText)).toEqual(['Lakewood']);

        });

    });

});
