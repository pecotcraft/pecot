/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { awscliCalls, callLines, callsOf, fakeOf, installFakeAws, installFakeOutput, lastCallOf, removeAws, resultOf, sessionOf, structuredOf, textsOf } from './session.js'

export const LIMIT_BYTES = 256 * 1024
const LARGE_OUTPUT = `{"Functions":["${'x'.repeat(LIMIT_BYTES)}"]}`
const ACCESS_KEY_IDS = ['AKIAIOSFODNN7EXAMPLE', 'ASIAIOSFODNN7EXAMPLE']
const REDACTED = '[redacted]'
const SECRET_VALUES = ['wJalrXUtnFEMIEXAMPLEKEY', 'IQoJb3JpZ2luX2VjEXAMPLETOKEN', 'FwoGZXIvYXdzEXAMPLEHEADER']
const [SECRET_KEY, SESSION_TOKEN, SECURITY_TOKEN] = SECRET_VALUES
const [LONG_TERM_KEY_ID] = ACCESS_KEY_IDS

function lastStructured(world: AssertWorld): Readonly<Record<string, unknown>> {
  return structuredOf(lastCallOf(sessionOf(world)))
}

Given('awscli の標準エラーの出力に、`aws_secret_access_key=`・`aws_session_token=`・`x-amz-security-token:` の値がある', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), {
    stderr: [
      `aws_secret_access_key=${String(SECRET_KEY)}`,
      `aws_session_token=${String(SESSION_TOKEN)}`,
      `x-amz-security-token: ${String(SECURITY_TOKEN)}`,
      `access key ${String(LONG_TERM_KEY_ID)}`,
    ].join('\n'),
    exitCode: 255,
  })
})

Given('同じ出力に、`AKIA` で始まるアクセスキー ID がある', function (this: AssertWorld) {
  const { FAKE_AWS_FIXTURE_DIR: directory = '' } = fakeOf(sessionOf(this)).env
  const stderr = readFileSync(path.join(directory, 'generated.stderr'), 'utf8')
  assert.ok(stderr.includes(String(LONG_TERM_KEY_ID)), stderr)
})

Given('awscli の `s3 ls` が、`AKIAIOSFODNN7EXAMPLE` と `ASIAIOSFODNN7EXAMPLE` を含む行を出力する', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: ACCESS_KEY_IDS.map(id => `2026-09-01 00:00:00 bucket-${id}\n`).join('') })
})

Given('awscli の `lambda list-functions` が、256 KiB を超える出力を返す', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: LARGE_OUTPUT })
})

Given('PATH に `aws` が無い', function (this: AssertWorld) {
  removeAws(sessionOf(this))
})

Given('PATH の `aws` の版が、2.15.0 になっている', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { version: 'aws-cli/2.15.0 Python/3.14.6 Linux/7.0.0' })
})

When('クライアントが、`aws_lambda_get_function_configuration` を、`function_name` に制御文字 U+0001 を含む値で呼び出す', async function (this: AssertWorld, block: string) {
  await callLines(sessionOf(this), block)
})

Then('どの結果も isError が true で、kind が invalid-input になり、detail が `\'-\'` を含む', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) {
    assert.equal(resultOf(call).isError, true)
    assert.equal(structuredOf(call)['kind'], 'invalid-input')
    assert.match(String(structuredOf(call)['detail']), /'-'/)
  }
})

Then('結果の log で、3 つの値とアクセスキー ID が `[redacted]` になる', function (this: AssertWorld) {
  const log = String(lastStructured(this)['log'])
  assert.deepEqual([...SECRET_VALUES, ...ACCESS_KEY_IDS].filter(secret => log.includes(secret)), [])
  assert.equal(log.split(REDACTED).length - 1, 4, log)
})

Then('`aws_secret_access_key=` などのキーの名前は、log に残る', function (this: AssertWorld) {
  const log = String(lastStructured(this)['log'])
  assert.deepEqual(['aws_secret_access_key=', 'aws_session_token=', 'x-amz-security-token:'].filter(key => !log.includes(key)), [])
})

Then('結果の lines で、どちらのアクセスキー ID も `[redacted]` になる', function (this: AssertWorld) {
  const structured = lastStructured(this)
  const { lines } = structured
  assert.deepEqual(lines, ACCESS_KEY_IDS.map(() => `2026-09-01 00:00:00 bucket-${REDACTED}`), JSON.stringify(structured))
})

Then('結果の output が 256 KiB 以下で、awscli の出力の先頭と一致する', function (this: AssertWorld) {
  const { output } = lastStructured(this)
  assert.equal(output, LARGE_OUTPUT.slice(0, LIMIT_BYTES))
})

Then(/^結果の (?:structuredContent の `truncated`|truncated) が true になる$/, function (this: AssertWorld) {
  assert.equal(lastStructured(this)['truncated'], true)
})

Then('content の 1 つ目の text が、`max_items` と `starting_token` を指定して続きを取得する案内を含む', function (this: AssertWorld) {
  const [sentence = ''] = textsOf(lastCallOf(sessionOf(this)))
  assert.match(sentence, /Reduce max_items or split the request with starting_token/)
})

Then('`aws sso login` は起動されない', function (this: AssertWorld) {
  assert.deepEqual(awscliCalls(sessionOf(this)), [['--version']])
})
