// Sample avatars players can pick when joining; the client draws each id as a character.
export const AVATAR_IDS = ['fox', 'panda', 'tiger', 'frog', 'koala', 'lion', 'owl', 'penguin', 'rabbit', 'bear', 'unicorn', 'monkey', 'cat', 'dog', 'octopus']

/** Keeps a valid requested avatar; otherwise picks one at random, preferring ones nobody has taken yet. */
export function pickAvatar(requested, taken = []) {
  if (AVATAR_IDS.includes(requested)) return requested
  const free = AVATAR_IDS.filter((id) => !taken.includes(id))
  const pool = free.length > 0 ? free : AVATAR_IDS
  return pool[Math.floor(Math.random() * pool.length)]
}
