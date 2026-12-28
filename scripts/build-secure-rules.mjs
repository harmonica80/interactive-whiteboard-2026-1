// 產生安全模式的新版資料庫規則：node scripts/build-secure-rules.mjs
// 目前保護老師密碼、老師登入、同學裝置登記、班級登記、同學資料與名冊、簽到與點數、提問分享與留言、選擇題與影片測驗、專注力與破冰活動、文字雲、同步簡報、互動白板、悄悄話、即時回饋與各項設定；沒有列出的資料一律限老師。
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
  // 這台裝置登記的同學，以及能否在這間教室發表內容
  const me = `${room}.child('device_links').child(auth.uid).child('uid')`
  const canPost = `${signedIn} && ${me}.isString() && (${room}.child('quiz').child('students').child(${me}.val()).exists() || ${allowsOutside})`
  const ownsItem = item => `${signedIn} && ${me}.isString() && ${item}.child('userId').val() === ${me}.val()`
  // 發表、修改與刪除自己的內容；資料夾與舊的累計按讚數限老師
  const ownItem = (fields, extra = '') => ({
    '.write': `(${canPost} && !data.exists() && newData.child('userId').val() === ${me}.val()${extra}) || (${ownsItem('data')} && !newData.exists())`,
    ...Object.fromEntries(fields.map(([field, valid]) => [field, { '.write': `${ownsItem('data.parent()')} && ${valid}` }]))
  })
  const editedAt = ['updatedAt', 'newData.val() === now']
  const sharedItems = (path, fields) => ({
    '.read': signedIn,
    '.write': teacher,
    $id: {
      ...ownItem([...fields, editedAt], " && !newData.child('folderId').exists() && !newData.child('reactions').exists() && !newData.child('reactedBy').exists()"),
      // 按讚：每人每種表情一次
      reactedBy: { $uid: { $type: { '.write': `${isSelf} && ${room}.child('${path}').child($id).exists() && $type.matches(/^(like|love|laugh|wow)$/) && (newData.val() === true || !newData.exists())` } } }
    }
  })
  const mediaFiles = path => ({
    '.read': teacher,
    '.write': teacher,
    $id: {
      '.read': signedIn,
      '.write': `(${canPost} && newData.isString() && !data.exists() && !${room}.child('${path}').child($id).exists()) || (${ownsItem(`${room}.child('${path}').child($id)`)} && !newData.exists())`
    }
  })
  const quizRoom = `${room}.child('quiz')`
  // 影片測驗：只能寫入目前進行中的場次
  const activeRound = `((${quizRoom}.child('videoQuizSession').child('answerRound').child('id').val() === $round && ${quizRoom}.child('videoQuizSession').child('status').val() !== 'idle') || (${quizRoom}.child('videoQuizSettings').child('mode').val() === 'self' && ${quizRoom}.child('videoQuizSettings').child('answerRound').child('id').val() === $round))`
  // 每題只能送出一次，老師開放「重播時重複作答」時才能改；逐欄開放，避免整筆覆寫
  const ownRun = active => {
    const own = `${isSelf} && ${active}`
    return { $uid: {
      '.read': isSelf,
      userId: { '.write': `${own} && newData.val() === $uid` },
      studentUid: { '.write': `${own} && newData.val() === $uid` },
      userName: { '.write': `${own} && newData.isString() && newData.val().length <= 60` },
      updatedAt: { '.write': `${own} && newData.isNumber()` },
      answers: { $question: { '.write': `${own} && newData.exists() && (!data.exists() || ${quizRoom}.child('videoQuizSession').child('allowRepeat').val() === true)` } }
    } }
  }
  const teacherPrivate = { '.read': teacher, '.write': teacher }
  const teacherOnly = { '.read': signedIn, '.write': teacher }
  // 破冰活動：開始、結束與判定限老師，同學只能寫入自己的結果
  const focus = `${quizRoom}.child('focusGame')`
  const buzzer = `${focus}.child('buzzerRound')`
  const playing = `(${focus}.child('status').val() === 'playing' || ${focus}.child('status').val() === 'countdown')`
  // 文字雲：每輪的送出編號 1、2、3… 不得超過次數上限（0 為不限）
  const wordCloud = `${quizRoom}.child('wordCloud').child('active')`
  const wordLimit = `${wordCloud}.child('limitPerStudent')`
  const slot = "newData.child('slot').val()"
  const slotAllowed = `((${wordLimit}.val() === 0 && ${slot}.matches(/^[1-9][0-9]{0,3}$/)) || (!${wordLimit}.exists() && ${slot} === '1') || (${wordLimit}.isNumber() && (${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `(${wordLimit}.val() >= ${n} && ${slot} === '${n}')`).join(' || ')} || (${wordLimit}.val() > 10 && ${slot}.matches(/^[1-9][0-9]$/)))))`
  // 同步簡報：同學在同步期間，或老師設定為非同步仍開放的頁面，才能寫入自己的作答
  const live = `${room}.child('presentation').child('live')`
  const canAnswerSlide = `!${room}.child('presentation').child('results').child($slide).exists() && ${room}.child('presentation').child('settings').child('studentCanUsePresentation').val() !== false && (${live}.child('isPresenting').val() === true || ${live}.child('asyncSlides').child($slide).val() === true)`
  const drawing = "newData.child('drawDataUrl')"
  // 互動白板：依老師的開關、個別鎖定與物件的作者判斷
  const board = `${room}.child('whiteboard_v2')`
  const boardSetting = (name, open) => `${board}.child('settings').child('${name}').val() ${open ? '!== false' : '=== true'}`
  const lockUntil = `${board}.child('lockedStudents').child(${me}.val()).child('until')`
  const boardUser = `${canPost} && !(${lockUntil}.isNumber() && (${lockUntil}.val() === -1 || ${lockUntil}.val() > now))`
  const canEditBoard = `${boardUser} && ${boardSetting('studentCanEdit', true)}`
  const managesPages = `${boardUser} && ${boardSetting('studentCanManagePages', false)}`
  // 刪頁與清空會移除內容，唯讀時不可
  const deletesPage = `${canEditBoard} && ${boardSetting('studentCanManagePages', false)}`
  const editsTemplate = `${board}.child('pages').child($page).child('template').child('editable').val() === true`
  const movesOthers = boardSetting('canMoveOthers', true)
  const same = field => `newData.child('${field}').val() === data.child('${field}').val()`
  const safeId = '$id.matches(/^[-A-Za-z0-9_]{1,60}$/)'
  const shortText = (field, max) => `newData.child('${field}').isString() && newData.child('${field}').val().length <= ${max}`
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
    // 提問、圖片、影片與留言：同學只能發表，並修改或刪除自己的內容
    questions: sharedItems('questions', [['text', 'newData.isString()'], ['attachments', 'true']]),
    images: sharedItems('images', [['filename', 'newData.isString()']]),
    videos: sharedItems('videos', [['filename', 'newData.isString()']]),
    image_blobs: mediaFiles('images'),
    video_blobs: mediaFiles('videos'),
    attachments: { '.read': teacher, '.write': teacher, $id: { '.read': signedIn, ...ownItem([]) } },
    comments: { ...teacherOnly, $kind: { $item: { '.indexOn': ['timestamp'], $id: ownItem([['text', 'newData.isString()'], editedAt], " && newData.child('timestamp').val() === now") } } },
    teacherShares: teacherOnly,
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
    ...Object.fromEntries((strictName ? ['activeGroups', 'groupSets'] : ['groups']).map(path => [path, teacherOnly])),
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
      ...Object.fromEntries(['questionFolders', 'imageFolders', 'videoFolders', 'teacherShareFolders'].map(path => [path, teacherOnly])),
      // 選擇題：正確答案、題庫與全班作答只有老師能讀；同學每題只能作答一次
      ...Object.fromEntries(['current', 'stats', 'videoQuizSession', 'videoQuizSettings', 'videoQuizzes', 'videoQuizCustomSets', 'videoQuizStats'].map(path => [path, teacherOnly])),
      ...Object.fromEntries(['answerKey', 'history', 'questionBank', 'videoQuizLastRound'].map(path => [path, teacherPrivate])),
      answers: { ...teacherPrivate, $uid: { '.read': isSelf, '.write': `${isSelf} && !data.exists() && newData.exists() && ${quizRoom}.child('current').child('active').val() === true` } },
      videoQuizRuns: { ...teacherPrivate, $quiz: { $round: ownRun(activeRound) } },
      videoQuizAnswers: { ...teacherPrivate, ...ownRun(`${quizRoom}.child('videoQuizSession').child('status').val() !== 'idle'`) },
      focusAnswerKey: teacherPrivate,
      focusGame: {
        ...teacherOnly,
        // 成績送出後不能修改或刪除
        results: { $uid: { '.write': `${isSelf} && !data.exists() && newData.exists() && ${playing}` } },
        buzzerRound: {
          // 搶答：播放中且尚無人搶到時才能登記，先寫入者取得作答權
          buzzedUser: { '.write': `${signedIn} && ${me}.isString() && !data.exists() && newData.child('uid').val() === ${me}.val() && ${buzzer}.child('status').val() === 'playing' && !${buzzer}.child('eliminatedUsers').child(${me}.val()).exists()` },
          answer: { '.write': `${signedIn} && !data.exists() && newData.isNumber() && ${buzzer}.child('buzzedUser').child('uid').val() === ${me}.val() && (${buzzer}.child('status').val() === 'playing' || ${buzzer}.child('status').val() === 'buzzed')` }
        }
      },
      buzzGame: { ...teacherOnly, results: { $uid: { '.write': `${isSelf} && !data.exists() && newData.exists() && (${quizRoom}.child('buzzGame').child('status').val() === 'playing' || ${quizRoom}.child('buzzGame').child('status').val() === 'countdown')` } } },
      // 左右為難：只能寫自己的選擇並改選一次；人數由老師的裝置統計
      dilemmaVotes: {
        ...teacherPrivate,
        $session: {
          $question: {
            counts: { '.read': signedIn },
            votes: {
              $uid: {
                '.read': isSelf,
                '.write': `${isSelf} && (newData.child('choice').val() === 'yes' || newData.child('choice').val() === 'no') && ((!data.exists() && newData.child('changes').val() === 0) || (data.child('changes').val() === 0 && newData.child('changes').val() === 1)) && ${focus}.child('sessionId').val() === $session && ${focus}.child('questionKey').val() === $question && ${focus}.child('revealed').val() !== true && ${playing}`
              }
            }
          }
        }
      },
      // 文字雲：同學每次送出占用一個編號，依老師設定的次數限制；送出後不能修改或刪除
      wordCloud: {
        '.write': teacher,
        active: { '.read': signedIn },
        focusWords: { '.read': signedIn },
        hiddenWords: { '.read': signedIn },
        history: { '.read': teacher },
        questionBank: { '.read': teacher },
        submissions: {
          '.read': signedIn,
          $id: {
            '.write': `${canPost} && !data.exists() && newData.child('userId').val() === ${me}.val() && newData.child('timestamp').val() === now && ${wordCloud}.child('active').val() === true && ${wordCloud}.child('accepting').val() !== false && newData.child('roundId').isString() && newData.child('roundId').val() === ${wordCloud}.child('roundId').val() && newData.child('slot').isString() && $id === ${me}.val() + '_' + newData.child('roundId').val() + '_' + newData.child('slot').val() && ${slotAllowed} && newData.child('word').isString() && newData.child('word').val().length >= 1 && newData.child('word').val().length <= 15 && newData.child('user').isString() && newData.child('user').val().length <= 40`
          }
        }
      },
      // 線上名單：代號以自己的裝置代號開頭才能寫入；歸零限老師
      presence: {
        '.read': signedIn,
        '.write': teacher,
        $session: { '.write': `${signedIn} && $session.beginsWith(auth.uid)` }
      },
      // 計時器、抽籤、影片廣播、自訂頭像與重設通知
      ...Object.fromEntries(['timer', 'luckyWheel', 'broadcastVideo', 'customAvatars', 'resetTimestamp'].map(path => [path, teacherOnly])),
      // 悄悄話：同學只能送出，內容只有老師能讀
      whispers: {
        ...teacherPrivate,
        items: { $id: { '.write': `${canPost} && !data.exists() && ${safeId} && newData.child('id').val() === $id && newData.child('uid').val() === ${me}.val() && newData.child('createdAt').val() === now && newData.child('read').val() === false && ${shortText('content', 500)} && ${shortText('name', 60)}` } }
      },
      // 即時回饋：只能新增自己的，並由送出的人收回
      liveReactions: {
        ...teacherOnly,
        $id: { '.write': `(${canPost} && !data.exists() && ${safeId} && newData.child('uid').val() === ${me}.val() && newData.child('timestamp').val() === now && ${room}.child('settings').child('liveReactions').child('enabled').val() !== false && ${shortText('emoji', 16)} && ${shortText('userName', 60)} && ${shortText('floatBadge', 24)}) || (${signedIn} && data.child('uid').val() === ${me}.val() && !newData.exists())` }
      }
    },
    // 互動白板：開關、鎖定、召集、筆跡預覽與結束白板限老師
    whiteboard_v2: {
      '.read': signedIn,
      '.write': teacher,
      // 線上名單：只能寫自己的，且不能自稱老師（同學的畫面會跟隨老師所在的頁面）
      presence: { $key: { '.write': `${signedIn} && (($key === 'u_' + ${me}.val() && (!newData.exists() || newData.child('role').val() === 'student')) || (!newData.exists() && data.child('role').val() === 'student' && data.child('device').val() === auth.uid))` } },
      canvases: { '.write': `${managesPages} && newData.exists()` },
      pages: {
        $page: {
          '.write': `${deletesPage} && !newData.exists()`,
          template: { '.write': `${managesPages} && newData.child('editable').val() !== true` },
          objects: {
            '.write': `${deletesPage} && !newData.exists()`,
            $id: {
              '.write': [
                // 清空時其中的物件可能剛被別人刪除
                `(${signedIn} && !data.exists() && !newData.exists())`,
                // 新增自己的物件；還原時可放回別人的物件，並記下放回的人
                `(${canEditBoard} && !data.exists() && newData.child('id').val() === $id && !newData.child('tpl').exists() && (newData.child('authorId').val() === ${me}.val() || (${movesOthers} && newData.child('restoredBy').val() === ${me}.val())))`,
                // 修改或刪除一般物件，作者不能更改
                `(${canEditBoard} && data.exists() && !data.child('tpl').exists() && (((${movesOthers} || data.child('authorId').val() === ${me}.val()) && (!newData.exists() || (${same('id')} && ${same('authorId')} && !newData.child('tpl').exists()))) || (${boardSetting('studentCanManagePages', false)} && !newData.exists())))`,
                // 範本物件：老師開放修改，或由可管頁面的同學套用與移除
                `(${canEditBoard} && ${editsTemplate} && (data.child('tpl').exists() || !data.exists()) && (!newData.exists() || (newData.child('tpl').exists() && newData.child('id').val() === $id)))`,
                `(${managesPages} && ((!data.exists() && newData.child('tpl').exists() && newData.child('id').val() === $id) || (data.child('tpl').exists() && !newData.exists())))`
              ].join(' || ')
            }
          }
        }
      }
    },
    whiteboard: teacherOnly,
    // 顯示設定、常見問題、音效、按鈕位置、功能模組與切換分頁廣播限老師
    ...Object.fromEntries(['settings', 'classroom', 'floatingButtonPosition', 'whiteboardFeatures'].map(path => [path, teacherOnly])),
    // 即時回饋次數：每次只能替自己加 1
    student_reaction_counts: {
      ...teacherPrivate,
      $uid: {
        count: { '.write': `${isSelf} && ((!data.exists() && newData.val() === 1) || (data.isNumber() && newData.val() === data.val() + 1))` },
        updatedAt: { '.write': `${isSelf} && newData.val() === now` }
      }
    },
    whiteboard_archives: teacherPrivate,
    whiteboard_archive_data: teacherPrivate,
    // 同步簡報：換頁、標註、雷射指標與投影片限老師；作答只有老師與本人能讀取；公佈統計後該頁停止作答
    presentation: {
      '.read': teacher,
      '.write': teacher,
      ...Object.fromEntries(['settings', 'live', 'slideOrder', 'slides', 'laser', 'annotations', 'results'].map(name => [name, { '.read': signedIn }])),
      submissions: {
        $slide: {
          $uid: {
            '.read': isSelf,
            '.write': `${isSelf} && ${canPost} && ${canAnswerSlide} && newData.child('timestamp').val() === now && newData.child('userName').isString() && newData.child('userName').val().length <= 40 && newData.child('answers').exists() && (!${drawing}.exists() || (${drawing}.isString() && ${drawing}.val().length < 5000000 && ${drawing}.val().beginsWith('data:image/')))`
          }
        }
      }
    },
    // 簡報暫存（含正解）與雲端教材限老師
    presentation_draft: teacherPrivate,
    presentation_materials: teacherPrivate,
    presentation_material_data: teacherPrivate,
    // 其他沒有列出的資料一律限老師
    $node: teacherPrivate
  }
}

// 上層已允許老師讀寫，Firebase 的權限會往下延伸，內層相同的條件可省略以縮小規則
const withoutRepeated = (node, inherited) => Object.fromEntries(Object.entries(node)
  .filter(([key, value]) => !(['.read', '.write'].includes(key) && value === inherited))
  .map(([key, value]) => [key, value && typeof value === 'object' && !Array.isArray(value) ? withoutRepeated(value, inherited) : value]))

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
        ...withoutRepeated(roomRules({ room: "root.child('classes').child($code)", teacher: managesClass, strictName: "root.child('registered_classes').child($code).child('requireRealName').val() === true" }), managesClass)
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
