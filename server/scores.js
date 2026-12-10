export class ScoresStore {
  constructor() {
    this.scores = []
  }

  addScore(score) {
    this.scores.push(score)
  }

  getLeaderboard(limit = 20) {
    const byPlayer = new Map()
    for (const s of this.scores) {
      byPlayer.set(s.name, (byPlayer.get(s.name) ?? 0) + s.score)
    }
    return Array.from(byPlayer, ([name, score]) => ({ name, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  }

  getPlayerStats(name) {
    const games = this.scores.filter((s) => s.name === name)
    return {
      name,
      totalScore: games.reduce((sum, s) => sum + s.score, 0),
      gamesPlayed: games.length,
      byGame: {
        'christmas-song': games.filter((s) => s.game === 'christmas-song'),
        'word-scramble': games.filter((s) => s.game === 'word-scramble'),
        'find-number': games.filter((s) => s.game === 'find-number'),
      },
    }
  }
}

