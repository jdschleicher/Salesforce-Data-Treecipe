# ADR 0001 — Rules both backends share are applied in RecipeService, never in a backend

Status: accepted. [All ADRs](README.md)

## Context

Treecipe writes recipes for two faker backends, faker-js and snowfakery, behind `IRecipeFakerService`. Features kept arriving that change a field's value whichever backend writes it: a selected record type narrows a picklist (#193), a validation rule constrains a number or a date (#324), a formula or auto number field is read only (#685).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Implement each feature in both backends | Each backend stays self-contained. | Two copies of every rule to keep in step, and two places for an escaping mistake. |
| 2 | Decide in `RecipeService`, and hand the backend an already-narrowed input | One copy of each rule. A backend only turns a type, a range or a list of values into expression text. | `RecipeService` grows, and a backend cannot specialise a rule. |

## Decision

Option 2. For a selected record type `RecipeService` swaps in that record type's values and hands the backend an empty record type map. For a validation rule it resolves the bounds and asks the backend only for `buildConstrainedExpression`. A read-only field returns its marker before the type switch.

## Consequences

- Neither backend has a record type, validation rule or read-only path of its own to keep in sync.
- Every value still goes through its backend's escaper.
- A workspace with none of these features writes byte-identical output.
- Adding a record-type sink to a backend means narrowing it in `RecipeService` too.

## Sources

- `src/treecipe/src/RecipeService/DESIGN.md`
- `src/treecipe/src/RelationshipService/DESIGN.md`

Presented in: [deck 04](../04-recipe-generation.md), [deck 06](../06-run-faker.md)
