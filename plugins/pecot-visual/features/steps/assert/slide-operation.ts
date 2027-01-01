/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// エージェントが、スライドのツールを呼び出す操作
import path from 'node:path'

import { When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { invokeTool } from './tool-call.js'

const SECOND_PROJECT = '/work/second'
const UNTAGGED_THEME = 'git+https://example.com/team/theme.git'

/**
ツールに指定する値。前提の step が変更し、変更しなければ既定の値になる
*/
interface SlideTarget {
  readonly project: string
  readonly output: string
  readonly theme: string
  readonly port?: number
}

const DEFAULT_TARGET: SlideTarget = { project: '/work/talk', output: '/work/talk.pptx', theme: 'file:/work/theme' }

const targets = new WeakMap<AssertWorld, SlideTarget>()
const pages = new WeakMap<AssertWorld, string>()

export function targetOf(world: AssertWorld): SlideTarget {
  return targets.get(world) ?? DEFAULT_TARGET
}

export function specifyTarget(world: AssertWorld, change: Partial<SlideTarget>): void {
  targets.set(world, { ...targetOf(world), ...change })
}

/**
作成を指定したページのパス
*/
export function pageOf(world: AssertWorld): string {
  const page = pages.get(world)
  if (page === undefined) throw new Error('先に When でページを作成してください')
  return page
}

// ---- 変換 ----

async function convert(world: AssertWorld, options: Readonly<Record<string, unknown>> = {}): Promise<void> {
  const { project, output } = targetOf(world)
  await invokeTool(world, 'slide_convert', { project_dir: project, out_path: output, ...options })
}

When(/^エージェントが、(?:slides\.md の無いディレクトリを指定して、|切り替え効果を指定せずに、)?スライドを PPTX に変換する$/, async function (this: AssertWorld) {
  await convert(this)
})

When(/^エージェントが、文字の単位で (\d+) ミリ秒の変形を指定して、スライドを PPTX に変換する$/, async function (this: AssertWorld, duration: number) {
  await convert(this, { transition_type: 'morph', morph_option: 'byChar', transition_duration_ms: duration })
})

When('エージェントが、前回の変換の結果を再利用せずに、スライドを PPTX に変換する', async function (this: AssertWorld) {
  await convert(this, { cache: false })
})

When('エージェントが、出力先を指定せずに、スライドを PPTX に変換する', async function (this: AssertWorld) {
  await invokeTool(this, 'slide_convert', { project_dir: targetOf(this).project })
})

// ---- 作成 ----

async function create(world: AssertWorld, theme: string, shouldOverwrite = false): Promise<void> {
  await invokeTool(world, 'slide_create', { project_dir: targetOf(world).project, theme, ...shouldOverwrite && { force: true } })
}

When(/^エージェントが、(?:テーマを指定して |package\.json の無いディレクトリをテーマに指定して、)Slidev のプロジェクトを作成する$/, async function (this: AssertWorld) {
  await create(this, targetOf(this).theme)
})

When('エージェントが、既存のプロジェクトの上書きを指定して、Slidev のプロジェクトを作成する', async function (this: AssertWorld) {
  await create(this, targetOf(this).theme, true)
})

When(/^エージェントが、タグ (v[\d.]+) のテーマで Slidev のプロジェクトを作成する$/, async function (this: AssertWorld, tag: string) {
  await create(this, `git+<リポジトリの URL>#${tag}`)
})

When(/^エージェントが、タグ (v[\d.]+) のテーマで 2 つ目の Slidev のプロジェクトを作成する$/, async function (this: AssertWorld, tag: string) {
  specifyTarget(this, { project: SECOND_PROJECT })
  await create(this, `git+<リポジトリの URL>#${tag}`)
})

When(/^エージェントが、既存のプロジェクトの上書きを指定して、タグ (v[\d.]+) のテーマで Slidev のプロジェクトを作成する$/, async function (this: AssertWorld, tag: string) {
  await create(this, `git+<リポジトリの URL>#${tag}`, true)
})

When('エージェントが、タグを指定せずに、git のテーマで Slidev のプロジェクトを作成する', async function (this: AssertWorld) {
  await create(this, UNTAGGED_THEME)
})

// ---- プレビュー ----

async function preview(world: AssertWorld, options: Readonly<Record<string, unknown>> = {}): Promise<void> {
  await invokeTool(world, 'slide_dev', { dir: targetOf(world).project, ...options })
}

When(/^エージェントが、(?:スライドの|(?:存在しない|slides\.md の無い)ディレクトリを指定して、)プレビューを起動する$/, async function (this: AssertWorld) {
  const { port } = targetOf(this)
  await preview(this, port === undefined ? {} : { port })
})

When(/^エージェントが、ポート (\d+) を指定してプレビューを起動する$/, async function (this: AssertWorld, port: number) {
  await preview(this, { port })
})

When('エージェントが、ポートを指定せずにプレビューを起動する', async function (this: AssertWorld) {
  await preview(this)
})

When('エージェントが、プレビューを停止する', async function (this: AssertWorld) {
  await preview(this, { stop: true })
})

// ---- 検査・同期・テーマの情報の取得 ----

When(/^エージェントが、(?:(?:存在しない|slides\.md の無い)ディレクトリを指定して、)?スライドを検査する$/, async function (this: AssertWorld) {
  await invokeTool(this, 'slide_lint', { dir: targetOf(this).project })
})

When(/^エージェントが、(?:存在しないディレクトリを指定して、)?Slidev のプロジェクトを同期する$/, async function (this: AssertWorld) {
  await invokeTool(this, 'slide_sync', { dir: targetOf(this).project })
})

When(/^エージェントが、(?:(?:存在しない|slides\.md の無い)ディレクトリを指定して、)?テーマの情報を取得する$/, async function (this: AssertWorld) {
  await invokeTool(this, 'slide_theme', { dir: targetOf(this).project })
})

// ---- ページの作成 ----

async function createPage(world: AssertWorld, { layout = 'plain', file = 'sales', ...options }: { readonly layout?: string, readonly file?: string, readonly force?: boolean } = {}): Promise<void> {
  const { project } = targetOf(world)
  pages.set(world, path.posix.join(project, 'pages', `${file}.md`))
  await invokeTool(world, 'slide_page', { dir: project, layout, file, ...options })
}

When(/^エージェントが、(?:レイアウトを指定して|(?:存在しない|slides\.md の無い)ディレクトリを指定して、)ページを作成する$/, async function (this: AssertWorld) {
  await createPage(this)
})

When('エージェントが、ページの上書きを指定してページを作成する', async function (this: AssertWorld) {
  await createPage(this, { force: true })
})

When('エージェントが、テーマに無いレイアウトを指定してページを作成する', async function (this: AssertWorld) {
  await createPage(this, { layout: 'none' })
})

When(/^エージェントが、ファイル名「([^」]+)」を指定してページを作成する$/, async function (this: AssertWorld, file: string) {
  await createPage(this, { file })
})
