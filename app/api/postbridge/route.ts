import { getYouTubeAccounts, getScheduledDates, buildSchedule } from '@/lib/postbridge'

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const token = searchParams.get('token')
  if (!token) return Response.json({ error: 'token required' }, { status: 400 })

  const action = searchParams.get('action')

  if (action === 'next-slots') {
    const accountId = Number(searchParams.get('accountId'))
    const count = Number(searchParams.get('count') || '1')
    const time1 = searchParams.get('time1') || '08:00'
    const time2 = searchParams.get('time2') || '19:00'
    const timezone = searchParams.get('timezone') || 'America/New_York'

    try {
      const existing = await getScheduledDates(token, accountId)
      const existingSet = new Set(existing.map((d) => new Date(d).toISOString()))

      // Walk forward from today, find first date that has <2 posts
      const today = new Date().toISOString().slice(0, 10)
      let cursor = new Date(`${today}T12:00:00Z`)
      let startDate = ''

      for (let i = 0; i < 365; i++) {
        const dateStr = cursor.toISOString().slice(0, 10)
        const daySlots = buildSchedule(2, dateStr, [time1, time2], timezone)
        const freeSlots = daySlots.filter((s) => !existingSet.has(new Date(s).toISOString()))
        if (freeSlots.length > 0) {
          startDate = dateStr
          break
        }
        cursor = new Date(cursor.getTime() + 86400000)
      }

      return Response.json({ startDate: startDate || today })
    } catch (err) {
      return Response.json({ error: String(err) }, { status: 400 })
    }
  }

  try {
    const accounts = await getYouTubeAccounts(token)
    return Response.json({ accounts })
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 400 })
  }
}
