// 文字雲：以實際程式與新版規則模擬
import test from 'node:test'
import assert from 'node:assert/strict'
import { openRules } from './secure-server.mjs'
import { ROOM, open, classroom } from './secure-classroom.mjs'
import { secureRules } from '../scripts/build-secure-rules.mjs'

const words = server => Object.values(server.value(`${ROOM}/quiz/wordCloud/submissions`) || {}).map(item => item.word).sort()
function cloud(device, name) {
  const { window, app } = device
  Object.assign(window, { setTimeout: () => 0, addEventListener() {}, Image: class {} })
  window.document.addEventListener = () => {}; window.document.querySelector = () => null; window.document.querySelectorAll = () => []
  Object.assign(app, { switchToTab() {}, updateAdminActiveActivitiesUI() {}, getCurrentUserName: () => name, showConfirmModal: (a, b, c, run) => run() })
  // 畫布另以瀏覽器測試
  const find = window.document.getElementById; window.document.getElementById = id => (/Canvas/.test(id) ? null : find(id))
  window.loadModule('word_cloud.js')
  device.wc = window.wordCloud
  Object.assign(device.wc, { renderCanvas() {}, updateRankingListUI() {}, showFlyingWordAnimation() {}, showFloatingWordAnnouncement() {} })
  device.say = async word => { device.fields.wcStudentWordInput = { value: word, style: {} }; await device.wc.submitWord() }
  return device
}
async function room(rules, names = ['小明', '小華']) {
  const { server, teacher, uid, other } = await classroom({ rules })
  const join = async (device, id, name) => { const phone = open(server, device); phone.app.setUserId(id); await phone.app.registerDevice(); return cloud(phone, name) }
  cloud(teacher, '老師')
  const publish = async (limit = 1) => { teacher.fields.adminWcQuestionTitleInput = { value: '題目' }; teacher.fields.adminWcLimitSelect = { value: String(limit) }; await teacher.wc.publishActivity() }
  return { server, teacher, uid, other, publish, a: await join('phoneA', uid, names[0]), b: await join('phoneB', other, names[1]) }
}

for (const [label, rules] of [['新版規則', secureRules], ['目前規則', openRules]]) {
  test(`文字雲（${label}）：依次數上限送出，新一輪重新計算`, async () => {
    const { server, teacher, a, b, publish } = await room(rules)
    await publish(1)
    await a.say('勇氣'); await a.say('第二次'); await b.say('希望')
    assert.deepEqual(words(server), ['勇氣', '希望'].sort()); assert.ok(a.app.notices.some(n => /已達上限/.test(n)))
    await teacher.wc.changeSubmissionLimit(3); await a.say('友情'); await a.say('冒險'); await a.say('第四次')
    assert.deepEqual(words(server), ['友情', '冒險', '勇氣', '希望'].sort())
    // 停止作答與恢復
    teacher.wc.toggleAccepting(); await b.say('停止後'); assert.equal(words(server).length, 4)
    teacher.wc.toggleAccepting(); await b.say('恢復後'); assert.equal(words(server).length, 5)
    await publish(0); assert.deepEqual(words(server), [])
    for (const word of ['一', '二', '三', '四', '五']) await a.say(word)
    assert.equal(words(server).length, 5); assert.deepEqual([...teacher.app.notices.filter(n => /失敗|錯誤/.test(n))], [])
  })
  test(`文字雲（${label}）：同名的同學不會互相占用次數，同一人兩台裝置合併計算`, async () => {
    const { server, uid, a, b, publish } = await room(rules, ['同學', '同學'])
    const second = cloud(open(server, 'phoneA2'), '同學'); second.app.setUserId(uid); await second.app.registerDevice()
    await publish(1); await a.say('甲'); await b.say('乙'); await second.say('丙')
    assert.deepEqual(words(server), ['乙', '甲'].sort())
  })
  test(`文字雲（${label}）：歷史記錄只有老師讀取，登出後清除`, async () => {
    const { teacher, a, publish } = await room(rules)
    await publish(1); await a.say('勇氣'); teacher.wc.saveCurrentToHistory(true)
    assert.equal(Object.keys(teacher.wc.historyBank).length, 1); assert.equal(Object.keys(a.wc.historyBank).length, 0)
    teacher.wc.watchTeacherData(false); assert.equal(Object.keys(teacher.wc.historyBank).length, 0)
  })
}

test('文字雲（新版規則）：同學不能超過次數、冒名、改刪詞彙或操作老師功能', async () => {
  const { server, teacher, uid, other, a, publish } = await room(secureRules)
  await publish(1)
  const { roundId, sessionId } = teacher.wc.activeActivity, base = 'quiz/wordCloud/submissions'
  const item = (extra = {}) => ({ sessionId, roundId, slot: '1', word: '詞', user: 'x', userId: uid, timestamp: { '.sv': 'timestamp' }, ...extra })
  const deny = (path, value) => assert.rejects(a.db.ref(path).set(value), /permission_denied/, path)
  await deny(`${base}/${uid}_${roundId}_2`, item({ slot: '2' })); await deny(`${base}/${uid}_${roundId}_1x`, item({ slot: '1x' })); await deny(`${base}/any`, item())
  await deny(`${base}/${other}_${roundId}_1`, item({ userId: other })); await deny(`${base}/${uid}_old_1`, item({ roundId: 'old' })); await deny(`${base}/${uid}_${roundId}_1`, item({ word: '超過十五個字的詞彙會被資料庫拒絕寫入' }))
  await a.say('勇氣'); const key = `${base}/${uid}_${roundId}_1`
  await deny(key, item({ word: '改' })); await deny(key, null); await deny(base, null)
  for (const path of ['active/accepting', 'active/limitPerStudent', 'hiddenWords', 'focusWords', 'history/x', 'questionBank/x']) await deny(`quiz/wordCloud/${path}`, 1)
  for (const path of ['history', 'questionBank']) await assert.rejects(a.db.ref(`quiz/wordCloud/${path}`).once('value'), /permission_denied/)
  await teacher.db.ref('quiz/wordCloud/active/accepting').set(false); await deny(`${base}/${uid}_${roundId}_1`, item())
  teacher.wc.toggleHideWord('勇氣'); teacher.wc.toggleFocusWord('希望')
  assert.deepEqual([server.value(`${ROOM}/quiz/wordCloud/hiddenWords`), server.value(`${ROOM}/quiz/wordCloud/focusWords`)], [['勇氣'], ['希望']])
  await teacher.db.ref(base).remove(); assert.deepEqual(words(server), [])
})
