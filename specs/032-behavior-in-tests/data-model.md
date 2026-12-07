# Data Model: 振る舞いをテストだけで記述し、利用者と合意したシナリオのテストから実装する

この Epic で扱うのは、テストのファイルと、リポに commit する記録のファイルだけで、データベースは使用しない。ここでは、それぞれの単位・配置・保持する値を記載する。

## 単位と配置

| 名前 | 単位 | 配置 | 担当者 |
|---|---|---|---|
| シナリオ | 1 つの振る舞いの具体例（前提・操作・結果） | 合意の前は返信の案、合意の後はシナリオのテストだけ | 実装者が案を作成し、利用者が合意する |
| シナリオのテスト | `it`・`def test_`・`@test` の 1 件 | 各 project の今のテストのファイル | 実装者 |
| CUJ のテスト | 1 ファイルに 1 件のシナリオ | `<プラグインの tests>/cuj/<名前>.cuj.test.ts` | 実装者 |
| eval のケース | 1 ディレクトリに 1 件 | `<プラグインの tests>/evals/<ケース>/prompt.md`・`graders/*.md` | 実装者 |
| 手動の試験項目 | 1 ファイルに 1 項目 | `<プラグインの tests>/manual/<項目>.md` | 実装者 |
| CUJ のテストと eval の実行の記録 | シナリオ 1 件につき 1 ファイル。実行のたびに上書きする | `<プラグインの tests>/cuj/runs/<名前>.json`・`<プラグインの tests>/evals/runs/<ケース>.json` | `libs/scenario-runs` の `record` |
| 手動テストの記録 | 試験項目とリリースの組ごとに 1 ファイル | `<プラグインの tests>/manual/runs/<項目>/<版>.json` と、同じディレクトリのスクリーンショット | リリースの担当者の確認の結果を、`libs/scenario-runs` の `manual record` で作成する |

`<プラグインの tests>` は、pecot-workflow・pecot-visual・pecot-tools では `plugins/<名前>/cli/tests`、pecot-coordinator では `plugins/pecot-coordinator/tests` とする。

## シナリオのテスト

| 部分 | 書き方 | 出典 |
|---|---|---|
| 題 | 今の規約のまま、「どのとき、どうするか」の 1 文 | `.claude/rules/test-conventions.md` |
| 説明 | 今の規約のまま、1〜2 文 | 同上 |
| Given | 名前が `Given: ` で始まる step。1 つ以上 | [contracts/scenario-format.md](contracts/scenario-format.md) |
| When | 名前が `When: ` で始まる step。1 つ以上 | 同上 |
| Then | 名前が `Then: ` で始まる step。1 つ以上 | 同上 |

- 3 つの部分は Given・When・Then の順に並べる。同じ種類の step を続けて複数配置できる
- 操作の無い純粋な関数のテストでも、関数の呼び出しを When の step に配置する

## CUJ のテスト

シナリオのテストの書式に、次の決まりを加える。

| 部分 | 内容 |
|---|---|
| 題 | 利用者が観測する結果を含む 1 文 |
| Given | 誰が（利用者かエージェントか、どの環境か）と、流す先（手元か検証用のリポ）。検証用のリポとボードを用意する処理 |
| When | 起点（スキルの起動・MCP のツールの呼び出し・hook の発火・利用者が打つコマンド）。子のセッションに入力する依頼の文はここにだけ記述する |
| Then | 観測結果。子のセッションの `stream-json` の出力と、検証用のリポとボードの状態で確かめる |

## eval のケース

`claude plugin eval init` の形に従う。前提・操作・結果は次のように対応させる。

| 部分 | 配置 |
|---|---|
| Given | `prompt.md` の frontmatter と scaffold |
| When | `prompt.md` の本文 |
| Then | `graders/*.md` |

## 実行の記録

CUJ のテストと eval の実行の記録は次の JSON にする。

```json
{
  "schema": 1,
  "kind": "cuj",
  "scenario": "plugins/pecot-workflow/cli/tests/cuj/w-quick-creates-issue.cuj.test.ts",
  "result": "passed",
  "commit": "1618d5c0000000000000000000000000000000000",
  "executed_at": "2026-12-07T10:00:00+09:00",
  "read_files": {
    "known": true,
    "files": [
      { "path": "plugins/pecot-workflow/skills/w-quick/SKILL.md", "blob": "9a1b..." }
    ]
  },
  "eval": null
}
```

| 欄 | 中身 |
|---|---|
| `schema` | 記録の形の版。今は 1 |
| `kind` | `cuj` か `eval` |
| `scenario` | CUJ のテストのファイルか、eval のケースのディレクトリの、リポのルートからのパス |
| `result` | `passed` か `failed`。eval では、通過率が閾値以上なら `passed` |
| `commit` | 実行したコミットの SHA。作業ツリーに commit していない変更がある状態では実行を中止する |
| `executed_at` | 実行を開始した日時（ISO 8601） |
| `read_files.known` | 読み込まれたファイルを求められたか。`false` のとき `files` は空で、毎回再実行の対象にする（FR-029） |
| `read_files.files` | 読み込まれたファイルのパスと、実行したコミットでの blob の SHA。パスの順に並べる |
| `eval` | eval のときだけ値を持つ。下の表 |

`eval` の欄は次の値を持つ。値は `claude plugin eval --json` の出力から写す。

| 欄 | 中身 |
|---|---|
| `runs` | 実行の回数 |
| `pass_rate` | 通過率（0〜1） |
| `threshold` | 通過の閾値 |
| `without_plugin_pass_rate` | プラグインを読み込まない実行の通過率（FR-024） |
| `previous_pass_rate` | 上書きの前の記録の `pass_rate`。前の記録が無ければ `null`（FR-025） |

### 読み込まれたファイルの求め方

| 取得元 | 記録するファイル |
|---|---|
| 起動のとき | プラグインの manifest（`.claude-plugin/plugin.json`）と、すべての `SKILL.md` |
| `Read` の tool の呼び出し | 呼び出しの `file_path` のうち、作業ツリーのプラグインの写しの中にあるもの。写しのパスをリポのパスに戻して記録する |
| `Skill` の tool の呼び出し | 呼び出したスキルのディレクトリの下のすべてのファイル |
| MCP のツールの呼び出し | そのサーバの `cli/src/` の下のすべてのファイル |

## 手動の試験項目

Markdown の 1 ファイルに、次の節を記述する。

| 節 | 中身 |
|---|---|
| 題（`#`） | 確認する振る舞いの 1 文 |
| Given | 確認の前の状態と、用意する物 |
| When | 確認する人の操作の手順 |
| Then | 合格の基準。画面で読める観測結果で記述する |
| スクリーンショット | 撮影する画面の範囲 |

## 手動テストの記録

```json
{
  "schema": 1,
  "item": "plugins/pecot-visual/cli/tests/manual/slide-pptx-layout.md",
  "version": "4.2.0",
  "result": "passed",
  "checked_by": "kouhei0831",
  "checked_at": "2026-12-10T15:00:00+09:00",
  "evidence": ["1.png", "2.png"],
  "note": ""
}
```

| 欄 | 中身 |
|---|---|
| `item` | 手動の試験項目のファイルの、リポのルートからのパス |
| `version` | 確認したリリースの版（そのプラグインの次の版） |
| `result` | `passed` か `failed` |
| `checked_by` | 確認した人の GitHub のログイン名 |
| `checked_at` | 確認した日時（ISO 8601） |
| `evidence` | 記録と同じディレクトリのスクリーンショットのファイル名。1 つ以上 |
| `note` | 不合格の理由などの補足。無ければ空の文字列 |

リリース版のテストレポートを作成するとき、記録を Allure の結果のファイル（`*-result.json`）に変換する。CUJ のテストと eval の記録も同じく変換する。試験項目の Given・When・Then を 3 つの step にし、スクリーンショットを Then の step の添付にする。

## 状態の移り変わり

| 対象 | トリガー | 変更後の状態 |
|---|---|---|
| シナリオ | 利用者が合意のカードで合意する | シナリオのテストとして commit する。返信の案はその後に更新しない |
| シナリオのテスト | 最初の commit（実装の前） | 失敗する。失敗の記録を PR の Verified に記載する |
| シナリオのテスト | 実装の commit | パスする。パスの記録を PR の Verified に記載する |
| CUJ のテストと eval の記録 | 読み込まれたファイルのどれかの blob の SHA が今のコミットと違う | 再実行の対象になる（FR-028） |
| eval の記録 | リリースの前 | ファイルの比較に関わらず再実行の対象になる（FR-030） |
| 手動の試験項目 | 前回のリリースのタグの後に記録が無い | release.yml の dry-run に表示される（FR-033） |
