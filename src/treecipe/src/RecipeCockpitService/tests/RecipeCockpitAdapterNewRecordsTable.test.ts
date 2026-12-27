import * as matchers from 'jest-extended';
expect.extend(matchers);

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn(), readFile: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { ACCOUNT_TREE_KEY, openGenerateNewRecords } from './RecipeCockpitAdapterGenerateViewOpener';

/*
    #748: "Generate new records" draws its fields with the Treecipe tab's row and controls: All
    fields, Standard fields, the R / VR / F markers, the sample die and ↗ yml, and
    the Required / VR / Formula boxes with #747's rule. Every box acts on this panel's own ticks,
    which only Generate records posts.
*/

describe('the Treecipe Adapter\'s Generate new records, on the Treecipe tab\'s field table (#748)', () => {

    it('draws the controls row: All fields, Standard fields, then Required, VR and Formula with their counts', () => {

        const { panel, newPanel } = openGenerateNewRecords();
        const [controlsRow] = panel.findAll(newPanel, 'updaterNewRecordsControls');

        const checkElements = controlsRow.children.slice(0, -1);
        expect(checkElements.map((checkElement: any) => checkElement.children[1].textContent)).toEqual(['All fields', 'Standard fields', 'Required (1)', 'VR (1)', 'Formula']);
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

    it('Required or VR widen each other, whichever section a row is in', () => {

        const { rowNamed, panel, control, shownFields } = openGenerateNewRecords();

        control('treeMarkerFilterToggle-required').dispatch('click');
        expect(shownFields()).toEqual(['LastName']);
        control('treeMarkerFilterToggle-validationRule').dispatch('click');
        expect(shownFields()).toEqual(['LastName', 'Email__c']);

        control('treeMarkerFilterToggle-validationRule').dispatch('click');
        panel.findAll(rowNamed('LastName'), 'updaterFieldChoose')[0].dispatch('click');
        expect(shownFields()).toEqual(['LastName']);
        expect(control('updaterOtherFieldsToggle').textContent).toBe('▸ Other fields (1)');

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
