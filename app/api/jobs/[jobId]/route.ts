import { getJob, addListener, cancelJob } from '@/lib/jobs'

export async function DELETE(
  _request: Request,
  ctx: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await ctx.params
  cancelJob(jobId)
  return Response.json({ ok: true })
}

export async function GET(
  request: Request,
  ctx: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await ctx.params
  const job = getJob(jobId)

  if (!job) {
    return new Response('Job not found', { status: 404 })
  }

  const encoder = new TextEncoder()

  function encode(event: object): Uint8Array {
    return encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
  }

  const stream = new ReadableStream({
    start(controller) {
      for (const event of job.events) {
        controller.enqueue(encode(event))
      }

      if (job.status === 'completed' || job.status === 'failed') {
        controller.close()
        return
      }

      const remove = addListener(jobId, (event) => {
        controller.enqueue(encode(event))
        if (event.type === 'complete' || event.type === 'error') {
          remove()
          controller.close()
        }
      })

      request.signal.addEventListener('abort', () => {
        remove()
      })
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
