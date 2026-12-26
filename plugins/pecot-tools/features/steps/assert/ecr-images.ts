/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { awscliCalls, installFakeOutput, lastCallOf, sessionOf, structuredOf } from './session.js'
import { structuredValue } from './structured-content.js'

const REPOSITORY_OPTION = '--repository-name'
const FILTER_OPTION = '--filter'

/**
Given のリポジトリの名前
*/
const expectedRepositories = new WeakMap<AssertWorld, string>()

/**
テストダブルが判定する引数は `--filter tagStatus=TAGGED` だけなので、結果の imageDigest と一緒に、awscli が受け取った引数も比べる
*/
function assertDigests(world: AssertWorld, digests: readonly string[], filters: readonly string[]): void {
  const images = structuredValue(world, 'imageDetails')
  const received = awscliCalls(sessionOf(world)).find(arguments_ => arguments_[1] === 'describe-images')
  if (received === undefined) throw new Error('awscli の ecr describe-images が実行されていません')
  assert.deepEqual(
    {
      digests: Array.isArray(images) ? images.map((image: unknown) => (isRecord(image) ? image['imageDigest'] : image)) : images,
      repository: received[received.indexOf(REPOSITORY_OPTION) + 1],
      filters: received.filter((_, index) => received[index - 1] === FILTER_OPTION),
    },
    { digests, repository: expectedRepositories.get(world), filters },
  )
}

Given(/^ECR のリポジトリ `([^`]+)` に、タグ `([^`]+)` のあるイメージ `([^`]+)` と、タグの無いイメージ `([^`]+)` がある$/, function (this: AssertWorld, repository: string, tag: string, tagged: string, untagged: string) {
  expectedRepositories.set(this, repository)
  const taggedImage = { repositoryName: repository, imageDigest: tagged, imageTags: [tag] }
  const untaggedImage = { repositoryName: repository, imageDigest: untagged }
  // タグの状態が awscli に渡らないと、全件の出力が返る
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ imageDetails: [taggedImage, untaggedImage] }) }, {
    option: FILTER_OPTION,
    outputs: { 'tagStatus=TAGGED': { stdout: JSON.stringify({ imageDetails: [taggedImage] }) } },
  })
})

Then(/^結果の imageDetails の imageDigest が、`([^`]+)` と `([^`]+)` の 2 件になる$/, function (this: AssertWorld, first: string, second: string) {
  assertDigests(this, [first, second], [])
})

Then(/^結果の imageDetails の imageDigest が、`([^`]+)` の 1 件だけになる$/, function (this: AssertWorld, digest: string) {
  assertDigests(this, [digest], ['tagStatus=TAGGED'])
})

Then('結果の detail が、image_ids と starting_token を同時に指定できないことを示す', function (this: AssertWorld) {
  const { detail } = structuredOf(lastCallOf(sessionOf(this)))
  assert.match(String(detail), /image_ids and starting_token cannot be combined/)
})

Then('結果の detail が、`image_tag` か `image_digest` の指定が必要なことを示す', function (this: AssertWorld) {
  const { detail } = structuredOf(lastCallOf(sessionOf(this)))
  assert.match(String(detail), /at least one of image_tag \/ image_digest/)
})

Then('結果の detail が、`registry_id` の書式の違反を示す', function (this: AssertWorld) {
  const { detail } = structuredOf(lastCallOf(sessionOf(this)))
  assert.match(String(detail), /registry_id has an invalid format/)
})
