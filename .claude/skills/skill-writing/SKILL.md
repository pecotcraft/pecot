---
name: skill-writing
description: pecot のプラグイン（pecot-c・pecot-w・pecot-v）のスキルを書く・直す手順。plugins/*/skills/ の SKILL.md と references を新しく書くとき、書き直すとき、一部を直すときに使う。
---

# pecot のスキルの書き方

**同じプラグインのスキルを読む→流れを組む→SKILL.md に流れを書く→決まりを references に書く→文を見直す→テストを通す。**

SKILL.md には流れだけを書き、細かい決まりは references に置きます。

## 手順

### Step 1: 同じプラグインのスキルを読む

書く・直すスキルと同じプラグインの SKILL.md を 3 つ以上読み、それぞれが指す references を開きます。どのプラグインのスキルでも、pecot-w の次の 3 つを読みます。

- `plugins/pecot-workflow/skills/w-active/SKILL.md`
- `plugins/pecot-workflow/skills/w-quick/SKILL.md`
- `plugins/pecot-workflow/skills/w-help/references/ask-user.md`

見出し・Step・リンクの形は、読んだスキルに合わせます。文は Step 5 の決まりに合わせます。

### Step 2: 流れを組む

スキルが起こされてから終わるまでにすることを、段に分けて並べます。1 つの段が 1 つの Step です。並べた段の名前を `→` でつなぎ、太字の流れの 1 行にします。

### Step 3: SKILL.md に流れを書く

[SKILL.md と references の形](references/skill-md.md) のとおりに、frontmatter・題・流れの 1 行・Step を書きます。Step の本文は、その段ですることの 1〜3 文と、決まりを書いた references へのリンクにします。

### Step 4: 決まりを references に書く

Step の本文に収まらない決まり・ツールの手順・表・例を、references のページに書きます。置き場所とリンクの形は、[SKILL.md と references の形](references/skill-md.md) の「references」にあります。

### Step 5: 文を見直す

書いた SKILL.md と references を、[文の決まり](references/wording.md) の節ごとに読み直して直します。

### Step 6: テストを通す

変えたスキルのプラグインで、スキルの本文を読むテストを動かします。スキルの名前・見出し・変えた文で検索し、当たるテストのファイルだけを動かします。

| プラグイン | テストの置き場所 | 動かし方 |
|:---|:---|:---|
| pecot-w | `plugins/pecot-workflow/cli/tests/skills/` | ルートで `pnpm exec nx run workflow-core:build` を打ってから、`plugins/pecot-workflow/cli` で `pnpm exec vitest run --project skills tests/skills/<ファイル>` |
| pecot-c | `plugins/pecot-coordinator/tests/skills/` | `plugins/pecot-coordinator` で `pnpm exec vitest run tests/skills/<ファイル>` |
| pecot-v | `plugins/pecot-visual/scripts/ci/tests/` | ルートで `BATS_LIB_PATH="$PWD/.githooks/scripts/test_report/bats:$PWD/node_modules" node_modules/.bin/bats plugins/pecot-visual/scripts/ci/tests/<ファイル>` |

テストが本文の文をそのまま確かめているときは、テストと本文を同じ commit で直します。commit すると、pre-commit の文の規則（`check-text`）が SKILL.md と references を確かめます。外れた文は、Step 5 の決まりに合う形で直します。
