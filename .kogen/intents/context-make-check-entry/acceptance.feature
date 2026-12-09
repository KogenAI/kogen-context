Feature: make check is the one entry point for the repository checks
  This feature covers the Makefile at the repository root, the README sentence that names it and the files that must stay as they are.

  Scenario: `make check` runs the listed checks in order
    When context-make-check-entry: make prints the recipe of the target "check" without running it in the repository root
    Then context-make-check-entry: the printed commands are exactly the following lines in order
      """
      cargo fmt --all --check
      cargo clippy --locked --offline --all-targets -- -D warnings
      cargo test --locked --offline
      cargo build --locked --offline
      """

  Scenario: It stops at the first failure
    Given context-make-check-entry: a scratch directory whose cargo records its arguments and exits with status 7 when its first argument is "fmt"
    When context-make-check-entry: the repository Makefile is copied there and "make check" is run in that directory
    Then context-make-check-entry: the cargo calls recorded are exactly the following lines
      """
      fmt --all --check
      """
    And context-make-check-entry: make exits with a non-zero status
    And context-make-check-entry: make reports the exit status 7 of the failing command

  Scenario: The README names it
    When context-make-check-entry: README.md is read
    Then context-make-check-entry: README.md tells the reader to run "make check" before finishing a change

  Scenario: Nothing else changes
    When context-make-check-entry: the repository is compared with its HEAD commit
    Then context-make-check-entry: the repository root has a Makefile
    And context-make-check-entry: the file ".kogen/project.yaml" is byte-for-byte the file at HEAD
    And context-make-check-entry: no file of src, tests, Cargo.toml or Cargo.lock differs from HEAD
