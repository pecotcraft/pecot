---
paths:
  - "plugins/*/skills/**"
  - "plugins/*/agents/**"
  - "plugins/pecot-workflow/cli/templates/**"
  - ".claude/skills/**"
  - ".claude/rules/**"
  - "**/CLAUDE.md"
---

# エージェントが指示として読む文書の確認

スキル・エージェントの定義・テンプレート・CLAUDE.md・rule を変更したときは、計画のシナリオを子の Claude Code で確認します。
エージェントの動作は文書の文だけからは決まらないので、変更した文書を読み込ませて、実際の動作を確認します。

## 確認の方法

1. シナリオの When の操作にあたる依頼の文を作成する
2. 変更した文書を読み込んだ子の Claude Code に、依頼の文を 1 度送信する
   - スキルを変更したときの確認と修正の手順は、`skill-writing` スキルの Step 6 に従う
   - 起動の方法と権限は、`agent-cli-check` スキルに従う
   - テスト環境に書き込むシナリオは `sandbox-check` スキルに従う
3. 依頼の文・起動のコマンド・出力を `.pecot/work/<Issue番号>/` に保存する

## PR への記載

PR の Verified ではシナリオの見出しの下に `- 実行 — <commit> の作業ツリーの文書で 1 度` の 1 項目を記載します。
その項目の下に、次の内容を記載します。

- 子の Claude Code の起動に使用したコマンドと、依頼の文
- 出力の返信とツールの呼び出し。出力の文は変更しない
- stream-json の全文。`<details>` で折りたたむ。PR の本文の上限（65,536 文字）を超えるときは、ツールの呼び出しを順に抜き出した一覧にする
