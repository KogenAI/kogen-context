Feature: make check reports every failing check in one run
  This feature runs make check from a scratch copy of the Makefile and scripts directory. In the failure scenarios the command lines of the Makefile copy are replaced by helper commands on PATH, so the repository's own checks do not need to fail.

  Scenario: All pass
    Given kogen-context-check-all-failures: a scratch directory with a copy of the repository Makefile and scripts directory and the helper commands cargo, ok-first, ok-last, fail-a and fail-b on PATH
    When kogen-context-check-all-failures: make check is run there with its standard output and standard error merged
    Then kogen-context-check-all-failures: the command exits with status zero
    And kogen-context-check-all-failures: the output has the line "check summary:" exactly once and the lines after it start with the following lines
      """
      PASS cargo fmt --all --check
      PASS cargo clippy --locked --offline --all-targets -- -D warnings
      PASS cargo test --locked --offline
      PASS cargo build --locked --offline
      """
    And kogen-context-check-all-failures: the output has no line "== FAIL cargo fmt --all --check"

  Scenario: Two failures shown together
    Given kogen-context-check-all-failures: a scratch directory with a copy of the repository Makefile and scripts directory and the helper commands cargo, ok-first, ok-last, fail-a and fail-b on PATH
    And kogen-context-check-all-failures: each command line in the first column below is replaced by the text beside it in the copy of the Makefile
      | cargo fmt --all --check                                      | ok-first |
      | cargo clippy --locked --offline --all-targets -- -D warnings | fail-a   |
      | cargo test --locked --offline                                | fail-b   |
      | cargo build --locked --offline                               | ok-last  |
    When kogen-context-check-all-failures: make check is run there with its standard output and standard error merged
    Then kogen-context-check-all-failures: the output has the line "check summary:" exactly once and the lines after it start with the following lines
      """
      PASS ok-first
      FAIL fail-a
      FAIL fail-b
      PASS ok-last
      """
    And kogen-context-check-all-failures: the command exits with a non-zero status
    And kogen-context-check-all-failures: above the summary the line "== FAIL fail-a" is followed by the output line "boom-a" and the output line "err-a" before any other line starting with "== FAIL "
    And kogen-context-check-all-failures: above the summary the line "== FAIL fail-b" is followed by the output line "boom-b" and the output line "boom-b" before any other line starting with "== FAIL "
    And kogen-context-check-all-failures: above the summary the line "== FAIL fail-b" is followed by no output line "boom-a"
    And kogen-context-check-all-failures: the output has no line "== FAIL ok-first"
    And kogen-context-check-all-failures: the output has no line "== FAIL ok-last"

  Scenario: Later commands still run
    Given kogen-context-check-all-failures: a scratch directory with a copy of the repository Makefile and scripts directory and the helper commands cargo, ok-first, ok-last, fail-a and fail-b on PATH
    And kogen-context-check-all-failures: each command line in the first column below is replaced by the text beside it in the copy of the Makefile
      | cargo fmt --all --check                                      | fail-a   |
      | cargo clippy --locked --offline --all-targets -- -D warnings | ok-first |
      | cargo test --locked --offline                                | fail-b   |
      | cargo build --locked --offline                               | ok-last  |
    When kogen-context-check-all-failures: make check is run there with its standard output and standard error merged
    Then kogen-context-check-all-failures: the output has the line "check summary:" exactly once and the lines after it start with the following lines
      """
      FAIL fail-a
      PASS ok-first
      FAIL fail-b
      PASS ok-last
      """
    And kogen-context-check-all-failures: the command exits with a non-zero status
    And kogen-context-check-all-failures: the file "ran.log" in the scratch directory has exactly the following lines
      """
      ok-first
      ok-last
      """
