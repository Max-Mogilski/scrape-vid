import { execSync, exec } from 'child_process'
import { promisify } from 'util'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import { emitEvent, getJob } from './jobs'
import { getRandomCTA, getShuffledCTAs } from './cta-copy'
import { createUploadUrl, uploadFile, schedulePost, buildSchedule } from './postbridge'

import {
  getLibraryBase,
  getStitchedBase,
  readChannelMeta,
  writeChannelMeta,
  markAsStitched,
  markAsScheduled,
} from './library'

const execAsync = promisify(exec)

export async function checkDependencies(): Promise<{ ok: boolean; missing: string[] }> {
  const missing: string[] = []
  for (const cmd of ['yt-dlp', 'ffmpeg', 'ffprobe']) {
    try {
      execSync(`which ${cmd}`, { stdio: 'ignore' })
    } catch {
      missing.push(cmd)
    }
  }
  return { ok: missing.length === 0, missing }
}

// Returns the ffmpeg binary that supports drawtext (libfreetype).
// Standard Homebrew ffmpeg intentionally omits libfreetype — only ffmpeg-full has it.
async function resolveFFmpegWithText(): Promise<string> {
  // 1. ffmpeg-full keg-only path (stable, version-independent)
  const fullBin = '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg'
  if (fs.existsSync(fullBin)) return fullBin

  // 2. Any ffmpeg on PATH that happens to have drawtext (custom build)
  try {
    const { stdout } = await execAsync('ffmpeg -filters 2>&1 | cat')
    if (stdout.includes('drawtext')) return 'ffmpeg'
  } catch {}

  throw new Error(
    'Text overlay requires ffmpeg-full (standard ffmpeg lacks libfreetype).\n' +
    'Install with: brew install ffmpeg-full'
  )
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 50)
}

function escapeFFmpegText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/:/g, '\\:')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/,/g, '\\,')
}

function wrapText(text: string, maxChars = 18): string[] {
  const words = text.split(' ')
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    if (!current) {
      current = word
    } else if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  return lines
}

function buildDrawtextFilter(lines: string[], canvasH = 1920): string {
  const lineHeight = 90
  const startY = Math.floor((canvasH - lines.length * lineHeight) / 2)
  return lines
    .map((line, i) => {
      const y = startY + i * lineHeight
      return `drawtext=text='${escapeFFmpegText(line)}':fontcolor=black:fontsize=80:x=(w-text_w)/2:y=${y}:font=Arial`
    })
    .join(',')
}

async function hasAudio(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execAsync(
      `ffprobe -v quiet -select_streams a:0 -show_entries stream=codec_name -of default=noprint_wrappers=1:nokey=1 "${filePath}"`
    )
    return stdout.trim().length > 0
  } catch {
    return false
  }
}

const TRIM_SECONDS = 2.5

async function stitchVideo(
  originalPath: string,
  ctaClipPath: string,
  outputPath: string,
  ctaText: string,
  withAudio: boolean,
  ffmpegBin = 'ffmpeg'
) {
  const lines = ctaText ? wrapText(ctaText) : []
  // White text + black border — readable on any CTA clip background
  const overlay = lines.length > 0
    ? lines
        .map((line, i) => {
          const y = 120 + i * 90
          return `drawtext=text='${escapeFFmpegText(line)}':fontcolor=white:fontsize=80:x=(w-text_w)/2:y=${y}:font=Arial:borderw=4:bordercolor=black@0.85`
        })
        .join(',') + ','
    : ''

  // Use input-level -t to cut the original to TRIM_SECONDS before decoding.
  // This is more reliable than the trim filter — avoids frozen-frame bugs with
  // VFR sources and the concat filter waiting on a long audio tail.
  const scaleOriginal =
    `[0:v]scale=1080:1920:force_original_aspect_ratio=decrease,` +
    `pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30[v0]`

  const scaleCTA =
    `[1:v]scale=1080:1920:force_original_aspect_ratio=decrease,` +
    `pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,${overlay}setsar=1[v1]`

  const filterWithAudio =
    `${scaleOriginal};` +
    `[0:a]aresample=44100,aformat=channel_layouts=stereo[a0];` +
    `${scaleCTA};` +
    `[1:a]aformat=channel_layouts=stereo[a1];` +
    `[v0][a0][v1][a1]concat=n=2:v=1:a=1[vout][aout]`

  const filterNoAudio =
    `${scaleOriginal};` +
    `[2:a]aformat=channel_layouts=stereo[a0];` +
    `${scaleCTA};` +
    `[1:a]aformat=channel_layouts=stereo[a1];` +
    `[v0][a0][v1][a1]concat=n=2:v=1:a=1[vout][aout]`

  const inputs = withAudio
    ? `-ss 0 -t ${TRIM_SECONDS} -i "${originalPath}" -i "${ctaClipPath}"`
    : `-ss 0 -t ${TRIM_SECONDS} -i "${originalPath}" -i "${ctaClipPath}" -f lavfi -t ${TRIM_SECONDS} -i "anullsrc=channel_layout=stereo:sample_rate=44100"`

  await execAsync(
    [
      `"${ffmpegBin}" -y`,
      inputs,
      `-filter_complex "${withAudio ? filterWithAudio : filterNoAudio}"`,
      '-map "[vout]" -map "[aout]"',
      '-c:v libx264 -preset fast -crf 23',
      '-c:a aac -ar 44100 -ac 2',
      `"${outputPath}"`,
    ].join(' ')
  )
}

export async function runDownloadJob(jobId: string): Promise<void> {
  const job = getJob(jobId)
  if (!job || job.config.type !== 'download') return
  job.status = 'running'

  const { config } = job
  try {
    const { ok, missing } = await checkDependencies()
    if (!ok) {
      throw new Error(
        `Missing tools: ${missing.join(', ')}. Run: brew install ${missing.join(' ')}`
      )
    }

    let channelUrl = config.channelUrl.trim().replace(/\/$/, '')
    // Normalize: @handle or bare name → full YouTube URL
    if (!channelUrl.startsWith('http')) {
      const handle = channelUrl.startsWith('@') ? channelUrl : `@${channelUrl}`
      channelUrl = `https://www.youtube.com/${handle}`
    }
    if (!channelUrl.includes('/shorts')) channelUrl += '/shorts'

    const channelSlug = (channelUrl.match(/@([^/]+)/) || [])[1] || 'channel'
    const channelFolder = path.join(getLibraryBase(), channelSlug)
    fs.mkdirSync(channelFolder, { recursive: true })

    const meta = readChannelMeta(channelFolder)
    const existingIds = new Set(Object.keys(meta))

    // Fetch enough playlist entries to find config.count *new* videos
    const fetchCount = existingIds.size + config.count + 20
    emitEvent(jobId, { type: 'log', message: `Fetching playlist info from ${channelUrl}...` })

    const { stdout: raw } = await execAsync(
      `yt-dlp --flat-playlist --print "%(title)s|||%(url)s|||%(view_count)s|||%(channel)s" --playlist-items "1:${fetchCount}" "${channelUrl}"`
    )

    type PlaylistEntry = { title: string; url: string; viewCount?: number; channelName?: string }

    const allEntries: PlaylistEntry[] = raw
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const parts = line.split('|||')
        const vc = parseInt(parts[2] ?? '', 10)
        const ch = parts[3]?.trim()
        return {
          title: parts[0] || 'Unknown',
          url: parts[1] || line,
          viewCount: isNaN(vc) ? undefined : vc,
          channelName: ch && ch !== 'NA' && ch !== 'none' ? ch : undefined,
        }
      })

    // Filter to only videos not yet in meta (deduplication)
    const newEntries = allEntries.filter((entry) => {
      const idMatch =
        entry.url.match(/[?&]v=([^&\s]+)/) ||
        entry.url.match(/shorts\/([^?&\s]+)/) ||
        entry.url.match(/youtu\.be\/([^?&\s]+)/)
      const videoId = idMatch?.[1]
      return videoId ? !existingIds.has(videoId) : true
    })

    const toDownload = newEntries.slice(0, config.count)

    emitEvent(jobId, {
      type: 'log',
      message: `Found ${allEntries.length} total, ${existingIds.size} already downloaded, fetching ${toDownload.length} new`,
    })

    let downloaded = 0, skipped = 0, failed = 0

    for (let i = 0; i < toDownload.length; i++) {
      const { title, url, viewCount, channelName } = toDownload[i]

      const idMatch =
        url.match(/[?&]v=([^&\s]+)/) ||
        url.match(/shorts\/([^?&\s]+)/) ||
        url.match(/youtu\.be\/([^?&\s]+)/)
      const videoId = idMatch?.[1] || `vid${existingIds.size + i + 1}`
      const outputPath = path.join(channelFolder, `${videoId}.mp4`)

      emitEvent(jobId, { type: 'video_found', index: i + 1, total: toDownload.length, title })

      if (fs.existsSync(outputPath)) {
        emitEvent(jobId, { type: 'video_skipped', index: i + 1, title })
        skipped++
        continue
      }

      try {
        emitEvent(jobId, {
          type: 'log',
          message: `[${i + 1}/${toDownload.length}] Downloading: ${title}`,
        })

        await execAsync(
          [
            'yt-dlp',
            '-f "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best"',
            '--merge-output-format mp4',
            `--output "${outputPath}"`,
            `"${url}"`,
          ].join(' ')
        )

        meta[videoId] = {
          title,
          url,
          downloadedAt: new Date().toISOString(),
          channelName,
          viewCount,
        }
        writeChannelMeta(channelFolder, meta)

        emitEvent(jobId, {
          type: 'video_downloaded',
          index: i + 1,
          title,
          id: videoId,
          path: outputPath,
        })
        downloaded++
      } catch (err) {
        emitEvent(jobId, { type: 'video_failed', index: i + 1, title, error: String(err) })
        failed++
      }
    }

    job.status = 'completed'
    emitEvent(jobId, {
      type: 'complete',
      total: toDownload.length,
      success: downloaded,
      failed,
      skipped,
    })
  } catch (err) {
    job.status = 'failed'
    emitEvent(jobId, { type: 'error', message: String(err) })
  }
}

export async function runStitchJob(jobId: string): Promise<void> {
  const job = getJob(jobId)
  if (!job || job.config.type !== 'stitch') return
  job.status = 'running'

  const { config } = job
  try {
    const { ok, missing } = await checkDependencies()
    if (!ok) throw new Error(`Missing tools: ${missing.join(', ')}`)

    const needsText = config.ctaTextMode !== 'none'
    const ffmpegBin = needsText ? await resolveFFmpegWithText() : 'ffmpeg'

    const ctaClipResolved = config.ctaClipPath.replace(/^~/, os.homedir())
    if (!fs.existsSync(ctaClipResolved)) {
      throw new Error(`CTA clip not found: ${config.ctaClipPath}`)
    }

    const today = new Date().toISOString().split('T')[0]
    const batchCTAs = config.ctaTextMode === 'batch' ? getShuffledCTAs() : []
    let stitched = 0, failed = 0

    for (let i = 0; i < config.videos.length; i++) {
      if (job.cancelled) break

      const { id, path: inputPath, channelSlug, title } = config.videos[i]

      const stitchedDir = path.join(getStitchedBase(), channelSlug, today)
      fs.mkdirSync(stitchedDir, { recursive: true })

      const ctaText =
        config.ctaTextMode === 'none' ? ''
        : config.ctaTextMode === 'manual' ? config.ctaText
        : config.ctaTextMode === 'batch' ? batchCTAs[i % batchCTAs.length]
        : getRandomCTA()

      const slug = ctaText ? slugify(ctaText) : 'cta'
      const outputPath = path.join(stitchedDir, `${id}_${slug}.mp4`)

      emitEvent(jobId, {
        type: 'log',
        message: `[${i + 1}/${config.videos.length}] Stitching: ${title}${ctaText ? ` — "${ctaText}"` : ''}`,
      })

      try {
        const audio = await hasAudio(inputPath)
        await stitchVideo(inputPath, ctaClipResolved, outputPath, ctaText, audio, ffmpegBin)
        markAsStitched(channelSlug, id, outputPath)
        emitEvent(jobId, { type: 'video_stitched', index: i + 1, title, outputPath })
        stitched++
      } catch (err) {
        emitEvent(jobId, { type: 'video_failed', index: i + 1, title, error: String(err) })
        failed++
      }
    }

    job.status = job.cancelled ? 'failed' : 'completed'
    emitEvent(jobId, {
      type: job.cancelled ? 'error' : 'complete',
      ...(job.cancelled
        ? { message: `Stopped after ${stitched} stitched` }
        : { total: config.videos.length, success: stitched, failed, skipped: 0 }),
    } as Parameters<typeof emitEvent>[1])
  } catch (err) {
    job.status = 'failed'
    emitEvent(jobId, { type: 'error', message: String(err) })
  }
}

export async function runScheduleJob(jobId: string): Promise<void> {
  const job = getJob(jobId)
  if (!job || job.config.type !== 'schedule') return
  job.status = 'running'

  const { config } = job

  const schedule = buildSchedule(config.videos.length, config.startDate, config.times, config.timezone)

  let success = 0, failed = 0

  const { signal } = job.abortController

  try {
    // Upload thumbnail once — reuse mediaId for every post
    let thumbMediaId: string | null = null
    if (config.thumbnailPath && fs.existsSync(config.thumbnailPath)) {
      emitEvent(jobId, { type: 'log', message: 'Uploading thumbnail…' })
      const thumbName = path.basename(config.thumbnailPath)
      const ext = thumbName.split('.').pop()?.toLowerCase() ?? 'jpg'
      const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg'
      const thumbSize = fs.statSync(config.thumbnailPath).size
      const { mediaId: tid, uploadUrl: tUrl } = await createUploadUrl(
        config.apiToken, thumbName, mimeType, thumbSize, signal
      )
      await uploadFile(tUrl, config.thumbnailPath, mimeType, signal)
      thumbMediaId = tid
      emitEvent(jobId, { type: 'log', message: '✓ Thumbnail uploaded' })
    }

    for (let i = 0; i < config.videos.length; i++) {
      if (job.cancelled) break

      const videoPath = config.videos[i].path
      const scheduledAt = schedule[i]
      const filename = path.basename(videoPath)

      emitEvent(jobId, {
        type: 'log',
        message: `[${i + 1}/${config.videos.length}] Uploading ${filename}…`,
      })

      try {
        const sizeBytes = fs.statSync(videoPath).size
        const { mediaId, uploadUrl } = await createUploadUrl(
          config.apiToken, filename, 'video/mp4', sizeBytes, signal
        )
        await uploadFile(uploadUrl, videoPath, 'video/mp4', signal)

        const mediaIds = thumbMediaId ? [mediaId, thumbMediaId] : [mediaId]
        await schedulePost(config.apiToken, {
          caption: config.caption,
          socialAccountId: config.socialAccountId,
          mediaIds,
          scheduledAt,
          signal,
        })

        const localTime = new Date(scheduledAt).toLocaleString('en-US', {
          timeZone: config.timezone,
          dateStyle: 'medium',
          timeStyle: 'short',
        })
        markAsScheduled(videoPath, scheduledAt)
        emitEvent(jobId, { type: 'log', message: `✓ Scheduled for ${localTime}` })
        success++
      } catch (err) {
        if (job.cancelled) break
        emitEvent(jobId, { type: 'video_failed', index: i + 1, title: filename, error: String(err), path: videoPath })
        failed++
      }

      if (i < config.videos.length - 1) await new Promise(r => setTimeout(r, 300))
    }

    job.status = job.cancelled ? 'failed' : 'completed'
    emitEvent(jobId, job.cancelled
      ? { type: 'error', message: `Stopped after ${success} scheduled` }
      : { type: 'complete', total: config.videos.length, success, failed, skipped: 0 }
    )
  } catch (err) {
    if (!job.cancelled) {
      job.status = 'failed'
      emitEvent(jobId, { type: 'error', message: String(err) })
    }
  }
}
