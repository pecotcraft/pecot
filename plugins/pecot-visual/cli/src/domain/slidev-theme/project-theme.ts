// Slidev のプロジェクトが参照するテーマを探す。
// `<project>/slides.md` の frontmatter `theme:` と、`<project>/package.json` の `dependencies` から名前を決める。
// テーマ root（`<project>/node_modules/<name>`）を返す。取得はしない（読み取りだけ）。

import path from 'node:path'

import { isMap, parseDocument } from 'yaml'

import { isRecord } from '../_shared/json.js'
import { THEME_DECLARATION_FILE_NAME } from './declaration.js'
import type { ThemeFiles } from './ports.js'
import { isFetchedThemeSpec } from './theme-spec.js'

export type ThemeResolveErrorReason = 'theme-unlinked' | 'theme-none' | 'theme-unreadable'

export class ThemeResolveError extends Error {
  constructor(message: string, readonly reason: ThemeResolveErrorReason) {
    super(message)
    this.name = 'ThemeResolveError'
  }
}

export interface ProjectTheme {
  // パッケージ名
  readonly name: string
  // dependencies の値（`<theme-spec>`）
  readonly spec: string
  // テーマ root の絶対パス
  readonly directory: string
  // Slidev のプロジェクト直下の node_modules で見つかったか。
  // 上位の node_modules（pnpm workspace の hoist など）で見つかったときは false
  readonly linked: boolean
}

const NO_THEME = 'none'

// 失敗の文言に添える、復旧の案内。
function relinkAdvice(projectDirectory: string): string {
  return `call slide_sync with dir: ${projectDirectory} to relink`
}

// slide_sync は git と file: のテーマだけを取得する。ほかの形式のテーマは、利用者がインストールする
function unresolvedAdvice(projectDirectory: string, spec: string): string {
  return isFetchedThemeSpec(spec)
    ? relinkAdvice(projectDirectory)
    : `install the dependencies of ${projectDirectory} with your package manager, or change ${spec} in package.json `
      + `to git+https://<host>/<owner>/<repo>.git#<tag> or file:<absolute path> and ${relinkAdvice(projectDirectory)}`
}

/**
テーマを参照していないときの、テーマの指定の方法の案内。
*/
export const SPECIFY_THEME_ADVICE = 'to specify a theme, write its package name and git+https://<host>/<owner>/<repo>.git#<tag> or file:<absolute path> '
  + 'in dependencies of package.json, set theme in slides.md to that package name, then call slide_sync'

interface Headmatter {
  // エラーの行番号が slides.md の行番号と同じになるように、前の行の数だけ改行を足した YAML
  readonly yaml: string
  // Slidev が frontmatter として読む形か。`---` の次の行が空行だと、Slidev は frontmatter として読まない
  readonly strict: boolean
  readonly closed: boolean
}

const OPENING_LINE = /^---(?!-)/u
const YAML_CODE_BLOCK = /^(\s*```ya?ml)([\s\S]*?)```/u

/**
slides.md の先頭の frontmatter を、`@slidev/parser` と同じ形で取り出す。
先頭の BOM・`---` の行の末尾の空白・先頭の yaml のコードブロックも、同じように扱う。
単体の配布物では `@slidev/parser` を解決できないため、import せずに合わせている。
*/
function extractHeadmatter(source: string): Headmatter | undefined {
  const text = source.replace(/^\u{FEFF}/u, '')
  const lines = text.split(/\r?\n/u)
  if (OPENING_LINE.test(lines[0] ?? '')) {
    const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
    const body = end === -1 ? lines.slice(1) : lines.slice(1, end)
    return { yaml: ['', ...body].join('\n'), strict: (lines[1] ?? '').trim() !== '', closed: end !== -1 }
  }
  const block = YAML_CODE_BLOCK.exec(text)
  if (block === null) return undefined
  const before = (block[1] ?? '').replaceAll(/[^\n]/gu, '')
  return { yaml: before + (block[2] ?? ''), strict: true, closed: true }
}

function unreadableError(projectDirectory: string, reason: string): ThemeResolveError {
  const file = path.join(projectDirectory, 'slides.md')
  return new ThemeResolveError(
    `cannot read theme from ${file}: ${reason}; fix the YAML frontmatter of ${file} `
    + '(close the frontmatter with ---, close every quote, and enclose a value that contains ": " in quotes)',
    'theme-unreadable',
  )
}

// yaml の message は、1 行目に理由と位置、2 行目から該当の行の抜粋を持つ
function firstLine(message: string): string {
  return (message.split('\n', 1)[0] ?? '').replace(/:$/u, '')
}

// 閉じない引用符のように誤りが theme の値の中にあると、値の一部が欠けるか、次の行までつながる
function isErrorInTheme(contents: unknown, errorOffsets: readonly number[]): boolean {
  const node = isMap(contents) ? contents.get('theme', true) : undefined
  const [start, end] = node?.range ?? [Infinity, -1]
  return errorOffsets.some(offset => offset >= start && offset <= end)
}

/**
frontmatter の値を読む。Slidev と同じく、YAML に誤りがあっても読めた項目を使う。
theme を読めなかったことを、テーマの指定が無いことと区別するため、読めない理由を reason で返す。
*/
function parseHeadmatter(headmatter: Headmatter): { readonly theme: unknown } | { readonly reason: string } {
  if (!headmatter.closed) return { reason: 'the frontmatter has no closing ---' }
  const document = parseDocument(headmatter.yaml)
  const syntaxError = document.errors[0]
  let value: unknown
  try {
    value = document.toJS()
  }
  catch (error: unknown) {
    return { reason: firstLine(error instanceof Error ? error.message : String(error)) }
  }
  const theme = isRecord(value) ? value['theme'] : undefined
  if (syntaxError !== undefined && (typeof theme !== 'string' || isErrorInTheme(document.contents, document.errors.map(error => error.pos[0])))) return { reason: firstLine(syntaxError.message) }
  if (value !== null && value !== undefined && !isRecord(value)) return { reason: 'the frontmatter is not a YAML mapping' }
  return { theme }
}

/**
`<project>/slides.md` の frontmatter `theme:` を読む。
無い・`none` は undefined（テーマを指していない）。YAML の誤りで読めないときは `theme-unreadable` で止める。
対処の方法が異なるので、読めないことと、テーマを指していないことを分けて伝える。
*/
async function readThemeField(files: ThemeFiles, projectDirectory: string): Promise<string | undefined> {
  const text = await files.readText(path.join(projectDirectory, 'slides.md'))
  const headmatter = text === undefined ? undefined : extractHeadmatter(text)
  if (headmatter === undefined) return undefined
  const parsed = parseHeadmatter(headmatter)
  if ('reason' in parsed) {
    if (!headmatter.strict) return undefined
    throw unreadableError(projectDirectory, parsed.reason)
  }
  const { theme } = parsed
  return typeof theme === 'string' && theme !== '' && theme !== NO_THEME ? theme : undefined
}

async function readDependencies(files: ThemeFiles, projectDirectory: string): Promise<ReadonlyMap<string, string>> {
  const file = path.join(projectDirectory, 'package.json')
  const text = await files.readText(file)
  if (text === undefined) {
    throw new ThemeResolveError(
      `file not found: ${file} (fix: create ${file} with the theme in dependencies, then ${relinkAdvice(projectDirectory)})`,
      'theme-unlinked',
    )
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  }
  catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new ThemeResolveError(`cannot read ${file} as JSON: ${reason} (fix: correct the JSON of ${file})`, 'theme-unlinked')
  }
  const record = isRecord(raw) ? raw : {}
  const rawDependencies = isRecord(record['dependencies']) ? record['dependencies'] : {}
  const dependencies = new Map<string, string>()
  for (const [name, spec] of Object.entries(rawDependencies)) {
    if (typeof spec === 'string') dependencies.set(name, spec)
  }
  return dependencies
}

const SCOPED_THEME_PREFIX = '@slidev/theme-'
const THEME_PREFIX = 'slidev-theme-'

/**
パス形式の `theme:`（`./theme`・`../theme`・`/abs`・`@/x`・スラッシュを含む非スコープの名前）か。
Slidev はこれをパッケージ名でなくパスとして扱う。
*/
function isPathTheme(theme: string): boolean {
  const isExplicitPath = theme.startsWith('.') || theme.startsWith('/') || theme.startsWith('@/')
  return isExplicitPath || (theme.includes('/') && !theme.startsWith('@'))
}

/**
Slidev のテーマ名の解決。
`@` 始まりか `slidev-theme-` の接頭辞付きの名前は、完全な名前として候補 1 つにする。
短い名前（`default` など）は `@slidev/theme-<x>`、`slidev-theme-<x>`、`<x>` の順で探す。
*/
function candidateNames(theme: string): readonly string[] {
  return theme.startsWith('@') || theme.startsWith(THEME_PREFIX) ? [theme] : [`${SCOPED_THEME_PREFIX}${theme}`, `${THEME_PREFIX}${theme}`, theme]
}

async function isThemeRoot(files: ThemeFiles, directory: string): Promise<boolean> {
  return (await files.readText(path.join(directory, 'package.json'))) !== undefined
}

/**
Node の解決と同じく、Slidev のプロジェクトから上位へ `node_modules/<name>` を順に探す。
最初に `package.json` が読めた dir を返す。ルートまで無ければ undefined。
*/
async function findThemeRoot(files: ThemeFiles, projectDirectory: string, name: string): Promise<string | undefined> {
  let current = projectDirectory
  for (;;) {
    const candidate = path.join(current, 'node_modules', name)
    if (await isThemeRoot(files, candidate)) return candidate
    const parent = path.dirname(current)
    if (parent === current) return undefined
    current = parent
  }
}

async function requireThemeDependency(
  files: ThemeFiles,
  projectDirectory: string,
  theme: string,
): Promise<{ readonly name: string, readonly spec: string }> {
  if (isPathTheme(theme)) {
    throw new ThemeResolveError(
      `theme in slides.md is a path: ${theme}; path themes are not supported by pecotv; ${SPECIFY_THEME_ADVICE}`,
      'theme-none',
    )
  }
  const dependencies = await readDependencies(files, projectDirectory)
  const name = candidateNames(theme).find(candidate => dependencies.has(candidate))
  const spec = name === undefined ? undefined : dependencies.get(name)
  if (name === undefined || spec === undefined) {
    throw new ThemeResolveError(
      `no package for the theme in slides.md is in dependencies of package.json: ${theme} `
      + `(searched names: ${candidateNames(theme).join(', ')}); add the theme to dependencies, then `
      + relinkAdvice(projectDirectory),
      'theme-unlinked',
    )
  }
  return { name, spec }
}

/**
Slidev のプロジェクトが `dependencies` で参照するテーマの名前と指定（spec）を返す。node_modules には触れない。
`theme:` が none か未指定（テーマを参照しない Slidev のプロジェクト）は undefined。
`theme:` に当たるパッケージが `dependencies` に無ければ `theme-unlinked`。
張り直しが、張られていないテーマの取得元を知るために使う。
*/
export async function findProjectThemeDependency(
  files: ThemeFiles,
  projectDirectory: string,
): Promise<{ readonly name: string, readonly spec: string } | undefined> {
  const theme = await readThemeField(files, projectDirectory)
  return theme === undefined ? undefined : await requireThemeDependency(files, projectDirectory, theme)
}

/**
Slidev のプロジェクトが参照するテーマの名前・指定・root を返す。
- 通常: `theme:` の名前を Slidev の解決順で `dependencies` で探し、`<project>/node_modules/<name>` を root にする。
  無ければ上位の `node_modules/<name>` を順に探す（pnpm workspace の hoist）。
- 止める場合: root が無ければ `theme-unlinked`、テーマを指していない Slidev のプロジェクトは `theme-none` にする。
  slides.md の YAML の誤りで `theme:` を読めなければ、`theme-unreadable` にする。
  テーマを指していない dir が `pecot-theme.json` を持つなら、テーマの dir を Slidev のプロジェクトとして読んだ誤りなので、
  文言を分けて `theme-none` で止める。
*/
export async function resolveProjectTheme(files: ThemeFiles, projectDirectory: string): Promise<ProjectTheme> {
  const theme = await readThemeField(files, projectDirectory)

  if (theme === undefined) {
    throw await themeNoneError(files, projectDirectory)
  }

  const { name, spec } = await requireThemeDependency(files, projectDirectory, theme)

  const directory = await findThemeRoot(files, projectDirectory, name)
  if (directory === undefined) {
    throw new ThemeResolveError(
      `theme not found in ${path.join(projectDirectory, 'node_modules', name)} or in any parent node_modules: ${name}; `
      + unresolvedAdvice(projectDirectory, spec),
      'theme-unlinked',
    )
  }
  return { name, spec, directory, linked: directory === path.join(projectDirectory, 'node_modules', name) }
}

/**
`pecot-theme.json` を持つ dir（テーマの dir）か。
*/
async function hasThemeDeclaration(files: ThemeFiles, directory: string): Promise<boolean> {
  return (await files.readText(path.join(directory, THEME_DECLARATION_FILE_NAME))) !== undefined
}

/**
テーマを参照していない dir を `theme-none` で止める例外。
テーマの dir（`pecot-theme.json` を持つ）なら、テーマの指定の案内ではなく、テーマの dir だと伝える文言にする。
*/
export async function themeNoneError(files: ThemeFiles, projectDirectory: string): Promise<ThemeResolveError> {
  const message = await hasThemeDeclaration(files, projectDirectory)
    ? themeRootMessage(projectDirectory)
    : `${projectDirectory} does not reference a theme (theme in slides.md is none or unset); ${SPECIFY_THEME_ADVICE}`
  return new ThemeResolveError(message, 'theme-none')
}

/**
テーマの dir を Slidev のプロジェクトとして読んだときに止める文言。
*/
function themeRootMessage(directory: string): string {
  return `not a Slidev project (it is a theme dir with ${THEME_DECLARATION_FILE_NAME}): ${directory}; `
    + 'create a separate Slidev project that references the theme and specify that dir'
}
