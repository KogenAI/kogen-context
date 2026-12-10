Feature: Keep the index cache outside the checkout
  This feature validates the resolved cache destination against the entire Git
  checkout, even when the search root is a subdirectory.

  Scenario: Sibling cache
    Given keep-the-index-cache-outside-the-checkout: a committed checkout with these files
      | path         | text         |
      | src/hit.txt  | first needle |
    And keep-the-index-cache-outside-the-checkout: the cache destination is a sibling of the search root inside the checkout
    And keep-the-index-cache-outside-the-checkout: old cache files are present and their state is recorded
    When keep-the-index-cache-outside-the-checkout: I search the subdirectory for "needle"
    Then keep-the-index-cache-outside-the-checkout: the search succeeds with exactly this packet
      """
      {"query":"needle","matches":[{"path":"hit.txt","line":1,"column":7,"text":"first needle"}],"truncated":false}
      """
    And keep-the-index-cache-outside-the-checkout: no cache files were created, changed or pruned

  Scenario: Outside cache
    Given keep-the-index-cache-outside-the-checkout: a committed checkout with these files
      | path         | text         |
      | src/hit.txt  | first needle |
    And keep-the-index-cache-outside-the-checkout: the cache destination is outside the checkout
    When keep-the-index-cache-outside-the-checkout: I search the subdirectory for "needle"
    Then keep-the-index-cache-outside-the-checkout: the search succeeds with exactly this packet
      """
      {"query":"needle","matches":[{"path":"hit.txt","line":1,"column":7,"text":"first needle"}],"truncated":false}
      """
    And keep-the-index-cache-outside-the-checkout: the cache contains the commit index and subdirectory snapshot
