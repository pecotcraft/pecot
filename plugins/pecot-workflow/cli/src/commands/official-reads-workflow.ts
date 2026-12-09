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
