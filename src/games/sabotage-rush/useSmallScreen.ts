import { useCallback, useSyncExternalStore } from 'react'

/** True on phones and other narrow screens; follows rotation and resizing. */
export function useSmallScreen(query = '(max-width: 640px)') {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const media = window.matchMedia(query)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}
