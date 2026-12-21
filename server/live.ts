import type { Response } from 'express'

interface Listener { res: Response; userId: string; sessionHash: string }
const rooms = new Map<string, Set<Listener>>()

/** Keeps a one-way stream open to each viewer of a household. It only ever says "something changed". */
export function listen(householdId: string, listener: Listener) {
  const { res } = listener
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
  res.write('retry: 3000\n\n')
  const room = rooms.get(householdId) ?? new Set()
  rooms.set(householdId, room.add(listener))
  const heartbeat = setInterval(() => res.write(': still here\n\n'), 25_000)
  res.on('close', () => {
    clearInterval(heartbeat)
    room.delete(listener)
    if (!room.size && rooms.get(householdId) === room) rooms.delete(householdId)
  })
}

export const announce = (householdId: string) => {
  for (const { res } of rooms.get(householdId) ?? []) res.write('event: changed\ndata: {}\n\n')
}

/** Ends streams that should no longer receive anything, such as after a sign-out or a removal. */
export function disconnect(match: (listener: Listener, householdId: string) => boolean) {
  for (const [id, room] of rooms) for (const l of room) if (match(l, id)) l.res.end()
}
