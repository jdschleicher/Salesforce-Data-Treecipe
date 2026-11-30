import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn(), readFile: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import {
    RECIPE_COCKPIT_UPDATER_EDIT_HEADING,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATE_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATING_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERTING_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_TITLE,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_PREVIEW_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PARENT_LABEL,
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON,
    describeNoLoadedParentsReason
} from '../RecipeCockpitAdapterConstants';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    "Generate new records" (#722, #735), the panel half: the header button of an object with a
    lookup to a loaded object, the two views of its body it switches, and what the generate view
    posts and draws. The host half -- what a request generates and
    holds -- is RecipeCockpitAdapterNewRecords.test.ts.
*/

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const NO_EDITS = { columnEdits: [], markedRowIndexes: [], changedCells: [], cutCells: [], editSummary: { markedRecordCount: 0, updatableRecordCount: 0, changedFieldApiNames: [], hasUnmarkedChanges: false } };

const loadTreeRecipe = () => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, 'recipe-2026-09-20T10-00-00').recipeViewModel;
};

const openAdapter = () => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(), renderSequence: 1 });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    const accountCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeObjectName').some((nameElement: any) => nameElement.textContent.includes('OtherChildObject__c')));
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    const updaterPanel = panel.findAll(accountCard, 'treeUpdater')[0];
    const objectNamed = (objectApiName: string) => panel.findAll(updaterPanel, 'updaterObject').find((objectElement: any) => panel.findAll(objectElement, 'updaterObjectName')[0].textContent === objectApiName);
    const open = (objectApiName: string) => { panel.findAll(objectNamed(objectApiName).children[0], 'updaterObjectToggle')[0].dispatch('click'); return objectNamed(objectApiName); };
    return { panel, updaterPanel, objectNamed, open };
};

const loadedMessage = (contactOverrides: Record<string, unknown> = {}) => ({
    command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa',
    objects: [
        { objectApiName: 'Account', totalSize: 3, recordCount: 3, isTruncated: false, hiddenColumnCount: 0, columns: ['Id'], rows: [['001A'], ['001B'], ['001C']], ...NO_EDITS },
        { objectApiName: 'Contact', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0, columns: ['Id', 'AccountId'], rows: [['003A', '001A']], ...NO_EDITS,
            newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 3 }], ...contactOverrides },
        // NOT READ: THE LOAD'S LIMIT WAS SPENT, BUT IT LOOKS UP TO Contact, WHICH WAS (#735)
        { objectApiName: 'OtherChildObject__c', totalSize: 0, recordCount: 0, isTruncated: true, hiddenColumnCount: 0, columns: [], rows: [], pageCount: 0, skippedReason: 'Not read: the load reached its limit.',
            newRecordsParents: [{ parentObjectApiName: 'Contact', lookupFieldApiName: 'Contact__c', parentRecordCount: 1 }] }
    ]
});

const newRecordsMessage = (overrides: Record<string, unknown> = {}) => ({
    command: 'updaterNewRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', parentObjectApiName: 'Account', countPerParent: 2, recordCount: 6, pageCount: 1,
    columns: ['AccountId', 'LastName'], rows: [['001A', '<b>Okafor</b>'], ['001A', 'Lindqvist']], ...overrides
});

const posted = (panel: any, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);
const headerButtonOf = (panel: any, objectElement: any) => panel.findAll(objectElement.children[0], 'updaterNewRecordsOpen')[0];
const newPanelOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterNewRecordsView')[0];
const editViewOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterEditView')[0];
// LOADS, THEN PRESSES THE OBJECT'S HEADER BUTTON, AS A READER OPENS ITS GENERATE VIEW
const openGenerate = (panel: any, objectElement: any, message: unknown = loadedMessage()) => {
    panel.postToPanel(message);
    headerButtonOf(panel, objectElement).dispatch('click');
    return newPanelOf(panel, objectElement);
};
// THE FIELD NAMES A READER SEES IN THE OBJECT'S BODY: ROWS IN A HIDDEN VIEW ARE NOT SEEN
const shownFieldNames = (panel: any, objectElement: any) => [editViewOf(panel, objectElement), newPanelOf(panel, objectElement)]
    .filter((viewElement: any) => viewElement && !panel.isHidden(viewElement))
    .flatMap((viewElement: any) => panel.findAll(viewElement, 'updaterFieldName'))
    .filter((nameElement: any) => !panel.isHidden(nameElement.parentNode.parentNode))
    .map((nameElement: any) => nameElement.textContent);
const generateOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterNewRecordsGenerate')[0];
const insertOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterNewRecordsInsert')[0];

describe('the Treecipe Adapter\'s Generate new records, in the panel (#722, #735)', () => {

    describe('the header button (#735)', () => {

        it('is shown after a load on every object with a lookup to a loaded object, read or not, and on no other', () => {

            const { panel, open } = openAdapter();
            const accountObject = open('Account');
            const contactObject = open('Contact');
            const otherObject = open('OtherChildObject__c');
            expect([accountObject, contactObject, otherObject].map((objectElement: any) => panel.isHidden(headerButtonOf(panel, objectElement)))).toEqual([true, true, true]);

            panel.postToPanel(loadedMessage());

            expect([accountObject, contactObject, otherObject].map((objectElement: any) => panel.isHidden(headerButtonOf(panel, objectElement)))).toEqual([true, false, false]);
            expect([headerButtonOf(panel, contactObject).textContent, headerButtonOf(panel, contactObject).attributes['aria-label'], headerButtonOf(panel, contactObject).disabled])
                .toEqual([RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL, 'Generate new Contact records', false]);
            expect(headerButtonOf(panel, otherObject).attributes.title).toBe('Add new OtherChildObject__c records under the loaded Contact records.');
            // THE TAB STRIP OF #722 IS GONE
            expect(panel.findAll(contactObject, 'updaterRecordTabStrip')).toEqual([]);

        });

        it('stays visible but disabled when the load read none of the parent, and says which parent', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');

            panel.postToPanel(loadedMessage({ newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 0 }] }));

            const buttonElement = headerButtonOf(panel, contactObject);
            expect([panel.isHidden(buttonElement), buttonElement.disabled, buttonElement.attributes.title])
                .toEqual([false, true, 'The last load read no Account records, so there is nothing to add Contact records under.']);
            expect(buttonElement.attributes.title).toBe(describeNoLoadedParentsReason('Account', 'Contact'));
            buttonElement.dispatch('click');
            expect(newPanelOf(panel, contactObject).classList.contains('hidden')).toBe(true);

        });

        it('opens a closed object on its generate view', () => {

            const { panel, objectNamed } = openAdapter();
            panel.postToPanel(loadedMessage());
            const otherObject = objectNamed('OtherChildObject__c');

            headerButtonOf(panel, otherObject).dispatch('click');

            expect(panel.isHidden(panel.findAll(otherObject, 'updaterObjectBody')[0])).toBe(false);
            expect(panel.isHidden(newPanelOf(panel, otherObject))).toBe(false);
            expect(newPanelOf(panel, otherObject).attributes).toMatchObject({ role: 'region', 'aria-label': `${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL} of OtherChildObject__c` });

        });

        it('shows each field once in each view: the generate panel\'s rows in the generate view, the edit rows and table in the edit view', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            panel.postToPanel(loadedMessage());
            expect(shownFieldNames(panel, contactObject)).toEqual(['LastName', 'AccountId']);
            expect(panel.findAll(editViewOf(panel, contactObject), 'treeQueryRow')).toHaveLength(1);

            headerButtonOf(panel, contactObject).dispatch('click');

            expect([panel.isHidden(editViewOf(panel, contactObject)), panel.isHidden(newPanelOf(panel, contactObject))]).toEqual([true, false]);
            expect(shownFieldNames(panel, contactObject)).toEqual(['LastName', 'AccountId']);
            expect(panel.findAll(newPanelOf(panel, contactObject), 'updaterField')).toEqual([]);
            expect([headerButtonOf(panel, contactObject).textContent, headerButtonOf(panel, contactObject).attributes['aria-label']]).toEqual([RECIPE_COCKPIT_UPDATER_EDIT_HEADING, 'Edit existing Contact records']);

            headerButtonOf(panel, contactObject).dispatch('click');

            expect([panel.isHidden(editViewOf(panel, contactObject)), panel.isHidden(newPanelOf(panel, contactObject))]).toEqual([false, true]);
            expect(shownFieldNames(panel, contactObject)).toEqual(['LastName', 'AccountId']);
            expect(headerButtonOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL);

        });

        it('keeps what each view holds across a switch: ticks, typed values, the count and the preview', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            const newPanel = openGenerate(panel, contactObject);
            const rowNamed = (fieldApiName: string) => panel.findAll(newPanel, 'updaterNewRecordsField').find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);

            panel.findAll(rowNamed('LastName'), 'updaterFieldEdit')[0].dispatch('click');
            panel.findAll(rowNamed('LastName'), 'fieldEditorInput')[0].value = 'Okafor';
            panel.findAll(rowNamed('LastName'), 'fieldEditorSave')[0].dispatch('click');
            panel.findAll(newPanel, 'updaterNewRecordsCountInput')[0].value = '4';
            panel.postToPanel(newRecordsMessage());

            headerButtonOf(panel, contactObject).dispatch('click');
            headerButtonOf(panel, contactObject).dispatch('click');

            expect(newPanelOf(panel, contactObject)).toBe(newPanel);
            expect(panel.findAll(newPanel, 'updaterNewRecordsCountInput')[0].value).toBe('4');
            expect(panel.isHidden(panel.findAll(newPanel, 'updaterNewRecordsPreview')[0])).toBe(false);
            generateOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0]).toMatchObject({ countPerParent: 4, fields: [{ fieldApiName: 'LastName', value: 'Okafor' }] });

        });

        it('puts the edit view back and hides the button when a load no longer offers the object new records', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            openGenerate(panel, contactObject);

            panel.postToPanel(loadedMessage({ newRecordsParents: undefined }));

            expect([panel.isHidden(editViewOf(panel, contactObject)), panel.isHidden(newPanelOf(panel, contactObject)), panel.isHidden(headerButtonOf(panel, contactObject))]).toEqual([false, true, true]);

        });

    });

    describe('an object with two lookups to loaded objects (#735)', () => {

        const twoParents = [
            { parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 0 },
            { parentObjectApiName: 'Account', lookupFieldApiName: 'Billing_Account__c', parentRecordCount: 3 }
        ];

        it('asks which parent the records go under, starting on one the load read records of, and posts only that lookup', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            const newPanel = openGenerate(panel, contactObject, loadedMessage({ newRecordsParents: twoParents }));
            const selectElement = panel.findAll(newPanel, 'updaterNewRecordsParentSelect')[0];

            expect(panel.isHidden(panel.findAll(newPanel, 'updaterNewRecordsParent')[0])).toBe(false);
            expect(panel.findAll(newPanel, 'updaterNewRecordsParentLabel')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_PARENT_LABEL);
            expect(selectElement.children.map((optionElement: any) => [optionElement.textContent, optionElement.attributes.value]))
                .toEqual([['Account by AccountId · 0 records loaded', 'AccountId'], ['Account by Billing_Account__c · 3 records loaded', 'Billing_Account__c']]);
            expect(selectElement.value).toBe('Billing_Account__c');
            expect(panel.findAll(newPanel, 'updaterNewRecordsHeading')[0].textContent).toBe('Add new Contact records under the 3 Account records loaded, by Billing_Account__c.');

            generateOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0].lookupFieldApiName).toBe('Billing_Account__c');

        });

        it('disables Generate records with the reason when the parent picked has no loaded records', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            const newPanel = openGenerate(panel, contactObject, loadedMessage({ newRecordsParents: twoParents }));
            const selectElement = panel.findAll(newPanel, 'updaterNewRecordsParentSelect')[0];

            selectElement.value = 'AccountId';
            selectElement.dispatch('change');

            expect([generateOf(panel, contactObject).disabled, panel.findAll(newPanel, 'updaterNewRecordsReason')[0].textContent])
                .toEqual([true, describeNoLoadedParentsReason('Account', 'Contact')]);

        });

        it('has no picker for an object with one lookup to a loaded object', () => {

            const { panel, open } = openAdapter();
            const newPanel = openGenerate(panel, open('Contact'));

            expect(panel.isHidden(panel.findAll(newPanel, 'updaterNewRecordsParent')[0])).toBe(true);

        });

    });

    it('says why Generate records cannot run once the load that opened it is gone', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        openGenerate(panel, contactObject);
        const reasonOf = () => [generateOf(panel, contactObject).disabled, panel.findAll(contactObject, 'updaterNewRecordsReason')[0].textContent];

        expect(reasonOf()).toEqual([false, '']);
        expect(panel.findAll(contactObject, 'updaterNewRecordsHeading')[0].textContent).toBe('Add new Contact records under the 3 Account records loaded, by AccountId.');
        expect(panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0].attributes['aria-label']).toBe('Contact records per loaded Account record');

        panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY });
        panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY });
        expect(reasonOf()).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON]);

    });

    it('lists the object\'s fields with a box each, a field with an expression ticked, and locks the lookup to the parent', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        const rows = panel.findAll(openGenerate(panel, contactObject), 'updaterNewRecordsField');
        const rowNamed = (fieldApiName: string) => rows.find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);

        expect(rows.length).toBeGreaterThan(1);
        expect(panel.findAll(rowNamed('LastName'), 'updaterFieldChoose')[0]).toMatchObject({ disabled: false });
        expect(panel.findAll(rowNamed('LastName'), 'updaterFieldChoose')[0].attributes['aria-checked']).toBe('true');
        expect(panel.findAll(rowNamed('AccountId'), 'updaterFieldChoose')[0].disabled).toBe(true);

    });

    it('locks and unticks a field the last load did not read, on an object it did not read too, saying why, and leaves it out of what is posted', () => {

        const { panel, open } = openAdapter();
        const otherObject = open('OtherChildObject__c');
        const unreadMessage = loadedMessage();
        (unreadMessage.objects[2] as any).unreadFieldApiNames = ['Score__c'];
        const newPanel = openGenerate(panel, otherObject, unreadMessage);
        const rowNamed = (fieldApiName: string) => panel.findAll(newPanel, 'updaterNewRecordsField').find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);
        const scoreBox = () => panel.findAll(rowNamed('Score__c'), 'updaterFieldChoose')[0];
        const ratioBox = () => panel.findAll(rowNamed('Ratio__c'), 'updaterFieldChoose')[0];

        expect([scoreBox().disabled, scoreBox().attributes['aria-checked']]).toEqual([true, 'false']);
        expect(scoreBox().attributes.title).toBe(`Cannot be chosen: ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON}`);
        // THE OBJECT ITSELF STAYS OPEN TO GENERATING: ITS OTHER FIELDS ARE TICKED
        expect([ratioBox().disabled, ratioBox().attributes['aria-checked'], generateOf(panel, otherObject).disabled]).toEqual([false, 'true', false]);
        generateOf(panel, otherObject).dispatch('click');
        expect(posted(panel, 'generateUpdaterNewRecords')[0]).toMatchObject({ objectApiName: 'OtherChildObject__c', lookupFieldApiName: 'Contact__c', fields: [{ fieldApiName: 'Ratio__c' }] });

        // A LOAD THAT READS IT AGAIN GIVES THE BOX BACK, UNTICKED: THE READER CHOOSES
        panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'generateNew' });
        panel.postToPanel(loadedMessage());
        expect([scoreBox().disabled, scoreBox().attributes['aria-checked']]).toEqual([false, 'false']);

    });

    it('says which object\'s button is generating to a panel reopened while the run is in flight', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        openGenerate(panel, contactObject);

        panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'generateNew', objectApiName: 'Contact' });

        expect([generateOf(panel, contactObject).disabled, generateOf(panel, contactObject).textContent]).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATING_LABEL]);

    });

    it('posts the object, its lookup, the count and the ticked fields, each with any value typed for it, and holds the button while the run is in flight', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        const tabPanel = openGenerate(panel, contactObject);
        const rowNamed = (fieldApiName: string) => panel.findAll(tabPanel, 'updaterNewRecordsField').find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);

        panel.findAll(rowNamed('LastName'), 'updaterFieldEdit')[0].dispatch('click');
        panel.findAll(rowNamed('LastName'), 'fieldEditorInput')[0].value = 'Okafor';
        panel.findAll(rowNamed('LastName'), 'fieldEditorSave')[0].dispatch('click');
        panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0].value = '2';
        generateOf(panel, contactObject).dispatch('click');

        const [generateMessage] = posted(panel, 'generateUpdaterNewRecords');
        expect(generateMessage).toMatchObject({ treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Contact', countPerParent: 2, lookupFieldApiName: 'AccountId' });
        expect(generateMessage.fields).toContainEqual({ fieldApiName: 'LastName', value: 'Okafor' });
        expect(generateMessage.fields.map((field: any) => field.fieldApiName)).not.toContain('AccountId');
        expect(generateOf(panel, contactObject).disabled).toBe(true);
        expect(generateOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATING_LABEL);

        // A SECOND PRESS WHILE IT RUNS POSTS NOTHING
        generateOf(panel, contactObject).dispatch('click');
        expect(posted(panel, 'generateUpdaterNewRecords')).toHaveLength(1);

        panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'generateNew' });
        expect([generateOf(panel, contactObject).disabled, generateOf(panel, contactObject).textContent]).toEqual([false, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATE_LABEL]);

    });

    it.each(['0', '2.5', 'many', ''])('posts nothing for a count of "%s", and says what a count is', (countText) => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        openGenerate(panel, contactObject);
        panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0].value = countText;
        generateOf(panel, contactObject).dispatch('click');

        expect(posted(panel, 'generateUpdaterNewRecords')).toEqual([]);
        const refusalElement = panel.findAll(contactObject, 'updaterNewRecordsRefusal')[0];
        expect([panel.isHidden(refusalElement), refusalElement.textContent, refusalElement.attributes.role]).toEqual([false, 'The count per loaded record must be a whole number of one or more.', 'alert']);

    });

    it('draws the preview as text with its counts, on a view built before or after it arrived, and only on its own model', () => {

        const { panel, open } = openAdapter();
        panel.postToPanel(loadedMessage());
        panel.postToPanel(newRecordsMessage({ renderSequence: 2 }));
        panel.postToPanel(newRecordsMessage());
        const contactObject = open('Contact');
        headerButtonOf(panel, contactObject).dispatch('click');
        const previewElement = panel.findAll(contactObject, 'updaterNewRecordsPreview')[0];

        expect(panel.isHidden(previewElement)).toBe(false);
        expect(panel.findAll(previewElement, 'updaterNewRecordsSummary')[0].textContent).toBe('6 new Contact records, 2 per Account record');
        expect(panel.findAll(previewElement, 'treeQueryRow')).toHaveLength(2);
        expect(panel.findAll(previewElement, 'b')).toEqual([]);
        expect(panel.findAll(previewElement, 'updaterRecordsPageLabel')[0].textContent).toBe('Page 1 of 1');
        expect(panel.findAll(previewElement, 'updaterNewRecordsNext')).toEqual([]);

    });

    it('asks the host for a page by the object\'s name and an index, and draws the page answered', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        openGenerate(panel, contactObject);
        panel.postToPanel(newRecordsMessage({ recordCount: 120, pageCount: 3 }));
        const previewElement = panel.findAll(contactObject, 'updaterNewRecordsPreview')[0];
        const pagerButtons = () => [panel.findAll(previewElement, 'updaterNewRecordsPrevious')[0], panel.findAll(previewElement, 'updaterNewRecordsNext')[0]];

        expect(pagerButtons().map((pagerButton: any) => [pagerButton.attributes['aria-label'], pagerButton.disabled])).toEqual([['Previous page of new Contact records', true], ['Next page of new Contact records', false]]);
        pagerButtons()[1].dispatch('click');
        expect(posted(panel, 'loadUpdaterNewRecordsPage')).toEqual([{ command: 'loadUpdaterNewRecordsPage', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Contact', pageIndex: 1 }]);
        // HELD UNTIL THE PAGE ARRIVES
        expect(pagerButtons().map((pagerButton: any) => pagerButton.disabled)).toEqual([true, true]);

        panel.postToPanel({ command: 'updaterNewRecordsPage', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', pageIndex: 1, rows: [['001B', 'Page two']] });
        expect(panel.findAll(previewElement, 'updaterRecordsPageLabel')[0].textContent).toBe('Page 2 of 3');
        expect(panel.findAll(previewElement, 'treeQueryRow')).toHaveLength(1);
        expect(pagerButtons().map((pagerButton: any) => pagerButton.disabled)).toEqual([false, false]);
        expect(panel.activeElement()).toBe(pagerButtons()[1]);

    });

    it('lets the preview go when a new load starts, since the host let its records go', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        openGenerate(panel, contactObject);
        panel.postToPanel(newRecordsMessage());
        expect(panel.isHidden(panel.findAll(contactObject, 'updaterNewRecordsPreview')[0])).toBe(false);

        panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY });

        expect(panel.isHidden(panel.findAll(contactObject, 'updaterNewRecordsPreview')[0])).toBe(true);

    });

    describe('Insert records (#725)', () => {

        it('is disabled with its reason until the object has a preview, then posts the object\'s name and nothing of the records', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            const stateOf = () => [insertOf(panel, contactObject).disabled, insertOf(panel, contactObject).attributes.title];

            openGenerate(panel, contactObject);
            expect(insertOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL);
            expect(insertOf(panel, contactObject).attributes['aria-label']).toBe('Insert records of Contact');
            expect(stateOf()).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_PREVIEW_REASON]);
            insertOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'insertUpdaterNewRecords')).toEqual([]);

            panel.postToPanel(newRecordsMessage());
            expect(stateOf()).toEqual([false, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_TITLE]);

            insertOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'insertUpdaterNewRecords')).toEqual([{ command: 'insertUpdaterNewRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Contact' }]);

        });

        it('reads Inserting… on the object clicked only, holds both buttons while it runs, and gives them back when the host says the run ended', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            const otherObject = open('OtherChildObject__c');
            openGenerate(panel, contactObject);
            headerButtonOf(panel, otherObject).dispatch('click');
            panel.postToPanel(newRecordsMessage());

            insertOf(panel, contactObject).dispatch('click');

            expect(insertOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERTING_LABEL);
            expect(insertOf(panel, otherObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL);
            expect([insertOf(panel, contactObject).disabled, generateOf(panel, contactObject).disabled]).toEqual([true, true]);
            expect(generateOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATE_LABEL);
            insertOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'insertUpdaterNewRecords')).toHaveLength(1);

            // A REOPENED PANEL IS TOLD WHICH OBJECT'S RUN IT IS
            panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'insertNew', objectApiName: 'Contact' });
            expect(insertOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERTING_LABEL);

            panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'insertNew', objectApiName: 'Contact' });
            expect([insertOf(panel, contactObject).textContent, insertOf(panel, contactObject).disabled]).toEqual([RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL, false]);

        });

        it('says how many were inserted where the preview was, and has nothing left to insert', () => {

            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            openGenerate(panel, contactObject);
            panel.postToPanel(newRecordsMessage());

            panel.postToPanel(newRecordsMessage({ recordCount: 0, pageCount: 0, columns: [], rows: [], insertedRecordCount: 6 }));

            const previewElement = panel.findAll(contactObject, 'updaterNewRecordsPreview')[0];
            expect(panel.isHidden(previewElement)).toBe(false);
            expect(panel.findAll(previewElement, 'updaterNewRecordsInserted')[0].textContent).toBe('6 new Contact records were inserted into the org. Load records again to see them.');
            expect(panel.findAll(previewElement, 'treeQueryRow')).toEqual([]);
            expect(panel.findAll(previewElement, 'updaterRecordsPageLabel')).toEqual([]);
            expect([insertOf(panel, contactObject).disabled, insertOf(panel, contactObject).attributes.title]).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NO_PREVIEW_REASON]);
            expect(generateOf(panel, contactObject).disabled).toBe(false);

        });

    });

});
