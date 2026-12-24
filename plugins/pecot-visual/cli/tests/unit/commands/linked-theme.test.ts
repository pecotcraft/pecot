// ensureProjectThemeLinked の検証。
// 取得・印の比較・張り直しは port を差し替える（I/O 境界）。Slidev のプロジェクトの読み取りはメモリ上の ThemeFiles。

import { describe, expect, it, vi } from 'vitest'

import { ensureProjectThemeLinked } from '../../../src/commands/slidev-project/linked-theme.js'
import type { LinkedThemeDependencies } from '../../../src/commands/slidev-project/linked-theme.js'
import type { ThemeFiles } from '../../../src/domain/slidev-theme/ports.js'
import { SlideCreateRuntimeError } from '../../../src/domain/slidev-project/errors.js'
import { ThemeFetchError } from '../../../src/domain/slidev-theme/store-layout.js'
import { ThemeSpecError } from '../../../src/domain/slidev-theme/theme-spec.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'

const PROJECT = '/work/talk'
const THEME_NAME = 'slidev-theme-sample'
const THEME_DIRECTORY = '/store/abc/v1.0.0/package'
const SPEC = 'git+https://example.com/org/theme.git#v1.0.0'

function memoryFiles(texts: Readonly<Record<string, string>>): ThemeFiles {
  const stored = new Map(Object.entries(texts))
  return {
    readText: path => Promise.resolve(stored.get(path)),
    listFiles: () => Promise.resolve([]),
  }
}

function themedProject(spec = SPEC): ThemeFiles {
  return memoryFiles({
    [`${PROJECT}/slides.md`]: `---\ntheme: ${THEME_NAME}\ntitle: t\n---\n`,
    [`${PROJECT}/package.json`]: JSON.stringify({ name: 'talk', dependencies: { [THEME_NAME]: spec } }),
  })
}

interface Probes {
  readonly dependencies: LinkedThemeDependencies
  readonly fetchTheme: ReturnType<typeof vi.fn>
  readonly isLinkCurrent: ReturnType<typeof vi.fn>
  readonly linkNodeModules: ReturnType<typeof vi.fn>
  readonly syncGeneratedFiles: ReturnType<typeof vi.fn>
  readonly warn: ReturnType<typeof vi.fn>
}

function probes(overrides: Partial<{ current: boolean, storeRoot: string | undefined, files: ThemeFiles, fetchedName: string, written: readonly string[] }> = {}): Probes {
  const fetchTheme = vi.fn(() => Promise.resolve({
    name: overrides.fetchedName ?? THEME_NAME,
    directory: THEME_DIRECTORY,
    reused: true,
  }))
  const isLinkCurrent = vi.fn(() => Promise.resolve(overrides.current ?? false))
  const linkNodeModules = vi.fn(() => Promise.resolve({ nodeModulesTarget: '/runtime/current/node_modules', entries: 3 }))
  const syncGeneratedFiles = vi.fn(() => Promise.resolve(overrides.written ?? []))
  const warn = vi.fn()
  const dependencies: LinkedThemeDependencies = {
    files: overrides.files ?? themedProject(),
    dependencyRoot: '/runtime/current',
    storeRoot: () => ('storeRoot' in overrides ? overrides.storeRoot : '/store'),
    fetchTheme,
    isLinkCurrent,
    linkNodeModules,
    syncGeneratedFiles,
    warn,
  }
  return { dependencies, fetchTheme, isLinkCurrent, linkNodeModules, syncGeneratedFiles, warn }
}

describe('ensureProjectThemeLinked', () => {
  it('リンクが現在の状態と一致しない場合は、node_modules を張り直し、取得したテーマの名前と directory を返す', async () => {
    await explains('`ensureProjectThemeLinked` のリンクの更新のテストです。`isLinkCurrent` が偽の場合に、テーマを取得して `linkNodeModules` を呼び出し、`relinked` が真になり、取得したテーマの情報が返ることを確認します。')
    const { dependencies, fetchTheme, isLinkCurrent, linkNodeModules } = givenStepSync('リンクが古い状態の依存がある', () => {
      const { dependencies, fetchTheme, isLinkCurrent, linkNodeModules } = probes({ current: false })
      return { dependencies, fetchTheme, isLinkCurrent, linkNodeModules }
    })
    const result = await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies))
    thenStepSync('張り直して、取得したテーマの名前・spec・directory・node_modules の向き先を返す', () => {
      expect(result).toStrictEqual({
        relinked: true,
        regenerated: false,
        theme: { name: THEME_NAME, spec: SPEC, directory: THEME_DIRECTORY },
        nodeModulesTarget: '/runtime/current/node_modules',
      })
    })
    thenStepSync('git の指定でテーマを取得し、リンクの確認と張り直しに取得したテーマを渡す', () => {
      expect(fetchTheme).toHaveBeenCalledWith(
        { kind: 'git', url: 'https://example.com/org/theme.git', tag: 'v1.0.0' },
        expect.objectContaining({ storeRoot: '/store', baseDirectory: PROJECT, dependencyRoot: '/runtime/current' }),
      )
      const links = [{ name: THEME_NAME, directory: THEME_DIRECTORY }]
      expect(isLinkCurrent).toHaveBeenCalledWith(PROJECT, '/runtime/current', links)
      expect(linkNodeModules).toHaveBeenCalledWith(PROJECT, '/runtime/current', links)
    })
  })

  it('リンクが現在の状態と一致する場合は、node_modules を張り直さない', async () => {
    await explains('`ensureProjectThemeLinked` のリンクが最新の場合のテストです。`isLinkCurrent` が真の場合に、`linkNodeModules` が呼び出されず、`relinked` が偽になることを確認します。')
    const { dependencies, linkNodeModules } = givenStepSync('リンクが現在と一致する依存がある', () => {
      const { dependencies, linkNodeModules } = probes({ current: true })
      return { dependencies, linkNodeModules }
    })
    const result = await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies))
    thenStepSync('張り直さず、取得したテーマの情報だけを返す', () => {
      expect(result).toStrictEqual({
        relinked: false,
        regenerated: false,
        theme: { name: THEME_NAME, spec: SPEC, directory: THEME_DIRECTORY },
        nodeModulesTarget: undefined,
      })
    })
    thenStepSync('node_modules を張り直さない', () => {
      expect(linkNodeModules).not.toHaveBeenCalled()
    })
  })

  it('リンクが一致していても生成ファイルを書き直した場合は、regenerated を真にし、警告で知らせる', async () => {
    await explains('生成ファイルの再生成のテストです。`vite.config.ts` と `start.mjs` を書き直した場合に、`regenerated` が真になり、書き直したファイル名を含む警告が 1 回だけ表示されることを確認します。')
    const { dependencies, linkNodeModules, syncGeneratedFiles, warn } = givenStepSync('リンクが一致し、生成ファイルを書き換える依存がある', () => {
      const { dependencies, linkNodeModules, syncGeneratedFiles, warn } = probes({ current: true, written: ['vite.config.ts', 'start.mjs'] })
      return { dependencies, linkNodeModules, syncGeneratedFiles, warn }
    })
    const result = await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies))
    thenStepSync('張り直さず、regenerated が真でテーマの情報を返す', () => {
      expect(result).toStrictEqual({
        relinked: false,
        regenerated: true,
        theme: { name: THEME_NAME, spec: SPEC, directory: THEME_DIRECTORY },
        nodeModulesTarget: undefined,
      })
    })
    thenStepSync('生成ファイルを同期し、張り直さず、書き直したファイル名を含む警告を 1 回表示する', () => {
      expect(syncGeneratedFiles).toHaveBeenCalledWith(PROJECT, { themeName: THEME_NAME })
      expect(linkNodeModules).not.toHaveBeenCalled()
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('vite.config.ts, start.mjs'))
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('setup/vite-plugins.ts'))
    })
  })

  it('生成ファイルが現在の内容と同じ場合は、regenerated を偽にし、警告も表示しない', async () => {
    await explains('生成ファイルを書き直さない場合のテストです。`syncGeneratedFiles` が空の一覧を返した場合に、`regenerated` が偽になり、`warn` が呼び出されないことを確認します。')
    const { dependencies, warn } = givenStepSync('リンクが一致し、生成ファイルの変わらない依存がある', () => {
      const { dependencies, warn } = probes({ current: true, written: [] })
      return { dependencies, warn }
    })
    const result = await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies))
    thenStepSync('regenerated が偽で、警告は表示されない', () => {
      expect(result.regenerated).toBe(false)
      expect(warn).not.toHaveBeenCalled()
    })
  })

  it('張り直しと生成ファイルの書き直しが重なった場合は、relinked と regenerated をどちらも真にする', async () => {
    await explains('張り直しと再生成が同時に起きた場合のテストです。リンクが一致せず、生成ファイルも書き直した場合に、`relinked` と `regenerated` の両方が真になることを確認します。')
    const dependencies = givenStepSync('張り直しも生成ファイルの書き直しも起きる依存がある', () => {
      const { dependencies } = probes({ current: false, written: ['start.mjs'] })
      return dependencies
    })
    const result = await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies))
    thenStepSync('relinked と regenerated がどちらも真になる', () => {
      expect(result).toMatchObject({ relinked: true, regenerated: true })
    })
  })

  it('file: で始まる spec は、Slidev のプロジェクトを基準にして取得処理へ渡す', async () => {
    await explains('`file:` 形式のテーマの指定のテストです。`file:../theme` を指定した場合に、`fetchTheme` が `kind` が `file` の指定と、Slidev のプロジェクトの `baseDirectory` を受け取ることを確認します。')
    const { dependencies, fetchTheme } = givenStepSync('file: 指定のテーマを持つ Slidev のプロジェクトの依存がある', () => {
      const { dependencies, fetchTheme } = probes({ files: themedProject('file:../theme') })
      return { dependencies, fetchTheme }
    })
    await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => {
      await ensureProjectThemeLinked(PROJECT, dependencies)
    })
    thenStepSync('fetchTheme が file の指定と Slidev のプロジェクトの baseDirectory を受け取る', () => {
      expect(fetchTheme).toHaveBeenCalledWith({ kind: 'file', path: '../theme' }, expect.objectContaining({ baseDirectory: PROJECT }))
    })
  })

  it('theme が none の Slidev のプロジェクト（移行前の形）は、テーマを取得せず、張り直さない', async () => {
    await explains('テーマを使わない Slidev のプロジェクトのテストです。`theme: none` の場合に、`undefined` のテーマと `relinked` が偽の結果が返り、取得・リンク・生成ファイルの同期が呼び出されないことを確認します。')
    const files = givenStepSync('theme が none の Slidev のプロジェクトがある', () => {
      const files = memoryFiles({
        [`${PROJECT}/slides.md`]: '---\ntheme: none\ntitle: t\n---\n',
        [`${PROJECT}/package.json`]: JSON.stringify({ name: 'talk', dependencies: {} }),
      })
      return files
    })
    const { dependencies, fetchTheme, linkNodeModules, syncGeneratedFiles } = givenStepSync('依存の probe がある', () => {
      const { dependencies, fetchTheme, linkNodeModules, syncGeneratedFiles } = probes({ files })
      return { dependencies, fetchTheme, linkNodeModules, syncGeneratedFiles }
    })
    const result = await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies))
    thenStepSync('テーマなしで張り直さない結果を返し、取得・リンク・生成の同期を呼ばない', () => {
      expect(result).toStrictEqual({ relinked: false, regenerated: false, theme: undefined, nodeModulesTarget: undefined })
      expect(fetchTheme).not.toHaveBeenCalled()
      expect(linkNodeModules).not.toHaveBeenCalled()
      expect(syncGeneratedFiles).not.toHaveBeenCalled()
    })
  })

  it('requireTheme を指定した場合に theme が none の Slidev のプロジェクトは、theme-none の例外で終わる', async () => {
    await explains('`requireTheme` を指定したときのテストです。`theme: none` の Slidev のプロジェクトを渡した場合に、`reason` が `theme-none` の例外が発生することを確認します。')
    const files = givenStepSync('theme が none の Slidev のプロジェクトがある', () => {
      const files = memoryFiles({
        [`${PROJECT}/slides.md`]: '---\ntheme: none\ntitle: t\n---\n',
        [`${PROJECT}/package.json`]: JSON.stringify({ name: 'talk', dependencies: {} }),
      })
      return files
    })
    const dependencies = givenStepSync('依存の probe がある', () => {
      const { dependencies } = probes({ files })
      return dependencies
    })
    const failure = await whenStep('requireTheme 付きで ensureProjectThemeLinked を呼ぶ', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies, { requireTheme: true })))
    thenStepSync('reason が theme-none の例外で失敗する', () => {
      expect(failure).toMatchObject({ reason: 'theme-none' })
    })
  })

  it('requireTheme を指定した場合に pecot-theme.json のある dir は、テーマの dir だと伝えて theme-none で終わる', async () => {
    await explains('テーマ自身の `dir` を渡した場合のテストです。`pecot-theme.json` を持つ `dir` を渡した場合に、`it is a theme dir` を含む `theme-none` の例外が発生し、取得とリンクが呼び出されないことを確認します。')
    const files = givenStepSync('pecot-theme.json のあるディレクトリがある', () => {
      const files = memoryFiles({
        [`${PROJECT}/slides.md`]: '---\ntheme: none\ntitle: t\n---\n',
        [`${PROJECT}/package.json`]: JSON.stringify({ name: 'theme-package' }),
        [`${PROJECT}/pecot-theme.json`]: '{}',
      })
      return files
    })
    const { dependencies, fetchTheme, linkNodeModules, syncGeneratedFiles } = givenStepSync('依存の probe がある', () => {
      const { dependencies, fetchTheme, linkNodeModules, syncGeneratedFiles } = probes({ files })
      return { dependencies, fetchTheme, linkNodeModules, syncGeneratedFiles }
    })
    const failure = await whenStep('requireTheme 付きで呼んで失敗を受け取る', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies, { requireTheme: true })))
    thenStepSync('テーマの dir だと伝える theme-none で失敗し、取得・リンク・生成の同期を呼ばない', () => {
      expect(failure).toMatchObject({ reason: 'theme-none' })
      expect(String(failure), 'テーマの dir だと伝えていない').toContain('it is a theme dir')
      expect(fetchTheme).not.toHaveBeenCalled()
      expect(linkNodeModules).not.toHaveBeenCalled()
      expect(syncGeneratedFiles).not.toHaveBeenCalled()
    })
  })

  it('テーマの保管場所を決定できない場合は、取得の失敗として unknown の ThemeFetchError が発生する', async () => {
    await explains('テーマの保管場所の決定のテストです。`storeRoot` が `undefined` を返す場合に、`reason` が `unknown` の `ThemeFetchError` が発生し、`fetchTheme` が呼び出されないことを確認します。')
    const { dependencies, fetchTheme } = givenStepSync('保管場所を決められない依存がある', () => {
      const { dependencies, fetchTheme } = probes({ storeRoot: undefined })
      return { dependencies, fetchTheme }
    })
    const failure = await whenStep('ensureProjectThemeLinked を呼んで失敗を受け取る', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies)))
    thenStepSync('unknown の ThemeFetchError で失敗し、テーマを取得しない', () => {
      expect(failure).toBeInstanceOf(ThemeFetchError)
      expect(failure).toMatchObject({ reason: 'unknown' })
      expect(fetchTheme).not.toHaveBeenCalled()
    })
  })

  it('dependencies のキーと取得したテーマの name が一致しない場合は、リンクせずに theme-name-mismatch で終わる', async () => {
    await explains('テーマの名前の整合のテストです。取得したテーマの名前が `dependencies` のキーと異なる場合に、`theme-name-mismatch` の例外が発生し、`linkNodeModules` が呼び出されないことを確認します。')
    const { dependencies, linkNodeModules } = givenStepSync('取得したテーマの名前に食い違いを持つ依存がある', () => {
      const { dependencies, linkNodeModules } = probes({ fetchedName: 'slidev-theme-other' })
      return { dependencies, linkNodeModules }
    })
    const failure = await whenStep('ensureProjectThemeLinked を呼んで失敗を受け取る', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies)))
    thenStepSync('食い違った名前を含む theme-name-mismatch で失敗し、リンクしない', () => {
      expect(failure).toBeInstanceOf(SlideCreateRuntimeError)
      expect(failure).toMatchObject({ reason: 'theme-name-mismatch' })
      expect(failure instanceof Error ? failure.message : '').toContain('slidev-theme-other')
      expect(linkNodeModules).not.toHaveBeenCalled()
    })
  })

  it('registry の版など git でも file: でもない指定は、テーマを取得せず、張り直さない（依存の管理は利用者に任せる）', async () => {
    await explains('取得の対象外の指定のテストです。`^1.0.0` を指定した場合に、`undefined` のテーマと `relinked` が偽の結果が返り、取得・リンクの確認・張り直しが呼び出されないことを確認します。')
    const { dependencies, fetchTheme, isLinkCurrent, linkNodeModules, syncGeneratedFiles } = givenStepSync('registry の版を指定した Slidev のプロジェクトの依存がある', () => {
      const { dependencies, fetchTheme, isLinkCurrent, linkNodeModules, syncGeneratedFiles } = probes({ files: themedProject('^1.0.0') })
      return { dependencies, fetchTheme, isLinkCurrent, linkNodeModules, syncGeneratedFiles }
    })
    const result = await whenStep('Slidev のプロジェクトを渡して ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies))
    thenStepSync('テーマなしで張り直さない結果を返し、取得・リンク確認・張り直し・生成の同期を呼ばない', () => {
      expect(result).toStrictEqual({ relinked: false, regenerated: false, theme: undefined, nodeModulesTarget: undefined })
      expect(fetchTheme).not.toHaveBeenCalled()
      expect(isLinkCurrent).not.toHaveBeenCalled()
      expect(linkNodeModules).not.toHaveBeenCalled()
      expect(syncGeneratedFiles).not.toHaveBeenCalled()
    })
  })

  it('取得しない指定でも、Slidev のプロジェクトの node_modules にテーマが存在する場合は、その directory を返す', async () => {
    await explains('利用者が管理するテーマの解決のテストです。`^0.25.0` を指定し、`node_modules` にテーマが存在する場合に、そのパスを `directory` とするテーマが返り、`fetchTheme` が呼び出されないことを確認します。')
    const files = givenStepSync('node_modules にテーマのある Slidev のプロジェクトがある', () => {
      const files = memoryFiles({
        [`${PROJECT}/slides.md`]: `---\ntheme: ${THEME_NAME}\n---\n`,
        [`${PROJECT}/package.json`]: JSON.stringify({ name: 'talk', dependencies: { [THEME_NAME]: '^0.25.0' } }),
        [`${PROJECT}/node_modules/${THEME_NAME}/package.json`]: '{}',
      })
      return files
    })
    const { dependencies, fetchTheme } = givenStepSync('依存の probe がある', () => {
      const { dependencies, fetchTheme } = probes({ files })
      return { dependencies, fetchTheme }
    })
    const result = await whenStep('requireTheme 付きで ensureProjectThemeLinked を呼ぶ', async () => await ensureProjectThemeLinked(PROJECT, dependencies, { requireTheme: true }))
    thenStepSync('node_modules のテーマを directory にして返し、張り直さず、取得しない', () => {
      expect(result.theme).toStrictEqual({ name: THEME_NAME, spec: '^0.25.0', directory: `${PROJECT}/node_modules/${THEME_NAME}` })
      expect(result.relinked).toBe(false)
      expect(fetchTheme).not.toHaveBeenCalled()
    })
  })

  it('取得しない指定のテーマが node_modules に存在しない場合は、requireTheme で theme-unlinked の例外が発生する', async () => {
    await explains('テーマが存在しない場合のテストです。`^1.0.0` を指定し、`node_modules` にテーマが存在しない状態で `requireTheme` を指定した場合に、`theme-unlinked` の例外が発生することを確認します。')
    const { dependencies, fetchTheme } = givenStepSync('registry の版を指定した Slidev のプロジェクトの依存がある', () => {
      const { dependencies, fetchTheme } = probes({ files: themedProject('^1.0.0') })
      return { dependencies, fetchTheme }
    })
    const failure = await whenStep('requireTheme 付きで ensureProjectThemeLinked を呼ぶ', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies, { requireTheme: true })))
    thenStepSync('reason が theme-unlinked の例外で失敗し、テーマを取得しない', () => {
      expect(failure).toMatchObject({ reason: 'theme-unlinked' })
      expect(fetchTheme).not.toHaveBeenCalled()
    })
  })

  it('取得しない指定のテーマの解決で想定外の読み取りエラーが発生した場合は、握りつぶさずに送出する', async () => {
    await explains('想定外の読み取りエラーのテストです。`node_modules` 配下の読み取りが `EACCES` で失敗した場合に、`EACCES` を含む例外がそのまま発生することを確認します。')
    const files = givenStepSync('node_modules の読み取りを EACCES で失敗させる Slidev のプロジェクトがある', () => {
      const base = themedProject('^0.25.0')
      const files: ThemeFiles = {
        listFiles: directory => base.listFiles(directory),
        readText: path => (path.includes('/node_modules/')
          ? Promise.reject(new Error('EACCES: permission denied'))
          : base.readText(path)),
      }
      return files
    })
    const dependencies = givenStepSync('依存の probe がある', () => {
      const { dependencies } = probes({ files })
      return dependencies
    })
    const failure = await whenStep('ensureProjectThemeLinked を呼んで失敗を受け取る', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies)))
    thenStepSync('EACCES を含む読み取りエラーをそのまま送出する', () => {
      expect(failure).toBeInstanceOf(Error)
      expect(failure).toHaveProperty('message', expect.stringContaining('EACCES'))
    })
  })

  it('タグが指定されていない git の指定は、取得の指定の誤りとして ThemeSpecError で終わる', async () => {
    await explains('タグのない `git` の指定のテストです。`#` 以降のタグを含まない URL を指定した場合に、`ThemeSpecError` が発生し、`fetchTheme` が呼び出されないことを確認します。')
    const { dependencies, fetchTheme } = givenStepSync('タグの無い git 指定の依存がある', () => {
      const { dependencies, fetchTheme } = probes({ files: themedProject('git+https://example.com/org/theme.git') })
      return { dependencies, fetchTheme }
    })
    const failure = await whenStep('ensureProjectThemeLinked を呼んで失敗を受け取る', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies)))
    thenStepSync('ThemeSpecError で失敗し、テーマを取得しない', () => {
      expect(failure).toBeInstanceOf(ThemeSpecError)
      expect(fetchTheme).not.toHaveBeenCalled()
    })
  })

  it('取得に失敗した場合は、その例外をそのまま送出し、張り直さない', async () => {
    await explains('取得の失敗のテストです。`fetchTheme` が `ThemeFetchError` で失敗した場合に、同じ `reason` の例外が発生し、`linkNodeModules` が呼び出されないことを確認します。')
    const { dependencies, fetchTheme, linkNodeModules } = givenStepSync('依存の probe がある', () => {
      const { dependencies, fetchTheme, linkNodeModules } = probes()
      return { dependencies, fetchTheme, linkNodeModules }
    })
    givenStepSync('取得が接続エラーで失敗する', () => {
      fetchTheme.mockRejectedValueOnce(new ThemeFetchError('接続できません', 'connection'))
    })
    const failure = await whenStep('ensureProjectThemeLinked を呼んで失敗を受け取る', async () => await rejectionOf(ensureProjectThemeLinked(PROJECT, dependencies)))
    thenStepSync('取得の失敗と同じ reason の例外で失敗し、張り直さない', () => {
      expect(failure).toMatchObject({ reason: 'connection' })
      expect(linkNodeModules).not.toHaveBeenCalled()
    })
  })
})
