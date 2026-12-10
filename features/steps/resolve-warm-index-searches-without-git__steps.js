'use strict';
const { Given, When, Then, After, AfterAll } = require('@cucumber/cucumber');
const driver = require('./resolve-warm-index-searches-without-git__driver/fixture.cjs');
const P = 'resolve-warm-index-searches-without-git: ';
Given(P + 'the CLI and in-process observation driver are compiled', { timeout: 115000 }, function () {
  driver.build();
});
Given(P + 'reftable checkouts with these file counts and contents', { timeout: 115000 }, function (table) {
  this.reftableFixtures = table.hashes().map(row => driver.fixture('reftable', Number(row.files), row.literal, row.match, row.nonmatch));
});
When(P + 'I populate each cache and search with Git unavailable', { timeout: 115000 }, function () {
  this.reftableResults = this.reftableFixtures.map(s => driver.warm(s));
});
Then(P + 'each warm search uses its cache, matches the full scan and makes {int} Git subprocess calls', function (calls) {
  this.reftableFixtures.forEach((s, i) => driver.assertWarm(this.reftableResults[i], s, calls));
});
Given(P + 'a reftable checkout with two commit states', function () {
  this.reftableFixtures = [driver.fixture('reftable', 2, 'needle', 'needle here', 'unrelated data')];
});
When(P + 'HEAD moves between lookups in the same process with Git unavailable', { timeout: 115000 }, async function () {
  this.reftableMoved = await driver.moved(this.reftableFixtures[0]);
});
Then(P + 'the lookup returns the new commit id and not the previous one without running Git', function () {
  driver.assertMoved(this.reftableMoved, this.reftableFixtures[0]);
});
After(function () { for (const s of this.reftableFixtures || []) driver.cleanup(s); });
AfterAll(function () { driver.cleanupBuild(); });
