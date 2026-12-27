// 以實際的 app.js 與指定規則，模擬一間教室裡的老師與同學裝置
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { secureRules } from '../scripts/build-secure-rules.mjs'
import { Server } from './secure-server.mjs'

const appSource = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const classSource = appSource.slice(appSource.indexOf('class App {'), appSource.indexOf('\n}\n') + 3)
export const PASSWORD = 'MyOwnPass2026'
export const ROOM = 'classes/A'

export function open(server, device, { mode = 'secure', admin = false } = {}) {
  const window = server.device(device, { mode, classCode: 'A' })
  const fields = {}
  window.document = { activeElement: null, body: { append() {} }, createElement: () => ({ set textContent(text) { this.innerHTML = String(text) }, style: { setProperty() {} }, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, setAttribute() {}, appendChild() {}, append() {}, remove() {}, querySelector: () => null }), getElementById: id => fields[id] ||= { value: '', style: {}, focus() {}, hidden: false, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, setAttribute() {}, removeAttribute() {}, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, appendChild() {}, append() {}, remove() {}, dataset: {}, options: [] } }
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
  // 測驗模組：以實際程式建立，畫面以空元素代替
  window.loadModule = name => vm.runInContext(readFileSync(new URL(`../js/${name}`, import.meta.url), 'utf8'), window)
  return { window, app, fields, db: window.db, error: () => fields.studentNameModalError?.textContent || '' }
}

export async function classroom({ requireRealName = false, settings = {}, rules = secureRules } = {}) {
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
