# Report every failing check in one make check run

Slug: kogen-context-check-all-failures
Model: not applicable — the change is a runner script and a Makefile recipe with no state that persists between runs
Acceptance:
- .kogen/intents/kogen-context-check-all-failures/acceptance.feature
- features/steps/kogen-context-check-all-failures__steps.js

`make check` runs its commands in one recipe, so it stops at the first failing command and hides every later failure. This change makes one run show every problem. A runner script under `scripts/` is called from the `check` target of the `Makefile`. No dependency is added, and `.kogen/project.yaml` and the commands themselves stay as they are.

## Required change

1. The `Makefile` `check` target runs exactly the commands it runs today, in the same order, through a runner script under `scripts/`, and the Makefile keeps each of the four command lines below as literal text:

```
cargo fmt --all --check
cargo clippy --locked --offline --all-targets -- -D warnings
cargo test --locked --offline
cargo build --locked --offline
```

2. The runner keeps going after a command fails, so every command runs.
3. When a command fails, the runner prints the line `== FAIL <command>` followed by the full output of that command (its standard output and standard error), above the summary. `<command>` is the command text as it stands in the Makefile.
4. After the last command the runner prints one summary block: the line `check summary:` followed by one line per command, in order, `PASS <command>` or `FAIL <command>`.
5. `make check` exits zero when every command passed and non-zero when any command failed.

This replaces the old behavior of `make check` stopping at the first failing command (the plain recipe lines in `Makefile`). The scenarios `It stops at the first failure` and `` `make check` runs the listed checks in order`` of the earlier Intent `context-make-check-entry` describe that retired behavior and no longer apply once this Intent is built; this Intent does not edit that Intent's files.

## Decisions
- `make check` keeps going after a command fails: it runs every command it runs today, in the same order, and no later command is skipped because an earlier one failed. (constraint: the four commands are cargo fmt --all --check, cargo clippy --locked --offline --all-targets -- -D warnings, cargo test --locked --offline and cargo build --locked --offline, in that order) (evidence: Makefile; .kogen/project.yaml; README.md) (source: request)
- The runner prints exactly one summary block after the last command: the line `check summary:` and then one line per command, `PASS <command>` or `FAIL <command>`. The full output of each failed command appears above the summary under the line `== FAIL <command>`. (constraint: passing commands print no `== FAIL` line) (evidence: Makefile; README.md) (source: request)
- `make check` exits non-zero when any command failed and zero when all passed. (evidence: Makefile) (source: request)
- The runner is a script under `scripts/` called from the Makefile, with no new dependency and no setting, flag or environment variable. Its file name and how the Makefile passes the commands to it are the Build's choice; acceptance does not name them. The Makefile keeps the four command lines as literal text so that acceptance can replace them in a temporary copy. (evidence: Makefile; scripts/release-lib.sh; .kogen/project.yaml) (assumption: keeping the four command lines literally in the Makefile is acceptable; the request calls the Makefile's command list the thing a temporary copy modifies) (source: request)
- Acceptance runs the repository's own runner on its own command list in a temporary directory: it copies the `Makefile` and the `scripts` directory there, replaces command lines of the Makefile copy by helper commands that fail or pass, puts those helpers first on PATH and runs `make check` there, so the repository's own tests need not fail and the real cargo checks are not run. Scenario `All pass` keeps the four commands as they are and puts a fake `cargo` that exits 0 first on PATH. Standard output and standard error are merged so that the order above the summary is observable. (evidence: features/steps/context-make-check-entry__steps.js; Makefile; scripts/release-lib.sh) (source: request)
- The checks in `.kogen/project.yaml` pass unchanged; the runner does not touch Rust sources, tests, `Cargo.toml` or `Cargo.lock`. (evidence: .kogen/project.yaml; README.md) (source: request)
- Output of passing commands is not shown; only failed commands' output is printed, as the request asks.  (evidence: README.md) (assumption: hiding the output of passing commands is acceptable) (source: request)
- make check keeps going after a command fails and runs every command in the same order (decision: D1, round 1) (constraint: the four commands in order: cargo fmt --all --check, cargo clippy --locked --offline --all-targets -- -D warnings, cargo test --locked --offline, cargo build --locked --offline) (evidence: Makefile; .kogen/project.yaml; README.md) (source: request)
- Runner prints one summary block `check summary:` then PASS/FAIL lines; failed command output appears above under `== FAIL <command>` (decision: D2, round 1) (constraint: passing commands print no == FAIL line) (evidence: Makefile; README.md) (source: request)
- make check exits non-zero when any command failed and zero when all passed (decision: D3, round 1) (evidence: Makefile) (source: request)
- Runner is scripts/check.sh taking one command line per argument, called from the Makefile; no new dependency, setting or flag (decision: D4, round 1) (evidence: Makefile; scripts/release-lib.sh; .kogen/project.yaml) (assumption: script name and argument form are the Shaper's choice) (source: request)
- Acceptance runs make check in a scratch copy of the Makefile and scripts with a fake cargo failing per subcommand, merging stdout and stderr (decision: D5, round 1) (evidence: features/steps/context-make-check-entry__steps.js; Makefile; scripts/release-lib.sh) (source: request)
- Checks in .kogen/project.yaml pass unchanged; no Rust sources touched (decision: D6, round 1) (evidence: .kogen/project.yaml; README.md) (source: request)
- Output of passing commands is not shown (decision: D7, round 1) (evidence: README.md) (assumption: hiding output of passing commands is assumed acceptable) (source: request)
- Acceptance runs scripts/check.sh on its own command list in a temporary directory for the failure scenarios, and make check with a fake cargo for All pass (decision: D8, round 1) (evidence: features/steps/context-make-check-entry__steps.js; Makefile; scripts/release-lib.sh) (source: request)
- Runner is a script under scripts/ called from the Makefile; name and interface are the Build's choice; Makefile keeps the four command lines as literal text (decision: D9, round 1) (evidence: Makefile; scripts/release-lib.sh; .kogen/project.yaml) (assumption: keeping the four command lines literally in the Makefile is assumed acceptable) (source: request)
- Acceptance copies Makefile and scripts to a temp dir, replaces command lines by helper commands on PATH, and runs make check; All pass uses a fake cargo (decision: D10, round 1) (evidence: features/steps/context-make-check-entry__steps.js; Makefile; scripts/release-lib.sh) (source: request)

## Source comparison
- Build item 1 (run every command in the same order and keep going): addressed by D1; scenarios `Two failures shown together` and `Later commands still run` observe the order through the summary and, in the latter, files written by the later commands.
- Build item 2 (`check summary:` block, `PASS`/`FAIL` lines, output under `== FAIL <command>` above the summary): addressed by D2; scenarios `All pass` and `Two failures shown together`.
- Build item 3 (exit status): addressed by D3; `All pass` observes zero, the other two non-zero.
- Build item 4 (runner script under `scripts/`, no new dependency): addressed by D4.
- Acceptance 1 to 3 and the Check notes: addressed by D5.
- Superseded: the earlier Intent `context-make-check-entry` scenarios for the old stop-at-first-failure recipe, as stated above.

## Tests
- `make check` exits zero and lists every command as PASS when all pass: scenario `All pass` (scenario)
- Two failing commands both appear as FAIL in one run, with their output under `== FAIL <command>` above the summary and a non-zero exit: scenario `Two failures shown together` (scenario)
- A failing first command does not stop later commands, each of which still gets a PASS or FAIL line: scenario `Later commands still run` (scenario)

## Feasibility
- none
