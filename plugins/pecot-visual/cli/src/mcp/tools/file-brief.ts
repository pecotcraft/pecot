// MCP ツール file_brief。
/* eslint-disable security/detect-non-literal-fs-filename -- 編集されたファイルと、プラグインの同梱物のパスだけを扱う */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { isMap, isScalar, parseDocument } from 'yaml'

import { isRecord } from '../../domain/_shared/json.js'
import { findProjectThemeDependency } from '../../domain/slidev-theme/project-theme.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import type { ToolDefinition } from '../server.js'
import {
  assetsDirectory,
  capContext,
  type EditedFile,
  type FileInput,
  fileTool,
  HOOK_NOTE,
  hookMessage,
  hookResult,
  isFile,
  isPagesMarkdown,
  locateFile,
  locateReferences,
  physicalPath,
  RECOVERY_LINE,
  themeFailureLine,
  withNote,
} from './_file.js'
import { formatError } from './_shared.js'

// 文脈の上限は UTF-8 のバイト数。
const CONTEXT_MAX_LAYOUT = 3500
const LAYOUT_SECTION_KEYS: ReadonlySet<unknown> = new Set(['status', 'best_practices', 'anti_patterns'])

interface SharedReferenceModule {
  readonly extractFrontmatterText: (text: string) => string | null
  readonly parseFrontmatter: (text: string) => unknown
  readonly findFrontmatterError: (text: string) => { readonly line: number, readonly reason: string } | null
}

function isSharedReferenceModule(value: unknown): value is SharedReferenceModule {
  return isRecord(value)
    && typeof value['extractFrontmatterText'] === 'function'
    && typeof value['parseFrontmatter'] === 'function'
    && typeof value['findFrontmatterError'] === 'function'
}

/**
規約を取得できない理由。message は、そのまま通知の本文になる。
*/
class ConventionsUnavailableError extends Error {
  public override readonly name = 'ConventionsUnavailableError'
}

async function loadSharedReferenceModule(): Promise<SharedReferenceModule> {
  const shared = path.join(assetsDirectory(), 'scripts', 'eslint', '_shared', 'dist', 'index.js')
  if (!isFile(shared)) {
    throw new ConventionsUnavailableError(`The page parser is missing (${shared}).\n${RECOVERY_LINE}`)
  }
  const module_: unknown = await import(pathToFileURL(physicalPath(shared)).href)
  if (!isSharedReferenceModule(module_)) {
    throw new ConventionsUnavailableError(`The page parser lacks the required functions (${shared}).\n${RECOVERY_LINE}`)
  }
  return module_
}

/**
ページの layout。layout の指定が無いか、参照の YAML の名前にならなければ undefined。
*/
function layoutOf(shared: Readonly<SharedReferenceModule>, source: string): string | undefined {
  const failure = shared.findFrontmatterError(source)
  if (failure !== null) {
    throw new ConventionsUnavailableError(`The page frontmatter could not be read at line ${String(failure.line)}: ${failure.reason}`)
  }
  const frontmatter = shared.parseFrontmatter(source)
  const layout = isRecord(frontmatter) ? frontmatter['layout'] : undefined
  // `../` と、`_template` などの内部ファイルを弾く。
  return typeof layout === 'string' && /^[a-z0-9][\w.-]*$/i.test(layout) ? layout : undefined
}

/**
参照の YAML から、規約の項目の原文を抜き出す。範囲は、項目のキーの行から次のキーの行の手前まで。
次のキーの直前にある空行と行頭からのコメントは、次の項目のものとして除く。
*/
function sectionBlocks(source: string): readonly string[] {
  const { contents, errors } = parseDocument(source)
  const failure = errors.at(0)
  if (failure !== undefined) throw failure
  if (!isMap(contents)) return []
  if (contents.flow === true) {
    if (contents.items.every(({ key }) => !isScalar(key) || !LAYOUT_SECTION_KEYS.has(key.value))) return []
    throw new Error('the top level is a flow mapping ({ ... }), so the sections cannot be quoted; write one key per line')
  }
  const starts = contents.items.map(({ key }) => source.lastIndexOf('\n', key.range[0]) + 1)
  return contents.items.flatMap(({ key }, index) => {
    if (!isScalar(key) || !LAYOUT_SECTION_KEYS.has(key.value)) return []
    const lines = source.slice(starts.at(index), starts.at(index + 1) ?? contents.range[1]).split('\n')
    return lines.slice(0, lines.findLastIndex(line => line.trim() !== '' && !line.startsWith('#')) + 1).join('\n')
  })
}

function readSections(yamlPath: string): readonly string[] {
  try {
    return sectionBlocks(readFileSync(yamlPath, 'utf8'))
  }
  catch (error: unknown) {
    throw new ConventionsUnavailableError(`The reference yaml could not be read (${yamlPath}): ${formatError(error)}`, { cause: error })
  }
}

/**
slides.md にテーマの指定が無いか。reason の theme-none は、パスで指定したテーマも含むので使わない。
*/
async function isThemeUnspecified(projectRoot: string): Promise<boolean> {
  try {
    return await findProjectThemeDependency(new NodeThemeFiles(), projectRoot) === undefined
  }
  catch {
    return false
  }
}

/**
編集したページの規約。対応する規約が無ければ undefined、取得できなければ例外にする。
*/
async function findConventions(file: Readonly<EditedFile>, projectRoot: string): Promise<string | undefined> {
  const shared = await loadSharedReferenceModule()
  // テーマより先に読む。layout の無いページでは、テーマの誤りを知らせない。
  const layout = layoutOf(shared, readFileSync(file.filePath, 'utf8'))
  if (layout === undefined) return undefined

  const references = await locateReferences(projectRoot)
  if (!references.ok) {
    if (await isThemeUnspecified(projectRoot)) return undefined
    throw new ConventionsUnavailableError(themeFailureLine(references, true))
  }
  const { directories } = references
  const physicalDirectory = physicalPath(file.directory)
  if (directories.some(directory => physicalPath(directory) === physicalDirectory)) return undefined

  const yamlPath = directories.map(directory => path.join(directory, `${layout}.yaml`)).find(candidate => existsSync(candidate))
  if (yamlPath === undefined) return undefined
  const sections = readSections(yamlPath)
  return sections.length === 0 ? undefined : `${yamlPath}:\n\n${sections.join('\n\n')}`
}

async function briefFile(input: Readonly<FileInput>): Promise<CallToolResult> {
  const file = locateFile(input)
  // slides.md は束ねる側なので対象外
  if (file?.projectRoot === undefined || !isPagesMarkdown(file.relative)) return hookResult()
  try {
    const conventions = await findConventions(file, file.projectRoot)
    if (conventions === undefined) return hookResult()
    const capped = capContext(CONTEXT_MAX_LAYOUT, /./, 'lines', conventions)
    return hookResult(`${capped.body}${withNote(capped)}`)
  }
  catch (error: unknown) {
    const reason = error instanceof ConventionsUnavailableError
      ? error.message
      : `An unexpected error occurred: ${formatError(error)}`
    return hookResult(hookMessage('warning', `layout conventions not provided: ${file.filePath}\n${reason}\n`
      + 'The conventions for the layout of this page could not be obtained.'))
  }
}

/**
編集したページの layout に当たる参照の YAML から、status・best_practices・anti_patterns の原文を返す。
*/
export const fileBriefTool: ToolDefinition = fileTool(
  'file_brief',
  'Brief layout conventions',
  'Returns the status, best_practices and anti_patterns sections, verbatim, of the reference yaml for the layout '
  + 'of an edited page under pages/ in a Slidev project, with the yaml path. When the conventions cannot be obtained, it reports the reason instead. It does not judge the page. ' + HOOK_NOTE,
  async input => briefFile(input),
)
