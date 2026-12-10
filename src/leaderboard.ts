export async function saveScore(name: string, game: 'christmas-song' | 'word-scramble' | 'find-number', score: number, maxScore: number, correct: number, total: number) {
  const res = await fetch('/api/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, game, score, maxScore, correct, total }),
  })
  if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to save score')
}

export async function getLeaderboard(): Promise<Array<{ name: string; score: number }>> {
  const res = await fetch('/api/leaderboard')
  if (!res.ok) throw new Error('Failed to load leaderboard')
  return res.json()
}

export async function getPlayerStats(name: string) {
  const res = await fetch(`/api/leaderboard/${name}`)
  if (!res.ok) throw new Error('Player not found')
  return res.json()
}
