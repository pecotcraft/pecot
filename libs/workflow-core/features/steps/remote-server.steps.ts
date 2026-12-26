import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createTcpServer } from 'node:net'
import type { Server, Socket } from 'node:net'
import process from 'node:process'

import { After, Given, Then } from '@cucumber/cucumber'
import { z } from 'zod'

import { createRepository, git, sha } from './git.js'
import { portOf } from './github.js'
import { addLowerCommit, createStack } from './stack.js'
import { resultOf } from './tool.js'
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
  world.directories = [directory]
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

Given(literal('`origin` の `lower` に、手元に無い commit が 1 件追加されている'), function (this: CoreWorld) {
  const stack = createStack(this)
  this.trackedBefore = sha(stack.upper, 'origin/lower')
  addLowerCommit(stack)
  git(stack.lower, ['push', '-q', 'origin', 'lower'])
  // push が移動した追跡ブランチを、fetch の前の位置に戻す
  git(stack.lower, ['update-ref', 'refs/remotes/origin/lower', this.trackedBefore])
  assert.notEqual(this.trackedBefore, sha(stack.origin, 'refs/heads/lower'))
})

Given(literal('`origin` の URL が、ユーザー名とパスワードを要求する HTTP のサーバを指している'), async function (this: CoreWorld) {
  const server = createHttpServer((_request, response) => {
    response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' })
    response.end()
  })
  repositoryWithOrigin(this, await listen(server))
})

Given(literal('認証の情報を返す credential helper と、`GIT_ASKPASS` と、git の設定 `core.askPass` が設定されていない'), function (this: CoreWorld) {
  const [directory = ''] = this.directories
  assert.equal(process.env['GIT_ASKPASS'], undefined)
  const names = git(directory, ['config', '--list', '--name-only']).split('\n')
  assert.deepEqual(names.filter(name => name === 'core.askpass' || name.startsWith('credential.')), [])
})

Given(literal('`origin` の URL が、接続を受け付けた後に応答しないサーバを指している'), async function (this: CoreWorld) {
  repositoryWithOrigin(this, await listen(createTcpServer()))
})

Then(literal('追加された commit の SHA を返す'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: true, sha: sha(this.stack.origin, 'refs/heads/lower') })
})

Then(literal('手元の `origin/lower` の指す commit が、確認の前と一致する'), function (this: CoreWorld) {
  assert.equal(sha(this.stack.upper, 'origin/lower'), this.trackedBefore)
})

Then(literal('入力を待たずに、fetch が失敗する'), function (this: CoreWorld) {
  assert.partialDeepStrictEqual(resultOf(this), { succeeded: false })
  assert.ok(this.elapsed < 5000, `${String(this.elapsed)} ms`)
})

Then(/^git のエラーメッセージに `(.+)` が含まれる$/, function (this: CoreWorld, expected: string) {
  const { stderr } = z.looseObject({ stderr: z.string() }).parse(resultOf(this))
  assert.ok(stderr.includes(expected), stderr)
})

Then(literal('15 秒以内に、接続できないことを返す'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), { isReachable: false })
  assert.ok(this.elapsed < 15_000, `${String(this.elapsed)} ms`)
})
