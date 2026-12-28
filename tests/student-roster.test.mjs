import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const end = source.indexOf('\n}\n') + 3;
const App = new Function('return ' + source.slice(source.indexOf('class App {'), end))();
function fixture() {
  const data = {}, writes = [], reads = [], local = new Map(), fields = {};
  for (const id of ['studentNumberRow','studentNumberInput','inputStudentModalName','studentRealNameRow','studentRealNameInput','studentNameModalError','studentRosterLookupStatus','allowStudentNicknameEdit','allowStudentRealNameEdit','allowOutsideRoster','importAllowStudentNicknameEdit','importAllowStudentRealNameEdit','importAllowOutsideRoster','studentRosterImportSettingsError','saveStudentRosterImportSettingsBtn','studentNameLogoutBtn','studentNameEditRestrictions','studentNameSaveLabel']) fields[id] = {value:'', style:{}, focus(){}};
  globalThis.document = {getElementById:id=>fields[id] || null};
  globalThis.window = {currentClassCode:'CLASS',boardStorage:{local:{getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)}}};
  let next = 0, failWrite = false;
  const get = path => path.split('/').filter(Boolean).reduce((o,k)=>o?.[k],data) ?? null;
  const put = (path,v) => { const parts=path.split('/').filter(Boolean); let node=data; for(const part of parts.slice(0,-1)) node=node[part] ||= {}; node[parts.at(-1)]=v; };
  const ref = (path='') => ({child:k=>ref([path,k].filter(Boolean).join('/')),push:()=>({key:'new'+(++next)}),once:async()=>{reads.push(path);return {val:()=>get(path),exists:()=>get(path)!==null}},set:async v=>{if(failWrite)throw Error('離線');put(path,v)},update:async updates=>{if(failWrite)throw Error('離線');writes.push({path,updates});for(const [k,v] of Object.entries(updates))put([path,k].filter(Boolean).join('/'),v)}});
  globalThis.db = {ref};
  const app=Object.create(App.prototype);
  Object.assign(app,{isAdmin:false,registeredStudents:{},getUserId:()=>local.get('user_id')||'old',getCurrentUserAvatar:()=>3,setCurrentUserAvatar(){},showNotification(title,message){this.notice={title,message}},loadClassRealNames:async()=>{},chooseStudentRosterDuplicates:async rows=>rows,chooseStudentRosterImportMode:async()=> 'append',refreshAdminStudentsList:async()=>{},getCurrentUserName:()=> '老師',getTakenStudentNames:async()=>new Set(),closeStudentNameModal(){this.closed=true},setUserName(name){this.savedName=name}});
  return {app,fields,data,put,get,local,reads,writes,fail:()=>{failWrite=true}};
}
test('CSV 支援 BOM、前導零、引號與換行，拒絕重複及缺漏',()=>{
  const {app}=fixture();
  const rows=app.parseStudentRosterCsv('\uFEFF座號(或學號),真實姓名(或備註)\r\n01,"王小明,班長"\r\nS002,"陳同學\n備註"\r\n');
  assert.equal(rows[0].studentNumber,'01');assert.equal(rows[0].label,'王小明,班長');assert.equal(rows[1].label,'陳同學\n備註');
  for(const csv of ['座號,真實姓名\n01,甲\n０１,乙','座號,真實姓名\n01,','座號,真實姓名\n01,"甲','姓名,備註\n甲,乙'])assert.throws(()=>app.parseStudentRosterCsv(csv));
});
test('匯入建立待登入名冊，再次匯入保留 UID、點數與歷程',async()=>{
 const f=fixture();f.app.isAdmin=true;
 const key=f.app.studentRosterKey('01');f.put('student_roster/'+key,{uid:'u1',studentNumber:'01',label:'甲'});f.put('quiz/students/u1',{name:'小明',points:22,pointsLog:{a:1},lastLoginAt:123});
 const input={files:[{size:40,text:async()=> '座號,真實姓名\n01,王小明\n02,林小華'}],value:'file'};
 await f.app.importStudentRosterCsv(input);
 assert.equal(f.get('quiz/students/u1/points'),22);assert.deepEqual(f.get('quiz/students/u1/pointsLog'),{a:1});assert.equal(f.get('quiz/students/u1/name'),'小明');assert.equal(f.get('quiz/students/u1/lastLoginAt'),123);
 assert.equal(f.get('quiz/students/new1/rosterPending'),true);assert.equal(f.get('quiz/students/new1/lastLoginAt'),null);assert.equal(f.get('quiz/profileSettings/rosterEnabled'),true);assert.equal(f.get('student_real_names/u1'),'王小明');assert.equal(input.value,'');
});
test('不完整 CSV 整批拒絕且學生不能匯入或修改設定',async()=>{
 const f=fixture();const input={files:[{size:40,text:async()=> '座號,真實姓名\n01,王小明\n01,林小華'}],value:'file'};
 f.app.isAdmin=true;await f.app.importStudentRosterCsv(input);assert.equal(f.writes.length,0);assert.equal(f.app.notice.title,'匯入失敗');
 f.app.isAdmin=false;await f.app.importStudentRosterCsv(input);await f.app.saveStudentProfileSettings({id:'allowStudentNicknameEdit',checked:false});assert.equal(f.writes.length,0);
});
function roster(f,settings={}) {
 f.app.studentProfileSettings={rosterEnabled:true,...settings};const key=f.app.studentRosterKey('01');
 f.put('student_roster/'+key,{uid:'u1',studentNumber:'01',label:'王小明'});f.put('quiz/students/u1',{name:'原暱稱',studentNumber:'01',points:9,avatar:2});f.put('student_real_names/u1','王小明');f.fields.studentNumberInput.value='01';f.fields.inputStudentModalName.value='新暱稱';
}
test('座號登入承接同一 UID，鎖定姓名與真實姓名並保留點數',async()=>{
 const f=fixture();roster(f,{allowNicknameEdit:false,allowRealNameEdit:false});f.fields.studentRealNameInput.value='偽造修改';
 await f.app.saveRosterStudentLogin();assert.equal(f.local.get('user_id'),'u1');assert.equal(f.get('quiz/students/u1/name'),'原暱稱');assert.equal(f.get('student_real_names/u1'),'王小明');assert.equal(f.get('quiz/students/u1/points'),9);assert.equal(f.app.closed,true);assert.equal(f.fields.inputStudentModalName.readOnly,true);
 assert(!f.reads.includes('student_roster'));assert(!f.reads.includes('student_real_names'));
});
test('允許修改時可更新暱稱與真實姓名',async()=>{
 const f=fixture();roster(f,{allowRealNameEdit:true,allowOutsideRoster:true});f.app.classRequiresRealName=true;await f.app.lookupStudentRoster();f.fields.studentRealNameInput.value='王大明';await f.app.saveRosterStudentLogin();assert.equal(f.get('quiz/students/u1/name'),'新暱稱');assert.equal(f.get('student_real_names/u1'),'王大明');
});
test('查無座號不建立帳號，寫入失敗不切換本機 UID',async()=>{
 const f=fixture();roster(f);f.fields.studentNumberInput.value='99';await f.app.saveRosterStudentLogin();assert.equal(f.writes.length,0);assert.equal(f.local.get('user_id'),undefined);
 f.fields.studentNumberInput.value='01';f.fail();await assert.rejects(()=>f.app.saveRosterStudentLogin());assert.equal(f.local.get('user_id'),undefined);
});
test('普通非匯入學生的真實姓名禁止修改時以雲端為準',async()=>{
 const f=fixture();f.app.classRequiresRealName=true;f.app.studentProfileSettings={allowRealNameEdit:false};f.put('student_real_names/old','原姓名');f.fields.studentRealNameInput.value='新姓名';assert.equal(await f.app.saveRequiredRealName('old'),true);assert.equal(f.get('student_real_names/old'),'原姓名');
});
test('非名冊班級保留原本登入流程，設定讀取失敗不送出',async()=>{
 const f=fixture();let called=0;f.app.loadStudentProfileSettings=async()=>{f.app.studentProfileSettings={}};f.app.saveStudentNameWithoutRoster=async()=>called++;
 await f.app.saveStudentNameFromModal();assert.equal(called,1);f.app.loadStudentProfileSettings=async()=>{throw Error('連線失敗')};await f.app.saveStudentNameFromModal();assert.equal(called,1);assert.equal(f.app._savingRosterLogin,false);
});
test('帳號整併會更新座號對應，拒絕整併不同座號',async()=>{
 const f=fixture();f.app.isAdmin=true;roster(f);const updates=await f.app.getRosterMergeUpdates('existing',['u1']);assert.equal(updates['student_roster/'+f.app.studentRosterKey('01')+'/uid'],'existing');assert.equal(updates['quiz/students/existing/studentNumber'],'01');assert.equal(updates['student_real_names/existing'],'王小明');
 f.put('student_roster/'+f.app.studentRosterKey('02'),{uid:'u2',studentNumber:'02',label:'乙'});await assert.rejects(()=>f.app.getRosterMergeUpdates('u2',['u1']));
});
test('教師儲存設定失敗會恢復原核選狀態',async()=>{
 const f=fixture();f.app.isAdmin=true;const field={id:'allowStudentNicknameEdit',checked:false};f.fail();await f.app.saveStudentProfileSettings(field);assert.equal(field.checked,true);assert.equal(field.disabled,false);assert.equal(f.app.notice.title,'儲存失敗');
});
test('覆蓋清除學生與參與歷程，保留教師教材及題庫',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app.chooseStudentRosterImportMode=async()=> 'replace';
 f.put('quiz/students/s1',{name:'甲',points:88});f.put('quiz/students/old',{name:'老師',points:10});f.put('student_real_names/s1','甲');f.put('student_roster/oldkey',{uid:'s1'});
 f.put('questions/studentQ',{userId:'s1',text:'學生提問'});f.put('questions/teacherQ',{userId:'old',text:'老師題目',comments:{c1:{userId:'s1',text:'答覆'}},likes:{s1:true}});
 f.put('images/studentImg',{userId:'s1',url:'image'});f.put('images/teacherImg',{userId:'old',url:'teacher image'});
 f.put('quiz/answers/a1',{userId:'s1'});f.put('quiz/history/h1',{title:'題庫'});f.put('presentation/slides/slide1',{image:'教材'});f.put('presentation/submissions/slide1/s1',{answers:['作答']});
 f.put('quiz/wordCloud/history/h1',{title:'保留題目',savedSubmissions:{s1:{word:'學生詞彙'}},savedWords:[{word:'學生詞彙'}],totalSubmissions:1});
 f.put('settings/system',{theme:'pink'});f.put('student_reaction_counts/s1',{count:9});
 await f.app.importStudentRosterCsv({files:[{size:20,text:async()=> '座號,真實姓名\n01,王小明'}],value:'file'});
 assert.equal(f.get('quiz/students/s1'),null);assert.equal(f.get('quiz/students/old'),null);assert.equal(f.get('student_real_names/s1'),null);assert.equal(f.get('student_roster/oldkey'),null);
 assert.equal(f.get('quiz/students/new1/rosterPending'),true);assert.equal(f.get('quiz/answers'),null);assert.equal(f.get('presentation/submissions'),null);assert.equal(f.get('questions/studentQ'),null);assert.equal(f.get('images/studentImg'),null);
 assert.equal(f.get('questions/teacherQ/text'),'老師題目');assert.equal(f.get('questions/teacherQ/comments'),null);assert.equal(f.get('images/teacherImg/url'),'teacher image');assert.equal(f.get('quiz/history/h1/title'),'題庫');assert.equal(f.get('presentation/slides/slide1/image'),'教材');assert.equal(f.get('settings/system/theme'),'pink');
 assert.equal(f.get('quiz/wordCloud/history/h1/savedSubmissions'),null);assert.equal(f.get('quiz/wordCloud/history/h1/title'),'保留題目');assert(f.get('quiz/rosterResetAt'));
 // 所有清理與新名冊同一批寫入，沒有父子路徑衝突。
 assert.equal(f.writes.length,1);const keys=Object.keys(f.writes[0].updates);assert(!keys.some(a=>keys.some(b=>a!==b&&b.startsWith(a+'/'))));
});
test('取消匯入不讀取或更動現有名單',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app.chooseStudentRosterImportMode=async()=>null;f.put('quiz/students/u1',{points:10});const input={files:[{size:20,text:async()=> '座號,真實姓名\n01,王小明'}],value:'file'};await f.app.importStudentRosterCsv(input);assert.equal(f.reads.length,0);assert.equal(f.writes.length,0);assert.equal(f.get('quiz/students/u1/points'),10);assert.equal(f.app._importingRoster,false);assert.equal(input.value,'');
});
test('覆蓋寫入失敗時保留原名冊與歷程，不先清空',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app.chooseStudentRosterImportMode=async()=> 'replace';f.put('quiz/students/u1',{points:10});f.put('quiz/answers/a1',{answer:'A'});f.fail();await f.app.importStudentRosterCsv({files:[{size:20,text:async()=> '座號,真實姓名\n01,王小明'}],value:'file'});assert.equal(f.get('quiz/students/u1/points'),10);assert.equal(f.get('quiz/answers/a1/answer'),'A');assert.equal(f.app.notice.title,'匯入失敗');
});
test('名單外加入的預設與教師設定儲存',async()=>{
 const f=fixture();assert.equal(f.app.allowsOutsideStudentRoster(),true);f.app.studentProfileSettings={rosterEnabled:true};assert.equal(f.app.allowsOutsideStudentRoster(),false);f.app.isAdmin=true;await f.app.saveStudentProfileSettings({id:'allowOutsideRoster',checked:true});assert.equal(f.get('quiz/profileSettings/allowOutsideRoster'),true);assert.equal(f.app.allowsOutsideStudentRoster(),true);
});
test('關閉名單外加入會拒絕新姓名，既有姓名可以通過',async()=>{
 const f=fixture();f.app.studentProfileSettings={allowOutsideRoster:false};f.fields.inputStudentModalName.value='新同學';assert.equal(await f.app.validateStudentRosterAdmission(),false);assert.equal(f.writes.length,0);f.app.registeredStudents={u1:{name:'王小明'}};f.fields.inputStudentModalName.value=' 王小明 ';assert.equal(await f.app.validateStudentRosterAdmission(),true);assert.equal(f.fields.inputStudentModalName.value,'王小明');
});
test('開放名單外加入時可留空座號；既有名冊姓名自動對應座號',async()=>{
 const f=fixture();f.app.studentProfileSettings={rosterEnabled:true,allowOutsideRoster:true};f.fields.inputStudentModalName.value='新同學';assert.equal(await f.app.validateStudentRosterAdmission(),true);assert.equal(f.fields.studentNumberInput.value,'');f.app.registeredStudents={u1:{name:'小明',studentNumber:'01'}};f.fields.inputStudentModalName.value='小明';assert.equal(await f.app.validateStudentRosterAdmission(),true);assert.equal(f.fields.studentNumberInput.value,'01');
});
test('多位同名學生必須用座號識別，輸入姓名不會任意選取帳號',async()=>{
 const f=fixture();f.app.studentProfileSettings={rosterEnabled:true,allowOutsideRoster:true};f.app.registeredStudents={a:{name:'小明',studentNumber:'01'},b:{name:'小明',studentNumber:'02'}};f.fields.inputStudentModalName.value='小明';assert.equal(await f.app.validateStudentRosterAdmission(),false);assert.equal(f.local.get('user_id'),undefined);f.fields.inputStudentModalName.value='02';assert.equal(await f.app.validateStudentRosterAdmission(),true);
});
test('CSV 選填暱稱與重複項目比對，同座號也列入確認',()=>{
 const f=fixture();const rows=f.app.parseStudentRosterCsv('座號,真實姓名,姓名或暱稱（選填）\n01,甲,同名\n02,乙,同名\n03,丙,獨特');assert.equal(rows[0].nickname,'同名');assert.deepEqual(f.app.findStudentRosterDuplicates(rows,{},{}).map(d=>d.index),[0,1]);const only=[rows[2]];assert.equal(f.app.findStudentRosterDuplicates(only,{old:{name:'獨特'}},{}).length,1);assert.equal(f.app.findStudentRosterDuplicates(only,{old:{name:'獨特',studentNumber:'03'}},{[only[0].key]:{uid:'old',label:'丙'}}).length,1);
});
test('教師勾選的重複項目才會匯入，同名核准只對指定名稱生效',async()=>{
 const f=fixture();f.app.isAdmin=true;f.put('quiz/students/old',{name:'小明',points:12});let conflict=[];f.app.chooseStudentRosterDuplicates=async(rows,students,roster)=>{conflict=f.app.findStudentRosterDuplicates(rows,students,roster);return rows.filter((row,i)=>i!==0).map(row=>({...row,approvedDuplicate:true}))};await f.app.importStudentRosterCsv({files:[{size:20,text:async()=> '座號,真實姓名,姓名或暱稱\n01,甲,小明\n02,乙,小明'}],value:'file'});assert.equal(conflict.length,2);assert.equal(f.get('student_roster/'+f.app.studentRosterKey('01')),null);assert.equal(f.get('quiz/students/new1/name'),'小明');assert.equal(f.get('quiz/students/new1/approvedDuplicateName'),'小明');assert.equal(f.get('quiz/students/old/points'),12);
});
test('全部重複項目未勾選時，覆蓋模式仍不會清除舊名單',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app.chooseStudentRosterImportMode=async()=> 'replace';f.app.chooseStudentRosterDuplicates=async()=>[];f.put('quiz/students/old',{points:10});await f.app.importStudentRosterCsv({files:[{size:20,text:async()=> '座號,真實姓名\n01,甲'}],value:'file'});assert.equal(f.get('quiz/students/old/points'),10);assert.equal(f.writes.length,0);
});
test('實際送出會重讀名單外設定並擋下未登記者',async()=>{
 const f=fixture();f.put('quiz/profileSettings',{allowOutsideRoster:false});f.fields.inputStudentModalName.value='新同學';await f.app.saveStudentNameFromModal();assert.equal(f.app.savedName,undefined);assert.equal(f.writes.length,0);assert(f.fields.studentNameModalError.textContent.includes('只允許名單內'));
});
test('同名核准僅允許老師核選的名稱，不可任意改成其他同學姓名',async()=>{
 const f=fixture();roster(f);f.put('quiz/students/u1/approvedDuplicateName','核准同名');f.fields.inputStudentModalName.value='另一位同學';f.app.getTakenStudentNames=async()=>new Set(['另一位同學','核准同名']);await f.app.saveRosterStudentLogin();assert.equal(f.writes.length,0);f.fields.inputStudentModalName.value='核准同名';await f.app.saveRosterStudentLogin();assert.equal(f.get('quiz/students/u1/name'),'核准同名');
});
test('關閉名單外加入仍允許既有同學依姓名修改權限更名',async()=>{
 const f=fixture();f.app.studentProfileSettings={allowOutsideRoster:false,allowNicknameEdit:true};f.app._studentOwnProfile={name:'原暱稱'};f.app.registeredStudents={old:{name:'原暱稱'}};f.fields.inputStudentModalName.value='新暱稱';assert.equal(await f.app.validateStudentRosterAdmission(),true);
});
test('老師預先匯入的暱稱在關閉修改時，首次登入也不能變更',async()=>{
 const f=fixture();f.app.studentProfileSettings={rosterEnabled:true,allowNicknameEdit:false};f.app.syncStudentProfileFields({name:'老師指定名',studentNumber:'01',rosterPending:true,nicknamePreset:true},'王小明');assert.equal(f.fields.inputStudentModalName.readOnly,true);assert.equal(f.fields.inputStudentModalName.value,'老師指定名');
});
test('單一登入欄位可用座號或匯入姓名對應原帳號，不把座號改成暱稱',async()=>{
 const f=fixture();roster(f);f.put('quiz/students/u1/note','王小明');f.app.registeredStudents={u1:{name:'原暱稱',studentNumber:'01',note:'王小明'}};f.put('quiz/profileSettings',{rosterEnabled:true,allowOutsideRoster:false});f.fields.studentNumberInput.value='';f.fields.inputStudentModalName.value='01';await f.app.saveStudentNameFromModal();assert.equal(f.local.get('user_id'),'u1');assert.equal(f.get('quiz/students/u1/name'),'原暱稱');assert.equal(f.fields.inputStudentModalName.value,'原暱稱');
 f.fields.inputStudentModalName.value='王小明';assert.equal(await f.app.validateStudentRosterAdmission(),true);assert.equal(f.fields.studentNumberInput.value,'01');
});
test('單一欄位優先比對座號，不受同學相同暱稱或過期隱藏座號誤導',async()=>{
 const f=fixture();f.app.studentProfileSettings={rosterEnabled:true,allowOutsideRoster:false};f.app.registeredStudents={a:{name:'01',studentNumber:'02'},b:{name:'小明',studentNumber:'01'}};f.fields.inputStudentModalName.value='01';assert.equal(await f.app.validateStudentRosterAdmission(),true);assert.equal(f.fields.studentNumberInput.value,'01');assert.equal(f.fields.inputStudentModalName.value,'小明');
 f.fields.inputStudentModalName.value='名單外新人';assert.equal(await f.app.validateStudentRosterAdmission(),false);assert.equal(f.fields.studentNumberInput.value,'');
});
test('單一欄位登入仍保留班級要求填寫真實姓名時的修改功能',async()=>{
 const f=fixture();roster(f);f.app.classRequiresRealName=true;f.app.registeredStudents={u1:{name:'原暱稱',studentNumber:'01'}};f.put('quiz/profileSettings',{rosterEnabled:true,allowOutsideRoster:true,allowRealNameEdit:true});f.fields.inputStudentModalName.value='01';f.fields.studentRealNameInput.value='王大明';await f.app.saveStudentNameFromModal();assert.equal(f.get('student_real_names/u1'),'王大明');
});
test('重複匯入既有座號會列出供勾選，略過者不更新原資料',async()=>{
 const f=fixture();f.app.isAdmin=true;const key=f.app.studentRosterKey('01');f.put('student_roster/'+key,{uid:'u1',studentNumber:'01',label:'原姓名'});f.put('quiz/students/u1',{name:'原暱稱',studentNumber:'01',note:'原姓名',points:21,pointsLog:{a:{amount:21}}});let duplicates=[];
 f.app.chooseStudentRosterDuplicates=async(rows,students,roster)=>{duplicates=f.app.findStudentRosterDuplicates(rows,students,roster);return []};const input={files:[{size:20,text:async()=> '座號,真實姓名\n01,新姓名'}],value:'file'};await f.app.importStudentRosterCsv(input);assert.equal(duplicates.length,1);assert(duplicates[0].reason.includes('座號／學號已存在'));assert.equal(f.get('quiz/students/u1/note'),'原姓名');assert.equal(f.writes.length,0);
 f.app.chooseStudentRosterDuplicates=async(rows,students,roster)=>{assert.equal(f.app.findStudentRosterDuplicates(rows,students,roster).length,1);return rows.map(r=>({...r,approvedDuplicate:true}))};await f.app.importStudentRosterCsv(input);assert.equal(f.get('student_roster/'+key+'/uid'),'u1');assert.equal(f.get('quiz/studentNotes/u1'),'新姓名');assert.equal(f.get('quiz/students/u1/note'),null);assert.equal(f.get('student_real_names/u1'),'新姓名');assert.equal(f.get('quiz/students/u1/points'),21);assert.deepEqual(f.get('quiz/students/u1/pointsLog'),{a:{amount:21}});
});
test('覆蓋模式也先列出同座號，取消確認不會清除資料',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app.chooseStudentRosterImportMode=async()=> 'replace';f.put('quiz/students/u1',{name:'小明',studentNumber:'01',points:10});f.app.chooseStudentRosterDuplicates=async(rows,students,roster)=>{assert.equal(f.app.findStudentRosterDuplicates(rows,students,roster).length,1);return null};await f.app.importStudentRosterCsv({files:[{size:20,text:async()=> '座號,真實姓名\n01,王小明'}],value:'file'});assert.equal(f.get('quiz/students/u1/points'),10);assert.equal(f.writes.length,0);
});
test('匯入成功後的三項設定一次儲存並同步名冊頁面',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app._studentRosterSettingsClass='CLASS';f.fields.importAllowStudentNicknameEdit.checked=true;f.fields.importAllowStudentRealNameEdit.checked=false;f.fields.importAllowOutsideRoster.checked=true;await f.app.saveStudentRosterImportSettings();assert.deepEqual(f.get('quiz/profileSettings'),{allowNicknameEdit:true,allowRealNameEdit:false,allowOutsideRoster:true});assert.equal(f.fields.allowStudentNicknameEdit.checked,true);assert.equal(f.fields.allowStudentRealNameEdit.checked,false);assert.equal(f.fields.allowOutsideRoster.checked,true);assert.equal(f.fields.saveStudentRosterImportSettingsBtn.disabled,false);
});
test('儲存匯入後設定失敗會保留原設定並允許重試',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app._studentRosterSettingsClass='CLASS';f.put('quiz/profileSettings',{allowNicknameEdit:false});f.fail();await f.app.saveStudentRosterImportSettings();assert.equal(f.get('quiz/profileSettings/allowNicknameEdit'),false);assert.equal(f.fields.studentRosterImportSettingsError.hidden,false);assert(f.fields.studentRosterImportSettingsError.textContent.includes('名冊已成功匯入'));assert.equal(f.app._savingStudentRosterSettings,false);assert.equal(f.fields.saveStudentRosterImportSettingsBtn.disabled,false);
});
test('匯入後設定仍檢查教師身分與原教室，取消匯入不顯示詢問',async()=>{
 const f=fixture();f.app._studentRosterSettingsClass='CLASS';await f.app.saveStudentRosterImportSettings();assert.equal(f.writes.length,0);f.app.isAdmin=true;f.app._studentRosterSettingsClass='OTHER';await f.app.saveStudentRosterImportSettings();assert.equal(f.writes.length,0);let opened=0;f.app.openStudentRosterImportSettings=()=>opened++;f.app.chooseStudentRosterImportMode=async()=>null;await f.app.importStudentRosterCsv({files:[{size:20,text:async()=> '座號,真實姓名\n01,甲'}],value:'file'});assert.equal(opened,0);
});
test('真實姓名修改預設不勾選，保留教師明確儲存的選擇',async()=>{
 const f=fixture();f.app.isAdmin=true;await f.app.loadStudentProfileSettings();assert.equal(f.app.studentProfileSettings.allowRealNameEdit,false);assert.equal(f.fields.allowStudentRealNameEdit.checked,false);f.put('quiz/profileSettings/allowRealNameEdit',true);await f.app.loadStudentProfileSettings();assert.equal(f.fields.allowStudentRealNameEdit.checked,true);
});
test('重複清單分別標記已存在座號與姓名',()=>{
 const f=fixture();const rows=f.app.parseStudentRosterCsv('座號,真實姓名\n01,新姓名\n02,舊姓名');const students={u1:{studentNumber:'01',name:'舊姓名',note:'原備註'}};const result=f.app.findStudentRosterDuplicates(rows,students,{});assert.equal(result[0].sameNumber,true);assert.equal(result[0].nameExists,false);assert.equal(result[1].sameNumber,false);assert.equal(result[1].nameExists,true);
});
test('登出只清除本機身分與本次連線，不刪除雲端名冊或點數',async()=>{
 const f=fixture();f.app.isAdmin=true;f.put('quiz/students/old',{name:'原同學',points:20});for(const key of ['user_nickname','user_name','comment_nickname','user_id','app_user_id','quiz_user_id','user_avatar','real_name:CLASS','student_number:CLASS'])f.local.set(key,'old');f.local.set('active_class_code','CLASS');let removed=0,reloaded=0,adminCleared=0;f.app.myPresenceRef={remove:async()=>removed++};f.app.clearAdminSession=()=>adminCleared++;window.location={reload:()=>reloaded++};await f.app.logoutStudentFromNameModal();assert.equal(removed,1);assert.equal(adminCleared,1);assert.equal(reloaded,1);assert.equal(f.app.isAdmin,false);assert.equal(f.local.get('user_id'),undefined);assert.equal(f.local.get('user_name'),undefined);assert.equal(f.local.get('active_class_code'),'CLASS');assert.equal(f.get('quiz/students/old/points'),20);assert.equal(f.writes.length,0);await f.app.logoutStudentFromNameModal();assert.equal(removed,1);
});
test('登出即使移除連線失敗，仍可清除本機身分',async()=>{
 const f=fixture();f.local.set('user_name','原同學');f.app.myPresenceRef={remove:async()=>{throw Error('離線')}};let reload=0;window.location={reload:()=>reload++};await f.app.logoutStudentFromNameModal();assert.equal(f.local.get('user_name'),undefined);assert.equal(reload,1);assert.equal(f.writes.length,0);
});
function pairedRosterFixture(allowEdit=false){const f=fixture();roster(f,{allowOutsideRoster:false,allowRealNameEdit:allowEdit});f.app.classRequiresRealName=true;f.put('quiz/profileSettings',{rosterEnabled:true,allowOutsideRoster:false,allowRealNameEdit:allowEdit});f.put('quiz/students/u1/note','王小明');f.app.registeredStudents={u1:{name:'原暱稱',studentNumber:'01',note:'王小明'}};f.fields.inputStudentModalName.value='01';f.fields.studentRealNameInput.value='王小明';return f;}
test('限制名單且要求真實姓名時，另一位同學的姓名不能通過指定座號',async()=>{
 for(const allowEdit of [false,true]){const f=pairedRosterFixture(allowEdit);f.put('student_real_names/u2','林小華');f.fields.studentRealNameInput.value='林小華';await f.app.saveStudentNameFromModal();assert.equal(f.writes.length,0);assert.equal(f.local.get('user_id'),undefined);assert.equal(f.fields.studentRealNameInput.value,'林小華');assert(f.fields.studentNameModalError.textContent.includes('不符'));assert.equal(f.get('student_real_names/u1'),'王小明');}
});
test('允許輸入真實姓名時不得空白，也不能自動填入名冊姓名來通過',async()=>{
 const f=pairedRosterFixture(true);f.fields.studentRealNameInput.value='';await f.app.saveStudentNameFromModal();assert.equal(f.writes.length,0);assert.equal(f.fields.studentRealNameInput.value,'');assert(f.fields.studentNameModalError.textContent.includes('請輸入'));
});
test('座號或姓名與真實姓名配對正確才登入，保留原名冊資料',async()=>{
 for(const identifier of ['01','原暱稱','王小明']){const f=pairedRosterFixture(true);f.fields.inputStudentModalName.value=identifier;f.fields.studentRealNameInput.value=' 王小明 ';await f.app.saveStudentNameFromModal();assert.equal(f.local.get('user_id'),'u1');assert.equal(f.get('student_real_names/u1'),'王小明');assert.equal(f.get('quiz/students/u1/points'),9);}
});
test('允許輸入真實姓名時直接座號登入仍拒絕不符資料',async()=>{
 const f=pairedRosterFixture(true);f.fields.studentRealNameInput.value='錯誤姓名';await f.app.saveRosterStudentLogin();assert.equal(f.writes.length,0);assert.equal(f.fields.studentRealNameInput.value,'錯誤姓名');assert.equal(f.fields.studentRealNameInput.readOnly,false);f.fields.studentRealNameInput.value='王小明';await f.app.saveRosterStudentLogin();assert.equal(f.local.get('user_id'),'u1');
});
test('名冊缺少真實姓名時阻止登入，非匯入帳號亦受核對限制',async()=>{
 const f=pairedRosterFixture();f.put('student_real_names/u1',null);f.fields.studentRealNameInput.value='王小明';await f.app.saveStudentNameFromModal();assert.equal(f.writes.length,0);assert(f.fields.studentNameModalError.textContent.includes('先補齊'));
 f.put('student_real_names/old','原姓名');f.fields.studentRealNameInput.value='其他姓名';assert.equal(await f.app.saveRequiredRealName('old'),false);assert.equal(f.get('student_real_names/old'),'原姓名');
});
test('未登入或只查到名冊資料時不顯示登出，已登入才顯示',()=>{
 const f=fixture();f.app.getCurrentUserName=()=>'';f.app.syncStudentNameModalActions();assert.equal(f.fields.studentNameLogoutBtn.hidden,true);f.fields.inputStudentModalName.value='已輸入的名稱';f.app.syncStudentProfileFields({name:'另一位同學',studentNumber:'01'},'姓名');assert.equal(f.fields.studentNameLogoutBtn.hidden,true);f.app._studentOwnProfile={name:'本人'};f.app.getCurrentUserName=()=> '本人';f.app.syncStudentNameModalActions();assert.equal(f.fields.studentNameLogoutBtn.hidden,false);f.app._studentOwnProfile.rosterPending=true;f.app.syncStudentNameModalActions();assert.equal(f.fields.studentNameLogoutBtn.hidden,true);
});
test('限制提示只在有作用時顯示：未要求或尚未填過真實姓名時不提示',()=>{
 const f=fixture(),notice=f.fields.studentNameEditRestrictions,label=f.fields.studentNameSaveLabel;
 const run=(nickname,realName,required,own)=>{f.app.studentProfileSettings={allowNicknameEdit:nickname,allowRealNameEdit:realName};f.app.classRequiresRealName=required;f.app._studentOwnRealName=own;f.app.syncStudentNameModalActions();};
 run(true,false,false,'王小明');assert.equal(notice.hidden,true);assert.equal(label.textContent,'儲存名稱與頭像並開始上課');
 run(true,false,true,'');assert.equal(notice.hidden,true);
 run(true,false,true,'王小明');assert.equal(notice.hidden,false);assert(notice.textContent.includes('真實姓名'));assert.equal(label.textContent,'儲存名稱與頭像並開始上課');
 run(false,false,false,'');assert.equal(notice.hidden,false);assert(notice.textContent.includes('白板顯示名稱'));assert(!notice.textContent.includes('真實姓名'));assert.equal(label.textContent,'存頭像並開始上課');
 run(true,true,true,'王小明');assert.equal(notice.hidden,true);
 f.app.isAdmin=true;run(false,false,true,'王小明');assert.equal(notice.hidden,true);assert.equal(f.fields.studentNameLogoutBtn.hidden,false);
});
test('要求真實姓名時須自行輸入核對，即使禁止修改名冊也不自動帶入',async()=>{
 const f=pairedRosterFixture();f.fields.studentRealNameInput.value='';f.app.syncStudentProfileFields(undefined,'資料庫姓名');assert.equal(f.fields.studentRealNameInput.readOnly,false);assert.equal(f.fields.studentRealNameInput.value,'');await f.app.saveStudentNameFromModal();assert.equal(f.local.get('user_id'),undefined);f.fields.studentRealNameInput.value='王小明';await f.app.saveStudentNameFromModal();assert.equal(f.local.get('user_id'),'u1');assert.equal(f.fields.studentRealNameInput.value,'王小明');assert.equal(f.get('student_real_names/u1'),'王小明');
});
test('已登入本人可連續三次改名，輸入原真實姓名也不會被當成登入別名還原',async()=>{
 const f=pairedRosterFixture();f.local.set('user_id','u1');f.local.set('user_name','原暱稱');f.app.getCurrentUserName=()=>f.local.get('user_name')||'';f.app.setUserName=App.prototype.setUserName;f.app.updateStudentNameUI=()=>{};f.app.renderQuestions=()=>{};f.app.renderImages=()=>{};f.app.renderVideos=()=>{};f.put('quiz/profileSettings/allowNicknameEdit',true);f.app.getTakenStudentNames=async()=>{f.app.registeredStudents=f.get('quiz/students');return new Set(Object.entries(f.app.registeredStudents).filter(([uid])=>uid!=='u1').map(([,s])=>s.name))};
 for(const name of ['第一次修改','王小明','第三次修改']){f.fields.inputStudentModalName.value=name;await f.app.saveStudentNameFromModal();assert.equal(f.get('quiz/students/u1/name'),name);assert.equal(f.local.get('user_name'),name);assert.equal(f.local.get('user_id'),'u1');assert.equal(f.get('quiz/students/u1/points'),9);assert.equal(f.get('student_real_names/u1'),'王小明');}
 assert.equal(f.writes.length,3);assert.equal(f.app._studentNameRevision,3);
});
test('已登入改名不會切換為其他同學，儲存失敗也不會宣告成功',async()=>{
 const f=pairedRosterFixture();f.local.set('user_id','u1');f.app.getCurrentUserName=()=> '原暱稱';f.put('quiz/students/u2',{name:'其他同學',studentNumber:'02'});f.app.registeredStudents=f.get('quiz/students');f.fields.inputStudentModalName.value='其他同學';await f.app.saveStudentNameFromModal();assert.equal(f.local.get('user_id'),'u1');assert.equal(f.writes.length,0);assert(f.fields.studentNameModalError.textContent.includes('已被其他同學'));
 f.fields.inputStudentModalName.value='新暱稱';f.fail();await f.app.saveStudentNameFromModal();assert.equal(f.get('quiz/students/u1/name'),'原暱稱');assert.equal(f.app.savedName,undefined);assert.equal(f.app.closed,undefined);
});
test('批次刪除僅處理已選帳號與對應座號連線，保留其他同學與分享',async()=>{
 const f=fixture();f.app.isAdmin=true;f.app.adminSelectedStudentUids=new Set(['u1','u2']);f.app.registeredStudents={u1:{name:'甲'},u2:{name:'乙'},u3:{name:'丙',points:5}};for(const[uid,s]of Object.entries(f.app.registeredStudents))f.put('quiz/students/'+uid,s);f.put('student_roster/one',{uid:'u1'});f.put('student_roster/two',{uid:'u2'});f.put('student_roster/three',{uid:'u3'});f.put('quiz/presence/s1',{userId:'u1'});f.put('quiz/presence/s3',{userId:'u3'});f.put('student_real_names/u1','真名');f.put('questions/q1',{userId:'u1',text:'保留分享'});f.app.renderAdminStudentsList=()=>{};await f.app.adminExecuteDeleteSelectedStudents(['u1','u2'],'CLASS');assert(f.get('quiz/students/u1/deletedAt'));assert.equal(f.get('quiz/students/u1/name'),null);assert.equal(f.get('student_real_names/u1'),null);assert.equal(f.get('student_roster/one'),null);assert.equal(f.get('quiz/presence/s1'),null);assert.equal(f.get('quiz/students/u3/points'),5);assert.equal(f.get('student_roster/three/uid'),'u3');assert.equal(f.get('quiz/presence/s3/userId'),'u3');assert.equal(f.get('questions/q1/text'),'保留分享');assert.equal(f.app.adminSelectedStudentUids.size,0);assert.equal(f.writes.length,1);
});
test('批次刪除需教師身分與原教室；儲存失敗保留原資料與選取',async()=>{
 const f=fixture();f.put('quiz/students/u1',{name:'甲'});f.app.adminSelectedStudentUids=new Set(['u1']);await f.app.adminExecuteDeleteSelectedStudents(['u1'],'CLASS');assert.equal(f.writes.length,0);f.app.isAdmin=true;await f.app.adminExecuteDeleteSelectedStudents(['u1'],'OTHER');assert.equal(f.writes.length,0);f.fail();await f.app.adminExecuteDeleteSelectedStudents(['u1'],'CLASS');assert.equal(f.get('quiz/students/u1/name'),'甲');assert.equal(f.app.adminSelectedStudentUids.size,1);assert.equal(f.app.notice.title,'刪除失敗');
});
test('批次刪除先顯示確認且不立即寫入，已刪除帳號不再被姓名比對找到',()=>{
 const f=fixture();f.app.isAdmin=true;f.app.adminSelectedStudentUids=new Set(['u1']);f.app.registeredStudents={u1:{name:'甲'}};f.app.escapeHtml=s=>String(s);let confirm;f.app.showConfirmModal=(icon,title,body,action)=>{confirm={title,body,action}};f.app.adminDeleteSelectedStudents();assert(confirm.title.includes('1'));assert(confirm.body.includes('甲'));assert.equal(f.writes.length,0);f.app.registeredStudents.u1={deletedAt:1};f.app.questions=[{userId:'u1',user:'甲'}];assert.equal(f.app.findExistingStudentByName('甲'),null);assert.equal(f.app.getStudentRosterNameMatches('甲').length,0);
});
test('原本已核准的同名帳號仍可儲存頭像，不會被視為切換別人帳號',async()=>{
 const f=fixture();f.local.set('user_id','u1');f.app.getCurrentUserName=()=> '同名';f.app.studentProfileSettings={rosterEnabled:true,allowOutsideRoster:false};f.app.registeredStudents={u1:{name:'同名',studentNumber:'01'},u2:{name:'同名',studentNumber:'02'}};f.fields.inputStudentModalName.value='同名';assert.equal(await f.app.validateStudentRosterAdmission(),true);assert.equal(f.fields.studentNumberInput.value,'01');assert.equal(f.local.get('user_id'),'u1');
});
test('CSV 接受新舊兩種顯示名稱欄位標題',()=>{
 const f=fixture();for(const title of ['白板顯示名稱（選填）','姓名或暱稱（選填）'])assert.equal(f.app.parseStudentRosterCsv(`座號,真實姓名,${title}\n01,王小明,小明`)[0].nickname,'小明');
});
test('登入畫面顯示老師指定的內容，名冊限定班級第一次先核對座號',()=>{
 const f=fixture();f.fields.studentDisplayNameLabel={};f.fields.studentDisplayNameIntro={};const label=f.fields.studentDisplayNameLabel,input=f.fields.inputStudentModalName;f.app.getCurrentUserName=()=>'';
 f.app.studentProfileSettings={};f.app.syncDisplayNamePrompt();assert.equal(label.textContent,'白板顯示名稱');assert.equal(f.app.allowsAutoDisplayName(),true);
 f.app.studentProfileSettings={displayNameLabel:'座號'};f.app.syncDisplayNamePrompt();assert.equal(label.textContent,'白板顯示名稱（請填座號）');assert.equal(input.placeholder,'請輸入座號');assert.equal(f.app.allowsAutoDisplayName(),false);
 f.app.studentProfileSettings={displayNameLabel:'暱稱',rosterEnabled:true,allowOutsideRoster:false};f.app.syncDisplayNamePrompt();assert.equal(label.textContent,'座號或學號（第一次登入）');assert.equal(f.app.allowsAutoDisplayName(),false);
 f.app._studentOwnProfile={name:'01'};f.app.getCurrentUserName=()=>'01';f.app.syncDisplayNamePrompt();assert.equal(label.textContent,'白板顯示名稱（請填暱稱）');
 f.app.isAdmin=true;f.app.syncDisplayNamePrompt();assert.equal(label.textContent,'白板顯示名稱');
});
test('指定匿名代號時可隨機帶入名稱，且提示不會讓同學直接輸入「匿名」',()=>{
 const f=fixture();f.fields.studentDisplayNameLabel={};f.app.getCurrentUserName=()=>'';f.app.studentProfileSettings={displayNameLabel:'匿名代號'};f.app.syncDisplayNamePrompt();assert.equal(f.fields.inputStudentModalName.placeholder,'請輸入匿名代號');assert.equal(f.app.allowsAutoDisplayName(),true);
 const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');assert(!html.includes('value="匿名"'));assert(!html.includes('匿稱'));
});

test('座號 1 與 01 視為相同，學號含英文字時不處理；同時有 1 與 01 時以完全相同者優先',async()=>{
 const f=fixture();f.app.registeredStudents={u1:{name:'甲',studentNumber:'1'},u10:{name:'乙',studentNumber:'10'},s:{name:'丙',studentNumber:'S01'}};
 const find=value=>f.app.getStudentRosterNameMatches(value).map(match=>match.uid);
 assert.deepEqual([find('01'),find('００1'),find('1'),find('010'),find('S1'),find('0')],[['u1'],['u1'],['u1'],['u10'],[],[]]);
 f.app.registeredStudents.u01={name:'丁',studentNumber:'01'};assert.deepEqual([find('01'),find('1'),find('001')],[['u01'],['u1'],['u1','u01']]);
});
test('以座號欄位登入時，名冊寫 01、輸入 1 也能找到同一位',async()=>{
 const f=fixture();roster(f);f.app.registeredStudents={u1:{name:'原暱稱',studentNumber:'01'}};f.fields.studentNumberInput.value='1';
 assert.equal((await f.app.lookupStudentRoster()).entry.uid,'u1');
});
test('簽到時間文字：不限時不顯示秒數',()=>{
 const f=fixture();assert.equal(f.app.checkInTimeLabel({expireAt:0}),'不限時');assert.equal(f.app.checkInTimeLabel({expireAt:Date.now()+29500}),'剩餘 30 秒');assert.equal(f.app.checkInTimeLabel({expireAt:1}),'剩餘 0 秒');
});
