/** Throwaway echo endpoint for the live end-to-end check. */
import { createServer } from 'node:http'

const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify({
    path: req.url,
    authorization: req.headers.authorization === undefined ? null : 'present',
    hasCookie: req.headers.cookie !== undefined,
    wallet: { total_balance: '64.20', currency: 'CNY' },
  }))
})
server.listen(3098, '127.0.0.1', () => { console.log('echo listening on 127.0.0.1:3098') })
