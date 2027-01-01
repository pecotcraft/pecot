import process from 'node:process'

import { sandboxRepositoryName } from '../../infra/sandbox-target.js'
import { sandboxTokenSource } from '../../infra/sandbox-token.js'

// トークンは 1 つのリポだけに書けるので、書き先のリポごとに作る
const sandboxTokens = new Map<string, () => string | undefined>()

/**
App の鍵があれば、検証用のリポのトークンを返す。残りが短いトークンは作り直す
*/
export function sandboxToken(): string | undefined {
  const repositoryName = sandboxRepositoryName()
  const source = sandboxTokens.get(repositoryName)
    ?? sandboxTokenSource({ clientId: process.env['PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID'], privateKey: process.env['PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY'] }, { repositoryName })
  sandboxTokens.set(repositoryName, source)
  return source()
}
