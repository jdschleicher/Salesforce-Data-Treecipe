# ADR 0013 — Panel code is checked TypeScript modules, bundled at build time

Status: accepted. [All ADRs](README.md)

## Context

The cockpit's webview script began as JavaScript inside a template-literal string in the service file. Nothing type-checked it, a misspelt message field failed only at run time, and one file held every section of the screen (#565).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Keep the script in a string | No build step. | Unchecked, unsearchable by symbol, and one very large file. |
| 2 | Load a script file with `asWebviewUri` *(inferred)* | Normal web tooling. | Needs `localResourceRoots` and a wider CSP, which [ADR 0007](0007-webview-trust-boundary.md) keeps closed. |
| 3 | Modules under `panel/`, checked by their own tsconfig, bundled by esbuild into a committed generated string | Checked code, small modules, and the shell still takes only a nonce. | A build step (`npm run bundle-panel`) and a generated file to keep current. |

## Decision

Option 3 (#637 to #657). The stylesheet is `.css` files inlined the same way (#644).

## Consequences

- A test fails when the committed bundle does not match the sources.
- A panel module imports only other panel modules and host-free files, so no vscode or Node code reaches the webview.
- What a tab posts is one typed union, so a misspelt field fails `npm run compile`.
- One section of the screen is one panel module.

## Sources

- `src/treecipe/src/RecipeCockpitService/DESIGN.md` (Gate, doors and the shell)

Presented in: [deck 09](../09-recipe-cockpit.md)
