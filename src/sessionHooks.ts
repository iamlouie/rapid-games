import { useCallback, useEffect, useState } from 'react'
import { getSessionGame, getSessionGameState, type SessionGameState } from './sessions'
import { startPolling } from './polling'

/** What the router passes to a game opened from a session. */
export interface SessionState {
  code: string
  sessionId: string
  playerId: string
  name: string
  gameId: string
  difficulty: string
}

export interface LiveSession {
  state: SessionGameState | null
  /** Server clock minus local clock, so countdowns match across devices. */
  offset: number
  refresh: () => void
}

/** Formats points with an explicit sign for gains ("+35"); losses already carry "-". */
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`)

/** Poll fast while a round is running; slow down when nothing time-critical can happen. */
const pollDelay = (state: SessionGameState | null) => {
  if (!state || !state.started || state.finished) return 3000
  return state.roundOver ? 2000 : 1000
}

/**
 * Polls the session and exposes the server's single view of the game. Polling is once a second during a round and
 * slower between rounds, before the game starts, and after it finishes (so players still notice a new game).
 */
export function useLiveSession(sessionState?: SessionState, isGameMaster?: boolean): LiveSession {
  const code = sessionState?.code
  const playerId = isGameMaster ? undefined : sessionState?.playerId
  const [snapshot, setSnapshot] = useState<{ state: SessionGameState | null; offset: number }>({ state: null, offset: 0 })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!code) return
    let latest: SessionGameState | null = null
    return startPolling(
      async () => {
        const state = await getSessionGameState(code, playerId, true)
        latest = state
        const offset = state.serverNow ? state.serverNow - Date.now() : 0
        // An unchanged state with a similar clock offset needs no re-render.
        setSnapshot((prev) => (prev.state === state && Math.abs(prev.offset - offset) < 250 ? prev : { state, offset }))
        return !!state.sessionEnded
      },
      () => pollDelay(latest),
    )
  }, [code, playerId, tick])

  const refresh = useCallback(() => setTick((t) => t + 1), [])
  return { ...snapshot, refresh }
}

/** Loads the one game the server built for the session, and reloads it when the host starts a new one. */
export function useSharedGame<T extends { gameId: string }>(code: string | undefined, liveGameId: string | null | undefined) {
  const [loaded, setLoaded] = useState<T | null>(null)
  const [error, setError] = useState('')
  const game = loaded && liveGameId && liveGameId !== loaded.gameId ? null : loaded

  useEffect(() => {
    if (!code || game) return
    let cancelled = false
    let attempts = 0
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const g = await getSessionGame<T>(code)
        if (!cancelled) setLoaded(g)
      } catch (e) {
        if (cancelled) return
        attempts += 1
        if (attempts >= 20) {
          setError('Could not load the game. Ask the Game Master to start again.')
          return
        }
        setError(e instanceof Error ? e.message : 'Could not load the game')
        timer = setTimeout(load, 1500)
      }
    }
    void load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [code, game])

  return { game, error }
}
