Feature: Direct coverage of a read whose standard output cannot be written
  This feature checks the strength of tests/cli.rs, not a new runtime behavior.
  The candidate tests/cli.rs runs against the unchanged tree and against disposable copies of src/main.rs
  that change only the read command's failed-write outcome. kogen-context read ROOT PATH START END must,
  when standard output rejects its valid result, exit with status 1, leave nothing on standard output,
  and write the output_failed JSON line on standard error.

  Background:
    Given cli-read-stdout-write-failure: a temporary copy of the CLI integration target

  Scenario: Retain passing CLI integration tests
    Then cli-read-stdout-write-failure: the CLI integration tests pass with unchanged read behavior

  Scenario: Detect a changed read refusal text
    Then cli-read-stdout-write-failure: the CLI integration tests reject "changed read refusal text"

  Scenario: Detect a changed read exit status
    Then cli-read-stdout-write-failure: the CLI integration tests reject "changed read exit status"

  Scenario: Detect a read packet prefix on standard output
    Then cli-read-stdout-write-failure: the CLI integration tests reject "read packet prefix on standard output"
