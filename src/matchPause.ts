// Yield before feeding another frame. In-flight decoder output is allowed to
// drain in order so a pause never requires flushing or rebuilding tracking IDs.
export class MatchPause {
  private pending?: Promise<void>
  private resume?: () => void
  get paused() {
    return !!this.pending
  }
  pause() {
    this.pending ??= new Promise<void>((resolve) => {
      this.resume = resolve
    })
  }
  play() {
    const resume = this.resume
    this.pending = undefined
    this.resume = undefined
    resume?.()
  }
  async wait(signal: AbortSignal) {
    while (this.pending) {
      signal.throwIfAborted()
      const cancel = () => this.play()
      signal.addEventListener('abort', cancel, { once: true })
      try {
        await this.pending
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    }
    signal.throwIfAborted()
  }
}
