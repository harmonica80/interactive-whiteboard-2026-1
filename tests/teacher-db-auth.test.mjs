// 以 firebase-rules.secure.json 的規則實際模擬老師與同學的裝置
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { webcrypto } from 'node:crypto'
import vm from 'node:vm'
import targaryen from 'targaryen'
import { secureRules } from '../scripts/build-secure-rules.mjs'

const source = ['teacher_auth_manager.js', 'teacher-db-auth.js'].map(name => readFileSync(new URL(`../js/${name}`, import.meta.url), 'utf8'))
const openRules = { rules: { $node: { '.read': 'auth != null', '.write': 'auth != null' } } }
const TIMESTAMP = { '.sv': 'timestamp' }
const denied = path => Object.assign(new Error(`permission_denied at ${path}`), { code: 'PERMISSION_DENIED' })

// 轉成一般資料；真正的 Firebase 遇到 undefined 會直接報錯，這裡比照
const plain = value => JSON.parse(JSON.stringify(value, (key, item) => { if (item === undefined) throw new Error(`undefined at ${key}`); return item }))

class Server {
  constructor(rules, data = {}) { this.time = 1_800_000_000_000; this.db = targaryen.database(rules, data, this.time) }
  useRules(rules) { this.db = targaryen.database(rules, this.value('/') || {}, this.time) }
  value(path) { return this.db.snapshot('/' + path.replace(/^\//, '')).val() }
  device(uid, { mode = 'secure', classCode = '' } = {}) {
    const store = () => { const map = new Map(); return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) } }
    const as = () => this.db.with({ auth: uid ? { uid } : null, timestamp: this.time })
    const commit = (result, path) => { if (!result.allowed) throw denied(path); this.db = result.newDatabase }
    const window = {
      crypto: webcrypto, TextEncoder, console: { ...console, warn() {} }, setInterval: () => 1, clearInterval() {}, currentClassCode: classCode,
      boardStorage: { local: store(), session: store() }, boardTarget: { mode }, firebaseAuth: { currentUser: { uid } },
      firebase: { database: { ServerValue: { TIMESTAMP } } },
      rawRef: path => ({
        once: async () => {
          if (!as().read('/' + path.replace(/^\//, '')).allowed) throw denied(path)
          const value = this.value(path)
          return { val: () => value, exists: () => value !== null }
        },
        set: async value => commit(as().write('/' + path, plain(value), { now: this.time }), path),
        remove: async () => commit(as().write('/' + path, null, { now: this.time }), path),
        update: async values => commit(as().update(path === '/' ? '/' : '/' + path, plain(values), { now: this.time }), path)
      })
    }
    window.window = window
    const context = vm.createContext(window)
    source.forEach(code => vm.runInContext(code, context))
    window.auth = window.teacherAuthManager
    // 測試只驗證流程，降低運算次數以加快速度
    window.auth.derivePasswordHash = async (password, salt) => window.auth.sha256(password + Array.from(salt).join())
    return window
  }
}
const PASSWORD = 'MyOwnPass2026'
async function boardWithTeacher() {
  const server = new Server(secureRules, { registered_classes: { A: { code: 'A' } } })
  const teacher = server.device('teacher-pc')
  await teacher.auth.dbAuth.setup({ name: '王老師', password: PASSWORD, hint: '提示' })
  return { server, teacher, id: teacher.auth.getActiveTeacherId() }
}
const login = async (device, password) => device.auth.verifyPassword(password)

test('第一次使用：1234 只會進入設定密碼，不會直接登入', async () => {
  const device = new Server(secureRules).device('d1')
  const result = await login(device, '1234')
  assert.equal(result.success, false)
  assert.equal(result.needsSetup, true)
  assert.equal((await login(device, 'abcdefgh')).success, false)
})

test('設定密碼後可登入；換裝置輸入同一組密碼即可', async () => {
  const { server } = await boardWithTeacher()
  const other = server.device('home-pc')
  assert.equal((await login(other, PASSWORD)).success, true)
  assert.equal((await login(server.device('x'), '1234')).success, false)
  assert.equal((await login(server.device('y'), 'WrongPass99')).success, false)
})

test('公開資料不含密碼；任何裝置都讀不到密碼證明', async () => {
  const { server, teacher, id } = await boardWithTeacher()
  assert.ok(!('passwordHash' in server.value(`teachers/${id}`)))
  for (const device of [teacher, server.device('student')]) {
    await assert.rejects(device.rawRef(`teacher_secrets/${id}`).once('value'), /permission_denied/)
    await assert.rejects(device.rawRef('teacher_secrets').once('value'), /permission_denied/)
  }
})

test('同學不能冒充、覆蓋或新增老師', async () => {
  const { server, id } = await boardWithTeacher()
  const student = server.device('student')
  const proof = 'a'.repeat(64)
  await assert.rejects(student.rawRef(`teacher_secrets/${id}`).set(proof), /permission_denied/)
  await assert.rejects(student.rawRef(`teacher_secrets/${id}`).remove(), /permission_denied/)
  await assert.rejects(student.rawRef('teacher_secrets/new').set(proof), /permission_denied/)
  await assert.rejects(student.rawRef('teacher_secrets').remove(), /permission_denied/)
  await assert.rejects(student.rawRef('teacher_sessions/student').set({ tid: id, proof, at: TIMESTAMP }), /permission_denied/)
  await assert.rejects(student.rawRef('teacher_sessions/student').set({ tid: 'none', proof, at: TIMESTAMP }), /permission_denied/)
  await assert.rejects(student.rawRef('teacher_sessions/teacher-pc').once('value'), /permission_denied/)
  await assert.rejects(student.rawRef('teacher_sessions/teacher-pc').remove(), /permission_denied/)
  await assert.rejects(student.rawRef(`teachers/${id}/name`).set('我是老師'), /permission_denied/)
  await assert.rejects(student.rawRef('teachers').remove(), /permission_denied/)
  await assert.rejects(student.rawRef('/').update({ [`teacher_secrets/${id}`]: proof, 'teacher_sessions/student': { tid: id, proof, at: TIMESTAMP } }), /permission_denied/)
  await assert.rejects(student.auth.dbAuth.setup({ name: 'x', password: 'student-pass' }), /已經有老師/)
})

test('更改密碼後舊裝置失效，新密碼可登入', async () => {
  const { server, teacher } = await boardWithTeacher()
  const old = server.device('old-pc')
  await login(old, PASSWORD)
  await teacher.auth.dbAuth.changePassword('BrandNew2027')
  assert.equal(await old.auth.dbAuth.refreshSession(), false)
  assert.notEqual(await old.auth.checkRestoredSession(), '')
  assert.equal((await login(old, PASSWORD)).success, false)
  assert.equal((await login(old, 'BrandNew2027')).success, true)
  assert.equal(await teacher.auth.checkRestoredSession(), '')
})

test('登出與超過 12 小時後不再是老師裝置', async () => {
  const { server, teacher, id } = await boardWithTeacher()
  const RealDate = Date.now
  teacher.Date = class extends Date { static now() { return server.time } }
  await teacher.rawRef(`teachers/${id}/name`).set('王大明')
  server.time += 13 * 60 * 60 * 1000
  await assert.rejects(teacher.rawRef(`teachers/${id}/name`).set('逾時'), /permission_denied/)
  assert.equal((await login(teacher, PASSWORD)).success, true)
  await teacher.rawRef(`teachers/${id}/name`).set('重新登入')
  await teacher.auth.dbAuth.logout()
  await assert.rejects(teacher.rawRef(`teachers/${id}/name`).set('已登出'), /permission_denied/)
  assert.equal(Date.now, RealDate)
})

test('老師可更新姓名、提示與計時器常用時間，不能再寫入舊式密碼資料', async () => {
  const { server, teacher, id } = await boardWithTeacher()
  await teacher.auth.saveTeacherProfile(id, { name: '新姓名', passwordHint: '新提示' })
  await teacher.rawRef(`teachers/${id}/timerPresets`).set([{ name: '討論', seconds: 60 }])
  assert.equal(server.value(`teachers/${id}`).name, '新姓名')
  assert.ok(server.value(`teachers/${id}`).passwordSalt)
  await assert.rejects(teacher.rawRef(`teachers/${id}/passwordHash`).set('x'), /permission_denied/)
  assert.equal((await login(server.device('b'), PASSWORD)).success, true)
})

test('從現有白板升級：準備、換規則、第一次登入自動換新密碼證明', async () => {
  const server = new Server(openRules)
  const teacher = server.device('teacher-pc')
  const id = teacher.auth.getActiveTeacherId()
  await teacher.auth.saveTeacherProfile(id, { name: '述文老師', passwordHash: await teacher.auth.createPasswordHash(PASSWORD) })
  await teacher.rawRef('registered_classes/A').set({ code: 'A', ownerTeacherId: id })
  assert.equal(await teacher.auth.usesDatabaseCheck(), false)
  assert.equal((await login(teacher, PASSWORD)).success, true)
  await assert.rejects(teacher.auth.dbAuth.prepare('WrongPass99'))
  await teacher.auth.dbAuth.prepare(PASSWORD)
  const leaked = server.value(`teacher_secrets/${id}`)
  assert.equal((await login(server.device('before', { classCode: 'A' }), PASSWORD)).success, true)

  server.useRules(secureRules)
  const after = server.device('teacher-pc', { classCode: 'A' })
  assert.equal((await login(after, PASSWORD)).success, true)
  assert.notEqual(server.value(`teacher_secrets/${id}`), leaked)
  assert.ok(!server.value(`teachers/${id}`).passwordHash && !server.value(`teachers/${id}`).renewProof)
  await assert.rejects(server.device('thief').rawRef('teacher_sessions/thief').set({ tid: id, proof: leaked, at: TIMESTAMP }), /permission_denied/)

  server.useRules(openRules)
  assert.equal((await login(server.device('rollback', { classCode: 'A' }), PASSWORD)).success, true)
  assert.equal((await login(server.device('rollback2'), PASSWORD)).success, true)
  assert.equal((await login(server.device('rollback3'), '1234')).success, false)
})

test('資料庫擁有者刪除密碼後，可重新設定並接續管理原有班級', async () => {
  const server = new Server(secureRules, { registered_classes: { A: { ownerTeacherId: 'teacher_old' }, B: { ownerTeacherId: 'teacher_old' } } })
  const device = server.device('new-pc', { classCode: 'A' })
  assert.equal((await login(device, '1234')).needsSetup, true)
  await device.auth.dbAuth.setup({ name: '述文老師', password: PASSWORD })
  assert.equal(device.auth.getActiveTeacherId(), 'teacher_old')
  assert.equal(await device.auth.checkRestoredSession(), '')
})

test('簡易模式與尚未換規則的安全模式維持原本登入方式', async () => {
  for (const mode of ['simple', 'secure']) {
    const device = new Server(openRules).device('pc', { mode })
    assert.equal(await device.auth.usesDatabaseCheck(), false)
    assert.equal((await login(device, '1234')).success, true)
  }
})

test('裝置登記：只能登記自己的裝置；班級其他資料照常讀寫', async () => {
  const server = new Server(secureRules)
  const phone = server.device('phone-a'), other = server.device('phone-b')
  for (const base of ['classes/A/device_links', 'device_links']) {
    await phone.rawRef(`${base}/phone-a`).set({ uid: 'r1', at: TIMESTAMP })
    await phone.rawRef(`${base}/phone-a`).set({ uid: 'r2', at: TIMESTAMP })
    assert.equal(server.value(`${base}/phone-a`).uid, 'r2')
    await assert.rejects(other.rawRef(`${base}/phone-a`).set({ uid: 'r9', at: TIMESTAMP }))
    await assert.rejects(phone.rawRef(`${base}/phone-a`).set({ uid: '', at: TIMESTAMP }))
    await assert.rejects(phone.rawRef(`${base}/phone-a`).set({ uid: 'r1', at: 123 }))
    await assert.rejects(server.device(null).rawRef(`${base}/x`).set({ uid: 'r1', at: TIMESTAMP }))
  }
  await other.rawRef('classes/A/quiz/answers/r1').set([1])
  await other.rawRef('classes/B').set({ quiz: { students: { r1: { name: '小美' } } } })
  await other.rawRef('classes/A').remove()
  assert.equal(server.value('classes/A'), null)
})
