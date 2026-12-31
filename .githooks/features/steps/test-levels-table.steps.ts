/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { git, REPOSITORY, shownAtSubject, write } from './world.ts'

Given('project の test-levels.txt に、テストレベルが `e2e` の行がある', function (this: HookWorld) {
  this.repository = path.join(this.directory, 'repository')
  mkdirSync(this.repository)
  write(this, 'alpha/project.json', '{ "name": "alpha" }\n')
  write(this, 'alpha/test-levels.txt', 'e2e tests/\n')
  write(this, 'alpha/tests/a.bats', '')
  git(this, ['init', '--quiet'])
  git(this, ['add', '.'])
  this.subject = 'error: alpha/test-levels.txt:1'
  this.commitHook = {
    command: ['python3', '.githooks/pre-commit/check-test-levels.py', '--root', this.repository],
    cwd: REPOSITORY,
    environment: process.env,
  }
})

Then('使用できる 4 つのテストレベルが表示される', function (this: HookWorld) {
  shownAtSubject(this, 'test level \'e2e\' is not one of component, component-integration, system-integration, system')
})
