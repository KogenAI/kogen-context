Feature: Direct regression coverage of the version output lines
  This feature checks the strength of tests/cli.rs, not a new runtime behavior.
  The candidate tests/cli.rs runs against the unchanged product and against disposable copies of src/main.rs
  that break one property of the `kogen-context version` line. The documented lines are the development
  line `kogen-context 0.1.0 (development build)` and the release line
  `kogen-context 0.1.0 (tag TAG, commit COMMIT)`. A build with only a tag or only a commit uses the
  development line.

  Background:
    Given version-output-format-tests: a temporary copy of the project

  Scenario: Cover the development build line
    Then version-output-format-tests: the CLI integration tests pass on the unchanged product
    And version-output-format-tests: the CLI integration tests reject a product with a broken "development line"

  Scenario: Cover the release build line
    Then version-output-format-tests: the CLI integration tests reject a product with a broken "release line"

  Scenario: Cover a release tag without a commit
    Then version-output-format-tests: the CLI integration tests reject a product with a broken "missing-commit fallback"

  Scenario: Cover a release commit without a tag
    Then version-output-format-tests: the CLI integration tests reject a product with a broken "missing-tag fallback"
