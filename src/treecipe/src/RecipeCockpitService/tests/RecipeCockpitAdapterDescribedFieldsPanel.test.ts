import * as matchers from 'jest-extended';
expect.extend(matchers);

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn(), readFile: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import {
    RECIPE_COCKPIT_UPDATER_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON,
    RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON,
    RECIPE_COCKPIT_UPDATER_UNCONFIRMED_COLUMN_LABEL,
    RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE
} from '../RecipeCockpitAdapterConstants';
import { ACCOUNT_TREE_KEY, openGenerateNewRecords } from './RecipeCockpitAdapterGenerateViewOpener';

/*
    #837, the panel half: on Generate new records, a field read only from the recipe file (a recipe
    line, no field file, so no type in the model) is a row like any other. Contact gets two here:
    Title, which Salesforce requires in this fixture, and Department. The opener's load describes
    nothing, so both start as free text the org did not confirm.
*/
const NO_EDITS = { columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } };

const recipeOnlyField = (fieldApiName: string, overrides: Record<string, unknown> = {}) =>
    ({ fieldApiName: fieldApiName, fieldLabel: '', fieldType: '', fieldTypeWithSize: '', recipeValue: '${{ faker.lorem.word() }}', controllingField: '', isOnlyInRecipeFile: true, ...overrides });

const openWithRecipeOnlyFields = () => {
    const opened = openGenerateNewRecords((_tree, recipeViewModel) => {
        const contact = recipeViewModel.objects.find(object => object.objectApiName === 'Contact')!;
        contact.fields.push(recipeOnlyField('Title', { requiredBy: 'standard' }) as any, recipeOnlyField('Department') as any);
    });
    const { panel, rowNamed, control } = opened;
    const load = (contactOverrides: Record<string, unknown>) => panel.postToPanel({
        command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
        objects: [
            { objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [['001A']], ...NO_EDITS },
            { objectApiName: 'Contact', totalSize: 0, recordCount: 0, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [], ...NO_EDITS,
                newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 1, isParentRead: true }], ...contactOverrides }
        ]
    });
    const partOf = (fieldApiName: string, className: string) => panel.findAll(rowNamed(fieldApiName), className).map((element: any) => element.textContent);
    return {
        ...opened,
        load,
        boxOf: (fieldApiName: string) => panel.findAll(rowNamed(fieldApiName), 'updaterFieldChoose')[0],
        pencilOf: (fieldApiName: string) => panel.findAll(rowNamed(fieldApiName), 'updaterFieldEdit')[0],
        typeOf: (fieldApiName: string) => partOf(fieldApiName, 'fieldType'),
        labelOf: (fieldApiName: string) => partOf(fieldApiName, 'updaterFieldLabel'),
        notesOf: (fieldApiName: string) => partOf(fieldApiName, 'updaterFieldNote'),
        filledFields: () => panel.findAll(control('updaterFieldsToFillRows'), 'updaterFieldName').map((nameElement: any) => nameElement.textContent)
    };
};

describe('the Treecipe Adapter\'s Generate new records, a field read only from the recipe file (#837)', () => {

    it('can be ticked and edited, starts ticked, and says the org did not confirm it when the load described nothing', () => {

        const { boxOf, pencilOf, notesOf, typeOf, filledFields, isChosen } = openWithRecipeOnlyFields();

        ['Title', 'Department'].forEach(fieldApiName => {
            expect(boxOf(fieldApiName).disabled).toBe(false);
            expect(isChosen(fieldApiName)).toBe(true);
            expect(pencilOf(fieldApiName)).toBeDefined();
            expect(notesOf(fieldApiName)).toEqual([RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE]);
            expect(typeOf(fieldApiName)).toEqual([]);
        });
        expect(filledFields()).toIncludeAllMembers(['Title', 'Department']);

    });

    it('shows R on one Salesforce requires, and names it in the box as required and not filled once it is unticked', () => {

        const { panel, rowNamed, control, boxOf, isChosen } = openWithRecipeOnlyFields();
        const markersOf = (fieldApiName: string) => panel.findAll(rowNamed(fieldApiName), 'cockpitFieldMarker-requiredOtherwise');

        expect(markersOf('Title')).toHaveLength(1);
        expect(markersOf('Department')).toHaveLength(0);

        boxOf('Title').dispatch('click');
        boxOf('Department').dispatch('click');

        expect([isChosen('Title'), isChosen('Department')]).toEqual([false, false]);
        expect(control('updaterFieldsToFillRequired').children.map((childElement: any) => childElement.textContent)).toEqual(['Required and not filled: ', 'Title']);

    });

    it('posts it with Generate records, with the value typed for it', () => {

        const { panel, rowNamed, generatedFields } = openWithRecipeOnlyFields();

        panel.findAll(rowNamed('Title'), 'updaterFieldEdit')[0].dispatch('click');
        panel.findAll(rowNamed('Title'), 'fieldEditorInput')[0].value = 'Director';
        panel.findAll(rowNamed('Title'), 'fieldEditorSave')[0].dispatch('click');

        expect(generatedFields()).toIncludeAllMembers(['Title', 'Department']);
        const generateMessages = panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'generateUpdaterNewRecords');
        expect(generateMessages[generateMessages.length - 1].fields).toContainEqual({ fieldApiName: 'Title', value: 'Director' });

    });

    it('draws the type and label the load\'s describe gives it, with no note, and keeps its tick', () => {

        const { load, typeOf, labelOf, notesOf, isChosen, boxOf } = openWithRecipeOnlyFields();

        load({ describedRecipeFields: [
            { fieldApiName: 'Title', fieldLabel: 'Job Title', fieldType: 'Text', fieldTypeWithSize: 'Text(128)' },
            { fieldApiName: 'Department', fieldLabel: 'Department', fieldType: 'Text', fieldTypeWithSize: 'Text(80)' }
        ] });

        expect(typeOf('Title')).toEqual(['Text(128)']);
        expect(labelOf('Title')).toEqual(['Job Title']);
        expect(notesOf('Title')).toEqual([]);
        expect([boxOf('Title').disabled, isChosen('Title')]).toEqual([false, true]);
        expect(typeOf('Department')).toEqual(['Text(80)']);

    });

    it('locks and unticks one the org does not let a new record set, says which rule, and takes its pencil away', () => {

        const { panel, newPanel, load, boxOf, pencilOf, notesOf, isChosen, generatedFields } = openWithRecipeOnlyFields();
        const chosenCount = () => parseInt(String(panel.findAll(newPanel, 'updaterNewRecordsChosen')[0].textContent).replace(/\D/g, ''), 10);
        const chosenCountBefore = chosenCount();

        load({ describedRecipeFields: [
            { fieldApiName: 'Title', fieldLabel: 'Job Title', fieldType: 'Text', fieldTypeWithSize: 'Text(128)' },
            { fieldApiName: 'Department', fieldLabel: 'Department', fieldType: 'Text', fieldTypeWithSize: 'Text(80)', newRecordLockReason: RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON }
        ] });

        expect(chosenCount()).toBe(chosenCountBefore - 1);

        expect([boxOf('Department').disabled, isChosen('Department')]).toEqual([true, false]);
        expect(notesOf('Department')).toEqual([RECIPE_COCKPIT_UPDATER_NOT_CREATEABLE_REASON]);
        expect(pencilOf('Department')).toBeUndefined();
        expect(generatedFields()).not.toContain('Department');
        expect(generatedFields()).toContain('Title');

    });

    it('words a field the org says is a lookup as every other lookup row of Generate new records', () => {

        const { load, notesOf, boxOf } = openWithRecipeOnlyFields();

        load({ describedRecipeFields: [{ fieldApiName: 'Department', fieldLabel: 'Department', fieldType: 'Lookup', fieldTypeWithSize: 'Lookup', newRecordLockReason: RECIPE_COCKPIT_UPDATER_LOOKUP_REASON }] });

        expect(boxOf('Department').disabled).toBe(true);
        expect(notesOf('Department')).toEqual([RECIPE_COCKPIT_UPDATER_NEW_RECORDS_LOOKUP_REASON]);

    });

    it('keeps the load\'s "not read" lock on one the described object lacks, and puts the row back when a later load describes it', () => {

        const { load, boxOf, notesOf } = openWithRecipeOnlyFields();

        load({ unreadFieldApiNames: ['Department'], describedRecipeFields: [{ fieldApiName: 'Title', fieldLabel: 'Job Title', fieldType: 'Text', fieldTypeWithSize: 'Text(128)' }] });
        expect(boxOf('Department').disabled).toBe(true);
        expect(notesOf('Department')).toEqual([RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON]);

        load({ describedRecipeFields: [{ fieldApiName: 'Department', fieldLabel: 'Department', fieldType: 'Text', fieldTypeWithSize: 'Text(80)' }] });
        expect(boxOf('Department').disabled).toBe(false);
        expect(notesOf('Department')).toEqual([]);

    });

    it('reads the described fields as untrusted: an entry that is not an object, or names no field, changes no row', () => {

        const { load, typeOf, notesOf, boxOf } = openWithRecipeOnlyFields();

        load({ describedRecipeFields: [null, 'Title', { fieldLabel: 'x' }, { fieldApiName: 'Title', fieldType: 7, fieldTypeWithSize: {}, newRecordLockReason: [] }, { fieldApiName: '__proto__', fieldType: 'Text' }] });

        expect(typeOf('Title')).toEqual([]);
        expect(boxOf('Title').disabled).toBe(false);
        // NOTHING WAS SAID OF Department, AND THE LOAD DID NOT NAME IT UNREAD: STILL EDITABLE, AND NOT CONFIRMED
        expect(notesOf('Department')).toEqual([RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE]);
        expect(boxOf('Department').disabled).toBe(false);

    });

    it('says "not confirmed" on the loaded table\'s column of a field the org did not confirm', () => {

        const { panel, load, contactObject } = openWithRecipeOnlyFields();

        load({ totalSize: 1, recordCount: 1, pageCount: 1, columns: ['Id', 'Title'], rows: [['003A', 'Director']],
            columnEdits: [{ lockReason: 'a record\'s Id is never changed', canGenerate: false }, { canGenerate: true, fieldType: '', note: RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE }] });

        const noteElements = panel.findAll(panel.findAll(contactObject, 'updaterObjectView-edit')[0], 'updaterColumnNote');
        expect(noteElements.map((noteElement: any) => [noteElement.textContent, noteElement.attributes.title])).toEqual([[RECIPE_COCKPIT_UPDATER_UNCONFIRMED_COLUMN_LABEL, `Title: ${RECIPE_COCKPIT_UPDATER_UNCONFIRMED_FIELD_NOTE}`]]);

    });

});
