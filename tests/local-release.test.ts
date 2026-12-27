import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

test('local release dry runs treat dotenv as data and keep values out of diagnostics', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'journal-release-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const script = join(root, 'scripts/local-release.ts')
  mkdirSync(join(root, 'scripts'))
  mkdirSync(join(root, 'mobile'))
  copyFileSync(new URL('../scripts/local-release.ts', import.meta.url), script)
  writeFileSync(join(root, 'mobile/pubspec.yaml'), 'version: 2.0.0+99\n')
  const dotenv = join(root, '.env')
  const marker = join(root, 'executed')
  writeFileSync(
    dotenv,
    [
      `DEPLOY_DIR="/synthetic/release $(touch ${marker})"`,
      'JOURNAL_SIGNING_PROPERTIES="/synthetic/private signing.properties"',
      'JOURNAL_DEFAULT_ORIGIN=https://synthetic-release.invalid',
    ].join('\n'),
    { mode: 0o600 },
  )

  const run = (mode: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) =>
    spawnSync(process.execPath, [script, mode, '--dry-run', ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
    })

  assert.equal(run('web').status, 0)
  assert.equal(existsSync(marker), false)
  assert.equal(run('web', [], { DEPLOY_DIR: 'relative' }).status, 1)
  assert.equal(run('web', ['--deploy-dir', '/synthetic/override'], { DEPLOY_DIR: 'relative' }).status, 0)
  const android = run('android')
  assert.equal(android.status, 0)
  assert.match(android.stdout, /2\.0\.0\+99/)
  assert.match(android.stdout, /私有登录预填地址/)
  assert.doesNotMatch(android.stdout + android.stderr, /synthetic|signing\.properties/)
  const invalid = run('android', [], { JOURNAL_DEFAULT_ORIGIN: 'https://invalid.example/path' })
  assert.equal(invalid.status, 1)
  assert.doesNotMatch(invalid.stdout + invalid.stderr, /invalid\.example/)
  const publicPlan = run('android', ['--default-origin', ''], {
    JOURNAL_DEFAULT_ORIGIN: 'https://invalid.example/path',
  })
  assert.equal(publicPlan.status, 0)
  assert.match(publicPlan.stdout, /地址由使用者填写/)
  chmodSync(dotenv, 0o644)
  assert.match(run('web').stderr, /0600/)
})
