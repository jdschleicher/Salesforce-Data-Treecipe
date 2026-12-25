# Extension commands — design notes

Design notes moved out of CLAUDE.md (#563). Read this before changing the service; CLAUDE.md keeps only the rules every change must follow. History is in CHANGELOG.md.

- **Insert Data Set by Directory refuses production on the connection it inserts with** (#204) — its picker still lists production (the CLI's local data cannot tell Developer Edition from production), so the deciding check is made after connecting: the command opens ONE connection by the picked username and sends `queryOrganizationType` on it before the AllOrNone question, the record-type query or any Collections API request. `SalesforceOrgService.isOrgTypeAllowedForDataSetInsert` (pure) allows `isSandbox === true` or `organizationType` exactly `DEVELOPER_EDITION_ORGANIZATION_TYPE`; an `undefined` answer, an empty type and any case or whitespace variant are refused. A refusal is a warning (`ExtensionCommandService.buildRefusedInsertOrgMessage`, alias, username and type label each through `escapeForNotification`) and writes nothing, not even `InsertAttempts/`. Both entries, the folder picker and the cockpit's pre-selected **Insert…** folder, pass the same check. This rule is deliberately looser than the cockpit's tree insert, which requires `IsSandbox: true`; do not merge the two without a decision

- **The golden test runs the commands, not the pipeline** (#571). `tests/GenerationCommands.golden.test.ts` calls `activate()` and runs `treecipe.generateTreecipe` and then `treecipe.runFakerByRecipe` through the handlers it registered. Only `vscode` is mocked:
  - `workspace.fs` reads the real disk;
  - settings are an in-memory store;
  - every notification is recorded, and an error notification fails the run;
  - the modal answers "Generate Data".

  Each run works in its own `fs.mkdtemp` workspace and deletes it, so the repository is never written. Output is made deterministic in three ways:
  - **The clock.** Only `Date` is faked, at a fixed instant, and timers stay real because generation awaits file writes. Its folder timestamp and ISO form become `{TIMESTAMP}`, and the workspace path becomes `{WORKSPACE}`.
  - **faker.** `faker.seed(571)` before each Run Faker. With `@faker-js/faker` 9.7 that alone makes the data stable, so values are compared exactly, not by shape.
  - **Directory order.** Generation reads every folder in name order (#592), so the order `readDirectory` lists in never reaches the output. Each backend also runs with every folder listed in reverse, and must write the same expected files.

  The comparison is byte for byte, line endings included; `.gitattributes` marks `tests/golden/` `-text` so a checkout never rewrites them. faker-js nests every child under `friends:` (#46), so its run is also the nested-`friends:` run. Snowfakery compares generation only, since generating data needs its CLI.

- **Run Faker refuses a recipe whose aliases expand too far, before it walks it** (#856). js-yaml loads an alias as a second reference to one block, so a file under 1 KB loads at once and then doubles at each level of any walk that visits every copy. Three do: `buildRecipeDataStructureSummary` (before the confirmation), generation's `friends:` recursion, and `JSON.stringify` of a field's value. js-yaml's own limits cover merge keys and nesting depth, not this.
  - **Two limits, both on the recipe as if written out in full.** Aliases may add 1,000,000 characters: the characters of the whole, less the file's length. And blocks may nest 100 levels, because the confirmation's summary and the generated JSON indent every line by its depth: with characters alone, a 15 KB chain of aliases built 177 million characters of summary.
  - **A recipe with no aliases passes both, bar two shapes nobody writes.** Text loads to no more characters than its YAML, and js-yaml refuses nesting past 100 written in the file. The exceptions are a key that is a date or a map, which js-yaml turns into longer text (30,000 date keys are refused), and `[a: [a: …]]` nested over 50 times, whose maps js-yaml does not count as levels. Characters rather than blocks, because an alias of a long text leaves no shared object to see.
  - **Each shared block is measured once**, so the check takes time in step with the file, a fraction of the load. A block that contains itself measures as endless, and measuring stops at 100 levels, so no chain can overflow the stack.
  - **The summary lists 1,000 entries** and counts the rest in its total. Under both limits a recipe can still have over 100,000 entries, and so can a large file with no aliases.
  - It runs on the recipe and on the cockpit's filtered copy in `runFakerGenerationByRecipeFile`, for both backends, and again in `FakerJSRecipeProcessor.generateFakeDataBySelectedRecipeFile`, which the cockpit's "Test faker value" and Adapter values call without Run Faker. Snowfakery expands the recipe in its own process.
  - **It guards what happens before the confirmation, and most of what follows, not all.** A generated nickname grows by one object name per `friends:` level, so a very long `object:` repeated down 40 levels can still exhaust memory while generating, with aliases or without. A very large `count:` can too. Both need the user's confirmation first.

## Files

What CLAUDE.md's Project Structure said about these files before #563 trimmed it to one line each.

```
    │   ├── ExtensionCommandService.ts       # VS Code command handler implementations; Run Faker opens a recipe that fails to load at the line to fix, naming pre-3.29.1 bare record-type variants
```
