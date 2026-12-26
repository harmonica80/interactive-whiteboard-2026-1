// 提問、圖片、影片、留言、附件與按讚：以實際程式與新版規則模擬
import test from 'node:test'
import assert from 'node:assert/strict'
import { openRules, TIMESTAMP } from './secure-server.mjs'
import { ROOM, open, classroom } from './secure-classroom.mjs'

async function student(server, device, uid, options) {
  const phone = open(server, device, options)
  phone.app.setUserId(uid)
  await phone.app.registerDevice()
  return phone
}
const load = (server, ...devices) => { for (const { app } of devices) for (const path of ['questions', 'images', 'videos']) app[path] = Object.entries(server.value(`${ROOM}/${path}`) || {}).map(([id, item]) => ({ id, ...item })) }
const post = uid => ({ text: '提問', userId: uid, user: '小明', avatar: 1, timestamp: 5 })
const deny = async (device, list) => { for (const [path, value] of list) await assert.rejects(value === null ? device.db.ref(path).remove() : device.db.ref(path).set(value), /permission_denied/, `${path} ${JSON.stringify(value)}`) }

test('同學可發表、修改與刪除自己的內容，不能動別人的或老師的管理項目', async () => {
  const { server, teacher, uid, other } = await classroom()
  const a = await student(server, 'phoneA', uid), b = await student(server, 'phoneB', other)
  await a.db.ref('questions/q1').set(post(uid))
  await a.db.ref('questions/q1').update({ text: '改過', attachments: null, updatedAt: TIMESTAMP })
  for (const [path, blobs] of [['images', 'image_blobs'], ['videos', 'video_blobs']]) {
    await a.db.ref(`${blobs}/m1`).set('data:image')
    await a.db.ref(`${path}/m1`).set({ ...post(uid), filename: '檔名', blobKey: 'm1' })
    await a.db.ref(`${path}/m1`).update({ filename: '新檔名', updatedAt: TIMESTAMP })
    assert.equal((await b.db.ref(`${blobs}/m1`).once('value')).val(), 'data:image')
    await deny(b, [[`${blobs}/m1`, null], [`${blobs}/m1`, 'x'], [`${path}/m1`, null], [`${path}/m1/filename`, 'x'], [`${path}/m1/url`, 'x']])
    await deny(a, [[`${path}/m1/userId`, other], [`${path}/m1/url`, 'x'], [`${path}/m1/folderId`, 'f'], [`${blobs}/m1`, 'y']])
  }
  await a.db.ref('comments/questions/q1/c1').set({ ...post(uid), timestamp: TIMESTAMP })
  await a.db.ref('comments/questions/q1/c1').update({ text: '改留言', updatedAt: TIMESTAMP })
  await a.db.ref('attachments/f1').set({ id: 'f1', userId: uid, dataUrl: 'x' })
  await deny(b, [
    ['questions/q1', null], ['questions/q1/text', '惡作劇'], ['questions/q1', post(other)], ['questions/q2', post(uid)], ['questions', null],
    ['questions/q2', { ...post(other), folderId: 'f' }], ['questions/q2', { ...post(other), reactions: { like: 999 } }], ['questions/q2', { ...post(other), reactedBy: { x: { like: true } } }],
    ['comments/questions/q1/c1', null], ['comments/questions/q1/c1/text', 'x'], ['comments/questions/q1', null], ['comments', null], ['comments/questions/q1/c2', { ...post(uid), timestamp: TIMESTAMP }],
    ['attachments/f1', null], ['attachments/f2', { userId: uid, dataUrl: 'x' }], ['attachments', null], ['image_blobs', null],
    ['teacherShares/s1', { title: 'x' }], ['quiz/questionFolders/f', { name: 'x' }], ['quiz/imageFolders', null], ['quiz/videoFolders/f', { name: 'x' }], ['quiz/teacherShareFolders/f', { name: 'x' }]
  ])
  await deny(a, [['questions/q1/folderId', 'f'], ['questions/q1/userId', other], ['questions/q1/reactions/like', 50]])
  for (const path of ['attachments', 'image_blobs', 'video_blobs']) await assert.rejects(b.db.ref(path).once('value'), /permission_denied/)
  await a.db.ref().update({ 'images/m1': null, 'image_blobs/m1': null })
  await a.db.ref('comments/questions/q1/c1').remove(); await a.db.ref('attachments/f1').remove(); await a.db.ref('questions/q1').remove()
  assert.equal(server.value(`${ROOM}/questions`), null)
  await a.db.ref('questions/q9').set(post(uid))
  await teacher.db.ref('questions/q9').update({ folderId: 'f', text: '老師修改' })
  await teacher.db.ref('questions/q9').remove()
  await teacher.db.ref('teacherShares/s1').set({ title: '公告' })
  assert.equal((await b.db.ref('teacherShares').once('value')).val().s1.title, '公告')
})

test('沒有作者代號的舊提問、尚未登記的裝置，都不能修改或發表', async () => {
  const { server, teacher, uid } = await classroom({ settings: { allowOutsideRoster: false } })
  await teacher.db.ref('questions/old').set({ text: '舊提問', user: '小明' })
  const stranger = open(server, 'stranger')
  await deny(stranger, [['questions/old', null], ['questions/old/text', 'x'], ['questions/q', { text: 'x', user: 'x' }], ['questions/q', post(uid)]])
  await stranger.app.registerDevice()
  await deny(stranger, [['questions/q', post(stranger.app.getUserId())], ['image_blobs/x', 'data']])
})

test('按讚每人每種表情一次，再按取消；舊的讚數保留，不能灌票或替別人按', async () => {
  const { server, teacher, uid, other } = await classroom()
  const a = await student(server, 'phoneA', uid), b = await student(server, 'phoneB', other)
  await teacher.db.ref('questions/q1').set({ ...post(uid), reactions: { like: 7 } })
  const count = type => { load(server, a, b); return a.app.reactionCount(a.app.questions[0], type) }
  assert.equal(count('like'), 7)
  await a.app.reactToQuestion('q1', 'like'); assert.equal(count('like'), 8); assert.ok(a.app.hasReacted(a.app.questions[0], 'like')); assert.ok(!b.app.hasReacted(b.app.questions[0], 'like'))
  await a.app.reactToQuestion('q1', 'love'); await b.app.reactToQuestion('q1', 'like') || 0; assert.equal(count('like'), 9); assert.equal(count('love'), 1)
  await a.app.reactToQuestion('q1', 'like'); assert.equal(count('like'), 8); assert.equal(count('love'), 1)
  await deny(b, [[`questions/q1/reactedBy/${uid}/like`, true], [`questions/q1/reactedBy/${other}/like`, 99], [`questions/q1/reactedBy/${other}/hack`, true], ['questions/q1/reactions/like', 999], ['questions/q1/reactedBy', null], [`questions/none/reactedBy/${other}/like`, true]])
})

test('取相同的顯示名稱不能修改或刪除別人的內容；老師可以管理全部', async () => {
  const { server, teacher, uid, other } = await classroom({ rules: openRules })
  const b = await student(server, 'phoneB', other)
  for (const path of ['questions', 'images', 'videos']) await teacher.db.ref(`${path}/x`).set({ ...post(uid), filename: 'x' })
  load(server, b, teacher)
  b.app.getCurrentUserName = () => '小明'
  const opened = []
  for (const app of [b.app, teacher.app]) Object.assign(app, { showConfirmModal: (...args) => { opened.push('confirm'); return args[3]() }, openEditItemModal: () => opened.push('edit'), cleanupCommentsSync() {}, closeVideoModal() {}, renderModalQuestionAttEdit() {} })
  for (const name of ['deleteMyQuestion', 'deleteMyImage', 'deleteMyVideo', 'editQuestionPrompt', 'editImagePrompt', 'editVideoPrompt']) b.app[name]('x')
  assert.deepEqual(opened, [])
  for (const name of ['deleteMyQuestion', 'deleteMyImage', 'deleteMyVideo']) await teacher.app[name]('x')
  await new Promise(resolve => setTimeout(resolve, 20))
  for (const path of ['questions', 'images', 'videos']) assert.equal(server.value(`${ROOM}/${path}`), null)
})

test('刪除跨班複製的項目時，保留原班級的附件；複製時不帶入按讚記錄', async () => {
  const { server, teacher, uid } = await classroom()
  await teacher.window.rawRef('registered_classes/B').set({ code: 'B', name: '乙', ownerTeacherId: teacher.window.auth.getActiveTeacherId() })
  await teacher.window.rawRef('classes/B/attachments/f1').set({ dataUrl: '原檔' })
  teacher.app.scheduleCurrentClassStorageSync = () => {}
  await teacher.db.ref('attachments/f1').set({ dataUrl: '複本' })
  teacher.app.deleteAttachmentsFromDb([{ id: 'f1', classCode: 'B' }])
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(server.value(`${ROOM}/attachments`), null)
  assert.equal(server.value('classes/B/attachments/f1/dataUrl'), '原檔')
  await teacher.db.ref('questions/q1').set({ ...post(uid), reactedBy: { [uid]: { like: true } } })
  await teacher.window.classes.copySingleItem({ moduleType: 'questions', itemId: 'q1', targetCodes: ['B'], sourceCode: 'A' })
  const [copy] = Object.values(server.value('classes/B/questions'))
  assert.equal(copy.reactedBy, undefined)
})
