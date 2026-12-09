/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
/* eslint-disable unicorn/no-null -- 記録の JSON の eval の null */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { pluginProject } from '../../src/domain/projects.js'
import type { RunRecord } from '../../src/domain/record.js'
import { listScenarios, readRecord, readStream, writeRecord } from '../../src/infra/files.js'
import { explains } from '../_helpers/explains.js'
import { temporaryRepository } from '../_helpers/repository.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const TESTS = 'plugins/pecot-tools/cli/tests'
const RECORD: RunRecord = {
  schema: 1,
  kind: 'cuj',
  scenario: `${TESTS}/cuj/a.feature`,
  result: 'passed',
  commit: 'c0ffee',
  executed_at: '2026-12-08T00:00:00.000Z',
  read_files: { known: true, files: [{ path: 'a', blob: 'b' }] },
  eval: null,
}

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-files-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

describe('listScenarios', () => {
  it('CUJ のテストは Scenario の題を、Scenario の無いものは Feature の題を、パスの順に返す', async () => {
    await explains('シナリオの一覧のテストです。`cuj/` の下に `.feature` とほかのファイルがある場合に、`.feature` だけを、Scenario の題（無ければ Feature の題）と一緒にパスの順に返すことを確認します。')
    const root = givenStepSync('リポに Scenario を持つ .feature と持たない .feature がある', () => {
      const repository = temporaryRepository()
      onTestFinished(() => {
        repository.remove()
      })
      repository.write(`${TESTS}/cuj/b.feature`, 'Feature: 題だけ\n')
      repository.write(`${TESTS}/cuj/a.feature`, 'Feature: 機能\n\n  Scenario: 場面の題\n    Given 前提\n')
      repository.write(`${TESTS}/cuj/steps/a.ts`, 'export {}\n')
      repository.write(`${TESTS}/cuj/README.md`, '説明\n')
      return repository.root
    })
    const scenarios = whenStepSync('CUJ のテストを一覧にする', () => listScenarios(root, 'cuj', pluginProject('pecot-tools')))
    thenStepSync('.feature だけを題と一緒に返す', () => {
      expect(scenarios).toEqual([
        { scenario: `${TESTS}/cuj/a.feature`, title: '場面の題' },
        { scenario: `${TESTS}/cuj/b.feature`, title: '題だけ' },
      ])
    })
  })

  it('cuj・evals のディレクトリが無いときは空を返す', async () => {
    await explains('シナリオの一覧のテストです。プラグインの tests に `cuj/` と `evals/` のどちらも存在しない場合に、空を返すことを確認します。')
    const root = givenStepSync('空のディレクトリがある', () => temporaryDirectory())
    const scenarios = whenStepSync('CUJ のテストと eval のケースを一覧にする', () => [listScenarios(root, 'cuj', pluginProject('pecot-tools')), listScenarios(root, 'eval', pluginProject('pecot-tools'))])
    thenStepSync('どちらも空を返す', () => {
      expect(scenarios).toEqual([[], []])
    })
  })
})

describe('readRecord・writeRecord', () => {
  it('書いた記録を、runs の下から同じ値で読み戻す', async () => {
    await explains('実行の記録の読み書きのテストです。記録を書いた場合に、`runs/` の下へ整形した JSON を改行で終えて書き、読み戻すと同じ値を返すことを確認します。記録の無いシナリオでは何も返しません。')
    const root = givenStepSync('空のディレクトリがある', () => temporaryDirectory())
    const result = whenStepSync('記録を書いて読み戻す', () => {
      const file = writeRecord(root, RECORD)
      return { file, text: readFileSync(path.join(root, file), 'utf8'), read: readRecord(root, 'cuj', RECORD.scenario), missing: readRecord(root, 'cuj', `${TESTS}/cuj/b.feature`) }
    })
    thenStepSync('同じ値を読み戻し、記録の無いものは何も返さない', () => {
      expect(result.file).toBe(`${TESTS}/cuj/runs/a.json`)
      expect(result.text).toBe(`${JSON.stringify(RECORD, undefined, 2)}\n`)
      expect(result.read).toEqual(RECORD)
      expect(result.missing).toBeUndefined()
    })
  })
})

describe('readStream', () => {
  it('空行を除いて行ごとに読み、読めない行は行の番号を添えて例外にする', async () => {
    await explains('stream-json の読み込みのテストです。空行を含むファイルの場合に空行を除いた各行の値を返し、JSON でない行がある場合にその行の番号を含むエラーを投げることを確認します。')
    const files = givenStepSync('空行を含むファイルと、3 行目の壊れたファイルがある', () => {
      const directory = temporaryDirectory()
      writeFileSync(path.join(directory, 'good.jsonl'), '{"type":"system"}\n\n{"type":"result"}\n')
      writeFileSync(path.join(directory, 'bad.jsonl'), '{"type":"system"}\n\n{\n')
      return { good: path.join(directory, 'good.jsonl'), bad: path.join(directory, 'bad.jsonl') }
    })
    const read = whenStepSync('両方を読む', () => ({ lines: readStream(files.good), message: thrownMessage(() => readStream(files.bad)) }))
    thenStepSync('空行を除いた値と、行の番号を含むエラーを返す', () => {
      expect(read.lines).toEqual([{ type: 'system' }, { type: 'result' }])
      expect(read.message).toBe(`stream-json の 3 行目を JSON として読めません: ${files.bad}`)
    })
  })
})
