import { createJob, type JobConfig } from '@/lib/jobs'
import { runDownloadJob, runStitchJob, runScheduleJob } from '@/lib/processor'
import { randomUUID } from 'crypto'

export async function POST(request: Request) {
  const body = await request.json()

  let config: JobConfig

  if (body.type === 'download') {
    if (!body.channelUrl) {
      return Response.json({ error: 'channelUrl required' }, { status: 400 })
    }
    config = {
      type: 'download',
      channelUrl: body.channelUrl,
      count: Number(body.count) || 10,
    }
  } else if (body.type === 'stitch') {
    if (!Array.isArray(body.videos) || body.videos.length === 0) {
      return Response.json({ error: 'videos array required' }, { status: 400 })
    }
    config = {
      type: 'stitch',
      videos: body.videos,
      ctaClipPath: body.ctaClipPath || '',
      ctaTextMode: body.ctaTextMode || 'none',
      ctaText: body.ctaText || '',
    }
  } else if (body.type === 'schedule') {
    if (!Array.isArray(body.videos) || body.videos.length === 0) {
      return Response.json({ error: 'videos array required' }, { status: 400 })
    }
    if (!body.apiToken || !body.socialAccountId || !body.caption) {
      return Response.json({ error: 'apiToken, socialAccountId and caption required' }, { status: 400 })
    }
    config = {
      type: 'schedule',
      videos: body.videos,
      thumbnailPath: body.thumbnailPath ?? '',
      apiToken: body.apiToken,
      socialAccountId: Number(body.socialAccountId),
      caption: body.caption,
      startDate: body.startDate,
      times: body.times ?? ['08:00', '19:00'],
      timezone: body.timezone ?? 'America/New_York',
    }
  } else {
    return Response.json({ error: 'invalid job type' }, { status: 400 })
  }

  const jobId = randomUUID()
  createJob(jobId, config)

  if (config.type === 'download') {
    runDownloadJob(jobId).catch(() => {})
  } else if (config.type === 'stitch') {
    runStitchJob(jobId).catch(() => {})
  } else {
    runScheduleJob(jobId).catch(() => {})
  }

  return Response.json({ jobId })
}
