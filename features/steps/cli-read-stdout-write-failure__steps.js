'use strict';
const { Given, Then, After } = require('@cucumber/cucumber');
const fs = require('node:fs');
const driver = require('./cli-read-stdout-write-failure__driver');
const P = 'cli-read-stdout-write-failure: ';
Given(P + 'a temporary copy of the CLI integration target', function () {
  this.readStdoutFailureCopy = driver.copy();
});
Then(P + 'the CLI integration tests pass with unchanged read behavior', { timeout: 115000 }, function () {
  driver.run(this.readStdoutFailureCopy, 'unchanged');
});
Then(P + 'the CLI integration tests reject {string}', { timeout: 115000 }, function (mutation) {
  driver.run(this.readStdoutFailureCopy, mutation);
});
After(function () {
  if (this.readStdoutFailureCopy) fs.rmSync(this.readStdoutFailureCopy, { recursive: true, force: true });
});
