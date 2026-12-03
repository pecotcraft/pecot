---
name: japanese-writing
description: 日本語の文書を作成する手順。設計書・手順書・README・コミットメッセージ・Issue と PR の本文・コメント・SKILL.md を日本語で作成するときに、最初の文を書く前に使う。会話での応答には使わない。
---

# 日本語の文書の作成

**規則を読む→文書を書く→多義的な動詞を検出する。**

日本語の文書の作成を始めるときに使い、Step 3 を終えたら終わる。

## 手順

### Step 1: 規則を読む

[Claude が日本語を書くときの規則](references/rules.md) を、最後まで読む。

### Step 2: 文書を書く

見出しも含めた文書の全体を、[Claude が日本語を書くときの規則](references/rules.md) に従って書く。

### Step 3: 多義的な動詞を検出する

書いた文書にスクリプトを実行し、語義の多い動詞を検出する。ファイルに無い文（コミットメッセージなど）は、パスの代わりに `-` を指定し、標準入力から読ませる。

```bash
uv run "${CLAUDE_SKILL_DIR}/scripts/polysemous_verbs.py" <文書のパス>
```

検出された動詞は、[多義的な動詞の検出と判定](references/polysemous-verbs.md) の手順で、残すか置き換えるかを判定する。
