// 以 firebase-rules.secure.json 的規則實際模擬老師與同學的裝置
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { webcrypto } from 'node:crypto'
import vm from 'node:vm'
import targaryen from 'targaryen'
import { secureRules } from '../scripts/build-secure-rules.mjs'

const source = ['teacher_auth_manager.js', 'teacher-db-auth.js'].map(name => readFileSync(new URL(`../js/${name}`, import.meta.url), 'utf8'))
// 只取用班級管理物件，資料庫連線由下方的模擬裝置提供
const classManager = readFileSync(new URL('../js/firebase-config.js', import.meta.url), 'utf8')
source.push(classManager.slice(0, classManager.indexOf('\n};') + 3))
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
          if (!as().read('/' + path.replace(/^\//, ''), { now: this.time }).allowed) throw denied(path)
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
    // 實際程式以 REST 查詢單一班級，這裡改以同樣的讀取權限模擬
    window.classes = window.ClassRoomManager
    window.classes.checkClassExists = async code => (await window.rawRef(`registered_classes/${code}`).once('value')).exists()
    window.classes.getActiveClassCode = () => ''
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
  await assert.rejects(other.rawRef('classes/A').remove(), /permission_denied/)
})

test('班級管理：老師可建立、修改、更改代碼與刪除', async () => {
  const { server, teacher, id } = await boardWithTeacher()
  await teacher.classes.registerClass('甲班', '甲', '王老師', id)
  await teacher.rawRef('classes/甲班/quiz/students/r1').set({ name: '小美', points: 5 })
  const phone = server.device('phone')
  await phone.rawRef('classes/甲班/device_links/phone').set({ uid: 'r1', at: TIMESTAMP })
  await teacher.classes.updateClass('甲班', '甲班', '新名稱', true)
  assert.equal(server.value('registered_classes/甲班').name, '新名稱')
  await teacher.classes.updateClass('甲班', '乙班', '乙')
  assert.equal(server.value('registered_classes/甲班'), null)
  assert.equal(server.value('classes/甲班'), null)
  assert.equal(server.value('registered_classes/乙班').ownerTeacherId, id)
  assert.deepEqual(server.value('classes/乙班'), { quiz: { students: { r1: { name: '小美', points: 5 } } } })
  await teacher.classes.deleteClass('乙班')
  assert.equal(server.value('registered_classes/乙班'), null)
  assert.equal(server.value('classes/乙班'), null)
})

test('班級管理：同學不能讀清單、建立、修改或刪除班級，只能查詢單一代碼', async () => {
  const { server, teacher, id } = await boardWithTeacher()
  await teacher.classes.registerClass('甲班', '甲', '王老師', id)
  await teacher.rawRef('classes/甲班/questions/q1').set({ text: '問題' })
  const student = server.device('student')
  assert.equal(await student.classes.checkClassExists('甲班'), true)
  assert.equal(await student.classes.checkClassExists('沒有'), false)
  await student.rawRef('classes/甲班/questions/q2').set({ text: '同學提問' })
  for (const attempt of [
    () => student.rawRef('registered_classes').once('value'),
    () => student.rawRef('registered_classes').remove(),
    () => student.classes.registerClass('假班', '假', '同學', id),
    () => student.rawRef('registered_classes/甲班').remove(),
    () => student.rawRef('registered_classes/甲班/name').set('改名'),
    () => student.rawRef('registered_classes/甲班/ownerTeacherId').set('student'),
    () => student.rawRef('registered_classes/甲班/requireRealName').set(true),
    () => student.rawRef('classes').once('value'),
    () => student.rawRef('classes').remove(),
    () => student.rawRef('classes/甲班').once('value'),
    () => student.rawRef('classes/甲班').remove(),
    () => student.rawRef('classes/甲班').set({ questions: {} }),
    () => student.classes.updateClass('甲班', '搶走', '搶走'),
    () => student.classes.deleteClass('甲班')
  ]) await assert.rejects(attempt(), undefined, attempt.toString())
  assert.equal(server.value('classes/甲班/questions/q1/text'), '問題')
  assert.equal(server.value('registered_classes/甲班').name, '甲')
})

test('班級管理：別班老師不能動；未綁定或原老師已不存在的班級可以接手；登出後失效', async () => {
  const other = { code: 'O', name: '別班', ownerTeacherId: 'other' }
  const server = new Server(secureRules, {
    registered_classes: { U: { code: 'U', name: '未綁定' }, E: { code: 'E', name: '空白', ownerTeacherId: '' }, G: { code: 'G', name: '舊', ownerTeacherId: 'gone' }, O: other },
    classes: { O: { questions: { q: 1 } } }
  })
  const teacher = server.device('teacher-pc')
  teacher.auth.setActiveTeacher('me', '王老師')
  // 直接建立兩位老師，驗證規則本身
  await teacher.auth.dbAuth.setup({ name: '王老師', password: PASSWORD })
  const id = teacher.auth.getActiveTeacherId()
  const data = server.value('/')
  data.teacher_secrets.second = 'b'.repeat(64)
  data.registered_classes.O.ownerTeacherId = 'second'
  server.db = targaryen.database(secureRules, data, server.time)

  for (const attempt of [
    () => teacher.rawRef('registered_classes/O/name').set('x'),
    () => teacher.rawRef('registered_classes/O/ownerTeacherId').set(id),
    () => teacher.rawRef('registered_classes/O').remove(),
    () => teacher.rawRef('classes/O').remove(),
    () => teacher.rawRef('classes/O').once('value'),
    () => teacher.rawRef('registered_classes/N').set({ code: 'N', name: 'N', ownerTeacherId: 'second' }),
    () => teacher.rawRef('registered_classes/N').set({ code: 'X', name: 'N', ownerTeacherId: id })
  ]) await assert.rejects(attempt(), /permission_denied/, attempt.toString())

  for (const code of ['U', 'E', 'G']) {
    await teacher.rawRef(`registered_classes/${code}`).update({ name: '改名' })
    await teacher.rawRef(`registered_classes/${code}/ownerTeacherId`).set(id)
    assert.equal(server.value(`registered_classes/${code}`).ownerTeacherId, id)
  }
  await teacher.rawRef('registered_classes').once('value')
  await teacher.auth.dbAuth.logout()
  await assert.rejects(teacher.rawRef('registered_classes').once('value'), /permission_denied/)
  await assert.rejects(teacher.rawRef('registered_classes/U').remove(), /permission_denied/)
})

test('更改班級代碼中途失敗時，原班級與資料完全不變', async () => {
  const { server, teacher, id } = await boardWithTeacher()
  await teacher.classes.registerClass('A1', '甲', '王老師', id)
  await teacher.rawRef('classes/A1/questions/q1').set('題目')
  const original = teacher.rawRef
  teacher.rawRef = path => path === '/' ? { ...original(path), update: async () => { throw new Error('網路中斷') } } : original(path)
  await assert.rejects(teacher.classes.updateClass('A1', 'A2', '甲'), /網路中斷/)
  assert.equal(server.value('registered_classes/A1').name, '甲')
  assert.equal(server.value('classes/A1/questions/q1'), '題目')
  assert.equal(server.value('registered_classes/A2'), null)
})
