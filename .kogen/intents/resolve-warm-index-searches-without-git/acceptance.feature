Feature: Resolve warm reftable HEAD without Git
  This feature keeps reftable searches indexed when Git is unavailable and observes current HEAD after it moves.

  Background:
    Given resolve-warm-index-searches-without-git: the CLI and in-process observation driver are compiled

  Scenario: Warm reftable search
    Given resolve-warm-index-searches-without-git: reftable checkouts with these file counts and contents
      | files | literal | match       | nonmatch       |
      | 10    | needle  | needle here | unrelated data |
      | 100   | needle  | needle here | unrelated data |
    When resolve-warm-index-searches-without-git: I populate each cache and search with Git unavailable
    Then resolve-warm-index-searches-without-git: each warm search uses its cache, matches the full scan and makes 0 Git subprocess calls

  Scenario: Moved HEAD
    Given resolve-warm-index-searches-without-git: a reftable checkout with two commit states
    When resolve-warm-index-searches-without-git: HEAD moves between lookups in the same process with Git unavailable
    Then resolve-warm-index-searches-without-git: the lookup returns the new commit id and not the previous one without running Git
