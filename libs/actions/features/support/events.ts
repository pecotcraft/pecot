// 利用者の操作で GitHub がワークフローに渡すイベント
import type { World } from '@cucumber/cucumber'

import { HEAD_SHA, PULL_REQUEST, TASK_BRANCH } from './repository-responses.js'

export interface Event {
  readonly event_name: string
  readonly actor: string
  readonly event: Readonly<Record<string, unknown>>
}

export interface Repository {
  readonly owner: string
  readonly name: string
}

/**
イベントを、ワークフローのあるリポジトリに合わせて作成する関数
*/
export type EventFactory = (repository: Repository) => Event

/**
Scenario の PR。Given が、既定と異なる値だけを設定する
*/
export interface PullRequestFacts {
  readonly number: number
  author: { readonly type: 'User' | 'Bot', readonly login: string }
  /**
  ブランチのあるリポジトリの owner。無ければ、ワークフローのあるリポジトリと同じ owner
  */
  forkOwner: string | undefined
  branch: string
  base: string
  isDraft: boolean
  state: 'open' | 'closed'
}

export const MAINTAINER = 'maintainer'
export const READER = 'reader'
export const CONTRIBUTOR = 'contributor'
export const DEPENDABOT = 'dependabot[bot]'
export const COMMENT_ID = 501
const COMMENTED_AT = '2026-01-01T01:00:00Z'
const REQUEST_ID = 'r1'

const PULL_REQUESTS = new WeakMap<World, PullRequestFacts>()

export function pullRequestFactsOf(world: World): PullRequestFacts {
  const found = PULL_REQUESTS.get(world)
  if (found !== undefined) return found
  const created: PullRequestFacts = { number: PULL_REQUEST, author: { type: 'User', login: MAINTAINER }, forkOwner: undefined, branch: TASK_BRANCH, base: 'main', isDraft: false, state: 'open' }
  PULL_REQUESTS.set(world, created)
  return created
}

function repositoryBody({ name }: Repository): unknown {
  return { default_branch: 'main', name }
}

export function pullRequestEvent(action: 'opened' | 'closed' | 'ready_for_review' | 'synchronize', actor: string, pull: Readonly<PullRequestFacts>): EventFactory {
  return repository => ({
    event_name: 'pull_request',
    actor,
    event: {
      action,
      repository: repositoryBody(repository),
      pull_request: {
        number: pull.number,
        draft: pull.isDraft,
        merged: action === 'closed',
        user: pull.author,
        head: { ref: pull.branch, sha: HEAD_SHA, repo: { full_name: `${pull.forkOwner ?? repository.owner}/${repository.name}` } },
        base: { ref: pull.base },
      },
    },
  })
}

export function issueClosedEvent(number: number): EventFactory {
  return repository => ({
    event_name: 'issues',
    actor: MAINTAINER,
    event: { action: 'closed', repository: repositoryBody(repository), issue: { number } },
  })
}

export function commentEvent(login: string, association: 'MEMBER' | 'COLLABORATOR', body: string): EventFactory {
  return repository => ({
    event_name: 'issue_comment',
    actor: login,
    event: {
      action: 'created',
      repository: repositoryBody(repository),
      issue: { number: PULL_REQUEST, pull_request: {} },
      comment: { id: COMMENT_ID, body, created_at: COMMENTED_AT, author_association: association, user: { type: 'User', login } },
    },
  })
}

/**
手動の起動。inputs は、GitHub の操作のワークフローだけが受け取る
*/
export function dispatchEvent(inputs?: Readonly<{ operation: string, params: string }>): EventFactory {
  return repository => ({
    event_name: 'workflow_dispatch',
    actor: MAINTAINER,
    event: { repository: repositoryBody(repository), ...(inputs !== undefined && { inputs: { ...inputs, request_id: REQUEST_ID } }) },
  })
}
