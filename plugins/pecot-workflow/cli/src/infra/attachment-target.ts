// pr_attachment_create が、画像を送る前と失敗の後に GitHub を読む。PR の本文・一時ブランチ・既定のブランチの pecot-github-ops.yml
import { parse } from 'yaml'

import { JSON_NULL } from '@pecot/workflow-core/domain/json-null.js'
import { jsonField } from '@pecot/workflow-core/domain/json.js'
import { GitHubNotFoundError } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { requireString } from '@pecot/workflow-core/infra/github/payload.js'
import { repositoryPath } from '@pecot/workflow-core/infra/github/rest-path.js'
import { z } from 'zod'

import { WORKFLOW_FILE } from './github-ops-run.js'
import type { OpsOperation, OpsRepository } from './github-ops-run.js'

type Client = Readonly<GitHubClient>

/**
PR の本文。空なら空の文字列、PR が無ければ GitHubNotFoundError
*/
export async function readPullBody(client: Client, repository: Readonly<OpsRepository>, number: number): Promise<string> {
  const pull = await client.restObject('GET', `${repositoryPath(repository.owner, repository.repository)}/pulls/${String(number)}`)
  const body = pull['body']
  return body === undefined || body === JSON_NULL ? '' : requireString(body, 'body')
}

/**
operation の一時ブランチがリモートに残っているか
*/
export async function hasOpsBranch(client: Client, repository: Readonly<OpsRepository>, branch: string): Promise<boolean> {
  const heads = await client.listBranchesWithPrefix(repository.owner, repository.repository, branch.slice(0, branch.lastIndexOf('/') + 1))
  return heads.some(head => head.name === branch)
}

const OPERATION_INPUT = z.object({ options: z.array(z.string()) })
const DISPATCH = z.object({ inputs: z.object({ operation: OPERATION_INPUT }) })
const WORKFLOW_SCHEMA = z.object({ on: z.object({ workflow_dispatch: DISPATCH }) })

function operationsOf(source: string): readonly string[] {
  try {
    return WORKFLOW_SCHEMA.parse(parse(source)).on.workflow_dispatch.inputs.operation.options
  }
  catch {
    return []
  }
}

/**
既定のブランチの pecot-github-ops.yml が operation を受けるか。missing はファイルが無い、unsupported は選択肢に operation が無い
*/
export async function readOpsSupport(client: Client, repository: Readonly<OpsRepository>, operation: OpsOperation): Promise<'supported' | 'missing' | 'unsupported'> {
  let content: string
  try {
    const file = await client.restJson('GET', `${repositoryPath(repository.owner, repository.repository)}/contents/.github/workflows/${WORKFLOW_FILE}`)
    content = Buffer.from(requireString(jsonField(file, 'content'), 'content'), 'base64').toString('utf8')
  }
  catch (error: unknown) {
    if (error instanceof GitHubNotFoundError) return 'missing'
    throw error
  }
  return operationsOf(content).includes(operation) ? 'supported' : 'unsupported'
}
