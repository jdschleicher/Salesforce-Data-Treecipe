# ADR 0014 — The cockpit writes a recipe by patching lines, not by a YAML round trip

Status: accepted. [All ADRs](README.md)

## Context

The Recipe Cockpit edits recipes: a fixed value, a wired lookup, a field removed. Both backends write recipes as text, and the `### TODO` comments in them carry meaning that `js-yaml` drops on `dump`.

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Load, change, dump with `js-yaml` | Simplest code. | Loses every comment and re-flows the file. |
| 2 | The `yaml` package's comment-preserving Document API | Keeps comments. | A new runtime dependency, and it re-flows `${{ }}` scalars, so every fidelity test would still be needed. |
| 3 | A pure line patcher that reads the same layout the reader does | Every untouched line stays byte-identical, line ending included. | The writer must understand the layout, and refuse what it does not. |

## Decision

Option 3. `RecipeCockpitRecipeWriter` imports nothing: text in, text plus an edit or a typed refusal out.

## Consequences

- It refuses a duplicate object, field or property rather than guess which one was meant.
- Removing a field comments it out under a marker with a line count, and a restore gives the original back byte for byte.
- Values are validated so no argument can add a line the layout would read as another field or object.
- Because it imports nothing it sits at layer 0, and `RecipeService` uses it too.

## Sources

- `src/treecipe/src/RecipeWriter/DESIGN.md`

Presented in: [deck 09](../09-recipe-cockpit.md)
