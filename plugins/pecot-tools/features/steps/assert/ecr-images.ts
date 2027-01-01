/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { guidanceOf } from './failure-guidance.js'
import { awscliCalls, callTool, installFakeOutput, lastCallOf, sessionOf } from './session.js'
import { structuredRecords } from './structured-content.js'

const TOOL = 'aws_ecr_describe_images'
const REPOSITORY_OPTION = '--repository-name'
const FILTER_OPTION = '--filter'
const TAGGED_DIGEST = 'sha256:0a1b'
const UNTAGGED_DIGEST = 'sha256:2c3d'

/**
Given のリポジトリの名前
*/
const expectedRepositories = new WeakMap<AssertWorld, string>()

/**
テストダブルが判定する引数は `--filter tagStatus=TAGGED` だけなので、結果の imageDigest と一緒に、awscli が受け取った引数も比べる
*/
function assertDigests(world: AssertWorld, digests: readonly string[], filters: readonly string[]): void {
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[1] === 'describe-images')
  if (received === undefined) throw new Error('awscli の ecr describe-images が実行されていません')
  assert.deepEqual(
    {
      digests: structuredRecords(world, 'imageDetails').map(image => image['imageDigest']),
      repository: received[received.indexOf(REPOSITORY_OPTION) + 1],
      filters: received.filter((_, index) => received[index - 1] === FILTER_OPTION),
    },
    { digests, repository: expectedRepositories.get(world), filters },
  )
}

Given(/^ECR のリポジトリ ([\w-]+) に、タグ ([\w.]+) のあるイメージと、タグの無いイメージがある$/, function (this: AssertWorld, repository: string, tag: string) {
  expectedRepositories.set(this, repository)
  const session = sessionOf(this)
  const tagged = { repositoryName: repository, imageDigest: TAGGED_DIGEST, imageTags: [tag] }
  const untagged = { repositoryName: repository, imageDigest: UNTAGGED_DIGEST }
  // タグの状態が awscli に渡らないと、全件の出力が返る
  const taggedOnly = JSON.stringify({ imageDetails: [tagged] })
  installFakeOutput(session, { stdout: JSON.stringify({ imageDetails: [tagged, untagged] }) }, {
    option: FILTER_OPTION,
    outputs: { 'tagStatus=TAGGED': { stdout: taggedOnly } },
  })
})

When(/^エージェントが、リポジトリ ([\w-]+) のイメージの一覧を取得する$/, async function (this: AssertWorld, repository: string) {
  await callTool(sessionOf(this), TOOL, { repository_name: repository })
})

When(/^エージェントが、リポジトリ ([\w-]+) のタグのあるイメージの一覧を取得する$/, async function (this: AssertWorld, repository: string) {
  await callTool(sessionOf(this), TOOL, { repository_name: repository, tag_status: 'TAGGED' })
})

When(/^エージェントが、タグとダイジェストのどちらも指定せずに、リポジトリ ([\w-]+) の特定のイメージを取得する$/, async function (this: AssertWorld, repository: string) {
  await callTool(sessionOf(this), TOOL, { repository_name: repository, image_ids: [{}] })
})

When(/^エージェントが、5 桁のレジストリの ID を指定して、リポジトリ ([\w-]+) のイメージの一覧を取得する$/, async function (this: AssertWorld, repository: string) {
  await callTool(sessionOf(this), TOOL, { repository_name: repository, registry_id: '12345' })
})

When(/^エージェントが、イメージのタグと続きのトークンを同時に指定して、リポジトリ ([\w-]+) のイメージを取得する$/, async function (this: AssertWorld, repository: string) {
  await callTool(sessionOf(this), TOOL, { repository_name: repository, image_ids: [{ image_tag: 'latest' }], starting_token: 'token-1' })
})

Then('タグのあるイメージと、タグの無いイメージの 2 件が返る', function (this: AssertWorld) {
  assertDigests(this, [TAGGED_DIGEST, UNTAGGED_DIGEST], [])
})

Then('タグのあるイメージの 1 件だけが返る', function (this: AssertWorld) {
  assertDigests(this, [TAGGED_DIGEST], ['tagStatus=TAGGED'])
})

Then('特定のイメージと続きのトークンを同時に指定できないことが案内される', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assert.match(guidanceOf(call), /image_ids and starting_token cannot be combined/)
})

Then('レジストリの ID の形式の違反が案内される', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assert.match(guidanceOf(call), /registry_id has an invalid format/)
})
