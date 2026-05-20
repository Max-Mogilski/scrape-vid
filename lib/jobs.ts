export type JobStatus = 'pending' | 'running' | 'completed' | 'failed'

export type JobEvent =
  | { type: 'log'; message: string }
  | { type: 'video_found'; index: number; total: number; title: string }
  | { type: 'video_downloaded'; index: number; title: string; id: string; path: string }
  | { type: 'video_skipped'; index: number; title: string }
  | { type: 'video_stitched'; index: number; title: string; outputPath: string }
  | { type: 'video_failed'; index: number; title: string; error: string; path?: string }
  | { type: 'complete'; total: number; success: number; failed: number; skipped: number }
  | { type: 'error'; message: string }

export type DownloadJobConfig = {
  type: 'download'
  channelUrl: string
  count: number
}

export type StitchJobConfig = {
  type: 'stitch'
  videos: Array<{ id: string; path: string; channelSlug: string; title: string }>
  ctaClipPath: string
  ctaTextMode: 'none' | 'random' | 'batch' | 'manual'
  ctaText: string
}

export type ScheduleJobConfig = {
  type: 'schedule'
  videos: Array<{ path: string }>
  thumbnailPath: string   // local path — uploaded once, reused for all posts
  apiToken: string
  socialAccountId: number
  caption: string
  startDate: string       // YYYY-MM-DD
  times: [string, string] // ["09:00", "18:00"] in the given timezone
  timezone: string        // IANA, e.g. "America/New_York"
}

export type JobConfig = DownloadJobConfig | StitchJobConfig | ScheduleJobConfig

export type Job = {
  id: string
  status: JobStatus
  config: JobConfig
  events: JobEvent[]
  listeners: Set<(event: JobEvent) => void>
  cancelled: boolean
  abortController: AbortController
}

const jobs = new Map<string, Job>()

export function createJob(id: string, config: JobConfig): Job {
  const job: Job = {
    id,
    status: 'pending',
    config,
    events: [],
    listeners: new Set(),
    cancelled: false,
    abortController: new AbortController(),
  }
  jobs.set(id, job)
  return job
}

export function getJob(id: string): Job | undefined {
  return jobs.get(id)
}

export function emitEvent(jobId: string, event: JobEvent) {
  const job = jobs.get(jobId)
  if (!job) return
  job.events.push(event)
  for (const listener of job.listeners) {
    listener(event)
  }
}

export function cancelJob(jobId: string): void {
  const job = jobs.get(jobId)
  if (job) {
    job.cancelled = true
    job.abortController.abort()
  }
}

export function addListener(jobId: string, listener: (event: JobEvent) => void): () => void {
  const job = jobs.get(jobId)
  if (!job) return () => {}
  job.listeners.add(listener)
  return () => job.listeners.delete(listener)
}
