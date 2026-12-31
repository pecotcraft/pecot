// GitHub の App の manifest の一時コードを、作成した App の情報と秘密鍵に交換する。
// 秘密鍵は戻り値のメモリの値だけで扱い、例外の文と応答の本文の写しに入れない
import { jsonField, tryParseJsonText } from '@pecot/workflow-core/domain/json.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { GitHubAPIError } from '@pecot/workflow-core/infra/github/errors.js'
import { asObject, requireString } from '@pecot/workflow-core/infra/github/payload.js'
import { encodePathSegment } from '@pecot/workflow-core/infra/github/rest-path.js'

/**
交換で作成が確定した App。pem は秘密鍵で、結果・ログに出さない
*/
export interface ConvertedApp {
  readonly slug: string
  readonly htmlUrl: string
  readonly clientId: string
  /**
  App の owner のアカウントの名前
  */
  readonly owner: string
  readonly pem: string
}

/**
`POST /app-manifests/{code}/conversions` で一時コードを交換する。
失敗の応答は handleHttpError の例外、項目の欠けた応答は GitHubAPIError。client_secret と webhook_secret は読まない
*/
export async function convertManifestCode(client: Readonly<GitHubClient>, code: string): Promise<ConvertedApp> {
  const response = await client.restRequest('POST', `/app-manifests/${encodePathSegment(code)}/conversions`)
  if (!response.isSuccess) client.handleHttpError(response)
  // parseJsonText の例外の文は本文の一部を含むので、秘密鍵の入った本文には使わない
  const parsed = tryParseJsonText(response.text)
  if (parsed === undefined) throw new GitHubAPIError('malformed GitHub response: the manifest conversion is not JSON')
  const body = asObject(parsed)
  return {
    slug: requireString(body['slug'], 'slug'),
    htmlUrl: requireString(body['html_url'], 'html_url'),
    clientId: requireString(body['client_id'], 'client_id'),
    owner: requireString(jsonField(body['owner'], 'login'), 'owner.login'),
    pem: requireString(body['pem'], 'pem'),
  }
}
