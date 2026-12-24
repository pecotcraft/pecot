// drawio_create が書体と文字サイズを確かめるときの、テーマの宣言の決め方。
//
// 優先順は、`theme` の指定、図の祖先の Slidev のプロジェクト、本体の既定値。
// - `theme: git+...#tag`: 置き場から取得する（fetchTheme）。
// - `theme: file:<path>`: pecot-theme.json を直接読む。install は要らない。
// - `theme: <path>`: Slidev のプロジェクトかテーマ root。slides.md か pecot-theme.json が無ければ invalid-theme。
// - Slidev のプロジェクト: 祖先 D が slides.md を持ち、図が D/public/ の下にあるときだけ。
// 書体は常に確かめる。5 段のサイズは、Slidev のプロジェクトの中か `theme` 指定のときだけ確かめる。
// 次の Slidev のプロジェクトは、既定値で続ける。移行前のもの（theme-none）と、slides.md の YAML の誤りで theme を読めないもの（theme-unreadable）。解けないテーマ（theme-unlinked・取得や宣言の失敗）は止める。
// 宣言の欠落や schema の違いの警告は、図の作者には直せない。note で出し、警告の件数に数えない。

import path from 'node:path'

import { isRecord } from '../../domain/_shared/json.js'
import type { ThemeFontSizes, ThemeFonts } from '../../domain/drawio/url.js'
import { THEME_DECLARATION_FILE_NAME, readThemeDeclaration } from '../../domain/slidev-theme/declaration.js'
import { DEFAULT_THEME_DECLARATION } from '../../domain/slidev-theme/defaults.js'
import { findDiagramProjectDirectory } from '../../domain/slidev-theme/diagram-project-directory.js'
import type { ThemeFiles } from '../../domain/slidev-theme/ports.js'
import { MIGRATE_ADVICE, ThemeResolveError, resolveProjectTheme } from '../../domain/slidev-theme/project-theme.js'
import { parseThemeSpec } from '../../domain/slidev-theme/theme-spec.js'
import { themeStoreRoot } from '../../infra/_shared/dependency-root.js'
import { themeGuidePath } from '../../infra/_shared/plugin-root.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import { fetchTheme } from '../../infra/slidev-theme/store.js'
import { DrawioUrlRuntimeError, DrawioUrlUsageError } from './errors.js'

export type DrawioThemeSource = 'project' | 'option' | 'default'

/**
図の確認に使うテーマ。`fontSizes` はサイズを確かめるときだけ持つ。
*/
export interface DrawioTheme {
  readonly source: DrawioThemeSource
  /**
  テーマのパッケージ名。既定値では undefined。
  */
  readonly name: string | undefined
  readonly fonts: ThemeFonts
  readonly fontSizes: ThemeFontSizes | undefined
}

export interface DrawioThemeDependencies {
  /**
  同梱アセットの起点。dependencyRoot を省いたときの依存ルートにもなる。
  */
  readonly pluginRoot: string
  readonly dependencyRoot?: string
  readonly files?: ThemeFiles
  readonly fetchTheme?: typeof fetchTheme
  readonly themeStoreRoot?: () => string | undefined
  /**
  `theme` の相対パスを絶対化する基準。省略時はカレント。
  */
  readonly currentDirectory?: string
  readonly signal?: AbortSignal
}

const GIT_PREFIX = 'git+'
const FILE_PREFIX = 'file:'
const SLIDES_FILE_NAME = 'slides.md'

const FALLBACK_THEME: DrawioTheme = {
  source: 'default',
  name: undefined,
  fonts: { body: DEFAULT_THEME_DECLARATION.fonts.body, eastAsian: DEFAULT_THEME_DECLARATION.fonts.eastAsian },
  fontSizes: undefined,
}

/**
MCP の data に載せる `theme`。
*/
export function themeData(theme: Readonly<DrawioTheme>): Readonly<Record<string, unknown>> {
  return {
    source: theme.source,
    ...(theme.name !== undefined && { name: theme.name }),
    fonts: {
      body: [...theme.fonts.body],
      ...(theme.fonts.eastAsian !== undefined && { eastAsian: theme.fonts.eastAsian }),
    },
    ...(theme.fontSizes !== undefined && { fontSizes: { ...theme.fontSizes } }),
  }
}

/**
PNG 撮影のページが読み込む書体名。本文の書体に和文の書体を足す。
*/
export function themeFontNames(theme: Readonly<DrawioTheme>): readonly string[] {
  return [...theme.fonts.body, ...(theme.fonts.eastAsian === undefined ? [] : [theme.fonts.eastAsian])]
}

/**
テーマ root の宣言を読み、図の確認で使う形へ変える。宣言の警告は info で出す。
*/
async function themeFromRoot(
  files: ThemeFiles,
  source: 'project' | 'option',
  name: string,
  directory: string,
  info: (message: string) => void,
): Promise<DrawioTheme> {
  const { declaration, warnings } = await readThemeDeclaration(files, directory, themeGuidePath())
  for (const warning of warnings) info(warning)
  return {
    source,
    name,
    fonts: { body: declaration.fonts.body, eastAsian: declaration.fonts.eastAsian },
    fontSizes: declaration.fontSizes,
  }
}

/**
テーマ root の package.json の name。読めなければディレクトリ名。
*/
async function packageNameOf(files: ThemeFiles, directory: string): Promise<string> {
  const text = await files.readText(path.join(directory, 'package.json'))
  if (text !== undefined) {
    try {
      const parsed: unknown = JSON.parse(text)
      const name = isRecord(parsed) ? parsed['name'] : undefined
      if (typeof name === 'string' && name !== '') return name
    }
    catch {
      // 読めない package.json はディレクトリ名で代える
    }
  }
  return path.basename(directory)
}

async function hasTheme(files: ThemeFiles, directory: string, names: readonly string[]): Promise<boolean> {
  for (const name of names) {
    if ((await files.readText(path.join(directory, name))) !== undefined) return true
  }
  return false
}

function invalidTheme(option: string, detail: string): DrawioUrlUsageError {
  return new DrawioUrlUsageError(`invalid theme (${detail}): ${option}`, 'invalid-theme')
}

async function themeFromOption(
  option: string,
  // DI の port（関数と AbortSignal）を持つため readonly 化できない。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  dependencies: Readonly<DrawioThemeDependencies>,
  files: ThemeFiles,
  currentDirectory: string,
  info: (message: string) => void,
): Promise<DrawioTheme> {
  if (option.startsWith(GIT_PREFIX)) {
    const spec = parseThemeSpec(option)
    const storeRoot = (dependencies.themeStoreRoot ?? themeStoreRoot)()
    if (storeRoot === undefined) {
      throw new DrawioUrlRuntimeError(
        'cannot determine the theme location (fix: check the data directory CLAUDE_PLUGIN_DATA)',
        'theme-unknown',
      )
    }
    const fetched = await (dependencies.fetchTheme ?? fetchTheme)(spec, {
      storeRoot,
      baseDirectory: currentDirectory,
      dependencyRoot: dependencies.dependencyRoot ?? dependencies.pluginRoot,
      signal: dependencies.signal,
      warn: info,
    })
    return await themeFromRoot(files, 'option', fetched.name, fetched.directory, info)
  }

  if (option.startsWith(FILE_PREFIX)) {
    const spec = parseThemeSpec(option)
    /* c8 ignore next 3 -- FILE_PREFIX で始まる指定は parseThemeSpec が必ず file kind にする */
    if (spec.kind !== 'file') throw invalidTheme(option, 'cannot be parsed')
    const directory = path.resolve(currentDirectory, spec.path)
    if (!(await hasTheme(files, directory, [THEME_DECLARATION_FILE_NAME, 'package.json']))) {
      throw invalidTheme(option, `theme ${directory} has neither ${THEME_DECLARATION_FILE_NAME} nor package.json`)
    }
    return await themeFromRoot(files, 'option', await packageNameOf(files, directory), directory, info)
  }

  const directory = path.resolve(currentDirectory, option)
  if (!(await hasTheme(files, directory, [SLIDES_FILE_NAME]))) {
    // slides.md が無い dir は、テーマ root として宣言を直接読む（Slidev のプロジェクトを経由しない）。
    if (await hasTheme(files, directory, [THEME_DECLARATION_FILE_NAME])) {
      return await themeFromRoot(files, 'option', await packageNameOf(files, directory), directory, info)
    }
    throw invalidTheme(
      option,
      `neither a Slidev project nor a theme root: ${directory} has no ${SLIDES_FILE_NAME} or ${THEME_DECLARATION_FILE_NAME}; `
      + '(fix: pass git+https://<host>/<owner>/<repo>.git#<tag>, file:<path>, or a Slidev project path)',
    )
  }
  const resolved = await resolveProjectTheme(files, directory)
  return await themeFromRoot(files, 'option', resolved.name, resolved.directory, info)
}

/**
図の確認に使うテーマを決める。
`theme` の指定・図の祖先の Slidev のプロジェクト・既定値の順。解けないテーマは例外で止める（古い値で確かめ続けない）。
info は取得や宣言の警告と、移行前の案内の出力先。
*/
export async function resolveDrawioTheme(
  diagramPath: string,
  themeOption: string | undefined,
  // DI の port（関数と AbortSignal）を持つため readonly 化できない。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  dependencies: Readonly<DrawioThemeDependencies>,
  info: (message: string) => void,
): Promise<DrawioTheme> {
  const files = dependencies.files ?? new NodeThemeFiles()
  const currentDirectory = dependencies.currentDirectory ?? process.cwd()

  if (themeOption !== undefined && themeOption !== '') {
    return await themeFromOption(themeOption, dependencies, files, currentDirectory, info)
  }

  const project = await findDiagramProjectDirectory(files, diagramPath)
  if (project === undefined) return FALLBACK_THEME

  try {
    const resolved = await resolveProjectTheme(files, project)
    return await themeFromRoot(files, 'project', resolved.name, resolved.directory, info)
  }
  catch (error: unknown) {
    // 移行前の Slidev のプロジェクトは、今は動いている図の作成を止めず、既定値で続ける。
    if (error instanceof ThemeResolveError && error.reason === 'theme-none') {
      info(
        `${project} does not reference a theme; checking with the plugin default fonts. ${MIGRATE_ADVICE}`,
      )
      return FALLBACK_THEME
    }
    if (error instanceof ThemeResolveError && error.reason === 'theme-unreadable') {
      info(`${error.message}; checking with the plugin default fonts`)
      return FALLBACK_THEME
    }
    throw error
  }
}
