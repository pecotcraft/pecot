// slide_page ツール。レイアウトのスケルトンページを pages/ に書き、参照 yaml と includes を返す。
// 参照 yaml とレイアウト名は executeSlideTheme で引く。除外規則を書き写すと片方だけ古くなるため。

// 開くのは引数で受けた Slidev のプロジェクトの下の pages/ と、executeSlideTheme が返した参照 yaml の絶対パス、参照 yaml が宣言した include 名だけ。
/* eslint-disable security/detect-non-literal-fs-filename */

import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

import { errorToReason as slideLintErrorToReason } from '../../commands/slidev-project/lint.js'
import {
  errorToReason as slideThemeErrorToReason,
  executeSlideTheme,
} from '../../commands/slidev-project/theme.js'
import { hasSlidesMd, projectDirectoryExists } from '../../infra/slidev-project/fs.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import { createDiagnostics } from '../../diagnostics.js'
import { failureKindOf, type FailureKind, type FailureReason } from '../../domain/_shared/failure-kind.js'
import { isRecord } from '../../domain/_shared/json.js'
import { assertProjectDirectory } from '../../domain/slidev-project/project-directory.js'
import { extractSkeleton, isFrontmatterBlock } from '../../domain/slidev-theme/skeleton.js'
import { parsePathArguments, toCallToolResult } from '../result.js'
import type { FailedToolResult, ToolResult } from '../result.js'
import type { ToolCallContext, ToolDefinition } from '../server.js'
import {
  captureCommandOutput,
  formatError,
  optionalFields,
  PATH_REJECTION_OUTPUT_SHAPE,
  toolOutputFields,
  WINDOWS_PATH_NOTE,
  withPresence,
  type CommandOutput,
} from './_shared.js'
import { LAYOUT_CATALOG_OUTPUT_SHAPE } from './slide.js'

const slidePageShape = {
  event: z.string().describe('slide.page.done on success, slide.page.error on failure (omitted when a path argument is rejected)'),
  layout: z.string().describe('Layout name of the generated page (success only)'),
  category: z.string().describe('Category ID of the layout (success only)'),
  deprecated: z.boolean().describe('Whether the layout is deprecated (success only)'),
  path: z.string().describe('Absolute path of the written page (success only)'),
  skeleton: z.string().describe('Frontmatter written to the page (success only)'),
  reference: z.string().describe('Full text of the reference yaml of the layout (success only)'),
  includes: z.record(z.string(), z.string()).describe(
    'Full text of the shared yaml files the reference yaml includes, keyed by name (success only; empty when none)',
  ),
  ...optionalFields(withPresence(LAYOUT_CATALOG_OUTPUT_SHAPE, 'failure only, kind unknown-layout')),
}
const slidePageOutput = toolOutputFields(slidePageShape, PATH_REJECTION_OUTPUT_SHAPE)

/**
生成するページの拡張子。省略された `file` にはこれを補う。
*/
const PAGE_EXTENSION = '.md'

/**
ページファイル名の先頭が数字かの判定。

slidev-pages-lint の `no-numeric-filename-prefix` と同一ロジック (拡張子を除いた stem に
`/^\d/`) を生成時に適用する。eslint プラグインは Slidev のプロジェクト側の dist を実行時に解決する
別ルートなので import できず、regex をここに持つ。同値性は unit テストで pin する。
*/
const LEADING_DIGIT_REGEX = /^\d/

/**
pages/ 直下限定にするため、パス区切りを含む名前は受け付けない。
*/
const PATH_SEPARATOR_REGEX = /[/\\]/

/**
拡張子を除いた stem に許す文字。

先頭を `\w` に限るのは `..md` (stem が `.`) や ` .md` (stem が空白) のような、
拡張子だけ揃っていて名前として成立しない指定を弾くため。
*/
const PAGE_STEM_REGEX = /^\w[\w.-]*$/

/**
書き込みの失敗と読み取りの失敗の、対処の方法。
*/
const WRITE_FIX = 'check that pages/ is a directory that you can write to, the free disk space, and the length of the file name'
const READ_FIX = 'check that you have permission to read the file'

const slidePageInput = z.object({
  layout: z.string()
    .describe('Layout name. Decide the presentation style from the categories (categories) in the slide_create / slide_sync response, '
      + 'then choose from the names in layouts that belong to that category'),
  dir: z.string()
    .describe('Absolute path of the Slidev project to generate the page in. Relative paths are not accepted. ' + WINDOWS_PATH_NOTE),
  file: z.string()
    .describe('File name to generate directly under pages/ (.md may be omitted). Names with path separators or starting with a digit are not accepted'),
  force: z.boolean().default(false)
    .describe('Overwrite when a page with the same name already exists'),
})

/**
失敗時の ToolResult (捕捉した出力は呼び出し側が output.finish で移す)。
*/
function failure(
  reason: FailureReason,
  detail: string,
  extra: Readonly<Record<string, unknown>> = {},
): FailedToolResult {
  return {
    ok: false,
    kind: failureKindOf(reason),
    detail,
    data: { event: 'slide.page.error', ...extra },
  }
}

type PageFileName
  = | { readonly ok: true, readonly filename: string }
    | { readonly ok: false, readonly reason: FailureKind, readonly detail: string }

/**
`file` を pages/ 直下のファイル名へ正規化する。

拒否するのは次の 3 つ。
(1) パス区切りを含む名前 = pages/ の外や下位ディレクトリを指すもの。
(2) 名前として成立しない stem = 空・記号始まりなど。
(3) 数字始まりの stem = lint の no-numeric-filename-prefix 違反になるもの。
(3) を生成時に弾くのは、書けてしまうと直後の lint で必ず落ちてリネームのやり直しになるため。
*/
export function normalizePageFileName(file: string): PageFileName {
  if (PATH_SEPARATOR_REGEX.test(file)) {
    return {
      ok: false,
      reason: 'invalid-file-name',
      detail: `file must not contain a path separator: ${file}; pages are generated only directly under pages/ of the Slidev project`,
    }
  }

  const filename = file.endsWith(PAGE_EXTENSION) ? file : `${file}${PAGE_EXTENSION}`
  const stem = filename.slice(0, filename.length - PAGE_EXTENSION.length)
  if (stem === '') {
    return {
      ok: false,
      reason: 'invalid-file-name',
      detail: 'file is empty; specify the file name of the page to generate',
    }
  }
  if (!PAGE_STEM_REGEX.test(stem)) {
    return {
      ok: false,
      reason: 'invalid-file-name',
      detail: `file contains characters that cannot be used in a file name: ${file}`
        + '; use a name that starts with an alphanumeric character and consists only of alphanumerics, underscores, hyphens and dots '
        + '(e.g. cover.md)',
    }
  }
  if (LEADING_DIGIT_REGEX.test(stem)) {
    return {
      ok: false,
      reason: 'numeric-filename-prefix',
      detail: `file must not start with a digit: ${filename}`
        + '; slide order is managed only by the order of src: entries in slides.md, '
        + 'so use an English name that does not start with a digit (e.g. cover.md)',
    }
  }
  return { ok: true, filename }
}

type ReferenceReader = (file: string) => Promise<string>

type IncludedReferences
  = | { readonly ok: true, readonly includes: Record<string, string> }
    | { readonly ok: false, readonly reason: 'broken-reference' | 'reference-read-failed', readonly detail: string }

/**
参照 yaml の includes にある名前。文字列でない要素は、lint と同じく無視する。
*/
function includeNames(referenceText: string): readonly string[] {
  const reference: unknown = parseYaml(referenceText)
  const names: unknown = isRecord(reference) ? reference['includes'] : undefined
  return Array.isArray(names) ? names.filter(name => typeof name === 'string') : []
}

function isInside(directory: string, file: string): boolean {
  return path.relative(directory, file).split(path.sep)[0] !== '..'
}

/**
参照 yaml が `includes:` で宣言した共通仕様 yaml を全文で読む。

蓄積先を Map にするのは、参照 yaml 由来のキー (`__proto__` 等) がオブジェクトリテラルの
特別扱いに吸われて取りこぼされないようにするため。
*/
async function readIncludedReferences(
  reference: { readonly filename: string, readonly text: string, readonly theme: string },
  referencesDirectories: readonly string[],
  readReferenceText: ReferenceReader,
): Promise<IncludedReferences> {
  const includes = new Map<string, string>()
  for (const name of includeNames(reference.text)) {
    const filename = `${name}.yaml`
    // lint が読む順（Slidev のプロジェクトの references/ が先）で探す。
    const candidates = referencesDirectories.map(directory => ({ directory, file: path.join(directory, filename) }))
    if (candidates.some(({ directory, file }) => !isInside(directory, file))) {
      return {
        ok: false,
        reason: 'broken-reference',
        detail: `includes in ${reference.filename} points outside references/: ${name}`
          + `; specify the name of a yaml file in references/ of theme ${reference.theme}`,
      }
    }
    const included = candidates.find(({ file }) => existsSync(file))
    if (included === undefined) {
      return {
        ok: false,
        reason: 'broken-reference',
        detail: `${filename} included by ${reference.filename} not found in ${referencesDirectories.join(' , ')}`
          + `; add ${filename} to references/ of theme ${reference.theme}`,
      }
    }
    try {
      includes.set(name, await readReferenceText(included.file))
    }
    catch (error: unknown) {
      return { ok: false, reason: 'reference-read-failed', detail: readFailureDetail(included.file, error) }
    }
  }
  return { ok: true, includes: Object.fromEntries(includes) }
}

function readFailureDetail(file: string, error: unknown): string {
  return `could not read the reference yaml (${file}): ${formatError(error)} (fix: ${READ_FIX})`
}

function writeFailure(error: unknown): FailedToolResult {
  return failure('write-failed', `${formatError(error)} (fix: ${WRITE_FIX})`)
}

/**
`wx` で開いた書き込みが既存ファイルに当たったか。
*/
function isAlreadyExistsError(error: unknown): boolean {
  /* c8 ignore next -- fs が投げるのは code を持つ Error だけで、true 分岐は防御網のみ */
  if (!(error instanceof Error) || !('code' in error)) return false
  const { code } = error
  return typeof code === 'string' && code === 'EEXIST'
}

/**
テーマの解決・宣言の失敗を、slide_page の失敗応答にする。reason は slide_theme と同じ。
復旧の案内は、例外の文言が持つ。
*/
function themeFailure(error: unknown): FailedToolResult {
  return failure(slideThemeErrorToReason(error), formatError(error))
}

/**
引数検証後の実処理。捕捉した出力は呼び出し側が output.finish で移す。

実行時依存 (永続層) と Chromium は要らない。参照 yaml の読み取りと 1 ファイルの書き込み
だけなので、実行時依存の無い環境でも通る。
*/
async function generatePage(
  input: Readonly<z.infer<typeof slidePageInput>>,
  readReferenceText: ReferenceReader,
  // CommandOutput の stderr は WritableStream で write が mutate のため readonly 化できない。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  output: Readonly<CommandOutput>,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変。EventTarget で addEventListener を呼ぶため readonly 化できない
  signal: AbortSignal,
): Promise<ToolResult> {
  const file = normalizePageFileName(input.file)
  if (!file.ok) return failure(file.reason, file.detail)

  try {
    await assertProjectDirectory(input.dir, { projectDirectoryExists, doesSlidesMdExist: hasSlidesMd })
  }
  catch (error: unknown) {
    return failure(slideLintErrorToReason(error), formatError(error))
  }

  // テーマの解決・宣言の読み取りに失敗したら、そのまま原因を返す。
  // 参照 yaml の置き場は executeSlideTheme が決めるので、ここで固定の場所を探さない。
  let execution: Awaited<ReturnType<typeof executeSlideTheme>>
  try {
    execution = await executeSlideTheme({ dir: input.dir }, { files: new NodeThemeFiles() })
  }
  catch (error: unknown) {
    return themeFailure(error)
  }
  const { data: theme, references } = execution
  const diagnostics = createDiagnostics(output.stderr)
  for (const warning of theme.warnings) diagnostics.warning(warning)

  // 一致確認はファイルを開く前に済ませる。layout は利用者入力なので、パストラバーサル・
  // hidden 名・大文字違いはここで構造的に落とす (一致確認を後ろに回すと任意ファイル読みになる)。
  const entry = theme.layouts.find(candidate => candidate.layout === input.layout)
  const reference = references.entries.find(candidate => candidate.name === input.layout)
  if (entry === undefined || reference === undefined) {
    return failure(
      'unknown-layout',
      `layout not found in theme ${theme.theme.name} referenced by ${input.dir}: ${input.layout}`
      + '; decide the presentation style from categories, then choose from layouts of that category',
      { categories: theme.categories, layouts: theme.layouts },
    )
  }
  if (!reference.file.endsWith('.yaml')) {
    return failure(
      'skeleton-unavailable',
      `cannot write a skeleton: theme ${theme.theme.name} has no reference yaml for ${entry.layout} (references/${entry.layout}.yaml)`
      + '; add the reference yaml to the theme or place it in references/ of the Slidev project',
    )
  }

  // catalog の確認と読み取りの間に参照 yaml が消える競合は、書き込みの失敗と分けて報告する。
  let referenceText: string
  try {
    referenceText = await readReferenceText(reference.file)
  }
  catch (error: unknown) {
    return failure('reference-read-failed', readFailureDetail(reference.file, error))
  }
  const skeleton = extractSkeleton(referenceText)
  if (skeleton === undefined) {
    return failure(
      'skeleton-unavailable',
      `cannot extract skeleton frontmatter from ${entry.filename} (examples is empty)`
      + `; the reference yaml is corrupted (fix: repair ${reference.file} of theme ${theme.theme.name})`,
    )
  }
  if (!isFrontmatterBlock(skeleton)) {
    return failure(
      'skeleton-unavailable',
      `cannot write a skeleton: examples in ${entry.filename} is not enclosed in \`---\``
      + `; the reference yaml is corrupted (fix: repair ${reference.file} of theme ${theme.theme.name})`,
    )
  }

  const included = await readIncludedReferences(
    { filename: entry.filename, text: referenceText, theme: theme.theme.name },
    theme.lint.referencesDirectories,
    readReferenceText,
  )
  if (!included.ok) return failure(included.reason, included.detail)

  // 既存ページの保護は open のフラグに任せる (事前の存在確認と書き込みの間に別プロセスが
  // 作ったページを上書きしないため)。force のときだけ `w` で上書きを許す。
  const pagesDirectory = path.join(input.dir, 'pages')
  const target = path.join(pagesDirectory, file.filename)
  signal.throwIfAborted()
  // pages という名前のファイルがあると mkdir も EEXIST を返す。file-exists と区別するため、別に捕捉する。
  try {
    await mkdir(pagesDirectory, { recursive: true })
  }
  catch (error: unknown) {
    return writeFailure(error)
  }
  try {
    await writeFile(target, skeleton, { encoding: 'utf8', flag: input.force ? 'w' : 'wx' })
  }
  catch (error: unknown) {
    return isAlreadyExistsError(error)
      ? failure('file-exists', `file already exists: ${target}; pass force: true to overwrite, or specify a different file`)
      : writeFailure(error)
  }

  // 書いたページのパスは path の項目で返す。
  return {
    ok: true,
    data: {
      event: 'slide.page.done',
      layout: entry.layout,
      category: entry.category,
      deprecated: entry.deprecated,
      path: target,
      skeleton,
      reference: referenceText,
      includes: included.includes,
    },
    message: `slide_page: generated (${target})`
      + '; fill in the content following props / text_constraints in reference, '
      + `then register "src: ./pages/${file.filename}" in slides.md separately`,
  }
}

/**
`slide_page` のハンドラ。

実処理の例外はすべてここで失敗応答へ畳む。SDK へ抜けると structuredContent の無い
応答になり、outputSchema を宣言したツールの契約が破れる (slide.ts / drawio.ts と同じ流儀)。
*/
async function handleSlidePage(
  arguments_: Readonly<Record<string, unknown>>,
  readReferenceText: ReferenceReader,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変。EventTarget で addEventListener を呼ぶため readonly 化できない
  call: ToolCallContext,
): Promise<CallToolResult> {
  const validated = parsePathArguments(slidePageInput, arguments_, ['dir'])
  if (validated.rejected !== undefined) return toCallToolResult(validated.rejected)

  // テーマの警告は捕捉先の stderr に書き、output.finish で warnings へ移す。
  const output = captureCommandOutput()
  try {
    return output.finish(await generatePage(validated.input, readReferenceText, output, call.signal))
  }
  catch (error: unknown) {
    return output.finish(failure('write-failed', formatError(error)))
  }
}

/**
`slide_page` のツール定義。
*/
export function slidePageTool(
  // 参照 yaml の読み取り。catalog の確認と読み取りの間に消える競合を、テストが再現するために差し替える。
  readReferenceText: ReferenceReader = file => readFile(file, 'utf8'),
): ToolDefinition {
  return {
    name: 'slide_page',
    config: {
      title: 'Create Slidev page',
      description: 'Generates a skeleton page for one layout under pages/ of the Slidev project, '
        + 'and returns the specification of that layout (props / text_constraints / clicks / best_practices / anti_patterns / examples). '
        + 'The specification is returned in reference and includes. '
        + 'Decide the presentation style from the categories (categories) in the slide_create / slide_sync response, '
        + 'then choose the layout name from layouts of that category '
        + '(passing an unknown name returns categories and layouts in the response). '
        + 'The generated page must be registered separately as a src: entry in slides.md.',
      inputSchema: slidePageInput,
      outputSchema: slidePageOutput,
      // Slidev のプロジェクト配下の読み取りと 1 ファイルの書き込みだけで、ネットワークには到達しない。
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    handler: (arguments_, call) => handleSlidePage(arguments_, readReferenceText, call),
  }
}
