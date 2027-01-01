// リポジトリ・ブランチ・リリース操作の API。cli/core/github/repos.py の移植。

import { isJsonObject, jsonField } from '../../domain/json.js'
import type { JsonValue } from '../../domain/python-format.js'
import { GitHubClientBase } from './client.js'
import type { FindCompleted } from './client.js'
import { GitHubAPIError, GitHubNotFoundError } from './errors.js'
import { asArray, isTruthy, requireNumber, requireString } from './payload.js'
import { MUTATION_CREATE_LINKED_BRANCH, QUERY_GET_BRANCH_REF_BY_NODE, QUERY_GET_REPOSITORY_ID } from './queries.js'
import { rateLimitResetOf } from './rate-limit.js'
import { encodePath, encodePathSegment, repositoryPath } from './rest-path.js'

export interface WorkflowRunConclusion {
  readonly id: number
  readonly conclusion: string
}

export interface GraphqlRateLimit {
  readonly limit: number
  readonly used: number
  readonly remaining: number
  /**
  窓が切り替わる時刻（UNIX 秒）
  */
  readonly reset: number
}

/**
Actions の secret と変数を読む単位。organization は、organization の値のうち、そのリポに渡るもの
*/
export type ActionsScope = 'repository' | 'organization'

/**
リポジトリの設定のうち、action が読むもの
*/
/**
リポの GitHub App のインストール
*/
export interface RepositoryInstallation {
  readonly id: number
  readonly permissions: Readonly<Record<string, string>>
}

export interface RepositorySettings {
  /**
  マージしたブランチを自動で消すか。merge の設定は contents:write の無い token では応答に載らず、その場合は undefined
  */
  readonly deleteBranchOnMerge: boolean | undefined
  readonly defaultBranch: string
  /**
  持ち主の種類（`User`・`Organization`）。読めない形なら undefined
  */
  readonly ownerType: string | undefined
}

/**
git の tree の直下の項目
*/
export interface TreeEntry {
  readonly path: string
  /**
  `blob`・`tree`・`commit`（submodule）
  */
  readonly type: string
  /**
  `100644`・`100755`・`120000`（symlink）など
  */
  readonly mode: string
  readonly sha: string
}

/**
ブランチの名前と、その先頭の commit の SHA
*/
export interface BranchHead {
  readonly name: string
  readonly sha: string
}

/**
commit に足すファイル。content は UTF-8 の文字列
*/
export interface CommitFile {
  readonly path: string
  readonly content: string
}

const HEADS_PREFIX = 'refs/heads/'
const ALERTS_PER_PAGE = 100
// 一覧の per_page の上限。secret は 100、変数は 30（REST の文書）
const SECRETS_PER_PAGE = 100
const VARIABLES_PER_PAGE = 30
const NO_CONTENT = 204
const UNAUTHORIZED = 401
const FORBIDDEN = 403
const NOT_FOUND = 404

export class ReposApi extends GitHubClientBase {
  // 名前だけを返し、変数の値は外へ渡さない。読めない（403・404）ときは undefined
  private async listNamesOrUndefined(path: string, perPage: number, itemsKey: string): Promise<readonly string[] | undefined> {
    let items: readonly JsonValue[]
    try {
      items = await this.listAll(path, { per_page: perPage }, itemsKey)
    }
    catch (error: unknown) {
      if (error instanceof GitHubAPIError && (error.statusCode === FORBIDDEN || error.statusCode === NOT_FOUND)) return undefined
      throw error
    }
    return items.map(item => jsonField(item, 'name')).filter(name => typeof name === 'string')
  }

  // レート制限が無効の GHES は 404 を返すので、エラーは undefined にする
  private async readRateLimit(): Promise<JsonValue | undefined> {
    try {
      return await this.restJson('GET', '/rate_limit')
    }
    catch (error: unknown) {
      if (error instanceof GitHubAPIError) return undefined
      throw error
    }
  }

  private async hasBranch(owner: string, repository: string, branch: string): Promise<boolean> {
    try {
      await this.getBranchSha(owner, repository, branch)
      return true
    }
    catch (error: unknown) {
      if (error instanceof GitHubNotFoundError) return false
      throw error
    }
  }

  // GitHub は同じ名前のブランチがあっても errors を返さず linkedBranch を null にするので、作り先のリポを読んで理由を書く
  private async linkedBranchFailure(id: string, name: string): Promise<string> {
    let repository: string | undefined
    let hasBranch = false
    try {
      const node = jsonField(await this.executeGraphql(QUERY_GET_BRANCH_REF_BY_NODE, { id, qualifiedName: `refs/heads/${name}` }), 'node')
      const target = jsonField(node, 'repository') ?? node
      const fullName = jsonField(target, 'nameWithOwner')
      repository = typeof fullName === 'string' ? fullName : undefined
      hasBranch = repository !== undefined && isTruthy(jsonField(target, 'ref'))
    }
    catch (error: unknown) {
      if (!(error instanceof GitHubAPIError)) throw error
    }
    return hasBranch
      ? `GitHub did not create the linked branch: a branch named ${name} already exists in ${repository ?? ''}. Use another branch name, or delete that branch if nothing uses it`
      : `GitHub did not create the linked branch ${name} and gave no reason: check the branches of ${repository ?? 'the repository'} for the same name, and that the token can write its contents`
  }

  /**
  Link ヘッダの next を最後まで辿る。2 ページ目以降は next の絶対 URL を使い、params を再送すると cursor と二重になる
  */
  protected async listAll(path: string, firstParameters: Readonly<Record<string, number | string>>, itemsKey?: string): Promise<readonly JsonValue[]> {
    const items: JsonValue[] = []
    let target = path
    let parameters: Readonly<Record<string, number | string>> | undefined = firstParameters
    for (;;) {
      const response = await this.restRequest('GET', target, { params: parameters })
      if (!response.isSuccess) this.handleHttpError(response)
      // 応答が `{ total_count, <itemsKey>: [...] }` の形の一覧は、キーで配列を取り出す
      const body = response.json()
      items.push(...asArray(itemsKey === undefined ? body : jsonField(body, itemsKey)))
      const next = response.links.get('next')
      if (next === undefined) return items
      target = next.url
      parameters = undefined
    }
  }

  /**
  GraphQL の点数の上限・使用量・残り・窓の切り替わり（REST の /rate_limit。点数を使わない）。読めない・形が違うときは undefined
  */
  async getGraphqlRateLimit(): Promise<GraphqlRateLimit | undefined> {
    const graphql = jsonField(jsonField(await this.readRateLimit(), 'resources'), 'graphql')
    const limit = jsonField(graphql, 'limit')
    const used = jsonField(graphql, 'used')
    const remaining = jsonField(graphql, 'remaining')
    const reset = jsonField(graphql, 'reset')
    return typeof limit === 'number' && typeof used === 'number' && typeof remaining === 'number' && typeof reset === 'number' ? { limit, used, remaining, reset } : undefined
  }

  /**
  REST API か GraphQL API の残りが 0 なら、レート制限が解除される時刻（UNIX ミリ秒）。残りがあるか、読めなければ undefined
  */
  async getRateLimitReset(): Promise<number | undefined> {
    const body = await this.readRateLimit()
    return body === undefined ? undefined : rateLimitResetOf(body)
  }

  /**
  リポジトリの GraphQL Node ID。見つからなければ GitHubNotFoundError
  */
  async getRepositoryId(owner: string, name: string): Promise<string> {
    const result = await this.executeGraphql(QUERY_GET_REPOSITORY_ID, { owner, name })
    const repository = jsonField(result, 'repository')
    if (!isTruthy(repository)) throw new GitHubNotFoundError(`repository not found: ${owner}/${name}`)
    return requireString(jsonField(repository, 'id'), 'repository.id')
  }

  /**
  利用者のリポへの権限（REST の collaborators の permission）。maintain は write、triage は read で返る
  */
  async getCollaboratorPermission(owner: string, repository: string, user: string): Promise<string> {
    const result = await this.restObject('GET', `${repositoryPath(owner, repository)}/collaborators/${encodePathSegment(user)}/permission`)
    return requireString(jsonField(result, 'permission'), 'permission')
  }

  /**
  ブランチの最新 commit の SHA（REST）。見つからなければ GitHubNotFoundError
  */
  async getBranchSha(owner: string, repository: string, branch: string): Promise<string> {
    const reference = jsonField(await this.restJson('GET', `${repositoryPath(owner, repository)}/git/ref/heads/${encodePath(branch)}`), 'object')
    return requireString(jsonField(reference, 'sha'), 'object.sha')
  }

  /**
  head_sha の workflow の run の id と conclusion。終わっていない run の conclusion は空。先頭の 100 件だけ読む
  */
  async listWorkflowRunConclusions(owner: string, repository: string, headSha: string): Promise<readonly WorkflowRunConclusion[]> {
    const runs = jsonField(await this.restJson('GET', `${repositoryPath(owner, repository)}/actions/runs`, { params: { head_sha: headSha, per_page: 100 } }), 'workflow_runs')
    return asArray(runs).map((run, index) => {
      const conclusion = jsonField(run, 'conclusion')
      return { id: requireNumber(jsonField(run, 'id'), `workflow_runs[${String(index)}].id`), conclusion: typeof conclusion === 'string' ? conclusion : '' }
    })
  }

  /**
  Issue に紐づいたブランチを作り、その名前を返す（gh issue develop と同等）。
  repositoryId を省くと、Issue と同じリポジトリになる。findCompleted は、Issue につながった同じ名前のブランチを返す
  */
  async createLinkedBranch(issueId: string, oid: string, name: string, findCompleted: FindCompleted<string>, repositoryId?: string): Promise<string> {
    const input = {
      issueId,
      oid,
      name,
      ...(repositoryId !== undefined && repositoryId !== '' && { repositoryId }),
    }
    return await this.mutateOnce(async (beforeRetry) => {
      const result = await this.executeGraphql(MUTATION_CREATE_LINKED_BRANCH, { input }, beforeRetry)
      const linkedBranch = jsonField(jsonField(result, 'createLinkedBranch'), 'linkedBranch')
      if (!isTruthy(linkedBranch)) throw new GitHubAPIError(await this.linkedBranchFailure(repositoryId === undefined || repositoryId === '' ? issueId : repositoryId, name))
      return requireString(jsonField(jsonField(linkedBranch, 'ref'), 'name'), 'linkedBranch.ref.name')
    }, findCompleted)
  }

  /**
  名前が prefix で始まるブランチと先頭の SHA（REST の git/matching-refs）。prefix は `pecot-attach/` のように `/` で終える
  */
  async listBranchesWithPrefix(owner: string, repository: string, prefix: string): Promise<readonly BranchHead[]> {
    const references = await this.listAll(`${repositoryPath(owner, repository)}/git/matching-refs/heads/${encodePath(prefix)}`, {})
    return references.map((reference, index) => {
      const name = requireString(jsonField(reference, 'ref'), `refs[${String(index)}].ref`)
      return {
        name: name.startsWith(HEADS_PREFIX) ? name.slice(HEADS_PREFIX.length) : name,
        sha: requireString(jsonField(jsonField(reference, 'object'), 'sha'), `refs[${String(index)}].object.sha`),
      }
    })
  }

  /**
  commit の committer の日時（REST の git/commits の committer.date。ISO 8601 の文字列）
  */
  async getCommitDate(owner: string, repository: string, sha: string): Promise<string> {
    const commit = await this.restJson('GET', `${repositoryPath(owner, repository)}/git/commits/${encodePathSegment(sha)}`)
    return requireString(jsonField(jsonField(commit, 'committer'), 'date'), 'committer.date')
  }

  /**
  tree の直下の項目（REST の git/trees。再帰しない）。reference は tree か commit の SHA
  */
  async getTreeEntries(owner: string, repository: string, reference: string): Promise<readonly TreeEntry[]> {
    const tree = await this.restJson('GET', `${repositoryPath(owner, repository)}/git/trees/${encodePath(reference)}`)
    return asArray(jsonField(tree, 'tree')).map((entry, index) => {
      const label = `tree[${String(index)}]`
      return {
        path: requireString(jsonField(entry, 'path'), `${label}.path`),
        type: requireString(jsonField(entry, 'type'), `${label}.type`),
        mode: requireString(jsonField(entry, 'mode'), `${label}.mode`),
        sha: requireString(jsonField(entry, 'sha'), `${label}.sha`),
      }
    })
  }

  /**
  blob の中身（REST の git/blobs の base64 を戻したもの）
  */
  async getBlobBytes(owner: string, repository: string, sha: string): Promise<Buffer> {
    const blob = await this.restJson('GET', `${repositoryPath(owner, repository)}/git/blobs/${encodePathSegment(sha)}`)
    const encoding = jsonField(blob, 'encoding')
    if (encoding !== 'base64') throw new GitHubAPIError(`blob ${sha} is not base64 (encoding: ${typeof encoding === 'string' ? encoding : 'none'})`)
    return Buffer.from(requireString(jsonField(blob, 'content'), 'blob.content'), 'base64')
  }

  /**
  Markdown を GitHub の画面と同じ gfm で描いた HTML（REST の POST /markdown）。`#123` などの参照は owner/repository で解く
  */
  async renderMarkdown(owner: string, repository: string, text: string): Promise<string> {
    const response = await this.restRequest('POST', '/markdown', { json: { text, mode: 'gfm', context: `${owner}/${repository}` } })
    if (!response.isSuccess) this.handleHttpError(response)
    return response.text
  }

  /**
  parent の tree に files を足した commit を作り、ブランチの先頭をそこへ進める（REST の git/trees・git/commits・git/refs）。
  ブランチが parent から動いていれば、force にしないので GitHub が 422 で断る。新しい commit の SHA を返す
  */
  async commitFiles(owner: string, repository: string, branch: string, parent: string, files: readonly CommitFile[], message: string): Promise<string> {
    const base = repositoryPath(owner, repository)
    const parentCommit = await this.restJson('GET', `${base}/git/commits/${encodePathSegment(parent)}`)
    const parentTree = requireString(jsonField(jsonField(parentCommit, 'tree'), 'sha'), 'tree.sha')
    const tree = await this.restJson('POST', `${base}/git/trees`, {
      json: { base_tree: parentTree, tree: files.map(file => ({ path: file.path, mode: '100644', type: 'blob', content: file.content })) },
    })
    const commit = await this.restJson('POST', `${base}/git/commits`, { json: { message, tree: requireString(jsonField(tree, 'sha'), 'tree.sha'), parents: [parent] } })
    const sha = requireString(jsonField(commit, 'sha'), 'commit.sha')
    await this.restJson('PATCH', `${base}/git/refs/heads/${encodePath(branch)}`, { json: { sha, force: false } })
    return sha
  }

  /**
  ブランチを削除する。保護されたブランチなどは GitHubAPIError
  */
  async deleteBranch(owner: string, repository: string, branch: string): Promise<void> {
    await this.mutateOnce(async (beforeRetry) => {
      const response = await this.restRequest('DELETE', `${repositoryPath(owner, repository)}/git/refs/heads/${encodePath(branch)}`, { beforeRetry })
      if (!response.isSuccess) this.handleHttpError(response)
      return true
    }, async () => await this.hasBranch(owner, repository, branch) ? undefined : true)
  }

  /**
  base と head の分かれ目の commit の SHA（REST の compare の merge_base_commit）
  */
  async getMergeBase(owner: string, repository: string, base: string, head: string): Promise<string> {
    const comparison = await this.restJson('GET', `${repositoryPath(owner, repository)}/compare/${encodePath(base)}...${encodePath(head)}`, { params: { per_page: 1 } })
    return requireString(jsonField(jsonField(comparison, 'merge_base_commit'), 'sha'), 'merge_base_commit.sha')
  }

  /**
  Actions の secret の名前の一覧。scope が organization なら、organization の secret のうち、このリポに渡るもの
  */
  async listActionsSecretNames(owner: string, repository: string, scope: ActionsScope): Promise<readonly string[] | undefined> {
    const kind = scope === 'organization' ? 'organization-secrets' : 'secrets'
    return await this.listNamesOrUndefined(`${repositoryPath(owner, repository)}/actions/${kind}`, SECRETS_PER_PAGE, 'secrets')
  }

  /**
  Actions の変数の名前の一覧。scope が organization なら、organization の変数のうち、このリポに渡るもの
  */
  async listActionsVariableNames(owner: string, repository: string, scope: ActionsScope): Promise<readonly string[] | undefined> {
    const kind = scope === 'organization' ? 'organization-variables' : 'variables'
    return await this.listNamesOrUndefined(`${repositoryPath(owner, repository)}/actions/${kind}`, VARIABLES_PER_PAGE, 'variables')
  }

  /**
  リポの GitHub App のインストールの id と permissions。App の JWT のクライアントで呼ぶ
  */
  async getRepositoryInstallation(owner: string, repository: string): Promise<RepositoryInstallation> {
    const installation = await this.restJson('GET', `${repositoryPath(owner, repository)}/installation`)
    const permissions = jsonField(installation, 'permissions')
    const entries = isJsonObject(permissions) ? Object.entries(permissions) : []
    return {
      id: requireNumber(jsonField(installation, 'id'), 'id'),
      permissions: Object.fromEntries(entries.flatMap(([name, level]) => typeof level === 'string' ? [[name, level]] : [])),
    }
  }

  /**
  インストールのトークンを発行する。App の JWT のクライアントで呼ぶ。届くリポと権限は、渡したものだけにする
  */
  async createInstallationToken(installationId: number, repositories: readonly string[], permissions: Readonly<Record<string, string>>): Promise<string> {
    const issued = await this.restJson('POST', `/app/installations/${String(installationId)}/access_tokens`, { json: { repositories: [...repositories], permissions: { ...permissions } } })
    return requireString(jsonField(issued, 'token'), 'token')
  }

  /**
  このクライアントのインストールのトークンを失効させる
  */
  async revokeInstallationToken(): Promise<void> {
    let retryCount = 0
    const response = await this.restRequest('DELETE', '/installation/token', {
      // gh のトークンは job のトークンのことがあるので、切り替えて失効させない
      usesFallbackToken: false,
      beforeRetry: async () => {
        await Promise.resolve()
        retryCount += 1
      },
    })
    if (retryCount > 0 && response.statusCode === UNAUTHORIZED) return
    if (!response.isSuccess) this.handleHttpError(response)
  }

  /**
  リポジトリの設定（`GET /repos/{owner}/{repo}` を 1 回読む）
  */
  async getRepositorySettings(owner: string, repository: string): Promise<RepositorySettings> {
    const repositoryInfo = await this.restJson('GET', repositoryPath(owner, repository))
    const autoDelete = jsonField(repositoryInfo, 'delete_branch_on_merge')
    const ownerType = jsonField(jsonField(repositoryInfo, 'owner'), 'type')
    return {
      deleteBranchOnMerge: typeof autoDelete === 'boolean' ? autoDelete : undefined,
      defaultBranch: requireString(jsonField(repositoryInfo, 'default_branch'), 'default_branch'),
      ownerType: typeof ownerType === 'string' ? ownerType : undefined,
    }
  }

  /**
  リポジトリの持ち主の種類（`User`・`Organization`）。読めない形なら undefined
  */
  async getRepositoryOwnerType(owner: string, repository: string): Promise<string | undefined> {
    const repositoryInfo = await this.restJson('GET', repositoryPath(owner, repository))
    const type = jsonField(jsonField(repositoryInfo, 'owner'), 'type')
    return typeof type === 'string' ? type : undefined
  }

  /**
  open な Dependabot alert を全件取得する（REST）。
  alerts が無効（403）などで取得できなければ GitHubAPIError
  */
  async listOpenDependabotAlerts(owner: string, repository: string): Promise<readonly JsonValue[]> {
    return this.listAll(`${repositoryPath(owner, repository)}/dependabot/alerts`, { state: 'open', per_page: ALERTS_PER_PAGE })
  }

  /**
  open な code scanning alert を全件取得する（REST）。ref は付けず、既定ブランチが対象になる。
  GHAS が無い（403）・解析が無い（404）などで取得できなければ GitHubAPIError
  */
  async listOpenCodeScanningAlerts(owner: string, repository: string): Promise<readonly JsonValue[]> {
    return this.listAll(`${repositoryPath(owner, repository)}/code-scanning/alerts`, { state: 'open', per_page: ALERTS_PER_PAGE })
  }

  /**
  open な secret scanning alert を全件取得する（REST）。secret の値が応答に載らないよう、hide_secret を必ず付ける。
  secret scanning が無効（404）などで取得できなければ GitHubAPIError
  */
  async listOpenSecretScanningAlerts(owner: string, repository: string): Promise<readonly JsonValue[]> {
    return this.listAll(`${repositoryPath(owner, repository)}/secret-scanning/alerts`, { state: 'open', hide_secret: 'true', per_page: ALERTS_PER_PAGE })
  }

  /**
  リポジトリの secret scanning の状態（enabled・disabled）。
  security_and_analysis は admin 権限が無いと応答に載らない。載っていなければ undefined
  */
  async getSecretScanningStatus(owner: string, repository: string): Promise<string | undefined> {
    const analysis = jsonField(await this.restJson('GET', repositoryPath(owner, repository)), 'security_and_analysis')
    const status = jsonField(jsonField(analysis, 'secret_scanning'), 'status')
    return typeof status === 'string' ? status : undefined
  }

  /**
  リポジトリで Dependabot alerts が有効かを返す（REST）。
  vulnerability-alerts は有効で 204、無効で 404 を返す。それ以外の応答は GitHubAPIError
  */
  async isDependabotAlertsEnabled(owner: string, repository: string): Promise<boolean> {
    const response = await this.restRequest('GET', `${repositoryPath(owner, repository)}/vulnerability-alerts`)
    if (response.statusCode === NO_CONTENT) return true
    if (response.statusCode === NOT_FOUND) return false
    return this.handleHttpError(response)
  }
}
