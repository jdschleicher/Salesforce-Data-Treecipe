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
    #831: Generate new records lists an object's fields in two sections. "Fields to fill" is a
    bordered box of every ticked field and the locked lookup the records go under; "Other fields (N)"
    sits below it, closed until opened. A tick moves the field's own row between them.
    Contact holds LastName (required), the locked AccountId and Email__c, all filled at the start.
*/

const openSections = (adjustTree?: Parameters<typeof openGenerateNewRecords>[0]) => {
    const opened = openGenerateNewRecords(adjustTree);
    const { panel, newPanel, rowNamed, control } = opened;
    const namesIn = (sectionClassName: string) => panel.findAll(control(sectionClassName), 'updaterFieldName').map((nameElement: any) => nameElement.textContent);
    const boxOf = (fieldApiName: string) => panel.findAll(rowNamed(fieldApiName), 'updaterFieldChoose')[0];
    return {
        ...opened,
        boxOf,
        filledFields: () => namesIn('updaterFieldsToFillRows'),
        otherFields: () => namesIn('updaterOtherFieldsRows'),
        toggle: () => control('updaterOtherFieldsToggle'),
        isOtherFieldsOnScreen: () => !panel.isHidden(control('updaterOtherFieldsRows')),
        requiredLine: () => control('updaterFieldsToFillRequired'),
        noneNote: () => control('updaterFieldsToFillNone'),
        filterBy: (searchText: string) => panel.typeIntoTabSearch(opened.updaterPanel.parentNode, 'treeUpdater', searchText),
        newPanel
    };
};

describe('the Treecipe Adapter\'s Generate new records lists the fields to fill apart from the rest (#831)', () => {

    it('opens with every ticked field and the locked parent lookup in the Fields to fill box, and Other fields closed below it with its count', () => {

        const { panel, control, filledFields, otherFields, toggle, isOtherFieldsOnScreen, requiredLine, noneNote, boxOf } = openSections();

        expect(filledFields()).toIncludeSameMembers(['LastName', 'AccountId', 'Email__c']);
        expect(filledFields().indexOf('LastName')).toBeLessThan(filledFields().indexOf('Email__c'));
        expect(otherFields()).toEqual([]);
        expect(boxOf('AccountId').disabled).toBe(true);
        expect(control('updaterFieldsToFill').attributes['aria-label']).toBe('Fields to fill (Contact)');
        expect(control('updaterFieldsToFillHeading').textContent).toBe('Fields to fill');
        expect(toggle().textContent).toBe('▸ Other fields (0)');
        expect(toggle().attributes['aria-expanded']).toBe('false');
        expect(isOtherFieldsOnScreen()).toBe(false);
        expect([panel.isHidden(requiredLine()), panel.isHidden(noneNote())]).toEqual([true, true]);
        expect(panel.findAll(control('updaterNewRecordsControls'), 'treeHideUnselectedToggle')).toEqual([]);

    });

    it('moves an unticked field\'s own row under Other fields and back to its place in the box, with the value typed for it', () => {

        const { panel, rowNamed, filledFields, otherFields, toggle, boxOf, generatedFields } = openSections();
        const filledAtFirst = filledFields();
        const emailRow = rowNamed('Email__c');
        panel.findAll(emailRow, 'updaterFieldEdit')[0].dispatch('click');
        panel.findAll(emailRow, 'fieldEditorInput')[0].value = 'ada@example.com';
        panel.findAll(emailRow, 'fieldEditorSave')[0].dispatch('click');

        boxOf('Email__c').dispatch('click');
        expect(otherFields()).toEqual(['Email__c']);
        expect(filledFields()).toEqual(filledAtFirst.filter((fieldApiName: string) => fieldApiName !== 'Email__c'));
        expect(toggle().textContent).toBe('▸ Other fields (1)');
        expect(rowNamed('Email__c')).toBe(emailRow);
        expect(panel.findAll(emailRow, 'updaterEditedValue')[0].textContent).toContain('ada@example.com');

        boxOf('Email__c').dispatch('click');
        expect(filledFields()).toEqual(filledAtFirst);
        expect(otherFields()).toEqual([]);
        expect(panel.findAll(emailRow, 'updaterEditedValue')[0].textContent).toContain('ada@example.com');
        expect(generatedFields()).toEqual(['LastName', 'Email__c']);

    });

    it('keeps the keyboard on a field\'s box when its row moves on screen, and on the Other fields heading when the row goes under it closed', () => {

        const { panel, boxOf, toggle } = openSections();

        boxOf('Email__c').focus();
        boxOf('Email__c').dispatch('click');
        expect(panel.activeElement()).toBe(toggle());

        toggle().dispatch('click');
        boxOf('Email__c').focus();
        boxOf('Email__c').dispatch('click');
        expect(panel.activeElement()).toBe(boxOf('Email__c'));

        boxOf('Email__c').dispatch('click');
        expect(panel.activeElement()).toBe(boxOf('Email__c'));

    });

    it('a required name pressed while a marker box hides its field ticks it and leaves the keyboard on the Other fields heading', () => {

        const { panel, control, requiredLine, boxOf, isChosen, toggle } = openSections();
        boxOf('LastName').dispatch('click');
        control('treeMarkerFilterToggle-validationRule').dispatch('click');

        requiredLine().children[1].dispatch('click');

        expect(isChosen('LastName')).toBe(true);
        expect(panel.activeElement()).toBe(toggle());

    });

    it('opens and closes Other fields from its heading, and keeps it as left while the object\'s views are switched', () => {

        const { panel, contactObject, toggle, isOtherFieldsOnScreen, boxOf } = openSections();
        boxOf('Email__c').dispatch('click');

        toggle().dispatch('click');
        expect([toggle().textContent, toggle().attributes['aria-expanded'], isOtherFieldsOnScreen()]).toEqual(['▾ Other fields (1)', 'true', true]);

        const headerButton = panel.findAll(contactObject.children[0], 'updaterObjectNewRecords')[0];
        headerButton.dispatch('click');
        headerButton.dispatch('click');
        expect(isOtherFieldsOnScreen()).toBe(true);

        toggle().dispatch('click');
        expect([toggle().attributes['aria-expanded'], isOtherFieldsOnScreen()]).toEqual(['false', false]);

    });

    it('names a required field left unticked in one line of the box, and ticks it when its name is pressed', () => {

        const { panel, requiredLine, boxOf, isChosen, filledFields, generatedFields } = openSections();
        const postedBefore = panel.postedHostMessages.length;

        boxOf('LastName').dispatch('click');
        expect(panel.isHidden(requiredLine())).toBe(false);
        expect(requiredLine().children.map((childElement: any) => childElement.textContent)).toEqual(['Required and not filled: ', 'LastName']);
        expect(requiredLine().children[1].attributes['aria-label']).toBe('Tick Contact.LastName');

        requiredLine().children[1].dispatch('click');
        expect(isChosen('LastName')).toBe(true);
        expect(filledFields()).toContain('LastName');
        expect(panel.isHidden(requiredLine())).toBe(true);
        expect(panel.activeElement()).toBe(boxOf('LastName'));
        expect(panel.postedHostMessages.slice(postedBefore).filter((hostMessage: any) => hostMessage.command !== 'savePlace')).toEqual([]);
        expect(generatedFields()).toEqual(['LastName', 'Email__c']);

    });

    it('says no field is chosen and holds Other fields open while nothing is ticked, then gives it back as the reader left it', () => {

        const { panel, control, noneNote, toggle, isOtherFieldsOnScreen, otherFields, filledFields, boxOf } = openSections();

        control('updaterNewRecordsSelectAll').dispatch('click');
        expect(panel.isHidden(noneNote())).toBe(false);
        expect(noneNote().textContent).toBe('No field is chosen. Tick a field under Other fields.');
        expect(otherFields()).toEqual(['LastName', 'Email__c']);
        expect(filledFields()).toEqual(['AccountId']);
        expect([toggle().attributes['aria-expanded'], toggle().disabled, toggle().attributes.title, isOtherFieldsOnScreen()]).toEqual(['true', true, 'Open while no field is chosen', true]);

        boxOf('Email__c').dispatch('click');
        expect(panel.isHidden(noneNote())).toBe(true);
        expect([toggle().attributes['aria-expanded'], toggle().disabled, isOtherFieldsOnScreen()]).toEqual(['false', false, false]);

    });

    it('keeps a field locked for any other reason under Other fields, unticked', () => {

        const { panel, otherFields, filledFields, boxOf } = openSections();
        const NO_EDITS = { columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } };

        panel.postToPanel({
            command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
            objects: [
                { objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [['001A']], ...NO_EDITS },
                { objectApiName: 'Contact', totalSize: 0, recordCount: 0, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [], ...NO_EDITS, unreadFieldApiNames: ['Email__c'],
                    newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 1, isParentRead: true }] }
            ]
        });

        expect(boxOf('Email__c').disabled).toBe(true);
        expect(otherFields()).toEqual(['Email__c']);
        expect(filledFields()).toIncludeSameMembers(['LastName', 'AccountId']);

    });

    it('All fields, Standard fields, the marker boxes and Reset to Treecipe selection act on both sections', () => {

        const { control, filledFields, otherFields, shownFields, toggle, boxOf } = openSections();

        control('updaterNewRecordsSelectStandard').dispatch('click');
        expect(otherFields()).toEqual(['LastName']);

        control('treeMarkerFilterToggle-validationRule').dispatch('click');
        expect(shownFields()).toEqual(['Email__c']);
        expect(toggle().textContent).toBe('▸ Other fields (0)');
        control('treeMarkerFilterToggle-required').dispatch('click');
        expect(shownFields()).toIncludeSameMembers(['LastName', 'Email__c']);
        expect(toggle().textContent).toBe('▸ Other fields (1)');

        boxOf('Email__c').dispatch('click');
        control('updaterNewRecordsResetTicks').dispatch('click');
        expect(otherFields()).toEqual([]);
        expect(filledFields()).toIncludeSameMembers(['LastName', 'AccountId', 'Email__c']);

    });

    it('shows a field the Adapter\'s filter found under a closed Other fields, and closes it again when the filter is cleared', () => {

        const { panel, toggle, isOtherFieldsOnScreen, requiredLine, shownFields, boxOf, filterBy } = openSections();
        boxOf('LastName').dispatch('click');
        expect(isOtherFieldsOnScreen()).toBe(false);

        filterBy('lastname');
        expect(shownFields()).toEqual(['LastName']);
        expect([isOtherFieldsOnScreen(), toggle().disabled, toggle().attributes.title]).toEqual([true, true, 'Open while the filter shows only the fields it found']);
        expect(panel.isHidden(requiredLine())).toBe(true);

        filterBy('');
        expect([isOtherFieldsOnScreen(), toggle().disabled]).toEqual([false, false]);
        expect(panel.isHidden(requiredLine())).toBe(false);

    });

});
