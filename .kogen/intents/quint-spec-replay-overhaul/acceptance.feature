Feature: The index and retrieval lifecycle of kogen-context is specified in a model and replayed against the real code
  This feature covers the stateful guarantees of the search index: building,
  reusing, refreshing, invalidating and falling back, and that every search
  answers from the exact revision and working tree it is asked about. A Quint
  model lists the required paths, and a Rust test harness replays every one of
  them against the real kogen-context binary on real Git checkouts. Each
  scenario shows the concrete result of one or two required paths through the
  real command, and requires the harness to have replayed those same paths.

  Scenario: A cold search builds the index of the exact commit and a warm search reuses it without writing
    Given quint-spec-replay-overhaul: a Git checkout "app" committed with these files:
      | path        | content                                          |
      | README.md   | Call render to draw.\n                           |
      | src/list.go | package view\n\nfunc list() { render() }\n       |
      | src/view.go | package view\n\nfunc render() int { return 1 }\n |
    And quint-spec-replay-overhaul: the files of the checkout are more than 2 seconds old
    When quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: the matches of search 1 are exactly:
      | path        | line |
      | README.md   | 1    |
      | src/list.go | 3    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the cache holds exactly 1 commit index file and 1 tree snapshot file
    When quint-spec-replay-overhaul: I note the cache files
    And quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: every search exited with status 0 and printed nothing on stderr
    And quint-spec-replay-overhaul: the matches of search 2 are exactly:
      | path        | line |
      | README.md   | 1    |
      | src/list.go | 3    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the cache files are unchanged since they were noted
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "coldBuild" exactly once
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "warmReuse" exactly once

  Scenario: Edited, added and deleted files are answered from the working tree without refreshing the index
    Given quint-spec-replay-overhaul: a Git checkout "app" committed with these files:
      | path        | content                                          |
      | README.md   | Call render to draw.\n                           |
      | src/list.go | package view\n\nfunc list() { render() }\n       |
      | src/view.go | package view\n\nfunc render() int { return 1 }\n |
    And quint-spec-replay-overhaul: the files of the checkout are more than 2 seconds old
    When quint-spec-replay-overhaul: I search "app" for "render"
    And quint-spec-replay-overhaul: I write "README.md" in "app" with content "Draw it.\n"
    And quint-spec-replay-overhaul: I write "src/new.go" in "app" with content "package view\n\nvar n = render\n"
    And quint-spec-replay-overhaul: I delete "src/list.go" from "app"
    And quint-spec-replay-overhaul: I note the cache files
    And quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: the matches of search 2 are exactly:
      | path        | line |
      | src/new.go  | 3    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the cache files are unchanged since they were noted
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "overlayEdits" exactly once

  Scenario: A search after HEAD moves answers from the new commit only and keeps the index of each exact commit
    Given quint-spec-replay-overhaul: a Git checkout "app" committed with these files:
      | path        | content                                          |
      | README.md   | Call render to draw.\n                           |
      | src/list.go | package view\n\nfunc list() { render() }\n       |
      | src/view.go | package view\n\nfunc render() int { return 1 }\n |
    And quint-spec-replay-overhaul: the files of the checkout are more than 2 seconds old
    When quint-spec-replay-overhaul: I search "app" for "render"
    And quint-spec-replay-overhaul: I delete "src/list.go" from "app"
    And quint-spec-replay-overhaul: I write "src/other.go" in "app" with content "package view\n\nvar o = render\n"
    And quint-spec-replay-overhaul: I commit the changes of "app"
    And quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: the matches of search 2 are exactly:
      | path          | line |
      | README.md     | 1    |
      | src/other.go  | 3    |
      | src/view.go   | 3    |
    And quint-spec-replay-overhaul: the cache holds the commit index of each of the 2 commits of "app"
    And quint-spec-replay-overhaul: the cache holds exactly 2 commit index files and 2 tree snapshot files
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "revisionMove" exactly once

  Scenario: A snapshot made while files were recent is replaced once the window has passed
    Given quint-spec-replay-overhaul: a Git checkout "app" committed with these files:
      | path        | content                                          |
      | README.md   | Call render to draw.\n                           |
      | src/view.go | package view\n\nfunc render() int { return 1 }\n |
    When quint-spec-replay-overhaul: I search "app" for "render"
    And quint-spec-replay-overhaul: I note the commit index and the tree snapshot of "app"
    And quint-spec-replay-overhaul: I wait until more than 2 seconds have passed
    And quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: the matches of search 2 are exactly:
      | path        | line |
      | README.md   | 1    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the tree snapshot of "app" was replaced and its commit index was not
    When quint-spec-replay-overhaul: I note the cache files
    And quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: the cache files are unchanged since they were noted
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "racyRebuild" exactly once

  Scenario: Invalid index files are rebuilt and the answer stays correct
    Given quint-spec-replay-overhaul: a Git checkout "app" committed with these files:
      | path        | content                                          |
      | README.md   | Call render to draw.\n                           |
      | src/view.go | package view\n\nfunc render() int { return 1 }\n |
    And quint-spec-replay-overhaul: the files of the checkout are more than 2 seconds old
    When quint-spec-replay-overhaul: I search "app" for "render"
    And quint-spec-replay-overhaul: I note the commit index and the tree snapshot of "app"
    And quint-spec-replay-overhaul: I truncate the commit index and the tree snapshot of "app" by one byte each
    And quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: the matches of search 2 are exactly:
      | path        | line |
      | README.md   | 1    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the commit index of "app" is byte for byte what it was and its tree snapshot has its former length
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "invalidRebuild" exactly once

  Scenario: A cache that cannot be written is no error and nothing is written
    Given quint-spec-replay-overhaul: a Git checkout "app" committed with these files:
      | path        | content                                          |
      | README.md   | Call render to draw.\n                           |
      | src/view.go | package view\n\nfunc render() int { return 1 }\n |
    And quint-spec-replay-overhaul: the files of the checkout are more than 2 seconds old
    When quint-spec-replay-overhaul: I make the cache directory read-only
    And quint-spec-replay-overhaul: I search "app" for "render"
    Then quint-spec-replay-overhaul: every search exited with status 0 and printed nothing on stderr
    And quint-spec-replay-overhaul: the matches of search 1 are exactly:
      | path        | line |
      | README.md   | 1    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the cache directory is still empty
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "unwritableCache" exactly once

  Scenario: Without git a cold search scans and writes nothing, and a warm search still answers from the index
    Given quint-spec-replay-overhaul: a Git checkout "app" committed with these files:
      | path        | content                                          |
      | README.md   | Call render to draw.\n                           |
      | src/view.go | package view\n\nfunc render() int { return 1 }\n |
    And quint-spec-replay-overhaul: the files of the checkout are more than 2 seconds old
    When quint-spec-replay-overhaul: I search "app" for "render" with an empty PATH
    Then quint-spec-replay-overhaul: the matches of search 1 are exactly:
      | path        | line |
      | README.md   | 1    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the cache directory is still empty
    When quint-spec-replay-overhaul: I search "app" for "render"
    And quint-spec-replay-overhaul: I note the cache files
    And quint-spec-replay-overhaul: I search "app" for "render" with an empty PATH
    Then quint-spec-replay-overhaul: every search exited with status 0 and printed nothing on stderr
    And quint-spec-replay-overhaul: the matches of search 3 are exactly:
      | path        | line |
      | README.md   | 1    |
      | src/view.go | 3    |
    And quint-spec-replay-overhaul: the cache files are unchanged since they were noted
    And quint-spec-replay-overhaul: the Rust replay harness replayed the path "gitFailure" exactly once

  Scenario: The harness replays every required path of the model and records its evidence
    Given quint-spec-replay-overhaul: the model declares exactly these required paths:
      | id              |
      | coldBuild       |
      | warmReuse       |
      | overlayEdits    |
      | revisionMove    |
      | racyRebuild     |
      | invalidRebuild  |
      | unwritableCache |
      | gitFailure      |
    When quint-spec-replay-overhaul: I run the Rust replay harness
    Then quint-spec-replay-overhaul: the harness exited with status 0 and every test of it passed
    And quint-spec-replay-overhaul: the harness replayed each required path exactly once
    And quint-spec-replay-overhaul: the harness printed one evidence line naming the model, git and kogen-context versions it ran with

  Scenario: A required path of the model that the harness does not replay fails the harness
    Given quint-spec-replay-overhaul: a copy of the crate whose model declares the extra required path "extraPath"
    When quint-spec-replay-overhaul: I run the Rust replay harness in the copy
    Then quint-spec-replay-overhaul: the copy harness failed and its output names "extraPath"

  Scenario: An incorrect replay fails the harness
    Given quint-spec-replay-overhaul: a copy of the crate whose binary never replaces a racy snapshot
    When quint-spec-replay-overhaul: I run the Rust replay harness in the copy
    Then quint-spec-replay-overhaul: the copy harness failed and its output names "racyRebuild"
    And quint-spec-replay-overhaul: the copy harness never reported the path "racyRebuild" as replayed
