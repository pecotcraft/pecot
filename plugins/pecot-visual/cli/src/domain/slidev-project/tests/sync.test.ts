// domain/slidev-project/sync.ts の unit test。
// fs と取得を fake の port に差し替え、判定の 3 通り・移行の手順・失敗時に何も消えないことを確かめる。

import { describe, expect, it, vi } from 'vitest'

import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { ThemeFetchError } from '../../slidev-theme/store-layout.js'
import type { ProjectThemeKind } from '../../slidev-theme/project-theme.js'
import { ThemeResolveError } from '../../slidev-theme/project-theme.js'
import { SlideCreateRuntimeError } from '../errors.js'
import {
  SlideSyncRuntimeError,
  SlideSyncUsageError,
  assertProjectDirectory,
  runSlideSync,
} from '../sync.js'
import type {
  EnsureThemeLinkedPort,
  PreparedTheme,
  SlideSyncDependencies,
  SlideSyncFsAdapter,
} from '../sync.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

interface FakeFsState {
  exists: boolean
  isDirectory: boolean
  hasSlidesMd: boolean
  slidesMd?: string
  removed?: readonly string[]
}

interface FakeFs {
  readonly adapter: SlideSyncFsAdapter
  /**
  副作用の呼び出しを、呼ばれた順に残す。
  */
  readonly events: string[]
  readonly written: { slidesMd: string | undefined, packageJson: string | undefined }
}

const DEFAULT_SLIDES_MD = '---\ntheme: none\ntitle: Demo\n---\n'

function buildFs(
  state: Readonly<FakeFsState>,
  hooks?: Readonly<Partial<SlideSyncFsAdapter>>,
): FakeFs {
  const events: string[] = []
  const written: { slidesMd: string | undefined, packageJson: string | undefined } = { slidesMd: undefined, packageJson: undefined }
  const adapter: SlideSyncFsAdapter = {
    // eslint-disable-next-line @typescript-eslint/require-await -- fake adapter は同期実装で十分
    projectDirectoryExists: async () => ({ exists: state.exists, isDirectory: state.isDirectory }),
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    doesSlidesMdExist: async () => state.hasSlidesMd,
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    readSlidesMd: async () => {
      events.push('readSlidesMd')
      return state.slidesMd ?? DEFAULT_SLIDES_MD
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    writeSlidesMd: async (_directory: string, content: string) => {
      events.push('writeSlidesMd')
      written.slidesMd = content
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    removeTemplateEntries: async () => {
      events.push('remove')
      return state.removed ?? ['layouts', 'components']
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    writePackageJson: async (_directory: string, content: string) => {
      events.push('writePackageJson')
      written.packageJson = content
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    syncGeneratedFiles: async () => {
      events.push('generated')
      return []
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- 同上
    linkNodeModules: async () => {
      events.push('link')
      return { nodeModulesTarget: '/abs/plugin/node_modules', entries: 3 }
    },
    ...hooks,
  }
  return { adapter, events, written }
}

const PREPARED: PreparedTheme = {
  name: 'slidev-theme-sample',
  directory: '/store/abc/v1.0.0/package',
  spec: 'git+https://example.com/org/theme.git#v1.0.0',
  warnings: ['宣言の警告'],
}

const NO_THEME: EnsureThemeLinkedPort = () => Promise.resolve({ relinked: false, regenerated: false, theme: undefined, nodeModulesTarget: undefined })

function buildDependencies(
  fs: Readonly<SlideSyncFsAdapter>,
  options?: Readonly<{
    kind?: ProjectThemeKind
    ensureThemeLinked?: EnsureThemeLinkedPort
    prepareTheme?: SlideSyncDependencies['prepareTheme']
  }>,
): SlideSyncDependencies {
  return {
    dependencyRoot: '/abs/plugin',
    fs,
    classifyProject: () => Promise.resolve(options?.kind ?? 'legacy'),
    prepareTheme: options?.prepareTheme ?? (() => Promise.resolve(PREPARED)),
    ensureThemeLinked: options?.ensureThemeLinked ?? NO_THEME,
  }
}

const FS_OK: FakeFsState = { exists: true, isDirectory: true, hasSlidesMd: true }

describe('assertProjectDirectory', () => {
  it('Slidev のプロジェクトの指定が絶対パスでない場合は、理由 relative-dir の使い方エラーを返す', async () => {
    await explains('Slidev のプロジェクトを検証する `assertProjectDirectory` のテストです。`relative/p` のような相対パスを渡した場合に、`SlideSyncUsageError` が発生し、理由が `relative-dir` になることを確認します。')
    const { adapter } = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const thrown = await whenStep('相対パスの Slidev のプロジェクトを検証する', () => rejectionOf(assertProjectDirectory('relative/p', adapter)))
    thenStepSync('理由 relative-dir の使い方エラーが発生する', () => {
      expect(thrown).toBeInstanceOf(SlideSyncUsageError)
      expect(thrown).toMatchObject({ reason: 'relative-dir' })
    })
  })

  it('指定した dir が存在しない場合は、理由 dir-not-found の実行エラーを返す', async () => {
    await explains('Slidev のプロジェクトを検証する `assertProjectDirectory` のテストです。指定したディレクトリが存在しない場合に、`SlideSyncRuntimeError` が発生し、理由が `dir-not-found` になることを確認します。')
    const { adapter } = givenStepSync('存在しないディレクトリがある', () => buildFs({ exists: false, isDirectory: false, hasSlidesMd: false }))
    const thrown = await whenStep('存在しない dir を検証する', () => rejectionOf(assertProjectDirectory('/abs/missing', adapter)))
    thenStepSync('理由 dir-not-found の実行エラーが発生する', () => {
      expect(thrown).toBeInstanceOf(SlideSyncRuntimeError)
      expect(thrown).toMatchObject({ reason: 'dir-not-found' })
    })
  })

  it('指定したパスがファイルの場合は、理由 not-a-directory の実行エラーを返す', async () => {
    await explains('Slidev のプロジェクトを検証する `assertProjectDirectory` のテストです。指定したパスがディレクトリでなくファイルの場合に、`SlideSyncRuntimeError` が発生し、理由が `not-a-directory` になることを確認します。')
    const { adapter } = givenStepSync('ディレクトリでなくファイルのパスがある', () => buildFs({ exists: true, isDirectory: false, hasSlidesMd: false }))
    const thrown = await whenStep('ファイルのパスを検証する', () => rejectionOf(assertProjectDirectory('/abs/file', adapter)))
    thenStepSync('理由 not-a-directory の実行エラーが発生する', () => {
      expect(thrown).toBeInstanceOf(SlideSyncRuntimeError)
      expect(thrown).toMatchObject({ reason: 'not-a-directory' })
    })
  })

  it('dir に slides.md が存在しない場合は、理由 not-slidev-project の実行エラーを返す', async () => {
    await explains('Slidev のプロジェクトを検証する `assertProjectDirectory` のテストです。`slides.md` が存在しないディレクトリを渡した場合に、`SlideSyncRuntimeError` が発生し、理由が `not-slidev-project` になることを確認します。')
    const { adapter } = givenStepSync('slides.md が存在しないディレクトリがある', () => buildFs({ exists: true, isDirectory: true, hasSlidesMd: false }))
    const thrown = await whenStep('slides.md の無い dir を検証する', () => rejectionOf(assertProjectDirectory('/abs/d', adapter)))
    thenStepSync('理由 not-slidev-project の実行エラーが発生する', () => {
      expect(thrown).toBeInstanceOf(SlideSyncRuntimeError)
      expect(thrown).toMatchObject({ reason: 'not-slidev-project' })
    })
  })

  it('絶対パスのディレクトリに slides.md が存在する場合は、エラーなく完了する', async () => {
    await explains('Slidev のプロジェクトを検証する `assertProjectDirectory` のテストです。絶対パスで、ディレクトリが存在し、`slides.md` もある場合に、例外が発生せず `undefined` で完了することを確認します。')
    const { adapter } = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const thrown = await whenStep('slides.md のある dir を検証する', () => rejectionOf(assertProjectDirectory('/abs/d', adapter)))
    thenStepSync('例外が発生せずに完了する', () => {
      expect(thrown).toBeUndefined()
    })
  })
})

describe('runSlideSync (移行前の Slidev のプロジェクトに --theme を付ける)', () => {
  it('テーマを取得してから、テンプレートの削除・slides.md・package.json・生成ファイル・node_modules の順に処理する', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。処理の呼び出し順が、取得・読み込み・削除・書き込み・生成ファイル・`node_modules` の順になり、結果が `migrate` になることを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const prepareTheme = givenStepSync('テーマの取得の呼び出しを処理の順に記録する関数がある', () => vi.fn<SlideSyncDependencies['prepareTheme']>(() => {
      fs.events.push('prepare')
      return Promise.resolve(PREPARED)
    }))

    const summary = await whenStep('--theme を付けて移行前の Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'git+https://example.com/org/theme.git#v1.0.0' },
      buildDependencies(fs.adapter, { prepareTheme }),
    ))

    thenStepSync('テーマの取得・読み込み・削除・書き込み・生成ファイル・リンクの順に処理し、まとめの mode が migrate になる', () => {
      expect(prepareTheme).toHaveBeenCalledExactlyOnceWith('git+https://example.com/org/theme.git#v1.0.0', '/abs/my-talk')
      expect(fs.events).toStrictEqual([
        'prepare', 'readSlidesMd', 'remove', 'writeSlidesMd', 'writePackageJson', 'generated', 'link',
      ])
      expect(summary).toStrictEqual({
        directory: '/abs/my-talk',
        nodeModulesTarget: '/abs/plugin/node_modules',
        nodeModulesOnly: false,
        mode: 'migrate',
        theme: { name: PREPARED.name, spec: PREPARED.spec, directory: PREPARED.directory },
        removed: ['layouts', 'components'],
        warnings: ['宣言の警告'],
      })
    })
  })

  it('slides.md の theme: をテーマ名に書き換え、package.json の依存をテーマ 1 つにする', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。`slides.md` の `theme:` がテーマ名に変わり、`package.json` の `dependencies` がそのテーマ 1 つだけになることを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))

    await whenStep('テーマを指定して移行前の Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'git+https://example.com/org/theme.git#v1.0.0' },
      buildDependencies(fs.adapter),
    ))

    thenStepSync('slides.md の theme: がテーマ名になり、package.json の依存がそのテーマ 1 つだけになる', () => {
      expect(fs.written.slidesMd).toBe('---\ntheme: slidev-theme-sample\ntitle: Demo\n---\n')
      expect(JSON.parse(fs.written.packageJson ?? '')).toStrictEqual({
        name: 'my-talk',
        version: '0.0.0',
        private: true,
        type: 'module',
        dependencies: { 'slidev-theme-sample': PREPARED.spec },
      })
    })
  })

  it('生成ファイルの同期にテーマ名を渡し、テーマを指定して node_modules にリンクを張る', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。生成ファイルの同期に `themeName` が渡され、`node_modules` のリンクにテーマ名とテーマの dir が渡されることを確認します。')
    const syncGeneratedFiles = givenStepSync('生成ファイルの同期の呼び出しを記録する関数がある', () => vi.fn(() => Promise.resolve([])))
    const linkNodeModules = givenStepSync('node_modules のリンクの呼び出しを記録する関数がある', () => vi.fn(() => Promise.resolve({ nodeModulesTarget: '/abs/plugin/node_modules', entries: 3 })))
    const fs = givenStepSync('生成ファイルの同期とリンクの呼び出しを記録する、ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK, { syncGeneratedFiles, linkNodeModules }))

    await whenStep('テーマ名を渡して移行前の Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'git+https://example.com/org/theme.git#v1.0.0' },
      buildDependencies(fs.adapter),
    ))

    thenStepSync('生成ファイルの同期にテーマ名を渡し、リンクにテーマ名とテーマの dir を渡す', () => {
      expect(syncGeneratedFiles).toHaveBeenCalledExactlyOnceWith('/abs/my-talk', { themeName: 'slidev-theme-sample' })
      expect(linkNodeModules).toHaveBeenCalledExactlyOnceWith(
        '/abs/my-talk',
        '/abs/plugin',
        [{ name: 'slidev-theme-sample', directory: '/store/abc/v1.0.0/package' }],
      )
    })
  })

  it('slides.md の theme: がパス形式の Slidev のプロジェクトも、移行前として同じ手順で移行する', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。`theme: ./theme` のようにパス形式の場合に、まとめの `mode` が `migrate` になり、`slides.md` がテーマ名に書き換わることを確認します。')
    const fs = givenStepSync('theme: がパス形式の slides.md を持つ Slidev のプロジェクトがある', () => buildFs({ ...FS_OK, slidesMd: '---\ntheme: ./theme\n---\n' }))

    const summary = await whenStep('パス形式のテーマの Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'file:/abs/theme' },
      buildDependencies(fs.adapter, { kind: 'legacy' }),
    ))

    thenStepSync('mode が migrate になり、slides.md がテーマ名に書き換わる', () => {
      expect(summary.mode).toBe('migrate')
      expect(fs.written.slidesMd).toBe('---\ntheme: slidev-theme-sample\n---\n')
    })
  })

  it('取得の失敗は原因の文言のまま返し、削除と書き込みを行わない', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。テーマの取得が `ThemeFetchError` で失敗した場合に、同じ例外がそのまま発生し、削除と書き込みが 1 つも呼ばれないことを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const failure = givenStepSync('タグ名の誤りによるテーマの取得の失敗がある', () => new ThemeFetchError('タグ名を確認してください', 'tag'))

    const thrown = await whenStep('取得に失敗するテーマで同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'git+https://example.com/org/theme.git#v9' },
      buildDependencies(fs.adapter, { prepareTheme: () => Promise.reject(failure) }),
    )))

    thenStepSync('取得の例外がそのまま発生し、削除と書き込みは呼ばれない', () => {
      expect(thrown).toBe(failure)
      expect(fs.events).toStrictEqual([])
    })
  })

  it('slides.md を読み込めない場合は、削除の前に理由 migrate-failed で処理を止める', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。`slides.md` の読み込みが失敗した場合に、理由 `migrate-failed` の `SlideSyncRuntimeError` が発生し、削除などの処理が呼ばれないことを確認します。')
    const fs = givenStepSync('slides.md を読み込めない Slidev のプロジェクトがある', () => buildFs(FS_OK, { readSlidesMd: () => Promise.reject(new Error('EACCES')) }))

    const thrown = await whenStep('slides.md を読めない状態で同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'file:/abs/theme' },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('理由 migrate-failed の実行エラーが発生する', () => {
      expect(thrown).toMatchObject({ name: 'SlideSyncRuntimeError', reason: 'migrate-failed' })
    })
    thenStepSync('削除などの処理は呼ばれない', () => {
      expect(fs.events).toStrictEqual([])
    })
  })

  it('テンプレートの削除に失敗した場合は、migrate-failed のエラーに包み、node_modules にリンクを張らない', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。削除が失敗した場合に、元のメッセージを含む理由 `migrate-failed` の `SlideSyncRuntimeError` が発生し、後続の書き込みとリンクが呼ばれないことを確認します。')
    const fs = givenStepSync('テンプレートの削除に失敗する Slidev のプロジェクトがある', () => buildFs(FS_OK, { removeTemplateEntries: () => Promise.reject(new Error('rm boom')) }))

    const thrown = await whenStep('削除に失敗する状態で同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'file:/abs/theme' },
      buildDependencies(fs.adapter),
    )))

    thenStepSync('migrate-failed のエラーに包まれ、元のメッセージを含み、後続の書き込みとリンクは呼ばれない', () => {
      expect(thrown).toBeInstanceOf(SlideSyncRuntimeError)
      expect(thrown).toMatchObject({ reason: 'migrate-failed' })
      expect(thrown instanceof Error ? thrown.message : '').toContain('rm boom')
      expect(fs.events).toStrictEqual(['readSlidesMd'])
    })
  })

  it('生成ファイルの書き込みに失敗した場合も、migrate-failed のエラーに包む', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。生成ファイルの同期が失敗した場合に、理由 `migrate-failed` のエラーが発生することを確認します。')
    const fs = givenStepSync('生成ファイルの同期に失敗する Slidev のプロジェクトがある', () => buildFs(FS_OK, { syncGeneratedFiles: () => Promise.reject(new Error('disk full')) }))

    const thrown = await whenStep('生成ファイルの書き込みに失敗する状態で同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'file:/abs/theme' },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('理由 migrate-failed の実行エラーが発生する', () => {
      expect(thrown).toMatchObject({ reason: 'migrate-failed' })
    })
  })

  it('--theme を指定しない場合は、理由 theme-required の使い方エラーを返し、取得と削除をしない', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定しないときの、`runSlideSync` のテストです。理由 `theme-required` の `SlideSyncUsageError` が発生し、メッセージにコマンドの書き方が含まれ、取得と削除が呼ばれないことを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const prepareTheme = givenStepSync('テーマの取得の呼び出しを記録する関数がある', () => vi.fn<SlideSyncDependencies['prepareTheme']>())

    const thrown = await whenStep('--theme を付けずに移行前の Slidev のプロジェクトを同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false },
      buildDependencies(fs.adapter, { prepareTheme }),
    )))

    thenStepSync('理由 theme-required の使い方エラーが発生し、取得と削除は呼ばれない', () => {
      expect(thrown).toBeInstanceOf(SlideSyncUsageError)
      expect(thrown).toMatchObject({ reason: 'theme-required' })
      const message = thrown instanceof Error ? thrown.message : ''
      expect(message).toContain('slide_sync with dir: /abs/my-talk, theme: <theme-spec>')
      expect(message).toContain('slide_sync')
      expect(prepareTheme).not.toHaveBeenCalled()
      expect(fs.events).toStrictEqual([])
    })
  })

  it('node_modules のリンクで想定外の例外が発生した場合は、symlink-failed のエラーに包む', async () => {
    await explains('移行前の Slidev のプロジェクトに `--theme` を指定して同期する `runSlideSync` のテストです。`linkNodeModules` が通常の `Error` を投げた場合に、`SlideSyncRuntimeError` に包まれ、理由が `symlink-failed` になることを確認します。')
    const fs = givenStepSync('node_modules のリンクが想定外の例外で失敗する Slidev のプロジェクトがある', () => buildFs(FS_OK, { linkNodeModules: () => Promise.reject(new Error('symlink boom')) }))

    const thrown = await whenStep('リンクを想定外の例外で失敗させて同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/my-talk', nodeModulesOnly: false, theme: 'file:/abs/theme' },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('理由 symlink-failed の実行エラーが発生する', () => {
      expect(thrown).toMatchObject({ name: 'SlideSyncRuntimeError', reason: 'symlink-failed' })
    })
  })
})

describe('runSlideSync (--node-modules-only)', () => {
  it('移行前の Slidev のプロジェクトでも、--node-modules-only ではテーマを指定せずにリンクを張り直すだけにする', async () => {
    await explains('`--node-modules-only` を指定して同期する `runSlideSync` のテストです。移行前の Slidev のプロジェクトでも、テーマを空にして `node_modules` のリンクだけが呼ばれ、まとめの `mode` が `relink` になることを確認します。')
    const linkNodeModules = givenStepSync('node_modules のリンクの呼び出しを記録する関数がある', () => vi.fn(() => Promise.resolve({ nodeModulesTarget: '/abs/plugin/node_modules', entries: 3 })))
    const fs = givenStepSync('リンクの呼び出しを記録する、ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK, { linkNodeModules }))
    const prepareTheme = givenStepSync('テーマの取得の呼び出しを記録する関数がある', () => vi.fn<SlideSyncDependencies['prepareTheme']>())

    const summary = await whenStep('--node-modules-only で移行前の Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: true },
      buildDependencies(fs.adapter, { prepareTheme }),
    ))

    thenStepSync('リンクだけがテーマ指定なしで呼ばれ、まとめの mode が relink になる', () => {
      expect(linkNodeModules).toHaveBeenCalledExactlyOnceWith('/abs/d', '/abs/plugin', [])
      expect(prepareTheme).not.toHaveBeenCalled()
      expect(fs.events).toStrictEqual([])
      expect(summary).toStrictEqual({
        directory: '/abs/d',
        nodeModulesTarget: '/abs/plugin/node_modules',
        nodeModulesOnly: true,
        mode: 'relink',
        theme: undefined,
        removed: [],
        warnings: [],
      })
    })
  })

  it('--node-modules-only と --theme を同時に指定した場合は、理由 theme-with-node-modules-only の使い方エラーを返す', async () => {
    await explains('`--node-modules-only` を指定して同期する `runSlideSync` のテストです。`--theme` も渡した場合に、理由 `theme-with-node-modules-only` の `SlideSyncUsageError` が発生し、書き込みなどが呼ばれないことを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))

    const thrown = await whenStep('--node-modules-only と --theme を同時に付けて同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: true, theme: 'file:/abs/theme' },
      buildDependencies(fs.adapter),
    )))

    thenStepSync('理由 theme-with-node-modules-only の使い方エラーが発生し、書き込みなどは呼ばれない', () => {
      expect(thrown).toBeInstanceOf(SlideSyncUsageError)
      expect(thrown).toMatchObject({ reason: 'theme-with-node-modules-only' })
      expect(fs.events).toStrictEqual([])
    })
  })

  describe('テーマの張り直し', () => {
    const theme = { name: 'slidev-theme-sample', spec: 'git+https://example.com/org/theme.git#v1.0.0', directory: '/store/abc/v1.0.0/package' }

    it('テーマのリンクの張り直しが完了していた場合は、その結果を使い、リンクをもう一度張らない', async () => {
      await explains('移行済みのテーマを持つ Slidev のプロジェクトに、`--node-modules-only` を指定して同期する `runSlideSync` のテストです。`ensureThemeLinked` が張り直し済みの結果を返した場合に、まとめにその `node_modules` の場所とテーマが入り、`linkNodeModules` が呼ばれないことを確認します。')
      const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
      const ensureThemeLinked = givenStepSync('テーマのリンクの張り直しが完了したことを返す関数がある', () => vi.fn<EnsureThemeLinkedPort>(() => Promise.resolve({
        relinked: true,
        regenerated: false,
        theme,
        nodeModulesTarget: '/runtime/current/node_modules',
      })))

      const summary = await whenStep('張り直し済みのテーマで同期する', () => runSlideSync(
        { directory: '/abs/d', nodeModulesOnly: true },
        buildDependencies(fs.adapter, { ensureThemeLinked }),
      ))

      thenStepSync('まとめに張り直し済みの node_modules の場所とテーマが入り、リンクは呼ばれない', () => {
        expect(ensureThemeLinked).toHaveBeenCalledWith('/abs/d')
        expect(fs.events).toStrictEqual([])
        expect(summary.nodeModulesTarget).toBe('/runtime/current/node_modules')
        expect(summary.mode).toBe('relink')
        expect(summary.theme).toStrictEqual(theme)
      })
    })

    it('テーマの状態が前回と同じで張り直しが不要だった場合も、--node-modules-only ならテーマを指定してリンクを張り直す', async () => {
      await explains('移行済みのテーマを持つ Slidev のプロジェクトに、`--node-modules-only` を指定して同期する `runSlideSync` のテストです。`ensureThemeLinked` が張り直しをしなかった場合に、`linkNodeModules` がテーマ名とテーマの dir を指定して呼ばれることを確認します。')
      const linkNodeModules = givenStepSync('node_modules のリンクの呼び出しを記録する関数がある', () => vi.fn(() => Promise.resolve({ nodeModulesTarget: '/abs/plugin/node_modules', entries: 3 })))
      const fs = givenStepSync('リンクの呼び出しを記録する、ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK, { linkNodeModules }))

      await whenStep('張り直し不要のテーマで同期する', () => runSlideSync(
        { directory: '/abs/d', nodeModulesOnly: true },
        buildDependencies(fs.adapter, {
          ensureThemeLinked: () => Promise.resolve({ relinked: false, regenerated: false, theme, nodeModulesTarget: undefined }),
        }),
      ))

      thenStepSync('リンクにテーマ名とテーマの dir が渡される', () => {
        expect(linkNodeModules).toHaveBeenCalledWith('/abs/d', '/abs/plugin', [{ name: theme.name, directory: theme.directory }])
      })
    })

    it('テーマの取得に失敗した場合は、原因ごとのエラーをそのまま返し、symlink-failed のエラーに包まない', async () => {
      await explains('移行済みのテーマを持つ Slidev のプロジェクトに、`--node-modules-only` を指定して同期する `runSlideSync` のテストです。`ensureThemeLinked` が `ThemeFetchError` で失敗した場合に、同じ例外がそのまま発生することを確認します。')
      const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
      const failure = givenStepSync('タグ名の誤りによるテーマの取得の失敗がある', () => new ThemeFetchError('タグ名を確認してください', 'tag'))

      const thrown = await whenStep('取得に失敗するテーマを --node-modules-only で同期する', () => rejectionOf(runSlideSync(
        { directory: '/abs/d', nodeModulesOnly: true },
        buildDependencies(fs.adapter, { ensureThemeLinked: () => Promise.reject(failure) }),
      )))
      thenStepSync('取得の例外がそのまま発生する', () => {
        expect(thrown).toBe(failure)
      })
    })
  })
})

describe('runSlideSync (移行済みの Slidev のプロジェクト)', () => {
  const theme = { name: 'slidev-theme-sample', spec: 'git+https://example.com/org/theme.git#v1.0.1', directory: '/store/abc/v1.0.1/package' }
  const relinkedTheme: EnsureThemeLinkedPort = () => Promise.resolve({
    relinked: true,
    regenerated: false,
    theme,
    nodeModulesTarget: '/runtime/current/node_modules',
  })

  it('移行済みの Slidev のプロジェクトに --theme を指定しない場合は、テーマの取得とリンクの張り直しだけを行い、削除と書き込みを行わない', async () => {
    await explains('移行済みの Slidev のプロジェクトを同期する `runSlideSync` のテストです。`--theme` を指定しない場合に、`ensureThemeLinked` が 1 回だけ呼ばれ、削除と書き込みは呼ばれず、まとめの `mode` が `relink` になることを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const ensureThemeLinked = givenStepSync('テーマのリンクの張り直しが完了したことを返す関数がある', () => vi.fn<EnsureThemeLinkedPort>(relinkedTheme))
    const prepareTheme = givenStepSync('テーマの取得の呼び出しを記録する関数がある', () => vi.fn<SlideSyncDependencies['prepareTheme']>())

    const summary = await whenStep('--theme なしで移行済みの Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false },
      buildDependencies(fs.adapter, { kind: 'migrated', ensureThemeLinked, prepareTheme }),
    ))

    thenStepSync('テーマの取得は呼ばれず、リンクの張り直しだけが行われ、まとめの mode が relink になる', () => {
      expect(ensureThemeLinked).toHaveBeenCalledExactlyOnceWith('/abs/d')
      expect(prepareTheme).not.toHaveBeenCalled()
      expect(fs.events).toStrictEqual([])
      expect(summary).toStrictEqual({
        directory: '/abs/d',
        nodeModulesTarget: '/runtime/current/node_modules',
        nodeModulesOnly: false,
        mode: 'relink',
        theme,
        removed: [],
        warnings: [],
      })
    })
  })

  it('移行済みの Slidev のプロジェクトに --theme を指定しても、リンクの張り直しだけを行い、指定を使わなかったことを警告する', async () => {
    await explains('移行済みの Slidev のプロジェクトを同期する `runSlideSync` のテストです。`--theme` を指定した場合に、テーマの取得は呼ばれず、`was not used` と `package.json` の依存を編集する方法を含む警告が 1 件返ることを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const prepareTheme = givenStepSync('テーマの取得の呼び出しを記録する関数がある', () => vi.fn<SlideSyncDependencies['prepareTheme']>())

    const summary = await whenStep('--theme 付きで移行済みの Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false, theme: 'git+https://example.com/org/other.git#v2.0.0' },
      buildDependencies(fs.adapter, { kind: 'migrated', ensureThemeLinked: relinkedTheme, prepareTheme }),
    ))

    thenStepSync('指定を使わなかったことを伝える警告が 1 件返る', () => {
      expect(prepareTheme).not.toHaveBeenCalled()
      expect(fs.events).toStrictEqual([])
      expect(summary.mode).toBe('relink')
      expect(summary.warnings).toHaveLength(1)
      const [warning] = summary.warnings
      expect(warning).toContain('theme was not used')
      expect(warning).toContain('was not used')
      expect(warning).toContain('edit the dependency in package.json')
    })
  })

  it('テーマの状態が前回と同じで張り直しが不要だった場合も、テーマを指定してリンクを張り直す', async () => {
    await explains('移行済みの Slidev のプロジェクトを同期する `runSlideSync` のテストです。`ensureThemeLinked` が張り直しをしなかった場合に、`linkNodeModules` がテーマ名とテーマの dir を指定して呼ばれることを確認します。')
    const linkNodeModules = givenStepSync('node_modules のリンクの呼び出しを記録する関数がある', () => vi.fn(() => Promise.resolve({ nodeModulesTarget: '/abs/plugin/node_modules', entries: 3 })))
    const fs = givenStepSync('リンクの呼び出しを記録する、ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK, { linkNodeModules }))

    await whenStep('張り直し不要のテーマで移行済みの Slidev のプロジェクトを同期する', () => runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false },
      buildDependencies(fs.adapter, {
        kind: 'migrated',
        ensureThemeLinked: () => Promise.resolve({ relinked: false, regenerated: false, theme, nodeModulesTarget: undefined }),
      }),
    ))

    thenStepSync('リンクにテーマ名とテーマの dir が渡される', () => {
      expect(linkNodeModules).toHaveBeenCalledWith('/abs/d', '/abs/plugin', [{ name: theme.name, directory: theme.directory }])
    })
  })

  it('テーマの取得の失敗は原因の文言のまま返す', async () => {
    await explains('移行済みの Slidev のプロジェクトを同期する `runSlideSync` のテストです。テーマの取得が `ThemeFetchError` で失敗した場合に、同じ例外がそのまま発生し、削除や書き込みが呼ばれないことを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const failure = givenStepSync('タグ名の誤りによるテーマの取得の失敗がある', () => new ThemeFetchError('タグ名を確認してください', 'tag'))

    const thrown = await whenStep('取得に失敗するテーマで移行済みの Slidev のプロジェクトを同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false },
      buildDependencies(fs.adapter, { kind: 'migrated', ensureThemeLinked: () => Promise.reject(failure) }),
    )))
    thenStepSync('同じ例外がそのまま発生する', () => {
      expect(thrown).toBe(failure)
    })
    thenStepSync('削除や書き込みは呼ばれない', () => {
      expect(fs.events).toStrictEqual([])
    })
  })

  it('テーマ名の不一致（theme-name-mismatch）のエラーは、symlink-failed のエラーに包まずそのまま返す', async () => {
    await explains('移行済みの Slidev のプロジェクトを同期する `runSlideSync` のテストです。`ensureThemeLinked` が理由 `theme-name-mismatch` のエラーで失敗した場合に、同じ例外がそのまま発生することを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const failure = givenStepSync('テーマ名の不一致による失敗がある', () => new SlideCreateRuntimeError('dependencies のキーをテーマの name に合わせてください', 'theme-name-mismatch'))

    const thrown = await whenStep('テーマ名の不一致で同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false },
      buildDependencies(fs.adapter, { kind: 'migrated', ensureThemeLinked: () => Promise.reject(failure) }),
    )))

    thenStepSync('同じ例外がそのまま発生する', () => {
      expect(thrown).toBe(failure)
    })
  })

  it('Slidev のプロジェクトの種類の判定に失敗した場合は、その例外を返し、後続の処理を呼ばない', async () => {
    await explains('Slidev のプロジェクトの種類を判定する処理が失敗したときの、`runSlideSync` のテストです。`classifyProject` が `ThemeResolveError` で失敗した場合に、同じ例外が発生し、`ensureThemeLinked` も削除などの処理も呼ばれないことを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const failure = givenStepSync('Slidev のプロジェクトの種類を判定できない失敗がある', () => new ThemeResolveError('package.json を読めません', 'theme-unlinked'))
    const ensureThemeLinked = givenStepSync('テーマのリンクの張り直しの呼び出しを記録する関数がある', () => vi.fn<EnsureThemeLinkedPort>())

    const thrown = await whenStep('種類の判定に失敗する状態で同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false, theme: 'file:/abs/theme' },
      { ...buildDependencies(fs.adapter, { ensureThemeLinked }), classifyProject: () => Promise.reject(failure) },
    )))

    thenStepSync('同じ例外が発生し、後続の処理は呼ばれない', () => {
      expect(thrown).toBe(failure)
      expect(ensureThemeLinked).not.toHaveBeenCalled()
      expect(fs.events).toStrictEqual([])
    })
  })
})

describe('runSlideSync (pecot-theme.json を持つテーマの dir)', () => {
  it.each([
    ['--theme なし', undefined],
    ['--theme あり', 'file:/abs/theme'],
  ])('テーマ自体の dir を渡した場合は、%s でも理由 theme-root の使い方エラーで止め、何も書き換えない', async (_label, theme) => {
    await explains(`\`pecot-theme.json\` を持つテーマの dir を指定したときの、\`runSlideSync\` のテストです。\`${_label}\` の場合に、理由 \`theme-root\` の使い方エラーが発生し、取得や書き込みが呼ばれないことを確認します。`)
    const linkNodeModules = givenStepSync('node_modules のリンクの呼び出しを記録する関数がある', () => vi.fn(() => Promise.resolve({ nodeModulesTarget: '/abs/plugin/node_modules', entries: 3 })))
    const fs = givenStepSync('リンクの呼び出しを記録する、ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK, { linkNodeModules }))
    const prepareTheme = givenStepSync('テーマの取得の呼び出しを記録する関数がある', () => vi.fn<SlideSyncDependencies['prepareTheme']>())

    const thrown = await whenStep('テーマ自体の dir を同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false, ...(theme !== undefined && { theme }) },
      buildDependencies(fs.adapter, { kind: 'theme-root', prepareTheme }),
    )))

    thenStepSync('理由 theme-root の使い方エラーが発生し、取得・リンク・書き込みは呼ばれない', () => {
      expect(thrown).toBeInstanceOf(SlideSyncUsageError)
      expect(thrown).toMatchObject({ reason: 'theme-root' })
      expect(String(thrown), 'テーマの dir だと伝えていない').toContain('pecot-theme.json')
      expect(prepareTheme).not.toHaveBeenCalled()
      expect(linkNodeModules).not.toHaveBeenCalled()
      expect(fs.events).toStrictEqual([])
    })
  })
})

describe('runSlideSync エラー伝播', () => {
  it('Slidev のプロジェクトの検証で使い方エラーが発生した場合は、そのまま返す', async () => {
    await explains('`runSlideSync` のエラーの扱いのテストです。`assertProjectDirectory` が使い方エラーにする相対パスを渡した場合は、同じ `SlideSyncUsageError` が発生することを確認します。')
    const fs = givenStepSync('ディレクトリと slides.md が存在する Slidev のプロジェクトがある', () => buildFs(FS_OK))
    const thrown = await whenStep('相対パスの dir を同期する', () => rejectionOf(runSlideSync(
      { directory: 'relative', nodeModulesOnly: false },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('使い方エラーが発生する', () => {
      expect(thrown).toBeInstanceOf(SlideSyncUsageError)
    })
  })

  it('リンクの張り直しが理由つきの実行エラーで失敗した場合は、その理由を変えずに返す', async () => {
    await explains('`runSlideSync` のエラーの扱いのテストです。`linkNodeModules` が理由 `symlink-failed` の `SlideSyncRuntimeError` を投げた場合に、同じ理由のエラーが発生することを確認します。')
    const fs = givenStepSync('node_modules のリンクが理由つきの実行エラーで失敗する Slidev のプロジェクトがある', () => buildFs(FS_OK, {
      linkNodeModules: vi.fn(() => Promise.reject(new SlideSyncRuntimeError('boom', 'symlink-failed'))),
    }))
    const thrown = await whenStep('理由つきの実行エラーでリンクが失敗する状態で同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: true },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('理由 symlink-failed の実行エラーがそのまま発生する', () => {
      expect(thrown).toMatchObject({ reason: 'symlink-failed' })
    })
  })

  it('リンクの張り直しで想定外の例外が発生した場合は、symlink-failed の実行エラーに包み直す', async () => {
    await explains('`runSlideSync` のエラーの扱いのテストです。`linkNodeModules` が通常の `Error` を投げた場合に、理由が `symlink-failed` の `SlideSyncRuntimeError` に変わることを確認します。')
    const fs = givenStepSync('node_modules のリンクが想定外の例外で失敗する Slidev のプロジェクトがある', () => buildFs(FS_OK, {
      linkNodeModules: vi.fn(() => Promise.reject(new Error('symlink boom'))),
    }))
    const thrown = await whenStep('想定外の例外でリンクが失敗する状態で同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: true },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('symlink-failed の実行エラーに包み直される', () => {
      expect(thrown).toMatchObject({
        name: 'SlideSyncRuntimeError',
        reason: 'symlink-failed',
      })
    })
  })

  it('移行中に使い方エラーが発生した場合は、別のエラーに包まずそのまま返す', async () => {
    await explains('`runSlideSync` のエラーの扱いのテストです。テンプレートの削除が `SlideSyncUsageError` を投げた場合に、`migrate-failed` に包まれず、同じ種類のエラーが発生することを確認します。')
    const fs = givenStepSync('テンプレートの削除が使い方エラーで失敗する Slidev のプロジェクトがある', () => buildFs(FS_OK, {
      removeTemplateEntries: vi.fn(() => Promise.reject(new SlideSyncUsageError('rare', 'missing-option'))),
    }))
    const thrown = await whenStep('削除を使い方エラーで失敗させて同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: false, theme: 'file:/abs/theme' },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('使い方エラーがそのまま発生する', () => {
      expect(thrown).toBeInstanceOf(SlideSyncUsageError)
    })
  })

  it('リンクの張り直し中に使い方エラーが発生した場合は、別のエラーに包まずそのまま返す', async () => {
    await explains('`runSlideSync` のエラーの扱いのテストです。`linkNodeModules` が `SlideSyncUsageError` を投げた場合に、`symlink-failed` に包まれず、同じ種類のエラーが発生することを確認します。')
    const fs = givenStepSync('node_modules のリンクが使い方エラーで失敗する Slidev のプロジェクトがある', () => buildFs(FS_OK, {
      linkNodeModules: vi.fn(() => Promise.reject(new SlideSyncUsageError('rare', 'missing-option'))),
    }))
    const thrown = await whenStep('リンクを使い方エラーで失敗させて同期する', () => rejectionOf(runSlideSync(
      { directory: '/abs/d', nodeModulesOnly: true },
      buildDependencies(fs.adapter),
    )))
    thenStepSync('使い方エラーがそのまま発生する', () => {
      expect(thrown).toBeInstanceOf(SlideSyncUsageError)
    })
  })
})

describe('SlideSyncUsageError / SlideSyncRuntimeError', () => {
  it('エラーに渡した理由が、reason に設定され、name にはクラス名が入る', async () => {
    await explains('`SlideSyncUsageError` と `SlideSyncRuntimeError` のテストです。コンストラクタに渡した理由が `reason` にそのまま設定され、`name` がそれぞれのクラス名になることを確認します。')
    const message = givenStepSync('2 種類のエラーに渡すメッセージがある', () => 'm')
    const [usage, runtime] = whenStepSync('2 種類のエラーを理由つきで作る', () => [
      new SlideSyncUsageError(message, 'missing-option'),
      new SlideSyncRuntimeError(message, 'unknown'),
    ])
    thenStepSync('reason に渡した理由が入り、name にクラス名が入る', () => {
      expect(usage.reason).toBe('missing-option')
      expect(usage.name).toBe('SlideSyncUsageError')
      expect(runtime.reason).toBe('unknown')
      expect(runtime.name).toBe('SlideSyncRuntimeError')
    })
  })
})
