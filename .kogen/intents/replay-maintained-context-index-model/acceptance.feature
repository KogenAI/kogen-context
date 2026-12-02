Feature: Replay the maintained lifecycle contract
  Scenario: Follow the standalone contract to the native parity replay
    When replay-maintained-context-index-model: I consult the index lifecycle example in the CLI contract
    Then replay-maintained-context-index-model: it links the maintained model and shows the executable native replay
    And replay-maintained-context-index-model: running it compares the path-ordered render packets and completes these paths in order:
      | coldBuild       |
      | warmReuse       |
      | overlayEdits    |
      | revisionMove    |
      | racyRebuild     |
      | invalidRebuild  |
      | unwritableCache |
      | gitFailure      |
    And replay-maintained-context-index-model: the approved lifecycle Intent is byte-identical to the source revision

  Scenario: A new required path cannot silently pass cargo test
    When replay-maintained-context-index-model: I run the lifecycle test in a copy with only the maintained model extended by run unsupportedPath = coldBuild
    Then replay-maintained-context-index-model: the harness rejects unsupportedPath before replaying any path
