// workflow_install・workflow_doctor が受ける読み取りの形。commit・ラベル・workflow の一覧・github-ops の workflow-doctor。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- zod が推論する結果の型は readonly にできない */
import { z } from 'zod'

import type { SettingList, SettingNames } from '@pecot/workflow-core/domain/workflow-template.js'

/**
get_commit の結果。sha は、渡した ref が指す commit
*/
export const COMMIT = z.looseObject({ sha: z.string().regex(/^[\da-f]{40}$/u) })

const SETTING_LIST = z.looseObject({ names: z.array(z.string()), complete: z.boolean() })

const DOCTOR_RESULT = z.looseObject({ secrets: SETTING_LIST, variables: SETTING_LIST })

// github-ops の workflow-doctor の結果。PECOT_RESULT の行の JSON か、その result
const OK_READ = z.looseObject({ ok: z.literal(true), result: DOCTOR_RESULT })

const FAILED_READ = z.looseObject({ ok: z.literal(false) })

const REJECTED_READ = z.looseObject({ ok: z.literal(false), error: z.looseObject({ kind: z.literal('invalid-input') }) })

const UNREAD: SettingList = { names: new Set(), complete: false }

function settingListOf(list: z.infer<typeof SETTING_LIST>): SettingList {
  return { names: new Set(list.names), complete: list.complete }
}

/**
読んだ secret と variable の名前。無いか失敗なら、どちらも未読（complete: false）。workflow-doctor の結果の形でなければ undefined
*/
export function settingNamesOf(read: unknown): SettingNames | undefined {
  if (read === undefined || FAILED_READ.safeParse(read).success) return { secrets: UNREAD, variables: UNREAD }
  const ok = OK_READ.safeParse(read)
  const result = DOCTOR_RESULT.safeParse(ok.success ? ok.data.result : read)
  return result.success ? { secrets: settingListOf(result.data.secrets), variables: settingListOf(result.data.variables) } : undefined
}

const PROJECT_WORKFLOW = z.looseObject({ name: z.string(), enabled: z.boolean() })

const PROJECT_WORKFLOWS = z.looseObject({
  project: z.number().int(),
  workflows: z.array(PROJECT_WORKFLOW),
})

export interface ProjectWorkflowsRead {
  readonly project: number
  readonly workflows: readonly Readonly<{ name: string, enabled: boolean }>[]
}

const INSTALLED_WORKFLOW = z.looseObject({ path: z.string(), template: z.string().optional(), version: z.number().optional() })

const AUTO_SETUP = z.looseObject({
  workflows: z.array(INSTALLED_WORKFLOW).optional(),
  trigger_label: z.string().optional(),
  auto_project: z.string().optional(),
  project_workflows: PROJECT_WORKFLOWS.optional(),
  project_workflows_error: z.string().optional(),
})

/**
github-ops の workflow-doctor が返す、自動処理の設定。版 5 より前の github-ops の結果には無い欄を、無いまま返す
*/
export interface AutoSetupRead {
  /**
  github-ops の結果を受けたか。false なら、ほかの欄はどれも無い
  */
  readonly read: boolean
  /**
  github-ops が invalid-input で入力を拒んだか。版 5 より前の github-ops は、params の project を拒む
  */
  readonly rejected?: boolean
  readonly triggerLabel?: string
  readonly autoProject?: string
  readonly projectWorkflows?: ProjectWorkflowsRead
  readonly projectWorkflowsError?: string
  /**
  checkout したリポに置いた github-ops の雛形の版。無いか目印が無ければ undefined
  */
  readonly githubOpsVersion?: number
}

/**
reads.settings から、自動処理の設定を読む。無い・失敗・形の違いのときは read: false
*/
export function autoSetupOf(read: unknown, githubOpsDestination: string): AutoSetupRead {
  if (read === undefined) return { read: false }
  if (FAILED_READ.safeParse(read).success) return { read: false, ...REJECTED_READ.safeParse(read).success && { rejected: true } }
  const ok = OK_READ.safeParse(read)
  const parsed = AUTO_SETUP.safeParse(ok.success ? ok.data.result : read)
  if (!parsed.success) return { read: false }
  const { data } = parsed
  const installed = data.workflows?.find(workflow => workflow.path === githubOpsDestination)
  return {
    read: true,
    ...data.trigger_label !== undefined && data.trigger_label !== '' && { triggerLabel: data.trigger_label },
    ...data.auto_project !== undefined && data.auto_project !== '' && { autoProject: data.auto_project },
    ...data.project_workflows !== undefined && { projectWorkflows: { project: data.project_workflows.project, workflows: data.project_workflows.workflows.map(workflow => ({ name: workflow.name, enabled: workflow.enabled })) } },
    ...data.project_workflows_error !== undefined && { projectWorkflowsError: data.project_workflows_error },
    ...installed?.template === 'github-ops' && installed.version !== undefined && { githubOpsVersion: installed.version },
  }
}

/**
get_label の結果。読めたら result、誤りなら error（`label '<名前>' not found in <owner/repo>` は無い）
*/
export const LABEL_READ = z.strictObject({
  result: z.unknown().optional().describe('Result of get_label for the trigger label'),
  error: z.string().optional().describe('The error text get_label returned (label \'<name>\' not found in <owner/repo> when there is no such label)'),
})

export const LABEL = z.looseObject({ name: z.string() })

/**
actions_list（method: list_workflows）の結果。state は active・disabled_manually など
*/
const LISTED_WORKFLOW = z.looseObject({ name: z.string(), state: z.string().optional() })

export const WORKFLOW_LIST = z.looseObject({
  total_count: z.number().int().optional(),
  workflows: z.array(LISTED_WORKFLOW),
})
