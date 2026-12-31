// 本文のテンプレートの resource の読み取りと確認
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
import assert from 'node:assert/strict'

import { Given, Then, When, type World } from '@cucumber/cucumber'

import { readTextFile } from '../../../../../libs/workflow-core/src/infra/text-file.js'
import { templateFile } from '../../../cli/src/infra/template-store.js'

import { connect, projectDirectory } from './common-tools-world.js'

const TASK_URI = 'pecot-template://issue/task'

const RECEIVED = new WeakMap<World, unknown>()

Given('エージェントが、pecot-workflow に接続している', async function (this: World) {
  projectDirectory(this)
  await connect(this)
})

When('エージェントが、Task の Issue のテンプレートを要求する', async function (this: World) {
  const client = await connect(this)
  const { contents } = await client.readResource({ uri: TASK_URI })
  RECEIVED.set(this, contents)
})

// 見出しも、読者・書き方・記入例も、配布するファイルの内容なので、語を照合せずに全文を比べる
Then(/^(?:Goal と Acceptance の見出し|本文の読者、書き方、記入例)が返る$/u, function (this: World) {
  assert.deepEqual(RECEIVED.get(this), [{ uri: TASK_URI, mimeType: 'text/markdown', text: readTextFile(templateFile('issue', 'task')) }])
})
