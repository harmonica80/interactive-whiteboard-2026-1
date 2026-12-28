// 互動白板：新版規則依老師的開關、個別鎖定與物件作者判斷
import test from 'node:test'
import assert from 'node:assert/strict'
import { ROOM, open, classroom } from './secure-classroom.mjs'
import { TIMESTAMP } from './secure-server.mjs'

const PAGE = 'whiteboard_v2/pages/main_page_1'
const denied = (promise, note) => assert.rejects(promise, undefined, `應該拒絕：${note}`)
async function room() {
  const { server, teacher, uid, other } = await classroom()
  const join = async (device, id) => { const phone = open(server, device); phone.app.setUserId(id); await phone.app.registerDevice(); return phone.db }
  const db = teacher.db
  await db.ref('whiteboard_v2/settings').set({ studentCanEdit: true, canMoveOthers: true, followTeacher: true, studentCanManagePages: false })
  await db.ref('whiteboard_v2/canvases').set({ main: { id: 'main', name: '主白板', pages: ['page_1'] } })
  return { server, now: server.time, t: db, uid, other, a: await join('phoneA', uid), b: await join('phoneB', other), setting: values => db.ref('whiteboard_v2/settings').update(values) }
}
const shape = (id, authorId, over = {}) => ({ id, type: 'rect', author: '同學', authorId, x: 1, y: 1, width: 10, height: 10, ...over })
const at = (db, id) => db.ref(`${PAGE}/objects/${id}`)

test('互動白板：同學可新增自己的物件，不能冒用他人代號或更改作者', async () => {
  const { t, a, b, uid, other, setting } = await room()
  await at(a, 'o1').set(shape('o1', uid)); await at(a, 'o1').update({ x: 5 })
  await denied(at(a, 'o2').set(shape('o2', other)), '冒用他人')
  await denied(at(a, 'o2').set(shape('zzz', uid)), '編號不符')
  await at(b, 'o1').update({ x: 9 }); await denied(at(b, 'o1').update({ authorId: other }), '更改作者')
  await setting({ canMoveOthers: false }); await denied(at(b, 'o1').update({ x: 1 }), '移動他人物件'); await denied(at(b, 'o1').remove(), '刪除他人物件')
  await at(a, 'o1').update({ x: 2 }); await at(a, 'o1').remove()
  await denied(at(b, 'o1').set(shape('o1', uid, { restoredBy: other })), '僅限自己物件時放回他人物件')
  await setting({ canMoveOthers: true }); await at(b, 'o1').set(shape('o1', uid, { restoredBy: other })); await at(t, 'o1').remove()
})

test('互動白板：唯讀與個別鎖定後不能書寫，時間到或解除後恢復', async () => {
  const { server, t, a, b, uid, other, setting } = await room()
  await at(a, 'o1').set(shape('o1', uid))
  await setting({ studentCanEdit: false }); await denied(at(a, 'o1').update({ x: 3 }), '唯讀時修改'); await denied(at(a, 'o2').set(shape('o2', uid)), '唯讀時新增'); await at(t, 't1').set(shape('t1', 'teacher'))
  await setting({ studentCanEdit: true })
  const lock = until => t.ref(`whiteboard_v2/lockedStudents/${uid}`).set({ name: '小明', uid, until, lockedAt: server.time })
  await lock(server.time + 60000); await denied(at(a, 'o2').set(shape('o2', uid)), '鎖定中'); await at(b, 'o3').set(shape('o3', other))
  await denied(a.ref(`whiteboard_v2/lockedStudents/${uid}`).remove(), '自行解除鎖定')
  server.time += 61000; await at(a, 'o2').set(shape('o2', uid))
  await lock(-1); await denied(at(a, 'o2').update({ x: 7 }), '永久鎖定'); await t.ref(`whiteboard_v2/lockedStudents/${uid}`).remove(); await at(a, 'o2').update({ x: 7 })
})

test('互動白板：開關、鎖定、召集、筆跡預覽與歷程限老師，同學不能自稱老師', async () => {
  const { t, a, b, uid, other } = await room()
  for (const [path, value] of [['settings/studentCanEdit', true], ['settings/activePageId', 'page_9'], ['summon', { canvasId: 'main', pageId: 'page_1', ts: 1 }], ['lockedStudents/x', { until: -1 }], ['live/main_page_1/t_a', { i: 'x' }], ['canvases', { main: { id: 'main', pages: ['page_1'] } }], ['pages', null], ['canvases/main/name', '改名']]) {
    await denied(a.ref(`whiteboard_v2/${path}`).set(value), path); await t.ref(`whiteboard_v2/${path}`).set(value)
  }
  const me = role => ({ id: `u_${uid}`, uid, name: '小明', role, canvasId: 'main', pageId: 'page_1' })
  await a.ref(`whiteboard_v2/presence/u_${uid}`).set(me('student')); await a.ref(`whiteboard_v2/presence/u_${uid}/lastActive`).set(5)
  await denied(a.ref(`whiteboard_v2/presence/u_${uid}`).set(me('teacher')), '自稱老師'); await denied(a.ref(`whiteboard_v2/presence/u_${uid}/role`).set('teacher'), '改成老師'); await denied(a.ref(`whiteboard_v2/presence/u_${other}`).set(me('student')), '他人的線上狀態')
  // 同一台裝置換成另一位同學後，可以移除原本的線上記錄；別台裝置不行
  await a.ref(`whiteboard_v2/presence/u_${uid}`).set({ ...me('student'), device: 'phoneA' }); await denied(b.ref(`whiteboard_v2/presence/u_${uid}`).remove(), '移除他人的線上記錄')
  await a.ref('device_links/phoneA').set({ uid: other, at: TIMESTAMP }); await a.ref(`whiteboard_v2/presence/u_${uid}`).remove()
  await t.ref('whiteboard_v2/presence/u_t').set(me('teacher'))
  for (const path of ['whiteboard_archives', 'whiteboard_archive_data']) { await denied(a.ref(path).once('value'), path); await denied(a.ref(path).set({ x: 1 }), path); await t.ref(path).set({ x: 1 }) }
})

test('互動白板：管頁面與清空依「學生可管頁面」', async () => {
  const { t, a, uid, other, setting } = await room()
  const pages = { main: { id: 'main', name: '主白板', pages: ['page_1', 'page_2'] } }
  await at(t, 'x1').set(shape('x1', other)); await at(t, 'x2').set(shape('x2', uid))
  await denied(a.ref('whiteboard_v2/canvases').set(pages), '未開放時增頁'); await denied(a.ref(PAGE).remove(), '未開放時刪頁'); await denied(a.ref(`${PAGE}/objects`).remove(), '未開放時清空')
  await setting({ studentCanManagePages: true, canMoveOthers: false })
  await a.ref('whiteboard_v2/canvases').set(pages); await denied(a.ref('whiteboard_v2/canvases').remove(), '刪除全部畫布')
  await at(a, 'x1').remove(); await a.ref(`${PAGE}/objects`).remove(); await denied(a.ref(PAGE).set({ objects: { z: shape('z', other) } }), '整頁覆寫'); await denied(a.ref('whiteboard_v2/pages').remove(), '清空所有頁面')
  await at(t, 'x1').set(shape('x1', other)); await setting({ studentCanEdit: false }); await denied(a.ref(`${PAGE}/objects`).remove(), '唯讀時清空'); await denied(a.ref(PAGE).remove(), '唯讀時刪頁'); await setting({ studentCanEdit: true }); await a.ref(PAGE).remove()
})

test('互動白板：範本物件依老師是否開放修改', async () => {
  const { t, a, uid, setting } = await room()
  const tpl = (id, over) => ({ id, type: 'text', tpl: 1, text: '重點', x: 1, y: 1, ...over })
  const apply = (db, editable, ids = ['tpl_1']) => db.ref('whiteboard_v2').update({ ...Object.fromEntries(ids.map(id => [`pages/main_page_1/objects/${id}`, tpl(id)])), 'pages/main_page_1/template': { type: 'mind', option: 3, objects: true, editable } })
  await denied(apply(a, false), '未開放時套用範本'); await apply(t, false)
  await denied(at(a, 'tpl_1').update({ text: '改' }), '未開放修改範本'); await denied(at(a, 'tpl_1').remove(), '未開放刪除範本'); await denied(a.ref(`${PAGE}/template/editable`).set(true), '自行開放範本')
  await t.ref(`${PAGE}/template/editable`).set(true); await at(a, 'tpl_1').update({ text: '改' }); await at(a, 'tpl_copy').set(tpl('tpl_copy')); await at(a, 'tpl_copy').remove()
  await denied(at(a, 'tpl_1').update({ tpl: null }), '把範本改成一般物件'); await at(a, 'o1').set(shape('o1', uid)); await denied(at(a, 'o1').update({ tpl: 1 }), '把一般物件改成範本')
  await setting({ studentCanManagePages: true, studentCanEdit: false }); await denied(at(a, 'tpl_1').update({ text: '唯讀' }), '唯讀時修改範本')
  await a.ref('whiteboard_v2').update({ 'pages/main_page_1/objects/tpl_1': null, 'pages/main_page_1/objects/tpl_2': tpl('tpl_2'), 'pages/main_page_1/template': { type: 'mind', option: 4, objects: true, editable: false } })
  await denied(apply(a, true, ['tpl_3']), '同學套用時開放修改')
})
