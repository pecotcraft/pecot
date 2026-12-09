// CUJ: Windows の MCP クライアント（WSL2 経由）が、パス引数に `C:\...` や `\\wsl.localhost\<distro>\...` のまま渡して成果物を得る。mount root は PECOTV_WSL_MOUNT_ROOT、distro 名は WSL_DISTRO_NAME で実プロセスへ注入する。
// mcp-tools.test.ts が e2e lane の最長側のため別ファイルにする（#1084）。呼ぶのは Chromium と Slidev を起こさない evidence_create だけ。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { AttachingClient } from '../_helpers/attaching-client.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { MOUNT_ROOT_ENV } from '../../src/mcp/windows-path.js'
import { attachFile } from '../_helpers/attach.js'
import { buildPng } from '../_helpers/image-fixture.js'
import { CLI_DIST, drainStderr, makeTransport } from '../_helpers/mcp-stdio.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

/**
SDK の request timeout。mcp-tools.test.ts と同値 (hang を it の timeout まで持ち越さない)。
*/
const REQUEST_TIMEOUT_MS = 15_000

/**
注入する distro 名。UNC 形式の distro 一致ガードを通すための固定値。
*/
const DISTRO = 'e2e'

/**
変換後の out_path。`C:\pecotv-1094\out.xlsx` が畳まれる先 (mount root は tmp に差し替える)。
*/
const OUT_DRIVE_PATH = String.raw`C:\pecotv-1094\out.xlsx`

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

const mountRoot = useTemporaryDirectory('pecotv-1094-e2e-', { hook: 'all' })
const specPath = (): string => mountRoot('spec.json')

beforeAll(() => {
  if (!existsSync(CLI_DIST)) {
    throw new Error(`cli dist が存在しません: ${CLI_DIST}\n先に \`pnpm build\` を実行してください`)
  }
  const imagePath = mountRoot('01-login.png')
  writeFileSync(imagePath, buildPng(80, 60))
  writeFileSync(specPath(), JSON.stringify({
    title: 'Windows 形式のパスで作るエビデンス',
    createdDate: '2026-09-08',
    items: [{ imagePath, caption: 'ログイン画面' }],
  }), 'utf8')
  // 変換後の書き出し先の親を用意する。evidence_create は out_path の親までは作らない。
  mkdirSync(mountRoot('c', 'pecotv-1094'), { recursive: true })
})

afterAll(() => {
  if (mountRoot() !== '') rmSync(mountRoot(), { recursive: true, force: true })
})

describe('MCP サーバが Windows 形式のパス引数を変換する (stdio)', () => {
  it('`evidence_create` は、UNC 形式の仕様ファイルを読み、ドライブ形式の `out_path` へ xlsx を書き出す', async () => {
    // 実クライアントが送る形に寄せて、区切りは全てバックスラッシュにする。
    await explains('`pecotv mcp` の Windows 形式のパスの変換のテストです。`\\\\wsl.localhost\\…` 形式の入力とドライブ形式の出力を渡した場合に、変換後のパスへ空でない xlsx を書き出すことを確認します。')
    const inputPath = `\\\\wsl.localhost\\${DISTRO}${specPath().replaceAll('/', '\\')}`
    const expectedOut = mountRoot('c', 'pecotv-1094', 'out.xlsx')

    const transport = makeTransport({ [MOUNT_ROOT_ENV]: mountRoot(), WSL_DISTRO_NAME: DISTRO })
    const readStderr = drainStderr(transport.stderr)
    const client = new AttachingClient({ name: 'pecotv-e2e-windows-path', version: '0.0.0' })
    try {
      await givenStep('WSL のディストリビューション名を渡したサーバにつながっている', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))
      const called = await whenStep('UNC 形式の入力で evidence_create を呼ぶ', async () =>
        await client.callTool(
          { name: 'evidence_create', arguments: { input_path: inputPath, out_path: OUT_DRIVE_PATH } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      await attachFile('エビデンスの xlsx', expectedOut)

      thenStepSync('変換後のパスへ空でない xlsx が書き出される', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const structured = structuredOf(called)
        expect(structured).not.toHaveProperty('kind')
        // 変換に失敗していれば入り口のガードで弾かれ、ここに invalidPaths が載る。
        expect(structured).not.toHaveProperty('invalidPaths')
        expect(structured['outPath']).toBe(expectedOut)
        expect(existsSync(expectedOut)).toBe(true)
        expect(statSync(expectedOut).size).toBeGreaterThan(0)
      })
    }
    finally {
      await client.close()
    }
  }, 120_000)

  it('別のディストリビューションを指す UNC 形式の入力は、`invalid-path` で拒否する', async () => {
    // 別 distro の UNC は解決不能として invalid-path で拒否される (#1094 F-14)。
    await explains('`pecotv mcp` の Windows 形式のパスの変換のテストです。別のディストリビューションを指す `\\\\wsl.localhost\\…` 形式の入力を渡した場合に、`invalid-path` で拒否します。詳細に、解決できないパスとその distro 名を含めることも確認します。')
    const otherDistro = `${DISTRO}-other`
    const otherDistroPath = `\\\\wsl.localhost\\${otherDistro}${specPath().replaceAll('/', '\\')}`

    const transport = makeTransport({ [MOUNT_ROOT_ENV]: mountRoot(), WSL_DISTRO_NAME: DISTRO })
    const readStderr = drainStderr(transport.stderr)
    const client = new AttachingClient({ name: 'pecotv-e2e-windows-path', version: '0.0.0' })
    try {
      await givenStep('WSL のディストリビューション名を渡したサーバにつながっている', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))
      const rejected = await whenStep('別のディストリビューションの入力で evidence_create を呼ぶ', async () =>
        await client.callTool(
          { name: 'evidence_create', arguments: { input_path: otherDistroPath, out_path: OUT_DRIVE_PATH } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      thenStepSync('invalid-path で拒否し、詳細に解決できないパスと distro 名を含める', () => {
        expect(rejected.isError, `子プロセス stderr: ${readStderr()}`).toBe(true)
        const rejectedStructured = structuredOf(rejected)
        expect(rejectedStructured['kind']).toBe('invalid-path')
        expect(rejectedStructured['detail']).toContain('cannot resolve Windows-style path')
        expect(rejectedStructured['detail']).toContain(otherDistro)
      })
    }
    finally {
      await client.close()
    }
  }, 120_000)

  it('仕様の中の `imagePath` は変換せず、Windows 形式のまま渡すと `not-found` として除外する', async () => {
    // 変換が働くのはツール引数だけで、EvidenceSpec の imagePath は変換しない。POSIX との混在では成功のまま当該画像だけ skipped に入り（成果物が静かに欠ける）、その混在ケースを pin する。
    await explains('`pecotv mcp` のパスの変換の範囲のテストです。仕様ファイルの中の画像のパスが Windows 形式の場合に、変換せず、存在しない画像として `skipped` に `not-found` を含め、存在する画像だけで xlsx を書き出すことを確認します。')
    const mixedRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-1094-e2e-mixed-'))
    const validImagePath = path.join(mixedRoot, '01-login.png')
    const missingWindowsImagePath = String.raw`C:\shots\02-missing.png`
    const mixedSpecPath = path.join(mixedRoot, 'spec.json')
    givenStepSync('存在する画像と Windows 形式の画像を含む仕様ファイルが書き出されている', () => {
      writeFileSync(validImagePath, buildPng(80, 60))
      writeFileSync(mixedSpecPath, JSON.stringify({
        title: 'ツール引数だけが変換対象であることの境界',
        createdDate: '2026-09-08',
        items: [
          { imagePath: validImagePath, caption: 'ログイン画面' },
          { imagePath: missingWindowsImagePath, caption: '変換されないはずの画像' },
        ],
      }), 'utf8')
    })
    const outPath = path.join(mixedRoot, 'out.xlsx')

    const transport = makeTransport()
    const readStderr = drainStderr(transport.stderr)
    const client = new AttachingClient({ name: 'pecotv-e2e-windows-path-spec-boundary', version: '0.0.0' })
    try {
      await givenStep('マウントの指定なしでサーバにつながっている', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))
      const called = await whenStep('仕様ファイルを指して evidence_create を呼ぶ', () =>
        client.callTool(
          { name: 'evidence_create', arguments: { input_path: mixedSpecPath, out_path: outPath } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      await attachFile('エビデンスの xlsx', outPath)

      thenStepSync('Windows 形式の画像が skipped に入り、xlsx が書き出された', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const structured = structuredOf(called)
        expect(structured).not.toHaveProperty('kind')
        expect(structured).toMatchObject({
          skipped: [{ path: missingWindowsImagePath, reason: 'not-found' }],
        })
        expect(existsSync(outPath)).toBe(true)
      })
    }
    finally {
      await client.close()
      rmSync(mixedRoot, { recursive: true, force: true })
    }
  }, 120_000)
})
