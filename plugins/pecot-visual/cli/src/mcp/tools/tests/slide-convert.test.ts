/**
@module-tag component-integration
*/
// slide_convert のハンドラのコンポーネント統合テスト。tools/list 側の契約は src/mcp/tests/contract.test.ts が pin する。
// 子プロセスとブラウザは起こさず、SlidevRunner と SlidevPptxPipeline をテストダブルにする。

/* eslint-disable unicorn/no-null -- SpawnResult の exitCode と signal は null を取る契約 */
/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */

import { copyFileSync, cpSync, existsSync, mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { describe, expect, it, vi } from 'vitest'

import type { SlideConvertDependencies } from '../../../commands/slidev-to-pptx/convert.js'
import type {
  PptxArchive,
  SlidevPptxPipeline,
  SlidevRunner,
  XmlEngine,
} from '../../../domain/_shared/ports.js'
import { DEFAULT_THEME_DECLARATION } from '../../../domain/slidev-theme/defaults.js'
import { PipelineRuntimeError } from '../../../domain/slidev-to-pptx/errors.js'
import { YauzlYazlPptxArchive } from '../../../infra/pptx-ooxml/archive.js'
import { XmldomXmlEngine } from '../../../infra/pptx-ooxml/xml-engine.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import type { ToolDefinition } from '../../server.js'
import type { RuntimeDependencies } from '../_shared.js'
import { slideConvertTool } from '../slide-convert.js'
import { CALL, dataOf, structuredOf } from './_call.js'
import { BROWSERS_ROOT, EXECUTABLE_MISSING, fakeDependencies } from './_chromium.js'
import { withOutputCheck } from './_output.js'
import { expectInstallFailure, failingRuntime, fakeRuntime } from './_runtime.js'
import { asStream, call, makeStream, useSlideWorkspace } from './_slide.js'
import { spawnResult } from './_spawn-result.js'
import { snapshotTree } from './tree-snapshot.js'

testFeature('PV-MCP-SLIDE_CONVERT')

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const MINIMAL_PROJECT = path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev')
// 単スライド PPTX の実 fixture。変換の処理のテストダブルの出力としてそのまま置く。
const DUMMY_PPTX = path.join(CLI_ROOT, 'tests', 'fixtures', 'pptx', 'dummy.pptx')

const { temporaryRoot, makeProjectDirectory } = useSlideWorkspace()

// ブラウザの準備の処理の検証は chromium-guard.test.ts が持つ。
vi.mock('playwright', async () => {
  const { launchablePlaywright } = await import('../../../../tests/_helpers/fake-playwright.js')
  return launchablePlaywright()
})

function fakeSlidevRunner(): SlidevRunner {
  return {
    build: (projectDirectory) => {
      // 後段がビルドの出力先の存在を前提にするため空 dir を作る。
      mkdirSync(path.join(projectDirectory, 'pptx', 'dist'), { recursive: true })
      return Promise.resolve({ exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false })
    },
  }
}

/**
MCP のパラメータが pipeline へどう写ったかを観測するための記録。
*/
interface PipelineCall {
  cacheSkipRead: boolean
}

interface RecordingPipeline extends SlidevPptxPipeline {
  readonly calls: PipelineCall[]
}

/**
単スライド PPTX の実 fixture を staging に置くだけの fake pipeline。
*/
function fakePipeline(): RecordingPipeline {
  const calls: PipelineCall[] = []
  return {
    calls,
    convert: (arguments_) => {
      const entry: PipelineCall = { cacheSkipRead: arguments_.cacheSkipRead === true }
      calls.push(entry)
      arguments_.onStepProgress?.(0, 3)
      arguments_.onStepProgress?.(2, 3)
      arguments_.onStepProgress?.(3, 3)

      const slidesDirectory = path.join(arguments_.outputDirectory, 'slides')
      mkdirSync(slidesDirectory, { recursive: true })
      copyFileSync(DUMMY_PPTX, path.join(slidesDirectory, 'slide-1.pptx'))
      return Promise.resolve({
        success: true,
        slideCount: 1,
        slidesDirectory,
        errors: [],
        warnings: ['キャッシュ再利用のため要素診断をスキップしました'],
        timing: { total: 12, scan: 1, phase1: 5, phase2: 6, perSlide: { 1: 5 } },
        cache: {
          enabled: true,
          hits: 0,
          misses: 1,
          invalidated: 'none',
          perStep: [{ stepIndex: 0, key: '1', cache: 'miss' }],
        },
      })
    },
  }
}

function failingPipeline(): SlidevPptxPipeline {
  return {
    convert: () => Promise.resolve({
      success: false,
      slideCount: 0,
      slidesDirectory: '',
      errors: [{ level: 'slide', slideNumber: 1, message: '変換に失敗しました' }],
      warnings: [],
      timing: { total: 0, scan: 0, phase1: 0, phase2: 0, perSlide: {} },
    }),
  }
}

function createConvertTool(pipeline: SlidevPptxPipeline): ToolDefinition {
  const archive: PptxArchive = new YauzlYazlPptxArchive()
  const engine: XmlEngine = new XmldomXmlEngine()
  const dependencies: SlideConvertDependencies = {
    slidevRunner: fakeSlidevRunner(),
    pptxConverter: pipeline,
    archive,
    engine,
    stdout: asStream(makeStream()),
    stderr: asStream(makeStream()),
    now: () => 0,
    pluginVersion: () => 'test-plugin',
    ensureThemeLinked: () => Promise.resolve({ theme: { directory: '/theme-root' } }),
    readThemeDeclaration: () => Promise.resolve({ declaration: DEFAULT_THEME_DECLARATION, warnings: [] }),
  }
  return withOutputCheck(slideConvertTool(() => dependencies))
}

describe('slide_convert', () => {
  it('project_dir と out_path が相対パスなら、両方をまとめて invalid-path のエラーにする', async () => {
    await explains('`slide_convert` ツールの入力パスの検証のテストです。`project_dir` と `out_path` の両方に相対パスを指定した場合に、`invalid-path` のエラーに、2 つの指定をまとめて含めることを確認します。')
    const toolArguments = givenStepSync('相対パスの project_dir と out_path を指定した引数がある', () => ({ project_dir: 'relative/deck', out_path: 'relative/out.pptx' }))
    const result = await whenStep('相対パスの project_dir と out_path で slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), toolArguments))

    thenStepSync('invalid-path のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
    })
    thenStepSync('2 つの指定がまとめて一覧に入る', () => {
      expect(dataOf(result)['invalidPaths'])
        .toEqual(['project_dir=relative/deck', 'out_path=relative/out.pptx'])
    })
  })

  it('変換に成功すると slide.convert.done を data に載せ、出力 PPTX を output に返す', async () => {
    await explains('`slide_convert` ツールの成功時の結果のテストです。変換が成功した場合は、`slide.convert.done` と出力した PPTX のパスを返し、警告・所要時間・キャッシュの情報も含めることを確認します。')

    const project = givenStepSync('slides.md だけの Slidev のプロジェクトを作ってある', () => makeProjectDirectory('convert-ok'))
    const out = temporaryRoot('out', 'deck.pptx')

    const result = await whenStep('出力先を指定して slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), { project_dir: project, out_path: out }))
    const structured = structuredOf(result)
    const data = dataOf(result)

    thenStepSync('エラーが無く、event が slide.convert.done で、出力先が out_path と一致する', () => {
      expect(result.isError).toBeUndefined()
      expect(structured).not.toHaveProperty('kind')
      // 進捗イベントの slide.convert.start は結果ではないので data に畳まない。
      expect(data['event']).toBe('slide.convert.done')
      expect(data['output']).toBe(out)
    })
    thenStepSync('warnings がキャッシュ再利用の警告とテーマ宣言の警告の順に並び、errors が空になる', () => {
      // pipeline の警告の後に、テーマの宣言の警告 (捕捉した warning の行) が続く。
      expect(data['warnings']).toEqual([
        'キャッシュ再利用のため要素診断をスキップしました',
        expect.stringContaining('pptx.linkColor is omitted'),
        expect.stringContaining('pptx.eastAsianFont is omitted'),
      ])
      expect(data['errors']).toEqual([])
    })
    thenStepSync('timings と cache に summary の値が載る', () => {
      // timings / cache は summary に載っているときだけ足される。
      expect(data['timings']).toMatchObject({ scan: 1, phase1: 5, phase2: 6 })
      expect(data['cache']).toMatchObject({ enabled: true, hits: 0, misses: 1 })
    })
  })

  it('工程と変換の件数・割合を reportProgress へ順に流す (#1160)', async () => {
    await explains('`slide_convert` ツールの進捗の通知のテストです。変換の工程と、スライドの変換の件数・割合が、`reportProgress` へ順に渡されることを確認します。')
    const project = givenStepSync('slides.md だけの Slidev のプロジェクトを作ってある', () => makeProjectDirectory('convert-progress'))
    const out = temporaryRoot('out', 'progress.pptx')
    const messages: string[] = []

    const result = await whenStep('reportProgress を渡して slide_convert を呼ぶ', async () => createConvertTool(fakePipeline()).handler(
      { project_dir: project, out_path: out },
      CALL,
      { reportProgress: (message) => { messages.push(message) } },
    ))

    thenStepSync('エラーが無い', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
    })
    thenStepSync('進捗の文言が工程と割合の順に並ぶ', () => {
      // 割合は切り捨て (2/3 なら 66%)。
      expect(messages).toEqual([
        'running slidev build',
        'scanning slides',
        'converting 0/3 (0%)',
        'converting 2/3 (66%)',
        'converting 3/3 (100%)',
        'merging PPTX',
      ])
    })
  })

  it('省略可能なパラメータを全て指定しても CLI の option へ写る', async () => {
    await explains('`slide_convert` ツールの省略できる引数のテストです。省略できる引数をすべて指定した場合に、エラーにならず、`cache: false` が変換の処理の `cacheSkipRead` へ渡ることを確認します。')
    const project = givenStepSync('slides.md だけの Slidev のプロジェクトを作ってある', () => makeProjectDirectory('convert-full'))
    const out = temporaryRoot('out', 'full.pptx')
    const pipeline = fakePipeline()

    const result = await whenStep('省略できる引数をすべて指定して slide_convert を呼ぶ', async () => call(createConvertTool(pipeline), {
      project_dir: project,
      out_path: out,
      transition_type: 'morph',
      transition_duration_ms: 250,
      morph_option: 'byWord',
      cache: false,
    }))

    thenStepSync('エラーが無い', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
    })
    thenStepSync('cache: false が cacheSkipRead として pipeline へ渡る', () => {
      // cache: false は「読み取りだけ止める」ので cacheSkipRead に写る。
      expect(pipeline.calls).toEqual([{ cacheSkipRead: true }])
    })
  })

  it('out_path 省略時は slides.md の title から既定の出力先を決める', async () => {
    await explains('`slide_convert` ツールの出力先の既定値のテストです。`out_path` を省略した場合に、`slides.md` の `title` から `pptx/` 配下の出力先が決まることを確認します。')
    const project = givenStepSync('title が「デモ資料」の slides.md を持つ Slidev のプロジェクトを作ってある', () => makeProjectDirectory('convert-default-out', '---\ntitle: デモ資料\n---\n\n# hello\n'))

    const result = await whenStep('out_path を省略して slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), { project_dir: project }))
    const expected = path.join(project, 'pptx', 'デモ資料.pptx')

    thenStepSync('出力先が pptx/ 配下の title 名になる', () => {
      expect(dataOf(result)['output']).toBe(expected)
    })
  })

  it('変換の処理が失敗すると、pptx-convert-failed のエラーと診断を返す', async () => {
    await explains('`slide_convert` ツールの変換に失敗した場合のテストです。変換の処理が失敗を返した場合に、`pptx-convert-failed` のエラーと、失敗した内容の一覧を返すことを確認します。')
    const project = givenStepSync('slides.md だけの Slidev のプロジェクトを作ってある', () => makeProjectDirectory('convert-fail'))

    const result = await whenStep('失敗する変換の処理で slide_convert を呼ぶ', async () => call(createConvertTool(failingPipeline()), {
      project_dir: project,
      out_path: temporaryRoot('out', 'fail.pptx'),
    }))
    const structured = structuredOf(result)
    const data = dataOf(result)

    thenStepSync('エラーが返り、event が slide.convert.error で kind が pptx-convert-failed になる', () => {
      expect(result.isError).toBe(true)
      expect(structured).toHaveProperty('kind')
      expect(data['event']).toBe('slide.convert.error')
      expect(data['kind']).toBe('pptx-convert-failed')
    })
    thenStepSync('errors に失敗したスライドの内容が載る', () => {
      expect(data['errors']).toEqual([{ level: 'slide', slideNumber: 1, message: '変換に失敗しました' }])
    })
  })

  it('クライアントのキャンセルで pipeline が止まり、PPTX を書かずに cancelled で返る (#1228)', async () => {
    await explains('`slide_convert` ツールのキャンセルのテストです。クライアントがキャンセルした場合に、変換の処理を止め、PPTX を書き出さず、`cancelled` のエラーを返すことを確認します。')
    const project = givenStepSync('slides.md だけの Slidev のプロジェクトを作ってある', () => makeProjectDirectory('convert-cancel'))
    const out = temporaryRoot('out', 'cancel.pptx')
    const controller = new AbortController()
    let received: AbortSignal | undefined
    const pipeline = givenStepSync('受けた signal を控え、中断で失敗する変換の処理を用意してある', (): SlidevPptxPipeline => ({
      convert: (arguments_) => {
        received = arguments_.signal
        return new Promise((_resolve, reject) => {
          arguments_.signal?.addEventListener('abort', () => {
            reject(new PipelineRuntimeError('aborted'))
          })
          controller.abort()
        })
      },
    }))

    const result = await whenStep('変換の途中でキャンセルして slide_convert を呼ぶ', async () => createConvertTool(pipeline).handler(
      { project_dir: project, out_path: out },
      { ...CALL, signal: controller.signal },
    ))

    thenStepSync('変換の処理が中断された signal を受けた', () => {
      expect(received?.aborted).toBe(true)
    })
    thenStepSync('cancelled のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('cancelled')
    })
    thenStepSync('PPTX が書き出されていない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })

  it('project_dir が存在しないと、project-not-found のエラーを返す', async () => {
    await explains('`slide_convert` ツールの入力ディレクトリの検証のテストです。存在しないディレクトリを `project_dir` で指定した場合に、`project-not-found` のエラーを返すことを確認します。')
    const toolArguments = givenStepSync('存在しない project_dir を指定した引数がある', () => ({ project_dir: temporaryRoot('no-such-project') }))
    const result = await whenStep('存在しない project_dir で slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), toolArguments))

    thenStepSync('project-not-found のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('project-not-found')
    })
  })
})

describe('slide ツールへの接続: 実行時依存をインストールできない', () => {
  it('slide_convert は、Slidev のプロジェクトを変更せずに失敗を返す', async () => {
    await explains('`slide_convert` のテストです。実行時依存をインストールできない場合に、`runtime-install-failed` の失敗を返し、Slidev のプロジェクトを変更しないことを確認します。')
    const tool = givenStepSync('npm install が失敗する slide_convert がある', () => withOutputCheck(slideConvertTool(undefined, failingRuntime)))
    const before = whenStepSync('呼ぶ前の Slidev のプロジェクトの構成を取る', () => snapshotTree(MINIMAL_PROJECT))

    const result = await whenStep('最小のデッキで slide_convert を呼ぶ', async () => await tool.handler({ project_dir: MINIMAL_PROJECT }, CALL))

    thenStepSync('失敗を返し、Slidev のプロジェクトが変わらない', () => {
      expectInstallFailure(result, 'slide_convert')
      expect(snapshotTree(MINIMAL_PROJECT)).toEqual(before)
    })
  })

  it('入力の誤りは、インストールを始める前に返す', async () => {
    await explains('`slide_convert` の検証の順序のテストです。`project_dir` が相対パスの場合に、実行時依存をインストールせずに、`invalid-path` のエラーを返すことを確認します。')
    const { deps, install } = givenStepSync('実行時依存がインストールされていない', () => fakeRuntime())
    const tool = withOutputCheck(slideConvertTool(undefined, () => deps))

    const result = await whenStep('相対パスの project_dir で slide_convert を呼ぶ', async () => await tool.handler({ project_dir: 'relative/dir' }, CALL))

    thenStepSync('パスの誤りを返し、インストールしない', () => {
      expect(result.structuredContent).toMatchObject({ kind: 'invalid-path' })
      expect(install).not.toHaveBeenCalled()
    })
  })
})

describe('slide_convert への接続', () => {
  it('Chromium をダウンロードできない場合は、変換を始めずに理由を返す', async () => {
    await explains('Chromium をダウンロードできない状態で、`slide_convert` を呼び出した場合のテストです。`isError` が `true`、`kind` が `chromium-install-failed` になり、ダウンロードのコマンドの出力が `log` に入ることを確認します。')
    const tool = givenStepSync('ダウンロードに失敗する slide_convert がある', () => {
      const runtime: RuntimeDependencies = { isInstalled: () => true, root: () => '/fake', install: () => Promise.resolve(spawnResult()) }
      const { deps } = fakeDependencies({ failure: EXECUTABLE_MISSING, installResult: spawnResult({ exitCode: 1, stdout: 'Downloading', stderr: 'download failed' }) })
      return withOutputCheck(slideConvertTool(undefined, () => runtime, () => deps))
    })

    const project = temporaryRoot('talk')
    cpSync(path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev'), project, { recursive: true })

    symlinkSync(path.resolve(CLI_ROOT, '..', '..', '..', 'node_modules'), path.join(project, 'node_modules'))

    const result: CallToolResult = await whenStep('最小のデッキで slide_convert を呼ぶ', async () => await tool.handler(
      { project_dir: project, out_path: temporaryRoot('deck.pptx') },
      CALL,
    ))

    thenStepSync('失敗の種類、期待する場所、コマンドの出力が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structuredContent).toMatchObject({
        kind: 'chromium-install-failed',
        event: 'chromium.unavailable',
        expectedAt: BROWSERS_ROOT,
      })
      expect(result.structuredContent).toHaveProperty('log', expect.stringContaining('Downloading\ndownload failed'))
    })
  })
})
