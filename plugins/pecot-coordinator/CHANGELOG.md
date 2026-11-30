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
