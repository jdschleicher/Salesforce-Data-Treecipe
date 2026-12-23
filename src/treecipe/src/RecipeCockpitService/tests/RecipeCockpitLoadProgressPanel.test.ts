jest.mock('vscode', () => ({}), { virtual: true });

import * as path from 'path';
import {
    RECIPE_COCKPIT_LOAD_NOT_DRAWN_MESSAGE,
    RECIPE_COCKPIT_LOAD_NOTES,
    RECIPE_COCKPIT_LOAD_RING_LABEL,
    RECIPE_COCKPIT_LOAD_STEPS
} from '../RecipeCockpitLoadProgressConstants';
import { RecipeCockpitModelBuild } from '../RecipeCockpitModelBuild';
import { RECIPE_COCKPIT_PENDING_ACKNOWLEDGEMENT, RecipeCockpitShell } from '../RecipeCockpitShell';
import { runPanelScript } from './RecipeCockpitPanelHarness';

// THE LOADING SECTION (#836) AS THE READER MEETS IT, FROM THE MESSAGES THE HOST POSTS
const WORKSPACE_ROOT = path.join(__dirname, 'mocks', 'treeWorkspace');

type Panel = ReturnType<typeof runPanelScript>;

describe('the panel\'s loading section (#836)', () => {

    const drawRun = (panel: Panel, renderSequence = 1) => panel.postToPanel({ command: 'recipeData', recipe: RecipeCockpitModelBuild.buildRecipeViewModel(WORKSPACE_ROOT), renderSequence: renderSequence });
    const drawnPanel = () => {
        const panel = runPanelScript();
        drawRun(panel);
        return panel;
    };
    const switchStep = (overrides = {}) => ({ command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.readingObjectsWrapper, loadKind: 'switch', runLabel: 'Sep 1', ...overrides });
    const ringOf = (panel: Panel) => panel.findAll(panel.loadStatusElement, 'loadProgressRing')[0];
    const elementOf = (panel: Panel, className: string) => panel.findAll(panel.cockpitBodyElement, className)[0];
    const isUnderInert = (element: any) => {
        for ( let current = element; current; current = current.parentNode ) {
            if ( current.attributes.inert !== undefined ) { return true; }
        }
        return false;
    };
    const expectRunUsable = (panel: Panel) => {
        expect(panel.findAll(panel.cockpitBodyElement, 'runBeingReplaced')).toEqual([]);
        expect(isUnderInert(panel.treeCards()[0])).toBe(false);
        expect(panel.cockpitBodyElement.attributes['aria-busy']).toBeUndefined();
    };

    it('turns its ring from the first moment, before the host has answered', () => {

        const panel = runPanelScript();

        expect(panel.isHidden(ringOf(panel))).toBe(false);
        expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_PENDING_ACKNOWLEDGEMENT]);
        expect(ringOf(panel).attributes).toMatchObject({ 'role': 'progressbar', 'aria-label': RECIPE_COCKPIT_LOAD_RING_LABEL, 'aria-busy': 'true' });
        expect(panel.findAll(panel.loadStatusElement, 'loadProgressStatus')[0].attributes.role).toBe('status');

    });

    it('shows each step on a first open, its count only where the host knows it, and what can be done meanwhile', () => {

        const panel = runPanelScript();
        const ringElement = ringOf(panel);

        panel.postToPanel({ command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.readingObjectsWrapper, loadKind: 'open', runLabel: 'Sep 1' });
        expect(panel.loadStatusText()).toEqual(['Opening Sep 1. Reading the objects wrapper', RECIPE_COCKPIT_LOAD_NOTES.open]);
        expect(ringElement.attributes).not.toHaveProperty('aria-valuenow');

        panel.postToPanel({ command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.readingRecipes, loadKind: 'open', runLabel: 'Sep 1', doneCount: 12, totalCount: 40 });
        expect(panel.loadStatusText()).toEqual(['Opening Sep 1. Reading recipes', ', 12 of 40', RECIPE_COCKPIT_LOAD_NOTES.open]);
        expect(ringElement.attributes).toMatchObject({ 'aria-valuenow': '12', 'aria-valuemax': '40' });

        panel.postToPanel({ command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.drawing, loadKind: 'open' });
        expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_LOAD_STEPS.drawing, RECIPE_COCKPIT_LOAD_NOTES.open]);
        expect(ringElement.attributes).not.toHaveProperty('aria-valuenow');
        // THE SAME RING ALL THE WAY: ONE BUILT AGAIN WOULD JUMP BACK TO ITS START
        expect(ringOf(panel)).toBe(ringElement);

        drawRun(panel);
        expect(panel.isHidden(panel.loadStatusElement)).toBe(true);

    });

    it('dims the run being replaced and lets nothing in it be clicked, except the run picker and the help', () => {

        const panel = drawnPanel();

        panel.postToPanel(switchStep());
        panel.postToPanel(switchStep({ message: RECIPE_COCKPIT_LOAD_STEPS.readingLayoutsAndRules }));

        expect(panel.loadStatusText()).toEqual(['Opening Sep 1. Reading page layouts and validation rules', RECIPE_COCKPIT_LOAD_NOTES.switch]);
        expect(isUnderInert(panel.treeCards()[0])).toBe(true);
        expect(isUnderInert(elementOf(panel, 'dataOrgPicker') ?? elementOf(panel, 'cockpitSection'))).toBe(true);
        expect(isUnderInert(elementOf(panel, 'runSelect'))).toBe(false);
        expect(isUnderInert(elementOf(panel, 'helpSection'))).toBe(false);
        expect(panel.cockpitBodyElement.attributes['aria-busy']).toBe('true');

        drawRun(panel, 2);
        expectRunUsable(panel);

    });

    it('names the run chosen last when another is chosen during a load', () => {

        const panel = drawnPanel();

        panel.postToPanel(switchStep());
        panel.postToPanel(switchStep({ message: RECIPE_COCKPIT_LOAD_STEPS.findingRuns, runLabel: 'Aug 2' }));

        expect(panel.loadStatusText()[0]).toBe('Opening Aug 2. Finding generated recipe runs');
        expect(isUnderInert(panel.treeCards()[0])).toBe(true);

    });

    it('leaves the cards alone while the run on screen is read again, and frees them when it is chosen back', () => {

        const panel = drawnPanel();

        panel.postToPanel(switchStep());
        panel.postToPanel({ command: 'loadPhase', message: RECIPE_COCKPIT_LOAD_STEPS.rereadingRun, loadKind: 'reload' });

        expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_LOAD_STEPS.rereadingRun]);
        expectRunUsable(panel);

    });

    it.each([
        ['a step with no name', { command: 'loadPhase', message: '' }],
        ['a switch whose reset was not saved', { command: 'runSwitchCancelled' }]
    ])('ends on %s, giving the run back', (_ending, endingMessage) => {

        const panel = drawnPanel();
        panel.postToPanel(switchStep());

        panel.postToPanel(endingMessage);

        expect(panel.isHidden(panel.loadStatusElement)).toBe(true);
        expectRunUsable(panel);

    });

    it('stops its ring on a failure, says what the host said and gives the run back; the next load turns it again', () => {

        const panel = drawnPanel();
        panel.postToPanel(switchStep({ doneCount: 2, totalCount: 3 }));

        panel.postToPanel({ command: 'loadFailed', message: 'It failed. Choose another run.' });

        expect(panel.isHidden(ringOf(panel))).toBe(true);
        expect(panel.loadStatusText()).toEqual(['It failed. Choose another run.']);
        expect(panel.loadStatusElement.classList.contains('failed')).toBe(true);
        expectRunUsable(panel);

        panel.postToPanel(switchStep());
        expect(panel.isHidden(ringOf(panel))).toBe(false);
        expect(panel.loadStatusElement.classList.contains('failed')).toBe(false);

    });

    it('stops its ring when the model cannot be drawn', () => {

        const panel = drawnPanel();
        panel.postToPanel(switchStep());

        panel.postToPanel({ command: 'recipeData', recipe: { ...RecipeCockpitModelBuild.buildRecipeViewModel(WORKSPACE_ROOT), notices: null }, renderSequence: 2 });

        expect(panel.isHidden(ringOf(panel))).toBe(true);
        expect(panel.loadStatusText()).toEqual([RECIPE_COCKPIT_LOAD_NOT_DRAWN_MESSAGE]);
        expect(panel.cockpitBodyElement.attributes['aria-busy']).toBeUndefined();

    });

    it('turns by CSS alone on a layer of its own, stands still under reduced motion, and takes its colours from the palette', () => {

        const shellHtml = RecipeCockpitShell.buildWebviewShellHtml('nonce');

        expect(shellHtml).toMatch(/\.loadProgressRing \{[^}]*will-change: transform/);
        expect(shellHtml).toMatch(/\.dataOrgSpinner \{[^}]*animation: sdtSpin/);
        expect(shellHtml).toMatch(/prefers-reduced-motion: reduce\) \{\s*\*, \*::before, \*::after \{[^}]*animation: none !important/);
        const loadProgressRules = shellHtml.match(/\.(loadProgress|runBeingReplaced)[^{]*\{[^}]*\}/g) ?? [];
        expect(loadProgressRules.length).toBeGreaterThan(4);
        loadProgressRules.filter(rule => rule.includes('color')).forEach(rule => expect(rule).toMatch(/color: var\(--sdt-(text|removed)\)/));

    });

});
