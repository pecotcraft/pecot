/**
@module-tag component-integration
*/
// commands/slidev-project/sync.ts の unit test。
// 入力エラーの reason と、結果の data・テーマの扱い・default deps factory を見る。

/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  errorToReason,
  executeSlideSync,
  slideSyncDefaultDependencies,
} from '../../../src/commands/slidev-project/sync.js'
import type { SlideSyncDependencies } from '../../../src/commands/slidev-project/sync.js'
import { SlideSyncRuntimeError } from '../../../src/domain/slidev-project/sync.js'
import type { EnsureThemeLinkedPort } from '../../../src/domain/slidev-project/sync.js'
import { ProjectDirectoryError } from '../../../src/domain/slidev-project/project-directory.js'
import { ThemeSpecError } from '../../../src/domain/slidev-theme/theme-spec.js'
import { resolvePluginRoot } from '../../../src/infra/_shared/plugin-root.js'
import {
  SlideCreateRuntimeError,
} from '../../../src/domain/slidev-project/errors.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_SYNC')

// 実テンプレートが必要なテストは integration 側で実行するため、unit ではコマンドの
// パース / エラーマッピング / default deps factory に絞る。

interface CapturedStream {
  readonly chunks: string[]
  write: (data: string) => boolean
}

function makeStream(): CapturedStream {
  const chunks: string[] = []
  return {
    chunks,
    write(data: string): boolean {
      chunks.push(data)
      return true
    },
  }
}

// write を持つ stub をそのまま使う。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream に narrowing
  return captured as unknown as NodeJS.WritableStream
}

const temporaryRoot = useTemporaryDirectory('pecotv-slide-sync-unit-')

afterEach(() => {
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

// template 解決前にエラーするので pluginRoot はテスト用の値で足りる。
function dependencies(): { pluginRoot: string, stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream } {
  return { pluginRoot: temporaryRoot(), stdout: asStream(makeStream()), stderr: asStream(makeStream()) }
}

describe('executeSlideSync の入力エラー', () => {
  it('相対パスの dir は relative-dir になる', async () => {
    await explains('`executeSlideSync` の `dir` の検証のテストです。相対パスの `dir` を指定した場合に、例外が発生し、理由が `relative-dir` になることを確認します。')
    givenStepSync('相対パスの dir がある', () => 'relative/path')
    const error = await whenStep('相対パスの dir で executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync('relative/path', dependencies())))
    thenStepSync('reason が relative-dir になる', () => {
      expect(errorToReason(error)).toBe('relative-dir')
    })
  })

  it('存在しない絶対パスは dir-not-found になる', async () => {
    await explains('`executeSlideSync` の `dir` の検証のテストです。存在しない絶対パスを指定した場合に、例外が発生し、理由が `dir-not-found` になることを確認します。')
    const missing = givenStepSync('存在しない絶対パスがある', () => temporaryRoot('never-exists'))
    const error = await whenStep('存在しない絶対パスで executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync(missing, dependencies())))
    thenStepSync('reason が dir-not-found になる', () => {
      expect(errorToReason(error)).toBe('dir-not-found')
    })
  })

  it('slides.md 無しの dir は not-slidev-project になる', async () => {
    await explains('`executeSlideSync` の `dir` の検証のテストです。`slides.md` が存在しないディレクトリを指定した場合に、例外が発生し、理由が `not-slidev-project` になることを確認します。')
    const empty = givenStepSync('slides.md の無い空の dir がある', () => {
      const empty = temporaryRoot('empty')
      mkdirSync(empty)
      return empty
    })
    const error = await whenStep('その dir で executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync(empty, dependencies())))
    thenStepSync('reason が not-slidev-project になる', () => {
      expect(errorToReason(error)).toBe('not-slidev-project')
    })
  })

  it('ファイルの指定は not-a-directory になる', async () => {
    await explains('`executeSlideSync` の `dir` の検証のテストです。ディレクトリではなくファイルを指定した場合に、例外が発生し、理由が `not-a-directory` になることを確認します。')
    const filePath = givenStepSync('dir の代わりにファイルがある', () => {
      const filePath = temporaryRoot('a-file')
      writeFileSync(filePath, '')
      return filePath
    })
    const error = await whenStep('そのファイルで executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync(filePath, dependencies())))
    thenStepSync('reason が not-a-directory になる', () => {
      expect(errorToReason(error)).toBe('not-a-directory')
    })
  })
})

describe('executeSlideSync の結果とテーマ', () => {
  const THEME_NAME = 'slidev-theme-sample'
  const THEME_SPEC = 'git+https://example.com/org/theme.git#v1.0.1'
  const THEME_DIRECTORY = '/store/abc/v1.0.1/package'

  // Slidev のプロジェクト（theme: が package.json の依存のテーマを指す）。
  function createThemedProject(): string {
    const project = temporaryRoot('themed')
    mkdirSync(project)
    writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${THEME_NAME}\n---\n`)
    writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'themed', dependencies: { [THEME_NAME]: THEME_SPEC } }))
    return project
  }

  const relinkedTheme: EnsureThemeLinkedPort = () => Promise.resolve({
    theme: { name: THEME_NAME, spec: THEME_SPEC, directory: THEME_DIRECTORY },
    nodeModulesTarget: '/runtime/current/node_modules',
  })

  function buildDependencies(ensureThemeLinked: EnsureThemeLinkedPort): SlideSyncDependencies {
    return {
      pluginRoot: temporaryRoot('plugin'),
      stdout: asStream(makeStream()),
      stderr: asStream(makeStream()),
      ensureThemeLinked,
    }
  }

  it('同期に成功すると、data に theme を { name, spec, directory } で載せる', async () => {
    await explains('`executeSlideSync` の成功の結果のテストです。同期した場合に、結果の `theme` へ `name`・`spec`・`directory` が含まれることを確認します。')
    const project = givenStepSync('テーマを参照する Slidev のプロジェクトがある', () => createThemedProject())
    const data = await whenStep('sync を呼ぶ', async () => {
      const { data } = await executeSlideSync(project, buildDependencies(relinkedTheme))
      return data
    })
    thenStepSync('event が slide.sync.done で、theme に name・spec・directory を載せ、nodeModulesTarget を返す', () => {
      expect(data['event']).toBe('slide.sync.done')
      expect(data['theme']).toStrictEqual({ name: THEME_NAME, spec: THEME_SPEC, directory: THEME_DIRECTORY })
      expect(data['nodeModulesTarget']).toBe('/runtime/current/node_modules')
    })
  })
})

describe('errorToReason', () => {
  it('errorToReason は、ProjectDirectoryError の reason をそのまま返す', async () => {
    await explains('`errorToReason` のテストです。`relative-dir` の `ProjectDirectoryError` を渡した場合に、`relative-dir` が返ることを確認します。')
    const error = givenStepSync('errorToReason に渡す例外がある', () => new ProjectDirectoryError('m', 'relative-dir'))
    const reason = whenStepSync('errorToReason を呼ぶ', () => errorToReason(error))
    thenStepSync('渡した reason の relative-dir を返す', () => {
      expect(reason).toBe('relative-dir')
    })
  })

  it('errorToReason は、SlideSyncRuntimeError の reason をそのまま返す', async () => {
    await explains('`errorToReason` のテストです。`SlideSyncRuntimeError` を渡した場合に、`symlink-failed` が返ることを確認します。')
    const error = givenStepSync('errorToReason に渡す例外がある', () => new SlideSyncRuntimeError('m'))
    const reason = whenStepSync('errorToReason を呼ぶ', () => errorToReason(error))
    thenStepSync('渡した reason の symlink-failed を返す', () => {
      expect(reason).toBe('symlink-failed')
    })
  })

  it('errorToReason は、SlideCreateRuntimeError の reason も返す（infra 層から送出される想定）', async () => {
    await explains('`errorToReason` のテストです。`copy-failed` の `SlideCreateRuntimeError` を渡した場合に、`copy-failed` が返ることを確認します。')
    const error = givenStepSync('errorToReason に渡す例外がある', () => new SlideCreateRuntimeError('m', 'copy-failed'))
    const reason = whenStepSync('errorToReason を呼ぶ', () => errorToReason(error))
    thenStepSync('渡した reason の copy-failed を返す', () => {
      expect(reason).toBe('copy-failed')
    })
  })

  it('errorToReason は、ThemeSpecError の reason に theme- を付けた値を返す', async () => {
    await explains('`errorToReason` のテーマの指定の誤りのテストです。`tag-required` の `ThemeSpecError` を渡した場合に、`theme-tag-required` が返ることを確認します。')
    const error = givenStepSync('errorToReason に渡す例外がある', () => new ThemeSpecError('m', 'tag-required'))
    const reason = whenStepSync('errorToReason を呼ぶ', () => errorToReason(error))
    thenStepSync('reason に theme- を付けた theme-tag-required を返す', () => {
      expect(reason).toBe('theme-tag-required')
    })
  })

  it('errorToReason は、未知の Error に対して unknown を返す', async () => {
    await explains('`errorToReason` のテストです。通常の `Error` を渡した場合に、`unknown` が返ることを確認します。')
    const error = givenStepSync('errorToReason に渡す例外がある', () => new Error('m'))
    const reason = whenStepSync('errorToReason を呼ぶ', () => errorToReason(error))
    thenStepSync('unknown を返す', () => {
      expect(reason).toBe('unknown')
    })
  })
})

describe('slideSyncDefaultDependencies', () => {
  it('CLAUDE_PLUGIN_ROOT があっても読まず、pluginRoot をサーバ自身の置き場所から求める', async () => {
    await explains('`slideSyncDefaultDependencies` の既定の依存のテストです。環境変数 `CLAUDE_PLUGIN_ROOT` を設定しても、`pluginRoot` はサーバ自身の置き場所から求めた値になり、標準出力と標準エラー出力は `process` のものになることを確認します。')
    givenStepSync('環境変数 CLAUDE_PLUGIN_ROOT が別の場所を指している', () => {
      vi.stubEnv('CLAUDE_PLUGIN_ROOT', '/plugins/installed/pecot-visual')
    })
    const dependencies = whenStepSync('既定の依存を求める', () => {
      try {
        return slideSyncDefaultDependencies()
      }
      finally {
        vi.unstubAllEnvs()
      }
    })
    thenStepSync('pluginRoot がサーバ自身の置き場所になり、標準出力と標準エラー出力が process のものになる', () => {
      expect(dependencies.pluginRoot).toBe(resolvePluginRoot())
      expect(dependencies.stdout).toBe(process.stdout)
      expect(dependencies.stderr).toBe(process.stderr)
    })
  })
})
