# Deck 01 — Commands and doors

Four slides, about 20 minutes. Layer 5. [Back to the index](README.md)

---

## Slide 1 — Where it shows up

```mermaid
flowchart LR
    CMD["Commands"]:::here
    CFG["Configuration"]
    META["Metadata reading"]
    GEN["Recipe generation"]
    REL["Relationship trees"]
    FAKER["Run Faker"]
    INS["Insert"]

    CMD --> CFG --> META --> GEN --> REL --> FAKER --> INS
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Every piece of work starts here. Nothing below this layer decides to run on its own.
- Two files: `src/extension.ts` registers the commands, and `ExtensionCommandService` holds what each one does.
- This layer orchestrates. It asks, calls the service that does the work, and reports once.

---

## Slide 2 — Three doors, one path

```mermaid
flowchart LR
    PAL["Command Palette"]
    BAR["Activity Bar<br/>Treecipe view"]
    COCK["Recipe Cockpit<br/>buttons"]
    ID["command id<br/>treecipe.generateTreecipe ..."]
    H["ExtensionCommandService<br/>handler"]

    PAL --> ID
    BAR -->|"same id, no arguments"| ID
    COCK -->|"same id"| ID
    ID --> H
```

**Say**

- A command can be reached three ways. All three run the same command id, so every guard in the handler applies to all of them.
- The Activity Bar view (`TreecipeSideBarService`) is a list of command ids. A test fails if a row passes arguments or names an id `package.json` does not declare.
- A command is callable by id from a keybinding, a task or another extension. So every argument arrives as `unknown` and is type-checked before use.
- That is also why the cockpit's feature flag is checked in the handler and not hidden by a `when` clause ([ADR 0008](adr/0008-feature-flag-in-the-handler.md)).

**Open** `src/extension.ts`, `src/treecipe/src/TreecipeSideBarService/TreecipeSideBarService.ts`

---

## Slide 3 — What a handler does once a command arrives

```mermaid
flowchart TB
    A["1 Read and check arguments"]
    B["2 Resolve configuration and paths"]
    C["3 Ask the person<br/>picker or confirmation"]
    D["4 Call the service that does the work<br/>inside one progress notification"]
    E["5 One notification with the outcome"]
    X["ErrorHandlingService<br/>escaped message, Report Issue"]
    N["Cancel: an information message,<br/>never an error"]

    A --> B --> C --> D --> E
    D -.->|"throws"| X
    D -.->|"cancelled"| N
```

**Say**

- Every handler has this shape. `generateRecipeFromConfigurationDetail` and `runFakerGenerationByRecipeFile` are the two to read first.
- Errors go to one place. `ErrorHandlingService` escapes the message, because VS Code renders `[label](command:…)` in a notification as a link that runs a command.
- A cancel is not an error. Generate Treecipe checks for it up to the moment it writes, and never after.
- Run Faker asks "Generate Data?" in a modal. The cockpit asks in its own panel and hands over a one-time token so the modal is skipped once ([ADR 0010](adr/0010-run-faker-confirmation-token.md)).

**Open** `src/treecipe/src/ExtensionCommandService/ExtensionCommandService.ts`

---

## Slide 4 — Hand-off

| Command | Hands off to | Deck |
|---|---|---|
| Initiate Configuration File | `ConfigurationService` | 02 |
| Generate Treecipe | `ConfigurationService`, then `DirectoryProcessor` | 02, 03 |
| Run Faker by Recipe | `RecipeFakerServiceFactory` → a recipe processor | 06 |
| Insert Data Set by Directory | `SalesforceOrgService`, then `CollectionsApiService` | 08, 07 |
| Select Faker Implementation | `VSCodeWorkspaceService` (a setting) | 02 |
| Picklist dependency commands | the `PicklistDependency*` services | 10 |
| Open Recipe Cockpit | `RecipeCockpitService` | 09 |

**Say**

- The first thing almost every command needs is "where is this workspace's configuration, and where are its objects?". That is the next deck.
- The safety net for this layer is a golden test that runs the real commands and compares every file written, byte for byte.

**Decisions behind this deck** [ADR 0008](adr/0008-feature-flag-in-the-handler.md) · [ADR 0010](adr/0010-run-faker-confirmation-token.md) · [ADR 0004](adr/0004-deterministic-output.md)

**Next** [Deck 02 — Configuration and workspace](02-configuration-and-workspace.md)
