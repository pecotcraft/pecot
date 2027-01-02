import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import type { Server, Socket } from 'node:net'

import { After, Given, Then } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'
import { z } from 'zod'

import { createRepository, git, sha } from './git.js'
import { portOf } from './github.js'
import { addLowerCommit, createStack } from './stack.js'
import { elapsedOf, resultOf } from './tool.js'
import { coreOf, literal } from './state.js'
import type { CoreState } from './state.js'

const servers = new Set<Server>()
const sockets = new Set<Socket>()

async function listen(server: Server): Promise<string> {
  servers.add(server)
  server.on('connection', (socket: Socket) => {
    sockets.add(socket)
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  return `http://127.0.0.1:${String(portOf(server))}/repo.git`
}

function repositoryWithOrigin(core: CoreState, url: string): void {
  const directory = createRepository(core.temporaryDirectory())
  git(directory, ['remote', 'add', 'origin', url])
  core.directory = directory
}

const failedCommand = z.looseObject({ stderr: z.string() })

function stderrOf(core: CoreState): string {
  return failedCommand.parse(resultOf(core)).stderr
}

After(async () => {
  // 応答しないサーバは、接続を切断しないと close が完了しない
  for (const socket of sockets) socket.destroy()
  sockets.clear()
  for (const server of servers) {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  }
  servers.clear()
})

Given(literal('remote の親ブランチに、手元に無いコミットが 1 件追加されている'), function (this: World) {
  const core = coreOf(this)
  const stack = createStack(core)
  core.trackedBefore = sha(stack.upper, 'origin/lower')
  addLowerCommit(stack)
  git(stack.lower, ['push', '-q', 'origin', 'lower'])
  // push が移動した追跡ブランチを、fetch の前の位置に戻す
  git(stack.lower, ['update-ref', 'refs/remotes/origin/lower', core.trackedBefore])
  assert.notEqual(core.trackedBefore, sha(stack.origin, 'refs/heads/lower'))
})

Given(literal('remote が、ユーザー名とパスワードを要求する'), async function (this: World) {
  const core = coreOf(this)
  const server = createHttpServer((_request, response) => {
    response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' })
    response.end()
  })
  repositoryWithOrigin(core, await listen(server))
})

Given(literal('git に、認証の情報を取得する方法が設定されていない'), function (this: World) {
  const core = coreOf(this)
  // GIT_ASKPASS など、GIT_ で始まる環境変数は、core.ts の Before が削除している
  const names = git(core.workingDirectory, ['config', '--list', '--name-only']).split('\n')
  assert.deepEqual(names.filter(name => name === 'core.askpass' || name.startsWith('credential.')), [])
})

Given(literal('remote が、接続を受け付けた後に応答しない'), async function (this: World) {
  const core = coreOf(this)
  repositoryWithOrigin(core, await listen(createTcpServer()))
})

Then(literal('追加されたコミットの SHA が返る'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), { isReachable: true, sha: sha(core.stack.origin, 'refs/heads/lower') })
})

Then(literal('手元の追跡ブランチの指すコミットが、確認の前と一致する'), function (this: World) {
  const core = coreOf(this)
  assert.equal(sha(core.stack.upper, 'origin/lower'), core.trackedBefore)
})

Then(literal('入力を待たずに、fetch が失敗する'), function (this: World) {
  const core = coreOf(this)
  assert.partialDeepStrictEqual(resultOf(core), { succeeded: false })
  assert.ok(elapsedOf(core) < 5000, `${String(elapsedOf(core))} ms`)
})

Then(literal('git のエラーメッセージに、remote の名前が含まれる'), function (this: World) {
  const core = coreOf(this)
  assert.ok(stderrOf(core).includes(core.remote), stderrOf(core))
})

Then(literal('git のエラーメッセージに、端末での入力を無効にしている説明が含まれる'), function (this: World) {
  const core = coreOf(this)
  assert.ok(stderrOf(core).includes('terminal prompts disabled'), stderrOf(core))
})

Then(literal('10 秒から 15 秒の間に、remote に接続できないことが返る'), function (this: World) {
  const core = coreOf(this)
  assert.deepEqual(resultOf(core), { isReachable: false })
  const elapsed = elapsedOf(core)
  assert.ok(elapsed >= 10_000 && elapsed < 15_000, `${String(elapsed)} ms`)
})
