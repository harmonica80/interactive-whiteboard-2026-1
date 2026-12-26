// 以實際的 app.js 登入流程與新版規則，模擬老師與同學的裝置
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { secureRules } from '../scripts/build-secure-rules.mjs'
import { Server, openRules, TIMESTAMP } from './secure-server.mjs'

const appSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const classSource = appSource.slice(appSource.indexOf('class App {'), appSource.indexOf('\n}\n') + 3)
const PASSWORD = 'MyOwnPass2026'
const ROOM = 'classes/A'

function open(server, device, { mode = 'secure', admin = false } = {}) {
  const window = server.device(device, { mode, classCode: 'A' })
  const fields = {}
  window.document = { activeElement: null, getElementById: id => fields[id] ||= { value: '', style: {}, focus() {}, hidden: false, classList: { toggle() {}, add() {}, remove() {} } } }
  window.db = { ref: (path = '') => window.rawRef(path ? `${ROOM}/${path}` : ROOM) }
  vm.runInContext(`this.App = ${classSource.replace(/;?\s*$/, '')}`, window)
  const app = Object.create(window.App.prototype), notices = []
  Object.assign(app, {
    isAdmin: admin, registeredStudents: {}, notices, classRequiresRealName: server.value('registered_classes/A/requireRealName') === true,
    getCurrentUserAvatar: () => 3, setCurrentUserAvatar() {}, updateStudentNameUI() {}, syncIdentityToWhiteboard() {},
    renderQuestions() {}, renderImages() {}, renderVideos() {}, closeStudentNameModal() { this.closed = true },
    fillDisplayNameRequirement() {}, showNotification(title, message) { notices.push(`${title} ${message}`) }, checkAndShowLoginSharesModal() {}, refreshAdminStudentsList: async () => {}
  })
  window.app = app
  return { window, app, fields, db: window.db, error: () => fields.studentNameModalError?.textContent || '' }
}

async function classroom({ requireRealName = false, settings = {}, rules = secureRules } = {}) {
  const server = new Server(rules)
  const teacher = open(server, 'teacher-pc', { admin: true })
  await (rules === secureRules ? teacher.window.auth.dbAuth.setup({ name: '老師', password: PASSWORD }) : null)
  const id = teacher.window.auth.getActiveTeacherId()
  await teacher.window.rawRef('registered_classes/A').set({ code: 'A', name: '甲班', ownerTeacherId: id, requireRealName })
  teacher.app.chooseStudentRosterImportMode = async () => 'append'
  teacher.app.chooseStudentRosterDuplicates = async rows => rows
  teacher.app.openStudentRosterImportSettings = () => {}
  await teacher.app.importStudentRosterCsv({ files: [{ size: 50, text: async () => '座號,真實姓名,白板顯示名稱\n01,王小明,小明\n02,林小華,' }] })
  assert.deepEqual(teacher.app.notices, [])
  if (Object.keys(settings).length) await teacher.db.ref('quiz/profileSettings').update(settings)
  const uid = Object.entries(server.value(`${ROOM}/quiz/students`)).find(([, s]) => s.studentNumber === '01')[0]
  const other = Object.entries(server.value(`${ROOM}/quiz/students`)).find(([, s]) => s.studentNumber === '02')[0]
  return { server, teacher, uid, other }
}
async function login(device, name, realName = '') {
  device.fields.inputStudentModalName = { value: name, style: {}, focus() {} }
  device.window.document.getElementById('studentRealNameInput').value = realName
  await device.app.saveStudentNameFromModal()
  return device.app.closed === true
}

test('匯入名冊後，同學的裝置讀不到任何真實姓名、備註或整份名冊', async () => {
  const { server, teacher, uid } = await classroom()
  const student = open(server, 'phone')
  const visible = JSON.stringify([(await student.db.ref('quiz/students').once('value')).val(), (await student.db.ref(`student_roster/${student.app.studentRosterKey('01')}`).once('value')).val()])
  assert.ok(!visible.includes('王小明') && !visible.includes('林小華'))
  for (const path of ['student_real_names', `student_real_names/${uid}`, 'quiz/studentNotes', `quiz/studentNotes/${uid}`, 'student_roster', 'quiz/studentNameIndex', 'quiz', 'device_links']) {
    await assert.rejects(student.db.ref(path).once('value'), /permission_denied/, path)
  }
  assert.equal((await teacher.db.ref('student_real_names').once('value')).val()[uid], '王小明')
})

test('座號、顯示名稱、真實姓名都能登入同一帳號；資料不會帶出真實姓名', async () => {
  for (const name of ['01', '小明', '王小明']) {
    const { server, uid } = await classroom()
    const student = open(server, 'phone')
    assert.equal(await login(student, name), true, `${name}：${student.error()}`)
    assert.equal(student.app.getUserId(), uid)
    assert.equal(server.value(`${ROOM}/device_links/phone/uid`), uid)
    assert.equal(server.value(`${ROOM}/quiz/students/${uid}/name`), '小明')
    assert.equal(server.value(`${ROOM}/student_real_names/${uid}`), '王小明')
  }
})

test('需核對真實姓名的班級：由資料庫比對，姓名不符不能登入也不能登記', async () => {
  const { server, uid, other } = await classroom({ requireRealName: true, settings: { allowOutsideRoster: false } })
  const student = open(server, 'phone')
  assert.equal(await login(student, '01', '林小華'), false)
  assert.match(student.error(), /不符/)
  assert.equal(server.value(`${ROOM}/device_links/phone`), null)
  assert.equal(await login(student, '01', ''), false)
  assert.equal(await login(student, '01', ' 王小明 '), true, student.error())
  assert.equal(student.app.getUserId(), uid)
  // 重新進入教室：沿用原登記，不需重新核對
  student.app._linkedUid = null
  await student.app.registerDevice()
  assert.equal(server.value(`${ROOM}/device_links/phone/uid`), uid)
  await student.db.ref(`quiz/students/${uid}`).update({ lastLoginAt: 5 })
  // 直接改寫程式也不能冒用其他同學
  await assert.rejects(student.db.ref('device_links/phone').set({ uid: other, at: TIMESTAMP }), /permission_denied/)
  await assert.rejects(student.db.ref('device_links/phone').set({ uid: other, at: TIMESTAMP, nameKey: student.app.studentNameKey('王小明') }), /permission_denied/)
})

test('只允許名單內加入時，名單外的同學不能建立資料', async () => {
  const { server } = await classroom({ settings: { allowOutsideRoster: false } })
  const guest = open(server, 'guest')
  assert.equal(await login(guest, '路人'), false)
  await guest.app.registerDevice()
  await assert.rejects(guest.db.ref(`quiz/students/${guest.app.getUserId()}`).update({ name: '路人' }), /permission_denied/)
})

test('名單外同學可加入、改名稱與頭像、填寫真實姓名一次；不能改其他欄位或別人的資料', async () => {
  const { server, teacher, uid } = await classroom({ requireRealName: true, settings: { allowOutsideRoster: true } })
  const student = open(server, 'phone')
  assert.equal(await login(student, '新同學', '陳新'), true, student.error())
  const me = student.app.getUserId()
  assert.equal(server.value(`${ROOM}/quiz/students/${me}/name`), '新同學')
  assert.equal(server.value(`${ROOM}/student_real_names/${me}`), '陳新')
  // 未開放修改：保留原本填寫的姓名
  student.fields.studentRealNameInput.value = '改名'
  assert.equal(await student.app.saveRequiredRealName(me), true)
  assert.equal(server.value(`${ROOM}/student_real_names/${me}`), '陳新')
  await teacher.db.ref('quiz/profileSettings').update({ allowRealNameEdit: true })
  await student.app.loadStudentProfileSettings()
  assert.equal(await student.app.saveRequiredRealName(me), true)
  assert.equal(server.value(`${ROOM}/student_real_names/${me}`), '改名')
  await student.db.ref(`quiz/students/${me}`).update({ name: '新名', avatar: 'fruits_3', deletedAt: null, updatedAt: 1, lastLoginAt: 1 })
  for (const [path, value] of [
    [`quiz/students/${me}/studentNumber`, '01'], [`quiz/students/${me}/note`, 'x'], [`quiz/students/${me}/previousNames`, ['x']], [`quiz/students/${me}/approvedDuplicateName`, 'x'],
    [`quiz/students/${me}`, { name: 'x', points: 999 }], [`quiz/students/${me}`, null], [`quiz/students/${me}/deletedAt`, 5],
    [`quiz/students/${uid}/name`, '惡作劇'], [`quiz/students/${uid}/avatar`, 1], [`quiz/students/${uid}/points`, 0], [`quiz/students/${uid}`, null], ['quiz/students', null], ['quiz', null],
    [`student_real_names/${uid}`, 'x'], ['student_real_names', null], [`student_roster/${student.app.studentRosterKey('01')}`, { uid: me, studentNumber: '01' }], ['student_roster', null],
    [`quiz/studentNotes/${me}`, 'x'], [`quiz/studentNameIndex/${student.app.studentNameKey('王小明')}/${uid}`, null], ['quiz/profileSettings/allowNicknameEdit', true], ['quiz/profileSettings', null], ['quiz/rosterResetAt', 1]
  ]) await assert.rejects(value === null ? student.db.ref(path).remove() : student.db.ref(path).set(value), /permission_denied/, path)
})

test('老師未開放修改名稱時，同學只能改頭像；首次登入可設定名稱', async () => {
  const { server, uid, other } = await classroom({ settings: { allowNicknameEdit: false } })
  const student = open(server, 'phone')
  assert.equal(await login(student, '01'), true, student.error())
  await student.db.ref(`quiz/students/${uid}`).update({ name: '小明', avatar: 9 })
  await assert.rejects(student.db.ref(`quiz/students/${uid}`).update({ name: '改名' }), /permission_denied/)
  const second = open(server, 'phone2')
  await second.app.registerDevice(other)
  await second.db.ref(`quiz/students/${other}`).update({ name: '華華', rosterPending: false })
  await assert.rejects(second.db.ref(`quiz/students/${other}`).update({ name: '再改' }), /permission_denied/)
})

test('線上名單：同學只能更新自己裝置的狀態，歸零限老師', async () => {
  const { server, teacher } = await classroom()
  const a = open(server, 'phoneA'), b = open(server, 'phoneB')
  await a.db.ref('quiz/presence/phoneA_1').set({ userId: 'a', timestamp: TIMESTAMP })
  await a.db.ref('quiz/presence/phoneA_1').update({ timestamp: TIMESTAMP })
  for (const attempt of [() => b.db.ref('quiz/presence/phoneA_1').remove(), () => b.db.ref('quiz/presence/phoneA_1').update({ userName: 'x' }), () => b.db.ref('quiz/presence').remove(), () => b.db.ref('quiz/presence/fake').set({ userId: 'x' })]) await assert.rejects(attempt(), /permission_denied/)
  await a.db.ref('quiz/presence/phoneA_1').remove()
  await b.db.ref('quiz/presence/phoneB_1').set({ userId: 'b' })
  await teacher.db.ref('quiz/presence').remove()
  assert.equal(server.value(`${ROOM}/quiz/presence`), null)
})

test('老師可修改備註、重複匯入、整併與刪除，私密資料同步清除', async () => {
  const { server, teacher, uid, other } = await classroom()
  const app = teacher.app
  app.registeredStudents = server.value(`${ROOM}/quiz/students`); app.classRealNames = server.value(`${ROOM}/student_real_names`)
  Object.assign(app, { closeAdminEditStudentModal() {}, renderAdminStudentsList() {}, adminUpdateStudentSelectionUI() {}, editingStudentUid: uid, editingStudentAvatarId: 2 })
  teacher.fields.adminEditStudentNameInput = { value: '阿明', focus() {} }; teacher.fields.adminEditStudentNoteInput = { value: '需要坐前面' }
  await app.adminSaveStudentEdit()
  assert.equal(server.value(`${ROOM}/quiz/studentNotes/${uid}`), '需要坐前面')
  assert.equal(server.value(`${ROOM}/quiz/students/${uid}/name`), '阿明')
  assert.ok(!JSON.stringify(server.value(`${ROOM}/quiz/students`)).includes('前面'))
  await app.importStudentRosterCsv({ files: [{ size: 20, text: async () => '座號,真實姓名\n01,王大明' }] })
  assert.equal(server.value(`${ROOM}/quiz/studentNameIndex/${app.studentNameKey('王小明')}`), null)
  assert.equal(server.value(`${ROOM}/quiz/studentNameIndex/${app.studentNameKey('王大明')}/${uid}`), true)
  app.classRealNames = server.value(`${ROOM}/student_real_names`)
  await app.adminExecuteDeleteSelectedStudents([uid, other], 'A')
  for (const path of ['student_real_names', 'student_roster', 'quiz/studentNotes', 'quiz/studentNameIndex']) assert.equal(server.value(`${ROOM}/${path}`), null, path)
  app.chooseStudentRosterImportMode = async () => 'replace'
  await app.importStudentRosterCsv({ files: [{ size: 20, text: async () => '座號,真實姓名\n01,王小明\n02,王小明' }] })
  assert.equal(Object.keys(server.value(`${ROOM}/quiz/studentNameIndex/${app.studentNameKey('王小明')}`)).length, 2)
  assert.equal(Object.keys(server.value(`${ROOM}/quiz/studentNotes`)).length, 2)
})

test('舊資料整理：移走備註與名冊姓名，內容不變且可重複執行', async () => {
  const server = new Server(openRules)
  const teacher = open(server, 'teacher-pc', { admin: true })
  const key = teacher.app.studentRosterKey('01')
  await teacher.window.rawRef(ROOM).set({
    quiz: { students: { u1: { name: '小明', studentNumber: '01', note: '王小明', points: 8 }, u2: { name: '路人', note: '老師備註' } } },
    student_roster: { [key]: { uid: 'u1', studentNumber: '01', label: '王小明' } }
  })
  assert.equal(await teacher.app.migrateStudentPrivacy('A'), 2)
  const once = JSON.stringify(server.value(ROOM))
  assert.deepEqual(server.value(`${ROOM}/quiz/students`), { u1: { name: '小明', studentNumber: '01', points: 8 }, u2: { name: '路人' } })
  assert.deepEqual(server.value(`${ROOM}/quiz/studentNotes`), { u1: '王小明', u2: '老師備註' })
  assert.deepEqual(server.value(`${ROOM}/student_real_names`), { u1: '王小明' })
  assert.deepEqual(server.value(`${ROOM}/student_roster/${key}`), { uid: 'u1', studentNumber: '01' })
  assert.equal(await teacher.app.migrateStudentPrivacy('A'), 0)
  assert.equal(JSON.stringify(server.value(ROOM)), once)
})

test('尚未換規則與簡易模式：各種登入方式與姓名核對維持原本結果', async () => {
  for (const mode of ['secure', 'simple']) for (const name of ['01', '小明', '王小明']) {
    const { server, uid } = await classroom({ rules: openRules, requireRealName: true, settings: { allowOutsideRoster: false } })
    const student = open(server, 'phone', { mode })
    assert.equal(await login(student, name, '林小華'), false)
    assert.match(student.error(), /不符/)
    assert.equal(await login(student, name, '王小明'), true, `${mode} ${name}：${student.error()}`)
    assert.equal(student.app.getUserId(), uid)
    assert.equal(server.value(`${ROOM}/student_real_names/${uid}`), '王小明')
    assert.equal(Boolean(server.value(`${ROOM}/device_links/phone`)), mode === 'secure')
  }
})
