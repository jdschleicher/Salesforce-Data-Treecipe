# Deck 00 — Overview: throughput and interactions

Six slides, about 30 minutes. The whole system before any module. [Back to the index](README.md)

---

## Slide 1 — What goes in, what comes out

```mermaid
flowchart LR
    XML["Salesforce metadata<br/>objects/ fields/ recordTypes/<br/>validationRules/ globalValueSets/"]
    RECIPE["Recipe files<br/>recipe--Tree.yml"]
    DATA["Data set<br/>collectionsApi-Object.json"]
    ORG[("Sandbox or<br/>scratch org")]

    XML -->|"Generate Treecipe"| RECIPE
    RECIPE -->|"Run Faker by Recipe"| DATA
    DATA -->|"Insert Data Set"| ORG
```

**Say**

- Treecipe is three steps, and each step leaves files a person can read and edit before the next one.
- Step 1 reads source-format metadata and writes one YAML recipe per group of related objects (a "tree").
- Step 2 runs a faker over a recipe and writes one JSON file per object, shaped for the Collections API.
- Step 3 sends those files to an org, parents first, and swaps placeholder references for real Ids.
- Nothing in step 1 or 2 touches an org. Only step 3 does.

---

## Slide 2 — The modules on that path

```mermaid
flowchart LR
    CMD["Commands<br/>deck 01"]
    CFG["Configuration<br/>deck 02"]
    META["Metadata reading<br/>deck 03"]
    GEN["Recipe generation<br/>deck 04"]
    REL["Relationship trees<br/>deck 05"]
    FAKER["Run Faker<br/>deck 06"]
    INS["Insert<br/>deck 07"]
    ORGS["Orgs and CLI<br/>deck 08"]

    CMD --> CFG --> META
    META -->|"one field at a time"| GEN
    GEN -->|"object recipes"| REL
    REL -->|"tree recipe files"| FAKER
    FAKER -->|"data set folder"| INS
    INS --> ORGS
```

**Say**

- This is the order work moves in, and the order of decks 01 to 07.
- Metadata reading and recipe generation run together: the walk reads a field, asks generation for its value, and moves on.
- Relationship trees run once, after every object is read, because a tree needs all the lookups.
- The arrows between Generate, Run Faker and Insert are files on disk, not function calls. A person, or the Recipe Cockpit, starts each step.

---

## Slide 3 — Journey 1: Generate Treecipe

```mermaid
sequenceDiagram
    participant U as User
    participant C as ExtensionCommandService
    participant F as ConfigurationService
    participant D as DirectoryProcessor
    participant R as RecipeService
    participant T as RelationshipService

    U->>C: Generate Treecipe
    C->>F: where are the objects?
    F-->>C: checked path inside the workspace
    C->>D: processAllObjectsAndRelationships
    loop each object, each field (name order)
        D->>R: value for this field
        R-->>D: one recipe line
    end
    D->>T: group objects into trees
    T-->>D: one recipe per tree
    D-->>C: files written to GeneratedRecipes/recipe-timestamp/
    C-->>U: one notification
```

**Say**

- One command, one progress notification, and it can be cancelled until the write starts. A run folder is written whole or not at all.
- `RecipeService` picks the faker backend once. Every field value comes back as text for that backend.
- Per tree the run writes three files: the recipe, a SOQL/SOSL template and a Mermaid ERD. One `treecipeObjectsWrapper` JSON describes the whole run.
- The same metadata gives the same bytes on every machine. That is tested, not hoped for ([ADR 0004](adr/0004-deterministic-output.md)).

---

## Slide 4 — Journey 2 and 3: Run Faker, then Insert

```mermaid
sequenceDiagram
    participant U as User
    participant C as ExtensionCommandService
    participant P as FakerRecipeProcessor
    participant S as CollectionsApiService
    participant O as SalesforceOrgService
    participant Org as Org

    U->>C: Run Faker by Recipe
    C->>P: generate from this recipe
    P-->>C: records, grouped by object
    C-->>U: FakeDataSets/dataset/ written

    U->>C: Insert Data Set by Directory
    C->>O: connect to the picked org
    O-->>C: connection, org type checked
    C->>S: insert this folder
    loop each object file, parents first
        S->>Org: Collections API request
        Org-->>S: Ids or errors
    end
    S-->>U: one notification, results file as its button
```

**Say**

- Run Faker is where the two backends really differ: faker-js runs in the extension, snowfakery is a Python CLI the extension starts.
- Both end in the same shape, so the insert has one path.
- The insert reads the object order from the run's relationship levels: level 0 first.
- A lookup in the data set holds a reference name. After each file is inserted, later files have those names replaced by the Ids the org returned.
- Every attempt leaves a results file. The notification's button opens it.

---

## Slide 5 — The layers

```mermaid
flowchart TB
    L5["5 Commands<br/>extension.ts, ExtensionCommandService"]
    L4["4 Features<br/>RecipeCockpitService, PicklistDependency services, TreecipeSideBarService"]
    L3["3 Generation and insert<br/>DirectoryProcessingService, RecipeService, RelationshipService,<br/>faker services and processors, CollectionsApiService, ScratchOrgService"]
    L2["2 Metadata model<br/>ObjectInfoWrapper, XMLProcessingService, RecordTypeService,<br/>ValidationRuleAnalyzerService, GlobalValueSetSingleton"]
    L1["1 Platform<br/>ConfigurationService, VSCodeWorkspace, SalesforceOrgService,<br/>SalesforceCli, ErrorHandlingService"]
    L0["0 Leaves, import no other service<br/>SalesforceApiName, RecipeYamlScalar, RecipeWriter, RunArtifacts,<br/>SfdxProjectService, CockpitKit, DatasetSourceService and others"]

    L5 --> L4 --> L3 --> L2 --> L1 --> L0
```

**Say**

- One rule: a folder imports only its own layer or a lower one, and never in a cycle.
- The table is `SERVICE_LAYERS` in one test file. That test fails the build on an upward import ([ADR 0002](adr/0002-layers-enforced-by-a-test.md)).
- Layer 0 is where shared rules live: what counts as an api name, how a value is made safe for YAML. They import nothing so anything can use them.
- When a lower layer needs something from a higher one, the code moves down. It is never imported upward.

**Open** `src/treecipe/src/tests/ServiceLayers.test.ts`

---

## Slide 6 — The two features on top

```mermaid
flowchart LR
    subgraph COCKPIT["Recipe Cockpit, deck 09"]
        PANEL["Webview panel"]
        HUB["Hub and tab hosts"]
        PANEL <-->|"messages"| HUB
    end
    subgraph PICK["Picklist dependencies, deck 10"]
        SPEC["Apex specs + manifest"]
        CHECK["Check in an org"]
        SPEC --> CHECK
    end
    PIPE["Generate, Run Faker, Insert<br/>decks 01 to 07"]
    META["Metadata reading<br/>deck 03"]
    ORGS["Orgs and CLI<br/>deck 08"]

    HUB -->|"runs the same commands"| PIPE
    HUB --> ORGS
    PICK --> META
    CHECK --> ORGS
```

**Say**

- The Recipe Cockpit is a screen over the same three steps. It runs the same commands and reads the same files, so it adds no second generation path.
- Picklist dependencies is a separate pipeline: metadata in, Apex test classes out, run in an org to prove the deployed dependencies match the source.
- Both features sit at layer 4. They use everything below and nothing below knows they exist.
- From here, pick a deck. 01 to 07 in order follow one piece of work end to end.

**Next** [Deck 01 — Commands and doors](01-commands-and-doors.md)
