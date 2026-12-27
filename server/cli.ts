import { randomBytes } from 'node:crypto'
import { db, findUser, hash, check } from './model.ts'
import { importZip } from './archive.ts'

const [, , cmd, arg, path] = process.argv
if (cmd === 'init') {
  check(!db.prepare('SELECT 1 FROM users').get(), 'initialized')
  const password = randomBytes(18).toString('base64url')
  db.prepare('INSERT INTO users(name,password,admin) VALUES(?,?,1)').run('admin', await hash(password))
  process.stdout.write(password + '\n')
} else if (cmd === 'import') {
  const user = findUser(arg)
  check(user && path, 'importArguments')
  console.log(await importZip(user.id, path))
} else if (cmd === 'reset-admin') {
  const password = randomBytes(18).toString('base64url')
  db.prepare("UPDATE users SET password=?,version=version+1 WHERE name='admin'").run(
    await hash(password),
  )
  process.stdout.write(password + '\n')
} else throw new Error('init | import USER FILE | reset-admin')
db.close()
