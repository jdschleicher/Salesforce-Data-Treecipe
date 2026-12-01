import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn(), showQuickPick: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { COCKPIT_FIELD_MARKERS } from '../../CockpitKit/CockpitGlyphs';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitFieldViewModel, IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #747: a Treecipe tab field row carries R, VR and F markers at the right end of its header, then
    the faker sample die, then ↗ yml. Each marker is an image named for the field and why; a row
    with none of them draws as before.
*/

const RUN_FOLDER_NAME = 'recipe-2026-12-01T00-00-00';
const TREE_KEY = 'RelationshipTree_1';

export const GIZMO_MARKER_RECIPE = [
    '- object: Gizmo__c',
    '  nickname: Gizmo__c_NickName',
    '  count: 1',
    '  fields:',
    '    Serial__c: ${{ faker.string.alphanumeric(10) }}',
    '    Account_Name__c: ${{ faker.company.name() }}',
    '    Amount__c: ${{ faker.number.int({ min: 1, max: 99 }) }}',
    '    Total__c: READ ONLY -- formula',
    '    Notes__c: ${{ faker.lorem.word() }}',
    '    Code__c: ${{ faker.string.alphanumeric(4) }}',
    ''
].join('\n');

export interface IMarkerWorkspace {
    workspaceRoot: string;
    loadModel(): IRecipeCockpitRecipeViewModel;
}

// SERIAL IS REQUIRED BY ITS XML, ACCOUNT_NAME BY SALESFORCE, AMOUNT AND SERIAL ARE NAMED BY RULES, TOTAL IS A FORMULA, NOTES AND CODE ARE NONE OF THEM
export function writeMarkerWorkspace(): IMarkerWorkspace {

    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'treecipe-cockpit-markers-'));
    const runFolderPath = path.join(workspaceRoot, 'treecipe', 'GeneratedRecipes', RUN_FOLDER_NAME);
    fs.mkdirSync(path.join(runFolderPath, TREE_KEY), { recursive: true });

    const wrapperField = (fieldName: string, type: string, recipeValue: string, extra: Record<string, unknown> = {}) => ({ objectName: 'Gizmo__c', fieldName, fieldLabel: fieldName, type, recipeValue, ...extra });
    fs.writeFileSync(path.join(runFolderPath, 'treecipeObjectsWrapper-2026-12-01T00-00-00.json'), JSON.stringify({
        ObjectToObjectInfoMap: {
            Gizmo__c: {
                Fields: [
                    wrapperField('Serial__c', 'Text', '${{ faker.string.alphanumeric(10) }}', { length: 10, requiredBy: 'field' }),
                    wrapperField('Account_Name__c', 'Text', '${{ faker.company.name() }}', { length: 80 }),
                    wrapperField('Amount__c', 'Number', '${{ faker.number.int({ min: 1, max: 99 }) }}'),
                    wrapperField('Total__c', 'Currency', 'READ ONLY -- formula', { readOnlyReason: 'formula', formula: 'Amount__c * 2' }),
                    wrapperField('Notes__c', 'Text', '${{ faker.lorem.word() }}', { length: 40 }),
                    wrapperField('Code__c', 'Text', '${{ faker.string.alphanumeric(4) }}', { length: 4 })
                ],
                RelationshipDetail: { level: 0, parentObjectToFieldReferences: {} }
            }
        },
        RecipeFiles: [{ objects: ['Gizmo__c'] }]
    }));
    fs.writeFileSync(path.join(runFolderPath, TREE_KEY, `recipe--${TREE_KEY}-2026-12-01T00-00-00.yml`), GIZMO_MARKER_RECIPE);

    const loadModel = (): IRecipeCockpitRecipeViewModel => {
        const recipeViewModel = RecipeCockpitModelBuild.buildRecipeViewModel(workspaceRoot);
        const gizmoFields = recipeViewModel.objects.find(objectViewModel => objectViewModel.objectApiName === 'Gizmo__c').fields;
        const fieldNamed = (fieldApiName: string): IRecipeCockpitFieldViewModel => gizmoFields.find(fieldViewModel => fieldViewModel.fieldApiName === fieldApiName);
        // THE PANEL READS ONLY WHAT IS POSTED: A STANDARD FIELD'S requiredBy AND THE RULES ARE SET AS THE HOST WOULD POST THEM
        fieldNamed('Account_Name__c').requiredBy = 'standard';
        fieldNamed('Amount__c').validationRules = { appliedRuleNames: ['Amount_Cap'], notAppliedRules: [{ ruleName: 'Amount_Floor', reason: 'its formula is not one of the single-field shapes Treecipe applies' }], sourceRuleNames: [] } as any;
        fieldNamed('Serial__c').validationRules = { appliedRuleNames: [], notAppliedRules: [{ ruleName: 'Serial_Format', reason: 'its formula is not one of the single-field shapes Treecipe applies' }], sourceRuleNames: [] } as any;
        return recipeViewModel;
    };

    return { workspaceRoot, loadModel };

}

export function renderMarkerModel(recipeViewModel: IRecipeCockpitRecipeViewModel) {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: recipeViewModel, renderSequence: 1 });
    panel.expandAllTrees();
    panel.objectElements().forEach((objectElement: any) => panel.expandObject(objectElement));
    return panel;
}

describe('RecipeCockpitService, a field row\'s R, VR and F markers (#747)', () => {

    let markerWorkspace: IMarkerWorkspace;

    beforeEach(() => { markerWorkspace = writeMarkerWorkspace(); });
    afterEach(() => { fs.rmSync(markerWorkspace.workspaceRoot, { recursive: true, force: true }); });

    const gizmoRow = (panel: any, fieldApiName: string) => panel.fieldRowNamed(panel.objectElements()[0], fieldApiName);
    const markersOf = (panel: any, fieldApiName: string) => panel.findAll(gizmoRow(panel, fieldApiName), 'cockpitFieldMarker')
        .map((markerElement: any) => ({ kind: markerElement.className.split(' ')[1], name: markerElement.attributes['aria-label'], role: markerElement.attributes.role, title: markerElement.attributes.title }));

    test.each([
        ['Serial__c', [
            { kind: 'cockpitFieldMarker-requiredByField', name: 'Serial__c is required by its field definition' },
            { kind: 'cockpitFieldMarker-validationRule', name: 'Serial__c is named by validation rule Serial_Format' }
        ]],
        ['Account_Name__c', [{ kind: 'cockpitFieldMarker-requiredOtherwise', name: 'Account_Name__c is required by Salesforce (standard field)' }]],
        ['Amount__c', [{ kind: 'cockpitFieldMarker-validationRule', name: 'Amount__c is named by validation rules Amount_Cap, Amount_Floor' }]],
        ['Total__c', [{ kind: 'cockpitFieldMarker-formula', name: 'Total__c is a formula field: Salesforce calculates it' }]],
        ['Notes__c', []]
    ])('%s carries its markers, each an image named for the field and why', (fieldApiName, expectedMarkers) => {

        const panel = renderMarkerModel(markerWorkspace.loadModel());

        expect(markersOf(panel, fieldApiName)).toEqual(expectedMarkers.map(expectedMarker => ({ ...expectedMarker, role: 'img', title: expectedMarker.name })));

    });

    // #746: A PAGE LAYOUT'S NAMES, AS THE HOST POSTS THEM
    test('a field only a layout requires carries the outlined R naming the layouts; one required another way adds them to its title', () => {

        const recipeViewModel = markerWorkspace.loadModel();
        const gizmoFields = recipeViewModel.objects[0].fields;
        Object.assign(gizmoFields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Notes__c'), { requiredBy: 'layout', requiredByLayoutNames: ['Gizmo Layout', 'Partner Gizmo Layout'] });
        Object.assign(gizmoFields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Serial__c'), { requiredByLayoutNames: ['Gizmo Layout'] });
        Object.assign(gizmoFields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Code__c'), { requiredBy: 'layout', requiredByLayoutNames: [] });
        const panel = renderMarkerModel(recipeViewModel);

        expect(markersOf(panel, 'Notes__c')).toEqual([{ kind: 'cockpitFieldMarker-requiredOtherwise', name: 'Notes__c is required by layout: Gizmo Layout, Partner Gizmo Layout', role: 'img', title: 'Notes__c is required by layout: Gizmo Layout, Partner Gizmo Layout' }]);
        expect(markersOf(panel, 'Serial__c')[0].name).toBe('Serial__c is required by its field definition; also required by layout: Gizmo Layout');
        expect(markersOf(panel, 'Code__c')).toEqual([]);
        expect(panel.findAll(panel.objectElements()[0], 'treeMarkerFilterLabel')[0].textContent).toBe('Required (3)');

    });

    test('a marker is never a button: its letters and circle are aria-hidden inside it, drawn with createElementNS', () => {

        const panel = renderMarkerModel(markerWorkspace.loadModel());
        const [markerElement] = panel.findAll(gizmoRow(panel, 'Total__c'), 'cockpitFieldMarker');
        const glyphElement = markerElement.children[0];

        expect(markerElement.tagName).toBe('span');
        expect(glyphElement.namespaceURI).toBe('http://www.w3.org/2000/svg');
        expect(glyphElement.attributes['aria-hidden']).toBe('true');
        expect(glyphElement.children.map((childElement: any) => childElement.attributes.class)).toEqual(['cockpitFieldMarkerCircle', 'cockpitFieldMarkerLetters']);
        expect(glyphElement.children[1].textContent).toBe(COCKPIT_FIELD_MARKERS.formula.letters);
        expect(panel.findAll(panel.cockpitBodyElement, 'cockpitFieldMarker').every((element: any) => element.parentNode.tagName !== 'button')).toBeTrue();

    });

    test('the right end of a header is the markers, then the faker sample die, then ↗ yml', () => {

        const panel = renderMarkerModel(markerWorkspace.loadModel());
        const [trailingElement] = panel.findAll(gizmoRow(panel, 'Serial__c'), 'treeFieldTrailing');
        const [headerElement] = panel.findAll(gizmoRow(panel, 'Serial__c'), 'treeFieldHeader');

        expect(headerElement.children[headerElement.children.length - 1] === trailingElement).toBeTrue();
        expect(trailingElement.children.map((childElement: any) => childElement.className.split(' ').find((className: string) => ['cockpitFieldMarker', 'fakerValueTest', 'treeFieldSource'].includes(className))))
            .toEqual(['cockpitFieldMarker', 'cockpitFieldMarker', 'fakerValueTest', 'treeFieldSource']);

    });

    test('a row with no marker draws no marker, and keeps its die and ↗ yml at the right end', () => {

        const panel = renderMarkerModel(markerWorkspace.loadModel());
        const [trailingElement] = panel.findAll(gizmoRow(panel, 'Notes__c'), 'treeFieldTrailing');

        expect(panel.findAll(gizmoRow(panel, 'Notes__c'), 'cockpitFieldMarker')).toEqual([]);
        expect(trailingElement.children.map((childElement: any) => childElement.className.includes('fakerValueTest') ? 'die' : 'yml')).toEqual(['die', 'yml']);

    });

    test('a formula row keeps its read-only badge and formula note, and has no die', () => {

        const panel = renderMarkerModel(markerWorkspace.loadModel());

        expect(panel.findAll(gizmoRow(panel, 'Total__c'), 'readOnlyFieldNote').map((noteElement: any) => noteElement.textContent)).toEqual(['formula: Amount__c * 2']);
        expect(panel.findAll(gizmoRow(panel, 'Total__c'), 'fakerValueTest')).toEqual([]);

    });

});

describe('RecipeCockpitService, an object\'s Required, VR and Formula filters (#747)', () => {

    let markerWorkspace: IMarkerWorkspace;

    beforeEach(() => { markerWorkspace = writeMarkerWorkspace(); });
    afterEach(() => { fs.rmSync(markerWorkspace.workspaceRoot, { recursive: true, force: true }); });

    // NOTES CARRIES A TODO AND AMOUNT IS UNTICKED, SO "TODOs only" AND "Hide unselected" HAVE SOMETHING TO NARROW
    const loadFilterModel = (): IRecipeCockpitRecipeViewModel => {
        const recipeViewModel = markerWorkspace.loadModel();
        const notesField = recipeViewModel.objects[0].fields.find(fieldViewModel => fieldViewModel.fieldApiName === 'Notes__c');
        notesField.todos = [{ lineNumber: notesField.lineNumber, text: '# TODO -- pick a real note' }];
        recipeViewModel.trees[0].fieldSelection = { objects: [{ objectApiName: 'Gizmo__c', excludedFieldApiNames: ['Amount__c'], lockedFields: [] }] } as any;
        return recipeViewModel;
    };

    const gizmoOf = (panel: any) => panel.objectElements()[0];
    const boxOf = (panel: any, filterKind: string) => panel.findAll(gizmoOf(panel), 'treeMarkerFilterToggle-' + filterKind)[0];
    const tick = (panel: any, filterKind: string) => boxOf(panel, filterKind).dispatch('click');
    const visibleFields = (panel: any) => panel.visibleFieldNamesOf(gizmoOf(panel));
    const emptyNoteOf = (panel: any) => panel.findAll(gizmoOf(panel), 'treeMarkerFilterEmptyNote')[0];

    test('draws the three boxes after "TODOs only", each counting the fields it matches', () => {

        const panel = renderMarkerModel(loadFilterModel());
        const [filterRowElement] = panel.findAll(gizmoOf(panel), 'treeFieldSelectAllRow');
        const labels = panel.findAll(filterRowElement, 'treeFieldSelectAllCheck').map((checkElement: any) => checkElement.children[1].textContent);

        expect(labels.slice(-4)).toEqual(['TODOs only (1)', 'Required (2)', 'VR (2)', 'Formula (1)']);
        ['required', 'validationRule', 'formula'].forEach(filterKind => {
            expect(boxOf(panel, filterKind).attributes.role).toBe('checkbox');
            expect(boxOf(panel, filterKind).attributes['aria-checked']).toBe('false');
        });

    });

    test('a ticked box shows only the fields it matches, and posts nothing and changes no selection', () => {

        const panel = renderMarkerModel(loadFilterModel());
        const postedBefore = panel.postedHostMessages.length;

        tick(panel, 'required');

        expect(visibleFields(panel)).toEqual(['Serial__c', 'Account_Name__c']);
        expect(boxOf(panel, 'required').attributes['aria-checked']).toBe('true');
        expect(panel.postedHostMessages.slice(postedBefore).map((message: any) => message.command).filter((command: string) => command !== 'savePlace')).toEqual([]);

    });

    test('ticked boxes widen each other: Required or VR', () => {

        const panel = renderMarkerModel(loadFilterModel());

        tick(panel, 'required');
        tick(panel, 'validationRule');

        expect(visibleFields(panel)).toEqual(['Serial__c', 'Account_Name__c', 'Amount__c']);

    });

    test('"Hide unselected" then narrows them: Required + VR + Hide unselected drops the unticked Amount__c', () => {

        const panel = renderMarkerModel(loadFilterModel());

        tick(panel, 'required');
        tick(panel, 'validationRule');
        panel.findAll(gizmoOf(panel), 'treeHideUnselectedToggle')[0].dispatch('click');

        expect(visibleFields(panel)).toEqual(['Serial__c', 'Account_Name__c']);
        expect(panel.isHidden(emptyNoteOf(panel))).toBeTrue();

    });

    test('an object whose combined filters match no field says so instead of an empty body', () => {

        const panel = renderMarkerModel(loadFilterModel());

        tick(panel, 'required');
        panel.findAll(gizmoOf(panel), 'treeObjectTodosToggle')[0].dispatch('click');

        expect(visibleFields(panel)).toEqual([]);
        expect(panel.isHidden(emptyNoteOf(panel))).toBeFalse();
        expect(emptyNoteOf(panel).textContent).toBe('No field of Gizmo__c matches Required with TODOs only.');

        tick(panel, 'required');
        expect(panel.isHidden(emptyNoteOf(panel))).toBeTrue();
        expect(visibleFields(panel)).toEqual(['Notes__c']);

    });

    test('the tab search still works on the filtered rows', () => {

        const panel = renderMarkerModel(loadFilterModel());

        tick(panel, 'required');
        panel.typeIntoFilter('serial');

        expect(visibleFields(panel)).toEqual(['Serial__c']);

    });

    test('the tab\'s match count counts the filtered rows, and All fields still posts for the object\'s every field', () => {

        const panel = renderMarkerModel(loadFilterModel());
        const [matchCountElement] = panel.findAll(panel.treeCards()[0], 'tabMatchCount');

        tick(panel, 'formula');
        expect(matchCountElement.textContent).toBe('1 of 6 fields');

        const postedBefore = panel.postedHostMessages.length;
        panel.findAll(gizmoOf(panel), 'treeFieldSelectAll')[0].dispatch('click');
        expect(panel.postedHostMessages.slice(postedBefore).filter((message: any) => message.command !== 'savePlace'))
            .toEqual([{ command: 'setAllFieldsIncluded', treeKey: expect.any(String), objectApiName: 'Gizmo__c', included: true }]);

    });

    test('a box with no matching field on the object is disabled, saying why', () => {

        const recipeViewModel = loadFilterModel();
        const gizmoObject = recipeViewModel.objects[0];
        gizmoObject.fields = gizmoObject.fields.filter(fieldViewModel => fieldViewModel.fieldApiName !== 'Total__c');
        const panel = renderMarkerModel(recipeViewModel);

        expect(boxOf(panel, 'formula').disabled).toBeTrue();
        expect(boxOf(panel, 'formula').attributes.title).toBe('Gizmo__c has no formula field');
        tick(panel, 'formula');
        expect(visibleFields(panel)).toHaveLength(5);

    });

    test('the ticked boxes are kept in the reader\'s place and restored, and a box with nothing to match is dropped', () => {

        const panel = renderMarkerModel(loadFilterModel());
        tick(panel, 'formula');
        const savedTreePlace = panel.savedState().trees.find((treePlace: any) => treePlace.fieldMarkerFilterObjectKeys);

        expect(savedTreePlace.fieldMarkerFilterObjectKeys).toEqual({ formula: [expect.any(String)] });

        const restoredPanel = runPanelScript({ savedState: panel.savedState() });
        restoredPanel.postToPanel({ command: 'recipeData', recipe: loadFilterModel(), renderSequence: 1 });
        restoredPanel.expandAllTrees();
        restoredPanel.objectElements().forEach((objectElement: any) => { if (restoredPanel.isHidden(restoredPanel.objectBodyOf(objectElement))) { restoredPanel.expandObject(objectElement); } });

        expect(boxOf(restoredPanel, 'formula').attributes['aria-checked']).toBe('true');
        expect(visibleFields(restoredPanel)).toEqual(['Total__c']);

    });

});
