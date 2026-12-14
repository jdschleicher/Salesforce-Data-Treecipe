# ADR 0002 — Service layers are one table, enforced by a test

Status: accepted. [All ADRs](README.md)

## Context

The services under `src/treecipe/src` had grown import cycles: the Recipe Cockpit imported a helper from `ExtensionCommandService`, which imported the cockpit. A cycle makes a folder impossible to load, test or move alone (epic #570).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | A written convention *(inferred)* | No tooling. | Nothing notices when it is broken. |
| 2 | A lint rule per boundary *(inferred)* | Feedback in the editor. | Rules spread over configuration, with exceptions that pile up. |
| 3 | One table of folder → layer, checked by a Jest test that reads every import | One place to read the architecture. Fails on an upward import, a cycle, a folder with no layer, a file outside any folder. | A new folder must be given a layer in the same change. |

## Decision

Option 3. `SERVICE_LAYERS` in `tests/ServiceLayers.test.ts` is the only copy of the table, with no exceptions (#575). A type-only import counts, since it still ties two folders together.

## Consequences

- Shared code a lower layer needs moves down, usually to a layer-0 file that imports nothing (`SalesforceApiName`, `RecipeYamlScalar`, `RecipeWriter`).
- Some classes keep an old name after moving (`RecipeCockpitRecipeWriter` in `RecipeWriter/`).
- Webview code in a `panel/` folder sits below layer 0: it may import only other panel modules and host-free files.

## Sources

- `CLAUDE.md` (Layers)
- `src/treecipe/src/tests/ServiceLayers.test.ts`

Presented in: [deck 00](../00-overview.md), [deck 02](../02-configuration-and-workspace.md)
