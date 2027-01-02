import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

import { After, Before } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { closeDouble, GithubState } from './github.js'
import type { Snapshot, Stack } from './stack.js'

/**
git の実行と、push のフックを待つ step の制限時間
*/
export const TOOL_STEP = { timeout: 60 * 1000 }

export type Outcome = { readonly value: unknown } | { readonly error: unknown }

export interface PendingPush {
  readonly outcome: Promise<Outcome>
  readonly controller: AbortController
}

/**
libs/workflow-core の関数を直接呼び出す Scenario の状態
*/
export class CoreState {
  private readonly temporaryDirectories: string[] = []
  // After が元に戻す環境変数
  readonly savedEnvironment = { ...process.env }
  currentStack: Stack | undefined
  // スタックを使わない Scenario の作業ディレクトリ
  directory: string | undefined
  // 先頭を確認するか fetch する remote
  remote = 'origin'
  // 先頭を確認するか、SHA を取得するブランチ
  branch = 'lower'
  // コミットの一覧から除外する、base のブランチ
  excludedBase = 'origin/lower'
  // push の前にツールが確認した、remote の子ブランチの先頭
  confirmedSha: string | undefined
  // push と GitHub への要求の制限時間。省略すると、製品の既定値
  timeoutMilliseconds: number | undefined
  // プロジェクトのルートの期待結果にするディレクトリ
  expectedRoot = ''
  // remote の子ブランチだけに追加したコミット
  suggestion = ''
  // スタックし直しか push の前の状態
  before: Snapshot | undefined
  outcome: Outcome | undefined
  // When の操作の経過時間。計測していなければ undefined
  elapsed: number | undefined
  hookPidFile = ''
  pendingPush: PendingPush | undefined
  readonly github = new GithubState()
  // マージされた PR。閉じる Issue を読み取る Scenario が使う
  pullRequest = { body: '', head: '', base: 'main' }
  configFile = ''
  // 確認の前に、手元の追跡ブランチが指していた commit
  trackedBefore = ''

  get stack(): Stack {
    if (this.currentStack === undefined) throw new Error('スタックしたブランチを作成する Given の step が実行されていない')
    return this.currentStack
  }

  get workingDirectory(): string {
    return this.directory ?? this.stack.upper
  }

  temporaryDirectory(): string {
    const created = mkdtempSync(path.join(tmpdir(), 'workflow-core-features-'))
    const directory = realpathSync(created)
    this.temporaryDirectories.push(directory)
    return directory
  }

  removeTemporaryDirectories(): void {
    for (const directory of this.temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
  }
}

const STATES = new WeakMap<World, CoreState>()

// 製品の git が、呼び出し元のリポと利用者の git の設定を読まないようにする
function isolateGitEnvironment(): void {
  for (const name of Object.keys(process.env)) {
    if (name === 'CLAUDE_PROJECT_DIR' || name.startsWith('GIT_') || name.startsWith('GCM_')) Reflect.deleteProperty(process.env, name)
  }
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  })
}

// workflow-core の関数を直接呼び出す Scenario の When の主語。ほかの Scenario の When の主語は、エージェントなどの利用者の側になる
const CORE_ACTION = /^(?:ツール|action )が、/u

Before(function (this: World, { pickle }) {
  if (pickle.steps.every(step => !CORE_ACTION.test(step.text))) return
  STATES.set(this, new CoreState())
  isolateGitEnvironment()
})

/**
workflow-core の関数を直接呼び出す Scenario の状態。ほかの Scenario では undefined
*/
export function coreStateOf(world: World): CoreState | undefined {
  return STATES.get(world)
}

export function coreOf(world: World): CoreState {
  const core = coreStateOf(world)
  if (core === undefined) throw new Error('Scenario に、workflow-core の関数を呼び出す When の step が無い')
  return core
}

After(async function (this: World) {
  const core = coreStateOf(this)
  if (core === undefined) return
  for (const double of [core.github.api, core.github.other]) {
    if (double !== undefined) await closeDouble(double)
  }
  for (const name of Object.keys(process.env)) Reflect.deleteProperty(process.env, name)
  Object.assign(process.env, core.savedEnvironment)
  core.removeTemporaryDirectories()
})

export async function outcomeOf(action: () => unknown): Promise<Outcome> {
  try {
    return { value: await action() }
  }
  catch (error: unknown) {
    return { error }
  }
}

export async function waitUntil(isDone: () => boolean, message: string): Promise<void> {
  const deadline = Date.now() + 10_000
  while (!isDone()) {
    if (Date.now() > deadline) throw new Error(message)
    await sleep(20)
  }
}

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(text: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${text.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}
