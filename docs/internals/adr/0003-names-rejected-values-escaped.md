# ADR 0003 — Metadata names are rejected, picklist values are escaped

Status: accepted. [All ADRs](README.md)

## Context

A recipe is executed: faker-js evaluates `${{ … }}` as JavaScript, and snowfakery renders both `${{ … }}` and a legacy, unsandboxed `<< … >>`. Field names, record type names and picklist values come from XML that arrives with a cloned repository. A line break in a field name used to start a recipe line of its author's choosing (#120).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Quote or escape everything | Nothing is dropped. | A quoted key is valid YAML but names a field no org can have. Every sink needs its own correct quoting. |
| 2 | Reject a name that is not a Salesforce api name; escape a value | A name has one simple rule and one guard. Values, which are free text, keep working. | A refused name is skipped, so a person must fix the metadata. |

## Decision

Option 2. `SalesforceApiName` (imports nothing) is the rule. There is one guard per kind of name, where the name is loaded, and a refused name becomes one escaped `### TODO -- … SKIPPED` comment. A picklist value goes through its language's escaper (`escapePicklistValueForJavaScriptString`, `escapePicklistValueForJinjaStringLiteral`) and the shared YAML half in `RecipeYamlScalar`.

## Consequences

- A new sink for a picklist value must be added to `buildRecipeWithEveryPicklistSink` and the hostile-value suites.
- A map keyed by picklist values has no prototype (`Object.create(null)`), because a value can be `__proto__` or `constructor` (#160).
- Workspace text shown in a notification is escaped too, since VS Code renders `[label](command:…)` as a link that runs the command.

## Sources

- `src/treecipe/src/RecipeService/DESIGN.md`
- `src/treecipe/src/SalesforceApiName/DESIGN.md`
- `src/treecipe/src/RecipeYamlScalar/DESIGN.md`

Presented in: [deck 03](../03-metadata-reading.md), [deck 04](../04-recipe-generation.md)
