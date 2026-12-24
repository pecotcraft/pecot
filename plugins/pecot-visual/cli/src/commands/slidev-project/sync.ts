// slide_sync ツールのファサード。
// テンプレートのコピーを持つ移行前の Slidev のプロジェクトを、`theme` でテーマを参照する形へ移す。
// 移行済みの Slidev のプロジェクトは、package.json の依存の版でテーマを取得して node_modules を張り直す。
//
// DI と二段例外型は、slidev-project/create.ts を踏襲する。
// 実体ロジックは domain/slidev-project/sync.ts、fs 操作は infra/slidev-project/fs.ts に分離している。

/* eslint-disable security/detect-non-literal-fs-filename */
import type { FailureReason } from '../../domain/_shared/failure-kind.js'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { createDiagnostics } from '../../diagnostics.js'
import type { LayoutCatalog } from '../../domain/slidev-theme/references.js'
import { classifyProjectTheme } from '../../domain/slidev-theme/project-theme.js'
import { readThemeDeclaration } from '../../domain/slidev-theme/declaration.js'
import { parseThemeSpec } from '../../domain/slidev-theme/theme-spec.js'
import type { ThemeFiles } from '../../domain/slidev-theme/ports.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import { fetchTheme } from '../../infra/slidev-theme/store.js'
import { ensureProjectThemeLinked, linkedThemeDefaultDependencies } from './linked-theme.js'
import { themeErrorReason } from '../../domain/slidev-theme/error-reason.js'
import { executeSlideTheme } from './theme.js'
import {
  autoDeckLintJsonField,
  runAutoDeckLint,
} from './lint.js'
import type { AutoDeckLintReport } from './lint.js'
import { absoluteSpec, packageSpec } from './theme-source.js'
import {
  SlideSyncRuntimeError,
  SlideSyncUsageError,
  runSlideSync,
} from '../../domain/slidev-project/sync.js'
import type {
  EnsureThemeLinkedPort,
  PreparedTheme,
  SlideSyncFsAdapter,
  SlideSyncSummary,
} from '../../domain/slidev-project/sync.js'
import {
  SlideCreateRuntimeError,
  SlideCreateUsageError,
} from '../../domain/slidev-project/errors.js'
import { pluginDependencyRoot, themeStoreRoot } from '../../infra/_shared/dependency-root.js'
import { resolvePluginRoot, themeGuidePath } from '../../infra/_shared/plugin-root.js'
import {
  assertDependencyRootAvailable,
  hasSlidesMd,
  linkNodeModules,
  removeTemplateEntries,
  projectDirectoryExists,
  syncGeneratedFiles,
} from '../../infra/slidev-project/fs.js'

export { SlideSyncRuntimeError, SlideSyncUsageError } from '../../domain/slidev-project/sync.js'

export interface SlideSyncOptions {
  readonly dir: string
  readonly nodeModulesOnly: boolean
  /**
  移行先のテーマの指定（`git+https://<host>/<owner>/<repo>.git#<tag>` か `file:<path>`）。
  `file:` の相対パスは、`currentDirectory` を基準に絶対化する。
  */
  readonly theme?: string | undefined
}

export interface SlideSyncDependencies {
  /**
  同梱アセットの起点（resolvePluginRoot）。
  */
  readonly pluginRoot: string
  /**
  デッキの node_modules に張る項目の元になる依存ルート。省略時は pluginRoot。
  */
  readonly dependencyRoot?: string
  readonly stdout: NodeJS.WritableStream
  readonly stderr: NodeJS.WritableStream
  /**
  `nodeModulesOnly` と、移行済みの Slidev のプロジェクトの通常の sync が、テーマの取得と張り直しを任せる port。
  省略時は実装（git・pnpm・実ファイル）。
  */
  readonly ensureThemeLinked?: EnsureThemeLinkedPort
  /**
  移行先のテーマの package.json・宣言を読む port。省略時は実ファイルを読む。
  */
  readonly files?: ThemeFiles
  /**
  移行先のテーマを取得する port。省略時は infra の実装。
  */
  readonly fetchTheme?: typeof fetchTheme
  /**
  テーマの置き場を返す port。省略時はデータ置き場の `themes/`。
  */
  readonly themeStoreRoot?: () => string | undefined
  /**
  実行時依存を使える状態にする。入力を確かめた後に呼ぶ。準備できなければ SoftwareUnavailableError を投げる。
  */
  readonly prepareRuntime?: () => Promise<void>
  /**
  `file:` の相対パスを絶対化する基準。省略時はカレント。
  */
  readonly currentDirectory?: string
  /**
  テーマの取得を中断する signal（MCP のキャンセル）。
  */
  readonly signal?: AbortSignal
}

export type SlideSyncResultSummary = SlideSyncSummary

function buildFsAdapter(): SlideSyncFsAdapter {
  return {
    projectDirectoryExists,
    doesSlidesMdExist: hasSlidesMd,
    readSlidesMd: async (projectDirectory: string) => {
      return await readFile(path.join(projectDirectory, 'slides.md'), 'utf8')
    },
    writeSlidesMd: async (projectDirectory: string, content: string) => {
      await writeFile(path.join(projectDirectory, 'slides.md'), content, 'utf8')
    },
    removeTemplateEntries,
    syncGeneratedFiles,
    linkNodeModules,
    writePackageJson: async (projectDirectory: string, content: string) => {
      await writeFile(path.join(projectDirectory, 'package.json'), content, 'utf8')
    },
  }
}

export interface SlideSyncExecution {
  readonly summary: SlideSyncResultSummary
  readonly lint: AutoDeckLintReport
  /**
  `slide.sync.done` の payload。MCP ツールの構造化データもこれをそのまま返す。
  */
  readonly data: Readonly<Record<string, unknown>>
}

/**
slide_sync の実処理と機械可読な結果組み立て。MCP ツールがここを通る。
*/
export async function executeSlideSync(
  options: Readonly<SlideSyncOptions>,
  // DI 経由の write は mutate メソッド。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  dependencies: SlideSyncDependencies,
): Promise<SlideSyncExecution> {
  const summary = await runSyncCore(options, dependencies)
  for (const warning of summary.warnings) createDiagnostics(dependencies.stderr).warning(warning)
  // 同期後のデッキ全体 lint。違反があっても sync の成否は変えない。
  const lint = await runAutoDeckLint(summary.directory, dependencies)
  const catalog = await layoutCatalogOrEmpty(summary.directory, dependencies.stderr)
  return {
    summary,
    lint,
    data: {
      event: 'slide.sync.done',
      dir: summary.directory,
      nodeModulesTarget: summary.nodeModulesTarget,
      nodeModulesOnly: summary.nodeModulesOnly,
      // 結果の契約: テーマ無しは null。移行しなかったときの migration も null。
      /* eslint-disable unicorn/no-null */
      theme: summary.theme === undefined
        ? null
        : { name: summary.theme.name, spec: summary.theme.spec, directory: summary.theme.directory },
      migration: summary.mode === 'migrate' ? { removed: summary.removed } : null,
      /* eslint-enable unicorn/no-null */
      warnings: summary.warnings,
      categories: catalog.categories,
      layouts: catalog.layouts,
      lint: autoDeckLintJsonField(lint),
    },
  }
}

/**
同期後の Slidev のプロジェクトから選択可能なレイアウトを集める。

収集の失敗で sync 自体を失敗させない。`node_modules_only` は `pages/_references` を
触らないため、参照が破損した Slidev のプロジェクトでも node_modules の張り直しは成立させる。
*/
async function layoutCatalogOrEmpty(
  directory: string,
  // WritableStream の write は mutate。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  stderr: NodeJS.WritableStream,
): Promise<Pick<LayoutCatalog, 'categories' | 'layouts'>> {
  try {
    const { data } = await executeSlideTheme({ dir: directory }, { files: new NodeThemeFiles() })
    for (const warning of data.warnings) createDiagnostics(stderr).warning(warning)
    return { categories: data.categories, layouts: data.layouts }
  }
  catch (error: unknown) {
    // 移行前の形 (theme: none) もここに来る。一覧を空にして、同期の成否は変えない。
    createDiagnostics(stderr).warning(`cannot read layout catalog: ${directory}: ${formatError(error)}`)
    return { categories: [], layouts: [] }
  }
}

/**
domain sync に実装の port を渡す。deck lint を伴わない同期本体。
*/
async function runSyncCore(
  options: Readonly<SlideSyncOptions>,
  // DI 経由の write は mutate メソッド。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  dependencies: SlideSyncDependencies,
): Promise<SlideSyncResultSummary> {
  const dependencyRoot = dependencies.dependencyRoot ?? dependencies.pluginRoot
  const files = dependencies.files ?? new NodeThemeFiles()
  const ensureThemeLinked = dependencies.ensureThemeLinked ?? (directory => ensureProjectThemeLinked(
    directory,
    linkedThemeDefaultDependencies(
      dependencyRoot,
      /* c8 ignore next -- 実 git の取得中に出る警告の出力先。テストは実 git に出ない */
      { warn: (message) => { createDiagnostics(dependencies.stderr).warning(message) }, signal: dependencies.signal },
    ),
  ))
  return await runSlideSync(
    { directory: options.dir, nodeModulesOnly: options.nodeModulesOnly, theme: options.theme },
    {
      dependencyRoot,
      fs: buildFsAdapter(),
      classifyProject: directory => classifyProjectTheme(files, directory),
      prepareTheme: (themeSpec, projectDirectory) => prepareMigrationTheme(themeSpec, projectDirectory, {
        files,
        fetch: dependencies.fetchTheme ?? fetchTheme,
        storeRoot: dependencies.themeStoreRoot ?? themeStoreRoot,
        currentDirectory: dependencies.currentDirectory ?? process.cwd(),
        dependencyRoot,
        prepareRuntime: dependencies.prepareRuntime,
        warn: (message) => { createDiagnostics(dependencies.stderr).warning(message) },
        signal: dependencies.signal,
      }),
      ensureThemeLinked: async (directory) => {
        await dependencies.prepareRuntime?.()
        return await ensureThemeLinked(directory)
      },
    },
  )
}

interface MigrationThemeContext {
  readonly files: ThemeFiles
  readonly fetch: typeof fetchTheme
  readonly storeRoot: () => string | undefined
  readonly currentDirectory: string
  readonly dependencyRoot: string
  readonly prepareRuntime: (() => Promise<void>) | undefined
  readonly warn: (message: string) => void
  readonly signal: AbortSignal | undefined
}

/**
移行先のテーマを用意する。書き換えの前に済ませる工程で、何も書き換えない。
指定の解釈 → 実行時依存の準備と、依存ルートの実体の確認 → 取得 → 宣言の読み取り。
指定の誤りは ThemeSpecError（usage error）、取得と宣言の失敗は原因ごとの例外のまま返す。
*/
async function prepareMigrationTheme(
  themeOption: string,
  projectDirectory: string,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal と関数を持つ
  context: Readonly<MigrationThemeContext>,
): Promise<PreparedTheme> {
  const { files, currentDirectory, dependencyRoot } = context
  const spec = absoluteSpec(parseThemeSpec(themeOption), currentDirectory)

  await context.prepareRuntime?.()
  assertDependencyRootAvailable(dependencyRoot)
  const storeRoot = context.storeRoot()
  if (storeRoot === undefined) {
    throw new SlideCreateRuntimeError(
      'cannot determine the theme location (fix: check the data directory CLAUDE_PLUGIN_DATA)',
      'theme-unknown',
    )
  }
  const fetched = await context.fetch(spec, {
    storeRoot,
    baseDirectory: currentDirectory,
    dependencyRoot,
    warn: context.warn,
    signal: context.signal,
  })

  const { warnings } = await readThemeDeclaration(files, fetched.directory, themeGuidePath())
  return {
    name: fetched.name,
    directory: fetched.directory,
    spec: packageSpec(themeOption, spec, path.resolve(projectDirectory)),
    warnings,
  }
}

export function errorToReason(error: unknown): FailureReason {
  if (error instanceof SlideSyncUsageError) return error.reason
  if (error instanceof SlideSyncRuntimeError) return error.reason
  // infra/slidev-project/fs.ts は SlideCreate{Runtime,Usage}Error を投げる。
  // assertProjectDirectory のルートで、projectDirectoryExists / doesSlidesMdExist が EACCES 等を受けた場合。
  // SlideCreateRuntimeError を投げ、そのまま呼び出し元に届く。
  // ENOENT のルートは SlideSyncRuntimeError に変換される。ここで拾う。
  if (error instanceof SlideCreateRuntimeError) return error.reason
  // テーマの取得・宣言・指定・未参照の失敗は theme-<reason>。
  const themeReason = themeErrorReason(error)
  if (themeReason !== undefined) return themeReason
  /* c8 ignore start -- SlideCreateUsageError は SlideSyncUsageError に置き換えて投げるため到達しない */
  if (error instanceof SlideCreateUsageError) return error.reason
  return 'unknown'
  /* c8 ignore stop */
}

/* c8 ignore start -- 非 Error 例外 (string throw 等) は本実装範囲では未発生、防御網のみ */
function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
/* c8 ignore stop */

export function slideSyncDefaultDependencies(): SlideSyncDependencies {
  return {
    pluginRoot: resolvePluginRoot(),
    dependencyRoot: pluginDependencyRoot(),
    stdout: process.stdout,
    stderr: process.stderr,
  }
}

/**
同期本体だけを呼ぶ shortcut。deck lint を伴わないため、
同期そのものの結果を観測したいテストが使う（本番ルートは `executeSlideSync`）。
*/
export async function runSlideSyncDirectly(
  directory: string,
  options: Readonly<{ nodeModulesOnly: boolean, theme?: string | undefined }>,
  // DI 経由の write は mutate メソッド。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  dependencies: SlideSyncDependencies,
): Promise<SlideSyncResultSummary> {
  return await runSyncCore({ dir: directory, nodeModulesOnly: options.nodeModulesOnly, theme: options.theme }, dependencies)
}
