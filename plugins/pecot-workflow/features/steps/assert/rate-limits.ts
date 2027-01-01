// GitHub の API のレート制限の残りを確認する step。GitHub は、304 の応答をレート制限の回数に数えない
import assert from 'node:assert/strict'

import { Then, type World } from '@cucumber/cucumber'

import { attachmentsOf, RUN } from './attachment-target.js'
import { stateOf } from './pr-tools.js'
import type { PrToolsState } from './pr-tools.js'

const NOT_MODIFIED = 304

// 完了を待つ間の 1 回の読み取りは、first に当てはまるパスの要求で始まる
function waitOf(world: World): { readonly github: NonNullable<PrToolsState['github']>, readonly first: (path: string) => boolean } {
  const attached = attachmentsOf(world).target?.github
  if (attached !== undefined) return { github: attached, first: path => path === RUN }
  const { github } = stateOf(world)
  if (github === undefined) throw new Error('GitHub のテストダブルがありません')
  return { github, first: path => path.endsWith('/timeline') }
}

Then('2 回目の読み取りの後のレート制限の残りが、1 回目の読み取りの後と同じになる', function (this: World) {
  const { github, first } = waitOf(this)
  const requests = github.requests()
  const starts = requests.map((request, index) => request.type === 'rest' && first(request.path) ? index : -1).filter(index => index !== -1)
  const [, second, third] = starts
  if (second === undefined || third === undefined) throw new Error(`読み取りが 3 回より少ない: ${String(starts.length)} 回`)
  const consumed = github.statuses().slice(second, third).filter(status => status !== NOT_MODIFIED)
  assert.deepEqual(consumed, [])
})

Then('前の読み取りから変わらない情報の読み取りで、レート制限の残りが減らない', function (this: World) {
  const reads = stateOf(this).readRelay?.reads() ?? []
  const bodies = new Map<string, string>()
  const repeated: string[] = []
  for (const { path, status, body } of reads) {
    if (status === NOT_MODIFIED) continue
    if (bodies.get(path) === body) repeated.push(path)
    bodies.set(path, body)
  }
  assert.deepEqual(repeated, [])
  assert.ok(reads.some(({ status }) => status === NOT_MODIFIED), `304 の応答が無い: ${reads.map(({ path, status }) => `${String(status)} ${path}`).join(' / ')}`)
})
