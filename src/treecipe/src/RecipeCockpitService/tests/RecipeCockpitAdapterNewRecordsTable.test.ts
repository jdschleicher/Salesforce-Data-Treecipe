import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn(), readFile: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #748: "Generate new records" draws its fields with the Treecipe tab's row and controls: All
    fields, Standard fields, Hide unselected, the R / VR / F markers, the sample die and ↗ yml, and
    the Required / VR / Formula boxes with #747's rule. Every box acts on this panel's own ticks,
    which only Generate records posts.
*/

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const NO_EDITS = { columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } };

// Contact HOLDS LastName (STANDARD, REQUIRED, A RECIPE LINE) AND THE LOCKED AccountId; A CUSTOM Email__c A RULE NAMES IS ADDED AS THE HOST WOULD POST IT
const loadTreeRecipe = (adjustTree?: (tree: any, recipeViewModel: IRecipeCockpitRecipeViewModel) => void): IRecipeCockpitRecipeViewModel => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    const recipeViewModel = RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, 'recipe-2026-09-20T10-00-00').recipeViewModel;
    const contactObject = recipeViewModel.objects.find(objectViewModel => objectViewModel.objectApiName === 'Contact');
    contactObject.fields.push({
        fieldApiName: 'Email__c', fieldLabel: 'Email', fieldType: 'Email', fieldTypeWithSize: 'Email', recipeValue: '${{fake.Email}}', controllingField: '', isOnlyInRecipeFile: false,
        validationRules: { appliedRuleNames: ['Email_Format'], notAppliedRules: [], sourceRuleNames: [] }
    } as any);
    if (adjustTree) { adjustTree(recipeViewModel.trees.find(tree => tree.treeKey === ACCOUNT_TREE_KEY), recipeViewModel); }
    return recipeViewModel;
};

const openGenerateNewRecords = (adjustTree?: (tree: any, recipeViewModel: IRecipeCockpitRecipeViewModel) => void) => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(adjustTree), renderSequence: 1 });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    const accountCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeObjectName').some((nameElement: any) => nameElement.textContent.includes('OtherChildObject__c')));
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    const updaterPanel = panel.findAll(accountCard, 'treeUpdater')[0];
    const contactObject = panel.findAll(updaterPanel, 'updaterObject').find((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent === 'Contact');
    panel.findAll(contactObject.children[0], 'updaterObjectNewRecords')[0].dispatch('click');
    panel.postToPanel({
        command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
        objects: [
            { objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [['001A']], ...NO_EDITS },
            { objectApiName: 'Contact', totalSize: 0, recordCount: 0, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [], ...NO_EDITS,
                newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 1, isParentRead: true }] }
        ]
    });
    const newPanel = panel.findAll(contactObject, 'updaterObjectView-new')[0];
    const rowNamed = (fieldApiName: string) => panel.findAll(newPanel, 'updaterNewRecordsField').find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);
    const control = (className: string) => panel.findAll(newPanel, className)[0];
    const shownFields = () => panel.findAll(newPanel, 'updaterNewRecordsField').filter((rowElement: any) => !panel.isHidden(rowElement)).map((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent);
    const isChosen = (fieldApiName: string) => panel.findAll(rowNamed(fieldApiName), 'updaterFieldChoose')[0].attributes['aria-checked'] === 'true';
    const generatedFields = () => {
        panel.findAll(newPanel, 'updaterNewRecordsGenerate')[0].dispatch('click');
        const generateMessages = panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'generateUpdaterNewRecords');
        return generateMessages[generateMessages.length - 1].fields.map((field: any) => field.fieldApiName);
    };
    return { panel, newPanel, rowNamed, control, shownFields, isChosen, generatedFields };
};

describe('the Treecipe Adapter\'s Generate new records, on the Treecipe tab\'s field table (#748)', () => {

    it('draws the controls row: All fields, Standard fields, Hide unselected, then Required, VR and Formula with their counts', () => {

        const { panel, newPanel } = openGenerateNewRecords();
        const [controlsRow] = panel.findAll(newPanel, 'updaterNewRecordsControls');

        const checkElements = controlsRow.children.slice(0, -1);
        expect(checkElements.map((checkElement: any) => checkElement.children[1].textContent)).toEqual(['All fields', 'Standard fields', 'Hide unselected', 'Required (1)', 'VR (1)', 'Formula']);
        expect(controlsRow.children[controlsRow.children.length - 1].textContent).toBe('Reset to Treecipe selection');
        expect(panel.findAll(controlsRow, 'treeMarkerFilterToggle-formula')[0].disabled).toBe(true);

    });

    it('All fields unticks, then ticks, every unlocked field of this panel only, posting nothing until Generate records', () => {

        const { panel, control, isChosen, generatedFields } = openGenerateNewRecords();
        const postedBefore = panel.postedHostMessages.length;

        expect(control('updaterNewRecordsSelectAll').attributes['aria-checked']).toBe('true');
        control('updaterNewRecordsSelectAll').dispatch('click');
        expect([isChosen('LastName'), isChosen('Email__c')]).toEqual([false, false]);
        expect(control('updaterNewRecordsSelectAll').attributes['aria-checked']).toBe('false');
        expect(panel.postedHostMessages.slice(postedBefore).filter((hostMessage: any) => hostMessage.command !== 'savePlace')).toEqual([]);

        control('updaterNewRecordsSelectAll').dispatch('click');
        expect(generatedFields()).toEqual(['LastName', 'Email__c']);

    });

    it('the locked lookup stays out of the count and is never ticked; Standard fields leaves the custom field alone', () => {

        const { rowNamed, panel, control, isChosen, generatedFields } = openGenerateNewRecords();

        expect(panel.findAll(rowNamed('AccountId'), 'updaterFieldChoose')[0].disabled).toBe(true);
        control('updaterNewRecordsSelectStandard').dispatch('click');

        expect([isChosen('LastName'), isChosen('Email__c'), isChosen('AccountId')]).toEqual([false, true, false]);
        expect(control('updaterNewRecordsSelectAll').attributes['aria-checked']).toBe('mixed');
        expect(generatedFields()).toEqual(['Email__c']);

    });

    it('Hide unselected hides this panel\'s unticked rows and keeps the locked one', () => {

        const { rowNamed, panel, control, shownFields } = openGenerateNewRecords();

        expect(control('updaterNewRecordsHideUnselected').disabled).toBe(true);
        panel.findAll(rowNamed('Email__c'), 'updaterFieldChoose')[0].dispatch('click');
        control('updaterNewRecordsHideUnselected').dispatch('click');

        expect(shownFields()).toEqual(['LastName', 'AccountId']);

    });

    it('Required or VR widen each other, Hide unselected narrows them, and an empty result is said', () => {

        const { rowNamed, panel, control, shownFields } = openGenerateNewRecords();

        control('treeMarkerFilterToggle-required').dispatch('click');
        expect(shownFields()).toEqual(['LastName']);
        control('treeMarkerFilterToggle-validationRule').dispatch('click');
        expect(shownFields()).toEqual(['LastName', 'Email__c']);

        control('treeMarkerFilterToggle-validationRule').dispatch('click');
        panel.findAll(rowNamed('LastName'), 'updaterFieldChoose')[0].dispatch('click');
        control('updaterNewRecordsHideUnselected').dispatch('click');
        expect(shownFields()).toEqual([]);
        expect(control('treeMarkerFilterEmptyNote').textContent).toBe('No field of Contact matches Required with Hide unselected.');
        expect(panel.isHidden(control('treeMarkerFilterEmptyNote'))).toBe(false);

    });

    it('a row\'s right end is its markers, the sample die and ↗ yml, as on the Treecipe tab; a field with no recipe line draws neither die nor yml', () => {

        const { rowNamed, panel } = openGenerateNewRecords();
        const [lastNameTrailing] = panel.findAll(rowNamed('LastName'), 'treeFieldTrailing');

        expect(lastNameTrailing.children.map((childElement: any) => childElement.className.split(' ').find((className: string) => ['cockpitFieldMarker', 'fakerValueTest', 'treeFieldSource'].includes(className))))
            .toEqual(['cockpitFieldMarker', 'fakerValueTest', 'treeFieldSource']);
        expect(lastNameTrailing.children[0].attributes['aria-label']).toBe('LastName is required by Salesforce (standard field)');
        expect(panel.findAll(rowNamed('Email__c'), 'treeFieldTrailing')[0].children.map((childElement: any) => childElement.attributes['aria-label'])).toEqual(['Email__c is named by validation rule Email_Format']);

    });

    it('the sample die runs the tree field by name, and steps aside while the row holds a value typed with its pencil', () => {

        const { rowNamed, panel } = openGenerateNewRecords();
        const [dieElement] = panel.findAll(rowNamed('LastName'), 'fakerValueTest');

        dieElement.dispatch('click');
        expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'testFakerValue')).toEqual([{ command: 'testFakerValue', treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', fieldApiName: 'LastName' }]);

        panel.findAll(rowNamed('LastName'), 'updaterFieldEdit')[0].dispatch('click');
        panel.findAll(rowNamed('LastName'), 'fieldEditorInput')[0].value = 'Okafor';
        panel.findAll(rowNamed('LastName'), 'fieldEditorSave')[0].dispatch('click');
        expect(panel.isHidden(dieElement)).toBe(true);

    });

    // #757 review: THE HOST REFUSES THESE RUNS WITHOUT AN ANSWER, SO A DIE DRAWN FOR THEM WOULD SPIN FOR GOOD
    it('draws no sample die for a field the card fixes to a literal value, nor for any field of an object written twice with no nickname', () => {

        const withLiteral = openGenerateNewRecords(tree => { tree.fixedValues = [{ objectApiName: 'Contact', fieldApiName: 'LastName', value: 'Okafor', kind: 'text' }]; });
        expect(withLiteral.panel.findAll(withLiteral.rowNamed('LastName'), 'fakerValueTest')).toHaveLength(0);
        expect(withLiteral.panel.findAll(withLiteral.rowNamed('LastName'), 'treeFieldSource')).toHaveLength(1);

        const indistinct = openGenerateNewRecords((tree, recipeViewModel) => { recipeViewModel.objects.find(objectViewModel => objectViewModel.objectApiName === 'Contact').hasIndistinctOccurrences = true; });
        expect(indistinct.panel.findAll(indistinct.newPanel, 'fakerValueTest')).toHaveLength(0);
        expect(indistinct.panel.findAll(indistinct.rowNamed('LastName'), 'treeFieldSource')).toHaveLength(1);

    });

    it('a second press of the same field\'s die while its run is pending waits for that answer instead of asking again', () => {

        const { rowNamed, panel } = openGenerateNewRecords();
        const [dieElement] = panel.findAll(rowNamed('LastName'), 'fakerValueTest');

        dieElement.dispatch('click');
        dieElement.dispatch('click');

        expect(panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'testFakerValue')).toHaveLength(1);

    });

    it('Hide unselected is drawn as on the Treecipe tab: its box, label title and count of what it hides', () => {

        const { control, rowNamed, panel } = openGenerateNewRecords();
        panel.findAll(rowNamed('Email__c'), 'updaterFieldChoose')[0].dispatch('click');

        expect(control('treeHideUnselectedCheck')).toBeDefined();
        expect(control('treeHideUnselectedLabel').attributes.title).toBe('Hide the 1 unticked field of Contact');

    });

});

describe('Generate new records starts from the Treecipe tab\'s field selection, and can tag records with the parent\'s name (#820)', () => {

    const untickOnTreecipeTab = (...fieldApiNames: string[]) => (tree: any) => {
        tree.fieldSelection = { objects: [{ objectApiName: 'Contact', excludedFieldApiNames: fieldApiNames, lockedFields: [] }] };
    };

    it('starts with the fields the Treecipe tab ticks, and leaves a field it unticks unticked', () => {

        const everyFieldTicked = openGenerateNewRecords();
        const emailUnticked = openGenerateNewRecords(untickOnTreecipeTab('Email__c'));

        expect(everyFieldTicked.isChosen('Email__c')).toBe(true);
        expect(emailUnticked.isChosen('Email__c')).toBe(false);
        expect(emailUnticked.isChosen('LastName')).toBe(everyFieldTicked.isChosen('LastName'));
        expect(emailUnticked.generatedFields()).not.toContain('Email__c');

    });

    it('Reset to Treecipe selection puts the ticks back, and posts nothing to the host', () => {

        const { panel, control, isChosen, rowNamed } = openGenerateNewRecords(untickOnTreecipeTab('Email__c'));
        panel.findAll(rowNamed('Email__c'), 'updaterFieldChoose')[0].dispatch('click');
        const ticksChangedHere = { email: isChosen('Email__c') };
        const postedBefore = panel.postedHostMessages.length;

        control('updaterNewRecordsResetTicks').dispatch('click');

        expect(ticksChangedHere.email).toBe(true);
        expect(isChosen('Email__c')).toBe(false);
        expect(panel.postedHostMessages.length).toBe(postedBefore);

    });

    it('Tag with parent name is off by default and is posted with Generate records', () => {

        const { panel, control } = openGenerateNewRecords();
        const lastGenerate = () => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'generateUpdaterNewRecords').slice(-1)[0];

        expect(control('updaterNewRecordsTagBox').checked).toBeFalsy();
        control('updaterNewRecordsGenerate').dispatch('click');
        expect(lastGenerate().tagWithParentName).toBe(false);

        panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'generateNew', objectApiName: 'Contact' });
        control('updaterNewRecordsTagBox').checked = true;
        control('updaterNewRecordsGenerate').dispatch('click');
        expect(lastGenerate().tagWithParentName).toBe(true);

    });

});
