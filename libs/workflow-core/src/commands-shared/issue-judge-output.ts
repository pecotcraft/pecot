// issue_judge の出力の形。GitHub を読まない値だけを置き、cli の issue_judge から辿れるようにする。
import { z } from 'zod'

import { READINESS_JSON } from './readiness-json.js'

// extend は同じ名前のキーを元の位置のまま置き換えるので、キーの並びは readinessJson と同じに保たれる
const BOARD_READINESS_JSON = READINESS_JSON.extend({
  kind: z.enum(['startable', 'stackable', 'blocked', 'unknown']).describe('Readiness judgment (unknown when a read needed for it is missing)'),
  text: z.string().describe('Readiness in one line: the prerequisites and the reason for blocked, the reads to add for unknown'),
})

const JUDGED_ISSUE_JSON = z.strictObject({
  number: z.int().describe('Issue number'),
  repository: z.string().describe('Repository (owner/repo)'),
  title: z.string().describe('Title of the Issue'),
  url: z.string().describe('URL of the Issue'),
  readiness: BOARD_READINESS_JSON.describe('Whether work can start on the Issue'),
})

/**
issue_judge の MCP の data
*/
export const ISSUE_JUDGE_OUTPUT = z.strictObject({
  issues: z.array(JUDGED_ISSUE_JSON).describe('Open Issues in the Ready and Blocked columns, except Epics and Trackers'),
})
