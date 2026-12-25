// slide_sync ツールのファサード。
// package.json に指定したテーマを取得し、node_modules を作成し直す。
//
// DI は、slidev-project/create.ts を踏襲する。
// 実体ロジックは domain/slidev-project/sync.ts と linked-theme.ts、fs 操作は infra/slidev-project/fs.ts に分離している。

import { createDiagnostics } from '../../diagnostics.js'
import type { FailureReason } from '../../domain/_shared/failure-kind.js'
import { SlideCreateRuntimeError, SlideCreateUsageError } from '../../domain/slidev-project/errors.js'
import { SlideSyncRuntimeError, runSlideSync } from '../../domain/slidev-project/sync.js'
import type { EnsureThemeLinkedPort, SlideSyncSummary } from '../../domain/slidev-project/sync.js'
import { ProjectDirectoryError } from '../../domain/slidev-project/project-directory.js'
import { themeErrorReason } from '../../domain/slidev-theme/error-reason.js'
import type { LayoutCatalog } from '../../domain/slidev-theme/references.js'
import { pluginDependencyRoot } from '../../infra/_shared/dependency-root.js'
import { resolvePluginRoot } from '../../infra/_shared/plugin-root.js'
import { hasSlidesMd, linkNodeModules, projectDirectoryExists } from '../../infra/slidev-project/fs.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import { ensureProjectThemeLinked, linkedThemeDefaultDependencies } from './linked-theme.js'
import { autoDeckLintJsonField, runAutoDeckLint } from './lint.js'
import type { AutoDeckLintReport } from './lint.js'
import { executeSlideTheme } from './theme.js'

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
  テーマの取得と張り直しを任せる port。省略時は実装（git・pnpm・実ファイル）。
  */
  readonly ensureThemeLinked?: EnsureThemeLinkedPort
  /**
  実行時依存を使える状態にする。テーマの指定を確かめた後に呼ぶ。準備できなければ SoftwareUnavailableError を投げる。
  */
  readonly prepareRuntime?: () => Promise<void>
  /**
  テーマの取得を中断する signal（MCP のキャンセル）。
  */
  readonly signal?: AbortSignal
}

export type SlideSyncResultSummary = SlideSyncSummary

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
  directory: string,
  // DI 経由の write は mutate メソッド。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  dependencies: SlideSyncDependencies,
): Promise<SlideSyncExecution> {
  const summary = await runSyncCore(directory, dependencies)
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
      theme: { name: summary.theme.name, spec: summary.theme.spec, directory: summary.theme.directory },
      categories: catalog.categories,
      layouts: catalog.layouts,
      lint: autoDeckLintJsonField(lint),
    },
  }
}

/**
同期後の Slidev のプロジェクトから選択可能なレイアウトを集める。

収集の失敗で sync 自体を失敗させない。
参照が破損した Slidev のプロジェクトでも、node_modules の張り直しは成立させる。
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
    // 一覧を空にして、同期の成否は変えない。
    createDiagnostics(stderr).warning(`cannot read layout catalog: ${directory}: ${formatError(error)}`)
    return { categories: [], layouts: [] }
  }
}

/**
domain sync に実装の port を渡す。deck lint を伴わない同期本体。
*/
async function runSyncCore(
  directory: string,
  // DI 経由の write は mutate メソッド。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  dependencies: SlideSyncDependencies,
): Promise<SlideSyncResultSummary> {
  const dependencyRoot = dependencies.dependencyRoot ?? dependencies.pluginRoot
  // 実行時依存は、テーマの指定を確認した後に準備する。
  const linkTheme: EnsureThemeLinkedPort = async target => await ensureProjectThemeLinked(
    target,
    linkedThemeDefaultDependencies(dependencyRoot, {
      warn: (message) => { createDiagnostics(dependencies.stderr).warning(message) },
      signal: dependencies.signal,
      prepareRuntime: dependencies.prepareRuntime,
    }),
    { rejectsUnmanagedSpec: true },
  )
  return await runSlideSync(directory, {
    dependencyRoot,
    fs: { projectDirectoryExists, doesSlidesMdExist: hasSlidesMd, linkNodeModules },
    ensureThemeLinked: dependencies.ensureThemeLinked ?? linkTheme,
  })
}

export function errorToReason(error: unknown): FailureReason {
  if (error instanceof ProjectDirectoryError) return error.reason
  if (error instanceof SlideSyncRuntimeError) return error.reason
  // infra/slidev-project/fs.ts は SlideCreate{Runtime,Usage}Error を投げる。
  // assertProjectDirectory のルートで、projectDirectoryExists / doesSlidesMdExist が EACCES 等を受けた場合。
  // SlideCreateRuntimeError を投げ、そのまま呼び出し元に届く。
  // ENOENT のルートは ProjectDirectoryError に変換される。ここで拾う。
  if (error instanceof SlideCreateRuntimeError) return error.reason
  // テーマの取得・宣言・指定・未参照の失敗は theme-<reason>。
  const themeReason = themeErrorReason(error)
  if (themeReason !== undefined) return themeReason
  /* c8 ignore start -- SlideCreateUsageError は sync のルートでは発生しないため到達しない */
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
