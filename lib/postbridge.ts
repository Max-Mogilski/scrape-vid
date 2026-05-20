import * as fs from 'fs'

const BASE_URL = 'https://api.post-bridge.com'

export type PBAccount = {
  id: number
  platform: string
  username: string
}

async function pbFetch(token: string, path: string, init?: RequestInit & { signal?: AbortSignal }) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`PostBridge ${res.status}: ${text}`)
  }
  return res
}

export async function getYouTubeAccounts(token: string): Promise<PBAccount[]> {
  const res = await pbFetch(token, '/v1/social-accounts?platform=youtube&limit=50')
  const data = await res.json()
  return (data.data ?? []) as PBAccount[]
}

export async function createUploadUrl(
  token: string,
  name: string,
  mimeType: string,
  sizeBytes: number,
  signal?: AbortSignal
): Promise<{ mediaId: string; uploadUrl: string }> {
  const res = await pbFetch(token, '/v1/media/create-upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mime_type: mimeType, size_bytes: sizeBytes }),
    signal,
  })
  const data = await res.json()
  // API may return snake_case or camelCase
  return {
    mediaId: data.mediaId ?? data.media_id,
    uploadUrl: data.uploadUrl ?? data.upload_url,
  }
}

export async function uploadFile(
  uploadUrl: string,
  filePath: string,
  mimeType: string,
  signal?: AbortSignal
): Promise<void> {
  const buffer = fs.readFileSync(filePath)
  const res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType, 'Content-Length': String(buffer.byteLength) },
    body: buffer,
    signal,
  })
  if (!res.ok) throw new Error(`Upload failed: ${res.status}`)
}

export async function schedulePost(
  token: string,
  params: {
    caption: string
    socialAccountId: number
    mediaIds: string[]
    scheduledAt: string // ISO 8601 UTC
    signal?: AbortSignal
  }
): Promise<string> {
  const res = await pbFetch(token, '/v1/posts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      caption: params.caption,
      social_accounts: [params.socialAccountId],
      media: params.mediaIds,
      scheduled_at: params.scheduledAt,
    }),
    signal: params.signal,
  })
  const data = await res.json()
  return data.id as string
}

// Returns all scheduled post datetimes (UTC ISO) for a given social account
export async function getScheduledDates(
  token: string,
  socialAccountId: number,
  signal?: AbortSignal
): Promise<string[]> {
  const res = await pbFetch(
    token,
    `/v1/posts?social_account_id=${socialAccountId}&status=scheduled&limit=500`,
    { signal }
  )
  const data = await res.json()
  const posts: Array<{ scheduled_at?: string; scheduledAt?: string }> = data.data ?? data.posts ?? []
  return posts
    .map((p) => p.scheduled_at ?? p.scheduledAt ?? '')
    .filter(Boolean)
}

// Convert "YYYY-MM-DD" + "HH:MM" in a given IANA timezone to UTC ISO string
export function localToUTC(dateStr: string, timeStr: string, timezone: string): string {
  // Use a reference UTC instant and measure the offset in the target timezone
  const ref = new Date(`${dateStr}T${timeStr}:00Z`)
  const tzStr = ref.toLocaleString('en-US', {
    timeZone: timezone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  // tzStr format: "MM/DD/YYYY, HH:MM"
  const [datePart, hm] = tzStr.split(', ')
  const [mo, dy, yr] = datePart.split('/').map(Number)
  const [hr, mn] = hm.split(':').map(Number)
  const tzAsUTC = Date.UTC(yr, mo - 1, dy, hr, mn)
  const offsetMs = ref.getTime() - tzAsUTC

  const [y, m, d] = dateStr.split('-').map(Number)
  const [h, min] = timeStr.split(':').map(Number)
  const inputMs = Date.UTC(y, m - 1, d, h, min)
  return new Date(inputMs + offsetMs).toISOString()
}

// Generate N schedule slots: 2 per day starting from startDate.
// Skips any day where the first time slot is already in the past so every
// scheduled day always gets a full 2-post allocation.
export function buildSchedule(
  count: number,
  startDate: string,
  times: [string, string],
  timezone: string
): string[] {
  const now = Date.now()
  const slots: string[] = []
  let day = new Date(`${startDate}T12:00:00Z`)
  while (slots.length < count) {
    const dateStr = day.toISOString().slice(0, 10)
    const time1Utc = localToUTC(dateStr, times[0], timezone)
    if (new Date(time1Utc).getTime() <= now) {
      day = new Date(day.getTime() + 86400000)
      continue
    }
    for (const t of times) {
      if (slots.length >= count) break
      slots.push(localToUTC(dateStr, t, timezone))
    }
    day = new Date(day.getTime() + 86400000)
  }
  return slots
}
