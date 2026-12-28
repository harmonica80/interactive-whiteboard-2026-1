// 選擇題與影片測驗：以實際程式與新版規則模擬
import test from 'node:test'
import assert from 'node:assert/strict'
import { openRules } from './secure-server.mjs'
import { ROOM, open, classroom } from './secure-classroom.mjs'
import { secureRules } from '../scripts/build-secure-rules.mjs'

const tick = () => new Promise(resolve => setTimeout(resolve, 5))
const value = (server, path) => server.value(`${ROOM}/${path}`)
function quizOf(device, isTeacher) {
  const { window, app } = device
  Object.assign(window, { setTimeout: (fn, ms) => (ms >= 1000 ? device.timers.push(fn) : setTimeout(fn, ms)) })
  device.timers = []
  window.document.querySelector = () => null; window.document.querySelectorAll = () => []; window.document.addEventListener = () => {}
  window.addEventListener = () => {}; window.navigator = {}
  Object.assign(app, { switchToTab() {}, activeTabId: 'panel-quiz' })
  window.loadModule('matching_quiz.js'); window.MatchingQuizEngine.createBoard = () => {}; window.loadModule('quiz.js')
  device.quiz = window.makeQuiz()
  window.quiz = device.quiz
  device.quiz.watchTeacherData(isTeacher)
  return device
}
async function student(server, name, uid, options) {
  const phone = open(server, name, options)
  phone.app.setUserId(uid)
  await phone.app.registerDevice()
  return phone
}
const prepare = device => { device.window.loadModule = (load => name => { load(name); if (name === 'quiz.js') load('../tests/make-quiz.js') })(device.window.loadModule); return device }
const flush = async device => { await tick(); device.timers.splice(0).forEach(fn => fn()); await tick() }
const html = device => device.window.document.getElementById('quizResults').innerHTML || ''

async function room(options) {
  const { server, teacher, uid, other } = await classroom(options)
  quizOf(prepare(teacher), true)
  const a = quizOf(prepare(await student(server, 'phoneA', uid, options?.device)), false), b = quizOf(prepare(await student(server, 'phoneB', other, options?.device)), false)
  return { server, teacher, a, b, uid, other }
}

for (const [label, rules] of [['新版規則', secureRules], ['目前規則', openRules]]) test(`選擇題（${label}）：進行中不含正確答案，同學看得到人數統計，結束後公布答案`, async () => {
  const { server, teacher, a, b, uid } = await room({ rules })
  await teacher.quiz.startQuiz('1+1', ['1', '2', '3'], 'single', { correctOptions: [1] })
  assert.deepEqual([...teacher.app.notices], [])
  assert.equal(value(server, 'quiz/current/correctOptions'), null)
  assert.deepEqual([...teacher.quiz.currentQuiz.correctOptions], [1])
  assert.equal(a.quiz.currentQuiz.correctOptions, undefined)
  assert.equal(await a.quiz.submitAnswer(1), true)
  assert.equal(await a.quiz.submitAnswer(2), false)
  assert.equal(await b.quiz.submitAnswer(0), true)
  assert.equal(value(server, `quiz/answers/${uid}`), 1)
  await flush(teacher)
  assert.deepEqual(value(server, 'quiz/stats/counts'), [1, 1, 0])
  assert.match(html(a), /總計 2 人作答/); assert.ok(!html(a).includes('正解'))
  assert.deepEqual({ ...a.quiz.currentAnswers }, {}); assert.deepEqual({ ...a.quiz.historyBank }, {})
  await teacher.quiz.endQuiz(); await tick()
  assert.deepEqual(value(server, 'quiz/current/correctOptions'), [1])
  assert.match(html(a), /最終結果/); assert.match(html(a), /正解/)
  // 開始下一題：不會帶入上一題的答案與統計
  await teacher.quiz.startQuiz('2+2', ['4', '5'], 'single', {}); await flush(teacher)
  assert.equal(value(server, 'quiz/current/correctOptions'), null); assert.equal(value(server, 'quiz/answers'), null)
  assert.deepEqual(value(server, 'quiz/stats/counts'), [0, 0])
})

test('配對題：右側打散、代號不透露配對；圖片配對也能統計，結束後公布', async () => {
  const { server, teacher, a } = await room()
  const pairs = ['甲', '3.14', '丙/丁', '#4'].map((text, index) => ({ left: text, right: { type: 'image', text: '', image: `img${index}`, key: `[右圖 ${index + 1}]` } }))
  await teacher.quiz.startQuiz('配對', pairs.map(p => p.left), 'matching', { pairs, matchOptions: pairs.map(p => p.right), correctAnswer: {} })
  const current = value(server, 'quiz/current')
  assert.ok(!('pairs' in current) && !('correctAnswer' in current))
  assert.notDeepEqual(current.matchOptions.map(item => item.image), ['img0', 'img1', 'img2', 'img3'])
  assert.deepEqual(current.matchOptions.map(item => item.key), ['[右圖 1]', '[右圖 2]', '[右圖 3]', '[右圖 4]'])
  const connections = Object.fromEntries(pairs.map(p => [p.left, current.matchOptions.find(item => item.image === p.right.image).key]))
  assert.equal(await a.quiz.submitAnswer(a.quiz.storageKeys(connections)), true); await flush(teacher)
  assert.equal(value(server, 'quiz/stats/voters'), 1)
  assert.ok(!value(server, 'quiz/stats/counts')?.length, '進行中不可傳送配對正確人數')
  await teacher.quiz.endQuiz(); await flush(teacher)
  assert.deepEqual(value(server, 'quiz/stats/counts'), [1, 1, 1, 1])
  assert.equal(value(server, 'quiz/current/pairs').length, 4)
  assert.equal(pairs[0].right.key, '[右圖 1]')
})

for (const [label, rules] of [['新版規則', secureRules], ['目前規則', openRules]]) test(`公佈答案（${label}）：停止作答，同時把統計與正確答案推播給同學`, async () => {
  const { server, teacher, a, b, other } = await room({ rules })
  const tabs = []; b.app.activeTabId = 'panel-images'; b.app.switchToTab = id => tabs.push(id)
  let answer = false, asked = ''
  teacher.window.boardDialog = { confirm: async text => { asked = text; return answer } }
  await teacher.quiz.startQuiz('1+1', ['1', '2'], 'single', { correctOptions: [1] })
  await a.quiz.submitAnswer(1); tabs.length = 0
  await teacher.quiz.revealAnswerToClass()
  assert.match(asked, /1 人作答/); assert.equal(value(server, 'quiz/current/active'), true)
  answer = true
  await teacher.quiz.revealAnswerToClass()
  assert.equal(value(server, 'quiz/current/active'), false)
  assert.deepEqual(value(server, 'quiz/current/correctOptions'), [1]); assert.deepEqual(value(server, 'quiz/stats/counts'), [0, 1])
  assert.match(html(b), /最終結果/); assert.match(html(b), /正解/); assert.deepEqual(tabs, ['panel-quiz'])
  assert.equal(await b.quiz.submitAnswer(1), false); assert.equal(value(server, `quiz/answers/${other}`), null)
  // 下一題不受影響；同學不能自行公佈
  await teacher.quiz.startQuiz('2+2', ['4', '5'], 'single', { correctOptions: [0] })
  assert.equal(value(server, 'quiz/current/publishedAt'), null); assert.equal(value(server, 'quiz/current/correctOptions'), null)
  await b.quiz.revealAnswerToClass(); assert.equal(value(server, 'quiz/current/active'), true)
})

test('選擇題（新版規則）：同學讀不到答案、題庫與別人的作答，也不能控制測驗', async () => {
  const { server, teacher, a, b, uid, other } = await room()
  await teacher.db.ref('quiz/questionBank/q').set({ question: 'x' }); await teacher.db.ref('quiz/history/q').set({ question: 'x' })
  await teacher.quiz.startQuiz('1+1', ['1', '2'], 'single', { correctOptions: [1] })
  await a.quiz.submitAnswer(0)
  for (const path of ['quiz/answerKey', 'quiz/history', 'quiz/questionBank', 'quiz/answers', `quiz/answers/${uid}`]) await assert.rejects(b.db.ref(path).once('value'), /permission_denied/, path)
  for (const [path, item] of [['quiz/current/active', false], ['quiz/current', { active: true }], ['quiz/answerKey', null], ['quiz/stats', { voters: 99 }], ['quiz/answers', null], [`quiz/answers/${uid}`, 1], ['quiz/history/x', { a: 1 }], ['quiz/questionBank/x', { a: 1 }]]) await assert.rejects(item === null ? b.db.ref(path).remove() : b.db.ref(path).set(item), /permission_denied/, path)
  await assert.rejects(a.db.ref(`quiz/answers/${uid}`).set(1), /permission_denied/)
  await teacher.quiz.endQuiz(); await tick()
  await assert.rejects(b.db.ref(`quiz/answers/${other}`).set(1), /permission_denied/)
  await a.quiz.watchTeacherData(true)
  assert.deepEqual({ ...a.quiz.currentAnswers }, {})
})

test('老師登出後停止讀取全班作答並清除答案；重新登入恢復', async () => {
  const { teacher, a } = await room()
  await teacher.quiz.startQuiz('1+1', ['1', '2'], 'single', { correctOptions: [1] }); await a.quiz.submitAnswer(1)
  teacher.quiz.watchTeacherData(false)
  assert.equal(teacher.quiz.currentQuiz.correctOptions, undefined); assert.deepEqual({ ...teacher.quiz.currentAnswers }, {})
  teacher.quiz.watchTeacherData(true)
  assert.deepEqual([...teacher.quiz.currentQuiz.correctOptions], [1]); assert.equal(Object.keys(teacher.quiz.currentAnswers).length, 1)
})

const VIDEO = { id: 'v', title: '影片', questions: [
  { id: 's', type: 'single', options: ['A', 'B'], correctAnswer: 'B', points: 10 },
  { id: 'm', type: 'multiple', options: ['A', 'B', 'C'], correctAnswer: ['A', 'C'], points: 20 },
  { id: 'p', type: 'matching', pairs: [{ left: '1', right: 'a' }, { left: '2', right: 'b' }], correctAnswer: { 1: 'a', 2: 'b' }, points: 10 },
  { id: 't', type: 'text', points: 5 }
] }
function videoOf(device) {
  const { window } = device
  window.document.addEventListener = () => {}; window.document.querySelector = () => null; window.document.querySelectorAll = () => []
  window.addEventListener = () => {}; window.document.readyState = 'loading'; window.document.getElementById = () => null; window.navigator = {}; window.location = { origin: 'x', href: 'x' }
  Object.assign(device.app, { updateAdminActiveActivitiesUI() {}, switchToTab() {} })
  window.loadModule('matching_quiz.js'); window.loadModule('video_quiz.js')
  return window.videoQuiz
}

test('影片測驗：批改規則正確，統計不含每人選了什麼', async () => {
  const { teacher } = await classroom()
  const video = videoOf(teacher)
  const grade = (id, answer) => { const { isCorrect, score } = video.gradeAnswer(VIDEO.questions.find(q => q.id === id), answer); return [isCorrect, score] }
  assert.deepEqual([grade('s', 'B'), grade('s', 'A'), grade('m', ['C', 'A']), grade('m', ['A']), grade('m', ['A', 'A']), grade('p', { 1: 'a', 2: 'b' }), grade('p', { 1: 'a', 2: 'a' }), grade('t', '想法'), grade('t', '')],
    [[true, 10], [false, 0], [true, 20], [false, 0], [false, 0], [true, 10], [false, 5], [true, 5], [false, 0]])
  const answers = { u1: { userId: 'u1', userName: '小明', answers: { s: { answer: 'A', isCorrect: true, score: 999 }, t: { answer: '我的想法', isCorrect: true, score: 5 } } }, u2: { userId: 'u2', userName: '小華', answers: { s: { answer: 'B', isCorrect: true, score: 10 }, m: { answer: ['A', 'C'], isCorrect: true, score: 20 } } } }
  const summary = JSON.parse(JSON.stringify(video.summarizeAnswers(VIDEO, video.gradeAnswers(VIDEO, answers))))
  assert.deepEqual(summary.board, [{ uid: 'u2', name: '小華', correct: 2, score: 30 }, { uid: 'u1', name: '小明', correct: 1, score: 5 }])
  assert.deepEqual(summary.questions, [{ id: 's', answered: 2, correct: 1, counts: [1, 1] }, { id: 'm', answered: 1, correct: 1, counts: [1, 0, 1] }, { id: 'p', answered: 0, correct: 0, counts: [0, 0] }, { id: 't', answered: 1, correct: 1, texts: [{ name: '小明', text: '我的想法' }] }])
})

test('影片測驗（新版規則）：同學只能寫入目前場次自己的作答，讀不到別人的', async () => {
  const { server, teacher, uid, other } = await classroom()
  const a = await student(server, 'phoneA', uid), b = await student(server, 'phoneB', other)
  const run = 'quiz/videoQuizRuns/v/round1', mine = { userId: uid, studentUid: uid, userName: '小明', updatedAt: 1, 'answers/s': { answer: 'A' } }
  await teacher.db.ref('quiz').update({ videoQuizSession: { status: 'waiting', answerRound: { key: 'v', id: 'round1' } }, videoQuizSettings: { mode: 'sync' } })
  await a.db.ref(`${run}/${uid}`).update(mine)
  await a.db.ref(`${run}/${uid}`).update({ userId: uid, updatedAt: 2, 'answers/m': { answer: ['A'] } })
  assert.equal((await a.db.ref(`${run}/${uid}/answers`).once('value')).val().s.answer, 'A')
  // 已送出的題目不能改、不能刪；老師開放重複作答時才能改
  const change = answer => a.db.ref(`${run}/${uid}`).update({ userId: uid, updatedAt: 3, 'answers/s': answer })
  await assert.rejects(change({ answer: 'B' }), /permission_denied/); await assert.rejects(change(null), /permission_denied/)
  await assert.rejects(a.db.ref(`${run}/${uid}/answers/s/answer`).set('B'), /permission_denied/); await assert.rejects(a.db.ref(`${run}/${uid}/answers`).remove(), /permission_denied/)
  await assert.rejects(a.db.ref(`${run}/${uid}`).set({ userId: uid }), /permission_denied/); await assert.rejects(a.db.ref(`${run}/${uid}/score`).set(99), /permission_denied/)
  await teacher.db.ref('quiz/videoQuizSession/allowRepeat').set(true); await change({ answer: 'B' })
  assert.equal((await a.db.ref(`${run}/${uid}/answers`).once('value')).val().s.answer, 'B')
  await teacher.db.ref('quiz/videoQuizSession/allowRepeat').set(false); await assert.rejects(change({ answer: 'A' }), /permission_denied/)
  for (const path of ['quiz/videoQuizRuns', run, `${run}/${uid}`]) await assert.rejects(b.db.ref(path).once('value'), /permission_denied/, path)
  for (const [path, item] of [[`${run}/${uid}`, null], [`${run}/${uid}`, { userId: uid }], [`quiz/videoQuizRuns/v/old/${other}`, { userId: other }], [run, null], ['quiz/videoQuizSession/status', 'idle'], ['quiz/videoQuizSettings', null], ['quiz/videoQuizzes', null], ['quiz/videoQuizCustomSets/x', { a: 1 }], ['quiz/videoQuizStats', { a: 1 }]]) await assert.rejects(item === null ? b.db.ref(path).remove() : b.db.ref(path).set(item), /permission_denied/, path)
  await teacher.db.ref('quiz').update({ videoQuizSession: { status: 'idle' } })
  await assert.rejects(b.db.ref(`${run}/${other}`).update({ userId: other }), /permission_denied/)
  await teacher.db.ref('quiz').update({ videoQuizSettings: { mode: 'self', answerRound: { key: 'v', id: 'round1' } } })
  await b.db.ref(`${run}/${other}`).update({ userId: other, 'answers/s': { answer: 'A' } })
  await assert.rejects(b.db.ref(`${run}/${other}`).update({ userId: other, 'answers/s': { answer: 'B' } }), /permission_denied/)
})

test('影片測驗的投票題：沒有正確答案，作答即得分，不計入答對題數', async () => {
  const { teacher } = await classroom()
  const video = videoOf(teacher)
  const quiz = { id: 'p', questions: [{ id: 'one', type: 'single', options: ['A', 'B'], points: 5 }, { id: 'many', type: 'multiple', options: ['A', 'B', 'C'], correctAnswer: [], points: 5 }, { id: 'real', type: 'single', options: ['A', 'B'], correctAnswer: 'A', points: 10 }] }
  assert.deepEqual(quiz.questions.map(q => video.isPollQuestion(q)), [true, true, false])
  const answers = { u: { studentUid: 'u', userName: '小明', answers: { one: { answer: 'B', score: 99 }, many: { answer: ['A', 'C'] }, real: { answer: 'B', isCorrect: true, score: 10 } } } }
  const summary = JSON.parse(JSON.stringify(video.summarizeAnswers(quiz, video.gradeAnswers(quiz, answers))))
  assert.deepEqual(summary.board, [{ uid: 'u', name: '小明', correct: 0, score: 10 }])
  assert.deepEqual(summary.questions.map(q => q.counts), [[0, 1], [1, 0, 1], [0, 1]])
  assert.equal(video.gradeAnswer(quiz.questions[0], '').score, 0); assert.equal(video.gradeAnswer(quiz.questions[1], []).score, 0)
})
