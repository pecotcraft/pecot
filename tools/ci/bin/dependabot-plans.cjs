#!/usr/bin/env node
// @ts-check
"use strict";

const { main } = require("../src/release/dependabot-plans.cjs");

main().then((code) => {
  process.exitCode = code;
});
