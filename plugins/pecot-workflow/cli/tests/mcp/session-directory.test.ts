// MCP のサーバが、プラグインの root で起動されても、セッションのディレクトリのリポを対象にすることを、実際に stdio でサーバを起動して確かめる。
// session_show は directory を "." にして、サーバの cwd を見る。GitHub は呼ばない（ブランチ名の末尾に番号が無く、作業中の Issue が無い）。
import path from 'node:path'

import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { describe, expect, it } from 'vitest'

import { createGitRepository, gitForTest } from '../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { makeTemporaryDirectory, writeTree } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { AttachingClient } from '../_helpers/attaching-client.js'
import { toolOutcomeOf } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'
import { builtServer, builtServerProblem } from '../parity/built-server.js'
import { runScenario } from '../parity/run.js'
import type { Outcome } from '../parity/run.js'
import { readScenario } from '../parity/scenario.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

const TEST_TIMEOUT_MS = 30_000
const REASON = 'cannot determine the target repository: the server was started in the plugin directory'

function repositoryWithRemote(name: string): string {
  const directory = createGitRepository()
  gitForTest(directory, ['remote', 'add', 'origin', `git@github.com:acme/${name}.git`])
  return directory
}

// cwd をプラグインの root（別の remote を持つ git リポ）にして起動する。空文字の環境変数は無いものとして扱われる
function repositoryWithBoard(name: string, number: number): string {
  const directory = repositoryWithRemote(name)
  writeTree(directory, {
    [`.pecot/config/projects/github.com_acme_${String(number)}.json`]: JSON.stringify({ host: 'github.com', owner: 'acme', project: { number, id: 'PVT_test', fields: {} }, repositories: [{ owner: 'acme', name }] }),
    '.pecot/config/projects/.active': `github.com_acme_${String(number)}.json\n`,
  })
  return directory
}

async function statusFrom(pluginRoot: string, environment: Readonly<Record<string, string>>): Promise<Outcome> {
  const base = readScenario('session-show-ok-no-issue')
  const variables = { CLAUDE_PLUGIN_ROOT: pluginRoot, CLAUDE_PROJECT_DIR: '', COPILOT_SESSION_CWD: '', COPILOT_PLUGIN_ROOT: '', PLUGIN_ROOT: '', ...environment }
  return await runScenario({ ...base, setup: { ...base.setup, cwd: pluginRoot, env: variables } }, builtServer)
}

describe('MCP のサーバのセッションのディレクトリ', () => {
  it('MCP のサーバがビルドされている場合は、ビルドの問題を報告しない', async () => {
    await explains('ビルド済みの MCP のサーバ（`dist/main.js`）が存在するかを確認するテストです。ビルドに関する問題が報告されないことを確認します。')
    const inspect = givenStepSync('ビルド済みの MCP のサーバを調べる手段がある', () => builtServerProblem)
    const problem = whenStepSync('ビルドの問題を調べる', () => inspect())
    thenStepSync('ビルドの問題が報告されない', () => {
      expect(problem).toBeUndefined()
    })
  })

  it('プラグインの root で起動され、COPILOT_SESSION_CWD があれば、そのリポを対象にする', { timeout: TEST_TIMEOUT_MS }, async () => {
    await explains('プラグインの root で起動した MCP のサーバが、対象のリポジトリを決める方法のテストです。`COPILOT_SESSION_CWD` を指定した場合に、そのディレクトリのリポジトリ（`acme/session-repo`）を対象にすることを確認します。')
    const { pluginRoot, session } = givenStepSync('プラグインの root と、セッションのリポがある', () => ({ pluginRoot: repositoryWithRemote('plugin-root'), session: repositoryWithRemote('session-repo') }))
    const outcome = await whenStep('COPILOT_SESSION_CWD を指定してサーバを起動する', async () => await statusFrom(pluginRoot, { COPILOT_SESSION_CWD: session }))
    thenStepSync('セッションのリポが対象になる', () => {
      expect(outcome.spawnError).toBeUndefined()
      expect(outcome.golden).toMatchObject({ isError: false, stderr: '', structuredContent: { repository: 'acme/session-repo' } })
    })
  })

  it('COPILOT_SESSION_CWD が無くても、CLAUDE_PROJECT_DIR があれば、そのリポを対象にする', { timeout: TEST_TIMEOUT_MS }, async () => {
    await explains('プラグインの root で起動した MCP のサーバが、対象のリポジトリを決める方法のテストです。`COPILOT_SESSION_CWD` を指定せず、`CLAUDE_PROJECT_DIR` を指定した場合に、そのリポジトリ（`acme/project-repo`）を対象にすることを確認します。')
    const { pluginRoot, project } = givenStepSync('プラグインの root と、CLAUDE_PROJECT_DIR のリポがある', () => ({ pluginRoot: repositoryWithRemote('plugin-root'), project: repositoryWithRemote('project-repo') }))
    const outcome = await whenStep('CLAUDE_PROJECT_DIR を指定してサーバを起動する', async () => await statusFrom(pluginRoot, { CLAUDE_PROJECT_DIR: project }))
    thenStepSync('CLAUDE_PROJECT_DIR のリポが対象になる', () => {
      expect(outcome.spawnError).toBeUndefined()
      expect(outcome.golden).toMatchObject({ isError: false, stderr: '', structuredContent: { repository: 'acme/project-repo' } })
    })
  })

  it('どちらの環境変数も指定しなければ、プラグインの root のリポを使わず、理由を失敗で返す', { timeout: TEST_TIMEOUT_MS }, async () => {
    await explains('プラグインの root で起動し、どちらの環境変数も指定しない場合のテストです。プラグインの root のリポジトリを対象にせず、理由と対処を示す失敗の結果を返すことを確認します。')
    const pluginRoot = givenStepSync('プラグインの root のリポがある', () => repositoryWithRemote('plugin-root'))
    const outcome = await whenStep('環境変数を指定せずにサーバを起動する', async () => await statusFrom(pluginRoot, {}))
    thenStepSync('理由を示す失敗になる', () => {
      expect(outcome.spawnError).toBeUndefined()
      expect(outcome.golden).toMatchObject({ isError: true, structuredContent: { kind: 'session-directory-unresolved' } })
      expect(outcome.golden?.structuredContent['detail']).toContain(`${REASON} (`)
      expect(outcome.golden?.structuredContent['detail']).toContain('upgrade GitHub Copilot CLI to 1.0.106 or later')
    })
  })

  it('Copilot CLI の起動で COPILOT_SESSION_CWD が無ければ、継いだ CLAUDE_PROJECT_DIR のリポを使わず、理由を失敗で返す', { timeout: TEST_TIMEOUT_MS }, async () => {
    await explains('Copilot CLI から起動し、`COPILOT_SESSION_CWD` を指定しない場合のテストです。継承した `CLAUDE_PROJECT_DIR` のリポジトリを対象にせず、理由を示す失敗の結果を返すことを確認します。')
    const { pluginRoot, inherited } = givenStepSync('プラグインの root と、継いだ CLAUDE_PROJECT_DIR のリポがある', () => ({ pluginRoot: repositoryWithRemote('plugin-root'), inherited: repositoryWithRemote('inherited-repo') }))
    const outcome = await whenStep('Copilot CLI の起動でサーバを起動する', async () => await statusFrom(pluginRoot, { COPILOT_PLUGIN_ROOT: pluginRoot, CLAUDE_PROJECT_DIR: inherited }))
    thenStepSync('継いだリポを使わず、理由を示す失敗になる', () => {
      expect(outcome.spawnError).toBeUndefined()
      expect(outcome.golden).toMatchObject({ isError: true, structuredContent: { kind: 'session-directory-unresolved' } })
      expect(outcome.golden?.structuredContent['detail']).toContain(`${REASON} (`)
      expect(JSON.stringify(outcome.golden?.structuredContent)).not.toContain('inherited-repo')
    })
  })

  it.for([
    { label: '別のリポ', inGit: true },
    { label: 'Git の外のディレクトリ', inGit: false },
  ])('Copilot CLI の起動で、継いだ CLAUDE_PROJECT_DIR が$label でも、directory を省いた呼び出しは COPILOT_SESSION_CWD のリポで動く', { timeout: TEST_TIMEOUT_MS }, async ({ inGit }, context) => {
    await verifies(context, 'PW-COMMON-41')
    await explains('Copilot CLI から起動し、シェルから継いだ `CLAUDE_PROJECT_DIR` を持つ MCP のサーバのテストです。`directory` を省いて `project_list` を呼んだ場合に、`COPILOT_SESSION_CWD` のリポジトリのボードを返すことを確認します。')
    const { pluginRoot, session, inherited } = givenStepSync('プラグインの root と、セッションのリポと、継いだディレクトリがある', () => ({
      pluginRoot: repositoryWithRemote('plugin-root'),
      session: repositoryWithBoard('session-repo', 1),
      inherited: inGit ? repositoryWithBoard('inherited-repo', 2) : makeTemporaryDirectory('pecot-nogit-'),
    }))
    const environment = {
      PATH: process.env['PATH'] ?? '/usr/bin:/bin',
      HOME: makeTemporaryDirectory(),
      CLAUDE_PLUGIN_ROOT: pluginRoot,
      COPILOT_PLUGIN_ROOT: pluginRoot,
      COPILOT_SESSION_CWD: session,
      CLAUDE_PROJECT_DIR: inherited,
      GIT_CEILING_DIRECTORIES: path.dirname(inherited),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    }
    const client = new AttachingClient({ name: 'test-client', version: '0.0.0' })
    await givenStep('サーバを起動して接続している', async () => {
      await client.connect(new StdioClientTransport({ command: builtServer.command, args: [...builtServer.args], env: environment, cwd: pluginRoot, stderr: 'ignore' }))
    })
    let outcome: ToolOutcome
    try {
      outcome = await whenStep('project_list ツールを directory なしで呼び出す', async () => toolOutcomeOf(await client.callTool({ name: 'project_list', arguments: {} })))
    }
    finally {
      await client.close()
    }
    thenStepSync('セッションのリポのボードが返る', () => {
      expect(outcome.structured).toEqual({ projects: [{ name: 'github.com_acme_1', active: true }] })
    })
  })

  it('COPILOT_SESSION_CWD が実在しなければ、理由を失敗で返す', { timeout: TEST_TIMEOUT_MS }, async () => {
    await explains('`COPILOT_SESSION_CWD` に存在しないディレクトリを指定した場合に、使用できないディレクトリであることを示す失敗の結果を返すことを確認します。')
    const pluginRoot = givenStepSync('プラグインの root のリポがある', () => repositoryWithRemote('plugin-root'))
    const missing = `${pluginRoot}/missing`
    const outcome = await whenStep('存在しないディレクトリを指定してサーバを起動する', async () => await statusFrom(pluginRoot, { COPILOT_SESSION_CWD: missing }))
    thenStepSync('理由を示す失敗になる', () => {
      expect(outcome.spawnError).toBeUndefined()
      expect(outcome.golden).toMatchObject({
        isError: true,
        structuredContent: { kind: 'session-directory-unresolved', detail: `cannot determine the target repository: COPILOT_SESSION_CWD is not a usable directory: ${missing}\n  call session_show with directory: <absolute path of the target Git repository>` },
      })
    })
  })

  it('git の外のセッションで起動すると、directory を渡した呼び出しはそのリポの設定を読み、渡さない呼び出しは理由を返す', { timeout: TEST_TIMEOUT_MS }, async () => {
    await explains('git の作業ツリーの外のディレクトリを cwd と `CLAUDE_PROJECT_DIR` にして起動した MCP のサーバのテストです。直下の 2 つの clone を `directory` に渡すと、それぞれのリポジトリの設定を読むことを確認します。渡さないと、直下の clone の候補と案内を持つ `session-directory-unresolved` の失敗を返します。')
    const session = givenStepSync('git の外のセッションのディレクトリと、直下の 2 つの clone がある', () => {
      const session = makeTemporaryDirectory('pecot-nogit-')
      const clones: readonly { readonly name: string, readonly number: number }[] = [{ name: 'alpha', number: 1 }, { name: 'beta', number: 2 }]
      for (const { name, number } of clones) {
        const clone = createGitRepository(undefined, path.join(session, name))
        gitForTest(clone, ['remote', 'add', 'origin', `git@github.com:acme/${name}.git`])
        writeTree(clone, {
          [`.pecot/config/projects/github.com_acme_${String(number)}.json`]: JSON.stringify({ host: 'github.com', owner: 'acme', project: { number, id: 'PVT_test', fields: {} }, repositories: [{ owner: 'acme', name }] }),
          '.pecot/config/projects/.active': `github.com_acme_${String(number)}.json\n`,
        })
      }
      return session
    })
    const environment = {
      PATH: process.env['PATH'] ?? '/usr/bin:/bin',
      HOME: makeTemporaryDirectory(),
      CLAUDE_PROJECT_DIR: session,
      GIT_CEILING_DIRECTORIES: path.dirname(session),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    }
    const client = new AttachingClient({ name: 'test-client', version: '0.0.0' })
    await givenStep('サーバを起動して接続している', async () => {
      await client.connect(new StdioClientTransport({ command: builtServer.command, args: [...builtServer.args], env: environment, cwd: session, stderr: 'ignore' }))
    })
    const outcomes: ToolOutcome[] = []
    try {
      await whenStep('directory に alpha・beta を渡した場合と、渡さない場合で project_list ツールを呼び出す', async () => {
        for (const arguments_ of [{ directory: path.join(session, 'alpha') }, { directory: 'beta' }, {}]) {
          outcomes.push(toolOutcomeOf(await client.callTool({ name: 'project_list', arguments: arguments_ })))
        }
      })
    }
    finally {
      await client.close()
    }
    thenStepSync('渡した clone のボードが返り、渡さない場合は候補と案内を持つ失敗が返る', () => {
      expect(outcomes.map(outcome => outcome.structured)).toEqual([
        { projects: [{ name: 'github.com_acme_1', active: true }] },
        { projects: [{ name: 'github.com_acme_2', active: true }] },
        { kind: 'session-directory-unresolved', detail: `cannot determine the target repository: the session directory ${session} is not in a Git repository\n  Git repositories directly under ${session}: ${path.join(session, 'alpha')} (acme/alpha), ${path.join(session, 'beta')} (acme/beta)\n  call project_list with directory: <path of the target Git repository>` },
      ])
    })
  })
})
