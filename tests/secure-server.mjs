// 以 firebase-rules.secure.json 的規則模擬資料庫與多台裝置，供各項規則測試使用
import { readFileSync } from 'node:fs'
import { webcrypto } from 'node:crypto'
import vm from 'node:vm'
import targaryen from 'targaryen'
import { secureRules } from '../scripts/build-secure-rules.mjs'

export const source = ['teacher_auth_manager.js', 'teacher-db-auth.js'].map(name => readFileSync(new URL(`../js/${name}`, import.meta.url), 'utf8'))
// 只取用班級管理物件，資料庫連線由下方的模擬裝置提供
const classManager = readFileSync(new URL('../js/firebase-config.js', import.meta.url), 'utf8')
source.push(classManager.slice(0, classManager.indexOf('\n};') + 3))
export const openRules = { rules: { $node: { '.read': 'auth != null', '.write': 'auth != null' } } }
export const TIMESTAMP = { '.sv': 'timestamp' }
const denied = path => Object.assign(new Error(`permission_denied at ${path}`), { code: 'PERMISSION_DENIED' })

// 轉成一般資料；真正的 Firebase 遇到 undefined 會直接報錯，這裡比照
const plain = value => JSON.parse(JSON.stringify(value, (key, item) => { if (item === undefined) throw new Error(`undefined at ${key}`); return item }))

// 與 Firebase 相同：索引連續的資料讀出時為陣列
const toArrays = value => {
  if (!value || typeof value !== 'object') return value
  const entries = Object.entries(value).map(([key, item]) => [key, toArrays(item)])
  return entries.length && entries.every(([key], index) => key === String(index)) ? entries.map(([, item]) => item) : Object.fromEntries(entries)
}

export class Server {
  constructor(rules, data = {}) { this.time = 1_800_000_000_000; this.pushes = 0; this.listeners = []; this.db = targaryen.database(rules, data, this.time) }
  useRules(rules) { this.db = targaryen.database(rules, this.value('/') || {}, this.time) }
  value(path) { return toArrays(this.db.snapshot('/' + path.replace(/^\//, '')).val()) }
  device(uid, { mode = 'secure', classCode = '' } = {}) {
    const store = () => { const map = new Map(); return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) } }
    const as = () => this.db.with({ auth: uid ? { uid } : null, timestamp: this.time })
    const commit = (result, path) => { if (!result.allowed) throw denied(path); this.db = result.newDatabase; for (const listener of [...this.listeners]) listener() }
    const window = {
      crypto: webcrypto, TextEncoder, console: { ...console, warn() {} }, setInterval: () => 1, clearInterval() {}, currentClassCode: classCode,
      boardStorage: { local: store(), session: store() }, boardTarget: { mode }, firebaseAuth: { currentUser: { uid } },
      setTimeout: () => 0, clearTimeout() {}, firebase: { database: { ServerValue: { TIMESTAMP } } },
      rawRef: (path = '') => ({
        child: key => window.rawRef(`${path}/${key}`.replace(/^\/+/, '')),
        onDisconnect: () => ({ set: async () => {}, remove: async () => {}, cancel: async () => {} }),
        push: () => { const key = 'new' + (++this.pushes); return { key, ...window.rawRef(`${path}/${key}`) } },
        // 監聽：資料變動時通知；沒有讀取權限時呼叫 onError
        on: (event, callback, onError) => {
          const full = '/' + path.replace(/^\//, '')
          if (!as().read(full, { now: this.time }).allowed) { onError?.(denied(path)); return callback }
          let last
          const notify = () => { const value = this.value(path), text = JSON.stringify(value); if (text === last) return; last = text; callback({ val: () => value, exists: () => value !== null }) }
          notify.path = path; notify.callback = callback
          this.listeners.push(notify); notify()
          return callback
        },
        off: (event, callback) => { this.listeners = this.listeners.filter(item => item.path !== path || (callback && item.callback !== callback)) },
        orderByKey: () => window.rawRef(path), limitToFirst: () => window.rawRef(path),
        once: async () => {
          if (!as().read('/' + path.replace(/^\//, ''), { now: this.time }).allowed) throw denied(path)
          const value = this.value(path)
          return { val: () => value, exists: () => value !== null }
        },
        set: async value => commit(as().write('/' + path, plain(value), { now: this.time }), path),
        // 與 Firebase 相同：傳回 undefined 代表不寫入
        transaction: async update => {
          const value = update(this.value(path))
          if (value !== undefined) commit(as().write('/' + path, plain(value), { now: this.time }), path)
          return { committed: value !== undefined }
        },
        remove: async () => commit(as().write('/' + path, null, { now: this.time }), path),
        update: async values => commit(as().update('/' + path.replace(/^\//, ''), plain(values), { now: this.time }), path)
      })
    }
    window.window = window
    const context = vm.createContext(window)
    source.forEach(code => vm.runInContext(code, context))
    window.auth = window.teacherAuthManager
    // 實際程式以 REST 查詢單一班級，這裡改以同樣的讀取權限模擬
    window.classes = window.ClassRoomManager
    window.classes.checkClassExists = async code => (await window.rawRef(`registered_classes/${code}`).once('value')).exists()
    window.classes.getActiveClassCode = () => ''
    // 測試只驗證流程，降低運算次數以加快速度
    window.auth.derivePasswordHash = async (password, salt) => window.auth.sha256(password + Array.from(salt).join())
    return window
  }
}
