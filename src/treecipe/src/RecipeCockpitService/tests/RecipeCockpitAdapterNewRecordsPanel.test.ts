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
    RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_GENERATE_LABEL,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_INSERT_TITLE,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_COUNT_NOTE,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_NOTE,
    RECIPE_COCKPIT_UPDATER_PREREQUISITES_STALE_PREVIEW_REASON,
    NewRecordsReason
} from '../RecipeCockpitAdapterConstants';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    "Generate new records" (#722, #735), the panel half: the header button of an object below the
    chosen parent, the two views it switches between, and what the generate view posts and draws. The host half -- what a request generates and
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
            newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 3, isParentRead: true }], ...contactOverrides }
    ]
});

const newRecordsMessage = (overrides: Record<string, unknown> = {}) => ({
    command: 'updaterNewRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, objectApiName: 'Contact', parentObjectApiName: 'Account', countPerParent: 2, recordCount: 6, pageCount: 1,
    columns: ['AccountId', 'LastName'], rows: [['001A', '<b>Okafor</b>'], ['001A', 'Lindqvist']], ...overrides
});

const posted = (panel: any, command: string) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === command);
const headerButtonOf = (panel: any, objectElement: any) => panel.findAll(objectElement.children[0], 'updaterObjectNewRecords')[0];
const newPanelOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterObjectView-new')[0];
const editViewOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterObjectView-edit')[0];
// THE FIELD ROWS ON SCREEN, BY NAME: EACH FIELD SHOULD BE THERE ONCE, WHICHEVER VIEW SHOWS
const shownFieldNamesOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterFieldName')
    .filter((nameElement: any) => { for (let element = nameElement; element && element !== objectElement; element = element.parentNode) { if (panel.isHidden(element)) { return false; } } return true; })
    .map((nameElement: any) => nameElement.textContent);
const generateOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterNewRecordsGenerate')[0];
const insertOf = (panel: any, objectElement: any) => panel.findAll(objectElement, 'updaterNewRecordsInsert')[0];

describe('the Treecipe Adapter\'s Generate new records tab, in the panel (#722)', () => {

    it('puts a Generate new records button on the header of every object below the chosen parent, and none on the parent', () => {

        const { panel, objectNamed } = openAdapter();

        expect(headerButtonOf(panel, objectNamed('Account'))).toBeUndefined();
        const contactButton = headerButtonOf(panel, objectNamed('Contact'));
        expect(contactButton.textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL);
        expect(contactButton.attributes).toMatchObject({ 'aria-pressed': 'false', 'aria-label': `${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL} of Contact` });
        // THERE IS NO TAB STRIP IN THE SECTION ANY MORE
        expect(panel.findAll(objectNamed('Contact'), 'updaterRecordTab')).toEqual([]);

    });

    it('opens a closed section on the generate view, and switches between the two views with each field a row only in the generate view (#829)', () => {

        const { panel, objectNamed } = openAdapter();
        const contactObject = objectNamed('Contact');
        const contactButton = headerButtonOf(panel, contactObject);

        contactButton.dispatch('click');
        expect(panel.isHidden(newPanelOf(panel, contactObject))).toBe(false);
        expect(panel.isHidden(editViewOf(panel, contactObject))).toBe(true);
        expect(contactButton.attributes['aria-pressed']).toBe('true');
        expect(newPanelOf(panel, contactObject).attributes).toMatchObject({ role: 'region', 'aria-label': `${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_BUTTON_LABEL} of Contact` });
        const generateFieldNames = shownFieldNamesOf(panel, contactObject);
        expect(generateFieldNames).toContain('LastName');
        expect(new Set(generateFieldNames).size).toBe(generateFieldNames.length);

        contactButton.dispatch('click');
        expect(panel.isHidden(newPanelOf(panel, contactObject))).toBe(true);
        expect(panel.isHidden(editViewOf(panel, contactObject))).toBe(false);
        expect(contactButton.attributes['aria-pressed']).toBe('false');
        expect(shownFieldNamesOf(panel, contactObject)).toEqual([]);

    });

    it('draws Generate records, Insert records and their reason first in the view, held under the pinned bars, before the heading, the setup and the fields (#839)', () => {

        const { panel, objectNamed } = openAdapter();
        const contactObject = objectNamed('Contact');
        headerButtonOf(panel, contactObject).dispatch('click');
        const viewElement = newPanelOf(panel, contactObject);

        expect(viewElement.children.map((childElement: any) => childElement.className.split(' ')[0]))
            .toEqual(['updaterNewRecordsActions', 'updaterNewRecordsHeading', 'updaterNewRecordsSetup', 'updaterNewRecordsFields', 'updaterNewRecordsRun']);
        const actionsElement = viewElement.children[0];
        expect(actionsElement.children.map((childElement: any) => childElement.className.split(' ')[1] ?? childElement.className))
            .toEqual(['updaterNewRecordsRefusal', 'updaterNewRecordsAction']);
        expect([generateOf(panel, actionsElement), insertOf(panel, actionsElement)].map((buttonElement: any) => buttonElement.attributes['aria-label']))
            .toEqual(['Generate records of Contact', 'Insert records of Contact']);
        expect(panel.findAll(actionsElement, 'updaterNewRecordsReason')).toHaveLength(1);
        // THE PREVIEW STAYS AFTER THE FIELDS
        expect(panel.findAll(viewElement.children[4], 'updaterNewRecordsPreview')).toHaveLength(1);
        expect(panel.findAll(viewElement.children[4], 'updaterNewRecordsGenerate')).toEqual([]);

    });

    it('keeps the buttons first, disabled with their reason, on an object with no field ticked', () => {

        const { panel, objectNamed } = openAdapter();
        const contactObject = objectNamed('Contact');
        headerButtonOf(panel, contactObject).dispatch('click');
        // All fields, PRESSED WITH EVERY FIELD TICKED, UNTICKS THEM ALL: Fields to fill THEN SAYS NO FIELD IS CHOSEN
        panel.findAll(contactObject, 'updaterNewRecordsSelectAll')[0].dispatch('click');
        const actionsElement = newPanelOf(panel, contactObject).children[0];

        expect(panel.isHidden(panel.findAll(contactObject, 'updaterFieldsToFillNone')[0])).toBe(false);
        expect(actionsElement.className.split(' ')).toContain('updaterNewRecordsActions');
        expect([generateOf(panel, actionsElement).disabled, panel.findAll(actionsElement, 'updaterNewRecordsReason')[0].textContent]).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON]);

    });

    it('keeps the loaded table in the edit view and what was set in the generate view while switching', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        panel.postToPanel(loadedMessage());
        const contactButton = headerButtonOf(panel, contactObject);

        contactButton.dispatch('click');
        const countInput = panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0];
        countInput.value = '4';
        contactButton.dispatch('click');
        expect(panel.findAll(editViewOf(panel, contactObject), 'treeQueryRow')).toHaveLength(1);
        expect(panel.findAll(editViewOf(panel, contactObject), 'updaterRecordEditHeading')[0].textContent).toBe(RECIPE_COCKPIT_UPDATER_EDIT_HEADING);
        contactButton.dispatch('click');
        expect(countInput.value).toBe('4');

    });

    it('says why Generate records cannot run: before a load, when the parent was not read, and when no parent was loaded, naming both objects', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        const reasonOf = () => [generateOf(panel, contactObject).disabled, panel.findAll(contactObject, 'updaterNewRecordsReason')[0].textContent];

        expect(reasonOf()).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON]);

        panel.postToPanel(loadedMessage({ newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 0, isParentRead: false }] }));
        expect(reasonOf()).toEqual([true, NewRecordsReason.describeParentNotRead('Contact', 'Account')]);

        panel.postToPanel(loadedMessage({ newRecordsParents: [{ parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 0, isParentRead: true }] }));
        expect(reasonOf()).toEqual([true, NewRecordsReason.describeNoParents('Contact', 'Account')]);
        expect(NewRecordsReason.describeNoParents('Contact', 'Account')).toBe('The last load read no Account records, so there is nothing to add Contact records under.');

        panel.postToPanel(loadedMessage());
        expect(reasonOf()).toEqual([false, '']);
        expect(panel.findAll(contactObject, 'updaterNewRecordsHeading')[0].textContent).toBe('Add new Contact records under the 3 Account records loaded.');
        expect(panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0].attributes['aria-label']).toBe('Contact records per loaded Account record');

    });

    describe('the parents its records need first (#751)', () => {

        const graphObjects = (campaignOverrides: Record<string, unknown> = {}, isCampaignRequired = true) => [
            { objectApiName: 'Account', loadState: 'read', loadedRecordCount: 3, isExcluded: false, lookups: [] },
            { objectApiName: 'Campaign', loadState: 'notInLoad', loadedRecordCount: 0, isExcluded: false, lookups: [], ...campaignOverrides },
            { objectApiName: 'Contact', loadState: 'read', loadedRecordCount: 1, narrowingLookupFieldApiName: 'AccountId', isExcluded: false,
                lookups: [{ fieldApiName: 'AccountId', parentObjectApiName: 'Account', isRequired: false }, { fieldApiName: 'Campaign__c', parentObjectApiName: 'Campaign', isRequired: isCampaignRequired }] }
        ];
        const loadedWithGraph = (objects: unknown) => ({ ...loadedMessage(), prerequisiteGraph: { loadParentObjectApiName: 'Account', objects: objects } });
        const openContact = () => {
            const { panel, open } = openAdapter();
            const contactObject = open('Contact');
            const reasonOf = () => [generateOf(panel, contactObject).disabled, panel.findAll(contactObject, 'updaterNewRecordsReason')[0].textContent];
            const blockOf = () => panel.findAll(contactObject, 'updaterPrerequisites')[0];
            // EACH STEP'S FIRST LINE (#838): ITS NAME, LOAD STATE, COUNT AND THE RECORDS THAT COUNT MAKES
            const rowsOf = () => panel.findAll(contactObject, 'updaterPrerequisite').map((rowElement: any) => panel.findAll(rowElement, 'updaterPrerequisiteLine')[0].children
                .map((childElement: any) => String(childElement.className).includes('updaterPrerequisiteCountInput') ? '[' + childElement.value + ']' : childElement.textContent));
            return { panel, contactObject, reasonOf, blockOf, rowsOf };
        };

        it('lists each object to create first in a bordered box with a count, and Generate records makes them too', () => {

            const { panel, contactObject, reasonOf, blockOf, rowsOf } = openContact();
            expect(panel.isHidden(blockOf())).toBe(true);

            // THE PARENT CHOSEN IN Under HAS RECORDS, AND A SECOND LOOKUP THE METADATA REQUIRES HAS NONE TO POINT AT
            panel.postToPanel(loadedWithGraph(graphObjects()));
            expect(reasonOf()).toEqual([false, '']);
            expect(panel.isHidden(blockOf())).toBe(false);
            expect(blockOf().attributes.role).toBe('group');
            expect(panel.findAll(contactObject, 'updaterPrerequisitesNote')[0].textContent)
                .toBe('Contact needs records the last load does not have. Create them first, in this order: Campaign · not in this load. ' + RECIPE_COCKPIT_UPDATER_PREREQUISITES_NOTE);
            // THE ROW PRESENTATION STANDARD'S BORDERED ROW BOX (#558): ONE treeField PER OBJECT TO CREATE FIRST
            expect(panel.findAll(contactObject, 'updaterPrerequisitesBox')[0].className.split(' ')).toContain('treeFieldsBox');
            panel.findAll(contactObject, 'updaterPrerequisitesBox')[0].children.forEach((rowElement: any) => expect(rowElement.className.split(' ')).toContain('treeField'));
            expect(rowsOf()).toEqual([['Campaign', 'not in this load', 'Create', '[1]', 'Campaign records', '= 1 record']]);
            expect(generateOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_PREREQUISITES_GENERATE_LABEL);

            const countInput = panel.findAll(contactObject, 'updaterPrerequisiteCountInput')[0];
            countInput.value = '4';
            countInput.dispatch('input');
            generateOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0]).toMatchObject({ objectApiName: 'Contact', lookupFieldApiName: 'AccountId', countPerParent: 1, prerequisites: [{ objectApiName: 'Campaign', countPerParent: 4 }], optionalLookupKeys: [] });

        });

        it('refuses a prerequisite count that is no whole number before posting, and posts none for an object that needs no parent created', () => {

            const { panel, contactObject } = openContact();
            panel.postToPanel(loadedWithGraph(graphObjects()));
            const countInput = panel.findAll(contactObject, 'updaterPrerequisiteCountInput')[0];
            countInput.value = '0';
            countInput.dispatch('input');
            generateOf(panel, contactObject).dispatch('click');

            expect(posted(panel, 'generateUpdaterNewRecords')).toEqual([]);
            expect(panel.findAll(contactObject, 'updaterNewRecordsRefusal')[0].textContent).toBe('The count of Campaign records to create first must be a whole number of one or more.');

            panel.postToPanel(loadedWithGraph(graphObjects({ loadState: 'read', loadedRecordCount: 2 })));
            expect(generateOf(panel, contactObject).textContent).toBe('Generate records');
            generateOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0].prerequisites).toBeUndefined();

        });

        // Parents (#822): EVERY LOOKUP OF THE OBJECT WITH A SELECT OF ITS SOURCES, AS THE RULE OFFERS THEM
        const sourceRowsOf = (panel: any, contactObject: any) => panel.findAll(contactObject, 'updaterLookupSource').map((rowElement: any) => {
            const selectElement = panel.findAll(rowElement, 'updaterLookupSourceSelect')[0];
            return [panel.findAll(rowElement, 'updaterLookupSourceName')[0].textContent,
                selectElement.children.map((optionElement: any) => (optionElement.selected ? '*' : '') + optionElement.textContent).join(' | ')];
        });
        const pickSource = (panel: any, contactObject: any, fieldApiName: string, source: string) => {
            const selectElement = panel.findAll(contactObject, 'updaterLookupSourceSelect').find((candidate: any) => candidate.attributes['aria-label'] === 'Parents of Contact.' + fieldApiName);
            selectElement.value = source;
            selectElement.dispatch('change');
        };

        it('lists every lookup under Parents in a bordered box, an optional one left empty, and adds its object to the list once set to Create new (#822)', () => {

            const { panel, contactObject, rowsOf, blockOf } = openContact();
            panel.postToPanel(loadedWithGraph(graphObjects({}, false)));

            expect(rowsOf()).toEqual([]);
            expect(panel.isHidden(blockOf())).toBe(true);
            expect(panel.findAll(contactObject, 'updaterLookupSourcesBox')[0].className.split(' ')).toContain('treeFieldsBox');
            // THE ROW PRESENTATION STANDARD'S BORDERED ROW BOX (#558): ONE treeField PER LOOKUP, ITS NAME AND SOURCE ON THE FIRST LINE
            panel.findAll(contactObject, 'updaterLookupSourcesBox')[0].children.forEach((rowElement: any) => {
                expect(rowElement.className.split(' ')).toContain('treeField');
                expect(rowElement.children[0].className).toBe('updaterLookupSourceLine');
            });
            // Account IS THE OBJECT STEP 1 LOADS, SO NO NEW ONE IS OFFERED; Campaign HAS NONE LOADED, SO NONE IS
            expect(sourceRowsOf(panel, contactObject)).toEqual([
                ['AccountId → Account', '*Loaded records | Choose existing records'],
                ['Campaign__c → Campaign', 'Create new | Choose existing records | *Leave empty']
            ]);

            pickSource(panel, contactObject, 'Campaign__c', 'createNew');
            expect(rowsOf()).toEqual([['Campaign', 'not in this load', 'Create', '[1]', 'Campaign records', '= 1 record']]);
            expect(sourceRowsOf(panel, contactObject)[1]).toEqual(['Campaign__c → Campaign', '*Create new | Choose existing records | Leave empty']);

            generateOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')[0]).toMatchObject({ prerequisites: [{ objectApiName: 'Campaign', countPerParent: 1 }], optionalLookupKeys: [], lookupSources: { Campaign__c: 'createNew' } });

            // THE RUN POSTED HOLDS EVERY CONTROL UNTIL THE HOST SAYS IT ENDED
            expect(panel.findAll(contactObject, 'updaterLookupSourceSelect').every((selectElement: any) => selectElement.disabled)).toBe(true);
            panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: 'Account-thru-OtherChildObject__c', runKind: 'generateNew' });
            pickSource(panel, contactObject, 'Campaign__c', '');
            expect(rowsOf()).toEqual([]);

        });

        it('gives the reason when what Create new adds cannot be created, and takes it away when the lookup is left empty again (#822)', () => {

            const { panel, contactObject, reasonOf, rowsOf } = openContact();
            // Campaign ITSELF REQUIRES A LOOKUP TO AN OBJECT THE TREECIPE DOES NOT HOLD
            panel.postToPanel(loadedWithGraph(graphObjects({ lookups: [{ fieldApiName: 'Region__c', isRequired: true }] }, false)));
            expect(reasonOf()).toEqual([false, '']);

            pickSource(panel, contactObject, 'Campaign__c', 'createNew');
            expect(reasonOf()).toEqual([true, 'Campaign.Region__c is a required lookup to an object that is not in this treecipe, so the Treecipe Adapter cannot create a record for it. Retrieve that object\'s metadata and generate the Treecipe again.']);
            // THE STEP STAYS, ITS REASON ON IT (#838), SO THE READER SEES WHICH OBJECT CANNOT BE CREATED
            expect(rowsOf()).toEqual([['Campaign', 'not in this load', 'Create', '[1]', 'Campaign records', '']]);
            expect(panel.findAll(contactObject, 'updaterPrerequisiteReason')[0].textContent).toBe(reasonOf()[1]);
            generateOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'generateUpdaterNewRecords')).toEqual([]);

            pickSource(panel, contactObject, 'Campaign__c', '');
            expect(reasonOf()).toEqual([false, '']);

        });

        describe('each object created first gets its own Under, Parents and count (#838)', () => {

            // Contact NEEDS A NEW Campaign; Campaign GOES UNDER A LOADED Account (3) BY ITS FIRST LOOKUP, OR A LOADED Region (1)
            const stepObjects = () => [
                ...graphObjects({ lookups: [{ fieldApiName: 'OwnerAccount__c', parentObjectApiName: 'Account', isRequired: true }, { fieldApiName: 'Region__c', parentObjectApiName: 'Region', isRequired: false }] }),
                { objectApiName: 'Region', loadState: 'read', loadedRecordCount: 1, isExcluded: false, lookups: [] }
            ];
            const openSteps = () => {
                const opened = openContact();
                opened.panel.postToPanel(loadedWithGraph(stepObjects()));
                const stepOf = () => opened.panel.findAll(opened.contactObject, 'updaterPrerequisite')[0];
                const underOf = () => opened.panel.findAll(stepOf(), 'updaterPrerequisiteUnderSelect')[0];
                const totalOf = () => opened.panel.findAll(opened.contactObject, 'updaterPrerequisitesTotal')[0];
                const stepSourceRowsOf = () => sourceRowsOf(opened.panel, stepOf());
                return { ...opened, stepOf, underOf, totalOf, stepSourceRowsOf };
            };
            const pickStepSource = (panel: any, stepElement: any, fieldApiName: string, source: string) => {
                const selectElement = panel.findAll(stepElement, 'updaterLookupSourceSelect').find((candidate: any) => candidate.attributes['aria-label'] === 'Parents of Campaign.' + fieldApiName);
                selectElement.value = source;
                selectElement.dispatch('change');
            };

            it('shows the step\'s Under and its Parents, each lookup with the sources the rule offers, in a bordered box inside the step\'s row', () => {

                const { panel, stepOf, underOf, rowsOf, totalOf, stepSourceRowsOf } = openSteps();

                expect(underOf().children.map((optionElement: any) => (optionElement.selected ? '*' : '') + optionElement.textContent)).toEqual(['*OwnerAccount__c → Account', 'Region__c → Region']);
                // THE ROW STANDARD'S BORDERED ROW BOX (#558): EACH STEP A treeField IN THE STEPS' treeFieldsBox, ITS FIRST LINE FIRST
                expect(stepOf().className.split(' ')).toContain('treeField');
                expect(stepOf().parentNode.className.split(' ')).toEqual(expect.arrayContaining(['treeFieldsBox', 'updaterPrerequisitesBox']));
                expect(stepOf().children.map((lineElement: any) => lineElement.className.split(' ')[0])).toEqual(['updaterPrerequisiteLine', 'updaterPrerequisiteUnder', 'treeFieldsBox']);
                expect(panel.findAll(stepOf(), 'updaterPrerequisiteParents')[0].className.split(' ')).toContain('treeFieldsBox');
                expect(stepSourceRowsOf()).toEqual([
                    ['OwnerAccount__c → Account', '*Loaded records | Choose existing records'],
                    ['Region__c → Region', 'Loaded records | Create new | Choose existing records | *Leave empty']
                ]);
                expect(rowsOf()).toEqual([['Campaign', 'not in this load', 'Create', '[1]', 'Campaign records per Account record', '= 3 records']]);
                expect(totalOf().textContent).toBe('Generate records makes 6 records in all: 3 Campaign, 3 Contact.');

            });

            it('counts the step per record of the lookup chosen in its Under, and the totals follow every count typed', () => {

                const { panel, contactObject, underOf, rowsOf, totalOf } = openSteps();

                underOf().value = 'Region__c';
                underOf().dispatch('change');
                expect(rowsOf()).toEqual([['Campaign', 'not in this load', 'Create', '[1]', 'Campaign records per Region record', '= 1 record']]);
                expect(totalOf().textContent).toBe('Generate records makes 4 records in all: 1 Campaign, 3 Contact.');

                const stepCountInput = panel.findAll(contactObject, 'updaterPrerequisiteCountInput')[0];
                stepCountInput.value = '5';
                stepCountInput.dispatch('input');
                expect(rowsOf()[0][5]).toBe('= 5 records');
                const objectCountInput = panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0];
                objectCountInput.value = '2';
                objectCountInput.dispatch('input');
                expect(totalOf().textContent).toBe('Generate records makes 11 records in all: 5 Campaign, 6 Contact.');
                stepCountInput.value = 'x';
                stepCountInput.dispatch('input');
                expect(rowsOf()[0][5]).toBe('');
                expect(totalOf().textContent).toBe(RECIPE_COCKPIT_UPDATER_PREREQUISITES_COUNT_NOTE);

            });

            it('posts each step\'s Under and sources with Generate records, as the host checks them again', () => {

                const { panel, contactObject, stepOf, underOf } = openSteps();

                underOf().value = 'Region__c';
                underOf().dispatch('change');
                pickStepSource(panel, stepOf(), 'OwnerAccount__c', 'chosen');
                pickStepSource(panel, stepOf(), 'OwnerAccount__c', 'loaded');
                generateOf(panel, contactObject).dispatch('click');

                expect(posted(panel, 'generateUpdaterNewRecords')[0]).toMatchObject({
                    prerequisites: [{ objectApiName: 'Campaign', countPerParent: 1 }],
                    stepChoices: { Campaign: { underLookupFieldApiName: 'Region__c', lookupSources: { OwnerAccount__c: 'loaded' } } }
                });

            });

            it('disables Generate records with the reason on the row whose choice broke a rule, and keeps the step so it can be changed back', () => {

                const { panel, contactObject, stepOf, reasonOf, rowsOf } = openSteps();

                pickStepSource(panel, stepOf(), 'OwnerAccount__c', 'chosen');
                const reason = 'Campaign.OwnerAccount__c is set to Choose existing records, and no Account record is chosen. Search for one and tick it, or pick another source.';
                expect(reasonOf()).toEqual([true, reason]);
                expect(rowsOf()).toHaveLength(1);
                const blockedRow = panel.findAll(stepOf(), 'updaterLookupSource')[0];
                expect(panel.findAll(blockedRow, 'updaterLookupSourceReason')[0].textContent).toBe(reason);
                // ITS SEARCH IS THE STEP'S OWN LOOKUP'S
                const searchInput = panel.findAll(blockedRow, 'updaterRecordSearchInput')[0];
                searchInput.value = 'Acme';
                searchInput.dispatch('input');
                panel.findAll(blockedRow, 'updaterRecordSearchButton')[0].dispatch('click');
                expect(posted(panel, 'searchAdapterLookupRecords')[0]).toMatchObject({ objectApiName: 'Campaign', fieldApiName: 'OwnerAccount__c', searchText: 'Acme' });

                // ONE RECORD CHOSEN: THE CHAIN STOPS AT IT, AND THE COUNT IS PER CHOSEN RECORD
                panel.postToPanel({ command: 'adapterLookupChoices', renderSequence: 1, treeKey: 'Account-thru-OtherChildObject__c',
                    choices: [{ objectApiName: 'Campaign', fieldApiName: 'OwnerAccount__c', parentObjectApiName: 'Account', records: [{ recordId: '001000000000001AAA', name: 'Acme' }] }] });
                expect(reasonOf()).toEqual([false, '']);
                expect(rowsOf()[0][5]).toBe('= 1 record');
                expect(panel.findAll(contactObject, 'updaterLookupSourceReason')).toEqual([]);

            });

        });

        describe('Choose existing records (#822)', () => {

            const foundContactParents = [{ recordId: '701000000000001AAA', name: 'Spring Launch' }, { recordId: '701000000000002AAA', name: 'Autumn Fair' }];
            const searchAnswer = (overrides: Record<string, unknown> = {}) => ({ command: 'adapterLookupSearch', renderSequence: 1, treeKey: 'Account-thru-OtherChildObject__c', objectApiName: 'Contact', fieldApiName: 'Campaign__c', parentObjectApiName: 'Campaign', records: foundContactParents, ...overrides });
            const choicesAnswer = (records: unknown[]) => ({ command: 'adapterLookupChoices', renderSequence: 1, treeKey: 'Account-thru-OtherChildObject__c', choices: [{ objectApiName: 'Contact', fieldApiName: 'Campaign__c', parentObjectApiName: 'Campaign', records: records }] });

            const openChosen = () => {
                const opened = openContact();
                opened.panel.postToPanel(loadedWithGraph(graphObjects({}, false)));
                pickSource(opened.panel, opened.contactObject, 'Campaign__c', 'chosen');
                return opened;
            };

            it('searches by the text typed, names nothing but the lookup, and says why Generate waits until a record is chosen', () => {

                const { panel, contactObject, reasonOf } = openChosen();
                expect(reasonOf()).toEqual([true, 'Contact.Campaign__c is set to Choose existing records, and no Campaign record is chosen. Search for one and tick it, or pick another source.']);
                expect(panel.findAll(contactObject, 'updaterLookupSourceChosen')[0].textContent).toBe('No Campaign record chosen yet.');

                const searchInput = panel.findAll(contactObject, 'updaterRecordSearchInput')[0];
                expect(searchInput.attributes['aria-label']).toBe('Search Campaign records for Contact.Campaign__c');
                searchInput.value = 'Spring';
                searchInput.dispatch('input');
                panel.findAll(contactObject, 'updaterRecordSearchButton')[0].dispatch('click');

                expect(posted(panel, 'searchAdapterLookupRecords')).toEqual([{ command: 'searchAdapterLookupRecords', treeKey: 'Account-thru-OtherChildObject__c', renderSequence: 1, objectApiName: 'Contact', fieldApiName: 'Campaign__c', searchText: 'Spring' }]);
                expect(panel.findAll(contactObject, 'updaterRecordSearchButton')[0].textContent).toBe('Searching…');
                // A SECOND PRESS WHILE THE FIRST IS OUT ASKS NOTHING MORE
                panel.findAll(contactObject, 'updaterRecordSearchButton')[0].dispatch('click');
                expect(posted(panel, 'searchAdapterLookupRecords')).toHaveLength(1);

            });

            it('lists what the search found with a tick each in a bordered box, and posts the ticks as indexes, never an Id', () => {

                const { panel, contactObject } = openChosen();
                panel.postToPanel(searchAnswer({ records: [...foundContactParents, { recordId: 42, name: 'dropped' }, 'dropped'] }));

                const results = panel.findAll(contactObject, 'updaterRecordSearchResults')[0];
                expect(results.className.split(' ')).toContain('treeFieldsBox');
                expect(results.attributes['aria-label']).toBe('Campaign records found');
                expect(panel.findAll(contactObject, 'updaterRecordSearchResult').map((rowElement: any) => rowElement.className.split(' ').includes('treeField'))).toEqual([true, true]);
                // EACH ROW: ITS TICK FIRST, THEN THE NAME AND THE Id
                expect(panel.findAll(contactObject, 'updaterRecordSearchResult')[0].children.map((childElement: any) => childElement.className.split(' ')[0])).toEqual(['updaterRecordSearchBox', 'updaterRecordSearchName', 'updaterRecordSearchId']);
                expect(panel.findAll(contactObject, 'updaterRecordSearchName').map((nameElement: any) => nameElement.textContent)).toEqual(['Spring Launch', 'Autumn Fair']);

                const secondBox = panel.findAll(contactObject, 'updaterRecordSearchBox')[1];
                secondBox.dispatch('click');
                expect(secondBox.checked).toBe(true);
                panel.findAll(contactObject, 'updaterRecordChoose')[0].dispatch('click');
                expect(posted(panel, 'chooseAdapterLookupRecords')).toEqual([{ command: 'chooseAdapterLookupRecords', treeKey: 'Account-thru-OtherChildObject__c', renderSequence: 1, objectApiName: 'Contact', fieldApiName: 'Campaign__c', recordIndexes: [1] }]);

            });

            it('shows why a search found nothing, as the host says it', () => {

                const { panel, contactObject } = openChosen();
                panel.postToPanel(searchAnswer({ records: [], failureText: 'Campaign has no name field to search, so type a record Id.' }));
                expect(panel.findAll(contactObject, 'updaterRecordSearchFailure')[0].textContent).toBe('Campaign has no name field to search, so type a record Id.');
                expect(panel.findAll(contactObject, 'updaterRecordSearchResults')).toEqual([]);

                panel.postToPanel(searchAnswer({ records: [] }));
                expect(panel.findAll(contactObject, 'updaterRecordSearchEmpty')[0].textContent).toBe('No Campaign record matches.');

            });

            it('names the records the host holds as chosen, lets Generate run, posts the source, and Clear asks the host to let them go', () => {

                const { panel, contactObject, reasonOf } = openChosen();
                panel.postToPanel(choicesAnswer(foundContactParents));

                expect(panel.findAll(contactObject, 'updaterLookupSourceChosen')[0].textContent).toBe('Chosen: Spring Launch, Autumn Fair');
                expect(reasonOf()).toEqual([false, '']);
                generateOf(panel, contactObject).dispatch('click');
                expect(posted(panel, 'generateUpdaterNewRecords')[0]).toMatchObject({ lookupSources: { Campaign__c: 'chosen' }, prerequisites: [] });

                panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: 'Account-thru-OtherChildObject__c', runKind: 'generateNew' });
                panel.findAll(contactObject, 'updaterRecordClear')[0].dispatch('click');
                expect(posted(panel, 'chooseAdapterLookupRecords').at(-1)).toMatchObject({ fieldApiName: 'Campaign__c', recordIndexes: [] });

            });

            it('lets the chosen records go with a new load, as the host does', () => {

                const { panel, contactObject } = openChosen();
                panel.postToPanel(choicesAnswer(foundContactParents));
                panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: 'Account-thru-OtherChildObject__c', runKind: 'load' });
                panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: 'Account-thru-OtherChildObject__c', runKind: 'load' });
                panel.postToPanel(loadedWithGraph(graphObjects({}, false)));
                pickSource(panel, contactObject, 'Campaign__c', 'chosen');

                expect(panel.findAll(contactObject, 'updaterLookupSourceChosen')[0].textContent).toBe('No Campaign record chosen yet.');

            });

        });

        it('gives the rule that stops a chain as the reason, and ignores a graph of another shape', () => {

            const { panel, reasonOf, blockOf } = openContact();

            panel.postToPanel(loadedWithGraph(graphObjects({ isExcluded: true })));
            expect(reasonOf()).toEqual([true, 'Contact needs Campaign records, and Campaign is excluded on the Treecipe tab. Include it there, then load again.']);
            expect(panel.isHidden(blockOf())).toBe(true);

            panel.postToPanel({ ...loadedMessage(), prerequisiteGraph: { objects: 'Campaign' } });
            expect(reasonOf()).toEqual([false, '']);

        });

        it('draws each prerequisite\'s new records above the object\'s own, and inserts the preview only while it lists the same objects', () => {

            const { panel, contactObject } = openContact();
            panel.postToPanel(loadedWithGraph(graphObjects()));
            panel.postToPanel(newRecordsMessage({ prerequisites: [{ objectApiName: 'Campaign', recordCount: 80, countText: '80 in all', columns: ['Name'], rows: [['Spring'], ['Summer']] }, { recordCount: 3 }] }));

            expect(panel.findAll(contactObject, 'updaterNewRecordsSummary').map((summaryElement: any) => summaryElement.textContent))
                .toEqual(['80 new Campaign records, 80 in all, the first 2 shown', '6 new Contact records, 2 per Account record']);
            expect(insertOf(panel, contactObject).disabled).toBe(false);
            expect(insertOf(panel, contactObject).attributes.title).toBe(RECIPE_COCKPIT_UPDATER_PREREQUISITES_INSERT_TITLE);
            insertOf(panel, contactObject).dispatch('click');
            expect(posted(panel, 'insertUpdaterNewRecords')).toEqual([{ command: 'insertUpdaterNewRecords', treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Contact' }]);
            panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'insertNew', objectApiName: 'Contact' });

            // THE LIST CHANGED UNDER THE PREVIEW: WHAT IT SHOWS IS NO LONGER WHAT WOULD BE CREATED
            panel.postToPanel(loadedWithGraph(graphObjects({ loadState: 'read', loadedRecordCount: 2 })));
            panel.postToPanel(newRecordsMessage({ prerequisites: [{ objectApiName: 'Campaign', recordCount: 1, countText: '1 in all', columns: [], rows: [] }] }));
            expect(insertOf(panel, contactObject).disabled).toBe(true);
            expect(insertOf(panel, contactObject).attributes.title).toBe(RECIPE_COCKPIT_UPDATER_PREREQUISITES_STALE_PREVIEW_REASON);

        });

    });

    it('lets an object the load could not read generate under its loaded parent', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        panel.postToPanel(loadedMessage({ recordCount: 0, totalSize: 0, rows: [], columns: [], failureMessage: 'No such column \'Foo__c\' on entity \'Contact\'.' }));

        expect(generateOf(panel, contactObject).disabled).toBe(false);
        generateOf(panel, contactObject).dispatch('click');
        expect(posted(panel, 'generateUpdaterNewRecords')[0]).toMatchObject({ objectApiName: 'Contact', lookupFieldApiName: 'AccountId' });

    });

    it('offers Under only for two or more parents, and posts the lookup chosen', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        const underRow = () => panel.findAll(contactObject, 'updaterNewRecordsUnder')[0];
        const underSelect = () => panel.findAll(contactObject, 'updaterNewRecordsUnderSelect')[0];

        panel.postToPanel(loadedMessage());
        expect(panel.isHidden(underRow())).toBe(true);

        panel.postToPanel(loadedMessage({ newRecordsParents: [
            { parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 3, isParentRead: true },
            { parentObjectApiName: 'Account', lookupFieldApiName: 'Billing_Account__c', parentRecordCount: 0, isParentRead: true }
        ] }));
        expect(panel.isHidden(underRow())).toBe(false);
        expect(underSelect().children.map((optionElement: any) => [optionElement.value, optionElement.textContent]))
            .toEqual([['AccountId', 'AccountId → Account (3)'], ['Billing_Account__c', 'Billing_Account__c → Account (0)']]);

        underSelect().value = 'Billing_Account__c';
        underSelect().dispatch('change');
        expect(generateOf(panel, contactObject).disabled).toBe(true);

        underSelect().value = 'AccountId';
        underSelect().dispatch('change');
        generateOf(panel, contactObject).dispatch('click');
        expect(posted(panel, 'generateUpdaterNewRecords')[0].lookupFieldApiName).toBe('AccountId');

    });

    it('refuses to insert a preview while Under names another lookup than the one it was generated under, and redraws a parent that is read again', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        const underSelect = () => panel.findAll(contactObject, 'updaterNewRecordsUnderSelect')[0];
        const twoParents = (isBillingRead: boolean, billingCount: number) => loadedMessage({ newRecordsParents: [
            { parentObjectApiName: 'Account', lookupFieldApiName: 'AccountId', parentRecordCount: 3, isParentRead: true },
            { parentObjectApiName: 'Account', lookupFieldApiName: 'Billing_Account__c', parentRecordCount: billingCount, isParentRead: isBillingRead }
        ] });

        panel.postToPanel(twoParents(false, 0));
        expect(underSelect().children[1].textContent).toBe('Billing_Account__c → Account (not read)');
        panel.postToPanel(twoParents(true, 0));
        expect(underSelect().children[1].textContent).toBe('Billing_Account__c → Account (0)');
        panel.postToPanel(twoParents(true, 2));

        panel.postToPanel(newRecordsMessage({ lookupFieldApiName: 'AccountId' }));
        expect(insertOf(panel, contactObject).disabled).toBe(false);

        underSelect().value = 'Billing_Account__c';
        underSelect().dispatch('change');
        expect(insertOf(panel, contactObject).disabled).toBe(true);
        expect(insertOf(panel, contactObject).attributes.title).toBe(NewRecordsReason.describePreviewUnderOtherLookup('AccountId', 'Billing_Account__c'));

        underSelect().value = 'AccountId';
        underSelect().dispatch('change');
        expect(insertOf(panel, contactObject).disabled).toBe(false);

    });

    it('lists the object\'s fields with a box each, a field with an expression ticked, and locks the lookup to the parent', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        const rows = panel.findAll(newPanelOf(panel, contactObject), 'updaterNewRecordsField');
        const rowNamed = (fieldApiName: string) => rows.find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);

        expect(rows.length).toBeGreaterThan(1);
        expect(panel.findAll(rowNamed('LastName'), 'updaterFieldChoose')[0]).toMatchObject({ disabled: false });
        expect(panel.findAll(rowNamed('LastName'), 'updaterFieldChoose')[0].attributes['aria-checked']).toBe('true');
        expect(panel.findAll(rowNamed('AccountId'), 'updaterFieldChoose')[0].disabled).toBe(true);
        // THE SECTION'S OWN ROWS, WHICH DESCRIBE THE FIELDS, ARE NOT THESE: THE FILTER AND ITS COUNTS READ THOSE ONCE
        expect(panel.findAll(newPanelOf(panel, contactObject), 'updaterField')).toEqual([]);

    });

    it('locks and unticks a field the last load did not read, saying why, and leaves it out of what is posted', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        const rowNamed = (fieldApiName: string) => panel.findAll(newPanelOf(panel, contactObject), 'updaterNewRecordsField').find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);
        const lastNameBox = () => panel.findAll(rowNamed('LastName'), 'updaterFieldChoose')[0];
        expect([lastNameBox().disabled, lastNameBox().attributes['aria-checked']]).toEqual([false, 'true']);

        panel.postToPanel(loadedMessage({ unreadFieldApiNames: ['LastName'] }));

        expect([lastNameBox().disabled, lastNameBox().attributes['aria-checked']]).toEqual([true, 'false']);
        expect(lastNameBox().attributes.title).toBe(`Cannot be chosen: ${RECIPE_COCKPIT_UPDATER_NEW_RECORDS_UNREAD_FIELD_REASON}`);
        generateOf(panel, contactObject).dispatch('click');
        expect(posted(panel, 'generateUpdaterNewRecords')[0].fields.map((field: any) => field.fieldApiName)).not.toContain('LastName');

        // A LOAD THAT READS IT AGAIN GIVES THE BOX BACK, UNTICKED: THE READER CHOOSES
        panel.postToPanel({ command: 'updaterLoadState', isRunning: false, treeKey: ACCOUNT_TREE_KEY, runKind: 'generateNew' });
        panel.postToPanel(loadedMessage());
        expect([lastNameBox().disabled, lastNameBox().attributes['aria-checked']]).toEqual([false, 'false']);

    });

    it('says which object\'s button is generating to a panel reopened while the run is in flight', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        panel.postToPanel(loadedMessage());

        panel.postToPanel({ command: 'updaterLoadState', isRunning: true, treeKey: ACCOUNT_TREE_KEY, runKind: 'generateNew', objectApiName: 'Contact' });

        expect([generateOf(panel, contactObject).disabled, generateOf(panel, contactObject).textContent]).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_GENERATING_LABEL]);

    });

    it('posts the object, the count and the ticked fields, each with any value typed for it, and holds the button while the run is in flight', () => {

        const { panel, open } = openAdapter();
        const contactObject = open('Contact');
        panel.postToPanel(loadedMessage());
        const tabPanel = newPanelOf(panel, contactObject);
        const rowNamed = (fieldApiName: string) => panel.findAll(tabPanel, 'updaterNewRecordsField').find((rowElement: any) => panel.findAll(rowElement, 'updaterFieldName')[0].textContent === fieldApiName);

        panel.findAll(rowNamed('LastName'), 'updaterFieldEdit')[0].dispatch('click');
        panel.findAll(rowNamed('LastName'), 'fieldEditorInput')[0].value = 'Okafor';
        panel.findAll(rowNamed('LastName'), 'fieldEditorSave')[0].dispatch('click');
        panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0].value = '2';
        generateOf(panel, contactObject).dispatch('click');

        const [generateMessage] = posted(panel, 'generateUpdaterNewRecords');
        expect(generateMessage).toMatchObject({ treeKey: ACCOUNT_TREE_KEY, renderSequence: 1, objectApiName: 'Contact', countPerParent: 2 });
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
        panel.postToPanel(loadedMessage());
        panel.findAll(contactObject, 'updaterNewRecordsCountInput')[0].value = countText;
        generateOf(panel, contactObject).dispatch('click');

        expect(posted(panel, 'generateUpdaterNewRecords')).toEqual([]);
        const refusalElement = panel.findAll(contactObject, 'updaterNewRecordsRefusal')[0];
        expect([panel.isHidden(refusalElement), refusalElement.textContent, refusalElement.attributes.role]).toEqual([false, 'The count per loaded record must be a whole number of one or more.', 'alert']);

    });

    it('draws the preview as text with its counts, on a tab built before or after it arrived, and only on its own model', () => {

        const { panel, open } = openAdapter();
        panel.postToPanel(loadedMessage());
        panel.postToPanel(newRecordsMessage({ renderSequence: 2 }));
        panel.postToPanel(newRecordsMessage());
        const contactObject = open('Contact');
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
        panel.postToPanel(loadedMessage());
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
        panel.postToPanel(loadedMessage());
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

            expect(insertOf(panel, contactObject).textContent).toBe(RECIPE_COCKPIT_UPDATER_NEW_RECORDS_INSERT_LABEL);
            expect(insertOf(panel, contactObject).attributes['aria-label']).toBe('Insert records of Contact');
            expect(stateOf()).toEqual([true, RECIPE_COCKPIT_UPDATER_NEW_RECORDS_NOT_LOADED_REASON]);

            panel.postToPanel(loadedMessage());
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
            panel.postToPanel(loadedMessage());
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
            panel.postToPanel(loadedMessage());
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

describe('the Treecipe Adapter\'s filter narrows a matching object to what matches (#830)', () => {

    const isOnScreen = (panel: any, element: any, rootElement: any) => {
        for (let ancestor = element; ancestor && ancestor !== rootElement; ancestor = ancestor.parentNode) { if (panel.isHidden(ancestor)) { return false; } }
        return true;
    };
    const filterBy = (panel: any, updaterPanel: any, searchText: string) => panel.typeIntoTabSearch(updaterPanel.parentNode, 'treeUpdater', searchText);
    const headerTextsOnScreen = (panel: any, objectElement: any) => panel.findAll(editViewOf(panel, objectElement), 'treeQueryTable')[0].children[0].children[0].children
        .filter((headerElement: any) => !panel.isHidden(headerElement)).map((headerElement: any) => headerElement.textContent);
    const CONTACT_COLUMNS = { columns: ['Id', 'AccountId', 'LastName', 'Email'], rows: [['003A', '001A', 'Okafor', 'o@example.com']] };

    it('shows only the matching columns of a loaded table, with Id, and every column again for the object\'s own name or a cleared filter', () => {

        const { panel, updaterPanel, open } = openAdapter();
        const contactObject = open('Contact');
        panel.postToPanel(loadedMessage(CONTACT_COLUMNS));
        const everyHeader = headerTextsOnScreen(panel, contactObject);
        expect(everyHeader).toHaveLength(5);

        filterBy(panel, updaterPanel, 'lastname');
        const narrowedHeaders = headerTextsOnScreen(panel, contactObject);
        expect(narrowedHeaders).toHaveLength(3);
        expect(narrowedHeaders[1]).toContain('Id');
        expect(narrowedHeaders[2]).toContain('LastName');
        // EVERY CELL OF A HIDDEN COLUMN GOES WITH ITS HEADER
        const bodyRow = panel.findAll(editViewOf(panel, contactObject), 'treeQueryTable')[0].children[1].children[0];
        expect(bodyRow.children.map((cellElement: any) => panel.isHidden(cellElement))).toEqual([false, false, true, false, true]);

        // A TABLE THE HOST SENDS WHILE THE FILTER HOLDS TEXT (A PAGE, AN EDIT'S ANSWER) IS BUILT NARROWED
        panel.postToPanel(loadedMessage(CONTACT_COLUMNS));
        expect(headerTextsOnScreen(panel, contactObject)).toHaveLength(3);

        filterBy(panel, updaterPanel, 'contact');
        expect(headerTextsOnScreen(panel, contactObject)).toEqual(everyHeader);

        filterBy(panel, updaterPanel, 'lastname');
        filterBy(panel, updaterPanel, '');
        expect(headerTextsOnScreen(panel, contactObject)).toEqual(everyHeader);

    });

    it('narrows an object the filter had hidden when a later keystroke finds one of its fields, and leaves a table alone while its matches are the same', () => {

        const { panel, updaterPanel, open } = openAdapter();
        const contactObject = open('Contact');
        panel.postToPanel(loadedMessage(CONTACT_COLUMNS));
        const everyHeader = headerTextsOnScreen(panel, contactObject);

        filterBy(panel, updaterPanel, 'no such field anywhere');
        expect(panel.isHidden(contactObject)).toBe(true);
        // A TABLE THE HOST SENDS WHILE ITS OBJECT IS HIDDEN IS BUILT AS THE OBJECT WAS LAST DRAWN
        panel.postToPanel(loadedMessage(CONTACT_COLUMNS));

        filterBy(panel, updaterPanel, 'lastname');
        expect(panel.isHidden(contactObject)).toBe(false);
        expect(headerTextsOnScreen(panel, contactObject)).toHaveLength(3);

        // THE SAME MATCHES AGAIN: NO CELL IS TOUCHED
        const emailHeader = panel.findAll(editViewOf(panel, contactObject), 'treeQueryTable')[0].children[0].children[0].children[4];
        emailHeader.classList.remove('hidden');
        filterBy(panel, updaterPanel, 'lastnam');
        expect(panel.isHidden(emailHeader)).toBe(false);

        filterBy(panel, updaterPanel, 'no such field anywhere');
        filterBy(panel, updaterPanel, '');
        expect(headerTextsOnScreen(panel, contactObject)).toEqual(everyHeader);

    });

    it('shows only the matching rows of Generate new records and nothing around them, and brings everything back as it was', () => {

        const { panel, updaterPanel, open } = openAdapter();
        const contactObject = open('Contact');
        panel.postToPanel(loadedMessage());
        headerButtonOf(panel, contactObject).dispatch('click');
        const generateView = newPanelOf(panel, contactObject);
        const countInput = panel.findAll(generateView, 'updaterNewRecordsCountInput')[0];
        const tagBox = panel.findAll(generateView, 'updaterNewRecordsTagBox')[0];
        countInput.value = '4';
        countInput.dispatch('input');
        tagBox.checked = true;
        tagBox.dispatch('click');
        panel.postToPanel(newRecordsMessage());
        const namesBefore = shownFieldNamesOf(panel, contactObject);
        const previewBefore = panel.findAll(generateView, 'updaterNewRecordsPreview')[0];
        const previewTextBefore = previewBefore.textContent;
        const tickedBefore = panel.findAll(generateView, 'updaterFieldChoose').map((chooseElement: any) => chooseElement.attributes['aria-checked']);
        expect(panel.isHidden(previewBefore)).toBe(false);

        filterBy(panel, updaterPanel, 'lastname');

        expect(shownFieldNamesOf(panel, contactObject)).toEqual(['LastName']);
        for ( const hiddenClassName of ['updaterNewRecordsCount', 'updaterNewRecordsTag', 'updaterNewRecordsControls', 'updaterLookupSources', 'updaterPrerequisites', 'updaterNewRecordsUnder',
            'updaterNewRecordsPreview', 'updaterNewRecordsGenerate', 'updaterNewRecordsInsert'] ) {
            expect([hiddenClassName, isOnScreen(panel, panel.findAll(generateView, hiddenClassName)[0], contactObject)]).toEqual([hiddenClassName, false]);
        }
        expect(isOnScreen(panel, panel.findAll(generateView, 'updaterNewRecordsHeading')[0], contactObject)).toBe(true);

        filterBy(panel, updaterPanel, '');

        expect(shownFieldNamesOf(panel, contactObject)).toEqual(namesBefore);
        expect(isOnScreen(panel, generateOf(panel, contactObject), contactObject)).toBe(true);
        expect(isOnScreen(panel, insertOf(panel, contactObject), contactObject)).toBe(true);
        expect(countInput.value).toBe('4');
        expect(tagBox.checked).toBe(true);
        expect(panel.findAll(generateView, 'updaterFieldChoose').map((chooseElement: any) => chooseElement.attributes['aria-checked'])).toEqual(tickedBefore);
        const previewAfter = panel.findAll(generateView, 'updaterNewRecordsPreview')[0];
        expect(panel.isHidden(previewAfter)).toBe(false);
        expect(previewAfter.textContent).toBe(previewTextBefore);

    });

    it('posts the same Generate records request after a filter was typed and cleared as with no filter at all', () => {

        const generateRequestOf = (isFilteredFirst: boolean) => {
            const { panel, updaterPanel, open } = openAdapter();
            const contactObject = open('Contact');
            panel.postToPanel(loadedMessage());
            headerButtonOf(panel, contactObject).dispatch('click');
            if (isFilteredFirst) {
                filterBy(panel, updaterPanel, 'lastname');
                filterBy(panel, updaterPanel, '');
            }
            generateOf(panel, contactObject).dispatch('click');
            return posted(panel, 'generateUpdaterNewRecords');
        };

        const unfilteredRequest = generateRequestOf(false);
        expect(unfilteredRequest).toHaveLength(1);
        expect(generateRequestOf(true)).toEqual(unfilteredRequest);

    });

    it('builds a section the filter opened already narrowed, and shows an object found by its own name whole', () => {

        const { panel, updaterPanel, objectNamed } = openAdapter();

        filterBy(panel, updaterPanel, 'lastname');
        const contactObject = objectNamed('Contact');
        headerButtonOf(panel, contactObject).dispatch('click');
        expect(shownFieldNamesOf(panel, contactObject)).toEqual(['LastName']);
        expect(isOnScreen(panel, generateOf(panel, contactObject), contactObject)).toBe(false);

        filterBy(panel, updaterPanel, 'contact');
        panel.findAll(contactObject, 'updaterOtherFieldsToggle')[0].dispatch('click');
        expect(shownFieldNamesOf(panel, contactObject).length).toBeGreaterThan(1);
        expect(isOnScreen(panel, generateOf(panel, contactObject), contactObject)).toBe(true);

    });

});
