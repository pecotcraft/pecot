// slide_sync の domain ロジック。
// package.json に指定したテーマを取得し、node_modules を作成し直す。利用者の作成したファイルは変更しない。

import { SoftwareUnavailableError } from '../_shared/software-unavailable.js'
import { isThemeError } from '../slidev-theme/error-reason.js'
import { SlideCreateRuntimeError } from './errors.js'
import { assertProjectDirectory, type ProjectDirectoryFs } from './project-directory.js'

/**
node_modules の作成の失敗。
*/
export class SlideSyncRuntimeError extends Error {
  readonly reason = 'symlink-failed'

  constructor(message: string) {
    super(message)
    this.name = 'SlideSyncRuntimeError'
  }
}

/**
node_modules に張るテーマ。`name` の項目を `directory` へ張る。
*/
export interface NodeModulesThemeLink {
  readonly name: string
  readonly directory: string
}

/**
取得して張ったテーマ。`spec` は package.json の指定。
*/
export interface LinkedTheme extends NodeModulesThemeLink {
  readonly spec: string
}

export interface NodeModulesLinkSummary {
  readonly nodeModulesTarget: string
  readonly entries: number
}

export interface SlideSyncFsAdapter extends ProjectDirectoryFs {
  readonly linkNodeModules: (
    projectDirectory: string,
    dependencyRoot: string,
    themes: readonly NodeModulesThemeLink[],
  ) => Promise<NodeModulesLinkSummary>
}

export interface SlideSyncSummary {
  readonly directory: string
  readonly nodeModulesTarget: string
  readonly theme: LinkedTheme
}

/**
テーマの取得と、node_modules・生成ファイルの更新を任せる port。
`nodeModulesTarget` は、node_modules を作成し直したときだけ値がある。
*/
export type EnsureThemeLinkedPort = (projectDirectory: string) => Promise<{
  readonly theme: LinkedTheme
  readonly nodeModulesTarget: string | undefined
}>

export interface SlideSyncDependencies {
  readonly dependencyRoot: string
  readonly fs: SlideSyncFsAdapter
  readonly ensureThemeLinked: EnsureThemeLinkedPort
}

export async function runSlideSync(
  directory: string,
  dependencies: Readonly<SlideSyncDependencies>,
): Promise<SlideSyncSummary> {
  await assertProjectDirectory(directory, dependencies.fs)
  try {
    const { theme, nodeModulesTarget } = await dependencies.ensureThemeLinked(directory)
    if (nodeModulesTarget !== undefined) return { directory, nodeModulesTarget, theme }
    // リンクの記録が最新でも、利用者が node_modules の中を変更していることがあるので、作成し直す。
    const link: NodeModulesThemeLink = { name: theme.name, directory: theme.directory }
    const linked = await dependencies.fs.linkNodeModules(directory, dependencies.dependencyRoot, [link])
    return { directory, nodeModulesTarget: linked.nodeModulesTarget, theme }
  }
  catch (error: unknown) {
    throw wrapLinkError(error, directory)
  }
}

/**
原因の文を持つ例外（テーマの取得・宣言・指定の失敗など）はそのまま、それ以外は symlink-failed にして返す。
*/
function wrapLinkError(error: unknown, directory: string): Error {
  return isThemeError(error) || error instanceof SoftwareUnavailableError || error instanceof SlideCreateRuntimeError
    ? error
    : new SlideSyncRuntimeError(
        `relinking node_modules failed: ${formatError(error)} `
        + `(fix: make ${directory} and its node_modules writable, close the programs that use them, then call slide_sync again)`,
      )
}

/* c8 ignore start -- 非 Error 例外 (string throw 等) は本実装範囲では未発生、防御網のみ */
function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
/* c8 ignore stop */
