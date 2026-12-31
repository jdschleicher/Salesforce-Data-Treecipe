# Claude Code Assistant Instructions - Salesforce Data Treecipe

## AI Context & Project Overview

You are assisting with **Salesforce Data Treecipe**, a **VS Code extension** (TypeScript) that auto-generates fake-data recipe YAML files from Salesforce object metadata (source format). It supports two faker backends: **faker-js** (built-in, no setup) and **snowfakery** (external Python CLI). The extension bridges Salesforce source-format XML metadata → YAML recipe files → Salesforce Collections API datasets.

## Key Project Files

- `src/extension.ts` - VS Code extension entry point; registers all commands
- `src/treecipe/src/` - All core service logic (one folder per service)
- `src/treecipe/src/RecipeFakerService.ts/` - **Directory** (not a file) containing `FakerJSRecipeFakerService/` and `SnowfakeryRecipeFakerService/` implementations
- `src/treecipe/src/FakerRecipeProcessor/` - Interface + FakerJS and Snowfakery recipe processor implementations
- `src/treecipe/src/DirectoryProcessingService/` - Parses Salesforce object metadata XML directories
- `src/treecipe/src/RelationshipService/` - Groups objects into Treecipe files by relationship hierarchy
- `src/treecipe/src/RecipeService/` - Orchestrates recipe YAML file creation
- `package.json` - Extension manifest; commands under `contributes.commands`, the Treecipe Activity Bar container and view under `viewsContainers`/`views`/`viewsWelcome`
- `jest.config.js` - Jest configuration (`ts-jest`, `jest-extended`)
- `CHANGELOG.md` - Feature history; read before starting work to understand recent changes
- `src/treecipe/src/<Service>/DESIGN.md` - That service's design notes and the reasons behind them; read before changing the service (table under **Key Design Decisions**)

## Primary Objectives

1. **Follow existing service patterns** - Each service is a class in its own folder; tests live in a `tests/` subfolder alongside the service file
2. **Field-type-driven generation** - Recipe output is determined by Salesforce XML `<type>` tag; use `<precision>` and `<scale>` to constrain numeric/currency values
3. **Support both faker backends** - Every field-type handler must have equivalent implementations in both `FakerJSRecipeFakerService` and `SnowfakeryRecipeFakerService`
4. **Write tests first** - Every service has a `tests/` folder with Jest specs; add or update tests with every change

## Quick Command Reference

```bash
# Compile TypeScript
npm run compile

# Watch mode (auto-recompile on save)
npm run watch

# Rebuild the Recipe Cockpit panel bundle and stylesheet after changing a panel/ module or .css file
npm run bundle-panel

# Run all tests with coverage
npm run jest-test

# Run tests with JSON + summary output (for CI)
npm run jest-test-summary

# Lint
npm run lint

# Run a single test file
npx jest path/to/SomeService.test.ts

# Package the extension
npx vsce package
```

## CRITICAL RULES - NO EXCEPTIONS

### After Every Code Change

1. **Run tests** - `npm run jest-test` — ALL must pass
2. **Check coverage** - Coverage must not regress
3. **Compile** - `npm run compile` — zero TypeScript errors
4. **Lint** - `npm run lint` — zero ESLint errors
5. Check that existing functionality is not broken
6. Follow the established code patterns in the project
7. **After a change to any Recipe Cockpit list, table or row**, run `/cockpit-row-style` (#558)
8. **After a change under a `panel/` folder or to a cockpit host file**, run `/cockpit-section-modules` before committing: a new section of the screen, a new run and a rule the panel and host share each get a module of their own

### Testing Requirements

- **Tests are mandatory** - Run `npm run jest-test` after EVERY code change
- **Update tests each change** - When modifying any service, add or update the corresponding test file in its `tests/` folder
- **Tests must pass before committing** - Never commit code with failing tests
- **Test coverage grows with features** - Every new feature, bug fix, or refactor must include relevant test updates
- **Mock fixtures** - Place sample Salesforce XML metadata in `tests/mocks/` inside the relevant service folder
- Use Jest `describe`/`it` or `describe`/`test` blocks; use `jest-extended` matchers where appropriate
- `restoreMocks: true` is set globally — do not manually restore mocks between tests
- **Never replace a Node core module function by assignment** (`fs.promises.readdir = jest.fn()`); always use `jest.spyOn`. `restoreMocks` restores only what `jest.spyOn` registered, and a core module is shared by every suite in a worker rather than rebuilt with the module registry, so an assignment leaks into whichever suite jest schedules next. `jestSetup/CoreModuleIsolation.ts` puts such a replacement back after every test — it is a net, not a licence. Its `afterEach` runs BEFORE a test file's own root-level `afterEach` (root-block hooks run in declaration order, and setup files are evaluated first), so a file-scope `afterEach` cannot assert on an `fs` spy
- **Every dependency is one exact version** — `package.json` holds no ranges, `.npmrc` sets `save-exact=true`, and `.github/workflowScripts/tests/dependencyPins.test.js` fails on a range or a version the lockfile does not lock (#588). A dependency changes only in its own PR, with `/supply-chain-check`

### Code Style Mandates

- **TypeScript strict** - No implicit `any`; always define types/interfaces
- **Class-based services** - Each service is a `class` with `static` methods; no standalone functions scattered outside a class
- **Interface-first for faker services** - Both faker backends implement `IRecipeFakerService` and `IFakerRecipeProcessor`
- **No hard-coded Salesforce field values** - All field type mappings must be driven by the XML `<type>` value
- **Naming conventions** - PascalCase for classes/interfaces, camelCase for methods/variables; service files match their class name
- **No comments for self-evident code** - Only add comments where the logic is non-obvious

### Human-Readable Code — a change reads like the rule it implements

Someone who knows Salesforce metadata, Treecipe recipes and VS Code, but not this file, should understand a change from the code alone, and an agent should find it without reading more than it changes. Applies to new and changed code; do not rewrite untouched code just to comply.

- **Domain names** — `objectApiName`, `ruleName`, `treeKey`, never `tmp`, `data`, `flag`, `result2`
- **A rule and its data live together** — allowed values, limits and labels within a screen of the check that reads them
- **The smallest change that states the rule** — no counters, log lines, flags or helpers the request did not ask for; propose them instead
- **Several rules on one record are a named list** — each with a name, a check and a reason, run in order
- **Comments say why, in a line or two** — history goes in the PR or CHANGELOG; a hazard warning stays beside its line
- **Messages a person can act on** — name the object, field, file or org, the rule broken, and what to do
- **Mind what a reader must load** — prefer a checked `.ts` module over code in a template-literal string, a new file over growing one past ~2,000 lines, and a design note beside the service over history in this file

`/readable-code` checks a diff against these rules; `/readability-gauge` scores a file or area for a human and an agent and proposes refactors.

## Project Structure

```
.claude/skills/cockpit-help-sync/            # Keeps the cockpit's ? help and docs/RECIPE-COCKPIT-GUIDE.md in step, names screenshots that no longer match
.claude/skills/cockpit-row-style/            # Holds every cockpit list to the row presentation standard (#558): two-line row header, bordered row box, column table
.claude/skills/cockpit-section-modules/      # Holds cockpit front-end work to its module architecture: one section one panel module, one run one host file, shared rules host-free, nothing redone per redraw; audits a plan or a diff and extracts when asked
.claude/skills/merge-when-green/             # Takes a PR to merged: updates it from its base, solves conflicts (CHANGELOG and version renumbered), waits for the build, squash-merges when green, repeats
.claude/skills/readable-code/                # Readability review of a diff for a human and an agent: CLAUDE.md's Human-Readable Code rules, token cost of where code and guidance are added (from salesforce-to-git)
.claude/skills/readability-gauge/            # Scores a file or area for a human and an agent on nine dimensions (read size and feedback loop included) plus a guidance budget, measures tokens and seconds per change, and proposes refactors (from salesforce-to-git)
docs/RECIPE-COCKPIT-GUIDE.md                 # The guide the cockpit's "Open the full guide" opens; pictures in docs/images/recipe-cockpit/
jestSetup/                                   # Jest harness only — outside tsconfig rootDir, never packaged
├── CoreModuleIsolation.ts                   # Restores fs / fs.promises functions a test replaced
├── setupCoreModuleIsolation.ts              # setupFilesAfterEnv entry that registers the afterEach
├── setupRecipeCockpitLoadCacheIsolation.ts  # Empties the Recipe Cockpit's load cache after every test (#802)
└── tests/
src/
├── extension.ts                             # Extension entry point, command registration
└── treecipe/src/
    ├── tests/
    │   └── ServiceLayers.test.ts            # SERVICE_LAYERS, the one layer table (#570); fails on any upward import or cycle, and on a panel/ module importing beyond panel/ and host-free files (#637, #638, #639)
    ├── CockpitKit/                          # What every cockpit shares (#524): palette, button kinds, org picker CSS, in-panel confirmation; imports only crypto
    │   ├── CockpitKitStylesheet.ts          # The kit's .css files in cascade order and the values they read, written into :root (#644)
    │   ├── CockpitGlyphs.ts                 # The action icons (#738): the pencil (edit or type a value), the faker sample die and the actions cog (#806), their sizes; the field markers R, VR and F (#747), never on a button; imports nothing. DESIGN.md's Icons is their style guide
    │   ├── panel/                           # Checked panel modules a cockpit bundles: the confirmation (#637); elements, createButton and motion (#638); the kit's .css files (#644)
    │   └── tests/                           # Every kit piece appears verbatim and once in the Recipe Cockpit's document, so its suites cover the kit
    ├── CollectionsApiService/
    │   ├── CollectionsApiService.ts         # Formats fake data for Salesforce Collections API
    │   ├── ICollectionsApiJsonStructure.ts  # Interface for Collections API payload shape
    │   └── tests/
    ├── ConfigurationService/
    │   ├── ConfigurationService.ts          # Reads/writes treecipe.config.json; resolveTreecipeHomes finds every treecipe/ home in the workspace (#850); findTreecipeHomeDirectoryRefusal is why a chosen directory cannot hold a new one (#851)
    │   └── tests/
    │       └── mocks/                       # multiDomainWorkspace/: a root home and three under domains/, one with a refused objects path
    ├── DatasetInsertAttemptService/
    │   ├── DatasetInsertAttemptService.ts   # Each insert's insertAttemptSummary-<ts>.json (#469) and the data set row status read from it
    │   └── tests/
    ├── DatasetSourceService/
    │   ├── DatasetSourceService.ts          # A data set's BaseArtifactFiles/datasetSource.json: written, read, inferred; data set folder names
    │   └── tests/
    │       └── mocks/                       # A workspace with two recipe runs and data sets in every format: recorded, suffixed, null run, traversal name, malformed, legacy, legacy with two wrappers, no artifacts
    ├── DirectoryProcessingService/
    │   ├── DirectoryProcessor.ts            # Walks Salesforce objects/ directory, parses XML
    │   └── tests/
    │       └── mocks/                       # Sample Salesforce metadata XML fixtures
    ├── ErrorHandlingService/
    │   ├── ErrorHandlingService.ts          # try-catch wrappers, GitHub Issue template generation
    │   ├── MissingTreecipeConfigurationError.ts # The missing-config error ConfigurationService throws and the missing-config flow keys on
    │   └── tests/
    ├── ExtensionCommandService/
    │   ├── ExtensionCommandService.ts       # VS Code command handler implementations
    │   └── tests/                           # GenerationCommands.golden.test.ts: both generation commands against golden/ (#571)
    │       ├── golden/                      # Every file Generate Treecipe and Run Faker write for the mock metadata, per backend; UPDATE_GOLDEN=1 rewrites
    │       └── mocks/                       # A pre-3.29.1 recipe per backend (bare record-type variants) and a recipe with an unrelated YAML error
    ├── FakerRecipeProcessor/
    │   ├── IFakerRecipeProcessor.ts         # Interface both processors implement
    │   ├── RecipeAliasExpansion.ts          # Refuses a loaded recipe whose YAML aliases add too many characters or nest too deep (#856); imports nothing
    │   ├── RecipeFakerServiceFactory.ts     # The faker service and processor the selectedFakerService setting names (#574)
    │   ├── FakerJSRecipeProcessor/
    │   │   └── FakerJSRecipeProcessor.ts
    │   └── SnowfakeryRecipeProcessor/
    │       └── SnowfakeryRecipeProcessor.ts
    ├── GlobalValueSetSingleton/
    │   ├── GlobalValueSetSingleton.ts       # Shared picklist global value set state
    │   └── tests/
    ├── InsertFailureTriage/
    │   ├── RecipeCockpitInsertFailureTriage.ts # A failed insert's first error → its Troubleshooting sub-tab (#375); imports nothing (class keeps its cockpit name)
    │   └── tests/
    ├── ObjectInfoWrapper/
    │   ├── ObjectInfo.ts                    # Typed wrapper for parsed Salesforce object metadata
    │   ├── RelationshipTypes.ts             # RelationshipDetail, RelationshipTree, RecipeFileOutput: what RelationshipService fills in (#574)
    │   ├── RecordTypesWrapper.ts            # RecordTypeWrapper, the record type ObjectInfo.RecordTypesMap holds; RecordTypeService fills it in (#575)
    │   ├── PersonNameObjects.ts             # Contact, Lead, Individual: the objects whose Name is a read-only compound (#114); imports nothing
    │   ├── ReadOnlyFields.ts                # Fields Salesforce calculates or sets itself (#685): formula, roll-up, auto number and a pinned standard list, written READ ONLY -- <reason>, locked in the cockpit, never inserted; imports nothing
    │   ├── StandardCompoundAddressFields.ts # Each standard object's compound Address fields (#694): a typeless file is recognized, an unretrieved one still written as its parts; imports nothing
    │   ├── CompoundComponentApiName.ts      # The api name of a compound field's part (BillingAddress → BillingStreet, Site__c → Site__Street__s); RecipeService delegates to it (#697); imports nothing
    │   ├── StandardRequiredFields.ts        # Standard fields Salesforce requires (Account.Name, #745) and RequiredBy ("field" | "standard"); the cockpit adds "standard", the wrapper records only "field"; imports nothing
    │   ├── StandardDerivedFields.ts         # Fields Salesforce sets from another lookup (Quote.AccountId from OpportunityId, #680): written as Opportunity_NickName.AccountId, read only in the cockpit, never inserted; imports nothing
    │   ├── ObjectInfoWrapper.ts
    │   ├── FieldInfo.ts
    │   └── tests/
    ├── RecipeCockpitService/
    │   ├── RecipeCockpitService.ts           # The hub (#671): the panel's lifecycle, render and replay, its state and allow-lists, the message router and executor, run locks and confirmations; tests/RecipeCockpitHubBounds.test.ts holds its size and imports
    │   ├── RecipeCockpitViewModel.ts         # Every view model, message, panel action and panel state type the hub and hosts share (#671); type-only imports, loads nothing
    │   ├── RecipeCockpitModelBuild.ts        # The model built from a run on disk (#671): runs found, objects wrapper normalized, recipe sources parsed and attached, cards and iterations
    │   ├── RecipeCockpitTreeSelectionStore.ts # A card's object and field selection, counts, fixed values and tree and name preferences in workspaceState and the fixed-values file, and a fixed value's checks (#671)
    │   ├── RecipeCockpitOrgRuns.ts           # The org runs every tab shares (#671): runCancellableCli, runCancellableRetrieve, resolveSelectedReadOrg; the hub delegates to them
    │   ├── RecipeCockpitShell.ts             # The webview's document (#671): buildWebviewShellHtml(nonce), its CSP and nonce, the values written into :root
    │   ├── RecipeCockpitDrawnModel.ts        # Pure reads of the rendered model (#671): occurrences and fields, picklist choice, Run Faker's filtered recipe, focus, every allow-list key
    │   ├── RecipeCockpitUntrustedValue.ts    # isPlainRecord and describeThrown, the one copy every cockpit file calls (#671); imports nothing
    │   ├── panel/                            # Panel code as checked modules (#565, #637): browser-only, tsconfig.panel.json, imports only panel/ and host-free files; RecipeCockpitPanelHost.ts starts it and routes host messages (#657); RecipeCockpitPanel.css is the stylesheet (#644)
    │   │   ├── shell/                        # The model on screen and its failure path, the reader's place, help and the CHANGELOG button (#657); LoadProgress.ts is the loading line's ring, step and note, and dims the run a switch replaces (#836); PinnedBars.ts holds the org section, Treecipe dropdown, card header and tab strip at the top while a tab scrolls (#753), and holds a row inside a tab under them: the generate view's Generate records and Insert records (#839)
    │   │   ├── featureFlags/                 # The Feature Flags page: one row and On/Off switch per flag, Back, Reset all to defaults (FeatureFlagsPage.ts), and the FF+/FF− button at the top right that opens it (FeatureFlagsButton.ts) (#867)
    │   │   ├── adapter/                      # The Treecipe Adapter tab: steps, field editor, load and update, the record table to edit (#721), a loaded column's new in org / changed in org mark (AdapterColumnOrgMark.ts, #829: an object's fields are listed only as that table's columns and as Generate new records' rows), the filter that narrows a matching object to its matching columns and rows (AdapterFilter.ts, #830), the Generate new records tab (#722), its Fields to fill box and Other fields (AdapterFieldsToFill.ts, #831), Created first: each object created first with its Under, Parents and count, and the run's total (AdapterPrerequisiteSteps.ts, #838), the type and lock the load's describe gives a field read only from the recipe file (AdapterDescribedFields.ts, #837) and where its ticks start (AdapterNewRecordsStartingTicks.ts: the Treecipe tab's, copied, and Reset to Treecipe selection, #820), Test run and Delete test records beside Generate records (AdapterTestRun.ts, #860), retrieve, add child (#641), Create Treecipe from loaded records (AdapterCreateTreecipe.ts, #803), Parents and their sources (AdapterLookupSources.ts) and the search for existing records (AdapterRecordSearch.ts, #822) and step 1's quick start (AdapterQuickStart.ts)
    │   │   ├── datasets/                     # Previously Used Data Sets: the tab, a row and its insert journey (#642)
    │   │   ├── branches/                     # The Branches tab (#765): the tab and its marks, the Shared objects section, the branch list; the count's controls and a row's Records cell (#766); what the count says about a branch (#767); a branch's field counts (BranchFieldHeat.ts, #769); a row's "Count from here" (BranchCountRootButton.ts, #797); a field row's ✎ and Faker? (BranchFieldEdit.ts, #808)
    │   │   ├── query/                        # The Query tab (#640)
    │   │   ├── treecipe/dataOrg/             # Target Org Manager's picker and connection check, a tree's insert button and its reasons (#654)
    │   │   ├── treecipe/fakerPicker/         # "Faker?" (#734): the list of catalog entries under a field row, its examples, and the Treecipe tab's button; adapter/AdapterFakerPicker.ts puts it in the Adapter's editors
    │   │   ├── treecipe/fieldEditor/         # The Treecipe tab's field editor, picklist tiles and lookup wiring (#653); FieldValueSourceChoice.ts is ✎'s "Hard-coded value / Faker function" in every editor (#808)
    │   │   ├── treecipe/fieldRows/           # The Treecipe tab's field rows and the object/field selection cascade drawn from the host's answer (#655); FieldRowMarkers (one rule list for R, VR, F), FieldMarkerFilters (Required, VR, Formula, #747) and FieldRowTrailing (markers, die, ↗ yml), shared with the Adapter's Generate new records (#748)
    │   │   ├── treecipe/card/                # A tree card: its header, tab strip, object rows, record count box and inline name editor (#657)
    │   │   ├── treecipe/navigation/          # Tree picker, Treecipes search, nicknames and their menus, friends, the Treecipe tab's filter and focus (#656); SearchScopes.ts is the search box's Field, Object and Faker boxes (#762)
    │   │   ├── treecipe/objectRefresh/       # An object row's cog and its two metadata actions (ObjectActionsMenu.ts, #806) and their host-driven dialog (#612, #657)
    │   │   ├── treecipe/unlinkChildren/      # The chain link's "Unlink" pop-up (#824): the offered children, a ticked child's own children under it, a required lookup's warning, Unlink and Cancel; UnlinkChildrenChoice.ts is the list of children, which the Customize modal draws too (#840)
    │   │   ├── treecipe/customTreecipe/      # "Customize and create new recipe"'s modal (#677): rows, search and bulk buttons, field restore, branch start; ✕ on an object asks about its children (CustomTreecipeChildren.ts), "Hide removed" (CustomTreecipeHideRemoved.ts) and the review Save opens (CustomTreecipeReview.ts) (#840)
    │   │   ├── treecipe/selfReference/       # "Set up self-reference" (#733): the object row's button after the count box and its modal (same structure or chosen friends, Save, Remove)
    │   │   ├── treecipe/recordTypes/         # The Treecipe tab's Record types section, "Record type fields only" and "TODOs only" (#652)
    │   │   └── troubleshooting/              # The Troubleshooting tab, its TODO's, Validation Rules and History sub-tabs (#639)
    │   ├── RecipeCockpitPanelBundle.generated.ts # esbuild.panel.js's bundle of panel/, the whole of the shell's script (#657); never edited, npm run bundle-panel rewrites it
    │   ├── RecipeCockpitPanelStylesheet.generated.ts # panel/RecipeCockpitPanel.css and the files it includes, the shell's stylesheet after :root (#644); never edited, npm run bundle-panel rewrites it
    │   ├── RecipeCockpitPanelConstants.ts    # Glyph paths and action card words the panel modules draw with (#638); imports nothing, re-exported by the service
    │   ├── RecipeCockpitAdapterConstants.ts  # The Treecipe Adapter tab's words (#641); imports nothing, re-exported by the service
    │   ├── RecipeCockpitDatasetsTabConstants.ts # Previously Used Data Sets' labels, notes and the insert status union (#642); types only from host-free files, re-exported by the service
    │   ├── RecipeCockpitDataOrgConstants.ts  # Target Org Manager's and the tree insert's words (#654); types only from host-free files, re-exported by the service
    │   ├── RecipeCockpitFieldRowsConstants.ts # The field rows' lock reasons, badges and field scope words (#655); imports nothing, re-exported by the service
    │   ├── RecipeCockpitNavigationConstants.ts # The tree picker's, Treecipes search's and menus' words and the filter's expand budget (#656); imports nothing, re-exported by the service
    │   ├── RecipeCockpitBranchesConstants.ts # The Branches tab's words (#765) and the count's buckets (#766); imports nothing
    │   ├── RecipeCockpitQueryTabConstants.ts # The Query tab's intro and query length limit (#640, #657); imports nothing, re-exported by the service
    │   ├── RecipeCockpitHelpConstants.ts     # The help section's words (#332, #657); imports nothing, re-exported by the service
    │   ├── RecipeCockpitShellConstants.ts    # The frame's words: sections, run picker, tabs, the place's version and shape, CHANGELOG button (#657); imports nothing, re-exported by the service
    │   ├── RecipeCockpitObjectRefreshConstants.ts # The cog's and its two metadata actions' words, modes and kinds (#612, #657, #806); imports nothing, re-exported by the service
    │   ├── RecipeCockpitSelfReferenceConstants.ts # "Set up self-reference"'s button, modal and confirmation words (#733); imports nothing
    │   ├── RecipeCockpitRecordTypesConstants.ts # The Record types section's and the Treecipe tab toggles' words (#652); imports nothing, re-exported by the service
    │   ├── RecipeCockpitTroubleshootingConstants.ts # The Troubleshooting tab's labels, notes and kinds (#639); types only from files that import nothing, re-exported by the service
    │   ├── RecipeCockpitTreecipeFieldEditorConstants.ts # The field editor, picklist tiles and lookup wiring's words (#653); imports nothing, re-exported by the service
    │   ├── RecipeCockpitOrgAuthorize.ts      # "Authorize org" (#630): its prompts, confirmation and the one notification a login ends in; no vscode
    │   ├── RecipeCockpitPermissionSetAssign.ts # "Assign permission sets to me…" (#274): discover, plan and insert assignments; no vscode
    │   ├── RecipeCockpitPermissionSetGenerate.ts # "Generate permission set…" (#306): one tree's create/read permission set; no vscode
    │   ├── RecipeCockpitMetadataDeploy.ts    # Troubleshooting tab deploys (#346): what a tree holds, package.xml, CLI argv and answer; no vscode
    │   ├── RecipeCockpitMetadataDeployPackage.ts # Deploys without the CLI (#505): Metadata API zip and jsforce deploy; no vscode
    │   ├── RecipeCockpitTreeUpdaterQuery.ts  # Treecipe Adapter load (#416, #444): the plan and one SELECT per object; no vscode
    │   ├── RecipeCockpitOrgChangeDetection.ts # Treecipe Adapter's Retrieve latest metadata (#445, #447): staging folder and field comparison
    │   ├── RecipeCockpitObjectRefresh.ts     # An object row's metadata actions (#612, #806): one object's retrieved files compared kind by kind, each field's recipe line, ticked items applied; no vscode; RecipeCockpitObjectRefreshMembers.ts (no vscode) is what each action names: source-tracked members, or the described fields the project lacks
    │   ├── RecipeCockpitAdaptedDataset.ts    # What a landed Adapter update leaves (#448): adapted data set and recipe; no vscode
    │   ├── RecipeCockpitDatasetJourney.ts    # A data set row's insert journey (#471)
    │   ├── RecipeCockpitDatasetOrigin.ts     # Where a data set came from (#810): Treecipe, Adapter, Branch, Branch · Adapter as one rule list; imports nothing, so the panel bundles it
    │   ├── RecipeCockpitAdapterRunRecord.ts  # How an Adapter run ended, as the attempt summary and run file names its adapted data set carries (#810); no vscode
    │   ├── RecipeCockpitRunHistory.ts        # Troubleshooting History (#485): step summaries written and listed
    │   ├── RecipeCockpitRecordUpdate.ts      # Treecipe Adapter update (#418) and restore snapshots (#419); no vscode
    │   ├── RecipeCockpitNewRecordInsert.ts   # Treecipe Adapter insert of new records (#725): readiness rules, answers read back, results file; no vscode
    │   ├── RecipeCockpitNewRecordPrerequisites.ts # The parents an object's new records need first (#751): the tree as a load left it, the chain in insert order, the named rules that stop it; host-free, so the panel bundles it
    │   ├── RecipeCockpitAdapterPrerequisiteInsert.ts # Insert records for a set generated with its prerequisites (#751): every object of the chain parents first, all-or-none, the whole run rolled back children first; handed #725's insert steps
    │   ├── RecipeCockpitAdapterTestRun.ts    # "Test run" on Generate new records (#860): one record of the object and of each prerequisite, generated and inserted through the generate's and the chain insert's own steps, their Ids held per window until "Delete test records" deletes them children first
    │   ├── RecipeCockpitAdapterParentNameTag.ts # "Tag with parent name" on Generate new records (#820): which objects are tagged and why not, each loaded record's top parent Name, the tagged Name cut to the field's length; imports only PersonNameObjects
    │   ├── RecipeCockpitAdapterNewRecordsTag.ts # The tag within a Generate new records run (#820): planned before the confirmation, its section and field lines, applied after the backend; handed the run's field planner, so it never loads the run file
    │   ├── RecipeCockpitAdapterRecordSearch.ts # "Choose existing records" (#822): a lookup's parents searched for in the org and chosen by index, held per lookup beside the load; RecipeCockpitAdapterRecordSearchQuery.ts (no vscode) is the SOQL by name or Id and the answer read as untrusted
    │   ├── RecipeCockpitAdapterQuickStart.ts # Step 1's "Or start from one record" (#822): the parent searched for, the picked record's Id = '…' built by the host, only the path down to the object to generate loaded, its generate view opened
    │   ├── RecipeCockpitPrerequisiteRequiredFields.ts # The fields a prerequisite's new records always carry (#809): every field its metadata requires, planned at the load, a recipe-only one such as Account.Name included, and the reason Generate refuses when one cannot be filled
    │   ├── RecipeCockpitAdapterFieldLocks.ts # Why the Adapter does not write a field (#837): one list of named rules the panel draws with and the host plans with; a field read only from the recipe file (Opportunity.Name) is locked only by what the load's describe says; host-free. RecipeCockpitAdapterDescribedFieldType.ts (imports nothing) is its type and size from that describe
    │   ├── RecipeCockpitQuery.ts             # Query tab (#367): queries, query check, paging, preview, exports; no vscode
    │   ├── RecipeCockpitQueryHost.ts         # The Query tab's host half (#665): its router cases, actions and state, handed its commands by the hub; tests/RecipeCockpitTabHosts.test.ts holds each tab host to the pattern
    │   ├── RecipeCockpitFeatureFlags.ts      # The feature flag registry (#867): each flag's id, label, description and default, and the reads of stored and posted values; imports only RecipeCockpitUntrustedValue, so the panel bundles it
    │   ├── RecipeCockpitFeatureFlagsConstants.ts # The Feature Flags page's and FF button's words (#867); imports nothing
    │   ├── RecipeCockpitFeatureFlagsHost.ts  # The Feature Flags page's host half (#867): router cases, a toggle and its reset, the user's choices kept in the extension's global state
    │   ├── RecipeCockpitBranchesHost.ts      # The Branches tab's host half (#765): router cases, and the reader's shared object marks kept per tree folder in workspaceState; reads no org and no file itself
    │   ├── RecipeCockpitBranchHeatRun.ts     # "Count records" on the Branches tab (#766): the run's host file, its counts held in memory per tree folder and org; RecipeCockpitBranchHeatQuery.ts (no vscode) is what it asks the org: Ids level by level, COUNT() for a leaf, caps and floors; RecipeCockpitBranchLinkedCountQuery.ts (no vscode) is the count with no WHERE (#789): one SELECT COUNT() per object of every record linked up to the root
    │   ├── RecipeCockpitBranchParentQuery.ts # "Use as the Adapter's parent query" on a branch (#767): the run's host file, the WHERE built from the held counts and handed to the Adapter's step 1; RecipeCockpitBranchAffinity.ts (imports nothing) is the rule the panel and it share: which branches travel together, and the value that explains one
    │   ├── RecipeCockpitBranchPermissionSetSearch.ts # "Find permission set…" on a count the org refused to read (#798): the run's host file, the project's permission sets that grant Read on the object and its followed lookups, one notification handing off to Assign (sets ticked) or Generate; RecipeCockpitBranchCountFailureKind.ts (imports nothing) sorts a failure into timeout, permission or other for the panel and the router
    │   ├── RecipeCockpitBranchFieldHeatRun.ts # "Count field values" on a branch (#769): the run's host file, the record count's org and sampled Ids reused, held per tree folder; RecipeCockpitBranchFieldHeatQuery.ts (no vscode) asks COUNT(field) by chunk, retries a refused chunk field by field
    │   ├── RecipeCockpitBranchCustomize.ts   # "Customize from this branch" on a branch (#768): the run's file, a branch's index to the objects the Customize modal starts without and the kept objects a held count found empty; the Customize host answers its own preview with it
    │   ├── RecipeCockpitTreeBranches.ts      # A tree's shared objects and the branches that hang off them (#765): one rule the panel and the host share; imports nothing
    │   ├── RecipeCockpitTroubleshootingHost.ts # The Troubleshooting tab's host half (#666): router cases and actions; RecipeCockpitTroubleshootingRuns.ts (deploys, retrieves, permission sets) and RecipeCockpitTroubleshootingViews.ts (summary, Validation Rules, History) are the rest of it
    │   ├── RecipeCockpitDatasetsHost.ts      # The Previously Used Data Sets tab's host half (#667): router cases, actions, a row's insert, counts, journey, names and favourites
    │   ├── RecipeCockpitAdapterHost.ts       # The Treecipe Adapter tab's host half (#668): router cases and actions; RecipeCockpitAdapterMetadata.ts (retrieve, apply, add child), RecipeCockpitAdapterRecords.ts (load, update, restore), RecipeCockpitAdapterNewRecords.ts (Generate new records under the loaded parents, #722), RecipeCockpitAdapterNewRecordsInsert.ts (Insert records and its rollback, #725), RecipeCockpitAdapterEdits.ts (the marks and new values of the loaded table, #721) and RecipeCockpitAdapterState.ts are the rest of it; RecipeCockpitAdapterCustomize.ts (no vscode) is "Create Treecipe from loaded records" (#803): the held load to the Customize modal's start and the counts its save writes
    │   ├── RecipeCockpitTreecipeOrgHost.ts   # Target Org Manager and the tree insert's host half (#669 part a): router cases and actions; RecipeCockpitTreecipeInsert.ts (the insert) and RecipeCockpitTreecipeDataOrgs.ts (org list, selection, scratch org, authorize, open, readiness, notification; loads no other host) are the rest of it
    │   ├── RecipeCockpitTreecipeHost.ts      # The Treecipe tab's recipe edits, host half (#688): router cases and actions, rename and favourite; RecipeCockpitTreecipeSelection.ts (objects, fields, counts, fixed values, picklist choices, rule toggles, reset), RecipeCockpitTreecipeObjectRefresh.ts (an object row's metadata actions) and RecipeCockpitTreecipeRecipeEdits.ts (friends, lookups, parents, TODOs, the shared recipe and sidecar writes; loads no other host) are the rest of it
    │   ├── RecipeCockpitTreecipeSelfReference.ts # "Set up self-reference"'s host run (#733): save and remove through RecipeSelfReferenceWriter, planned from the files on disk before and after the confirmation; RecipeCockpitSelfReferenceModel.ts (no vscode) is what a row offers, which the model build reads too
    │   ├── RecipeCockpitRecordLinks.ts       # A preview row's record links (#556), shared by the Query and Adapter hosts; RecipeCockpitRecordLinksHost.ts opens a row's record
    │   ├── RecipeCockpitFakerValueGeneration.ts # A one-object recipe run in a temporary folder outside the workspace (#417, #718): the Adapter's values and a field row's "Test faker value"
    │   ├── RecipeCockpitFieldExample.ts      # One example value of a field (#718) and of a "Faker?" entry (#734), run one at a time; both the Treecipe and Adapter hosts call it
    │   ├── RecipeCockpitFakerValueExample.ts # Which field rows get "Test faker value" (#718): one rule list the panel and the Treecipe host share; host-free, so the panel bundles it
    │   ├── RecipeCockpitCustomTreecipeHost.ts # "Customize and create new recipe" (#677): the modal's preview and Save as new Treecipe; RecipeCockpitCustomTreecipe.ts (no vscode) holds the custom- folder and customTreecipe.json rules the hub's run loading reads too
    │   ├── RecipeCockpitValidationRuleList.ts # Validation Rules sub-tab list (#327); no vscode
    │   ├── RecipeCockpitPageLayouts.ts       # The fields the project's page layouts mark Required (#746), read for the objects on cards when the model is built; no vscode
    │   ├── RecipeCockpitLoadCache.ts         # What a load read from a file, kept while the file is unchanged (#802): the objects wrapper, layouts and rule names by lstat, a recipe's scan by its text; no vscode
    │   ├── RecipeCockpitLoadProgress.ts      # A load walked a named step at a time (#836): posts each step, yields, stops a superseded load; RecipeCockpitLoadProgressConstants.ts (imports nothing) is its words
    │   ├── RecipeCockpitMetadataRetrieve.ts  # Troubleshooting retrieves (#326, #382): org listing, package.xml, CLI answer; no vscode
    │   ├── RecipeCockpitMetadataRetrievePackage.ts # Retrieves without the CLI (#506): jsforce retrieve, zip read, source-format write; no vscode
    │   ├── RecipeCockpitRecordTypeRecipe.ts  # The record types ticked at Generate fake data and insert (#623): the in-memory recipe built for them and where a card's settings land in it
    │   ├── RecipeCockpitRecordTypeSets.ts    # "A data set for each record type" (#624): the sets inserted in turn, the confirmation's list of them and the one notification; the cockpit hands in its steps
    │   ├── RecipeCockpitPanelPlace.ts        # The host half of the reader's place (#222, #230, #670): its shape, bounds, workspaceState key and normalize, optional fields a named list, the open command's focus readers (#671); no vscode
    │   ├── RecipeCockpitObjectSelection.ts   # Pure cascade of the Treecipe tab's tree icons (#219, #824: a chain link no longer cascades): what a card's direct exclusions auto-exclude, which lookups they disable; imports nothing
    │   ├── RecipeCockpitUnlinkChildren.ts    # The children a chain link offers to unlink with it (#824): planned level by level, the pop-up's ticks resolved and checked again by the host, an old folder's cascade saved as direct exclusions; imports only RecipeCockpitObjectSelection
    │   ├── RecipeCockpitFixedValueStore.ts   # The <recipe>.fixedValues.json file (#342); imports only SalesforceApiName, the writer and RecipeCockpitUntrustedValue
    │   ├── RecipeCockpitRemovedTodoStore.ts  # The <recipe>.removedTodos.json file (#391); imports only SalesforceApiName, the writer and RecipeCockpitUntrustedValue
    │   ├── RecipeCockpitConfirmContent.ts    # What an in-panel confirmation says (#457); imports nothing
    │   ├── RecipeCockpitRecordCreation.ts    # Pure rules of the tree insert; imports nothing
    │   ├── RecipeCockpitTreeHistory.ts       # A tree card's Previously Used Data Sets
    │   └── tests/                            # RecipeCockpitPanelHarness.ts runs the real panel script against a fake DOM
    │       ├── acceptance/                   # Journeys (#577): the real host and panel on a temp fixture copy, read by role and name, never by class or id
    │       └── mocks/                        # Workspace fixtures, listed in DESIGN.md
    ├── RecipeFakerService.ts/               # DIRECTORY (not a file)
    │   ├── IRecipeFakerService.ts           # Interface both faker services implement
    │   ├── tests/                           # StandardDateFieldGeneration.test.ts: every standard field of both backends generates a date Salesforce accepts (#859)
    │   ├── FakerJSRecipeFakerService/
    │   │   ├── FakerJSRecipeFakerService.ts # faker-js YAML recipe generation per field type
    │   │   ├── ProcessedYamlWrapper.ts
    │   │   └── tests/
    │   └── SnowfakeryRecipeFakerService/
    │       ├── SnowfakeryRecipeFakerService.ts # Snowfakery YAML recipe generation per field type
    │       └── tests/
    ├── RecipeFakerCatalog/
    │   ├── RecipeFakerCatalog.ts            # The "Faker?" list (#734): fixed expressions for both backends, the <type> values each fills, keywords; ranking by a field's name and label; imports nothing, so the panel bundles it
    │   └── tests/                           # The catalog contract (faker-js through FakerJSRecipeProcessor, snowfakery through PyYAML/Jinja/Faker) and the ranking
    ├── RecipeFieldConstraint/
    │   ├── RecipeFieldConstraint.ts         # A field's faker constraint (#323), used by #324's validation rules; imports nothing
    │   └── tests/                           # ConstrainedExpressionGeneration.test.ts: the contract both backends are held to
    ├── RecipeYamlScalar/
    │   ├── RecipeYamlScalar.ts              # The YAML half of writing an untrusted picklist value: line breaks either parser sees, plain-vs-quoted list items
    │   └── tests/                           # PythonTestHarness.test.ts pins the gate below
    │       └── mocks/                       # HostilePicklistValues payloads and PythonTestHarness (PyYAML / Jinja runners, fail in CI, #158)
    ├── PicklistDependencyCheckService/
    │   ├── PicklistDependencyCheckService.ts # Deploys and runs picklist dependency tests on a @salesforce/core connection; runs the CLI through SalesforceCli
    │   └── tests/
    ├── PicklistDependencyExplorerService/
    │   ├── PicklistDependencyExplorerService.ts # Builds the Explorer structure view model and webview shell; retains the run overlay
    │   └── tests/
    │       └── mocks/                        # results.json / report.md fixtures for the retained overlay
    ├── PicklistDependencyMetadataWriterService/
    │   ├── PicklistDependencyMetadataWriterService.ts # Transposes Apex spec intent back into valueSettings and writes field metadata
    │   └── tests/
    │       └── mocks/
    ├── PicklistDependencyManifestService/
    │   ├── PicklistDependencyManifestService.ts # Builds/reads treecipe/PicklistDependencySpecs/manifest.json, stable combination keys, stat-based staleness fingerprint
    │   └── tests/
    ├── PicklistDependencyTestService/
    │   ├── PicklistDependencyTestService.ts  # Emits SDT-prefixed per-object Apex spec classes from picklist dependency metadata
    │   └── tests/
    │       └── mocks/
    ├── RecipeService/
    │   ├── RecipeService.ts                 # Orchestrates recipe YAML file creation end-to-end
    │   └── tests/
    │       └── mocks/
    ├── RecipeWriter/
    │   ├── RecipeCockpitRecipeWriter.ts     # Pure line-level recipe patcher; imports nothing (class keeps its cockpit name)
    │   ├── RecipeSelfReferenceWriter.ts     # "Set up self-reference" (#733): writes, edits and removes an object's self-lookup copy and its friends, nested or flat; imports only the writer
    │   └── tests/                           # Its recipe fixtures are RecipeCockpitService/tests/mocks/recipeWriter/
    ├── RecordTypeSelectionService/
    │   ├── SavedRecordTypeSelection.ts      # A record type selection saved in treecipe.config.json (#196); no vscode
    │   ├── RecordTypeSelectionConfiguration.ts # Reads and writes that selection in treecipe.config.json (#574)
    │   └── tests/
    ├── RecordTypeService/
    │   ├── RecordTypeService.ts             # Detects record types and related picklist options
    │   ├── RecordTypeSelection.ts           # The record types chosen per object (#193, #194); imports only RecordTypeWrapper
    │   └── tests/
    ├── RelationshipService/
    │   ├── RelationshipService.ts           # Builds the relationship hierarchy and tree recipes; faker-js nests under friends:
    │   ├── ReferenceIdRequiredTodo.ts       # The TODO a lookup with no parent in the recipe gets (#46); imports nothing, so the cockpit's panel reads it (#657)
    │   ├── StandardFieldParentReferenceMap.ts # The parent of a well-known standard lookup/hierarchy field with no <referenceTo>, by Object.Field (Account.ParentId → Account, #400); imports nothing
    │   └── tests/
    │       └── mocks/
    ├── RunArtifacts/
    │   ├── RecipeCockpitRunArtifacts.ts     # Where a tree's run files live (#470): RunArtifacts folders and writers (class keeps its cockpit name)
    │   └── tests/
    ├── RunFakerConfirmation/
    │   └── RunFakerConfirmation.ts          # One-time tokens: the cockpit's confirmation stands in for Run Faker's modal (#255); imports only crypto
    ├── SalesforceApiName/
    │   ├── SalesforceApiName.ts             # The one api-name rule every metadata NAME is held to before it reaches a recipe; imports nothing
    │   └── tests/                           # SalesforceApiName.test.ts: "imports nothing"
    ├── SalesforceCli/
    │   ├── SalesforceCli.ts                  # runSalesforceCli, the one place an sf process starts; target-org identifier checks, CLI on PATH (#574)
    │   └── tests/                            # SalesforceCliCallSites.test.ts: every remaining sf call site by file and method (#496), child_process importers, no direct jsforce import
    ├── SalesforceOrgService/
    │   ├── SalesforceOrgService.ts           # Shared @salesforce/core connection, connected-org listing, describe cache, org type and default org reads
    │   ├── SalesforceOrgLogin.ts             # "Authorize org" (#630): browser login through "sf org login web" or WebOAuthServer, login address rule, workspace target-org write; no vscode
    │   └── tests/
    │       └── mocks/                        # Describe, authorization and ping fixtures, AuthInfo answers
    ├── SOQLTemplateService/
    │   ├── SOQLTemplateService.ts           # The soql-sosl-templates--<tree>-<ts>.md Generate Treecipe writes per tree, and the same queries as data (listTreeQueries, #367) for the Recipe Cockpit's Query tab
    │   └── tests/
    ├── ScratchOrgService/
    │   ├── ScratchOrgService.ts              # "+ New scratch org": plan, create argv or scratchOrgCreate, result files
    │   └── tests/
    │       └── mocks/                        # projectWorkspace/ (sfdx-project.json with two package directories, config/project-scratch-def.json) and the CLI's --json answers: create success, create limit reached
    ├── SfdxProjectService/
    │   ├── SfdxProjectService.ts             # sfdx-project.json parsing, workspace containment, tolerant packageDirectories resolution, and the strict every-package-directory read a deploy needs
    │   └── tests/
    ├── TreecipeSideBarService/
    │   ├── TreecipeSideBarService.ts         # The Activity Bar's Treecipe view (#456)
    │   └── tests/
    ├── ValidationRuleAnalyzerService/
    │   ├── ValidationRuleAnalyzerService.ts # Reads an active validation rule into one single-field constraint (#324); vscode-free
    │   └── tests/
    │       └── mocks/                       # #41's Opportunity rule files, one per shape plus an inactive and a multi-field rule
    ├── ValueSetService/
    │   └── ValueSetService.ts               # Parses picklist/global value set XML
    ├── VSCodeWorkspace/
    │   ├── VSCodeWorkspaceService.ts        # VS Code workspace/UI utilities (file picker, messages)
    │   └── tests/
    │       └── mocks/
    └── XMLProcessingService/
        ├── XmlFileProcessor.ts              # XML parsing utilities (xml2js wrapper)
        └── XMLFieldDetail.ts               # Typed field detail from parsed XML
```

## Architecture Patterns

### Extension Command Flow

```
User runs command (Cmd+Shift+P)
  → extension.ts registers command → ExtensionCommandService handler
    → ConfigurationService reads treecipe.config.json
      → DirectoryProcessingService walks salesforceObjectsPath
        → XmlFileProcessor parses each field's XML
          → ObjectInfoWrapper wraps parsed metadata
            → RecordTypeService / ValueSetService / RelationshipService enrich data
              → RecipeService orchestrates YAML generation
                → FakerJSRecipeFakerService OR SnowfakeryRecipeFakerService
                  → generates faker expression per field type
                → Writes YAML recipe file(s) to workspace
```

### Layers

**A folder under `src/treecipe/src` imports only its own layer or a lower one, never in a cycle** (epic #570). The layers run from 0 (leaf: imports no other service) through platform, metadata model, generation and insert, and features, to 5 (commands, `src/extension.ts`). Each folder's layer is `SERVICE_LAYERS` in `src/treecipe/src/tests/ServiceLayers.test.ts`, the only copy of the table. That test fails on an upward import, a folder-level cycle, a folder with no layer and a file outside any folder, with no exceptions (#575). A new folder gets its layer in the same change. Shared code a lower layer needs moves down.

Webview code in a `panel/` folder sits below layer 0 (#637): it imports only other `panel/` modules and host-free files (ones that import nothing, or only other host-free files, #639), since `esbuild.panel.js` bundles it into the webview, where no vscode, Node module or host service exists. `RecipeCockpitService/DESIGN.md` has the build step.

`ExtensionCommandService/tests/GenerationCommands.golden.test.ts` runs Generate Treecipe and Run Faker by Recipe and compares every file they write with `tests/golden/`. A move that claims "behaviour unchanged" passes it with no change to those files. `UPDATE_GOLDEN=1` rewrites them, and the PR then says what a user now gets differently.

### Key Design Decisions

The rules below hold for a change in ANY area. Each service's design notes, with the reasons and measurements behind them, are in a `DESIGN.md` beside it (see **Design notes** below): read the `DESIGN.md` of every service a change touches before changing it, and put a new design note there, never here.

#### Recipe generation

- **`RecipeFakerService.ts` is a directory** — it contains both faker implementations as subfolders; this naming is intentional and must not be changed
- **Both faker backends must stay in sync** — whenever a new field type handler is added to `FakerJSRecipeFakerService`, add the equivalent to `SnowfakeryRecipeFakerService`
- **Numeric/currency precision** — `<precision>` (total digits) and `<scale>` (decimal places) from XML drive `max` and `dec` parameters; `left_digits = precision - scale`
- **Picklist handling** — special characters (`&`, `'`, etc.) in picklist values must be escaped before embedding in faker expressions
- **Relationship grouping** — `RelationshipService` determines which objects belong in the same Treecipe file and in what insertion order
- **Every picklist value reaches a recipe through its backend's escaper, never raw** — `escapePicklistValueForJavaScriptString` (faker-js), `escapePicklistValueForJinjaStringLiteral` (snowfakery), the YAML half in `RecipeYamlScalar` (PyYAML also breaks at U+0085, U+2028, U+2029). Snowfakery renders BOTH `${{ … }}` and the legacy, unsandboxed `<< … >>`. A new sink must be added to `buildRecipeWithEveryPicklistSink` and the hostile pipeline suites. `RecipeService/DESIGN.md`
- **A metadata NAME reaches a recipe only if it IS a Salesforce api name** (`SalesforceApiName`, imports nothing) — one guard per name: `appendFieldRecipeToObjectRecipe` for field keys, `partitionRecordTypesByWritableDeveloperName` for record types, `getDependentPicklistRecipeFakerValue` for controlling fields, `ObjectInfoWrapper.addKeyToObjectInfoMap` for objects. A refused name is one escaped `### TODO -- … SKIPPED` comment. `RecipeService/DESIGN.md`
- **Workspace text shown in a VS Code notification or input-box message goes through `escapeForNotification`** — it renders `[label](command:…)` as a link that RUNS the command. `ErrorHandlingService.handleGenericError` escapes centrally.
- **A map keyed by picklist values, or by any name from a workspace file, has no prototype** — `Object.create(null)` and an own-key check, never `in` or a `{}` map (`__proto__`, `constructor`). `RecipeService/DESIGN.md`, `RecipeCockpitService/DESIGN.md`
- **Generated output is deterministic** — sort with `<`, never `localeCompare`, and once where data is loaded, so a recipe never depends on the machine. `RecipeService/DESIGN.md`
- **Record types and validation rules are applied in `RecipeService`, never in a backend**, so neither backend has a second path to keep in sync. `RecipeService/DESIGN.md`, `RelationshipService/DESIGN.md`
- **Every line generation emits must load as YAML in both backends** — `DirectoryProcessor.generatedRecipeYaml.test.ts` loads every file the real pipeline writes.
- **A workspace without a feature's input writes byte-identical output** — new optional data is set only when present.

#### Recipe Cockpit, every cockpit after it, and every webview

- **Behind `recipeCockpitEnabled`, gated in the command handler**, not by a `when` clause. Every other door (status bar, Activity Bar view) runs the palette command id with no arguments.
- **The shell builder takes a nonce and nothing else** (the Picklist Dependency Explorer's too), `localResourceRoots: []`, CSP admits only the nonced style and script, no external file or URL. Every value reaches the panel by `postMessage` and is written with `textContent`; glyphs are built with `createElementNS`. A link out is a message to the host, never an `href`.
- **Every panel action is matched against a pending/active allow-list built from the RENDERED model** — pending at post, active only on the panel's `rendered` echoing that `renderSequence`, emptied on `ready`, a new post and a failure to draw. The panel posts names and indexes, never a path, org, username or value it could choose. `routePanelMessage` is pure and returns an action.
- **Every path the host opens or writes passes `SfdxProjectService.isPathContainedInWorkspace`** when the model is built AND when it is used; no link is followed; new files are written `wx`.
- **Workspace and org text is untrusted** — every file and every answer from an org or the CLI is type-checked field by field, size-capped, and parsed with no prototype.
- **An org write reaches only a sandbox or scratch org** — the Organization row must answer `IsSandbox: true`, asked again on the connection that writes, after the confirmation. Insert Data Set by Directory's looser Developer Edition rule is deliberate.
- **Confirmations are asked in the panel (`confirmInPanel`), and the host plans and checks every guard again after the answer.** The palette commands keep VS Code's modal.
- **A run's outcome is one notification**, its file the notification's button, never a line in the panel. Run locks are per window and replayed to a reopened panel.
- **A recipe is written by patching lines (`RecipeCockpitRecipeWriter`, imports nothing), never by a YAML round trip**; every untouched line stays byte-identical.
- **Every colour comes from the one `--sdt-*` palette; every button from `createButton(kind, …)`; every edit from `createPencilButton`, every faker sample from `createFakerSampleButton` and every menu of actions from `createActionsMenuButton` (`CockpitKit/DESIGN.md`, Icons); every list row from one of the three row types (`/cockpit-row-style`)**; a new text/background pair goes into the contrast test.
- **One section of the screen is one panel module, one run is one host file, and a rule the panel and the host both hold is one host-free file** (`/cockpit-section-modules`). A file that would gain a second section, a second run or about 150 lines gets a new module instead; a redraw derives what it needs once.
- **The ? help and `docs/RECIPE-COCKPIT-GUIDE.md` say the same thing** (`/cockpit-help-sync`).

The cockpit's design notes, grouped by tab and concern, are `src/treecipe/src/RecipeCockpitService/DESIGN.md`.

#### Orgs and the Salesforce CLI

- **Org work goes through `SalesforceOrgService.getConnection`; never `import` `jsforce`** (a devDependency only). Every remaining `sf` call is listed in `SalesforceCli/tests/SalesforceCliCallSites.test.ts`; a new one needs a reason in its issue and its entry there. An access token is never written, logged, posted to a webview or quoted in a notification, and a browser opens an org only through a one-time `singleaccess` frontdoor address, never `frontdoor.jsp?sid=`. `SalesforceCli/DESIGN.md`, `PicklistDependencyCheckService/DESIGN.md`, `RecipeCockpitService/DESIGN.md`
- **Every org picker lists only authorizations that answer a ping, and fails closed.** `SalesforceOrgService/DESIGN.md`
- **A CLI call with a `cwd` runs the absolute `sf` from `findSalesforceCliOnPath` (project mode)** — a repository can plant `sf.cmd` in its own folder. `ScratchOrgService/DESIGN.md`
- **Nothing builds an `sf org delete` argv.**

#### Picklist dependencies

- **Apex written into a user's project is `SDT`-prefixed** — every class in `apexPicklistDependencyFramework/SDTPicklistDependencyFramework/` (the framework source shipped in the .vsix and scaffolded into the user's package directory), and every class the generator emits, starts with `SDT` so it cannot collide with the user's own Apex. Keep new Apex consistent with this
- **The spec manifest is the single source for the Explorer**, and anything spanning a run is keyed by object AND field (`buildFieldKey`). `PicklistDependencyManifestService/DESIGN.md`, `PicklistDependencyMetadataWriterService/DESIGN.md`, `PicklistDependencyExplorerService/DESIGN.md`, `PicklistDependencyCheckService/DESIGN.md`

#### Workspace, configuration and tests

- **`treecipe.config.json` and `.vscode/settings.json` arrive with a cloned repository** — `salesforceObjectsPath` is resolved only by `ConfigurationService.resolveObjectsDirectoryPath`, and `treecipeConfigurationPath` only by `resolveTreecipeConfigurationFilePath`. `ConfigurationService/DESIGN.md`, `SfdxProjectService/DESIGN.md`
- **A workspace-scoped config write can reject** — `setExtensionConfigValue` returns whether it landed. `VSCodeWorkspace/DESIGN.md`
- **A test replaces a Node core module function only through `jest.spyOn`** (see Testing Requirements). `jestSetup/DESIGN.md`

#### Design notes

| Area | Read before changing it |
|---|---|
| Jest harness | [`jestSetup/DESIGN.md`](jestSetup/DESIGN.md) |
| Cockpit kit | [`src/treecipe/src/CockpitKit/DESIGN.md`](src/treecipe/src/CockpitKit/DESIGN.md) |
| Collections API insert | [`src/treecipe/src/CollectionsApiService/DESIGN.md`](src/treecipe/src/CollectionsApiService/DESIGN.md) |
| Configuration service | [`src/treecipe/src/ConfigurationService/DESIGN.md`](src/treecipe/src/ConfigurationService/DESIGN.md) |
| Data set insert attempts | [`src/treecipe/src/DatasetInsertAttemptService/DESIGN.md`](src/treecipe/src/DatasetInsertAttemptService/DESIGN.md) |
| Data set source records | [`src/treecipe/src/DatasetSourceService/DESIGN.md`](src/treecipe/src/DatasetSourceService/DESIGN.md) |
| Directory processing | [`src/treecipe/src/DirectoryProcessingService/DESIGN.md`](src/treecipe/src/DirectoryProcessingService/DESIGN.md) |
| Extension commands | [`src/treecipe/src/ExtensionCommandService/DESIGN.md`](src/treecipe/src/ExtensionCommandService/DESIGN.md) |
| Picklist dependency check and org access | [`src/treecipe/src/PicklistDependencyCheckService/DESIGN.md`](src/treecipe/src/PicklistDependencyCheckService/DESIGN.md) |
| Picklist Dependency Explorer | [`src/treecipe/src/PicklistDependencyExplorerService/DESIGN.md`](src/treecipe/src/PicklistDependencyExplorerService/DESIGN.md) |
| Picklist dependency spec manifest | [`src/treecipe/src/PicklistDependencyManifestService/DESIGN.md`](src/treecipe/src/PicklistDependencyManifestService/DESIGN.md) |
| Picklist dependency writeback | [`src/treecipe/src/PicklistDependencyMetadataWriterService/DESIGN.md`](src/treecipe/src/PicklistDependencyMetadataWriterService/DESIGN.md) |
| Recipe Cockpit | [`src/treecipe/src/RecipeCockpitService/DESIGN.md`](src/treecipe/src/RecipeCockpitService/DESIGN.md) |
| Insert failure triage | [`src/treecipe/src/InsertFailureTriage/DESIGN.md`](src/treecipe/src/InsertFailureTriage/DESIGN.md) |
| Faker services | [`src/treecipe/src/RecipeFakerService.ts/DESIGN.md`](src/treecipe/src/RecipeFakerService.ts/DESIGN.md) |
| Recipe faker catalog | [`src/treecipe/src/RecipeFakerCatalog/DESIGN.md`](src/treecipe/src/RecipeFakerCatalog/DESIGN.md) |
| Recipe field constraint | [`src/treecipe/src/RecipeFieldConstraint/DESIGN.md`](src/treecipe/src/RecipeFieldConstraint/DESIGN.md) |
| Recipe generation | [`src/treecipe/src/RecipeService/DESIGN.md`](src/treecipe/src/RecipeService/DESIGN.md) |
| Recipe writer | [`src/treecipe/src/RecipeWriter/DESIGN.md`](src/treecipe/src/RecipeWriter/DESIGN.md) |
| Recipe YAML scalar | [`src/treecipe/src/RecipeYamlScalar/DESIGN.md`](src/treecipe/src/RecipeYamlScalar/DESIGN.md) |
| Saved record type selections | [`src/treecipe/src/RecordTypeSelectionService/DESIGN.md`](src/treecipe/src/RecordTypeSelectionService/DESIGN.md) |
| Record types | [`src/treecipe/src/RecordTypeService/DESIGN.md`](src/treecipe/src/RecordTypeService/DESIGN.md) |
| Relationship trees | [`src/treecipe/src/RelationshipService/DESIGN.md`](src/treecipe/src/RelationshipService/DESIGN.md) |
| Run artifacts | [`src/treecipe/src/RunArtifacts/DESIGN.md`](src/treecipe/src/RunArtifacts/DESIGN.md) |
| Run Faker confirmation | [`src/treecipe/src/RunFakerConfirmation/DESIGN.md`](src/treecipe/src/RunFakerConfirmation/DESIGN.md) |
| Salesforce CLI gate | [`src/treecipe/src/SalesforceCli/DESIGN.md`](src/treecipe/src/SalesforceCli/DESIGN.md) |
| Salesforce api name | [`src/treecipe/src/SalesforceApiName/DESIGN.md`](src/treecipe/src/SalesforceApiName/DESIGN.md) |
| Salesforce org service | [`src/treecipe/src/SalesforceOrgService/DESIGN.md`](src/treecipe/src/SalesforceOrgService/DESIGN.md) |
| Scratch org service | [`src/treecipe/src/ScratchOrgService/DESIGN.md`](src/treecipe/src/ScratchOrgService/DESIGN.md) |
| sfdx project service | [`src/treecipe/src/SfdxProjectService/DESIGN.md`](src/treecipe/src/SfdxProjectService/DESIGN.md) |
| Activity Bar Treecipe view | [`src/treecipe/src/TreecipeSideBarService/DESIGN.md`](src/treecipe/src/TreecipeSideBarService/DESIGN.md) |
| VS Code workspace services | [`src/treecipe/src/VSCodeWorkspace/DESIGN.md`](src/treecipe/src/VSCodeWorkspace/DESIGN.md) |
| Validation rule analyzer | [`src/treecipe/src/ValidationRuleAnalyzerService/DESIGN.md`](src/treecipe/src/ValidationRuleAnalyzerService/DESIGN.md) |

### VS Code Commands (package.json)

| Command ID | Title |
|---|---|
| `treecipe.initiateConfiguration` | Initiate Configuration File |
| `treecipe.generateTreecipe` | Generate Treecipe |
| `treecipe.runFakerByRecipe` | Run Faker by Recipe |
| `treecipe.insertDataSetBySelectedDirectory` | Insert Data Set by Directory |
| `treecipe.changeFakerImplementationService` | Select Faker Implementation |
| `treecipe.generatePicklistDependencyTests` | Generate Picklist Dependency Tests |
| `treecipe.runPicklistDependencyCheck` | Run Picklist Dependency Check |
| `treecipe.openPicklistDependencyExplorer` | Open Picklist Dependency Explorer |
| `treecipe.updatePicklistDependencyMetadata` | Update Picklist Dependency Metadata from Specs |
| `treecipe.openRecipeCockpit` | Open Recipe Cockpit |

---

## Implementation Checklist

When implementing a new feature or fixing a bug:

- [ ] Start with `/next-task <N>`: post the plan and wait for the person to confirm it before changing `src/`; run `/pr-flow` Phase 1 before pushing
- [ ] Read the relevant service file(s), and the `DESIGN.md` beside each, before making changes
- [ ] For cockpit UI work, name in the plan the module each new section and run gets, and run `/cockpit-section-modules` before committing
- [ ] Put a new design note in that service's `DESIGN.md`, not here: `CLAUDE.md` stays under 100 KB (`/docs-check`)
- [ ] Add or update tests in the service's `tests/` folder
- [ ] If adding a new Salesforce field type handler, implement it in **both** `FakerJSRecipeFakerService` and `SnowfakeryRecipeFakerService`
- [ ] Add XML fixture files to `tests/mocks/` if the change depends on specific XML markup
- [ ] Run `npm run jest-test` — all tests pass, coverage does not regress
- [ ] Run `npm run compile` — zero TypeScript errors
- [ ] Run `npm run lint` — zero ESLint errors
- [ ] Update `CHANGELOG.md` with the change under an appropriate version heading

## Common Tasks

### Adding a New Salesforce Field Type Handler

1. Identify the Salesforce `<type>` value (e.g., `"Checkbox"`, `"Date"`)
2. Add a handler in `FakerJSRecipeFakerService.ts` that returns the appropriate faker-js expression
3. Add the equivalent handler in `SnowfakeryRecipeFakerService.ts`
4. Add tests for both in their respective `tests/` folders, with sample XML in `mocks/`

### Adding a New VS Code Command

1. Declare it in `package.json` under `contributes.commands`
2. Register it in `extension.ts`
3. Implement the handler in `ExtensionCommandService.ts`
4. Wrap in `ErrorHandlingService` for consistent error reporting

### Running Tests for a Specific Service

```bash
npx jest DirectoryProcessingService
npx jest FakerJSRecipeFakerService
npx jest --testPathPattern="RecipeFakerService"
```

### Checking What Changed Recently

```bash
# Read CHANGELOG.md top section, or:
git log --oneline -10
```

## Remember

- **Both faker backends** - New field type handlers must be implemented in both FakerJS and Snowfakery services
- **Tests first** - Add/update tests in the service's `tests/` folder before or alongside code changes
- **No comments for obvious code** - Only comment where logic is genuinely non-obvious
- **`RecipeFakerService.ts` is a directory** - Do not confuse it with the `.ts` file of the same name in the parent folder
- **Precision/scale math** - `left_digits = precision - scale`; `max = 10^left_digits - 1`; `dec = scale`
- **Special characters in picklists** - Always escape before embedding in faker expression strings

---

_This document is optimized for Claude Code. Refer to `README.md` for end-user documentation and `CHANGELOG.md` for version history._
