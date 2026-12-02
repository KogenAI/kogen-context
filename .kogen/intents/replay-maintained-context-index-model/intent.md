# Replay the maintained context index model

Slug: replay-maintained-context-index-model
Model: not applicable — the wiring changes, not the lifecycle; execute the maintained Quint model rather than adding another copy.
Acceptance:
- .kogen/intents/replay-maintained-context-index-model/acceptance.feature
- features/steps/replay-maintained-context-index-model__replay.js
- features/steps/replay-maintained-context-index-model__driver/observe.cjs

In KogenAI/kogen-context, make `contract/README.md` the standalone CLI contract entry point. Keep its versioned request and packet schemas, invocation, limits and fixture examples. Replace the active links to frozen lifecycle material there and in the root source map with maintained navigation. Document the runnable lifecycle command from the repository root. Explain the matching request options and file contents, the indexed checkout and the plain copy, and what an evidence line and a completed named scenario mean.

## Decisions
- Make tests/lifecycle.rs discover required runs from .kogen/models/quint-spec-replay-overhaul/model.qnt in model order under the configured cargo test --locked --offline. An unsupported required path in the maintained model fails the harness before replay. Keep the historical Intent byte-identical. (decision: D1, round 1) (evidence: tests/lifecycle.rs; .kogen/project.yaml; .kogen/models/quint-spec-replay-overhaul/model.json) (source: request)
- Preserve real Rust binary and Git fixtures: native named scenarios compare search stdout byte for byte with and without indexing for matching inputs. Quint checks the abstract lifecycle; Rust dispatches on run names, not generated Quint transitions. (decision: D2, round 1) (evidence: tests/lifecycle.rs; .kogen/intents/quint-spec-replay-overhaul/model.qnt; contract/README.md) (source: request)

Keep all eight names listed in the feature, their existing assertions and the native test layout. Keep `cargo test --locked --offline --test lifecycle -- --nocapture` as the executable parity example. Do not change CLI behavior, the configured checks, fixture packets, model semantics or release commands. Use repository-relative documentation, not runner checkout paths, private artifact references or a new workflow.

For qualification, run Quint on the maintained `.qnt`: typecheck; test the eight named runs with the TypeScript backend; run `init`/`step` against the conjunction of the six invariants in the sibling `model.json`, with seed 7, 2000 samples and 20 steps. This checks revision-scoped answers, cache eligibility, writes and snapshot validity in sampled abstract states, not Rust executions or exhaustive coverage. Report native observations separately: cache construction and reuse, working-tree and revision changes, racy and corrupt cache repair, unwritable cache and missing Git. Preserve the existing permission-dependent assertion.

Use the existing approval and release path. Attach to the requesting Studio issue (8b95a773-9e45-4e81-9e7c-7aecc3b1bb36, revision 1) the exact candidate commit/tree and diff, candidate-bound configured check and acceptance results, frozen-byte comparison, maintained model path/digest, Quint version, parameters and results, and native command, model fingerprint, Git/CLI versions, ordered trace and negative-control diagnostic. Carry that evidence into qualification for `quint-mbt-cutover-20261125`; report missing evidence as missing. Neither this specification nor a local pass grants approval or releases anything.

## Source comparison
- Addressed: the source revision `6b70db4982e1` discovers runs in an identical but frozen model. D1 supersedes that input only. The feature adds a run only to the maintained file of an isolated crate so a green result from reading the old file cannot count.
- Addressed: D2 and the documented executable example retain the eight native paths, real binary, Git checkouts and scan comparator. The standalone entry point explains why model execution alone cannot establish packet parity. The feature also checks all historical Intent files against the source bytes.
- Addressed: qualification and evidence handoff above use Studio for candidate-specific records and keep the repository contract portable. No new model, runner, approval mechanism or release path requested or added.

## Tests
- Documented replay of matching indexed and plain searches: run the contract's lifecycle command and check its model fingerprint, tool evidence and ordered completed paths (scenario)
- Unsupported required run in the maintained file is not ignored: run the ordinary lifecycle target on a disposable copy with one added run, require a named missing-replay failure and no replay lines (regression)
- Historical Intent is unchanged: compare its file list and SHA-256 digests against the source revision (integration)
- Each named path exercises real search and cache behavior: preserve the_harness_replays_every_required_path_of_the_model and the configured Rust suite (existing)

## Feasibility
The maintained and frozen models matched. Typechecking, the eight selected Quint runs and bounded invariant simulation passed; an unrestricted test selector also selected uninitialized helper actions and is not a run selector. The default Git in the scratch environment could not read its system config, causing a cold-build miss. With a usable system Git on the POSIX utility path, the existing lifecycle test completed all eight paths. Use working Git for the ordinary checks as well; do not suppress cache assertions. The negative-control overlay produced the expected missing-replay diagnostic. Captured trace excerpts below qualify observers only, not the delivery candidate.
- evidence: {"id":"native-trace","kind":"observer","inputs":[".kogen/intents/replay-maintained-context-index-model/native.trace",".kogen/models/quint-spec-replay-overhaul/model.qnt"],"observers":["features/steps/replay-maintained-context-index-model__driver/observe.cjs"],"checks":[{"name":"good","command":"node features/steps/replay-maintained-context-index-model__driver/observe.cjs replay .kogen/models/quint-spec-replay-overhaul/model.qnt < .kogen/intents/replay-maintained-context-index-model/native.trace","exit":0,"output":""},{"name":"bad","command":"sed '/^replayed warmReuse$/d' .kogen/intents/replay-maintained-context-index-model/native.trace | node features/steps/replay-maintained-context-index-model__driver/observe.cjs replay .kogen/models/quint-spec-replay-overhaul/model.qnt","exit":1,"output":""}]}
- evidence: {"id":"named-refusal","kind":"observer","inputs":[".kogen/intents/replay-maintained-context-index-model/refusal.trace"],"observers":["features/steps/replay-maintained-context-index-model__driver/observe.cjs"],"checks":[{"name":"good","command":"node features/steps/replay-maintained-context-index-model__driver/observe.cjs refusal < .kogen/intents/replay-maintained-context-index-model/refusal.trace","exit":0,"output":""},{"name":"bad","command":"sed 's/unsupportedPath/coldBuild/g' .kogen/intents/replay-maintained-context-index-model/refusal.trace | node features/steps/replay-maintained-context-index-model__driver/observe.cjs refusal","exit":1,"output":""}]}
