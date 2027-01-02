/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// remote の応答を待つ git の実行中の、サーバの応答と終了。git はテストダブルに替える。実物の git は features/pw-all-reliability.feature のシナリオが見る
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PassThrough } from 'node:stream'

import type { Client } from '@modelcontextprotocol/client'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setChildStdin } from '@pecot/workflow-core/infra/child-stdin.js'
import { killRunningProcesses } from '@pecot/workflow-core/infra/process-run.js'
import { settledOf } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { shellQuote } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { installFakeGit, repositoryReads } from '../../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { FakeGit } from '../../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { makeTemporaryDirectory, writeTree } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { connectInMemory, toolOutcomeOf } from '../../../tests/_helpers/mcp-client.js'
import { givenStep, thenStep, whenStep } from '../../../tests/_helpers/step.js'
import { HOST, OWNER, projectConfigFiles, REPOSITORY } from '../../../tests/_helpers/workspace.js'
import { runMcpServe } from '../serve.js'
import { createMcpServer } from '../server.js'

testFeature('PW-ALL-RELIABILITY')

useIsolatedEnvironment()

const BRANCH = 'feat/demo/12'
const LOWER = 'feat/demo/11'
const LOWER_SHA = '1'.repeat(40)
const BASE_FILE = '.pecot/state/.pecot-base'
const BASE_RECORD = `${LOWER} ${LOWER_SHA} ${OWNER}/${REPOSITORY}#11\n`

const leftovers: number[] = []
const initialDirectory = process.cwd()

afterEach(async () => {
  // 中断した呼び出しは、作業ディレクトリを元に戻してから終わる。次のテストと一時ディレクトリの削除は、それを待つ
  await vi.waitFor(() => {
    if (process.cwd() !== initialDirectory) throw new Error('作業ディレクトリが元に戻っていない')
  }, { timeout: 4000, interval: 20 })
  setChildStdin('inherit')
  for (const pid of leftovers.splice(0)) {
    if (isRunning(pid)) process.kill(pid, 'SIGKILL')
  }
})

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
  }
  catch {
    return false
  }
  // 終了した後に、親の回収を待っているプロセス
  const stat = `/proc/${String(pid)}/stat`
  return !existsSync(stat) || !readFileSync(stat, 'utf8').includes(') Z ')
}

interface Repository {
  readonly directory: string
  readonly git: FakeGit
  /**
  git fetch のプロセスと、その子プロセスの pid を、起動するまで待って返す
  */
  readonly waitingPids: () => Promise<readonly number[]>
}

// スタックしたブランチの作業リポ。git fetch だけが、応答を返さずに待ち続ける
function repositoryWithSilentRemote(): Repository {
  const root = makeTemporaryDirectory('pecot-waiting-git-')
  const [directory, bin, answering] = [path.join(root, 'repository'), path.join(root, 'bin'), path.join(root, 'answering')]
  for (const created of [path.join(directory, '.git'), bin, answering]) mkdirSync(created, { recursive: true })
  writeTree(directory, { ...projectConfigFiles(), [BASE_FILE]: BASE_RECORD })
  const git = installFakeGit(answering)
  git.respond(directory, repositoryReads(directory, { branch: BRANCH, remotes: { origin: `git@${HOST}:${OWNER}/${REPOSITORY}.git` } }))
  git.respond(directory, {
    'rev-parse --git-path rebase-merge --git-path rebase-apply': { stdout: '.git/rebase-merge\n.git/rebase-apply\n', isOptional: true },
    'status --porcelain --untracked-files=no': { isOptional: true },
  })
  const pids = path.join(root, 'pids')
  const executable = path.join(bin, 'git')
  writeFileSync(executable, `#!/bin/sh
if [ "$1" = fetch ]; then
  sleep 300 &
  echo "$$ $!" > ${shellQuote(pids)}
  wait
fi
exec ${shellQuote(path.join(answering, 'git'))} "$@"
`)
  chmodSync(executable, 0o755)
  setEnvironment({ PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`, CLAUDE_PROJECT_DIR: directory })
  return {
    directory,
    git,
    waitingPids: async () => {
      await expect.poll(() => existsSync(pids) && readFileSync(pids, 'utf8').endsWith('\n'), { timeout: 4000, interval: 20 }).toBe(true)
      const found = readFileSync(pids, 'utf8').trim().split(' ').map(Number)
      leftovers.push(...found)
      return found
    },
  }
}

interface Waiting {
  readonly repository: Repository
  readonly client: Client
  readonly close: () => Promise<void>
  readonly controller: AbortController
  readonly settled: ReturnType<typeof settledOf<unknown>>
  readonly pids: readonly number[]
}

async function callWaitingForFetch(): Promise<Waiting> {
  const repository = repositoryWithSilentRemote()
  const { client, close } = await connectInMemory(createMcpServer())
  const controller = new AbortController()
  const settled = settledOf<unknown>(async () => await client.callTool({ name: 'pr_restack', arguments: { directory: repository.directory } }, { signal: controller.signal }))
  return { repository, client, close, controller, settled, pids: await repository.waitingPids() }
}

describe('remote の応答を待つ git の実行中', () => {
  it('ping を受け取ると、git の終了を待たずに応答する', async () => {
    await explains('サーバの応答のテストです。`pr_restack` が、応答しない remote への `git fetch` の終了を待つ間に ping を送った場合に、git の実行中のまま応答することを確認します。')
    const waiting = await givenStep('pr_restack が git fetch の終了を待っている', callWaitingForFetch)
    const answered = await whenStep('同じ接続で ping を送る', async () => await settledOf(async () => await waiting.client.ping({ timeout: 2000 })))
    await thenStep('git の実行中に応答する', async () => {
      expect(answered.threw).toBe(false)
      expect(waiting.pids.map(pid => isRunning(pid))).toEqual([true, true])
      waiting.controller.abort('end of the test')
      await waiting.settled
      await waiting.close()
    })
  })

  it('呼び出しをキャンセルすると、git のプロセスと子プロセスを終了させ、状態のファイルを変更せず、次の呼び出しに応答する', async () => {
    await explains('呼び出しのキャンセルのテストです。`git fetch` の実行中に `pr_restack` をキャンセルした場合に、git と子プロセスが終了し、ブランチと `.pecot-base` を変更しないことを確認します。同じ接続の次の呼び出しは、結果を返します。')
    const waiting = await givenStep('pr_restack が git fetch の終了を待っている', callWaitingForFetch)
    const cancelled = await whenStep('呼び出しをキャンセルする', async () => {
      waiting.controller.abort('cancelled by the test')
      return await waiting.settled
    })
    await thenStep('git と子プロセスが終了し、次の呼び出しに応答する', async () => {
      expect(cancelled.threw).toBe(true)
      await expect.poll(() => waiting.pids.map(pid => isRunning(pid)), { timeout: 2000, interval: 20 }).toEqual([false, false])
      expect(readFileSync(path.join(waiting.repository.directory, BASE_FILE), 'utf8')).toBe(BASE_RECORD)
      const commands = new Set(waiting.repository.git.calls().map(call => call.arguments[0]))
      expect(['push', 'rebase', 'reset', 'update-ref'].filter(command => commands.has(command))).toEqual([])
      const next = await waiting.client.callTool({ name: 'session_show', arguments: { directory: waiting.repository.directory } })
      expect(toolOutcomeOf(next).isError).toBe(false)
      await waiting.close()
    })
  })

  it('ホストが接続を閉じると、git のプロセスと子プロセスを終了させる', async () => {
    await explains('サーバの終了のテストです。`pr_restack` が `git fetch` の終了を待つ間に標準入力が閉じた場合に、git と子プロセスが終了し、残らないことを確認します。')
    const { stdin, pids } = await givenStep('stdio で接続したサーバで、pr_restack が git fetch の終了を待っている', async () => {
      const repository = repositoryWithSilentRemote()
      const [input, output] = [new PassThrough(), new PassThrough()]
      runMcpServe({
        createServer: options => createMcpServer(undefined, options),
        createTransport: (source, target) => new StdioServerTransport(source, target),
        installStdoutGuard: () => output,
        stdin: input,
        stderr: { write: () => true },
        environment: {},
        cwd: () => repository.directory,
        changeDirectory: vi.fn(),
        onShutdown: [killRunningProcesses],
        signals: { on: vi.fn(), exit: vi.fn() },
      })
      const send = (message: Readonly<Record<string, unknown>>): void => {
        input.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
      }
      const initialized = new Promise((resolve) => {
        output.once('data', resolve)
      })
      send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'raw', version: '0' } } })
      await initialized
      send({ method: 'notifications/initialized' })
      send({ id: 2, method: 'tools/call', params: { name: 'pr_restack', arguments: { directory: repository.directory } } })
      return { stdin: input, pids: await repository.waitingPids() }
    })
    await whenStep('標準入力を閉じる', async () => {
      stdin.end()
      await Promise.resolve()
    })
    await thenStep('git と子プロセスが終了する', async () => {
      await expect.poll(() => pids.map(pid => isRunning(pid)), { timeout: 2000, interval: 20 }).toEqual([false, false])
    })
  })
})
