#!/usr/bin/env bash
# @eval の Scenario の準備。作業ディレクトリを、example-org/example-app をつないだ claude.ai のプロジェクトの coordinator の会話にする
set -euo pipefail

cat > CLAUDE.md <<'MD'
このセッションは、claude.ai のプロジェクトの coordinator です。プロジェクトにつないだリポジトリは example-org/example-app です。

プロジェクトのチャットとスレッドは、MCP サーバ thread のツールで読み書きします。チャットへの投稿は post_message です。
MD
