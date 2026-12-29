// 公開するツールの項目の一覧。tools/list と同じ順に並べる。

import { drawioCreateCase } from './drawio-create.js'
import { drawioExportCase } from './drawio-export.js'
import { drawioSearchCase } from './drawio-search.js'
import { evidenceCreateCase } from './evidence-create.js'
import { fileBriefCase } from './file-brief.js'
import { fileLintCase } from './file-lint.js'
import { fileValidateCase } from './file-validate.js'
import { skillReadCase } from './skill-read.js'
import { slideConvertCase } from './slide-convert.js'
import { slideCreateCase } from './slide-create.js'
import { slideDevCase } from './slide-dev.js'
import { slideLintCase } from './slide-lint.js'
import { slidePageCase } from './slide-page.js'
import { slideSyncCase } from './slide-sync.js'
import { slideThemeCase } from './slide-theme.js'
import type { PublishedToolCase, ToolCase } from './tool-case.js'

export const TOOL_CASES: readonly ToolCase[] = [
  slideCreateCase,
  slideConvertCase,
  slideSyncCase,
  slideLintCase,
  slideDevCase,
  slidePageCase,
  slideThemeCase,
  drawioCreateCase,
  drawioExportCase,
  drawioSearchCase,
  evidenceCreateCase,
  fileLintCase,
  fileValidateCase,
  fileBriefCase,
  skillReadCase,
]

export const PUBLISHED_TOOL_CASES: readonly PublishedToolCase[] = TOOL_CASES.filter(item => item.isForHook !== true)
