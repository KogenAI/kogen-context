Feature: JSON search refuses directory enumeration failures
  This feature connects both JSON search orders to the strict traversal already used by CLI search.

  Scenario: Unreadable directory in file order
    Given return-traversal-errors-from-json-search: the CLI is built
    And return-traversal-errors-from-json-search: a checkout contains these files
      | path                 | text               |
      | app.py               | x = parse_config() |
      | app/locked/notes.txt  | parse_config       |
    And return-traversal-errors-from-json-search: directory "app/locked" cannot be enumerated
    When return-traversal-errors-from-json-search: a JSON search for "parse_config" runs in "path" order
    Then return-traversal-errors-from-json-search: the response is an "io_error" refusal with exit status 1 and no partial matches

  Scenario: Unreadable directory in ranked order
    Given return-traversal-errors-from-json-search: the CLI is built
    And return-traversal-errors-from-json-search: a checkout contains these files
      | path                 | text               |
      | app.py               | x = parse_config() |
      | app/locked/notes.txt  | parse_config       |
    And return-traversal-errors-from-json-search: directory "app/locked" cannot be enumerated
    When return-traversal-errors-from-json-search: a JSON search for "parse_config" runs in "ranked" order
    Then return-traversal-errors-from-json-search: the response is an "io_error" refusal with exit status 1 and no partial matches

  Scenario: Existing checks
    When return-traversal-errors-from-json-search: the configured check runs "cargo fmt --all --check"
    Then return-traversal-errors-from-json-search: the configured check passes
    When return-traversal-errors-from-json-search: the configured check runs "cargo clippy --locked --offline --all-targets -- -D warnings"
    Then return-traversal-errors-from-json-search: the configured check passes
    When return-traversal-errors-from-json-search: the configured check runs "cargo test --locked --offline"
    Then return-traversal-errors-from-json-search: the configured check passes
    When return-traversal-errors-from-json-search: the configured check runs "cargo build --locked --offline"
    Then return-traversal-errors-from-json-search: the configured check passes
