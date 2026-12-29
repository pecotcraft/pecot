// 公開するツールの集約。serve.ts が createMcpServer() へ渡す。
// 呼び出しごとに配列を組み直すのは、slide 系がツール定義をファクトリ関数で公開しているため。

import type { BundledSkill } from '../../infra/skills/catalog.js'
import type { ToolDefinition } from '../server.js'
import { drawioCreateTool } from './drawio-create.js'
import { drawioExportTool } from './drawio-export.js'
import { drawioSearchTool } from './drawio-search.js'
import { evidenceCreateTool } from './evidence-create.js'
import { fileBriefTool } from './file-brief.js'
import { fileLintTool } from './file-lint.js'
import { fileValidateTool } from './file-validate.js'
import { skillReadTool } from './skill-read.js'
import { slideConvertTool } from './slide-convert.js'
import { slideCreateTool } from './slide-create.js'
import { slideDevTool } from './slide-dev.js'
import { slideLintTool } from './slide-lint.js'
import { slidePageTool } from './slide-page.js'
import { slideSyncTool } from './slide-sync.js'
import { slideThemeTool } from './slide-theme.js'

/**
slide_create・slide_convert・slide_sync・slide_lint を、既定 deps ファクトリで組み立てる。
*/
export function slideTools(): readonly ToolDefinition[] {
  return [slideCreateTool(), slideConvertTool(), slideSyncTool(), slideLintTool()]
}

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
