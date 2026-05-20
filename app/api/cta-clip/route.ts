import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

// Allow large video uploads (up to 500 MB)
export const config = { api: { bodyParser: false } }

export async function POST(request: Request) {
  const formData = await request.formData()
  const file = formData.get('file') as File | null
  if (!file) return Response.json({ error: 'No file' }, { status: 400 })

  if (!file.name.endsWith('.mp4') && !file.type.startsWith('video/')) {
    return Response.json({ error: 'Must be a video file' }, { status: 400 })
  }

  const destDir = path.join(os.homedir(), 'Desktop', 'LingoLock')
  fs.mkdirSync(destDir, { recursive: true })

  const destPath = path.join(destDir, file.name)
  const buffer = Buffer.from(await file.arrayBuffer())
  fs.writeFileSync(destPath, buffer)

  return Response.json({ path: destPath })
}
