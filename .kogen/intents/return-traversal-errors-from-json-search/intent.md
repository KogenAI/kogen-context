# Return traversal errors from JSON search

Slug: return-traversal-errors-from-json-search
Model: not applicable — this is error-propagation wiring through existing traversal and request handling, with no meaningful new state.
Acceptance:
- .kogen/intents/return-traversal-errors-from-json-search/acceptance.feature
- features/steps/return-traversal-errors-from-json-search__steps.js

Propagate directory enumeration failures through both JSON search orders as typed search refusals, using the same strict traversal as CLI search. A JSON search in file order or ranked order over a checkout containing a directory the process cannot enumerate must return an io_error refusal instead of success with partial matches. Keep the existing request and packet formats and the configured checks passing.

Replace the JSON-only lenient traversal behavior, not the separate best-effort index snapshot walk. Update the JSON success expectations in the existing traversal regression test rather than retaining that obsolete expectation or adding a duplicate native test for the same inputs. CLI traversal, unreadable regular-file handling, ranking, indexing and successful search results otherwise remain unchanged.

## Decisions
- Both JSON search orders must propagate directory enumeration failures as typed io_error search refusals using the CLI's strict traversal instead of succeeding with partial matches. (decision: D1, round 1) (evidence: src/main.rs; src/rank.rs; src/request.rs) (source: request)
- Use the existing version 1 error packet on stdout, exit status 1 and empty stderr, without partial search results or a new request option or packet field. (decision: D2, round 1) (evidence: contract/README.md; contract/packet.schema.json; src/request.rs) (source: request)
- Update the JSON assertions in tests/cli.rs::search_refuses_unenumerable_nested_directory while retaining its CLI assertions and the separate index snapshot's best-effort traversal. (decision: D3, round 1) (evidence: tests/cli.rs; src/main.rs; src/index.rs) (source: request)

## Source comparison
- Addressed: Request Build 1 and Background identify the lenient JSON file-listing path in src/main.rs and its ranked caller in src/rank.rs. The outcome above and Decisions D1–D3 connect both JSON orders to strict traversal while preserving the separately supported index snapshot walk.
- Addressed: Request Acceptance 1 and 2 require io_error rather than partial success when the process cannot enumerate a directory. acceptance.feature contains exactly the requested Scenarios "Unreadable directory in file order" and "Unreadable directory in ranked order"; each creates an actual permission denial and sends a version 1 search to the built kogen-context request binary. File order is the existing JSON order value "path" (contract/README.md, Order of search matches), and ranked order is "ranked". The Then assertions enforce the typed refusal and existing packet/exit conventions.
- Addressed: Request Acceptance 3 is the Scenario "Existing checks", running all four exact checks from .kogen/project.yaml: cargo fmt --all --check; cargo clippy --locked --offline --all-targets -- -D warnings; cargo test --locked --offline; cargo build --locked --offline. The README's make check guidance remains unchanged.
- Superseded: tests/cli.rs::search_refuses_unenumerable_nested_directory currently asserts partial JSON success for both orders while checking CLI refusal. Only those JSON success expectations are replaced with refusal expectations; the configured test check continues to run the updated regression.
- Addressed: Request artifact ownership uses the exact requested slug, Intent paths, step filename prefix and step sentence prefix. No other Intent's steps or bindings are used. No required production edit touches rust-toolchain.toml or the protected project/model configuration.
- Omitted: no requested behavior or supplied reproducing case. No conflicting scope choice is introduced. README installation, release, index lifecycle and other unrelated behavior are outside this local error-propagation change and remain supported by existing checks.

## Tests
- File-order directory enumeration failures become typed refusals rather than partial success: update tests/cli.rs::search_refuses_unenumerable_nested_directory and run Scenario "Unreadable directory in file order" through the built request command (regression)
- Ranked-order directory enumeration failures become typed refusals rather than partial success: update the ranked case in the same existing regression and run Scenario "Unreadable directory in ranked order" through the built request command (regression)
- Configured checks continue to pass: Scenario "Existing checks" executes the format, clippy, test and build commands in .kogen/project.yaml (existing)

## Feasibility
- The local environment probe built the pinned Rust binary successfully and confirmed that a mode-000 nested directory cannot be enumerated by the current non-root process (probe: exit 0). The fixture Given step verifies the same real denial rather than silently skipping under permission bypass.
- The unchanged tree passed all four configured commands in one probe (exit 0, 66.4 s). The bounded correct implementation overlay passed formatting and the affected existing native regression in a control-generation probe (exit 0, 21.8 s). These are local observations, not exhaustive proof.
- evidence: {"id":"json-refusal-observer","kind":"observer","inputs":["features/steps/return-traversal-errors-from-json-search__steps.js"],"observers":["features/steps/return-traversal-errors-from-json-search__steps.js"],"checks":[{"name":"good","command":"\"$KOGEN_NODE\" features/steps/return-traversal-errors-from-json-search__steps.js good","exit":0,"output":"JSON refusal observer accepted valid packet\n"},{"name":"bad","command":"\"$KOGEN_NODE\" features/steps/return-traversal-errors-from-json-search__steps.js bad","exit":1,"output":"JSON refusal observer rejected invalid packets\n"}]}
