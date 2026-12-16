---
pecot-workflow: patch
---

CUJ のテスト環境のリポの clone を、作業中のリポの外の `${XDG_CACHE_HOME:-~/.cache}/pecot/cuj/` の下に作成する。
子の Claude Code は、作業中のリポの `CLAUDE.md` と `.claude/rules/` を読み込まない。
clone は、PR がマージされた後の片付けで削除する。
