import * as fs from 'fs';
import * as path from 'path';

import { SalesforceApiName } from '../../SalesforceApiName/SalesforceApiName';
import {
    RECIPE_COCKPIT_FEATURE_FLAGS,
    RECIPE_COCKPIT_FEATURE_FLAGS_VERSION,
    RecipeCockpitFeatureFlags
} from '../RecipeCockpitFeatureFlags';

/*
    #867: the registry of feature flags, and the two places an untrusted value is read into it: what
    global state kept, and what the host posted to the panel.
*/
describe('RecipeCockpitFeatureFlags (#867)', () => {

    const stored = (enabledByFlagId: unknown) => ({ version: RECIPE_COCKPIT_FEATURE_FLAGS_VERSION, enabledByFlagId: enabledByFlagId });

    describe('the registry', () => {

        test('gives every flag an id of its own that is a plain name, a label and a description', () => {

            const flagIds = RECIPE_COCKPIT_FEATURE_FLAGS.map(featureFlag => featureFlag.flagId);

            expect(new Set(flagIds).size).toBe(flagIds.length);
            flagIds.forEach(flagId => expect(SalesforceApiName.isApiName(flagId)).toBe(true));
            RECIPE_COCKPIT_FEATURE_FLAGS.forEach(featureFlag => {
                expect(featureFlag.label.trim()).not.toBe('');
                expect(featureFlag.description.trim()).not.toBe('');
            });

        });

        test('cannot be changed by the code that reads it', () => {
            expect(Object.isFrozen(RECIPE_COCKPIT_FEATURE_FLAGS)).toBe(true);
        });

        test('imports only RecipeCockpitUntrustedValue, so the panel can bundle it', () => {

            const sourceText = fs.readFileSync(path.join(__dirname, '..', 'RecipeCockpitFeatureFlags.ts'), 'utf8');

            expect(sourceText.match(/^import .*$/gm)).toEqual(['import { RecipeCockpitUntrustedValue } from \'./RecipeCockpitUntrustedValue\';']);

        });

    });

    describe('readStoredChoices', () => {

        test('keeps a boolean choice for a flag the registry lists', () => {

            expect(RecipeCockpitFeatureFlags.listEnabled(RecipeCockpitFeatureFlags.readStoredChoices(stored({ showFeatureFlagIds: true })))).toEqual([true]);

        });

        test.each([
            ['nothing stored', undefined],
            ['a string', 'showFeatureFlagIds'],
            ['an array', [true]],
            ['another version', { version: 99, enabledByFlagId: { showFeatureFlagIds: true } }],
            ['choices that are an array', stored([true])],
            ['a choice that is not a boolean', stored({ showFeatureFlagIds: 'true' })],
            ['a flag the registry does not list', stored({ retiredFlag: true })]
        ])('given %s, every flag follows its default', (_description, storedFeatureFlags) => {

            expect(RecipeCockpitFeatureFlags.listEnabled(RecipeCockpitFeatureFlags.readStoredChoices(storedFeatureFlags))).toEqual(RecipeCockpitFeatureFlags.listDefaults());

        });

        test('reads no choice from a prototype, and returns a map without one', () => {

            const choicesByFlagId = RecipeCockpitFeatureFlags.readStoredChoices(stored(JSON.parse('{"__proto__": {"showFeatureFlagIds": true}, "constructor": true}')));

            expect(Object.getPrototypeOf(choicesByFlagId)).toBeNull();
            expect(Object.keys(choicesByFlagId)).toEqual([]);

        });

    });

    describe('readPostedEnabled', () => {

        test('keeps one boolean per flag', () => {
            expect(RecipeCockpitFeatureFlags.readPostedEnabled([true])).toEqual([true]);
        });

        test.each([
            ['nothing', undefined],
            ['too many values', [true, true]],
            ['no values', []],
            ['a value that is not a boolean', [1]],
            ['an object', { 0: true, length: 1 }]
        ])('given %s, draws every default', (_description, postedEnabledByIndex) => {
            expect(RecipeCockpitFeatureFlags.readPostedEnabled(postedEnabledByIndex)).toEqual(RecipeCockpitFeatureFlags.listDefaults());
        });

    });

    describe('isEnabled and isFlagIndex', () => {

        test('answers for the flag named, from the values in registry order', () => {

            expect(RecipeCockpitFeatureFlags.isEnabled('showFeatureFlagIds', [true])).toBe(true);
            expect(RecipeCockpitFeatureFlags.isEnabled('showFeatureFlagIds', [false])).toBe(false);
            expect(RecipeCockpitFeatureFlags.isEnabled('showFeatureFlagIds', [])).toBe(false);

        });

        test.each([-1, RECIPE_COCKPIT_FEATURE_FLAGS.length, 0.5, '0', null, undefined, NaN])('refuses %p as a flag index', flagIndex => {
            expect(RecipeCockpitFeatureFlags.isFlagIndex(flagIndex)).toBe(false);
        });

        test('accepts the index of a flag', () => {
            expect(RecipeCockpitFeatureFlags.isFlagIndex(0)).toBe(true);
        });

    });

});
