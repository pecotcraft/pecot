---
template: "pecot-template://comment/plan"
owner: ""
repo: ""
issue_number: null
comment_id: null
---

<!--
読者: 承認者（Issue で、折りたたみの外を読んで判断する）と、次のセッションの実装者（折りたたみを開いて着手する）。末尾の「例:」の形で書く。

書き方:
- Files は、外に触る代表ファイルを並べ、`<details>` の中にファイルごとのどう触るかを詳しく書く
- Files の `<details>` の先頭に作業単位の表（実装者・モデル・担当）を書く。実装者は `w-implementer-1` から順に名付け、main が自分で直すなら `main` と書き、その行のモデルは `—` にする。モデルの基準は w-help スキルの参照「エージェントのモデル」（pecot-w の `skills/w-help/references/agent-models.md`）
- Files の作業単位の表の先頭の行は、シナリオのテストの作成にする。実装より前に commit する旨を担当に書く
- 作業単位を委譲するかは、w-help スキルの参照「サブエージェントの使い方」（pecot-w の `skills/w-help/references/subagent-usage.md`）の「実装と修正を委譲する条件」で決める。当たらない単位の実装者は `main` にする
- 利用者の判断が要る点は、利用者に聞いて決めてから書く。決まっていない点を計画に残さない
- セッションの git の決まりが push 先のブランチを決めているときは、Notes に push するブランチ（Issue に紐づくブランチ）を書く。計画の承認が、その push の許可になる
- Claude Code の plan mode の標準 5 項目は、Context・Approach（推奨方針）・Files（主要ファイルと再利用する既存関数）・Verification（検証）に書く
- Scenarios には、合意したシナリオを Gherkin の記法（Scenario と Given・When・Then）で書く。シナリオは次の 3 種類で、見出しの括弧に種類を書く
  - CUJ: Feature と Scenario を書く。Given に誰が・流す先を、When に起点と入力を、Then に観測結果を書く。見出しの括弧に「CUJ」と、テストのファイルを書く。CUJ のテストの仕組みが無いリポでは、利用者のリポのテストの道具で起点の操作を実行するテストを記載する
  - CUJ でないシナリオ: 見出しの括弧に自動テストの層を、続けてテストのファイルを書く。テストでは、Scenario の題をテストの題にし、Given・When・Then を step に写す
  - eval: When にスキルへの依頼の文を、Then に採点の基準を書く。見出しの括弧に「eval」と、ケースのディレクトリと通過の閾値を書く
- 発見を省いた Issue は、Scenarios に「なし」と省いた理由を書く。Verification には、今のテストがパスし続けることを確かめるコマンドを書く
- Verification は、テストの commit と失敗の確認・実装・パスの確認の 3 段で書く。各段で打つコマンドと、PR の Verified に載せる出力を書く。今の振る舞いを保つシナリオは、テストの commit の段で失敗の代わりにパスを確かめる。合格の基準は Scenarios の Then に書き、Verification には重ねて書かない

CUJ = 利用者（人またはエージェント）が製品の起点から始め、利用者が観測する結果で終わる操作フロー。
起点はスキル起動・MCP ツール呼出・実ツール発火による hook・利用者が打つ CLI コマンドのいずれか。
同じコマンドでも、利用者が成果を得るために打つなら CUJ で、実装者が変更の健全性を確かめるために打つなら CUJ ではない。
起点のコマンドに付ける `--dry-run` は副作用を防ぐ手段なので、利用者が打つ形なら起点に含む。
CUJ ごとに「誰が・起点・観測結果」の 3 要素を必須とし、いずれかを書けない項目を CUJ と呼ばない。
テストランナー実行（run-tests.sh / pytest / vitest）・ベースライン計測・健全性確認のための dry-run は CUJ にしない。
CUJ のテストでは、テストランナーが起点を起動する。テストランナーの実行は起点ではない。
スクリプトや hook の直接実行（`echo '{}' | bash hook.sh`）も同じく CUJ にしない。
CUJ ごとに「流す先」を書く。外へ書き込む CUJ は、プロジェクトの指示にある検証用の場所を書き、指示に無ければ作業中のリポを書く。外へ書き込まない CUJ は「手元」と書く。
外へ書き込むとは、Issue・PR・ブランチ・ボード・リリースなど、リポの外から見えるものを作成・変更することを指す。

例:

## Plan

`mytool export --format csv` で、表計算ソフトで開ける CSV を書き出せるようにする。

### Context

`mytool export` は JSON しか書き出せない。表計算ソフトで開くには、利用者が JSON を自分で CSV に変換している。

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
Feature: mytool export

  Scenario: --format を省くと、今までどおり JSON を書き出す
    Given 利用者が devcontainer の端末で mytool を使っている
    And 流す先は手元である
    And 変更前のブランチで書き出した JSON がある
    When 利用者が次のコマンドを打つ
      """
      mytool export > out.json
      """
    Then out.json が変更前の JSON と同じ内容になる
```

</details>

### Approach

書き出しの入口に形式の選択を足し、形式ごとの書き手に処理を渡す。

<details>
<summary align="right">詳細はこちら</summary>

- シナリオ 1 は CSV の書き手の追加で、シナリオ 2 は入口の形式の検査でパスさせる。シナリオ 3 は JSON の書き手を移した後も今の出力を保つことでパスさせる
- 書き手は形式ごとに 1 ファイルにする。JSON の書き手も同じ形に移し、入口は形式の名前で書き手を選ぶだけにする
- CSV は標準ライブラリの `csv` モジュールで書く。カンマ・改行・ダブルクォートのエスケープを自前で書かない
- 列の順は `mytool list` の表示と同じにする。設定で列の順を変える案は採らない（利用者が 2 つの順を覚えることになる）

</details>

### Files

- `tests/cuj/export-csv.feature`（新規）
- `tests/cuj/export-default-json.feature`（新規）
- `tests/test_export.py`
- `src/export.py`
- `src/writers/csv.py`（新規）
- `src/writers/json.py`（新規）

<details>
<summary align="right">詳細はこちら</summary>

作業単位

| 実装者 | モデル | 担当 |
|---|---|---|
| main | — | シナリオ 1〜3 のテスト（実装の前に commit する） |
| main | — | `src/` の 3 ファイル（独立した作業が 3 つに届かず、読むファイルも少ないので、委譲しない） |

- `src/export.py`
  - `--format` の引数を足す。値は `json`（既定）と `csv`
  - それ以外の値は「csv か json を指定してください」で止める
  - 書き出しの処理を、選んだ形式の書き手に渡す
- `src/writers/csv.py`（新規）
  - `write_csv(rows, columns, out)` を足す。`columns` は `mytool list` と同じ `LIST_COLUMNS` を使う
- `src/writers/json.py`（新規）
  - `src/export.py` の JSON を書き出す処理を、出力を変えずに `write_json(rows, out)` として移す

</details>

### Notes

Issue の Acceptance にある「表計算ソフトで開ける」は、CSV の中身を読んで確かめる。

<details>
<summary align="right">詳細はこちら</summary>

- 表計算ソフトは devcontainer に入っていない。表計算ソフトが読む形（RFC 4180）になっているかを、書き出したファイルを Python の `csv` モジュールで読み戻して確かめる

</details>

## PECOT-Workflow

シナリオのテスト 3 件を先に commit してシナリオ 1・2 の失敗を確かめ、実装の後に 3 件のパスを確かめる。

### Verification

テストの commit・実装・パスの確認の順に進め、失敗とパスの出力を PR の Verified に載せる。

<details>
<summary align="right">詳細はこちら</summary>

1. テストの commit — シナリオ 1〜3 のテストを commit し、`pytest tests/test_export.py` と CUJ のテストの実行のコマンドで、シナリオ 1・2 の失敗と、今の振る舞いを保つシナリオ 3 のパスを確かめる
2. 実装 — Files の作業単位の順に実装する
3. パスの確認 — 1 と同じコマンドで、3 件のパスを確かめる

</details>
-->

## Plan

<変更する振る舞いの要約。利用者が何をすると、何が観測できるようになるか>

### Context

<なぜこの変更が要るか。何が起きていて、何を目指すか>

### Scenarios

<合意したシナリオの数と要約。発見を省いた Issue は「なし」と、省いた理由>

<details>
<summary align="right">詳細はこちら</summary>

<シナリオごとの見出しの行と、Gherkin の Scenario と Given・When・Then。見出しの行は `シナリオ N（CUJ）。<テストのファイル>`・`シナリオ N（自動テスト、<層>）。<テストのファイル>`・`シナリオ N（eval）。<ケースのディレクトリと通過の閾値>` のどれか>

</details>

### Approach

<シナリオのテストをパスさせる方針の要約>

<details>
<summary align="right">詳細はこちら</summary>

<どの変更でどのシナリオをパスさせるか。方針の詳細と理由。採らなかった案があれば、その理由>

</details>

### Files

<触る代表ファイル。テストのファイルを先頭に並べる>

<details>
<summary align="right">詳細はこちら</summary>

作業単位

| 実装者 | モデル | 担当 |
|---|---|---|
| main | — | <シナリオのテストの作成（実装の前に commit する）> |
| <w-implementer-1 / main> | <sonnet / opus / —> | <担当ファイルと、そのモデルを選んだ理由> |

<ファイルごとに、どう触るか。再利用する既存の関数があれば、その名前>

</details>

### Notes

<他の見出しに収まらないが読者に要ることの要約。無ければ「なし」>

<details>
<summary align="right">詳細はこちら</summary>

<Issue の記述と変える点、利用者に聞いて決めた点（`- Q: <質問> → A: <答え>`）、前提にした事実と、その根拠>

</details>

## PECOT-Workflow

<テストファーストの順序の要約>

### Verification

<テストの commit・実装・パスの確認の順の要約>

<details>
<summary align="right">詳細はこちら</summary>

1. テストの commit — <テストを commit し、失敗を確かめるコマンド。PR の Verified に載せる失敗の出力>
2. 実装 — <Files の作業単位の順に実装する旨>
3. パスの確認 — <パスを確かめるコマンド。PR の Verified に載せるパスの出力>

</details>
