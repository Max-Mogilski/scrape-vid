'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import type { LibraryVideo, StitchedVideo } from '@/lib/library'
import type { JobEvent } from '@/lib/jobs'

type Tab = 'library' | 'stitched'
type StitchTextMode = 'none' | 'random' | 'manual' | 'batch'

type PBAccount = { id: number; platform: string; username: string }

// ─── Main page ───────────────────────────────────────────────────────────────

export default function Home() {
  // CTA clip config (persisted)
  const [ctaClipPath, setCtaClipPath] = useState('')
  const [ctaUploading, setCtaUploading] = useState(false)
  const ctaFileInputRef = useRef<HTMLInputElement>(null)

  // Library data
  const [tab, setTab] = useState<Tab>('library')
  const [libraryVideos, setLibraryVideos] = useState<LibraryVideo[]>([])
  const [stitchedVideos, setStitchedVideos] = useState<StitchedVideo[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)

  // Selection
  const [selected, setSelected] = useState<Set<string>>(new Set())

  // Download modal
  const [showDownload, setShowDownload] = useState(false)
  const [downloadChannel, setDownloadChannel] = useState('')
  const [downloadCount, setDownloadCount] = useState<10 | 25 | 50 | 100>(10)


  // Stitch modal (unified)
  const [showStitch, setShowStitch] = useState(false)
  const [ctaTextMode, setCtaTextMode] = useState<StitchTextMode>('random')
  const [ctaManualText, setCtaManualText] = useState('')

  // Video preview
  const [previewPath, setPreviewPath] = useState<string | null>(null)

  // Schedule modal
  const [showSchedule, setShowSchedule] = useState(false)
  const [retryVideos, setRetryVideos] = useState<Array<{ path: string }> | null>(null)
  const [pbToken, setPbToken] = useState('')
  const [pbAccounts, setPbAccounts] = useState<PBAccount[]>([])
  const [pbAccountId, setPbAccountId] = useState<number | null>(null)
  const [pbCaption, setPbCaption] = useState('join 10k+ people learning instead of scrolling')
  const [pbStartDate, setPbStartDate] = useState('')
  const [pbTime1, setPbTime1] = useState('08:00')
  const [pbTime2, setPbTime2] = useState('19:00')
  const [pbTimezone, setPbTimezone] = useState('America/New_York')
  const [pbLoadingAccounts, setPbLoadingAccounts] = useState(false)
  const [pbAccountsError, setPbAccountsError] = useState('')
  const [pbThumbnailPath, setPbThumbnailPath] = useState('')
  const [pbThumbUploading, setPbThumbUploading] = useState(false)
  const pbThumbInputRef = useRef<HTMLInputElement>(null)

  // Job progress
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [jobKind, setJobKind] = useState<'download' | 'stitch' | 'schedule' | null>(null)
  const [jobEvents, setJobEvents] = useState<JobEvent[]>([])
  const [jobDone, setJobDone] = useState(false)
  const [jobSheetOpen, setJobSheetOpen] = useState(false)

  function startJob(jobId: string, kind: 'download' | 'stitch' | 'schedule') {
    setActiveJobId(jobId)
    setJobKind(kind)
    setJobSheetOpen(true)
    sessionStorage.setItem('activeJobId', jobId)
    sessionStorage.setItem('activeJobKind', kind)
  }

  function clearJob() {
    setActiveJobId(null)
    setJobKind(null)
    setJobEvents([])
    setJobDone(false)
    setJobSheetOpen(false)
    sessionStorage.removeItem('activeJobId')
    sessionStorage.removeItem('activeJobKind')
  }

  // ── Init ──
  useEffect(() => {
    const saved = localStorage.getItem('ctaClipPath')
    if (saved) setCtaClipPath(saved)
    const savedToken = localStorage.getItem('pbToken')
    if (savedToken) setPbToken(savedToken)
    const savedCaption = localStorage.getItem('pbCaption')
    const OLD_DEFAULT = 'Search "LingoLock" on the App Store to unlock socials by learning language.'
    if (savedCaption && savedCaption !== OLD_DEFAULT) setPbCaption(savedCaption)
    const savedThumb = localStorage.getItem('pbThumbnailPath')
    if (savedThumb) setPbThumbnailPath(savedThumb)
    const savedAccountId = localStorage.getItem('pbAccountId')
    if (savedAccountId) setPbAccountId(Number(savedAccountId))
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    setPbStartDate(tomorrow)
    // Restore in-progress job after page reload
    const savedJobId = sessionStorage.getItem('activeJobId')
    const savedJobKind = sessionStorage.getItem('activeJobKind') as 'download' | 'stitch' | 'schedule' | null
    if (savedJobId && savedJobKind) {
      setActiveJobId(savedJobId)
      setJobKind(savedJobKind)
      setJobSheetOpen(false) // show as pill, not full sheet
    }
  }, [])

  // ── Library fetch ──
  const fetchLibrary = useCallback(async () => {
    setLibraryLoading(true)
    try {
      const [libRes, stitRes] = await Promise.all([
        fetch('/api/library?view=library'),
        fetch('/api/library?view=stitched'),
      ])
      const { videos: lib } = await libRes.json()
      const { videos: stit } = await stitRes.json()
      setLibraryVideos(lib ?? [])
      setStitchedVideos(stit ?? [])
    } finally {
      setLibraryLoading(false)
    }
  }, [])

  useEffect(() => { fetchLibrary() }, [fetchLibrary])

  // ── SSE subscription ──
  useEffect(() => {
    if (!activeJobId) return
    setJobEvents([])
    setJobDone(false)

    const es = new EventSource(`/api/jobs/${activeJobId}`)
    es.onmessage = (e) => {
      const event = JSON.parse(e.data) as JobEvent
      setJobEvents((prev) => [...prev, event])
      if (event.type === 'complete' || event.type === 'error') {
        setJobDone(true)
        es.close()
        fetchLibrary()
      }
    }
    es.onerror = () => { setJobDone(true); es.close() }
    return () => es.close()
  }, [activeJobId, fetchLibrary])

  // ── Helpers ──
  function toggleSelect(p: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      next.has(p) ? next.delete(p) : next.add(p)
      return next
    })
  }

  const currentVideos: Array<LibraryVideo | StitchedVideo> =
    tab === 'library' ? libraryVideos : stitchedVideos
  const allSelected =
    currentVideos.length > 0 && selected.size === currentVideos.length

  function toggleSelectAll() {
    if (allSelected) {
      setSelected(new Set())
    } else {
      setSelected(new Set(currentVideos.map((v) => v.path)))
    }
  }

  // ── Start download ──
  async function startDownload() {
    if (!downloadChannel.trim()) return
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'download', channelUrl: downloadChannel, count: downloadCount }),
    })
    const { jobId } = await res.json()
    setShowDownload(false)
    startJob(jobId, 'download')
  }

  // ── Start stitch ──
  async function startStitch() {
    const videos = libraryVideos
      .filter((v) => selected.has(v.path))
      .map(({ id, path, channelSlug, title }) => ({ id, path, channelSlug, title }))
    if (!videos.length) return

    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'stitch',
        videos,
        ctaClipPath,
        ctaTextMode,
        ctaText: ctaManualText,
      }),
    })
    const { jobId } = await res.json()
    setShowStitch(false)
    setSelected(new Set())
    startJob(jobId, 'stitch')
  }

  // ── PostBridge: fetch accounts ──
  async function fetchPBAccounts(token = pbToken) {
    if (!token.trim()) return
    setPbLoadingAccounts(true)
    setPbAccountsError('')
    try {
      const res = await fetch(`/api/postbridge?token=${encodeURIComponent(token)}`)
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setPbAccounts(data.accounts ?? [])
      const firstId = data.accounts?.[0]?.id
      if (firstId && !pbAccountId) {
        setPbAccountId(firstId)
        localStorage.setItem('pbAccountId', String(firstId))
      }
      localStorage.setItem('pbToken', token)
    } catch (err) {
      setPbAccountsError(String(err))
    } finally {
      setPbLoadingAccounts(false)
    }
  }

  // ── PostBridge: thumbnail picker ──
  async function handleThumbFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setPbThumbUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch('/api/upload-image', { method: 'POST', body: fd })
      const data = await res.json()
      if (data.path) {
        setPbThumbnailPath(data.path)
        localStorage.setItem('pbThumbnailPath', data.path)
      }
    } finally {
      setPbThumbUploading(false)
    }
  }

  // ── Auto-load accounts when modal opens ──
  useEffect(() => {
    if (showSchedule && pbToken && pbAccounts.length === 0) {
      fetchPBAccounts(pbToken)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSchedule])

  // ── Start schedule ──
  async function startSchedule() {
    if (!pbAccountId || !pbCaption.trim() || !pbStartDate) return
    let videos = retryVideos ?? stitchedVideos
      .filter((v) => selected.has(v.path))
      .map(({ path }) => ({ path }))
    // Always schedule in pairs so every day gets exactly 2 posts
    if (videos.length % 2 !== 0) videos = videos.slice(0, videos.length - 1)
    if (!videos.length) return

    localStorage.setItem('pbCaption', pbCaption)

    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'schedule',
        videos,
        thumbnailPath: pbThumbnailPath,
        apiToken: pbToken,
        socialAccountId: pbAccountId,
        caption: pbCaption,
        startDate: pbStartDate,
        times: [pbTime1, pbTime2],
        timezone: pbTimezone,
      }),
    })
    const { jobId } = await res.json()
    setShowSchedule(false)
    setRetryVideos(null)
    setSelected(new Set())
    startJob(jobId, 'schedule')
  }

  // ── Pick CTA file ──
  function pickCTAFile() {
    ctaFileInputRef.current?.click()
  }

  async function handleCTAFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''

    setCtaUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch('/api/cta-clip', { method: 'POST', body: fd })
      const data = await res.json()
      if (data.path) {
        setCtaClipPath(data.path)
        localStorage.setItem('ctaClipPath', data.path)
      }
    } finally {
      setCtaUploading(false)
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-white text-gray-900 font-sans">

      {/* ── Top bar ── */}
      <header className="border-b border-gray-200 px-6 h-14 flex items-center">
        <span className="font-bold text-sm tracking-widest uppercase">ShortFactory</span>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-6">

        {/* ── CTA clip card ── */}
        <div className="mb-6 border border-gray-200 rounded-xl p-4 flex items-center gap-4 bg-white">
          <input
            ref={ctaFileInputRef}
            type="file"
            accept="video/mp4,video/*"
            className="hidden"
            onChange={handleCTAFileChange}
          />
          {ctaClipPath ? (
            <>
              <div className="w-14 h-14 bg-gray-100 rounded-lg overflow-hidden shrink-0">
                <img
                  src={`/api/thumbnail?path=${encodeURIComponent(ctaClipPath)}`}
                  alt=""
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate">
                  {ctaClipPath.split('/').pop()}
                </p>
                <p className="text-[11px] text-gray-400 uppercase tracking-widest mt-0.5">
                  Ready to stitch
                </p>
              </div>
              <button
                onClick={pickCTAFile}
                disabled={ctaUploading}
                className="text-sm px-3 py-1.5 border border-gray-200 rounded-lg hover:border-gray-400 text-gray-600 disabled:opacity-40"
              >
                {ctaUploading ? 'Uploading…' : 'Replace'}
              </button>
              <button
                onClick={() => { setCtaClipPath(''); localStorage.removeItem('ctaClipPath') }}
                className="text-gray-300 hover:text-gray-600 text-lg leading-none px-1"
                title="Remove CTA clip"
              >
                ×
              </button>
            </>
          ) : (
            <>
              <div className="w-14 h-14 bg-gray-100 rounded-lg shrink-0 flex items-center justify-center text-gray-300 text-xl">
                +
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-gray-500">No CTA clip</p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Wybierz plik MP4 ze swojego dysku
                </p>
              </div>
              <button
                onClick={pickCTAFile}
                disabled={ctaUploading}
                className="text-sm font-medium bg-black text-white px-4 py-2 rounded-lg hover:bg-gray-800 disabled:opacity-40"
              >
                {ctaUploading ? 'Uploading…' : 'Add CTA clip'}
              </button>
            </>
          )}
        </div>

        {/* ── Tab bar ── */}
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-1">
            {(['library', 'stitched'] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => { setTab(t); setSelected(new Set()) }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  tab === t ? 'bg-black text-white' : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                {t === 'library' ? 'Library' : 'Stitched'}{' '}
                <span className={`text-xs ${tab === t ? 'text-gray-400' : 'text-gray-400'}`}>
                  {t === 'library' ? libraryVideos.length : stitchedVideos.length}
                </span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {/* ── Active job pill ── */}
            {activeJobId && (
              <div className="flex items-center gap-2 bg-gray-900 text-white rounded-lg px-3 py-1.5">
                {!jobDone && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />}
                <span className="text-xs font-medium whitespace-nowrap">
                  {jobDone
                    ? `${jobKind === 'stitch' ? 'Stitching' : jobKind === 'download' ? 'Download' : 'Scheduling'} done`
                    : `${jobKind === 'stitch' ? 'Stitching' : jobKind === 'download' ? 'Downloading' : 'Scheduling'}…`}
                </span>
                <button
                  onClick={() => setJobSheetOpen(true)}
                  className="text-xs text-gray-400 hover:text-white underline underline-offset-2 whitespace-nowrap"
                >
                  Log
                </button>
                {!jobDone && (
                  <button
                    onClick={async () => { await fetch(`/api/jobs/${activeJobId}`, { method: 'DELETE' }) }}
                    className="text-xs font-semibold bg-red-600 hover:bg-red-500 px-2 py-0.5 rounded"
                  >
                    Stop
                  </button>
                )}
                {jobDone && (
                  <button onClick={clearJob} className="text-gray-400 hover:text-white text-base leading-none px-0.5">
                    ×
                  </button>
                )}
              </div>
            )}
            {currentVideos.length > 0 && (
              <button
                onClick={toggleSelectAll}
                className="text-sm text-gray-500 hover:text-gray-900"
              >
                {allSelected ? 'Deselect all' : 'Select all'}
              </button>
            )}
            <button
              onClick={() => setShowDownload(true)}
              className="flex items-center gap-1.5 bg-black text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-800"
            >
              <DownloadIcon /> Download videos
            </button>
          </div>
        </div>

        {/* ── Grid ── */}
        {libraryLoading ? (
          <div className="py-24 text-center text-sm text-gray-400">Loading library...</div>
        ) : currentVideos.length === 0 ? (
          <EmptyState tab={tab} onDownload={() => setShowDownload(true)} />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 pb-24">
            {currentVideos.map((video) => (
              <VideoCard
                key={video.path}
                video={video}
                isSelected={selected.has(video.path)}
                onToggle={() => toggleSelect(video.path)}
                onPreview={() => setPreviewPath(video.path)}
                onDelete={async () => {
                  await fetch(`/api/library?path=${encodeURIComponent(video.path)}`, { method: 'DELETE' })
                  setSelected(prev => { const n = new Set(prev); n.delete(video.path); return n })
                  fetchLibrary()
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* ── Action bar (sticky, shown on selection) ── */}
      {selected.size > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 px-6 py-4 flex items-center justify-between shadow-lg">
          <p className="text-sm text-gray-600">
            <span className="font-semibold text-gray-900">{selected.size}</span> selected
          </p>
          {tab === 'library' && (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  const paths = Array.from(selected)
                  await Promise.all(
                    paths.map((p) => fetch(`/api/library?path=${encodeURIComponent(p)}`, { method: 'DELETE' }))
                  )
                  setSelected(new Set())
                  fetchLibrary()
                }}
                className="text-sm font-medium border border-red-200 text-red-600 px-5 py-2.5 rounded-lg hover:bg-red-50"
              >
                Delete {selected.size}
              </button>
              <button
                onClick={() => setShowStitch(true)}
                disabled={!ctaClipPath}
                className="text-sm font-medium bg-black text-white px-5 py-2.5 rounded-lg hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
                title={!ctaClipPath ? 'Add a CTA clip first' : undefined}
              >
                Stitch
              </button>
            </div>
          )}
          {tab === 'stitched' && (
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  const paths = Array.from(selected)
                  await Promise.all(
                    paths.map((p) => fetch(`/api/library?path=${encodeURIComponent(p)}`, { method: 'DELETE' }))
                  )
                  setSelected(new Set())
                  fetchLibrary()
                }}
                className="text-sm font-medium border border-red-200 text-red-600 px-5 py-2.5 rounded-lg hover:bg-red-50"
              >
                Delete {selected.size}
              </button>
              <button
                onClick={() => setShowSchedule(true)}
                className="text-sm font-medium bg-black text-white px-5 py-2.5 rounded-lg hover:bg-gray-800"
              >
                Schedule on YouTube
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Video preview ── */}
      {previewPath && (
        <VideoPreviewModal path={previewPath} onClose={() => setPreviewPath(null)} />
      )}

      {/* ── Download modal ── */}
      {showDownload && (
        <Modal onClose={() => setShowDownload(false)}>
          <h2 className="text-lg font-semibold mb-5">Download videos</h2>

          <label className="block text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">
            YouTube Channel
          </label>
          <input
            type="text"
            placeholder="@channelname or full URL"
            value={downloadChannel}
            onChange={(e) => setDownloadChannel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && startDownload()}
            autoFocus
            className="w-full border border-gray-200 rounded-lg px-3.5 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-black mb-5"
          />

          <label className="block text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">
            How many to pull
          </label>
          <div className="flex gap-2 mb-2">
            {([10, 25, 50, 100] as const).map((n) => (
              <button
                key={n}
                onClick={() => setDownloadCount(n)}
                className={`flex-1 py-2.5 rounded-lg text-sm font-medium border transition-colors ${
                  downloadCount === n
                    ? 'bg-black text-white border-black'
                    : 'border-gray-200 text-gray-700 hover:border-gray-400'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-400 mb-5">
            Already-downloaded videos are skipped automatically.
          </p>

          <button
            onClick={startDownload}
            disabled={!downloadChannel.trim()}
            className="w-full bg-black text-white font-semibold py-3 rounded-lg hover:bg-gray-800 disabled:opacity-40 flex items-center justify-center gap-2"
          >
            <DownloadIcon /> Download
          </button>
        </Modal>
      )}

      {/* ── Stitch modal ── */}
      {showStitch && (
        <Modal onClose={() => setShowStitch(false)}>
          <h2 className="text-lg font-semibold mb-1">Stitch</h2>
          <p className="text-xs text-gray-400 mb-5">
            {selected.size} video{selected.size !== 1 ? 's' : ''} · first 2.5s + CTA clip
          </p>

          <label className="block text-xs font-semibold text-gray-400 uppercase tracking-widest mb-2">
            Text on CTA clip
          </label>
          <div className="flex gap-2 mb-1">
            {(['none', 'random', 'batch', 'manual'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setCtaTextMode(mode)}
                className={`flex-1 py-2 rounded-lg text-sm font-medium border transition-colors ${
                  ctaTextMode === mode
                    ? 'bg-black text-white border-black'
                    : 'border-gray-200 text-gray-700 hover:border-gray-400'
                }`}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-400 mb-4">
            {ctaTextMode === 'none' && 'No text overlay — CTA clip as-is.'}
            {ctaTextMode === 'random' && 'Random text from the default list overlaid on each clip.'}
            {ctaTextMode === 'batch' && 'Different texts from the list, no repeats.'}
            {ctaTextMode === 'manual' && 'Same text on every CTA clip.'}
          </p>

          {ctaTextMode === 'manual' && (
            <input
              type="text"
              placeholder="did you learn spanish today bro?"
              value={ctaManualText}
              onChange={(e) => setCtaManualText(e.target.value)}
              autoFocus
              className="w-full border border-gray-200 rounded-lg px-3.5 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-black mb-4"
            />
          )}

          <button
            onClick={startStitch}
            className="w-full bg-black text-white font-semibold py-3 rounded-lg hover:bg-gray-800"
          >
            Stitch {selected.size} video{selected.size !== 1 ? 's' : ''}
          </button>
        </Modal>
      )}

      {/* ── Schedule modal ── */}
      {showSchedule && (
        <Modal onClose={() => setShowSchedule(false)}>
          <input
            ref={pbThumbInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleThumbFileChange}
          />

          <h2 className="text-lg font-semibold mb-1">Schedule on YouTube</h2>
          {(() => {
            const count = retryVideos?.length ?? selected.size
            const scheduled = count % 2 !== 0 ? count - 1 : count
            const days = scheduled / 2
            return (
              <>
                <p className="text-xs text-gray-400 mb-1">
                  {scheduled} video{scheduled !== 1 ? 's' : ''} · 2/day · {days} day{days !== 1 ? 's' : ''} · start {pbStartDate}
                  {pbTime1 && (() => {
                    // Warn if time1 on the chosen startDate is already past
                    try {
                      const [h, m] = pbTime1.split(':').map(Number)
                      const d = new Date(`${pbStartDate}T00:00:00`)
                      d.setHours(h, m, 0, 0)
                      if (d.getTime() <= Date.now()) return ' (first slot past — will start next day)'
                    } catch {}
                    return null
                  })()}
                </p>
                {count % 2 !== 0 && (
                  <p className="text-xs text-amber-600 mb-4">
                    Odd number — last video will be skipped so every day gets exactly 2 posts.
                  </p>
                )}
                {count % 2 === 0 && <div className="mb-4" />}
              </>
            )
          })()}

          {/* Thumbnail — main action */}
          <label className="block text-xs font-semibold text-gray-400 uppercase tracking-widest mb-1.5">
            Thumbnail (same for all)
          </label>
          <button
            onClick={() => pbThumbInputRef.current?.click()}
            disabled={pbThumbUploading}
            className={`w-full mb-5 border-2 border-dashed rounded-xl py-4 flex flex-col items-center gap-2 transition-colors ${
              pbThumbnailPath ? 'border-black' : 'border-gray-200 hover:border-gray-400'
            }`}
          >
            {pbThumbnailPath ? (
              <>
                <img
                  src={`/api/thumbnail?path=${encodeURIComponent(pbThumbnailPath)}`}
                  className="h-16 rounded-lg object-cover"
                  alt="thumbnail"
                />
                <span className="text-xs text-gray-500">{pbThumbnailPath.split('/').pop()} · click to replace</span>
              </>
            ) : (
              <span className="text-sm text-gray-400">{pbThumbUploading ? 'Uploading…' : '+ Pick thumbnail image'}</span>
            )}
          </button>

          {/* Account status */}
          {pbLoadingAccounts && <p className="text-xs text-gray-400 mb-3">Loading channel…</p>}
          {pbAccountsError && <p className="text-xs text-red-500 mb-3">{pbAccountsError}</p>}
          {pbAccounts.length > 0 && pbAccountId && (
            <p className="text-xs text-gray-500 mb-4">
              Channel: <span className="font-medium text-gray-800">@{pbAccounts.find(a => a.id === pbAccountId)?.username}</span>
            </p>
          )}

          {/* Settings (collapsed by default if already configured) */}
          {(!pbToken || !pbAccountId) && (
            <div className="border border-gray-100 rounded-xl p-4 mb-4 space-y-3">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest">Setup</p>
              <div className="flex gap-2">
                <input
                  type="password"
                  placeholder="PostBridge API token (pb_live_…)"
                  value={pbToken}
                  onChange={(e) => setPbToken(e.target.value)}
                  className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black font-mono"
                />
                <button
                  onClick={() => fetchPBAccounts()}
                  disabled={!pbToken.trim() || pbLoadingAccounts}
                  className="px-3 py-2 bg-black text-white text-sm rounded-lg hover:bg-gray-800 disabled:opacity-40"
                >
                  {pbLoadingAccounts ? '…' : 'Load'}
                </button>
              </div>
              {pbAccounts.length > 0 && (
                <select
                  value={pbAccountId ?? ''}
                  onChange={(e) => {
                    setPbAccountId(Number(e.target.value))
                    localStorage.setItem('pbAccountId', e.target.value)
                  }}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black"
                >
                  {pbAccounts.map((a) => (
                    <option key={a.id} value={a.id}>@{a.username}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* Caption */}
          <label className="block text-xs text-gray-400 mb-1">Caption</label>
          <textarea
            value={pbCaption}
            onChange={(e) => setPbCaption(e.target.value)}
            rows={2}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black mb-4 resize-none"
          />

          {/* Start date */}
          <div className="flex gap-3 mb-5">
            <div className="flex-1">
              <label className="block text-xs text-gray-400 mb-1">Start date</label>
              <input type="date" value={pbStartDate} onChange={(e) => setPbStartDate(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black" />
            </div>
            <div className="flex-1">
              <label className="block text-xs text-gray-400 mb-1">Times (ET)</label>
              <div className="flex gap-1.5">
                <input type="time" value={pbTime1} onChange={(e) => setPbTime1(e.target.value)}
                  className="flex-1 border border-gray-200 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black" />
                <input type="time" value={pbTime2} onChange={(e) => setPbTime2(e.target.value)}
                  className="flex-1 border border-gray-200 rounded-lg px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-black" />
              </div>
            </div>
          </div>

          <button
            onClick={startSchedule}
            disabled={!pbAccountId || !pbCaption.trim() || !pbStartDate}
            className="w-full bg-black text-white font-semibold py-3 rounded-lg hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Schedule {selected.size} video{selected.size !== 1 ? 's' : ''}
          </button>
        </Modal>
      )}

{/* ── Job progress sheet ── */}
      {activeJobId && jobSheetOpen && (
        <JobProgressSheet
          events={jobEvents}
          kind={jobKind!}
          done={jobDone}
          onStop={async () => {
            await fetch(`/api/jobs/${activeJobId}`, { method: 'DELETE' })
          }}
          onClose={() => {
            if (jobDone) clearJob()
            else setJobSheetOpen(false)
          }}
          onRetryFailed={(paths, nextDate) => {
            clearJob()
            setRetryVideos(paths.map((p) => ({ path: p })))
            setPbStartDate(nextDate)
            setShowSchedule(true)
          }}
        />
      )}
    </div>
  )
}

// ─── VideoCard ────────────────────────────────────────────────────────────────

type VideoCardProps = {
  video: LibraryVideo | StitchedVideo
  isSelected: boolean
  onToggle: () => void
  onPreview: () => void
  onDelete?: () => void
}

function isLibrary(v: LibraryVideo | StitchedVideo): v is LibraryVideo {
  return 'id' in v
}

function formatViews(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K views`
  return `${n} views`
}

function VideoCard({ video, isSelected, onToggle, onPreview, onDelete }: VideoCardProps) {
  const title = isLibrary(video)
    ? video.title
    : video.filename.replace(/\.mp4$/, '').replace(/_/g, ' ')
  const isStitched = isLibrary(video) && video.isStitched
  const isScheduled = !isLibrary(video) && !!(video as import('@/lib/library').StitchedVideo).scheduledAt
  const scheduledFor = !isLibrary(video) ? (video as import('@/lib/library').StitchedVideo).scheduledFor : undefined

  return (
    <div
      onClick={onToggle}
      className={`relative group cursor-pointer rounded-xl overflow-hidden border-2 transition-all select-none ${
        isSelected ? 'border-black' : 'border-transparent'
      }`}
    >
      <div className="aspect-[9/16] bg-gray-100 relative overflow-hidden">
        <img
          src={`/api/thumbnail?path=${encodeURIComponent(video.path)}`}
          alt={title}
          className="w-full h-full object-cover"
          loading="lazy"
        />

        {/* Hover/selected overlay */}
        <div
          className={`absolute inset-0 bg-black/25 transition-opacity ${
            isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        />

        {/* Checkbox */}
        <div
          className={`absolute top-2 left-2 w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${
            isSelected
              ? 'bg-black border-black'
              : 'border-white/80 bg-black/20 opacity-0 group-hover:opacity-100'
          }`}
        >
          {isSelected && <span className="text-white text-[10px] font-bold">✓</span>}
        </div>

        {/* Play button */}
        <button
          onClick={(e) => { e.stopPropagation(); onPreview() }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-opacity z-10"
          aria-label="Preview video"
        >
          <PlayIcon />
        </button>

        {/* Stitched badge */}
        {isStitched && (
          <div className="absolute bottom-2 left-2 bg-emerald-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md">
            Stitched
          </div>
        )}

        {/* Scheduled badge */}
        {isScheduled && scheduledFor && (
          <div className="absolute bottom-2 left-2 bg-blue-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-md leading-tight">
            {new Date(scheduledFor).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          </div>
        )}

        {/* Delete button */}
        {onDelete && (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete() }}
            className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-600 text-xs leading-none"
            aria-label="Delete"
          >
            ×
          </button>
        )}
      </div>

      <div className="px-1 py-2">
        <p className="text-xs text-gray-800 font-medium line-clamp-2 leading-4">{title}</p>
        {isLibrary(video) && (
          <p className="text-[10px] text-gray-400 mt-0.5 truncate">
            {video.channelName ?? video.channelSlug}
            {video.viewCount != null && (
              <span className="ml-1">· {formatViews(video.viewCount)}</span>
            )}
          </p>
        )}
      </div>
    </div>
  )
}

// ─── Modal ────────────────────────────────────────────────────────────────────

function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-md relative shadow-2xl">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-300 hover:text-gray-700 text-2xl leading-none"
        >
          ×
        </button>
        {children}
      </div>
    </div>
  )
}

// ─── Job progress bottom sheet ────────────────────────────────────────────────

type JobProgressProps = {
  events: JobEvent[]
  kind: 'download' | 'stitch' | 'schedule'
  done: boolean
  onStop?: () => void
  onClose: () => void
  onRetryFailed?: (paths: string[], nextDate: string) => void
}

function JobProgressSheet({ events, kind, done, onStop, onClose, onRetryFailed }: JobProgressProps) {
  const logEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [events])

  const completeEvt = events.find((e) => e.type === 'complete') as
    | Extract<JobEvent, { type: 'complete' }>
    | undefined
  const errorEvt = events.find((e) => e.type === 'error') as
    | Extract<JobEvent, { type: 'error' }>
    | undefined

  const downloadedN = events.filter((e) => e.type === 'video_downloaded').length
  const stitchedN = events.filter((e) => e.type === 'video_stitched').length
  const failedN = events.filter((e) => e.type === 'video_failed').length
  const skippedN = events.filter((e) => e.type === 'video_skipped').length

  const failedPaths = events
    .filter((e): e is Extract<JobEvent, { type: 'video_failed' }> => e.type === 'video_failed')
    .map((e) => e.path)
    .filter((p): p is string => !!p)

  // Find next start date: day after last "✓ Scheduled for ..."
  const lastScheduledLog = [...events]
    .reverse()
    .find((e) => e.type === 'log' && (e as Extract<JobEvent, { type: 'log' }>).message.startsWith('✓ Scheduled for')) as
    | Extract<JobEvent, { type: 'log' }>
    | undefined
  let nextRetryDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  if (lastScheduledLog) {
    const dateStr = lastScheduledLog.message.replace('✓ Scheduled for ', '')
    const d = new Date(dateStr)
    if (!isNaN(d.getTime())) {
      d.setDate(d.getDate() + 1)
      nextRetryDate = d.toISOString().slice(0, 10)
    }
  }

  const logLines = events.flatMap((e) => {
    if (e.type === 'log') return [{ text: e.message, isError: false }]
    if (e.type === 'video_failed') return [{ text: `✗ ${e.title}: ${e.error}`, isError: true }]
    return []
  })

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
      <div className="bg-white rounded-t-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[65vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 border-b border-gray-100">
          <div>
            <h3 className="font-semibold text-sm">
              {kind === 'download' ? 'Downloading shorts' : kind === 'stitch' ? 'Stitching videos' : 'Scheduling on YouTube'}
            </h3>
            <div className="flex gap-3 mt-1 text-xs">
              {kind === 'download' && (
                <>
                  <span className="text-blue-600">{downloadedN} downloaded</span>
                  {skippedN > 0 && <span className="text-gray-400">{skippedN} skipped</span>}
                </>
              )}
              {kind === 'stitch' && (
                <span className="text-blue-600">{stitchedN} stitched</span>
              )}
              {kind === 'schedule' && completeEvt && (
                <span className="text-blue-600">{completeEvt.success} scheduled</span>
              )}
              {failedN > 0 && <span className="text-red-500">{failedN} failed</span>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!done && onStop && (
              <button
                onClick={onStop}
                className="text-sm font-medium px-4 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50"
              >
                Stop
              </button>
            )}
            {!done && (
              <button
                onClick={onClose}
                className="text-gray-300 hover:text-gray-600 text-2xl leading-none px-1"
                title="Minimize"
              >
                ×
              </button>
            )}
            {done && kind === 'schedule' && failedPaths.length > 0 && onRetryFailed && (
              <button
                onClick={() => onRetryFailed(failedPaths, nextRetryDate)}
                className="text-sm font-medium px-4 py-2 rounded-lg border border-orange-200 text-orange-600 hover:bg-orange-50"
              >
                Retry {failedPaths.length} failed
              </button>
            )}
            {done && (
              <button
                onClick={onClose}
                className="bg-black text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-800"
              >
                Done
              </button>
            )}
          </div>
        </div>

        {/* Summary */}
        {completeEvt && (
          <div className="px-6 py-3 bg-emerald-50 border-b border-emerald-100 text-sm flex gap-4">
            <span className="text-emerald-700 font-medium">{completeEvt.success} success</span>
            {completeEvt.failed > 0 && (
              <span className="text-red-600">{completeEvt.failed} failed</span>
            )}
            {(completeEvt.skipped ?? 0) > 0 && (
              <span className="text-gray-500">{completeEvt.skipped} skipped</span>
            )}
          </div>
        )}

        {errorEvt && (
          <div className="px-6 py-3 bg-red-50 border-b border-red-100 text-sm text-red-700">
            {errorEvt.message}
          </div>
        )}

        {/* Log */}
        <div className="flex-1 overflow-y-auto min-h-0 px-6 py-4">
          {logLines.map((e, i) => (
            <p key={i} className={`text-xs font-mono leading-5 ${e.isError ? 'text-red-500' : 'text-gray-500'}`}>
              {e.text}
            </p>
          ))}
          {!done && <p className="text-xs font-mono text-gray-300 animate-pulse">...</p>}
          <div ref={logEndRef} />
        </div>
      </div>
    </div>
  )
}

// ─── Empty state ──────────────────────────────────────────────────────────────

function EmptyState({ tab, onDownload }: { tab: Tab; onDownload: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <div className="w-16 h-16 bg-gray-100 rounded-2xl mb-4 flex items-center justify-center text-gray-300 text-3xl">
        {tab === 'library' ? '↓' : '✂'}
      </div>
      <p className="text-sm font-medium text-gray-700 mb-1">
        {tab === 'library' ? 'Library is empty' : 'Nothing stitched yet'}
      </p>
      <p className="text-xs text-gray-400 mb-5">
        {tab === 'library'
          ? 'Download some shorts to get started'
          : 'Select videos from the Library and stitch them'}
      </p>
      {tab === 'library' && (
        <button
          onClick={onDownload}
          className="flex items-center gap-1.5 bg-black text-white text-sm font-medium px-4 py-2 rounded-lg hover:bg-gray-800"
        >
          <DownloadIcon /> Download videos
        </button>
      )}
    </div>
  )
}

// ─── Video preview modal ──────────────────────────────────────────────────────

function VideoPreviewModal({ path, onClose }: { path: string; onClose: () => void }) {
  const src = `/api/video?path=${encodeURIComponent(path)}`

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        className="relative flex flex-col items-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute -top-9 right-0 text-white/70 hover:text-white text-3xl leading-none"
        >
          ×
        </button>
        {/* 9:16 container, max height = 85vh */}
        <div className="relative" style={{ height: 'min(85vh, 540px)', aspectRatio: '9/16' }}>
          <video
            src={src}
            controls
            autoPlay
            className="w-full h-full rounded-xl object-contain bg-black"
          />
        </div>
      </div>
    </div>
  )
}

// ─── Icons ────────────────────────────────────────────────────────────────────

function PlayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
      <polygon points="3,1 13,7 3,13" />
    </svg>
  )
}

function DownloadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 1v8M4 6l3 3 3-3M2 11h10" />
    </svg>
  )
}
