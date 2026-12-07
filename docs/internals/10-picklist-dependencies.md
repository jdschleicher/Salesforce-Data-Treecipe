# Deck 10 — Picklist dependencies

Five slides, about 25 minutes. Layer 4. [Back to the index](README.md)

This deck is the map. The full design, including the Apex runtime and the security model, is [`docs/PICKLIST-DEPENDENCY-TECHNICAL-DESIGN.md`](../PICKLIST-DEPENDENCY-TECHNICAL-DESIGN.md).

---

## Slide 1 — Where it shows up

```mermaid
flowchart LR
    XML["Field metadata<br/>valueSettings"]
    GEN["Generate tests"]:::here
    CHK["Run check"]:::here
    EXP["Explorer"]:::here
    WB["Update metadata<br/>from specs"]:::here
    ORG[("Org")]

    XML --> GEN --> CHK --> EXP
    CHK --> ORG
    EXP --> WB --> XML
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- A separate pipeline from recipes. It shares the metadata reading and the org platform and nothing else.
- The question it answers: do the dependent picklists deployed in this org match what the source says?
- It is a loop. Metadata becomes tests, tests run in an org, results are explored, and a spec can be written back into the metadata.
- Four commands, five services.

---

## Slide 2 — Generation: one model, two outputs

```mermaid
flowchart TB
    XML["objects/*/fields with<br/>controllingField + valueSettings"]
    T["PicklistDependencyTestService<br/>builds spec details in memory"]
    APEX["SDT-prefixed Apex classes<br/>in the user's package directory"]
    MAN["PicklistDependencyManifestService<br/>treecipe/PicklistDependencySpecs/manifest.json"]
    SUM["Generation summary<br/>skipped fields and why"]

    XML --> T
    T --> APEX
    T --> MAN
    T --> SUM
```

**Say**

- One in-memory model is written out twice in one run: as Apex for the org, and as a manifest for the Explorer.
- Every generated class starts with `SDT`, so it cannot collide with the project's own Apex.
- The manifest is the single source for the Explorer. The Explorer never re-reads the XML, so the screen and the Apex cannot drift apart ([ADR 0015](adr/0015-spec-manifest-single-source.md)).
- A field that cannot be handled is skipped with a named reason in the summary.

**Open** `src/treecipe/src/PicklistDependencyTestService/PicklistDependencyTestService.ts`, `src/treecipe/src/PicklistDependencyManifestService/PicklistDependencyManifestService.ts`

---

## Slide 3 — What happens when the check runs

```mermaid
sequenceDiagram
    participant C as ExtensionCommandService
    participant K as PicklistDependencyCheckService
    participant O as SalesforceOrgService
    participant Org as Org

    C->>K: run the check against this org
    K->>O: connection
    K->>Org: is the test suite's member class deployed?
    alt not deployed
        K->>Org: deploy the classes (after confirmation)
    end
    K->>Org: run the suite (Tooling API)
    loop until finished, up to 10 minutes
        K->>Org: job status?
    end
    Org-->>K: test results
    K-->>C: results.json + report.md, one summary
```

**Say**

- The tests run in the org because only the org knows its live dependency matrix. The Apex reads it from describe and compares it with the spec.
- "Is it deployed?" asks about suite membership, not suite existence. An empty suite runs zero tests and reports success.
- A cancel aborts the run in the org, and the message says whether the abort landed.
- An answer with an unknown shape is treated as a failure, never as a pass.

**Open** `src/treecipe/src/PicklistDependencyCheckService/PicklistDependencyCheckService.ts`

---

## Slide 4 — The Explorer and the writeback

```mermaid
flowchart LR
    MAN["manifest.json"]
    RES["Latest results.json"]
    EXP["PicklistDependencyExplorerService<br/>view model + webview shell"]
    PANEL["Explorer panel"]
    WB["PicklistDependencyMetadataWriterService"]
    XML["Field metadata XML"]

    MAN --> EXP
    RES -->|"overlay: which combinations failed"| EXP
    EXP --> PANEL
    MAN --> WB -->|"only the valueSettings<br/>region is rewritten"| XML
```

**Say**

- The Explorer draws the structure from the manifest and lays the latest run's failures over it.
- It follows the same webview rules as the cockpit: the shell takes only a nonce, and data arrives by message.
- A failure is reported by *controlling* value, but the XML is organised by *dependent* value. The writer exists to do that one transposition.
- Writeback merges. Only a spec that claims to be exhaustive may remove a pairing. Silence is never read as "delete".
- Anything that spans a run is keyed by object and field, because `Status__c` exists on many objects.

**Open** `src/treecipe/src/PicklistDependencyExplorerService/DESIGN.md`, `src/treecipe/src/PicklistDependencyMetadataWriterService/DESIGN.md`

---

## Slide 5 — Hand-off

```mermaid
flowchart LR
    PD["Picklist dependency services"]:::here
    META["XmlFileProcessor,<br/>RecordTypeService,<br/>GlobalValueSetSingleton"]
    ORGS["SalesforceOrgService,<br/>SalesforceCli"]
    DISK["Workspace: Apex classes,<br/>manifest, results"]

    PD --> META
    PD --> ORGS
    PD --> DISK
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Downward this feature uses the same parsers as recipe generation (deck 03) and the same org platform (deck 08).
- The deploy is one of the remaining `sf` calls. The query and the test run go over the in-process connection ([ADR 0009](adr/0009-org-access-in-process.md)).
- Everything it writes passes a workspace containment check first.
- That closes the set. Back to the [index](README.md) for the ADR list.

**Decisions behind this deck** [ADR 0015](adr/0015-spec-manifest-single-source.md) · [ADR 0009](adr/0009-org-access-in-process.md) · [ADR 0007](adr/0007-webview-trust-boundary.md)
