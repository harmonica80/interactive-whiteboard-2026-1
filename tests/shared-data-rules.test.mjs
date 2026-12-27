// 悄悄話、即時回饋、各項設定與其他共用資料：新版規則
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { open, classroom } from './secure-classroom.mjs'

const denied = (promise, note) => assert.rejects(promise, undefined, `應該拒絕：${note}`)
async function room() {
  const { server, teacher, uid, other } = await classroom()
  const join = async (device, id) => { const phone = open(server, device); phone.app.setUserId(id); await phone.app.registerDevice(); return phone }
  const a = await join('phoneA', uid), b = await join('phoneB', other)
  return { server, t: teacher.db, uid, other, a: a.db, b: b.db, now: a.window.firebase.database.ServerValue.TIMESTAMP }
}

test('悄悄話：同學只能以自己的身分送出，不能讀取、修改或刪除', async () => {
  const { t, a, b, uid, other, now } = await room()
  const item = (id, over = {}) => ({ id, uid, name: '小明', avatar: 3, content: '老師，我想請假', createdAt: now, read: false, ...over })
  const at = (db, id) => db.ref(`quiz/whispers/items/${id}`)
  await at(a, 'w1').set(item('w1'))
  for (const [note, over] of [['冒用他人', { uid: other }], ['內容過長', { content: '長'.repeat(501) }], ['自訂時間', { createdAt: 1 }], ['直接標為已讀', { read: true }], ['編號不符', { id: 'x' }]]) await denied(at(a, 'w2').set(item('w2', over)), note)
  await denied(at(a, 'w"2').set(item('w"2')), '編號含特殊字元')
  for (const db of [a, b]) { await denied(db.ref('quiz/whispers/items').once('value'), '讀取全部'); await denied(at(db, 'w1').once('value'), '讀取單則'); await denied(at(db, 'w1').update({ content: '改' }), '修改'); await denied(at(db, 'w1').remove(), '刪除') }
  assert.equal((await t.ref('quiz/whispers/items/w1/content').once('value')).val(), '老師，我想請假'); await at(t, 'w1').update({ read: true }); await t.ref('quiz/whispers/items').remove()
})

test('即時回饋：只能新增與收回自己的，次數每次加 1', async () => {
  const { server, t, a, b, uid, other, now } = await room()
  const rx = (over = {}) => ({ reactionId: 'rx_1', emoji: '👍', floatBadge: '', userName: '小明', avatar: 1, uid, xRatio: .5, timestamp: now, ...over })
  const send = (db, id, value, count) => db.ref().update({ [`quiz/liveReactions/${id}`]: value, [`student_reaction_counts/${uid}/count`]: count, [`student_reaction_counts/${uid}/updatedAt`]: now })
  await send(a, 'k1', rx(), 1); await send(a, 'k2', rx(), 2); await denied(send(a, 'k3', rx(), 9), '一次加很多'); await denied(send(b, 'k3', rx({ uid: other }), 3), '替他人加次數')
  await denied(a.ref('quiz/liveReactions/k3').set(rx({ uid: other })), '冒用他人'); await denied(a.ref('quiz/liveReactions/k3').set(rx({ emoji: '長'.repeat(17) })), '內容過長')
  await b.ref('quiz/liveReactions/k1').once('value'); await denied(b.ref('quiz/liveReactions/k1').remove(), '收回他人的'); await denied(a.ref('quiz/liveReactions/k1/userName').set('改'), '修改'); await a.ref('quiz/liveReactions/k1').remove()
  await denied(a.ref('student_reaction_counts').once('value'), '讀取全班次數'); await t.ref('student_reaction_counts').once('value')
  await t.ref('settings/liveReactions').update({ enabled: false }); await denied(a.ref('quiz/liveReactions/k4').set(rx()), '老師已關閉'); assert.ok(server)
})

test('各項設定與廣播：同學可讀不可寫，沒有列出的資料與流量統計限老師', async () => {
  const { t, a } = await room()
  for (const path of ['settings/points', 'settings/systemFaq', 'settings/soundEffects', 'settings/classroomPracticeTimer', 'classroom/broadcastTab', 'floatingButtonPosition', 'whiteboardFeatures', 'activeGroups', 'quiz/timer', 'quiz/luckyWheel/active', 'quiz/broadcastVideo', 'quiz/customAvatars', 'quiz/resetTimestamp']) {
    await t.ref(path).set({ x: 1 }); await a.ref(path).once('value'); await denied(a.ref(path).set({ x: 2 }), path); await denied(a.ref(path).remove(), path)
  }
  for (const path of ['quiz/somethingNew', 'somethingNew']) { await denied(a.ref(path).once('value'), path); await denied(a.ref(path).set(1), path); await t.ref(path).set(1) }
  await denied(a.ref('system/quotaStats').once('value'), '流量統計'); await denied(a.ref('system/quotaStats').set({ x: 1 }), '流量統計')
})

test('姓名放進按鈕屬性時，引號不能中斷屬性或字串', () => {
  const source = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8')
  const methods = ['escapeHtml(text)', 'jsAttr(value)'].map(name => { const i = source.indexOf(`  ${name} {`); return source.slice(i, source.indexOf('\n  }\n', i) + 4) })
  const app = new (new Function(`return class { ${methods.join('\n')} }`)())()
  const decode = text => text.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  for (const name of [`王"小明`, `O'Brien`, `\\');alert(1);('`, `"><img src=x>`, `&#039;);alert(1)//`]) {
    const attr = app.jsAttr(name); assert.ok(!/["<>]/.test(attr)); assert.equal(new Function(`return '${decode(attr)}'`)(), name)
  }
  assert.equal(app.escapeHtml(null), ''); assert.equal(app.escapeHtml(0), '0')
  assert.ok(!/replace\(\/'\/g, "\\\\'"\)\s*;/.test(source.replace(methods[1], '')), '請改用 jsAttr')
})
