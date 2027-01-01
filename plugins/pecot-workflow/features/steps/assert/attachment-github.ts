/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario が作成した一時ディレクトリの中 */
// 画像を添付する、GitHub の PR。PR は、テスト環境のリポか、Scenario が作成したリポに作成する
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { z } from 'zod'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { createAttachmentPull, ONE_PIXEL_PNG } from '../../../../../libs/repo/scenario-runs/src/cucumber-github/workflows.js'

import type { Attachments, AttachmentTarget, NewRepository } from './attachment-target.js'
import { temporaryDirectory } from './common-tools-world.js'
import { requestsWith, useClone } from './github-repositories.js'

const ATTACHED_URL = /^https:\/\/github\.com\/user-attachments\/assets\/[\w-]+$/u
const OBJECT = z.looseObject({ sha: z.string() })
const HEAD = z.looseObject({ ref: z.string(), object: OBJECT })
const REFERENCES = z.array(HEAD)
const ENTRY = z.looseObject({ path: z.string() })
const TREE = z.looseObject({ tree: z.array(ENTRY) })
const PULL = z.looseObject({ number: z.number(), body: z.string().nullable() })
const HEADS = 'refs/heads/'
const MISSING_PULL = 1

const PULLS = new WeakMap<AssertWorld, { readonly number: number, readonly directory: string }>()

function sharedRepository(world: AssertWorld): NewRepository {
  if (world.sandbox === undefined) throw new Error('テスト環境のリポがありません')
  return { fullName: world.sandbox.repo, token: process.env['GH_TOKEN'] ?? '' }
}

function filesOf({ fullName, token }: NewRepository): ReadonlyMap<string, readonly string[]> {
  const requests = requestsWith(token)
  const references = REFERENCES.parse(requests.send(`repos/${fullName}/git/matching-refs/heads/pecot-attach/`, 'GET'))
  // 一覧の後に、ほかの Scenario の実行が削除したブランチは数えない
  return new Map(references.map(({ ref, object }) => {
    const found = requests.request(`repos/${fullName}/git/trees/${object.sha}`)
    return [ref.slice(HEADS.length), found === undefined ? [] : TREE.parse(found).tree.map(entry => entry.path)]
  }))
}

/**
file を含む一時的なブランチの名前
*/
export function branchesWithFile(world: AssertWorld, file: string): readonly string[] {
  return [...filesOf(sharedRepository(world))].filter(([, files]) => files.includes(file)).map(([name]) => name)
}

/**
テスト環境のリポに、本文が body の PR と、手元の画像を作成する
*/
export async function createPullWithImages(world: AssertWorld, names: readonly string[], body: string): Promise<void> {
  PULLS.set(world, await createAttachmentPull(world, names, body))
}

// ワークフローの無いリポの PR
function createPullIn({ fullName, token }: NewRepository, body: string): number {
  const { send } = requestsWith(token)
  const { object } = HEAD.parse(send(`repos/${fullName}/git/ref/heads/main`, 'GET'))
  send(`repos/${fullName}/git/refs`, 'POST', { ref: 'refs/heads/attach', sha: object.sha })
  send(`repos/${fullName}/contents/attach.md`, 'PUT', { message: 'docs: add a page', content: Buffer.from('# 画像\n').toString('base64'), branch: 'attach' })
  return PULL.parse(send(`repos/${fullName}/pulls`, 'POST', { title: '画像を載せる', head: 'attach', base: 'main', body })).number
}

/**
GitHub の PR に、画像を添付できるようにする。body が undefined なら、PR を作成しない
*/
export function openGithubTarget(world: AssertWorld, { repository: created }: Attachments, names: readonly string[], body: string | undefined): AttachmentTarget {
  const repository = created ?? sharedRepository(world)
  let pull = PULLS.get(world)
  if (created === undefined) useClone(world, world.childCwd)
  else {
    const directory = temporaryDirectory(world)
    for (const name of names) writeFileSync(path.join(directory, name), Buffer.from(ONE_PIXEL_PNG, 'base64'))
    pull = { number: body === undefined ? MISSING_PULL : createPullIn(created, body), directory }
  }
  if (pull === undefined) throw new Error('画像を添付する PR がありません')
  const { number, directory } = pull
  return {
    reference: `${repository.fullName}/${String(number)}`,
    pathOf: name => path.join(directory, name),
    readBody: () => {
      const found = requestsWith(repository.token).request(`repos/${repository.fullName}/pulls/${String(number)}`)
      return found === undefined ? undefined : PULL.parse(found).body ?? ''
    },
    isUploadedUrl: url => ATTACHED_URL.test(url),
    sentFiles: () => Array.from(filesOf(repository), ([, files]) => files).flat(),
    branches: () => Array.from(filesOf(repository), ([name]) => name),
  }
}
