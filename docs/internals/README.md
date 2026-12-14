# Treecipe internals — presentation decks

A set of short markdown decks for walking someone through how Salesforce Data Treecipe works inside. Start with the overview, then go deeper one module at a time.

## How to present

- Each `## Slide` is one slide, separated by a horizontal rule. Plan **about five minutes a slide**.
- Each slide has one diagram or table, then **Say**: the points to make out loud.
- **Open** names the file to show if someone asks "where is that?".
- Diagrams are Mermaid, so they draw on GitHub and in any Markdown preview with Mermaid support.
- In every module deck the module you are talking about is the **dark box**.

## The decks

| # | Deck | Slides | About | Covers |
|---|---|---|---|---|
| 00 | [Overview: throughput and interactions](00-overview.md) | 6 | 30 min | The whole system, the layers, the three journeys |
| 01 | [Commands and doors](01-commands-and-doors.md) | 4 | 20 min | `extension.ts`, `ExtensionCommandService`, `TreecipeSideBarService` |
| 02 | [Configuration and workspace](02-configuration-and-workspace.md) | 4 | 20 min | `ConfigurationService`, `VSCodeWorkspace`, `SfdxProjectService`, `ErrorHandlingService` |
| 03 | [Metadata reading](03-metadata-reading.md) | 5 | 25 min | `DirectoryProcessingService`, `XMLProcessingService`, `ObjectInfoWrapper`, record types, value sets, validation rules |
| 04 | [Recipe generation](04-recipe-generation.md) | 5 | 25 min | `RecipeService`, the two faker services, the escapers |
| 05 | [Relationship trees](05-relationship-trees.md) | 5 | 25 min | `RelationshipService`, the SOQL and ERD files |
| 06 | [Run Faker](06-run-faker.md) | 4 | 20 min | `FakerRecipeProcessor`, `DatasetSourceService`, `RunFakerConfirmation` |
| 07 | [Insert](07-insert.md) | 4 | 20 min | `CollectionsApiService`, insert attempts, failure triage |
| 08 | [Orgs and the Salesforce CLI](08-orgs-and-cli.md) | 4 | 20 min | `SalesforceOrgService`, `SalesforceCli`, `ScratchOrgService` |
| 09 | [Recipe Cockpit](09-recipe-cockpit.md) | 6 | 30 min | The hub, the tab hosts, the panel, `RecipeWriter`, `CockpitKit` |
| 10 | [Picklist dependencies](10-picklist-dependencies.md) | 5 | 25 min | The five `PicklistDependency*` services |

Decks 01 to 07 follow one piece of work from a command to an org, in order: each deck ends on the module it hands off to, which is the next deck. Decks 08 to 10 can be given in any order.

## Decision records

Where more than one way to build something was open, the choice is written up as an ADR in [`adr/`](adr/README.md). Each deck's last slide lists the ADRs behind it.

## Where the detail lives

These decks are the map. The reasons, measurements and edge cases are in the `DESIGN.md` beside each service (table in [`CLAUDE.md`](../../CLAUDE.md)), and the history is in [`CHANGELOG.md`](../../CHANGELOG.md). When a deck and a `DESIGN.md` disagree, the `DESIGN.md` is right and the deck needs an update.
