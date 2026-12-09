import { createApp } from './app.js'

const port = Number(process.env.PORT) || 3001
const server = createApp().listen(port, () => console.log(`API listening on http://localhost:${port}`))

process.on('SIGTERM', () => server.close())
