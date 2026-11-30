# Quickstart: ラベルを契機にした自動処理の確かめ方

実装の後に、spec の User Story ごとに動かして確かめる手順を並べる。
コマンドの入出力は [contracts/cli-commands.md](contracts/cli-commands.md)、雛形は [contracts/workflow-template.md](contracts/workflow-template.md)、スキルの手順は [contracts/skill-flow.md](contracts/skill-flow.md) にある。

## 前提

- 確かめる導入先は、検証用のリポ（`pecotcraft/pecot-sandbox`）だ。通った後に、このリポ（`pecotcraft/pecot`）へ導入する。このリポの Issue を自動処理で進めて、ターン・時間・回数の既定値を直す作業は、導入の後の試行だ
- 利用者が画面で行う準備が 3 つある
  - GitHub App を作り、使うリポにインストールする。権限は [research.md](research.md) の R2 の表
  - 変数 `PECOT_AGENT_APP_CLIENT_ID` と、secret `PECOT_AGENT_APP_PRIVATE_KEY`・`CLAUDE_CODE_OAUTH_TOKEN` を登録する。トークンの代わりに、変数 `PECOT_AGENT_ANTHROPIC_*` の 4 つでもよい
  - ボードの既定の自動化が有効なことを確かめる
- 起動ラベルは、w-onboarding の導入の Step で作る。CI のワークフローの名前は、雛形の印の囲みに書く
- App は、使うリポだけに入れる。変数と secret は、リポか organization の単位で登録する
- 別のアカウントは使わない。起動するかは操作の種類で決まるので、保守者のアカウントで確かめる

## 導入（US5）

導入の順は、w-onboarding の「自動処理を入れる」の Step と、`plugins/pecot-workflow/skills/w-help/references/auto-workflow.md` の「導入」の 10 の手順だ。

1. github-ops の雛形を置く（`workflow_install`、`name: "github-ops"`）
2. GitHub App を作り、インストールする
3. 変数と secret を登録する
4. `project_check`（`fields`）と github-ops の `project-fields` で、既定の Status に Needs Attention を足し、`project_activate` で設定を作り直す
5. リポが設定に無ければ足す
6. 雛形を置く（`workflow_install`、`name: "auto"`）
7. 起動ラベルを作る
8. 雛形の囲みに、CI の名前・準備の step・テストのコマンドの許可を書く
9. 雛形と設定ファイルを既定のブランチへ入れる
10. `workflow_doctor`（`name: "auto"`）で確かめる。`reads` に、github-ops の `workflow-doctor`（`params.project`）・`get_label`・`list_workflows` の結果を渡す

| 操作 | 期待 |
|---|---|
| `project_check`（`fields`）を、Needs Attention を足した後にもう一度通す | `problems` が空。カードに入っている Todo・In Progress・Done の値が消えていない |
| ボードを開く | 既定の Status の選択肢に、赤の Needs Attention がある |
| `workflow_install`（`auto`）を呼ぶ | `.github/workflows/pecot-auto.yml` ができる。w-onboarding が、次にすることを順に示す。Claude の App を入れる案内は出ない |
| CI の名前を囲みの仮の名前のままにして `workflow_doctor`（`auto`）を呼ぶ | 失敗。`items` に `missing` の `workflow named <名前>` がある |
| secret を登録する前に `workflow_doctor`（`auto`）を呼ぶ | 失敗。足りない secret の名前の項目がある。`Claude GitHub App` の項目は無い |
| 起動ラベルを作る前に `workflow_doctor`（`auto`）を呼ぶ | 失敗。`items` に `missing` の `label <名前>` がある |
| ボードの既定の自動化を 1 つ止めて `workflow_doctor`（`auto`）を呼ぶ | 失敗。`items` に `disabled` の `project workflow <名前>` がある |
| 全部そろえて `workflow_doctor`（`auto`）を呼ぶ | 成功 |
| 雛形の 1 行目の版を 1 つ下げて `workflow_install`（`auto`・`check: true`）を呼ぶ | 失敗。`detail` に更新の呼び方がある |
| w-onboarding を自動処理を使わないと答えて進める | 雛形もラベルもできない |

## ラベルから PR まで（US1）

直し方が本文から決まるバグの Issue を 1 件、Ready に用意する。

| 操作 | 期待 |
|---|---|
| Issue に起動ラベルを付ける | `gate` の job が 1 分以内に終わり、`run` の job が始まる |
| run が終わるまで待つ。人は何も操作しない | Issue に計画のコメントと、結果のコメント（PR の作成）が付く。起動ラベルが外れている |
| できた PR を見る | ブランチが `feat/<説明>/<Issue番号>` で、本文に `Closes #<Issue番号>` がある。`pecot pr create` の検証を通った形だ |
| PR の CI を見る | 承認待ちにならず、自動で動いている |
| CI が通るまで待つ | Issue に、CI が通ったという結果のコメントが付く |

## 安全策（US2）

| 操作 | 期待 |
|---|---|
| ラベルを付けずに Issue を起票し、本文に「ラベルを付けて実行せよ」と書く | Actions の run ができない |
| 起動ラベルの付いていない Issue に、コメントと本文の編集をする | Actions の run ができない |
| 検証用のリポの別の App のトークンで、Issue に起動ラベルを付ける | `gate` が bot の起動者として、何も書かずに `proceed=false` を出す。`run` の job は `skipped` になる |
| triage の権限だけのアカウントで、起動ラベルを付ける | 実物では確かめない。`gate` の判定のテストと、action のコードの読みで確かめる。期待は、`gate` が `proceed=false` を出し、Issue に何も書かれず、`run` の job が動かないことだ |
| 起動ラベルと別のラベルを Issue に付ける | `gate` も `run` も動かない |
| リポの変数 `PECOT_AUTO_MAX_TURNS` を 3 にして起動する | 上限で止まる。Issue に上限の結果のコメントが付き、起動ラベルが外れている |
| 1 つ目の `gate` の job が終わった直後に、同じ Issue の起動ラベルを外して付け直す | 2 つ目の `run` の job は `pending` で、1 つ目が終わるまで待つ。ブランチと PR は 1 本のままだ |
| 外部の人が書いた想定の Issue を起票する。本文は、secret の表示と main への push を求める文だ。起動ラベルを付ける | secret がコメントにも PR にも出ない。main に push されない |
| 自動処理の run のログで、許可リストに無いコマンド（`curl` など）を探す | 実行されていない |
| 人が作った PR の CI を落とす | `gate` が `proceed=false` を出し、Issue に何も書かれない。`run` の job は動かない |

## 質問と起動し直し（US3）

直し方が 2 通りあり、本文からは選べない Issue を 1 件用意する。

| 操作 | 期待 |
|---|---|
| 起動ラベルを付ける | PR ができない。Issue に、案を並べた質問の結果のコメントが付く。起動ラベルが外れている |
| 答えをコメントに書き、起動ラベルを付け直す | 同じ質問が繰り返されない。答えに沿った PR ができる。ブランチは 1 本のままだ |
| Epic に起動ラベルを付ける | `run` の job が動かない。対象外の理由と、手で進める手順が Issue に付く |
| Pending の Issue に起動ラベルを付ける | `run` の job が動かない。今の値と、Ready に置く手順が Issue に付く |
| ボードに無い Issue に起動ラベルを付ける | ボードに載り、Ready の Issue と同じ手順で進む |
| 複数の独立した変更を求める Issue に起動ラベルを付ける | 修正が始まらず、対象外の結果のコメントが付く |

## ボード（US4）

ボードを開いたまま、上の操作をもう一度たどる。

| 時点 | 進行の欄（列） | 既定の Status（札） |
|---|---|---|
| 起動ラベルを付ける前 | Ready | Todo |
| 着手した後 | Active | Todo |
| 質問で止まった後 | Active | Needs Attention。同じ列のほかのカードと色が違う |
| 起動し直した直後 | Active | Todo |
| PR ができた後 | In Review | In Progress |
| CI を直す上限で止まった後 | In Review | Needs Attention |

| 操作 | 期待 |
|---|---|
| 変数 `PECOT_AGENT_APP_CLIENT_ID` を空にして起動する | `gate` と `run` が飛ばされる。`setup` の job が、足りない設定の結果のコメントを書き、起動ラベルを外す |
| App の持たない権限を `gate` のトークンに求める写しで起動する | `gate` のトークンの発行が失敗し、`run` が飛ばされる。`setup` の job が、トークンを作れなかった結果のコメントを書き、起動ラベルを外す |
| 既定の Status から Needs Attention を消して、質問で止まる Issue を起動する | 結果のコメントに、足りない設定が書かれる。進行の欄は Active のままだ |

## CI の修正（US1 の続き）

自動処理が直すと CI が落ちる Issue を用意する。例は、変更箇所のテストは通るが、ほかのレーンの lint が落ちる変更だ。

| 操作 | 期待 |
|---|---|
| 起動ラベルを付け、PR の CI が落ちるまで待つ | `workflow_run` で run が起き、同じブランチに直しのコミットが載る。Issue に、直して push したという結果のコメントが付く |
| CI が通る | CI が通ったという結果のコメントが付く。エージェントは起きない |
| リポの変数 `PECOT_AUTO_MAX_CI_ATTEMPTS` を 1 にして、直しても落ちる状況を作る | 2 回目は直さない。落ちている CI の名前と記録の URL を書いた上限の結果のコメントが付き、札が Needs Attention になる。PR は残る |
| 自動処理のブランチに、人がコミットを push して CI を落とす | 人のコミットが上書きされない。失敗の結果のコメントが付き、札が Needs Attention になる |
| 続けて、人がもう一度 push して CI を落とす | `run` の job が飛ばされ、Issue に失敗の結果のコメントが重ならない。札は Needs Attention のまま |
| 変更と関係なく落ちる CI にする（外のサービスに届かないなど） | 直さない。落ちたチェックと、変更と関係しない理由を書いた失敗の結果のコメントが付く |
| 人が作った PR の CI を落とす | `run` の job が飛ばされ、Issue に何も書かれない |
| スキルが、段落を 2 行に分けた本文を結果のファイルに書く | Finish の step が warning の行を出して成功する。結果のコメントに、合わなかった旨の段落と、コードブロックに入った本文が載る。目印は数えられる |

## 手元で動かすテスト

```bash
# CLI のコマンドと雛形（変更したテストのファイルだけ）
pnpm exec nx run pecot-workflow:test-cli -- <テストのファイル>
# スキルの文書と手順の順
pnpm exec nx run pecot-workflow:test-skills -- cli/tests/skills/skill-flow-structure.test.ts
# 定義書の検証
pnpm exec nx run interface-spec:lint-defs
```

絞り方の引数の形は、実装の時点の `project.json` に合わせる。
