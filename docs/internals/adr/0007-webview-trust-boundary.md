# ADR 0007 — A webview's shell takes a nonce and nothing else; data arrives by message

Status: accepted. [All ADRs](README.md)

## Context

The Recipe Cockpit and the Picklist Dependency Explorer are webviews that show recipes, metadata and org answers, none of which the extension authors. HTML built from that text needs escaping that can be forgotten in one place.

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Build the HTML from the model, escaping each value | One render, simple to follow. | One missed escape is script in the page. |
| 2 | A constant shell; every value sent by `postMessage` and written with `textContent` | There is no markup context for a value to break out of. | All drawing is DOM code in the panel. |

## Decision

Option 2. `buildWebviewShellHtml(nonce)` takes only a nonce. `localResourceRoots` is `[]`, and the CSP admits only the nonced style and script. Each panel action is matched against an allow-list built from the model the panel actually rendered: pending when posted, active only once the panel echoes that render.

## Consequences

- Widening the shell builder's signature to take a model is the one edit that re-opens the risk.
- The panel posts names and indexes, never a path, org or value it could choose.
- `routePanelMessage` is pure and returns an action, so every allow-list decision is tested without a webview.
- A link out is a message to the host, never an `href`.

## Sources

- `src/treecipe/src/RecipeCockpitService/DESIGN.md` (Gate, doors and the shell)
- `CLAUDE.md` (Recipe Cockpit, every cockpit after it, and every webview)

Presented in: [deck 09](../09-recipe-cockpit.md), [deck 10](../10-picklist-dependencies.md)
