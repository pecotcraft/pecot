// 全ツールに共通の振る舞い（PW-COMMON-*）を、見本のツールを MCP のサーバに載せて確かめる。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 定義の型は readonly にできない */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { z } from 'zod'
import { it, expect } from 'vitest'

import { defineTool } from '../../src/commands/registry.js'
import type { ToolDefinition } from '../../src/commands/registry.js'
import { exitWith } from '../../src/commands/tests/support.js'
import { createMcpServer } from '../../src/mcp/server.js'
import type { McpServerOptions } from '../../src/mcp/server.js'
import { repositoryCandidates } from '../../src/mcp/session-directory.js'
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
import { callToolOnce, connectInMemory, toolOutcomeOf } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { verifies } from '../_helpers/verifies.js'
import { givenStepSync, step, thenStepSync, whenStep } from '../_helpers/step.js'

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

it('対象を決めないツールに repo を渡すと、渡したリポジトリを対象にする', async (context) => {
  await verifies(context, 'PW-COMMON-06')
  await explains('全ツールに共通の `repo` の入力のテストです。対象を決める入力を持たないツールに `repo` を渡した場合に、git の remote ではなく、渡したリポジトリを対象にすることを確認します。')
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ origin: 'git@github.com:owner/other.git' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, { repo: 'owner/repoA' }, repository))
  thenStepSync('ツールの本体が動いた回数・結果の文が期待どおりになっている', () => {
    expect(result).toEqual({ isError: false, structured: {}, text: 'owner/repoA (explicit)' })
    expect(state.started).toBe(1)
  })
})

it('対象を決めないツールで repo を省くと、カレントの git の origin remote のリポジトリを対象にする', async (context) => {
  await verifies(context, 'PW-COMMON-07')
  await explains('全ツールに共通の `repo` の入力のテストです。`repo` を省略した場合に、カレントの git の `origin` remote のリポジトリを対象にすることを確認します。')
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ upstream: 'git@github.com:owner/up.git', origin: 'git@github.com:owner/repoA.git' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, {}, repository))
  thenStepSync('結果の文が期待どおりになっている', () => {
    expect(result.text).toBe('owner/repoA (origin)')
  })
})

it('対象を決めないツールで repo を省いて origin remote が無いと、最初の remote のリポジトリを対象にする', async (context) => {
  await verifies(context, 'PW-COMMON-08')
  await explains('全ツールに共通の `repo` の入力のテストです。`repo` を省略し、`origin` remote が存在しない場合に、`git remote` の出力順で最初の remote のリポジトリを対象にすることを確認します。')
  // 最初は git remote の出力順（名前順）。追加した順の先頭（upstream）ではなく fork になる
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ upstream: 'https://github.com/owner/up.git', mirror: 'https://github.com/owner/mirror.git', fork: 'https://github.com/owner/fork.git' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, {}, repository))
  thenStepSync('結果の文が期待どおりになっている', () => {
    expect(result.text).toBe('owner/fork (fork)')
  })
})

it('repo が owner/repo の形でないと、入力の誤りとして失敗する', async (context) => {
  await verifies(context, 'PW-COMMON-10')
  await explains('全ツールに共通の `repo` の入力の検証のテストです。`owner/repo` の形でない値を渡した場合に、`owner/repo` の形を求める文を持つ入力の誤りとして失敗することを確認します。')
  const input = givenStepSync('owner/repo の形でない repo がある', () => ({ repo: 'invalid' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, input))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: true, structured: { kind: 'invalid-input' } })
    expect(result.structured['detail']).toContain('owner/repo')
  })
})

it('remote の URL から owner/repo を読めないと、その理由を失敗の detail に入れる', async (context) => {
  await verifies(context, 'PW-COMMON-21')
  await explains('対象のリポジトリの解決のテストです。`repo` を省略し、remote の URL から `owner/repo` を読み取れない場合に、その理由を失敗の `detail` に入れることを確認します。')
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ origin: '/srv/git/demo.git' }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, {}, repository))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: true, structured: { detail: 'could not read the repository from the URL of the Git remote origin' } })
  })
})

it.for([
  // eslint-disable-next-line unicorn/prefer-https -- remote の URL として http の形を読むことの確認
  { url: 'http://github.com/pecotcraft/pecot.git' },
  { url: 'https://github.com/pecotcraft/pecot.git' },
  { url: 'ssh://git@github.com:22/pecotcraft/pecot.git' },
  { url: 'git://github.com/pecotcraft/pecot.git' },
  { url: 'ftp://github.com/pecotcraft/pecot.git' },
  { url: 'ftps://github.com/pecotcraft/pecot.git' },
  { url: 'git@github.com:pecotcraft/pecot.git' },
  { url: 'gh-alias:pecotcraft/pecot.git' },
  { url: 'git@github.com:/pecotcraft/pecot.git' },
  { url: 'https://github.com/pecotcraft/pecot/' },
])('origin の URL が $url だと、pecotcraft/pecot を対象にする', async ({ url }, context) => {
  await verifies(context, 'PW-COMMON-23')
  await explains('git の `origin` の URL の形式のテストです。`https`・`ssh`・`git@github.com:` などの形式の場合に、いずれも `pecotcraft/pecot` を対象のリポジトリにすることを確認します。')
  const repository = givenStepSync('remote を持つリポジトリがある', () => repositoryWithRemotes({ origin: url }))
  const result = await whenStep('対象を決めるツールを動かす', () => call(TARGET, {}, repository))
  thenStepSync('結果の文が期待どおりになっている', () => {
    expect(result.text).toBe('pecotcraft/pecot (origin)')
  })
})

it('プロジェクトのルートを決められないと、その理由を示して失敗する', async (context) => {
  await verifies(context, 'PW-COMMON-14')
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

it.for([{ content: 'not json' }, { content: '{"host":"github.com"}' }])('読み込む設定ファイルの中身が $content だと、その理由を示して失敗する', async ({ content }, context) => {
  await verifies(context, 'PW-COMMON-15')
  await explains('設定ファイルの読み込みのテストです。中身が JSON でない場合と、必須の項目が存在しない場合に、`invalid config file` で始まる `detail` を持つ失敗を返すことを確認します。')
  const directory = givenStepSync('中身の誤った設定ファイルがある', () => {
    const directory = makeTemporaryDirectory('pecot-config-')
    writeTree(directory, { '.pecot/config/projects/broken.json': content, '.pecot/config/projects/.active': 'broken.json\n' })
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

it('ツールが捕まえなかった独自の例外が起きると、その文を失敗の detail に入れる', async (context) => {
  await verifies(context, 'PW-COMMON-16')
  await explains('ツールが捕まえなかった独自の例外（`AmbiguousRepositoryError`）のテストです。例外が起きた場合に、メッセージを失敗の `detail` に入れ、2 行目以降を字下げすることを確認します。')
  const root = givenStepSync('見本のツールがある', () => sample('root_show', () => {
    throw new AmbiguousRepositoryError('first line\nsecond line')
  }))
  const result = await whenStep('見本のツールを動かす', () => call(root))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: true, structured: { detail: 'first line\n  second line' } })
  })
})

it('ツールが捕まえなかった独自の例外が起きると、リポジトリが曖昧なときも kind が other の失敗を返す', async (context) => {
  await verifies(context, 'PW-COMMON-17')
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

it('ツールが進んだ後に失敗すると、isError・kind・detail と進んだ項目を最上位に入れて返す', async (context) => {
  await verifies(context, 'PW-COMMON-18')
  await explains('MCP のツールの失敗の結果のテストです。結果に項目を入れた後で止まった場合に、`isError` を `true` にし、`kind`・`detail` と進んだ項目を最上位に入れて返すことを確認します。')
  const moved = givenStepSync('進んだ後に止まる見本のツールがある', () => stopping('moved_show', ['boom']))
  const result = await whenStep('見本のツールを動かす', () => call(moved))
  thenStepSync('失敗の kind と detail が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: true })
    expect(result.structured).toEqual({ moved: [13], kind: 'other', detail: 'boom' })
  })
})

it('失敗の文が 2 つ以上あると、error の前置きを付けずに改行でつないで detail に入れる', async (context) => {
  await verifies(context, 'PW-COMMON-26')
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

it('成功して結果の行を出すと、片付けの行を除いた最初の行を content の最初の text にする', async (context) => {
  await verifies(context, 'PW-COMMON-29')
  await verifies(context, 'PW-COMMON-31')
  await explains('MCP の成功の応答のテストです。片付けの行の後に結果の行を出した場合に、結果の行が `content` の最初の text になり、最後の text が `structuredContent` と同じ JSON であることを確認します。')
  const lines = givenStepSync('結果の行を出す見本のツールがある', () => RESULT_LINES)
  const result = await whenStep('結果の行を出すツールを動かす', () => call(lines))
  thenStepSync('最初の text と構造化された結果が期待どおりになっている', () => {
    expect(result).toEqual({ isError: false, structured: {}, text: 'created: issue #1' })
  })
})

it('成功して結果の行を出さないと、標準出力の最初の空でない行を content の最初の text にする', async (context) => {
  await verifies(context, 'PW-COMMON-30')
  await explains('MCP の成功の応答のテストです。結果の行を出さず、先頭に空行と字下げのある標準出力だけを書いた場合に、最初の空でない行が `content` の最初の text になることを確認します。')
  const stdoutOnly = givenStepSync('標準出力だけに書く見本のツールがある', () => STDOUT_ONLY)
  const result = await whenStep('標準出力だけに書くツールを動かす', () => call(stdoutOnly))
  thenStepSync('最初の text が期待どおりになっている', () => {
    expect(result.text).toBe('first')
  })
})

// 動いた場所を結果の文に出す見本。作業ディレクトリと CLAUDE_PROJECT_DIR を出す
const WHERE = defineTool({
  name: 'where_show',
  title: 'Test tool',
  description: '動いた場所を出す',
  input: z.object({}),
  output: z.strictObject({}),
  run: async (_input, io) => {
    state.started += 1
    io.stdout(`${process.cwd()} ${process.env['CLAUDE_PROJECT_DIR'] ?? '-'}\n`)
    return await exitWith(0)
  },
})

async function callWith(options: Readonly<McpServerOptions>, arguments_: Readonly<Record<string, unknown>>): Promise<ToolOutcome> {
  state.started = 0
  return await step('サーバの options を変えて where_show を呼ぶ', async () => {
    const connected = await connectInMemory(createMcpServer([WHERE], options))
    try {
      return toolOutcomeOf(await connected.client.callTool({ name: WHERE.name, arguments: { ...arguments_ } }))
    }
    finally {
      await connected.close()
    }
  })
}

// git のリポと、その下のディレクトリ。比べる値は実体のパスにする
function repositoryWithSubdirectory(): { readonly root: string, readonly sub: string } {
  const repository = realpathSync(createGitRepository())
  const sub = path.join(repository, 'src')
  writeTree(repository, { 'src/.keep': '' })
  return { root: repository, sub }
}

it('directory を渡すと、呼び出しの間だけその Git リポジトリのルートを作業ディレクトリと CLAUDE_PROJECT_DIR にして動き、後で戻す', async (context) => {
  await verifies(context, 'PW-COMMON-33')
  await verifies(context, 'PW-COMMON-38')
  await explains('全ツールに共通の `directory` の入力のテストです。リポの下のディレクトリを相対パスで渡した場合に、リポのルートで動き、呼び出しの後で作業ディレクトリと環境変数が元に戻ることを確認します。')
  const { root, sub } = givenStepSync('下にディレクトリを持つリポジトリがある', () => repositoryWithSubdirectory())
  const before = givenStepSync('動かす前の作業ディレクトリと CLAUDE_PROJECT_DIR を控えてある', () => ({ cwd: process.cwd(), projectDirectory: process.env['CLAUDE_PROJECT_DIR'] }))
  const result = await whenStep('相対パスの directory で見本のツールを動かす', () => call(WHERE, { directory: path.relative(process.cwd(), sub) }))
  thenStepSync('動いた場所と戻った値が期待どおりになっている', () => {
    expect(result).toEqual({ isError: false, structured: {}, text: `${root} ${root}` })
    expect({ cwd: process.cwd(), projectDirectory: process.env['CLAUDE_PROJECT_DIR'] }).toEqual(before)
  })
})

it('directory を省くと、セッションのディレクトリで動く', async (context) => {
  await verifies(context, 'PW-COMMON-34')
  await explains('全ツールに共通の `directory` の入力のテストです。`directory` を省略した場合に、作業ディレクトリと `CLAUDE_PROJECT_DIR` を変えずに、セッションのディレクトリで動くことを確認します。')
  const tool = givenStepSync('動いた場所を出す見本のツールがある', () => WHERE)
  const result = await whenStep('directory を省いて見本のツールを動かす', () => call(tool))
  thenStepSync('動いた場所が期待どおりになっている', () => {
    expect(result.text).toBe(`${process.cwd()} ${process.env['CLAUDE_PROJECT_DIR'] ?? '-'}`)
  })
})

it.for([{ name: '無いパス' }, { name: 'ファイル' }])('directory が $name だと、ツールを動かさずに入力の誤りとして失敗する', async ({ name }, context) => {
  await verifies(context, 'PW-COMMON-35')
  await explains(`全ツールに共通の \`directory\` の入力の検証のテストです。\`directory\` に${name}を渡した場合に、ツールを動かさずに \`kind\` が \`invalid-input\` の失敗を返すことを確認します。`)
  const directory = givenStepSync(`${name}がある`, () => {
    const parent = makeTemporaryDirectory('pecot-directory-')
    const target = path.join(parent, 'target')
    if (name === 'ファイル') writeFileSync(target, '')
    return target
  })
  const result = await whenStep('見本のツールを動かす', () => call(WHERE, { directory }))
  thenStepSync('失敗の kind と detail、ツールの本体が動いていない', () => {
    expect(result).toMatchObject({ isError: true, structured: { kind: 'invalid-input' } })
    expect(result.structured['detail']).toMatch(/^invalid input: directory: /u)
    expect(state.started).toBe(0)
  })
})

it('directory が Git リポジトリの外だと、ツールを動かさずに kind が git-unresolved の失敗を返す', async (context) => {
  await verifies(context, 'PW-COMMON-36')
  await explains('全ツールに共通の `directory` の入力のテストです。Git リポジトリの外のディレクトリを渡した場合に、ツールを動かさずに `kind` が `git-unresolved` の失敗を返すことを確認します。')
  const directory = givenStepSync('git の外のディレクトリがある', () => realpathSync(outsideGit()))
  const result = await whenStep('見本のツールを動かす', () => call(WHERE, { directory }))
  thenStepSync('失敗の kind と detail、ツールの本体が動いていない', () => {
    expect(result).toMatchObject({ isError: true, structured: { kind: 'git-unresolved', detail: `directory ${directory} is not in a Git repository` } })
    expect(state.started).toBe(0)
  })
})

it('セッションのディレクトリが Git リポジトリの外で directory を省くと、directory を渡す案内を入れて失敗し、渡すと動く', async (context) => {
  await verifies(context, 'PW-COMMON-37')
  await explains('Git リポジトリの外のセッションで動くサーバのテストです。`directory` を省略した場合に、`directory` を渡す案内を持つ `session-directory-unresolved` の失敗を返し、渡した場合はそのリポで動くことを確認します。')
  const session = givenStepSync('git の外のセッションのディレクトリがある', () => outsideGit())
  const { root } = givenStepSync('リポジトリがある', () => repositoryWithSubdirectory())
  const options = givenStepSync('セッションのディレクトリとリポジトリの候補を持つサーバの options がある', () => ({ sessionDirectoryOutsideGit: session, repositoryCandidates: [{ directory: root, repository: 'owner/repoA' }] }))
  const omitted = await whenStep('directory を省いて呼ぶ', () => callWith(options, {}))
  const passed = await whenStep('directory を渡して呼ぶ', () => callWith(options, { directory: root }))
  thenStepSync('省いた呼び出しは案内を入れて失敗し、渡した呼び出しは動く', () => {
    expect(omitted).toMatchObject({ isError: true, structured: { kind: 'session-directory-unresolved', detail: `cannot determine the target repository: the session directory ${session} is not in a Git repository\n  Git repositories directly under ${session}: ${root} (owner/repoA)\n  call where_show with directory: <path of the target Git repository>` } })
    expect(passed).toMatchObject({ isError: false, text: `${root} ${root}` })
  })
})

it('セッションのディレクトリが Git リポジトリの外なら、instructions に directory の候補を並べる', async (context) => {
  await verifies(context, 'PW-COMMON-40')
  await explains('Git リポジトリの外のセッションで動くサーバのテストです。接続時の instructions に、直下の Git リポジトリのパスと remote の owner/name が含まれることを確認します。')
  const session = givenStepSync('git の外のセッションのディレクトリがある', () => outsideGit())
  const clone = givenStepSync('直下にリポジトリがある', () => {
    const directory = path.join(session, 'repoA')
    createGitRepository(undefined, directory)
    gitForTest(directory, ['remote', 'add', 'origin', 'git@github.com:owner/repoA.git'])
    return directory
  })
  const instructions = await whenStep('候補を集めたサーバへつなぎ、instructions を読む', async () => {
    const connected = await connectInMemory(createMcpServer([WHERE], { sessionDirectoryOutsideGit: session, repositoryCandidates: repositoryCandidates(session) }))
    try {
      return connected.client.getInstructions()
    }
    finally {
      await connected.close()
    }
  })
  thenStepSync('instructions が期待どおりになっている', () => {
    expect(instructions).toContain(`The session directory ${session} is not in a Git repository. Git repositories directly under ${session}: ${clone} (owner/repoA).`)
  })
})

it('サーバが起動時にセッションのディレクトリを決められなくても、directory に絶対パスを渡すと、そのリポで動く', async (context) => {
  await verifies(context, 'PW-COMMON-39')
  await explains('起動時に対象のリポを決められなかったサーバのテストです。`directory` に絶対パスを渡した場合に、起動時の理由で止まらず、そのリポのルートで動くことを確認します。')
  const { root } = givenStepSync('リポジトリがある', () => repositoryWithSubdirectory())
  const options = givenStepSync('起動時に対象のリポを決められなかったサーバの options がある', () => ({ unavailableReason: 'cannot determine the target repository: test' }))
  const result = await whenStep('directory に絶対パスを渡して呼ぶ', () => callWith(options, { directory: root }))
  thenStepSync('動いた場所が期待どおりになっている', () => {
    expect(result).toMatchObject({ isError: false, text: `${root} ${root}` })
  })
})
