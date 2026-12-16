# Feature Specification: 利用者が作成する GitHub App を 1 つにする

**Feature Branch**: `claude/project-thread-aw1so0/1078`

**Created**: 2026-12-06

**Status**: Draft

**Input**: Epic #969「利用者は pecot の配る設計図から GitHub App を 1 つ作るだけで、github-ops とボードの同期が動く」の本文と、分解のタスク #1078

## スコープ

| 機能 | 現在の認証 | 変更後の認証 |
|---|---|---|
| github-ops | 利用者が作成する App `pecot-agent` | 利用者が作成する 1 つの App |
| ボードの同期 | 利用者が作成する App `pecot-board-sync`（個人のアカウントのボードは PAT） | 同じ 1 つの App（個人のアカウントのボードは PAT のまま） |
| 自動レビュー | Claude の GitHub App | 変更しない。利用者が作成する App ではない |
| 引き継ぎ | Claude の GitHub App | 変更しない。利用者が作成する App ではない |
| pr-attach | PAT（`PECOT_ATTACH_TOKEN`） | 変更しない。PR の本文に画像を添付する操作で、GitHub App のトークンでは画像をアップロードできない |

鍵は、組織が owner のリポでは組織の secret・variable に 1 組だけ登録し、公開先に使うリポを選びます。次の場合は、この形の例外か対象外です。

| 場合 | 扱い |
|---|---|
| GitHub Free の組織の private のリポ | 組織の secret・variable を読めないため、鍵をリポに登録する。後から使うリポを足すときは、App の設定画面で秘密鍵を生成し直す |
| 個人のアカウントが owner のリポ | 組織の secret が無いため、鍵をリポに登録する。後から使うリポを足すときの扱いは、上の行と同じ |
| 組織の owner 以外の利用者 | App の作成と組織の secret の登録ができないため、`app_create` は実行の前に止まる。組織の owner に実行を依頼する |
| GitHub Copilot CLI | `app_create` は Claude Code で実行する。URL を提示する仕組み（MCP の elicitation の URL モード）の Copilot CLI の対応を確かめていないため、対象外とする |

## 背景

| 項目 | 現状 |
|---|---|
| github-ops の App | 利用者が手で作成する `pecot-agent` の App を使う。鍵は variable `PECOT_AGENT_APP_CLIENT_ID` と secret `PECOT_AGENT_APP_PRIVATE_KEY`。w-onboarding は、雛形の先頭のコメントのとおりに App を作成し、鍵をリポに登録するよう利用者に依頼する |
| ボードの同期の App | 利用者が手で作成する別の App `pecot-board-sync` を使う。鍵は `PECOT_BOARD_SYNC_APP_CLIENT_ID`・`PECOT_BOARD_SYNC_APP_PRIVATE_KEY`。個人のアカウントのボード向けに、PAT（`PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN`）を使う方法もある |
| App を 2 つに分割した理由 | `.claude/rules/github-apps.md` の「App は役割ごとに 1 つ作る」だけ。どちらの App も組織の Projects への書き込みが必要で、インストール先のリポも同じ。権限は、job ごとに発行するトークンで制限している |
| App が必要な理由 | ワークフローの実行の `GITHUB_TOKEN` では、組織の Projects を読み書きできず、secret と variable の名前も読めない |
| App の処理 | 処理の中身は、pecot が配布する action と雛形にある。App の設定は名前と権限だけなので、処理の修正は action の版の更新で利用者に届く。利用者の操作が必要なのは、権限を追加するときだけ |
| 雛形のコメント | `pecot-review.yml`・`pecot-handoff.yml` の先頭のコメントに、廃止した自動処理の `PECOT_AGENT_APP_*` への言及が残っている |
| manifest | 利用者が manifest を含む作成画面で「Create GitHub App」を押すと、GitHub は manifest の `redirect_url` へ、一時コードを付加してリダイレクトする。一時コードは 1 時間以内に `POST /app-manifests/{code}/conversions` で App の ID・Client ID・秘密鍵に交換する（GitHub Docs「Registering a GitHub App from a manifest」） |
| App の名前 | GitHub 全体で一意でなければならない。2 人目の利用者は 1 人目と同じ名前の App を作成できない |

この spec で使う言葉:

| 言葉 | 意味 |
|---|---|
| 利用者 | 自分のリポとボードに pecot を導入する人。リポの owner の組織で、App を作成する権限がある |
| 保守者 | pecot のリポ（`pecotcraft/pecot`）を開発し、pecot を配布する人 |
| pecot の App | この spec で利用者が 1 つだけ作成する GitHub App。github-ops とボードの同期が使う |
| manifest | GitHub App の名前・権限などを記載する、GitHub の定めた設計図。pecot が配布する |
| 作成画面 | manifest の内容を入力済みの、GitHub の App の作成画面 |
| 一時コード | 利用者が作成画面で App を作成した後に、GitHub が返す使い捨ての値。秘密鍵と交換できる |
| 鍵 | pecot の App の Client ID（variable）と秘密鍵（secret） |
| 公開先 | 組織の secret・variable を読めるリポの一覧。GitHub の「Selected repositories」で選ぶ |
| 権限の不足 | pecot の処理に必要な権限のうち、利用者の App に付与されていない権限 |

## Clarifications

### Session 2026-12-07

- Q: App の作成直後の鍵の交換と登録を、どこで実行するか → A: 利用者の端末（「端末の CLI」は MCP ツール `app_create` として実装する。research の R1）。端末の CLI が localhost で一時コードを受け取って交換し、gh で鍵を secret に登録する（FR-005）
- Q: 利用者が作成する App と鍵の名前を、どの形にするか → A: App は `pecot-workflow-<owner>`、鍵は `PECOT_WORKFLOW_APP_CLIENT_ID`・`PECOT_WORKFLOW_APP_PRIVATE_KEY`（FR-007）。名前は、2026-12-16 に利用者が #1104 で、役割の語 `workflow` を含める形に改めた

### Session 2026-12-08

- Q: `app_create` の後に、同じ組織の別のリポで pecot を使い始めるとき、鍵をどう扱うか → A: 鍵を組織の secret・variable に登録し、公開先にリポを足すだけにする。組織に登録できないリポ（GitHub Free の組織の private のリポと、個人のアカウントのリポ）だけ、鍵をリポに登録する（FR-004）

## User Scenarios & Testing *(mandatory)*

### User Story 1 - GitHub App の作成と認証情報の登録 (Priority: P1)

利用者は pecot が提示するリンクから作成画面を開き、「Create GitHub App」を押して App を作成する。次に、App を使うリポにインストールする。
App の Client ID と秘密鍵は、利用者が値をコピーしなくても、使うリポから読める variable と secret に登録される。

**Why this priority**: Epic の目的そのもの。今の導入では、利用者が 2 つの App の権限を 1 つずつ選び、鍵を 4 つ手で登録している。

**Independent Test**: 検証用の組織で、作成画面を開いてから鍵が登録されるまでの手順を実行する。利用者が値を手で入力・コピーしていないことと、秘密鍵が pecot の運営する場所に記録されていないことを確認する。

**Acceptance Scenarios**:

1. **Given** 利用者が pecot の導入先のリポを決めている、**When** 利用者が pecot の提示するリンクを開く、**Then** manifest の名前と権限を入力済みの作成画面が開く
2. **Given** 作成画面が開いている、**When** 利用者が「Create GitHub App」を押す、**Then** App が作成され、その Client ID と秘密鍵が、使うリポを公開先にした組織の variable と secret に登録される
3. **Given** 鍵が登録された、**When** 利用者が App を使うリポにインストールする、**Then** 利用者が設定する値は残っていない
4. **Given** 鍵が登録された、**When** 保守者が pecot の運営するサーバ・保存先・ログを確認する、**Then** 秘密鍵はどこにも記録されていない
5. **Given** 組織に鍵が登録されている、**When** 利用者が同じ組織の別のリポで pecot を使い始める、**Then** 利用者は App をそのリポにインストールし、鍵の公開先にそのリポを足すだけで、鍵の値を扱わない

---

### User Story 2 - github-ops とボードの同期の認証 (Priority: P1)

利用者のリポの github-ops とボードの同期は、User Story 1 で作成した 1 つの App の鍵で実行される。個人のアカウントのボードを使う利用者は、今と同じく PAT でボードの同期を実行できる。

**Why this priority**: App を 1 つにしても、2 つの雛形が別の鍵の名前を読む限り、利用者は 2 組の鍵を登録しなければならない。

**Independent Test**: 検証用のリポに 1 つの App の鍵だけを登録し、github-ops の App を使う操作（`project-fields`・`project-view`・`project-link`・`workflow-doctor`）とボードの同期を実行する。すべての操作が成功することを確認する。

**Acceptance Scenarios**:

1. **Given** 1 つの App の鍵だけが登録されている、**When** github-ops の App を使う操作を実行する、**Then** 操作が成功する
2. **Given** 1 つの App の鍵だけが登録されている、**When** PR のマージでボードの同期が起動する、**Then** ボードの列が更新される
3. **Given** 利用者が個人のアカウントのボードを使い、リポに PAT を登録している、**When** ボードの同期が起動する、**Then** PAT でボードの列が更新される
4. **Given** pecot の配布物の雛形がある、**When** 雛形から鍵の名前を検索する、**Then** github-ops とボードの同期の雛形は同じ 1 組の鍵の名前を読み、廃止した自動処理への言及は無い

---

### User Story 3 - 権限の不足の通知 (Priority: P2)

pecot が新しい版で App の権限を追加したとき、利用者は追加する権限と、App の設定画面で権限を追加し、組織の設定画面の「GitHub Apps」でインストールを開き、権限の変更の要求を承認する手順を、案内で受け取る。

**Why this priority**: App の処理の修正は action の版の更新で届くが、権限の追加には利用者の操作が必要になる。案内が無いと、利用者はワークフローの失敗で初めて不足に気づく。

**Independent Test**: manifest の権限を 1 つ外して App を作成し、その App の鍵を検証用のリポに登録する。`workflow_doctor` が、不足した権限と追加の手順を利用者に報告することを確認する。

**Acceptance Scenarios**:

1. **Given** 利用者の App に権限の不足がある、**When** 利用者が `workflow_doctor` を実行する、**Then** 不足した権限の名前と、App の設定画面で権限を追加し、組織の設定画面の「GitHub Apps」でインストールを開き、権限の変更の要求を承認する手順が報告される
2. **Given** 利用者の App に権限の不足が無い、**When** 利用者が `workflow_doctor` を実行する、**Then** 権限の項目は合格になる
3. **Given** pecot の新しい版が権限を追加した、**When** 利用者がリリースノートを読む、**Then** 追加した権限と、利用者の実行する手順が記載されている

---

### User Story 4 - 導入の手順と決まりの更新 (Priority: P2)

利用者は w-onboarding の手順だけで、User Story 1 の方法で App を作成できる。保守者は `.claude/rules/github-apps.md` の「配布するもの」の表から、利用者が作成する App が 1 つであることを確認できる。

**Why this priority**: 仕組みを用意しても、w-onboarding・`workflow_doctor`・決まりが 2 つの App の手作業を案内していれば、利用者は古い手順で導入する。

**Independent Test**: 検証用の組織で w-onboarding を最初から実行し、App の作成と鍵の登録の Step が User Story 1 の方法になっていることを確認する。`.claude/rules/github-apps.md` と pecot の配布物の文書を検索し、利用者が作成する 2 つの App への言及が無いことを確認する。

**Acceptance Scenarios**:

1. **Given** 利用者が w-onboarding を実行する、**When** App の作成の Step に進む、**Then** 作成画面のリンクが提示され、利用者への質問は決定のカードだけで実行される
2. **Given** リポに前の形の鍵（`PECOT_BOARD_SYNC_APP_*` など）が残っている、**When** 利用者が `workflow_doctor` を実行する、**Then** 古い鍵の名前と、新しい形への移行の手順が報告される
3. **Given** 保守者が `.claude/rules/github-apps.md` を読む、**When** 「配布するもの」の表を確認する、**Then** 利用者が作成する App は 1 つで、その名前と鍵の名前が記載されている

---

### User Story 5 - 既存のリポジトリの移行 (Priority: P3)

保守者はこのリポ（`pecotcraft/pecot`）と検証用のリポ（`pecotcraft/pecot-sandbox`）の App を、User Story 1 の方法で作成した 1 つの App に移行する。

**Why this priority**: 検証用のリポの App が新しい形と違うと、配布物の変更を検証用のリポで確認できない。このリポも配布物の雛形の写しを使っている。

**Independent Test**: 検証用のリポの 2 つの App（`pecot-agent-sandbox`・`pecot-board-sync-sandbox`）を削除する。その状態で、新しい App だけで github-ops とボードの同期が成功することを確認する。

**Acceptance Scenarios**:

1. **Given** 検証用のリポに新しい App だけがインストールされている、**When** sandbox-check の手順で github-ops とボードの同期を実行する、**Then** すべての操作が成功する
2. **Given** このリポに新しい App だけがインストールされている、**When** PR のマージでボードの同期が起動する、**Then** ボードの列が更新される
3. **Given** 移行が完了した、**When** 保守者が `.claude/rules/github-apps.md` の「このリポ」と「試験環境」の表を読む、**Then** 表の内容が実際の App の名前・鍵の名前・鍵の登録先と一致している

### Edge Cases

- 一時コードの有効期限（1 時間）が過ぎてから交換を実行すると、交換は失敗する。利用者には作成済みの App を削除し、App を作成し直す手順が案内される
- 利用者が作成画面で「Create GitHub App」を押さずに画面を閉じた場合、App は作成されない。リンクをもう一度開けば、最初からやり直せる
- 作成画面で利用者が App の名前を変更した場合も、App が作成されれば鍵は登録される
- App の名前が GitHub の既存の App と重複する場合、作成画面に、名前が使用済みであることが表示される。pecot の名前の案は利用者ごとに重複しない形にする
- 秘密鍵の交換は成功し、secret への登録が失敗した場合、秘密鍵はどこにも記録されない。利用者には App の設定画面で新しい秘密鍵を生成し、登録する手順が案内される。登録に要る権限は、作成画面を開く前に確かめるので、この失敗は通信の失敗などに限られる
- 利用者が組織の owner でない場合と、gh のログインに `admin:org` のスコープが無い場合、`app_create` は作成画面を開く前に止まる。利用者には、足りない権限と、組織の owner への依頼か `gh auth refresh -s admin:org` の実行が案内される
- 組織に登録できないリポ（GitHub Free の組織の private のリポ、個人のアカウントのリポ）を後から使い始める場合、鍵の値は残っていない。利用者には、App の設定画面で秘密鍵を生成し、そのリポに登録する手順が案内される
- 組織に `PECOT_WORKFLOW_APP_*` の鍵が登録済みの組織で、組織への登録の `app_create` を実行すると、App を作成せずに止まる。組織の鍵の値と公開先を上書きしないためで、利用者には、公開先にリポを足す手順が案内される
- リポの owner が個人のアカウントの場合、GitHub App は個人のアカウントの Projects に書き込めない。ボードの同期は PAT で実行し、github-ops のボードの操作は今と同じく対象外とする

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: pecot は github-ops とボードの同期の処理に必要な権限の和を、過不足なく manifest に記載し、その manifest を配布しなければならない
- **FR-002**: manifest は webhook を使わない App を記載しなければならない
- **FR-003**: 利用者は端末の Claude Code で pecot-workflow の MCP ツール `app_create` を 1 回実行し、ツールの提示する 1 つのリンクから、manifest の内容を入力済みの作成画面を開けなければならない。組織が owner のリポと、個人のアカウントが owner のリポの両方に対応する
- **FR-004**: 利用者が作成画面で App を作成した後、App の Client ID は variable に、秘密鍵は secret に、利用者が値をコピーせずに登録されなければならない。組織が owner のリポでは、組織の variable と secret に、使うリポを公開先にして登録する。
  組織の secret を読めないリポ（GitHub Free の組織の private のリポ）と、個人のアカウントのリポでは、リポの variable と secret に登録する。`app_create` は、作成画面を開く前に、登録に要る権限（組織の owner であることと gh の `admin:org` のスコープ）を確かめる
- **FR-005**: 秘密鍵は利用者の GitHub（App の設定と、リポの secret）と、交換を実行する場所の外に記録されてはならない。pecot は秘密鍵を受け取るサーバ・保存先・交換のサービスを運営してはならない。交換と secret への登録は、利用者の端末で実行する。
  `app_create` が一時コードを localhost で受け取り、秘密鍵を端末のメモリの中だけで扱い、利用者の gh のログインで secret に登録する。秘密鍵をファイルに保存しない。例外は、組織に登録できないリポを後から使い始めるときと、登録が失敗したときに、利用者が App の設定画面で秘密鍵を生成し直す場合だけとする
- **FR-006**: 交換が失敗したとき（期限切れ・登録の失敗）、利用者には原因と、やり直しの手順が案内されなければならない
- **FR-007**: github-ops とボードの同期の雛形は同じ 1 組の鍵の名前を読まなければならない。
  App の名前の案は `pecot-workflow-<owner>`（`<owner>` はリポの owner の名前）とし、鍵の名前は variable `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` とする
- **FR-008**: ボードの同期の雛形は個人のアカウントのボード向けの PAT の設定を、今と同じ名前で受け付けなければならない
- **FR-009**: pecot の配布物の雛形の先頭のコメントは、1 つの App の作成の手順と鍵の名前を記載し、廃止した自動処理への言及を含んではならない
- **FR-010**: `workflow_doctor` は、pecot の App の鍵がリポから読めるか（リポの鍵と、組織の鍵のうち公開先にリポを含むもの）と、権限の不足が無いかを確認し、不足した権限の名前と追加の手順を報告しなければならない。
  追加の手順は、App の設定画面で権限を追加し、組織の設定画面の「GitHub Apps」でインストールを開き、権限の変更の要求を承認する操作とする。鍵が読めないときは、組織の鍵の公開先にリポを足す手順と、`app_create` を実行する手順を報告する
- **FR-011**: リポに前の形の鍵の名前が残っているとき、`workflow_doctor` は、古い鍵の名前と移行の手順を報告しなければならない
- **FR-012**: pecot が manifest に権限を追加する版では、リリースノートに、追加した権限と利用者の実行する手順（App の設定画面での権限の追加と、インストールでの承認）を記載しなければならない
- **FR-013**: w-onboarding は App の作成と鍵の登録を FR-003・FR-004 の方法で案内しなければならない。組織に pecot の App と鍵があるときは、App のインストールと、鍵の公開先にリポを足す手順を案内する。利用者への質問は決定のカードだけで実行する
- **FR-014**: `.claude/rules/github-apps.md` の「配布するもの」の表には、利用者が作成する App を 1 つだけ記載し、鍵の登録先を組織（例外はリポ）と記載しなければならない。決まりの 1 番は利用者に配布する App と、このリポだけが使う App の扱いを区別できる文に変更する。
  決まりの 5 番の「組織に置いた鍵と同じ名前の鍵を、リポ・Environment に置かない」は、組織の鍵の公開先のリポに限る文に変更する。
  決まりの 4 番と「使い捨てのリポ」の表は、使い捨てのリポの App を `pecot-workflow-<owner>-cuj-<Issue番号>-<乱数>`、鍵を `registration: repository` で登録するリポの `PECOT_WORKFLOW_APP_*` に変更する
- **FR-015**: 検証用のリポの `pecot-agent-sandbox`・`pecot-board-sync-sandbox` と、このリポの `pecot-board-sync` は、FR-003・FR-004 の方法で作成した 1 つの App に置き換えなければならない。
  このリポの App は `pecot-workflow-pecotcraft`、検証用のリポの App は `.claude/rules/github-apps.md` の決まりの 4 番に従って `pecot-workflow-pecotcraft-sandbox` とし、鍵の名前はどちらも FR-007 の名前とする。
  このリポの鍵は組織に登録して公開先を `pecotcraft/pecot` だけにし、検証用のリポの鍵はリポに登録する。組織には同じ名前の鍵を 1 組しか登録できないため、検証用の鍵はリポに登録する。`.claude/rules/github-apps.md` の「このリポ」と「試験環境」の表も、同じ変更で更新する
- **FR-016**: github-ops の操作の一覧の文書（公開サイトの pecot-actions-tools の参照）と、w-help の認証の文書（`auth-config.md`・`board-sync-workflow.md` など）は、1 つの App の形で記載されなければならない

### Key Entities

- **manifest**: pecot の App の名前の案と権限を記載し、webhook を使わないことを指定する設計図。pecot の版と一緒に配布される。権限の追加は manifest の版の更新として配布される
- **pecot の App**: 利用者が manifest から作成する GitHub App。1 つの組織（または個人のアカウント）に 1 つあり、使うリポにインストールされる
- **一時コード**: App の作成の直後に GitHub が返す値。1 時間以内に 1 回だけ、App の Client ID と秘密鍵に交換できる
- **鍵**: pecot の App の Client ID（variable）と秘密鍵（secret）。組織が owner のリポでは組織に 1 組だけ登録され、公開先で使うリポを選ぶ。組織に登録できないリポでは、リポごとに登録される
- **権限の不足**: manifest の権限と、利用者の App に付与された権限の差

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: App の作成から鍵の登録までに、利用者が手で入力またはコピーする値の数が 0 になる
- **SC-002**: 利用者が作成する GitHub App の数が 2 から 1 になり、利用者がリポに手で登録する鍵の数が 4 から 0 になる
- **SC-003**: 利用者が作成画面を開いてから、最初のボードの同期が成功するまでを、10 分以内に完了できる
- **SC-004**: 検証用の組織での確認で、秘密鍵が pecot の運営する場所に記録された回数が 0 回である
- **SC-005**: manifest の権限を 1 つずつ外した App のすべてで、`workflow_doctor` が不足した権限を報告する
- **SC-006**: pecot の配布物の雛形・スキル・w-help の文書で、利用者が作成する 2 つの App（`pecot-agent`・`pecot-board-sync`）への言及が 0 件になる

## Assumptions

- 利用者のリポとボードは、同じ組織が owner である。組織が異なるボードは、今と同じく対象外とする
- `app_create` を実行する利用者は、組織の owner である。組織の secret の登録に owner の権限が要るため、App の管理者だけの権限では実行できない
- 利用者は、App の作成のときに、gh にログインした端末と Claude Code を使える。`app_create` は、その端末の Claude Code で実行する
- 対象は github.com だけで、GitHub Enterprise Server は対象外とする
- 前の形の鍵を使っている利用者は、破壊的変更の版で新しい形に移行する。前の形の鍵の名前を読む互換の処理は実装せず、`workflow_doctor` が利用者に移行の手順を報告する（FR-011）
- pr-attach が使う PAT（`PECOT_ATTACH_TOKEN`）と、自動レビュー・引き継ぎが使う Claude の GitHub App とモデルの認証は、この spec の対象外とする
- このリポだけが使う App（`pecot-release`・`pecot-dependabot-update` など）は、App を役割ごとに 1 つ作成する今の決まりに従う
- App の処理の修正は今と同じく action の版の更新で利用者に届く。利用者の操作が必要なのは、権限の追加だけである
