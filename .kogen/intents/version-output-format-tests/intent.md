# Cover version output lines in CLI tests

Slug: version-output-format-tests
Model: not applicable — this test-only change introduces no meaningful state or transitions
Acceptance:
- .kogen/intents/version-output-format-tests/acceptance.feature
- features/steps/version-output-format-tests__steps.js
- features/steps/version-output-format-tests__driver.js

Add direct regression coverage in `tests/cli.rs` of the two documented `kogen-context version` lines. README.md documents `kogen-context 0.1.0 (tag TAG, commit COMMIT)` for a release build and `kogen-context 0.1.0 (development build)` otherwise, where `0.1.0` is the package version of `Cargo.toml`. `src/main.rs` reads `KOGEN_CONTEXT_RELEASE_TAG` and `KOGEN_CONTEXT_RELEASE_COMMIT` at compile time in `version_line`; the release form needs both values nonempty. Today `tests/cli.rs` checks the development line only through the Cargo-built binary and has no test of the release line or of a build with only one of the two values.

The new tests in `tests/cli.rs` build `kogen-context` with the metadata set as each case needs, run that binary's `version` command and compare standard output byte for byte, newline included:

- no release tag and no release commit: `kogen-context <package version> (development build)`;
- both set (synthetic values in the tests, for example tag `v9.8.7-test` and commit `0123abcd`): `kogen-context <package version> (tag v9.8.7-test, commit 0123abcd)`;
- only the tag set, and only the commit set: the development line, so a partial release line is never printed.

Each case is built in its own disposable target directory, with the inherited values of both variables removed before the case sets what it needs. The package version comes from `env!("CARGO_PKG_VERSION")`. A failed build fails the test with the build's standard error. Keep every existing test unchanged.

The scope is `src/main.rs` and `tests/cli.rs`. The delivery needs edits only in `tests/cli.rs`; the text of `version_line` in `src/main.rs` must stay as it is, because the acceptance relies on it. Out of scope: changing the version format or the release build process. No production behavior is changed, replaced or removed.

## Decisions
- The tests build the binary once per case with the metadata set or cleared, because `option_env!` is fixed at compile time, so no in-process test can see a release build; the fixtures use synthetic release metadata and each case has its own disposable target directory so that tests running in parallel never share a build. The scratch fixture ran `cargo build --locked --offline --bin kogen-context` into a directory under `CARGO_TARGET_TMPDIR`; that location and command are the fixture's choice, not a requirement. (decision: D1, round 1) (constraint: the tests compare the whole standard output of `version` including the final newline; both variables are removed from the inherited environment before a case sets them) (evidence: src/main.rs; tests/cli.rs; README.md; Cargo.toml) (assumption: a scratch copy on macOS passed all 30 CLI tests with this fixture in about 2 s of test time; Linux was not run and is not retained by Kogen) (source: request)
- A build with only the tag set, or only the commit set, prints the development line, and the tests state both directions; empty values are not added to the tests. (decision: D2, round 1) (constraint: a partial release line is never printed) (evidence: src/main.rs) (source: request)
- Stay within the request's scope of src/main.rs and tests/cli.rs and its exclusion of the version format and the release build process: the tests are added in tests/cli.rs, and the text of `version_line` in src/main.rs is not changed. (decision: D3, round 1) (constraint: out of scope: changing the version format or release build process) (evidence: src/main.rs; README.md) (source: request)
- The acceptance runs the candidate tests/cli.rs against the unchanged tree and against disposable copies of src/main.rs, each breaking one property of `version_line`: the development text, the release text, the fallback when the commit is missing, the fallback when the tag is missing. Before each run the driver builds the copy with the matching metadata, runs `version` and requires its stdout to differ from the README line; the unchanged tree must print the README line byte for byte. The development-text mutation is also caught by the fallback tests, since the fallback is the development line, so its control weakens every development-line assertion. (decision: D4, round 1) (evidence: features/steps/cli-read-stdout-write-failure__driver.js; src/main.rs; README.md) (source: request)
- The documented lines are read from README.md by the driver, with the package version of Cargo.toml required to match, and TAG and COMMIT replaced by synthetic values; Cargo setup failures are reported with the actual exit status or signal and the observer never passes when no binary was run. (decision: D5, round 1) (evidence: README.md; Cargo.toml) (source: request)

## Source comparison
- Addressed: Request Acceptance 1 (development line with the package version, not only a successful exit) by the "Cover the development build line" scenario; the exit-status-only control is rejected by it.
- Addressed: Request Acceptance 2 (release line with tag and commit, not only the development case) by the "Cover the release build line" scenario; the development-only and substring-only controls are rejected by it.
- Addressed: Request Acceptance 3 (either value missing uses the development format, no partial release line) by the "Cover a release tag without a commit" and "Cover a release commit without a tag" scenarios, one per direction.
- Addressed: Scope src/main.rs and tests/cli.rs: tests are added in tests/cli.rs and src/main.rs is changed only in disposable acceptance copies. Out of scope (version format, release build process) is preserved.
- Omitted: no requested behavior. Conflicting or superseded product behavior: none.

## Tests
- A build without release metadata prints the documented development line with the package version: add a test in tests/cli.rs building the binary with both variables cleared (integration)
- A build with both release values prints the documented tag and commit line: add a test in tests/cli.rs with synthetic values (integration)
- A build missing the commit, and a build missing the tag, print the development line: add one test per direction in tests/cli.rs (integration)

## Feasibility
- A scratch copy of the repository on macOS passed the CLI tests with the correct control; the observer matrix showed the correct control passing the unchanged tree and the four `version_line` mutations, while each of the six wrong controls was rejected by its scenario step. (probe 1: exit 0, 13 s)
- evidence: {"id":"version-test-observer","kind":"observer","inputs":[".kogen/intents/version-output-format-tests/controls.json","tests/cli.rs","src/main.rs","README.md","Cargo.toml"],"observers":["features/steps/version-output-format-tests__driver.js"],"checks":[{"name":"good","command":"\"$KOGEN_NODE\" features/steps/version-output-format-tests__driver.js good","exit":0,"output":"observer accepted all controls\n"},{"name":"bad","command":"\"$KOGEN_NODE\" features/steps/version-output-format-tests__driver.js bad","exit":1,"output":"observer rejected control\n"}]}
