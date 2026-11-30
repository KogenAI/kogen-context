Feature: Read range refusals identify the rejected argument
  This feature covers kogen-context read on the example checkout. A start or end that is zero or not a positive integer is refused with the code invalid_range and a message that names the rejected argument. The ordering and length refusals keep their messages. Refusals are written to standard error with exit status 1 and an empty standard output.

  Background:
    Given read-range-refusal-names-field: the CLI is built and the example checkout exists

  Scenario Outline: A malformed or zero start is named in the refusal
    When read-range-refusal-names-field: kogen-context read is run on the example checkout for util.py with start "<start>" and end "2"
    Then read-range-refusal-names-field: the exit status is exactly 1
    And read-range-refusal-names-field: standard output is empty
    And read-range-refusal-names-field: the refusal code is "invalid_range"
    And read-range-refusal-names-field: the refusal message names "start" and not "end"

    Examples:
      | start |
      | 0     |
      | x     |
      | 1.5   |

  Scenario Outline: A malformed or zero end is named in the refusal
    When read-range-refusal-names-field: kogen-context read is run on the example checkout for util.py with start "1" and end "<end>"
    Then read-range-refusal-names-field: the exit status is exactly 1
    And read-range-refusal-names-field: standard output is empty
    And read-range-refusal-names-field: the refusal code is "invalid_range"
    And read-range-refusal-names-field: the refusal message names "end" and not "start"

    Examples:
      | end |
      | 0   |
      | x   |
      | 1.5 |

  Scenario: A reversed range keeps the ordering refusal
    When read-range-refusal-names-field: kogen-context read is run on the example checkout for util.py with start "3" and end "2"
    Then read-range-refusal-names-field: the exit status is exactly 1
    And read-range-refusal-names-field: standard output is empty
    And read-range-refusal-names-field: the refusal code is "invalid_range"
    And read-range-refusal-names-field: the refusal message is exactly "start line 3 is after end line 2"

  Scenario: A range over the read limit keeps its length refusal
    When read-range-refusal-names-field: kogen-context read is run on the example checkout for util.py with start "1" and end "201"
    Then read-range-refusal-names-field: the exit status is exactly 1
    And read-range-refusal-names-field: standard output is empty
    And read-range-refusal-names-field: the refusal code is "invalid_range"
    And read-range-refusal-names-field: the refusal message is exactly "line range 1-201 exceeds the 200-line read limit"

  Scenario: A valid range is still read
    When read-range-refusal-names-field: kogen-context read is run on the example checkout for util.py with start "1" and end "2"
    Then read-range-refusal-names-field: the exit status is exactly 0
    And read-range-refusal-names-field: standard error is empty
    And read-range-refusal-names-field: the packet is
      """
      {"path":"util.py","start":1,"end":2,"total_lines":2,"lines":[{"line":1,"text":"def parse_config(path):"},{"line":2,"text":"    return open(path).read()"}]}
      """
