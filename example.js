import ElioApi from './index.js'

const api = new ElioApi({ port: 3000 })

api.get('/ping', async () => {
  return { pong: true }
})

api.get('/hello', (req, res) => {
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
