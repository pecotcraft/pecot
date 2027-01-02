/**
@module-tag component-integration
*/
// 全ツールに共通の振る舞いのうち、見本のツールでだけ確認できるものを、MCP のサーバに載せて確かめる。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 定義の型は readonly にできない */
import path from 'node:path'

import { z } from 'zod'
import { it, expect } from 'vitest'

import { defineTool } from '../../src/commands/registry.js'
import type { ToolDefinition } from '../../src/commands/registry.js'
import { exitWith } from '../../src/commands/tests/support.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { AmbiguousRepositoryError, repositoryFullName, resolveRepository } from '@pecot/workflow-core/domain/repository-resolver.js'
import { gitRunnerFor } from '@pecot/workflow-core/infra/git.js'
import { loadActiveConfig } from '@pecot/workflow-core/infra/config-store.js'
import { projectRoot } from '@pecot/workflow-core/infra/paths.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { createGitRepository, gitForTest } from '../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { makeTemporaryDirectory, writeTree } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PW-MCP-COMMON')

useIsolatedEnvironment()

// 見本のツールが動いた回数と、run が使う作業ディレクトリ
const state = { started: 0, cwd: process.cwd() }

function sample(name: string, body: () => void | Promise<void>): ToolDefinition {
  return defineTool({
    name,
    title: 'Test tool',
    description: '見本のツール',
    input: z.object({}),
    output: z.strictObject({}),
    run: async () => {
      state.started += 1
      await body()
      return await exitWith(0)
    },
  })
}

// 対象を決める入力を持たない見本。解決したリポジトリと解決元を、結果の文に出す
const TARGET = defineTool({
  name: 'target_show',
  title: 'Test tool',
  description: '対象を解決する',
  input: z.object({}),
  output: z.strictObject({}),
  run: async (input, io) => {
    state.started += 1
    const resolved = resolveRepository(input.repo, gitRunnerFor(state.cwd))
    io.stdout(`${repositoryFullName(resolved.repository)} (${resolved.source === 'explicit' ? 'explicit' : resolved.remoteName ?? ''})\n`)
    return await exitWith(0)
  },
})

async function call(tool: ToolDefinition, arguments_: Readonly<Record<string, unknown>> = {}, cwd = process.cwd()): Promise<ToolOutcome> {
  state.cwd = cwd
  state.started = 0
  return await callToolOnce([tool], tool.name, arguments_)
}

function repositoryWithRemotes(remotes: Readonly<Record<string, string>>): string {
  const repository = createGitRepository()
  for (const [name, url] of Object.entries(remotes)) gitForTest(repository, ['remote', 'add', name, url])
  return repository
}

function outsideGit(): string {
  const directory = makeTemporaryDirectory('pecot-nogit-')
  setEnvironment({ GIT_CEILING_DIRECTORIES: path.dirname(directory) })
  return directory
}

it('対象を決めないツールに repo を渡すと、渡したリポジトリを対象にする', async () => {
  await explains('全ツールに共通の `repo` の入力のテストです。対象を決める入力を持たないツールに `repo` を渡した場合に、git の remote ではなく、渡したリポジトリを対象にすることを確認します。')
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ origin: 'git@github.com:owner/other.git' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, { repo: 'owner/repoA' }, repository))
  thenStepSync('ツールの本体が動いた回数・結果の文が期待どおりになっている', () => {
    expect(result).toEqual({ isError: false, structured: {}, text: 'owner/repoA (explicit)' })
    expect(state.started).toBe(1)
  })
})

it('対象を決めないツールで repo を省くと、カレントの git の origin remote のリポジトリを対象にする', async () => {
  await explains('全ツールに共通の `repo` の入力のテストです。`repo` を省略した場合に、カレントの git の `origin` remote のリポジトリを対象にすることを確認します。')
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ upstream: 'git@github.com:owner/up.git', origin: 'git@github.com:owner/repoA.git' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, {}, repository))
  thenStepSync('結果の文が期待どおりになっている', () => {
    expect(result.text).toBe('owner/repoA (origin)')
  })
})

it('remote の URL から owner/repo を読めないと、その理由を失敗の detail に入れる', async () => {
  await explains('対象のリポジトリの解決のテストです。`repo` を省略し、remote の URL から `owner/repo` を読み取れない場合に、その理由を失敗の `detail` に入れることを確認します。')
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ origin: '/srv/git/demo.git' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, {}, repository))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: true, structured: { detail: 'could not read the repository from the URL of the Git remote origin' } })
  })
})

it('プロジェクトのルートを決められないと、その理由を示して失敗する', async () => {
  await explains('プロジェクトのルートの検索のテストです。ルートを決められない場合に、`project root not found` で始まる `detail` を持つ失敗を返すことを確認します。')
  const directory = givenStepSync('git の外のディレクトリがある', () => outsideGit())
  const root = givenStepSync('見本のツールがある', () => sample('root_show', () => {
    projectRoot({ cwd: directory })
  }))
  const result = await whenStep('見本のツールを動かす', () => call(root, {}, directory))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result.isError).toBe(true)
    expect(result.structured['detail']).toMatch(/^project root not found/u)
  })
})

it('読み込む設定ファイルが JSON でないと、その理由を示して失敗する', async () => {
  await explains('設定ファイルの読み込みのテストです。中身が JSON でない場合に、`invalid config file` で始まる `detail` を持つ失敗を返すことを確認します。')
  const directory = givenStepSync('JSON でない設定ファイルがある', () => {
    const directory = makeTemporaryDirectory('pecot-config-')
    writeTree(directory, { '.pecot/config/projects/broken.json': 'not json', '.pecot/config/projects/.active': 'broken.json\n' })
    setEnvironment({ CLAUDE_PROJECT_DIR: directory })
    return directory
  })
  const config = givenStepSync('見本のツールがある', () => sample('config_show', () => {
    loadActiveConfig()
  }))
  const result = await whenStep('見本のツールを動かす', () => call(config, {}, directory))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result.isError).toBe(true)
    expect(result.structured['detail']).toMatch(/^invalid config file: \S*broken\.json: /u)
  })
})

it('ツールが捕まえなかった独自の例外が起きると、その文を失敗の detail に入れる', async () => {
  await explains('ツールが捕まえなかった独自の例外（`AmbiguousRepositoryError`）のテストです。例外が起きた場合に、メッセージを失敗の `detail` に入れ、2 行目以降を字下げすることを確認します。')
  const root = givenStepSync('見本のツールがある', () => sample('root_show', () => {
    throw new AmbiguousRepositoryError('first line\nsecond line')
  }))
  const result = await whenStep('見本のツールを動かす', () => call(root))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: true, structured: { detail: 'first line\n  second line' } })
  })
})

it('ツールが捕まえなかった独自の例外が起きると、リポジトリが曖昧なときも kind が other の失敗を返す', async () => {
  await explains('ツールが捕まえなかった独自の例外のテストです。git リポジトリの外でリポジトリが曖昧な場合に、`kind` が `other` で、`repo` の指定を求める `detail` を持つ失敗を返すことを確認します。')
  const ambiguous = givenStepSync('見本のツールがある', () => sample('ambiguous_show', () => {
    resolveRepository(undefined, gitRunnerFor(state.cwd))
  }))
  const result = await whenStep('見本のツールを動かす', () => call(ambiguous, {}, outsideGit()))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: true, structured: { kind: 'other' } })
    expect(result.structured['detail']).toMatch(/^repository is ambiguous: /u)
  })
})

// 進んだ項目を結果に入れてから止まる見本。止まる前の文の数を変えられる
function stopping(name: string, messages: readonly string[]): ToolDefinition {
  const earlier = messages.slice(0, -1)
  const last = messages.at(-1) ?? 'boom'
  const run = (_input: unknown, io: CommandIo): never => {
    const out = createOutput<{ moved: number[] }>(false, io)
    out.result({ moved: [13] })
    for (const message of earlier) out.error(message)
    return stopWith(out, last, 'other')
  }
  const output = z.strictObject({ moved: z.array(z.int()).optional() })
  return defineTool({ name, title: 'Test tool', description: '進んでから止まる', input: z.object({}), output, run })
}

it('失敗の文が 2 つ以上あると、error の前置きを付けずに改行でつないで detail に入れる', async () => {
  await explains('MCP のツールの失敗の文のテストです。止まるまでに失敗の文を 2 つ出した場合に、どちらにも `error: ` を付けず、改行でつないで `detail` に入れることを確認します。')
  const twice = givenStepSync('失敗の文を 2 つ出して止まる見本のツールがある', () => stopping('twice_show', ['first', 'second']))
  const result = await whenStep('見本のツールを動かす', () => call(twice))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result.structured['detail']).toBe('first\nsecond')
  })
})

// 結果の行を出す見本。本題でない片付けの行を先に、本題の行を後に出す
const RESULT_LINES = defineTool({
  name: 'lines_show',
  title: 'Test tool',
  description: '結果の行を出す',
  input: z.object({}),
  output: z.strictObject({}),
  run: async (_input, io) => {
    const output = createOutput(false, io)
    output.done({ verb: 'delete', target: 'branch old', aside: true })
    output.done({ verb: 'create', target: 'issue #1' })
    return await exitWith(0)
  },
})

// 結果の行を出さず、標準出力だけに書く見本
const STDOUT_ONLY = defineTool({
  name: 'stdout_show',
  title: 'Test tool',
  description: '標準出力だけに書く',
  input: z.object({}),
  output: z.strictObject({}),
  run: async (_input, io) => {
    io.stdout('\n  first\nsecond\n')
    return await exitWith(0)
  },
})

it('成功して結果の行を出すと、片付けの行を除いた最初の行を content の最初の text にする', async () => {
  await explains('MCP の成功の応答のテストです。片付けの行の後に結果の行を出した場合に、結果の行が `content` の最初の text になることを確認します。')
  const lines = givenStepSync('結果の行を出す見本のツールがある', () => RESULT_LINES)
  const result = await whenStep('結果の行を出すツールを動かす', () => call(lines))
  thenStepSync('最初の text と構造化された結果が期待どおりになっている', () => {
    expect(result).toEqual({ isError: false, structured: {}, text: 'created: issue #1' })
  })
})

it('成功して結果の行を出さないと、標準出力の最初の空でない行を content の最初の text にする', async () => {
  await explains('MCP の成功の応答のテストです。結果の行を出さず、先頭に空行と字下げのある標準出力だけを書いた場合に、最初の空でない行が `content` の最初の text になることを確認します。')
  const stdoutOnly = givenStepSync('標準出力だけに書く見本のツールがある', () => STDOUT_ONLY)
  const result = await whenStep('標準出力だけに書くツールを動かす', () => call(stdoutOnly))
  thenStepSync('最初の text が期待どおりになっている', () => {
    expect(result.text).toBe('first')
  })
})
