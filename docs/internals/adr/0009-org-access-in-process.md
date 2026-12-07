# ADR 0009 — Org work goes through an in-process connection; the CLI is one guarded gate

Status: accepted. [All ADRs](README.md)

## Context

Early features ran the `sf` CLI for everything: listing orgs, queries, deploys. Each call is a process start, a JSON answer to parse and an argument list to keep safe. Epic #496 moves org work to a `@salesforce/core` connection.

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Keep using the CLI | The CLI owns the credentials; behaviour matches what a person sees in a terminal. | Slow, and each call site is its own injection and parsing surface. |
| 2 | Import `jsforce` directly | A familiar API. | It is a devDependency only; shipping code that requires it breaks the package. |
| 3 | `SalesforceOrgService.getConnection` for org work; `SalesforceCli.runSalesforceCli` for what remains | Fast, typed answers. One place a process starts. | The access token is read into the extension host's memory. |

## Decision

Option 3. Every remaining `sf` call is listed by file and method in `SalesforceCliCallSites.test.ts`; a new one needs a reason and an entry. Org pickers list only authorizations that answer a ping, checked in process, and fail closed (#502).

## Consequences

- A token is never written, logged, posted to a webview or quoted in a notification.
- A CLI call that runs in the project folder uses the absolute `sf`, since a repository can plant `sf.cmd` in its own folder.
- Nothing builds an `sf org delete` command.

## Sources

- `src/treecipe/src/SalesforceCli/DESIGN.md`
- `src/treecipe/src/SalesforceOrgService/DESIGN.md`
- `src/treecipe/src/PicklistDependencyCheckService/DESIGN.md`

Presented in: [deck 07](../07-insert.md), [deck 08](../08-orgs-and-cli.md), [deck 10](../10-picklist-dependencies.md)
