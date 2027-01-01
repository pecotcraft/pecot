/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
// tracker-sync の action への、GitHub サーバのテストダブルの応答と、利用者のワークフロー。
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { boardRules, createdTracker, issueListRule } from '../../../../libs/workflow-core/tests/_helpers/tracker-rules.js'
import { ALERT_LABEL, renderTrackerBody } from '@pecot/workflow-core/domain/security-tracker.js'
import { graphqlRule, restRule } from '../../tests/_helpers/github-rules.js'
import { alertLists, dependabotAlert } from '../../tests/_helpers/security-alert-rules.js'
import { PULL_REQUEST, REPOSITORY } from './repository-responses.js'

export const TRACKER = 30
export const TRACKER_STEP = 'Sync the Tracker'
export const SURFACE_FILE = 'github-issue-surface.json'
const HOUR_MILLISECONDS = 60 * 60 * 1000

/**
手動で開始すると、tracker-sync の action を source で実行する、利用者のワークフロー
*/
export function trackerWorkflow(source: 'dependabot' | 'issue-surface' | 'security'): string {
  const surface = source === 'issue-surface' ? `\n          surface-file: ${SURFACE_FILE}` : ''
  return `
on:
  workflow_dispatch:
jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v7
      - name: ${TRACKER_STEP}
        uses: pecotcraft/pecot/packages/pecot-actions/tracker-sync@main
        with:
          token: \${{ secrets.BOARD_TOKEN }}
          source: ${source}${surface}
`
}

/**
自動マージの対象でない major の更新の、Dependabot の PR の一覧
*/
export function dependabotPullRequests(): ResponseRule {
  const createdAt = new Date(Date.now() - HOUR_MILLISECONDS).toISOString()
  const message = ['Bump left-pad', '', '---', 'updated-dependencies:', '- dependency-name: "left-pad"', '  dependency-type: direct:development', '  update-type: version-update:semver-major', '...', ''].join('\n')
  const pull = {
    number: PULL_REQUEST,
    title: 'Bump left-pad',
    url: `https://github.com/${REPOSITORY}/pull/${String(PULL_REQUEST)}`,
    createdAt,
    author: { __typename: 'Bot', login: 'dependabot' },
    isInMergeQueue: false,
    autoMergeRequest: null,
    mergeable: 'MERGEABLE',
    baseRef: { target: { committedDate: createdAt } },
    firstCommits: { nodes: [{ commit: { message, signature: { isValid: true }, author: { user: { login: 'dependabot[bot]' } } } }] },
    headCommits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
    lastForcePush: { nodes: [] },
    lastDequeue: { nodes: [] },
  }
  return graphqlRule('ListOpenPullRequests', { repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [pull] } } })
}

/**
label の Tracker が無いリポで、Tracker を作成してボードに追加するときの応答
*/
export function newTracker(label: string): readonly ResponseRule[] {
  return [issueListRule(label, []), createdTracker(TRACKER), ...boardRules(TRACKER, { onlyIfEmpty: false })]
}

const SECURITY_ALERT = 7

/**
Dependabot alert が 1 件あり、ほかの alert が無いリポへの応答
*/
export function dependabotAlertLists(): readonly ResponseRule[] {
  return alertLists({ dependabot: [dependabotAlert(SECURITY_ALERT)] })
}

/**
Dependabot alert が 1 件も記載されていない Tracker の一覧と、更新・ボードへの追加の応答
*/
export function securityTracker(): readonly ResponseRule[] {
  const body = renderTrackerBody([], 'github.com', 'acme', 'demo')
  return [
    issueListRule(ALERT_LABEL, [{ number: TRACKER, state: 'open', body, labels: [{ name: ALERT_LABEL }] }]),
    restRule('PATCH', `/repos/${REPOSITORY}/issues/${String(TRACKER)}`, 200, { number: TRACKER }),
    ...boardRules(TRACKER, { onlyIfEmpty: true }),
  ]
}
