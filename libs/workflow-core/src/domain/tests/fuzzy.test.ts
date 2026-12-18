import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { closeMatches } from '../fuzzy.js'

const ROOT_OPTIONS = ['--version', '--repo', '--show-repo', '--install-completion', '--show-completion', '--help']
const ROOT_COMMANDS = ['project', 'board', 'issue', 'session', 'pr', 'release', 'tracker', 'worktree', 'branch']
const ISSUE_COMMANDS = ['read', 'reopen', 'create', 'comment', 'quick']

// 期待結果は Python の difflib.get_close_matches(word, possibilities) の実出力
describe('closeMatches', () => {
  it('入力に近い候補を、近い順に最大 3 件返す', async () => {
    await explains('打ち間違えたコマンド名やオプション名に近い候補を返す、`closeMatches` のテストです。候補が 4 件以上ある場合でも、近い順に最大 3 件までを返すことを確認します。')
    const inputs = givenStepSync('打ち間違えた 3 つの入力と、それぞれの候補の一覧がある', () => [
      { word: '--show-rep', possibilities: ROOT_OPTIONS },
      { word: 'reed', possibilities: ISSUE_COMMANDS },
      { word: 'rea', possibilities: ISSUE_COMMANDS },
    ])
    const results = whenStepSync('それぞれの入力に近い候補を求める', () => inputs.map(input => closeMatches(input.word, input.possibilities)))
    thenStepSync('近い順に最大 3 件の候補を返す', () => {
      expect(results[0]).toEqual(['--show-repo', '--repo', '--help'])
      expect(results[1]).toEqual(['read', 'reopen', 'create'])
      expect(results[2]).toEqual(['read', 'create'])
    })
  })

  it('類似度が 0.6 に届かない候補は返さない', async () => {
    await explains('打ち間違えたコマンド名やオプション名に近い候補を返す、`closeMatches` のテストです。類似度が 0.6 に届かない候補は結果に含まれず、該当する候補がなければ空の配列を返すことを確認します。')
    const inputs = givenStepSync('打ち間違えた 3 つの入力と、それぞれの候補の一覧がある', () => [
      { word: 'isue', possibilities: ROOT_COMMANDS },
      { word: 'xyz', possibilities: ROOT_COMMANDS },
      { word: '--jso', possibilities: ['--json', '--comment-limit', '--help'] },
    ])
    const results = whenStepSync('それぞれの入力に近い候補を求める', () => inputs.map(input => closeMatches(input.word, input.possibilities)))
    thenStepSync('類似度が 0.6 以上の候補だけを返し、無ければ空の配列を返す', () => {
      expect(results[0]).toEqual(['issue'])
      expect(results[1]).toEqual([])
      expect(results[2]).toEqual(['--json'])
    })
  })

  it('入力か候補が空の場合でも、例外を発生させず結果を返す', async () => {
    await explains('打ち間違えたコマンド名やオプション名に近い候補を返す、`closeMatches` のテストです。入力が空文字の場合と、候補が空の配列の場合のどちらでも、例外が発生せずに結果を返すことを確認します。')
    const inputs = givenStepSync('空の入力と空文字の候補の組、入力 a と空の候補の組がある', () => [
      { word: '', possibilities: [''] },
      { word: 'a', possibilities: new Array<string>() },
    ])
    const results = whenStepSync('それぞれの入力に近い候補を求める', () => inputs.map(input => closeMatches(input.word, input.possibilities)))
    thenStepSync('例外を発生させず、結果を返す', () => {
      expect(results[0]).toEqual([''])
      expect(results[1]).toEqual([])
    })
  })

  it('類似度が同じ場合は、文字列として大きい候補を先に返す', async () => {
    await explains('打ち間違えたコマンド名やオプション名に近い候補を返す、`closeMatches` のテストです。類似度の等しい候補が複数ある場合に、文字列として大きい候補から順に並ぶことを確認します。')
    const possibilities = givenStepSync('入力 abcd と、類似度が同じ 4 つの候補がある', () => ['abce', 'abcf', 'abcg', 'abch'])
    const result = whenStepSync('入力に近い候補を求める', () => closeMatches('abcd', possibilities))
    thenStepSync('文字列として大きい候補から順に返す', () => {
      expect(result).toEqual(['abch', 'abcg', 'abcf'])
    })
  })
})
