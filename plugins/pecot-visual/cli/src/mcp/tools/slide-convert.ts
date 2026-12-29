// MCP ツール slide_convert。deps はハンドラ内で組み立てる。

import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  convertErrorDiagnostics,
  errorToReason,
  executeSlideConvert,
  resolveDefaultOut,
  slideConvertDefaultDependencies,
} from '../../commands/slidev-to-pptx/convert.js'
import type {
  SlideConvertDependencies,
  SlideConvertOptions,
} from '../../commands/slidev-to-pptx/convert.js'
import { parsePathArguments, toCallToolResult } from '../result.js'
import type { ToolContext, ToolDefinition, ToolCallContext } from '../server.js'
import {
  captureCommandOutput,
  chromiumDefaultDependencies,
  ensureChromium,
  ensureRuntimeDependencies,
  MISSING_RUNTIME_OUTPUT_SHAPE,
  PATH_REJECTION_OUTPUT_SHAPE,
  runtimeDefaultDependencies,
  softwareFailure,
  toolOutputFields,
  WINDOWS_PATH_NOTE,
  type ChromiumDependencies,
  type RuntimeDependencies,
} from './_shared.js'
import { failureResult } from './_slide.js'

const pipelineErrorsOutput = z.array(z.strictObject({
  level: z.string().describe('slide or element'),
  slideNumber: z.number().optional(),
  selector: z.string().optional().describe('CSS selector of the element (element level only)'),
  message: z.string(),
}))

const perSlideTimingOutput = z.strictObject({
  key: z.string().describe('Step, as <slide> or <slide>/<click>'),
  elapsedMs: z.number(),
  cache: z.enum(['hit', 'miss']).optional(),
  phases: z.record(z.string(), z.number()).optional().describe('Time per phase in milliseconds (converted steps only)'),
})

const slideConvertShape = {
  event: z.string().describe(
    'slide.convert.done on success; slide.convert.error, runtime-dependencies.unavailable or chromium.unavailable on failure '
    + '(omitted when a path argument is rejected)',
  ),
  input: z.string().describe('Absolute path of the converted Slidev project (success only)'),
  output: z.string().describe('Absolute path of the written .pptx (success only)'),
  durationMs: z.number().describe('Time the conversion took in milliseconds (success only)'),
  errors: pipelineErrorsOutput.describe(
    'Conversion errors per slide or element (empty when none). Element-level errors do not fail the call. '
    + 'Returned on success and on slide.convert.error',
  ),
  animationTimingRemovedSlides: z.number().describe(
    'Number of slides whose p:timing from decorative CSS animations was removed (success only)',
  ),
  timings: z.strictObject({
    scan: z.number(),
    phase1: z.number(),
    phase2: z.number(),
    perSlide: z.array(perSlideTimingOutput),
    outer: z.strictObject({
      cleanBuild: z.number(),
      slidevBuild: z.number(),
      pipeline: z.number(),
      mergeAndPostprocess: z.number(),
    }),
    singlePass: z.looseObject({}).optional().describe('Timing of the single-pass route (only when it was tried)'),
  }).optional().describe('Time spent per stage in milliseconds (success only, when measured)'),
  cache: z.strictObject({
    enabled: z.boolean().describe('Whether the diff cache was used'),
    hits: z.number(),
    misses: z.number(),
    invalidated: z.enum(['none', 'all:env', 'all:manifest', 'all:key', 'all:error', 'partial']).describe('How existing cache entries were invalidated'),
  }).optional().describe('Diff cache result (success only, when the cache was handled)'),
}
const slideConvertOutput = toolOutputFields(slideConvertShape, MISSING_RUNTIME_OUTPUT_SHAPE, PATH_REJECTION_OUTPUT_SHAPE)

const slideConvertInput = z.object({
  project_dir: z.string()
    .describe('Absolute path of the Slidev project directory. Relative paths are not accepted. ' + WINDOWS_PATH_NOTE),
  out_path: z.string().optional()
    .describe('Absolute path of the output .pptx. If omitted, <project_dir>/pptx/<title of slides.md | basename>.pptx. '
      + WINDOWS_PATH_NOTE),
  transition_type: z.enum(['fade', 'morph']).optional()
    .describe('Slide transition type (default: fade)'),
  transition_duration_ms: z.number().int().positive().optional()
    .describe('Slide transition duration, as a positive integer in milliseconds (default: 500)'),
  morph_option: z.enum(['byObject', 'byWord', 'byChar']).optional()
    .describe('Granularity of the morph transition. Only meaningful when transition_type=morph'),
  cache: z.boolean().default(true)
    .describe('Whether to read the diff cache. Even with false, the cache is rebuilt when the conversion completes'),
})

/**
`slidev build` と in-process pipeline を起動するため、全ツールの中で最も長時間かかる。
progress ハートビートは server.ts 側が一律で送り、文言は工程と変換の件数・割合に差し替える。
*/
export function slideConvertTool(
  buildDependencies: () => SlideConvertDependencies = slideConvertDefaultDependencies,
  buildRuntimeDependencies: () => RuntimeDependencies = runtimeDefaultDependencies,
  buildChromiumDependencies: () => ChromiumDependencies = chromiumDefaultDependencies,
): ToolDefinition {
  return {
    name: 'slide_convert',
    config: {
      title: 'Convert Slidev to PPTX',
      description: 'Converts a Slidev project to PPTX. The duration is proportional to the number of slides (just under 30 seconds for 55 slides).',
      inputSchema: slideConvertInput,
      outputSchema: slideConvertOutput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    handler: async (
      arguments_: Readonly<Record<string, unknown>>,
      // ToolCallContext.signal (AbortSignal は EventTarget で addEventListener を呼ぶため readonly 化できない)。
      // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
      call: ToolCallContext,
      context?: ToolContext,
    ): Promise<CallToolResult> => {
      const validated = parsePathArguments(slideConvertInput, arguments_, ['project_dir', 'out_path'])
      if (validated.rejected !== undefined) return toCallToolResult(validated.rejected)
      const input = validated.input

      const output = captureCommandOutput()
      const preparation = { signal: call.signal, reportProgress: context?.reportProgress }
      try {
        // 出力を捕捉する。warning の行は warnings、失敗のときの出力は log に入る。
        const dependencies: SlideConvertDependencies = {
          ...buildDependencies(),
          stdout: output.stdout,
          stderr: output.stderr,
          // 工程と変換の件数・割合を progress 通知の文言に流す。
          ...(context !== undefined && { onProgress: context.reportProgress }),
          // クライアントのキャンセルで slidev build と pipeline を止める。
          signal: call.signal,
          prepareRuntime: () => ensureRuntimeDependencies('slide_convert', buildRuntimeDependencies(), preparation),
          prepareBrowser: () => ensureChromium('slide_convert', buildChromiumDependencies(), preparation),
        }
        const out = input.out_path
          ?? await resolveDefaultOut(path.resolve(input.project_dir), output.stderr)
        const options: SlideConvertOptions = {
          out,
          cache: input.cache,
          ...(input.transition_type !== undefined && { transitionType: input.transition_type }),
          ...(input.transition_duration_ms !== undefined && { transitionDurationMs: input.transition_duration_ms }),
          ...(input.morph_option !== undefined && { morphOption: input.morph_option }),
        }
        const execution = await executeSlideConvert(input.project_dir, options, dependencies)
        return output.finish({
          ok: true,
          data: execution.data,
          message: `slide_convert: ${execution.summary.inputAbs} -> ${execution.summary.outputAbs}`
            + ` (${String(Math.round(execution.summary.durationMs))}ms)`,
        })
      }
      catch (error: unknown) {
        return output.finish(softwareFailure(error) ?? failureResult(
          'slide.convert.error',
          errorToReason(error),
          error,
          convertErrorDiagnostics(error),
        ))
      }
    },
  }
}
