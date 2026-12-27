#!/usr/bin/env bash
# timeout のテストダブル。受け取った引数を記録し、制限時間に達したときの終了コード 124 で終了する
echo "$*" >> "$TIMEOUT_DOUBLE_LOG"
exit 124
