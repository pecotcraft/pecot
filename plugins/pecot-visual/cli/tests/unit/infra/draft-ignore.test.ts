/**
@module-tag component-integration
*/
// `.pecotv` の下のドラフトを git の管理の対象から外す `ignoreDrafts` を、一時ディレクトリで確認する。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリ配下のみ */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { DRAFT_IGNORE_SOURCE, ignoreDrafts } from '../../../src/infra/_shared/draft-ignore.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'

testFeature('PV-MCP-DRAWIO_CREATE')

const HOOK = path.resolve(import.meta.dirname, '../../../../hooks/src/core/pecotv-gitignore-ensure.sh')

const temporaryRoot = useTemporaryDirectory('pecotv-draft-ignore-')

afterEach(() => {
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

function makeDrafts(isRepository: boolean, ...parents: readonly string[]): string {
  // worktree の `.git` はファイルになる
  if (isRepository) writeFileSync(temporaryRoot('.git'), 'gitdir: /repository/.git/worktrees/web\n')
  const directory = temporaryRoot(...parents, 'work', 'drawio')
  mkdirSync(directory, { recursive: true })
  return directory
}

async function collectReports(outputPath: string): Promise<readonly string[]> {
  const reports: string[] = []
  await ignoreDrafts(outputPath, {
    write: (text) => {
      reports.push(text)
    },
  })
  return reports
}

describe('ignoreDrafts', () => {
  it('Git の worktree の .pecotv の下にファイルを作成すると、フックと同じ内容の .gitignore だけを追加する', async () => {
    await explains('`ignoreDrafts` のテストです。`.git` がファイルの worktree で、`.pecotv/.gitignore` が作成され、一時ファイルが残らないことを確認します。')
    const drafts = givenStepSync('Git の worktree に .pecotv/work/drawio がある', () => makeDrafts(true, '.pecotv'))
    const reports = await whenStep('drawio の下の HTML のパスを渡す', () => collectReports(path.join(drafts, 'web.html')))
    thenStepSync('.pecotv に .gitignore だけが追加される', () => {
      const directory = temporaryRoot('.pecotv')
      expect(new Set(readdirSync(directory))).toEqual(new Set(['.gitignore', 'work']))
      expect(readFileSync(path.join(directory, '.gitignore'), 'utf8')).toBe(DRAFT_IGNORE_SOURCE)
      expect(reports).toEqual([])
    })
  })

  it('作成する .gitignore の内容が、フックのスクリプトの定義と一致する', async () => {
    await explains('`DRAFT_IGNORE_SOURCE` のテストです。フックの `pecotv-gitignore-ensure.sh --print` の出力と同じ内容であることを確認します。')
    const hook = givenStepSync('フックのスクリプトがある', () => HOOK)
    const printed = whenStepSync('フックのスクリプトに、定義を出力させる', () => spawnSync('bash', [hook, '--print'], { encoding: 'utf8' }))
    thenStepSync('2 つの内容が一致する', () => {
      expect({ status: printed.status, stdout: printed.stdout }).toEqual({ status: 0, stdout: DRAFT_IGNORE_SOURCE })
    })
  })

  it('.pecotv/.gitignore が既にあると、git が追跡していなくても内容を変更しない', async () => {
    await explains('`ignoreDrafts` のテストです。利用者が内容を変更した `.pecotv/.gitignore` がある場合に、内容が変わらないことを確認します。')
    const drafts = givenStepSync('内容が tmp/ だけの .pecotv/.gitignore がある', () => {
      const directory = makeDrafts(true, '.pecotv')
      writeFileSync(temporaryRoot('.pecotv', '.gitignore'), 'tmp/\n')
      return directory
    })
    await whenStep('drawio の下の HTML のパスを渡す', () => collectReports(path.join(drafts, 'web.html')))
    thenStepSync('.gitignore の内容が変わらない', () => {
      expect(readFileSync(temporaryRoot('.pecotv', '.gitignore'), 'utf8')).toBe('tmp/\n')
    })
  })

  it('.pecotv の下でないディレクトリにファイルを作成すると、.gitignore を作成しない', async () => {
    await explains('`ignoreDrafts` のテストです。出力先が `docs/` の下の場合に、リポジトリに `.gitignore` が作成されないことを確認します。')
    const documents = givenStepSync('Git リポジトリに docs/work/drawio がある', () => makeDrafts(true, 'docs'))
    await whenStep('docs の下の HTML のパスを渡す', () => collectReports(path.join(documents, 'web.html')))
    thenStepSync('.gitignore がどこにも作成されない', () => {
      const files = readdirSync(temporaryRoot(), { recursive: true, encoding: 'utf8' })
      expect(files.filter(file => file.includes('.gitignore'))).toEqual([])
    })
  })

  it('Git リポジトリの外の .pecotv の下にファイルを作成すると、.gitignore を作成しない', async () => {
    await explains('`ignoreDrafts` のテストです。上のディレクトリのどこにも `.git` が無い場合に、`.pecotv/.gitignore` が作成されないことを確認します。')
    const drafts = givenStepSync('Git リポジトリの外に .pecotv/work/drawio がある', () => makeDrafts(false, '.pecotv'))
    await whenStep('drawio の下の HTML のパスを渡す', () => collectReports(path.join(drafts, 'web.html')))
    thenStepSync('.pecotv/.gitignore が作成されない', () => {
      expect(existsSync(temporaryRoot('.pecotv', '.gitignore'))).toBe(false)
    })
  })

  it('.gitignore を書き込めないと、失敗せずに理由を警告で報告する', async () => {
    await explains('`ignoreDrafts` のテストです。`.pecotv` のディレクトリが無くて書き込めない場合に、例外を投げず、対象のパスを含む警告を 1 件だけ書くことを確認します。')
    const drafts = givenStepSync('Git リポジトリに .pecotv のディレクトリが無い', () => {
      makeDrafts(true, 'docs')
      return temporaryRoot('.pecotv', 'work')
    })
    const reports = await whenStep('.pecotv の下の HTML のパスを渡す', () => collectReports(path.join(drafts, 'web.html')))
    thenStepSync('.gitignore のパスを含む警告が 1 件書かれる', () => {
      expect(reports).toHaveLength(1)
      expect(reports[0]).toContain(`warning: cannot create ${temporaryRoot('.pecotv', '.gitignore')}`)
    })
  })
})
