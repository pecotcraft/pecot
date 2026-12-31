// GitHub の失敗した応答の本文から、理由の文を読む。状態コードだけでは区別できない失敗を、本文で見分けるときに使う。
import { isJsonObject, tryParseJsonText } from '../../domain/json.js'
import type { GitHubAPIError } from './errors.js'

/**
応答の本文の message を小文字にした文。JSON のオブジェクトでないか、message が無ければ空
*/
export function responseMessage(error: Readonly<Pick<GitHubAPIError, 'responseBody'>>): string {
  const body = tryParseJsonText(error.responseBody ?? '')
  const message = isJsonObject(body) ? body['message'] : undefined
  return typeof message === 'string' ? message.toLowerCase() : ''
}
