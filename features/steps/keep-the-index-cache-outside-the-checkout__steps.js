'use strict';

const { Given, When, Then, After } = require('@cucumber/cucumber');
const fs = require('node:fs');
const driver = require('./keep-the-index-cache-outside-the-checkout__driver/fixture.cjs');
const P = 'keep-the-index-cache-outside-the-checkout: ';
let built = false;

Given(P + 'a committed checkout with these files', function (table) {
  this.outsideCheckoutCache = driver.fixture(table.hashes());
});
Given(P + 'the cache destination is a sibling of the search root inside the checkout', function () {
  driver.destination(this.outsideCheckoutCache, true);
});
Given(P + 'the cache destination is outside the checkout', function () {
  driver.destination(this.outsideCheckoutCache, false);
});
Given(P + 'old cache files are present and their state is recorded', function () {
  driver.seedOldFiles(this.outsideCheckoutCache);
});
When(P + 'I search the subdirectory for {string}', { timeout: 115000 }, function (literal) {
  if (!built) {
    driver.build();
    built = true;
  }
  const s = this.outsideCheckoutCache;
  s.result = driver.search(s, literal);
});
Then(P + 'the search succeeds with exactly this packet', function (expected) {
  driver.packet(this.outsideCheckoutCache.result, JSON.parse(expected));
});
Then(P + 'no cache files were created, changed or pruned', function () {
  driver.unchanged(this.outsideCheckoutCache);
});
Then(P + 'the cache contains the commit index and subdirectory snapshot', function () {
  driver.published(this.outsideCheckoutCache);
});
After(function () {
  if (this.outsideCheckoutCache) fs.rmSync(this.outsideCheckoutCache.dir, { recursive: true, force: true });
});
