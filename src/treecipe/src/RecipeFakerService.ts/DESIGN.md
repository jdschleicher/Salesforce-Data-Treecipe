# Faker services — design notes

## Standard date fields end in a format step (#859)

A faker-js expression's result is pasted into the recipe value as text, so a bare `faker.date.between(...)` generated `Wed Dec 16 2026 00:58:12 GMT+0000 (Coordinated Universal Time)`, which Salesforce refuses. Every standard Date field in `getOOTBObjectApiNameToFieldApiNameMap` now ends in `.toISOString().split('T')[0]` and every DateTime field in `.toISOString()`, as the custom `date` and `datetime` types always did. `tests/StandardDateFieldGeneration.test.ts` runs every standard field of both backends and fails on a date field out of its format, and on a JavaScript date text in any field.

- **`Birthdate` states faker's default age range** (`{ mode: 'age', min: 18, max: 80 }`). `FakerJSRecipeProcessor.prepareFakerDateSyntax` reads `date(<text>)` as its own shorthand wherever it appears, and `birthdate().toISOString()` matches it: `date(` then `).toISOString(` then `)`. With arguments in braces it does not match.
- **A recipe already on disk keeps its old line.** The processor cannot tell a Date field from a DateTime field, so it does not format a date result itself; regenerate the Treecipe, or pick an entry with **Faker?**.

Design notes moved out of CLAUDE.md (#563). Read this before changing the service; CLAUDE.md keeps only the rules every change must follow. History is in CHANGELOG.md.

## faker-js `|` blocks and the trailing line break (#593)

`FakerJSRecipeFakerService` writes Phone, Number, Percent, Date, DateTime, Time, Geolocation and every precision/scale field as a `|` block. YAML ends a `|` block with one line break, which is no part of the value faker produces, and `FakerJSRecipeProcessor` only replaces the `${{ … }}` expression inside it.

- **The line break is dropped where the recipe is loaded, in `FakerJSRecipeProcessor.loadRecipeYaml`, not where it is written.** Changing the writer to `|-` would change every faker-js recipe and leave recipes already generated with the line break.
- **Only a `|` block (clip chomping) that holds an expression loses it.** After loading, `|`, `|+` and a quoted `"…\n"` are the same string, so the loader reads each value's header through js-yaml's `listener` option (declared in `@types/js-yaml`; js-yaml is pinned). `|+`, `|-`, `>`, quoted values and blocks with no expression load as written.
- **The header is read from the node's open position**: js-yaml opens a node at the space after its `:` or `-`, before any tag or anchor. `FakerJSRecipeProcessor.literalBlockLineBreak.test.ts` holds each header shape, so a js-yaml upgrade that moves that position fails there.
- An anchored `|` block reused by an alias keeps its line break in the alias: js-yaml stores the anchor before the listener runs. Generate Treecipe writes no anchors.

## Numeric fields past 15 digits left of the decimal (#594)

A double holds every whole number up to 15 digits. A Number, Percent or Currency field with `precision - scale` of 16 or more (up to Salesforce's 18) used `faker.number.int` or `faker.finance.amount`, which return doubles: the low digits came out rounded (`"930336130220814000"`) and the cents `.00`.

- **Above 15 left digits, faker-js draws the digits as a BigInt:** `faker.number.bigInt({min: 0n, max: 99…9n})`, then `'.'` and `scale` digits from `faker.string.numeric` when the field has a scale. This is exact and uniform, as snowfakery's arbitrary-precision `random_int` (Number, Percent) and `pydecimal` (Currency) already are. Snowfakery's Number and Percent with a scale pass the nines, not the digit count, as `left_digits`: a separate bug, not changed here. `FakerJSRecipeFakerService.MAX_DIGITS_LEFT_OF_DECIMAL_A_DOUBLE_HOLDS` is the limit.
- **At 15 left digits or fewer, the recipe is byte-identical to before.** A decimal field with up to 15 left digits but more than 15 digits in all (Number 17,4) still uses `faker.finance.amount`: its last decimal digits come from the double, but every value fits the field and none is visibly rounded.
- **A validation-rule constraint needs no change.** `RecipeFieldConstraint` refuses a bound past 15 digits (`RECIPE_FIELD_CONSTRAINT_MAX_NUMBER_DIGITS`), so `buildConstrainedExpression` never receives one.
- **A seeded run shifts after a wide field.** `faker.number.bigInt` draws several random numbers where `faker.number.int` drew one, so with one seed per recipe every value generated after the first wide field differs from before. Any exact approach does this; it is why #594 changed the golden data sets of the trees with wide fields beyond those fields.
