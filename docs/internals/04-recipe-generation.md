# Deck 04 — Recipe generation

Five slides, about 25 minutes. Layers 0 and 3. [Back to the index](README.md)

---

## Slide 1 — Where it shows up

```mermaid
flowchart LR
    CMD["Commands"]
    CFG["Configuration"]
    META["Metadata reading"]
    GEN["Recipe generation"]:::here
    REL["Relationship trees"]
    FAKER["Run Faker"]
    INS["Insert"]

    CMD --> CFG --> META --> GEN --> REL --> FAKER --> INS
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Input: one parsed field (`XMLFieldDetail`) and the object's record types.
- Output: one line of recipe text, for example `Amount__c: ${{ faker.finance.amount(...) }}`.
- `RecipeService` decides *what* the value should be. A faker service decides *how to write it* for one backend.

---

## Slide 2 — One service, two backends

```mermaid
flowchart TB
    RS["RecipeService<br/>shared rules: field type, record types,<br/>validation rules, read-only, name guards"]
    I["IRecipeFakerService<br/>one method per kind of value"]
    FJ["FakerJSRecipeFakerService<br/>JavaScript expressions"]
    SF["SnowfakeryRecipeFakerService<br/>Jinja expressions"]
    FACT["RecipeFakerServiceFactory<br/>reads selectedFakerService"]

    FACT --> RS
    RS --> I
    I --> FJ
    I --> SF
```

**Say**

- The setting picks the backend once, in the factory. `RecipeService` never branches on which one it has.
- A backend's job is narrow: given a type, precision, length or list of values, return the expression text.
- Everything that should be true in both backends is decided in `RecipeService`, so there is one copy to get right ([ADR 0001](adr/0001-shared-rules-outside-the-backends.md)).
- A new field type means one method in the interface and one implementation in each backend. The compiler tells you if one is missing.

**Open** `src/treecipe/src/RecipeFakerService.ts/IRecipeFakerService.ts` (note: `RecipeFakerService.ts` is a directory)

---

## Slide 3 — What happens when a field arrives

```mermaid
flowchart TB
    A["XMLFieldDetail arrives"]
    B{"Read only?<br/>formula, roll-up, auto number"}
    B1["READ ONLY marker line"]
    C{"Name is an api name?"}
    C1["TODO ... SKIPPED comment"]
    D["Look up the type<br/>precision and scale → max and decimals"]
    E{"Picklist?"}
    E1["Values through the backend's escaper<br/>record type variants as comment lines<br/>dependent picklist: when / choices"]
    F{"Validation rule<br/>on this field?"}
    F1["Constrained expression<br/>+ Driven by ValidationRule line"]
    G["One recipe line"]

    A --> B
    B -->|"yes"| B1
    B -->|"no"| C
    C -->|"no"| C1
    C -->|"yes"| D --> E
    E -->|"yes"| E1 --> F
    E -->|"no"| F
    F -->|"yes"| F1 --> G
    F -->|"no"| G
```

**Say**

- Read top to bottom: this is the order of the checks in `getRecipeFakeValueByXMLFieldDetail` and `appendFieldRecipeToObjectRecipe`.
- The type drives everything. For numbers, `left_digits = precision - scale`, `max = 10^left_digits - 1`, `dec = scale`.
- When Treecipe cannot produce a value it writes a `### TODO` comment a person can search for. It never writes a guess.
- A lookup is one of those TODOs at this point. Deck 05 replaces it with the parent's nickname where it can.

**Open** `src/treecipe/src/RecipeService/RecipeService.ts`

---

## Slide 4 — Untrusted text into an executable file

```mermaid
flowchart LR
    V["Picklist VALUE<br/>from metadata"]
    N["Field or record type NAME<br/>from metadata"]
    EJ["escapePicklistValueForJavaScriptString"]
    ES["escapePicklistValueForJinjaStringLiteral"]
    Y["RecipeYamlScalar<br/>line breaks, quoting"]
    API["SalesforceApiName<br/>is it an api name?"]
    REC["Recipe line"]
    SKIP["TODO ... SKIPPED"]

    V --> EJ --> Y --> REC
    V --> ES --> Y
    N --> API
    API -->|"yes"| REC
    API -->|"no"| SKIP
```

**Say**

- A recipe is run: faker-js evaluates `${{ … }}` as JavaScript and snowfakery renders Jinja. So a picklist value written raw is code a repository author chose.
- Values are **escaped**, once per language, plus a shared YAML half because the two YAML parsers disagree on what ends a line.
- Names are **rejected**, not quoted. A quoted key is valid YAML but names a field no org can have ([ADR 0003](adr/0003-names-rejected-values-escaped.md)).
- One test builds a recipe with every place a picklist value can land and runs a list of hostile values through both backends. A new sink is added there.
- Record type variants of a picklist are written as comment lines so the whole file still loads ([ADR 0005](adr/0005-record-type-variants-as-comments.md)).

**Open** `src/treecipe/src/RecipeYamlScalar/RecipeYamlScalar.ts`, `src/treecipe/src/SalesforceApiName/SalesforceApiName.ts`

---

## Slide 5 — Hand-off

```mermaid
flowchart LR
    RS["RecipeService"]:::here
    DP["DirectoryProcessor<br/>collects lines into<br/>ObjectInfo.FullRecipe"]
    REL["RelationshipService<br/>combines object recipes<br/>into tree recipes"]

    RS -->|"one line per field"| DP
    DP -->|"every object's recipe"| REL
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- What leaves here is text: each object has one finished block of recipe, with a nickname and its fields.
- Lookups in those blocks are still TODOs. The next module knows which objects are parents of which, and wires them.
- A workspace with no record types and no validation rules writes exactly what it wrote before those features existed. New optional data is set only when present.

**Decisions behind this deck** [ADR 0001](adr/0001-shared-rules-outside-the-backends.md) · [ADR 0003](adr/0003-names-rejected-values-escaped.md) · [ADR 0005](adr/0005-record-type-variants-as-comments.md)

**Next** [Deck 05 — Relationship trees](05-relationship-trees.md)
