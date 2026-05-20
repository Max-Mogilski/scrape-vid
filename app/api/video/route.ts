import * as fs from 'fs'
import * as os from 'os'
import { Readable } from 'stream'

function nodeStreamToWeb(readable: Readable): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      readable.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))
      readable.on('end', () => controller.close())
      readable.on('error', (err) => controller.error(err))
    },
    cancel() {
      readable.destroy()
    },
  })
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const rawPath = searchParams.get('path')
  if (!rawPath) return new Response('Missing path', { status: 400 })

  const videoPath = decodeURIComponent(rawPath).replace(/^~/, os.homedir())

  if (!videoPath.startsWith(os.homedir())) {
    return new Response('Forbidden', { status: 403 })
  }
  if (!videoPath.endsWith('.mp4') || !fs.existsSync(videoPath)) {
    return new Response('Not found', { status: 404 })
  }

  const fileSize = fs.statSync(videoPath).size
  const rangeHeader = request.headers.get('range')

  if (rangeHeader) {
    const [startStr, endStr] = rangeHeader.replace(/bytes=/, '').split('-')
    const start = parseInt(startStr, 10)
    const end = endStr ? parseInt(endStr, 10) : fileSize - 1
    const chunkSize = end - start + 1

    const stream = nodeStreamToWeb(fs.createReadStream(videoPath, { start, end }))
    return new Response(stream, {
      status: 206,
      headers: {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Content-Type': 'video/mp4',
      },
    })
  }

  const stream = nodeStreamToWeb(fs.createReadStream(videoPath))
  return new Response(stream, {
    headers: {
      'Content-Length': String(fileSize),
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
    },
  })
}
