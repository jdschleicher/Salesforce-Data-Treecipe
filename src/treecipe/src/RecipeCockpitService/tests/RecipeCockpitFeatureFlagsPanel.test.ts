import { RECIPE_COCKPIT_FEATURE_FLAGS } from '../RecipeCockpitFeatureFlags';
import {
    RECIPE_COCKPIT_FEATURE_FLAGS_BACK_LABEL,
    RECIPE_COCKPIT_FEATURE_FLAGS_DEFAULT_OFF_NOTE,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_LABEL
} from '../RecipeCockpitFeatureFlagsConstants';
import { RecipeCockpitShell } from '../RecipeCockpitShell';
import { runPanelScript } from './RecipeCockpitPanelHarness';

/*
    #867: the FF button and the Feature Flags page, as the real panel script draws them. The page
    is beside the body and shown in its place; what it draws is always what the host last posted.
*/
describe('Recipe Cockpit Feature Flags page (#867)', () => {

    const SAMPLE_FLAG = RECIPE_COCKPIT_FEATURE_FLAGS[0];

    const openPanel = () => {
        const panel = runPanelScript();
        const buttonElement = panel.findAll(panel.cockpitMetaElement, 'featureFlagsToggle')[0];
        const pageElement = panel.cockpitFeatureFlagsElement;
        return {
            panel,
            buttonElement,
            pageElement,
            rowElements: () => panel.findAll(pageElement, 'featureFlagRow'),
            switchElements: () => panel.findAll(pageElement, 'featureFlagSwitch'),
            resetElement: () => panel.findAll(pageElement, 'featureFlagsReset')[0],
            backElement: () => panel.findAll(pageElement, 'featureFlagsBack')[0]
        };
    };

    describe('the FF button', () => {

        test('is drawn first at the top right, before CHANGELOG and ?, reading FF− and naming how many flags are on, before the host has answered', () => {

            const { panel, buttonElement } = openPanel();

            expect(panel.cockpitMetaElement.children[0]).toBe(buttonElement);
            expect(buttonElement.textContent).toBe('FF\u2212');
            expect(buttonElement.attributes).toMatchObject({ 'aria-label': 'Feature flags, 0 of 1 on', 'title': 'Feature flags, 0 of 1 on', 'aria-expanded': 'false', 'aria-controls': 'cockpitFeatureFlags' });

        });

        test('reads FF+ once the host says a flag is on', () => {

            const { panel, buttonElement } = openPanel();

            panel.postToPanel({ command: 'featureFlags', enabledByIndex: [true] });

            expect(buttonElement.textContent).toBe('FF+');
            expect(buttonElement.attributes['aria-label']).toBe('Feature flags, 1 of 1 on');

        });

        test('opens the page in place of the body, and closes it again', () => {

            const { panel, buttonElement, pageElement, backElement } = openPanel();

            expect(panel.isHidden(pageElement)).toBe(true);

            buttonElement.dispatch('click');

            expect(panel.isHidden(pageElement)).toBe(false);
            expect(panel.isHidden(panel.cockpitBodyElement)).toBe(true);
            expect(buttonElement.attributes['aria-expanded']).toBe('true');
            expect(panel.activeElement()).toBe(backElement());

            buttonElement.dispatch('click');

            expect(panel.isHidden(pageElement)).toBe(true);
            expect(panel.isHidden(panel.cockpitBodyElement)).toBe(false);
            expect(buttonElement.attributes['aria-expanded']).toBe('false');

        });

    });

    describe('the page', () => {

        test('draws one two-line row per flag: its label and switch, then its description and default', () => {

            const { panel, rowElements, switchElements, backElement, resetElement } = openPanel();
            const [primaryElement, detailElement] = rowElements()[0].children;

            expect(rowElements()).toHaveLength(RECIPE_COCKPIT_FEATURE_FLAGS.length);
            expect(rowElements()[0].classList.contains('sdtRowHeader')).toBe(true);
            expect(primaryElement.classList.contains('sdtRowHeaderPrimary')).toBe(true);
            expect(detailElement.classList.contains('sdtRowHeaderDetail')).toBe(true);
            expect(primaryElement.children.map((element: any) => element.textContent)).toEqual([SAMPLE_FLAG.label, 'Off']);
            expect(detailElement.children.map((element: any) => element.textContent)).toEqual([SAMPLE_FLAG.description, RECIPE_COCKPIT_FEATURE_FLAGS_DEFAULT_OFF_NOTE]);
            expect(switchElements()[0].attributes).toMatchObject({ 'role': 'switch', 'aria-checked': 'false', 'aria-label': SAMPLE_FLAG.label });
            expect(backElement().textContent).toBe(RECIPE_COCKPIT_FEATURE_FLAGS_BACK_LABEL);
            expect(resetElement().textContent).toBe(RECIPE_COCKPIT_FEATURE_FLAGS_RESET_LABEL);
            expect(panel.cockpitFeatureFlagsElement.attributes).toMatchObject({ 'role': 'region', 'aria-label': 'Feature flags' });

        });

        test('a switch posts the flag\'s index and the value wanted, and draws nothing until the host answers', () => {

            const { panel, switchElements } = openPanel();
            panel.postedHostMessages.length = 0;

            switchElements()[0].dispatch('click');

            expect(panel.postedHostMessages).toEqual([{ command: 'setFeatureFlag', flagIndex: 0, isEnabled: true }]);
            expect(switchElements()[0].textContent).toBe('Off');

        });

        test('the host\'s answer turns the switch on, puts focus back on it, and the sample flag shows each flag\'s id', () => {

            const { panel, rowElements, switchElements } = openPanel();

            switchElements()[0].dispatch('click');
            panel.postToPanel({ command: 'featureFlags', enabledByIndex: [true] });

            expect(switchElements()[0].textContent).toBe('On');
            expect(switchElements()[0].attributes['aria-checked']).toBe('true');
            expect(panel.activeElement()).toBe(switchElements()[0]);
            expect(rowElements()[0].children[1].children.at(-1).textContent).toBe('Id: ' + SAMPLE_FLAG.flagId);

            panel.postedHostMessages.length = 0;
            switchElements()[0].dispatch('click');

            expect(panel.postedHostMessages).toEqual([{ command: 'setFeatureFlag', flagIndex: 0, isEnabled: false }]);

        });

        test('"Reset all to defaults" is disabled while every flag is its default, and posts the command alone otherwise', () => {

            const { panel, resetElement } = openPanel();
            panel.postedHostMessages.length = 0;

            expect(resetElement().disabled).toBe(true);
            resetElement().dispatch('click');
            expect(panel.postedHostMessages).toEqual([]);

            panel.postToPanel({ command: 'featureFlags', enabledByIndex: [true] });

            expect(resetElement().disabled).toBe(false);
            resetElement().dispatch('click');
            expect(panel.postedHostMessages).toEqual([{ command: 'resetFeatureFlags' }]);

        });

        test('a reset the host carried out disables the button, so focus moves to Back; a toggle\'s answer leaves focus alone', () => {

            const { panel, resetElement, backElement, switchElements } = openPanel();
            panel.postToPanel({ command: 'featureFlags', enabledByIndex: [true] });

            resetElement().dispatch('click');
            resetElement().focus();
            panel.postToPanel({ command: 'featureFlags', enabledByIndex: [false] });

            expect(resetElement().disabled).toBe(true);
            expect(panel.activeElement()).toBe(backElement());

            switchElements()[0].dispatch('click');
            panel.postToPanel({ command: 'featureFlags', enabledByIndex: [false] });

            expect(panel.activeElement()).toBe(switchElements()[0]);

        });

        test.each([
            ['no values', {}],
            ['values that are not booleans', { enabledByIndex: ['true'] }],
            ['a value for a flag that does not exist', { enabledByIndex: [true, true] }]
        ])('given a message with %s, draws every flag at its default', (_description, payload) => {

            const { panel, buttonElement, switchElements } = openPanel();
            panel.postToPanel({ command: 'featureFlags', enabledByIndex: [true] });

            panel.postToPanel({ command: 'featureFlags', ...payload });

            expect(switchElements()[0].textContent).toBe('Off');
            expect(buttonElement.textContent).toBe('FF\u2212');

        });

        test('Back and Escape show the body again, where it was scrolled, and hand focus to the FF button', () => {

            const { panel, buttonElement, pageElement, backElement } = openPanel();

            panel.scrollTo(240);
            buttonElement.dispatch('click');
            expect(panel.scrollToCalls.at(-1)).toBe(0);

            backElement().dispatch('click');

            expect(panel.isHidden(pageElement)).toBe(true);
            expect(panel.isHidden(panel.cockpitBodyElement)).toBe(false);
            expect(panel.scrollToCalls.at(-1)).toBe(240);
            expect(panel.activeElement()).toBe(buttonElement);

            buttonElement.dispatch('click');
            backElement().dispatch('keydown', { key: 'Escape' });

            expect(panel.isHidden(pageElement)).toBe(true);

        });

    });

    describe('the shell', () => {

        const shellHtml = RecipeCockpitShell.buildWebviewShellHtml('testNonce');

        test('holds the page hidden beside the body, so no render of the body replaces it', () => {
            expect(shellHtml).toContain('<div id="cockpitFeatureFlags" class="featureFlagsPage hidden"></div>\n<div id="cockpitBody"></div>');
        });

        test('styles the page only from the palette', () => {

            const pageStyles = shellHtml.substring(shellHtml.indexOf('.cockpitMeta .featureFlagsToggle {'), shellHtml.indexOf('.featureFlagSwitch.sdtButton[aria-checked="true"]'));

            expect(pageStyles).toContain('.featureFlagsPage {');
            expect(pageStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);

        });

    });

});
