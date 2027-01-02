/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリとこの package の下だけを読み書きする */
// 開発者向けのコマンド（packages/pecot-actions/bin/）を、リポジトリと同じ配置の一時ディレクトリで実行して確認する step
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { createTree, repositoryFile, runCommand, workflowsOf } from '../../support/developer-tree.js'
import type { CommandResult } from '../../support/developer-tree.js'

const TEMPLATES = 'packages/pecot-actions/workflows'
const COPIES = 'plugins/pecot-workflow/cli/workflows'
const CHANGE = '# 開発者の変更\n'
const REVIEW = 'pecot-review.yml'
const DISTRIBUTED = `${TEMPLATES}/${REVIEW}`
const COPY = `${COPIES}/${REVIEW}`
const INTERFACE_FILE = 'packages/pecot-actions/interface/generated.json'

const UPDATE_COPIES = 'pnpm --dir packages/pecot-actions run sync-templates --write'
const EXPORT_INTERFACE = 'pnpm --dir packages/pecot-actions exec tsx bin/export-interface.ts'
const UPDATE_INTERFACE = `${EXPORT_INTERFACE} --write`

const INVALID_COMMANDS = new Map([
  ['ワークフローの写しの更新で、定義の無い引数を指定する', 'pnpm --dir packages/pecot-actions run sync-templates --fix'],
  ['インタフェース定義書の作成で、必須の引数を指定しない', EXPORT_INTERFACE],
])

interface DeveloperState {
  tree: string | undefined
  result: CommandResult | undefined
  // 「変更されない」を確認するファイルの、When の前の内容
  before: Map<string, string | undefined>
  cleanups: (() => void)[]
}

const STATES = new WeakMap<World, DeveloperState>()

function stateOf(world: World): DeveloperState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: DeveloperState = {
    tree: undefined,
    result: undefined,
    before: new Map(),
    cleanups: [],
  }
  STATES.set(world, created)
  return created
}

function treeOf(world: World): string {
  const state = stateOf(world)
  if (state.tree === undefined) {
    const tree = createTree()
    state.tree = tree
    state.cleanups.push(() => {
      rmSync(tree, { recursive: true, force: true })
    })
  }
  return state.tree
}

function fileOf(world: World, relative: string): string {
  return path.join(treeOf(world), relative)
}

function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

function resultOf(world: World): CommandResult {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('コマンドをまだ実行していません')
  return result
}

function run(world: World, line: string): CommandResult {
  const result = runCommand(treeOf(world), line)
  world.attach(result.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
  return result
}

function snapshot(world: World, relative: string): void {
  stateOf(world).before.set(relative, readIfExists(fileOf(world, relative)))
}

function snapshotCopies(world: World): void {
  const copies = workflowsOf(fileOf(world, COPIES))
  for (const name of copies.keys()) snapshot(world, path.join(COPIES, name))
}

After({ name: '開発者向けのコマンドの一時ディレクトリを片付ける' }, function (this: World) {
  const cleanups = STATES.get(this)?.cleanups ?? []
  for (const cleanup of cleanups) cleanup()
})

// step の文に書くファイルの役割から、ファイルのパスを返す
const FILES = new Map([
  ['写し', COPY],
  ['インタフェース定義書', INTERFACE_FILE],
  ['`generated.json`', INTERFACE_FILE],
])

function pathOf(name: string): string {
  const found = FILES.get(name)
  if (found === undefined) throw new Error(`パスの決まっていないファイルです: ${name}`)
  return found
}

Given('利用者に配布する写しが、元のワークフローと異なっている', function (this: World) {
  appendFileSync(fileOf(this, DISTRIBUTED), CHANGE)
  snapshotCopies(this)
})

Given('インタフェース定義書がある', function (this: World) {
  if (!existsSync(fileOf(this, INTERFACE_FILE))) throw new Error(`${INTERFACE_FILE} がありません`)
  snapshot(this, INTERFACE_FILE)
})

Given('開発者が、レビューのワークフローを変更した', function (this: World) {
  appendFileSync(fileOf(this, DISTRIBUTED), CHANGE)
})

Given(/^(?:利用者に配布する)?(写し|`generated\.json` )は、変更の前のまま残っている$/, function (this: World, name: string) {
  const file = pathOf(name.trim())
  if (readFileSync(fileOf(this, file), 'utf8') !== readFileSync(repositoryFile(file), 'utf8')) throw new Error(`${file} が変更されています`)
})

Given('利用者に配布する写しとして、元のワークフローの無い `{word}` がある', function (this: World, name: string) {
  writeFileSync(fileOf(this, path.join(COPIES, name)), 'name: old\n')
})

Given(/^開発者が、表示されたコマンドで(写し| `generated\.json` )を更新した$/, function (this: World, name: string) {
  const line = name === '写し' ? UPDATE_COPIES : UPDATE_INTERFACE
  const result = run(this, line)
  if (result.status !== 0) throw new Error(`${line} が終了コード ${String(result.status)} で終了しました: ${result.output}`)
})

Given('開発者が、action の入力の説明を変更した', function (this: World) {
  const file = fileOf(this, 'packages/pecot-actions/board-sync/action.yml')
  const lines = readFileSync(file, 'utf8').split('\n')
  const at = lines.findIndex(line => line.trim() === 'project:')
  const description = lines[at + 1] ?? ''
  if (at === -1 || !description.trim().startsWith('description: ')) throw new Error('board-sync の action.yml に、入力 project の説明がありません')
  lines[at + 1] = `${description.slice(0, description.indexOf('description: '))}description: Changed by the developer`
  writeFileSync(file, lines.join('\n'))
})

When(/^開発者が、`(lint-(?:workflows|interface))` を実行する$/, function (this: World, target: string) {
  stateOf(this).result = run(this, `pnpm exec nx run pecot-actions:${target}`)
})

When(/^開発者が、(.+の(?:更新|作成)で、.+引数を指定(?:する|しない))$/, function (this: World, operation: string) {
  const line = INVALID_COMMANDS.get(operation)
  if (line === undefined) throw new Error(`コマンドの行が決まっていない操作です: ${operation}`)
  stateOf(this).result = run(this, line)
})

Then(/^`([^`]+)` (?:と|が)表示される$/, function (this: World, text: string) {
  const { output } = resultOf(this)
  if (!output.includes(text)) throw new Error(`出力に ${text} がありません: ${output}`)
})

Then('コマンドが終了コード {int} で終了する', function (this: World, code: number) {
  const { status, output } = resultOf(this)
  if (status !== code) throw new Error(`コマンドが終了コード ${String(status)} で終了しました: ${output}`)
})

function assertUnchanged(world: World, relative: string): void {
  const { before } = stateOf(world)
  // Given で記録していないファイルは、Given が変更していないので、リポジトリのファイルと比べる
  const expected = before.has(relative) ? before.get(relative) : readIfExists(repositoryFile(relative))
  if (readIfExists(fileOf(world, relative)) !== expected) throw new Error(`${relative} が変更されています`)
}

Then('写しは変更されない', function (this: World) {
  const names: string[] = []
  for (const relative of stateOf(this).before.keys()) {
    if (relative.startsWith(COPIES)) names.push(relative)
  }
  if (names.length === 0) throw new Error('写しの、コマンドの前の内容を記録していません')
  for (const relative of names) assertUnchanged(this, relative)
})

Then('インタフェース定義書は変更されない', function (this: World) {
  assertUnchanged(this, INTERFACE_FILE)
})

Then(/^`lint-(?:workflows|interface)` が(失敗|成功)する$/, function (this: World, outcome: string) {
  const { status, output } = resultOf(this)
  if ((status === 0) !== (outcome === '成功')) throw new Error(`終了コード ${String(status)} で終了しました: ${output}`)
})

Then(/^写しの `(\S+)` が削除されている$/, function (this: World, name: string) {
  if (existsSync(fileOf(this, path.join(COPIES, name)))) throw new Error(`写しの ${name} が残っています`)
})
