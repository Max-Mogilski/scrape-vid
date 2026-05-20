import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import { exec } from 'child_process'
import { promisify } from 'util'

const execAsync = promisify(exec)

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const rawPath = searchParams.get('path')
  if (!rawPath) return new Response('Missing path', { status: 400 })

  const videoPath = decodeURIComponent(rawPath).replace(/^~/, os.homedir())

  if (!videoPath.startsWith(os.homedir())) {
    return new Response('Forbidden', { status: 403 })
  }
  if (!fs.existsSync(videoPath)) {
    return new Response('Not found', { status: 404 })
  }

  // Serve image files directly
  const ext = videoPath.split('.').pop()?.toLowerCase()
  if (ext === 'jpg' || ext === 'jpeg' || ext === 'png' || ext === 'webp') {
    const img = fs.readFileSync(videoPath)
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    return new Response(img, {
      headers: { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' },
    })
  }

  if (ext !== 'mp4') {
    return new Response('Not found', { status: 404 })
  }

  const videoDir = path.dirname(videoPath)
  const videoBase = path.basename(videoPath, '.mp4')
  const thumbDir = path.join(videoDir, '.thumbs')
  const thumbPath = path.join(thumbDir, `${videoBase}.jpg`)

  if (!fs.existsSync(thumbPath)) {
    try {
      fs.mkdirSync(thumbDir, { recursive: true })
      await execAsync(
        `ffmpeg -y -i "${videoPath}" -ss 00:00:01 -vframes 1 -q:v 3 -vf "scale=270:480:force_original_aspect_ratio=decrease,pad=270:480:(ow-iw)/2:(oh-ih)/2:black" "${thumbPath}"`
      )
    } catch {
      return new Response('Thumbnail generation failed', { status: 500 })
    }
  }

  const img = fs.readFileSync(thumbPath)
  return new Response(img, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'public, max-age=86400',
    },
  })
}
