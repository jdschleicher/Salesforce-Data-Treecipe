import * as matchers from 'jest-extended';
expect.extend(matchers);

jest.mock('vscode', () => ({
    window: { createWebviewPanel: jest.fn(), withProgress: jest.fn(), showWarningMessage: jest.fn() },
    commands: { executeCommand: jest.fn() },
    env: { openExternal: jest.fn() },
    ViewColumn: { One: 1 },
    ProgressLocation: { Notification: 15 },
    Uri: { file: (filePath: string) => ({ scheme: 'file', fsPath: filePath }), parse: (uriText: string) => ({ parsedFrom: uriText }) }
}), { virtual: true });

import { VSCodeWorkspaceService } from '../../VSCodeWorkspace/VSCodeWorkspaceService';
import { RECIPE_COCKPIT_FEATURE_FLAGS_VERSION } from '../RecipeCockpitFeatureFlags';
import {
    RECIPE_COCKPIT_FEATURE_FLAGS_NOT_SAVED_MESSAGE,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_BUTTON,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_SUMMARY,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_TITLE,
    RECIPE_COCKPIT_FEATURE_FLAGS_RESET_NEEDS_LOAD_MESSAGE
} from '../RecipeCockpitFeatureFlagsConstants';
import {
    IRecipeCockpitHubForFeatureFlags,
    RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY,
    RecipeCockpitFeatureFlagsHost
} from '../RecipeCockpitFeatureFlagsHost';
import { RecipeCockpitService } from '../RecipeCockpitService';
import { IRecipeCockpitWorkspaceState } from '../RecipeCockpitViewModel';

/*
    #867: the Feature Flags page's host half. A toggle names a flag by its index in the registry; the
    choice is kept in global state, and what is posted back is always what the store holds.
*/
describe('RecipeCockpitFeatureFlagsHost (#867)', () => {

    const cockpitPanel = {} as any;
    let storedValues: Map<string, unknown>;
    let globalState: IRecipeCockpitWorkspaceState;
    let warningSpy: jest.SpyInstance;

    const buildHub = (hubOverrides: Partial<IRecipeCockpitHubForFeatureFlags> = {}) => {
        const confirmInPanel = jest.fn().mockResolvedValue(RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_BUTTON);
        const postToPanel = jest.fn();
        const hub: IRecipeCockpitHubForFeatureFlags = {
            confirmInPanel: confirmInPanel,
            postToPanel: postToPanel,
            recipeCockpitGlobalState: globalState,
            recipeCockpitPanelState: { ...RecipeCockpitService.buildInitialPanelState(''), recipeDataMessage: { command: 'recipeData', renderSequence: 1 } as any, acknowledgedRenderSequence: 1 },
            ...hubOverrides
        };
        return { hub, confirmInPanel, postToPanel };
    };

    beforeEach(() => {
        storedValues = new Map();
        globalState = {
            get: <T>(key: string) => storedValues.get(key) as T | undefined,
            update: (key: string, value: unknown) => {
                if ( value === undefined ) { storedValues.delete(key); } else { storedValues.set(key, value); }
                return Promise.resolve();
            }
        };
        warningSpy = jest.spyOn(VSCodeWorkspaceService, 'showWarningMessage').mockImplementation(() => undefined);
    });

    describe('routePanelMessage', () => {

        test('routes a toggle that names a flag of the registry and a boolean', () => {

            expect(RecipeCockpitFeatureFlagsHost.routePanelMessage({ command: 'setFeatureFlag', flagIndex: 0, isEnabled: true }))
                .toEqual({ kind: 'setFeatureFlag', flagIndex: 0, isEnabled: true });

        });

        test.each([
            ['an index past the registry', { flagIndex: 1, isEnabled: true }],
            ['a negative index', { flagIndex: -1, isEnabled: true }],
            ['a flag id in place of an index', { flagIndex: 'showFeatureFlagIds', isEnabled: true }],
            ['a fraction', { flagIndex: 0.5, isEnabled: true }],
            ['a value that is not a boolean', { flagIndex: 0, isEnabled: 'true' }],
            ['no value', { flagIndex: 0 }]
        ])('routes nothing for a toggle with %s', (_description, payload) => {

            expect(RecipeCockpitFeatureFlagsHost.routePanelMessage({ command: 'setFeatureFlag', ...payload })).toBeUndefined();

        });

        test('routes a reset, reading nothing else the message carries', () => {

            expect(RecipeCockpitFeatureFlagsHost.routePanelMessage({ command: 'resetFeatureFlags', flagIndex: 7 })).toEqual({ kind: 'resetFeatureFlags' });

        });

        test('is reached through the hub\'s router before any model is on screen', () => {

            expect(RecipeCockpitService.routePanelMessage({ command: 'setFeatureFlag', flagIndex: 0, isEnabled: true }, RecipeCockpitService.buildInitialPanelState('')))
                .toEqual({ kind: 'setFeatureFlag', flagIndex: 0, isEnabled: true });

        });

    });

    describe('a toggle', () => {

        test('saves the choice by flag id in global state and posts every flag\'s value', async () => {

            const { hub, confirmInPanel, postToPanel } = buildHub();

            await RecipeCockpitFeatureFlagsHost.executePanelAction(hub, cockpitPanel, { kind: 'setFeatureFlag', flagIndex: 0, isEnabled: true });

            expect(storedValues.get(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY)).toEqual({ version: RECIPE_COCKPIT_FEATURE_FLAGS_VERSION, enabledByFlagId: { showFeatureFlagIds: true } });
            expect(postToPanel.mock.calls).toEqual([[cockpitPanel, { command: 'featureFlags', enabledByIndex: [true] }]]);
            expect(RecipeCockpitFeatureFlagsHost.isEnabled(globalState, 'showFeatureFlagIds')).toBe(true);
            expect(warningSpy).not.toHaveBeenCalled();

        });

        test('given the write is rejected, warns once and posts what is still stored', async () => {

            const { hub, confirmInPanel, postToPanel } = buildHub({ recipeCockpitGlobalState: { get: globalState.get, update: () => Promise.reject(new Error('disk full')) } });

            await RecipeCockpitFeatureFlagsHost.executePanelAction(hub, cockpitPanel, { kind: 'setFeatureFlag', flagIndex: 0, isEnabled: true });

            expect(warningSpy.mock.calls).toEqual([[RECIPE_COCKPIT_FEATURE_FLAGS_NOT_SAVED_MESSAGE]]);
            expect(postToPanel.mock.calls).toEqual([[cockpitPanel, { command: 'featureFlags', enabledByIndex: [false] }]]);

        });

        test('given the cockpit was opened with no global state, warns and posts every default', async () => {

            const { hub, confirmInPanel, postToPanel } = buildHub({ recipeCockpitGlobalState: undefined });

            await RecipeCockpitFeatureFlagsHost.executePanelAction(hub, cockpitPanel, { kind: 'setFeatureFlag', flagIndex: 0, isEnabled: true });

            expect(warningSpy.mock.calls).toEqual([[RECIPE_COCKPIT_FEATURE_FLAGS_NOT_SAVED_MESSAGE]]);
            expect(postToPanel.mock.calls).toEqual([[cockpitPanel, { command: 'featureFlags', enabledByIndex: [false] }]]);

        });

    });

    describe('reset all to defaults', () => {

        beforeEach(() => {
            storedValues.set(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY, { version: RECIPE_COCKPIT_FEATURE_FLAGS_VERSION, enabledByFlagId: { showFeatureFlagIds: true } });
        });

        test('asks in the panel, then forgets every choice and posts the defaults', async () => {

            const { hub, confirmInPanel, postToPanel } = buildHub();

            await RecipeCockpitFeatureFlagsHost.executePanelAction(hub, cockpitPanel, { kind: 'resetFeatureFlags' });

            expect(confirmInPanel.mock.calls).toEqual([[RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_TITLE, { summary: [RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_SUMMARY] }, RECIPE_COCKPIT_FEATURE_FLAGS_RESET_CONFIRM_BUTTON]]);
            expect(storedValues.has(RECIPE_COCKPIT_FEATURE_FLAGS_STATE_KEY)).toBe(false);
            expect(postToPanel.mock.calls).toEqual([[cockpitPanel, { command: 'featureFlags', enabledByIndex: [false] }]]);

        });

        test('given Cancel, changes nothing and posts nothing', async () => {

            const { hub, confirmInPanel, postToPanel } = buildHub();
            confirmInPanel.mockResolvedValue(undefined);

            await RecipeCockpitFeatureFlagsHost.executePanelAction(hub, cockpitPanel, { kind: 'resetFeatureFlags' });

            expect(RecipeCockpitFeatureFlagsHost.isEnabled(globalState, 'showFeatureFlagIds')).toBe(true);
            expect(postToPanel).not.toHaveBeenCalled();

        });

        test('given no model is loaded to ask over, says why and changes nothing', async () => {

            const { hub, confirmInPanel, postToPanel } = buildHub({ recipeCockpitPanelState: RecipeCockpitService.buildInitialPanelState('') });

            await RecipeCockpitFeatureFlagsHost.executePanelAction(hub, cockpitPanel, { kind: 'resetFeatureFlags' });

            expect(warningSpy.mock.calls).toEqual([[RECIPE_COCKPIT_FEATURE_FLAGS_RESET_NEEDS_LOAD_MESSAGE]]);
            expect(confirmInPanel).not.toHaveBeenCalled();
            expect(RecipeCockpitFeatureFlagsHost.isEnabled(globalState, 'showFeatureFlagIds')).toBe(true);

        });

        test.each([
            ['the panel has not drawn the loaded model yet', 1, null],
            ['the panel drew an earlier model', 2, 1]
        ])('given %s, says why and asks nothing, since the confirmation would be answered Cancel unseen', async (_description, renderSequence, acknowledgedRenderSequence) => {

            const { hub, confirmInPanel } = buildHub({
                recipeCockpitPanelState: {
                    ...RecipeCockpitService.buildInitialPanelState(''),
                    recipeDataMessage: { command: 'recipeData', renderSequence: renderSequence } as any,
                    acknowledgedRenderSequence: acknowledgedRenderSequence
                }
            });

            await RecipeCockpitFeatureFlagsHost.executePanelAction(hub, cockpitPanel, { kind: 'resetFeatureFlags' });

            expect(warningSpy.mock.calls).toEqual([[RECIPE_COCKPIT_FEATURE_FLAGS_RESET_NEEDS_LOAD_MESSAGE]]);
            expect(confirmInPanel).not.toHaveBeenCalled();
            expect(RecipeCockpitFeatureFlagsHost.isEnabled(globalState, 'showFeatureFlagIds')).toBe(true);

        });

    });

    describe('reading the store', () => {

        test('given a store that throws, every flag is its default', () => {

            const throwingState: IRecipeCockpitWorkspaceState = { get: () => { throw new Error('unreadable'); }, update: () => Promise.resolve() };

            expect(RecipeCockpitFeatureFlagsHost.isEnabled(throwingState, 'showFeatureFlagIds')).toBe(false);
            expect(RecipeCockpitFeatureFlagsHost.isEnabled(undefined, 'showFeatureFlagIds')).toBe(false);

        });

    });

});
