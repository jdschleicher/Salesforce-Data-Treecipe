# ADR 0011 — A faker-js `|` block's trailing line break is dropped where the recipe is loaded

Status: accepted. [All ADRs](README.md)

## Context

The faker-js service writes many fields as a YAML `|` block. YAML ends such a block with one line break, which is no part of the value, so generated values carried a trailing line break (#593).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Change the writer to a strip-chomping block (`\|-`) | The recipe itself says what is meant. | Changes every generated faker-js recipe, and leaves recipes already on disk broken. |
| 2 | Drop the line break in `FakerJSRecipeProcessor.loadRecipeYaml` | Fixes old and new recipes; generated files do not change. | The loader must know how each value was written. |

## Decision

Option 2, and only for a `|` block (clip chomping) that holds an expression. `|+`, `|-`, `>`, quoted values and blocks with no expression load as written.

## Consequences

- The loader reads each value's header through js-yaml's `listener` option; js-yaml is pinned, and a test holds each header shape.
- The same preference, keep what is on disk working, shows in #594: numbers past 15 digits changed expression only above that width, so narrower fields stay byte-identical.

## Sources

- `src/treecipe/src/RecipeFakerService.ts/DESIGN.md`

Presented in: [deck 06](../06-run-faker.md)
