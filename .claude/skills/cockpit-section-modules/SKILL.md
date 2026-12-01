---
name: cockpit-section-modules
description: Holds Recipe Cockpit front-end work to its module architecture — one section of the screen, one panel module; one run, one host file; rules the host also holds in a host-free file both import. Audits a diff (or a plan, before any code) for a section added inside another section's module, a second run grown inside an existing run's file, panel logic that repeats a host rule, and work redone on every redraw. Says which module each new section should be, and extracts it when asked. Run when planning any cockpit UI change, after any change under a panel/ folder or a cockpit host file, and as a step of the task and PR flows.
---

# /cockpit-section-modules

The Recipe Cockpit's webview was moved out of one template string into checked modules, a folder per tab and a file per section (#565, #637 to #657), and its host out of one hub into a file per tab and per run (#665 to #671, #688). That structure is what lets a person, or an agent, change one section by reading one file.

It erodes one feature at a time. A new section is easiest to write inside the file that already draws its neighbour, and every test still passes when it is. #751 did exactly that: the "Created first" block and its previews went into `AdapterNewRecords.ts` (530 to 719 lines, two sections in one file), and the chain's generate went into the one-object generate file, while the chain's insert got a file of its own. Nothing failed. This skill is the check a test cannot make: **did the new thing get a home of its own?**

`ServiceLayers.test.ts`, `RecipeCockpitTabHosts.test.ts` and `RecipeCockpitHubBounds.test.ts` hold what a test can: layers, the panel's host-free imports, each tab host's pattern and the hub's size. This skill does not repeat them. `/cockpit-row-style` judges how a list looks, `/readable-code` how a diff reads; this one judges **where the code lives**.

---

## The patterns

| # | Pattern | What it looks like here |
|---|---|---|
| 1 | **One section, one panel module.** A region of the screen with its own heading or group, its own controls, its own state and its own messages is one file under its tab's folder (`panel/adapter/`, `panel/treecipe/fieldRows/`, …). When it grows to several files it becomes a folder. | `panel/treecipe/recordTypes/RecordTypesSection.ts`, `panel/adapter/AdapterRetrieve.ts`, `panel/datasets/DatasetJourney.ts` |
| 2 | **One run, one host file.** Something the host does on a click that has its own guards, confirmation and notification (a load, a generate, an insert, a retrieve) is a file beside its tab's host. The tab's host file routes and nothing else. A run that reuses another run's steps is **handed** them, so neither file loads the other. | `RecipeCockpitAdapterNewRecordsInsert.ts`; `RecipeCockpitAdapterPrerequisiteInsert.ts` handed `IRecipeCockpitNewRecordInsertSteps`; `RecipeCockpitRecordTypeSets.ts` |
| 3 | **A rule both sides hold lives once, host-free.** If the panel disables a button for a reason the router also refuses for, the rule is a file that imports nothing (or only host-free files), and both call it. The panel never re-implements it, and its words exist once. | `RecipeCockpitNewRecordPrerequisites.ts`, `RecipeCockpitFakerValueExample.ts`, `RecipeCockpitObjectSelection.ts` |
| 4 | **Words in the tab's constants file; state in the tab's types file.** Labels, notes and reasons are in `RecipeCockpit<Tab>Constants.ts`. A section's state is one named interface in the tab's `…Types.ts`, not loose fields on its neighbour's. | `RecipeCockpitAdapterConstants.ts`, `panel/adapter/AdapterTypes.ts` |
| 5 | **Typed out, untrusted in.** What a module posts is a member of its tab's message union, so a misspelt field fails `npm run compile`. What the host posts is read as `unknown`, field by field, by one reader function. | `AdapterPanelMessage`; `readPreviewPrerequisites`, `RecipeCockpitNewRecordPrerequisites.readGraph` |
| 6 | **Elements from the kit.** `createElement`, `createButton`, `setShown`, `buildRowTable`, `buildRecordTable`, the pencil and the die come from the shared builders. A section file makes no element factory of its own. | `CockpitKit/panel/CockpitPanelElements.ts` |
| 7 | **Derive once per message, draw once per redraw.** Anything read from a host message is checked when the message arrives, or cached on the message's identity, never on every draw. A value several functions of one redraw need is found once and handed down. A redraw that every object of a tab takes part in must not do work that grows with the whole tree per object. | `readPostedGraph` (a `WeakMap` on the load message); the chain found once in `drawNewRecordsControls` and handed to both reasons (#751's review measured 110 to 150 ms per redraw before, 7 to 14 ms after) |
| 8 | **A new module is written down.** Its line goes in `CLAUDE.md`'s Project Structure and in `RecipeCockpitService/DESIGN.md`'s file list, and its design note in `DESIGN.md`. | #751's two lines |

### When a file should split

These are signals, not limits. Any one is a reason to stop and decide; two together are a reason to split.

- **A second section.** The file would draw a second thing a reader would name separately ("the generate view" and "the prerequisites block").
- **A second group of state.** Its state interface gains fields that only the new code reads.
- **A second run.** A host file gains a second `perform…` with its own confirmation and notification.
- **Size.** A panel module past about **500 lines**, or a host run file past about **800**. Most panel modules are under 500; `CLAUDE.md`'s hard ceiling of about 2,000 is far above where a section stops being readable in one sitting.
- **Growth.** A change adds more than about **150 lines** to one existing module.
- **Reach.** The new code is found by searching for a word (`prerequisite`) that the file's name does not suggest.

A split is not wanted when the new code is a branch of the same section (one more reason a button is disabled, one more column of the same table).

---

## Step 0: At planning time (before any code)

When `/next-task` is drafting a plan for cockpit UI work, answer these in the plan's **Files to change** table, one row per answer:

1. **What new sections does the screen gain?** Name each as a reader would. Each gets a new panel module, named in the table.
2. **What new runs does the host gain?** Each gets a new host file, and the table says which existing run's steps it is handed, if any.
3. **What rule do the panel and the host both need?** It gets a host-free file, or a named addition to one that already holds that rule.
4. **What does every redraw now compute?** Say where it is derived once.

A plan that puts a new section into an existing module says why in that row. "It is small" is a reason only if it stays under the signals above.

## Step 1: Find what the change touched

```bash
BASE=$(git merge-base HEAD origin/main)
git diff "$BASE"...HEAD --numstat -- 'src/treecipe/src/**/panel/**' 'src/treecipe/src/RecipeCockpitService/RecipeCockpit*.ts' \
  | grep -v '\.generated\.ts' | sort -rn | head -30
```

Include uncommitted work (`git diff --numstat -- src/treecipe/src`). For each file with added lines, record: lines added, its size now (`wc -l`), and whether it is new.

```bash
# Size now, largest first: panel modules, then the cockpit's host files
find src/treecipe/src -path '*panel*' -name '*.ts' -not -name '*.generated.ts' | xargs wc -l | sort -rn | head -15
wc -l src/treecipe/src/RecipeCockpitService/RecipeCockpit*.ts | grep -v generated | sort -rn | head -15
```

## Step 2: Name the sections and runs the change adds

Read the diff of each touched panel module and host file. List:

- every **new region of the screen** (a new heading, group, box, dialog, list or preview), and the file it was written in;
- every **new run** (a new `perform…`, a new confirmation, a new notification), and the file it was written in;
- every **new rule** that decides whether a control is enabled or a request is taken, and whether the panel and the host both hold it.

Useful greps on the added lines:

```bash
D=$(git diff "$BASE"...HEAD -- 'src/treecipe/src/**/panel/**' | grep '^+' | grep -v '^+++')
echo "$D" | grep -nE "^\+(export )?function (build|draw|render)[A-Z]"      # new drawing functions
echo "$D" | grep -nE "setAttribute\('(role|aria-label)'"                    # new regions and groups
echo "$D" | grep -nE "new (Map|Set|WeakMap)\(|JSON\.(parse|stringify)\("    # per-redraw work to look at (pattern 7)
git diff "$BASE"...HEAD -- 'src/treecipe/src/RecipeCockpitService/RecipeCockpit*.ts' | grep -nE "^\+\s+(private )?static async perform"   # new runs
```

## Step 3: Hold each one to the patterns

For each section, run and rule from Step 2:

1. **Is it in a module of its own, or is it a branch of the section its file already is?** Apply the signals. If it should be its own module, say which file, in which folder, and what it exports to its neighbour (usually one `build…` and one `draw…`, plus its state interface in the types file).
2. **Pattern 3:** search the panel for the rule's condition and the host for the same. Two copies of a condition, or of its words, is a finding.

   ```bash
   # A reason or label written as a string in a panel module instead of the constants file
   echo "$D" | grep -nE "'[A-Z][^']{25,}'" | grep -v "Constants" | head
   ```

3. **Pattern 5:** every new `postMessage` field is in the tab's message union; every new read of a host message goes through one reader that type-checks it.
4. **Pattern 6:** no `document.createElement`, no `innerHTML`, no new helper that wraps `createElement` for one file.

   ```bash
   echo "$D" | grep -nE "document\.createElement|innerHTML|insertAdjacentHTML|\.style\." || true
   ```

5. **Pattern 7:** for each function a redraw calls (follow `drawUpdaterLoadButtons`, `drawTreeCard` and their like), check that nothing it calls re-reads a host message, rebuilds a map of the whole tree, or finds the same value a caller already found. If a cost is suspected and cheap to measure, measure it with a throwaway script outside the repo and report the number.
6. **Pattern 8:** a new module has its line in `CLAUDE.md` and in `DESIGN.md`.

Run the tests that hold the rest:

```bash
npm run compile 2>&1 | tail -3
npx jest src/treecipe/src/tests/ServiceLayers.test.ts src/treecipe/src/RecipeCockpitService/tests/RecipeCockpitTabHosts.test.ts src/treecipe/src/RecipeCockpitService/tests/RecipeCockpitHubBounds.test.ts --coverage=false 2>&1 | tail -6
```

## Step 4: Extract, when asked

Report first. Extract only when the person asks, or when this skill runs inside `/next-task` before the commit that adds the section.

An extraction changes where code lives and nothing else:

1. Move the section's functions and its reader into the new module; move its state fields into their own interface; export only what the neighbour calls.
2. For a host run, hand it the steps it needs as an interface (pattern 2) rather than importing its neighbour.
3. `npm run bundle-panel`, `npm run compile`.
4. **Every existing test and journey passes with no change to its assertions.** A test that must change means behaviour moved, and that is a different change. The rendered baselines do not change.
5. Add the module's lines to `CLAUDE.md` and `DESIGN.md` (pattern 8).

## Step 5: Report

```
## 🧩 Cockpit section modules — <branch>

| New section, run or rule | Written in | Lines added (file now) | Verdict |
|---|---|---|---|
| "Created first" block and its previews | panel/adapter/AdapterNewRecords.ts | +215 (719) | ❌ A second section: move to panel/adapter/AdapterPrerequisites.ts |
| Chain insert | RecipeCockpitAdapterPrerequisiteInsert.ts (new) | +617 | ✅ Its own run, handed #725's steps |
| Which parents are needed first | RecipeCockpitNewRecordPrerequisites.ts (new, host-free) | +363 | ✅ One copy, panel and host both call it |

Redraw cost: <what each redraw derives, and where it is derived once | measured number>
Tests that hold the structure: ServiceLayers ✅ · TabHosts ✅ · HubBounds ✅
Written down: CLAUDE.md ✅ · DESIGN.md ✅

Verdict: ✅ PASS | ⚠️ PASS WITH FOLLOW-UPS (<issue or list>) | ❌ EXTRACT BEFORE MERGE (<modules>)
```

A ❌ blocks a merge only when the file passes two signals at once. One signal is a ⚠️ with a named follow-up. Either way the report names the module the code should move to, so the next person does not have to work it out again.

When this skill runs inside a PR flow, post the report as a PR comment ending with the attribution footer, and run `/pr-body`, which links it as 🧩 Section Modules.
