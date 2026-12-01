import * as matchers from 'jest-extended';
expect.extend(matchers);

import * as path from 'path';

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn() },
    commands: { executeCommand: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }) }
}), { virtual: true });

import {
    RECIPE_COCKPIT_ORG_SECTION_TITLE,
    RECIPE_COCKPIT_PANEL_PLACE_VERSION,
    RECIPE_COCKPIT_TREECIPES_SECTION_TITLE
} from '../RecipeCockpitShellConstants';
import { RECIPE_COCKPIT_NO_RUN_MESSAGE } from '../RecipeCockpitModelBuild';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { IRecipeCockpitRecipeViewModel } from '../RecipeCockpitViewModel';
import { RecipeCockpitPanelPlace } from '../RecipeCockpitPanelPlace';
import { IPanelScriptOptions, runPanelScript } from './RecipeCockpitPanelHarness';
import { withCustomPropertyValues } from './RecipeCockpitStylesheetValues';
import {
    RECIPE_COCKPIT_PALETTE,
    RECIPE_COCKPIT_PINNED_ORG_SECTION_SCROLL_PADDING,
    RecipeCockpitShell
} from '../RecipeCockpitShell';

/*
    #348: the org controls are one section under the toolbar, and every tree card is in a
    Treecipes section under it. The org picker is drawn once, never inside a card.
    #355: the org section is titled Target Org Manager and never folds.
    #364: the Treecipes section never folds either, and the org section is pinned to the top of
    the panel while the cards scroll under it; neither fold is kept with the reader's place.
*/

const HISTORY_WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'historyWorkspace');
const HISTORY_GENERATED_RECIPES_PATH = path.join(HISTORY_WORKSPACE_ROOT, 'treecipe', 'GeneratedRecipes');
const CURRENT_RUN_FOLDER_NAME = 'recipe-2026-09-20T10-00-00';
const LEAD_TREE_KEY = 'Lead-ONLY';

const loadRecipe = (): IRecipeCockpitRecipeViewModel => RecipeCockpitModelBuild.loadRecipeRunByRuns(
    RecipeCockpitModelBuild.findGeneratedRecipeRuns(HISTORY_GENERATED_RECIPES_PATH),
    HISTORY_WORKSPACE_ROOT,
    CURRENT_RUN_FOLDER_NAME
).recipeViewModel;

type Panel = ReturnType<typeof runPanelScript>;

const drawRecipe = (recipe: IRecipeCockpitRecipeViewModel, panelScriptOptions: IPanelScriptOptions = {}, focusTree?: any) => {
    const panel = runPanelScript(panelScriptOptions);
    panel.postToPanel({ command: 'recipeData', recipe, renderSequence: 1, ...( focusTree ? { focusTree } : {} ) });
    return panel;
};

const sectionOf = (panel: Panel, sectionId: string) => panel.findAll(panel.cockpitBodyElement, 'cockpitSection')
    .find((sectionElement: any) => sectionElement.attributes.id === sectionId);
const orgSectionOf = (panel: Panel) => sectionOf(panel, 'cockpitOrgSection');
const treecipesSectionOf = (panel: Panel) => sectionOf(panel, 'cockpitTreecipesSection');
const headerOf = (sectionElement: any) => sectionElement.children[0];
const bodyOf = (sectionElement: any) => sectionElement.children[1];
const expectSectionAlwaysOpen = (panel: Panel, sectionElement: any) => {
    expect(sectionElement).toBeDefined();
    expect(panel.isHidden(bodyOf(sectionElement))).toBeFalse();
    expect(headerOf(sectionElement).children.map((element: any) => element.tagName)).toEqual(['span']);
    expect(headerOf(sectionElement).classList.contains('cockpitSectionStatic')).toBeTrue();
    expect(headerOf(sectionElement).attributes).not.toHaveProperty('aria-expanded');
    expect(headerOf(sectionElement).attributes).not.toHaveProperty('aria-controls');
};
const expectOrgSectionAlwaysOpen = (panel: Panel) => expectSectionAlwaysOpen(panel, orgSectionOf(panel));
const expectTreecipesSectionAlwaysOpen = (panel: Panel) => {
    expectSectionAlwaysOpen(panel, treecipesSectionOf(panel));
    // ONE CARD IS DRAWN, THE ONE THE SECTION'S DROPDOWN CHOSE (#374)
    expect(panel.treePicker()).toBeDefined();
    expect(panel.shownTreeCards()).toHaveLength(1);
};
const commandsPosted = (panel: Panel) => panel.postedHostMessages.map((hostMessage: any) => hostMessage.command);

const savedPlace = (extra: Record<string, unknown>) => ({
    version: RECIPE_COCKPIT_PANEL_PLACE_VERSION,
    runFolderName: CURRENT_RUN_FOLDER_NAME,
    isOrgPickerInUse: false,
    isFavoritesOnly: false,
    scrollY: 0,
    trees: [],
    ...extra
});

describe('RecipeCockpitService, the Target Org Manager and Treecipes sections (#348, #355)', () => {

    describe('the layout', () => {

        it('titles the org section Target Org Manager, on its header and its aria-label', () => {

            const panel = drawRecipe(loadRecipe());

            expect(RECIPE_COCKPIT_ORG_SECTION_TITLE).toBe('Target Org Manager');
            expect(orgSectionOf(panel).attributes['aria-label']).toBe('Target Org Manager');

        });

        it('draws the help section, then the Org section, then the Treecipes section holding every card, and no toolbar row (#548)', () => {

            const panel = drawRecipe(loadRecipe());
            const bodyChildren = panel.cockpitBodyElement.children;
            const orgIndex = bodyChildren.indexOf(orgSectionOf(panel));
            const treecipesIndex = bodyChildren.indexOf(treecipesSectionOf(panel));

            expect(panel.findAll(panel.cockpitBodyElement, 'toolbar')).toEqual([]);
            expect(bodyChildren[0].classList.contains('helpSection')).toBeTrue();
            expect(orgIndex).toBeGreaterThan(0);
            expect(treecipesIndex).toBe(orgIndex + 1);
            expect(panel.findAll(headerOf(orgSectionOf(panel)), 'cockpitSectionTitle').map((element: any) => element.textContent)).toEqual([RECIPE_COCKPIT_ORG_SECTION_TITLE]);
            expect(panel.findAll(headerOf(treecipesSectionOf(panel)), 'cockpitSectionTitle').map((element: any) => element.textContent)).toEqual([RECIPE_COCKPIT_TREECIPES_SECTION_TITLE]);
            expect(panel.findAll(bodyOf(treecipesSectionOf(panel)), 'treeCard')).toEqual(panel.treeCards());
            expect(panel.treeCards().length).toBeGreaterThan(1);

        });

        it('draws the org picker exactly once, in the Org section, however many cards are opened, and none inside a card', () => {

            const panel = drawRecipe(loadRecipe());
            panel.expandAllTrees();

            const viewElements = panel.findAll(panel.cockpitBodyElement, 'dataOrgView');
            expect(viewElements).toHaveLength(1);
            expect(panel.findAll(orgSectionOf(panel), 'dataOrgView')).toEqual(viewElements);
            ['dataOrgLoad', 'dataOrgSelect', 'dataOrgOpen', 'dataOrgRefresh', 'dataOrgNewScratch', 'dataOrgStatus', 'dataOrgHiddenNote'].forEach(className => {
                expect(panel.findAll(viewElements[0], className)).toHaveLength(1);
            });
            panel.treeCards().forEach((treeCard: any) => {
                expect(panel.findAll(treeCard, 'dataOrgView')).toEqual([]);
                expect(panel.findAll(panel.findAll(treeCard, 'treecipeHeader')[0], 'treeInsert')).toHaveLength(1);
            });

        });

        it('draws both sections with no toggle and their bodies always shown (#355, #364)', () => {

            const panel = drawRecipe(loadRecipe());

            expectOrgSectionAlwaysOpen(panel);
            expectTreecipesSectionAlwaysOpen(panel);
            expect(bodyOf(orgSectionOf(panel)).attributes.id).toBe('cockpitOrgSectionBody');
            expect(bodyOf(treecipesSectionOf(panel)).attributes.id).toBe('cockpitTreecipesSectionBody');
            expect(panel.findAll(panel.cockpitBodyElement, 'cockpitSectionToggle')).toEqual([]);

        });

        it('leaves the org section open on a click on its header or title, and saves nothing for it', () => {

            const panel = drawRecipe(loadRecipe());

            headerOf(orgSectionOf(panel)).dispatch('click');
            panel.findAll(headerOf(orgSectionOf(panel)), 'cockpitSectionTitle')[0].dispatch('click');

            expectOrgSectionAlwaysOpen(panel);
            expectTreecipesSectionAlwaysOpen(panel);
            expect(panel.savedState() ?? {}).not.toHaveProperty('isOrgSectionCollapsed');

        });

        it('leaves the Treecipes section open on a click on its header or title, and saves nothing for it (#364)', () => {

            const panel = drawRecipe(loadRecipe());

            headerOf(treecipesSectionOf(panel)).dispatch('click');
            panel.findAll(headerOf(treecipesSectionOf(panel)), 'cockpitSectionTitle')[0].dispatch('click');

            expectTreecipesSectionAlwaysOpen(panel);
            expectOrgSectionAlwaysOpen(panel);
            expect(panel.savedState() ?? {}).not.toHaveProperty('isTreecipesSectionCollapsed');

        });

        it('draws no Org section when no card can generate, and still draws the Treecipes section', () => {

            const recipe = loadRecipe();
            const panel = drawRecipe({ ...recipe, trees: recipe.trees.map(tree => ({ ...tree, runFakerRecipeFileName: undefined })) });

            expect(orgSectionOf(panel)).toBeUndefined();
            expect(panel.findAll(panel.cockpitBodyElement, 'dataOrgView')).toEqual([]);
            expectTreecipesSectionAlwaysOpen(panel);

        });

        it('draws neither section for a run with no trees, nor for the empty state with no run', () => {

            const recipe = loadRecipe();
            const noTreesPanel = drawRecipe({ ...recipe, trees: [] });

            expect(sectionsOf(noTreesPanel)).toEqual([]);
            expect(noTreesPanel.findAll(noTreesPanel.cockpitBodyElement, 'emptyState').map((element: any) => element.textContent).join(' ')).toContain('no relationship trees');

            const noRunPanel = drawRecipe({ runs: [], selectedRunFolderName: '', objects: [], trees: [], notices: [], emptyStateMessage: RECIPE_COCKPIT_NO_RUN_MESSAGE });

            expect(sectionsOf(noRunPanel)).toEqual([]);
            expect(noRunPanel.findAll(noRunPanel.cockpitBodyElement, 'dataOrgView')).toEqual([]);
            expect(noRunPanel.findAll(noRunPanel.cockpitBodyElement, 'generateTreecipe')).toHaveLength(1);

        });

        it('asks the host for no orgs when the panel opens, nor when a section is opened or closed', () => {

            const panel = drawRecipe(loadRecipe());

            headerOf(orgSectionOf(panel)).dispatch('click');
            headerOf(treecipesSectionOf(panel)).dispatch('click');
            headerOf(treecipesSectionOf(panel)).dispatch('click');

            expect(commandsPosted(panel)).not.toContain('loadDataOrgs');

        });

        it('pins the org section to the top of the panel over the cards, on its own opaque light tint (#433), and pads a scrolled-to row below it (#364)', () => {

            const shellHtml = withCustomPropertyValues(RecipeCockpitShell.buildWebviewShellHtml('nonce'));
            const pinnedRule = shellHtml.split('\n').find(line => line.trim().startsWith('#cockpitOrgSection {'));

            expect(pinnedRule).toBeDefined();
            expect(pinnedRule).toContain('position: sticky;');
            expect(pinnedRule).toContain('top: 0;');
            expect(pinnedRule).toContain('background-color: var(--sdt-org-section);');
            // CARDS SCROLL UNDER IT, SO A TRANSLUCENT TINT WOULD LET THEM SHOW THROUGH
            expect(RECIPE_COCKPIT_PALETTE.orgSection).toMatch(/^#[0-9A-F]{6}$/);
            expect(RECIPE_COCKPIT_PALETTE.orgSection).not.toBe(RECIPE_COCKPIT_PALETTE.page);
            const zIndex = Number(/z-index: (\d+);/.exec(pinnedRule ?? '')?.[1]);
            // AN IN-PANEL CONFIRMATION (#349) IS THE ONE LAYER ABOVE IT: IT COVERS THE WHOLE COCKPIT
            const confirmOverlayZIndex = Number(/\.confirmOverlay \{[^}]*z-index: (\d+);/.exec(shellHtml)?.[1]);
            const otherZIndexes = (shellHtml.match(/z-index: \d+;/g) ?? []).map(rule => Number(/\d+/.exec(rule)?.[0])).filter(value => value !== zIndex && value !== confirmOverlayZIndex);
            expect(zIndex).toBeGreaterThan(Math.max(...otherZIndexes));
            expect(confirmOverlayZIndex).toBeGreaterThan(zIndex);
            expect(shellHtml).toContain(`html:has(#cockpitOrgSection) { scroll-padding-top: ${RECIPE_COCKPIT_PINNED_ORG_SECTION_SCROLL_PADDING}; }`);
            expect(shellHtml).not.toMatch(/\.(toolbar|helpSection|cockpitHeader)[^{]*\{[^}]*position: sticky/);

        });

        it('keeps the Treecipe dropdown, a card\'s header and its tab strip under the org section while a tab scrolls, each opaque and above the card (#753)', () => {

            const shellHtml = RecipeCockpitShell.buildWebviewShellHtml('nonce');
            const ruleOf = (selector: string): string => shellHtml.split('\n').find(line => line.trim().startsWith(selector + ' {')) ?? '';
            const blockOf = (selector: string): string => new RegExp(selector.replace('.', '\\.') + ' \\{[^}]*\\}').exec(shellHtml)?.[0] ?? '';
            const zIndexOf = (rule: string): number => Number(/z-index: (\d+);/.exec(rule)?.[1]);

            const orgRule = ruleOf('#cockpitOrgSection');
            const pickerRule = ruleOf('.treePicker');
            const headerRule = blockOf('.treeHeader');
            const tabsRule = ruleOf('.treeTabs');

            expect(pickerRule).toContain('position: sticky; top: 0;');
            expect(pickerRule).toContain('background-color: var(--sdt-page);');
            expect(headerRule).toContain('position: sticky;');
            expect(headerRule).toContain('top: 0;');
            expect(headerRule).toContain('background-color: var(--sdt-header);');
            expect(tabsRule).toContain('position: sticky; top: 0;');
            expect(tabsRule).toContain('background-color: var(--sdt-surface);');

            // TOP TO BOTTOM, EACH OVER THE NEXT, AND ALL OVER THE HIGHEST LAYER INSIDE A CARD
            const cardZIndexes = [zIndexOf(orgRule), zIndexOf(pickerRule), zIndexOf(headerRule), zIndexOf(tabsRule)];
            expect(cardZIndexes).toEqual([...cardZIndexes].sort((first, second) => second - first));
            expect(new Set(cardZIndexes).size).toBe(4);
            expect(zIndexOf(tabsRule)).toBeGreaterThan(2);

            // THE DROPDOWN STICKS FOR AS LONG AS THE CARDS SCROLL ONLY IF ITS CONTROLS DRAW NO BOX, AND A CARD'S BARS ONLY IF THE CARD IS NOT A SCROLL BOX
            expect(shellHtml).toContain('.treecipesControls { display: contents; }');
            expect(blockOf('.treeCard')).toContain('overflow: clip;');
            expect(blockOf('.treeCard')).not.toContain('overflow: hidden;');
            expect(shellHtml).toContain('html:has(.treePicker) { scroll-padding-top: var(--sdt-pinned-org-section-scroll-padding); }');
            // A BAR THE STACK HAS NO ROOM FOR SCROLLS AWAY, NEVER THE ORG SECTION; AND A MEASUREMENT NEVER MOVES THE PAGE
            expect(shellHtml).toContain('.treePicker.pinnedReleased, .treeHeader.pinnedReleased, .treeTabs.pinnedReleased { position: static; }');
            expect(shellHtml).not.toMatch(/#cockpitOrgSection\.pinnedReleased/);
            expect(shellHtml).toContain('html.pinnedMeasuring { overflow-anchor: none; }');

        });

        it('holds the shown card\'s tab strip and opens a tab clicked in it from that tab\'s top, and holds nothing where there is no layout (#753)', () => {

            const panel = drawRecipe(loadRecipe());
            const shownCard = panel.treeCards().find((cardElement: any) => !panel.isHidden(cardElement));
            const tabsElement = panel.findAll(shownCard, 'treeTabs')[0];
            const tabElements = panel.findAll(tabsElement, 'treeTab');

            // NO BAR HAS A BOX UNDER JEST, SO NOTHING IS MEASURED OR HELD UNTIL ONE IS GIVEN A PLACE
            panel.scrollTo(900);
            expect(panel.documentStyleProperties).toEqual({});
            expect(tabsElement.classList.contains('pinnedCompact')).toBeFalse();

            const tabsStyles: Record<string, string> = {};
            // THE STRIP RESTS 500px DOWN THE PAGE, AT THE TOP OF ITS CARD'S BODY, AND THE PAGE IS 900px DOWN
            Object.assign(tabsElement, {
                style: { setProperty: (propertyName: string, propertyValue: string) => { tabsStyles[propertyName] = propertyValue; }, removeProperty: (propertyName: string) => { delete tabsStyles[propertyName]; } },
                getClientRects: () => [{}],
                getBoundingClientRect: () => ({ height: 40 }),
                previousElementSibling: null,
                parentElement: { getClientRects: () => [{}], getBoundingClientRect: () => ({ top: 500 - 900 }), parentElement: null }
            });
            panel.scrollTo(900);

            expect(tabsElement.classList.contains('pinnedCompact')).toBeTrue();
            expect(tabsStyles).toEqual({ top: '0px' });
            expect(panel.documentStyleProperties).toEqual({ 'scroll-padding-top': '48px' });

            const scrollToCallCount = panel.scrollToCalls.length;
            tabElements[1].dispatch('click');

            expect(tabElements[1].attributes['aria-selected']).toBe('true');
            expect(panel.scrollToCalls.slice(scrollToCallCount)).toEqual([500]);

            // ANOTHER TREECIPE CHOSEN IN THE DROPDOWN: THE CARD NOW HIDDEN GIVES UP ITS HELD STRIP AT ONCE, WITH NO SCROLL TO PROMPT IT
            panel.scrollTo(900);
            expect(tabsElement.classList.contains('pinnedCompact')).toBeTrue();
            const pickerSelect = panel.findAll(panel.cockpitBodyElement, 'treePickerSelect')[0];
            const otherOption = pickerSelect.children.find((optionElement: any) => !optionElement.selected && optionElement.value !== pickerSelect.value);
            pickerSelect.value = otherOption.value;
            pickerSelect.dispatch('change');

            expect(panel.isHidden(shownCard)).toBeTrue();
            expect(tabsElement.classList.contains('pinnedCompact')).toBeFalse();
            expect(tabsStyles['margin-bottom']).toBeUndefined();

        });

        it('shrinks a held bar and gives the height back under it, so nothing below moves (#753)', () => {

            const shellHtml = RecipeCockpitShell.buildWebviewShellHtml('nonce');

            expect(shellHtml).toContain('#cockpitOrgSection.pinnedCompact > .cockpitSectionHeader { display: none; }');
            expect(shellHtml).toContain('.treeHeader.pinnedCompact { min-height: 0; padding: 0.25rem 1rem; }');
            // A BAR'S OFFSET AND SLACK ARE WRITTEN ON THE BAR: A CUSTOM PROPERTY ON <html> WOULD RESTYLE THE WHOLE DOCUMENT AT EVERY CHANGE
            expect(shellHtml).not.toMatch(/--sdt-pinned-\w+-(?:top|slack)/);
            expect(shellHtml).toContain('.treeHeader.pinnedCompact .treeFolder, .treeHeader.pinnedCompact .treeCustomCopyOf { display: none; }');

            // EVERY CONTROL STAYS: NOTHING BUT THE SECTION TITLE AND A CARD'S SECONDARY TEXT IS HIDDEN
            const hiddenWhenCompact = shellHtml.split('\n').filter(line => line.includes('.pinnedCompact') && line.includes('display: none'));
            expect(hiddenWhenCompact).toHaveLength(2);

            // THE COMPACT RULES NAME NO COLOUR OF THEIR OWN
            shellHtml.split('\n').filter(line => line.includes('.pinnedCompact')).forEach(rule => {
                expect(rule).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
                expect(rule).not.toContain('--vscode-');
            });

        });

        it('styles the sections only from the palette', () => {

            const shellHtml = RecipeCockpitShell.buildWebviewShellHtml('nonce');
            const sectionRules = shellHtml.split('\n').filter(line => /cockpitSection|cockpitOrgSectionBody/.test(line) && line.includes('{'));

            expect(sectionRules.length).toBeGreaterThan(0);
            sectionRules.forEach(rule => {
                expect(rule).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
                expect(rule).not.toContain('--vscode-');
            });

        });

    });

    describe('the place', () => {

        it('saves neither fold with the place, whatever the reader clicked (#364)', () => {

            jest.useFakeTimers();
            try {

                const panel = drawRecipe(loadRecipe());
                headerOf(treecipesSectionOf(panel)).dispatch('click');
                headerOf(orgSectionOf(panel)).dispatch('click');
                panel.expandAllTrees();

                expect(panel.savedState()).not.toHaveProperty('isTreecipesSectionCollapsed');
                expect(panel.savedState()).not.toHaveProperty('isOrgSectionCollapsed');
                panel.postedHostMessages.filter((hostMessage: any) => hostMessage.command === 'savePlace').forEach((hostMessage: any) => {
                    expect(hostMessage.place).not.toHaveProperty('isTreecipesSectionCollapsed');
                    expect(hostMessage.place).not.toHaveProperty('isOrgSectionCollapsed');
                });

            } finally {
                jest.useRealTimers();
            }

        });

        it('reads a place saved before the sections as both open', () => {

            const panel = drawRecipe(loadRecipe(), { savedState: savedPlace({}) });

            expectOrgSectionAlwaysOpen(panel);
            expectTreecipesSectionAlwaysOpen(panel);

        });

        it('opens both sections for a place saved by 3.98.0+ with either folded, whatever the value (#355, #364)', () => {

            [true, 'yes', 1, false].forEach(collapsedValue => {
                const panel = drawRecipe(loadRecipe(), { savedState: savedPlace({ isOrgSectionCollapsed: collapsedValue, isTreecipesSectionCollapsed: collapsedValue }) });

                expectOrgSectionAlwaysOpen(panel);
                expectTreecipesSectionAlwaysOpen(panel);
                expect(commandsPosted(panel)).not.toContain('renderFailed');
                expect(panel.savedState() ?? {}).not.toHaveProperty('isTreecipesSectionCollapsed');
            });

        });

        it('keeps both sections open across a reload of the same run in the same document', () => {

            const panel = drawRecipe(loadRecipe());
            headerOf(treecipesSectionOf(panel)).dispatch('click');

            panel.postToPanel({ command: 'recipeData', recipe: loadRecipe(), renderSequence: 2 });

            expectTreecipesSectionAlwaysOpen(panel);
            expectOrgSectionAlwaysOpen(panel);

        });

        it('drops isTreecipesSectionCollapsed and isOrgSectionCollapsed on the host, and the place version did not change', () => {

            [true, 'yes', 1].forEach(collapsedValue => {
                const normalized = RecipeCockpitPanelPlace.normalize(savedPlace({ isOrgSectionCollapsed: collapsedValue, isTreecipesSectionCollapsed: collapsedValue }));
                expect(normalized).not.toBeUndefined();
                expect(normalized).not.toHaveProperty('isOrgSectionCollapsed');
                expect(normalized).not.toHaveProperty('isTreecipesSectionCollapsed');
            });
            expect(RECIPE_COCKPIT_PANEL_PLACE_VERSION).toBe(2);

        });

        it('opens a focused card for a place saved with the Treecipes section folded', () => {

            const panel = drawRecipe(loadRecipe(), { savedState: savedPlace({ isTreecipesSectionCollapsed: true, isOrgSectionCollapsed: true }) }, { treeKey: LEAD_TREE_KEY, tab: 'treecipe' });
            const leadCard = panel.treeCards().find((treeCard: any) => panel.findAll(treeCard, 'treeFolder')[0]?.textContent === LEAD_TREE_KEY);

            expectTreecipesSectionAlwaysOpen(panel);
            expectOrgSectionAlwaysOpen(panel);
            expect(panel.isHidden(panel.findAll(leadCard, 'treeBody')[0])).toBeFalse();
            expect(panel.savedState()).not.toHaveProperty('isTreecipesSectionCollapsed');

        });

    });

});

function sectionsOf(panel: Panel) {
    return panel.findAll(panel.cockpitBodyElement, 'cockpitSection');
}
