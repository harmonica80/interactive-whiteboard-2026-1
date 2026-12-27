// 簽到與點數：以實際程式與新版規則模擬
import test from 'node:test'
import assert from 'node:assert/strict'
import { openRules, TIMESTAMP } from './secure-server.mjs'
import { ROOM, PASSWORD, open, classroom } from './secure-classroom.mjs'

const points = (server, uid) => server.value(`${ROOM}/quiz/students/${uid}/points`) || 0
const checkIn = server => server.value(`${ROOM}/attendance/activeCheckIn`) || {}
async function start(teacher, mode = 'new', reward = true) {
  teacher.fields.checkInSessionTitleInput = { value: '早上' }
  teacher.fields.selectedCheckInDuration = { value: '60' }
  teacher.fields.checkInRewardPointsCheck = { checked: reward }
  teacher.window.document.querySelector = () => ({ value: mode })
  Object.assign(teacher.app, { trackActiveCheckIn() {}, renderAttendanceCheckInPanel() {} })
  await teacher.app.startDynamicCheckIn()
}
async function submit(server, device, code) {
  const { app, fields, window } = device
  Object.assign(app, { studentCurrentCheckInStatus: checkIn(server).status, updateStudentCheckInBanner() {}, getCurrentUserName: () => '小明' })
  window.document.getElementById('studentCheckInCodeInput').value = code
  fields.studentCheckInErrorMsg = { style: {}, textContent: '' }
  await app.submitStudentCheckInCode()
  return fields.studentCheckInErrorMsg.style.display === 'none' ? '' : fields.studentCheckInErrorMsg.textContent
}
async function student(server, device, uid, options) {
  const phone = open(server, device, options)
  phone.app.setUserId(uid)
  await phone.app.registerDevice()
  return phone
}

test('新版規則：驗證碼不會傳到同學裝置，由資料庫比對；點數由老師發放一次', async () => {
  const { server, teacher, uid, other } = await classroom()
  await start(teacher)
  assert.deepEqual(teacher.app.notices.filter(n => /未/.test(n)), [])
  const { code, status, sessionId } = checkIn(server)
  assert.match(code, /^\d{4}$/)
  assert.ok(!JSON.stringify(status).includes(code))
  const phone = await student(server, 'phone', uid)
  for (const path of ['attendance', 'attendance/activeCheckIn', 'attendance/activeCheckIn/code', 'attendance/activeCheckIn/records', `attendance/activeCheckIn/records/${other}`, 'attendance/sessions', 'points']) await assert.rejects(phone.db.ref(path).once('value'), /permission_denied/, path)
  assert.match(await submit(server, phone, code === '1234' ? '1235' : '1234'), /不正確/)
  assert.equal(checkIn(server).records, undefined)
  assert.equal(await submit(server, phone, code), '')
  assert.equal(points(server, uid), 0)
  // 老師同時開著兩台裝置，也只發一次
  const tablet = open(server, 'teacher-tablet', { admin: true })
  await tablet.window.auth.verifyPassword(PASSWORD)
  await Promise.all([teacher.app.settleCheckInRewards(checkIn(server)), tablet.app.settleCheckInRewards(checkIn(server)), teacher.app.settleCheckInRewards(checkIn(server))])
  await teacher.app.settleCheckInRewards(checkIn(server))
  assert.equal(points(server, uid), 1)
  assert.equal(server.value(`${ROOM}/quiz/students/${uid}/pointsLog/checkin_${sessionId}/reason`), '限時動態簽到（早上）')
  assert.equal(server.value(`${ROOM}/quiz/students/${uid}/name`), '小明')
  // 換另一台裝置再送一次：視為已簽到
  assert.equal(await submit(server, await student(server, 'phone2', uid), code), '')
  await teacher.app.settleCheckInRewards(checkIn(server))
  assert.equal(points(server, uid), 1)
})

test('新版規則：同學不能替自己或別人加分、簽到、竄改或刪除記錄', async () => {
  const { server, teacher, uid, other } = await classroom()
  await start(teacher)
  const { code, sessionId } = checkIn(server)
  const phone = await student(server, 'phone', uid)
  const record = { uid, name: '小明', avatar: 1, code, sessionId, time: TIMESTAMP }
  const records = 'attendance/activeCheckIn/records'
  const denied = async list => { for (const [path, value] of list) await assert.rejects(value === null ? phone.db.ref(path).remove() : phone.db.ref(path).set(value), /permission_denied/, path) }
  await denied([
    [`${records}/${other}`, { ...record, uid: other }], [`${records}/${uid}`, { ...record, awarded: 1 }], [`${records}/${uid}`, { ...record, sessionId: 'x' }], [`${records}/${uid}`, { ...record, code: undefined ?? 'x' }], [`${records}/${uid}`, { ...record, time: 5 }]
  ])
  await phone.db.ref(`${records}/${uid}`).set(record)
  await denied([
    [`${records}/${uid}`, record], [`${records}/${uid}`, null], [`${records}/${uid}/awarded`, 1], [records, null],
    [`quiz/students/${uid}/points`, 999], [`quiz/students/${uid}/pointsLog/x`, { amount: 9 }], [`quiz/students/${other}/points`, 0],
    ['attendance/activeCheckIn/status', { active: false }], ['attendance/activeCheckIn/rewardPoints', 100], ['attendance/sessions/x', {  a: 1 }], ['attendance', null],
    ['points/settlements/x', { a: 1 }], ['points', null], ['activeGroups/groups/g/points', 99], ['activeGroups', null], ['groupSets/x', { a: 1 }]
  ])
  await teacher.app.stopDynamicCheckIn()
  const late = await student(server, 'phone2', other)
  await assert.rejects(late.db.ref(`${records}/${other}`).set({ ...record, uid: other }), /permission_denied/)
  await teacher.db.ref('activeGroups/groups/g').set({ name: '一組', points: 3 })
  assert.equal((await phone.db.ref('activeGroups').once('value')).val().groups.g.points, 3)
})

test('老師不在線上時的簽到，下次登入或開始新一輪前會補發；換輪後可再領一次', async () => {
  const { server, teacher, uid } = await classroom()
  await start(teacher)
  const phone = await student(server, 'phone', uid)
  await submit(server, phone, checkIn(server).code)
  await teacher.app.stopDynamicCheckIn()
  assert.equal(points(server, uid), 0)
  await start(teacher)
  assert.equal(points(server, uid), 1)
  assert.equal(checkIn(server).records, undefined)
  assert.equal(await submit(server, phone, checkIn(server).code), '')
  await teacher.app.settleCheckInRewards(checkIn(server))
  assert.equal(points(server, uid), 2)
  // 補簽模式：已簽到的人不會再領
  await start(teacher, 'makeup')
  await teacher.app.settleCheckInRewards(checkIn(server))
  assert.equal(points(server, uid), 2)
})

test('不發獎勵的簽到只留記錄；已刪除的帳號與舊版網頁的簽到不補發', async () => {
  const { server, teacher, uid, other } = await classroom()
  await start(teacher, 'new', false)
  await submit(server, await student(server, 'phone', uid), checkIn(server).code)
  await start(teacher, 'makeup', true)
  await teacher.app.settleCheckInRewards(checkIn(server))
  assert.equal(points(server, uid), 0)
  const { sessionId } = checkIn(server)
  await teacher.db.ref(`attendance/activeCheckIn/records/${uid}`).set({ uid, name: '小明', time: 1 })
  await teacher.db.ref(`quiz/students/${other}`).set({ deletedAt: 5 })
  await teacher.db.ref(`attendance/activeCheckIn/records/${other}`).set({ uid: other, name: '小華', time: 1, sessionId })
  await teacher.app.settleCheckInRewards(checkIn(server))
  assert.equal(points(server, uid), 0)
  assert.deepEqual(server.value(`${ROOM}/quiz/students/${other}`), { deletedAt: 5 })
})

test('尚未換規則與簡易模式：驗證碼由瀏覽器比對，點數同樣由老師發放', async () => {
  for (const mode of ['secure', 'simple']) {
    const { server, teacher, uid } = await classroom({ rules: openRules })
    await start(teacher)
    assert.equal(checkIn(server).status.code, checkIn(server).code)
    const phone = await student(server, 'phone', uid, { mode })
    assert.match(await submit(server, phone, 'xxxx'), /不正確/)
    assert.equal(await submit(server, phone, checkIn(server).code), '')
    assert.equal(points(server, uid), 0)
    await teacher.app.settleCheckInRewards(checkIn(server))
    assert.equal(points(server, uid), 1)
  }
})

test('未登入老師不能執行點數、簽到與出缺席操作', async () => {
  const { server, uid } = await classroom({ rules: openRules })
  const phone = await student(server, 'phone', uid)
  const before = JSON.stringify(server.value(ROOM))
  for (const name of ['startDynamicCheckIn', 'stopDynamicCheckIn', 'applyCheckInToAttendanceSession', 'adminSaveAttendanceSession', 'adminClearAllStudentPoints', 'adminExecutePointsSettlement', 'adminSavePointsAdjust']) await phone.app[name]()
  await phone.app.adminQuickAdjustPoints(uid, 5)
  assert.equal(JSON.stringify(server.value(ROOM)), before)
})

async function startSaving(teacher, mode = 'new', autoSave = true) {
  teacher.fields.checkInAutoSaveCheck = { checked: autoSave }
  Object.assign(teacher.app, { getAdminAllStudents() { return Object.entries(this.registeredStudents).map(([uid, s]) => ({ uid, name: s.name, avatar: 0 })) }, renderAttendanceCurrentStudentsList() {}, updateAttendanceStatsBar() {}, syncEmbedAttendanceFromSession() {}, updateAttendanceHistoryCountBadge() {}, switchEmbedAttendanceTab(tab) { this.openedTab = tab } })
  await start(teacher, mode)
}
const receive = (server, teacher) => { teacher.app.activeCheckInRecords = checkIn(server).records || {} }
const sessions = server => Object.values(server.value(`${ROOM}/attendance/sessions`) || {})

test('截止後自動存入點名記錄；同一天補簽更新同一份並保留老師的修改', async () => {
  for (const rules of [undefined, openRules]) {
    const { server, teacher, uid, other } = await classroom(rules ? { rules } : {})
    await startSaving(teacher)
    const phone = await student(server, 'phone', uid), phone2 = await student(server, 'phone2', other)
    assert.equal(await submit(server, phone, checkIn(server).code), '')
    receive(server, teacher)
    assert.ok(!('autoSave' in checkIn(server).status))
    await teacher.app.stopDynamicCheckIn()
    assert.equal(checkIn(server).active, false)
    let [record, ...more] = sessions(server)
    assert.equal(more.length, 0)
    assert.equal(record.title, '早上')
    assert.deepEqual([record.records[uid].status, record.records[other].status, record.records[uid].name], ['present', 'absent', '小明'])
    assert.deepEqual([record.stats.present, record.stats.absent, record.stats.presentRate], [1, 1, '50%'])
    assert.equal(checkIn(server).savedRound, checkIn(server).sessionId)
    // 另一台老師裝置同時截止，或再按一次存檔，都不會重複或覆蓋
    await teacher.db.ref(`attendance/sessions/${record.id}/records/${uid}/remark`).set('老師備註')
    await teacher.app.applyCheckInToAttendanceSession()
    assert.equal(sessions(server).length, 1)
    assert.equal(sessions(server)[0].records[uid].remark, '老師備註')
    // 補簽
    await startSaving(teacher, 'makeup')
    receive(server, teacher)
    assert.equal(await submit(server, phone2, checkIn(server).code), '')
    receive(server, teacher)
    await teacher.app.stopDynamicCheckIn()
    ;[record, ...more] = sessions(server)
    assert.equal(more.length, 0)
    assert.deepEqual([record.records[other].status, record.records[uid].remark, record.stats.presentRate], ['present', '老師備註', '100%'])
    // 新的一輪另存一份
    await startSaving(teacher)
    await submit(server, phone, checkIn(server).code)
    receive(server, teacher)
    await teacher.app.stopDynamicCheckIn()
    assert.equal(sessions(server).length, 2)
  }
})

test('未勾選自動存檔、沒有人簽到時不存檔；可再手動存入；已標示請假的同學沿用', async () => {
  const { server, teacher, uid, other } = await classroom()
  await startSaving(teacher)
  receive(server, teacher)
  await teacher.app.stopDynamicCheckIn()
  assert.equal(sessions(server).length, 0)
  assert.match(teacher.app.notices.at(-1), /沒有同學簽到/)
  await startSaving(teacher, 'new', false)
  await submit(server, await student(server, 'phone', uid), checkIn(server).code)
  receive(server, teacher)
  await teacher.app.stopDynamicCheckIn()
  assert.equal(sessions(server).length, 0)
  teacher.app.currentAttendanceSession = { timestamp: Date.now(), classCode: 'A', records: { [other]: { status: 'leave', remark: '病假' } } }
  await teacher.app.applyCheckInToAttendanceSession()
  const [record] = sessions(server)
  assert.deepEqual([record.records[other].status, record.records[other].remark, record.stats.leave], ['leave', '病假', 1])
  assert.equal(teacher.app.openedTab, 'history')
})

test('登出前截止也會存檔；同學不能執行存檔', async () => {
  const { server, teacher, uid } = await classroom()
  await startSaving(teacher)
  const phone = await student(server, 'phone', uid)
  await submit(server, phone, checkIn(server).code)
  receive(server, teacher)
  const stopping = teacher.app.stopDynamicCheckIn({ leaving: true })
  const leaving = teacher.window.auth.dbAuth.logout()
  teacher.app.isAdmin = false
  await Promise.all([stopping, leaving])
  assert.equal(sessions(server).length, 1)
  await assert.rejects(phone.app.saveCheckInAttendance({ sessionId: 'x' }), /請先登入/)
})
