import { describe, expect, it } from 'vitest'
import { stepSync } from '../../interface-spec/src/vitest/step.ts'
import type { CaseFrames, Frame } from '../lib/rules/no-omitted-argument/case-frames.ts'
import { detectOmissions, requiredCases } from '../lib/rules/no-omitted-argument/detect.ts'
import type { Tag } from '../lib/rules/no-omitted-argument/knp.ts'
import { explains } from './helpers/explains.ts'

// KNP の素性の名前は漢字が 7 つ続くため、文章規則の対象の文字列に書かず、正規表現から取る
const NORMALIZED = /正規化代表表記/u.source

function normalized(...words: readonly string[]): string {
  return `<${NORMALIZED}:${words.join('?')}>`
}

function frame(cases: Readonly<Record<string, readonly string[]>>): Frame {
  return new Map(Object.entries(cases))
}

function caseFrames(frames: Readonly<Record<string, Readonly<Record<string, Frame>>>>, ids: Readonly<Record<string, readonly string[]>>): CaseFrames {
  const byPredicate = new Map(Object.entries(frames).map(([predicate, usages]) => [predicate, new Map(Object.entries(usages))]))
  const byWord = new Map(Object.entries(ids))
  return {
    framesOf: predicate => byPredicate.get(predicate) ?? new Map(),
    idsOf: word => byWord.get(word) ?? [],
  }
}

function tag(dependency: number, surface: string, features: string): Tag {
  return { dep: dependency, surface, features, contentLength: surface.length }
}

const WRITE = { '書く/かく': { '書く/かく:動1': frame({ ガ: ['1:200'], ヲ: ['2:300', '7:5'], ニ: ['3:40'], デ: ['4:100'] }) } }

describe('requiredCases', () => {
  it('動詞の用法のガ・ヲ・ニ・デ・トのうち、最も多い格の頻度の半分以上の格を必要な格とする', async () => {
    await explains('必要な格を求める `requiredCases` のテストです。動詞の用法だけを数え、最も多い格の頻度の半分以上を持つガ・ヲ・ニの格を返すことを確認します。')
    const frames = new Map([
      ['書く/かく:動1', frame({ ガ: ['1:60', '外の関係:9'], ヲ: ['2:100'], ニ: ['3:49'] })],
      ['書く/かく:名1', frame({ ニ: ['3:1000'] })],
    ])
    stepSync('必要な格を比べる', () => {
      expect([...requiredCases(frames)]).toEqual(['ガ', 'ヲ'])
      expect([...requiredCases(new Map())]).toEqual([])
    })
  })
})

describe('detectOmissions', () => {
  it('節の中の語と被修飾名詞で埋まらない必要な格を、節の始まりから被修飾名詞までの範囲で返す', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。節の語が埋めた格と被修飾名詞が埋める格を除き、残った格と節の範囲を返すことを確認します。')
    const tags = [
      tag(1, '昨日', '<係:連用>'),
      tag(2, '書いた', '<係:連格><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/-;ヲ/N/メモ/2/0/1;ニ/U/-/-/-/-;時間/C/昨日/0/0/1>'),
      tag(-1, 'メモ', normalized('メモ/めも')),
    ]
    const omissions = stepSync('項の省略を求める', () => detectOmissions(tags, caseFrames(WRITE, { 'メモ/めも': ['7'] })))
    stepSync('省略された格と範囲を比べる', () => {
      expect(omissions).toEqual([{ tags: [0, 2], verb: '書いた', cases: ['ガ'] }])
    })
  })

  it('格フレームに無い被修飾名詞と、表記の素性の無い被修飾名詞は、空いた格の 1 つを埋めるとする', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。被修飾名詞の ID が格フレームに存在しない場合と表記の素性が無い場合に、空いた格を 1 つだけ埋めることを確認します。')
    const verb = tag(1, '書く', '<係:連格><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/-;ヲ/U/-/-/-/-;ニ/U/-/-/-/->')
    const known = caseFrames(WRITE, {})
    const person = tag(-1, '人', normalized('人/ひと', '人/じん'))
    stepSync('2 種類の被修飾名詞で省略された格を比べる', () => {
      expect(detectOmissions([verb, person], known)).toEqual([{ tags: [0, 1], verb: '書く', cases: ['ヲ'] }])
      expect(detectOmissions([verb, tag(-1, '人', '')], known)).toEqual([{ tags: [0, 1], verb: '書く', cases: ['ヲ'] }])
    })
  })

  it('受身の動詞ではニ格を必要な格から外し、ノ格で続く名詞も被修飾名詞としてたどる', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。受身の動詞のニ格を求めず、「の」で続く次の名詞が埋める格も除くことを確認します。')
    const frames = { '書く/かく+れる/れる': { '書く/かく+れる/れる:動1': frame({ ガ: ['2:100'], ニ: ['3:100'] }) } }
    const tags = [
      tag(1, '書かれた', '<係:連格><用言:動><格解析結果:書く/かく+れる/れる:動1:ガ/U/-/-/-/-;ニ/U/-/-/-/->'),
      tag(2, '計画の', `<係:ノ格>${normalized('計画/けいかく')}`),
      tag(-1, '文書', normalized('文書/ぶんしょ')),
    ]
    const ids = { '計画/けいかく': ['9'], '文書/ぶんしょ': ['2'] }
    stepSync('省略が無いことを比べる', () => {
      expect(detectOmissions(tags, caseFrames(frames, ids))).toEqual([])
    })
  })

  it('連体修飾でない動詞と、係り先が前にある動詞と、格解析結果の無い動詞は対象にしない', async () => {
    await explains('連体修飾節の項の省略を求める `detectOmissions` のテストです。連体修飾でない基本句と、被修飾名詞を特定できない基本句を、対象から除くことを確認します。')
    const frames = caseFrames(WRITE, {})
    const tags = [
      tag(1, '書く', '<係:連用><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/->'),
      tag(0, '書く', '<係:連格><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/->'),
      tag(3, '書く', '<係:連格><用言:動>'),
      tag(9, '書く', '<係:連格><用言:動><格解析結果:書く/かく:動1:ガ/U/-/-/-/->'),
    ]
    stepSync('省略が無いことを比べる', () => {
      expect(detectOmissions(tags, frames)).toEqual([])
    })
  })
})
