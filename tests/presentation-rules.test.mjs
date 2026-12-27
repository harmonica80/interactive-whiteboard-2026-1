// 同步簡報：以實際程式與新版規則模擬
import test from 'node:test'
import assert from 'node:assert/strict'
import { openRules } from './secure-server.mjs'
import { ROOM, open, classroom } from './secure-classroom.mjs'
import { secureRules } from '../scripts/build-secure-rules.mjs'

const PRES = `${ROOM}/presentation`
const later = () => new Promise(resolve => setImmediate(resolve))
function deck(device, name) {
  const { window, app } = device
  Object.assign(window, { setTimeout: () => 0, clearTimeout() {}, performance, currentClassCode: 'A', addEventListener() {} })
  Object.assign(app, { switchToTab(id) { this.activeTabId = id }, activeTabId: 'panel-presentation', getCurrentUserName: () => name, showConfirmModal: (a, b, c, run) => run() })
  const doc = window.document; Object.assign(doc, { readyState: 'loading', addEventListener() {}, querySelectorAll: () => [], querySelector: () => null })
  window.loadModule('presentation-draft.js'); window.loadModule('presentation_core.js')
  const p = device.pres = window.presentationManager
  // 畫面另以瀏覽器測試
  for (const key of ['render', 'updatePermissionsUI', 'updateSyncButtonUI', 'renderStudentInteraction', 'renderSubmissionsSidebar', 'redrawAnnotations', 'setTool', 'renderCloudBankList']) p[key] = () => {}
  p.els = { panel: {} }; p.draft = new window.PresentationDraftController(p); p.initFirebase()
  return device
}
const slides = () => [
  { id: 's1', type: 'color', questions: [{ id: 'q1', type: 'quick_choice', title: '題目', correctAnswer: 'B' }] },
  { id: 's2', type: 'color', allowAsyncAnswer: true, questions: [{ id: 'q2', type: 'text', title: '想法' }] }
]
async function room(rules) {
  const { server, teacher, uid, other } = await classroom({ rules })
  const join = async (device, id, name) => { const phone = open(server, device); phone.app.setUserId(id); await phone.app.registerDevice(); return deck(phone, name) }
  deck(teacher, '老師').app.setUserId('teacher-device')
  teacher.pres.slides = slides()
  return { server, teacher, uid, other, a: await join('phoneA', uid, '小明'), b: await join('phoneB', other, '小華') }
}

for (const [label, rules] of [['新版規則', secureRules], ['目前規則', openRules]]) {
  test(`同步簡報（${label}）：跟隨換頁、作答、標註與結束`, async () => {
    const { server, teacher, uid, a, b } = await room(rules)
    teacher.pres.startSyncPresentation(); await later()
    assert.equal(a.pres.isRemoteBroadcastingActive, true); assert.equal(a.pres.slides.map(s => s.id).join(), 's1,s2')
    // 正解只留在老師端
    assert.ok(!JSON.stringify(server.value(PRES)).includes('correctAnswer')); assert.equal(teacher.pres.slides[0].questions[0].correctAnswer, 'B')
    await a.pres.submitStudentAnswer({ q1: 'A' }); await a.pres.submitStudentAnswer({ q1: 'B' }); await b.pres.submitStudentAnswer({ q1: 'C' })
    assert.equal(teacher.pres.submissions.s1[uid].answers.q1, 'B'); assert.equal(Object.keys(teacher.pres.submissions.s1).length, 2)
    assert.deepEqual(Object.keys(a.pres.submissions.s1), [uid])
    teacher.pres.nextSlide(); assert.equal(a.pres.getCurrentSlide().id, 's2')
    teacher.pres.annotations.s2 = [{ color: '#f00', width: 4, points: [[0, 0], [1, 1]] }]; teacher.pres.broadcastAnnotations('s2'); teacher.pres.broadcastLaser(.5, .5, true)
    assert.equal(a.pres.annotations.s2.length, 1); assert.equal(server.value(`${PRES}/laser/active`), true)
    // 關閉互動後不能作答
    await teacher.db.ref('presentation/settings').update({ studentCanUsePresentation: false }); await a.pres.submitStudentAnswer({ q2: '關閉中' })
    assert.equal(server.value(`${PRES}/submissions/s2`) ?? null, null); await teacher.db.ref('presentation/settings').update({ studentCanUsePresentation: true })
    // 結束後：只有設定為非同步開放的頁面仍可作答，老師仍收得到
    teacher.pres.stopSyncPresentation(); await later()
    assert.equal(a.pres.isRemoteBroadcastingActive, false); assert.equal(server.value(`${PRES}/slides`) ?? null, null)
    a.pres.currentSlideIndex = 1; await a.pres.submitStudentAnswer({ q2: '課後想法' }); assert.equal(teacher.pres.submissions.s2[uid].answers.q2, '課後想法')
    a.pres.currentSlideIndex = 0; await a.pres.submitStudentAnswer({ q1: 'D' }); assert.notEqual(server.value(`${PRES}/submissions/s1/${uid}/answers/q1`), 'D')
    assert.deepEqual(teacher.app.notices.filter(n => /失敗|不足/.test(n)), [])
  })
  test(`同步簡報（${label}）：同學的裝置不能使用老師功能`, async () => {
    const { server, a } = await room(rules)
    a.window.boardStorage?.session?.setItem?.('wb_presentation_host', 'true'); a.pres.localIsHost = true; a.pres.slides = slides()
    assert.equal(a.pres.isTeacher(), false)
    a.pres.startSyncPresentation(); a.pres.broadcastLiveState(true); a.pres.stopSyncPresentation(); a.pres.cleanUpOrphanedPresentationData(true); a.pres.createNewPresentation(); a.pres.deleteSlide(0)
    await a.pres.saveCurrentPresentationToCloud('同學教材')
    assert.equal(server.value(PRES) ?? null, null); assert.equal(server.value(`${ROOM}/presentation_materials`) ?? null, null); assert.equal(a.pres.slides.length, 2)
  })
  test(`同步簡報（${label}）：老師登出時結束同步並存妥暫存`, async () => {
    const { server, teacher, a } = await room(rules)
    const pres = teacher.pres; pres.slides = []; await pres.draft.ensureLoaded(); pres.slides = slides(); pres.draft.schedule()
    pres.startSyncPresentation(); await later(); assert.equal(a.pres.isRemoteBroadcastingActive, true)
    pres.prepareTeacherLogout(); teacher.app.isAdmin = false; pres.setAdminState(false); await later(); await later()
    assert.equal(a.pres.isRemoteBroadcastingActive, false); assert.equal(pres.slides.length, 0)
    const draft = Object.values(server.value(`${ROOM}/presentation_draft/slides`)); assert.equal(draft.length, 2); assert.equal(draft[0].questions[0].correctAnswer, 'B')
    teacher.app.isAdmin = true; pres.setAdminState(true); await pres.draft.ensureLoaded(); assert.equal(pres.slides.map(s => s.id).join(), 's1,s2')
  })
}

for (const [label, rules] of [['新版規則', secureRules], ['目前規則', openRules]]) test(`公佈答案（${label}）：停止作答、推播統計，重新開放後可再作答`, async () => {
  const { server, teacher, uid, other, a, b } = await room(rules)
  const pres = teacher.pres; pres.startSyncPresentation(); await later()
  await a.pres.submitStudentAnswer({ q1: 'B' }); await b.pres.submitStudentAnswer({ q1: 'C' }); a.pres.submissions = {}
  assert.equal(server.value(`${PRES}/results`) ?? null, null)
  pres.publishResults(); await later(); await later()
  const shown = server.value(`${PRES}/results/s1`); assert.equal(shown.questions[0].correct, 'B'); assert.deepEqual([...shown.questions[0].counts], [0, 1, 1, 0]); assert.ok(!/小明|小華/.test(JSON.stringify(shown)))
  assert.equal(a.pres.results.s1.questions[0].answered, 2); assert.equal(a.pres.submissions.s1[uid].answers.q1, 'B')
  assert.equal(pres.scoreText(pres.slides[0], pres.submissions.s1[uid]), '✅ 答對'); assert.equal(pres.scoreText(pres.slides[0], pres.submissions.s1[other]), '❌ 未答對')
  await b.pres.submitStudentAnswer({ q1: 'B' }); assert.equal(server.value(`${PRES}/submissions/s1/${other}/answers/q1`), 'C')
  if (rules === secureRules) {
    await assert.rejects(b.db.ref(`presentation/submissions/s1/${other}`).set({ userName: '小華', answers: { q1: 'B' }, timestamp: b.window.firebase.database.ServerValue.TIMESTAMP }))
    await assert.rejects(b.db.ref('presentation/results/s1').remove())
  }
  // 公佈後更正正解，統計跟著更新
  pres.slides[0].questions[0].correctAnswer = 'C'; pres.refreshResults(); await later(); assert.equal(a.pres.results.s1.questions[0].correct, 'C')
  await pres.reopenAnswers('s1'); assert.equal(a.pres.results.s1, undefined); await b.pres.submitStudentAnswer({ q1: 'A' }); assert.equal(pres.submissions.s1[other].answers.q1, 'A')
  // 已公佈的非同步頁面，結束同步後仍停止作答
  pres.nextSlide(); pres.slides[1].questions = [{ id: 'q2', type: 'rating', title: '評分' }]; await a.pres.submitStudentAnswer({ q2: '4 顆星' })
  pres.publishResults(); await later(); await later(); pres.stopSyncPresentation(); await later()
  assert.equal(server.value(`${PRES}/live/asyncSlides`) ?? null, null); assert.equal(a.pres.canAnswer(a.pres.slides[1]), false); assert.equal(server.value(`${PRES}/results`) ?? null, null)
  assert.deepEqual(teacher.app.notices.filter(n => /失敗|不足/.test(n)), [])
})

test('同步簡報：老師的另一台裝置跟隨後，不會以缺少正解的內容覆蓋暫存', async () => {
  const { server, teacher } = await room(openRules)
  await teacher.db.ref('presentation_draft').set({ version: 1, slides: { p1: slides()[0] }, slideOrder: ['s1'], currentSlideIndex: 0 })
  const tablet = deck(open(server, 'tablet', { admin: true }), '老師'); tablet.app.setUserId('tablet'); await tablet.pres.draft.ensureLoaded()
  teacher.pres.startSyncPresentation(); await later(); assert.equal(tablet.pres.isRemoteBroadcastingActive, true)
  teacher.pres.stopSyncPresentation(); await tablet.pres.draft.ensureLoaded(); tablet.pres.draft.schedule(); await tablet.pres.draft.flush()
  assert.equal(tablet.pres.slides[0].questions[0].correctAnswer, 'B'); assert.equal(server.value(`${ROOM}/presentation_draft/slides/p1/questions/0/correctAnswer`), 'B')
})

test('同步簡報（新版規則）：同學只能寫自己的作答，不能控制簡報或讀取他人作答', async () => {
  const { server, teacher, uid, other, a } = await room(secureRules)
  const now = a.window.firebase.database.ServerValue.TIMESTAMP
  const ok = (over = {}) => ({ userName: '小明', avatar: 3, answers: { q1: 'A' }, timestamp: now, ...over })
  const denied = (promise, note) => assert.rejects(promise, undefined, note)
  const ref = path => a.db.ref(`presentation/${path}`)
  await denied(ref(`submissions/s1/${uid}`).set(ok()), '尚未同步')
  teacher.pres.startSyncPresentation(); await later()
  await ref(`submissions/s1/${uid}`).set(ok())
  await denied(ref(`submissions/s1/${other}`).set(ok()), '代替他人')
  await denied(ref(`submissions/s1/${uid}`).set(ok({ timestamp: 1 })), '自訂時間')
  await denied(ref(`submissions/s1/${uid}`).set(ok({ userName: '長'.repeat(41) })), '名稱過長')
  await denied(ref(`submissions/s1/${uid}`).set(ok({ drawDataUrl: 'https://example.com/a.png' })), '外部圖片')
  await ref(`submissions/s1/${uid}`).set(ok({ drawDataUrl: 'data:image/png;base64,AAAA' }))
  await denied(ref(`submissions/s1/${uid}`).remove(), '刪除作答')
  await ref(`submissions/s1/${uid}`).once('value')
  await denied(ref('submissions').once('value'), '讀取全班'); await denied(ref(`submissions/s1/${other}`).once('value'), '讀取他人')
  for (const [path, value] of [['live', { isPresenting: false }], ['live/currentSlideIndex', 1], ['laser', { rx: 0 }], ['annotations/s1', []], ['slides/0', { id: 'x' }], ['slideOrder', ['s2']], ['settings', { studentCanUsePresentation: true }], ['submissions', null]]) await denied(ref(path).set(value), path)
  for (const path of ['presentation_draft', 'presentation_materials', 'presentation_material_data']) {
    await denied(a.db.ref(path).once('value'), path); await denied(a.db.ref(path).set({ x: 1 }), path); await teacher.db.ref(path).once('value')
  }
})
