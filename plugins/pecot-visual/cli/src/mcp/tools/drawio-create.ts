// MCP ツール drawio_create。deps はハンドラ内で組み立てる。

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  drawioUrlDefaultDependencies,
  errorData,
  errorToReason,
  type DrawioUrlDependencies,
  executeDrawioUrl,
} from '../../commands/drawio/url.js'
import { failureKindOf } from '../../domain/_shared/failure-kind.js'
import { parsePathArguments, toCallToolResult, withoutCommonFailureFields } from '../result.js'
import type { ToolContext, ToolDefinition, ToolCallContext } from '../server.js'
import { warningSuffix, withoutWarningCount } from './_drawio.js'
import {
  captureCommandOutput,
  chromiumDefaultDependencies,
  type ChromiumDependencies,
  ensureChromium,
  failureDetailOf,
  normalizeThemeArgument,
  PATH_REJECTION_OUTPUT_SHAPE,
  TEXT_VIOLATION_OUTPUT_SHAPE,
  toolOutputFields,
  WINDOWS_PATH_NOTE,
} from './_shared.js'

const drawioCreateInput = z.object({
  input_path: z.string().describe('Absolute path of the input .drawio file. ' + WINDOWS_PATH_NOTE),
  mode: z.enum(['view', 'edit']).describe('Purpose of the generated URL (view / edit). The generated URL is the same for both').default('view'),
  out_path: z.string().describe('Absolute path of the .html file to write the viewer HTML to (opening it redirects to draw.io). If omitted, only the URL is returned in url. ' + WINDOWS_PATH_NOTE).optional(),
  theme: z.string()
    .describe('Theme used to check the font and font size: `git+https://<host>/<owner>/<repo>.git#<tag>`, `file:<absolute path>`, '
      + 'or the absolute path of a Slidev project or a theme root. If omitted, the theme of the Slidev project is used when the diagram is under its `public/`; '
      + 'otherwise the built-in default (sans-serif) is used. When the diagram for a slide is placed outside the Slidev project, pass the absolute path of the Slidev project. '
      + WINDOWS_PATH_NOTE)
    .optional(),
  png: z.boolean().describe('Whether to also write a PNG as a sibling file (<out_path with the extension replaced by .png>) when out_path is given').default(true),
})

const drawioThemeFontsOutput = z.strictObject({
  body: z.array(z.string()).describe('Body fonts the labels are checked against'),
  eastAsian: z.string().optional().describe('East Asian font (omitted when the theme does not declare one)'),
})

const drawioThemeOutput = z.strictObject({
  source: z.enum(['project', 'option', 'default']).describe(
    'Where the theme came from: Slidev project (ancestor Slidev project of the diagram), option (theme argument), default (built-in default)',
  ),
  name: z.string().optional().describe('Package name of the theme (omitted for the built-in default)'),
  fonts: drawioThemeFontsOutput.describe('Fonts the labels are checked against'),
  fontSizes: z.strictObject({
    heading: z.number(),
    headingSm: z.number(),
    body: z.number(),
    bodySm: z.number(),
    label: z.number(),
  }).optional().describe('Font sizes (px) the labels are checked against (only when the theme came from a Slidev project or the theme argument)'),
})

const drawioCreateShape = {
  event: z.string().describe('drawio.url.done on success, drawio.url.error on failure (omitted when a path argument is rejected)'),
  url: z.string().optional().describe('Generated draw.io URL (success only, when out_path is omitted)'),
  file: z.string().optional().describe('Absolute path of the written viewer HTML (success only, when out_path is given)'),
  png: z.string().nullable().optional().describe(
    'Absolute path of the written PNG, or null when writing it failed (success only, when out_path is given and png is true)',
  ),
  pngFailed: z.boolean().optional().describe('Whether writing the PNG failed (success only, when out_path is given and png is true)'),
  theme: drawioThemeOutput.describe('Theme the font and font size were checked against (success only)'),
}
const drawioCreateOutput = toolOutputFields(drawioCreateShape, TEXT_VIOLATION_OUTPUT_SHAPE, PATH_REJECTION_OUTPUT_SHAPE)

function drawioCreateMessage(outputFile: string | undefined, warningCount: number): string {
  const warnings = warningSuffix(warningCount)
  return outputFile === undefined
    ? `generated drawio URL${warnings}`
    : `wrote drawio viewer HTML to ${outputFile}${warnings}`
}

/**
drawio_create が使う外部とのやり取り。シナリオのテストは、ここにテストダブルを渡す。
*/
export interface DrawioCreateToolDependencies {
  readonly chromium: ChromiumDependencies
  readonly url: DrawioUrlDependencies
}

export function drawioCreateToolDefaultDependencies(): DrawioCreateToolDependencies {
  return { chromium: chromiumDefaultDependencies(), url: drawioUrlDefaultDependencies() }
}

export const handleDrawioCreate = async (
  arguments_: Readonly<Record<string, unknown>>,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変。EventTarget で addEventListener を呼ぶため readonly 化できない
  call: ToolCallContext,
  context?: ToolContext,
  dependencies: DrawioCreateToolDependencies = drawioCreateToolDefaultDependencies(),
): Promise<CallToolResult> => {
  const validated = parsePathArguments(drawioCreateInput, arguments_, ['input_path', 'out_path'])
  if (validated.rejected !== undefined) return toCallToolResult(validated.rejected)
  const input = validated.input

  // theme の file: とパスは、MCP サーバが読める絶対パスにそろえる。解釈できない値は実処理の前に弾く。
  const normalized = input.theme === undefined ? undefined : normalizeThemeArgument(input.theme, { allowPath: true })
  if (normalized?.ok === false) {
    const detail = normalized.detail
    return toCallToolResult({
      ok: false,
      kind: 'invalid-option',
      detail: `drawio_create: ${detail}`,
      data: { event: 'drawio.url.error' },
    })
  }

  const output = captureCommandOutput()
  try {
    const execution = await executeDrawioUrl(
      input.input_path,
      { mode: input.mode, png: input.png, theme: normalized?.theme, output: input.out_path },
      {
        ...dependencies.url,
        stdout: output.stdout,
        stderr: output.stderr,
        signal: call.signal,
        // ブラウザを準備できないときも、PNG の失敗として警告にし、表示用 HTML は書く。
        capturePng: async (...pngArguments) => {
          await ensureChromium('drawio_create PNG output', dependencies.chromium, { signal: call.signal, reportProgress: context?.reportProgress })
          return await dependencies.url.capturePng(...pngArguments)
        },
      },
    )
    // 警告ありでも URL の生成そのものは完了しているので成功で返す。
    return output.finish({
      ok: true,
      data: withoutWarningCount(execution.data),
      message: drawioCreateMessage(execution.outputFile, output.warnings().length),
    })
  }
  catch (error: unknown) {
    const data = errorData(error)
    return output.finish({
      ok: false,
      kind: failureKindOf(errorToReason(error)),
      detail: `drawio_create: ${failureDetailOf(error, data)}`,
      data: withoutCommonFailureFields(data),
    })
  }
}

// 定義書の effects (destructive) と idempotent のとおりに明示する。openWorldHint は SDK 既定 (true) のまま。
export const drawioCreateTool: ToolDefinition = {
  name: 'drawio_create',
  config: {
    title: 'Create draw.io diagram',
    description: 'Turns drawio XML into a deliverable that opens directly in a browser. Writes viewer HTML (.html; opening it redirects to draw.io) to out_path and, by default, also writes a rendered PNG (useful for checking the rendering). icon:// references are resolved to data URIs and embedded. Before generating, it checks the diagram labels against the text rules and generates nothing if there is a violation. The font and font size are checked against the theme declaration (theme, or the theme of the Slidev project that is an ancestor of the diagram), and the result is returned in theme.',
    inputSchema: drawioCreateInput,
    outputSchema: drawioCreateOutput,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
  handler: (arguments_, call, context) => handleDrawioCreate(arguments_, call, context),
}
