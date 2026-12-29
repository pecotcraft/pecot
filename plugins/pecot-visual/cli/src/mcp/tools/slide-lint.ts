// MCP ツール slide_lint。deps はハンドラ内で組み立てる。

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  errorToReason,
  executeSlideLint,
  slideLintDefaultDependencies,
} from '../../commands/slidev-project/lint.js'
import type { SlideLintDependencies } from '../../commands/slidev-project/lint.js'
import { parsePathArguments, toCallToolResult } from '../result.js'
import type { ToolDefinition } from '../server.js'
import {
  captureCommandOutput,
  PATH_REJECTION_OUTPUT_SHAPE,
  toolOutputFields,
  WINDOWS_PATH_NOTE,
  withPresence,
} from './_shared.js'
import { failureResult, slideLintSummaryShape } from './_slide.js'

const slideLintShape = {
  event: z.string().describe(
    'slide.lint.done or slide.lint.violations on success, slide.lint.error on failure (omitted when a path argument is rejected)',
  ),
  dir: z.string().describe('Absolute path of the linted Slidev project (success only)'),
  ...withPresence(slideLintSummaryShape, 'success only'),
}
const slideLintOutput = toolOutputFields(slideLintShape, PATH_REJECTION_OUTPUT_SHAPE)

const slideLintInput = z.object({
  dir: z.string()
    .describe('Absolute path of the Slidev project to lint. Relative paths are not accepted. ' + WINDOWS_PATH_NOTE),
})

/**
違反の検出は「報告が成果」なので、違反があっても成功で返す。
違反の有無は outcome の項目で読む。
*/
export function slideLintTool(
  buildDependencies: () => SlideLintDependencies = slideLintDefaultDependencies,
): ToolDefinition {
  return {
    name: 'slide_lint',
    config: {
      title: 'Lint Slidev deck',
      description: 'Lints the whole Slidev project (pages/**/*.md and slides.md) '
        + 'and returns the list of violations. The call itself succeeds even with violations; outcome is violations when any are found.',
      inputSchema: slideLintInput,
      outputSchema: slideLintOutput,
      // 読み取りのみで何も書き換えず、ネットワークにも到達しない。
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handler: async (arguments_: Readonly<Record<string, unknown>>): Promise<CallToolResult> => {
      const validated = parsePathArguments(slideLintInput, arguments_, ['dir'])
      if (validated.rejected !== undefined) return toCallToolResult(validated.rejected)
      const input = validated.input

      const output = captureCommandOutput()
      try {
        const dependencies: SlideLintDependencies = {
          ...buildDependencies(),
          stdout: output.stdout,
          stderr: output.stderr,
        }
        const { summary, data } = await executeSlideLint({ dir: input.dir }, dependencies)
        const hasViolations = summary.outcome === 'violations'
        return output.finish({
          ok: true,
          data,
          message: hasViolations
            ? `slide_lint: violations found (${summary.directory}); ${String(summary.errorCount)} errors`
            + `; ${String(summary.warningCount)} warnings`
            : `slide_lint: succeeded (${summary.directory}); ${String(summary.lintedFileCount)} files linted`,
        })
      }
      catch (error: unknown) {
        return output.finish(failureResult(
          'slide.lint.error',
          errorToReason(error),
          error,
        ))
      }
    },
  }
}
