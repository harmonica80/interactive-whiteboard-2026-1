// 所有功能都必須透過 app.getUserId() 取得同一個同學代號
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const dir = new URL('../js/', import.meta.url)
const sources = readdirSync(dir).filter(name => name.endsWith('.js')).map(name => [name, readFileSync(new URL(name, dir), 'utf8')])

test('不再使用 guest 共用代號，也不各自產生測驗代號', () => {
  for (const [name, code] of sources) {
    assert.ok(!/\|\| 'guest'/.test(code), `${name} 仍使用 guest`)
    assert.ok(!/getItem\('quiz_user_id'\)/.test(code), `${name} 仍讀取 quiz_user_id`)
  }
})
