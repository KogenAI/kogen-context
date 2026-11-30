# Name the bad argument in read range refusals

Slug: read-range-refusal-names-field
Model: not applicable — the change only rewrites the message of a stateless argument refusal; no state persists between runs
Acceptance:
- .kogen/intents/read-range-refusal-names-field/acceptance.feature
- features/steps/read-range-refusal-names-field__steps.js

`kogen-context read ROOT PATH START END` (and the read request that shares `validate_range` in `src/main.rs`) refuses a start or end that is not a positive decimal integer with the single message `start and end must be positive integers`, so the caller cannot tell which argument was rejected. This change replaces that shared message with two refusals: one that identifies `start` when the start value is zero or malformed, and one that identifies `end` when the end value is zero or malformed. The refusal keeps the code `invalid_range`.

The scope is `src/main.rs` only. Accepted line number syntax, the read limit, the refusal codes and exit statuses do not change. The existing range-order refusal (`start line S is after end line E`) and range-length refusal (`line range S-E exceeds the 200-line read limit`) keep their exact messages and still apply to ranges whose start and end both parse. The generic message `start and end must be positive integers` is removed completely; no alias for it remains.

## Decisions
- A zero or malformed start produces an `invalid_range` refusal whose message names `start` and does not name `end`; a zero or malformed end produces one whose message names `end` and does not name `start`. (decision: D1, round 1) (constraint: refusal code stays invalid_range) (evidence: src/main.rs; tests/cli.rs) (source: request)
- When both start and end are rejected, the refusal names `start` only, because start is validated first; the request does not specify this case and acceptance does not assert it. (decision: D2, round 1) (evidence: src/main.rs) (assumption: the user accepts start being reported first when both arguments are rejected) (source: request)
- The ordering check and length check are unchanged and run only after both arguments parse, with their exact existing messages. (decision: D3, round 1) (constraint: start line S is after end line E and line range S-E exceeds the 200-line read limit messages unchanged) (evidence: src/main.rs) (source: request)
- The exact wording of the new messages is the builder's choice; acceptance checks that the message names the rejected argument and not the other one. (decision: D4, round 1) (evidence: src/main.rs) (assumption: the user accepts the builder choosing the wording of the new messages) (source: request)
- Accepted line number syntax, range limits and error codes are out of scope and unchanged; only `src/main.rs` changes, including its unit test `validates_ranges_in_order`, which no longer expects the generic message. (decision: D5, round 1) (constraint: only src/main.rs changes) (evidence: src/main.rs) (source: request)

## Source comparison
- Request acceptance 1 (zero or malformed start identifies start): scenario outline "A malformed or zero start is named in the refusal".
- Request acceptance 2 (zero or malformed end identifies end, not only start): scenario outline "A malformed or zero end is named in the refusal".
- Request acceptance 3 (reversed range keeps the ordering refusal): scenario "A reversed range keeps the ordering refusal"; scenario "A range over the read limit keeps its length refusal" preserves the length check; scenario "A valid range is still read" preserves success.
- Superseded: the generic message `start and end must be positive integers` and its unit-test expectations in `src/main.rs`.
- Out of scope and untouched: accepted line number syntax, range limits, error codes and exit statuses.

## Tests
- Zero or malformed start and end refusals name the rejected argument: update `validates_ranges_in_order` in src/main.rs to expect start and end messages (unit)
- Ordering and length refusals are unchanged: the existing assertions of `validates_ranges_in_order` plus acceptance scenarios through the binary (existing)
- End to end through `kogen-context read`: the scenarios of acceptance.feature (scenario)

## Feasibility
- none
