---
name: skill-writing
description: pecot のプラグイン（pecot-c・pecot-w・pecot-v）のスキルを書く・直す手順。plugins/*/skills/ の SKILL.md と references を新しく書くとき、書き直すとき、一部を直すときに使う。
---

# pecot のスキルの書き方

**同じプラグインのスキルを読む→流れを組む→SKILL.md に流れを書く→決まりを references に書く→文を見直す→テストを通す。**

SKILL.md には流れだけを書き、細かい決まりは references に置く。

## 手順

### Step 1: 同じプラグインのスキルを読む

書く・直すスキルのほかに、同じプラグインの SKILL.md を 3 つ読み、それぞれが指す references も開く。3 つに満たなければ、あるものを全部読む。どのプラグインのスキルでも、pecot-w の次の 3 つを読む。

- `plugins/pecot-workflow/skills/w-active/SKILL.md`
- `plugins/pecot-workflow/skills/w-quick/SKILL.md`
- `plugins/pecot-workflow/skills/w-help/references/ask-user.md`

見出し・Step・リンクの形は、読んだスキルに合わせる。文は Step 5 の決まりに合わせる。

### Step 2: 流れを組む

スキルが起こされてから終わるまでにすることを、段に分けて並べる。1 つの段を 1 つの Step にする。並べた段の名前を `→` でつなぎ、太字の流れの 1 行にする。

### Step 3: SKILL.md に流れを書く

[SKILL.md と references の形](references/skill-md.md) のとおりに、frontmatter・題・流れの 1 行・Step を書く。

### Step 4: 決まりを references に書く

Step の本文に収まらない決まり・ツールの手順・表・例を、references のページに書く。置き場所とリンクの形は、[SKILL.md と references の形](references/skill-md.md) の「references」のとおりにする。

### Step 5: 文を見直す

書いた SKILL.md と references を、[文の決まり](references/wording.md) の節ごとに読み直して直す。

### Step 6: テストを通す

変えたスキルのプラグインで、スキルの本文を読むテストを動かす。スキルの名前・見出し・変えた文で検索し、当たるテストのファイルだけを動かす。

| プラグイン | テストの置き場所 | 動かし方 |
|:---|:---|:---|
| pecot-w | `plugins/pecot-workflow/cli/tests/skills/` | ルートで `pnpm exec nx run workflow-core:build` を打ってから、`plugins/pecot-workflow/cli` で `pnpm exec vitest run --project skills tests/skills/<ファイル>` |
| pecot-c | `plugins/pecot-coordinator/tests/skills/` | `plugins/pecot-coordinator` で `pnpm exec vitest run tests/skills/<ファイル>` |
| pecot-v | `plugins/pecot-visual/scripts/ci/tests/` | ルートで `BATS_LIB_PATH="$PWD/.githooks/scripts/test_report/bats:$PWD/node_modules" node_modules/.bin/bats plugins/pecot-visual/scripts/ci/tests/<ファイル>` |

テストが本文の文をそのまま確かめているときは、テストと本文を同じ commit で直す。commit すると、pre-commit の文の規則（`check-text`）が SKILL.md と references を確かめる。外れた文は、Step 5 の決まりに合う形で直す。
