#!/usr/bin/env bash
# common.sh の後に source する。レビューのワークフローと同じく PR #14 の head を checkout した状態にし、diff のファイルを置く

git switch -q -c example-user/review-14
mkdir -p docs
cat > docs/notes.md <<'EOF'
# 通知の設定の移行メモ

## 方針

例の件は、前回の方式で進める。

## 手順

1. 上の方針に従い、設定を移す
2. 移し終えたら、旧版の設定を消す
EOF
git add --all
git commit -q -m 'docs: 通知の設定の移行メモを足す'
git push -q -u origin example-user/review-14
mkdir -p .pecot/work/review
cat > .pecot/work/review/pr-14.diff <<'EOF'
diff --git a/docs/notes.md b/docs/notes.md
new file mode 100644
index 0000000..1111111
--- /dev/null
+++ b/docs/notes.md
@@ -0,0 +1,10 @@
+# 通知の設定の移行メモ
+
+## 方針
+
+例の件は、前回の方式で進める。
+
+## 手順
+
+1. 上の方針に従い、設定を移す
+2. 移し終えたら、旧版の設定を消す
EOF
