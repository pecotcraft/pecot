import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import type { Server, Socket } from 'node:net'

import { After, Given, Then } from '@cucumber/cucumber'
import { z } from 'zod'

import { createRepository, git, sha } from './git.js'
import { portOf } from './github.js'
import { addLowerCommit, createStack } from './stack.js'
import { elapsedOf, resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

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

function repositoryWithOrigin(world: CoreWorld, url: string): void {
  const directory = createRepository(world.temporaryDirectory())
  git(directory, ['remote', 'add', 'origin', url])
  world.directory = directory
}

const failedCommand = z.looseObject({ stderr: z.string() })

function stderrOf(world: CoreWorld): string {
  return failedCommand.parse(resultOf(world)).stderr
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

Given(literal('remote の親ブランチに、手元に無いコミットが 1 件追加されている'), function (this: CoreWorld) {
  const stack = createStack(this)
  this.trackedBefore = sha(stack.upper, 'origin/lower')
  addLowerCommit(stack)
  git(stack.lower, ['push', '-q', 'origin', 'lower'])
  // push が移動した追跡ブランチを、fetch の前の位置に戻す
  git(stack.lower, ['update-ref', 'refs/remotes/origin/lower', this.trackedBefore])
  assert.notEqual(this.trackedBefore, sha(stack.origin, 'refs/heads/lower'))
})

Given(literal('remote が、ユーザー名とパスワードを要求する'), async function (this: CoreWorld) {
  const server = createHttpServer((_request, response) => {
    response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' })
    response.end()
  })
  repositoryWithOrigin(this, await listen(server))
})

Given(literal('git に、認証の情報を取得する方法が設定されていない'), function (this: CoreWorld) {
  // GIT_ASKPASS など、GIT_ で始まる環境変数は、world.ts の Before が削除している
  const names = git(this.workingDirectory, ['config', '--list', '--name-only']).split('\n')
  assert.deepEqual(names.filter(name => name === 'core.askpass' || name.startsWith('credential.')), [])
})

Given(literal('remote が、接続を受け付けた後に応答しない'), async function (this: CoreWorld) {
  repositoryWithOrigin(this, await listen(createTcpServer()))
})

Then(literal('追加されたコミットの SHA が返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: true, sha: sha(this.stack.origin, 'refs/heads/lower') })
})

Then(literal('手元の追跡ブランチの指すコミットが、確認の前と一致する'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'origin/lower'), this.trackedBefore)
})

Then(literal('入力を待たずに、fetch が失敗する'), function (this: CoreWorld) {
  assert.partialDeepStrictEqual(resultOf(this), { succeeded: false })
  assert.ok(elapsedOf(this) < 5000, `${String(elapsedOf(this))} ms`)
})

Then(literal('git のエラーメッセージに、remote の名前が含まれる'), function (this: CoreWorld) {
  assert.ok(stderrOf(this).includes(this.remote), stderrOf(this))
})

Then(literal('git のエラーメッセージに、端末での入力を無効にしている説明が含まれる'), function (this: CoreWorld) {
  assert.ok(stderrOf(this).includes('terminal prompts disabled'), stderrOf(this))
})

Then(literal('10 秒から 15 秒の間に、remote に接続できないことが返る'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: false })
  const elapsed = elapsedOf(this)
  assert.ok(elapsed >= 10_000 && elapsed < 15_000, `${String(elapsed)} ms`)
})
