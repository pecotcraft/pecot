# 配布する手順とテンプレートの変更

利用者に配布する変更は発見とテストファーストの手順だけにする（FR-034）。CUJ のテストの仕組み・eval・実行の記録は、利用者のリポに無い前提で記載する。

## w-active と w-quick の流れ

| 位置 | 追加する Step | 中身 |
|---|---|---|
| 調査の後 | 発見 | 利用者が観測する振る舞いを変更する Issue で、シナリオの案を Gherkin の記法（Scenario と Given・When・Then）で返信に記載し、合意の決定のカードを表示する。案は正常の例を 1 つ以上と、境界か失敗の例を 1 つ以上含む。合意を得るまで計画を投稿しない（FR-006〜FR-008） |
| 調査の後 | 発見の省略 | 振る舞いを変更しない Issue（リファクタリング・依存の更新など）では、発見を省き、省いた理由を計画の Scenarios の節に記載する（FR-009） |
| 実装の最初 | テストの commit | 合意したシナリオを記述したテストを、実装より前の commit にする。テストを実行して失敗を確かめ、失敗の出力を PR の Verified に記載するために残す（FR-013） |
| 実装の後 | パスの確認 | 同じテストを実行してパスを確かめ、出力を PR の Verified に記載する（FR-014） |

- 計画の承認のカードは今の定型のまま変えない。シナリオの合意のカードは計画の承認のカードより前に、別の問いとして表示する
- 発見の手順の詳細は `plugins/pecot-workflow/skills/w-help/references/plan-clarify.md` に記載し、SKILL.md には大枠の Step だけを記載する
- シナリオごとのテストの選び方（eval・CUJ・いちばん低い層の自動テストの順）も plan-clarify.md に記載する。決まりは [data-model.md](../data-model.md) の「シナリオごとのテストの選び方」

## 計画のテンプレート（`cli/templates/comment/plan.md`）

計画全体を、合意した振る舞い（シナリオ）から始まり、シナリオのテストを失敗させてからパスさせる順に読める形に変更する（FR-010・FR-012・FR-013）。

| 見出し | 今 | 変更後 |
|---|---|---|
| `## Plan` の要約 | タスクの要約 | 変更する振る舞いの要約。利用者が何をすると、何が観測できるようになるかの 1 文 |
| `### Context` | 変更の理由 | 変えない |
| `### Scenarios`（新規） | — | 合意したシナリオ。Context の直後に置く。外に数と要約、`<details>` にシナリオごとの Given・When・Then、自動テスト（層）か eval か、テストのファイル |
| `### Approach` | 方針 | シナリオのテストをパスさせる方針。`<details>` に、どの変更でどのシナリオをパスさせるかを書く |
| `### Files` | 触るファイル | テストのファイルを先頭に並べる。作業単位の表の先頭の行を、シナリオのテストの作成（実装の前に commit する）にする |
| `### Notes` | 補足 | 変えない |
| `## PECOT-Workflow` の要約 | 検証方法の要約 | テストファーストの順序の要約 |
| `### Verification`（`### E2E` を置き換える） | CUJ の手順と合格基準 | テストファーストの 3 段。テストの commit と失敗の確認、実装、パスの確認。各段で打つコマンドと、PR の Verified に載せる出力を書く |

- `## Plan` と `## PECOT-Workflow` の 2 つの見出しは変えない。w-review・w-handoff・c-start が、この 2 つの見出しで計画のコメントを見分けるため
- `### Verification` は、Claude Code の plan mode の標準の項目（変更を end-to-end で確かめる方法）に当たる。今の `### E2E` もこの項目に当たるので、名前を標準の項目に合わせる。合格の基準は Scenarios の Then に移し、Verification には重ねて書かない
- テンプレートの書き方のコメントにある CUJ の定義と流す先の決まりは残し、Scenarios の CUJ の行の説明にする
- 書き方のコメントの「例:」も、次の形で書き直す

~~~markdown
## Plan

`mytool export --format csv` で、表計算ソフトで開ける CSV を書き出せるようにする。

### Context

<変えない>

### Scenarios

合意したシナリオは 3 つ。CSV の書き出し・不正な形式の名前・既定の JSON を確かめる。

<details>
<summary align="right">詳細はこちら</summary>

シナリオ 1（CUJ）。`tests/cuj/export-csv.feature` に、この Scenario をそのまま記述する

```gherkin
Feature: mytool export

  Scenario: CSV を指定すると、カンマと改行を含む値を 1 つのセルに書き出す
    Given 利用者が devcontainer の端末で mytool を使っている
    And 流す先は手元である
    And カンマと改行を含む値を持つ行がある
    When 利用者が次のコマンドを打つ
      """
      mytool export --format csv > out.csv
      """
    Then out.csv の 1 行目が mytool list と同じ列の見出しになる
    And カンマと改行を含む値が 1 つのセルに戻る
```

シナリオ 2（自動テスト、unit）。`tests/test_export.py` に、この Scenario の題をテストの題にし、Given・When・Then を step にして記述する

```gherkin
Scenario: 不正な形式の名前を指定すると、書き出さずに止まる
  Given 行が 1 つ以上ある
  When export を形式 xml で呼び出す
  Then 「csv か json を指定してください」で止まり、ファイルを書かない
```

シナリオ 3（CUJ）。`tests/cuj/export-default-json.feature`

```gherkin
<同じ形>
```

</details>

### Approach

書き出しの入口に形式の選択を足し、形式ごとの書き手に処理を渡す。

<details>
<summary align="right">詳細はこちら</summary>

- シナリオ 1 は CSV の書き手の追加で、シナリオ 2 は入口の形式の検査でパスさせる。シナリオ 3 は JSON の書き手を移した後も今の出力を保つことでパスさせる
- <方針の詳細と理由>

</details>

### Files

- `tests/cuj/export-csv.feature`（新規）
- `tests/cuj/export-default-json.feature`（新規）
- `tests/test_export.py`
- `src/export.py`
- `src/writers/csv.py`（新規）

<details>
<summary align="right">詳細はこちら</summary>

作業単位

| 実装者 | モデル | 担当 |
|---|---|---|
| main | — | シナリオ 1〜3 のテスト（実装の前に commit する） |
| main | — | `src/` の 3 ファイル |

</details>

## PECOT-Workflow

シナリオのテスト 3 件を先に commit して失敗を確かめ、実装の後に 3 件のパスを確かめる。

### Verification

テストの commit・実装・パスの確認の順に進め、失敗とパスの出力を PR の Verified に載せる。

<details>
<summary align="right">詳細はこちら</summary>

1. テストの commit — シナリオ 1〜3 のテストを commit し、`pytest tests/test_export.py` と CUJ のテストの実行のコマンドで、3 件の失敗を確かめる
2. 実装 — Files の作業単位の順に実装する
3. パスの確認 — 1 と同じコマンドで、3 件のパスを確かめる

</details>
~~~

シナリオは、どれも Gherkin の記法（Scenario と Given・When・Then）で書く。発見で利用者と合意する案も同じ記法にする。

| シナリオ | Scenarios に書くもの |
|---|---|
| CUJ | Feature と Scenario。誰が・流す先を Given に、起点と入力を When とその doc string に、観測結果を Then に書く。合意した Scenario を、そのまま `.feature` のテストにする。見出しの括弧に「CUJ」と、`.feature` のファイルを書く。CUJ のテストの仕組みが無いリポでは、`.feature` の代わりに、利用者のリポのテストの道具で起点の操作を実行するテストを記載する |
| CUJ でないシナリオ | Scenario。見出しの括弧に自動テストの層を、続けてテストのファイルを書く。テストでは、Scenario の題をテストの題にし、Given・When・Then を step に写す |
| eval | Scenario。When にスキルへの依頼の文を、Then に採点の基準を書く。見出しの括弧に「eval」と、ケースのディレクトリと通過の閾値を書く |

- 発見を省いた Issue では、Scenarios に「なし」と省いた理由を記載する。Verification には、今のテストがパスし続けることを確かめるコマンドを書く

## PR のテンプレート（`cli/templates/pr/create.md`）

Verified の先頭に、シナリオごとの節を配置する（FR-014）。

~~~markdown
### シナリオ 1 — CSV で書き出したファイルが表計算ソフトで開ける

- テスト — `tests/test_export.py` の「CSV を指定すると、カンマを含む値を 1 つのセルに書き出す」
- 失敗の記録 — <テストの commit の SHA> で 1 件失敗

  ```console
  $ pytest tests/test_export.py -k csv
  FAILED ... unknown option: --format
  ```

- パスの記録 — <PR の先頭の SHA> で 1 件パス

  ```console
  $ pytest tests/test_export.py -k csv
  1 passed
  ```
~~~

- 今の「CUJ n」の節は、CUJ を記述する e2e の自動テストのシナリオの節にまとめる。CUJ のテストの実行の結果も失敗とパスの記録として記載する
- 振る舞いを変更しない PR では、シナリオの節を配置せず、計画に記載した省いた理由を 1 行で記載する

## cuj-run.md

`plugins/pecot-workflow/skills/w-help/references/cuj-run.md` は、CUJ を計画の手順から実行する形から、計画の Scenarios の CUJ を、利用者のリポのテストの道具で起点から実行する形に変更する。このリポの `test-cuj` の仕組みは前提にしない（FR-034）。
プラグインの写し方と evidence の残し方の節は残す。
