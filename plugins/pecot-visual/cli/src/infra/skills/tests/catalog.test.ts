/**
@module-tag component-integration
*/
// 同梱するスキルの読み込みの、失敗のテスト。配信の結果は features/pv-mcp-skill-resources.feature が確かめる。
/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの中の固定の名前だけを扱う */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { loadBundledSkills } from '../catalog.js'

testFeature('PV-MCP-SKILL_RESOURCES')

const temporaryRoot = useTemporaryDirectory('pecotv-skills-')
const MANIFEST = '---\nname: sample\ndescription: Sample skill.\n---\n\n# Sample\n'

/**
sample のスキルのディレクトリに、名前と内容を指定してファイルを作成し、スキルのルートを返す
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Uint8Array は可変の型
function writeSkill(files: Readonly<Record<string, string | Uint8Array>>): string {
  mkdirSync(path.join(temporaryRoot(), 'sample'), { recursive: true })
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(temporaryRoot(), 'sample', name), content)
  return temporaryRoot()
}

describe('loadBundledSkills', () => {
  it.each([
    { title: 'スキルが 1 つも無い', files: {}, reason: 'no skills found' },
    { title: 'SKILL.md の名前が小文字になっている', files: { 'skill.md': MANIFEST }, reason: 'did you mean SKILL.md?' },
    { title: 'SKILL.md に description が無い', files: { 'SKILL.md': '---\nname: sample\n---\n' }, reason: 'description' },
    { title: 'UTF-8 のテキストではないファイルがある', files: { 'SKILL.md': MANIFEST, 'image.png': new Uint8Array([0x89, 0xFF]) }, reason: 'skill://sample/image.png is not UTF-8 text' },
  ])('読み込みに失敗し、ディレクトリと理由を示す: $title', async ({ title, files, reason }) => {
    await explains(`スキルを読み込む \`loadBundledSkills\` のテストです。${title}場合に、一部のスキルだけを読み込んだ状態にはならず、ディレクトリと理由を含むエラーになることを確認します。`)
    const root = givenStepSync(`スキルのディレクトリに、${title}`, () => writeSkill(files))
    const error = await whenStep('スキルを読み込む', async () => await rejectionOf(loadBundledSkills(root)))
    thenStepSync('エラーのメッセージに、ディレクトリと理由がある', () => {
      expect(String(error)).toContain(`cannot load the skills in ${root}: `)
      expect(String(error)).toContain(reason)
    })
  })

  it('読み込んだ後にファイルが変わっても、読み込んだときの内容を保持する', async () => {
    await explains('スキルを読み込む `loadBundledSkills` のテストです。読み込んだ後にファイルを書き換えた場合に、保持している内容が書き換えの前のままになることを確認します。')
    const loaded = await givenStep('1 つのスキルが読み込まれている', async () => await loadBundledSkills(writeSkill({ 'SKILL.md': MANIFEST })))
    const text = await whenStep('SKILL.md を書き換えてから、保持している内容を読む', () => {
      writeSkill({ 'SKILL.md': `${MANIFEST}changed\n` })
      return Promise.resolve(loaded.skills[0]?.files[0]?.text)
    })
    thenStepSync('内容が、書き換えの前の SKILL.md と一致する', () => {
      expect(text).toBe(MANIFEST)
    })
  })
})
