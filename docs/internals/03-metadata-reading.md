# Deck 03 — Metadata reading

Five slides, about 25 minutes. Layers 2 and 3. [Back to the index](README.md)

---

## Slide 1 — Where it shows up

```mermaid
flowchart LR
    CMD["Commands"]
    CFG["Configuration"]
    META["Metadata reading"]:::here
    GEN["Recipe generation"]
    REL["Relationship trees"]
    FAKER["Run Faker"]
    INS["Insert"]

    CMD --> CFG --> META --> GEN --> REL --> FAKER --> INS
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Input: a checked path to an `objects/` directory in Salesforce source format.
- Output: an `ObjectInfoWrapper`, one `ObjectInfo` per object, each with its fields, record types, relationships and the recipe text for the object.
- `DirectoryProcessor` owns the walk. Everything else in this deck is something it calls for one file.

---

## Slide 2 — What the walk reads

```mermaid
flowchart TB
    OBJ["objects/Account/"]
    F["fields/*.field-meta.xml"]
    RT["recordTypes/*.recordType-meta.xml"]
    VR["validationRules/*.validationRule-meta.xml"]
    GVS["globalValueSets/ (beside objects/)"]

    XP["XmlFileProcessor<br/>→ XMLFieldDetail"]
    RTS["RecordTypeService<br/>→ record type map"]
    VRA["ValidationRuleAnalyzerService<br/>→ one constraint per rule"]
    SING["GlobalValueSetSingleton<br/>loaded once per run"]
    OI["ObjectInfo<br/>Fields, RecordTypesMap,<br/>RelationshipDetail, FullRecipe"]

    OBJ --> F --> XP --> OI
    OBJ --> RT --> RTS --> OI
    OBJ --> VR --> VRA --> OI
    GVS --> SING -.->|"picklist values"| XP
```

**Say**

- One object directory, three kinds of file, one parser each. Each parser is small and can be tested with one XML fixture.
- Global value sets live outside `objects/`, so they are loaded once before the walk and looked up by name.
- A validation rule is read only when it is active and has one of a few single-field shapes. Anything else is reported as "not applied", never guessed at.
- A validation rule file that fails to parse is a rule not applied. It does not fail the run.

**Open** `src/treecipe/src/DirectoryProcessingService/DirectoryProcessor.ts` (`processDirectory`, `processFieldsDirectory`)

---

## Slide 3 — What happens to one field file

```mermaid
sequenceDiagram
    participant D as DirectoryProcessor
    participant X as XmlFileProcessor
    participant W as ObjectInfoWrapper helpers
    participant R as RecipeService

    D->>X: parse this field file
    X-->>D: XMLFieldDetail (type, precision, picklist values, formula ...)
    D->>W: standard read-only field? standard parent? compound?
    W-->>D: read-only reason, referenceTo, parts
    D->>R: recipe value for this field
    R-->>D: one line of recipe text
    D->>D: add FieldInfo, append the line to the object's recipe
```

**Say**

- Reading and generating are interleaved: one field in, one recipe line out. Deck 04 is what happens inside that `RecipeService` call.
- Source metadata leaves things out. A standard `Name` or address field has no `<type>`, and `Account.ParentId` has no `<referenceTo>`. Small lookup tables in `ObjectInfoWrapper/` fill those gaps, keyed by `Object.Field`.
- Compound fields (Address, Geolocation, a person's Name) are expanded into their parts here, because only the parts can be inserted.
- Controlling picklists are ordered before their dependents, since faker-js evaluates fields in order.

**Open** `src/treecipe/src/XMLProcessingService/XmlFileProcessor.ts`, `src/treecipe/src/ObjectInfoWrapper/`

---

## Slide 4 — Two rules the walk never breaks

| Rule | Why | Held by |
|---|---|---|
| Every folder is read in name order, sorted with `<` | The file system's order differs by machine and used to renumber trees and reorder fields | `readDirectoryInNameOrder`, and the golden test run with folders reversed |
| An object enters the map only if its name is a Salesforce api name | A directory name or `<referenceTo>` comes from the repository; a line break in one could start a recipe line | `ObjectInfoWrapper.addKeyToObjectInfoMap`, which returns `false` and records the skip |

**Say**

- These two rules are the reason the next decks can trust what they are handed.
- Order is fixed once, where data is loaded. Nothing downstream re-sorts.
- A refused object is listed in one warning after the walk. The run continues without it.
- The alternatives we did not take are in [ADR 0004](adr/0004-deterministic-output.md) and [ADR 0003](adr/0003-names-rejected-values-escaped.md).

---

## Slide 5 — Hand-off

```mermaid
flowchart LR
    DP["DirectoryProcessor"]:::here
    RS["RecipeService<br/>per field, during the walk"]
    REL["RelationshipService<br/>once, after the walk"]
    OUT["createRecipeFilesInSubdirectory<br/>writes the run folder"]

    DP -->|"XMLFieldDetail"| RS
    RS -->|"recipe line"| DP
    DP -->|"ObjectInfoWrapper"| REL
    REL -->|"one recipe per tree"| OUT
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Two hand-offs. During the walk, each field goes to `RecipeService` and a line comes back (deck 04).
- After the walk, the whole wrapper goes to `RelationshipService`, which groups the objects into trees (deck 05).
- `DirectoryProcessor` then writes the files. It reports progress through a small interface with no VS Code in it, so the walk runs in a plain test.

**Decisions behind this deck** [ADR 0003](adr/0003-names-rejected-values-escaped.md) · [ADR 0004](adr/0004-deterministic-output.md)

**Next** [Deck 04 — Recipe generation](04-recipe-generation.md)
