# ADR 0010 — The cockpit skips Run Faker's modal with a one-time token, not a flag

Status: accepted. [All ADRs](README.md)

## Context

Run Faker by Recipe asks "Generate Data?" in a modal. The Recipe Cockpit asks the same question in its own panel, and a second modal straight after would be noise (#255). Later the cockpit importing the helper from `ExtensionCommandService` also formed an import cycle (#572).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | A `skipConfirmation` argument | Trivial. | The command is callable by id, so any caller could skip the question. |
| 2 | A one-time random token held in the extension host's memory | Only code that was issued a token can skip the modal, once. | A small class to own the tokens. |

## Decision

Option 2. `RunFakerConfirmation` (layer 0, imports only `crypto`) issues a token to the cockpit, and the command spends it. Neither imports the other.

## Consequences

- The modal is skipped only for a token this class issued and has not yet spent.
- The palette command keeps VS Code's modal.

## Sources

- `src/treecipe/src/RunFakerConfirmation/DESIGN.md`

Presented in: [deck 01](../01-commands-and-doors.md), [deck 06](../06-run-faker.md)
