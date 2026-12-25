/*
    YAML loads an alias (*name) as a second reference to one block, so a recipe under 1 KB can stand for
    gigabytes once a walk visits every copy (#856). This measures what the aliases of a loaded recipe
    add, without making that walk: each shared block is measured once. Imports nothing.
*/
export class RecipeAliasExpansion {

    static readonly MAXIMUM_CHARACTERS_ADDED_BY_ALIASES = 1_000_000;

    // UNDEFINED WHEN THE RECIPE MAY RUN. READS AS THE END OF A SENTENCE THAT NAMES THE RECIPE
    static findRefusalReason(loadedRecipe: unknown, recipeYamlContent: string): string | undefined {

        const charactersAddedByAliases = RecipeAliasExpansion.measureExpandedCharacters(loadedRecipe) - recipeYamlContent.length;
        if ( charactersAddedByAliases <= RecipeAliasExpansion.MAXIMUM_CHARACTERS_ADDED_BY_ALIASES ) {
            return undefined;
        }

        return `its YAML aliases (*name) add more than ${RecipeAliasExpansion.MAXIMUM_CHARACTERS_ADDED_BY_ALIASES.toLocaleString('en-US')} characters when written out in full.`
            + ' Replace some aliases with the text they stand for, or remove them, and run again.';

    }

    /*
        The characters of every key and text value, and one for any other value, list or map: no more than
        the YAML that wrote them, so a recipe with no aliases adds nothing whatever its size.
    */
    private static measureExpandedCharacters(loadedRecipe: unknown): number {

        const expandedCharactersByBlock = new Map<object, number>();

        const measureValue = (value: unknown): number => {

            if ( typeof value === 'string' ) {
                return Math.max(value.length, 1);
            }
            if ( typeof value !== 'object' || value === null ) {
                return 1;
            }
            // A !!binary VALUE: ONE NUMBER PER BYTE, NOT WORTH LISTING
            if ( value instanceof Uint8Array ) {
                return value.byteLength + 1;
            }

            const measuredCharacters = expandedCharactersByBlock.get(value);
            if ( measuredCharacters !== undefined ) {
                return measuredCharacters;
            }

            // A BLOCK MET AGAIN WHILE IT IS BEING MEASURED CONTAINS ITSELF, AND NEVER ENDS
            expandedCharactersByBlock.set(value, Infinity);
            const expandedCharacters = Array.isArray(value)
                ? value.reduce<number>((characterCount, listItem) => characterCount + measureValue(listItem), 1)
                : Object.entries(value).reduce((characterCount, [key, keyedValue]) => characterCount + key.length + measureValue(keyedValue), 1);
            expandedCharactersByBlock.set(value, expandedCharacters);
            return expandedCharacters;

        };

        return measureValue(loadedRecipe);

    }

}
