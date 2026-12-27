import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, parseEnv } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const mobile = join(root, 'mobile')

class ReleaseError extends Error {}

function projectEnv() {
  const path = join(root, '.env')
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info) return {}
  if (!info.isFile() || (info.mode & 0o077) !== 0) {
    throw new ReleaseError('仓库 .env 必须是仅当前用户可读写的普通文件，请检查权限 0600')
  }
  return parseEnv(readFileSync(path, 'utf8'))
}

function absolute(value: string | undefined, key: string) {
  if (!value || !isAbsolute(value) || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new ReleaseError(`${key} 需要填写绝对路径`)
  }
  return value
}

function origin(value: string) {
  if (!value) return ''
  const url = URL.parse(value)
  if (
    !url ||
    !/^https?:\/\//.test(value) ||
    /[\s\\?#@]/.test(value) ||
    (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) ||
    url.pathname !== '/'
  )
    throw new ReleaseError('JOURNAL_DEFAULT_ORIGIN 需要 HTTPS 根地址，本机回环可使用 HTTP')
  return url.origin
}

function run(
  label: string,
  command: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  capture = false,
) {
  console.log(label)
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    stdio: ['ignore', capture ? 'pipe' : 'ignore', 'ignore'],
  })
  if (result.status !== 0) {
    const reason =
      result.error && 'code' in result.error ? result.error.code : (result.signal ?? result.status)
    throw new ReleaseError(`${label}失败（${reason}），请在可信终端检查对应工具`)
  }
  return result.stdout
}

function deploy(directory: string, dryRun: boolean) {
  if (dryRun) console.log('演练模式只校验仓库配置，跳过外部命令及写入')
  console.log('Web 更新会校验运行配置、构建镜像、更新 Compose 并等待健康检查')
  if (dryRun) return
  const runtime = join(directory, '.env')
  if (!statSync(runtime, { throwIfNoEntry: false })?.isFile()) {
    throw new ReleaseError('运行目录需要已有的 .env，请先配置现有数据路径')
  }
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (key.startsWith('COMPOSE_')) delete env[key]
  for (const key of ['APP_UID', 'APP_GID', 'PORT', 'DATA_DIR', 'SECURE_COOKIE']) delete env[key]
  const compose = ['compose', '--project-name', 'calendar-journal']
  const runtimeArgs = [...compose, '--project-directory', directory, '--env-file', runtime]
  const source = join(root, 'compose.yaml')
  const config = JSON.parse(
    run(
      '校验运行 Compose',
      'docker',
      [...runtimeArgs, '-f', source, 'config', '--no-path-resolution', '--format', 'json'],
      directory,
      env,
      true,
    ),
  ) as { services?: { web?: { volumes?: { target: string; source: string }[] } } }
  const data = config.services?.web?.volumes?.find((volume) => volume.target === '/data')?.source
  if (!data || !isAbsolute(data) || !statSync(data, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ReleaseError('运行 .env 的 DATA_DIR 必须指向已有的绝对数据目录')
  }
  run(
    '构建 Web 镜像',
    'docker',
    [
      ...compose,
      '--env-file',
      '/dev/null',
      '-f',
      'compose.yaml',
      '-f',
      'compose.override.yaml',
      'build',
      'web',
    ],
    root,
    env,
  )
  for (const [from, to] of [
    [source, 'docker-compose.yml'],
    [join(root, 'deploy/README.md'), 'README.md'],
    [join(root, 'deploy/AGENTS.md'), 'AGENTS.md'],
  ]) {
    run('安装部署文件', 'install', ['-m', '644', from, join(directory, to)], root, env)
  }
  run(
    '更新 Web 并等待健康检查',
    'docker',
    [
      ...runtimeArgs,
      '-f',
      'docker-compose.yml',
      'up',
      '-d',
      '--no-build',
      '--pull',
      'never',
      '--wait',
      'web',
    ],
    directory,
    env,
  )
}

function buildAndroid(
  options: {
    signing: string
    prefill: string
    applicationId: string
    destination: string
    flutter: string
    sdk: string | undefined
    jdk: string | undefined
  },
  dryRun: boolean,
) {
  if (dryRun) console.log('演练模式只校验仓库配置，跳过外部命令及写入')
  const buildTools = options.sdk && join(options.sdk, 'build-tools')
  const version = /^version:\s+([\w.+-]+)\s*$/m.exec(
    readFileSync(join(mobile, 'pubspec.yaml'), 'utf8'),
  )?.[1]
  if (!version) throw new ReleaseError('pubspec.yaml 中缺少有效的 Android 发布版本')
  console.log(`Android ${version} 会构建发布 APK、验证签名并生成 SHA-256`)
  console.log(options.prefill ? 'APK 将包含私有登录预填地址' : 'APK 的登录地址由使用者填写')
  if (dryRun) return
  if (!statSync(options.signing, { throwIfNoEntry: false })?.isFile()) {
    throw new ReleaseError('找不到 JOURNAL_SIGNING_PROPERTIES 指定的签名配置文件')
  }
  if (!buildTools || !statSync(buildTools, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ReleaseError('请设置 ANDROID_HOME，Android SDK 需已安装 build-tools')
  }
  const signer = readdirSync(buildTools)
    .filter((name) => /^\d+\.\d+\.\d+$/.test(name))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .map((name) => join(buildTools, name, 'apksigner'))
    .find(existsSync)
  if (!signer) throw new ReleaseError('已安装的 Android build-tools 中找不到 apksigner')

  const env = {
    ...process.env,
    ANDROID_HOME: options.sdk,
    ANDROID_SDK_ROOT: options.sdk,
    JOURNAL_SIGNING_PROPERTIES: options.signing,
    JOURNAL_ANDROID_APPLICATION_ID: options.applicationId,
  }
  if (options.jdk) {
    Object.assign(env, {
      JAVA_HOME: options.jdk,
      GRADLE_OPTS: `${process.env.GRADLE_OPTS ?? ''} -Dorg.gradle.java.home=${JSON.stringify(options.jdk)}`,
    })
  }
  process.umask(0o077)
  run('恢复 Flutter 依赖', options.flutter, ['pub', 'get', '--enforce-lockfile'], mobile, env)
  run(
    '构建 Android 发布 APK',
    options.flutter,
    ['build', 'apk', '--release', '--no-pub', `--dart-define=JOURNAL_DEFAULT_ORIGIN=${options.prefill}`],
    mobile,
    env,
  )
  const apk = join(mobile, 'build/app/outputs/flutter-apk/app-release.apk')
  chmodSync(apk, 0o600)
  mkdirSync(options.destination, { recursive: true })
  const staging = mkdtempSync(join(options.destination, '.android-release-'))
  try {
    const filename = `calendar-journal-${version}.apk`
    const staged = join(staging, filename)
    copyFileSync(apk, staged)
    chmodSync(staged, 0o600)
    run('验证 APK 签名', signer, ['verify', staged], mobile, env)
    const hash = createHash('sha256').update(readFileSync(staged)).digest('hex')
    writeFileSync(staged + '.sha256', `${hash}  ${filename}\n`)
    renameSync(staged, join(options.destination, filename))
    renameSync(staged + '.sha256', join(options.destination, filename + '.sha256'))
    console.log(`已生成 ${filename} 和 SHA-256 校验文件`)
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

function main() {
  const [mode, ...args] = process.argv.slice(2)
  if (mode !== 'web' && mode !== 'android') throw new ReleaseError('请选择 web 或 android 发布入口')
  const file = projectEnv()
  const get = (key: string, flag?: string) => flag ?? process.env[key] ?? file[key]
  const common = { 'dry-run': { type: 'boolean' } } as const
  if (mode === 'web') {
    const { values } = parseArgs({ args, options: { ...common, 'deploy-dir': { type: 'string' } } })
    return deploy(absolute(get('DEPLOY_DIR', values['deploy-dir']), 'DEPLOY_DIR'), !!values['dry-run'])
  }
  const { values } = parseArgs({
    args,
    options: {
      ...common,
      'signing-properties': { type: 'string' },
      'default-origin': { type: 'string' },
      'application-id': { type: 'string' },
      'output-dir': { type: 'string' },
    },
  })
  const applicationId =
    get('JOURNAL_ANDROID_APPLICATION_ID', values['application-id']) || 'org.calendarjournal.app'
  if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(applicationId)) {
    throw new ReleaseError('JOURNAL_ANDROID_APPLICATION_ID 需要有效的 Android 应用标识')
  }
  const output = get('JOURNAL_ANDROID_RELEASE_DIR', values['output-dir'])
  const flutter = get('JOURNAL_FLUTTER_BIN')
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? file.ANDROID_HOME
  const jdk = get('JAVA_HOME')
  buildAndroid(
    {
      signing: absolute(
        get('JOURNAL_SIGNING_PROPERTIES', values['signing-properties']),
        'JOURNAL_SIGNING_PROPERTIES',
      ),
      prefill: origin(get('JOURNAL_DEFAULT_ORIGIN', values['default-origin']) ?? ''),
      applicationId,
      destination: output
        ? absolute(output, 'JOURNAL_ANDROID_RELEASE_DIR')
        : join(root, 'releases/android'),
      flutter: flutter ? absolute(flutter, 'JOURNAL_FLUTTER_BIN') : 'flutter',
      sdk: sdk ? absolute(sdk, 'ANDROID_HOME') : undefined,
      jdk: jdk ? absolute(jdk, 'JAVA_HOME') : undefined,
    },
    !!values['dry-run'],
  )
}

try {
  main()
} catch (error) {
  // System and argument-parser errors may contain paths or arguments.
  const message =
    error instanceof ReleaseError ? error.message : '发布操作失败，请检查命令参数与本机文件权限'
  console.error(message)
  process.exitCode = 1
}
