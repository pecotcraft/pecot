## 0.1.2 (2026-11-30)

### 🩹 Fixes

- w-active・w-quick の計画の前の clarify は、AskUserQuestion をやめ、決定のカードで 1 問ずつ聞き、答えを受けてから次へ進む。 ([#978](https://github.com/pecotcraft/pecot/pull/978), [#971](https://github.com/pecotcraft/pecot/issues/971))
  答えは利用者自身の答えだけを受け、c-coordinate は clarify の質問で待つスレッドを推奨どおりに再開させない。

- GitHub 公式の MCP を、全部の toolset を開く `/x/all` に features を付けた URL 1 本でつなぐ。 ([#984](https://github.com/pecotcraft/pecot/pull/984), [#983](https://github.com/pecotcraft/pecot/issues/983))
  pecot-c の README の入れ方に、コネクタの名前 `GitHub-projects` と URL を書いた。

- `c-coordinate` が、リポ・ボード・RC の作業場所をプロジェクト指示の表から読まず、つないだリポ・リポの pecot の設定・端末の一覧から読む。 ([#989](https://github.com/pecotcraft/pecot/pull/989), [#987](https://github.com/pecotcraft/pecot/issues/987))
  利用者にプロジェクト指示へ値を書くよう頼む手順と、「pecot の値」の表をなくした。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.1.1 (2026-11-30)

### 🩹 Fixes

- w-active・w-quick は、計画の承認をプランモードで取らず、Issue に投稿した計画への利用者の答えで取る。 ([#965](https://github.com/pecotcraft/pecot/pull/965), [#963](https://github.com/pecotcraft/pecot/issues/963))
  承認を待つ間はカードを `Needs Attention` にして実装に触れない。ExitPlanMode の後のフックを外した。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

## 0.1.0 (2026-11-29)

### 🚀 Features

- claude.ai のプロジェクトの coordinator 向けのプラグイン pecot-c を出した。 ([#947](https://github.com/pecotcraft/pecot/pull/947), [#800](https://github.com/pecotcraft/pecot/issues/800))
  スキル `c-coordinate` が、Ready の Issue を RC の作業場所とクラウドのスレッドに割り振り、利用者に上げる判断を決める。
  プロジェクトに固有の値は、プロジェクト指示の「pecot の値」の表から読む。

### ❤️ Thank You

- Kohei Hayakawa @kouhei0831

<!-- この行は初回リリース前に必要。nx release は先頭へ追記する -->
