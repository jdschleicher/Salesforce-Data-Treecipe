interface ExpandedSize {
    characters: number;
    depth: number;
}

/*
    YAML loads an alias (*name) as a second reference to one block, so a recipe under 1 KB can stand for
    gigabytes once a walk visits every copy (#856). This measures what a loaded recipe expands to,
    without making that walk: each shared block is measured once. Imports nothing.
*/
export class RecipeAliasExpansion {

    static readonly MAXIMUM_CHARACTERS_ADDED_BY_ALIASES = 1_000_000;

    // js-yaml's OWN LIMIT ON NESTING WRITTEN IN THE FILE, WHICH DOES NOT FOLLOW ALIASES: ONLY THEY CAN PASS IT HERE
    static readonly MAXIMUM_EXPANDED_DEPTH = 100;

    private static readonly LIMITS: { describeBreach: string, isBroken: (expandedSize: ExpandedSize, recipeLength: number) => boolean }[] = [
        {
            describeBreach: `add more than ${RecipeAliasExpansion.MAXIMUM_CHARACTERS_ADDED_BY_ALIASES.toLocaleString('en-US')} characters`,
            isBroken: ({ characters }, recipeLength) => characters - recipeLength > RecipeAliasExpansion.MAXIMUM_CHARACTERS_ADDED_BY_ALIASES
        },
        {
            // EACH LEVEL INDENTS EVERY LINE UNDER IT, SO DEPTH MULTIPLIES THE TEXT WRITTEN FROM A RECIPE
            describeBreach: `nest blocks more than ${RecipeAliasExpansion.MAXIMUM_EXPANDED_DEPTH} levels deep`,
            isBroken: ({ depth }) => depth > RecipeAliasExpansion.MAXIMUM_EXPANDED_DEPTH
        }
    ];

    // UNDEFINED WHEN THE RECIPE MAY RUN. READS AS THE END OF A SENTENCE THAT NAMES THE RECIPE
    static findRefusalReason(loadedRecipe: unknown, recipeYamlContent: string): string | undefined {

        const expandedSize = RecipeAliasExpansion.measureExpandedSize(loadedRecipe);
        const brokenLimit = RecipeAliasExpansion.LIMITS.find(limit => limit.isBroken(expandedSize, recipeYamlContent.length));

        return brokenLimit && `its YAML aliases (*name) ${brokenLimit.describeBreach} when written out in full.`
            + ' Replace some aliases with the text they stand for, or remove them, and run again.';

    }

    /*
        The characters of every key and text value, and one for any other value, list or map: no more than
        the YAML that wrote them, so a recipe with text keys and no aliases adds nothing whatever its size.
    */
    private static measureExpandedSize(loadedRecipe: unknown): ExpandedSize {

        const endlessSize: ExpandedSize = { characters: Infinity, depth: Infinity };
        const expandedSizeByBlock = new Map<object, ExpandedSize>();

        const measureValue = (value: unknown, level: number): ExpandedSize => {

            if ( typeof value === 'string' ) {
                return { characters: Math.max(value.length, 1), depth: 0 };
            }
            if ( typeof value !== 'object' || value === null ) {
                return { characters: 1, depth: 0 };
            }
            // A !!binary VALUE: ONE NUMBER PER BYTE, NOT WORTH LISTING
            if ( value instanceof Uint8Array ) {
                return { characters: value.byteLength + 1, depth: 0 };
            }

            const measuredSize = expandedSizeByBlock.get(value);
            if ( measuredSize ) {
                return measuredSize;
            }
            // ALREADY TOO DEEP: GOING ON COULD OVERFLOW THE STACK
            if ( level > RecipeAliasExpansion.MAXIMUM_EXPANDED_DEPTH ) {
                return { characters: 1, depth: Infinity };
            }

            // A BLOCK MET AGAIN WHILE IT IS BEING MEASURED CONTAINS ITSELF, AND NEVER ENDS
            expandedSizeByBlock.set(value, endlessSize);
            const blockSize: ExpandedSize = { characters: 1, depth: 1 };
            const addValue = (containedValue: unknown): void => {
                const { characters, depth } = measureValue(containedValue, level + 1);
                blockSize.characters += characters;
                blockSize.depth = Math.max(blockSize.depth, depth + 1);
            };
            if ( Array.isArray(value) ) {
                value.forEach(addValue);
            } else {
                Object.entries(value).forEach(([key, keyedValue]) => {
                    blockSize.characters += key.length;
                    addValue(keyedValue);
                });
            }
            expandedSizeByBlock.set(value, blockSize);
            return blockSize;

        };

        return measureValue(loadedRecipe, 1);

    }

}
