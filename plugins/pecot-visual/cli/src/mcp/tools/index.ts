// 公開するツールの集約。serve.ts が createMcpServer() へ渡す。
// 呼び出しごとに配列を組み直すのは、slide 系がツール定義をファクトリ関数で公開しているため。

import type { BundledSkill } from '../../infra/skills/catalog.js'
import type { ToolDefinition } from '../server.js'
import { drawioCreateTool, drawioExportTool } from './drawio.js'
import { drawioSearchTool } from './drawio-search.js'
import { evidenceCreateTool } from './evidence.js'
import { fileBriefTool, fileLintTool, fileValidateTool } from './file.js'
import { skillReadTool } from './skill-read.js'
import { slideTools } from './slide.js'
import { slideDevTool } from './slide-dev.js'
import { slidePageTool } from './slide-page.js'
import { slideThemeTool } from './slide-theme.js'

/**
tools/list に公開するツール。並びはそのまま tools/list の並びになる。skill_read は、スキルを読み込んだときだけ公開する。
*/
export function allTools(skills?: readonly BundledSkill[]): readonly ToolDefinition[] {
  return [
    ...slideTools(),
    slideDevTool(),
    slidePageTool(),
    slideThemeTool(),
    drawioCreateTool,
    drawioExportTool,
    drawioSearchTool,
    evidenceCreateTool,
    fileLintTool,
    fileValidateTool,
    fileBriefTool,
    ...(skills === undefined ? [] : [skillReadTool(skills)]),
  ]
}
