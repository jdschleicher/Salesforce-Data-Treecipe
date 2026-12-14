# ADR 0015 — The spec manifest is the Explorer's single source

Status: accepted. [All ADRs](README.md)

## Context

Generate Picklist Dependency Tests writes Apex spec classes. The Explorer shows the same structure on screen. Two things derived separately from the XML can disagree.

## Options

| # | Option | For | Against |
|---|---|---|---|
| 1 | The Explorer re-reads the field XML | No extra file. | Two derivations; the screen can show something the Apex does not test. |
| 2 | The Explorer parses the generated Apex *(inferred)* | One derivation. | Parsing generated code is fragile. |
| 3 | One in-memory model written out twice in one run: Apex and `manifest.json` | The screen and the tests cannot drift. | A second artefact to version and bound in size. |

## Decision

Option 3. The manifest lives in `treecipe/PicklistDependencySpecs/`, never in a package directory, where a stray `.json` breaks a deploy.

## Consequences

- Anything that changes what the generator emits must flow through the manifest too.
- The manifest records each field's declared values once and marks a forbidden set as "the complement", after a measured 315.7 MB file. Reading it is therefore bounded by what it expands to.
- Anything that spans a run is keyed by object and field (`buildFieldKey`).

## Sources

- `src/treecipe/src/PicklistDependencyManifestService/DESIGN.md`
- `src/treecipe/src/PicklistDependencyMetadataWriterService/DESIGN.md`

Presented in: [deck 10](../10-picklist-dependencies.md)
