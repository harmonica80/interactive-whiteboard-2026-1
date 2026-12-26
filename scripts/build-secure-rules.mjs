// 產生安全模式的新版資料庫規則：node scripts/build-secure-rules.mjs
// 目前保護老師密碼、老師登入與同學裝置登記；其他資料依「安全模式修正清單」逐步加入。
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const SESSION_HOURS = 12
const signedIn = 'auth != null'
// base 為資料庫根節點：root 是寫入前的資料，newData.parent()... 是寫入後的資料
const isTeacher = (base, teacherId) => [
  signedIn,
  `${base}.child('teacher_sessions').child(auth.uid).child('tid').val() === ${teacherId}`,
  `${base}.child('teacher_sessions').child(auth.uid).child('proof').val() === ${base}.child('teacher_secrets').child(${teacherId}).val()`,
  `${base}.child('teacher_sessions').child(auth.uid).child('at').val() > now - ${SESSION_HOURS * 60 * 60 * 1000}`
].join(' && ')

// 裝置登記「這台裝置＝這位同學」：只能登記自己的裝置，時間以伺服器為準
const deviceLinks = {
  $device: {
    '.validate': "$device === auth.uid && newData.child('uid').isString() && newData.child('uid').val().length > 0 && newData.child('uid').val().length <= 128 && newData.child('at').val() === now"
  }
}

export const secureRules = {
  rules: {
    // 密碼證明：任何人都不能讀；第一位老師建立後，只有本人能更改
    teacher_secrets: {
      $teacherId: {
        '.write': `${signedIn} && newData.exists() && ((${isTeacher('root', '$teacherId')}) || !root.child('teacher_secrets').exists())`,
        '.validate': 'newData.isString() && newData.val().length === 64'
      }
    },
    // 老師裝置登記：只能登記自己的裝置，而且密碼證明必須相符
    teacher_sessions: {
      $uid: {
        '.read': `${signedIn} && auth.uid === $uid`,
        '.write': `${signedIn} && auth.uid === $uid`,
        '.validate': "newData.child('tid').isString() && newData.child('proof').isString() && newData.child('at').val() === now && newData.child('proof').val() === newData.parent().parent().child('teacher_secrets').child(newData.child('tid').val()).val()"
      }
    },
    // 老師公開資料：姓名、密碼提示與計時器常用時間
    teachers: {
      '.read': signedIn,
      $teacherId: {
        '.write': isTeacher('newData.parent().parent()', '$teacherId'),
        passwordHash: { '.validate': 'false' }
      }
    },
    classes: {
      '.read': signedIn,
      '.write': signedIn,
      $code: { device_links: deviceLinks }
    },
    device_links: { '.read': signedIn, '.write': signedIn, ...deviceLinks },
    $node: { '.read': signedIn, '.write': signedIn }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../firebase-rules.secure.json', import.meta.url), JSON.stringify(secureRules, null, 2) + '\n')
  console.log('已產生 firebase-rules.secure.json')
}
