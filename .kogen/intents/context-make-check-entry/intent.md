# Add a make check entry point

Slug: context-make-check-entry
Model: not applicable — the change is a Makefile and a README sentence with no state that persists between runs
Acceptance:
- .kogen/intents/context-make-check-entry/acceptance.feature
- features/steps/context-make-check-entry__steps.js

There is no single command that runs this repository's checks: `.kogen/project.yaml` lists them as separate entries. This change adds a `Makefile` at the repository root with a `check` target and names it in `README.md`. Nothing else changes: `.kogen/project.yaml` stays as it is, and no check, command or test is added or changed.

## Required change

1. A `Makefile` at the repository root with a `check` target that runs exactly these commands, in this order, one recipe line each, and stops at the first failure with that command's exit code:

```
cargo fmt --all --check
cargo clippy --locked --offline --all-targets -- -D warnings
cargo test --locked --offline
cargo build --locked --offline
```

   `make -n check` prints those four commands in that order and nothing else. In a scratch copy where the first command fails, `make check` exits non-zero, make reports that command's exit status, and none of the later commands runs.
2. In `README.md`, a sentence in the "Checks" section says to run `make check` before a change is finished. The four commands listed there stay.

## Decisions
- `make check` stops at the first failure with that command's exit code: the check target is four plain recipe lines in the given order with no error-ignoring prefix, so the first failing command ends the run and no later command runs. (constraint: the recipe runs exactly the four listed commands, in order, and stops at the first failure with that command's exit code) (constraint: `.kogen/project.yaml` is not edited and no check, command or test is added or changed) (evidence: .kogen/project.yaml; README.md) (source: request)
- Acceptance observes the request's outcome for a failing first command: `make check` exits non-zero, make's message reports the failing command's exit status (`Error 7` for the fake cargo that exits 7), and the recording fake cargo saw only the first command. (evidence: .kogen/project.yaml; README.md) (revises: D2 because the earlier statement of D2 said the failing command's code is not passed on, which conflicts with the request's "stops at the first failure with that command's exit code"; the repository file .kogen/project.yaml read this round lists the four commands as separate checks and the request asks for the one command that stops at the first of them failing) (source: request)
- Open limit, separate from D1: which status the `make` process itself returns for a failed recipe line is decided by make and is not observed by acceptance beyond being non-zero. (assumption: this shaping did not probe the exit status that make itself returns for a failed recipe line) (source: request)
- Acceptance runs `make -n check` in the repository root for the order, and runs `make check` in a scratch directory with a copy of the Makefile and a recording fake `cargo` first on PATH that fails on `fmt`, so the real cargo checks are not run by the scenarios. (evidence: .kogen/project.yaml; features/steps/context-help-lists-every-command__steps.js) (source: request)
- "The base commit" is the HEAD commit that the working tree is compared with; acceptance compares `.kogen/project.yaml` byte for byte with `git show HEAD:.kogen/project.yaml` and checks that `src`, `tests`, `Cargo.toml` and `Cargo.lock` have no change, and that the Makefile exists. (evidence: .kogen/project.yaml) (assumption: HEAD is the base commit when acceptance runs) (source: request)
- The README sentence is checked as a mention of `make check` with the words before, finish and change within three lines before it or one after it; the exact wording is the Build's. (evidence: README.md) (source: request)
- The check target is four plain recipe lines in the given order with no error-ignoring prefix, so make stops at the first failing command. (decision: D1, round 1) (constraint: recipe runs exactly the four listed commands in order and stops at the first failure) (constraint: .kogen/project.yaml is not edited and no check, command or test is added or changed) (evidence: .kogen/project.yaml; README.md) (source: request)
- Acceptance runs make -n check in the repo root and make check in a scratch directory with a recording fake cargo that fails on fmt. (decision: D3, round 1) (evidence: .kogen/project.yaml; features/steps/context-help-lists-every-command__steps.js) (source: request)
- The base commit is HEAD; acceptance compares .kogen/project.yaml with git show HEAD and checks src, tests, Cargo.toml and Cargo.lock have no change and the Makefile exists. (decision: D4, round 1) (evidence: .kogen/project.yaml) (assumption: HEAD is the base commit when acceptance runs.) (source: request)
- The README sentence is checked as a mention of make check with the words before, finish and change nearby; exact wording is the Build's. (decision: D5, round 1) (evidence: README.md) (source: request)
- make check stops at the first failure with that command's exit code: four plain recipe lines in order with no error-ignoring prefix, so the first failing command ends the run and no later command runs. (decision: D6, round 1) (constraint: the recipe runs exactly the four listed commands, in order, and stops at the first failure with that command's exit code) (constraint: .kogen/project.yaml is not edited and no check, command or test is added or changed) (evidence: .kogen/project.yaml; README.md) (source: request)
- Open limit, separate from D1: which status the make process itself returns for a failed recipe line is decided by make and is not observed by acceptance beyond being non-zero. (decision: D7, round 1) (assumption: this shaping did not probe the exit status that make itself returns for a failed recipe line) (source: request)
- Acceptance runs make -n check in the repo root for the order and make check in a scratch directory with a copy of the Makefile and a recording fake cargo first on PATH that fails on fmt. (decision: D8, round 1) (evidence: .kogen/project.yaml; features/steps/context-help-lists-every-command__steps.js) (source: request)
- The base commit is HEAD; acceptance compares .kogen/project.yaml with git show HEAD byte for byte, checks src, tests, Cargo.toml and Cargo.lock have no change, and that the Makefile exists. (decision: D9, round 1) (evidence: .kogen/project.yaml) (assumption: HEAD is the base commit when acceptance runs.) (source: request)
- Acceptance observes the request's outcome for a failing first command: make check exits non-zero, make's message reports the failing command's exit status (Error 7 for the fake cargo), and the recording fake cargo saw only the first command. (decision: D10, round 1) (evidence: .kogen/project.yaml; README.md) (revises: D2 because the earlier statement of D2 said the failing command's code is not passed on, which conflicts with the request's "stops at the first failure with that command's exit code"; the repository file .kogen/project.yaml read this round lists the four commands as separate checks and the request asks for the one command that stops at the first of them failing) (source: request)

## Source comparison
- Request acceptance 1 (`make -n check` prints the 4 commands in order): addressed by Required change 1, scenario "`make check` runs the listed checks in order".
- Request acceptance 2 (stops at the first failure with that command's exit code; in a scratch copy where the first command fails, `make check` exits non-zero and runs none of the later commands): addressed by Required change 1 and decisions D1, D9 and D7, scenario "It stops at the first failure".
- Request acceptance 3 (README names it): addressed by Required change 2, scenario "The README names it".
- Request acceptance 4 (`.kogen/project.yaml` unchanged, no tests touched): addressed by scenario "Nothing else changes".

## Tests
- `make check` lists the four commands in the given order: scenario "`make check` runs the listed checks in order" (scenario)
- A failing command stops the run, make reports its exit status and no later command runs: scenario "It stops at the first failure" (scenario)
- The README tells the reader to run `make check` before finishing a change: scenario "The README names it" (scenario)
- `.kogen/project.yaml` and the source and tests stay unchanged: scenario "Nothing else changes" (scenario)

## Feasibility
- none
