// MCP ツール drawio_export。deps はハンドラ内で組み立てる。

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  type DrawioExportDependencies,
  type DrawioExportExecution,
  drawioExportDefaultDependencies,
  errorToReason,
  executeDrawioExport,
} from '../../commands/drawio/export.js'
import { failureKindOf } from '../../domain/_shared/failure-kind.js'
import { resolvePluginRoot } from '../../infra/_shared/plugin-root.js'
import { defaultIconRoot } from '../../infra/drawio/icons.js'
import { parsePathArguments, toCallToolResult, type FailedToolResult } from '../result.js'
import type { ToolContext, ToolDefinition, ToolCallContext } from '../server.js'
import { warningSuffix, withoutWarningCount } from './_drawio.js'
import {
  captureCommandOutput,
  chromiumDefaultDependencies,
  type ChromiumDependencies,
  ensureChromium,
  formatError,
  MISSING_RUNTIME_OUTPUT_SHAPE,
  PATH_REJECTION_OUTPUT_SHAPE,
  softwareFailure,
  toolOutputFields,
  WINDOWS_PATH_NOTE,
} from './_shared.js'

const drawioExportInput = z.object({
  input_path: z.string().describe('Absolute path of the input .drawio file. ' + WINDOWS_PATH_NOTE),
  icons_dir: z.string().describe('Absolute path of the root directory that resolves icon:// references. If omitted, <plugin-root>/assets/drawio-icons (the catalog bundled with the plugin) is used. Always specify it for diagrams that use a project-specific icon catalog (omitting it does not raise an error). ' + WINDOWS_PATH_NOTE).optional(),
  out_path: z.string().describe('Absolute path of the output SVG. The extension must be .svg. If omitted, it is written to <input_path>.svg. The PDF is written to a sibling file (<out_path with the extension replaced by .pdf>). ' + WINDOWS_PATH_NOTE).optional(),
  pdf: z.boolean().describe('Whether to also write a PDF as a sibling file (<out_path with the extension replaced by .pdf>) alongside the SVG').default(true),
})

const drawioExportShape = {
  event: z.string().describe(
    'drawio.export.done after exporting, drawio.export.error or chromium.unavailable on failure '
    + '(omitted when a path argument is rejected)',
  ),
  file: z.string().describe('Absolute path of the written SVG (success only)'),
  icons: z.number().describe('Number of icon:// references resolved (success only)'),
  pdf: z.string().nullable().optional().describe(
    'Absolute path of the written PDF, or null when no PDF was written (pdf is false or writing it failed; success only)',
  ),
  pdfFailed: z.boolean().optional().describe('Whether writing the PDF failed (success only)'),
}
const drawioExportOutput = toolOutputFields(drawioExportShape, MISSING_RUNTIME_OUTPUT_SHAPE, PATH_REJECTION_OUTPUT_SHAPE)

/**
drawio_export が使う外部とのやり取り。シナリオのテストは、ここにテストダブルを渡す。
*/
export interface DrawioExportToolDependencies {
  readonly chromium: ChromiumDependencies
  readonly export: DrawioExportDependencies
}

function drawioExportToolDefaultDependencies(): DrawioExportToolDependencies {
  return { chromium: chromiumDefaultDependencies(), export: drawioExportDefaultDependencies() }
}

export const handleDrawioExport = async (
  arguments_: Readonly<Record<string, unknown>>,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変。EventTarget で addEventListener を呼ぶため readonly 化できない
  call: ToolCallContext,
  context?: ToolContext,
  dependencies: DrawioExportToolDependencies = drawioExportToolDefaultDependencies(),
): Promise<CallToolResult> => {
  const validated = parsePathArguments(
    drawioExportInput,
    arguments_,
    ['input_path', 'icons_dir', 'out_path'],
  )
  if (validated.rejected !== undefined) return toCallToolResult(validated.rejected)
  const input = validated.input

  // 既定は plugin-root 同梱のカタログ。単体配布では npx の展開先 hash が環境ごとに変わる。
  // 呼び出し側が絶対パスを組み立てられないため、既定を持たないと実質呼べない。
  const iconsRoot = input.icons_dir ?? defaultIconRoot(resolvePluginRoot())

  const output = captureCommandOutput()
  try {
    const execution = await executeDrawioExport(
      input.input_path,
      { icons: iconsRoot, output: input.out_path, pdf: input.pdf },
      {
        ...dependencies.export,
        stdout: output.stdout,
        stderr: output.stderr,
        signal: call.signal,
        prepareBrowser: () => ensureChromium('drawio_export', dependencies.chromium, { signal: call.signal, reportProgress: context?.reportProgress }),
      },
    )
    // PDF 生成の失敗という警告ありでも SVG の書き出しは完了しているので成功で返す。
    return output.finish({
      ok: true,
      data: withoutWarningCount(execution.data),
      message: drawioExportMessage(execution, output.warnings().length),
    })
  }
  catch (error: unknown) {
    return output.finish(softwareFailure(error) ?? drawioExportFailure(error))
  }
}

/**
drawio_export の失敗を ToolResult に写す。
*/
function drawioExportFailure(error: unknown): FailedToolResult {
  return {
    ok: false,
    kind: failureKindOf(errorToReason(error)),
    detail: `drawio_export: ${formatError(error)}`,
    data: { event: 'drawio.export.error' },
  }
}

function drawioExportMessage(execution: Readonly<DrawioExportExecution>, warningCount: number): string {
  const pdf = execution.pdfFile === undefined ? '' : ` (PDF: ${execution.pdfFile})`
  return `wrote SVG to ${execution.outputFile}${pdf}${warningSuffix(warningCount)}`
}

// 定義書の effects (destructive) と idempotent のとおりに明示する。openWorldHint は SDK 既定 (true) のまま。
export const drawioExportTool: ToolDefinition = {
  name: 'drawio_export',
  config: {
    title: 'Export draw.io diagram',
    description: 'Exports drawio XML to a static SVG and a sibling PDF. Set pdf: false to suppress the PDF. It does not check the diagram text, so pass a .drawio that has gone through drawio_create.',
    inputSchema: drawioExportInput,
    outputSchema: drawioExportOutput,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  },
  handler: (arguments_, call, context) => handleDrawioExport(arguments_, call, context),
}
