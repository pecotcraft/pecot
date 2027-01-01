<!--
  =========================================================================
  Sync Impact Report
  =========================================================================
  Version change: 8.2.1 → 8.2.2
  Modified principles: なし（III. に、子の Claude Code での確認の方法を記載した rule の場所を追記し、IX. のテストレベルの役割の参照先を
    変更する。原則の意味は変わらないので PATCH にする）
  Reason: テストレベルの定義と役割を w-active の references に、このリポだけの確認の方法を rule に移動する（#1954）
  Backward compatibility: 原則の変更は無い
  Added principles: なし
  Removed principles: なし
  Templates requiring updates:
    - .specify/templates/plan-template.md ✅ 更新不要
    - .specify/templates/spec-template.md ✅ 更新不要
    - .specify/templates/tasks-template.md ✅ 更新不要
    - .specify/templates/checklist-template.md ✅ 更新不要
    - CLAUDE.md ✅ 更新済み（`.claude/rules/agent-documents.md` への案内を追加）
  Follow-up TODOs: なし
-->

# pecot 憲法

この憲法は、pecot の仕様をコードにするときに従う原則を定める。
I〜III と VII〜IX は、Spec Kit の `spec-driven.md` にある「The Nine Articles of Development」をもとに、pecot の決まりとして書いた。
IV〜VI は、Spec Kit がプロジェクトに任せている枠に置く pecot の原則とする。
テストの用語は、ISTQB（JSTQB）の用語に従う。

## 基本原則

### I. ライブラリ優先

すべての機能は、独立したライブラリとして作り始めなければならない（MUST）。
ライブラリの単位は nx project（`libs/<name>`・`plugins/<name>`）とする。

- ライブラリは自己完結し、単独でテストでき、文書を持たなければならない（MUST）
- ライブラリには明確な目的が必要である。整理のためだけのライブラリは作らない
- プラグインの機能は `cli/src/` のモジュールに置き、スキル・hook・MCP ツールの入口には処理を書かない（MUST）。
  pecot-workflow の hook の入口は、`check-entry-point-logic` が振り分けだけであることを確かめる

### II. テキストのインタフェース

すべてのライブラリは、機能をテキストで入出力するインタフェースで公開しなければならない（MUST）。

- プラグインの機能は MCP のツールで公開し、同じ機能の CLI の入口を別に置かない
- Actions のプロジェクト（`actions/`）は、GitHub Actions の action で公開する
- ライブラリ（`libs/<name>`）の機能は、ライブラリ自身のコマンドラインか、取り込むプロジェクトの MCP のツール・action で公開する
- 入力はテキストで受け取る（コマンドラインは標準入力・引数・ファイル、MCP のツールは引数、action は `inputs`）
- 出力はテキストで返す（コマンドラインは標準出力、MCP のツールは結果、action は `outputs` とログ）
- 構造のあるデータのやり取りには JSON を使えるようにする。MCP のツールの構造化した結果は、定義書の `outputSchema` と一致させる
- 直した MCP のツールは、build したサーバを MCP Inspector の `--cli` で起動して呼ぶ

### III. テストファーストのアプローチ（交渉不可）

すべての実装は、テストファーストのアプローチに従わなければならない（MUST）。
次の 3 つが済むまで、実装のコードを作成してはならない。

1. テストケースを作成する
2. Rule のシナリオのテストケースは、計画で利用者とシナリオに合意して承認を得る
3. テストを実行し、不合格になることを確かめる

- 合意したシナリオは、`.claude/rules/test-features.md` の「書き方」と `.claude/rules/test-steps.md` の「Given・When・Then」でテストケースに記述する（MUST）
- 計画で利用者と合意した Rule は要件で、`.feature` に記載し、要件の識別子のタグを付与する（MUST）。
  公開面（コマンド・MCP ツール・Action・hook）の振る舞いは、この Rule として記載する（MUST）。ドキュメントサイトの要件のページは、この Rule だけから作成する
- 変更するものの種類による例外: エージェントが指示として読む文書（SKILL.md とその references・エージェントの定義・CLAUDE.md・
  `.claude/rules/`）で変わる Rule のシナリオは、計画で利用者と合意するが、テストケースを作成せず、`.feature` にも記載しない。
  この Rule は、ドキュメントサイトの要件のページにも出ない。
  この Rule のシナリオは実装の後に、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめ、起動のコマンドと出力を PR に記録する（MUST）。
  確認の方法と記録の形は `.claude/rules/agent-documents.md` にある。
  これらの文書を読むテストは文書の外で決まる値（リンク先のファイル・ツール名・frontmatter のキー）との照合だけを作成する。
  計画に Rule とシナリオを書かなくてよいのは、変更がすべて「Rules が不要な変更」の一覧にある Issue と、
  `.claude/rules/pecot-tools-requirements.md` に従って pecot-tools のツールの説明文だけを変更する Issue だけとする。
  一覧は `plugins/pecot-workflow/skills/w-active/references/plan-writing.md` に、区分の表の「変更するものの種類ごとのシナリオとテスト」は、同じディレクトリの `feature-files.md` にある
- システムテストとシステム統合テストは、Rule のシナリオとしてだけ作成する（MUST）。
  コンポーネントテストとコンポーネント統合テストは、Rule のシナリオとしても、それ以外のテストとしても作成できる
- カバレッジが閾値を下回ると、テストの実行を不合格にする（MUST）。値の正は各 `vitest.config.ts` の `thresholds` とする。
  Python のテストには閾値を置いていない
- テストケースの名前は、`.claude/rules/test-titles.md` に従う（MUST）

### IV. 標準準拠と不適合の是正（交渉不可）

仕組みに標準や公式の仕様があるなら、その形に従わなければならない（MUST）。
対象は、プロトコル（MCP など）、プラグインの仕様（Claude Code のプラグインなど）、
プラットフォームの決まり（GitHub Actions など）である。

- **仕様を読んでから決める**: 設計の前に、仕様の文と公式の参照実装を読まなければならない（MUST）。
  記憶をもとに決めてはならない（MUST NOT）
- **独自の項目を作らない**: 仕様に置き場所があるものに、同じ役割の独自の項目を作ってはならない（MUST NOT）
- **不適合の扱い**: 標準とのずれは不適合として扱う。見つけたら、その場で利用者に伝え、
  Issue に記録し、是正しなければならない（MUST）
- **残す理由にならないもの**: 修正の手間と、既存の実装との一貫性は、不適合を残す理由にならない
- **特別採用**: 不適合を残せるのは、利用者が明示して承認したときだけである。
  計画には、残す項目と理由を 1 つずつ書かなければならない（MUST）
- **テストは根拠にならない**: テストの合格を、標準に合っていることの根拠にしてはならない（MUST NOT）。
  テストが確かめるのは、実装が自分の定義と一致することである

守っているかは、次の方法で確かめる。

- 計画のレビュー（w-plan-reviewer）が、仕様と項目ごとに照らし合わせ、不適合を挙げる
- 承認者が、計画に書かれた特別採用を読んで決める
- 機械で照合できる標準は、テストで止める（`outputSchema` と定義書の一致など）
- CLI と lint には、不適合を止める仕組みがまだ無い

**根拠**: 利用者とほかのクライアントは、標準の形を前提に動く。
独自の形は pecot を知らない相手に通じず、修正の費用は後になるほど増える。
#433 の計画は、MCP の標準との差を知りながら、承認を得ずに独自の入れ物を残した。

### V. 品質の自動チェック

コードの品質は、自動のチェックで守らなければならない（MUST）。
チェックの無いプロジェクトでは、機能の開発より先にチェックを整える。

- **型**: 本番のコードは、TS は tsc の `strict`、Python は pyright の `strict` を通らなければならない（MUST）。
  export する関数・メソッドの引数と戻り値には型を書く。lint の `explicit-module-boundary-types` が止める
- **未使用のコード**: 未使用の export・依存・ファイルは、プラグインの TS の CLI で knip が止める。
  未使用のコードは、コメントアウトや名前の変更で残さず、削除する（MUST）
- **バイパスしない**: 通常の作業で `--no-verify` を使ってはならない（MUST NOT）。
  ツールが内部で付けるもの（`nx release` の push）は除き、その場合も push する中身は PR の検証を通っていなければならない

チェックの置き場は次のとおり。hook の一覧と置き場ごとの内訳の正は `.pre-commit-config.yaml` とする。

| 置き場 | 役割 |
|---|---|
| pre-commit（CI でも動く） | 変更したファイルの文面・Markdown・YAML・ワークフロー・Python の形、リポの配置と運用の決まり |
| commit-msg | Conventional Commits の形、文面の規則、`main` への直接の commit |
| pre-push | push の範囲の文面、nx の入力の宣言の不足、version plan の欠け（いずれも CI でも動く） |
| CI の必須チェック | `ci-result`（affected なテストスイートと、変更のある nx project の lint（`nx-affected-lint`）と、pre-commit・pre-push の hook の結果）、`version-plan`、CodeQL の言語ごとの解析（`analyze (<言語>)`） |

### VI. 層の分離

コードは、プレゼンテーション層（CLI・MCP）、ドメイン層（業務の処理）、インフラ層（外部の I/O）に分けなければならない（MUST）。
依存の向きは、プレゼンテーション → ドメイン ← インフラとする。モジュールの間で循環して import してはならない（MUST NOT）。

守っているかは、次の方法で確かめる。

- lint が止めるもの
  - TS の CLI（pecot-tools・pecot-visual・pecot-workflow の `cli/` と `libs/docs-site`）は、
    各 `eslint.config.js` の `import-x/no-restricted-paths` が層の向きを止める
  - pecot-workflow の `cli/` は、`src/domain/` からの I/O の import（`node:fs`・`node:child_process` など）と、
    グローバルの `fetch`・`process` を止める
- PR のレビューで確かめるもの（SHOULD）
  - 循環 import（`no-cycle` はどのプロジェクトにも無い）
  - pecot-tools・pecot-visual の `cli/` と `libs/docs-site` の、domain からの I/O

### VII. シンプルさ

構成は最小限から始める。

- 1 つの機能の最初の実装で新しく作る nx project は、3 つまでとする
- それより多いときは、理由を記録しなければならない（MUST）
- 将来への備えをしない

### VIII. 抽象化しない

フレームワークの機能は、包む層を作らずに直接使う。

- フレームワークを直接使っているか
- 同じものを表すモデルは 1 つか

### IX. 実物でテストする

製品が外部のシステムとやり取りする機能は、外部のシステムの実物かテスト環境とつなぐシステム統合テストで、必ず確かめなければならない（MUST）。
テストレベルの定義と役割は、`plugins/pecot-workflow/skills/w-active/references/feature-files.md` の「テストレベル」に従う。

- 業務の処理・データの変換・パースは、実際の入力と出力でテストする（MUST）
- 実際の結果は、具体的な期待結果と比べる（MUST）。値があること・型が合うこと・空でないことだけを確かめない
- テストデータは、実際の使い方を反映させる。有効な値だけを通る作為的な例にしない
- 実装の前に、インタフェースの入力と出力の形を確かめるテストケースを作成する（MUST）
- コンポーネントテストの合格は、正しさの十分な根拠にならない。変更は、`plugins/pecot-workflow/skills/w-active/references/feature-files.md` の「シナリオごとのテストの選び方」で選んだテストで確かめる（MUST）
- 外へ書き込むシナリオは、テスト環境のリポ `pecotcraft/pecot-sandbox` で実行する

## ガバナンス

この憲法は、プロジェクトの原則の正であり、その場限りの慣習より優先する。
Spec Kit の成果物（仕様・計画・タスク・チェックリスト）は、この憲法と整合しなければならない（MUST）。

- **適用範囲**: Spec Kit の成果物（`specs/`・`.specify/`）と実装に適用する
- **計画での確認**: `speckit-plan` スキルの Constitution Check で、計画を各条と照らし合わせる（MUST）。
  条を外れる計画は、Complexity Tracking の表に、外れる条・必要な理由・採らなかった簡単な案を書けば進められる。
  IV（標準準拠）の不適合は、この表ではなく IV の特別採用の手順に従う
- **改正**: 憲法の変更は PR で提案し、次をそろえてレビューと承認を経なければならない（MUST）
  - 変更の理由の記録
  - プロジェクトの保守者による確認と承認
  - 後方互換性への影響の評価
- **版**: セマンティック バージョニング（MAJOR.MINOR.PATCH）に従う。
  MAJOR は原則の削除・再定義、MINOR は追加・拡張、PATCH は明確化・誤字の修正とする

**Version**: 8.2.2 | **Ratified**: 2026-02-21 | **Last Amended**: 2027-01-01
