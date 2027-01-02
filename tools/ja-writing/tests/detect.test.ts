/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.ts'
import type { CaseFrames, Frame } from '../src/rules/no-omitted-argument/case-frames.ts'
import { detectOmissions, requiredCases } from '../src/rules/no-omitted-argument/detect.ts'
import type { Tag } from '../src/text/knp.ts'
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'

testFeature('JA_WRITING-COMMAND-LINT')

function frame(cases: Readonly<Record<string, readonly string[]>>): Frame {
  return new Map(Object.entries(cases))
}

function caseFrames(frames: Readonly<Record<string, Readonly<Record<string, Frame>>>>): CaseFrames {
  const byPredicate = new Map(Object.entries(frames).map(([predicate, usages]) => [predicate, new Map(Object.entries(usages))]))
  return { framesOf: predicate => byPredicate.get(predicate) ?? new Map() }
}

function tag(dependency: number, surface: string, features: string): Tag {
  return { dep: dependency, surface, features, contentLength: surface.length, morphemes: [] }
}

const WRITE = { '書く/かく': { '書く/かく:動1': frame({ ガ: ['1:200'], ヲ: ['2:300', '7:5'], ニ: ['3:40'], デ: ['4:100'] }) } }

describe('requiredCases', () => {
  it('動詞の用法のガ・ヲ・ニ・デ・トのうち、最も多い格の頻度の半分以上の格を必要な格とする', async () => {
    await explains('必要な格を求める `requiredCases` のテストです。動詞の用法だけを数え、最も多い格の頻度の半分以上を持つガ・ヲ・ニの格を返すことを確認します。')
    const frames = givenStepSync('動詞の用法と名詞の用法の格フレームがある', () => new Map([
      ['書く/かく:動1', frame({ ガ: ['1:60', '外の関係:9'], ヲ: ['2:100'], ニ: ['3:49'] })],
      ['書く/かく:名1', frame({ ニ: ['3:1000'] })],
    ]))
    const cases = whenStepSync('必要な格を求める', () => ({ required: [...requiredCases(frames)], empty: [...requiredCases(new Map())] }))
    thenStepSync('必要な格が期待どおりになる', () => {
      expect(cases.required).toEqual(['ガ', 'ヲ'])
      expect(cases.empty).toEqual([])
    })
  })
})

describe('detectOmissions', () => {
  it('節の中の語と被修飾名詞で埋まらない必要な格を、節の始まりから被修飾名詞までの範囲で返す', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。KNP が節の語に当てた格と被修飾名詞に当てた格を除き、残った格と節の範囲を返すことを確認します。')
    const tags = givenStepSync('連体修飾節の基本句がある', () => [
      tag(1, '昨日', '<係:連用>'),
      tag(2, '書いた', '<係:連格><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/-;ヲ/N/メモ/2/0/1;ニ/U/-/-/-/-;時間/C/昨日/0/0/1>'),
      tag(-1, 'メモ', ''),
    ])
    const omissions = whenStepSync('項の省略を求める', () => detectOmissions(tags, caseFrames(WRITE)))
    thenStepSync('省略された格と範囲が期待どおりになる', () => {
      expect(omissions).toEqual([{ tags: [0, 2], verb: '書いた', cases: ['ガ'] }])
    })
  })

  it('被修飾名詞は、KNP が格を当てたときだけ空いた格の 1 つを埋め、外の関係のときは埋めない', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。KNP が被修飾名詞に当てた格の種類ごとに、被修飾名詞が埋める格を確認します。')
    const known = givenStepSync('動詞の格フレームがある', () => caseFrames(WRITE))
    const head = tag(-1, '人', '')
    function omitted(slots: string): readonly string[] {
      const verb = tag(1, '書く', `<係:連格><用言:動><格解析結果:書く/かく:動1:${slots}>`)
      return detectOmissions([verb, head], known).flatMap(omission => omission.cases)
    }
    const results = whenStepSync('割り当てた格の種類ごとに、省略された格を求める', () => [
      omitted('ガ/N/人/1/0/1;ヲ/U/-/-/-/-'),
      omitted('ガ/U/-/-/-/-;ヲ/U/-/-/-/-;時間/N/人/1/0/1'),
      omitted('ガ/U/-/-/-/-;ヲ/U/-/-/-/-;外の関係/N/人/1/0/1'),
      omitted('ガ/U/-/-/-/-;ヲ/U/-/-/-/-'),
    ])
    thenStepSync('省略された格が期待どおりになる', () => {
      expect(results[0]).toEqual(['ヲ'])
      expect(results[1]).toEqual(['ヲ'])
      expect(results[2]).toEqual(['ガ', 'ヲ'])
      expect(results[3]).toEqual(['ガ', 'ヲ'])
    })
  })

  it('受身の動詞ではニ格を必要な格から外す', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。受身の動詞では、動作主のニ格を求めないことを確認します。')
    const frames = givenStepSync('受身の動詞の格フレームがある', () => ({ '書く/かく+れる/れる': { '書く/かく+れる/れる:動1': frame({ ガ: ['2:100'], ニ: ['3:100'] }) } }))
    const tags = [
      tag(1, '書かれた', '<係:連格><用言:動><格解析結果:書く/かく+れる/れる:動1:ガ/N/文書/1/0/1;ニ/U/-/-/-/->'),
      tag(-1, '文書', ''),
    ]
    const omissions = whenStepSync('項の省略を求める', () => detectOmissions(tags, caseFrames(frames)))
    thenStepSync('省略が 1 件も返らない', () => {
      expect(omissions).toEqual([])
    })
  })

  it('連体修飾でない動詞と、係り先が前にある動詞と、格解析結果の無い動詞は対象にしない', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。連体修飾でない基本句と、被修飾名詞を特定できない基本句を、対象から除くことを確認します。')
    const frames = givenStepSync('動詞の格フレームがある', () => caseFrames(WRITE))
    const tags = [
      tag(1, '書く', '<係:連用><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/->'),
      tag(0, '書く', '<係:連格><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/->'),
      tag(3, '書く', '<係:連格><用言:動>'),
      tag(9, '書く', '<係:連格><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/->'),
    ]
    const omissions = whenStepSync('項の省略を求める', () => detectOmissions(tags, frames))
    thenStepSync('省略が 1 件も返らない', () => {
      expect(omissions).toEqual([])
    })
  })
})
