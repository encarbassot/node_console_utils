import { ElioApi } from './index.js'

const api = new ElioApi({ port: 3000 })

// register routes directly on express app
api.app.get('/ping', async (req, res) => {
  res.json({ pong: true })
})

api.app.get('/hello', (req, res) => {
  res.json({ hello: 'world' })
})

api.start().catch((err) => {
  console.error('Failed to start ElioApi', err)
  process.exit(1)
})

process.on('SIGINT', async () => {
  console.log('Shutting down...')
  await api.close()
  process.exit(0)
})
