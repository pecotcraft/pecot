/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { MOUNT_ROOT_ENV } from '../../../cli/src/mcp/windows-path.js'
import { buildPng } from '../../../cli/tests/_helpers/image-fixture.js'
import { invokeTool, resultOf, useCaller } from './tool-call.js'
import { CALL_TIMEOUT_MS, withServer } from './visual.js'

const HOME_IN_UNC = String.raw`\home\me`
const WORKBOOK = 'evidence.xlsx'

// WSL の /mnt と /home/me を、実行のディレクトリの下に置き換える
function mountRoot(world: AssertWorld): string {
  return path.join(world.runDirectory, 'mnt')
}

function workbookPath(world: AssertWorld): string {
  return path.join(mountRoot(world), 'c', 'work', WORKBOOK)
}

function uncPath(world: AssertWorld, value: unknown): string {
  return String(value).replace(HOME_IN_UNC, () => world.childCwd.replaceAll('/', '\\'))
}

Given(/^Windows の MCP クライアントが、WSL のディストリビューション `([^`]+)` の MCP サーバに接続している$/, function (this: AssertWorld, distribution: string) {
  mkdirSync(this.childCwd, { recursive: true })
  const environment = { [MOUNT_ROOT_ENV]: mountRoot(this), WSL_DISTRO_NAME: distribution }
  useCaller(this, async (name, input) => await withServer(
    this,
    async client => await client.callTool({ name, arguments: { ...input, input_path: uncPath(this, input['input_path']) } }, { timeout: CALL_TIMEOUT_MS }),
    environment,
  ))
})

Given('WSL のホームディレクトリに、エビデンスの仕様 JSON と画像が保存されている', function (this: AssertWorld) {
  const imagePath = path.join(this.childCwd, 'login.png')
  writeFileSync(imagePath, buildPng(80, 60))
  writeFileSync(path.join(this.childCwd, 'spec.json'), JSON.stringify({ title: 'ログインの確認', createdDate: '2026-12-24', items: [{ imagePath, caption: 'ログイン画面' }] }))
})

Given('Windows の C ドライブに、出力先のディレクトリがある', function (this: AssertWorld) {
  mkdirSync(path.dirname(workbookPath(this)), { recursive: true })
})

When(/^エージェントが、`([^`]+)` の仕様 JSON を Windows 形式のパスで指定して、エビデンスを C ドライブに作成する$/, async function (this: AssertWorld, distribution: string) {
  await invokeTool(this, 'evidence_create', {
    input_path: ['', '', 'wsl.localhost', distribution, 'home', 'me', 'spec.json'].join('\\'),
    out_path: String.raw`C:\work\evidence.xlsx`,
  })
})

Then('C ドライブに対応する WSL のディレクトリに、xlsx が作成される', function (this: AssertWorld) {
  const file = workbookPath(this)
  assert.ok(existsSync(file) && statSync(file).size > 0, JSON.stringify(resultOf(this)))
  this.attach(readFileSync(file), { mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileName: WORKBOOK })
})

Then('C ドライブに対応する WSL のディレクトリに、xlsx は作成されない', function (this: AssertWorld) {
  assert.equal(existsSync(workbookPath(this)), false)
})
