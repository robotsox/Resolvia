import { startWeb } from '../../src/http.mjs'
import { hostedEdge } from '../../src/hosted-edge.mjs'

const env = {
  KONSOLEH: '1',
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN || 'https://dns.example.org',
  EDGE_NODES: process.env.EDGE_NODES || 'https://dns-02.example.org',
  PORT: process.env.PORT,
}
await startWeb(env, hostedEdge(env))
