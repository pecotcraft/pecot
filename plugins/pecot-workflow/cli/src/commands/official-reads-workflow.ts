// workflow_install・workflow_doctor が受ける読み取りの形。commit・ラベル・workflow の一覧・github-ops の workflow-doctor。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- zod が推論する結果の型は readonly にできない */
import { z } from 'zod'

import type { SettingList, SettingNames } from '@pecot/workflow-core/domain/workflow-template.js'

/**
get_commit の結果。sha は、渡した ref が指す commit
*/
export const COMMIT = z.looseObject({ sha: z.string().regex(/^[\da-f]{40}$/u) })

const SETTING_LIST = z.looseObject({ names: z.array(z.string()), complete: z.boolean() })

// ワークフローが式で書いた登録の有無。一覧が読めないリポでも、名前ごとに登録の有無が決まる
const REGISTERED_NAMES = z.record(z.string(), z.boolean())
const REGISTERED = z.looseObject({ secrets: REGISTERED_NAMES, variables: REGISTERED_NAMES })

const INSTALLATION = z.looseObject({ permissions: z.record(z.string(), z.string()) })

const DOCTOR_RESULT = z.looseObject({ secrets: SETTING_LIST, variables: SETTING_LIST, registered: REGISTERED.optional(), installation: INSTALLATION.optional(), installation_error: z.string().optional() })

// github-ops の workflow-doctor の結果。PECOT_RESULT の行の JSON か、その result
const OK_READ = z.looseObject({ ok: z.literal(true), result: DOCTOR_RESULT })

const FAILED_READ = z.looseObject({ ok: z.literal(false) })

const UNREAD: SettingList = { names: new Set(), complete: false }

function settingListOf(list: z.infer<typeof SETTING_LIST>, registered: Readonly<Record<string, boolean>> = {}): SettingList {
  const entries = Object.entries(registered)
  const names = new Set([...list.names, ...entries.filter(([, isSet]) => isSet).map(([name]) => name)])
  return { names, complete: list.complete, absent: new Set(entries.filter(([name, isSet]) => !isSet && !names.has(name)).map(([name]) => name)) }
}

export interface DoctorSettings {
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

/**
読んだ secret と variable の名前と、App のインストールの権限。無いか失敗なら、名前はどちらも未読（complete: false）。workflow-doctor の結果の形でなければ undefined
*/
export function doctorSettingsOf(read: unknown): DoctorSettings | undefined {
  if (read === undefined || FAILED_READ.safeParse(read).success) return { names: { secrets: UNREAD, variables: UNREAD }, permissions: undefined, permissionsError: undefined }
  const ok = OK_READ.safeParse(read)
  const result = DOCTOR_RESULT.safeParse(ok.success ? ok.data.result : read)
  if (!result.success) return undefined
  const { secrets, variables, registered, installation } = result.data
  return {
    names: { secrets: settingListOf(secrets, registered?.secrets), variables: settingListOf(variables, registered?.variables) },
    permissions: installation?.permissions,
    permissionsError: installation === undefined ? result.data.installation_error : undefined,
  }
}
