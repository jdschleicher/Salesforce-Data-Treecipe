# Deck 02 — Configuration and workspace

Four slides, about 20 minutes. Layers 0 and 1. [Back to the index](README.md)

---

## Slide 1 — Where it shows up

```mermaid
flowchart LR
    CMD["Commands"]
    CFG["Configuration"]:::here
    META["Metadata reading"]
    GEN["Recipe generation"]
    REL["Relationship trees"]
    FAKER["Run Faker"]
    INS["Insert"]

    CMD --> CFG --> META --> GEN --> REL --> FAKER --> INS
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- A command arrives knowing nothing about the project. This layer answers: where is the config, where are the objects, which faker backend, where do files go.
- Four services: `ConfigurationService`, `VSCodeWorkspaceService`, `SfdxProjectService`, `ErrorHandlingService`.
- The idea to hold on to: **the configuration files arrive with a cloned repository, so they are untrusted input.**

---

## Slide 2 — The two files, and who reads them

```mermaid
flowchart LR
    SET[".vscode/settings.json<br/>treecipeConfigurationPath<br/>selectedFakerService"]
    CONF["treecipe/treecipe.config.json<br/>salesforceObjectsPath<br/>relationship mappings"]
    R1["resolveTreecipeConfigurationFilePath"]
    R2["resolveObjectsDirectoryPath"]
    CHK["SfdxProjectService<br/>isPathContainedInWorkspace"]
    OUT["A path the rest of the<br/>pipeline may read"]

    SET --> R1 --> CONF --> R2 --> OUT
    R1 -.-> CHK
    R2 -.-> CHK
```

**Say**

- Each path has exactly one resolver. Nothing else builds these paths, and nothing builds them by joining strings.
- Both resolvers hold the path to the workspace, by its text and by its real path on disk, so a link pointing outside is refused too.
- The setting is a cached absolute path, and a cache can be stale after a move or a fresh clone. A stale one falls back to the default location and warns once.
- Only the workspace value of the setting is read. A user-level setting would apply to every window.

**Open** `src/treecipe/src/ConfigurationService/ConfigurationService.ts`

---

## Slide 3 — What happens when a command asks for the objects path

```mermaid
flowchart TB
    A["Read salesforceObjectsPath<br/>from treecipe.config.json"]
    B{"Relative, and inside<br/>the workspace?"}
    C["Return the resolved path"]
    D["Throw a message naming the<br/>configured value, before any<br/>directory is read"]
    E{"Config file missing?"}
    F["MissingTreecipeConfigurationError<br/>→ offer Initiate Configuration"]

    E -->|"yes"| F
    E -->|"no"| A --> B
    B -->|"yes"| C
    B -->|"no"| D
```

**Say**

- An absolute path is refused even when it points inside the workspace, because the config writer only ever writes relative ones.
- A missing config is its own error type. `ErrorHandlingService` keys on it and offers to run Initiate Configuration.
- Initiate Configuration opens its folder picker before the scan finishes and streams folders in. The person's choice ends the scan.
- `VSCodeWorkspaceService` is the one place that talks to VS Code's pickers, messages and settings. A settings write can be rejected, so it reports whether it landed.

**Open** `src/treecipe/src/VSCodeWorkspace/VSCodeWorkspaceService.ts`, `src/treecipe/src/SfdxProjectService/SfdxProjectService.ts`

---

## Slide 4 — Hand-off

```mermaid
flowchart LR
    CFG["ConfigurationService"]:::here
    GVS["GlobalValueSetSingleton<br/>loads globalValueSets/"]
    DP["DirectoryProcessor<br/>walks objects/"]
    FACT["RecipeFakerServiceFactory<br/>picks the backend"]

    CFG -->|"objects path"| DP
    CFG -->|"metadata parent path"| GVS
    CFG -->|"selectedFakerService"| FACT
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Three things leave this layer: a checked objects path, the folder beside it that holds global value sets, and the name of the faker backend.
- From here the generation command loads the global value sets once, then starts the walk.
- Ask the room: what else arrives with a cloned repository? Every metadata file. The next two decks treat those the same way.

**Decisions behind this deck** [ADR 0002](adr/0002-layers-enforced-by-a-test.md)

**Next** [Deck 03 — Metadata reading](03-metadata-reading.md)
