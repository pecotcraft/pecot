# Feature Specification: pecot-visual のスキルを MCP サーバーから配信する

**Feature Branch**: `claude/project-thread-vuu5gj/1615`

**Created**: 2026-12-25

**Status**: Draft

**Input**: Epic #1614「pecot-visual のスキルを MCP サーバーから配信する — AWS Quick のデスクトップ版で、スキルを手動で更新せずに使用できる」の本文と、分解のタスク #1615

## スコープ

| 対象 | 現在 | 変更後 |
|---|---|---|
| AWS Quick のデスクトップ版でのスキルの使用 | 利用者が MCP サーバーの追加とは別に、スキルを手動で取り込む | MCP サーバーを追加するだけで使用できる |
| スキルの更新 | スキルが変わるたびに、利用者が手動で取り込み直す | MCP サーバーを更新すると、スキルも更新される |
| Skills Extension に対応したクライアント | MCP サーバーからはツールだけが届く | スキルも標準の形式で届く |
| 処理手順 | 図とスライドの作成は、サブエージェント v-diagram-creator と、編集時の検査のフックがあることを前提にする | どちらも無いクライアントでも、図とスライドを最後まで作成できる |
| プラグインと MCP サーバーの両方からのスキルの配信 | プラグインだけがスキルを配信する | 両方を使用する環境でも、同じスキルは 1 つだけ表示される |

対象のスキルは v-slidev・v-drawio・v-evidence の 3 つとする。

次のものは対象外とする。

| 対象外 | 理由 |
|---|---|
| pecot-workflow のスキルの配信 | Epic #929 の範囲のため |
| claude.ai のコネクタのための、リモートの MCP サーバー | Epic #929 の範囲のため |
| 既存の利用者のための互換性の維持 | 利用者が、既存の利用者を気にしなくてよいと回答したため（2026-12-25）。スキルの呼び名や使い方は変更してよい |

## 背景

| 項目 | 現状（2026-12-25 に確認） |
|---|---|
| 利用者の状況 | AWS Quick のデスクトップ版で、pecot-visual の MCP サーバーと手動で取り込んだスキルを組み合わせて運用した。スキルの更新が非常に面倒だと述べている |
| Skills Extension | MCP サーバーからスキルを配信する標準の拡張（`io.modelcontextprotocol/skills`）。仕様は Beta |
| AWS Quick の対応状況 | Skills Extension の[クライアントの対応状況の一覧](https://github.com/modelcontextprotocol/ext-skills/blob/main/docs/implementations.md)に記載が無い。[公式文書](https://docs.aws.amazon.com/quick/latest/userguide/what-is-desktop.html)によると、デスクトップ版はローカルの MCP サーバーとファイルを使用できる。ツール以外の MCP サーバーの機能を使用できるかは、確認した公式文書に記載が無く、実機でも確認していない |
| ほかの MCP サーバーの例 | 同じ一覧に、Skills Extension に対応していないクライアントのために、スキルを読み出すツールも提供する MCP サーバーがある（Capgo・SkillzBench など） |
| スキルのプラグインへの依存 | v-drawio と v-slidev は、図の作成を v-diagram-creator に任せる。v-slidev は、`pages/` などの編集時の検査をフックに任せる。v-evidence はどちらにも依存しない |
| 制約 | Claude Code の文書は、claude.ai のプロジェクトのスレッド・`claude -p`・GitHub Actions を、MCP から届くスキルの対象外と記載している。これらの環境では、今後もプラグインが必要になる |

この spec で使う言葉:

| 言葉 | 意味 |
|---|---|
| Skills Extension | MCP サーバーがスキルを配信する、MCP の標準の拡張 |
| 対応クライアント | Skills Extension に対応したクライアント。Claude Code・VS Code の GitHub Copilot・Kiro など |
| 未対応クライアント | Skills Extension に対応していないクライアント |
| スキルの手順 | `SKILL.md` と、`SKILL.md` が参照するファイル（`references/` など）の内容 |

## Clarifications

### Session 2026-12-25

- Q: スキルの手順を返すツールを、AWS Quick の実機の確認を待たずに作りますか → A: 待たずに作る（最初のフェーズでツールを作り、AWS Quick で使えるようにします。）
- 2026-12-25 の plan のレビューで、利用者がリソースを MCP の標準の方法で提供するよう指摘した → スキルの手順とファイルを MCP の Resources で提供する。公式の SDK は Resources と Skills Extension を同時に提供するので、標準の形での配信も最初のフェーズに変更する。ツールを AWS Quick の実機の確認を待たずに作ることは変更しない

## User Scenarios & Testing *(mandatory)*

### User Story 1 - AWS Quick のデスクトップ版で、MCP サーバーだけでスキルを使用する (Priority: P1)

AWS Quick のデスクトップ版の利用者が、pecot-visual の MCP サーバーを追加する。スキルを取り込まずに、スライド・図・エビデンスの作成を依頼できる。

**Why this priority**: この Epic の目的そのもので、この User Story だけでもスキルを手動で更新する作業が無くなるため

**Independent Test**: スキルを取り込んでいない AWS Quick のデスクトップ版に MCP サーバーだけを追加し、エビデンスの作成を依頼して、xlsx が作成されることを確かめる

**Acceptance Scenarios**:

1. **Given** AWS Quick のデスクトップ版に pecot-visual の MCP サーバーだけを追加していて、pecot-visual のスキルを取り込んでいない, **When** 利用者がスクリーンショットを指定してエビデンスの作成を依頼する, **Then** v-evidence の手順に沿って xlsx が作成される
2. **Given** 1 と同じ状態, **When** 利用者が図の作成を依頼する, **Then** v-drawio の手順に沿って図が作成される
3. **Given** 1 と同じ状態, **When** 利用者がスライドの作成を依頼する, **Then** v-slidev の手順に沿ってスライドが作成される

---

### User Story 2 - MCP サーバーの更新だけで、スキルも更新する (Priority: P1)

利用者は MCP サーバーを新しいバージョンに更新する。スキルのための作業は無い。

**Why this priority**: 利用者が非常に面倒だと述べている作業を無くすため。US1 と同じ優先度にする

**Independent Test**: スキルの内容が異なる 2 つのバージョンの MCP サーバーを順に起動し、届くスキルの内容がそれぞれのバージョンのものであることを確かめる

**Acceptance Scenarios**:

1. **Given** 古いバージョンの MCP サーバーを使用している, **When** 利用者が、スキルの内容を変更した新しいバージョンに MCP サーバーを更新する, **Then** 利用者がスキルを操作しなくても、新しいバージョンのスキルが届く
2. **Given** 任意のバージョンの MCP サーバー, **When** クライアントがスキルを読み出す, **Then** そのバージョンのツールと一緒に公開したスキルの内容が届く

---

### User Story 3 - サブエージェントとフックを使用せずに、成果物を作成する (Priority: P2)

サブエージェント v-diagram-creator とフックを使用できないクライアントで、利用者が図とスライドを作成する。

**Why this priority**: v-evidence はこの変更が無くても使用できるが、図とスライドはこの変更が無いと手順の途中で止まるため

**Independent Test**: プラグインを導入せずに MCP サーバーだけを追加したクライアントで、図とスライドの作成を依頼し、成果物が作成されることを確かめる

**Acceptance Scenarios**:

1. **Given** v-diagram-creator を起動できないクライアント, **When** 利用者が図の作成を依頼する, **Then** エージェント自身が v-diagram-creator と同じ手順で図を作成し、表示用 HTML・PNG・PDF を書き出す
2. **Given** 編集時の検査のフックが動作しないクライアント, **When** エージェントがスライドのページを作成する, **Then** エージェントがスライドを検査し、違反を修正してから利用者に提示する

---

### User Story 4 - 対応クライアントに、標準の形式でスキルを配信する (Priority: P2)

対応クライアントの利用者が pecot-visual の MCP サーバーを追加する。クライアントは、届いたスキルを自分のスキルの一覧に表示する。利用者は、ほかのスキルと同じ方法で使用できる。

**Why this priority**: 標準の形式で配信すると、クライアントごとの方法を用意せずに済む。AWS Quick が Skills Extension に対応したときも、変更なしで使用できる

**Independent Test**: 対応クライアントに MCP サーバーだけを追加し、3 つのスキルが一覧に表示され、使用できることを確かめる

**Acceptance Scenarios**:

1. **Given** 対応クライアントに pecot-visual の MCP サーバーだけを追加している, **When** クライアントがスキルの一覧を取得する, **Then** v-slidev・v-drawio・v-evidence の 3 つが届く
2. **Given** 1 と同じ状態, **When** エージェントがスキルの参照するファイルを読む, **Then** `SKILL.md` に記載した相対パスのとおりに、ファイルの内容が届く
3. **Given** pecot-visual のプラグインを導入した Claude Code, **When** 利用者がスキルの一覧を表示する, **Then** pecot-visual のスキルがそれぞれ 1 つだけ表示される

### Edge Cases

- クライアントがファイルの書き込みやコマンドの実行をできないときは、どうなるか。エージェントはスキルの手順を実行できない理由を利用者に報告して終了する
- クライアントが MCP サーバーに無いスキルやファイルを読み出そうとしたときは、どうなるか。MCP サーバーは配信しているスキルの名前を含むエラーを返す

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: pecot-visual の MCP サーバーは、Resources を読めないクライアントのために、Resources と同じ内容を返すツールを提供しなければならない。このツールは最初のフェーズで作成し、AWS Quick のデスクトップ版が対応する MCP の機能の確認を、作成の前提にしてはならない
- **FR-002**: pecot-visual の MCP サーバーは、v-slidev・v-drawio・v-evidence の手順と、手順が参照するすべてのファイルを、MCP の標準の Resources と Skills Extension の仕様に従って配信しなければならない。この配信は、FR-001 のツールと同じ最初のフェーズで作成する
- **FR-003**: 未対応クライアントのエージェントは、FR-001 のツールだけで、利用者の依頼に合うスキルを選び、そのスキルの手順と、手順が参照するファイルを読み出せなければならない
- **FR-004**: 公開する MCP サーバーのパッケージは、同じバージョンのスキルの手順をすべて含まなければならない。MCP サーバーは、ほかの場所からスキルを取得してはならない
- **FR-005**: v-drawio と v-slidev の手順は、v-diagram-creator を起動できないクライアントで、エージェント自身が図を作成する方法を記載しなければならない
- **FR-006**: v-slidev の手順は、編集時の検査のフックが動作しないクライアントで、エージェントがスライドを検査する方法を記載しなければならない
- **FR-007**: スキルの手順が参照するファイルとアイコンは、プラグインを導入していないクライアントでも読み出せなければならない
- **FR-008**: プラグインを導入した環境では、プラグインと MCP サーバーの両方から同じスキルを配信してはならない
- **FR-009**: スキルの手順は、決定のカードを表示できないクライアントで、エージェントが利用者にメッセージで質問する方法を記載しなければならない
- **FR-010**: 利用者向けの文書に、AWS Quick のデスクトップ版に MCP サーバーを追加する手順を記載しなければならない

### Key Entities

- **スキル**: `SKILL.md` と、`SKILL.md` が参照するファイルから成る。プラグインと MCP サーバーは、同じ 1 つの原本から配信する
- **MCP サーバーのパッケージ**: npm に公開する `@pecot/visual-mcp`。ツールとスキルを同じバージョンで含む
- **クライアント**: MCP サーバーに接続するアプリケーション。Skills Extension・サブエージェント・フックに対応しているかが、それぞれ異なる

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: AWS Quick のデスクトップ版で、MCP サーバーだけを追加した状態から、スライド・図・エビデンスの 3 つをすべて作成できる
- **SC-002**: スキルの更新のための利用者の手動の作業が、0 件になる
- **SC-003**: 公開したどのバージョンでも、届くスキルの内容が、同じバージョンのリポジトリのスキルと一致する
- **SC-004**: 対応クライアントに MCP サーバーだけを追加すると、3 つのスキルがすべて一覧に表示される
- **SC-005**: プラグインを導入した Claude Code のスキルの一覧で、pecot-visual のスキルの重複が 0 件になる

## Assumptions

- AWS Quick のデスクトップ版は、ローカルで起動する MCP サーバーのツールを使用できる。公式文書に記載があり、利用者が pecot-visual の MCP サーバーとスキルを組み合わせて運用した実績もある
- AWS Quick のデスクトップ版でスキルを使用できることは、ツールを公開した後に、利用者が自分の端末で確認する。クラウドの環境からは操作できない
- サブエージェントを使用できないクライアントでは、v-drawio はインフォグラフィックの案を 1 つだけ作成する。4 つの案を並行して作成できないため
- MCP サーバーの更新の方法（起動のたびに最新のバージョンを取得するか、バージョンを固定するか）は、クライアントの設定で利用者が選ぶ
- Skills Extension の仕様は Beta のため、変更されることがある。使用している MCP の公式の SDK の実装に従う
