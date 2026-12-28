// 專注力測驗、搶答、猜歌搶答與左右為難：以實際程式與新版規則模擬
import test from 'node:test'
import assert from 'node:assert/strict'
import { openRules } from './secure-server.mjs'
import { ROOM, open, classroom } from './secure-classroom.mjs'
import { secureRules } from '../scripts/build-secure-rules.mjs'

const tick = () => new Promise(resolve => setTimeout(resolve, 5))
const value = (server, path) => server.value(`${ROOM}/${path}`)
function play(device) {
  const { window, app, db } = device
  device.timers = new Map(); let id = 0
  Object.assign(window, { setTimeout: (fn, ms) => { device.timers.set(++id, { fn, ms }); return id }, clearTimeout: key => device.timers.delete(key), clearInterval() {}, setInterval: () => 1, addEventListener() {} })
  window.document.querySelector = () => null; window.document.querySelectorAll = () => []; window.document.addEventListener = () => {}
  Object.assign(app, { db, playFocusSound() {}, playSongQuizAudio() {}, openStudentNameModal() {}, getCurrentUserName: () => device.name || '同學', resetFocusGameLocalState() {}, previewStudentActivity() {}, startBuzzerAnswerCountdown() {} })
  window.loadModule('song_quiz.js'); window.loadModule('dilemma-game.js')
  app.watchFocusAnswerKey()
  // 畫面另以瀏覽器測試，這裡只驗證資料流程
  app.handleFocusGameSync = game => { game = app.prepareFocusGame(game); app.scheduleBuzzerJudge(game); app.focusGame = game; window.dilemmaGame.watch(app, game); if (game?.gameType === 'dilemma' && game.status === 'playing') window.dilemmaGame.render(app, game) }
  db.ref('quiz/focusGame').on('value', snap => app.handleFocusGameSync(snap.val()))
  device.flush = async (min = 0) => { await tick(); for (const [key, t] of [...device.timers]) if (t.ms >= min) { device.timers.delete(key); t.fn() } await tick() }
  return device
}
async function room(rules) {
  const { server, teacher, uid, other } = await classroom({ rules })
  const join = async (name, id, label) => { const phone = open(server, name); phone.app.setUserId(id); await phone.app.registerDevice(); phone.name = label; return play(phone) }
  play(teacher)
  return { server, teacher, uid, other, a: await join('phoneA', uid, '小明'), b: await join('phoneB', other, '小華') }
}
const SONGS = [{ id: 's1', title: '小星星', artist: '甲', options: ['小蜜蜂', '小星星'], youtubeId: 'y1', startTime: 5 }, { id: 's2', title: '兩隻老虎', artist: '乙', options: ['兩隻老虎', '快樂頌'], youtubeId: 'y2' }]
async function startSong({ teacher }, audioMode = 'teacher') {
  await teacher.db.ref('quiz').update({ focusAnswerKey: { id: 'k', questions: SONGS }, focusGame: { status: 'playing', gameType: 'songQuiz', playMode: 'buzzer', audioMode, answerKeyId: 'k', currentQuestionIndex: 0, questions: JSON.parse(JSON.stringify(SONGS.map((q, i) => teacher.app.hideSongAnswer(q, i, audioMode)))), buzzerRound: { status: 'waiting', audioSeekTime: 5 } } })
}
const BOTH = [['新版規則', secureRules], ['目前規則', openRules]]

for (const [label, rules] of BOTH) test(`猜歌搶答（${label}）：先搶先得，由老師的裝置判定對錯與加分`, async () => {
  const all = await room(rules), { server, teacher, uid, other, a, b } = all
  await startSong(all)
  assert.ok(!/小星星"?,"artist|"title"|"artist"|youtube/.test(JSON.stringify(value(server, 'quiz/focusGame'))), '同學收到的題目不含答案')
  assert.equal(teacher.app.focusGame.questions[0].title, '小星星'); assert.equal(a.app.focusGame.questions[0].title, undefined)
  a.app.pressBuzzerButton(); await tick(); assert.equal(value(server, 'quiz/focusGame/buzzerRound/buzzedUser'), null, '播放前不能搶答')
  teacher.app.teacherBuzzerAction('play'); await tick()
  a.app.pressBuzzerButton(); b.app.pressBuzzerButton(); await tick()
  assert.equal(value(server, 'quiz/focusGame/buzzerRound/buzzedUser/uid'), uid)
  assert.equal(value(server, 'quiz/focusGame/buzzerRound/status'), 'buzzed', '老師的裝置暫停音樂')
  b.app.submitBuzzerAnswer(1); await tick(); assert.equal(value(server, 'quiz/focusGame/buzzerRound/answer'), null, '沒搶到的人不能作答')
  a.app.submitBuzzerAnswer(0); await tick()
  assert.equal(value(server, 'quiz/focusGame/buzzerRound/status'), 'answered_wrong'); assert.equal(value(server, 'quiz/focusGame/buzzerScores'), null)
  assert.equal(teacher.app.focusGame.buzzerRound.status, 'answered_wrong', '老師端畫面要停在判定後的狀態')
  assert.equal(b.app.focusGame.questions[0].title, undefined, '答錯時不公布答案')
  // 開放其他人搶答：答錯的人不能再搶
  teacher.app.teacherBuzzerAction('resume'); await tick()
  a.app.pressBuzzerButton(); await tick(); assert.equal(value(server, 'quiz/focusGame/buzzerRound/buzzedUser'), null)
  b.app.pressBuzzerButton(); await tick(); b.app.submitBuzzerAnswer(1); await tick()
  assert.equal(value(server, 'quiz/focusGame/buzzerRound/status'), 'answered_correct')
  assert.deepEqual([value(server, `quiz/focusGame/buzzerScores/${other}/score`), value(server, `quiz/focusGame/buzzerScores/${other}/name`)], [10, '小華'])
  assert.equal(a.app.focusGame.questions[0].title, '小星星', '答對後公布歌名')
  // 下一題：搶到後斷線，由老師端判定逾時
  teacher.app.teacherBuzzerAction('next'); await tick(); teacher.app.teacherBuzzerAction('play'); await tick()
  assert.equal(a.app.focusGame.questions[1].title, undefined)
  a.app.pressBuzzerButton(); await tick(); await teacher.flush(13000)
  assert.equal(value(server, 'quiz/focusGame/buzzerRound/selectedOption'), '（逾時未答）')
  teacher.app.teacherBuzzerAction('reveal'); await tick(); assert.equal(b.app.focusGame.questions[1].title, '兩隻老虎')
  assert.deepEqual([...teacher.app.notices.filter(n => /失敗/.test(n))], [])
})

test('猜歌搶答（新版規則）：同學不能替自己加分、改回合或冒用他人搶答', async () => {
  const all = await room(secureRules), { teacher, uid, other, a, b } = all
  await startSong(all); teacher.app.teacherBuzzerAction('play'); await tick()
  const deny = (device, path, item) => assert.rejects(device.db.ref(path).set(item), /permission_denied/, path)
  await deny(a, `quiz/focusGame/buzzerScores/${uid}`, { score: 999 }); await deny(a, 'quiz/focusGame/buzzerRound/status', 'answered_correct'); await deny(a, 'quiz/focusGame/status', 'idle'); await deny(a, 'quiz/focusGame/buzzerRound/solution', { title: 'x' })
  await deny(a, 'quiz/focusGame/buzzerRound/buzzedUser', { uid: other, name: 'x', buzzedAt: 1 }); await deny(a, 'quiz/focusGame/buzzerRound/answer', 1)
  await assert.rejects(a.db.ref('quiz/focusAnswerKey').once('value'), /permission_denied/)
  a.app.pressBuzzerButton(); await tick(); await deny(b, 'quiz/focusGame/buzzerRound/buzzedUser', { uid: other, name: 'x', buzzedAt: 1 }); await deny(b, 'quiz/focusGame/buzzerRound/answer', 1)
})

const DILEMMA = { status: 'playing', gameType: 'dilemma', sessionId: 'd1', answerKeyId: 'd1', questionIndex: 0, questionKey: '0', revealed: false, questions: [{ text: 'Q1' }, { text: 'Q2' }] }
for (const [label, rules] of BOTH) test(`左右為難（${label}）：人數由老師的裝置統計，公布後才送出答案`, async () => {
  const { server, teacher, uid, other, a, b } = await room(rules)
  await teacher.db.ref('quiz').update({ focusAnswerKey: { id: 'd1', questions: [{ text: 'Q1', answer: true }, { text: 'Q2', answer: false }] }, focusGame: DILEMMA })
  await a.window.dilemmaGame.vote('no'); await b.window.dilemmaGame.vote('yes'); await teacher.flush()
  assert.deepEqual(value(server, 'quiz/dilemmaVotes/d1/0/counts'), { yes: 1, no: 1 })
  await a.window.dilemmaGame.vote('yes'); await a.window.dilemmaGame.vote('no'); await teacher.flush()
  assert.deepEqual(value(server, 'quiz/dilemmaVotes/d1/0/counts'), { yes: 2, no: 0 }, '只能改選一次')
  assert.equal(value(server, 'quiz/focusGame/questions/0/answer'), null)
  await teacher.window.dilemmaGame.reveal()
  assert.equal(value(server, 'quiz/focusGame/questions/0/answer'), true); assert.equal(value(server, 'quiz/focusGame/questions/1/answer'), null)
  await teacher.window.dilemmaGame.next(); await b.window.dilemmaGame.vote('yes'); await teacher.flush()
  await teacher.window.dilemmaGame.finish()
  assert.deepEqual([value(server, `quiz/focusGame/results/${uid}/score`), value(server, `quiz/focusGame/results/${other}/score`), value(server, `quiz/focusGame/results/${other}/answered`)], [1, 1, 2])
  assert.equal(value(server, 'quiz/focusGame/status'), 'idle'); assert.deepEqual([...teacher.app.notices.filter(n => /失敗/.test(n))], [])
})

test('左右為難（新版規則）：同學不能改人數、替別人投票、看別人的選擇或在公布後改選', async () => {
  const { teacher, uid, other, a } = await room(secureRules)
  await teacher.db.ref('quiz').update({ focusAnswerKey: { id: 'd1', questions: [{ answer: true }, { answer: false }] }, focusGame: DILEMMA })
  const vote = { choice: 'yes', name: 'x', changes: 0 }, deny = (path, item) => assert.rejects(a.db.ref(path).set(item), /permission_denied/, path)
  await deny('quiz/dilemmaVotes/d1/0/counts', { yes: 99, no: 0 }); await deny(`quiz/dilemmaVotes/d1/0/votes/${other}`, vote); await deny(`quiz/dilemmaVotes/d1/1/votes/${uid}`, vote); await deny('quiz/focusGame/revealed', true)
  await assert.rejects(a.db.ref('quiz/dilemmaVotes/d1/0/votes').once('value'), /permission_denied/)
  await a.db.ref(`quiz/dilemmaVotes/d1/0/votes/${uid}`).set(vote); await deny(`quiz/dilemmaVotes/d1/0/votes/${uid}`, { ...vote, choice: 'no' })
  await teacher.window.dilemmaGame.reveal(); await deny(`quiz/dilemmaVotes/d1/0/votes/${uid}`, { ...vote, choice: 'no', changes: 1 })
})

test('專注力測驗與搶答（新版規則）：同學只能寫自己的結果，開始與結束限老師', async () => {
  const { teacher, uid, other, a } = await room(secureRules)
  const deny = (path, item) => assert.rejects(a.db.ref(path).set(item), /permission_denied/, path)
  await deny('quiz/focusGame', { status: 'playing' }); await deny('quiz/buzzGame', { status: 'playing' }); await deny(`quiz/buzzGame/results/${uid}`, { timeSpent: 1 })
  await teacher.db.ref('quiz/focusGame').set({ status: 'playing', gameType: 'characterTest' })
  await a.db.ref(`quiz/focusGame/results/${uid}`).set({ timeSpent: 3 })
  // 成績送出後不能改秒數、刪除或重送；老師清空後才能再送
  await deny(`quiz/focusGame/results/${uid}`, { timeSpent: 0.1 }); await deny(`quiz/focusGame/results/${uid}/timeSpent`, 0.1); await deny(`quiz/focusGame/results/${uid}`, null)
  await teacher.db.ref('quiz/focusGame/results').set(null); await a.db.ref(`quiz/focusGame/results/${uid}`).set({ timeSpent: 3 })
  await deny(`quiz/focusGame/results/${other}`, { timeSpent: 1 }); await deny('quiz/focusGame/results', null); await deny('quiz/focusGame/status', 'idle')
  await teacher.db.ref('quiz/focusGame/status').set('idle'); await deny(`quiz/focusGame/results/${uid}`, { timeSpent: 1 })
  await teacher.db.ref('quiz/buzzGame').set({ status: 'playing' })
  await a.db.ref(`quiz/buzzGame/results/${uid}`).set({ timeSpent: 0.5 }); await deny(`quiz/buzzGame/results/${uid}`, { timeSpent: 0.1 }); await deny(`quiz/buzzGame/results/${other}`, { timeSpent: 9 })
  await teacher.db.ref('quiz/buzzGame').set({ status: 'idle' }); await deny(`quiz/buzzGame/results/${uid}`, { timeSpent: 1 })
})
