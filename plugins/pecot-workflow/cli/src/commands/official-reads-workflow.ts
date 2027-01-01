// workflow_install・workflow_doctor が受ける読み取りの形。commit・ラベル・workflow の一覧・github-ops の workflow-doctor。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- zod が推論する結果の型は readonly にできない */
import { z } from 'zod'

import type { SettingList, SettingNames, TemplateVersion } from '@pecot/workflow-core/domain/workflow-template.js'

/**
get_commit の結果。sha は、渡した ref が指す commit
*/
export const COMMIT = z.looseObject({ sha: z.string().regex(/^[\da-f]{40}$/u) })

const SETTING_LIST = z.looseObject({ names: z.array(z.string()), complete: z.boolean() })

// ワークフローが式で書いた登録の有無。一覧が読めないリポでも、名前ごとに登録の有無が決まる
const REGISTERED_NAMES = z.record(z.string(), z.boolean())
const REGISTERED = z.looseObject({ secrets: REGISTERED_NAMES, variables: REGISTERED_NAMES })

const INSTALLATION = z.looseObject({ permissions: z.record(z.string(), z.string()) })

// github-ops を起動したブランチの、ワークフローのファイルの有無と、1 行目の版
const RELEASED_FILE = z.looseObject({ path: z.string(), present: z.boolean(), template: z.string().optional(), version: z.number().optional() })

const DOCTOR_RESULT = z.looseObject({
  secrets: SETTING_LIST,
  variables: SETTING_LIST,
  workflows: z.array(RELEASED_FILE).optional(),
  registered: REGISTERED.optional(),
  installation: INSTALLATION.optional(),
  installation_error: z.string().optional(),
})

// github-ops の workflow-doctor の結果。PECOT_RESULT の行の JSON か、その result
const OK_READ = z.looseObject({ ok: z.literal(true), result: DOCTOR_RESULT })

const FAILED_READ = z.looseObject({ ok: z.literal(false), error: z.looseObject({ message: z.string() }).optional() })

const UNREAD: SettingList = { names: new Set(), complete: false }

function settingListOf(list: z.infer<typeof SETTING_LIST>, registered: Readonly<Record<string, boolean>> = {}): SettingList {
  const entries = Object.entries(registered)
  const names = new Set([...list.names, ...entries.filter(([, isSet]) => isSet).map(([name]) => name)])
  return { names, complete: list.complete, absent: new Set(entries.filter(([name, isSet]) => !isSet && !names.has(name)).map(([name]) => name)) }
}

/**
既定のブランチのワークフローのファイル。version は、1 行目に版が無ければ undefined
*/
export type ReleasedFile = { readonly present: false } | { readonly present: true, readonly version: TemplateVersion | undefined }

export interface DoctorSettings {
  /**
  github-ops の workflow-doctor の結果を受けたか。無いか失敗の結果なら false
  */
  readonly isRead: boolean
  /**
  失敗した workflow-doctor が返した理由
  */
  readonly readError: string | undefined
  /**
  置き先ごとのファイル。結果に項目が無いファイルは含めない
  */
  readonly files: ReadonlyMap<string, ReleasedFile>
  readonly names: SettingNames
  /**
  App のインストールの permissions。結果に無ければ undefined
  */
  readonly permissions: Readonly<Record<string, string>> | undefined
  /**
  インストールを読めなかった理由。読めたか、読んでいなければ undefined
  */
  readonly permissionsError: string | undefined
}

function releasedFileOf(file: z.infer<typeof RELEASED_FILE>): ReleasedFile {
  if (!file.present) return { present: false }
  const { template, version } = file
  return { present: true, version: template === undefined || version === undefined ? undefined : { name: template, version } }
}

function unreadSettings(readError: string | undefined): DoctorSettings {
  return { isRead: false, readError, files: new Map(), names: { secrets: UNREAD, variables: UNREAD }, permissions: undefined, permissionsError: undefined }
}

/**
既定のブランチのファイル、secret と variable の名前、App のインストールの権限。無いか失敗なら、すべて未読。workflow-doctor の結果の形でなければ undefined
*/
export function doctorSettingsOf(read: unknown): DoctorSettings | undefined {
  if (read === undefined) return unreadSettings(undefined)
  const failed = FAILED_READ.safeParse(read)
  if (failed.success) return unreadSettings(failed.data.error?.message)
  const ok = OK_READ.safeParse(read)
  const result = DOCTOR_RESULT.safeParse(ok.success ? ok.data.result : read)
  if (!result.success) return undefined
  const { secrets, variables, workflows = [], registered, installation } = result.data
  return {
    isRead: true,
    readError: undefined,
    files: new Map(workflows.map(file => [file.path, releasedFileOf(file)])),
    names: { secrets: settingListOf(secrets, registered?.secrets), variables: settingListOf(variables, registered?.variables) },
    permissions: installation?.permissions,
    permissionsError: installation === undefined ? result.data.installation_error : undefined,
  }
}
