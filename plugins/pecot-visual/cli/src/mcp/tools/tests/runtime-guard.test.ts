// 実行時依存 (永続層) の実行時ガード (src/mcp/tools/_shared.ts の ensureRuntimeDependencies) のコンポーネントテスト。
// 単体配布ルートは `runtime_setup` を呼ぶまで依存を解決できない。@slidev/types 経由で monaco-editor / mermaid が乗り、起動が接続タイムアウトを超えるため。
// そのとき slide_convert が例外で止まらず、`runtime_setup` を案内する ToolResult で返ることを固定する。

// SDK の CallToolResult は mutable メンバを持つ。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import type { CallToolResult } from '@modelcontextprotocol/server'

import { isRecord } from '../../../../tests/_helpers/records.js'
import { verifies } from '../../../../tests/_helpers/verifies.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import { snapshotTree } from './tree-snapshot.js'
import type { ToolCallContext } from '../../server.js'
import { slideDevTool } from '../slide-dev.js'
import { slideConvertTool, slideCreateTool, slideSyncTool } from '../slide.js'
import { withOutputCheck } from './_output.js'
import { ensureRuntimeDependencies, RUNTIME_ROOT_PLACEHOLDER, type RuntimeDependencies } from '../_shared.js'

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const RUNTIME_ROOT = '/fake/pecotv-runtime'
// ガードで止まるため中身は読まれない。絶対パスの file: で、取得の前に止まることを表す。
const THEME_SPEC = `file:${path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')}`

const CALL: ToolCallContext = { signal: new AbortController().signal }

function structuredOf(result: Readonly<CallToolResult>): Record<string, unknown> {
  const structured = result.structuredContent
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function dataOf(result: Readonly<CallToolResult>): Record<string, unknown> {
  return structuredOf(result)
}

function sentenceOf(result: Readonly<CallToolResult>): string {
  const [first] = result.content
  return first?.type === 'text' ? first.text : ''
}

function fakeRuntimeDependencies(
  isInstalled: boolean,
  root: () => string | undefined = () => RUNTIME_ROOT,
): RuntimeDependencies {
  return {
    isInstalled: () => isInstalled,
    root,
    install: () => {
      throw new Error('ガードは取得を試みない (取得は runtime_setup ツールの責務)')
    },
  }
}

describe('ensureRuntimeDependencies', () => {
  it('解決できるなら undefined を返し、実処理を止めない', async () => {
    await explains('実行時依存の有無を確認する `ensureRuntimeDependencies` のテストです。実行時依存が解決できる場合に、`undefined` を返し、実処理を止めないことを確認します。')
    const dependencies = givenStepSync('実行時依存が解決できる依存のテストダブルがある', () => fakeRuntimeDependencies(true))
    const result = whenStepSync('実行時依存が解決できる状態で ensureRuntimeDependencies を呼ぶ', () => ensureRuntimeDependencies('slide_convert', dependencies))

    thenStepSync('戻り値が undefined で、実処理を止めない', () => {
      expect(result).toBeUndefined()
    })
  })

  it('未取得なら取得を試みず、kind 付きで runtime_setup を案内する', async () => {
    await explains('実行時依存の有無を確認する `ensureRuntimeDependencies` のテストです。実行時依存が取得されていない場合に、取得を試みず、`runtime-dependencies-not-installed` のエラーと `setup` の案内を返すことを確認します。')
    // 600MB 級の npm install は、モデルが呼ぶツールの側から通知なしに始めてよい規模ではない。
    const dependencies = givenStepSync('実行時依存が未取得の依存のテストダブルがある', () => fakeRuntimeDependencies(false))
    const result = whenStepSync('未取得の状態で ensureRuntimeDependencies を呼ぶ', () => ensureRuntimeDependencies('slide_convert', dependencies))

    thenStepSync('失敗の結果が runtime-dependencies-not-installed の種類で、期待する場所を知らせる項目を持つ', () => {
      expect(result?.ok).toBe(false)
      expect(result?.kind).toBe('runtime-dependencies-not-installed')
      expect(result?.data).toMatchObject({
        event: 'runtime-dependencies.unavailable',
        expectedAt: RUNTIME_ROOT,
      })
    })
    thenStepSync('案内文に setup が入る', () => {
      expect(String(result?.detail)).toContain('setup')
    })
  })

  it('取得先を特定できなくても期待場所を文言で示す', async () => {
    await explains('実行時依存の有無を確認する `ensureRuntimeDependencies` のテストです。取得先を特定できない場合でも、期待する場所の代わりにプレースホルダが `expectedAt` に入ることを確認します。')
    // eslint-disable-next-line unicorn/no-useless-undefined -- root は場所を特定できないとき undefined を返す契約
    const dependencies = givenStepSync('取得先を特定できない依存のテストダブルを用意してある', () => fakeRuntimeDependencies(false, () => undefined))
    const result = whenStepSync('取得先が特定できない状態で ensureRuntimeDependencies を呼ぶ', () => ensureRuntimeDependencies('slide_convert', dependencies))

    thenStepSync('expectedAt がプレースホルダになる', () => {
      expect(result?.data['expectedAt']).toBe(RUNTIME_ROOT_PLACEHOLDER)
    })
  })
})

/**
ガードで止まる前提のツールに渡す deps ファクトリ。呼ばれたら設計が崩れている。
*/
function buildFailingDependencies(): never {
  throw new Error('ガードで止まるので既定 deps は組み立てない')
}

describe('slide_create / slide_sync / slide_dev への接続', () => {
  // 4 ツールとも依存ルートの実体が要る。create / sync は node_modules symlink、convert は pipeline の実行時解決、dev は @slidev/cli の bin を使う。
  // 同じ「未取得」でも、kind と event がツールごとに別物となる。

  it('slide_create は生成を始めず ToolResult 契約で返す', async (context) => {
    await verifies(context, 'PV-SLIDE-CREATE-09')
    await explains('`slide_create` ツールの実行時依存の確認のテストです。実行時依存が取得されていない場合に、生成を始めず、`runtime_setup` を案内するエラーを返し、作成途中のディレクトリを残さないことを確認します。')
    // ガードが実処理の後ろにあると、テーマの取得 (git) を終えた後で symlink-failed になり、
    // runtime_setup を案内する kind が返らない。
    const projectDirectory = path.join(CLI_ROOT, 'tests', 'fixtures', 'not-created-yet')
    const tool = givenStepSync('未取得の依存のテストダブルを持つ slide_create を組み立ててある', () => slideCreateTool(buildFailingDependencies, () => fakeRuntimeDependencies(false)))

    const result = await whenStep('まだ無い talk-dir を指定して slide_create を呼ぶ', async () => withOutputCheck(tool).handler({ project_dir: projectDirectory, theme: THEME_SPEC, force: false }, CALL))

    thenStepSync('エラーの結果が runtime-dependencies-not-installed と unavailable の event を持ち、文に runtime_setup の呼び出しが案内される', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('runtime-dependencies-not-installed')
      expect(dataOf(result)['event']).toBe('runtime-dependencies.unavailable')
      expect(sentenceOf(result)).toContain('call the `runtime_setup` tool')
    })
    thenStepSync('talk-dir が作られていない', () => {
      expect(existsSync(projectDirectory), '半作成の talk-dir を残さない').toBe(false)
    })
  })

  it('slide_sync も同じ kind / event で返す', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-09')
    await explains('`slide_sync` ツールの実行時依存の確認のテストです。実行時依存が取得されていない場合に、`slide_create` と同じ `kind`・`event` のエラーを返し、対象のディレクトリが変更されないことを確認します。')
    const tool = givenStepSync('未取得の依存のテストダブルを持つ slide_sync を組み立ててある', () => slideSyncTool(buildFailingDependencies, () => fakeRuntimeDependencies(false)))

    const talk = path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev')
    const before = whenStepSync('呼ぶ前の talk-dir の構成を取る', () => snapshotTree(talk))

    const result = await whenStep('最小のデッキで slide_sync を呼ぶ', async () => withOutputCheck(tool).handler({ dir: talk, node_modules_only: false }, CALL))

    thenStepSync('エラーの結果が runtime-dependencies-not-installed と unavailable の event を持ち、文に runtime_setup の呼び出しが案内される', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('runtime-dependencies-not-installed')
      expect(dataOf(result)['event']).toBe('runtime-dependencies.unavailable')
      expect(sentenceOf(result)).toContain('call the `runtime_setup` tool')
    })
    thenStepSync('talk-dir の構成が変わっていない', () => {
      expect(snapshotTree(talk)).toEqual(before)
    })
  })

  it('slide_dev はレジストリに触れず同じ kind / event で返す', async (context) => {
    await verifies(context, 'PV-SLIDE-DEV-09')
    await explains('`slide_dev` ツールの実行時依存の確認のテストです。実行時依存が取得されていない場合に、レジストリに接続せず、`slide_create` と同じ `kind`・`event` のエラーを返すことを確認します。')
    // ガードが後ろにあると、@slidev/cli を解決できない環境で子プロセスの起動エラーに化ける。
    const tool = givenStepSync('未取得の依存のテストダブルを持つ slide_dev を組み立ててある', () => slideDevTool(buildFailingDependencies, () => fakeRuntimeDependencies(false)))

    const result = await whenStep('slide_dev を呼ぶ', async () => withOutputCheck(tool).handler({ dir: path.join(CLI_ROOT, 'tests', 'fixtures'), stop: false }, CALL))

    thenStepSync('エラーの結果が runtime-dependencies-not-installed と unavailable の event を持ち、文に runtime_setup の呼び出しが案内される', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('runtime-dependencies-not-installed')
      expect(dataOf(result)['event']).toBe('runtime-dependencies.unavailable')
      expect(sentenceOf(result)).toContain('call the `runtime_setup` tool')
    })
  })

  it('4 ツールの応答はツール名だけが違う同じ形になる', async () => {
    await explains('実行時依存が取得されていない場合の、4 つのツールの応答のテストです。`slide_create`・`slide_convert`・`slide_sync`・`slide_dev` が、ツール名を除いて同じ文言のエラーを返すことを確認します。')
    const calls = givenStepSync('4 ツールの呼び出しの引数がある', (): readonly [string, Record<string, unknown>][] => [
      ['slide_create', { project_dir: path.join(CLI_ROOT, 'tests', 'fixtures', 'not-created-yet'), theme: THEME_SPEC }],
      ['slide_convert', { project_dir: path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev') }],
      ['slide_sync', { dir: path.join(CLI_ROOT, 'tests', 'fixtures') }],
      ['slide_dev', { dir: path.join(CLI_ROOT, 'tests', 'fixtures') }],
    ])
    const tools = givenStepSync('未取得の依存のテストダブルを持つ 4 ツールがある', () => [
      slideCreateTool(buildFailingDependencies, () => fakeRuntimeDependencies(false)),
      slideConvertTool(buildFailingDependencies, () => fakeRuntimeDependencies(false)),
      slideSyncTool(buildFailingDependencies, () => fakeRuntimeDependencies(false)),
      slideDevTool(buildFailingDependencies, () => fakeRuntimeDependencies(false)),
    ])

    const results = await whenStep('4 ツールを順に呼ぶ', async () => {
      const collected: { name: string, result: CallToolResult }[] = []
      for (const [index, [name, toolArguments]] of calls.entries()) {
        const tool = tools.at(index)
        if (tool === undefined) throw new Error('calls と tools の対応が崩れている')
        collected.push({ name, result: await withOutputCheck(tool).handler(toolArguments, CALL) })
      }
      return collected
    })

    const normalized = new Set<string>()
    thenStepSync('各ツールのエラーが runtime-dependencies-not-installed の種類で、文にツール名を含み、名前以外は同じ文言になる', () => {
      for (const { name, result } of results) {
        expect(result.isError).toBe(true)
        expect(structuredOf(result)['kind']).toBe('runtime-dependencies-not-installed')
        const message = sentenceOf(result)
        expect(message, `${name} の名前が detail に出ない`).toContain(name)
        normalized.add(message.replaceAll(name, '<tool>'))
      }
    })
    thenStepSync('ツール名を伏せた文言が 1 種類になる', () => {
      expect(normalized.size, 'ツール名を伏せると 4 件とも同じ文言').toBe(1)
    })
  })
})

describe('slide_convert への接続', () => {
  const projectDirectory = path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev')

  it('実行時依存が未取得なら変換を始めず ToolResult 契約で返す', async (context) => {
    await verifies(context, 'PV-SLIDE-CONVERT-06')
    await explains('`slide_convert` ツールの実行時依存の確認のテストです。実行時依存が取得されていない場合に、変換を始めず、`runtime-dependencies-not-installed` のエラーと `runtime_setup` の案内を返すことを確認します。')
    // 静的 import のままだと、@slidev/parser が無い環境では本モジュールの読み込み時点で
    // 落ちる。動的 import 化 + ガードで「例外」ではなく「理由付きの応答」になる。
    const tool = givenStepSync('未取得の依存のテストダブルを持つ slide_convert を組み立ててある', () => slideConvertTool(
      () => {
        throw new Error('ガードで止まるので既定 deps は組み立てない')
      },
      () => fakeRuntimeDependencies(false),
    ))

    const result = await whenStep('最小のデッキで slide_convert を呼ぶ', async () => withOutputCheck(tool).handler({ project_dir: projectDirectory }, CALL))

    thenStepSync('エラーの結果が runtime-dependencies-not-installed の種類で、文に runtime_setup ツールの呼び出しが案内されている', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('runtime-dependencies-not-installed')
      expect(sentenceOf(result)).toContain('call the `runtime_setup` tool')
    })
  })

  it('相対パスの拒否はガードより先に働く', async () => {
    await explains('`slide_convert` ツールの検証の順序のテストです。`project_dir` に相対パスを指定した場合に、実行時依存の確認より先に、`invalid-path` のエラーと `invalidPaths` を返すことを確認します。')
    // 引数の検証を飛ばして依存の話に倒すと、どちらが原因か分からない応答になる。
    const tool = givenStepSync('未取得の依存のテストダブルを持つ slide_convert を組み立ててある', () => slideConvertTool(
      () => {
        throw new Error('ガードで止まるので既定 deps は組み立てない')
      },
      () => fakeRuntimeDependencies(false),
    ))

    const result = await whenStep('相対パスの project_dir で slide_convert を呼ぶ', async () => withOutputCheck(tool).handler({ project_dir: 'relative/dir' }, CALL))

    thenStepSync('invalid-path のエラーで、invalidPaths を持ち、detail が文と一致する', () => {
      expect(dataOf(result)).toHaveProperty('invalidPaths')
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(structuredOf(result)['detail']).toBe(sentenceOf(result))
    })
  })
})
