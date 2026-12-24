// commands/slidev-project/sync.ts の unit test。
// 入力エラーの reason と、結果の data・テーマの扱い・default deps factory を見る。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  SlideSyncRuntimeError,
  SlideSyncUsageError,
  errorToReason,
  executeSlideSync,
  runSlideSyncDirectly,
  slideSyncDefaultDependencies,
} from '../../../src/commands/slidev-project/sync.js'
import type { SlideSyncDependencies, SlideSyncOptions } from '../../../src/commands/slidev-project/sync.js'
import type { EnsureThemeLinkedPort } from '../../../src/domain/slidev-project/sync.js'
import { viteConfigSource } from '../../../src/domain/slidev-project/generated-files.js'
import { ThemeSpecError } from '../../../src/domain/slidev-theme/theme-spec.js'
import { resolvePluginRoot } from '../../../src/infra/_shared/plugin-root.js'
import {
  SlideCreateRuntimeError,
} from '../../../src/domain/slidev-project/errors.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { seedDependencyRoot } from '../../_helpers/dependency-probes.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'
import { verifies } from '../../_helpers/verifies.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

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

describe('SlideSyncUsageError / SlideSyncRuntimeError re-export', () => {
  it('コマンドのモジュールから、例外の型が再エクスポートされる', async () => {
    await explains('例外の型の再エクスポートのテストです。`SlideSyncUsageError` と `SlideSyncRuntimeError` を作成した場合に、それぞれ渡した `reason` を保持していることを確認します。')
    const errors = givenStepSync('再エクスポートされた 2 つの例外を作る', () => ({
      usage: new SlideSyncUsageError('x', 'relative-dir'),
      runtime: new SlideSyncRuntimeError('y', 'unknown'),
    }))
    const reasons = whenStepSync('それぞれの reason を読む', () => ({ usage: errors.usage.reason, runtime: errors.runtime.reason }))
    thenStepSync('それぞれ渡した reason を保持している', () => {
      expect(reasons).toStrictEqual({ usage: 'relative-dir', runtime: 'unknown' })
    })
  })
})

// template 解決前にエラーするので pluginRoot はテスト用の値で足りる。
function dependencies(): { pluginRoot: string, stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream } {
  return { pluginRoot: temporaryRoot(), stdout: asStream(makeStream()), stderr: asStream(makeStream()) }
}

describe('executeSlideSync の入力エラー', () => {
  it('相対パスの dir は relative-dir になる', async () => {
    await explains('`executeSlideSync` の `dir` の検証のテストです。相対パスの `dir` を指定した場合に、例外が発生し、理由が `relative-dir` になることを確認します。')
    givenStepSync('相対パスの dir がある', () => 'relative/path')
    const error = await whenStep('相対パスの dir で executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync({ dir: 'relative/path', nodeModulesOnly: false }, dependencies())))
    thenStepSync('reason が relative-dir になる', () => {
      expect(errorToReason(error)).toBe('relative-dir')
    })
  })

  it('存在しない絶対パスは dir-not-found になる', async () => {
    await explains('`executeSlideSync` の `dir` の検証のテストです。存在しない絶対パスを指定した場合に、例外が発生し、理由が `dir-not-found` になることを確認します。')
    const missing = givenStepSync('存在しない絶対パスがある', () => temporaryRoot('never-exists'))
    const error = await whenStep('存在しない絶対パスで executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync({ dir: missing, nodeModulesOnly: false }, dependencies())))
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
    const error = await whenStep('その dir で executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync({ dir: empty, nodeModulesOnly: false }, dependencies())))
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
    const error = await whenStep('そのファイルで executeSlideSync を呼んで失敗を受け取る', async () => await rejectionOf(executeSlideSync({ dir: filePath, nodeModulesOnly: false }, dependencies())))
    thenStepSync('reason が not-a-directory になる', () => {
      expect(errorToReason(error)).toBe('not-a-directory')
    })
  })
})

function createLegacyProject(): string {
  const project = temporaryRoot('legacy')
  mkdirSync(project)
  writeFileSync(path.join(project, 'slides.md'), '---\ntheme: none\n---\n')
  return project
}

const withoutTheme: EnsureThemeLinkedPort = () => Promise.resolve({ relinked: false, regenerated: false, theme: undefined, nodeModulesTarget: undefined })

describe('executeSlideSync の結果とテーマ', () => {
  const THEME_NAME = 'slidev-theme-sample'
  const THEME_SPEC = 'git+https://example.com/org/theme.git#v1.0.1'
  const THEME_DIRECTORY = '/store/abc/v1.0.1/package'

  // 移行済みの Slidev のプロジェクト（theme: が package.json の依存のテーマを指す）。
  function createMigratedProject(): string {
    const project = temporaryRoot('migrated')
    mkdirSync(project)
    writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${THEME_NAME}\n---\n`)
    writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'migrated', dependencies: { [THEME_NAME]: THEME_SPEC } }))
    return project
  }

  const relinkedTheme: EnsureThemeLinkedPort = () => Promise.resolve({
    relinked: true, regenerated: false,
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

  it('移行済みの Slidev のプロジェクトの通常 sync は、data に theme を { name, spec, directory } で載せ、移行はしない', async () => {
    await explains('`executeSlideSync` の通常の同期のテストです。移行済みの Slidev のプロジェクトを同期した場合に、結果の `theme` へ `name`・`spec`・`directory` が含まれ、移行は行わないことを確認します。')
    const project = givenStepSync('移行済みの Slidev のプロジェクトがある', () => createMigratedProject())
    const data = await whenStep('通常の sync を呼ぶ', async () => {
      const { data } = await executeSlideSync({ dir: project, nodeModulesOnly: false }, buildDependencies(relinkedTheme))
      return data
    })
    thenStepSync('event が slide.sync.done で、theme に name・spec・directory を載せ、nodeModulesTarget を返し、移行の情報が null になる', () => {
      expect(data['event']).toBe('slide.sync.done')
      expect(data['theme']).toStrictEqual({ name: THEME_NAME, spec: THEME_SPEC, directory: THEME_DIRECTORY })
      expect(data['nodeModulesTarget']).toBe('/runtime/current/node_modules')
      expect(data['nodeModulesOnly']).toBe(false)
      expect(data['migration']).toBeNull()
    })
  })

  it('nodeModulesOnly は、data に nodeModulesOnly と theme を載せる', async () => {
    await explains('`executeSlideSync` の `nodeModulesOnly` のテストです。移行済みの Slidev のプロジェクトへ `nodeModulesOnly` を指定した場合に、結果へ `nodeModulesOnly` と `theme` が含まれることを確認します。')
    const project = givenStepSync('移行済みの Slidev のプロジェクトがある', () => createMigratedProject())
    const data = await whenStep('nodeModulesOnly で sync を呼ぶ', async () => {
      const { data } = await executeSlideSync({ dir: project, nodeModulesOnly: true }, buildDependencies(relinkedTheme))
      return data
    })
    thenStepSync('data に nodeModulesOnly が真で、theme の name と spec を載せる', () => {
      expect(data['nodeModulesOnly']).toBe(true)
      expect(data['theme']).toMatchObject({ name: THEME_NAME, spec: THEME_SPEC })
    })
  })

  it('nodeModulesOnly でテーマ無しの Slidev のプロジェクトは、theme を null にして依存ルートの node_modules を指す', async () => {
    await explains('`executeSlideSync` の `nodeModulesOnly` のテストです。テーマのない Slidev のプロジェクトへ `nodeModulesOnly` を指定した場合に、`theme` が `null` になり、依存ルートの `node_modules` を指すことを確認します。')
    const project = givenStepSync('テーマ無しの Slidev のプロジェクトがある', () => createLegacyProject())
    const pluginRoot = givenStepSync('依存ルートがある', () => {
      const pluginRoot = temporaryRoot('plugin')
      seedDependencyRoot(pluginRoot)
      return pluginRoot
    })
    const data = await whenStep('nodeModulesOnly で sync を呼ぶ', async () => {
      const { data } = await executeSlideSync(
        { dir: project, nodeModulesOnly: true },
        { ...buildDependencies(withoutTheme), pluginRoot },
      )
      return data
    })
    thenStepSync('theme が null で、nodeModulesTarget が依存ルートの node_modules になる', () => {
      expect(data['theme']).toBeNull()
      expect(data['nodeModulesTarget']).toBe(path.join(pluginRoot, 'node_modules'))
    })
  })

  it('package.json を読み込めない移行済みの Slidev のプロジェクトは、コピーへ進まず、theme-unlinked で止まる', async () => {
    await explains('`package.json` が不正な場合のテストです。JSON として不正な `package.json` を指定した場合に、`reason` が `theme-unlinked` で、テーマの処理が呼び出されず、ファイルが変更されないことを確認します。')
    const project = givenStepSync('不正な package.json を持つ移行済み Slidev のプロジェクトがある', () => {
      const project = createMigratedProject()
      writeFileSync(path.join(project, 'package.json'), '{ "dependencies": { ')
      return project
    })
    const ensureThemeLinked = givenStepSync('ensureThemeLinked の stub がある', () => vi.fn<EnsureThemeLinkedPort>())
    const error = await whenStep('sync を呼んで失敗を受け取る', async () => {
      const error = await rejectionOf(executeSlideSync(
        { dir: project, nodeModulesOnly: false },
        buildDependencies(ensureThemeLinked),
      ))
      return error
    })
    thenStepSync('reason が theme-unlinked で、テーマの処理を呼ばず、layouts をコピーせず、package.json を書き換えない', () => {
      expect(errorToReason(error)).toBe('theme-unlinked')
      expect(ensureThemeLinked).not.toHaveBeenCalled()
      expect(existsSync(path.join(project, 'layouts'))).toBe(false)
      expect(readFileSync(path.join(project, 'package.json'), 'utf8')).toBe('{ "dependencies": { ')
    })
  })
})

const NO_STORE_ROOT = (): string | undefined => undefined

describe('slide_sync の theme 指定 (移行前の Slidev のプロジェクト)', () => {
  const THEME_FIXTURE = path.resolve(import.meta.dirname, '..', '..', 'fixtures', 'themes', 'with-declaration')
  const THEME_NAME = 'slidev-theme-pecotv-test-declared'

  // 移行前の Slidev のプロジェクト。テンプレートのコピーに当たる名前と、作品を持つ。
  function createLegacyProjectWithWork(): string {
    const project = temporaryRoot('legacy-work')
    mkdirSync(path.join(project, 'layouts'), { recursive: true })
    mkdirSync(path.join(project, 'pages', '_references'), { recursive: true })
    mkdirSync(path.join(project, 'public', 'assets'), { recursive: true })
    mkdirSync(path.join(project, 'public', 'slides'), { recursive: true })
    writeFileSync(path.join(project, 'layouts', 'cover.vue'), '<template />')
    writeFileSync(path.join(project, 'pages', '_references', 'cover.yaml'), 'x: 1\n')
    writeFileSync(path.join(project, 'pages', 'cover.md'), 'COVER')
    writeFileSync(path.join(project, 'public', 'slides', 'a.txt'), 'A')
    writeFileSync(path.join(project, '.gitignore'), 'node_modules\n')
    writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'legacy-work', dependencies: { vue: '1' } }))
    writeFileSync(path.join(project, 'slides.md'), '---\ntheme: none\ntitle: Legacy\n---\n# 表紙\n')
    return project
  }

  function buildDependencies(pluginRoot: string): SlideSyncDependencies {
    return {
      pluginRoot,
      stdout: asStream(makeStream()),
      stderr: asStream(makeStream()),
      themeStoreRoot: () => temporaryRoot('store'),
      fetchTheme: () => Promise.resolve({ name: THEME_NAME, directory: THEME_FIXTURE, reused: false }),
    }
  }

  async function failureOf(options: Readonly<SlideSyncOptions>): Promise<{ error: unknown, reason: string, detail: string }> {
    const pluginRoot = temporaryRoot('plugin')
    const error = await rejectionOf(executeSlideSync(options, buildDependencies(pluginRoot)))
    return { error, reason: errorToReason(error), detail: error instanceof Error ? error.message : '' }
  }

  it('theme が無ければ theme-required で、MCP の打ち方を示し、何も消さない', async () => {
    await explains('`executeSlideSync` のテーマの必須の検証のテストです。移行前の Slidev のプロジェクトに `theme` を指定しなかった場合に、理由が `theme-required` で、`slide_sync` の使い方を示すことを確認します。既存のファイルを削除しないことも確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const failure = await whenStep('theme 指定なしで失敗を受け取る', async () => {
      const failure = await failureOf({ dir: project, nodeModulesOnly: false })
      return failure
    })
    thenStepSync('reason が theme-required で、slide_sync の使い方を示し、layouts が残る', () => {
      expect(failure.error).toBeInstanceOf(Error)
      expect(failure.reason).toBe('theme-required')
      expect(failure.detail).toContain('slide_sync')
      expect(existsSync(path.join(project, 'layouts'))).toBe(true)
    })
  })

  it('nodeModulesOnly との同時指定は theme-with-node-modules-only', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-08')
    await explains('`executeSlideSync` の引数の組み合わせの検証のテストです。`nodeModulesOnly` と `theme` を同時に指定した場合に、理由が `theme-with-node-modules-only` になることを確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const failure = await whenStep('theme と nodeModulesOnly を同時に指定して失敗を受け取る', async () => {
      const failure = await failureOf({ dir: project, theme: 'file:/abs/theme', nodeModulesOnly: true })
      return failure
    })
    thenStepSync('reason が theme-with-node-modules-only になる', () => {
      expect(failure.error).toBeInstanceOf(Error)
      expect(failure.reason).toBe('theme-with-node-modules-only')
    })
  })

  it('解釈できない theme は usage error で、何も消さない', async () => {
    await explains('`executeSlideSync` の `theme` の指定の検証のテストです。タグのない `git+` の URL を指定した場合に、理由が `theme-tag-required` になり、既存のファイルを削除しないことを確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const failure = await whenStep('タグの無い git の theme で失敗を受け取る', async () => {
      const failure = await failureOf({ dir: project, theme: 'git+https://example.com/org/theme.git', nodeModulesOnly: false })
      return failure
    })
    thenStepSync('reason が theme-tag-required で、layouts が残り、slides.md が theme: none のままになる', () => {
      expect(failure.error).toBeInstanceOf(Error)
      expect(failure.reason).toBe('theme-tag-required')
      expect(existsSync(path.join(project, 'layouts'))).toBe(true)
      expect(readFileSync(path.join(project, 'slides.md'), 'utf8')).toContain('theme: none')
    })
  })

  it('依存ルートの実体が存在しない場合は、取得の前に止まり、何も削除しない', async () => {
    await explains('依存ルートの事前の確認のテストです。`node_modules` が存在しない状態で移行する場合に、`reason` が `symlink-failed` で、`fetchTheme` が呼び出されず、`layouts` が残ることを確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const { fetchTheme, noRuntimeRoot } = givenStepSync('呼ばれない取得と、実体の無い依存ルートがある', () => {
      const fetchTheme = vi.fn()
      const noRuntimeRoot = temporaryRoot('no-runtime')
      return { fetchTheme, noRuntimeRoot }
    })
    const error = await whenStep('実体の無い依存ルートで sync を呼んで失敗を受け取る', async () => {
      const error = await rejectionOf(executeSlideSync(
        { dir: project, theme: 'file:/abs/theme', nodeModulesOnly: false },
        { ...buildDependencies(noRuntimeRoot), fetchTheme },
      ))
      return error
    })
    thenStepSync('reason が symlink-failed で、取得を呼ばず、layouts が残る', () => {
      expect(errorToReason(error)).toBe('symlink-failed')
      expect(fetchTheme).not.toHaveBeenCalled()
      expect(existsSync(path.join(project, 'layouts'))).toBe(true)
    })
  })

  it('テーマの保管場所を決定できない場合は、theme-unknown で止まり、何も削除しない', async () => {
    await explains('テーマの保管場所の決定のテストです。`themeStoreRoot` が `undefined` を返す場合に、`reason` が `theme-unknown` で、終了コードが 1 になり、`layouts` が残ることを確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const pluginRoot = givenStepSync('依存ルートがある', () => {
      const pluginRoot = temporaryRoot('plugin')
      seedDependencyRoot(pluginRoot)
      return pluginRoot
    })
    const error = await whenStep('保管場所を返さない依存で sync を呼んで失敗を受け取る', async () => {
      const error = await rejectionOf(executeSlideSync(
        { dir: project, theme: 'file:/abs/theme', nodeModulesOnly: false },
        { ...buildDependencies(pluginRoot), themeStoreRoot: NO_STORE_ROOT },
      ))
      return error
    })
    thenStepSync('reason が theme-unknown で、layouts が残る', () => {
      expect(errorToReason(error)).toBe('theme-unknown')
      expect(existsSync(path.join(project, 'layouts'))).toBe(true)
    })
  })

  it('移行すると、data に消した名前・テーマ・移行の情報を載せる', async () => {
    await explains('`executeSlideSync` の移行のテストです。移行前の Slidev のプロジェクトを `theme` つきで同期した場合に、結果へ削除した名前の一覧と移行の情報が含まれることを確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const pluginRoot = givenStepSync('依存ルートがある', () => {
      const pluginRoot = temporaryRoot('plugin')
      seedDependencyRoot(pluginRoot)
      return pluginRoot
    })
    const data = await whenStep('theme を指定して sync を呼ぶ', async () => {
      const { data } = await executeSlideSync(
        { dir: project, theme: `file:${THEME_FIXTURE}`, nodeModulesOnly: false },
        buildDependencies(pluginRoot),
      )
      return data
    })
    thenStepSync('event が slide.sync.done で、消した名前と theme の name・spec・directory を載せ、警告が空になる', () => {
      expect(data['event']).toBe('slide.sync.done')
      expect(data['migration']).toStrictEqual({ removed: ['layouts', 'pages/_references', 'public/assets'] })
      expect(data['theme']).toStrictEqual({
        name: THEME_NAME,
        spec: `file:${path.relative(project, THEME_FIXTURE)}`,
        directory: THEME_FIXTURE,
      })
      expect(data['warnings']).toStrictEqual([])
    })
  })

  it('runSlideSyncDirectly で移行し、作品と .gitignore を残して、テーマ付きの生成物を書く', async () => {
    await explains('`runSlideSyncDirectly` の移行のテストです。移行前の Slidev のプロジェクトを同期した場合に、作品と `.gitignore` を残し、テーマに基づく生成物を書き出すことを確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const pluginRoot = givenStepSync('依存ルートがある', () => {
      const pluginRoot = temporaryRoot('plugin')
      seedDependencyRoot(pluginRoot)
      return pluginRoot
    })
    const summary = await whenStep('runSlideSyncDirectly で移行する', async () => {
      const summary = await runSlideSyncDirectly(project, { nodeModulesOnly: false, theme: `file:${THEME_FIXTURE}` }, {
        pluginRoot,
        stdout: asStream(makeStream()),
        stderr: asStream(makeStream()),
        themeStoreRoot: () => temporaryRoot('store'),
        fetchTheme: () => Promise.resolve({ name: THEME_NAME, directory: THEME_FIXTURE, reused: false }),
      })
      return summary
    })
    const migratedPackage = whenStepSync('移行後の package.json を読む', () => {
      const migratedPackage: unknown = JSON.parse(readFileSync(path.join(project, 'package.json'), 'utf8'))
      return migratedPackage
    })
    thenStepSync('要約の mode が migrate で、removed に消した名前を載せる', () => {
      expect(summary.mode).toBe('migrate')
      expect(summary.removed).toStrictEqual(['layouts', 'pages/_references', 'public/assets'])
    })
    thenStepSync('slides.md の theme がテーマ名に書き換わり、ほかの内容は変わらない', () => {
      expect(readFileSync(path.join(project, 'slides.md'), 'utf8')).toBe(`---\ntheme: ${THEME_NAME}\ntitle: Legacy\n---\n# 表紙\n`)
    })
    thenStepSync('package.json が、作品の名前を保ち、テーマへの依存だけを持つ形に書き換わる', () => {
      expect(migratedPackage).toStrictEqual({
        name: 'legacy-work',
        version: '0.0.0',
        private: true,
        type: 'module',
        dependencies: { [THEME_NAME]: `file:${path.relative(project, THEME_FIXTURE)}` },
      })
    })
    thenStepSync('作品と .gitignore が残り、テンプレートのコピーは消え、vite.config.ts がテーマ付きで書かれ、テーマが node_modules にリンクされる', () => {
      expect(readFileSync(path.join(project, 'pages', 'cover.md'), 'utf8')).toBe('COVER')
      expect(readFileSync(path.join(project, 'public', 'slides', 'a.txt'), 'utf8')).toBe('A')
      expect(readFileSync(path.join(project, '.gitignore'), 'utf8')).toBe('node_modules\n')
      expect(existsSync(path.join(project, 'layouts'))).toBe(false)
      expect(readFileSync(path.join(project, 'vite.config.ts'), 'utf8')).toBe(viteConfigSource({ themeName: THEME_NAME }))
      expect(existsSync(path.join(project, 'node_modules', THEME_NAME))).toBe(true)
    })
  })

  it('テーマの取得中の警告は、標準エラーに出力する', async () => {
    await explains('取得中の警告の出力のテストです。`fetchTheme` が警告を出した場合に、標準エラーに `warning: 取得の警告` が含まれることを確認します。')
    const project = givenStepSync('作品のある移行前の Slidev のプロジェクトがある', () => createLegacyProjectWithWork())
    const pluginRoot = givenStepSync('依存ルートがある', () => {
      const pluginRoot = temporaryRoot('plugin')
      seedDependencyRoot(pluginRoot)
      return pluginRoot
    })
    const stderr = givenStepSync('警告を受ける標準エラーがある', () => makeStream())
    await whenStep('取得中に警告を出すテーマで runSlideSyncDirectly を呼ぶ', async () => {
      await runSlideSyncDirectly(project, { nodeModulesOnly: false, theme: `file:${THEME_FIXTURE}` }, {
        pluginRoot,
        stdout: asStream(makeStream()),
        stderr: asStream(stderr),
        themeStoreRoot: () => temporaryRoot('store'),
        fetchTheme: (_spec, options) => {
          options.warn?.('取得の警告')
          return Promise.resolve({ name: THEME_NAME, directory: THEME_FIXTURE, reused: false })
        },
      })
    })
    thenStepSync('標準エラーに warning: 取得の警告 が含まれる', () => {
      expect(stderr.chunks.join('')).toContain('warning: 取得の警告')
    })
  })
})

describe('runSlideSyncDirectly helper', () => {
  it('相対パスを渡した場合は、assertProjectDirectory が SlideSyncUsageError を発生させる', async () => {
    await explains('`runSlideSyncFromCli` の入力の検証のテストです。相対パスの `--dir` を渡した場合に、`SlideSyncUsageError` が発生することを確認します。')
    const { stdout, stderr } = givenStepSync('標準出力と標準エラーがある', () => {
      const stdout = asStream(makeStream())
      const stderr = asStream(makeStream())
      return { stdout, stderr }
    })
    const error = await whenStep('相対パスで runSlideSyncDirectly を呼んで失敗を受け取る', async () => await rejectionOf(
      runSlideSyncDirectly('relative/p', { nodeModulesOnly: false }, {
        pluginRoot: temporaryRoot(),
        stdout,
        stderr,
      }),
    ))
    thenStepSync('SlideSyncUsageError で失敗する', () => {
      expect(error).toBeInstanceOf(SlideSyncUsageError)
    })
  })
})

describe('errorToReason', () => {
  it('errorToReason は、SlideSyncUsageError の reason をそのまま返す', async () => {
    await explains('`errorToReason` のテストです。`relative-dir` の `SlideSyncUsageError` を渡した場合に、`relative-dir` が返ることを確認します。')
    const error = givenStepSync('errorToReason に渡す例外がある', () => new SlideSyncUsageError('m', 'relative-dir'))
    const reason = whenStepSync('errorToReason を呼ぶ', () => errorToReason(error))
    thenStepSync('渡した reason の relative-dir を返す', () => {
      expect(reason).toBe('relative-dir')
    })
  })

  it('errorToReason は、SlideSyncRuntimeError の reason をそのまま返す', async () => {
    await explains('`errorToReason` のテストです。`symlink-failed` の `SlideSyncRuntimeError` を渡した場合に、`symlink-failed` が返ることを確認します。')
    const error = givenStepSync('errorToReason に渡す例外がある', () => new SlideSyncRuntimeError('m', 'symlink-failed'))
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
