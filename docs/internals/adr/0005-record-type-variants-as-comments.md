# ADR 0005 — A record type's picklist variant is a commented line

Status: accepted. [All ADRs](README.md)

## Context

A picklist can offer different values per record type. The recipe should show each record type's variant so a person can switch to it. Early recipes wrote each variant as a bare expression indented under the field's value. That is not YAML, and Run Faker loads the whole file, so one such line failed every object in the recipe, in both backends (#153).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Bare expression lines under the value | Easy to switch by deleting a line. | The file does not load. |
| 2 | Only the default expression *(inferred)* | Always loads. | The record type's values are lost from the recipe. |
| 3 | Default expression, then per record type a `### TODO` line and the variant as a `# ${{ … }}` comment | Always loads, and every variant is still on the page. | Switching means uncommenting a line. |

## Decision

Option 3. `RecordTypeId` follows the same rule: its value is one developer name (the first active record type) and each other is a commented line (#157).

## Consequences

- `DirectoryProcessor.generatedRecipeYaml.test.ts` loads every file the real pipeline writes, with each backend.
- Run Faker recognises a recipe written before the change and opens it at the line to fix.
- When a record type is *selected* at generation, the recipe is narrowed to it instead (see [ADR 0001](0001-shared-rules-outside-the-backends.md)).

## Sources

- `src/treecipe/src/RecipeService/DESIGN.md`

Presented in: [deck 04](../04-recipe-generation.md)
