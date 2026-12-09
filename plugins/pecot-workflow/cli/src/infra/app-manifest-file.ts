// app_create が作成画面へ送る GitHub App の manifest の雛形（cli/templates/app/manifest.json）を読む。
import path from 'node:path'

import { z } from 'zod'

import type { AppManifest } from '@pecot/workflow-core/domain/app-manifest.js'
import { parseJsonText } from '@pecot/workflow-core/domain/json.js'
import { readTextFile } from '@pecot/workflow-core/infra/text-file.js'
import { templatesDirectory } from './template-store.js'

// 雛形に足した項目（webhook の設定など）も作成画面へ送るよう、知らない項目を残す
const AppManifestSchema = z.looseObject({
  name: z.string(),
  url: z.string(),
  redirect_url: z.string(),
  public: z.boolean(),
  default_permissions: z.record(z.string(), z.enum(['read', 'write', 'admin'])),
})

/**
同梱の manifest の雛形。名前とリダイレクト先は buildAppManifest で置き換える
*/
export function readAppManifestTemplate(): AppManifest {
  const text = readTextFile(path.join(templatesDirectory('app'), 'manifest.json'))
  return AppManifestSchema.parse(parseJsonText(text))
}
