// GET /rate_limit の応答から、レート制限が解除される時刻を読む。クライアントと、gh api の出力を読む処理が共有する。
import { jsonField } from '../../domain/json.js'
import type { JsonValue } from '../../domain/python-format.js'

const RESOURCES = ['core', 'graphql']

/**
REST API（core）か GraphQL API の残りが 0 なら、レート制限が解除される時刻（UNIX ミリ秒）を返す。両方が 0 なら、遅いほうの時刻を返す。
残りがあるか、応答の形が違うときは undefined
*/
export function rateLimitResetOf(body: Readonly<JsonValue>): number | undefined {
  const resources = jsonField(body, 'resources')
  const resets = RESOURCES.map(name => jsonField(resources, name))
    .filter(resource => jsonField(resource, 'remaining') === 0)
    .map(resource => jsonField(resource, 'reset'))
    .filter(reset => typeof reset === 'number')
  return resets.length === 0 ? undefined : Math.max(...resets) * 1000
}
