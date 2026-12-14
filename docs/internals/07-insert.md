# Deck 07 — Insert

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
    FAKER["Run Faker"]
    INS["Insert"]:::here

    CMD --> CFG --> META --> GEN --> REL --> FAKER --> INS
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Input: a data set folder and a connection to one org.
- Output: records in the org, and a results file that says what happened to every record.
- This is the last step, and the only one that writes to something outside the workspace.

---

## Slide 2 — Before the first request

```mermaid
flowchart TB
    A["Pick an org<br/>only orgs that answer a ping are listed"]
    B["Open one connection by username"]
    C{"Org type allowed?"}
    C1["Warning naming the org.<br/>Nothing is written."]
    D["AllOrNone? asked once"]
    E["Read the org: record type Ids,<br/>describe of the data set's objects"]
    F["Order the files by relationship level"]

    A --> B --> C
    C -->|"no"| C1
    C -->|"yes"| D --> E --> F
```

**Say**

- The org type is asked on the same connection that will insert, after connecting. A local label cannot be trusted to tell production from a sandbox.
- The palette command allows a sandbox, a scratch org or a Developer Edition org. The cockpit's insert is stricter: sandbox or scratch only. Two rules on purpose ([ADR 0012](adr/0012-two-insert-org-rules.md)).
- A recipe names a record type by developer name. The org's Id for it is looked up here and swapped in.
- Fields the org fills itself (formulas, auto numbers) are left out, and one warning says which.

**Open** `src/treecipe/src/CollectionsApiService/CollectionsApiService.ts` (`insertDataSetFolderIntoOrg`)

---

## Slide 3 — What happens to each file

```mermaid
sequenceDiagram
    participant S as CollectionsApiService
    participant Org as Org
    participant A as InsertAttempts results file

    loop each object file, lowest level first
        S->>S: replace referenceIds with Ids already created
        S->>S: split into rounds (a record that points at a record in the same file waits)
        S->>Org: Collections API insert
        Org-->>S: Id or error per record
        S->>S: remember referenceId → Id
        S->>A: append this file's results
    end
    alt AllOrNone and something failed
        S->>Org: delete the records already saved
    end
```

**Say**

- The whole trick is one map: `referenceId → Id`. Each file adds to it, and each later file reads from it.
- Replacement is one pass over a file with a map lookup. A pattern per record took 15 seconds on a 10,000-record file.
- A self-lookup (an Account whose parent is another Account in the same file) is handled by rounds: parents in one request, children in the next.
- With AllOrNone, a failure removes what earlier files saved, so the org is left as it was.
- A request that throws is still written to the results file, so there is always something to open.

---

## Slide 4 — Hand-off

```mermaid
flowchart LR
    INS["CollectionsApiService"]:::here
    ORG["SalesforceOrgService<br/>connection, describe, org type"]
    ATT["DatasetInsertAttemptService<br/>insertAttemptSummary file"]
    TRI["InsertFailureTriage<br/>first error → which<br/>Troubleshooting sub-tab"]
    NOTE["One notification<br/>button: View errors"]

    INS --> ORG
    INS --> ATT --> TRI
    INS --> NOTE
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- Downward, the insert leans on `SalesforceOrgService` for everything about the org (deck 08).
- Outward, it leaves a summary per attempt. The cockpit reads those to show a data set's status and history.
- `InsertFailureTriage` reads the first error of a failed insert and names the Troubleshooting sub-tab that error belongs to.
- One outcome, one notification. Its button opens the results file after checking the file exists and is in the workspace.

**Decisions behind this deck** [ADR 0012](adr/0012-two-insert-org-rules.md) · [ADR 0009](adr/0009-org-access-in-process.md)

**Next** [Deck 08 — Orgs and the Salesforce CLI](08-orgs-and-cli.md)
