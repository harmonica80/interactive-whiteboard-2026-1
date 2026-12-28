// 使用中的白板換成新版規則：檢查、整理、發布、還原
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { secureRules } from '../scripts/build-secure-rules.mjs'
import { Server, openRules } from './secure-server.mjs'
import { open, PASSWORD } from './secure-classroom.mjs'

const source = readFileSync(new URL('../js/rules-upgrade.js', import.meta.url), 'utf8')
const plain = value => JSON.parse(JSON.stringify(value))
function board(server, device, options) {
  const page = open(server, device, options)
  page.app.getUserId = () => device
  vm.runInContext(source, page.window)
  return { ...page, auth: page.window.auth, upgrade: page.window.rulesUpgrade }
}
async function oldBoard() {
  const server = new Server(openRules)
  const teacher = board(server, 'teacher-pc', { admin: true })
  const id = teacher.auth.getActiveTeacherId()
  await teacher.auth.saveTeacherProfile(id, { name: '述文老師', passwordHash: await teacher.auth.createPasswordHash(PASSWORD) })
  await teacher.window.rawRef('registered_classes').set({ A: { code: 'A', ownerTeacherId: id }, B: { code: 'B' }, C: { code: 'C', ownerTeacherId: 'deleted' } })
  for (const code of ['A', 'B']) await teacher.window.rawRef(`classes/${code}/quiz/students/u1`).set({ name: '小明', studentNumber: '01', note: '王小明' })
  await teacher.window.rawRef('quiz/students/u9').set({ name: '訪客', note: '一次性備註' })
  return { server, teacher, id }
}

test('檢查只讀取資料，並列出未綁定班級、其他老師與在線裝置', async () => {
  const { server, teacher } = await oldBoard()
  await teacher.auth.saveTeacherProfile('t2', { name: '林老師', passwordHash: await teacher.auth.createPasswordHash('OtherPass99') })
  teacher.auth.setActiveTeacher((await teacher.window.rawRef('registered_classes/A/ownerTeacherId').once('value')).val())
  await teacher.window.rawRef('classes/A/quiz/presence').set({ me: { userId: 'teacher-pc', timestamp: Date.now() }, s: { userId: 's', timestamp: Date.now() }, old: { userId: 'o', timestamp: 1 } })
  const before = JSON.stringify(server.value('/'))
  const state = plain(await teacher.upgrade.check())
  assert.deepEqual(state, { active: false, hasPassword: true, classCount: 3, unowned: ['B', 'C'], waitingTeachers: ['林老師'], prepared: false, online: 1 })
  assert.equal(JSON.stringify(server.value('/')), before)
})

test('整理後換規則：原密碼可登入、姓名與備註只有老師讀得到，貼回舊規則仍可登入', async () => {
  const { server, teacher, id } = await oldBoard()
  assert.equal(await teacher.upgrade.claimClasses(['B', 'C']), 2)
  await assert.rejects(teacher.upgrade.prepare('WrongPass99'))
  assert.equal(server.value('teacher_secrets'), null)
  assert.deepEqual(plain(await teacher.upgrade.prepare(PASSWORD)), { classes: 3, moved: 3 })
  assert.equal(server.value('classes/B/quiz/students/u1/note'), null)
  assert.equal(server.value('quiz/studentNotes/u9'), '一次性備註')
  assert.deepEqual(plain(await teacher.upgrade.prepare(PASSWORD)), { classes: 3, moved: 0 })
  assert.equal((await teacher.upgrade.check()).prepared, true)

  server.useRules(secureRules)
  assert.equal(await teacher.auth.dbAuth.isActive(), false)
  assert.equal(await teacher.auth.dbAuth.isActive(true), true)
  const after = board(server, 'teacher-pc2', { admin: true })
  assert.equal((await after.auth.verifyPassword(PASSWORD)).success, true)
  assert.deepEqual(plain(await after.upgrade.check()), { active: true, hasPassword: true, classCount: 3, unowned: [] })
  await after.window.rawRef('registered_classes/B/name').set('乙班')
  const student = board(server, 'student')
  for (const path of ['student_real_names', 'quiz/studentNotes']) await assert.rejects(student.window.rawRef(`classes/B/${path}`).once('value'), /permission_denied/)

  server.useRules(openRules)
  assert.equal((await board(server, 'teacher-pc3').auth.verifyPassword(PASSWORD)).success, true)
  assert.equal(server.value(`teachers/${id}/name`), '述文老師')
})

test('同學不能使用更新功能', async () => {
  const { server } = await oldBoard()
  const student = board(server, 'student')
  for (const run of [() => student.upgrade.check(), () => student.upgrade.claimClasses(['B']), () => student.upgrade.prepare(PASSWORD)]) await assert.rejects(run(), /請先登入/)
})

test('新版規則下忘記密碼：刪除 teacher_secrets 後可重新設定，班級照常管理', async () => {
  const server = new Server(secureRules)
  const teacher = open(server, 'teacher-pc', { admin: true })
  await teacher.window.auth.dbAuth.setup({ name: '王老師', password: PASSWORD })
  const id = teacher.window.auth.getActiveTeacherId()
  await teacher.window.rawRef('registered_classes/A').set({ code: 'A', ownerTeacherId: id })
  assert.equal((await teacher.window.auth.verifyPassword('WrongPass99')).needsSetup, undefined)
  assert.equal((await open(server, 'x').window.auth.verifyPassword('1234')).needsSetup, undefined)

  const data = plain(server.value('/'))
  delete data.teacher_secrets // 擁有者在 Firebase 主控台刪除
  const rescued = new Server(secureRules, data)
  for (const name of ['teacher-pc', 'new-pc']) {
    const result = await open(rescued, name).window.auth.verifyPassword('1234')
    assert.equal(result.needsSetup, true, name)
  }
  const device = open(rescued, 'new-pc', { admin: true })
  await device.window.auth.dbAuth.setup({ name: '王老師', password: 'BrandNew2027' })
  assert.equal(device.window.auth.getActiveTeacherId(), id)
  await device.window.rawRef('registered_classes/A/name').set('甲班')
  assert.equal((await open(rescued, 'home').window.auth.verifyPassword(PASSWORD)).success, false)
  assert.equal((await open(rescued, 'home2').window.auth.verifyPassword('BrandNew2027')).success, true)
})

test('規則檔與產生程式一致，且建立白板頁面與介紹頁都提供新版規則', () => {
  assert.deepEqual(JSON.parse(readFileSync(new URL('../firebase-rules.secure.json', import.meta.url), 'utf8')), plain(secureRules))
  const flag = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').match(/NEW_RULES_READY = (true|false)/)[1]
  assert.equal(flag('js/board-connection.js'), 'true')
  const intro = readFileSync(new URL('../whiteboard-intro.html', import.meta.url), 'utf8')
  assert.match(intro, /firebase-rules\.secure\.json/); assert.doesNotMatch(intro, /auth != null|兩種模式的資料庫都不區分/)
})
