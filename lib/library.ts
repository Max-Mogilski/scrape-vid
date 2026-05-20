import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

export type VideoMeta = {
  title: string
  url: string
  downloadedAt: string
  channelName?: string
  viewCount?: number
  stitchedAt?: string
  stitchedPath?: string
}

export type ChannelMeta = Record<string, VideoMeta>

export type LibraryVideo = {
  id: string
  path: string
  channelSlug: string
  channelName?: string
  title: string
  url: string
  viewCount?: number
  downloadedAt: string
  isStitched: boolean
  stitchedPath?: string
}

export type StitchedVideo = {
  filename: string
  path: string
  channelSlug: string
  stitchedAt: string
  scheduledAt?: string   // when the schedule job ran
  scheduledFor?: string  // UTC ISO datetime it's posted at
}

export function getLibraryBase(): string {
  return path.join(os.homedir(), 'Desktop', 'LingoLock', 'Library')
}

export function getStitchedBase(): string {
  return path.join(os.homedir(), 'Desktop', 'LingoLock', 'Stitched')
}

export function readChannelMeta(channelFolder: string): ChannelMeta {
  const metaPath = path.join(channelFolder, '.meta.json')
  if (!fs.existsSync(metaPath)) return {}
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
  } catch {
    return {}
  }
}

export function writeChannelMeta(channelFolder: string, meta: ChannelMeta): void {
  fs.writeFileSync(path.join(channelFolder, '.meta.json'), JSON.stringify(meta, null, 2))
}

type ScheduleMeta = Record<string, { scheduledAt: string; scheduledFor: string }>

function getScheduleMetaPath(): string {
  return path.join(getStitchedBase(), '.scheduled.json')
}

function readScheduleMeta(): ScheduleMeta {
  const p = getScheduleMetaPath()
  if (!fs.existsSync(p)) return {}
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { return {} }
}

function writeScheduleMeta(meta: ScheduleMeta): void {
  fs.mkdirSync(getStitchedBase(), { recursive: true })
  fs.writeFileSync(getScheduleMetaPath(), JSON.stringify(meta, null, 2))
}

export function markAsScheduled(videoPath: string, scheduledFor: string): void {
  const meta = readScheduleMeta()
  meta[videoPath] = { scheduledAt: new Date().toISOString(), scheduledFor }
  writeScheduleMeta(meta)
}

export function markAsStitched(channelSlug: string, videoId: string, stitchedPath: string): void {
  const channelFolder = path.join(getLibraryBase(), channelSlug)
  const meta = readChannelMeta(channelFolder)
  if (meta[videoId]) {
    meta[videoId].stitchedAt = new Date().toISOString()
    meta[videoId].stitchedPath = stitchedPath
    writeChannelMeta(channelFolder, meta)
  }
}

export function scanLibrary(): LibraryVideo[] {
  const base = getLibraryBase()
  if (!fs.existsSync(base)) return []

  const videos: LibraryVideo[] = []

  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const channelSlug = entry.name
    const channelFolder = path.join(base, channelSlug)
    const meta = readChannelMeta(channelFolder)

    for (const file of fs.readdirSync(channelFolder)) {
      if (!file.endsWith('.mp4')) continue
      const id = file.replace('.mp4', '')
      const videoMeta = meta[id]
      if (!videoMeta) continue

      videos.push({
        id,
        path: path.join(channelFolder, file),
        channelSlug,
        channelName: videoMeta.channelName,
        title: videoMeta.title,
        url: videoMeta.url,
        viewCount: videoMeta.viewCount,
        downloadedAt: videoMeta.downloadedAt,
        isStitched: !!videoMeta.stitchedAt,
        stitchedPath: videoMeta.stitchedPath,
      })
    }
  }

  return videos.sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt))
}

export function scanStitched(): StitchedVideo[] {
  const base = getStitchedBase()
  if (!fs.existsSync(base)) return []

  const scheduleMeta = readScheduleMeta()
  const videos: StitchedVideo[] = []

  function walk(dir: string, channelSlug: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(fullPath, channelSlug)
      } else if (entry.name.endsWith('.mp4')) {
        const stat = fs.statSync(fullPath)
        const sched = scheduleMeta[fullPath]
        videos.push({
          filename: entry.name,
          path: fullPath,
          channelSlug,
          stitchedAt: stat.mtime.toISOString(),
          scheduledAt: sched?.scheduledAt,
          scheduledFor: sched?.scheduledFor,
        })
      }
    }
  }

  for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(path.join(base, entry.name), entry.name)
  }

  return videos.sort((a, b) => b.stitchedAt.localeCompare(a.stitchedAt))
}
