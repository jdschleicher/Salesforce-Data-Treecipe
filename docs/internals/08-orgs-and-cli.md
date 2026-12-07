# Deck 08 — Orgs and the Salesforce CLI

Four slides, about 20 minutes. Layers 1 and 3. [Back to the index](README.md)

---

## Slide 1 — Where it shows up

```mermaid
flowchart TB
    INS["Insert<br/>deck 07"]
    COCK["Recipe Cockpit<br/>deck 09"]
    PICK["Picklist check<br/>deck 10"]
    ORGS["SalesforceOrgService"]:::here
    CLI["SalesforceCli"]:::here
    SCR["ScratchOrgService"]:::here
    ORG[("Org")]
    SF["sf process"]

    INS --> ORGS
    COCK --> ORGS
    COCK --> SCR
    PICK --> ORGS
    PICK --> CLI
    SCR --> CLI
    ORGS --> ORG
    CLI --> SF --> ORG
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- This is not a stop on the pipeline. It is the platform every feature that touches an org stands on.
- Two ways to reach an org: a connection inside the extension, or an `sf` process. The first is preferred; the second is one guarded function.
- The extension holds no credentials of its own. It uses the authorizations the person already made with the Salesforce CLI.

---

## Slide 2 — Listing orgs: only the ones that answer

```mermaid
flowchart TB
    A["A picker opens, busy"]
    B["Read the local authorizations"]
    B1["Read failed → list nothing"]
    C["Ping each org<br/>5 at a time, 20 s each, 60 s in all"]
    D{"Answered?"}
    D1["connected → shown"]
    D2["expired / not connected → left out"]
    E["Cache the answer for this session<br/>a failure is never cached"]

    A --> B
    B -->|"throws"| B1
    B --> C --> D
    D -->|"yes"| D1 --> E
    D -->|"no"| D2 --> E
```

**Say**

- Every org picker in the extension reads one list: `listConnectedOrgAuthorizations`.
- It fails closed. If the authorizations cannot be read, nothing is listed, never "everything, unchecked".
- A ping asks nothing else of an org. A test holds it to that one call.
- The cockpit's ⟳ refreshes the list. Two pickers opened during one check share it.

**Open** `src/treecipe/src/SalesforceOrgService/SalesforceOrgService.ts`

---

## Slide 3 — What happens when something must run `sf`

```mermaid
flowchart TB
    A["Caller builds an argument list"]
    B{"Org identifier matches<br/>the pattern?"}
    B1["Refused: a value starting<br/>with - never becomes a flag"]
    C{"Runs in the project folder?"}
    C1["Use the absolute sf found on PATH,<br/>skipping entries inside the project"]
    D["runSalesforceCli<br/>arguments only, no shell<br/>(Windows: shell, every argument quoted)"]
    E["Timeout or cancel<br/>kills the whole process tree"]

    A --> B
    B -->|"no"| B1
    B -->|"yes"| C
    C -->|"yes"| C1 --> D
    C -->|"no"| D
    D --> E
```

**Say**

- `runSalesforceCli` is the one place an `sf` process starts. A test lists every call site by file and method, so a new one cannot slip in unseen.
- A cloned repository controls its own folder. It could plant an `sf.cmd` there, so project-mode calls run the absolute `sf`.
- Nothing in the extension builds an `sf org delete` command.
- `ScratchOrgService` is the main remaining user: "+ New scratch org" plans the create, runs it, and reads the result.
- Why a connection first and the CLI second: [ADR 0009](adr/0009-org-access-in-process.md).

**Open** `src/treecipe/src/SalesforceCli/SalesforceCli.ts`, `src/treecipe/src/SalesforceCli/tests/SalesforceCliCallSites.test.ts`

---

## Slide 4 — Hand-off

```mermaid
flowchart LR
    ORGS["SalesforceOrgService"]:::here
    CONN["getConnection<br/>query, tooling, metadata, sobject"]
    DESC["describeObjects<br/>cached per org"]
    TYPE["queryOrganizationType<br/>IsSandbox"]
    BACK["Back to the caller:<br/>insert, cockpit, picklist check"]

    ORGS --> CONN --> BACK
    ORGS --> DESC --> BACK
    ORGS --> TYPE --> BACK
    classDef here fill:#1f2937,color:#ffffff,stroke:#111827
```

**Say**

- What callers get back is a connection and a few cached reads. They never see a token.
- An access token is never written, logged, shown in a notification or posted to a webview.
- A browser opens an org only through a one-time address, never one carrying a session id.
- Every answer from an org or the CLI is treated as untrusted: type-checked field by field before use.

**Decisions behind this deck** [ADR 0009](adr/0009-org-access-in-process.md) · [ADR 0012](adr/0012-two-insert-org-rules.md)

**Next** [Deck 09 — Recipe Cockpit](09-recipe-cockpit.md)
