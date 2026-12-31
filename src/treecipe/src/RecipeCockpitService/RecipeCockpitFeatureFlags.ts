import { RecipeCockpitUntrustedValue } from './RecipeCockpitUntrustedValue';

/*
    The Recipe Cockpit's feature flags (#867): which flags exist, what each one's default is, and
    whether one is on for this user. A flag is added by adding a row to RECIPE_COCKPIT_FEATURE_FLAGS,
    and code asks RecipeCockpitFeatureFlags.isEnabled for it. Imports only RecipeCockpitUntrustedValue, which
    imports nothing, so the panel bundles the same registry the host checks a toggle against.
*/
export interface IRecipeCockpitFeatureFlag {
    flagId: RecipeCockpitFeatureFlagId;
    label: string;
    description: string;
    isEnabledByDefault: boolean;
}

export type RecipeCockpitFeatureFlagId = 'showFeatureFlagIds';

// THE ORDER DRAWN ON THE FEATURE FLAGS PAGE, AND THE INDEX THE PANEL POSTS A TOGGLE BY
export const RECIPE_COCKPIT_FEATURE_FLAGS: readonly IRecipeCockpitFeatureFlag[] = Object.freeze([
    {
        flagId: 'showFeatureFlagIds',
        label: 'Show flag ids',
        description: 'Shows each flag\'s internal id on this page. A sample flag: it changes nothing else.',
        isEnabledByDefault: false
    }
]);

// WHAT IS KEPT: ONLY THE FLAGS THE USER SET, BY ID, SO A FLAG NEVER TOUCHED FOLLOWS A DEFAULT THAT LATER CHANGES
export interface IRecipeCockpitStoredFeatureFlags {
    version: number;
    enabledByFlagId: Record<string, boolean>;
}

export const RECIPE_COCKPIT_FEATURE_FLAGS_VERSION = 1;

export class RecipeCockpitFeatureFlags {

    /*
        The user's choices as the store kept them, each checked on its own: a flag the registry no
        longer lists, or a value that is not a boolean, is dropped and that flag follows its default.
        The map has no prototype, so an id such as "constructor" is never read as a choice.
    */
    static readStoredChoices(storedFeatureFlags: unknown): Record<string, boolean> {

        const choicesByFlagId: Record<string, boolean> = Object.create(null);

        if ( !RecipeCockpitUntrustedValue.isPlainRecord(storedFeatureFlags) || storedFeatureFlags.version !== RECIPE_COCKPIT_FEATURE_FLAGS_VERSION || !RecipeCockpitUntrustedValue.isPlainRecord(storedFeatureFlags.enabledByFlagId) ) {
            return choicesByFlagId;
        }

        const storedEnabledByFlagId = storedFeatureFlags.enabledByFlagId;

        RECIPE_COCKPIT_FEATURE_FLAGS.forEach(featureFlag => {
            const storedChoice = Object.prototype.hasOwnProperty.call(storedEnabledByFlagId, featureFlag.flagId) ? storedEnabledByFlagId[featureFlag.flagId] : undefined;
            if ( typeof storedChoice === 'boolean' ) {
                choicesByFlagId[featureFlag.flagId] = storedChoice;
            }
        });

        return choicesByFlagId;

    }

    // EVERY FLAG'S VALUE IN REGISTRY ORDER: WHAT THE HOST POSTS, AND WHAT THE PAGE DRAWS FROM
    static listEnabled(choicesByFlagId: Record<string, boolean>): boolean[] {
        return RECIPE_COCKPIT_FEATURE_FLAGS.map(featureFlag => choicesByFlagId[featureFlag.flagId] ?? featureFlag.isEnabledByDefault);
    }

    static listDefaults(): boolean[] {
        return RECIPE_COCKPIT_FEATURE_FLAGS.map(featureFlag => featureFlag.isEnabledByDefault);
    }

    // THE HOST'S ANSWER AS THE PANEL READS IT: ONE BOOLEAN PER FLAG, OR EVERY DEFAULT
    static readPostedEnabled(postedEnabledByIndex: unknown): boolean[] {

        const isOneBooleanPerFlag = Array.isArray(postedEnabledByIndex)
            && postedEnabledByIndex.length === RECIPE_COCKPIT_FEATURE_FLAGS.length
            && postedEnabledByIndex.every(postedEnabled => typeof postedEnabled === 'boolean');

        return isOneBooleanPerFlag ? [...postedEnabledByIndex as boolean[]] : this.listDefaults();

    }

    static isEnabled(flagId: RecipeCockpitFeatureFlagId, enabledByIndex: readonly boolean[]): boolean {
        return enabledByIndex[RECIPE_COCKPIT_FEATURE_FLAGS.findIndex(featureFlag => featureFlag.flagId === flagId)] === true;
    }

    static isFlagIndex(flagIndex: unknown): flagIndex is number {
        return typeof flagIndex === 'number' && Number.isInteger(flagIndex) && flagIndex >= 0 && flagIndex < RECIPE_COCKPIT_FEATURE_FLAGS.length;
    }

}
