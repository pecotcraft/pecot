/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { cpSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { FIXTURE_THEME_NAME } from '../../../cli/tests/_helpers/theme-repository.js'
import { createProject, placeUserLayout } from './deck-lint.js'
import { inWork } from './in-process-server.js'
import { assertSucceeded, create, edit, placeRepository, recordUnknownPropertyPage, useBuiltServer } from './slidev-project.js'
import { isRecord, structuredOf } from './tool-call.js'

const PROJECT = '/work/talk'

const generatedConfigs = new WeakMap<AssertWorld, string>()

function projectFile(world: AssertWorld, ...names: readonly string[]): string {
  return path.join(inWork(world, PROJECT), ...names)
}

function warningsText(world: AssertWorld): string {
  return JSON.stringify(structuredOf(world)['warnings'])
}

// ---- 事前条件 ----

Given('Slidev のプロジェクトに、利用者の作成したページとレイアウトがある', function (this: AssertWorld) {
  writeFileSync(projectFile(this, 'pages', 'sales.md'), '---\nlayout: plain\nheading: 売上の内訳\n---\n')
  placeUserLayout(this)
})

Given(/^package\.json のテーマのタグが、作成の後に (v[\d.]+) に変更されている$/, function (this: AssertWorld, tag: string) {
  edit(projectFile(this, 'package.json'), text => text.replace(/#v[\d.]+/, () => `#${tag}`))
})

Given('Slidev のプロジェクトに、node_modules が無い', async function (this: AssertWorld) {
  await createProject(this)
  rmSync(projectFile(this, 'node_modules'), { recursive: true })
})

Given('利用者が、vite.config.ts を編集している', async function (this: AssertWorld) {
  await createProject(this)
  const file = projectFile(this, 'vite.config.ts')
  generatedConfigs.set(this, readFileSync(file, 'utf8'))
  edit(file, text => `${text}\n// 利用者の設定\n`)
})

Given('Slidev のプロジェクトのページに、レイアウトに無いプロパティがある', async function (this: AssertWorld) {
  await createProject(this)
  writeFileSync(projectFile(this, 'pages', 'sales.md'), '---\nlayout: plain\nheading: 売上の内訳\nnot_a_prop: x\n---\n')
  recordUnknownPropertyPage(this, 'pages/sales.md')
})

Given(/^package\.json のテーマのバージョンに、(\S+) が指定されている$/, async function (this: AssertWorld, version: string) {
  await createProject(this)
  edit(projectFile(this, 'package.json'), text => text.replace(/"file:[^"]+"/, () => JSON.stringify(version)))
})

Given('node_modules に、npm でインストールされたテーマがある', function (this: AssertWorld) {
  rmSync(projectFile(this, 'node_modules'), { recursive: true })
  cpSync(inWork(this, '/work/theme'), projectFile(this, 'node_modules', FIXTURE_THEME_NAME), { recursive: true })
})

Given('package.json に、JSON の構文の誤りがある', async function (this: AssertWorld) {
  await createProject(this)
  edit(projectFile(this, 'package.json'), text => text.trimStart().slice(1))
})

Given('slides.md に、テーマの名前が指定されている', async function (this: AssertWorld) {
  await createProject(this)
  assert.ok(readFileSync(projectFile(this, 'slides.md'), 'utf8').includes(`theme: ${FIXTURE_THEME_NAME}\n`))
})

Given('Slidev のプロジェクトに、package.json が無い', function (this: AssertWorld) {
  rmSync(projectFile(this, 'package.json'))
})

Given(/^package\.json のテーマのタグに、テーマのリポジトリに無い (v[\d.]+) が指定されている$/, async function (this: AssertWorld, tag: string) {
  placeRepository(this, ['v1.0.0'])
  useBuiltServer(this)
  await create(this, PROJECT, 'git+<リポジトリの URL>#v1.0.0')
  edit(projectFile(this, 'package.json'), text => text.replace('#v1.0.0', () => `#${tag}`))
})

// ---- 成功の結果 ----

Then('package.json に指定したテーマの名前とバージョンが返る', function (this: AssertWorld) {
  const { theme } = assertSucceeded(this)
  const manifest: unknown = JSON.parse(readFileSync(projectFile(this, 'package.json'), 'utf8'))
  assert.deepEqual(isRecord(theme) && isRecord(manifest) ? { [String(theme['name'])]: theme['spec'] } : theme, isRecord(manifest) ? manifest['dependencies'] : undefined)
})

Then('Slidev のプロジェクトから、指定したテーマを読み込める', function (this: AssertWorld) {
  assert.equal(realpathSync(projectFile(this, 'node_modules', FIXTURE_THEME_NAME, 'package.json')), realpathSync(inWork(this, '/work/theme/package.json')))
})

Then('vite.config.ts の内容が、新しく作成する Slidev のプロジェクトと同じになる', function (this: AssertWorld) {
  assertSucceeded(this)
  assert.equal(readFileSync(projectFile(this, 'vite.config.ts'), 'utf8'), generatedConfigs.get(this))
})

Then('vite.config.ts を更新したことが、警告で返る', function (this: AssertWorld) {
  assert.match(warningsText(this), /rewrote vite\.config\.ts /)
})

Then('警告に、追加の設定を記述するファイルが記載される', function (this: AssertWorld) {
  assert.match(warningsText(this), /rewrote vite\.config\.ts [^"]*\(fix: put extra Vite settings in setup\/vite-plugins\.ts\)/)
})
