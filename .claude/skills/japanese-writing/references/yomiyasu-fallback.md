# yomiyasu を既定の方法で実行できないとき

Step 4 で、yomiyasu の取得か読み込みに失敗したときと、ファイルに保存しない文書を推敲するときに読む。

## 取得に失敗したとき

前に取得した `.claude/skills/yomiyasu/` で推敲する。`.claude/skills/yomiyasu/` も無ければ推敲を省き、文書を yomiyasu で推敲できなかったことを最後の応答に記載する。

## Skill ツールが yomiyasu を読み込めないとき

Skill ツールが `Unknown skill: yomiyasu` を返したときは、`.claude/skills/yomiyasu/SKILL.md` を Read ツールで読み、その手順で推敲する。

## ファイルに保存しない文書

本文を yomiyasu で推敲し、yomiyasu が応答に出力した最終稿を使用する。コミットメッセージや、Write ツールの無い環境のコメントも、この方法で推敲する。
