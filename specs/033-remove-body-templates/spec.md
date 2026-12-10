# Feature Specification: 本文の照合をなくし、利用者のテンプレートを読み込む

**Feature Branch**: `claude/project-thread-o3z1ut/1152`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Epic #1150「本文のテンプレートとの照合をなくし、利用者のリポのテンプレートを読み込めるようにする」の本文と、分解のタスク #1152

## スコープ

| 対象 | 現在 | 変更後 |
|---|---|---|
| 本文の照合 | `issue_check`・`issue_comment_check`・`pr_check` は、引数の `template` にテンプレートを指定されると、本文をテンプレートと照合し、外れた箇所をエラーにする | 本文をテンプレートと照合しない |
| 利用者のテンプレート | エージェントは読み込まない（リポと、組織・個人のアカウントの `.github` のリポの既定のテンプレートのどちらも）。PR だけ、パスを `template` に指定すれば照合を外せると w-help に 1 行ある | 利用者のリポに GitHub の Issue・PR のテンプレートがあれば、エージェントはそれを読み込んで本文を作成する |
| pecot の雛形 | `pecot-template://` の resource として配布し、エージェントは写しに記入する | 変更しない。利用者のテンプレートが無いとき、エージェントは今までどおり pecot の雛形に記入する |
| テンプレートを指定しない Issue の決まり | `issue_check` が `freeform-footer`・`freeform-title` のエラーを返す | 2 つの決まりを廃止する |

次のものは対象外です。

| 対象外 | 理由 |
|---|---|
| pecot の雛形の配布 | 利用者のテンプレートが無いリポで、エージェントが記入するため |
| 本文以外のチェック | 題の接頭辞と順・Issue type・Issue とボードの欄・前提・列・PR が閉じる Issue の有無・base・マージの方法を確かめるチェックで、本文の書式を確かめないため |
| コメントの利用者のテンプレート | GitHub にはコメントのテンプレートの仕組みが無いため。計画・マージの差分・レビューの指摘・指摘への対応・前提のマージの知らせのコメントは、今までどおり pecot の雛形に記入する |

## 背景

| 項目 | 現状 |
|---|---|
| 利用者の決定 | 利用者は、モデルの性能の向上に合わせることとカスタマイズ性を上げることのために、照合をなくし、利用者のテンプレートを読み込む機能を足すと決めた。利用者のテンプレートが無いときは pecot の雛形に記入する（2026-12-09） |
| バリデーションの方針 | 利用者の方針は、チェック・hook で書き込みを中止させる仕組みの削減（2026-12-09）。この spec は、照合の代わりのチェックを追加しない |
| 照合の項目 | 見出しの不足、見出しの横の要約（50 字以内・日本語・1 文）、書式（チェックボックス・水平線・絵文字・段落の途中の改行・未記入の `<...>`）、テンプレートの冒頭のコメントと frontmatter の残り。計画のコメントは、テンプレートに無い見出しと折りたたみの形も照合する。PR は、Summary の画像か `screenshot` の理由と、番号の無い `Closes #` の行も照合する |
| 利用者のテンプレートの扱い | エージェントは pecot の雛形だけに記入し、利用者のリポのテンプレートを読み込まない。Issue のテンプレートを使う手順は無い |
| テンプレートを指定しない Issue | `issue_check` は、本文の末尾に「テンプレートの検証なし」の HTML コメントが無いと `freeform-footer`、題が本文の 1 行目と一致しないと `freeform-title` のエラーを返す |
| PR 1147（#1140、未マージ） | 計画のコメントの雛形を節ごとの h2 に変更し、その h2 の不足・雛形に無い見出し・`<details>` の使用（`validateNoFold`）を照合する |
| GitHub のテンプレート | PR のテンプレートは、リポのルート・`.github/`・`docs/` の `pull_request_template.md` と、`PULL_REQUEST_TEMPLATE/` の複数のファイル。Issue のテンプレートは、`.github/ISSUE_TEMPLATE/` の Markdown のテンプレートと YAML の Issue フォーム。Issue フォームの回答は、項目のラベルを `###` の見出しにした本文になる |

この spec で使う言葉:

| 言葉 | 意味 |
|---|---|
| 照合 | チェックのツールが、本文をテンプレートの見出し・書き方と比べ、外れた箇所をエラーにする処理 |
| pecot の雛形 | pecot-workflow のプラグインが `pecot-template://` の resource として配布する Issue・コメント・PR のテンプレート |
| 利用者のテンプレート | 利用者のリポにある GitHub の Issue・PR のテンプレート |

## Clarifications

### Session 2026-12-09

- Q: テンプレートを指定しない Issue の 2 つの決まり（`freeform-footer`・`freeform-title`）をどうするか → A: 両方廃止する
- Q: Issue のテンプレートが複数あるとき、どれを使うかをどう選ぶか → A: `type` が Issue の種類と合うものを使い、`type` が無ければ名前と説明から選ぶ。合うものが無ければ pecot の雛形（合うものが無いときの「pecot の雛形」は、research の R4 のとおり各スキルの今までの形と読む）

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 本文の照合の廃止 (Priority: P1)

エージェントは Issue・コメント・PR の本文を、テンプレートとの照合を経ずに書き込む。チェックのツールは本文以外の決まりだけを確かめる。

**Why this priority**: Epic の目的そのもの。照合がエラーにするのは書式の外れで、内容の誤りではない。利用者のテンプレートで本文を作成すると、pecot の雛形との照合は必ず外れる。

**Independent Test**: pecot の雛形の見出しを含まない本文を、3 つのチェックのツールに入力する。ツールが本文の書式のエラーを返さず、本文以外の決まり（題の接頭辞など）のエラーを今までどおり返すことを確かめる。

**Acceptance Scenarios**:

1. **Given** 見出しも要約も無い本文がある、**When** `issue_check` に入力する、**Then** 本文の書式のエラーは返らない
2. **Given** 題の接頭辞が無い Task の Issue がある、**When** `issue_check` に入力する、**Then** 題の接頭辞のエラーが今までどおり返る
3. **Given** Summary に画像の無い PR の本文がある、**When** `pr_check` に入力する、**Then** 画像のエラーは返らない
4. **Given** 閉じる Issue が記載されていない PR の本文がある、**When** `pr_check` に入力する、**Then** 閉じる Issue が無いエラーが今までどおり返る
5. **Given** 計画のコメントの本文に `<details>` と雛形に無い見出しがある、**When** `issue_comment_check` に入力する、**Then** 本文の書式のエラーは返らない

---

### User Story 2 - 利用者のテンプレートの読み込み (Priority: P1)

利用者のリポに GitHub の Issue・PR のテンプレートがあれば、エージェントはそれを読み込んで本文を作成する。利用者は pecot の配布物を変更せずに、自分のリポの本文の形を変更できる。

**Why this priority**: Epic の目的のカスタマイズ性。今は利用者のテンプレートを読み込む機能が無い。

**Independent Test**: PR のテンプレートと Issue のテンプレートを追加した検証用のリポで、w-pr と w-quick を eval で実行する。作成された本文が利用者のテンプレートの見出しをすべて含むことを採点する。

**Acceptance Scenarios**:

1. **Given** リポに `.github/pull_request_template.md` がある、**When** エージェントが w-pr で PR を作成する、**Then** PR の本文はそのテンプレートの見出しをすべて含む
2. **Given** リポの `.github/ISSUE_TEMPLATE/` に bug の Markdown のテンプレートがある、**When** エージェントが Bug の Issue を作成する、**Then** Issue の本文はそのテンプレートの見出しをすべて含む
3. **Given** リポの `.github/ISSUE_TEMPLATE/` に YAML の Issue フォームがある、**When** エージェントがフォームに対応する種類の Issue を作成する、**Then** Issue の本文はフォームの項目のラベルを `###` の見出しにした形になる
4. **Given** リポの `.github/ISSUE_TEMPLATE/` に `type: Bug` のテンプレートと `type` の無いテンプレートがある、**When** エージェントが Bug の Issue を作成する、**Then** Issue の本文は `type: Bug` のテンプレートの見出しをすべて含む

---

### User Story 3 - 利用者のテンプレートが無いときの pecot の雛形 (Priority: P2)

利用者のリポに、作成する本文に合うテンプレートが無ければ、エージェントは今までどおりの形で本文を作成する。雛形を使うスキルは pecot の雛形に記入し、w-quick・w-breakdown は雛形を使わない短い本文で作成する。

**Why this priority**: 利用者のテンプレートを持たないリポでも、本文の形を今までと同じに保つ。コメントは GitHub にテンプレートの仕組みが無いため、常にこの形になる。

**Independent Test**: 利用者のテンプレートの無いリポと、PR のテンプレートだけがあるリポで、w-pr・w-ready を eval で実行する。作成された本文が pecot の雛形の見出しを含むことを採点する。計画のコメントの雛形の見出しが変わらないことは、雛形のテストで確かめる。

**Acceptance Scenarios**:

1. **Given** 利用者のテンプレートの無いリポがある、**When** エージェントが w-pr で PR を作成する、**Then** PR の本文は pecot の雛形の見出しを含む
2. **Given** PR のテンプレートだけがあり Issue のテンプレートが無いリポがある、**When** エージェントが w-ready で Task の Issue を作成する、**Then** Issue の本文は pecot の雛形の見出しを含む
3. **Given** 利用者のテンプレートの無いリポがある、**When** エージェントが計画のコメントを投稿する、**Then** コメントは pecot の計画の雛形に記入され、w-review・w-handoff・c-start が計画のコメントを見分ける見出しを含む

### Edge Cases

- PR 1147 とこの spec の実装の PR のマージの順: どちらの順でも、PR 1147 が追加する h2 の照合と `validateNoFold` を廃止する
- 利用者のリポに複数の Issue のテンプレートがある場合: エージェントは、`type`（GitHub の Issue type を指定する項目）が作成する Issue の種類と合うテンプレートを使う。`type` の無いテンプレートは、名前と説明から種類に合うものを選ぶ
  - 合うものが無ければ、FR-004 のとおり今までの形で作成する（雛形を使うスキルは pecot の雛形、w-quick・w-breakdown は短い本文）
- 利用者のリポに PR のテンプレートが複数ある場合（`PULL_REQUEST_TEMPLATE/` に複数のファイルがある）: GitHub は既定のテンプレートとして `pull_request_template.md` を使う。エージェントも `pull_request_template.md` があればそれに従い、無ければ pecot の雛形に記入する
- 古いバージョンのスキルが新しいバージョンのサーバに照合の引数を指定した場合: pecot はスキルとサーバを同じプラグインのバージョンで利用者に配布するため、通常は起こらない

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `issue_check`・`issue_comment_check`・`pr_check` は、本文をテンプレートと照合してはならない
- **FR-002**: 3 つのチェックのツールは本文以外の決まり（題の接頭辞と順・Issue type・Issue とボードの欄・前提・列・PR が閉じる Issue の有無・base・マージの方法）を、今までどおり確かめなければならない
- **FR-003**: Issue・PR の本文を作成するスキルは、利用者のリポに GitHub の Issue・PR のテンプレートがあれば、それを読み込んで本文を作成しなければならない。Issue のテンプレートが複数あれば、`type` が Issue の種類と合うものを使い、`type` の無いテンプレートは名前と説明から選ぶ
- **FR-004**: 利用者のリポに作成する本文に合うテンプレートが無ければ、スキルは今までどおりの形で本文を作成しなければならない。雛形を使うスキルは pecot の雛形に記入し、w-quick・w-breakdown は雛形を使わない短い本文で作成する。コメントは常に pecot の雛形に記入する
- **FR-005**: pecot-workflow の MCP サーバは、pecot の雛形を今までどおり `pecot-template://` の resource として配布しなければならない
- **FR-006**: `issue_check` は、本文の末尾の HTML コメント（`freeform-footer`）と、題と本文の 1 行目の一致（`freeform-title`）を確かめてはならない
- **FR-007**: 照合の代わりに、本文の書式を確かめるチェック・hook を追加してはならない
- **FR-008**: CLAUDE.md・`.claude/rules/`・スキル・hook の案内の文・インタフェースの定義書・テストは、照合を前提にした記述を含んではならない

### Key Entities

- **pecot の雛形**: 本文の種類（Issue の Task・Bug・Epic・Tracker・実装のタスク、5 種類のコメント、PR）ごとのテンプレート。冒頭のコメントに読者・書き方・例がある
- **利用者のテンプレート**: 利用者のリポの Issue の Markdown のテンプレートと YAML の Issue フォーム、PR のテンプレート。pecot は内容を確かめない

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 3 つのチェックのツールが、本文の書式のエラーを返す処理が、配布物のコードに 0 件
- **SC-002**: 利用者のテンプレートを追加した検証用のリポで、w-pr と w-quick の eval が、作成した本文に利用者のテンプレートの見出しをすべて含むことを、既存の eval と同じ通過率の基準で達成する
- **SC-003**: 利用者のテンプレートの無いリポと PR のテンプレートだけがあるリポで、w-pr・w-ready の eval が、作成した本文に pecot の雛形の見出しを含むことを、既存の eval と同じ通過率の基準で達成する
- **SC-004**: 計画のコメントの雛形にある、w-review・w-handoff・c-start が計画のコメントを見分ける見出しが、変更の前後で同じであることを雛形のテストが確かめる

## Assumptions

- スキルとチェックのツールは、同じ pecot-workflow のプラグインのバージョンで配布される
- pecot の CLI のコマンド（`issue check` など）は MCP のツールとコードを共有するため、同じ変更を適用する
- 振る舞いはテスト（Gherkin の .feature と eval）に記述し、この spec は設計の段階だけで参照する（Epic #1071 の方針）
