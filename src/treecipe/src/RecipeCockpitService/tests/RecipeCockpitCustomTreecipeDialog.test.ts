import * as path from 'path';

jest.mock('vscode', () => ({}), { virtual: true });

import { RecipeCockpitService } from '../RecipeCockpitService';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { runPanelScript } from './RecipeCockpitPanelHarness';
import { RECIPE_COCKPIT_PANEL_STYLESHEET } from '../RecipeCockpitPanelStylesheet.generated';

/*
    The panel half of "Customize and create new recipe" (#677), on the real panel script: the modal
    goes with the model it was opened on, a redraw leaves focus on the row the reader was on, and
    the name typed on the save step survives a preview landing.
*/

const HISTORY_FIXTURE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';

const loadRecipe = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(HISTORY_FIXTURE_ROOT, 'treecipe', 'GeneratedRecipes')),
    HISTORY_FIXTURE_ROOT,
    'recipe-2026-09-20T10-00-00'
).recipeViewModel;

const openModal = () => {
    const panel = runPanelScript({});
    panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: 3 });
    panel.postToPanel({ command: 'rendered' });
    const accountCard = panel.treeCards()[0];
    panel.chooseTreeCard(accountCard);
    panel.findAll(accountCard, 'treeCustomize')[0].dispatch('click');
    return panel;
};

const buttonLabelled = (panel: ReturnType<typeof runPanelScript>, label: string) => [
    ...panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeRemove'),
    ...panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeRestore')
].find((buttonElement: any) => buttonElement.attributes['aria-label'] === label);

const lastPreviewRequest = (panel: ReturnType<typeof runPanelScript>) => [...panel.postedHostMessages].reverse().find((hostMessage: any) => hostMessage.command === 'previewCustomTreecipe');

type Panel = ReturnType<typeof runPanelScript>;

// THE HOST'S ANSWER TO THE LATEST CHANGE, WITH WHAT THE TEST SAYS ITS CASCADE TOOK
const answerLatestPreview = (panel: Panel, answer: Record<string, unknown> = {}) => panel.postToPanel({
    command: 'customTreecipePreview', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY, previewSequence: lastPreviewRequest(panel).previewSequence,
    outOfRunExclusions: [], keptObjectCount: 3, objectCount: 3, folderName: `custom-${ACCOUNT_TREE_KEY}`,
    objectSelection: { exclusions: [], disabledLookups: [] }, ...answer
});

const lastChildrenAsk = (panel: Panel) => [...panel.postedHostMessages].reverse().find((hostMessage: any) => hostMessage.command === 'planCustomTreecipeObjectRemoval');

// THE HOST'S ANSWER TO A ✕ ON AN OBJECT (#840): THE CHILDREN IT WOULD LEAVE WITH NO KEPT PARENT; WITH NONE THE OBJECT IS REMOVED AT ONCE
const answerChildrenAsk = (panel: Panel, candidates: unknown[] = []) => {
    const childrenAsk = lastChildrenAsk(panel);
    panel.postToPanel({ command: 'customTreecipeChildren', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY, objectApiName: childrenAsk.objectApiName, offerSequence: childrenAsk.offerSequence, candidates: candidates });
};

const removeObject = (panel: Panel, objectApiName: string) => {
    buttonLabelled(panel, `Remove ${objectApiName} from the new recipe`).dispatch('click');
    answerChildrenAsk(panel);
};

const objectRowOf = (panel: Panel, objectApiName: string) => panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeObject')
    .find((rowElement: any) => panel.findAll(rowElement, 'customTreecipeObjectName')[0].textContent === objectApiName);

const fieldListOf = (panel: Panel, objectApiName: string) => panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeFields')
    .find((listElement: any) => listElement.attributes['aria-label'] === `Fields of ${objectApiName}`);

const controlOf = (panel: Panel, objectApiName: string, className: string) => panel.findAll(objectRowOf(panel, objectApiName), className)[0];

// THE MODAL WITH ITS FIRST PREVIEW IN AND EVERY OBJECT OPEN, AS A READER WORKING THROUGH A WHOLE TREE HAS IT
const openModalWithEveryObjectOpen = () => {
    const panel = openModal();
    answerLatestPreview(panel);
    ['Account', 'OtherChildObject__c'].forEach(objectApiName => controlOf(panel, objectApiName, 'customTreecipeChevron').dispatch('click'));
    return panel;
};

const everyFieldList = (panel: Panel) => ['Account', 'Contact', 'OtherChildObject__c'].map(objectApiName => fieldListOf(panel, objectApiName));

describe('the "Customize and create new recipe" modal (#677)', () => {

    it('opens over the card and asks the host for its first preview', () => {

        const panel = openModal();

        expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeDialog')).toHaveLength(1);
        expect(lastPreviewRequest(panel)).toMatchObject({ treeKey: ACCOUNT_TREE_KEY, renderSequence: 3, previewSequence: 1, removedObjectApiNames: [], removedFields: [], outOfRunObjectApiNames: [] });

    });

    it('closes when a new model is drawn, so it never posts for a card that is gone', () => {

        const panel = openModal();

        panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: 4 });

        expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeDialog')).toEqual([]);

    });

    it('keeps focus on the row a ✕ was clicked on, now its ↺, rather than the top of the list', () => {

        const panel = openModal();
        const removeLastName = buttonLabelled(panel, 'Remove Contact.LastName from the new recipe');

        removeLastName.focus();
        removeLastName.dispatch('click');

        expect(panel.activeElement().attributes['aria-label']).toBe('Restore Contact.LastName');
        expect(lastPreviewRequest(panel).removedFields).toEqual([{ objectApiName: 'Contact', fieldApiName: 'LastName' }]);

    });

    it('keeps the name typed on the save step when a preview lands', () => {

        const panel = openModal();
        removeObject(panel, 'OtherChildObject__c');
        panel.postToPanel({ command: 'customTreecipePreview', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY, previewSequence: lastPreviewRequest(panel).previewSequence, outOfRunExclusions: [], keptObjectCount: 2, objectCount: 3, folderName: `custom-${ACCOUNT_TREE_KEY}`,
            objectSelection: { exclusions: [{ objectApiName: 'OtherChildObject__c', kind: 'excluded' }], disabledLookups: [] } });
        panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeSave')[0].dispatch('click');

        const nameInput = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeNameInput')[0];
        nameInput.value = 'Accounts and contacts';
        nameInput.dispatch('input');
        panel.postToPanel({ command: 'customTreecipePreview', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY, previewSequence: lastPreviewRequest(panel).previewSequence, outOfRunExclusions: [], keptObjectCount: 2, objectCount: 3, folderName: `custom-${ACCOUNT_TREE_KEY}`,
            objectSelection: { exclusions: [{ objectApiName: 'OtherChildObject__c', kind: 'excluded' }], disabledLookups: [] } });

        expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeNameInput')[0].value).toBe('Accounts and contacts');

    });

    it('rebuilds only the rows a change touched: a ✕ on a Contact field leaves Account\'s row the same element', () => {

        const panel = openModal();
        const objectRowNamed = (objectApiName: string) => panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeObject')
            .find((rowElement: any) => panel.findAll(rowElement, 'customTreecipeObjectName')[0].textContent === objectApiName);
        const accountRowBefore = objectRowNamed('Account');
        const contactRowBefore = objectRowNamed('Contact');

        buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');

        expect(objectRowNamed('Account')).toBe(accountRowBefore);
        expect(objectRowNamed('Contact')).not.toBe(contactRowBefore);
        expect(buttonLabelled(panel, 'Restore Contact.LastName')).toBeDefined();

    });

    it('drops a preview for an older change', () => {

        const panel = openModal();
        removeObject(panel, 'OtherChildObject__c');

        panel.postToPanel({ command: 'customTreecipePreview', renderSequence: 3, treeKey: ACCOUNT_TREE_KEY, previewSequence: 1, outOfRunExclusions: [], keptObjectCount: 3, objectCount: 3, refusal: 'stale' });

        expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeStatus')[0].textContent).not.toBe('stale');

    });

    describe('a field list is kept apart from its row, so the fields under a change are reused (#684)', () => {

        it('a chain toggle rebuilds the rows it changed and leaves every open field list the same element', () => {

            const panel = openModalWithEveryObjectOpen();
            const fieldListsBefore = everyFieldList(panel);
            const contactRowBefore = objectRowOf(panel, 'Contact');

            controlOf(panel, 'Contact', 'customTreecipeChain').dispatch('click');
            answerLatestPreview(panel, { outOfRunExclusions: [{ objectApiName: 'Contact', kind: 'excluded' }, { objectApiName: 'OtherChildObject__c', kind: 'autoExcluded' }] });

            expect(objectRowOf(panel, 'Contact')).not.toBe(contactRowBefore);
            expect(everyFieldList(panel)).toEqual(fieldListsBefore);
            everyFieldList(panel).forEach((listElement: any, listIndex: number) => expect(listElement).toBe(fieldListsBefore[listIndex]));

        });

        it('a field ✕ in a field list kept across a chain toggle still removes that field', () => {

            const panel = openModalWithEveryObjectOpen();
            controlOf(panel, 'Contact', 'customTreecipeChain').dispatch('click');
            answerLatestPreview(panel, { outOfRunExclusions: [{ objectApiName: 'Contact', kind: 'excluded' }] });

            buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');

            expect(lastPreviewRequest(panel)).toMatchObject({ removedFields: [{ objectApiName: 'Contact', fieldApiName: 'LastName' }], outOfRunObjectApiNames: ['Contact'] });
            expect(buttonLabelled(panel, 'Restore Contact.LastName')).toBeDefined();

        });

        it('↺ on a removed object puts its fields and its child\'s back as the elements they were', () => {

            const panel = openModalWithEveryObjectOpen();
            const fieldListsBefore = everyFieldList(panel);

            removeObject(panel, 'Contact');
            answerLatestPreview(panel, { keptObjectCount: 1, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }, { objectApiName: 'OtherChildObject__c', kind: 'autoExcluded' }], disabledLookups: [] } });
            expect(fieldListOf(panel, 'Contact')).toBeUndefined();
            expect(fieldListOf(panel, 'OtherChildObject__c')).toBeUndefined();

            buttonLabelled(panel, 'Restore Contact').dispatch('click');
            answerLatestPreview(panel);

            everyFieldList(panel).forEach((listElement: any, listIndex: number) => expect(listElement).toBe(fieldListsBefore[listIndex]));

        });

        it('a lookup the cascade cuts, then gives back, rebuilds only the field list that holds it', () => {

            const panel = openModalWithEveryObjectOpen();
            const [accountFieldsBefore, contactFieldsBefore, otherChildFieldsBefore] = everyFieldList(panel);

            buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');
            answerLatestPreview(panel, { objectSelection: { exclusions: [], disabledLookups: [{ objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c' }] } });

            expect(fieldListOf(panel, 'Account')).toBe(accountFieldsBefore);
            expect(fieldListOf(panel, 'Contact')).not.toBe(contactFieldsBefore);
            const otherChildFieldsWhileCut = fieldListOf(panel, 'OtherChildObject__c');
            expect(otherChildFieldsWhileCut).not.toBe(otherChildFieldsBefore);
            expect(panel.findAll(otherChildFieldsWhileCut, 'customTreecipeField').some((fieldElement: any) => fieldElement.className.includes('isCut'))).toBeTrue();

            buttonLabelled(panel, 'Restore Contact.LastName').dispatch('click');
            answerLatestPreview(panel);

            expect(fieldListOf(panel, 'Account')).toBe(accountFieldsBefore);
            expect(fieldListOf(panel, 'OtherChildObject__c')).not.toBe(otherChildFieldsWhileCut);
            expect(panel.findAll(fieldListOf(panel, 'OtherChildObject__c'), 'customTreecipeField').some((fieldElement: any) => fieldElement.className.includes('isCut'))).toBeFalse();

        });

        it('a preview whose refusal drops a lock rebuilds that object\'s field list and no other', () => {

            const panel = openModalWithEveryObjectOpen();
            buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');
            answerLatestPreview(panel, { fieldSelection: { objects: [{ objectApiName: 'Account', lockedFields: [{ fieldApiName: 'ParentId', reason: 'a record type field' }] }] } });
            const [accountFieldsLocked, contactFields, otherChildFields] = everyFieldList(panel);

            buttonLabelled(panel, 'Restore Contact.LastName').dispatch('click');
            const contactFieldsRestored = fieldListOf(panel, 'Contact');
            answerLatestPreview(panel, { refusal: 'Account-thru-OtherChildObject__c could not be read: ENOENT.' });

            expect(fieldListOf(panel, 'Account')).not.toBe(accountFieldsLocked);
            expect(fieldListOf(panel, 'Contact')).toBe(contactFieldsRestored);
            expect(fieldListOf(panel, 'OtherChildObject__c')).toBe(otherChildFields);
            expect(contactFieldsRestored).not.toBe(contactFields);

        });

        it('closing one object takes its field list out and leaves every other row and list where it was', () => {

            const panel = openModalWithEveryObjectOpen();
            const [accountFieldsBefore, , otherChildFieldsBefore] = everyFieldList(panel);
            const accountRowBefore = objectRowOf(panel, 'Account');
            const bodyElement = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeBody')[0];

            controlOf(panel, 'Contact', 'customTreecipeChevron').dispatch('click');

            expect(fieldListOf(panel, 'Contact')).toBeUndefined();
            expect(objectRowOf(panel, 'Account')).toBe(accountRowBefore);
            expect(fieldListOf(panel, 'Account')).toBe(accountFieldsBefore);
            expect(fieldListOf(panel, 'OtherChildObject__c')).toBe(otherChildFieldsBefore);
            expect(bodyElement.children).toEqual([accountRowBefore, accountFieldsBefore, objectRowOf(panel, 'Contact'), objectRowOf(panel, 'OtherChildObject__c'), otherChildFieldsBefore]);

        });

        it('the root\'s confirmation comes and goes above the rows without rebuilding any of them', () => {

            const panel = openModalWithEveryObjectOpen();
            const bodyElement = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeBody')[0];
            const rowsBefore = [...bodyElement.children];

            buttonLabelled(panel, 'Remove Account from the new recipe').dispatch('click');

            expect(bodyElement.children.slice(1)).toEqual(rowsBefore);
            bodyElement.children.slice(1).forEach((element: any, elementIndex: number) => expect(element).toBe(rowsBefore[elementIndex]));

            panel.findAll(bodyElement, 'customTreecipeKeepRoot')[0].dispatch('click');

            expect(bodyElement.children).toHaveLength(rowsBefore.length);
            bodyElement.children.forEach((element: any, elementIndex: number) => expect(element).toBe(rowsBefore[elementIndex]));

        });

        it('the review takes the body, and Back puts the same rows back without rebuilding any of them (#840)', () => {

            const panel = openModalWithEveryObjectOpen();
            buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');
            answerLatestPreview(panel);
            const bodyElement = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeBody')[0];
            const rowsBefore = [...bodyElement.children];

            panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeSave')[0].dispatch('click');

            expect(bodyElement.children).toHaveLength(1);
            expect(bodyElement.children[0].className).toBe('customTreecipeReview');

            panel.findAll(bodyElement, 'customTreecipeBack')[0].dispatch('click');

            expect(bodyElement.children).toHaveLength(rowsBefore.length);
            rowsBefore.forEach((element: any, elementIndex: number) => expect(bodyElement.children[elementIndex]).toBe(element));

        });

        it('focus on a control in a row a redraw kept stays on that very element', () => {

            const panel = openModalWithEveryObjectOpen();
            const accountChain = controlOf(panel, 'Account', 'customTreecipeChain');
            buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');
            accountChain.focus();

            answerLatestPreview(panel);

            expect(controlOf(panel, 'Account', 'customTreecipeChain')).toBe(accountChain);
            expect(panel.activeElement()).toBe(accountChain);

        });

    });

    describe('a field list the browser has not drawn yet is about as tall as its fields (#693)', () => {

        const FIELD_LIST_RULE_PATTERN = /\.treeFieldsBox\.customTreecipeFields\.fieldCountUpTo(\d+) \{ contain-intrinsic-size: auto ([\d.]+)rem; \}/g;
        const sizeRulesInStylesheet = () => [...RECIPE_COCKPIT_PANEL_STYLESHEET.matchAll(FIELD_LIST_RULE_PATTERN)]
            .map(ruleMatch => ({ fieldCount: Number(ruleMatch[1]), heightRem: Number(ruleMatch[2]) }));

        it('lays out only the lists near the view, and never lets the body\'s column squeeze one it skipped', () => {

            expect(RECIPE_COCKPIT_PANEL_STYLESHEET).toMatch(/\.treeFieldsBox\.customTreecipeFields \{[^}]*content-visibility: auto;[^}]*contain-intrinsic-size: auto [\d.]+rem;[^}]*flex-shrink: 0;[^}]*\}/);

        });

        it('has a size rule for each power of 2 from 8 to 1024 fields, each 2.35rem a field', () => {

            expect(sizeRulesInStylesheet()).toEqual([8, 16, 32, 64, 128, 256, 512, 1024].map(fieldCount => ({ fieldCount: fieldCount, heightRem: Number((fieldCount * 2.35).toFixed(2)) })));

        });

        it('gives each list the smallest size class that holds its fields, kept when the list is reused', () => {

            const panel = openModalWithEveryObjectOpen();
            const sizeFieldCounts = sizeRulesInStylesheet().map(sizeRule => sizeRule.fieldCount);
            const sizeClassOf = (listElement: any) => listElement.className.split(' ').filter((className: string) => className.startsWith('fieldCountUpTo'));

            everyFieldList(panel).forEach((listElement: any) => {
                const fieldCount = panel.findAll(listElement, 'customTreecipeField').length;
                expect(sizeClassOf(listElement)).toEqual([`fieldCountUpTo${sizeFieldCounts.find(sizeFieldCount => fieldCount <= sizeFieldCount)}`]);
            });

            const accountFieldsBefore = fieldListOf(panel, 'Account');
            controlOf(panel, 'Contact', 'customTreecipeChain').dispatch('click');
            answerLatestPreview(panel, { outOfRunExclusions: [{ objectApiName: 'Contact', kind: 'excluded' }] });

            expect(fieldListOf(panel, 'Account')).toBe(accountFieldsBefore);
            expect(sizeClassOf(fieldListOf(panel, 'Account'))).toHaveLength(1);

        });

    });

    describe('the toolbar: search, and bulk ✕ and ↺ over what it shows (#711)', () => {

        const toolbarControl = (panel: Panel, className: string) => panel.findAll(panel.cockpitDialogHostElement, className)[0];
        const search = (panel: Panel, searchText: string) => {
            const searchElement = toolbarControl(panel, 'customTreecipeSearch');
            searchElement.value = searchText;
            searchElement.dispatch('input');
        };
        const shownObjectNames = (panel: Panel) => panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeObjectName').map((nameElement: any) => nameElement.textContent);
        const shownFieldNames = (panel: Panel, objectApiName: string) => panel.findAll(fieldListOf(panel, objectApiName), 'customTreecipeFieldApiName').map((nameElement: any) => nameElement.textContent);
        const previewCount = (panel: Panel) => panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'previewCustomTreecipe').length;

        describe('search', () => {

            it('has an accessible name and sits above the object list', () => {

                const panel = openModal();
                const searchElement = toolbarControl(panel, 'customTreecipeSearch');

                expect(searchElement.attributes['aria-label']).toBe('Search objects and fields');
                expect(panel.findAll(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeBody')[0], 'customTreecipeSearch')).toEqual([]);

            });

            it('shows an object whose name matches with every field, ignoring case', () => {

                const panel = openModalWithEveryObjectOpen();

                search(panel, 'CONTACT');

                expect(shownObjectNames(panel)).toEqual(['Contact', 'OtherChildObject__c']);
                expect(shownFieldNames(panel, 'Contact')).toEqual(['LastName', 'AccountId']);

            });

            it('opens an object shown only for its fields, listing just the fields that match', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                expect(fieldListOf(panel, 'Account')).toBeUndefined();

                search(panel, 'rating');

                expect(shownObjectNames(panel)).toEqual(['Account']);
                expect(shownFieldNames(panel, 'Account')).toEqual(['Rating__c', 'Sub_Rating__c']);
                expect(controlOf(panel, 'Account', 'customTreecipeChevron').attributes['aria-expanded']).toBe('true');

            });

            it('puts back the full list, each object open or closed as before, when the box is cleared', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                search(panel, 'rating');
                controlOf(panel, 'Account', 'customTreecipeChevron').dispatch('click');
                expect(fieldListOf(panel, 'Account')).toBeUndefined();
                search(panel, '');

                expect(shownObjectNames(panel)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
                expect(fieldListOf(panel, 'Account')).toBeUndefined();
                expect(shownFieldNames(panel, 'Contact')).toEqual(['LastName', 'AccountId']);

            });

            it('says what it searched for when nothing matches', () => {

                const panel = openModal();

                search(panel, '  zzz ');

                expect(shownObjectNames(panel)).toEqual([]);
                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeNoMatch')[0].textContent).toBe('No object or field matches "zzz".');

            });

            it('changes only what is shown: it posts nothing to the host', () => {

                const panel = openModal();
                const previewsBefore = previewCount(panel);

                search(panel, 'rating');
                search(panel, '');

                expect(previewCount(panel)).toBe(previewsBefore);

            });

            it('leaves a filtered row\'s ✕ removing the same field', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                search(panel, 'rating');
                buttonLabelled(panel, 'Remove Account.Rating__c from the new recipe').dispatch('click');

                expect(lastPreviewRequest(panel).removedFields).toEqual([{ objectApiName: 'Account', fieldApiName: 'Rating__c' }]);

            });

        });

        describe('Deselect all objects', () => {

            it('removes every object but the root, and ↺ brings one back', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                toolbarControl(panel, 'customTreecipeDeselectObjects').dispatch('click');

                expect(lastPreviewRequest(panel)).toMatchObject({ removedObjectApiNames: ['Contact', 'OtherChildObject__c'], removedFields: [] });

                buttonLabelled(panel, 'Restore OtherChildObject__c').dispatch('click');

                expect(lastPreviewRequest(panel).removedObjectApiNames).toEqual(['Contact']);

            });

            it('leaves an object the cascade took to the cascade, so ↺ on its parent still brings it back', () => {

                const panel = openModal();
                removeObject(panel, 'Contact');
                answerLatestPreview(panel, { keptObjectCount: 1, objectSelection: { exclusions: [
                    { objectApiName: 'Contact', kind: 'excluded' },
                    { objectApiName: 'OtherChildObject__c', kind: 'autoExcluded', excludedParentObjectApiName: 'Contact' }
                ], disabledLookups: [] } });

                expect(toolbarControl(panel, 'customTreecipeDeselectObjects').disabled).toBe(true);

            });

            it('acts only on the objects the search shows, and says so', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                search(panel, 'other');
                const deselectObjects = toolbarControl(panel, 'customTreecipeDeselectObjects');
                expect(deselectObjects.textContent).toBe('Deselect shown objects');
                deselectObjects.dispatch('click');

                expect(lastPreviewRequest(panel).removedObjectApiNames).toEqual(['OtherChildObject__c']);

            });

            it('is off on a tree whose only shown object is its root', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                search(panel, 'legacy');

                expect(shownObjectNames(panel)).toEqual(['Account']);
                expect(toolbarControl(panel, 'customTreecipeDeselectObjects').disabled).toBe(true);

            });

        });

        describe('Deselect all fields', () => {

            it('asks first in the modal, and Keep fields removes nothing', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                const previewsBefore = previewCount(panel);

                toolbarControl(panel, 'customTreecipeDeselectFields').dispatch('click');

                const askElement = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeAsk')[0];
                const askText = askElement.children.map((childElement: any) => childElement.textContent).join(' ');
                expect(askElement.attributes.role).toBe('alert');
                expect(askText).toContain('Removes 13 field(s).');
                expect(askText).toContain('An object with no locked field is removed with its fields');
                expect(previewCount(panel)).toBe(previewsBefore);

                const keepFields = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeKeepFields')[0];
                keepFields.focus();
                keepFields.dispatch('click');

                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeAsk')).toEqual([]);
                expect(previewCount(panel)).toBe(previewsBefore);
                expect(panel.activeElement()).toBe(toolbarControl(panel, 'customTreecipeSearch'));

            });

            it('removes every field whose ✕ is on, leaving locked fields and lookups cut with their parent', () => {

                const panel = openModal();
                answerLatestPreview(panel, {
                    fieldSelection: { objects: [{ objectApiName: 'Account', lockedFields: [{ fieldApiName: 'Rating__c', reason: 'controls Sub_Rating__c' }] }] },
                    objectSelection: { exclusions: [], disabledLookups: [{ objectApiName: 'OtherChildObject__c', fieldApiName: 'Contact__c' }] }
                });

                toolbarControl(panel, 'customTreecipeDeselectFields').dispatch('click');
                panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeRemoveFields')[0].dispatch('click');

                const removedFieldKeys = lastPreviewRequest(panel).removedFields.map((removedField: any) => `${removedField.objectApiName}.${removedField.fieldApiName}`);
                expect(removedFieldKeys).toEqual([
                    'Account.Name', 'Account.Legacy_Code__c', 'Account.Annual_Budget__c', 'Account.Sub_Rating__c', 'Account.Regions__c', 'Account.ParentId', 'Account.OwnerId',
                    'Contact.LastName', 'Contact.AccountId',
                    'OtherChildObject__c.Score__c', 'OtherChildObject__c.Ratio__c'
                ]);
                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeAsk')).toEqual([]);

            });

            it('acts only on the fields the search shows', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                search(panel, 'rating');
                expect(toolbarControl(panel, 'customTreecipeDeselectFields').textContent).toBe('Deselect shown fields');
                toolbarControl(panel, 'customTreecipeDeselectFields').dispatch('click');
                panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeRemoveFields')[0].dispatch('click');

                expect(lastPreviewRequest(panel).removedFields).toEqual([
                    { objectApiName: 'Account', fieldApiName: 'Rating__c' },
                    { objectApiName: 'Account', fieldApiName: 'Sub_Rating__c' }
                ]);

            });

            it('gives each open object\'s row its own Remove every field, which asks nothing', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                const removeEveryContactField = controlOf(panel, 'Contact', 'customTreecipeRemoveEveryField');

                expect(removeEveryContactField.textContent).toBe('Remove every field of Contact');
                removeEveryContactField.dispatch('click');

                expect(lastPreviewRequest(panel).removedFields).toEqual([
                    { objectApiName: 'Contact', fieldApiName: 'LastName' },
                    { objectApiName: 'Contact', fieldApiName: 'AccountId' }
                ]);
                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeAsk')).toEqual([]);

            });

            it('names a row\'s button for its shown fields during a search, and draws none on a closed object', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                search(panel, 'rating');

                expect(controlOf(panel, 'Account', 'customTreecipeRemoveEveryField').textContent).toBe('Remove shown fields of Account');
                search(panel, '');
                expect(controlOf(panel, 'Account', 'customTreecipeRemoveEveryField')).toBeUndefined();

            });

        });

        describe('Restore all', () => {

            it('is off while nothing is removed', () => {

                const panel = openModal();

                expect(toolbarControl(panel, 'customTreecipeRestoreAll').disabled).toBe(true);

            });

            it('clears every object and field removal, keeps a run\'s chain link, and hands focus to the search box', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                controlOf(panel, 'Account', 'customTreecipeChain').dispatch('click');
                buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');
                toolbarControl(panel, 'customTreecipeDeselectObjects').dispatch('click');
                const restoreAll = toolbarControl(panel, 'customTreecipeRestoreAll');

                restoreAll.focus();
                restoreAll.dispatch('click');

                expect(lastPreviewRequest(panel)).toMatchObject({ removedObjectApiNames: [], removedFields: [], outOfRunObjectApiNames: ['Account'] });
                expect(restoreAll.disabled).toBe(true);
                expect(panel.activeElement()).toBe(toolbarControl(panel, 'customTreecipeSearch'));

            });

        });

        describe('after review (#712)', () => {

            const openTheQuestion = (panel: Panel) => toolbarControl(panel, 'customTreecipeDeselectFields').dispatch('click');
            const questionLines = (panel: Panel) => panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeAsk')[0].children.map((childElement: any) => childElement.textContent);

            it('turns the toolbar off on the save step, so typing there never reaches the name box', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                removeObject(panel, 'OtherChildObject__c');
                answerLatestPreview(panel, { keptObjectCount: 2, objectSelection: { exclusions: [{ objectApiName: 'OtherChildObject__c', kind: 'excluded' }], disabledLookups: [] } });

                panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeSave')[0].dispatch('click');

                ['customTreecipeSearch', 'customTreecipeDeselectObjects', 'customTreecipeDeselectFields', 'customTreecipeRestoreAll']
                    .forEach(className => expect(toolbarControl(panel, className).disabled).toBe(true));

                panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeBack')[0].dispatch('click');

                expect(toolbarControl(panel, 'customTreecipeSearch').disabled).toBe(false);

            });

            it('puts focus on the question when it opens, so a reader scrolled down sees it', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                toolbarControl(panel, 'customTreecipeDeselectFields').focus();

                openTheQuestion(panel);

                expect(panel.activeElement()).toBe(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeKeepFields')[0]);

            });

            it('says when the removal empties the root, and with it the whole tree', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                openTheQuestion(panel);

                expect(questionLines(panel)[0]).toBe('Remove every field you can?');
                expect(questionLines(panel)).toContain('Account, the root of this tree, is left with no field, so it goes with every object under it and nothing is left to save.');

            });

            it('says nothing of the root when a locked field keeps it, or a search leaves it out', () => {

                const panel = openModal();
                answerLatestPreview(panel, { fieldSelection: { objects: [{ objectApiName: 'Account', lockedFields: [{ fieldApiName: 'Rating__c', reason: 'controls Sub_Rating__c' }] }] } });

                openTheQuestion(panel);
                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeAskWarning')).toEqual([]);

                panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeKeepFields')[0].dispatch('click');
                answerLatestPreview(panel);
                search(panel, 'score');
                openTheQuestion(panel);

                expect(questionLines(panel)[0]).toBe('Remove every shown field you can?');
                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeAskWarning')).toEqual([]);

            });

            it('turns Remove fields off when nothing shown is left to remove', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                search(panel, 'lastname');
                openTheQuestion(panel);

                controlOf(panel, 'Contact', 'customTreecipeRemoveEveryField').dispatch('click');

                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeRemoveFields')[0].disabled).toBe(true);

            });

            it('empties a search with Escape and keeps the modal open, then closes it with a second Escape', () => {

                const panel = openModal();
                answerLatestPreview(panel);
                buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');
                search(panel, 'rating');

                toolbarControl(panel, 'customTreecipeSearch').dispatch('keydown', { key: 'Escape' });

                expect(toolbarControl(panel, 'customTreecipeSearch').value).toBe('');
                expect(shownObjectNames(panel)).toEqual(['Account', 'Contact', 'OtherChildObject__c']);
                expect(buttonLabelled(panel, 'Restore Contact.LastName')).toBeDefined();

                toolbarControl(panel, 'customTreecipeSearch').dispatch('keydown', { key: 'Escape' });

                expect(panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeDialog')).toEqual([]);

            });

            it('keeps the bulk field buttons off until the host says which fields are locked', () => {

                const panel = openModal();

                expect(toolbarControl(panel, 'customTreecipeDeselectFields').disabled).toBe(true);
                expect(controlOf(panel, 'Contact', 'customTreecipeRemoveEveryField').disabled).toBe(true);

                answerLatestPreview(panel);

                expect(toolbarControl(panel, 'customTreecipeDeselectFields').disabled).toBe(false);
                expect(controlOf(panel, 'Contact', 'customTreecipeRemoveEveryField').disabled).toBe(false);

            });

            it('skips a locked field in a row\'s Remove every field', () => {

                const panel = openModal();
                answerLatestPreview(panel, { fieldSelection: { objects: [{ objectApiName: 'Contact', lockedFields: [{ fieldApiName: 'LastName', reason: 'a required field' }] }] } });

                controlOf(panel, 'Contact', 'customTreecipeRemoveEveryField').dispatch('click');

                expect(lastPreviewRequest(panel).removedFields).toEqual([{ objectApiName: 'Contact', fieldApiName: 'AccountId' }]);

            });

            it('puts the full field list back as the same element when a search that filtered it is cleared', () => {

                const panel = openModalWithEveryObjectOpen();
                const accountFieldsBefore = fieldListOf(panel, 'Account');

                search(panel, 'rating');
                expect(fieldListOf(panel, 'Account')).not.toBe(accountFieldsBefore);
                search(panel, '');

                expect(fieldListOf(panel, 'Account')).toBe(accountFieldsBefore);

            });

            it('opens a closed object with its chevron during a search, and closes it again when the search is cleared', () => {

                const panel = openModal();
                answerLatestPreview(panel);

                search(panel, 'contact');
                controlOf(panel, 'Contact', 'customTreecipeChevron').dispatch('click');
                expect(fieldListOf(panel, 'Contact')).toBeUndefined();
                search(panel, 'o');
                controlOf(panel, 'Account', 'customTreecipeChevron').dispatch('click');
                expect(fieldListOf(panel, 'Account')).toBeDefined();
                search(panel, '');

                expect(fieldListOf(panel, 'Account')).toBeUndefined();
                expect(fieldListOf(panel, 'Contact')).toBeDefined();

            });

        });

        it('puts the toolbar in tab order after the close ✕ and before the rows', () => {

            const panel = openModal();
            answerLatestPreview(panel);
            buttonLabelled(panel, 'Remove Contact.LastName from the new recipe').dispatch('click');
            const dialogElement = panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeDialog')[0];
            panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeClose')[0].focus();

            const focusedAfterTabs = [1, 2, 3, 4, 5, 6].map(() => { dialogElement.dispatch('keydown', { key: 'Tab' }); return panel.activeElement(); });

            expect(focusedAfterTabs.slice(0, 4)).toEqual(['customTreecipeSearch', 'customTreecipeDeselectObjects', 'customTreecipeDeselectFields', 'customTreecipeRestoreAll'].map(className => toolbarControl(panel, className)));
            expect(focusedAfterTabs[4].attributes['aria-label']).toBe('Hide removed');
            expect(focusedAfterTabs[5].attributes['aria-label']).toBe('Remove Account from the new recipe');

        });

    });


    describe('a removed object opens, and ↺ on one field brings back the field and what links it to the tree (#715)', () => {

        const fieldStatesOf = (panel: Panel, objectApiName: string) => panel.findAll(fieldListOf(panel, objectApiName), 'customTreecipeFieldState').map((stateElement: any) => stateElement.textContent);
        const statusOf = (panel: Panel) => panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeStatus')[0].textContent;
        const removedFieldKeys = (panel: Panel) => lastPreviewRequest(panel).removedFields.map((removedField: any) => `${removedField.objectApiName}.${removedField.fieldApiName}`);
        const EVERY_OBJECT_EMPTIED = { keptObjectCount: 0, objectSelection: { exclusions: ['Account', 'Contact', 'OtherChildObject__c'].map(objectApiName => ({ objectApiName: objectApiName, kind: 'noFieldsSelected' })), disabledLookups: [] } };

        const deselectEveryField = (panel: Panel) => {
            panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeDeselectFields')[0].dispatch('click');
            panel.findAll(panel.cockpitDialogHostElement, 'customTreecipeRemoveFields')[0].dispatch('click');
            answerLatestPreview(panel, EVERY_OBJECT_EMPTIED);
        };

        it('opens an object whose every field is removed, each field with its own ↺, and draws no Remove every field on it', () => {

            const panel = openModal();
            answerLatestPreview(panel);
            deselectEveryField(panel);

            const chevron = controlOf(panel, 'OtherChildObject__c', 'customTreecipeChevron');
            expect(chevron.disabled).toBeFalse();
            chevron.dispatch('click');

            expect(fieldStatesOf(panel, 'OtherChildObject__c').every((stateText: string) => stateText === 'Removed')).toBeTrue();
            expect(buttonLabelled(panel, 'Restore OtherChildObject__c.Score__c, and what links it to the tree')).toBeDefined();
            expect(controlOf(panel, 'OtherChildObject__c', 'customTreecipeRemoveEveryField')).toBeUndefined();

        });

        it('↺ on a grandchild\'s field after Deselect all fields keeps its lookups up to the root and the root\'s first field, and says so', () => {

            const panel = openModal();
            answerLatestPreview(panel);
            deselectEveryField(panel);
            const removedBefore = removedFieldKeys(panel);
            controlOf(panel, 'OtherChildObject__c', 'customTreecipeChevron').dispatch('click');

            const restoreScore = buttonLabelled(panel, 'Restore OtherChildObject__c.Score__c, and what links it to the tree');
            restoreScore.focus();
            restoreScore.dispatch('click');
            answerLatestPreview(panel);

            const comeBack = ['OtherChildObject__c.Score__c', 'OtherChildObject__c.Contact__c', 'Contact.AccountId', 'Account.Name'];
            expect(removedFieldKeys(panel)).toEqual(removedBefore.filter((fieldKey: string) => !comeBack.includes(fieldKey)));
            expect(lastPreviewRequest(panel).removedObjectApiNames).toEqual([]);
            expect(statusOf(panel)).toStartWith('Also restored, to link it to the tree: OtherChildObject__c.Contact__c, Contact.AccountId, Account.Name.');
            expect(panel.activeElement().attributes['aria-label']).toBe('Remove OtherChildObject__c.Score__c from the new recipe');

        });

        it('opens an object removed by its own ✕, and ↺ on one field brings the object back with only that field and its lookup', () => {

            const panel = openModal();
            answerLatestPreview(panel);
            removeObject(panel, 'Contact');
            answerLatestPreview(panel, { keptObjectCount: 1, objectSelection: { exclusions: [{ objectApiName: 'Contact', kind: 'excluded' }, { objectApiName: 'OtherChildObject__c', kind: 'autoExcluded', excludedParentObjectApiName: 'Contact' }], disabledLookups: [] } });

            controlOf(panel, 'Contact', 'customTreecipeChevron').dispatch('click');
            expect(fieldStatesOf(panel, 'Contact').every((stateText: string) => stateText === 'Removed with the object')).toBeTrue();

            controlOf(panel, 'OtherChildObject__c', 'customTreecipeChevron').dispatch('click');
            expect(fieldStatesOf(panel, 'OtherChildObject__c').every((stateText: string) => stateText === 'Removed with Contact')).toBeTrue();

            buttonLabelled(panel, 'Restore Contact.LastName, and what links it to the tree').dispatch('click');

            expect(lastPreviewRequest(panel).removedObjectApiNames).toEqual([]);
            expect(removedFieldKeys(panel)).toEqual([]);

        });

        it('keeps Restore every field of an emptied object as it was', () => {

            const panel = openModal();
            answerLatestPreview(panel);
            deselectEveryField(panel);

            buttonLabelled(panel, 'Restore every field of Contact').dispatch('click');

            expect(removedFieldKeys(panel).filter((fieldKey: string) => fieldKey.startsWith('Contact.'))).toEqual([]);
            expect(statusOf(panel)).not.toContain('Also restored');

        });

    });

});
