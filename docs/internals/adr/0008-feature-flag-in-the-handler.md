# ADR 0008 — The cockpit's feature flag is checked in the command handler

Status: accepted. [All ADRs](README.md)

## Context

The Recipe Cockpit ships on main behind `salesforce-data-treecipe.recipeCockpitEnabled`. Something has to keep it closed for a workspace that has not opted in.

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | A `when` clause on the palette entry | Declarative, in `package.json`. | Hides the command from the palette only. A keybinding, a task or another extension can still run it by id. |
| 2 | A runtime check in `openRecipeCockpit`, before a panel is created | Covers every way in. | The command is still listed for someone who has not opted in. |

## Decision

Option 2. Every other door (status bar, Activity Bar view) runs the palette command id with no arguments, so the one check covers them.

## Consequences

- No later slice of the cockpit needs a flag of its own: with no panel there is no model, no message and no action.
- A modal warning is the only thing that writes the setting.

## Sources

- `src/treecipe/src/RecipeCockpitService/DESIGN.md` (Gate, doors and the shell)
- `src/treecipe/src/TreecipeSideBarService/DESIGN.md`

Presented in: [deck 01](../01-commands-and-doors.md), [deck 09](../09-recipe-cockpit.md)
