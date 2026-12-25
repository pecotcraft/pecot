// 公開するツールの集約。serve.ts が createMcpServer() へ渡す。
// 呼び出しごとに配列を組み直すのは、slide 系がツール定義をファクトリ関数で公開しているため。

import type { ToolDefinition } from '../server.js'
import { drawioCreateTool, drawioExportTool } from './drawio.js'
import { evidenceCreateTool } from './evidence.js'
import { fileBriefTool, fileLintTool, fileValidateTool } from './file.js'
import { slideTools } from './slide.js'
import { slideDevTool } from './slide-dev.js'
import { slidePageTool } from './slide-page.js'
import { slideThemeTool } from './slide-theme.js'

/**
tools/list に公開するツール。並びはそのまま tools/list の並びになる。
*/
export function allTools(): readonly ToolDefinition[] {
  return [
    ...slideTools(),
    slideDevTool(),
    slidePageTool(),
    slideThemeTool(),
    drawioCreateTool,
    drawioExportTool,
    evidenceCreateTool,
    fileLintTool,
    fileValidateTool,
    fileBriefTool,
  ]
}
