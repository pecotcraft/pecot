---
paths:
  - "**/*.test.ts"
  - "libs/repo/nx-release/tests/*.test.mjs"
  - "**/test_*.py"
  - "**/*.bats"
---

# テストの step と Given・When・Then

テストの本体を、名前の付いた Allure の step に分けます。テストレポートで、落ちたテストがどの操作で落ちたか、通ったテストがどの手順を通ったかを読むためです。
`.feature` に記述しないテスト（vitest・pytest・bats）が従います。`.feature` の書き方は `.claude/rules/test-features.md` にあります。

## step

- vitest は `step`・`stepSync`（`libs/repo/living-docs/src/vitest/step.ts`）、pytest は `with allure.step("…"):` で書く
- 名前は「何を・どうする」の日本語にする（例: 「git のリポを用意する」「標準出力を比べる」）
- 名前に、実行ごとに変わる値（一時のパス・時刻）を入れない
- 操作（準備・動かす・呼ぶ）と確かめは、分けられるなら別の step にする。1 行のテストは 1 つの step でよい
- `expect`・`assert` は、確かめの step の中に置く
- テストが共通で呼ぶ関数は、関数の中に step を持つ。
  例: `libs/repo/ci/src/test_report/pytest/pecot_fixtures.py` の `run_script`・`git`
- pytest の fixture の中で呼んだ step は、レポートの「セットアップ」に出て、テストの step に数えない。テストの本体にも step を書く
- vitest の `beforeAll`・`beforeEach` の中では step を呼ばない。allure-vitest はそこで呼んだ step をテストの step に数え、`beforeAll` ならすべてのテストに写る
- Allure の runtime を差し替えて確かめるテストでは、差し替えの間の step が本物の reporter に届かない。step は差し替えの外で書く
- 名前の付いた step を持たない passed のテストがあると、テストスイートの最後で step gate が落とす
  - step gate は `libs/repo/ci/src/test_report/step-gate.sh`
  - 名前が `expect(` で始まる step は数えない
- step gate の無いテストスイートは、テストに step を書き終えたら、コマンドの最後に step gate を足す

## Given・When・Then

テストの本体のいちばん外の step を、Given・When・Then の 3 種類に分けます。利用者と合意したシナリオを、テストとテストレポートでそのまま読めるようにするためです。
step の名前の先頭の目印（`Given:` など）は、このリポ独自の決まりです。Allure・vitest・pytest・bats のどれにも、標準の目印はありません。

- 次の補助で書く。補助が名前の先頭に目印を付けるので、補助に渡す名前には目印を含めない

  | テスト | 補助 |
  |---|---|
  | vitest | `libs/repo/living-docs/src/vitest/step.ts` の `givenStep`・`whenStep`・`thenStep`。同期の版は `givenStepSync` など |
  | pytest | `libs/repo/ci/src/test_report/pytest/scenario.py` の `given_step`・`when_step`・`then_step`（`from scenario import given_step`） |
  | bats | `libs/repo/ci/src/test_report/bats/pecot-bats/load.bash` の `given_step`・`when_step`・`then_step`。呼んだ所から、次の目印かテストの終わりまでが 1 つの step になる |

- 3 種類の step を 1 つ以上ずつ、Given・When・Then の順に置く。同じ種類の step は続けて置いてよい
- Then の後に When を置くテストは、2 つのテストに分ける
- 目印の付いた step の中に、`step`・`stepSync`・`allure.step` の step を入れ子にできる。入れ子の step には目印を付けない
- 目印の後の文は、題と同じく、コードの中の名前を知らなくても読める日本語にする
- 本体が同じファイルの関数を呼ぶだけのテスト（表を回すテストの共通の関数など）は、その関数の中で補助を呼ぶ。ほかのファイルの関数の中の補助は、lint と hook が読めずに止める
- 例外を確かめる vitest のテストは、When で `outcomeOf`・`settledOf` を使い、結果か例外を値として受ける。Then で `replay`・`replayAsync` に渡し、今の matcher で確かめる（`libs/repo/living-docs/src/vitest/outcome.ts`）
- 新しい project は、eslint の設定で `scenarioStepsConfig` を読み込む

```ts
it('Ready の Issue が 2 件あると、判定をボードの順に並べて返す', async () => {
  await explains('issue_judge の判定の並びのテストです。Ready の Issue が複数ある場合に、ボードの順に返すことを確認します。')
  const board = await givenStep('ボードに Ready の Issue が 2 件ある', () => makeBoard([12, 7]))
  const result = await whenStep('issue_judge を呼び出す', () => issueJudge(board))
  await thenStep('2 件の判定をボードの順に返す', () => {
    expect(result.issues.map((issue) => issue.number)).toEqual([12, 7])
  })
})
```
