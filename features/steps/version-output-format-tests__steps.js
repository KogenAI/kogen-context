'use strict';
const { After, Given, Then } = require('@cucumber/cucumber');
const fs = require('node:fs');
const driver = require('./version-output-format-tests__driver');
const P = 'version-output-format-tests: ';
Given(P + 'a temporary copy of the project', function () {
  this.versionOutputCopy = driver.copy();
});
Then(P + 'the CLI integration tests pass on the unchanged product', { timeout: 115000 }, function () {
  driver.runUnchanged(this.versionOutputCopy);
});
Then(P + 'the CLI integration tests reject a product with a broken {string}', { timeout: 115000 }, function (name) {
  driver.runMutation(this.versionOutputCopy, name);
});
After(function () {
  if (this.versionOutputCopy) fs.rmSync(this.versionOutputCopy, { recursive: true, force: true });
});
