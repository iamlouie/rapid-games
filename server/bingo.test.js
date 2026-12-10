import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from './app.js'
import { BingoStore, CARD_OFFERS, FREE, LEVELS, MAX_NUMBER, MAX_SHUFFLES, PATTERNS, cardFromSeed, isWinning } from './bingo.js'

const app = () => createApp({ resolvePreview: async () => 'https://audio-ssl.itunes.apple.com/x.m4a' })

describe('bingo cards and patterns', () => {
  it('deals a 5x5 card with a free centre and each column inside its own block of 15', () => {
    for (let seed = 0; seed < 200; seed++) {
      const cells = cardFromSeed(seed)
      expect(cells).toHaveLength(25)
      expect(cells[FREE]).toBe(0)
      const numbers = cells.filter((_, i) => i !== FREE)
      expect(new Set(numbers).size).toBe(24)
      cells.forEach((n, i) => {
        if (i === FREE) return
        const col = i % 5
        expect(n).toBeGreaterThan(col * 15)
        expect(n).toBeLessThanOrEqual(col * 15 + 15)
      })
    }
    expect(cardFromSeed(7)).toEqual(cardFromSeed(7))
    expect(cardFromSeed(7)).not.toEqual(cardFromSeed(8))
  })

  it('wins only when the whole pattern is called, counting the free centre', () => {
    const cells = cardFromSeed(1)
    const row = [0, 1, 2, 3, 4].map((i) => cells[i])
    expect(isWinning(cells, row.slice(0, 4), 'row')).toBe(false)
    expect(isWinning(cells, row, 'row')).toBe(true)
    expect(isWinning(cells, row, 'column')).toBe(false)

    const middle = [10, 11, 13, 14].map((i) => cells[i])
    expect(isWinning(cells, middle, 'row')).toBe(true)

    const corners = [0, 4, 20, 24].map((i) => cells[i])
    expect(isWinning(cells, corners.slice(1), 'corners')).toBe(false)
    expect(isWinning(cells, corners, 'corners')).toBe(true)

    const all = cells.filter((_, i) => i !== FREE)
    for (const id of Object.keys(PATTERNS)) expect(isWinning(cells, all, id)).toBe(true)
    expect(isWinning(cells, all.slice(1), 'blackout')).toBe(false)
  })

  it('plays blackout in every round on hard and shows players the squares to fill', () => {
    expect(LEVELS.hard.patterns).toEqual(Array(5).fill('blackout'))
    const { rounds } = new BingoStore().createShared('hard')
    for (const r of rounds) expect(r.examples).toEqual([Array.from({ length: 25 }, (_, i) => i)])

    const easy = new BingoStore().createShared('easy').rounds[0]
    expect(easy.pattern).toBe('line')
    expect(easy.examples).toHaveLength(3)
    expect(JSON.stringify(easy)).not.toContain('order')
  })

  it('draws one ball at a time on demand and never repeats a number', () => {
    const store = new BingoStore()
    const { gameId } = store.createShared('easy')
    const draw = () => (store.startRoll(gameId, 0), store.stopRoll(gameId, 0))
    expect(store.live(gameId, 0, false)).toEqual({ called: [], auto: false, rolling: false })
    for (let i = 1; i <= MAX_NUMBER; i++) expect(draw()).toBe(i)
    const { called } = store.live(gameId, 0, false)
    expect(new Set(called).size).toBe(MAX_NUMBER)
    expect(() => store.startRoll(gameId, 0)).toThrow(/Every number/)
  })

  it('drops a roll in progress without drawing when the round ends', () => {
    const store = new BingoStore()
    const { gameId } = store.createShared('easy')
    store.startRoll(gameId, 0)
    store.stop(gameId, 0)
    expect(store.live(gameId, 0, false)).toMatchObject({ called: [], rolling: false })
    expect(() => store.stopRoll(gameId, 0)).toThrow(/over/)
  })

  it('draws continuously on its own pace until paused, and stops for good once the round is over', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const store = new BingoStore()
      const { gameId } = store.createShared('easy')
      const { callMs } = LEVELS.easy
      const t0 = Date.now()
      const count = () => store.live(gameId, 0, false).called.length

      store.setAuto(gameId, 0, true)
      expect(count()).toBe(1)
      vi.setSystemTime(t0 + callMs * 4)
      expect(count()).toBe(5)

      store.setAuto(gameId, 0, false)
      vi.setSystemTime(t0 + callMs * 20)
      expect(count()).toBe(5)
      // A manual draw works while paused.
      store.startRoll(gameId, 0)
      expect(store.stopRoll(gameId, 0)).toBe(6)

      store.setAuto(gameId, 0, true)
      vi.setSystemTime(t0 + callMs * 21)
      expect(store.live(gameId, 0, true).called).toHaveLength(8)
      vi.setSystemTime(t0 + callMs * 40)
      expect(store.live(gameId, 0, false)).toMatchObject({ auto: false })
      expect(count()).toBe(8)
      expect(() => store.startRoll(gameId, 0)).toThrow(/over/)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('bingo sessions', () => {
  afterEach(() => vi.useRealTimers())

  async function setup(names = ['Ann', 'Bob'], difficulty = 'hard') {
    const server = app()
    const { body: created } = await request(server).post('/api/sessions').send({ gameId: 'bingo', difficulty })
    const { code, hostToken } = created
    const host = (req) => req.set('X-Host-Token', hostToken)
    const players = []
    for (const name of names) {
      const joined = await request(server).post(`/api/sessions/${code}/join`).send({ name })
      players.push({ name, playerId: joined.body.playerId })
    }
    await host(request(server).post(`/api/sessions/${code}/start`)).send({ difficulty })
    const url = (path) => `/api/sessions/${code}${path}`
    return {
      server,
      code,
      host,
      players,
      url,
      state: async (p) => (await request(server).get(url('/state')).query(p ? { playerId: p.playerId } : {})).body,
      offer: (p) => request(server).post(url('/bingo/offer')).send({ playerId: p.playerId }),
      choose: (p, seed) => request(server).post(url('/bingo/choose')).send({ playerId: p.playerId, seed }),
      card: (p) => request(server).get(url('/bingo/card')).query({ playerId: p.playerId }),
      claim: (p) => request(server).post(url('/guess')).send({ playerId: p.playerId, guess: 'BINGO' }),
      startRound: () => host(request(server).post(url('/round-start'))),
      draw: async () => {
        await host(request(server).post(url('/bingo/roll')))
        return host(request(server).post(url('/bingo/stop')))
      },
      roll: () => host(request(server).post(url('/bingo/roll'))),
      stop: () => host(request(server).post(url('/bingo/stop'))),
      auto: (on) => host(request(server).post(url('/bingo/auto'))).send({ on }),
    }
  }

  it('lets players pick from dealt cards, keeps a chosen card, and rejects cards that were not dealt', async () => {
    const { players, offer, choose, card, server, url } = await setup()
    const [ann, bob] = players

    expect((await card(ann)).body.cells).toBeNull()
    const dealt = (await offer(ann)).body
    expect(dealt.cards).toHaveLength(CARD_OFFERS)
    expect(dealt.shufflesLeft).toBe(MAX_SHUFFLES - 1)

    // A seed that was never offered cannot be kept, even if it would make a valid card.
    const unoffered = dealt.cards.some((c) => c.seed === 12345) ? 54321 : 12345
    expect((await choose(ann, unoffered)).status).toBe(400)
    // Another player's dealt seed is not valid for me either.
    const bobCards = (await offer(bob)).body.cards
    expect((await choose(ann, bobCards[0].seed)).status).toBe(400)
    expect((await choose(ann, 'x')).status).toBe(400)

    const kept = await choose(ann, dealt.cards[1].seed)
    expect(kept.body.cells).toEqual(dealt.cards[1].cells)
    expect((await card(ann)).body.cells).toEqual(dealt.cards[1].cells)
    // Until the round starts the player can still change their mind; only the newest offer is valid.
    const again = (await offer(ann)).body.cards
    expect((await choose(ann, dealt.cards[0].seed)).status).toBe(400)
    expect((await choose(ann, again[0].seed)).body.cells).toEqual(again[0].cells)
    expect((await card(ann)).body.cells).toEqual(again[0].cells)

    // Outsiders and the Game Master hold no card.
    expect((await request(server).get(url('/bingo/card')).query({ playerId: 'forged' })).status).toBe(403)
    expect((await request(server).post(url('/bingo/offer')).send({})).status).toBe(403)
  })

  it('limits how often a player can ask for new cards', async () => {
    const { players, offer } = await setup(['Ann'])
    for (let i = 0; i < MAX_SHUFFLES; i++) expect((await offer(players[0])).status).toBe(200)
    expect((await offer(players[0])).status).toBe(429)
  })

  it('carries a card into the next round unless the player picks another before it starts', async () => {
    const { players, offer, choose, card, startRound, host, server, url } = await setup(['Ann', 'Bob'])
    const [ann, bob] = players
    const first = (await offer(ann)).body.cards[0]
    await choose(ann, first.seed)
    await startRound()
    const bobFirst = (await card(bob)).body.cells
    await host(request(server).post(url('/next-round')))

    // New round, not started: both still hold last round's card and may change it.
    expect((await card(ann)).body.cells).toEqual(first.cells)
    expect((await card(bob)).body.cells).toEqual(bobFirst)
    const other = (await offer(ann)).body.cards[0]
    expect((await choose(ann, other.seed)).body.cells).toEqual(other.cells)
    expect((await card(ann)).body.cells).toEqual(other.cells)

    await startRound()
    expect((await offer(ann)).status).toBe(409)
    expect((await card(ann)).body.cells).toEqual(other.cells)
    expect((await card(bob)).body.cells).toEqual(bobFirst)

    await host(request(server).post(url('/next-round')))
    expect((await card(ann)).body.cells).toEqual(other.cells)
  })

  it('locks cards when a round starts and deals a random card to anyone without one', async () => {
    const { players, offer, choose, card, startRound } = await setup()
    const [ann, bob] = players
    const dealt = (await offer(ann)).body.cards
    await startRound()

    expect((await offer(bob)).status).toBe(409)
    expect((await choose(ann, dealt[0].seed)).status).toBe(409)

    const auto = (await card(bob)).body.cells
    expect(auto).toHaveLength(25)
    expect((await card(bob)).body.cells).toEqual(auto)
  })

  it('keeps the draw order and cards out of public data, and shows balls only as the Game Master draws them', async () => {
    const { server, url, startRound, state, draw, auto } = await setup()
    const game = (await request(server).get(url('/game'))).body
    expect(JSON.stringify(game)).not.toMatch(/order|seed|cells/)
    expect(game.rounds[0].pattern).toBe('blackout')

    expect((await state()).called).toBeUndefined()
    expect((await draw()).status).toBe(409)
    await startRound()
    expect(await state()).toMatchObject({ called: [], auto: false })

    const drawn = []
    for (let i = 0; i < 3; i++) drawn.push((await draw()).body.drawn)
    expect(drawn).toEqual([1, 2, 3])
    const three = (await state()).called
    expect(new Set(three).size).toBe(3)

    // Draw controls belong to the Game Master.
    expect((await request(server).post(url('/bingo/roll'))).status).toBe(403)
    expect((await request(server).post(url('/bingo/stop'))).status).toBe(403)
    expect((await request(server).post(url('/bingo/auto')).send({ on: true })).status).toBe(403)
    expect((await auto('yes')).status).toBe(400)

    expect((await auto(true)).body).toEqual({ auto: true })
    const running = await state()
    expect(running.auto).toBe(true)
    expect(running.called.slice(0, 3)).toEqual(three)
    expect(running.called.length).toBeGreaterThan(3)
    expect((await auto(false)).body).toEqual({ auto: false })
    expect((await state()).auto).toBe(false)
  })

  it('rolls a ball without revealing it, and only lands the number when the Game Master stops', async () => {
    const { startRound, state, roll, stop, auto } = await setup()
    await startRound()
    expect((await roll()).body).toEqual({ rolling: true })
    expect(await state()).toMatchObject({ rolling: true, called: [] })
    // One roll at a time, and continuous draw cannot start mid-roll.
    expect((await roll()).status).toBe(409)
    expect((await auto(true)).status).toBe(409)

    const landed = await stop()
    expect(landed.body).toEqual({ drawn: 1 })
    const after = await state()
    expect(after).toMatchObject({ rolling: false })
    expect(after.called).toHaveLength(1)
    expect((await stop()).status).toBe(409)

    // Continuous draw and a manual roll are exclusive too.
    await auto(true)
    expect((await roll()).status).toBe(409)
  })

  it('rejects an early BINGO with a penalty, and everyone who claims right after the first winner shares the round', async () => {
    const { players, offer, choose, claim, startRound, state, url, server, host, auto, draw } = await setup(['Ann', 'Bob', 'Cy'])
    const [ann, bob, cy] = players
    for (const p of players) await choose(p, (await offer(p)).body.cards[0].seed)
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = Date.now()
    await startRound()

    // Nothing has been drawn, so no pattern can be complete.
    expect((await claim(ann)).body).toMatchObject({ correct: false, attemptsLeft: 2 })
    expect((await state(ann)).me).toMatchObject({ attempts: 1, answered: false })

    // Continuous draw reaches the 75th ball, which completes every blackout card.
    await auto(true)
    vi.setSystemTime(t0 + LEVELS.hard.callMs * (MAX_NUMBER - 1))
    expect((await state()).called).toHaveLength(MAX_NUMBER)
    const label = PATTERNS.blackout.label
    expect((await claim(ann)).body).toMatchObject({ correct: true, title: label, points: 100 })
    expect((await claim(bob)).body).toMatchObject({ correct: true, points: 100 })
    expect(await state()).toMatchObject({ roundOver: false, winners: ['Ann', 'Bob'], auto: false })
    // Drawing has stopped for good.
    expect((await draw()).status).toBe(409)

    // After the short window the round is closed to late claims, without penalty.
    vi.setSystemTime(Date.now() + 3500)
    const late = await claim(cy)
    expect(late.status).toBe(409)
    expect(late.body.error).toMatch(/already won/)

    const after = await state(cy)
    expect(after).toMatchObject({ roundOver: true, winners: ['Ann', 'Bob'] })
    expect(after.me).toMatchObject({ attempts: 0, roundPoints: 0, total: 0 })
    expect(after.standings.map((s) => [s.name, s.roundPoints])).toEqual([
      ['Ann', 100],
      ['Bob', 100],
      ['Cy', 0],
    ])

    // The next round starts with no winners and a fresh draw.
    await host(request(server).post(url('/next-round')))
    expect(await state()).toMatchObject({ currentRound: 1, winners: [], roundOver: false })
  })

  it('accepts only a BINGO claim from a participant, and only after the round has started', async () => {
    const { server, url, players, claim, startRound } = await setup(['Ann'])
    expect((await claim(players[0])).status).toBe(409)
    await startRound()
    const send = (body) => request(server).post(url('/guess')).send(body)
    expect((await send({ playerId: players[0].playerId, guess: 'hello' })).status).toBe(400)
    expect((await send({ playerId: 'forged', guess: 'BINGO' })).status).toBe(403)
    expect((await send({ guess: 'BINGO' })).status).toBe(403)
  })

  it('lets the Game Master end a round early, which stops drawing and claims', async () => {
    const { server, url, players, claim, startRound, host, state, draw, auto } = await setup(['Ann'])
    await startRound()
    for (let i = 0; i < 5; i++) await draw()
    await auto(true)

    expect((await request(server).post(url('/reveal'))).status).toBe(403)
    await host(request(server).post(url('/reveal'))).send({})
    const ended = await state()
    expect(ended).toMatchObject({ roundOver: true, auto: false })
    const frozen = ended.called
    expect(frozen.length).toBeGreaterThanOrEqual(5)

    expect((await claim(players[0])).status).toBe(409)
    expect((await draw()).status).toBe(409)
    expect((await auto(true)).status).toBe(409)
    expect((await state()).called).toEqual(frozen)
  })
})
