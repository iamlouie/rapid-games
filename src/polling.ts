/**
 * Runs `task` repeatedly, waiting `intervalMs` after each run finishes so slow responses never overlap.
 * Requests are skipped while the tab is hidden. The loop ends when `task` resolves to `true`.
 * Returns a function that stops it.
 */
export function startPolling(task: () => Promise<boolean | void>, intervalMs: number): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const run = async () => {
    if (stopped) return
    let done = false
    if (!document.hidden) {
      try {
        done = (await task()) === true
      } catch {
        // Transient failure; the next run retries.
      }
    }
    if (!stopped && !done) timer = setTimeout(run, intervalMs)
  }

  void run()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
