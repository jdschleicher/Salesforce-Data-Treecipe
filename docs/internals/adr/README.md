# Architecture decision records

One page per decision where more than one way to build something was open. Each has the same five parts: context, options, decision, consequences, sources.

These are summaries written for presenting. The full reasoning is in the `DESIGN.md` each one names under Sources. An option marked *(inferred)* is not recorded in a design note; it is the obvious alternative, listed to make the choice clear.

| ADR | Decision | Decks |
|---|---|---|
| [0001](0001-shared-rules-outside-the-backends.md) | Rules both backends share are applied in RecipeService, never in a backend | 04, 06 |
| [0002](0002-layers-enforced-by-a-test.md) | Service layers are one table, enforced by a test | 00, 02 |
| [0003](0003-names-rejected-values-escaped.md) | Metadata names are rejected, picklist values are escaped | 03, 04 |
| [0004](0004-deterministic-output.md) | Generated output is deterministic: sorted once, with `<`, where data is loaded | 00, 01, 03, 05 |
| [0005](0005-record-type-variants-as-comments.md) | A record type's picklist variant is a commented line | 04 |
| [0006](0006-nested-friends-and-flat-trees.md) | faker-js nests children under `friends:`; snowfakery stays flat; one walk places both | 05 |
| [0007](0007-webview-trust-boundary.md) | A webview's shell takes a nonce and nothing else; data arrives by message | 09, 10 |
| [0008](0008-feature-flag-in-the-handler.md) | The cockpit's feature flag is checked in the command handler | 01, 09 |
| [0009](0009-org-access-in-process.md) | Org work goes through an in-process connection; the CLI is one guarded gate | 07, 08, 10 |
| [0010](0010-run-faker-confirmation-token.md) | The cockpit skips Run Faker's modal with a one-time token, not a flag | 01, 06 |
| [0011](0011-fix-at-load-not-at-write.md) | A faker-js `|` block's trailing line break is dropped where the recipe is loaded | 06 |
| [0012](0012-two-insert-org-rules.md) | Two insert rules: the command allows Developer Edition, the cockpit only sandbox and scratch | 07, 08, 09 |
| [0013](0013-panel-as-checked-modules.md) | Panel code is checked TypeScript modules, bundled at build time | 09 |
| [0014](0014-patch-lines-not-yaml.md) | The cockpit writes a recipe by patching lines, not by a YAML round trip | 09 |
| [0015](0015-spec-manifest-single-source.md) | The spec manifest is the Explorer's single source | 10 |

## Adding one

Copy an existing file, take the next number, and link it from the deck's last slide and from this table. Keep it to one screen; detail belongs in the service's `DESIGN.md`.
