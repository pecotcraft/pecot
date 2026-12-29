// PostToolUse の mcp_tool フックが呼ぶツール（file_*）の共通の処理。
// 結果は command フックの stdout と同じに読まれるので、text は JSON のオブジェクト 1 つにし、isError を付けない。
/* eslint-disable security/detect-non-literal-fs-filename -- 編集されたファイルと、プラグインの同梱物のパスだけを扱う */
// ToolCallContext.signal（AbortSignal）は readonly にできない。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */

import { realpathSync, statSync } from 'node:fs'
import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { SpawnResult } from '../../domain/_shared/spawn-result.js'
import { readThemeDeclaration } from '../../domain/slidev-theme/declaration.js'
import { themeErrorReason } from '../../domain/slidev-theme/error-reason.js'
import { resolveProjectTheme } from '../../domain/slidev-theme/project-theme.js'
import { referencesDirectoriesOf } from '../../domain/slidev-theme/references.js'
import { DEPENDENCY_RECOVERY_HINT } from '../../infra/_shared/dependency-root.js'
import { resolvePluginRoot, themeGuidePath } from '../../infra/_shared/plugin-root.js'
import { NodeThemeFiles } from '../../infra/slidev-theme/fs.js'
import type { ToolCallContext, ToolDefinition } from '../server.js'
import { formatError } from './_shared.js'

const TIMEOUT_EXIT_CODE = 124
export const RECOVERY_LINE = `To restore it, ${DEPENDENCY_RECOVERY_HINT}.`

const fileInput = z.object({
  file_path: z.string().describe('Absolute path of the file that was written or edited (the hook passes tool_input.file_path)'),
  cwd: z.string().optional().describe('Working directory of the session. Text rules for a file outside a git repository read .textlintignore from here'),
})

const fileOutput = z.object({
  hookSpecificOutput: z.strictObject({
    hookEventName: z.literal('PostToolUse'),
    additionalContext: z.string().describe('Notice passed to the agent'),
  }).optional().describe('Present only when there is something to tell the agent'),
})

export type FileInput = z.infer<typeof fileInput>

interface HookOutput {
  readonly hookSpecificOutput?: { readonly hookEventName: 'PostToolUse', readonly additionalContext: string }
}

/**
返すオブジェクトを text 1 ブロックと structuredContent の両方に載せる。
*/
export function hookResult(additionalContext?: string): CallToolResult {
  const output: HookOutput = additionalContext === undefined
    ? {}
    : { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext } }
  return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: { ...output } }
}

/**
1 行目に `<kind>: `、2 行目以降に空白 2 つを付ける。空行は空のまま残す。
*/
export function hookMessage(kind: 'warning', text: string): string {
  return text.replace(/\n+$/, '').split('\n')
    .map((line, index) => (index === 0 ? `${kind}: ${line}` : (line === '' ? '' : `  ${line}`)))
    .join('\n')
}

interface CappedContext {
  readonly body: string
  // 切ったときだけ "Truncated at ..." の 1 行
  readonly note: string
}

/**
本文を UTF-8 のバイト数で行単位に切る。切ったら、残りの行のうち `item` に合う数を note に書く。
*/
export function capContext(max: number, item: RegExp, unit: string, text: string): CappedContext {
  const lines = text.replace(/\n+$/, '').split('\n')
  let size = 0
  let cut: number | undefined
  for (const [index, line] of lines.entries()) {
    const cost = Buffer.byteLength(line) + (index === 0 ? 0 : 1)
    if (size + cost > max) {
      cut = index
      break
    }
    size += cost
  }
  if (cut === undefined) return { body: lines.join('\n'), note: '' }
  const rest = lines.slice(Math.max(cut, 1)).filter(line => item.test(line)).length
  const body = cut === 0 ? headWithinBytes(lines[0] ?? '', max) : lines.slice(0, cut).join('\n')
  return { body, note: `Truncated at ${String(max)} bytes: ${String(rest)} more ${unit} not shown.` }
}

function headWithinBytes(line: string, max: number): string {
  let head = ''
  for (const character of line) {
    if (Buffer.byteLength(head + character) > max) break
    head += character
  }
  return head
}

export function withNote(capped: Readonly<CappedContext>): string {
  return capped.note === '' ? '' : `\n${capped.note}`
}

/**
編集されたファイルの位置。dir は論理パス（symlink を解かない）。
*/
export interface EditedFile {
  readonly filePath: string
  readonly directory: string
  readonly projectRoot: string | undefined
  // projectRoot からの相対パス。Slidev のプロジェクトの外なら undefined
  readonly relative: string | undefined
}

export function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory()
  }
  catch {
    return false
  }
}

export function isFile(target: string): boolean {
  try {
    return statSync(target).isFile()
  }
  catch {
    return false
  }
}

/**
`slides.md` と `pages/` を持つ最も近い上の dir。論理パスで遡る（pages/ が Slidev のプロジェクトの外への symlink でも見失わない）。
*/
export function findProjectRoot(directory: string): string | undefined {
  let current = directory
  while (current !== '' && current !== path.dirname(current)) {
    if (isFile(path.join(current, 'slides.md')) && isDirectory(path.join(current, 'pages'))) return current
    current = path.dirname(current)
  }
  return undefined
}

export function locateFile(input: Readonly<FileInput>): EditedFile | undefined {
  if (input.file_path === '') return undefined
  const filePath = path.resolve(input.cwd ?? process.cwd(), input.file_path)
  const directory = path.dirname(filePath)
  const projectRoot = isDirectory(directory) ? findProjectRoot(directory) : undefined
  const relative = projectRoot === undefined
    ? undefined
    : [path.relative(projectRoot, directory), path.basename(filePath)].filter(part => part !== '').join('/')
  return { filePath, directory, projectRoot, relative }
}

export function isPagesMarkdown(relative: string | undefined): boolean {
  return relative?.startsWith('pages/') === true && relative.endsWith('.md')
}

export function physicalPath(target: string): string {
  try {
    return realpathSync(target)
  }
  catch {
    return target
  }
}

export function assetsDirectory(): string {
  return physicalPath(path.join(resolvePluginRoot(), 'assets', 'slidev'))
}

/**
テーマを読めなかった理由の文。eslint は、theme-unlinked・theme-none・theme-unreadable・invalid-reference 以外の理由を「宣言を読めない」と書く。
*/
export function themeFailureLine(theme: Readonly<{ reason: string | undefined, detail: string }>, isDeclarationWording = false): string {
  if (theme.reason === undefined) return `The theme declaration could not be fetched (${theme.detail}).`
  if (theme.reason === 'invalid-reference') return `The layout references could not be read (reason: invalid-reference). ${theme.detail}`
  if (isDeclarationWording && theme.reason !== 'theme-unlinked' && theme.reason !== 'theme-none' && theme.reason !== 'theme-unreadable') {
    return `The theme declaration could not be read (reason: ${theme.reason}). ${theme.detail}`
  }
  return `The theme could not be resolved (reason: ${theme.reason}). ${theme.detail}`
}

export function exitLabel(result: Readonly<SpawnResult>): string {
  if (result.timedOut) return String(TIMEOUT_EXIT_CODE)
  return result.exitCode === null ? `signal ${result.signal ?? 'unknown'}` : String(result.exitCode)
}

export function combinedOutput(result: Readonly<SpawnResult>): string {
  return [result.stdout, result.stderr].filter(text => text !== '').join('\n').replace(/\n+$/, '')
}

export function headLines(text: string): string {
  return text.split('\n').slice(0, 10).join('\n')
}

export async function guarded(notify: (reason: string) => CallToolResult, run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run()
  }
  catch (error: unknown) {
    return notify(`An unexpected error stopped the check: ${formatError(error)}`)
  }
}

type ReferencesLocation = { readonly ok: true, readonly directories: readonly string[] }
  | { readonly ok: false, readonly reason: string | undefined, readonly detail: string }

/**
参照の dir の一覧を、テーマの宣言だけから求める。参照の YAML は読まない（構文の誤りは validator が違反として報告する）。
*/
export async function locateReferences(projectRoot: string): Promise<ReferencesLocation> {
  try {
    const files = new NodeThemeFiles()
    const theme = await resolveProjectTheme(files, projectRoot)
    const { declaration } = await readThemeDeclaration(files, theme.directory, themeGuidePath())
    const directories = referencesDirectoriesOf({
      themeRoot: theme.directory,
      projectDirectory: projectRoot,
      referencesDirectory: declaration.layouts.references,
    })
    return { ok: true, directories }
  }
  catch (error: unknown) {
    return { ok: false, reason: themeErrorReason(error), detail: formatError(error) }
  }
}

export const HOOK_NOTE = 'Called by the PostToolUse hook after Write and Edit. '
  + 'Returns {} when there is nothing to report, otherwise hookSpecificOutput.additionalContext. Never fails.'

export function fileTool(
  name: string,
  title: string,
  description: string,
  handle: (input: Readonly<FileInput>, call: Readonly<ToolCallContext>) => Promise<CallToolResult>,
): ToolDefinition {
  return {
    name,
    isForHook: true,
    config: {
      title,
      description,
      inputSchema: fileInput,
      outputSchema: fileOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handler: async (arguments_, call): Promise<CallToolResult> => {
      const parsed = fileInput.safeParse(arguments_)
      return parsed.success ? await handle(parsed.data, call) : hookResult()
    },
  }
}
