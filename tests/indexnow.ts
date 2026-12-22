import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getResponse, type RequestHandler } from 'msw'
import { indexNowHandlers } from '../mocks/handlers/indexnow'

// Run the unmodified CLI against loopback only. Keep the real HTTP host, path and payload for MSW.
const loopback = `
import http.client, runpy, socket, sys
class LocalConnection(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.create_connection(("127.0.0.1", int(sys.argv[1])), timeout=5)
http.client.HTTPSConnection = LocalConnection
runpy.run_path(sys.argv[2], run_name="__main__")
`

export function mockIndexNow() {
  const cwd = mkdtempSync(join(tmpdir(), 'indexnow-'))
  return {
    snapshot: join(cwd, '.next/indexnow.json'),
    [Symbol.dispose]() {
      rmSync(cwd, { recursive: true, force: true })
    },
    async run(...overrides: RequestHandler[]) {
      const requests: string[] = []
      const submissions: string[][] = []
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(input) {
          const url = `https://${input.headers.get('host')}${new URL(input.url).pathname}`
          const request = new Request(url, input)
          requests.push(url)
          if (request.method === 'POST') submissions.push((await request.clone().json()).urlList)
          return (
            (await getResponse([...overrides, ...indexNowHandlers], request)) ??
            new Response(null, { status: 404 })
          )
        }
      })
      try {
        const script = join(import.meta.dir, '../scripts/indexnow.py')
        const child = Bun.spawn(['python3', '-I', '-c', loopback, String(server.port), script], {
          cwd,
          stdout: 'pipe',
          stderr: 'pipe'
        })
        const [code, log, error] = await Promise.all([
          child.exited,
          new Response(child.stdout).text(),
          new Response(child.stderr).text()
        ])
        return { code, log, error, requests, submissions }
      } finally {
        server.stop(true)
      }
    }
  }
}
