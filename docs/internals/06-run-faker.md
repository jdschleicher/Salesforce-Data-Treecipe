# Deck 06 — Run Faker

Four slides, about 20 minutes. Layers 0 and 3. [Back to the index](README.md)

---

## Slide 1 — Where it shows up

```mermaid
flowchart LR
    CMD["Commands"]
    CFG["Configuration"]
    META["Metadata reading"]
    GEN["Recipe generation"]
    REL["Relationship trees"]
    FAKER["Run Faker"]:::here
    INS["Insert"]

    CMD --> CFG --> META --> GEN --> REL --> FAKER --> INS
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Input: one recipe `.yml` file a person or the cockpit picked.
- Output: a data set folder under `FakeDataSets/`, one `collectionsApi-<Object>.json` per object.
- This is the only step where the recipe's expressions are actually run.

---

## Slide 2 — Two processors, one shape out

```mermaid
flowchart TB
    CMD["runFakerGenerationByRecipeFile"]
    FACT["RecipeFakerServiceFactory"]
    I["IFakerRecipeProcessor<br/>generateFakeDataBySelectedRecipeFile<br/>transformFakerJsonDataToCollectionApiFormattedFilesBySObject"]
    FJ["FakerJSRecipeProcessor<br/>loads the YAML, evaluates each<br/>expression in the extension"]
    SF["SnowfakeryRecipeProcessor<br/>starts the snowfakery CLI,<br/>reads its JSON"]
    OUT["Records grouped by object,<br/>each with a referenceId"]

    CMD --> FACT --> I
    I --> FJ --> OUT
    I --> SF --> OUT
```

**Say**

- The interface has two methods: make the data, then reshape it by object. The command only knows the interface.
- faker-js needs no setup: the library ships in the extension. snowfakery is Python and must be on the machine.
- Both write a `referenceId` on each record. For faker-js it carries the record's nickname; a snowfakery record has no nickname, so it is `<Object>_Reference_<row>`.
- Marker values such as `READ ONLY` are dropped here, so they never reach an org.

**Open** `src/treecipe/src/FakerRecipeProcessor/IFakerRecipeProcessor.ts`

---

## Slide 3 — What happens inside the faker-js processor

```mermaid
flowchart TB
    A["Load the recipe YAML"]
    B["For each object block,<br/>repeat count times"]
    C["Order fields: controlling<br/>picklists before dependents"]
    D["Evaluate each field's expression"]
    E["Dependent picklist:<br/>match the when: condition,<br/>pick from its choices"]
    F["Walk into friends:<br/>with the parent's record known"]
    G["Replace nickname references<br/>with referenceIds"]
    H["Records by object"]

    A --> B --> C --> D --> E --> F --> G --> H
    F -.->|"each child block"| B
```

**Say**

- A faker-js value is a JavaScript expression between `${{` and `}}`. That is why deck 04 was strict about what gets written there.
- Friends are processed with their parent record in hand, so a child's lookup resolves to that parent.
- Small fidelity fixes live at load time, not in the recipe: the line break a YAML `|` block adds is removed when the recipe is loaded, so recipes already on disk keep working ([ADR 0011](adr/0011-fix-at-load-not-at-write.md)).
- A recipe that fails to load opens at the line to fix, with a message that names the likely cause.

**Open** `src/treecipe/src/FakerRecipeProcessor/FakerJSRecipeProcessor/FakerJSRecipeProcessor.ts`

---

## Slide 4 — Hand-off

```mermaid
flowchart LR
    P["Recipe processor"]:::here
    DS["FakeDataSets/dataset/<br/>collectionsApi-Object.json per object"]
    SRC["BaseArtifactFiles/<br/>datasetSource.json: which recipe,<br/>record counts"]
    INS["Insert Data Set by Directory,<br/>or the cockpit's insert"]

    P --> DS --> INS
    P --> SRC
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Again the hand-off is a folder. A data set can be inspected, committed, or inserted many times.
- `DatasetSourceService` records which recipe a data set came from. The cockpit's "Previously Used Data Sets" reads that.
- When the cockpit starts this command it has already asked the person, so it passes a one-time token and the modal is skipped once ([ADR 0010](adr/0010-run-faker-confirmation-token.md)).
- Next: the folder goes to an org.

**Decisions behind this deck** [ADR 0001](adr/0001-shared-rules-outside-the-backends.md) · [ADR 0010](adr/0010-run-faker-confirmation-token.md) · [ADR 0011](adr/0011-fix-at-load-not-at-write.md)

**Next** [Deck 07 — Insert](07-insert.md)
