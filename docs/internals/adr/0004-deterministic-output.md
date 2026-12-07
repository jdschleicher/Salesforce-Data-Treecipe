# ADR 0004 — Generated output is deterministic: sorted once, with `<`, where data is loaded

Status: accepted. [All ADRs](README.md)

## Context

`readDirectory` lists a folder in the file system's order. That order renumbered relationship trees, moved objects between trees, reordered fields, decided which record type was "first" and changed seeded faker-js data, so two machines wrote different recipes from one repository (#166, #592).

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | Accept the file system's order | No code. | Output depends on the machine; a golden test is impossible. |
| 2 | Sort with `localeCompare` | Reads naturally. | Depends on the machine's locale. |
| 3 | Sort by UTF-16 code unit (`<`), once, where the data is loaded | Same bytes everywhere. | Upper case sorts before lower case, an order no file explorer shows. |

## Decision

Option 3. `DirectoryProcessor.readDirectoryInNameOrder` serves the object, field and validation rule walks; record types and global value sets are sorted the same way where they are loaded. Nothing downstream re-sorts.

## Consequences

- `GenerationCommands.golden.test.ts` compares every file both commands write, byte for byte, and runs again with every folder listed in reverse.
- A change that claims "behaviour unchanged" passes that test with no change to the golden files.
- A consumer that re-sorts, or a second loader that skips the sort, makes output depend on the machine again.

## Sources

- `src/treecipe/src/DirectoryProcessingService/DESIGN.md`
- `src/treecipe/src/RecipeService/DESIGN.md`
- `src/treecipe/src/ExtensionCommandService/DESIGN.md`

Presented in: [deck 00](../00-overview.md), [deck 01](../01-commands-and-doors.md), [deck 03](../03-metadata-reading.md), [deck 05](../05-relationship-trees.md)
