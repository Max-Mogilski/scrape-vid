import { scanLibrary, scanStitched } from '@/lib/library'
import * as fs from 'fs'
import * as os from 'os'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const view = searchParams.get('view') || 'library'

  if (view === 'stitched') {
    return Response.json({ videos: scanStitched() })
  }

  return Response.json({ videos: scanLibrary() })
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url)
  const rawPath = searchParams.get('path')
  if (!rawPath) return Response.json({ error: 'path required' }, { status: 400 })

  const filePath = decodeURIComponent(rawPath)
  if (!filePath.startsWith(os.homedir())) {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (!filePath.endsWith('.mp4') || !fs.existsSync(filePath)) {
    return Response.json({ error: 'Not found' }, { status: 404 })
  }

  fs.unlinkSync(filePath)
  return Response.json({ ok: true })
}
