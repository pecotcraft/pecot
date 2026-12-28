import { loadCases } from '../../_helpers/load-cases.js'
import type { ToolCase } from './tool-case.js'

export const TOOL_CASES = await loadCases<ToolCase>(import.meta.dirname)
