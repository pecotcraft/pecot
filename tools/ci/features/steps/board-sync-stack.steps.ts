/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の一時ディレクトリと、このリポの中の決まった場所 */
// テスト用の AWS のアカウントに、関数が 1 つのスタックを作成し、本番と同じ update-board-sync.sh で更新する
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { record, REPOSITORY, text, writeFile } from './world.ts'

const REGION = process.env['AWS_REGION'] ?? 'ap-southeast-2'
const PREFIX = 'pecot-ci-aws-reader-deploy'

const stacks = new WeakMap<CiWorld, string>()

function aws(...arguments_: readonly string[]): unknown {
  const output = execFileSync('aws', ['--region', REGION, '--output', 'json', ...arguments_], { encoding: 'utf8' })
  return output.trim() === '' ? {} : JSON.parse(output)
}

function stackOf(world: CiWorld): string {
  const stack = stacks.get(world)
  if (stack === undefined) throw new Error('スタックを作成していない')
  return stack
}

// 応答と上限を変更した Lambda のソースで、本番と同じ 2 つのスクリプトを実行する
function update(world: CiWorld, response: string, timeout: number): void {
  const source = world.subdirectory(`source-${response}-${String(timeout)}`)
  const project = path.join(source, 'tools/ci')
  const template = path.join(source, 'template.yaml')
  const account = text(record(aws('sts', 'get-caller-identity'))['Account'])
  cpSync(path.join(REPOSITORY, 'tools/ci/bin'), path.join(project, 'bin'), { recursive: true })
  cpSync(path.join(REPOSITORY, 'tools/ci/package.json'), path.join(project, 'package.json'))
  symlinkSync(path.join(REPOSITORY, 'node_modules'), path.join(source, 'node_modules'))
  writeFile(path.join(project, 'src/board-sync/handler.mjs'), `export const handler = async () => ({ statusCode: 202, body: "${response}" });\n`)
  const parts = readFileSync(path.join(import.meta.dirname, 'board-sync-stack/template.yaml'), 'utf8').split('Timeout: 90')
  writeFile(template, parts.join(`Timeout: ${String(timeout)}`))
  const archive = path.join(source, 'function.zip')
  const built = world.run('bash', [path.join(project, 'bin/package-board-sync.sh'), archive], source)
  assert.equal(built.status, 0, built.stdout + built.stderr)
  world.run('bash', [
    path.join(project, 'bin/update-board-sync.sh'),
    '--region', REGION,
    '--stack', stackOf(world),
    '--template', template,
    '--bucket', `${PREFIX}-${account}-${REGION}`,
    '--service-role', `arn:aws:iam::${account}:role/${PREFIX}-cfn`,
    '--package', archive,
  ], source)
}

Given(/^テスト用の AWS に、「(queued|accepted)」を返し、実行時間の上限が (\d+) 秒の Lambda がある$/, function (this: CiWorld, response: string, seconds: number) {
  stacks.set(this, `${PREFIX}-${randomUUID().slice(0, 8)}`)
  update(this, response, seconds)
  assert.equal(this.last.status, 0, this.last.stdout + this.last.stderr)
})

After(function (this: CiWorld) {
  const stack = stacks.get(this)
  if (stack === undefined) return
  aws('cloudformation', 'delete-stack', '--stack-name', stack)
  aws('cloudformation', 'wait', 'stack-delete-complete', '--stack-name', stack)
})

When(/^管理者が、応答を「(queued|accepted)」に、上限を (\d+) 秒に変更して、テスト用の AWS を更新する$/, function (this: CiWorld, response: string, seconds: number) {
  update(this, response, seconds)
})

Then('テスト用の AWS の更新が失敗する', function (this: CiWorld) {
  assert.notEqual(this.last.status, 0, this.last.stdout)
})

Then(/^テスト用の AWS の Lambda が「(queued|accepted)」を返す$/, function (this: CiWorld, response: string) {
  const output = path.join(this.directory, 'response.json')
  aws('lambda', 'invoke', '--function-name', stackOf(this), output)
  assert.deepEqual(JSON.parse(readFileSync(output, 'utf8')), { statusCode: 202, body: response }, this.last.stdout + this.last.stderr)
})

Then(/^テスト用の AWS の Lambda の実行時間の上限が (\d+) 秒になる$/, function (this: CiWorld, seconds: number) {
  const config = aws('lambda', 'get-function-configuration', '--function-name', stackOf(this))
  assert.equal(record(config)['Timeout'], seconds)
})
