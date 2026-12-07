# Deck 05 — Relationship trees

Five slides, about 25 minutes. Layer 3. [Back to the index](README.md)

---

## Slide 1 — Where it shows up

```mermaid
flowchart LR
    CMD["Commands"]
    CFG["Configuration"]
    META["Metadata reading"]
    GEN["Recipe generation"]
    REL["Relationship trees"]:::here
    FAKER["Run Faker"]
    INS["Insert"]

    CMD --> CFG --> META --> GEN --> REL --> FAKER --> INS
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Input: every object, each with a finished recipe block and a list of its lookup fields.
- Output: a small number of recipe files, one per "tree" of related objects, with the objects in an order that can be inserted.
- This is the step that gives the product its name.

---

## Slide 2 — From lookups to trees

```mermaid
flowchart TB
    subgraph T1["Tree 1: Account-thru-Order_Item__c"]
        A["Account<br/>level 0"]
        C["Contact<br/>level 1"]
        O["Order__c<br/>level 1"]
        OI["Order_Item__c<br/>level 2"]
        A --> C
        A --> O --> OI
    end
    subgraph T2["Tree 2: Lead-ONLY"]
        L["Lead<br/>level 0"]
    end
```

**Say**

- Objects joined by a lookup, in either direction, are one tree. An object with no relationships is a tree of one, named `<Object>-ONLY`.
- A tree's folder is named after its first and last object: `Account-thru-Order_Item__c`.
- An object's level is the longest path to it from a root. Level 0 is inserted first.
- A lookup cycle is cut at the lookup that closes it in a name-order walk. The cut lookup stays a TODO for a person to resolve.

**Open** `src/treecipe/src/RelationshipService/RelationshipService.ts` (`processAllRelationships`, `calculateRelationshipLevels`, `buildRelationshipTrees`)

---

## Slide 3 — What happens when the wrapper arrives

```mermaid
sequenceDiagram
    participant D as DirectoryProcessor
    participant R as RelationshipService
    participant S as SOQLTemplateService
    participant M as MermaidService

    D->>R: processAllRelationships(wrapper)
    R->>R: link each child and parent both ways
    R->>R: calculate levels, cutting cycles
    R->>R: build trees
    D->>R: generateSeparateRecipeFiles
    R->>R: combine object recipes, wire lookups to parents
    R-->>D: one recipe per tree
    D->>S: queries for this tree
    D->>M: ERD for this tree
    D-->>D: write recipe, SOQL template, ERD per tree
```

**Say**

- Three passes: link, level, group. Then one more to write each tree's recipe.
- "Wiring" replaces a lookup's `REFERENCE ID REQUIRED` TODO with the parent's nickname, but only where the parent is in the same tree and is inserted earlier.
- A standard lookup with no `<referenceTo>` in source gets its parent from one static map. A custom mapping in `treecipe.config.json` wins over it.
- The SOQL template and the ERD are drawn from the same tree, with the same name guards, so all three files agree.

---

## Slide 4 — The two backends lay a tree out differently

```mermaid
flowchart LR
    subgraph FJ["faker-js: nested"]
        direction TB
        FA["- object: Account"]
        FF["friends:"]
        FC["- object: Contact<br/>AccountId: Account_NickName"]
        FA --> FF --> FC
    end
    subgraph SN["snowfakery: flat"]
        direction TB
        SA["- object: Account"]
        SC["- object: Contact<br/>AccountId: reference to Account"]
        SA --- SC
    end
```

**Say**

- faker-js nests each child under its closest parent's `friends:`, so every parent record gets its own children.
- snowfakery stays flat: objects are listed level by level and a child points at a parent by reference.
- One walk decides where every block goes for both layouts. Neither backend has its own placement logic ([ADR 0006](adr/0006-nested-friends-and-flat-trees.md)).
- Several selected record types become several blocks of one object. By default only the first block carries the children.
- A known limit, stated in the design notes: in a flat snowfakery tree, copied children attach to the latest parent record.

**Open** `src/treecipe/src/RelationshipService/DESIGN.md`

---

## Slide 5 — Hand-off

```mermaid
flowchart LR
    REL["RelationshipService"]:::here
    RUN["GeneratedRecipes/recipe-timestamp/<br/>treecipeObjectsWrapper.json<br/>per tree: recipe .yml, SOQL .md, ERD .md"]
    P["A person edits the recipe,<br/>or the Recipe Cockpit does"]
    FAKER["Run Faker by Recipe"]

    REL --> RUN --> P --> FAKER
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- The hand-off is a folder on disk. This is the end of Generate Treecipe.
- The pause is deliberate. Recipes are meant to be read and tuned: counts, fixed values, the TODOs.
- `treecipeObjectsWrapper.json` travels with the run. The insert reads the levels from it later.
- Next, a person or the cockpit picks one recipe and runs the faker over it.

**Decisions behind this deck** [ADR 0006](adr/0006-nested-friends-and-flat-trees.md) · [ADR 0004](adr/0004-deterministic-output.md)

**Next** [Deck 06 — Run Faker](06-run-faker.md)
