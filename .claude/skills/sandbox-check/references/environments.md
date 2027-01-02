# テスト環境の一覧と書き込む処理

Step 2 で clone を作成する前と、Step 6 で片付け方を決めるときに読む。

## テスト環境の一覧

| 名前 | 中身 |
|:---|:---|
| このリポ | `pecotcraft/pecot`。ボードは Projects の 1 番。確かめでは書き込まない |
| テスト環境のリポ | `pecotcraft/pecot-sandbox`。確かめで作る Issue・PR・ブランチを置く |
| テスト環境のボード | `pecot sandbox`（Projects の 3 番）。確かめで書き込むボードは、このボードだけにする。ただし、ボードを作る確かめに限り、題に `[cuj <Issue番号>-<乱数>]` を入れた使い捨てのボードを作り、終わったら消す |
| テスト環境の clone | `~/.cache/pecot/sandbox-check/<Issue番号>-<乱数>/pecot-sandbox/`。作業ツリーのツールを、このディレクトリで呼ぶ。`<乱数>` は SKILL.md の Step 4 と同じ形にする |
| CI の一時的なリポ | `pecotcraft/pecot-ci-tmp-<run の id>-<attempt>-<連番>` と、ボード `pecot ci sandbox`（Projects の 33 番）。PR の CI の job が作成し、テストの後に削除する。スレッドは書き込まない |
| 使い捨てのリポ | `pecotcraft/cuj-<Issue番号>-<乱数>`。pecot をまだ入れていないリポへの導入を、手順だけでたどる確かめに限って作る。テスト環境には pecot が入っているので、この確かめに使えない。ボードはテスト環境のボードにつなぐ。終わったら、利用者の確認を得て消す |

## GitHub に書き込む処理の一覧

スキルが GitHub に書く手と、配る workflow が書くものを、次の表に示す。書く手と先に通すチェックの組は、各スキルの references の `github-operations.md` の表にある。
pecot-workflow の MCP ツールのうち、次の 3 つだけが GitHub に書く。`pr_restack` は remote へ push する。`pr_attachment_render` と `pr_attachment_create` は、一時ブランチを push して github-ops を起動する。「sweep」は sandbox-ops の sweep で片付くことを表す。
テスト環境で作った Issue は、sweep が閉じる（コメントと値は残る）。

| 書く手 | 作るもの・変えるもの | 片付け方・注意 |
|:---|:---|:---|
| `issue_write`・`sub_issue_write`・`issue_dependency_write`・`add_issue_comment`・`update_issue_comment` | Issue・親・前提・コメント | sweep（Issue を閉じる） |
| `projects_write` | カードと欄の値 | sweep（カードをアーカイブ） |
| github-ops の `link-branch` | Issue につないだブランチ | sweep（ブランチを消す） |
| `create_pull_request`・`update_pull_request` | PR | sweep（PR を閉じる） |
| github-ops の `stack-register` | スタックへの登録 | sweep |
| `merge_pull_request` | PR のマージ | テスト環境は merge queue なので、断られる。利用者の token の `gh pr merge <番号> -R pecotcraft/pecot-sandbox` で queue に入れる。マージした PR と commit はテスト環境の `main` に残る |
| `pr_restack` | 手元のブランチの rebase と `git push --force-with-lease` | sweep。対象はスタック PR だけ |
| `create_project`・github-ops の `project-fields`・`project-view` | org のボードと欄とビュー | 題に `[cuj <Issue番号>-<乱数>]` を入れて作り、`gh project delete <番号> --owner pecotcraft` で消す。`project_activate` で 3 番に戻す |
| github-ops の `project-link` | リポとボードのつなぎ | `gh project unlink <番号> --owner pecotcraft --repo pecotcraft/pecot-sandbox` |
| （配る workflow の `pecot-board-sync.yml`） | PR・Issue の変化で、pecot の action の board-sync と session-finish を動かす。session-finish は、マージされた PR の Issue を閉じる。board-sync は、ボードのカードの列と Status を変更し、新しい 20 件を超えた Archived のカードを削除する | 「配布するワークフローの確認」のページの手順で入れて戻す。削除は戻せない |
| github-ops の `pr-attach` | PR の本文と、一時ブランチ `pecot-attach/*` | sweep は `pecot-attach/*` を消さない。`pr-attach` は渡されたブランチを自分で消す。GitHub のレート制限で停止した `pr-attach` は、ブランチを消さない。その job を再実行すると、画像の添付の後に消える。残ったブランチは、次の `pr-attach` か `markdown-render` が 24 時間より古いものを消す |
| github-ops の `markdown-render` | 一時ブランチ `pecot-render/*` | sweep は `pecot-render/*` を消さない。渡されたブランチは残り、次の `markdown-render` か `pr-attach` が 24 時間より古いものを消す。確かめの後に残ったものは `gh api -X DELETE repos/pecotcraft/pecot-sandbox/git/refs/heads/<名前>` で消す |

テスト環境の `main` は「head ブランチを自動で消す」（`delete_branch_on_merge`）を有効にしている。pecot はリモートのブランチを消さないので、マージした PR の head は GitHub が消す。
`sandbox-diff.sh` が、この設定をこのリポと比べる。
