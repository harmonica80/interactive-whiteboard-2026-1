(function(A){"use strict";function g(c){return String(c??"").replace(/[&<>'"]/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"})[t])}function I(){let c=document.getElementById("songQuizAudioWrapper");return c||(c=document.createElement("div"),c.id="songQuizAudioWrapper",c.className="song-player-shell",document.body.appendChild(c)),c}App.prototype.startSongQuizGame=function(e){this.focusGame=e;const t=document.getElementById("focusGameGrid");if(!t)return;if(e.playMode==="buzzer"){this.initBuzzerSongQuiz(e);return}const i=document.getElementById("focusNumberGridHeader"),n=document.getElementById("focusHelpBtn"),o=document.getElementById("focusHelpInfo"),d=document.getElementById("focusCurrentTarget")?.parentElement;i&&(i.style.display="none"),n&&(n.style.display="none"),o&&(o.textContent="",o.style.display="none"),d&&(d.style.display="none"),t.style.aspectRatio="auto",t.style.display="flex",t.style.flexDirection="column",t.style.gap="12px",t.style.width="100%",t.style.maxWidth="600px",t.style.maxHeight="none",t.style.height="auto",t.style.minHeight="auto",t.style.overflow="visible";const r=document.getElementById("focusNumberGridContainer");r&&(r.style.maxHeight="none",r.style.height="auto",r.style.flexShrink="0");const u=Array.isArray(e.questions)?e.questions:[];if(u.length===0){t.innerHTML='<div style="padding:24px; color:var(--danger-color); font-weight:bold; text-align:center;">題庫中無題目，請至題庫管理中心確認。</div>';return}this.focusHelpCount=0,this.focusHelpPenaltySeconds=0,this.songQuizState={gameKey:`${e.startTime||e.countdownStartTime||"start"}_${u.map(s=>s.id||s.title).join("_")}`,index:0,correctCount:0,answers:[],eliminated:new Set,revealedSinger:!1,answered:!1,isPlayingAudio:!1,audioRemainingSeconds:0,audioTimerInterval:null},this.focusStartTimeLocal=e.startTime||Date.now(),this.focusTimerInterval&&clearInterval(this.focusTimerInterval),this.focusTimerInterval=setInterval(()=>{const s=(Date.now()-(e.startTime||this.focusStartTimeLocal))/1e3+(this.focusHelpPenaltySeconds||0),a=document.getElementById("focusTimer");a&&(a.textContent=s.toFixed(2))},30),this.renderSongQuizQuestion()},App.prototype.renderSongQuizQuestion=function(){const e=this.songQuizState,t=this.focusGame,i=document.getElementById("focusGameGrid");if(!e||!t||!i)return;i.style.aspectRatio="auto",i.style.display="flex",i.style.flexDirection="column",i.style.gap="12px",i.style.width="100%",i.style.maxWidth="600px",i.style.maxHeight="none",i.style.height="auto",i.style.minHeight="auto",i.style.overflow="visible";const n=document.getElementById("focusNumberGridContainer");n&&(n.style.maxHeight="none",n.style.height="auto",n.style.flexShrink="0");const o=(t.questions||[])[e.index];if(!o)return;!e.answered&&!e.audioInitiated&&(e.audioInitiated=!0,this.playSongQuizAudio(o));const d=(o.options||[]).filter(p=>p!==o.title&&!e.eliminated.has(p)),r=e.isPlayingAudio,u=o.tag||(Array.isArray(o.tags)?o.tags.join(", "):"")||t.selectedTag||"精選歌單",s=(o.options||[]).map((p,l)=>{const f=e.eliminated.has(p),$=p===o.title,k=e.selectedOption===p;let z="var(--bg-card)",S="1.5px solid var(--border-color)",m="var(--text-primary)";e.answered&&$&&(z="rgba(52,199,89,0.15)",S="2px solid #34c759",m="#167a31"),e.answered&&k&&!$&&(z="rgba(255,59,48,0.12)",S="2px solid #ff3b30",m="#b42318");const B=f?"opacity:0.35; text-decoration:line-through; cursor:not-allowed;":"cursor:pointer;";return`
        <button type="button" class="song-quiz-option-btn" onclick="window.app.answerSongQuiz(${l})" ${e.answered||f?"disabled":""} style="border:${S}; background:${z}; color:${m}; ${B}">
          ${f?"✖ 已排除　":`${String.fromCharCode(65+l)}．`}${g(p)}
        </button>
      `}).join("");let a="";if(e.answered){const p=e.isCorrect;a=`
        <div style="margin-top:10px; padding:14px; border-radius:12px; background:${p?"rgba(52,199,89,0.1)":"rgba(255,149,0,0.1)"}; border:1px solid ${p?"#34c759":"#ff9500"}; line-height:1.6;">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
            <div style="font-weight:900; color:${p?"#167a31":"#b26a00"}; font-size:16px;">
              ${p?"🎉 答對了！太厲害了！":"❌ 答錯了！"}
            </div>
            <span style="font-size:14px; font-weight:bold; color:var(--text-secondary);">正解：【${g(o.title)}】</span>
          </div>
          <div style="font-size:14px; color:var(--text-primary); margin-top:6px; font-weight:bold;">
            🎤 演唱者：<span style="color:var(--accent-color);">${g(o.artist||"未知")}</span>
          </div>
          ${o.clue?`<div style="font-size:14px; color:var(--text-secondary); margin-top:4px;">💡 歌曲提示：${g(o.clue)}</div>`:""}
          
          <div style="margin-top:8px; display:flex; gap:10px; flex-wrap:wrap;">
            <a href="${g(o.youtubeUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; background:#ff0000; color:white; padding:5px 12px; border-radius:6px; font-size:14px; font-weight:bold; text-decoration:none;">
              ▶️ 在 YouTube 聆聽完整歌曲
            </a>
          </div>
        </div>
        <button type="button" onclick="window.app.nextSongQuizQuestion()" style="margin-top:10px; width:100%; padding:12px; border:none; border-radius:10px; background:var(--accent-color); color:white; font-size:16px; font-weight:900; cursor:pointer; box-shadow:0 3px 10px rgba(0,122,255,0.3);">
          ${e.index+1===t.questions.length?"🏁 查看全部解答與本局成績":"下一首 ➜"}
        </button>
      `}else t.allowHint!==!1?a=`
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:8px;">
          <button type="button" onclick="window.app.useSongQuizSingerHint()" ${e.revealedSinger?"disabled":""} style="padding:9px; border:none; border-radius:8px; background:#6366f1; color:white; font-size:14px; font-weight:bold; cursor:pointer; opacity:${e.revealedSinger?.45:1};">
            💡 提示歌手 (+5秒)
          </button>
          <button type="button" onclick="window.app.useSongQuizEliminationHint()" ${d.length===0?"disabled":""} style="padding:9px; border:none; border-radius:8px; background:#ff9500; color:white; font-size:14px; font-weight:bold; cursor:pointer; opacity:${d.length===0?.45:1};">
            ✂️ 刪除1個錯誤 (+5秒)
          </button>
        </div>
        ${e.revealedSinger?`<div style="background:rgba(99,102,241,0.1); border:1px solid #6366f1; padding:6px 10px; border-radius:8px; font-size:14px; color:#4f46e5; font-weight:bold; margin-top:6px; text-align:center;">🎤 提示歌手：${g(o.artist||"無提供歌手資訊")}</div>`:""}
        <div style="font-size:14px; color:var(--text-muted); text-align:center; margin-top:6px;">
          累計使用提示懲罰：+${this.focusHelpPenaltySeconds||0} 秒（已算入總耗時）
        </div>
      `:a="";i.innerHTML=`
      <div class="song-quiz-wrapper ${e.answered?"":"answering-mode"}">
        <div class="song-quiz-header">
          <span style="background:rgba(0,122,255,0.1); color:var(--accent-color); padding:4px 10px; border-radius:8px; font-size:14px; font-weight:bold;">
            🎵 第 ${e.index+1} / ${t.questions.length} 題
          </span>
          <span style="background:rgba(16,185,129,0.1); color:#10b981; padding:4px 10px; border-radius:8px; font-size:14px; font-weight:bold;">
            🏷️ ${g(u)}
          </span>
        </div>

        <div class="song-quiz-vinyl-card">
          <div class="song-quiz-vinyl-disk">
            <div style="width:100%; height:100%; border-radius:50%; background:radial-gradient(circle, #2a2a2a 20%, #111 60%, #000 100%); border:3px solid #333; box-shadow:0 6px 18px rgba(0,0,0,0.25); display:flex; align-items:center; justify-content:center; ${r?"animation: spinVinyl 3s linear infinite;":""}">
              <div style="width:36%; height:36%; border-radius:50%; background:var(--accent-color); border:2px solid #fff; display:flex; align-items:center; justify-content:center; color:white; font-size:14px;">
                🎵
              </div>
            </div>
          </div>

          <div class="song-quiz-vinyl-title" style="font-size:15px; font-weight:bold; color:var(--text-primary); margin-bottom:3px;">
            ${r?"🎧 歌曲片段播放中...":e.answered?"✅ 歌曲已揭曉":"⏸️ 試聽片段播放完畢"}
          </div>
          <div class="song-quiz-vinyl-subtitle" style="font-size:14px; color:var(--text-secondary); margin-bottom:8px;">
            ${r?`剩餘播放時間：<strong>${e.audioRemainingSeconds}</strong> 秒`:e.answered?"請瀏覽解析或進入下一題":"沒聽清楚嗎？可點擊下方重新播放！"}
          </div>

          <button type="button" onclick="window.app.replaySongQuizAudio()" style="padding:6px 14px; border-radius:20px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary); font-size:14px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:6px;">
            🔄 重新試聽歌曲片段
          </button>
        </div>

        <div id="songAudioStatus" role="status" class="song-audio-status"></div>
        <div class="song-quiz-options-list">
          ${s}
        </div>

        ${a}
      </div>

      <style>
        @keyframes spinVinyl {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      </style>
    `,this.songAudioStatus&&this.setSongAudioStatus(this.songAudioStatus.message,this.songAudioStatus.retry)};let w=null;function E(){return A.YT?.Player?Promise.resolve():w||(w=new Promise((c,e)=>{const t=setTimeout(()=>{w=null,e(new Error("YouTube 播放服務載入逾時"))},15e3),i=A.onYouTubeIframeAPIReady;if(A.onYouTubeIframeAPIReady=()=>{try{i?.()}finally{clearTimeout(t),c()}},!document.querySelector('script[src*="youtube.com/iframe_api"]')){const n=document.createElement("script");n.src="https://www.youtube.com/iframe_api",n.onerror=()=>{clearTimeout(t),n.remove(),w=null,e(new Error("無法載入 YouTube 播放服務"))},document.head.append(n)}}),w)}App.prototype.showSongAudioPlayer=function(){const e=I(),t=document.fullscreenElement||document.body;e.parentElement!==t&&t.append(e),e.classList.add("is-song-player-visible")},App.prototype.setSongAudioStatus=function(e,t=!1){this.songAudioStatus={message:e,retry:t};const i=document.getElementById("songAudioStatus");if(!i)return;i.replaceChildren();const n=document.createElement("span");if(n.textContent=e,i.append(n),t){const o=document.createElement("button");o.type="button",o.className="presentation-tool-btn",o.textContent="🔊 續播目前歌曲",o.onclick=()=>this.retrySongAudio(),i.append(o);const d=document.createElement("button");d.type="button",d.className="presentation-tool-btn",d.textContent="顯示播放器／廣告狀態",d.onclick=()=>this.showSongAudioPlayer(),i.append(d)}},App.prototype.ensureSongAudioPlayer=function(){return this.songAudioPlayerReady?this.songAudioPlayerReady:(this.songAudioPlayerReady=E().then(()=>new Promise((e,t)=>{const i=I(),n=document.createElement("div");n.id="songQuizHiddenIframe";const o=document.createElement("button");o.type="button",o.className="presentation-tool-btn song-player-close",o.textContent="✕ 關閉播放器",o.onclick=()=>i.classList.remove("is-song-player-visible"),i.replaceChildren(o,n);const d=setTimeout(()=>{this.songAudioPlayer?.destroy?.(),this.songAudioPlayer=null,this.songAudioReady=!1,this.songAudioPlayerReady=null,t(new Error("播放器尚未就緒，請重試"))},15e3);this.songAudioPlayer=new A.YT.Player(n,{width:200,height:200,playerVars:{autoplay:0,controls:1,playsinline:1,origin:location.origin},events:{onReady:()=>{clearTimeout(d),this.songAudioReady=!0,e(this.songAudioPlayer)},onAutoplayBlocked:()=>{this.songAudioRequest&&this.setSongAudioStatus("瀏覽器阻擋自動播放，請按「續播目前歌曲」。",!0)},onError:r=>{this.songAudioRequest&&this.setSongAudioStatus(`歌曲無法播放（代碼 ${r.data}），請重試或更換歌曲。`,!0)},onStateChange:r=>{const u=this.songAudioRequest;u&&(r.data===1?(clearTimeout(this.songAudioWatchdog),I().classList.remove("is-song-player-visible"),this.setSongAudioStatus("🎵 音樂播放中"),u.started||(u.started=!0,u.lastTime=performance.now(),this.isAdmin&&this.focusGame?.playMode==="buzzer"&&this.focusGame.buzzerRound?.status==="playing"&&db.ref("quiz/focusGame/buzzerRound").update({playStartedAt:Date.now()}).catch(()=>{}))):r.data===3?this.setSongAudioStatus("正在緩衝音樂，請稍候…"):r.data===0&&(this.stopSongQuizAudio(),this.setSongAudioStatus("本段音樂已結束")))}}})})).catch(e=>{throw this.songAudioPlayerReady=null,e}),this.songAudioPlayerReady)},App.prototype.prepareSongAudio=function(e){if(!e||!this.isAdmin&&this.focusGame?.playMode==="buzzer"&&this.focusGame.audioMode!=="all")return;const t=e.youtubeId||this.parseYoutubeUrl?.(e.youtubeUrl)?.videoId;if(!t)return;const i=this.songAudioGeneration||0;this.ensureSongAudioPlayer().then(n=>{this.songAudioRequest||i!==(this.songAudioGeneration||0)||(this.songAudioVideoId!==t&&(n.cueVideoById({videoId:t,startSeconds:Number(e.startTime)||0}),this.songAudioVideoId=t,this.songAudioPreparedStart=Number(e.startTime)||0),this.setSongAudioStatus(this.focusGame?.playMode==="buzzer"&&this.focusGame.buzzerRound?.audioAction==="pause"?"音樂已暫停，請按繼續播放。":"音樂已準備，請按開始播放。"))}).catch(n=>this.setSongAudioStatus(n.message,!0))},App.prototype.playSongQuizAudio=function(e,t){if(!e)return;if(this.focusGame?.playMode==="buzzer"&&!this.isAdmin&&this.focusGame.audioMode!=="all"){this.stopSongQuizAudio();return}this.stopSongQuizAudio();const i=this.songAudioGeneration,n=e.youtubeId||this.parseYoutubeUrl?.(e.youtubeUrl)?.videoId;if(!n){this.setSongAudioStatus("歌曲缺少影片網址，請更換歌曲。");return}const o=typeof t=="number"?Math.max(0,t):Math.max(0,Number(e.startTime)||0),d=Math.max(3,Math.min(120,Number(e.duration)||60)-Math.max(0,o-(Number(e.startTime)||0))),r={question:e,start:o,videoId:n,remaining:d,started:!1};this.songAudioRequest=r,this.setSongAudioStatus("正在載入音樂，請稍候…");const u=s=>{if(!(i!==this.songAudioGeneration||this.songAudioRequest!==r)){if(s.unMute(),s.setVolume(100),this.songAudioVideoId===n){const a=s.getPlayerState();!(a===2&&Math.abs((s.getCurrentTime?.()||0)-o)<1.5)&&(a!==5||this.songAudioPreparedStart!==o)&&s.seekTo(o,!0),s.playVideo()}else s.loadVideoById({videoId:n,startSeconds:o}),this.songAudioVideoId=n;this.watchSongAudioStart(r,s),this.songAudioTick=setInterval(()=>{if(this.songAudioRequest!==r)return;const a=performance.now();s.getPlayerState()===1&&r.lastTime&&(r.remaining-=Math.max(0,a-r.lastTime)/1e3),r.lastTime=a,this.songQuizState&&(this.songQuizState.isPlayingAudio=s.getPlayerState()===1,this.songQuizState.audioRemainingSeconds=Math.max(0,Math.ceil(r.remaining))),r.remaining<=0&&(this.stopSongQuizAudio(),this.setSongAudioStatus("本段音樂已結束"))},250)}};this.songAudioReady&&this.songAudioPlayer?u(this.songAudioPlayer):this.ensureSongAudioPlayer().then(u).catch(s=>{this.songAudioRequest===r&&this.setSongAudioStatus(s.message,!0)})},App.prototype.watchSongAudioStart=function(e,t){const i=()=>this.songAudioRequest===e&&!e.started;clearTimeout(this.songAudioWatchdog),this.songAudioWatchdog=setTimeout(()=>{i()&&([1,3].includes(t.getPlayerState())||t.playVideo(),this.songAudioWatchdog=setTimeout(()=>{if(i()){if(t.getPlayerState()===5){this.setSongAudioStatus("音樂尚未開始，請按「續播目前歌曲」。",!0);return}this.showSongAudioPlayer(),this.setSongAudioStatus("音樂尚未開始：右下角播放器如有廣告，請按略過；如顯示暫停，請按播放。開始後會自動收起。",!0)}},2e3))},1500)},App.prototype.getSongAudioPosition=function(e,t){const i=Number(e.audioSeekTime!=null?e.audioSeekTime:t?.startTime||0),n=this.songAudioRequest;if(n){const o=n.started?Number(this.songAudioPlayer?.getCurrentTime?.()):i;return Number.isFinite(o)?Math.round(o*10)/10:i}return Math.round(i+(e.playStartedAt?Math.max(0,Date.now()-e.playStartedAt):0)/1e3)},App.prototype.retrySongAudio=function(){if(!(this.focusGame?.playMode==="buzzer"&&!this.isAdmin&&this.focusGame.audioMode!=="all")){if(this.songAudioRequest&&this.songAudioReady&&this.songAudioPlayer){const e=this.songAudioRequest;this.setSongAudioStatus("已送出續播指令，請稍候…"),this.songAudioPlayer.unMute(),this.songAudioPlayer.setVolume(100),this.songAudioPlayer.playVideo(),e.started||this.watchSongAudioStart(e,this.songAudioPlayer);return}if(this.focusGame?.playMode==="buzzer")if(this.isAdmin){const e=this.focusGame.buzzerRound||{};this.teacherBuzzerAction(e.status==="playing"?"restart":e.status==="answered_wrong"?"resume":"play")}else this.focusGame.audioMode==="all"&&this.playSongQuizAudio(this.focusGame.questions?.[this.focusGame.currentQuestionIndex||0],Number(this.focusGame.buzzerRound?.audioSeekTime)||0);else this.songQuizState&&this.playSongQuizAudio(this.focusGame?.questions?.[this.songQuizState.index])}},App.prototype.stopSongQuizAudio=function(){this.songAudioGeneration=(this.songAudioGeneration||0)+1,this.songAudioRequest=null,document.getElementById("songQuizAudioWrapper")?.classList.remove("is-song-player-visible"),clearTimeout(this.songAudioWatchdog),clearInterval(this.songAudioTick),clearTimeout(this.buzzerAudioTimeout),this.buzzerAudioTimeout=null,this.songQuizState&&(this.songQuizState.isPlayingAudio=!1,clearInterval(this.songQuizState.audioTimerInterval),this.songQuizState.audioTimerInterval=null);try{this.songAudioPlayer?.pauseVideo?.()}catch{}for(const e of["songQuizAudio","songQuizBuzzerAudio"]){try{this[e]?.pause()}catch{}this[e]=null}},App.prototype.replaySongQuizAudio=function(){const e=this.songQuizState,t=this.focusGame;if(!e||!t)return;const i=(t.questions||[])[e.index];i&&(this.playSongQuizAudio(i),this.renderSongQuizQuestion())},App.prototype.answerSongQuiz=function(e){const t=this.songQuizState,i=this.focusGame;if(!t||!i||t.answered)return;const n=(i.questions||[])[t.index];if(!n)return;const o=(n.options||[])[e],d=o===n.title;t.answered=!0,t.selectedOption=o,t.isCorrect=d,d&&t.correctCount++,t.answers.push({questionId:n.id||n.title,title:n.title,artist:n.artist||"",selectedOption:o,correctOption:n.title,correct:d}),typeof this.playFocusSound=="function"&&this.playFocusSound(d?"correct":"wrong"),this.stopSongQuizAudio(),this.renderSongQuizQuestion()},App.prototype.useSongQuizSingerHint=function(){const e=this.songQuizState;!e||e.answered||e.revealedSinger||this.focusGame?.allowHint===!1||(e.revealedSinger=!0,this.focusHelpCount=(this.focusHelpCount||0)+1,this.focusHelpPenaltySeconds=(this.focusHelpPenaltySeconds||0)+5,this.renderSongQuizQuestion())},App.prototype.useSongQuizEliminationHint=function(){const e=this.songQuizState,t=this.focusGame;if(!e||!t||e.answered||t.allowHint===!1)return;const i=(t.questions||[])[e.index];if(!i)return;const n=(i.options||[]).filter(d=>d!==i.title&&!e.eliminated.has(d));if(n.length===0)return;const o=Math.floor(Math.random()*n.length);e.eliminated.add(n[o]),this.focusHelpCount=(this.focusHelpCount||0)+1,this.focusHelpPenaltySeconds=(this.focusHelpPenaltySeconds||0)+5,this.renderSongQuizQuestion()},App.prototype.nextSongQuizQuestion=function(){const e=this.songQuizState,t=this.focusGame;if(!(!e||!t)){if(this.stopSongQuizAudio(),e.index+1>=(t.questions||[]).length){this.finishSongQuizGame();return}e.index++,e.answered=!1,e.audioInitiated=!1,e.selectedOption=null,e.isCorrect=!1,e.eliminated=new Set,e.revealedSinger=!1,this.renderSongQuizQuestion()}},App.prototype.finishSongQuizGame=function(){const e=this.songQuizState;if(!e||e.submitted)return;e.submitted=!0,this.stopSongQuizAudio(),this.focusTimerInterval&&clearInterval(this.focusTimerInterval),this.focusTimerInterval=null;const t=this.focusGame,i=this.getUserId(),n=this.getCurrentUserName?.()||"同學",o=Date.now(),d=this.focusStartTimeLocal||t&&t.startTime||o,r=(o-d)/1e3+(this.focusHelpPenaltySeconds||0),u=Math.max(.1,Number(r.toFixed(2))||.1),s={name:n,userName:n,avatar:this.getCurrentUserAvatar(),answers:e.answers,score:e.correctCount,totalQuestions:(t.questions||[]).length,timeSpent:u,completedAt:firebase.database.ServerValue.TIMESTAMP,status:"correct",gameType:"songQuiz",playMode:"self",tag:t.selectedTag||"全部歌單",helpCount:this.focusHelpCount||0,penaltySeconds:this.focusHelpPenaltySeconds||0},a={...this.focusGame?.results||t?.results||{},[i]:s},p={...this.focusGame||t||{},results:a};this.focusGame=p;const l=document.getElementById("focusPlayingLeaderboardSection");l&&(l.style.display="none"),this.renderSongQuizCompleted(p,s),db.ref(`quiz/focusGame/results/${i}`).set(s).then(()=>{this.showNotification("完成",`聽歌搶答完成！答對 ${e.correctCount}／${t.questions.length} 題！`),document.getElementById("songQuizSelfRankList")&&this.renderFocusGameLeaderboard("songQuizSelfRankList",this.focusGame?.results||a)}).catch(f=>{this.showNotification("錯誤",`送出成績失敗：${f.message}`)})},App.prototype.renderSongQuizCompleted=function(e,t){const i=document.getElementById("focusGameGrid");if(!i)return;const n=document.getElementById("focusPlayingLeaderboardSection");n&&(n.style.display="none");const o=t.answers||[],d=Number(t.score)||0,r=Number(t.totalQuestions)||(e.questions||[]).length,u=new Map(o.map(s=>[s.questionId,s]));if(i.style.display="flex",i.style.flexDirection="column",i.style.gap="14px",i.style.width="100%",i.style.maxWidth="600px",i.innerHTML=`
      <div style="padding:18px; border-radius:14px; background:rgba(52,199,89,0.12); border:1px solid #34c759; width:100%; box-sizing:border-box; text-align:center;">
        <div style="font-size:22px; font-weight:900; color:#167a31;">🎉 恭喜完成！答對 ${d}／${r} 題</div>
        <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">
          總耗時：<strong>${Number(t.timeSpent||0).toFixed(2)}</strong> 秒（含提示加罰 ${t.penaltySeconds||0} 秒）
        </div>
        <div style="font-size:14px; color:var(--text-muted); margin-top:4px;">
          以下為本局歌曲清單與正解，可點擊在 YouTube 欣賞完整 MV！
        </div>
      </div>

      ${(e.questions||[]).map((s,a)=>{const p=u.get(s.id||s.title),l=p?.correct;return`
          <div style="padding:16px; border-radius:12px; background:var(--bg-card); border:1px solid var(--border-color); width:100%; box-sizing:border-box;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
              <span style="font-size:14px; color:var(--text-secondary); font-weight:bold;">第 ${a+1} 題・${g(s.tag||"歌曲")}</span>
              <span style="font-size:14px;">${l?"✅ 答對":"❌ 答錯"}</span>
            </div>
            <div style="font-size:17px; font-weight:900; color:var(--text-primary); margin-bottom:4px;">
              🎵 ${g(s.title)}
            </div>
            <div style="font-size:14px; color:var(--accent-color); font-weight:bold; margin-bottom:6px;">
              🎤 演唱者：${g(s.artist||"未知")}
            </div>
            ${p&&!l?`<div style="font-size:14px; color:#b42318; margin-bottom:4px;">你的答案：${g(p.selectedOption||"未作答")}</div>`:""}
            ${s.clue?`<div style="font-size:14px; color:var(--text-secondary); line-height:1.5; margin-bottom:10px;">💡 ${g(s.clue)}</div>`:""}
            
            <a href="${g(s.youtubeUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; background:#ff0000; color:white; padding:6px 12px; border-radius:6px; font-size:14px; font-weight:bold; text-decoration:none;">
              ▶️ 在 YouTube 聆聽完整歌曲
            </a>
          </div>
        `}).join("")}

      <div style="margin-top:16px; padding:16px; border-radius:14px; background:var(--bg-card); border:1px solid var(--border-color); width:100%; box-sizing:border-box;">
        <h4 style="font-size:15px; margin:0 0 12px 0; color:var(--text-primary); display:flex; align-items:center; gap:6px; font-weight:bold;">
          🏆 全班即時成績排行榜
        </h4>
        <div id="songQuizSelfRankList" style="display:flex; flex-direction:column; gap:6px; max-height:260px; overflow-y:auto;">
          <!-- 排行榜由 renderFocusGameLeaderboard 自動填入 -->
        </div>
      </div>
    `,this.renderFocusGameLeaderboard){const s=e&&e.results&&Object.keys(e.results).length>0?e.results:t?{[this.getUserId()]:t}:null;this.renderFocusGameLeaderboard("songQuizSelfRankList",s)}},App.prototype.initBuzzerSongQuiz=function(e){this.focusGame=e,!this.isAdmin&&e?.audioMode!=="all"&&this.stopSongQuizAudio();const t=document.getElementById("focusGameGrid");if(!t)return;const i=document.getElementById("focusNumberGridHeader"),n=document.getElementById("focusHelpBtn"),o=document.getElementById("focusHelpInfo"),d=document.getElementById("focusCurrentTarget")?.parentElement;i&&(i.style.display="none"),n&&(n.style.display="none"),o&&(o.textContent="",o.style.display="none"),d&&(d.style.display="none"),t.style.aspectRatio="auto",t.style.display="flex",t.style.flexDirection="column",t.style.gap="14px",t.style.width="100%",t.style.maxWidth="600px",t.style.minHeight="auto",this.focusTimerInterval&&clearInterval(this.focusTimerInterval),this.focusTimerInterval=null,this.renderBuzzerSongQuizUI(e)},App.prototype.renderBuzzerSongQuizUI=function(e){const t=document.getElementById("focusGameGrid");if(!t||!e)return;this.focusGame=e;const i=document.getElementById("focusNumberGridHeader"),n=document.getElementById("focusHelpBtn"),o=document.getElementById("focusHelpInfo"),d=document.getElementById("focusCurrentTarget")?.parentElement;i&&(i.style.display="none"),n&&(n.style.display="none"),o&&(o.textContent="",o.style.display="none"),d&&(d.style.display="none"),t.style.aspectRatio="auto",t.style.display="flex",t.style.flexDirection="column",t.style.gap="12px",t.style.width="100%",t.style.maxWidth="600px",t.style.maxHeight="none",t.style.height="auto",t.style.minHeight="auto",t.style.overflow="visible";const r=document.getElementById("focusNumberGridContainer");r&&(r.style.maxHeight="none",r.style.height="auto",r.style.flexShrink="0"),this.focusTimerInterval&&(clearInterval(this.focusTimerInterval),this.focusTimerInterval=null);const u=Array.isArray(e.questions)?e.questions:[],s=Number(e.currentQuestionIndex||0),a=u[s];if(!a||s>=u.length){this.renderBuzzerFinalLeaderboard(e);return}const p=e.buzzerRound||{status:"waiting"},l=p.status||"waiting",f=p.buzzedUser||null,$=p.eliminatedUsers||{},k=this.getUserId(),z=f&&f.uid===k,S=!!$[k],m=l==="waiting"&&p.audioAction==="pause";this.handleBuzzerAudioSync(a,p);const B=`${s}_${p?.timestamp||""}_${l}`;this.lastBuzzerSoundKey!==B&&(this.lastBuzzerSoundKey=B,l==="answered_correct"&&typeof this.playFocusSound=="function"?this.playFocusSound("correct"):l==="answered_wrong"&&typeof this.playFocusSound=="function"&&this.playFocusSound("wrong"));const P=l==="playing",H=a.tag||(Array.isArray(a.tags)?a.tags.join(", "):"")||e.selectedTag||"精選歌單",M=`
      <div class="song-quiz-header">
        <span style="background:rgba(0,122,255,0.1); color:var(--accent-color); padding:4px 10px; border-radius:8px; font-size:14px; font-weight:bold;">
          ⚡ 全班搶答：第 ${s+1} / ${u.length} 題
        </span>
        <span style="background:rgba(16,185,129,0.1); color:#10b981; padding:4px 10px; border-radius:8px; font-size:14px; font-weight:bold;">
          🏷️ ${g(H)}
        </span>
      </div>
    `;let v=m?"⏸️ 音樂已暫停":"⏸️ 等待老師開始播放歌曲...";l==="playing"&&(v="🎧 歌曲播放中，全班可按搶答！"),l==="buzzed"&&(v=`🔔 【${g(f?.name||"同學")}】搶答成功！音樂已暫停`),l==="answered_correct"&&(v=`🎉 【${g(f?.name||"同學")}】答對了！`),l==="answered_wrong"&&(v=`❌ 【${g(f?.name||"同學")}】答錯了！`),l==="revealed"&&(v="💡 答案已揭曉");const T=`
      <div class="song-quiz-vinyl-card">
        <div class="song-quiz-vinyl-disk">
          <div style="width:100%; height:100%; border-radius:50%; background:radial-gradient(circle, #2a2a2a 20%, #111 60%, #000 100%); border:3px solid #333; box-shadow:0 4px 14px rgba(0,0,0,0.25); display:flex; align-items:center; justify-content:center; ${P?"animation: spinVinyl 3s linear infinite;":""}">
            <div style="width:36%; height:36%; border-radius:50%; background:var(--accent-color); border:2px solid #fff; display:flex; align-items:center; justify-content:center; color:white; font-size:14px;">
              ${P?"🎵":l==="buzzed"?"⚡":"⏸️"}
            </div>
          </div>
        </div>
        <div class="song-quiz-vinyl-title" style="font-size:15px; font-weight:900; color:var(--text-primary); margin-bottom:3px;">
          ${v}
        </div>
        <div class="song-quiz-vinyl-subtitle" style="font-size:14px; color:var(--text-secondary);">
          ${l==="playing"?"聽出歌名了嗎？手速要快！":l==="buzzed"?"歌曲暫停中，等待搶答同學回答":"專注聆聽音樂辨識歌曲"}
        </div>
      </div>
    `,_=this.isAdmin&&l!=="waiting"?`
      <div class="song-quiz-answer-card"><div style="font-size:14px;font-weight:700;color:var(--text-primary);margin-bottom:8px;">同學的作答選項</div><div class="song-quiz-options-list">${(a.options||[]).map((b,x)=>`<div class="song-quiz-option-btn">${String.fromCharCode(65+x)}．${g(b)}</div>`).join("")}</div></div>`:"";let h="";if(this.isAdmin)l==="playing"?h=`
          <div style="padding:24px; text-align:center; background:rgba(0,122,255,0.06); border:1.5px dashed var(--accent-color); border-radius:14px;">
            <div style="font-size:18px; font-weight:900; color:var(--accent-color);">🎧 歌曲播放中，全班搶答進行中...</div>
            <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">等待同學按下搶答。若有同學搶到，音樂將自動暫停！</div>
          </div>
        `:l==="buzzed"?h=`
          <div style="padding:24px; text-align:center; background:rgba(0,122,255,0.06); border:1.5px solid var(--accent-color); border-radius:14px;">
            <div style="font-size:19px; font-weight:900; color:var(--accent-color);">
              🔔 【${g(f?.name||"同學")}】搶答成功！
            </div>
            <div style="font-size:14px; color:var(--text-secondary); margin-top:8px;">
              該同學正在作答中（限時 10 秒），音樂已全班暫停...
            </div>
          </div>
        `:l==="answered_wrong"?h=`
          <div style="padding:18px; text-align:center; background:rgba(255,59,48,0.1); border:1.5px solid #ff3b30; border-radius:12px;">
            <div style="font-size:18px; font-weight:900; color:#b42318;">
              ❌ 【${g(f?.name||"同學")}】答錯了！
            </div>
            <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">
              音樂目前維持暫停。請由下方主控台點選【繼續播放 (開放其餘同學繼續搶)】或【跳至下一題】。
            </div>
          </div>
        `:l==="answered_correct"||l==="revealed"?h=`
          <div style="padding:18px; border-radius:12px; background:rgba(52,199,89,0.12); border:1.5px solid #34c759; text-align:center;">
            <div style="font-size:19px; font-weight:900; color:#167a31;">
              ${l==="answered_correct"?`🎉 恭喜【${g(f?.name||"同學")}】答對！`:"💡 本題正解揭曉"}
            </div>
            <div style="font-size:16px; font-weight:bold; color:var(--text-primary); margin-top:8px;">
              正解：🎵【${g(a.title)}】
            </div>
            <div style="font-size:14px; color:var(--accent-color); font-weight:bold; margin-top:4px;">
              🎤 演唱者：${g(a.artist||"未知")}
            </div>
            ${a.clue?`<div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">💡 提示：${g(a.clue)}</div>`:""}
            <div style="margin-top:10px;">
              <a href="${g(a.youtubeUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; background:#ff0000; color:white; padding:6px 12px; border-radius:6px; font-size:14px; font-weight:bold; text-decoration:none;">
                ▶️ 在 YouTube 聆聽完整歌曲
              </a>
            </div>
          </div>
        `:h=`
          <div style="padding:24px; text-align:center; background:var(--bg-card); border:1px solid var(--border-color); border-radius:14px;">
            <div style="font-size:16px; font-weight:bold; color:var(--text-primary);">
              ${m?"⏸️ 音樂已暫停":"🎵 等待老師開始播放音樂"}
            </div>
            <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">
              ${m?"請點擊下方主控台【▶️ 繼續播放音樂】，從暫停處接續並開放搶答。":"請點擊下方主控台【▶️ 開始播放音樂】開放全班同學搶答。"}
            </div>
          </div>
        `;else if(l==="playing")if(S)h=`
            <div style="padding:24px; text-align:center; background:rgba(255,59,48,0.08); border:2px dashed #ff3b30; border-radius:14px;">
              <div style="font-size:18px; font-weight:bold; color:#b42318;">❌ 您本題已回答錯誤</div>
              <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">請等待其他同學搶答，或等待老師切換至下一題！</div>
            </div>
          `;else{const b=(e.audioMode||"teacher")!=="all";h=`
            <div style="text-align:center; padding:10px 0;">
              <button type="button" onclick="window.app.pressBuzzerButton()" style="width:100%; max-width:400px; height:110px; border-radius:55px; border:none; background:linear-gradient(135deg, #ff3b30 0%, #ff9500 100%); color:white; font-size:26px; font-weight:900; cursor:pointer; box-shadow:0 8px 24px rgba(255,59,48,0.4); animation: pulseBuzzer 1.5s infinite; transition:transform 0.1s;">
                ⚡ 按我搶答！
              </button>
              <div style="font-size:14px; color:var(--text-muted); margin-top:10px;">${b?"請聆聽老師端播放音樂，按下搶答後老師端音樂將立即暫停，由您獲得 10 秒作答權！":"仔細聆聽歌曲片段，聽出歌名請立刻按搶答！按下後音樂將全班暫停，由您獲得 10 秒作答權！"}</div>
              ${b?"":`
                <div style="margin-top:10px; display:flex; justify-content:center;">
                  <button type="button" onclick="event.stopPropagation(); window.app.playSongQuizAudio(window.app.focusGame.questions[window.app.focusGame.currentQuestionIndex || 0])" style="background:rgba(0,122,255,0.08); border:1px solid var(--accent-color); color:var(--accent-color); padding:5px 14px; border-radius:20px; font-size:14px; font-weight:bold; cursor:pointer; display:inline-flex; align-items:center; gap:4px;">
                    🔊 聽不到音樂？點我發聲
                  </button>
                </div>
              `}
            </div>
          `}else l==="buzzed"?z&&p.answer!=null?h=`
            <div style="padding:24px; text-align:center; background:rgba(0,122,255,0.06); border:1.5px solid var(--accent-color); border-radius:14px;">
              <div style="font-size:18px; font-weight:900; color:var(--accent-color);">已送出答案，等待判定…</div>
            </div>
          `:z?h=`
            <div class="song-quiz-answer-card">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                <span style="font-size:15px; font-weight:900; color:var(--accent-color);">⚡ 您搶到了！請選擇答案：</span>
                <span id="buzzerAnswerTimer" style="background:#ff3b30; color:white; padding:2px 8px; border-radius:12px; font-size:14px; font-weight:900;">限時 10 秒</span>
              </div>
              <div class="song-quiz-options-list">
                ${(a.options||[]).map((x,y)=>`
            <button type="button" class="song-quiz-option-btn" onclick="window.app.submitBuzzerAnswer(${y})">
              ${String.fromCharCode(65+y)}．${g(x)}
            </button>
          `).join("")}
              </div>
            </div>
          `:h=`
            <div style="padding:24px; text-align:center; background:rgba(0,122,255,0.06); border:1.5px solid var(--accent-color); border-radius:14px;">
              <div style="font-size:19px; font-weight:900; color:var(--accent-color);">
                🔔 【${g(f?.name||"同學")}】搶答成功！
              </div>
              <div style="font-size:14px; color:var(--text-secondary); margin-top:8px;">
                正在作答中，老師端歌曲已暫停，請稍候...
              </div>
            </div>
          `:l==="answered_wrong"?h=`
          <div style="padding:18px; text-align:center; background:rgba(255,59,48,0.1); border:1.5px solid #ff3b30; border-radius:12px;">
            <div style="font-size:18px; font-weight:900; color:#b42318;">
              ❌ 【${g(f?.name||"同學")}】答錯了！
            </div>
            <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">
              老師端音樂維持暫停。等待老師指示【繼續播放讓大家再搶】或【跳至下一題】...
            </div>
          </div>
        `:l==="answered_correct"||l==="revealed"?h=`
          <div style="padding:18px; border-radius:12px; background:rgba(52,199,89,0.12); border:1.5px solid #34c759; text-align:center;">
            <div style="font-size:19px; font-weight:900; color:#167a31;">
              ${l==="answered_correct"?`🎉 恭喜【${g(f?.name||"同學")}】答對！`:"💡 本題正解揭曉"}
            </div>
            <div style="font-size:16px; font-weight:bold; color:var(--text-primary); margin-top:8px;">
              正解：🎵【${g(a.title)}】
            </div>
            <div style="font-size:14px; color:var(--accent-color); font-weight:bold; margin-top:4px;">
              🎤 演唱者：${g(a.artist||"未知")}
            </div>
            ${a.clue?`<div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">💡 提示：${g(a.clue)}</div>`:""}
            <div style="margin-top:10px;">
              <a href="${g(a.youtubeUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex; align-items:center; gap:6px; background:#ff0000; color:white; padding:6px 12px; border-radius:6px; font-size:14px; font-weight:bold; text-decoration:none;">
                ▶️ 在 YouTube 聆聽完整歌曲
              </a>
            </div>
          </div>
        `:h=`
          <div style="padding:24px; text-align:center; background:var(--bg-card); border:1px solid var(--border-color); border-radius:14px;">
            <div style="font-size:16px; font-weight:bold; color:var(--text-primary);">
              ${m?"⏸️ 音樂已暫停":"🎵 等待老師開始播放音樂"}
            </div>
            <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">
              ${m?"老師繼續播放後，即可按下搶答！":"老師端按下開始播放後，請仔細聆聽音樂並準備按搶答！"}
            </div>
          </div>
        `;let C="";this.isAdmin&&(C=`
        <div style="margin-top:10px; padding:14px; border-radius:12px; background:var(--bg-card); border:1.5px solid var(--accent-color);">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:6px;">
            <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span style="font-size:14px; font-weight:900; color:var(--accent-color);">👑 老師主控台 (正解：</span>
              <button type="button" 
                class="presentation-tool-btn peek-answer-btn peek-song-btn" 
                onmousedown="window.app.toggleSongPeekAnswer(true); event.preventDefault();" 
                onmouseup="window.app.toggleSongPeekAnswer(false)" 
                ontouchstart="window.app.toggleSongPeekAnswer(true); event.preventDefault();" 
                ontouchend="window.app.toggleSongPeekAnswer(false)" 
                ontouchcancel="window.app.toggleSongPeekAnswer(false)" 
                title="單螢幕投影防窺：按住不放以暫時顯示歌曲正解，放開滑鼠/手指即自動隱藏" 
                style="font-size:14px; padding:2px 8px; height:28px; line-height:1; border-radius:6px; cursor:pointer; display:inline-flex; align-items:center; gap:4px; user-select:none;">
                <span id="peekSongIcon">👁️</span> <span id="peekSongLabel">按住看正解</span>
              </button>
              <span id="peekSongMasked" class="peek-answer-masked" style="font-size:14px; color:var(--text-muted); background:var(--bg-input); padding:2px 8px; border-radius:6px; border:1px dashed var(--border-color); letter-spacing:2px; user-select:none;">••••••</span>
              <span id="peekSongReal" class="peek-answer-real" style="display:none; font-size:14px; font-weight:900; color:var(--accent-color);">${g(a.title)} / ${g(a.artist||"")}</span>
              <span style="font-size:14px; font-weight:900; color:var(--accent-color);">)</span>
            </div>
            <span style="font-size:14px; color:var(--text-muted);">狀態：${l}${m?` (進度 ${Math.round(p.audioSeekTime||0)}s)`:""}</span>
          </div>
          <div class="buzzer-control-actions" style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            ${l==="waiting"?`
              <button type="button" class="presentation-tool-btn active buzzer-control-main" onclick="window.app.teacherBuzzerAction('play')" style="padding:10px 14px; font-size:14px; font-weight:bold; cursor:pointer;">
                ${m?"▶️ 繼續播放音樂 (從暫停處)":"▶️ 開始播放音樂 (開放搶答)"}
              </button>
              ${m?`
                <button type="button" class="presentation-tool-btn" onclick="window.app.teacherBuzzerAction('restart')" style="padding:10px 14px; font-size:14px; font-weight:bold; cursor:pointer;">
                  ⏮️ 從頭重新播放
                </button>
              `:""}
            `:""}

            ${l==="playing"?`
              <button type="button" class="presentation-tool-btn buzzer-control-main" onclick="window.app.teacherBuzzerAction('pause')" style="padding:10px 14px; background:var(--accent-hover); color:white; border-color:var(--accent-hover); font-size:14px; font-weight:bold; cursor:pointer;">
                ⏸️ 暫停播放
              </button>
            `:""}

            ${l==="answered_wrong"?`
              <button type="button" class="presentation-tool-btn active buzzer-control-main" onclick="window.app.teacherBuzzerAction('resume')" style="padding:12px 14px; font-size:14px; font-weight:900; cursor:pointer;">
                ▶️ 繼續播放音樂 (開放其餘同學繼續搶答)
              </button>
              <button type="button" class="presentation-tool-btn" onclick="window.app.teacherBuzzerAction('restart')" style="padding:10px 12px; font-size:14px; font-weight:bold; cursor:pointer;">
                ⏮️ 從頭重播
              </button>
              <button type="button" class="presentation-tool-btn" onclick="window.app.teacherBuzzerAction('reveal')" style="padding:10px 12px; font-size:14px; font-weight:bold; cursor:pointer;">
                💡 揭曉答案
              </button>
              <button type="button" class="presentation-tool-btn danger" onclick="window.app.teacherBuzzerAction('next')" style="padding:12px 14px; font-size:14px; font-weight:900; cursor:pointer;">
                ⏭️ 跳至下一題
              </button>
            `:""}

            ${l==="answered_correct"||l==="revealed"?`
              <button type="button" class="presentation-tool-btn active" onclick="window.app.teacherBuzzerAction('next')" style="flex:1; padding:12px 14px; font-size:15px; font-weight:900; cursor:pointer;">
                ${s+1>=u.length?"🏁 結束並查看全班排行榜":"⏭️ 進入下一題 ➜"}
              </button>
            `:""}

            ${l!=="answered_correct"&&l!=="revealed"&&l!=="answered_wrong"?`
              <button type="button" class="presentation-tool-btn" onclick="window.app.teacherBuzzerAction('reveal')" style="padding:10px 14px; font-size:14px; font-weight:bold; cursor:pointer;">
                💡 揭曉答案
              </button>
              <button type="button" class="presentation-tool-btn" onclick="window.app.teacherBuzzerAction('next')" style="padding:10px 14px; font-size:14px; font-weight:bold; cursor:pointer;">
                ⏭️ 跳題
              </button>
            `:""}
            ${l!=="answered_correct"&&l!=="revealed"?'<button type="button" class="presentation-tool-btn" onclick="window.app.replaceBuzzerSong()">🔄 更換歌曲</button>':""}
          </div>
          <div id="songAudioStatus" role="status" class="song-audio-status"></div>
        </div>
      `);const U=e.buzzerScores||{},Q=Object.values(U).sort((b,x)=>(x.score||0)-(b.score||0));let N="";if(Q.length>0){let b=1;N=`
        <div style="margin-top:10px; padding:10px 14px; border-radius:10px; background:var(--bg-card); border:1px solid var(--border-color);">
          <div style="font-size:14px; font-weight:bold; color:var(--text-secondary); margin-bottom:6px;">🏆 目前搶答積分排行榜：</div>
          <div style="display:flex; gap:12px; overflow-x:auto; padding-bottom:4px;">
            ${Q.map((y,G)=>(G>0&&Number(y.score||0)<Number(Q[G-1].score||0)&&(b=G+1),{...y,rank:b})).slice(0,5).map(y=>`
              <span style="font-size:14px; font-weight:bold; white-space:nowrap; background:rgba(0,122,255,0.08); padding:3px 8px; border-radius:6px; color:var(--text-primary);">
                ${y.rank===1?"🥇":y.rank===2?"🥈":y.rank===3?"🥉":`${y.rank}.`} ${g(y.name)}: <strong style="color:var(--accent-color);">${y.score||0}分</strong>
              </span>
            `).join("")}
          </div>
        </div>
      `}const R=window.innerWidth<=768&&!this.isAdmin,q=this.isAdmin&&["waiting","playing","buzzed","answered_wrong"].includes(l)||!this.isAdmin&&["buzzed","answered_wrong"].includes(l);t.innerHTML=`
      <div class="song-quiz-wrapper ${z?"answering-mode":""}">
        ${M}
        ${q?h:l==="waiting"?T:R?h:T}
        ${q||l==="waiting"?"":R?T:h}
        ${_}
        ${C}
        ${N}
      </div>

      <style>
        @keyframes spinVinyl {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes pulseBuzzer {
          0% { transform: scale(1); box-shadow: 0 4px 16px rgba(255,59,48,0.3); }
          50% { transform: scale(1.03); box-shadow: 0 8px 28px rgba(255,59,48,0.6); }
          100% { transform: scale(1); box-shadow: 0 4px 16px rgba(255,59,48,0.3); }
        }
      </style>
    `,this.songAudioStatus&&this.setSongAudioStatus(this.songAudioStatus.message,this.songAudioStatus.retry)},App.prototype.handleBuzzerAudioSync=function(e,t){const i=this.focusGame&&this.focusGame.audioMode==="all";if(!this.isAdmin&&!i){this.lastBuzzerAudioKey=null,this.stopSongQuizAudio();return}const n=t.status||"waiting",o=t.audioAction||"stop";if(n==="playing"){const d=`${e.id}_${t.timestamp||0}_${t.audioSeekTime||0}`;if(this.lastBuzzerAudioKey!==d){this.lastBuzzerAudioKey=d;const r=Number(t.audioSeekTime!=null?t.audioSeekTime:e.startTime||0);this.playSongQuizAudio(e,r)}}else this.lastBuzzerAudioKey=null,this.stopSongQuizAudio(),n==="waiting"?this.prepareSongAudio(e):this.setSongAudioStatus("音樂已暫停");this.songAudioStatus&&this.setSongAudioStatus(this.songAudioStatus.message,this.songAudioStatus.retry)},App.prototype.pressBuzzerButton=function(){if(this.isAdmin)return;const e=this.focusGame;if(!e||e.playMode!=="buzzer")return;const t=e.buzzerRound||{};if(t.status!=="playing")return;const i=(e.questions||[])[Number(e.currentQuestionIndex||0)],n=this.getCurrentUserName?this.getCurrentUserName():window.boardStorage.local.getItem("user_nickname")||window.boardStorage.local.getItem("user_name")||"";if(!n||n==="同學"||n==="訪客"||n==="匿名"){this.openStudentNameModal&&this.openStudentNameModal(),this.showNotification("請先設定名稱","搶答前請先輸入白板顯示名稱，讓老師知道是誰搶答！");return}const o=this.getUserId(),d=n;if(t.eliminatedUsers&&t.eliminatedUsers[o]){this.showNotification("提醒","您本題已回答錯誤，請等待其他同學搶答！");return}this.playFocusSound&&this.playFocusSound("click"),db.ref("quiz/focusGame/buzzerRound/buzzedUser").transaction(r=>{if(r===null)return{uid:o,name:String(d).slice(0,40),buzzedAt:Date.now()}},(r,u,s)=>{r?this.showNotification("錯誤","搶答失敗: "+r.message):u?(this.showNotification("搶答成功","您成功搶到了！請於 10 秒內作答！"),this.startBuzzerAnswerCountdown(10)):this.showNotification("慢了一步","已被其他同學搶先按下了！")})},App.prototype.startBuzzerAnswerCountdown=function(e){this.buzzerCountdownInterval&&clearInterval(this.buzzerCountdownInterval);let t=e;const i=document.getElementById("buzzerAnswerTimer");i&&(i.textContent=`限時 ${t} 秒`),this.buzzerCountdownInterval=setInterval(()=>{t--;const n=document.getElementById("buzzerAnswerTimer");n&&(n.textContent=`限時 ${t} 秒`),t<=0&&(clearInterval(this.buzzerCountdownInterval),this.buzzerCountdownInterval=null,this.submitBuzzerAnswer(-1))},1e3)},App.prototype.submitBuzzerAnswer=function(e){this.buzzerCountdownInterval&&(clearInterval(this.buzzerCountdownInterval),this.buzzerCountdownInterval=null);const t=this.focusGame;if(!t)return;const i=t.buzzerRound||{};this.isAdmin||i.status!=="buzzed"||i.buzzedUser?.uid!==this.getUserId()||i.answer!=null||db.ref("quiz/focusGame/buzzerRound/answer").set(Number(e)).catch(n=>{console.warn("送出搶答答案失敗:",n),this.showNotification("送出失敗","請檢查網路連線後再選一次。")})},App.prototype.hideSongAnswer=function(e,t,i){const n={...e,id:`q${t+1}`};for(const o of["title","artist","clue"])delete n[o];return i==="all"?n.youtubeId=e.youtubeId||this.parseYoutubeUrl?.(e.youtubeUrl)?.videoId||null:delete n.youtubeId,delete n.youtubeUrl,n},App.prototype.scheduleBuzzerJudge=function(e){if(!this.isAdmin)return;const t=e?.buzzerRound,i=t?.pendingBuzz?this.getSongAudioPosition(t,(e.questions||[])[Number(e.currentQuestionIndex||0)]):null;Promise.resolve().then(()=>this.judgeSongBuzzer(this.focusGame,i))},App.prototype.judgeSongBuzzer=function(e,t=null){const i=e?.buzzerRound||{},n=i.buzzedUser,o=this.isAdmin&&e?.gameType==="songQuiz"&&e.playMode==="buzzer"&&e.status==="playing"&&i.status==="buzzed"&&!!n,d=o?`${e.currentQuestionIndex}_${n.uid}_${n.buzzedAt}`:"";if(this._buzzJudgeKey!==d&&(clearTimeout(this._buzzJudgeTimer),this._buzzJudgeKey=d,o&&(this._buzzJudgeTimer=setTimeout(()=>this.finishSongBuzzer(this.focusGame,n,-1),13e3))),!!o){if(i.answer!=null){this.finishSongBuzzer(e,n,Number(i.answer));return}if(i.pendingBuzz&&this._buzzPausedKey!==d){this._buzzPausedKey=d;const r=Date.now();db.ref("quiz/focusGame/buzzerRound").update({status:"buzzed",audioAction:"pause",audioSeekTime:t??Number(i.audioSeekTime||0),playStartedAt:null,timestamp:r}).catch(u=>{this._buzzPausedKey=null,console.warn("更新搶答狀態失敗:",u)})}}},App.prototype.finishSongBuzzer=async function(e,t,i){const n=(e.questions||[])[Number(e.currentQuestionIndex||0)];if(!this.isAdmin||!n?.title||this._buzzFinishing)return;const o=i>=0?(n.options||[])[i]??"（無效選項）":"（逾時未答）",d=i>=0&&o===n.title;this._buzzFinishing=!0;try{if(!(await db.ref("quiz/focusGame/buzzerRound").transaction(u=>{if(!u)return u;if(!["playing","buzzed"].includes(u.status)||u.buzzedUser?.uid!==t.uid||u.buzzedUser.buzzedAt!==t.buzzedAt)return;const s={...u,status:d?"answered_correct":"answered_wrong",selectedOption:o,isCorrect:d,audioAction:"pause",playStartedAt:null,timestamp:Date.now()};return d?s.solution=n:s.eliminatedUsers={...u.eliminatedUsers||{},[t.uid]:!0},s})).committed||!d)return;await db.ref(`quiz/focusGame/buzzerScores/${t.uid}`).transaction(u=>({name:t.name||"同學",score:(Number(u?.score)||0)+10,correctCount:(Number(u?.correctCount)||0)+1,updatedAt:Date.now()}))}catch(r){console.warn("判定搶答失敗:",r),this.showNotification("判定失敗","請檢查網路連線，並使用主控台揭曉答案或跳題。")}finally{this._buzzFinishing=!1}},App.prototype.teacherBuzzerAction=function(e){if(!this.isAdmin)return;const t=this.focusGame;if(!t)return;const i=t.questions||[],n=Number(t.currentQuestionIndex||0),o=i[n],d=t.buzzerRound||{};if(e==="play"){const r=Date.now(),u=Number(d.audioSeekTime!=null?d.audioSeekTime:o?.startTime||0);this.lastBuzzerAudioKey=`${o.id}_${r}_${u}`,this.playSongQuizAudio(o,u),db.ref("quiz/focusGame/buzzerRound").update({status:"playing",audioAction:"play",audioSeekTime:u,playStartedAt:r,buzzedUser:null,answer:null,solution:null,timestamp:r})}else if(e==="pause"){const r=Date.now(),u=this.getSongAudioPosition(d,o);db.ref("quiz/focusGame/buzzerRound").update({status:"waiting",audioAction:"pause",audioSeekTime:u,playStartedAt:null,timestamp:r})}else if(e==="resume"){const r=Date.now(),u=Number(d.audioSeekTime!=null?d.audioSeekTime:o?.startTime||0);this.lastBuzzerAudioKey=`${o.id}_${r}_${u}`,this.playSongQuizAudio(o,u),db.ref("quiz/focusGame/buzzerRound").update({status:"playing",audioAction:"resume",audioSeekTime:u,playStartedAt:r,buzzedUser:null,answer:null,solution:null,timestamp:r}),this.showNotification("指令發送","已繼續播放歌曲，開放其他同學搶答！")}else if(e==="restart"){const r=Date.now(),u=Number(o?.startTime||0);this.lastBuzzerAudioKey=`${o.id}_${r}_${u}`,this.playSongQuizAudio(o,u),db.ref("quiz/focusGame/buzzerRound").update({status:"playing",audioAction:"play",audioSeekTime:u,playStartedAt:r,buzzedUser:null,answer:null,solution:null,timestamp:r}),this.showNotification("重新播放","已從頭重新播放本題歌曲片段！")}else if(e==="reveal")db.ref("quiz/focusGame/buzzerRound").update({status:"revealed",audioAction:"stop",solution:o||null,playStartedAt:null,timestamp:Date.now()});else if(e==="next"){const r=n+1;if(r>=i.length)db.ref("quiz/focusGame").update({currentQuestionIndex:r,buzzerRound:{status:"finished",audioAction:"stop",playStartedAt:null,timestamp:Date.now()}});else{const u=i[r],s=u?Number(u.startTime||0):0;db.ref("quiz/focusGame").update({currentQuestionIndex:r,buzzerRound:{status:"waiting",audioAction:"init",audioSeekTime:s,playStartedAt:null,buzzedUser:null,eliminatedUsers:{},timestamp:Date.now()}})}}},App.prototype.replaceBuzzerSong=async function(){if(!this.isAdmin||this.replacingBuzzerSong)return;const e=this.focusGame;if(e?.gameType!=="songQuiz"||e.playMode!=="buzzer")return;const t=Number(e.currentQuestionIndex||0),i=e.questions?.[t];if(!i||["answered_correct","revealed","finished"].includes(e.buzzerRound?.status))return;const n=e.songQuizTags||(e.selectedTag&&e.selectedTag!=="all"?e.selectedTag.split("、"):[]),o=window.focusQB?window.focusQB.getPool("songQuiz"):window.DEFAULT_SONG_QUIZ_POOL||[],d=a=>a.youtubeId||a.youtubeUrl||a.id||a.title,r=new Set([...(e.questions||[]).map(d),...e.replacedSongKeys||[]]),u=o.map(a=>window.focusQB?window.focusQB.normalizeItem("songQuiz",a):a).filter(a=>!r.has(d(a))&&(!n.length||(a.tags||String(a.tag||"").split(/[,，、/|]+/)).some(p=>n.includes(p.trim()))));if(!u.length){this.showNotification("沒有可替補歌曲","原篩選條件中已沒有未使用的歌曲，請調整歌單或題數後重新開始。");return}const s={...u[Math.floor(Math.random()*u.length)],duration:e.songDuration||i.duration||60};if(Array.isArray(s.options)){s.options=[...s.options];for(let a=s.options.length-1;a>0;a--){const p=Math.floor(Math.random()*(a+1));[s.options[a],s.options[p]]=[s.options[p],s.options[a]]}}this.replacingBuzzerSong=!0;try{await db.ref("quiz").update({[`focusAnswerKey/questions/${t}`]:s,[`focusGame/questions/${t}`]:this.hideSongAnswer(s,t,e.audioMode),"focusGame/replacedSongKeys":[...e.replacedSongKeys||[],d(i)],"focusGame/buzzerRound":{status:"waiting",audioAction:"init",audioSeekTime:Number(s.startTime)||0,playStartedAt:null,buzzedUser:null,eliminatedUsers:{},timestamp:Date.now()}}),this.showNotification("已更換歌曲","已依原歌單篩選條件抽出替補歌曲，請按「開始播放音樂」。")}catch{this.showNotification("更換失敗","請檢查網路連線後再試。")}finally{this.replacingBuzzerSong=!1}},App.prototype.rewardSongBuzzerBatch=async function(e="top3"){if(!this.isAdmin||this.rewardingSongBuzzer||this.focusGame?.gameType!=="songQuiz"||this.focusGame.playMode!=="buzzer")return;const t=Object.entries(this.focusGame.buzzerScores||{}).map(([o,d])=>({uid:o,name:d.name||"同學",score:Number(d.score)||0})).sort((o,d)=>d.score-o.score);if(!t.length){this.showNotification("提示","目前聽歌搶答尚無同學得分！");return}const i=e==="top3"&&t.length>3?t.filter(o=>o.score>=t[2].score):t;this.rewardingSongBuzzer=!0;const n=[...document.querySelectorAll("[data-song-buzzer-reward]")];n.forEach(o=>o.disabled=!0);try{if(this.focusGame.status!=="idle"){const o={};for(const[d,r]of Object.entries(this.focusGame.buzzerScores||{}))o[d]={userId:d,userName:r.name||"同學",name:r.name||"同學",score:Number(r.correctCount)||0,gameType:"songQuiz",buzzer:!0,completedAt:Number(r.updatedAt)||Date.now()};try{await this.stopFocusGameNow({results:o})}catch{return}}await this.rewardBatchTargets(i,e==="top3"?"聽歌搶答前三名獎勵":"聽歌搶答全部答對同學獎勵")}finally{this.rewardingSongBuzzer=!1,n.forEach(o=>o.disabled=!1)}},App.prototype.renderBuzzerFinalLeaderboard=function(e){const t=document.getElementById("focusGameGrid");if(!t)return;const i=document.getElementById("focusPlayingLeaderboardSection");i&&(i.style.display="none"),this.stopSongQuizAudio();const n=e.buzzerScores||{},o=Object.values(n).sort((s,a)=>(a.score||0)-(s.score||0)),d={};o.forEach(s=>{const a=Number(s.score||0);d[a]=(d[a]||0)+1});let r=1;const u=o.map((s,a)=>{a>0&&Number(s.score||0)<Number(o[a-1].score||0)&&(r=a+1);const p=(d[Number(s.score||0)]||1)>1;return{...s,rank:r,isTied:p}});t.innerHTML=`
      <div style="padding:20px; border-radius:16px; background:linear-gradient(135deg, rgba(0,122,255,0.12) 0%, rgba(52,199,89,0.12) 100%); border:1.5px solid var(--accent-color); text-align:center; box-sizing:border-box;">
        <div style="font-size:26px; font-weight:900; color:var(--text-primary);">🏆 全班聽歌搶答 頒獎典禮 🏆</div>
        <div style="font-size:14px; color:var(--text-secondary); margin-top:6px;">全部歌曲搶答完畢！以下為全班同學的搶答戰績與榮譽榜：</div>
      </div>

      ${this.isAdmin?`<div class="focus-reward-actions"><button type="button" class="presentation-tool-btn" data-song-buzzer-reward onclick="window.app.rewardSongBuzzerBatch('top3')">🏆 獎勵前三名</button><button type="button" class="presentation-tool-btn" data-song-buzzer-reward onclick="window.app.rewardSongBuzzerBatch('all')">🎁 獎勵全部完賽／答對</button></div>`:""}
      <div style="display:flex; flex-direction:column; gap:10px; margin-top:6px;">
        ${u.length===0?`
          <div style="padding:24px; text-align:center; color:var(--text-muted); background:var(--bg-card); border-radius:12px; border:1px solid var(--border-color);">
            本局無同學得分
          </div>
        `:u.map(s=>{let a=`第 ${s.rank} 名${s.isTied?" (並列)":""}`,p="var(--bg-card)",l="1px solid var(--border-color)";return s.rank===1?(a=s.isTied?"🥇 並列冠軍":"🥇 冠軍",p="rgba(255,215,0,0.15)",l="2px solid #ffd700"):s.rank===2?(a=s.isTied?"🥈 並列亞軍":"🥈 亞軍",p="rgba(192,192,192,0.15)",l="2px solid #c0c0c0"):s.rank===3&&(a=s.isTied?"🥉 並列季軍":"🥉 季軍",p="rgba(205,127,50,0.15)",l="2px solid #cd7f32"),`
            <div style="display:flex; justify-content:space-between; align-items:center; padding:14px 18px; border-radius:12px; background:${p}; border:${l};">
              <div style="display:flex; align-items:center; gap:12px;">
                <span style="font-weight:900; font-size:15px; color:var(--text-primary); min-width:90px; white-space:nowrap;">${a}</span>
                <span style="font-size:16px; font-weight:bold; color:var(--text-primary);">${g(s.name)}</span>
              </div>
              <div style="text-align:right;">
                <span style="font-size:18px; font-weight:900; color:var(--accent-color);">${s.score||0} 分</span>
                <span style="font-size:14px; color:var(--text-secondary); margin-left:8px;">(答對 ${s.correctCount||0} 首)</span>
              </div>
            </div>
          `}).join("")}
      </div>

      ${this.isAdmin?`
        <button type="button" onclick="window.app.endFocusGame()" style="margin-top:14px; width:100%; padding:13px; border:none; border-radius:10px; background:#ff3b30; color:white; font-size:16px; font-weight:bold; cursor:pointer;">
          🛑 關閉全班測驗並重置
        </button>
      `:""}
    `}})(typeof window<"u"?window:this);
