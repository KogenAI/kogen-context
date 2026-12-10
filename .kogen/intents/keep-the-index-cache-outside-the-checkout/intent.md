# Keep index caches outside the checkout

Slug: keep-the-index-cache-outside-the-checkout
Model: not applicable — this changes a cache-destination eligibility predicate, not the index lifecycle or an interacting state machine
Acceptance:
- .kogen/intents/keep-the-index-cache-outside-the-checkout/acceptance.feature
- features/steps/keep-the-index-cache-outside-the-checkout__steps.js
- features/steps/keep-the-index-cache-outside-the-checkout__driver/fixture.cjs

In `src/index.rs`, discover the Git checkout before locating and validating the cache. Validate the resolved cache destination against the checkout top directory rather than only the search root. Reject destinations at or inside that top directory before any cache publication or pruning, and use direct search instead. This fixes working-tree pollution when a subdirectory search would otherwise publish into a sibling directory in the same checkout. An outside-checkout destination must remain usable: searches still return matching lines and create index files there. Keep existing cache-location resolution, CLI interfaces and output formats; add no setting or alternative cache mechanism.

## Decisions
- Discover the Git checkout first, then reject any resolved cache destination that lies inside the checkout top directory, not only inside the search root. (decision: D1, round 1) (evidence: src/index.rs; src/index/cache.rs; src/index/git.rs) (source: request)
- Do this before any cache publication or pruning, and fall back to a direct search when the destination is inside the checkout. (decision: D2, round 1) (evidence: src/index.rs; src/index/cache.rs) (source: request)
- Keep outside-checkout caching enabled with unchanged matching-line results and the existing per-user cache-location rules. (decision: D3, round 1) (evidence: README.md; contract/README.md; src/index/cache.rs) (source: request)

## Source comparison
- Addressed: Request Build 1's change to `src/index.rs` is the checkout-first, checkout-wide resolved-path guard in the outcome and D1. The old search-root-only validation is superseded; no fallback to that narrower validation is retained.
- Addressed: Request Build 1's pre-publication/pre-pruning rejection and direct-search fallback are D2 and the `Sibling cache` scenario, which verifies matching lines and that an existing old-cache inventory remains unchanged.
- Addressed: Acceptance 1 and 2 are the exact scenarios `Sibling cache` and `Outside cache`; both search a committed checkout's subdirectory through `kogen-context search ROOT LITERAL`. The former rejects a sibling destination in the checkout, and the latter verifies both index artifacts outside it. The complete expected CLI packets are in acceptance.feature.
- Addressed: The supplied slug, Intent paths, step-file names and sentence prefix are preserved in Acceptance and acceptance.feature. README.md and contract/README.md currently describe exclusion in terms of the root; clarify that wording to the checkout top where necessary without changing their existing cache-path and index-format rules. No requested behavior is omitted or conflicting.

## Tests
- Checkout-wide cache exclusion: add the subdirectory/sibling regression to tests/index.rs alongside no_index_and_nothing_written_without_a_git_checkout_or_a_cache_outside_the_root, and exercise the real CLI in Sibling cache (regression)
- Rejection before publication or pruning: Sibling cache compares the existing aged cache-file inventory before and after the search (integration)
- Outside-checkout cache remains usable: Outside cache verifies the exact CLI matches and nonempty commit-index and tree-snapshot files for the fixture commit (scenario)

## Feasibility
- Initial local CLI fixture probes exited 1 because the unversioned search response does not carry the versioned request packet's version, operation or limits fields; the feature and observer now assert the actual unversioned output shape. No external service or documentation lookup is needed for this local path-validation change.
- Bounded implementation controls were generated successfully: the correct overlay changes the ordering and validation argument in src/index.rs; the wrong overlays restore search-root-only validation or wrongly disable indexing for subdirectory searches.
- evidence: {"id":"cache-observer","kind":"observer","inputs":["features/steps/keep-the-index-cache-outside-the-checkout__driver/fixture.cjs"],"observers":["features/steps/keep-the-index-cache-outside-the-checkout__driver/fixture.cjs"],"checks":[{"name":"good","command":"cargo build --locked --offline --bin kogen-context >/dev/null 2>&1 && \"$KOGEN_NODE\" features/steps/keep-the-index-cache-outside-the-checkout__driver/fixture.cjs good","exit":0,"output":"observer accepted real search and cache states\n"},{"name":"bad","command":"cargo build --locked --offline --bin kogen-context >/dev/null 2>&1 && \"$KOGEN_NODE\" features/steps/keep-the-index-cache-outside-the-checkout__driver/fixture.cjs bad","exit":23,"output":"observer rejected wrong matches, missing commit, missing tree, publication and pruning\n"}]}
