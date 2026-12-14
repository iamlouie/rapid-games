import { Icon } from './Icon'
import { AVATARS } from './avatars'

/** A round avatar picture; a missing or unknown id falls back to a neutral one. */
export function Avatar({ id, size = 40 }: { id?: string; size?: number }) {
  const found = AVATARS.find((a) => a.id === id)
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, background: found?.color ?? '#e3e8f5' }}
      title={found?.label}
    >
      <Icon name={found?.icon ?? 'star'} size={Math.round(size * 0.68)} />
    </span>
  )
}
