// 產生安全模式的新版資料庫規則：node scripts/build-secure-rules.mjs
// 目前保護老師密碼、老師登入、同學裝置登記、班級登記、同學資料與名冊、簽到與點數；其他資料依「安全模式修正清單」逐步加入。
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

// 任何一位已登入的老師；teacherId 為這台裝置登入的老師代號
const session = "root.child('teacher_sessions').child(auth.uid)"
const teacherId = `${session}.child('tid').val()`
const anyTeacher = `${signedIn} && ${session}.exists() && ${isTeacher('root', teacherId)}`
// 可管理的班級：自己的、尚未綁定老師的，或原老師已不存在的班級（與 canManageOwner 相同）
const managesOwner = owner => `(!${owner}.exists() || ${owner}.val() === '' || ${owner}.val() === ${teacherId} || !root.child('teacher_secrets').child(${owner}.val()).exists())`
const managesClass = `${anyTeacher} && ${managesOwner("root.child('registered_classes').child($code).child('ownerTeacherId')")}`

/**
 * 一間教室（班級或一次性課堂）的規則
 * room：教室在寫入前的資料；teacher：可管理這間教室的老師；strictName：登入時必須核對名冊的真實姓名
 */
const roomRules = ({ room, teacher, strictName }) => {
  const student = `${room}.child('quiz').child('students').child($uid)`
  const settings = `${room}.child('quiz').child('profileSettings')`
  const nameIndex = `${room}.child('quiz').child('studentNameIndex')`
  const isSelf = `${signedIn} && ${room}.child('device_links').child(auth.uid).child('uid').val() === $uid`
  const allowsOutside = `(${settings}.child('allowOutsideRoster').val() === true || (!${settings}.child('allowOutsideRoster').exists() && ${settings}.child('rosterEnabled').val() !== true))`
  const mustMatchName = strictName ? `(${strictName} && !${allowsOutside})` : 'false'
  // 未開放名單外加入時，不能自行建立新的同學資料
  const ownProfile = `${isSelf} && (${student}.exists() || ${allowsOutside})`
  const checkIn = `${room}.child('attendance').child('activeCheckIn')`
  const linkedUid = "newData.child('uid').val()"
  const isNewIdentity = `(!${room}.child('quiz').child('students').child(${linkedUid}).exists() && !${room}.child('student_real_names').child(${linkedUid}).exists())`
  const nameMatches = `(newData.child('nameKey').isString() && newData.child('nameKey').val().matches(/^[0-9a-f_]+$/) && ${nameIndex}.child(newData.child('nameKey').val()).child(${linkedUid}).exists())`
  return {
    // 裝置登記「這台裝置＝這位同學」：只能登記自己的裝置；需核對姓名的班級，姓名相符才能登記
    device_links: {
      '.read': teacher,
      '.write': teacher,
      $device: {
        '.read': `${signedIn} && auth.uid === $device`,
        '.write': `${signedIn} && auth.uid === $device`,
        '.validate': `$device === auth.uid && newData.child('uid').isString() && ${linkedUid}.length > 0 && ${linkedUid}.length <= 128 && !${linkedUid}.contains('/') && newData.child('at').val() === now && (!${mustMatchName} || data.child('uid').val() === ${linkedUid} || ${isNewIdentity} || ${nameMatches})`
      }
    },
    // 名冊：同學只能查詢自己輸入的座號或學號
    student_roster: {
      '.read': teacher,
      '.write': teacher,
      $number: { '.read': signedIn, label: { '.validate': 'false' } }
    },
    // 真實姓名：只有老師能讀；同學可填寫自己的，填過後需老師開放才能修改
    student_real_names: {
      '.read': teacher,
      '.write': teacher,
      $uid: {
        '.write': `${isSelf} && !${mustMatchName} && newData.isString() && (!data.exists() || data.val() === newData.val() || ${settings}.child('allowRealNameEdit').val() === true)`,
        '.validate': 'newData.isString() && newData.val().length > 0 && newData.val().length <= 100'
      }
    },
    // 出缺席：驗證碼與全班簽到記錄只有老師能讀；同學只能在簽到期間，以正確的驗證碼送出自己的一筆
    attendance: {
      '.read': teacher,
      '.write': teacher,
      activeCheckIn: {
        status: { '.read': signedIn, code: { '.validate': 'false' } },
        records: {
          $uid: {
            '.read': isSelf,
            '.write': `${isSelf} && !data.exists() && ${checkIn}.child('status').child('active').val() === true && newData.child('code').val() === ${checkIn}.child('code').val() && newData.child('sessionId').val() === ${checkIn}.child('sessionId').val() && newData.child('uid').val() === $uid && newData.child('time').val() === now && !newData.child('awarded').exists()`
          }
        }
      }
    },
    // 點數結算與分組（含小組點數）：限老師更改；結算記錄只有老師能讀
    points: { '.read': teacher, '.write': teacher },
    ...Object.fromEntries((strictName ? ['activeGroups', 'groupSets'] : ['groups']).map(path => [path, { '.read': signedIn, '.write': teacher }])),
    quiz: {
      '.read': teacher,
      students: {
        '.read': signedIn,
        '.write': teacher,
        $uid: {
          name: {
            '.write': `${ownProfile} && newData.isString() && newData.val().length > 0 && newData.val().length <= 60 && (${settings}.child('allowNicknameEdit').val() !== false || !data.exists() || data.val() === newData.val() || (${student}.child('rosterPending').val() === true && ${student}.child('nicknamePreset').val() !== true))`
          },
          avatar: { '.write': `${ownProfile} && (newData.isNumber() || (newData.isString() && newData.val().length <= 40))` },
          updatedAt: { '.write': `${ownProfile} && newData.isNumber()` },
          lastLoginAt: { '.write': `${ownProfile} && newData.isNumber()` },
          rosterPending: { '.write': `${ownProfile} && newData.val() === false` },
          deletedAt: { '.write': `${ownProfile} && !newData.exists() && !data.exists()` },
          // 備註改存 studentNotes，避免同學讀到
          note: { '.validate': 'false' }
        }
      },
      studentNotes: { '.read': teacher, '.write': teacher },
      studentNameIndex: {
        '.read': teacher,
        '.write': teacher,
        $nameKey: {
          '.read': signedIn,
          $uid: { '.write': `${isSelf} && !${mustMatchName} && newData.val() === true`, '.validate': 'newData.val() === true' }
        }
      },
      profileSettings: { '.read': signedIn, '.write': teacher },
      rosterResetAt: { '.read': signedIn, '.write': teacher },
      // 線上名單：代號以自己的裝置代號開頭才能寫入；歸零限老師
      presence: {
        '.read': signedIn,
        '.write': teacher,
        $session: { '.write': `${signedIn} && $session.beginsWith(auth.uid)` }
      },
      $node: { '.read': signedIn, '.write': signedIn }
    },
    $node: { '.read': signedIn, '.write': signedIn }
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
    // 班級登記：清單只有老師能讀，同學只能查詢自己輸入的代碼；尚未設定老師密碼時開放讀取，供首次設定沿用原老師代號
    registered_classes: {
      '.read': `(${anyTeacher}) || (${signedIn} && !root.child('teacher_secrets').exists())`,
      $code: {
        '.read': signedIn,
        '.write': `${anyTeacher} && ${managesOwner("data.child('ownerTeacherId')")} && (!newData.exists() || newData.child('ownerTeacherId').val() === ${teacherId} || (data.exists() && newData.child('ownerTeacherId').val() === data.child('ownerTeacherId').val()))`,
        '.validate': "newData.child('code').val() === $code"
      }
    },
    // 班級資料：整班讀取、搬移與刪除限所屬老師；班內各項資料依後續步驟逐一限制
    classes: {
      $code: {
        '.read': managesClass,
        '.write': managesClass,
        ...roomRules({ room: "root.child('classes').child($code)", teacher: managesClass, strictName: "root.child('registered_classes').child($code).child('requireRealName').val() === true" })
      }
    },
    // 一次性課堂：由任何一位已登入的老師管理
    ...roomRules({ room: 'root', teacher: anyTeacher })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../firebase-rules.secure.json', import.meta.url), JSON.stringify(secureRules, null, 2) + '\n')
  console.log('已產生 firebase-rules.secure.json')
}
