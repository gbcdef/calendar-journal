import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
export async function journal() {
  const dir = mkdtempSync(join(tmpdir(), 'cj-trips-'))
  const env = {
    ...process.env,
    DATA_DIR: dir,
    HOST: '127.0.0.1',
    PORT: String(40000 + Math.floor(Math.random() * 8000)),
  }
  const base = 'http://127.0.0.1:' + env.PORT
  const password = execFileSync(process.execPath, ['server/cli.ts', 'init'], {
    env,
    encoding: 'utf8',
  }).trim()
  const start = async () => {
    const server = spawn(process.execPath, ['server/main.ts'], { env, stdio: 'inherit' })
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(base + '/health')).ok) return server
      } catch {}
      await sleep(100)
    }
    server.kill()
    throw Error('Server did not start')
  }
  let server = await start()
  return {
    dir,
    base,
    password,
    async restart() {
      server.kill()
      await new Promise((r) => server.once('exit', r))
      server = await start()
    },
    close() {
      server.kill()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
export function sample(day: number) {
  return (
    '<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:ext="urn:test"><trk><trkseg>' +
    [0, 12, 24, 36, 48, 148, 248, 348, 360, 372, 384, 396]
      .map(
        (x, i) =>
          '<trkpt lat="35" lon="' +
          (139 + x / 91000) +
          '"><ele>8</ele><time>2026-01-0' +
          day +
          'T10:0' +
          Math.floor(i / 6) +
          ':' +
          (i % 6) +
          '0+09:00</time><extensions><ext:accuracy_horizontal>3</ext:accuracy_horizontal></extensions></trkpt>',
      )
      .join('') +
    '</trkseg></trk></gpx>'
  )
}
