# Cover read output failure in CLI tests

Slug: cli-read-stdout-write-failure
Model: not applicable — this test-only change introduces no meaningful state or transitions
Acceptance:
- .kogen/intents/cli-read-stdout-write-failure/acceptance.feature
- features/steps/cli-read-stdout-write-failure__steps.js
- features/steps/cli-read-stdout-write-failure__driver.js

Add direct coverage in `tests/cli.rs` of the `read` command when standard output rejects a valid read result. The existing tests exercise a failed standard output for `request`, `search` and `version` only; `read` shares the `write_line` path in `src/main.rs` that turns a failed write into the `output_failed` refusal, and that path is untested for `read`. Implementation scope is `tests/cli.rs` only. Out of scope: output failure handling and the refusal text. No production behavior is changed, replaced or removed.

For a valid read, such as `read ROOT notes.txt 1 2` on a checkout whose `notes.txt` holds the lines `alpha` and `beta`, the new test must show that:

- a normal invocation with the same arguments exits 0 and prints the successful read packet, so the fixture's request is valid;
- with standard output forced to fail, the command exits with status 1 and standard error is exactly `{"error":{"code":"output_failed","message":"cannot write to standard output"}}` followed by a newline;
- with standard output forced to fail, standard output holds zero bytes, observed through a capture that is independent of the standard error and exit status assertions.

The existing `/dev/full` fixture `run_with_full_stdout` cannot show the third point: standard output is a handle on `/dev/full`, so nothing of it can be read back, and it is skipped where `/dev/full` does not exist (macOS). The new test therefore uses a fixture whose standard output is a readable file that rejects writes: `sh -c` runs `ulimit -S -f 0` (a soft file-size limit of zero, leaving the hard limit untouched), `trap '' XFSZ` (so the size-limit signal is ignored and the write returns an error instead of killing the process), then `exec`s the built binary with standard output appended (`>>`) to a capture file that the test passes in and reads back afterwards. Standard error stays piped to the test. The fixture is unix-only (`#[cfg(unix)]`), works on Linux and macOS and does not skip. Capturing with append keeps bytes already in the file visible, so a deliberately leaked prefix would be recorded and make the assertion fail. The test is named with the prefix `stdout_failure_read`. The test must not rely on `Output.stdout` of the fixture run for the standard output assertion, because that handle is redirected away from the capture.

Keep every existing test unchanged, including the three `stdout_failure_` tests that use `/dev/full`.

## Decisions
- For the forced stdout failure of a valid read, capture stdout independently and require zero observed bytes in this fixture. Separately assert status 1 and the exact output_failed JSON refusal on stderr. (decision: D1, round 1) (constraint: the standard output assertion reads the capture file, never the fixture run's Output.stdout) (evidence: tests/cli.rs; src/main.rs) (source: request)
- Restrict the delivery to tests/cli.rs: no change to src/main.rs, refusal text, dependencies or Cargo files. (decision: D2, round 1) (constraint: out of scope: changing output failure handling or refusal text) (evidence: src/main.rs) (source: request)
- The failure fixture is a `sh -c` wrapper with a zero soft file-size limit, SIGXFSZ ignored and standard output appended to an observable capture file, instead of `/dev/full`, because `/dev/full` hides standard output and does not exist on macOS, where acceptance runs. (decision: D3, round 1) (constraint: soft limit only, via `ulimit -S -f 0`, so that the hard limit stays unlimited) (evidence: tests/cli.rs) (assumption: a scratch copy on macOS showed the fixture makes `read` exit 1 with the output_failed line and an empty capture while a normal run prints the packet, and showed a process that lowers its own limit to 16 bytes leaves exactly a 16-byte prefix in the capture; Linux with dash was not run and not retained by Kogen) (source: request)
- The acceptance runs the candidate tests/cli.rs against the unchanged tree and against disposable copies of src/main.rs, each changing only the read command: refusal text, exit status, and a 16-byte prefix of the read packet reaching standard output before the failure. The tests must reject each; no named test is required to exist. (decision: D4, round 1) (evidence: features/steps/README.md; src/main.rs) (source: request)
- The zero-bytes assertion is proved by controls: the correct control passes, the existing stderr-only weak test is rejected by the prefix-on-stdout copy, a test that checks the fixture run's own empty Output.stdout is rejected by it too, and a test whose capture already holds a leaked prefix fails on the unchanged tree. (decision: D5, round 1) (evidence: tests/cli.rs) (source: request)

## Source comparison
- Addressed: Request Acceptance 1 (status 1 and the output_failed JSON refusal on standard error) by the "Detect a changed read refusal text" and "Detect a changed read exit status" scenarios; the status-only wrong control is rejected by the refusal-text scenario.
- Addressed: Request Acceptance 2 (no successful read packet on standard output) by the "Detect a read packet prefix on standard output" scenario; the stderr-only wrong control and the Output.stdout-only wrong control are rejected by it.
- Addressed: the shaping correction replacing the stderr-only substitute for Acceptance 2 with an independently captured, zero-byte standard output assertion (D1), a normal-invocation check, and a fixture that can record a leaked prefix (D3).
- Addressed: Scope tests/cli.rs. Out of scope (output failure handling, refusal text) is preserved; src/main.rs is changed only in disposable acceptance copies.
- Omitted: no requested behavior. Conflicting or superseded product behavior: none.

## Tests
- A valid read whose standard output cannot be written exits 1, writes the exact output_failed line on stderr and leaves zero bytes in the independently captured standard output; a normal run of the same read prints the packet: add stdout_failure_read_* using a unix `sh` ulimit fixture with an append capture file (integration)
- Request, search and version output failures keep their existing coverage: the three existing stdout_failure_ tests in tests/cli.rs (existing)

## Feasibility
- A scratch copy of the repository on macOS passed all 26 CLI tests with the correct control, and an observer matrix over the controls showed the correct control passing the unchanged tree and the three read mutations while each wrong control was rejected by its scenario. (probe 1: exit 0, 30 s)
- evidence: {"id":"cli-test-observer","kind":"observer","inputs":[".kogen/intents/cli-read-stdout-write-failure/controls.json","tests/cli.rs","src/main.rs"],"observers":["features/steps/cli-read-stdout-write-failure__driver.js"],"checks":[{"name":"good","command":"\"$KOGEN_NODE\" features/steps/cli-read-stdout-write-failure__driver.js good","exit":0,"output":"observer accepted all controls\n"},{"name":"bad","command":"\"$KOGEN_NODE\" features/steps/cli-read-stdout-write-failure__driver.js bad","exit":1,"output":"observer rejected control\n"}]}
