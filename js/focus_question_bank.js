(function(y){"use strict";function z(h){if(h==null)return'""';let e=String(h);return(e.includes('"')||e.includes(",")||e.includes(`
`)||e.includes("\r"))&&(e=e.replace(/"/g,'""')),`"${e}"`}function q(h){if(!h)return[];h.charCodeAt(0)===65279&&(h=h.slice(1));const e=[];let t=[],r="",n=!1,s=0;const i=h.length;for(;s<i;){const l=h[s],a=s+1<i?h[s+1]:"";if(n)if(l==='"')if(a==='"'){r+='"',s+=2;continue}else{n=!1,s++;continue}else{r+=l,s++;continue}else if(l==='"'){n=!0,s++;continue}else if(l===","){t.push(r.trim()),r="",s++;continue}else if(l==="\r"||l===`
`){t.push(r.trim()),t.some(o=>o.length>0)&&e.push(t),t=[],r="",l==="\r"&&a===`
`?s+=2:s++;continue}else{r+=l,s++;continue}}return(r.length>0||t.length>0)&&(t.push(r.trim()),t.some(l=>l.length>0)&&e.push(t)),e}class E{constructor(){this.STORAGE_PREFIX="focus_qb_v5_",this.currentActiveType="classicsQuiz",this.searchKeywords={classicsQuiz:"",characterTest:"",characterCrossword:"",characterUnitedWords:"",songQuiz:""},this.selectedTagFilters={songQuiz:"all"},this.editingIndex=-1}parseSongTags(e){return e?Array.isArray(e)?e.map(t=>String(t).trim()).filter(Boolean):typeof e=="string"?e.split(/[,，、/|]+/).map(t=>t.trim()).filter(Boolean):[]:[]}toggleSongQuizTag(e){const t=document.getElementById("qb_input_tag");if(!t)return;let r=this.parseSongTags(t.value);r.includes(e)?r=r.filter(n=>n!==e):r.push(e),t.value=r.join(", ")}getDefaultPool(e){if(e==="songQuiz"){const t=y.DEFAULT_SONG_QUIZ_POOL&&Array.isArray(y.DEFAULT_SONG_QUIZ_POOL)?y.DEFAULT_SONG_QUIZ_POOL:[];return JSON.parse(JSON.stringify(t))}if(e==="classicsQuiz"){const t=y.CLASSICS_QUIZ_POOL&&Array.isArray(y.CLASSICS_QUIZ_POOL)?y.CLASSICS_QUIZ_POOL:[];return JSON.parse(JSON.stringify(t))}return e==="characterTest"?typeof CHARACTER_TEST_POOL<"u"&&Array.isArray(CHARACTER_TEST_POOL)?JSON.parse(JSON.stringify(CHARACTER_TEST_POOL)):[]:e==="characterCrossword"?typeof CHARACTER_CROSSWORD_POOL<"u"&&Array.isArray(CHARACTER_CROSSWORD_POOL)?JSON.parse(JSON.stringify(CHARACTER_CROSSWORD_POOL)):[]:e==="characterUnitedWords"?typeof CHARACTER_UNITED_WORDS_POOL<"u"&&Array.isArray(CHARACTER_UNITED_WORDS_POOL)?JSON.parse(JSON.stringify(CHARACTER_UNITED_WORDS_POOL)):[]:[]}getPool(e){try{const t=window.boardStorage.local.getItem(this.STORAGE_PREFIX+e);if(t){const r=JSON.parse(t);if(Array.isArray(r)&&r.length>0){if(e==="characterTest"){const n=this.getDefaultPool("characterTest"),s=/^[ㄅ-ㄩˊˇˋ˙]+$/;let i=!1;if(r.forEach((l,a)=>{const o=n[a],d=!l.char||l.char.length!==1||/[ㄅ-ㄩ&]/.test(l.char)||!l.zhuyin||!s.test(l.zhuyin);o&&(d||l.searchWord===o.searchWord&&(l.zhuyin!==o.zhuyin||l.clue!==o.clue||l.char!==o.char))&&(l.char=o.char,l.zhuyin=o.zhuyin,l.clue=o.clue,l.searchWord=o.searchWord,i=!0)}),i)try{window.boardStorage.local.setItem(this.STORAGE_PREFIX+e,JSON.stringify(r))}catch{}}if(e==="songQuiz"){const n=this.getDefaultPool("songQuiz"),s=new Set(r.map(a=>a.id||a.title));let i=!1;n.forEach(a=>{const o=a.id||a.title;s.has(o)||(r.push(a),i=!0)});const l=new Map;if(n.forEach(a=>{a.id&&l.set(a.id,a),a.title&&l.set(a.title,a)}),r.forEach(a=>{const o=l.get(a.id)||l.get(a.title);if(o&&o.tag&&o.tag!==a.tag){const d=this.parseSongTags(o.tags||o.tag),p=this.parseSongTags(a.tags||a.tag),c=Array.from(new Set([...p,...d]));c.length!==p.length&&(a.tag=c.join(", "),a.tags=c,i=!0)}}),i)try{window.boardStorage.local.setItem(this.STORAGE_PREFIX+e,JSON.stringify(r))}catch{}}return r}}}catch(t){console.warn("Failed to load stored question bank for "+e,t)}return this.getDefaultPool(e)}isCustomPool(e){try{return!!window.boardStorage.local.getItem(this.STORAGE_PREFIX+e)}catch{return!1}}savePool(e,t){try{return window.boardStorage.local.setItem(this.STORAGE_PREFIX+e,JSON.stringify(t)),this.updateAdminBadge(e),!0}catch(r){return console.error("Failed to save question bank to localStorage",r),!1}}resetPool(e){window.boardStorage.local.removeItem(this.STORAGE_PREFIX+e),this.updateAdminBadge(e)}getTypeName(e){return{classicsQuiz:"成語與佳句名言典故",characterTest:"一字千金：字力測驗",characterCrossword:"一字千金：字字珠璣",characterUnitedWords:"一字千金：團結一詞",songQuiz:"聽歌搶答：歌曲辨曲"}[e]||e}normalizeItem(e,t){if(!t)return{};if(e==="classicsQuiz"){const r=t.prompt||`「${t.quote||t.title}」是出自？`,n=t.id?.includes("author")||t.id?.includes("person")||r.includes("作者")||r.includes("主角"),s=t.correctOption||t.answer||"",i=t.work||t.title||"",l=t.quote||t.title||r,a=t.author||(t.explanation?t.explanation.replace(/.*?出自.*?代(.*?)〈.*/,"$1"):""),o=t.category||(t.author?"名句典故":"成語典故"),d=n?"✍️ 問作者/主角":"📜 問出處/作品";return{id:t.id||`q_${Date.now()}`,category:o,typeBadge:d,prompt:r,quote:l,title:i,work:i,author:a,dynasty:t.dynasty||"",options:t.options||[s],answer:s,correctOption:s,explanation:t.explanation||t.fullPoem||"",fullPoem:t.fullPoem||t.explanation||l,links:t.links||t.reference||{}}}if(e==="characterTest")return{char:t.char||"",zhuyin:t.zhuyin||"",clue:t.clue||"",searchWord:t.searchWord||""};if(e==="characterCrossword"){const r=t.char||t.centerChar||"";let n=[],s=[];if(Array.isArray(t.surrounding)&&t.surrounding.length>=4)n=t.surrounding.map(i=>typeof i=="string"?i:i.char||""),s=t.surrounding.map(i=>{const l=typeof i=="string"?i:i.char;return(typeof i=="object"?i.pos:"after")==="before"?`${l}${r}`:`${r}${l}`});else{const i=t.topWord||"",l=t.bottomWord||"",a=t.leftWord||"",o=t.rightWord||"";n=[i,l,a,o].filter(Boolean),s=[i?`${i}${r}`:"",l?`${l}${r}`:"",a?`${r}${a}`:"",o?`${r}${o}`:""].filter(Boolean)}return{char:r,centerChar:r,zhuyin:t.zhuyin||"",surroundingChars:n,combinedWords:s,topWord:n[0]||"",bottomWord:n[1]||"",leftWord:n[2]||"",rightWord:n[3]||"",searchWord:t.searchWord||s.join("、")}}if(e==="characterUnitedWords"){const r=t.targetWord||t.word||(t.chars?t.chars.join(""):""),n=Array.isArray(t.components)?t.components:Array.isArray(t.parts)?t.parts:t.p1&&t.p2?(t.p1+t.p2).split(""):[];return{word:r,targetWord:r,parts:n,components:n,clue:t.clue||"",searchWord:t.searchWord||r}}if(e==="songQuiz"){const r=(t.title||t.name||"").trim(),n=(t.artist||t.singer||"").trim(),s=t.tags||t.tag||t.category||"懷舊經典",i=this.parseSongTags(s),l=i.join(", ")||"精選歌單",a=(t.youtubeUrl||t.url||"").trim();let o=(t.youtubeId||"").trim();if(!o&&a){const g=a.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/ ]{11})/);g&&g[1]&&(o=g[1])}const d=Math.max(0,parseInt(t.startTime)||0),p=Math.max(5,Math.min(120,parseInt(t.duration)||60));let c=Array.isArray(t.options)?t.options.filter(Boolean):[];if(c.length===0&&r&&(c=[r]),c.length<4&&y.DEFAULT_SONG_QUIZ_POOL){const g=y.DEFAULT_SONG_QUIZ_POOL.map(b=>b.title).filter(b=>b&&b!==r&&!c.includes(b));for(;c.length<4&&g.length>0;){const b=g.splice(Math.floor(Math.random()*g.length),1)[0];c.push(b)}}!c.includes(r)&&r&&(c[0]=r);const u=(t.clue||t.hint||t.description||"").trim();return{id:t.id||`song_${Date.now()}_${Math.floor(Math.random()*1e3)}`,tag:l,tags:i.length>0?i:[l],title:r,artist:n,youtubeUrl:a||(o?`https://www.youtube.com/watch?v=${o}`:""),youtubeId:o,startTime:d,duration:p,options:c,clue:u}}return t}searchPool(e,t=""){const r=this.getPool(e),n=(t||"").trim().toLowerCase(),s=this.selectedTagFilters&&this.selectedTagFilters[e]||"all";return!n&&s==="all"?r.map((i,l)=>({...this.normalizeItem(e,i),_originalIndex:l})):r.map((i,l)=>({...this.normalizeItem(e,i),_originalIndex:l})).filter(i=>e==="songQuiz"&&s!=="all"&&!(i.tags||this.parseSongTags(i.tag)).includes(s)?!1:n?e==="songQuiz"?i.title&&i.title.toLowerCase().includes(n)||i.artist&&i.artist.toLowerCase().includes(n)||i.tag&&i.tag.toLowerCase().includes(n)||i.clue&&i.clue.toLowerCase().includes(n)||i.options&&i.options.join(" ").toLowerCase().includes(n):e==="classicsQuiz"?i.title&&i.title.toLowerCase().includes(n)||i.author&&i.author.toLowerCase().includes(n)||i.quote&&i.quote.toLowerCase().includes(n)||i.prompt&&i.prompt.toLowerCase().includes(n)||i.answer&&i.answer.toLowerCase().includes(n)||i.explanation&&i.explanation.toLowerCase().includes(n)||i.options&&i.options.join(" ").toLowerCase().includes(n):e==="characterTest"?i.char&&i.char.toLowerCase().includes(n)||i.zhuyin&&i.zhuyin.toLowerCase().includes(n)||i.clue&&i.clue.toLowerCase().includes(n)||i.searchWord&&i.searchWord.toLowerCase().includes(n):e==="characterCrossword"?i.centerChar&&i.centerChar.toLowerCase().includes(n)||i.surroundingChars&&i.surroundingChars.join("").toLowerCase().includes(n)||i.combinedWords&&i.combinedWords.join(" ").toLowerCase().includes(n)||i.searchWord&&i.searchWord.toLowerCase().includes(n):e==="characterUnitedWords"?i.word&&i.word.toLowerCase().includes(n)||i.parts&&i.parts.join("").toLowerCase().includes(n)||i.clue&&i.clue.toLowerCase().includes(n):!1:!0)}exportPool(e){const t=this.getPool(e);let r="\uFEFF";e==="classicsQuiz"?(r+=`題型,題目問句,名句引言,作品名,作者或主角,朝代,選項A,選項B,選項C,選項D,標準答案,原典全文\r
`,t.forEach(a=>{const o=this.normalizeItem(e,a),d=o.options||["","","",""],p=[o.category||"名句典故",o.prompt||"",o.quote||"",o.title||"",o.author||"",o.dynasty||"",d[0]||"",d[1]||"",d[2]||"",d[3]||"",o.answer||"",o.fullPoem||""].map(z).join(",");r+=p+`\r
`})):e==="characterTest"?(r+=`解答正字,注音,題幹提示,字典關聯詞\r
`,t.forEach(a=>{const o=this.normalizeItem(e,a),d=[o.char||"",o.zhuyin||"",o.clue||"",o.searchWord||""].map(z).join(",");r+=d+`\r
`})):e==="characterCrossword"?(r+=`中心正字,注音,周圍字1(上或前),周圍字2(下或前),周圍字3(左或後),周圍字4(右或後),組成詞語說明\r
`,t.forEach(a=>{const o=this.normalizeItem(e,a),d=o.surroundingChars||[],p=[o.centerChar||"",o.zhuyin||"",d[0]||"",d[1]||"",d[2]||"",d[3]||"",o.combinedWords&&o.combinedWords.length>0?o.combinedWords.join("、"):o.searchWord||""].map(z).join(",");r+=p+`\r
`})):e==="characterUnitedWords"?(r+=`解答詞語,散裝部件(以空格分開),詞語解釋提示\r
`,t.forEach(a=>{const o=this.normalizeItem(e,a),d=[o.word||"",(o.parts||[]).join(" "),o.clue||""].map(z).join(",");r+=d+`\r
`})):e==="songQuiz"&&(r+=`標籤分組,歌曲名稱(正解),演唱者,YouTube網址,開始播放秒數,播放秒數,干擾選項1,干擾選項2,干擾選項3,提示說明\r
`,t.forEach(a=>{const o=this.normalizeItem(e,a),d=(o.options||[]).filter(c=>c!==o.title),p=[o.tag||"懷舊經典",o.title||"",o.artist||"",o.youtubeUrl||"",o.startTime??0,o.duration??60,d[0]||"",d[1]||"",d[2]||"",o.clue||""].map(z).join(",");r+=p+`\r
`}));const n=new Blob([r],{type:"text/csv;charset=utf-8;"}),s=URL.createObjectURL(n),i=document.createElement("a"),l=`${e}_題庫清單_${new Date().toISOString().slice(0,10)}.csv`;i.setAttribute("href",s),i.setAttribute("download",l),document.body.appendChild(i),i.click(),document.body.removeChild(i),URL.revokeObjectURL(s)}getCSVTemplateContent(e){let t="\uFEFF";return e==="classicsQuiz"?(t+=`題型,題目問句,名句引言,作品名,作者或主角,朝代,選項A,選項B,選項C,選項D,標準答案,原典全文\r
`,t+=`"名句典故","「好學近乎知，力行近乎仁，知恥近乎勇。」是出自？","好學近乎知，力行近乎仁，知恥近乎勇。","中庸","子思","先秦","子思－〈中庸〉","孔子－〈論語〉","孟子－〈孟子〉","荀子－〈荀子〉","子思－〈中庸〉","好學近乎知，力行近乎仁，知恥近乎勇。知斯三者，則知所以修身；知所以修身，則知所以治人；知所以治人，則知所以治天下國家矣。"\r
`,t+=`"成語典故","「蛇固無足，子安能為之足？」出自哪一個著名成語典故？","蛇固無足，子安能為之足？","畫蛇添足","劉向","西漢","畫蛇添足","掩耳盜鈴","亡羊補牢","自相矛盾","畫蛇添足","楚有祠者，賜其舍人卮酒。舍人相謂曰：「數人飲之不足，一人飲之有餘。請畫地為蛇，先成者飲酒。」一人蛇先成，引酒且飲之，乃左手持卮，右手畫蛇，曰：「吾能為之足。」未成，一人之蛇成，奪其卮曰：「蛇固無足，子安能為之足？」遂飲其酒。為蛇足者，終亡其酒。"\r
`):e==="characterTest"?(t+=`解答正字,注音,題幹提示,字典關聯詞\r
`,t+=`"足","ㄗㄨˊ","畫蛇添（　）","畫蛇添足"\r
`,t+=`"兔","ㄊㄨˋ","守株待（　）","守株待兔"\r
`,t+=`"牢","ㄌㄠˊ","亡羊補（　）","亡羊補牢"\r
`):e==="characterCrossword"?(t+=`中心正字,注音,周圍字1(上或前),周圍字2(下或前),周圍字3(左或後),周圍字4(右或後),組成詞語說明\r
`,t+=`"天","ㄊㄧㄢ","今","明","氣","空","今天、明天、天氣、天空"\r
`,t+=`"風","ㄈㄥ","颱","微","雨","景","颱風、微風、風雨、風景"\r
`):e==="characterUnitedWords"?(t+=`解答詞語,散裝部件(以空格分開),詞語解釋提示\r
`,t+=`"明月","日 月 月","形容夜空中明亮的月亮"\r
`,t+=`"森林","木 木 木 木 木","大片生長樹木的廣大土地"\r
`):e==="songQuiz"&&(t+=`標籤分組,歌曲名稱(正解),演唱者,YouTube網址,開始播放秒數,播放秒數,干擾選項1,干擾選項2,干擾選項3,提示說明\r
`,t+=`"懷舊經典","月亮代表我的心","鄧麗君","https://www.youtube.com/watch?v=bv_cEeDlop0",30,60,"甜蜜蜜","夜來香","何日君再來","1977年華語傳世經典情歌"\r
`,t+=`"熱門流行","晴天","周杰倫","https://www.youtube.com/watch?v=DYptgVvkVLQ",28,60,"不能說的秘密","七里香","簡單愛","收錄於2003年葉惠美專輯"\r
`,t+=`"動漫神曲","殘酷天使的行動綱領","高橋洋子","https://www.youtube.com/watch?v=o6wtDPVkKqI",10,60,"魂之輪迴","直到世界的盡頭","前前前世","新世紀福音戰士經典主題曲"\r
`,t+=`"童謠兒歌","拔蘿蔔","傳統童謠","https://www.youtube.com/watch?v=rwth9dQS1oM",0,60,"兩隻老虎","泥娃娃","小星星","經典幼兒同樂童謠"\r
`,t+=`"影視金曲","那些年","胡夏","https://www.youtube.com/watch?v=KqjgLbKZ1h0",35,60,"小幸運","刻在我心底的名字","修煉愛情","那些年我們一起追的女孩電影主題曲"\r
`),t}downloadTemplate(e){const t=this.getCSVTemplateContent(e),r=new Blob([t],{type:"text/csv;charset=utf-8;"}),n=URL.createObjectURL(r),s=document.createElement("a"),i=`${e}_範本.csv`;s.setAttribute("href",n),s.setAttribute("download",i),document.body.appendChild(s),s.click(),document.body.removeChild(s),URL.revokeObjectURL(n)}importPoolFromCSV(e,t,r="replace"){const n=q(t);if(n.length<2)throw new Error("CSV 檔案內容為空或缺少資料行（至少需包含表頭與一筆題目）！");const s=n.slice(1),i=[];for(let a=0;a<s.length;a++){const o=s[a];if(!(!o||o.length===0||o.every(d=>!d))){if(e==="classicsQuiz"){const d=o[0]||"名句典故",p=o[1]||"",c=o[2]||o[3]||p,u=o[3]||c,g=o[4]||"",b=o[5]||"",m=o[6]||"",x=o[7]||"",f=o[8]||"",T=o[9]||"",v=o[10]||"",_=o[11]||c;if(!v)throw new Error(`第 ${a+2} 行題目缺少「標準答案」欄位！`);if(!p&&!c&&!u)throw new Error(`第 ${a+2} 行題目缺少「題目問句」或「作品/名句」！`);let w=[m,x,f,T].filter(Boolean);w.length<4&&(w=[v,"李白","杜甫","蘇軾"].filter(($,C,k)=>k.indexOf($)===C).slice(0,4)),w.includes(v)||(w[0]=v),i.push({id:`custom_csv_${Date.now()}_${a}`,category:d,type:g?"poetry":"idiom",title:u,work:u,author:g,dynasty:b,quote:c,prompt:p||`「${c}」出自？`,options:w,answer:v,correctOption:v,fullPoem:_,explanation:_||`正解為：${v}`,links:{sinoreading:`https://www.google.com/search?q=${encodeURIComponent(u+" 中讀網")}`,wikisource:`https://zh.wikisource.org/wiki/${encodeURIComponent(u)}`,wikipedia:`https://zh.wikipedia.org/wiki/${encodeURIComponent(u)}`}})}else if(e==="characterTest"){const d=o[0]||"",p=o[1]||"",c=o[2]||"",u=o[3]||"";if(!d||!c)throw new Error(`第 ${a+2} 行缺少「解答正字」或「題幹提示」！`);i.push({char:d.trim(),zhuyin:p.trim(),clue:c.trim(),searchWord:(u||c.replace(/[（(].*?[）)]/g,d)).trim()})}else if(e==="characterCrossword"){const d=o[0]||"",p=o[1]||"",c=o[2]||"前",u=o[3]||"後",g=o[4]||"左",b=o[5]||"右",m=o[6]||"";if(!d)throw new Error(`第 ${a+2} 行缺少「中心正字」！`);const x=[{char:c.trim(),pos:"before"},{char:u.trim(),pos:"before"},{char:g.trim(),pos:"after"},{char:b.trim(),pos:"after"}];i.push({char:d.trim(),centerChar:d.trim(),zhuyin:p.trim(),surrounding:x,searchWord:m.trim()})}else if(e==="characterUnitedWords"){const d=o[0]||"",p=o[1]||"",c=o[2]||"";if(!d)throw new Error(`第 ${a+2} 行缺少「解答詞語」！`);const u=p.split(/[\s,，、+]+/).filter(Boolean);i.push({targetWord:d.trim(),word:d.trim(),components:u.length>0?u:d.trim().split(""),parts:u.length>0?u:d.trim().split(""),clue:c.trim(),searchWord:d.trim()})}else if(e==="songQuiz"){const d=o[0]||"精選歌單",p=o[1]||"",c=o[2]||"",u=o[3]||"",g=parseInt(o[4])||0,b=parseInt(o[5])||60,m=o[6]||"",x=o[7]||"",f=o[8]||"",T=o[9]||"";if(!p)throw new Error(`第 ${a+2} 行缺少「歌曲名稱(正解)」！`);let v=[p,m,x,f].filter(Boolean),_=1;for(;v.length<4;)v.push(`其他推薦歌曲 ${_++}`);let w="";if(u){const $=u.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/ ]{11})/);$&&$[1]&&(w=$[1])}i.push({id:`song_csv_${Date.now()}_${a}`,tag:d.trim(),title:p.trim(),artist:c.trim(),youtubeUrl:u.trim(),youtubeId:w||u.trim(),startTime:g,duration:b,options:v,clue:T.trim()})}}}if(i.length===0)throw new Error("CSV 檔案中未解析出任何有效題目！");let l=i;return r==="append"&&(l=this.getPool(e).concat(i)),this.savePool(e,l),l.length}importPool(e,t,r="replace"){const n=(t||"").trim();if(!n)throw new Error("匯入內容為空！");if(n.startsWith("[")||n.startsWith("{")){let s;try{s=JSON.parse(n)}catch{throw new Error("JSON 語法錯誤！")}if(!Array.isArray(s)||s.length===0)throw new Error("JSON 資料必須為非空的陣列！");const i=s.map(a=>this.normalizeItem(e,a));let l=i;return r==="append"&&(l=this.getPool(e).concat(i)),this.savePool(e,l),l.length}return this.importPoolFromCSV(e,n,r)}deleteQuestion(e,t){const r=this.getPool(e);return t>=0&&t<r.length?(r.splice(t,1),this.savePool(e,r),!0):!1}saveQuestion(e,t,r=-1){const n=this.getPool(e);r>=0&&r<n.length?n[r]=t:n.unshift(t),this.savePool(e,n)}updateAdminBadge(e){const t=document.getElementById(`focusQbBadge_${e}`);if(t){const r=this.getPool(e),n=this.isCustomPool(e);t.innerHTML=n?`<span style="background: #10b981; color: white; padding: 3px 9px; border-radius: 12px; font-size: 14px; font-weight: bold; box-shadow: 0 1px 4px rgba(16,185,129,0.25);">✨ 自訂題庫：共 ${r.length} 題</span>`:`<span style="background: var(--accent-color); color: white; padding: 3px 9px; border-radius: 12px; font-size: 14px; font-weight: bold;">📚 官方預設題庫：共 ${r.length} 題</span>`}}openModal(e="classicsQuiz"){this.currentActiveType=e;const t=document.getElementById("modal-focus-question-bank");t&&(t.classList.add("active"),t.style.display="flex",this.switchTab(e))}closeModal(){const e=document.getElementById("modal-focus-question-bank");e&&(e.classList.remove("active"),setTimeout(()=>{e.classList.contains("active")||(e.style.display="none")},150)),this.closeQuestionEditForm()}switchTab(e){this.currentActiveType=e,this.editingIndex=-1,this.closeQuestionEditForm(),document.querySelectorAll(".focus-qb-tab-btn").forEach(n=>{n.dataset.type===e?(n.classList.add("active"),n.style.background="var(--accent-color)",n.style.color="#ffffff",n.style.borderColor="var(--accent-color)"):(n.classList.remove("active"),n.style.background="var(--bg-card)",n.style.color="var(--text-primary)",n.style.borderColor="var(--border-color)")});const r=document.getElementById("focusQbSearchInput");r&&(r.value=this.searchKeywords[e]||""),this.updateTagFilterSelect(e),this.renderList()}getAllTags(e=this.currentActiveType){const t=this.getPool(e),r=new Set;return t.forEach(n=>{const s=this.normalizeItem(e,n);e==="songQuiz"?(s.tags||this.parseSongTags(s.tag)).forEach(l=>{l&&r.add(l)}):s.tag&&r.add(s.tag)}),Array.from(r)}handleTagFilter(e){this.selectedTagFilters||(this.selectedTagFilters={}),this.selectedTagFilters[this.currentActiveType]=e,this.renderList()}updateTagFilterSelect(e=this.currentActiveType){const t=document.getElementById("focusQbTagFilterWrapper"),r=document.getElementById("focusQbTagFilterSelect");if(!(!t||!r))if(e==="songQuiz"){t.style.display="flex";const n=this.getAllTags("songQuiz"),s=this.selectedTagFilters&&this.selectedTagFilters.songQuiz||"all";let i=`<option value="all" ${s==="all"?"selected":""}>🏷️ 全部標籤歌單 (全部 ${this.getPool("songQuiz").length} 首)</option>`;n.forEach(l=>{const a=this.getPool("songQuiz").filter(o=>{const d=this.normalizeItem("songQuiz",o);return(d.tags||this.parseSongTags(d.tag)).includes(l)}).length;i+=`<option value="${l}" ${s===l?"selected":""}>🏷️ ${l} (${a} 首)</option>`}),r.innerHTML=i}else t.style.display="none"}renderList(){const e=this.currentActiveType,t=this.searchKeywords[e]||"",r=document.getElementById("focusQbListContainer"),n=document.getElementById("focusQbCountBadge");if(!r)return;const s=this.getPool(e),i=this.searchPool(e,t),l=this.isCustomPool(e);if(n&&(n.innerHTML=t?`🔍 搜尋符合：<strong>${i.length}</strong> / 全部 ${s.length} 題 ${l?"(✨ 自訂題庫)":"(📚 官方預設題庫)"}`:`📚 題庫總計：<strong>${s.length}</strong> 題 ${l?"(✨ 自訂題庫)":"(📚 官方預設題庫)"}`),i.length===0){r.innerHTML=`
          <div style="text-align: center; padding: 40px 20px; color: var(--text-muted);">
            <div style="font-size: 36px; margin-bottom: 8px;">📭</div>
            <div style="font-size: 15px; font-weight: bold;">查無符合「${t}」的題目</div>
            <div style="font-size: 14px; margin-top: 4px;">您可以清除搜尋關鍵字，或點選上方「➕ 新增題目」！</div>
          </div>
        `;return}let a="";i.forEach((o,d)=>{const p=o._originalIndex;let c="";if(e==="classicsQuiz"){const u=o.typeBadge.includes("作者")?"rgba(0,122,255,0.1)":"rgba(16,185,129,0.1)",g=o.typeBadge.includes("作者")?"var(--accent-color)":"#10b981";c=`
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap;">
              <span style="background: ${u}; color: ${g}; padding: 2px 8px; border-radius: 6px; font-size: 14px; font-weight: bold;">${o.typeBadge}</span>
              <span style="font-weight: bold; font-size: 15px; color: var(--text-primary);">
                ${d+1}. ${this.highlightText(o.prompt,t)}
              </span>
            </div>
            <div style="font-size: 14px; color: var(--text-secondary); display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 6px;">
              ${o.title?`<span><strong>出處作品：</strong>${this.highlightText(o.title,t)}</span>`:""}
              ${o.author?`<span><strong>作者/主角：</strong>${this.highlightText(o.author,t)}${o.dynasty?` (${o.dynasty})`:""}</span>`:""}
              <span style="color: #10b981;"><strong>正解：</strong>${this.highlightText(o.answer,t)}</span>
            </div>
            <div style="font-size: 14px; color: var(--text-muted); line-height: 1.5; background: var(--bg-input); padding: 8px; border-radius: 6px;">
              <strong>四選一選項：</strong>${(o.options||[]).map(b=>b===o.answer?`<span style="color: #10b981; font-weight:bold;">${b} (正解)</span>`:b).join("、 ")}
            </div>
          `}else e==="characterTest"?c=`
            <div style="display: flex; align-items: center; gap: 14px;">
              <div style="font-size: 28px; font-weight: bold; width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; background: rgba(0,122,255,0.1); border-radius: 8px; color: var(--accent-color); flex-shrink: 0;">
                ${this.highlightText(o.char,t)}
              </div>
              <div style="flex: 1; min-width: 0;">
                <div style="font-size: 15px; font-weight: bold; color: var(--text-primary); margin-bottom: 4px;">
                  ${d+1}. 提示：${this.highlightText(o.clue,t)}
                </div>
                <div style="font-size: 14px; color: var(--text-secondary); display: flex; flex-wrap: wrap; gap: 12px;">
                  <span><strong>注音：</strong>${o.zhuyin||"無"}</span>
                  <span><strong>關聯詞：</strong>${this.highlightText(o.searchWord||"無",t)}</span>
                </div>
              </div>
            </div>
          `:e==="characterCrossword"?c=`
            <div style="display: flex; align-items: center; gap: 14px;">
              <div style="font-size: 26px; font-weight: bold; width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; background: rgba(16,185,129,0.1); border-radius: 8px; color: #10b981; flex-shrink: 0;">
                ${this.highlightText(o.centerChar,t)}
              </div>
              <div style="flex: 1; min-width: 0;">
                <div style="font-size: 14px; font-weight: bold; color: var(--text-primary); margin-bottom: 4px;">
                  ${d+1}. 中心正字【${this.highlightText(o.centerChar,t)}】${o.zhuyin?`（注音：${o.zhuyin}）`:""}
                </div>
                <div style="font-size: 14px; color: var(--text-secondary); display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 3px;">
                  <span><strong>四方字：</strong>${(o.surroundingChars||[]).map(u=>this.highlightText(u,t)).join("、 ")}</span>
                </div>
                <div style="font-size: 14px; color: var(--text-muted); background: var(--bg-input); padding: 4px 8px; border-radius: 4px; display: inline-block;">
                  <strong>組成詞語：</strong>${o.combinedWords&&o.combinedWords.length>0?o.combinedWords.map(u=>this.highlightText(u,t)).join("、 "):this.highlightText(o.searchWord||"",t)}
                </div>
              </div>
            </div>
          `:e==="characterUnitedWords"?c=`
            <div style="display: flex; align-items: center; gap: 14px;">
              <div style="font-size: 20px; font-weight: bold; padding: 8px 14px; display: flex; align-items: center; justify-content: center; background: rgba(245,158,11,0.1); border-radius: 8px; color: #f59e0b; flex-shrink: 0;">
                ${this.highlightText(o.word,t)}
              </div>
              <div style="flex: 1; min-width: 0;">
                <div style="font-size: 14px; font-weight: bold; color: var(--text-primary); margin-bottom: 4px;">
                  ${d+1}. 解答詞語【${this.highlightText(o.word,t)}】
                </div>
                <div style="font-size: 14px; color: var(--text-secondary); margin-bottom: 3px;">
                  <span><strong>散裝部件：</strong>${(o.parts||[]).map(u=>this.highlightText(u,t)).join(" + ")}</span>
                </div>
                <div style="font-size: 14px; color: var(--text-muted);">
                  <span><strong>解釋提示：</strong>${this.highlightText(o.clue||"無",t)}</span>
                </div>
              </div>
            </div>
          `:e==="songQuiz"&&(c=`
            <div style="display: flex; align-items: center; gap: 14px;">
              <div style="width: 48px; height: 48px; border-radius: 50%; background: #1f2937; border: 2px solid #374151; display: flex; align-items: center; justify-content: center; font-size: 22px; flex-shrink: 0; box-shadow: 0 2px 6px rgba(0,0,0,0.2);">
                🎵
              </div>
              <div style="flex: 1; min-width: 0;">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
                  ${(o.tags&&o.tags.length>0?o.tags:this.parseSongTags(o.tag)).map(b=>`<span style="background: rgba(16,185,129,0.12); color: #10b981; padding: 2px 8px; border-radius: 6px; font-size: 14px; font-weight: bold;">🏷️ ${this.highlightText(b,t)}</span>`).join(" ")}
                  <span style="font-weight: bold; font-size: 15px; color: var(--text-primary);">
                    ${d+1}. ${this.highlightText(o.title,t)}
                  </span>
                  ${o.artist?`<span style="font-size: 14px; color: var(--accent-color); font-weight: bold;">(${this.highlightText(o.artist,t)})</span>`:""}
                </div>
                <div style="font-size: 14px; color: var(--text-secondary); display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 5px;">
                  <span><strong>試聽播放：</strong>從第 ${o.startTime||0} 秒播放 ${o.duration||15} 秒</span>
                  ${o.youtubeUrl?`<a href="${o.youtubeUrl}" target="_blank" rel="noopener noreferrer" style="color: #ef4444; font-weight: bold; text-decoration: underline;">▶️ YouTube 試聽</a>`:""}
                </div>
                ${o.clue?`<div style="font-size: 14px; color: var(--text-muted); margin-bottom: 5px;">💡 提示：${this.highlightText(o.clue,t)}</div>`:""}
                <div style="font-size: 14px; color: var(--text-muted); background: var(--bg-input); padding: 5px 8px; border-radius: 6px;">
                  <strong>選項：</strong>${(o.options||[]).map(b=>b===o.title?`<span style="color: #10b981; font-weight:bold;">${b} (正解)</span>`:b).join("、 ")}
                </div>
              </div>
            </div>
          `);a+=`
          <div class="focus-qb-item-card" style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; gap: 14px; box-shadow: 0 2px 6px rgba(0,0,0,0.02);">
            <div style="flex: 1; min-width: 0;">${c}</div>
            <div style="display: flex; gap: 8px; flex-shrink: 0;">
              <button class="preset-btn" type="button" onclick="window.focusQB.openQuestionEditForm(${p})" title="編輯題目" style="background: var(--bg-input); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: bold;">
                ✏️ 編輯
              </button>
              <button class="preset-btn" type="button" onclick="window.focusQB.handleDeleteQuestion(${p})" title="刪除題目" style="background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.3); color: #ef4444; padding: 6px 10px; border-radius: 6px; cursor: pointer; font-size: 14px; font-weight: bold;">
                🗑️ 刪除
              </button>
            </div>
          </div>
        `}),r.innerHTML=a}highlightText(e,t){if(!e)return"";if(!t)return String(e);const r=new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")})`,"gi");return String(e).replace(r,'<span style="background: #fef08a; color: #854d0e; padding: 0 2px; border-radius: 2px; font-weight:bold;">$1</span>')}handleSearchInput(e){this.searchKeywords[this.currentActiveType]=e,this.renderList()}async handleDeleteQuestion(e){const t=this.currentActiveType,r=this.getPool(t),n=this.normalizeItem(t,r[e]),s=n.title||n.char||n.centerChar||n.word||`第 ${e+1} 題`;await window.boardDialog.confirm(`確定要刪除題目「${s}」嗎？`,{danger:!0})&&(this.deleteQuestion(t,e),window.app&&typeof window.app.showNotification=="function"&&window.app.showNotification("成功","題目已成功刪除！"),this.renderList(),this.updateAdminBadge(t))}openQuestionEditForm(e=-1){this.editingIndex=e;const t=this.currentActiveType,r=document.getElementById("focusQbEditFormContainer"),n=document.getElementById("focusQbEditFormTitle"),s=document.getElementById("focusQbFormFields");if(!r||!s)return;const i=e>=0,l=this.getPool(t),a=i?l[e]:{},o=this.normalizeItem(t,a);n&&(n.textContent=i?`✏️ 編輯題目 (${this.getTypeName(t)})`:`➕ 新增題目 (${this.getTypeName(t)})`);let d="";if(t==="classicsQuiz"){const p=o.title||o.work||"",c=o.author||"",u=o.dynasty||"",g=o.quote||o.prompt||"",b=o.prompt||(g?`「${g}」出自？`:""),m=o.answer||o.correctOption||"",x=o.fullPoem||o.explanation||"",f=o.options||["","","",""];d=`
          <div style="display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 12px; margin-bottom: 12px;">
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">作品名 / 典故名 *</label>
              <input type="text" id="qb_input_title" value="${p}" placeholder="例如：水調歌頭 或 畫蛇添足" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">作者 / 主角</label>
              <input type="text" id="qb_input_author" value="${c}" placeholder="例如：蘇軾" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">朝代</label>
              <input type="text" id="qb_input_dynasty" value="${u}" placeholder="例如：宋" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">名句引言 *</label>
            <input type="text" id="qb_input_quote" value="${g}" placeholder="例如：但願人長久，千里共嬋娟。" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">題目問句 *</label>
            <input type="text" id="qb_input_prompt" value="${b}" placeholder="例如：「但願人長久，千里共嬋娟。」出自哪一部作品？" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
          <div class="option-sort-grid" data-id-prefix="qb_input_opt" style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 12px;">
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 1 (A)</span></label>
              <input type="text" id="qb_input_opt0" value="${f[0]||""}" placeholder="選項A" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 2 (B)</span></label>
              <input type="text" id="qb_input_opt1" value="${f[1]||""}" placeholder="選項B" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 3 (C)</span></label>
              <input type="text" id="qb_input_opt2" value="${f[2]||""}" placeholder="選項C" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 4 (D)</span></label>
              <input type="text" id="qb_input_opt3" value="${f[3]||""}" placeholder="選項D" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px; color:#10b981;">標準解答 (必須與上方其中一個選項完全一致) *</label>
            <input type="text" id="qb_input_answer" value="${m}" placeholder="例如：蘇軾 或 水調歌頭" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid #10b981; background:var(--bg-input); color:var(--text-primary);">
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">原典 / 完整詩詞全文 (作答後解析與複習呈現)</label>
            <textarea id="qb_input_fullPoem" rows="3" placeholder="請輸入完整詩詞原文..." class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary); font-family:inherit;">${x}</textarea>
          </div>
        `}else if(t==="characterTest")d=`
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">正字 (解答單字) *</label>
              <input type="text" id="qb_input_char" maxlength="1" value="${o.char||""}" placeholder="例如：足" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary); font-size:16px; font-weight:bold;">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">注音符號</label>
              <input type="text" id="qb_input_zhuyin" value="${o.zhuyin||""}" placeholder="例如：ㄗㄨˊ" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">題幹提示語 (包含填空處) *</label>
            <input type="text" id="qb_input_clue" value="${o.clue||""}" placeholder="例如：畫蛇添（　）" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">延伸關聯詞語 (字典搜尋詞)</label>
            <input type="text" id="qb_input_searchWord" value="${o.searchWord||""}" placeholder="例如：畫蛇添足" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
        `;else if(t==="characterCrossword"){const p=o.surroundingChars||[];d=`
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">中心正字 (解答) *</label>
              <input type="text" id="qb_input_centerChar" maxlength="1" value="${o.centerChar||""}" placeholder="例如：天" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary); font-size:18px; font-weight:bold;">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">注音</label>
              <input type="text" id="qb_input_crosswordZhuyin" value="${o.zhuyin||""}" placeholder="例如：ㄊㄧㄢ" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 12px;">
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">周圍字 1 (上/前)</label>
              <input type="text" id="qb_input_topWord" maxlength="1" value="${p[0]||""}" placeholder="今" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">周圍字 2 (下/前)</label>
              <input type="text" id="qb_input_bottomWord" maxlength="1" value="${p[1]||""}" placeholder="明" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">周圍字 3 (左/後)</label>
              <input type="text" id="qb_input_leftWord" maxlength="1" value="${p[2]||""}" placeholder="氣" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">周圍字 4 (右/後)</label>
              <input type="text" id="qb_input_rightWord" maxlength="1" value="${p[3]||""}" placeholder="空" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">組成的四個詞語說明</label>
            <input type="text" id="qb_input_searchWord" value="${o.searchWord||""}" placeholder="例如：今天、明天、天氣、天空" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
        `}else if(t==="characterUnitedWords")d=`
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">解答詞語 *</label>
            <input type="text" id="qb_input_word" value="${o.word||""}" placeholder="例如：明月" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary); font-size:16px; font-weight:bold;">
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">散裝部件 (以空格分開) *</label>
            <input type="text" id="qb_input_parts" value="${(o.parts||[]).join(" ")}" placeholder="例如：日 月 月" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">詞語解釋 / 提示語 *</label>
            <input type="text" id="qb_input_clue" value="${o.clue||""}" placeholder="例如：形容夜空中明亮的月亮" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
        `;else if(t==="songQuiz"){const p=o.tag||"懷舊經典",c=o.title||"",u=o.artist||"",g=o.youtubeUrl||"",b=o.startTime??0,m=o.duration??15,x=o.options||[c,"","",""],f=o.clue||"";d=`
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">標籤分組 (可自訂或點擊快捷標籤切換/多選) *</label>
            <div style="display:flex; gap:6px; margin-bottom:6px; flex-wrap:wrap;">
              ${["古典音樂","經典台語","台灣五年級","台灣六年級","台灣七年級","台灣八年級","台灣九年級","經典日劇","經典韓劇","動漫神曲","童謠兒歌","80~90年代西洋經典情歌","歷年經典國片主題曲"].map(_=>`
          <button class="preset-btn" type="button" onclick="window.focusQB && window.focusQB.toggleSongQuizTag('${_}')" style="padding:5px 8px; font-size:14px; border-radius:4px; border:1px solid var(--border-color); background:var(--bg-card); cursor:pointer;">🏷️ ${_}</button>
        `).join("")}
            </div>
            <input type="text" id="qb_input_tag" value="${p}" placeholder="例如：經典台語, 台灣六年級 (可用逗號設定多個標籤)" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            <div style="font-size: 14px; color: var(--text-muted); margin-top: 4px;">💡 提示：點擊上方按鈕可快速切換或增減標籤，支援單首歌曲設定多個分類標籤（以逗號分隔）</div>
          </div>
          <div style="display: grid; grid-template-columns: 2fr 1fr; gap: 12px; margin-bottom: 12px;">
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px; color:#10b981;">歌曲名稱 (標準正解) *</label>
              <input type="text" id="qb_input_songTitle" value="${c}" placeholder="例如：月亮代表我的心" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid #10b981; background:var(--bg-input); color:var(--text-primary); font-weight:bold;">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">演唱者 / 歌手</label>
              <input type="text" id="qb_input_artist" value="${u}" placeholder="例如：鄧麗君" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">YouTube 網址或影片 ID *</label>
            <input type="text" id="qb_input_youtubeUrl" value="${g}" placeholder="例如：https://www.youtube.com/watch?v=bv_cEeDlop0" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">開始播放秒數 (秒)</label>
              <input type="number" min="0" id="qb_input_startTime" value="${b}" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div>
              <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">試聽播放秒數 (建議 30~60 秒，最長120秒)</label>
              <input type="number" min="5" max="120" id="qb_input_duration" value="${m}" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div class="option-sort-grid" data-id-prefix="qb_input_songOpt" style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 12px;">
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 1 (A)</span></label>
              <input type="text" id="qb_input_songOpt0" value="${x[0]||""}" placeholder="選項A" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 2 (B)</span></label>
              <input type="text" id="qb_input_songOpt1" value="${x[1]||""}" placeholder="選項B" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 3 (C)</span></label>
              <input type="text" id="qb_input_songOpt2" value="${x[2]||""}" placeholder="選項C" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
            <div data-sort-row>
              <label class="option-sort-label" style=" font-size:14px; font-weight:bold; margin-bottom:4px;"><span class="option-sort-no">選項 4 (D)</span></label>
              <input type="text" id="qb_input_songOpt3" value="${x[3]||""}" placeholder="選項D" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
            </div>
          </div>
          <div style="margin-bottom: 12px;">
            <label style="display:block; font-size:14px; font-weight:bold; margin-bottom:4px;">歌曲提示 / 背景說明</label>
            <input type="text" id="qb_input_songClue" value="${f}" placeholder="例如：1977年鄧麗君經典傳唱情歌" class="question-input" style="width:100%; box-sizing:border-box; margin:0; padding:8px; border-radius:6px; border:1px solid var(--border-color); background:var(--bg-input); color:var(--text-primary);">
          </div>
        `}s.innerHTML=d,y.optionSort?.refresh(s.querySelector(".option-sort-grid")),r.style.display="block",r.scrollIntoView({behavior:"smooth"})}closeQuestionEditForm(){const e=document.getElementById("focusQbEditFormContainer");e&&(e.style.display="none"),this.editingIndex=-1}saveQuestionEditForm(){const e=this.currentActiveType;try{let t=null;if(e==="classicsQuiz"){const r=document.getElementById("qb_input_title")?.value.trim(),n=document.getElementById("qb_input_author")?.value.trim()||"",s=document.getElementById("qb_input_dynasty")?.value.trim()||"",i=document.getElementById("qb_input_quote")?.value.trim(),l=document.getElementById("qb_input_prompt")?.value.trim()||(i?`「${i}」出自？`:""),a=document.getElementById("qb_input_opt0")?.value.trim(),o=document.getElementById("qb_input_opt1")?.value.trim(),d=document.getElementById("qb_input_opt2")?.value.trim(),p=document.getElementById("qb_input_opt3")?.value.trim(),c=document.getElementById("qb_input_fullPoem")?.value.trim()||"";if(!r)throw new Error("請輸入作品名或典故名！");if(!i)throw new Error("請輸入名句引言！");const u=[a,o,d,p].filter(Boolean);if(u.length<4)throw new Error("請完整填寫 4 個選項！");const g=document.getElementById("qb_input_answer")?.value.trim()||"";if(!u.includes(g))throw new Error("標準解答必須與其中一個選項完全相同！");t={title:r,work:r,author:n,dynasty:s,quote:i,prompt:l,options:u,answer:g,correctOption:g,fullPoem:c||i,explanation:c||`正解為：${g}`,category:n?"唐詩宋詞":"成語典故",type:n?"poetry":"idiom",id:`custom_q_${Date.now()}`,links:{sinoreading:`https://www.google.com/search?q=${encodeURIComponent(r+" 中讀網")}`,wikisource:`https://zh.wikisource.org/wiki/${encodeURIComponent(r)}`,wikipedia:`https://zh.wikipedia.org/wiki/${encodeURIComponent(r)}`}}}else if(e==="characterTest"){const r=document.getElementById("qb_input_char")?.value.trim(),n=document.getElementById("qb_input_zhuyin")?.value.trim()||"",s=document.getElementById("qb_input_clue")?.value.trim(),i=document.getElementById("qb_input_searchWord")?.value.trim()||"";if(!r)throw new Error("請輸入解答正字！");if(!s)throw new Error("請輸入題幹提示！");t={char:r,zhuyin:n,clue:s,searchWord:i||s.replace(/[（(].*?[）)]/g,r)}}else if(e==="characterCrossword"){const r=document.getElementById("qb_input_centerChar")?.value.trim(),n=document.getElementById("qb_input_crosswordZhuyin")?.value.trim()||"",s=document.getElementById("qb_input_topWord")?.value.trim()||"",i=document.getElementById("qb_input_bottomWord")?.value.trim()||"",l=document.getElementById("qb_input_leftWord")?.value.trim()||"",a=document.getElementById("qb_input_rightWord")?.value.trim()||"",o=document.getElementById("qb_input_searchWord")?.value.trim()||"";if(!r)throw new Error("請輸入中心正字！");if(!s||!i||!l||!a)throw new Error("請填寫全部 4 個周圍字！");t={char:r,centerChar:r,zhuyin:n,surrounding:[{char:s,pos:"before"},{char:i,pos:"before"},{char:l,pos:"after"},{char:a,pos:"after"}],searchWord:o||`${s}${r}、${i}${r}、${r}${l}、${r}${a}`}}else if(e==="characterUnitedWords"){const r=document.getElementById("qb_input_word")?.value.trim(),n=document.getElementById("qb_input_parts")?.value.trim()||"",s=document.getElementById("qb_input_clue")?.value.trim();if(!r)throw new Error("請輸入解答詞語！");if(!n)throw new Error("請輸入散裝部件！");if(!s)throw new Error("請輸入詞語提示！");const i=n.split(/[\s,，、+]+/).filter(Boolean);t={targetWord:r,word:r,components:i,parts:i,clue:s,searchWord:r}}else if(e==="songQuiz"){const r=document.getElementById("qb_input_tag")?.value.trim()||"精選歌單",n=this.parseSongTags(r),s=n.join(", ")||"精選歌單",i=document.getElementById("qb_input_songTitle")?.value.trim(),l=document.getElementById("qb_input_artist")?.value.trim()||"",a=document.getElementById("qb_input_youtubeUrl")?.value.trim(),o=Math.max(0,parseInt(document.getElementById("qb_input_startTime")?.value)||0),d=Math.max(5,Math.min(120,parseInt(document.getElementById("qb_input_duration")?.value)||60)),p=document.getElementById("qb_input_songOpt0")?.value.trim(),c=document.getElementById("qb_input_songOpt1")?.value.trim(),u=document.getElementById("qb_input_songOpt2")?.value.trim(),g=document.getElementById("qb_input_songOpt3")?.value.trim(),b=document.getElementById("qb_input_songClue")?.value.trim()||"";if(!i)throw new Error("請輸入歌曲名稱(標準正解)！");if(!a)throw new Error("請輸入 YouTube 網址！");let m=[p,c,u,g].filter(Boolean);if(m.length<4)throw new Error("請完整填寫 4 個選項！");if(!m.includes(i))throw new Error("歌曲正解必須包含在 4 個選項之中！");let x="";const f=a.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/ ]{11})/);f&&f[1]&&(x=f[1]),t={id:`song_${Date.now()}`,tag:s,tags:n.length>0?n:[s],title:i,artist:l,youtubeUrl:a,youtubeId:x||a,startTime:o,duration:d,options:m,clue:b}}this.saveQuestion(e,t,this.editingIndex),window.app&&typeof window.app.showNotification=="function"&&window.app.showNotification("成功",this.editingIndex>=0?"題目修改已儲存！":"新題目已成功加入題庫！"),this.closeQuestionEditForm(),this.renderList(),this.updateAdminBadge(e)}catch(t){alert(t.message||"儲存失敗，請檢查欄位！")}}openImportDialog(e=this.currentActiveType){this.currentActiveType=e;const t=document.getElementById("focusQbFileInput");t&&(t.value="",t.click())}handleFileUpload(e){const t=e.target.files&&e.target.files[0];if(!t)return;const r=this.currentActiveType,n=new FileReader;n.onload=s=>{try{const i=this.importPool(r,s.target.result,"replace");window.app&&typeof window.app.showNotification=="function"?window.app.showNotification("成功",`成功匯入 ${i} 筆題目至【${this.getTypeName(r)}】！`):alert(`成功匯入 ${i} 筆題目！`),this.renderList(),this.updateAdminBadge(r)}catch(i){alert("匯入失敗："+i.message)}},n.readAsText(t,"UTF-8")}async handleResetDefault(e=this.currentActiveType){await window.boardDialog.confirm(`確定要將【${this.getTypeName(e)}】題庫還原為官方預設題庫嗎？
所有自訂增修將會被清除。`,{icon:"♻️"})&&(this.resetPool(e),window.app&&typeof window.app.showNotification=="function"&&window.app.showNotification("成功",`【${this.getTypeName(e)}】已成功恢復為官方預設題庫！`),this.renderList(),this.updateAdminBadge(e))}}y.FocusQuestionBankManager=E,y.focusQB=new E,document.addEventListener("board-admin-ready",()=>{const h=document.getElementById("modal-focus-question-bank");h&&h.addEventListener("click",e=>{e.target===h&&y.focusQB.closeModal()})})})(typeof window<"u"?window:this);
