// 部署到 GitHub Pages：main 保留原始碼，gh-pages 放壓縮後的 js 與 css（檔名與路徑不變）。
// 用法：npm run deploy；只檢查壓縮結果、不推送：npm run deploy -- --check <輸出資料夾>
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { transform } from 'esbuild'

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()

const checkIndex = process.argv.indexOf('--check')
const checkOnly = checkIndex > 0
if (checkOnly && !process.argv[checkIndex + 1]) throw new Error('--check 後面請加上輸出資料夾')
if (!checkOnly) {
  if (git(['status', '--porcelain'])) throw new Error('還有未提交的修改，請先提交再部署')
  if (git(['rev-parse', 'HEAD']) !== git(['ls-remote', 'origin', 'refs/heads/main']).split(/\s/)[0]) {
    throw new Error('main 尚未推送，請先執行 git push origin main')
  }
}

const target = checkOnly ? resolve(process.argv[checkIndex + 1]) : join(mkdtempSync(join(tmpdir(), 'board-pages-')), 'site')
git(['worktree', 'add', '--detach', target, 'HEAD'])
try {
  let before = 0
  let after = 0
  for (const [folder, loader] of [['js', 'js'], ['css', 'css']]) {
    for (const name of readdirSync(join(target, folder)).filter(file => file.endsWith('.' + loader))) {
      const file = join(target, folder, name)
      const source = readFileSync(file, 'utf8')
      // 傳統腳本共用全域名稱；不指定 format，esbuild 就不會更動最外層的變數與函式名稱
      const { code } = await transform(source, { loader, minify: true, charset: 'utf8', legalComments: 'none', target: 'esnext' })
      writeFileSync(file, code)
      before += Buffer.byteLength(source)
      after += Buffer.byteLength(code)
    }
  }
  // 嵌入的白板頁以版本編號區分，避免瀏覽器沿用暫存的舊檔
  const indexFile = join(target, 'index.html')
  const indexSource = readFileSync(indexFile, 'utf8')
  if (indexSource.split('__BUILD__').length !== 3) throw new Error('index.html 找不到版本編號的位置，請檢查 __BUILD__')
  writeFileSync(indexFile, indexSource.replaceAll('__BUILD__', git(['rev-parse', '--short', 'HEAD'])))
  console.log(`壓縮完成：${Math.round(before / 1024)} KB → ${Math.round(after / 1024)} KB`)
  if (!checkOnly) {
    const source = git(['rev-parse', '--short', 'HEAD'])
    git(['add', '-A'], target)
    const author = ['-c', `user.name=${git(['log', '-1', '--format=%an'])}`, '-c', `user.email=${git(['log', '-1', '--format=%ae'])}`]
    git([...author, 'commit', '-qm', `部署 ${source}（js、css 已壓縮）`], target)
    git(['push', 'origin', 'HEAD:refs/heads/gh-pages', '--force'], target)
    console.log(`已推送到 gh-pages（來源 ${source}）`)
  }
} finally {
  if (!checkOnly) git(['worktree', 'remove', '--force', target])
}
if (checkOnly) console.log(`壓縮後的檔案在 ${target}，看完請執行 git worktree remove --force "${target}"`)
if (!checkOnly) rmSync(join(target, '..'), { recursive: true, force: true })
