# Specify and replay the index lifecycle

Slug: quint-spec-replay-overhaul
Model: .kogen/intents/quint-spec-replay-overhaul/model.qnt invariants=AnswerScopedToExactRevision,IndexedNeedsCache,WritesNeedWritableCache,ScansWriteNothing,PublishedIndexIsValid,RacyReplacedOnceAged seed=7 samples=2000 steps=20
Acceptance:
- .kogen/intents/quint-spec-replay-overhaul/acceptance.feature
- features/steps/quint-spec-replay-overhaul__steps.js

This change specifies the stateful guarantees of the kogen-context search index and replays them against the real code. It is part of the cutover `quint-mbt-cutover-20261125` (linked Issue https://app.kogen.studio/workspaces/optimum/projects/kontext/issues/80cee3a6-b02a-4449-aaf5-14236441a3f3, prepared revision 1; user request codex://threads/01a19276-ddef-75e3-9740-c4715c5c30d3) and covers only this repository, KogenAI/kogen-context (a Rust crate, `origin` git@github.com:KogenAI/kogen-context.git). It is one coordinated cutover, with no pilot and no staged adoption. No approval, release or deployment is granted by it, and it uses no Stately or XState.

The Quint model `.kogen/intents/quint-spec-replay-overhaul/model.qnt` is the shared state model of the index and retrieval lifecycle for one root of one Git checkout: the per-user cache with a commit index and a tree snapshot for each exact revision, HEAD, the working tree, and the answer of a search. It inventories these guarantees of the current contract: a cold search builds the index; a warm search reuses it and writes nothing; edits, additions and deletions are answered from the working tree without refreshing the index; HEAD moving to another commit answers from that commit only and keeps a separate index per exact commit; a snapshot made while files were recent is replaced once the window has passed; an invalid index file is rebuilt; an unwritable cache is no error and nothing is written; and without `git` a cold search scans and writes nothing while a warm search still answers from the index. Each `run` of the model is one required path.

The change adds a Rust test harness `tests/lifecycle.rs`, run by the configured `cargo test`, that replays every required path of the model against the real `kogen-context` binary on real Git checkouts in temporary directories, and a short navigation section in `contract/README.md` plus a line in the source map of `README.md`. Nothing in `src/`, the packets, the schemas, the CLI, the goldens or the existing tests changes; the existing correctness checks stay as they are.

## Harness contract

`tests/lifecycle.rs` uses only the Rust standard library, locates the binary with `env!("CARGO_BIN_EXE_kogen-context")` and runs each search on a temporary root with `XDG_CACHE_HOME` and `HOME` set to temporary directories.

- It reads the model at `<CARGO_MANIFEST_DIR>/.kogen/intents/quint-spec-replay-overhaul/model.qnt` and takes every line of the form `run <name> =` as a required path. Before replaying anything it fails, with a panic message that contains the path's name, when a required path of the model has no replay in the harness.
- It prints exactly one line `evidence model=<FNV-1a 64-bit hash of the model file bytes as 16 lowercase hex digits> git=<output of git --version, trimmed> kogen-context=<standard output of kogen-context version, trimmed>`. The FNV-1a hash uses offset basis 0xcbf29ce484222325 and prime 0x100000001b3.
- It replays the paths in the model's order. After all assertions of a path pass it prints exactly one line `replayed <name>` (run with `--nocapture`). A failing replay panics with a message that starts with `replay <name>:` and does not print the `replayed` line for that path.
- Every search it makes must exit 0 with empty stderr and print byte for byte what the same search prints on a plain copy of the checkout without `.git` and with an unused cache.
- The replays observe the same results as the model's runs of the same name:
  - `coldBuild`: the first search of an aged checkout leaves exactly the commit index and the tree snapshot of HEAD in the cache.
  - `warmReuse`: a second search leaves every cache file's bytes and modification time unchanged.
  - `overlayEdits`: after one file is edited, one added and one deleted, the next search lists matches only from the working tree and the cache is unchanged.
  - `revisionMove`: after a new commit changes the files, the next search lists matches only of the new commit's tree, and the cache holds the commit index of each of the two commits.
  - `racyRebuild`: a search of a checkout with recent files leaves a snapshot that is replaced by a search more than 2 seconds later, with the commit index unchanged, and a further search leaves the cache unchanged.
  - `invalidRebuild`: after the commit index and the tree snapshot are truncated by one byte each, the next search is correct and the commit index is again byte for byte the same.
  - `unwritableCache`: with a read-only cache directory the search is correct and the cache directory stays empty (the cache-empty assertion is made only where the process cannot write into a mode 0500 directory; the `replayed` line is printed either way).
  - `gitFailure`: with an empty `PATH` a cold search is correct and writes nothing; after a normal search built the index, a search with an empty `PATH` is correct and writes nothing.

## Decisions
- One coordinated cutover for this repository, with no pilot or staged adoption: the Intent has no Stages section and delivers the model, the harness and the navigation prose together. (constraint: no pilot, no staged adoption) (assumption: the request states a single coordinated cutover and no repository evidence was needed; the other enrolled repositories are cut over by their own Intents) (source: request)
- The shared state model is `.kogen/intents/quint-spec-replay-overhaul/model.qnt`, in Quint, with one `run` per required path (`coldBuild`, `warmReuse`, `overlayEdits`, `revisionMove`, `racyRebuild`, `invalidRebuild`, `unwritableCache`, `gitFailure`); the existing overlay model stays as the model of the serving rule. (constraint: no Stately, no XState) (evidence: .kogen/intents/k-context-commit-index-overlay/model.qnt; src/index.rs) (source: request)
- The native driver is a Rust integration test, `tests/lifecycle.rs`, that replays the paths against the real binary on real Git checkouts with the standard library only and no new crate, so the configured `cargo test` runs it. (constraint: --locked --offline, no new crate) (evidence: tests/index.rs; Cargo.toml) (source: request)
- Retrieval results are scoped to exact source/corpus revisions: a search answers from the commit HEAD names and the working tree as it is, never from an earlier revision's index or working tree; each exact commit has its own commit index and each root of a commit its own tree snapshot. (constraint: exact revision scope) (evidence: src/index.rs; README.md) (source: request)
- The harness fails on omitted required paths (a model `run` with no replay fails naming the path) and on incorrect replay (any assertion of a path fails the test naming the path); the acceptance proves both with a temporary copy of the crate. (constraint: fail on omitted required paths or incorrect replay) (assumption: the choice of a temporary crate copy with an extra model run and a snapshot-staleness mutation as the proof is mine; the request only requires that omitted paths and incorrect replay fail) (source: request)
- The exact source, tool and trace evidence is the single `evidence` line (model hash, git version, kogen-context version) plus one `replayed <name>` line per path, which the acceptance checks against independently computed values. (assumption: the request names no evidence format; this line format is my choice) (source: request)
- Stale and failed retrieval guarantees come from the current documented contract: an index file that fails validation is treated as absent and rebuilt, a failing or missing `git` falls back to the full scan, and an unwritable cache is no error. (evidence: README.md; src/index.rs; tests/index.rs) (source: request)
- Only this repository is in scope; the qualification of the other enrolled owners, the integrated assembly and Studio pair, source-dependency coordination and promotion belong to their own changes, and no approval, release or deployment is granted. (assumption: the other enrolled owners are shaped and qualified by their own Intents) (source: request)
- Short prose for navigation lives in a new "Index lifecycle" section of `contract/README.md` that names the model, the required paths and the harness, and in one line of the source map of `README.md`; concrete examples live in the Gherkin only. (evidence: README.md) (source: request)
- One coordinated cutover for this repository, no pilot or staged adoption; no Stages section. (decision: D1, round 1) (constraint: no pilot, no staged adoption) (assumption: the request states a single coordinated cutover and no repository evidence was needed; the other enrolled repositories are cut over by their own Intents) (source: request)
- Shared state model is a Quint model .kogen/intents/quint-spec-replay-overhaul/model.qnt with one run per required path (coldBuild, warmReuse, overlayEdits, revisionMove, racyRebuild, invalidRebuild, unwritableCache, gitFailure); the existing overlay model remains. (decision: D2, round 1) (constraint: no Stately, no XState) (evidence: .kogen/intents/k-context-commit-index-overlay/model.qnt; src/index.rs) (source: request)
- Native driver is a Rust integration test tests/lifecycle.rs using only std that replays the paths against the real binary on real Git checkouts and runs under the configured cargo test. (decision: D3, round 1) (constraint: --locked --offline, no new crate) (evidence: tests/index.rs; Cargo.toml) (source: request)
- Retrieval results are scoped to exact source/corpus revisions: a search answers from the commit HEAD names and the working tree as it is, never from an earlier revision. (decision: D4, round 1) (constraint: exact revision scope) (evidence: src/index.rs; README.md) (source: request)
- The harness fails on omitted required paths and on incorrect replay; acceptance proves both with temporary copies of the crate. (decision: D5, round 1) (constraint: fail on omitted required paths or incorrect replay) (assumption: the choice of a temporary crate copy with an extra model run and a snapshot-staleness mutation as the proof is mine; the request only requires that omitted paths and incorrect replay fail) (source: request)
- Exact source, tool and trace evidence is one evidence line (model FNV-1a hash, git version, kogen-context version) plus one replayed line per path, checked independently by acceptance. (decision: D6, round 1) (assumption: the request names no evidence format; this line format is my choice) (source: request)
- Stale and failed retrieval guarantees are taken from the current documented contract: invalid index file rebuilt, missing or failing git falls back to scan, unwritable cache is no error. (decision: D7, round 1) (evidence: README.md; src/index.rs; tests/index.rs) (source: request)
- Only this repository is in scope; other enrolled owners, assembly/Studio pair qualification, dependency coordination and promotion are not in this checkout and no approval, release or deployment is granted. (decision: D8, round 1) (assumption: the other enrolled owners are shaped and qualified by their own Intents) (source: request)
- Short navigation prose goes in a new Index lifecycle section of contract/README.md and one source-map line in README.md; concrete examples live only in the Gherkin. (decision: D9, round 1) (evidence: README.md) (source: request)

## Source comparison
- Inventory of stateful indexing, refresh, invalidation, stale and failed retrieval guarantees: addressed by the model's state, actions and invariants and by the eight required paths, from README.md "Search index" and src/index.rs.
- Replay through the real Rust test harness and assert results: addressed by `tests/lifecycle.rs` and the scenarios that run it with `cargo test`.
- Results scoped to exact source/corpus revisions: addressed by the invariant `AnswerScopedToExactRevision`, the replay `revisionMove` and the scenario "A search after HEAD moves answers from the new commit only and keeps the index of each exact commit".
- Preserve ordinary correctness checks: addressed; the existing tests, golden packets and configured checks are unchanged.
- Fail on omitted required paths or incorrect replay: addressed by the last two scenarios.
- Exact source, tool and trace evidence: addressed by the `evidence` and `replayed` lines.
- Real checkout confirmed: the checkout's `origin` is git@github.com:KogenAI/kogen-context.git and it is a Rust crate (Cargo.toml) with `tests/index.rs`.
- Cutover `quint-mbt-cutover-20261125`, qualification of all enrolled owners and of the assembly/Studio pair, coordination of source dependencies: omitted here, outside this checkout (D8).
- Stately/XState: not used. Native approval, release and deployment: not granted.

## Tests
- A cold search builds the commit index and the tree snapshot of the exact commit, and a warm search reuses them without writing: the harness replays `coldBuild` and `warmReuse`, and the first scenario shows the result through the real command (scenario)
- Edits, additions and deletions are answered from the working tree without refreshing the index: the harness replays `overlayEdits`, and the second scenario (scenario)
- Results are scoped to the exact revision after HEAD moves: the harness replays `revisionMove`, and the third scenario (scenario)
- A racy snapshot is replaced once the window has passed: the harness replays `racyRebuild`, and the fourth scenario (scenario)
- Invalid index files are rebuilt: the harness replays `invalidRebuild`, and the fifth scenario (scenario)
- An unwritable cache and a missing `git` are no error: the harness replays `unwritableCache` and `gitFailure`, and the sixth and seventh scenarios (scenario)
- Every required path of the model is replayed once and the evidence line is printed: the harness scenario that runs `cargo test` on the harness (integration)
- A required path without a replay fails the harness, and an incorrect replay fails it: the two scenarios that run the harness on a temporary copy of the crate (integration)
- The model's invariants hold: Kogen's Quint run with the invariants named in the Model line (unit)
- Ordinary correctness of search, read, packets and the index: the existing tests and goldens stay unchanged (existing)

## Feasibility
- The model typechecks with Quint, its eight `run` definitions pass `quint test`, and the six invariants held for 2000 samples of 20 steps with seed 7. (probe 1: exit 0, 2 s)
