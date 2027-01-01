(function(){"use strict";class b{constructor(){this.app=null,this.activeGroupSet=null,this.historyGroupSets=[],this.groupListenerRef=null,this.isInitialized=!1,this.draggedStudentUid=null,this.draggedFromGroupId=null,this.currentPointsGroupIds=[],this.batchSelectedGroupIds=new Set,this.PRESET_COLORS=["#3B82F6","#10B981","#F59E0B","#8B5CF6","#EC4899","#06B6D4","#F97316","#6366F1","#14B8A6","#E11D48","#84CC16","#A855F7"]}init(t){this.app=t||window.app,this.isInitialized=!0,this.bindGlobalEvents()}bindGlobalEvents(){document.addEventListener("click",t=>{!t.target.closest(".student-assign-menu")&&!t.target.closest(".btn-quick-assign")&&this.closeAllAssignMenus()})}closeAllAssignMenus(){document.querySelectorAll(".student-assign-menu").forEach(t=>t.remove())}openModal(t){const e=document.getElementById(t);if(!e){console.warn(`[GroupManager] Modal ${t} not found`);return}const i=document.fullscreenElement;i&&i!==document.documentElement?i.contains(e)||i.appendChild(e):e.parentElement!==document.body&&document.body.appendChild(e),e.classList.add("active"),e.style.display="flex",e.style.opacity="1",e.style.visibility="visible"}closeModal(t){const e=document.getElementById(t);e&&(e.classList.remove("active"),e.style.display="none",e.style.opacity="",e.style.visibility="")}getActiveClassCode(){return window.ClassRoomManager&&typeof window.ClassRoomManager.getActiveClassCode=="function"?window.ClassRoomManager.getActiveClassCode():window.currentClassCode||""}getDb(){return window.db}listenActiveGroups(){const t=this.getActiveClassCode(),e=this.getDb();if(!e)return;this.unlistenActiveGroups();const i=t?`classes/${t}/activeGroups`:"groups/activeGroups";this.groupListenerRef=e.ref(i),this.groupListenerRef.on("value",o=>{const s=o.val();if(this.activeGroupSet=s||null,this.activeGroupSet){const p=Object.keys(this.getAllStudentsMap()),r=new Set;Object.values(this.activeGroupSet.groups||{}).forEach(n=>{(n.memberUids||[]).forEach(a=>r.add(a))});const l=new Set(this.activeGroupSet.unassignedUids||[]);p.forEach(n=>{r.has(n)||l.add(n)}),this.activeGroupSet.unassignedUids=Array.from(l)}else{const p=Object.keys(this.getAllStudentsMap());this.activeGroupSet={id:`set_${Date.now()}`,name:"未分組",updatedAt:Date.now(),groups:{},unassignedUids:p}}this.renderAdminPanel(),this.app&&typeof this.app.updateFloatingStudentGroupBadge=="function"&&this.app.updateFloatingStudentGroupBadge(),this.app&&(this.app.buzzGame&&this.app.buzzGame.results&&typeof this.app.renderBuzzGameLeaderboard=="function"&&(this.app.renderBuzzGameLeaderboard("adminBuzzGameRankList",this.app.buzzGame.results),this.app.renderBuzzGameLeaderboard("buzzTeacherRankList",this.app.buzzGame.results)),this.app.focusGame&&this.app.focusGame.results&&typeof this.app.handleFocusGameSync=="function"&&this.app.handleFocusGameSync(this.app.focusGame))})}async ensureActiveGroupsLoaded(){if(this.groupListenerRef||this.listenActiveGroups(),!this.activeGroupSet||!this.activeGroupSet.groups||Object.keys(this.activeGroupSet.groups).length===0)try{const e=(await db.ref(this.getDbPath("active")).once("value")).val();e&&(this.activeGroupSet=e)}catch{}return this.activeGroupSet}unlistenActiveGroups(){this.groupListenerRef&&(this.groupListenerRef.off(),this.groupListenerRef=null)}getAllStudentsMap(){return this.app&&this.app.registeredStudents?this.app.registeredStudents:{}}getOnlineStudentUidsSet(){const t=new Set,e=this.app&&this.app.onlinePresence||{};return Object.values(e).forEach(i=>{i&&i.userId&&t.add(i.userId)}),t}isStudentOnline(t){return this.getOnlineStudentUidsSet().has(t)}getStudentGroup(t){if(!this.activeGroupSet||!this.activeGroupSet.groups)return null;for(const e of Object.values(this.activeGroupSet.groups))if(e&&Array.isArray(e.memberUids)&&e.memberUids.includes(t))return e;return null}getActiveStats(){if(!this.activeGroupSet||!this.activeGroupSet.groups)return{groupCount:0,assignedCount:0,unassignedCount:0,totalPoints:0};const t=Object.values(this.activeGroupSet.groups);let e=0,i=0;t.forEach(s=>{e+=(s.memberUids||[]).length,i+=parseInt(s.points,10)||0});const o=(this.activeGroupSet.unassignedUids||[]).length;return{groupCount:t.length,assignedCount:e,unassignedCount:o,totalPoints:i}}async createAutoGroups(t={}){const e=t.mode||"bySize",i=Math.max(1,parseInt(t.value,10)||4),o=t.scope||"all",s=t.unassignedHandling||"keep",p=t.setName||`分組活動 (${new Date().toLocaleTimeString("zh-TW",{hour:"2-digit",minute:"2-digit"})})`,r=this.getAllStudentsMap(),l=this.getOnlineStudentUidsSet(),n=Object.keys(r);if(n.length===0)return this.app&&this.app.showNotification?this.app.showNotification("⚠️ 目前名冊尚無任何學生，無法進行分組。"):alert("目前名冊尚無任何學生，無法進行分組。"),!1;let a=[],d=[];if(o==="online"){if(n.forEach(c=>{l.has(c)?a.push(c):d.push(c)}),a.length===0)return this.app&&this.app.showNotification?this.app.showNotification("⚠️ 目前無任何線上學生，請確認同學已連線登入。"):alert("目前無任何線上學生，請確認同學已連線登入。"),!1}else s==="unassign"?n.forEach(c=>{l.has(c)?a.push(c):d.push(c)}):a=[...n];for(let c=a.length-1;c>0;c--){const f=Math.floor(Math.random()*(c+1));[a[c],a[f]]=[a[f],a[c]]}let u=1;if(e==="bySize"){const c=i;u=Math.max(1,Math.ceil(a.length/c))}else u=Math.min(i,a.length||1);const h={};for(let c=0;c<u;c++){const f=`grp_${Date.now()}_${c+1}`,m=this.PRESET_COLORS[c%this.PRESET_COLORS.length];h[f]={id:f,name:`第 ${c+1} 組`,color:m,captainUid:null,memberUids:[],points:0,pointsLog:{}}}const v=Object.keys(h);a.forEach((c,f)=>{const m=v[f%u];h[m].memberUids.push(c),h[m].captainUid||(h[m].captainUid=c)});const g={id:`set_${Date.now()}`,name:p,updatedAt:Date.now(),groups:h,unassignedUids:d};return await this.saveActiveGroupSet(g),this.app&&this.app.showNotification&&this.app.showNotification(`🎉 已成功自動分為 ${u} 組 (共 ${a.length} 位同學入組)`),!0}async autoFillUnassigned(){if(!this.activeGroupSet)return;const t=[...this.activeGroupSet.unassignedUids||[]];if(t.length===0){this.app&&this.app.showNotification&&this.app.showNotification("💡 目前未分配名單為空，無須補位。");return}const e=Object.keys(this.activeGroupSet.groups||{});if(e.length===0){await this.createAutoGroups({mode:"byCount",value:2,scope:"all"});return}t.forEach(i=>{let o=null,s=1/0;e.forEach(p=>{const r=this.activeGroupSet.groups[p],l=(r.memberUids||[]).length;l<s&&(s=l,o=r)}),o&&(o.memberUids||(o.memberUids=[]),o.memberUids.push(i),o.captainUid||(o.captainUid=i))}),this.activeGroupSet.unassignedUids=[],this.activeGroupSet.updatedAt=Date.now(),await this.saveActiveGroupSet(this.activeGroupSet),this.renderAdminPanel(),this.app&&this.app.showNotification&&this.app.showNotification(`⚡ 已將 ${t.length} 位同學自動補位至各小組！`)}async createEmptyGroup(t,e){this.activeGroupSet||(this.activeGroupSet={id:`set_${Date.now()}`,name:"自訂分組",updatedAt:Date.now(),groups:{},unassignedUids:Object.keys(this.getAllStudentsMap())});const i=Object.keys(this.activeGroupSet.groups||{}).length,o=`grp_${Date.now()}_${i+1}`,s=t||`第 ${i+1} 組`,p=e||this.PRESET_COLORS[i%this.PRESET_COLORS.length];this.activeGroupSet.groups||(this.activeGroupSet.groups={}),this.activeGroupSet.groups[o]={id:o,name:s,color:p,captainUid:null,memberUids:[],points:0,pointsLog:{}},this.activeGroupSet.updatedAt=Date.now(),await this.saveActiveGroupSet(this.activeGroupSet),this.app&&this.app.activityScoringConfig&&this.app.activityScoringConfig.mode!=="individual"&&(this.app.activityScoringConfig.mode="individual",typeof this.app.updateActivityScoringBarUI=="function"&&this.app.updateActivityScoringBarUI()),this.renderAdminPanel()}async deleteGroup(t){if(!this.activeGroupSet||!this.activeGroupSet.groups||!this.activeGroupSet.groups[t])return;const i=this.activeGroupSet.groups[t].memberUids||[];this.activeGroupSet.unassignedUids||(this.activeGroupSet.unassignedUids=[]),i.forEach(o=>{this.activeGroupSet.unassignedUids.includes(o)||this.activeGroupSet.unassignedUids.push(o)}),delete this.activeGroupSet.groups[t],this.activeGroupSet.updatedAt=Date.now(),await this.saveActiveGroupSet(this.activeGroupSet),this.renderAdminPanel()}async updateGroupInfo(t,{name:e,color:i,captainUid:o}){if(!this.activeGroupSet||!this.activeGroupSet.groups||!this.activeGroupSet.groups[t])return;const s=this.activeGroupSet.groups[t];e!==void 0&&(s.name=String(e).trim()||s.name),i!==void 0&&(s.color=i),o!==void 0&&(s.captainUid=o),this.activeGroupSet.updatedAt=Date.now(),await this.saveActiveGroupSet(this.activeGroupSet),this.renderAdminPanel()}async moveStudentToGroup(t,e){this.activeGroupSet||(this.activeGroupSet={id:`set_${Date.now()}`,name:"課堂分組",updatedAt:Date.now(),groups:{},unassignedUids:Object.keys(this.getAllStudentsMap())}),this.activeGroupSet.unassignedUids||(this.activeGroupSet.unassignedUids=[]);const i=this.activeGroupSet.groups||{};this.activeGroupSet.unassignedUids=this.activeGroupSet.unassignedUids.filter(o=>o!==t),Object.values(i).forEach(o=>{Array.isArray(o.memberUids)&&(o.memberUids=o.memberUids.filter(s=>s!==t)),o.captainUid===t&&(o.captainUid=o.memberUids[0]||null)}),e&&i[e]?(Array.isArray(i[e].memberUids)||(i[e].memberUids=[]),i[e].memberUids.push(t),i[e].captainUid||(i[e].captainUid=t)):this.activeGroupSet.unassignedUids.push(t),this.activeGroupSet.updatedAt=Date.now(),await this.saveActiveGroupSet(this.activeGroupSet),this.renderAdminPanel()}async clearActiveGroups(){const t=Object.keys(this.getAllStudentsMap());this.activeGroupSet={id:`set_${Date.now()}`,name:"未分組",updatedAt:Date.now(),groups:{},unassignedUids:t},await this.saveActiveGroupSet(this.activeGroupSet),this.renderAdminPanel()}async clearAllGroupPoints(){if(!this.app?.isAdmin)return;if(!this.activeGroupSet||!this.activeGroupSet.groups||Object.keys(this.activeGroupSet.groups).length===0){this.app&&typeof this.app.showNotification=="function"&&this.app.showNotification("⚠️ 目前尚未建立任何小組！");return}const t=async()=>{Object.values(this.activeGroupSet.groups).forEach(e=>{e.points=0,e.pointsLog={}}),this.activeGroupSet.updatedAt=Date.now(),await this.saveActiveGroupSet(this.activeGroupSet),this.renderAdminPanel(),this.app&&typeof this.app.showNotification=="function"&&this.app.showNotification("🧹 已成功將所有小組目前積分歸零！")};this.app&&typeof this.app.showConfirmModal=="function"?this.app.showConfirmModal("🧹","確定要清除所有小組目前積分嗎？","這將把所有小組目前的累計積分與給點記錄全部歸零重新計算，但會完整保留目前的分組名單與組員配置。",t):await window.boardDialog.confirm(`確定要清除所有小組目前的累計積分嗎？
將保留目前的分組名單與組員配置。`,{icon:"🧹"})&&await t()}async removeOfflineMembersToUnassigned(){if(!this.activeGroupSet||!this.activeGroupSet.groups)return;const t=this.getOnlineStudentUidsSet();let e=0;this.activeGroupSet.unassignedUids||(this.activeGroupSet.unassignedUids=[]),Object.values(this.activeGroupSet.groups).forEach(i=>{const o=[];(i.memberUids||[]).forEach(s=>{t.has(s)?o.push(s):(this.activeGroupSet.unassignedUids.push(s),e++)}),i.memberUids=o,i.captainUid&&!o.includes(i.captainUid)&&(i.captainUid=o[0]||null)}),this.activeGroupSet.updatedAt=Date.now(),await this.saveActiveGroupSet(this.activeGroupSet),this.renderAdminPanel(),this.app&&this.app.showNotification&&this.app.showNotification(`🧹 已將 ${e} 位未在線同學暫時移至未分配清單。`)}async saveCurrentToHistory(t){if(!this.app?.isAdmin)return;if(!this.activeGroupSet||!this.activeGroupSet.groups||Object.keys(this.activeGroupSet.groups).length===0)return this.app&&this.app.showNotification?this.app.showNotification("⚠️ 目前尚未建立小組，無法儲存為歷史記錄。"):alert("目前尚未建立小組，無法儲存為歷史記錄。"),!1;const e=this.getDb(),i=this.getActiveClassCode();if(!e)return!1;const o=String(t||"").trim()||this.activeGroupSet.name||`分組快照 (${new Date().toLocaleDateString("zh-TW")})`,s=`hist_${Date.now()}_${Math.random().toString(36).substring(2,6)}`,p=this.getActiveStats(),r={id:s,name:o,createdAt:Date.now(),classCode:i,groupCount:p.groupCount,assignedCount:p.assignedCount,groups:JSON.parse(JSON.stringify(this.activeGroupSet.groups)),unassignedUids:[...this.activeGroupSet.unassignedUids||[]]},l=i?`classes/${i}/groupSets/${s}`:`groups/groupSets/${s}`;return await e.ref(l).set(r),this.app&&this.app.showNotification&&this.app.showNotification(`💾 已成功將「${o}」儲存至歷史分組記錄庫！`),!0}async fetchHistoryGroupSets(){const t=this.getDb(),e=this.getActiveClassCode();if(!t)return[];const i=e?`classes/${e}/groupSets`:"groups/groupSets",s=(await t.ref(i).once("value")).val()||{};return this.historyGroupSets=Object.values(s).sort((p,r)=>(r.createdAt||0)-(p.createdAt||0)),this.historyGroupSets}async loadHistoryGroupSet(t,e={}){const i=this.getDb(),o=this.getActiveClassCode();if(!i)return!1;const s=o?`classes/${o}/groupSets/${t}`:`groups/groupSets/${t}`,r=(await i.ref(s).once("value")).val();if(!r||!r.groups)return this.app&&this.app.showNotification&&this.app.showNotification("⚠️ 查無該筆歷史分組記錄。"),!1;const l=e.unassignedHandling||"keep",n=this.getOnlineStudentUidsSet(),a=JSON.parse(JSON.stringify(r.groups)),d=[...r.unassignedUids||[]];Object.values(a).forEach(g=>{if(g.points=0,g.pointsLog={},l==="unassign"){const c=[];(g.memberUids||[]).forEach(f=>{n.has(f)?c.push(f):d.push(f)}),g.memberUids=c,g.captainUid&&!c.includes(g.captainUid)&&(g.captainUid=c[0]||null)}});const u=Object.keys(this.getAllStudentsMap()),h=new Set(d);Object.values(a).forEach(g=>{(g.memberUids||[]).forEach(c=>h.add(c))}),u.forEach(g=>{h.has(g)||d.push(g)});const v={id:`set_${Date.now()}`,name:r.name,updatedAt:Date.now(),groups:a,unassignedUids:d};return await this.saveActiveGroupSet(v),this.app&&this.app.showNotification&&this.app.showNotification(`🔄 已成功套用歷史分組：「${r.name}」！`),!0}async deleteHistoryGroupSet(t){if(!this.app?.isAdmin)return;const e=this.getDb(),i=this.getActiveClassCode();if(!e)return!1;const o=i?`classes/${i}/groupSets/${t}`:`groups/groupSets/${t}`;return await e.ref(o).remove(),await this.fetchHistoryGroupSets(),this.renderHistoryModalList(),this.app&&this.app.showNotification&&this.app.showNotification("🗑️ 已刪除該筆歷史分組記錄。"),!0}exportGroupSetCsv(t){const e=t||this.activeGroupSet;if(!e||!e.groups){this.app&&this.app.showNotification&&this.app.showNotification("⚠️ 目前無分組資料可匯出。");return}const i=this.getAllStudentsMap(),o=[["組別名稱","組長標記","學生姓名","座號","使用者ID","小組累計積分"]];Object.values(e.groups).forEach(n=>{const a=d=>n.captainUid===d?"組長":"組員";(n.memberUids||[]).forEach(d=>{const u=i[d]||{};o.push([`"${(n.name||"").replace(/"/g,'""')}"`,`"${a(d)}"`,`"${(u.name||d).replace(/"/g,'""')}"`,`"${u.seatNumber||""}"`,`"${d}"`,`"${n.points||0}"`])})}),(e.unassignedUids||[]).forEach(n=>{const a=i[n]||{};o.push(['"未分配名單"','"-"',`"${(a.name||n).replace(/"/g,'""')}"`,`"${a.seatNumber||""}"`,`"${n}"`,'"-"'])});const s="\uFEFF"+o.map(n=>n.join(",")).join(`
`),p=new Blob([s],{type:"text/csv;charset=utf-8;"}),r=URL.createObjectURL(p),l=document.createElement("a");l.setAttribute("href",r),l.setAttribute("download",`學生分組名冊_${e.name||"課堂分組"}_${new Date().toISOString().slice(0,10)}.csv`),document.body.appendChild(l),l.click(),document.body.removeChild(l)}async addGroupPoints(t,e,i="課堂小組表現優異"){if(!this.app?.isAdmin)return;const o=parseInt(e,10);if(isNaN(o)||o===0||!this.activeGroupSet||!this.activeGroupSet.groups||!this.activeGroupSet.groups[t])return;const s=this.activeGroupSet.groups[t],p=parseInt(s.points,10)||0,r=Math.max(0,p+o);s.points=r,s.pointsLog||(s.pointsLog={});const l=`glog_${Date.now()}_${Math.random().toString(36).substring(2,6)}`;s.pointsLog[l]={id:l,delta:o,newPoints:r,reason:i,timestamp:Date.now()};const n=this.getActiveClassCode(),a=this.getDb();if(a){const d=n?`classes/${n}/activeGroups/groups/${t}`:`groups/activeGroups/groups/${t}`;await a.ref(d).update({points:r,[`pointsLog/${l}`]:s.pointsLog[l]})}this.renderAdminPanel(),this.app&&this.app.showNotification&&this.app.showNotification(`🏆 已為【${s.name}】${o>0?`+${o}`:o} 點！`)}async transferGroupPointsToMembers(t,e={}){if(!this.app?.isAdmin||!this.activeGroupSet||!this.activeGroupSet.groups||!this.activeGroupSet.groups[t])return;const i=this.activeGroupSet.groups[t],o=i.memberUids||[],s=parseInt(i.points,10)||0;if(o.length===0){this.app&&this.app.showNotification&&this.app.showNotification(`⚠️ 【${i.name}】目前組內無任何成員，無法進行轉移。`);return}if(s<=0){this.app&&this.app.showNotification&&this.app.showNotification(`⚠️ 【${i.name}】目前無累積小組點數可轉移。`);return}const p=e.method||"split",r=e.reason||"小組榮譽結算轉移",l=e.resetGroupPoints!==!1;let n=0;p==="split"?(n=Math.floor(s/o.length),n<=0&&(n=1)):n=s;for(const a of o){const d=`${r}：【${i.name}】獲分配 +${n} 點`;this.app&&typeof this.app.adminQuickAdjustPoints=="function"&&await this.app.adminQuickAdjustPoints(a,n,d)}if(l){i.points=0,i.pointsLog||(i.pointsLog={});const a=`glog_trans_${Date.now()}`;i.pointsLog[a]={id:a,delta:-s,newPoints:0,reason:`結算轉移至組員 (${p==="split"?"均分":"全員同獎"})`,timestamp:Date.now()};const d=this.getActiveClassCode(),u=this.getDb();if(u){const h=d?`classes/${d}/activeGroups/groups/${t}`:`groups/activeGroups/groups/${t}`;await u.ref(h).update({points:0,[`pointsLog/${a}`]:i.pointsLog[a]})}}this.renderAdminPanel(),this.app&&this.app.showNotification&&this.app.showNotification(`🎉 已成功將【${i.name}】點數轉移給 ${o.length} 位組員 (每人獲得 +${n} 點)！`)}async saveActiveGroupSet(t){if(!this.app?.isAdmin)return;this.activeGroupSet=t;const e=this.getActiveClassCode(),i=this.getDb();if(!i)return;const o=e?`classes/${e}/activeGroups`:"groups/activeGroups";await i.ref(o).set(t)}renderAdminPanel(){const t=document.getElementById("adminGroupEmbeddedContainer");if(!t)return;const e=this.getActiveClassCode(),i=document.getElementById("adminGroupPanelScopeBadge");i&&(i.textContent=e?`🏫 當前班級：${e}`:"🌱 一次性課堂");const o=this.getActiveStats(),s=document.getElementById("adminGroupStatsBadge");s&&(s.textContent=`共 ${o.groupCount} 組 · 入組 ${o.assignedCount} 人 · 未分配 ${o.unassignedCount} 人 · 累計小組積分 ${o.totalPoints} 點`);const p=this.getAllStudentsMap(),r=this.getOnlineStudentUidsSet(),l=this.activeGroupSet&&this.activeGroupSet.groups||{},n=Object.values(l),a=this.activeGroupSet&&this.activeGroupSet.unassignedUids||[];t.innerHTML=`
        <div style="display: flex; flex-direction: column; gap: 18px;">
          <div style="display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 18px; align-items: start;" class="group-workspace-grid">
            
            <!-- 左側：小組卡片清單網格 -->
            <div>
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                <div style="font-size: 15px; font-weight: bold; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                  <span>📋 課堂小組 (${n.length} 組)</span>
                  <span style="font-size: 14px; font-weight: normal; color: var(--text-secondary);">拖曳名牌換組或點擊名牌「⇄」快捷換組</span>
                </div>
                <div style="display: flex; gap: 6px;">
                  <button type="button" class="presentation-tool-btn" onclick="window.groupManager.createEmptyGroup()" style="font-size: 14px; padding: 5px 12px; border-radius: 6px;" title="新增一個新組別">
                    ➕ 新增組別
                  </button>
                  <button type="button" class="presentation-tool-btn" onclick="window.groupManager.removeOfflineMembersToUnassigned()" style="font-size: 14px; padding: 5px 12px; border-radius: 6px;" title="將目前未連線的同學一鍵移至未分配清單">
                    🧹 排除離線學生
                  </button>
                </div>
              </div>

              ${n.length===0?`
                <div style="text-align: center; padding: 48px 20px; background: var(--bg-input); border: 2px dashed var(--border-color); border-radius: 12px; color: var(--text-secondary); font-size: 15px;">
                  <div style="font-size: 32px; margin-bottom: 8px;">👥</div>
                  目前尚未建立小組，請點擊上方<strong>「⚡ 自動分組」</strong>或<strong>「➕ 新增組別」</strong>開始分組。
                </div>
              `:`
                <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(min(310px, 100%), 1fr)); gap: 14px;" id="groupCardsContainer">
                  ${n.map(d=>this.renderSingleGroupCard(d,p,r)).join("")}
                </div>
              `}
            </div>

            <!-- 右側：未分配學生專區 -->
            <div style="background: var(--bg-input); border: 1px solid var(--border-color); border-radius: 12px; padding: 14px; display: flex; flex-direction: column; gap: 12px;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <div style="font-size: 15px; font-weight: bold; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                  <span>⏳ 未分配名單</span>
                  <span style="background: rgba(245, 158, 11, 0.2); color: #d97706; padding: 2px 7px; border-radius: 8px; font-size: 14px; font-weight: bold;">
                    ${a.length}
                  </span>
                </div>
                ${a.length>0?`
                  <button type="button" class="presentation-tool-btn purple" onclick="window.groupManager.autoFillUnassigned()" style="font-size: 14px; padding: 4px 10px; border-radius: 6px;" title="將未分配同學均勻自動補位至現有組別">
                    ⚡ 自動補位
                  </button>
                `:""}
              </div>

              <div id="unassignedDropZone" 
                   data-group-id=""
                   ondragover="window.groupManager.onDragOver(event)" 
                   ondragleave="window.groupManager.onDragLeave(event)" 
                   ondrop="window.groupManager.onDropToGroup(event, null)" 
                   style="display: flex; flex-direction: column; gap: 8px; min-height: 220px; max-height: 560px; overflow-y: auto; padding: 8px; border: 2px dashed var(--border-color); border-radius: 8px; transition: all 0.2s;">
                ${a.length===0?`
                  <div style="text-align: center; color: var(--text-muted); font-size: 14px; margin: auto; padding: 24px;">
                    全班同學皆已入組 🎉
                  </div>
                `:a.map(d=>this.renderStudentChip(d,p[d],r.has(d),null)).join("")}
              </div>
              <div style="font-size: 14px; color: var(--text-muted); line-height: 1.4;">
                💡 提示：可拖曳名牌，或點擊名牌右側<strong>「⇄」</strong>直接選擇組別！
              </div>
            </div>

          </div>
        </div>
      `}renderSingleGroupCard(t,e,i){const o=this.jsAttr(t.id),s=this.escapeHtml(t.name),p=t.color||"#3B82F6",r=t.memberUids||[],l=t.captainUid,n=parseInt(t.points,10)||0;return`
        <div class="group-admin-card drop-target-group" 
             id="card_${t.id}" 
             data-group-id="${t.id}"
             ondragover="window.groupManager.onDragOver(event)" 
             ondragleave="window.groupManager.onDragLeave(event)" 
             ondrop="window.groupManager.onDropToGroup(event, '${o}')" 
             style="background: var(--bg-card); border: 1px solid var(--border-color); border-top: 4px solid ${p}; border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; box-shadow: var(--shadow); transition: all 0.2s;">
          
          <!-- 組別卡片頂部：組名、顏色切換、小組點數、操作選單 -->
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
            <div style="display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1;">
              <input type="color" value="${p}" onchange="window.groupManager.updateGroupInfo('${o}', { color: this.value })" title="更換小組代表色" style="width: 24px; height: 24px; padding: 0; border: none; border-radius: 50%; cursor: pointer; flex-shrink: 0; background: none;">
              <span style="font-weight: bold; font-size: 15px; color: var(--text-primary); cursor: pointer;" onclick="window.groupManager.promptRenameGroup('${o}', '${s}')" title="點擊更換組名">
                ${s}
              </span>
              <span style="font-size: 14px; color: var(--text-secondary); flex-shrink: 0;">(${r.length}人)</span>
            </div>

            <!-- 小組點數徽章與快速加分 -->
            <div style="display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0;">
              <div style="display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 8px; background: rgba(245, 158, 11, 0.15); color: #d97706; font-weight: bold; font-size: 14px;" title="小組累計積分">
                <span>⭐️</span>
                <span>${n}</span>
              </div>
              <button type="button" class="presentation-tool-btn" onclick="window.groupManager.addGroupPoints('${o}', 1, '課堂小組發言優異')" title="小組 +1 點" style="padding: 2px 7px; font-size: 14px; font-weight: bold; color: #10b981; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 6px;">
                +1
              </button>
              <button type="button" class="presentation-tool-btn" onclick="window.groupManager.openGroupPointsModal('${o}')" title="自訂小組加減分或事由" style="padding: 2px 7px; font-size: 14px; color: var(--text-primary); border-radius: 6px;">
                給點
              </button>
            </div>
          </div>

          <!-- 組員清單區域 (Drop 放置區) -->
          <div class="group-members-drop-area"
               data-group-id="${t.id}"
               ondragover="window.groupManager.onDragOver(event)" 
               ondrop="window.groupManager.onDropToGroup(event, '${o}')" 
               style="display: flex; flex-direction: column; gap: 6px; min-height: 86px; padding: 8px; background: var(--bg-input); border-radius: 8px; border: 1px dashed transparent; transition: all 0.2s;">
            ${r.length===0?`
              <div style="text-align: center; color: var(--text-muted); font-size: 14px; margin: auto; padding: 14px; pointer-events: none;">
                尚未指派組員 (拖曳名牌至此，或點名牌 ⇄)
              </div>
            `:r.map(a=>this.renderStudentChip(a,e[a],i.has(a),t.id,l===a)).join("")}
          </div>

          <!-- 底部工具列：小組點數結算轉移 / 刪除小組 -->
          <div style="display: flex; justify-content: space-between; align-items: center; padding-top: 6px; border-top: 1px dashed var(--border-color); font-size: 14px;">
            <button type="button" class="presentation-tool-btn" onclick="window.groupManager.openTransferModal('${o}')" style="font-size: 14px; padding: 5px 8px; border-radius: 6px; color: #8b5cf6; background: rgba(139, 92, 246, 0.12); border: 1px solid rgba(139, 92, 246, 0.3);" title="將小組累積的積分結算並分配給組內成員">
              🎁 轉移給組員
            </button>
            <div style="display: flex; gap: 4px;">
              <button type="button" class="presentation-tool-btn" onclick="window.groupManager.deleteGroup('${o}')" style="font-size: 14px; padding: 3px 8px; border-radius: 6px; color: #ef4444; background: rgba(239, 68, 68, 0.1); border: 1px solid rgba(239, 68, 68, 0.25);" title="刪除此小組 (組員移至未分配清單)">
                🗑️
              </button>
            </div>
          </div>

        </div>
      `}renderStudentChip(t,e,i,o,s=!1){const p=this.jsAttr(t),r=this.escapeHtml(e&&e.name||t),l=e?e.avatar:0,n=this.app&&typeof this.app.renderAvatarHtml=="function"?this.app.renderAvatarHtml(l,24):"👤",a=e&&parseInt(e.points,10)||0;return`
        <div class="student-drag-chip" 
             id="chip_${p}"
             data-student-uid="${p}"
             draggable="true" 
             ondragstart="window.groupManager.onDragStart(event, '${p}', '${o||""}')" 
             style="display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 8px; cursor: grab; user-select: none; gap: 6px; font-size: 14px; position: relative;">
          
          <div style="display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1;">
            <div style="flex-shrink: 0; pointer-events: none;">${n}</div>
            <span style="width: 8px; height: 8px; border-radius: 50%; background: ${i?"#10b981":"#9ca3af"}; flex-shrink: 0;" title="${i?"線上連線中":"目前離線"}"></span>
            <span style="font-weight: 500; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; pointer-events: none;">
              ${r}
            </span>
            ${s?`
              <span style="background: rgba(245, 158, 11, 0.2); color: #d97706; padding: 1px 5px; border-radius: 4px; font-size: 14px; font-weight: bold; flex-shrink: 0;" title="組長">
                👑 組長
              </span>
            `:""}
          </div>

          <!-- 右側動作列：點數、快捷換組選單、設為組長、移出組別 -->
          <div style="display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0;">
            <span style="font-size: 14px; color: var(--text-muted); margin-right: 2px;" title="個人點數">⭐️${a}</span>
            
            <!-- ⚡ 快捷換組按鈕 (觸控與滑鼠皆能一秒點擊換組) -->
            <button type="button" class="btn-quick-assign presentation-tool-btn" onclick="window.groupManager.toggleStudentAssignMenu(event, '${p}')" title="點擊選擇要移入的組別" style="padding: 2px 6px; font-size: 14px; border-radius: 4px; background: var(--bg-input); color: var(--accent-color); border: 1px solid var(--border-color);">
              ⇄
            </button>

            ${o?`
              ${s?"":`
                <button type="button" class="chip-action-btn" onclick="event.stopPropagation(); window.groupManager.updateGroupInfo('${o}', { captainUid: '${p}' })" title="設為組長" style="background: none; border: none; cursor: pointer; font-size: 14px; padding: 2px;">
                  👑
                </button>
              `}
              <button type="button" class="chip-action-btn" onclick="event.stopPropagation(); window.groupManager.moveStudentToGroup('${p}', null)" title="移至未分配清單" style="background: none; border: none; cursor: pointer; font-size: 14px; padding: 2px; color: var(--text-muted);">
                ✕
              </button>
            `:""}
          </div>

        </div>
      `}toggleStudentAssignMenu(t,e){t.stopPropagation(),this.closeAllAssignMenus();const i=document.getElementById(`chip_${e}`);if(!i)return;const o=this.activeGroupSet&&this.activeGroupSet.groups||{},s=Object.values(o),p=document.createElement("div");p.className="student-assign-menu",p.style.cssText=`
        position: absolute;
        top: 100%;
        right: 0;
        z-index: 22000;
        background: var(--bg-card);
        border: 1px solid var(--border-color);
        border-radius: 8px;
        box-shadow: var(--shadow-hover);
        padding: 6px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 140px;
        font-size: 14px;
      `;let r='<div style="font-weight: bold; font-size: 14px; color: var(--text-secondary); padding: 4px 6px;">選擇分配組別：</div>';s.length===0?r+='<div style="color: var(--text-muted); padding: 4px 6px;">目前尚無小組</div>':s.forEach(l=>{const n=(l.memberUids||[]).includes(e);r+=`
            <button type="button" 
                    onclick="window.groupManager.moveStudentToGroup('${e}', '${l.id}'); window.groupManager.closeAllAssignMenus();" 
                    style="display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 6px 8px; border: none; border-radius: 6px; background: ${n?"var(--bg-hover)":"transparent"}; color: var(--text-primary); cursor: pointer; text-align: left; font-size: 14px;">
              <span style="display: flex; align-items: center; gap: 6px;">
                <span style="width: 8px; height: 8px; border-radius: 50%; background: ${l.color||"#3b82f6"};"></span>
                <span>${this.escapeHtml(l.name)}</span>
              </span>
              ${n?'<span style="color: #10b981; font-weight: bold;">✓</span>':""}
            </button>
          `}),r+=`
        <div style="border-top: 1px solid var(--border-color); margin: 2px 0;"></div>
        <button type="button" 
                onclick="window.groupManager.moveStudentToGroup('${e}', null); window.groupManager.closeAllAssignMenus();" 
                style="display: flex; align-items: center; gap: 6px; padding: 6px 8px; border: none; border-radius: 6px; background: transparent; color: var(--text-secondary); cursor: pointer; text-align: left; font-size: 14px;">
          <span>⏳ 移至未分配</span>
        </button>
      `,p.innerHTML=r,i.appendChild(p)}onDragStart(t,e,i){this.draggedStudentUid=e,this.draggedFromGroupId=i||null,window.__draggedStudentUid=e;try{t.dataTransfer.setData("text/plain",e),t.dataTransfer.effectAllowed="move"}catch{}}onDragOver(t){t.preventDefault(),t.dataTransfer&&(t.dataTransfer.dropEffect="move");const e=t.currentTarget.closest(".group-admin-card")||t.currentTarget;e&&e.classList&&e.classList.add("drag-hover")}onDragLeave(t){const e=t.currentTarget.closest(".group-admin-card")||t.currentTarget;e&&e.classList&&e.classList.remove("drag-hover")}onDropToGroup(t,e){t.preventDefault(),t.stopPropagation(),document.querySelectorAll(".group-admin-card").forEach(o=>o.classList.remove("drag-hover")),document.querySelectorAll("#unassignedDropZone").forEach(o=>{o.style.borderColor="var(--border-color)"});let i=this.draggedStudentUid||window.__draggedStudentUid;!i&&t.dataTransfer&&(i=t.dataTransfer.getData("text/plain")),i&&(this.moveStudentToGroup(i,e),this.draggedStudentUid=null,window.__draggedStudentUid=null,this.draggedFromGroupId=null)}async promptRenameGroup(t,e){const i=await window.boardDialog.prompt("請輸入新的小組名稱：",e,{title:"修改小組名稱",maxLength:40});i&&i.trim()&&this.updateGroupInfo(t,{name:i.trim()})}openAutoGroupModal(t={}){this.openModal("adminAutoGroupModal");const e=this.getOnlineStudentUidsSet().size,i=Object.keys(this.getAllStudentsMap()).length,o=document.getElementById("autoGroupStudentCountInfo");o&&(o.innerHTML=`名冊總額：<strong>${i}</strong> 人 · 目前線上連線中：<strong style="color: #10b981;">${e}</strong> 人`)}closeAutoGroupModal(){this.closeModal("adminAutoGroupModal")}async confirmAutoGroup(){const t=document.querySelector('input[name="autoGroupMode"]:checked'),e=t?t.value:"bySize",i=document.getElementById("autoGroupValueInput"),o=parseInt(i?i.value:4,10)||4,s=document.querySelector('input[name="autoGroupScope"]:checked'),p=s?s.value:"all",r=document.querySelector('input[name="autoGroupUnassigned"]:checked'),l=r?r.value:"keep",n=document.getElementById("autoGroupNameInput"),a=n&&n.value.trim()||`分組活動 (${new Date().toLocaleTimeString("zh-TW",{hour:"2-digit",minute:"2-digit"})})`;this.closeAutoGroupModal(),await this.createAutoGroups({mode:e,value:o,scope:p,unassignedHandling:l,setName:a})}async openHistoryModal(){this.openModal("adminGroupHistoryModal"),await this.fetchHistoryGroupSets(),this.renderHistoryModalList()}closeHistoryModal(){this.closeModal("adminGroupHistoryModal")}renderHistoryModalList(){const t=document.getElementById("adminGroupHistoryListContainer");if(t){if(!this.historyGroupSets||this.historyGroupSets.length===0){t.innerHTML=`
          <div style="text-align: center; color: var(--text-secondary); font-size: 14px; padding: 40px; background: var(--bg-input); border-radius: 10px;">
            🌱 尚無歷史分組記錄。可將目前的活躍小組儲存為歷史記錄以供往後重新套用。
          </div>
        `;return}t.innerHTML=this.historyGroupSets.map(e=>{const i=this.jsAttr(e.id),o=this.escapeHtml(e.name),s=e.createdAt?new Date(e.createdAt).toLocaleString("zh-TW"):"";return`
          <div style="background: var(--bg-input); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
            <div>
              <div style="font-weight: bold; font-size: 15px; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                <span>📁 ${o}</span>
                <span style="font-size: 14px; font-weight: normal; color: var(--text-secondary);">${s}</span>
              </div>
              <div style="font-size: 14px; color: var(--text-secondary); margin-top: 4px;">
                共 <strong>${e.groupCount||0}</strong> 組 · 組員 <strong>${e.assignedCount||0}</strong> 人
              </div>
            </div>

            <div style="display: flex; gap: 6px; align-items: center;">
              <button type="button" class="presentation-tool-btn purple" onclick="window.groupManager.promptLoadHistorySet('${i}', '${o}')" style="font-size: 14px; padding: 5px 12px; border-radius: 6px;" title="套用此歷史分組為課堂當前組別">
                🔄 重新套用
              </button>
              <button type="button" class="presentation-tool-btn" onclick="window.groupManager.deleteHistoryGroupSet('${i}')" style="font-size: 14px; padding: 5px 10px; border-radius: 6px; color: #ef4444;" title="刪除此筆記錄">
                🗑️
              </button>
            </div>
          </div>
        `}).join("")}}async promptLoadHistorySet(t,e){const i=await window.boardDialog.choose("尚未上線的同學要如何處理？",[{label:"保留在原組別，等候上線",value:"keep",primary:!0},{label:"只排入目前線上的同學",value:"unassign"}],{title:`重新套用歷史分組「${e}」`,icon:"🗂️"});i&&(this.closeHistoryModal(),this.loadHistoryGroupSet(t,{unassignedHandling:i}))}async openSaveHistoryModal(){const t=this.activeGroupSet&&this.activeGroupSet.name||`課堂分組 (${new Date().toLocaleDateString("zh-TW")})`,e=await window.boardDialog.prompt("請輸入此分組方案的歷史記錄名稱：",t,{title:"儲存為歷史分組",icon:"💾",maxLength:60});e&&e.trim()&&this.saveCurrentToHistory(e.trim())}openLeaderboardModal(){if(!this.activeGroupSet||!this.activeGroupSet.groups||Object.keys(this.activeGroupSet.groups).length===0){this.app&&this.app.showNotification&&this.app.showNotification("⚠️ 目前尚無任何小組組別，請先點擊「自動分組」或手動建立小組。");return}this.openModal("adminGroupLeaderboardModal"),this.renderLeaderboardModal()}closeLeaderboardModal(){this.closeModal("adminGroupLeaderboardModal"),document.fullscreenElement&&document.exitFullscreen().catch(()=>{});const t=document.getElementById("btnGroupLeaderboardFullscreen");t&&(t.textContent="⛶ 全螢幕",t.classList.remove("active","is-fullscreen-active"))}toggleLeaderboardFullscreen(){const t=document.getElementById("adminGroupLeaderboardModal"),e=document.getElementById("btnGroupLeaderboardFullscreen");t&&(document.fullscreenElement?document.exitFullscreen().then(()=>{e&&(e.textContent="⛶ 全螢幕",e.classList.remove("active","is-fullscreen-active"))}).catch(()=>{}):t.requestFullscreen().then(()=>{e&&(e.textContent="🗗 恢復為視窗",e.classList.add("active","is-fullscreen-active"))}).catch(i=>{console.error("進入全螢幕失敗:",i)}))}renderLeaderboardModal(){if(!document.getElementById("adminGroupLeaderboardModal"))return;const e=this.getActiveClassCode(),i=document.getElementById("adminGroupLeaderboardScopeBadge");if(i&&(i.textContent=e?`🏫 班級：${e}`:"🌱 一次性課堂"),!this.activeGroupSet||!this.activeGroupSet.groups)return;const o=this.getAllStudentsMap(),s=Object.values(this.activeGroupSet.groups);s.sort((n,a)=>{const d=parseInt(n.points,10)||0,u=parseInt(a.points,10)||0;return u!==d?u-d:(n.name||"").localeCompare(a.name||"")});const p=document.getElementById("adminGroupLeaderboardCount");p&&(p.textContent=`共 ${s.length} 組`);const r=document.getElementById("adminGroupPodiumContainer");if(r){const n=s[0]||null,a=s[1]||null,d=s[2]||null,u=(h,v,g,c,f,m)=>{if(!h)return`
              <div style="flex: 1; max-width: 220px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end;">
                <div style="width: 100%; height: ${g}px; background: var(--bg-input); border: 2px dashed var(--border-color); border-radius: 14px 14px 0 0; display: flex; align-items: center; justify-content: center; color: var(--text-muted); font-size: 14px;">
                  虛位以待
                </div>
              </div>
            `;const y=this.jsAttr(h.id),G=h.color||"#3B82F6",S=parseInt(h.points,10)||0,w=h.memberUids||[],x=h.captainUid&&o[h.captainUid]?o[h.captainUid].name:"";return`
            <div style="flex: 1; max-width: 240px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; animation: fadeInUp 0.4s ease;">
              <!-- 頂部榮譽圖示與小組名 -->
              <div style="margin-bottom: 8px; text-align: center; width: 100%;">
                <div style="font-size: 32px; filter: drop-shadow(0 4px 6px rgba(0,0,0,0.15)); margin-bottom: 2px;">${c}</div>
                <div style="font-weight: bold; font-size: 16px; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 4px;" title="${this.escapeHtml(h.name)}">
                  ${this.escapeHtml(h.name)}
                </div>
                <div style="display: flex; align-items: center; justify-content: center; gap: 4px; margin-top: 4px;">
                  <span style="font-size: 20px; font-weight: 900; color: ${f};">⭐️ ${S}</span>
                  <span style="font-size: 14px; color: var(--text-secondary);">分</span>
                </div>
              </div>

              <!-- 頒獎柱柱體 -->
              <div style="width: 100%; height: ${g}px; background: ${m}; border-top: 4px solid ${G}; border-radius: 14px 14px 0 0; box-shadow: 0 8px 16px rgba(0,0,0,0.08); display: flex; flex-direction: column; align-items: center; justify-content: space-between; padding: 10px 8px; box-sizing: border-box; text-align: center;">
                <div style="font-weight: 900; font-size: 18px; color: ${f}; letter-spacing: 1px;">
                  第 ${v} 名
                </div>
                <div style="font-size: 14px; color: var(--text-secondary); width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                  ${x?`👑 組長：${this.escapeHtml(x)}`:`組員 ${w.length} 人`}
                </div>
                <button type="button" class="presentation-tool-btn" onclick="window.groupManager.openGroupPointsModal('${y}')" style="font-size: 14px; padding: 5px 10px; border-radius: 6px; background: var(--bg-card); color: var(--text-primary); border: 1px solid var(--border-color);">
                  ⭐ 給點
                </button>
              </div>
            </div>
          `};r.innerHTML=`
          <div style="display: flex; align-items: flex-end; justify-content: center; gap: 14px; min-height: 230px; padding: 10px 4px 0 4px; border-bottom: 2px solid var(--border-color); margin-bottom: 8px;">
            ${u(a,2,140,"🥈","#64748b","linear-gradient(180deg, rgba(203, 213, 225, 0.45) 0%, rgba(203, 213, 225, 0.15) 100%)")}
            ${u(n,1,185,"🥇","#d97706","linear-gradient(180deg, rgba(254, 240, 138, 0.55) 0%, rgba(254, 240, 138, 0.15) 100%)")}
            ${u(d,3,115,"🥉","#b45309","linear-gradient(180deg, rgba(254, 215, 170, 0.45) 0%, rgba(254, 215, 170, 0.15) 100%)")}
          </div>
        `}const l=document.getElementById("adminGroupLeaderboardList");l&&(l.innerHTML=s.map((n,a)=>{const d=a+1,u=this.jsAttr(n.id),h=n.color||"#3B82F6",v=parseInt(n.points,10)||0,g=n.memberUids||[],c=g.map(m=>o[m]?o[m].name:"同學").join("、");let f=`<span style="width: 28px; height: 28px; border-radius: 50%; background: var(--bg-input); color: var(--text-primary); display: inline-flex; align-items: center; justify-content: center; font-weight: bold; font-size: 14px; border: 1px solid var(--border-color);">${d}</span>`;return d===1?f='<span style="font-size: 22px;">🥇</span>':d===2?f='<span style="font-size: 22px;">🥈</span>':d===3&&(f='<span style="font-size: 22px;">🥉</span>'),`
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; background: var(--bg-card); border: 1px solid var(--border-color); border-left: 5px solid ${h}; border-radius: 10px; padding: 10px 14px; box-shadow: var(--shadow);">
              <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1;">
                <div style="flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 32px;">
                  ${f}
                </div>
                <div style="min-width: 0; flex: 1;">
                  <div style="display: flex; align-items: center; gap: 8px;">
                    <span style="font-weight: bold; font-size: 15px; color: var(--text-primary);">${this.escapeHtml(n.name)}</span>
                    <span style="font-size: 14px; color: var(--text-secondary); background: var(--bg-input); padding: 2px 7px; border-radius: 6px;">${g.length} 人</span>
                  </div>
                  <div style="font-size: 14px; color: var(--text-muted); margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${this.escapeHtml(c)}">
                    ${c?`組員：${this.escapeHtml(c)}`:"尚無組員"}
                  </div>
                </div>
              </div>

              <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
                <div style="font-size: 17px; font-weight: bold; color: #d97706; display: flex; align-items: center; gap: 4px;">
                  <span>⭐️</span>
                  <span>${v}</span>
                  <span style="font-size: 14px; color: var(--text-secondary); font-weight: normal;">點</span>
                </div>
                <button type="button" class="presentation-tool-btn" onclick="window.groupManager.openGroupPointsModal('${u}')" style="font-size: 14px; padding: 4px 10px; border-radius: 6px;">
                  ⭐ 給點
                </button>
              </div>
            </div>
          `}).join(""))}openGroupPointsModal(t){if(!this.activeGroupSet||!this.activeGroupSet.groups||!this.activeGroupSet.groups[t])return;const e=this.activeGroupSet.groups[t];this.currentPointsGroupIds=[t];const i=document.getElementById("adminGroupPointsTargetInfo");if(i){const p=this.getAllStudentsMap(),r=e.memberUids||[],l=r.map(d=>p[d]?p[d].name:"同學").join("、"),n=e.color||"#3B82F6",a=parseInt(e.points,10)||0;i.innerHTML=`
          <div style="display: flex; align-items: center; gap: 10px;">
            <div style="width: 14px; height: 14px; border-radius: 50%; background: ${n}; flex-shrink: 0;"></div>
            <div style="font-size: 15px; font-weight: bold; color: var(--text-primary);">【${this.escapeHtml(e.name)}】</div>
            <div style="font-size: 14px; color: var(--text-secondary); background: var(--bg-card); border: 1px solid var(--border-color); padding: 2px 8px; border-radius: 6px;">
              共 ${r.length} 人 · 現有 ${a} 點
            </div>
          </div>
          <div style="font-size: 14px; color: var(--text-muted); margin-top: 6px; line-height: 1.4;">
            組員：${l?this.escapeHtml(l):"無成員"}
          </div>
        `}const o=document.getElementById("adminGroupPointsDeltaInput");o&&(o.value="2");const s=document.getElementById("adminGroupPointsReasonInput");s&&(s.value="團隊互助合作"),this.openModal("adminGroupPointsModal")}closeGroupPointsModal(){this.closeModal("adminGroupPointsModal"),this.currentPointsGroupIds=[]}setGroupPointsDelta(t){const e=document.getElementById("adminGroupPointsDeltaInput");e&&(e.value=t)}setGroupPointsReason(t){const e=document.getElementById("adminGroupPointsReasonInput");e&&(e.value=t)}openBatchGroupPointsModal(){if(!this.activeGroupSet||!this.activeGroupSet.groups||Object.keys(this.activeGroupSet.groups).length===0){this.app&&this.app.showNotification&&this.app.showNotification("⚠️ 目前尚無任何小組組別，無法進行批次給點。");return}this.batchSelectedGroupIds=new Set(Object.keys(this.activeGroupSet.groups)),this.renderBatchGroupSelectList(),this.openModal("adminBatchGroupSelectModal")}closeBatchGroupSelectModal(){this.closeModal("adminBatchGroupSelectModal")}renderBatchGroupSelectList(){const t=document.getElementById("adminBatchGroupSelectList");if(!t||!this.activeGroupSet||!this.activeGroupSet.groups)return;const e=this.getAllStudentsMap(),i=Object.values(this.activeGroupSet.groups);t.innerHTML=i.map(o=>{const s=this.jsAttr(o.id),p=this.batchSelectedGroupIds.has(o.id),r=o.color||"#3B82F6",l=o.memberUids||[],n=l.map(d=>e[d]?e[d].name:"同學").join("、"),a=parseInt(o.points,10)||0;return`
          <label style="display: flex; align-items: center; gap: 10px; background: var(--bg-card); border: 1px solid var(--border-color); border-left: 4px solid ${r}; border-radius: 8px; padding: 8px 12px; cursor: pointer; margin: 0;">
            <input type="checkbox" value="${s}" ${p?"checked":""} onchange="window.groupManager.toggleBatchGroupSelect('${s}', this.checked)" style="width: 17px; height: 17px; cursor: pointer;">
            <div style="flex: 1; min-width: 0;">
              <div style="display: flex; align-items: center; gap: 6px;">
                <span style="font-weight: bold; font-size: 14px; color: var(--text-primary);">${this.escapeHtml(o.name)}</span>
                <span style="font-size: 14px; color: var(--text-secondary);">(${l.length}人 · ${a}點)</span>
              </div>
              <div style="font-size: 14px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                ${n?this.escapeHtml(n):"無組員"}
              </div>
            </div>
          </label>
        `}).join("")}toggleBatchGroupSelect(t,e){e?this.batchSelectedGroupIds.add(t):this.batchSelectedGroupIds.delete(t)}toggleBatchSelectAllGroups(){if(!this.activeGroupSet||!this.activeGroupSet.groups)return;const t=Object.keys(this.activeGroupSet.groups);this.batchSelectedGroupIds.size===t.length?this.batchSelectedGroupIds.clear():this.batchSelectedGroupIds=new Set(t),this.renderBatchGroupSelectList()}confirmBatchGroupSelection(){if(this.batchSelectedGroupIds.size===0){this.app&&this.app.showNotification&&this.app.showNotification("⚠️ 請至少勾選 1 個小組進行給點！");return}this.currentPointsGroupIds=Array.from(this.batchSelectedGroupIds),this.closeModal("adminBatchGroupSelectModal");const t=document.getElementById("adminGroupPointsTargetInfo");if(t){const o=this.currentPointsGroupIds.map(r=>this.activeGroupSet.groups[r]).filter(Boolean),s=o.map(r=>r.name).join("、");let p=0;o.forEach(r=>{p+=(r.memberUids||[]).length}),t.innerHTML=`
          <div style="font-size: 15px; font-weight: bold; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
            <span>👥 批次多選給點</span>
            <span style="font-size: 14px; background: rgba(59, 130, 246, 0.15); color: #2563eb; padding: 2px 8px; border-radius: 6px;">
              已選取 ${o.length} 個小組 · 共 ${p} 人
            </span>
          </div>
          <div style="font-size: 14px; color: var(--text-secondary); margin-top: 6px; line-height: 1.4;">
            對象組別：${this.escapeHtml(s)}
          </div>
        `}const e=document.getElementById("adminGroupPointsDeltaInput");e&&(e.value="2");const i=document.getElementById("adminGroupPointsReasonInput");i&&(i.value="團隊互助合作"),this.openModal("adminGroupPointsModal")}async submitGroupPoints(){if(!this.currentPointsGroupIds||this.currentPointsGroupIds.length===0){this.closeGroupPointsModal();return}const t=document.getElementById("adminGroupPointsDeltaInput"),e=parseInt(t?t.value:"0",10);if(isNaN(e)||e===0){this.app&&this.app.showNotification&&this.app.showNotification("⚠️ 請輸入有效的加減點數（不可為 0）！");return}const i=document.querySelector('input[name="adminGroupPointsMode"]:checked'),o=i?i.value:"both",s=document.getElementById("adminGroupPointsReasonInput"),p=s&&s.value.trim()?s.value.trim():"小組表現優異",r=[...this.currentPointsGroupIds];this.closeGroupPointsModal();let l=0,n=0;for(const d of r){if(!this.activeGroupSet||!this.activeGroupSet.groups||!this.activeGroupSet.groups[d])continue;const u=this.activeGroupSet.groups[d];if(n++,(o==="both"||o==="pool")&&await this.addGroupPoints(d,e,p,!1),o==="both"||o==="members"){const h=u.memberUids||[];for(const v of h){l++;const g=`小組【${u.name}】獎勵：${p}`;this.app&&typeof this.app.adminQuickAdjustPoints=="function"&&await this.app.adminQuickAdjustPoints(v,e,g)}}}this.renderAdminPanel();const a=document.getElementById("adminGroupLeaderboardModal");if(a&&a.style.display!=="none"&&this.renderLeaderboardModal(),this.app&&this.app.showNotification){const d=e>0?`+${e}`:e;let u="";o==="both"?u=`🎉 已完成 ${n} 個小組加分 (${d} 點)，並同步獎勵 ${l} 位組員個人點數！`:o==="members"?u=`🎉 已為 ${n} 個小組共 ${l} 位組員發放個人點數 (${d} 點)！`:u=`🎉 已為 ${n} 個小組小組池增減 ${d} 點！`,this.app.showNotification(u)}}openTransferModal(t){if(!this.activeGroupSet||!this.activeGroupSet.groups||!this.activeGroupSet.groups[t])return;const e=this.activeGroupSet.groups[t];this.currentTransferGroupId=t,this.openModal("adminGroupTransferModal");const i=document.getElementById("groupTransferTargetInfo");i&&(i.innerHTML=`
          目標小組：<strong style="color: ${e.color||"var(--accent-color)"}; font-size: 15px;">${this.escapeHtml(e.name)}</strong>
          · 目前小組累計積分：<strong style="color: #d97706; font-size: 15px;">⭐️ ${e.points||0} 點</strong>
          · 成員人數：<strong>${(e.memberUids||[]).length}</strong> 人
        `)}closeTransferModal(){this.closeModal("adminGroupTransferModal"),this.currentTransferGroupId=null}async confirmTransferPoints(){const t=this.currentTransferGroupId;if(!t)return;const e=document.querySelector('input[name="groupTransferMethod"]:checked'),i=e?e.value:"split",o=document.getElementById("chkGroupTransferReset"),s=o?o.checked:!0,p=document.getElementById("groupTransferReasonInput"),r=p&&p.value.trim()||"小組積分結算分配";this.closeTransferModal(),await this.transferGroupPointsToMembers(t,{method:i,reason:r,resetGroupPoints:s})}jsAttr(t){return this.escapeHtml(String(t??"").replace(/\\/g,"\\\\").replace(/'/g,"\\'"))}escapeHtml(t){return t?String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"):""}}window.GroupManager=b,window.groupManager=new b,document.addEventListener("board-ready",()=>{window.app&&window.groupManager.init(window.app)})})();
