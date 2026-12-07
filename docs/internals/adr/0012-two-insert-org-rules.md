# ADR 0012 — Two insert rules: the command allows Developer Edition, the cockpit only sandbox and scratch

Status: accepted. [All ADRs](README.md)

## Context

Inserting fake data into production must not happen. Two features insert: the palette command Insert Data Set by Directory, and the Recipe Cockpit. Local CLI data cannot tell a Developer Edition org from production.

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | One rule for both: `IsSandbox: true` only *(inferred)* | One rule to explain. | Breaks people who use the command against a Developer Edition org. |
| 2 | One rule for both: sandbox or Developer Edition *(inferred)* | One rule to explain. | Looser than the cockpit, which writes more and with fewer steps, should be. |
| 3 | Two rules, each asked on the connection that writes | Each door is as strict as its use needs. | Two rules to remember. |

## Decision

Option 3. The command allows `isSandbox === true` or an organization type of exactly Developer Edition, asked after connecting and before anything is written (#204). The cockpit requires `IsSandbox: true`, asked again after the confirmation.

## Consequences

- An unknown or empty answer is refused.
- A refusal is a warning that names the org and writes nothing.
- The design note says not to merge the two rules without a decision.

## Sources

- `src/treecipe/src/ExtensionCommandService/DESIGN.md`
- `CLAUDE.md` (An org write reaches only a sandbox or scratch org)

Presented in: [deck 07](../07-insert.md), [deck 08](../08-orgs-and-cli.md), [deck 09](../09-recipe-cockpit.md)
