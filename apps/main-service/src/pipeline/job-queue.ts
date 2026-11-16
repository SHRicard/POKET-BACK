export type Job = () => Promise<void>;

interface QueuedJob {
  key: string;
  run: Job;
}

/**
 * In-process FIFO queue with bounded concurrency and de-duplication by key.
 * Job state lives in MongoDB (recording statuses), so jobs interrupted by a
 * restart are re-enqueued at boot by `PipelineService`.
 */
export class JobQueue {
  private readonly pending: QueuedJob[] = [];
  private readonly activeKeys = new Set<string>();
  private runningCount = 0;

  constructor(
    private readonly concurrency: number,
    private readonly onJobError: (key: string, error: unknown) => void,
  ) {}

  /** Returns `false` when a job with the same key is already queued or running. */
  enqueue(key: string, run: Job): boolean {
    if (this.activeKeys.has(key)) return false;
    this.activeKeys.add(key);
    this.pending.push({ key, run });
    this.drain();
    return true;
  }

  private drain(): void {
    while (this.runningCount < this.concurrency) {
      const job = this.pending.shift();
      if (!job) return;
      this.runningCount += 1;
      void this.execute(job);
    }
  }

  private async execute(job: QueuedJob): Promise<void> {
    try {
      await job.run();
    } catch (error) {
      this.onJobError(job.key, error);
    } finally {
      this.runningCount -= 1;
      this.activeKeys.delete(job.key);
      this.drain();
    }
  }
}
