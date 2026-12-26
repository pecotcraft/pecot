/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given } from '@cucumber/cucumber'

import { featureRun } from '../../../libs/scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../libs/scenario-runs/features/steps/feature-run.ts'
import type { HookWorld } from './world.ts'

const TEST_FILE = 'tests/a.bats'

function writeProject(world: FeatureRun, table: string): void {
  const project = path.join(world.fixture, 'alpha')
  mkdirSync(path.join(project, path.dirname(TEST_FILE)), { recursive: true })
  writeFileSync(path.join(project, 'project.json'), '{ "name": "alpha" }\n')
  writeFileSync(path.join(project, 'test-levels.txt'), table)
  writeFileSync(path.join(project, TEST_FILE), '')
}

function git(world: FeatureRun, ...arguments_: string[]): void {
  const run = spawnSync('git', arguments_, { cwd: world.fixture, encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`git ${arguments_.join(' ')} が失敗しました:\n${run.stdout}${run.stderr}`)
}

Given('project の test-levels.txt に、テストレベルが e2e の行がある', function (this: HookWorld) {
  const state = featureRun(this)
  writeProject(state, 'e2e tests/\n')
  git(state, 'init', '--quiet')
  git(state, 'add', '.')
})
