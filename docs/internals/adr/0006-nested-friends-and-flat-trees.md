# ADR 0006 — faker-js nests children under `friends:`; snowfakery stays flat; one walk places both

Status: accepted. [All ADRs](README.md)

## Context

A tree recipe holds parents and children. The faker-js processor can generate a child while it holds the parent record. Snowfakery lists objects and links them by reference. With several record type blocks of one object, the question also arises of which block carries the children (#46, #194, #622).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | One flat layout for both backends *(inferred)* | One layout to reason about. | faker-js could not give every parent record its own children. |
| 2 | A layout per backend, each with its own placement logic *(inferred)* | Each backend at its best. | Two walks to keep in agreement. |
| 3 | A layout per backend, placed by one walk (`buildBlockPlacer`) | Each backend at its best, and a block lands in the same place in both. | The walk has to express both layouts. |

## Decision

Option 3. faker-js nests each object under its closest parent that has a recipe; snowfakery is written level by level. Only the first record type block carries children by default; `isChildTreeCopiedPerRecordTypeBlock` copies them under every block.

## Consequences

- A lookup to an ancestor is wired to that ancestor's nickname; any other lookup keeps its TODO.
- A stated limit: in a flat snowfakery tree, a copy of a block's children attaches to the block's latest record.
- Nesting is turned on from the faker service instance that writes the recipes, not by reading the setting again.

## Sources

- `src/treecipe/src/RelationshipService/DESIGN.md`

Presented in: [deck 05](../05-relationship-trees.md)
