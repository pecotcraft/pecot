// pr_restack の push の時間切れ（10 分）だけを 1 秒にする。子プロセスのサーバに --import で読み込ませる
const timeout = AbortSignal.timeout.bind(AbortSignal)
AbortSignal.timeout = milliseconds => timeout(milliseconds === 600_000 ? 1000 : milliseconds)
