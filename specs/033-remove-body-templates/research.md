# Research: 本文の照合をなくし、利用者のテンプレートを読み込む

## R1. 利用者のテンプレートの場所

- **Decision**: PR はリポのルート・`.github/`・`docs/` のどれかにある `pull_request_template.md` を探す。Issue は `.github/ISSUE_TEMPLATE/` の Markdown（`.md`）と Issue フォーム（`.yml`・`.yaml`）を探す。`config.yml` はテンプレートではないため除く
  - リポに PR・Issue のテンプレートが無ければ、組織か個人のアカウントの `<owner>/.github` のリポにある既定のテンプレートを、同じ場所の決まりで公式の MCP の `get_file_contents` で読む。リポに `.github/ISSUE_TEMPLATE/` があれば、Issue の既定のテンプレートは使わない
- **Rationale**: GitHub Docs の「Creating a pull request template for your repository」と「Configuring issue templates for your repository」が定める場所に合わせる（原則 IV）
  - 「Creating a default community health file」は、Issue と PR のテンプレートを `.github` のリポに置く既定のファイルに含める
- **Alternatives considered**: `PULL_REQUEST_TEMPLATE/` の複数のファイルから選ぶ案。GitHub は既定に `pull_request_template.md` を使い、ほかのファイルは URL の `template=` で指定したときだけ使うため、spec の Edge Cases のとおり既定のファイルだけを使う

## R2. テンプレートを探して選ぶ処理の置き場所

- **Decision**: MCP のツールを追加せず、スキルの手順に記載する。エージェントは作業ツリーのファイルを読み、`type` と名前・説明から選ぶ
- **Rationale**: clarify の答え（`type` が無ければ名前と説明から選ぶ）は、モデルの判断を前提にしている。ファイルを読む処理はエージェントの既存の道具で足り、ツールを追加すると検証の仕組みが増える（利用者の方針はチェックの削減）
- **Alternatives considered**: テンプレートの一覧と `type` を返すツールを追加する案。名前と説明からの選択はツールで決められず、ツールは一覧を返すだけになるため採らない

## R3. Issue フォームと Markdown のテンプレートの扱い

- **Decision**: Markdown のテンプレートは frontmatter を除いた本文の見出しと記入欄に記入する。Issue フォームは `body` の `markdown` 以外の項目ごとに、`attributes.label` を `###` の見出しにして回答を書く。どちらも frontmatter・フォームの `name`・`description`・`type` は選ぶためだけに使う
- **Rationale**: GitHub Docs の「Syntax for issue forms」によると、フォームで作成した Issue の本文は項目のラベルを `###` の見出しにした形になる。API で作成する Issue も同じ形にすると、画面で作成した Issue と並べて読める
- **Alternatives considered**: テンプレートの `labels`・`assignees`・`projects` も Issue に付ける案。pecot は種類と欄を issue_check と board の手順で決めており、範囲を広げるため採らない
  - 題はテンプレートの `title` を使わず、pecot の題の決まり（接頭辞と番号）に従う。題の決まりは本文以外のチェックで、spec の対象外

## R4. 利用者のテンプレートが無いときの w-quick・w-breakdown の Issue

- **Decision**: 今までどおり、雛形を使わない短い本文で作成する。`freeform-footer`・`freeform-title` の廃止で、本文の末尾の定型の行と、題を 1 行目から作る決まりは無くなる
- **Rationale**: 利用者の指示は「テンプレートが無ければ今までどおり」で、2 つのスキルの今までの形は雛形を使わない本文。spec の FR-004 の「pecot の雛形」は、各スキルが今まで使っていた形と読む
- **Alternatives considered**: w-quick・w-breakdown も `pecot-template://issue/task` に記入する案。本文の形が今までと変わるため採らない

## R5. 引数と雛形の frontmatter

- **Decision**: 3 つのツールの `template`・`template_text`、`pr_check` の `screenshot` を削除する。`issue_check` の `issues` の各項目の `template` も削除する。雛形の frontmatter から `template` と `screenshot` の鍵を削除する
- **Rationale**: 照合と freeform の決まりを削除すると、これらの引数の使い道が無くなる。雛形の frontmatter の鍵は書き込みのツールの引数の名前と一致させる決まりのため、雛形からも削除する。使われない引数は原則 V で残さない
- **Alternatives considered**: 引数を残して無視する案。古いバージョンのスキルの呼び出しは通るが、使い道の無い入力を定義書に残すことになる。スキルとサーバは同じバージョンで配布されるため採らない

## R6. 照合に含まれ、削除するもの

- **Decision**: 次の照合を削除する
  - 見出しの不足（`missing-section`）、見出しの横の要約（`heading-summary`）、書式（`body-style`）、折りたたみ（`fold`）、雛形に無い見出し（`extra-heading`）
  - 冒頭のコメントの残り（`guide-comment`）、frontmatter の残り（`frontmatter`）、未知のテンプレート（`unknown-template`）、Issue の種類とテンプレートの不一致
  - PR の Summary の画像（`screenshot`）、番号の無い `Closes #`（`empty-closes`）
- **Rationale**: spec の背景の「照合の項目」と一致させる。PR が閉じる Issue の有無は本文以外の決まりのため残す
- **Alternatives considered**: `frontmatter` の残りを本文の誤りとして残す案。照合の一部で、spec の FR-001 の対象のため採らない
