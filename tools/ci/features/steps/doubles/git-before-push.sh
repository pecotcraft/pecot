#!/usr/bin/env bash
# git の手前に置き、push の直前に GIT_BEFORE_PUSH のスクリプトを GIT_BEFORE_PUSH_TIMES 回まで実行する
if [ "${1:-}" = push ] && [ -n "${GIT_BEFORE_PUSH:-}" ]; then
  pushes=$(cat "$GIT_BEFORE_PUSH_COUNTER" 2> /dev/null || echo 0)
  echo $((pushes + 1)) > "$GIT_BEFORE_PUSH_COUNTER"
  if [ "$pushes" -lt "${GIT_BEFORE_PUSH_TIMES:-1}" ]; then
    bash "$GIT_BEFORE_PUSH" "$pushes" > /dev/null 2>&1
  fi
fi
exec "$REAL_GIT" "$@"
