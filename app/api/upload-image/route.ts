import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

export async function POST(request: Request) {
  const formData = await request.formData()
  const file = formData.get('file') as File | null
  if (!file) return Response.json({ error: 'No file' }, { status: 400 })

  const destDir = path.join(os.homedir(), 'Desktop', 'LingoLock')
  fs.mkdirSync(destDir, { recursive: true })

  const destPath = path.join(destDir, file.name)
  const buffer = Buffer.from(await file.arrayBuffer())
  fs.writeFileSync(destPath, buffer)

  return Response.json({ path: destPath })
}
