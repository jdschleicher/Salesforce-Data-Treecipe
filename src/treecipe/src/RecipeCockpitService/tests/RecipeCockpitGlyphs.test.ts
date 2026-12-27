import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    workspace: { workspaceFolders: undefined, getConfiguration: jest.fn().mockReturnValue({ get: jest.fn(), update: jest.fn(), inspect: jest.fn() }), fs: { readDirectory: jest.fn(), readFile: jest.fn() } },
    window: {},
    commands: { registerCommand: jest.fn(), executeCommand: jest.fn() },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import { COCKPIT_GLYPHS, CockpitGlyphKind } from '../../CockpitKit/CockpitGlyphs';
import { RECIPE_COCKPIT_PANEL_BUNDLE_SCRIPT } from '../RecipeCockpitPanelBundle.generated';
import { RECIPE_COCKPIT_PANEL_STYLESHEET } from '../RecipeCockpitPanelStylesheet.generated';
import { RECIPE_COCKPIT_UPDATER_TAB_LABEL } from '../RecipeCockpitShellConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #738: one icon per action. Every button that edits or types a value draws the kit's pencil in the
    record count's button (outlined, compact); every button that shows a value a faker expression
    makes draws the kit's faker sample die. No button is labelled with a ✎, ⌨, ▶ or 🎲 character.
*/

// EVERY BUTTON THAT DRAWS AN ACTION ICON, BY ITS OWN CLASS: A NEW ONE IS ADDED HERE, AND SO TO THE ICONS' STYLE GUIDE
const PENCIL_BUTTON_CLASSES = ['treeRecordCountButton', 'treeFieldFixedValue', 'updaterFieldEdit', 'treeRename', 'historyAction treeDatasetRename', 'updaterRowMark', 'updaterCellType'];
const FAKER_SAMPLE_BUTTON_CLASSES = ['fakerValueTest', 'updaterColumnGenerate', 'updaterCellGenerate'];
// THE COG THAT OPENS A ROW'S MENU OF ACTIONS (#806)
const ACTIONS_MENU_BUTTON_CLASSES = ['treeObjectActions'];
const RETIRED_GLYPH_CHARACTERS = ['✎', '⌨', '▶', '🎲'];

const TREE_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');
const ACCOUNT_TREE_KEY = 'Account-thru-OtherChildObject__c';
const ONE_CHANGED = { markedRowIndexes: [0], changedCells: [[0, 1]], editSummary: { markedRecordCount: 1, updatableRecordCount: 1, changedFieldApiNames: ['Name'], hasUnmarkedChanges: false } };

const loadTreeRecipe = () => {
    const recipeRuns = RecipeCockpitModelBuild.findGeneratedRecipeRuns(path.join(TREE_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes'));
    return RecipeCockpitModelBuild.loadRecipeRunByRuns(recipeRuns, TREE_WORKSPACE_ROOT, 'recipe-2026-09-20T10-00-00').recipeViewModel;
};

const everyElementUnder = (rootElement: any): any[] => [rootElement].concat(...rootElement.children.map(everyElementUnder));

// THE PANEL WITH ITS TREECIPE TAB'S OBJECTS OPEN, THEN AN ADAPTER TABLE LOADED WITH A MARKED, CHANGED ROW
const drawEveryGlyphButton = () => {
    const panel = runPanelScript();
    panel.postToPanel({ command: 'recipeData', recipe: loadTreeRecipe(), renderSequence: 1 });
    panel.postToPanel({ command: 'rendered' });
    panel.expandAllTrees();
    panel.objectElements().forEach((objectElement: any) => panel.expandObject(objectElement));
    const treecipeTabElements = everyElementUnder(panel.cockpitBodyElement);

    const accountCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeObjectName').some((nameElement: any) => nameElement.textContent.includes('OtherChildObject__c')));
    panel.openAdapterStructure(accountCard, RECIPE_COCKPIT_UPDATER_TAB_LABEL);
    panel.postToPanel({
        command: 'updaterRecords', renderSequence: 1, treeKey: ACCOUNT_TREE_KEY, orgLabel: 'qa', objects: [{
            objectApiName: 'Account', totalSize: 1, recordCount: 1, isTruncated: false, hiddenColumnCount: 0,
            columns: ['Id', 'Name'], columnEdits: [{ lockReason: 'Salesforce sets it', canGenerate: false }, { canGenerate: true }],
            rows: [['001A', 'Acme']], ...ONE_CHANGED
        }]
    });

    return treecipeTabElements.concat(everyElementUnder(panel.cockpitBodyElement));
};

const glyphKindOf = (element: any): CockpitGlyphKind | undefined =>
    (Object.keys(COCKPIT_GLYPHS) as CockpitGlyphKind[]).find(glyphKind => String(element.attributes.class || '').split(' ').includes('cockpitGlyph-' + glyphKind));

const ownClassOf = (buttonElement: any, kitClassName: string) =>
    buttonElement.className.split(' ').filter((className: string) => !className.startsWith('sdtButton') && className !== kitClassName).join(' ');

describe('RecipeCockpitService, one icon per action (#738)', () => {

    describe('in the drawn panel', () => {

        it('draws every pencil in an outlined compact button the record count\'s way, with the kit\'s path and a label', () => {

            const pencilButtons = drawEveryGlyphButton().filter(element => element.tagName === 'svg' && glyphKindOf(element) === 'pencil').map(glyphElement => glyphElement.parentNode);

            expect(new Set(pencilButtons.map(buttonElement => ownClassOf(buttonElement, 'cockpitPencilButton')))).toEqual(new Set(['treeRecordCountButton', 'treeFieldFixedValue', 'treeRename', 'updaterRowMark', 'updaterCellType']));
            pencilButtons.forEach(buttonElement => {
                const glyphElements = buttonElement.children.filter((childElement: any) => childElement.tagName === 'svg');
                expect({ className: buttonElement.className, tagName: buttonElement.tagName }).toEqual({ className: expect.stringMatching(/^sdtButton sdtButton-secondary sdtButton-compact cockpitPencilButton /), tagName: 'button' });
                expect(glyphElements).toHaveLength(1);
                expect(glyphElements[0].children.map((pathElement: any) => pathElement.attributes.d)).toEqual(COCKPIT_GLYPHS.pencil.paths.map(glyphPath => glyphPath.d));
                expect(glyphElements[0].attributes['aria-hidden']).toBe('true');
                expect(buttonElement.attributes['aria-label'] || buttonElement.attributes.title).toBeTruthy();
            });

        });

        it('draws every faker sample die in a borderless button with no text, the kit\'s paths and a label', () => {

            const sampleButtons = drawEveryGlyphButton().filter(element => element.tagName === 'svg' && glyphKindOf(element) === 'fakerSample').map(glyphElement => glyphElement.parentNode);

            expect(new Set(sampleButtons.map(buttonElement => ownClassOf(buttonElement, 'cockpitFakerSampleButton')))).toEqual(new Set(['fakerValueTest', 'updaterColumnGenerate', 'updaterCellGenerate']));
            sampleButtons.forEach(buttonElement => {
                expect(buttonElement.className).toMatch(/^sdtButton sdtButton-icon cockpitFakerSampleButton /);
                expect(buttonElement.children).toHaveLength(1);
                expect(buttonElement.textContent).toBe('');
                expect(buttonElement.children[0].children.map((pathElement: any) => pathElement.attributes.class)).toEqual(['cockpitGlyphDie', 'cockpitGlyphPip', 'cockpitGlyphPlay']);
                expect(buttonElement.attributes['aria-label']).toBeTruthy();
            });

        });

        // THE REVIEW OF #741: ☆ AND THE PENCIL SIT SIDE BY SIDE, SO THEY ARE ONE BUTTON SIZE AND ☆ IS AS TALL AS THE PENCIL'S ICON
        it('draws ☆ beside a pencil in the same compact button, its character sized by the same icon token', () => {

            const favoriteButtons = drawEveryGlyphButton().filter(element => element.tagName === 'button' && /\btree(?:Dataset)?Favorite\b/.test(element.className));
            const styleSheet = RECIPE_COCKPIT_PANEL_STYLESHEET;

            expect(favoriteButtons.length).toBeGreaterThan(0);
            favoriteButtons.forEach(favoriteButton => expect(favoriteButton.className).toMatch(/^sdtButton sdtButton-secondary sdtButton-compact /));
            expect(styleSheet).toContain('.treeFavorite { font-size: var(--sdt-glyph-size-large); line-height: 1; }');
            expect(styleSheet).toContain('.treeDatasetFavorite { font-size: var(--sdt-glyph-size); line-height: 1; }');

        });

        it('labels no button with a retired glyph character', () => {

            const buttonTexts = drawEveryGlyphButton().filter(element => element.tagName === 'button').map(buttonElement => buttonElement.textContent);

            RETIRED_GLYPH_CHARACTERS.forEach(retiredCharacter => {
                expect({ retiredCharacter, buttons: buttonTexts.filter(buttonText => buttonText.includes(retiredCharacter)) }).toEqual({ retiredCharacter, buttons: [] });
            });

        });

    });

    describe('in the panel bundle', () => {

        const firstArgumentsOf = (functionName: string) =>
            Array.from(RECIPE_COCKPIT_PANEL_BUNDLE_SCRIPT.matchAll(new RegExp(functionName + '\\("([^"]+)"', 'g')), match => match[1]).sort();

        // A BUTTON THE DRAWN FIXTURE DOES NOT SHOW (A DATA SET ROW, THE ADAPTER'S GENERATE-NEW-RECORDS FIELD) IS HELD HERE
        it('builds every pencil, sample and actions menu button through the kit\'s makers, for the buttons the style guide lists', () => {

            expect(firstArgumentsOf('createPencilButton')).toEqual([...PENCIL_BUTTON_CLASSES].sort());
            expect(firstArgumentsOf('createFakerSampleButton')).toEqual([...FAKER_SAMPLE_BUTTON_CLASSES].sort());
            expect(firstArgumentsOf('createActionsMenuButton')).toEqual([...ACTIONS_MENU_BUTTON_CLASSES].sort());
            // ONE CALL INSIDE EACH OF THE KIT'S THREE MAKERS, AND NONE ANYWHERE ELSE
            expect(RECIPE_COCKPIT_PANEL_BUNDLE_SCRIPT.match(/buildCockpitGlyph\("/g)).toHaveLength(3);

        });

        it('passes no retired glyph character to createButton', () => {

            RETIRED_GLYPH_CHARACTERS.forEach(retiredCharacter => {
                expect(RECIPE_COCKPIT_PANEL_BUNDLE_SCRIPT).not.toMatch(new RegExp('createButton\\([^)]*' + retiredCharacter));
            });
            expect(RECIPE_COCKPIT_PANEL_BUNDLE_SCRIPT).not.toMatch(/FIXED_VALUE_GLYPH_PATH|UPDATER_(?:MARK|TYPE|GENERATE)_GLYPH|FAKER_VALUE_TEST_GLYPH/);

        });

    });

});
