# Deck 09 — Recipe Cockpit

Six slides, about 30 minutes. Layers 0 and 4. [Back to the index](README.md)

This deck is the map of the cockpit's structure. What each tab does for a user is in [`docs/RECIPE-COCKPIT-GUIDE.md`](../RECIPE-COCKPIT-GUIDE.md).

---

## Slide 1 — Where it shows up

```mermaid
flowchart TB
    COCK["Recipe Cockpit"]:::here
    G["Generate Treecipe"]
    F["Run Faker by Recipe"]
    I["Insert"]
    FILES["Run folders and data sets on disk"]
    ORGS["Orgs and CLI"]

    COCK -->|"runs the command"| G
    COCK -->|"runs the command"| F
    COCK --> I
    COCK -->|"reads, and patches recipes"| FILES
    COCK --> ORGS
    G --> FILES
    F --> FILES
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- The cockpit is a screen over the pipeline of decks 01 to 07. It builds its view from the files a run left on disk.
- It does not generate recipes itself. It runs the same commands and then edits their output.
- It is the largest module by far, so the rest of this deck is about how it is kept in pieces.
- It ships behind a workspace setting, checked in the command handler ([ADR 0008](adr/0008-feature-flag-in-the-handler.md)).

---

## Slide 2 — Two halves and a message channel

```mermaid
flowchart LR
    subgraph HOST["Extension host (Node)"]
        HUB["RecipeCockpitService<br/>the hub"]
        TABS["Tab hosts<br/>Treecipe, Adapter, Query,<br/>Datasets, Branches, Troubleshooting"]
        HUB --> TABS
    end
    subgraph WEB["Webview (browser)"]
        PANEL["panel/ modules<br/>one per section of the screen"]
    end
    HUB -->|"postMessage: the model"| PANEL
    PANEL -->|"postMessage: a name or an index"| HUB
```

**Say**

- The host can read files and reach orgs. The webview can only draw and send messages.
- The page itself carries no data. The shell builder takes a nonce and nothing else; every value arrives by message and is written as text ([ADR 0007](adr/0007-webview-trust-boundary.md)).
- The panel never sends a path, an org or a value it could choose. It sends "row 3 of tree 2", and the host looks up what that means.
- The same panel code is checked TypeScript, bundled at build time into one script ([ADR 0013](adr/0013-panel-as-checked-modules.md)).

**Open** `src/treecipe/src/RecipeCockpitService/RecipeCockpitShell.ts`, `src/treecipe/src/RecipeCockpitService/panel/`

---

## Slide 3 — What happens when a button is clicked

```mermaid
sequenceDiagram
    participant P as Panel
    participant H as Hub
    participant T as Tab host
    participant W as Service that does the work

    H->>P: model (render sequence 7), allow-list pending
    P->>H: rendered 7
    H->>H: allow-list becomes active
    P->>H: click: insertTree, tree index 2
    H->>H: routePanelMessage: is index 2 in the active allow-list?
    H->>T: action
    T->>P: confirm in the panel
    P->>T: confirmed
    T->>T: plan again, check every guard again
    T->>W: do it
    W-->>T: outcome
    T-->>P: one VS Code notification, lock released
```

**Say**

- An action is allowed only if it was derived from what the panel actually drew. The list is pending until the panel echoes that render back.
- `routePanelMessage` is a pure function: a message and the state in, an action out. Every decision is tested without a webview.
- Confirmations are asked in the panel, and the host checks everything again after the answer. Things can change while a person reads.
- A run's outcome is one notification with its file as the button. It is never a line in the panel.

**Open** `src/treecipe/src/RecipeCockpitService/RecipeCockpitService.ts` (`routePanelMessage`, `executePanelAction`)

---

## Slide 4 — How the code is split

| Rule | Example |
|---|---|
| One section of the screen is one panel module | `panel/treecipe/fieldRows/`, `panel/adapter/`, `panel/query/` |
| One run is one host file | `RecipeCockpitBranchHeatRun.ts`, `RecipeCockpitTreecipeInsert.ts` |
| A tab's host half is its own file, handed its commands by the hub | `RecipeCockpitQueryHost.ts`, `RecipeCockpitAdapterHost.ts` |
| A rule the panel and the host both need is one file that imports nothing | `RecipeCockpitTreeBranches.ts`, `RecipeCockpitFakerValueExample.ts` |
| Words on screen live in `*Constants.ts` files that import nothing | `RecipeCockpitQueryTabConstants.ts` |

**Say**

- The hub keeps what every tab shares: the panel's lifecycle, the allow-lists, run locks, confirmations.
- A tab host reads the hub through a narrow type listing exactly the names it uses. A test fails on a name listed and unused, or used and unlisted.
- A file that would gain a second section, a second run or about 150 lines gets a new module instead.
- Shared look and behaviour (palette, buttons, icons, the confirmation) is `CockpitKit`, at layer 0, so a second cockpit could use it.

**Open** `src/treecipe/src/RecipeCockpitService/DESIGN.md` (start at "Gate, doors and the shell")

---

## Slide 5 — Writing a recipe without breaking it

```mermaid
flowchart LR
    A["Person changes a field<br/>in the cockpit"]
    B["Tab host plans the edit"]
    W["RecipeCockpitRecipeWriter<br/>text in, text + edit or<br/>a typed refusal out"]
    F["Recipe file:<br/>only the touched lines change"]
    S["Sidecar files<br/>fixedValues.json, removedTodos.json"]

    A --> B --> W --> F
    B --> S
```

**Say**

- A recipe carries meaning in its comments: the TODOs say which lookup needs wiring, which record type to pick. A YAML load-and-dump would drop them.
- So the writer patches lines. Every line it did not touch is byte-identical afterwards, line endings included ([ADR 0014](adr/0014-patch-lines-not-yaml.md)).
- When it is not sure which line is meant (a duplicate field, say) it refuses with a reason. It does not guess.
- Removing a field comments it out under a marker, so it can be restored exactly.
- The writer imports nothing, so `RecipeService` uses it too without either knowing the other.

**Open** `src/treecipe/src/RecipeWriter/RecipeCockpitRecipeWriter.ts`

---

## Slide 6 — Hand-off

```mermaid
flowchart LR
    COCK["Recipe Cockpit"]:::here
    CMD["Commands<br/>deck 01"]
    INS["CollectionsApiService<br/>deck 07"]
    ORGS["SalesforceOrgService<br/>deck 08"]
    WR["RecipeWriter"]
    ART["RunArtifacts,<br/>DatasetSourceService,<br/>DatasetInsertAttemptService"]

    COCK --> CMD
    COCK --> INS
    COCK --> ORGS
    COCK --> WR
    COCK --> ART
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Everything the cockpit hands off to is a module you have already seen. That is the point of the layering.
- Org writes from the cockpit reach only a sandbox or scratch org, checked again on the connection that writes ([ADR 0012](adr/0012-two-insert-org-rules.md)).
- Every path the host opens or writes is checked to be inside the workspace, when the model is built and again when it is used.
- To go deeper on one tab, open the cockpit's `DESIGN.md` at that tab's heading.

**Decisions behind this deck** [ADR 0007](adr/0007-webview-trust-boundary.md) · [ADR 0008](adr/0008-feature-flag-in-the-handler.md) · [ADR 0012](adr/0012-two-insert-org-rules.md) · [ADR 0013](adr/0013-panel-as-checked-modules.md) · [ADR 0014](adr/0014-patch-lines-not-yaml.md)

**Next** [Deck 10 — Picklist dependencies](10-picklist-dependencies.md)
