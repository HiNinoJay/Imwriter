let writingSortMode = false;
const storeNames=['manuscripts','journals','submissions'];
const defaultAuthorMottos=['写下去，故事就会继续。','每一稿都让作品更靠近它的读者。','先写下来，答案会在字里行间出现。'];
let authorName='作者',authorMottos=[...defaultAuthorMottos],authorMottoIndex=0;
let historyNeedsSave=false, editingHistoryId=null, editingWritingDraft=false;
let db, dataStore={manuscripts:[],journals:[],submissions:[],submissionHistory:[],historyExcludedIds:[],appSettings:{},writingDrafts:[]}, directoryHandle=null, desktopDataFolder=null, storageReady=false, acceptedJournalIds=new Set(), currentView='overview', toastTimer, selectedJournalName=null, selectedManuscriptCategory='', selectedManuscriptStatus='', selectedManuscriptSearch='', journalAcceptedOnly=false, journalSortMode=false, journalInProgressOnly=false, selectedStatisticsYear='all', profileInfoReturnState=null, selectedSubmissionIdsForBatch=[], resolveDeleteConfirmation=null;
const $=(s,root=document)=>root.querySelector(s), $$=(s,root=document)=>[...root.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateString=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const today=()=>dateString(new Date());
let statisticsCalendarMonth=null;
function normalizeTemporaryMemo(value){return{text:String(value?.text??''),updatedAt:String(value?.updatedAt??'')};}
function readLegacyTemporaryMemo(){try{return normalizeTemporaryMemo({text:localStorage.getItem('imwriter-temporary-memo')||'',updatedAt:localStorage.getItem('imwriter-temporary-memo-edited-at')||''});}catch{return normalizeTemporaryMemo(null);}}
function clearLegacyTemporaryMemo(){try{localStorage.removeItem('imwriter-temporary-memo');localStorage.removeItem('imwriter-temporary-memo-edited-at');}catch{}}
function shouldMigrateLegacyMemo(data){if(!Object.prototype.hasOwnProperty.call(data,'temporaryMemo'))return true;const saved=normalizeTemporaryMemo(data.temporaryMemo),legacy=readLegacyTemporaryMemo();return!saved.text&&Boolean(legacy.text)&&(!saved.updatedAt||legacy.updatedAt>saved.updatedAt);}
let temporaryMemo=normalizeTemporaryMemo(null),temporaryMemoSaveTimer=null,temporaryMemoSaveQueue=Promise.resolve(),dataSaveQueue=Promise.resolve();
const fmt=(d,options={month:'2-digit',day:'2-digit'})=>d?new Intl.DateTimeFormat('zh-CN',options).format(new Date(`${d}T00:00:00`)):'—';
const daysUntil=d=>Math.ceil((new Date(`${d}T00:00:00`)-new Date(`${today()}T00:00:00`))/86400000);
function daysSinceLastSubmission(submissions){const lastDate=submissions.map(item=>String(item.submittedAt||item.recordedAt||'').slice(0,10)).filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value)).sort().at(-1);if(!lastDate)return null;const [year,month,day]=today().split('-').map(Number),[lastYear,lastMonth,lastDay]=lastDate.split('-').map(Number),todayUtc=Date.UTC(year,month-1,day),lastUtc=Date.UTC(lastYear,lastMonth-1,lastDay);return Math.max(0,Math.floor((todayUtc-lastUtc)/86400000));}
function openSettingsDB(){return new Promise((resolve,reject)=>{const request=indexedDB.open('manuscript-archive',2);request.onupgradeneeded=()=>{const database=request.result;if(!database.objectStoreNames.contains('settings'))database.createObjectStore('settings',{keyPath:'id'});};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
function getSetting(id){return new Promise((resolve,reject)=>{const request=db.transaction('settings').objectStore('settings').get(id);request.onsuccess=()=>resolve(request.result?.value);request.onerror=()=>reject(request.error);});}
function setSetting(id,value){return new Promise((resolve,reject)=>{const request=db.transaction('settings','readwrite').objectStore('settings').put({id,value});request.onsuccess=resolve;request.onerror=()=>reject(request.error);});}
function cloneData(value){return JSON.parse(JSON.stringify(value));}
function all(store){return Promise.resolve(cloneData(dataStore[store]||[]));}
function writeFileData(data){const contents=JSON.stringify({format:'imwriter-data',version:1,updatedAt:new Date().toISOString(),...data,temporaryMemo:normalizeTemporaryMemo(data.temporaryMemo??temporaryMemo)},null,2);return Promise.resolve(window.ImwriterDesktop?window.ImwriterDesktop.writeData(contents):directoryHandle.getFileHandle('imwriter-data.json',{create:true}).then(async handle=>{const writable=await handle.createWritable();await writable.write(contents);await writable.close();})).catch(error=>{showStorageError('无法写入所选文件夹。请重新连接并授权该文件夹后再继续；尚未保存的更改不会被确认。');throw error;});}
async function persistCurrentData(){if(!storageReady)return;const snapshot=await dataset(),save=dataSaveQueue.catch(()=>{}).then(()=>writeFileData(snapshot));dataSaveQueue=save;return save;}
function put(store,value){syncSubmissionHistory();const list=dataStore[store];if(!list)throw new Error(`未知数据表：${store}`);const index=list.findIndex(item=>item.id===value.id);if(index<0)list.push(cloneData(value));else list[index]=cloneData(value);return persistCurrentData().then(()=>value);}
function remove(store,id){syncSubmissionHistory();const list=dataStore[store];if(!list)return Promise.resolve();dataStore[store]=list.filter(item=>item.id!==id);return persistCurrentData();}
function putMany(store,values){syncSubmissionHistory();const list=dataStore[store];if(!list)throw new Error(`未知数据表：${store}`);for(const value of values){const index=list.findIndex(item=>item.id===value.id);if(index<0)list.push(cloneData(value));else list[index]=cloneData(value);}return persistCurrentData();}
const uid=()=>crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(16).slice(2)}`;
function setSelectedJournalName(name){selectedJournalName=name||null;const url=new URL(location.href);if(selectedJournalName)url.searchParams.set('journal',selectedJournalName);else url.searchParams.delete('journal');history.replaceState(null,'',url);}
function persistJournalFilter(){const url=new URL(location.href),filter=journalAcceptedOnly?'accepted':journalInProgressOnly?'progress':null;if(filter)url.searchParams.set('journalFilter',filter);else url.searchParams.delete('journalFilter');history.replaceState(null,'',url);}
function restoreJournalRouteState(){const params=new URLSearchParams(location.search),filter=params.get('journalFilter');selectedJournalName=params.get('journal');journalAcceptedOnly=filter==='accepted';journalInProgressOnly=filter==='progress';}
async function dataset(){syncSubmissionHistory();const{manuscripts,journals,submissions,submissionHistory,historyExcludedIds,appSettings,writingDrafts}=cloneData(dataStore);acceptedJournalIds=new Set(submissions.filter(item=>statusOf(item)==='ACCEPTED').map(item=>item.journalId));return{manuscripts,journals,submissions,submissionHistory,historyExcludedIds,appSettings,writingDrafts,temporaryMemo:normalizeTemporaryMemo(temporaryMemo),authorName,authorMottos:[...authorMottos]};}
function validateData(data){return data&&Array.isArray(data.manuscripts)&&Array.isArray(data.journals)&&Array.isArray(data.submissions);}
function replaceLocalData(data){dataStore={manuscripts:cloneData(data.manuscripts),journals:cloneData(data.journals),submissions:cloneData(data.submissions),submissionHistory:cloneData(Array.isArray(data.submissionHistory)?data.submissionHistory:[]),historyExcludedIds:cloneData(Array.isArray(data.historyExcludedIds)?data.historyExcludedIds:[]),appSettings:cloneData(data.appSettings&&typeof data.appSettings==='object'?data.appSettings:{}),writingDrafts:cloneData(Array.isArray(data.writingDrafts)?data.writingDrafts:data.manuscripts.filter(m=>m.writing!==false&&!m.discarded))};historyNeedsSave=!Array.isArray(data.writingDrafts);temporaryMemo=normalizeTemporaryMemo(data.temporaryMemo);authorName=String(data.authorName||'作者');authorMottos=Array.isArray(data.authorMottos)?data.authorMottos.map(item=>String(item||'').trim()).filter(Boolean):[...defaultAuthorMottos];authorMottoIndex=0;acceptedJournalIds=new Set(dataStore.submissions.filter(item=>statusOf(item)==='ACCEPTED').map(item=>item.journalId));renderAuthorMotto();}
async function importFileData(handle){let fileHandle,legacy=false;try{fileHandle=await handle.getFileHandle('imwriter-data.json');}catch(error){if(error.name!=='NotFoundError')throw error;try{fileHandle=await handle.getFileHandle('iamwriter-data.json');legacy=true;}catch(legacyError){if(legacyError.name!=='NotFoundError')throw legacyError;throw error;}}const parsed=JSON.parse(await(await fileHandle.getFile()).text());if(!validateData(parsed))throw new Error('数据文件格式不正确');const needsMemoMigration=shouldMigrateLegacyMemo(parsed);replaceLocalData(needsMemoMigration?{...parsed,temporaryMemo:readLegacyTemporaryMemo()}:parsed);if(legacy||needsMemoMigration){await writeFileData(await dataset());if(needsMemoMigration)clearLegacyTemporaryMemo();}}
async function connectFolder(handle){storageReady=false;directoryHandle=handle;await setSetting('directoryHandle',handle);replaceLocalData({manuscripts:[],journals:[],submissions:[]});try{await importFileData(handle);}catch(error){if(error.name==='NotFoundError'){temporaryMemo=readLegacyTemporaryMemo();await writeFileData(await dataset());clearLegacyTemporaryMemo();}else throw error;}storageReady=true;$('#storage-gate').hidden=true;$('#choose-folder').textContent='重新选择存储文件夹';$('#choose-another-folder').hidden=false;applyLaunchScreenPreference();await render();}
async function connectDesktopFolder(folder){storageReady=false;desktopDataFolder=folder;replaceLocalData({manuscripts:[],journals:[],submissions:[]});const contents=await window.ImwriterDesktop.readData();if(contents===null){temporaryMemo=readLegacyTemporaryMemo();await writeFileData(await dataset());clearLegacyTemporaryMemo();}else{const parsed=JSON.parse(contents);if(!validateData(parsed))throw new Error('数据文件格式不正确');const needsMemoMigration=shouldMigrateLegacyMemo(parsed);replaceLocalData(needsMemoMigration?{...parsed,temporaryMemo:readLegacyTemporaryMemo()}:parsed);if(needsMemoMigration){await writeFileData(await dataset());clearLegacyTemporaryMemo();}}storageReady=true;$('#storage-gate').hidden=true;applyLaunchScreenPreference();await render();}
async function bootStorage(){if(window.ImwriterDesktop){desktopDataFolder=await window.ImwriterDesktop.getFolder();if(!desktopDataFolder){$('#choose-folder').textContent='选择文件夹以继续';$('#choose-another-folder').hidden=true;$('#storage-gate').hidden=false;return;}$('#choose-folder').textContent='重新连接已选文件夹';$('#choose-another-folder').hidden=false;await connectDesktopFolder(desktopDataFolder);return;}if(!('showDirectoryPicker'in window)){showStorageError('当前浏览器不支持网页直接读写文件夹。请使用新版 Chrome 或 Edge，并通过 localhost 或 HTTPS 打开。');return;}directoryHandle=await getSetting('directoryHandle');if(directoryHandle){try{let permission=await directoryHandle.queryPermission({mode:'readwrite'});if(permission!=='granted')permission=await directoryHandle.requestPermission({mode:'readwrite'});if(permission==='granted'){await connectFolder(directoryHandle);return;}}catch(error){console.warn('Could not reconnect the selected folder',error);}}$('#choose-folder').textContent=directoryHandle?'重新连接已选文件夹':'选择文件夹并继续';$('#choose-another-folder').hidden=!directoryHandle;$('#storage-gate').hidden=false;}
function toast(msg){const el=$('#toast');el.textContent=msg;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),2300);}
const views={writing:'稿件ing',settings:'其他配置',overview:'总览',recommendations:'投稿建议',pending:'投稿中',unlocked:'已解冻',accepted:'已录用',history:'投稿历史',manuscripts:'我的稿件',journals:'刊物资料',events:'活动资料',statistics:'数据统计'};
function submissionBlockKey(s){return s.batchId?`batch:${s.batchId}`:`record:${s.id}`;}
function countSubmissionBlocks(records){return new Set(records.map(submissionBlockKey)).size;}
function bindActivityTooltip(){const tooltip=document.createElement('div');tooltip.id='activity-tooltip';tooltip.className='activity-tooltip';tooltip.setAttribute('role','tooltip');tooltip.hidden=true;document.body.append(tooltip);const show=cell=>{tooltip.textContent=cell.dataset.tooltip||'';tooltip.hidden=false;const rect=cell.getBoundingClientRect(),tip=tooltip.getBoundingClientRect();let left=rect.left+(rect.width-tip.width)/2,top=rect.top-tip.height-8;if(top<8)top=Math.min(window.innerHeight-tip.height-8,rect.bottom+8);left=Math.max(8,Math.min(left,window.innerWidth-tip.width-8));tooltip.style.left=`${left}px`;tooltip.style.top=`${Math.max(8,top)}px`;};document.addEventListener('mouseover',event=>{const cell=event.target.closest('.activity-day');if(cell)show(cell);else if(!event.target.closest('.activity-tooltip'))tooltip.hidden=true;});document.addEventListener('focusin',event=>{const cell=event.target.closest('.activity-day');if(cell)show(cell);});document.addEventListener('focusout',event=>{if(event.target.closest('.activity-day'))tooltip.hidden=true;});document.addEventListener('click',event=>{const cell=event.target.closest('.activity-day.has-submissions');if(cell)showActivityDayInfo(cell.dataset.date);});}async function showActivityDayInfo(date){const data=await dataset(),records=data.submissions.filter(item=>item.submittedAt===date).sort(compareSubmissionNewest);if(!records.length)return;profileInfoReturnState=null;$('#profile-info-done').textContent='关闭';$('#profile-info-title').textContent=fmt(date,{year:'numeric',month:'long',day:'numeric'});$('#profile-info-eyebrow').textContent='SUBMISSIONS ON THIS DAY';$('#profile-info-content').innerHTML=`<div class="profile-info-grid"><div class="profile-info-row"><span>投稿情况</span><strong class="activity-submission-total">${countSubmissionBlocks(records)} 次投稿 · ${records.length} 篇稿件</strong></div>${records.map(record=>{const manuscript=data.manuscripts.find(item=>item.id===record.manuscriptId),journal=data.journals.find(item=>item.id===record.journalId),status=statusOf(record);return`<article class="activity-submission-status-row"><div class="activity-submission-status-copy"><strong><button type="button" class="dialog-link" data-manuscript-info="${record.manuscriptId}" data-submission-context="${esc(record.id)}">${esc(manuscript?.title||'未命名稿件')}</button></strong><small><button type="button" class="dialog-link" data-profile-info="${record.journalId}">${profileDisplayNameMarkup(journal)}</button> · ${statusName(status)}</small>${record.batchId?'<small>同一批次</small>':''}${record.notes?`<small>${esc(record.notes)}</small>`:''}</div><span class="pill ${statusClass(status)}">${statusName(status)}</span></article>`;}).join('')}</div>`;$('#profile-info-backdrop').hidden=false;bindRecommendationActions($('#profile-info-content'));}function submissionActivityCalendarMarkup(submissions){const todayDate=new Date();todayDate.setHours(12,0,0,0);const todayKey=dateString(todayDate),rangeStart=new Date(todayDate);rangeStart.setDate(rangeStart.getDate()-363);const firstWeek=new Date(rangeStart);firstWeek.setDate(firstWeek.getDate()-((firstWeek.getDay()+6)%7));const lastWeek=new Date(todayDate);lastWeek.setDate(lastWeek.getDate()+(6-((lastWeek.getDay()+6)%7)));const weekCount=Math.floor((lastWeek-firstWeek)/604800000)+1,buckets=new Map();for(const submission of submissions){const key=String(submission.submittedAt||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(key)||key<dateString(rangeStart)||key>todayKey)continue;let blocks=buckets.get(key);if(!blocks){blocks=new Set();buckets.set(key,blocks);}blocks.add(submissionBlockKey(submission));}const total=[...buckets.values()].reduce((sum,blocks)=>sum+blocks.size,0),monthFormat=new Intl.DateTimeFormat('zh-CN',{month:'numeric'});let previousMonth=-1;const weeks=Array.from({length:weekCount},(_,weekIndex)=>{const weekStart=new Date(firstWeek);weekStart.setDate(weekStart.getDate()+weekIndex*7);const month=weekStart.getMonth(),monthLabel=month!==previousMonth?`${monthFormat.format(weekStart)}`:'';previousMonth=month;const days=Array.from({length:7},(_,dayIndex)=>{const date=new Date(weekStart);date.setDate(date.getDate()+dayIndex);const key=dateString(date),count=buckets.get(key)?.size||0,level=count===0?0:count===1?1:count===2?2:3,tooltip=`${date.getFullYear()}年${date.getMonth()+1}月${date.getDate()}日 · ${count} 次投稿`;return count?`<button type="button" class="activity-day has-submissions level-${level}" data-date="${key}" data-tooltip="${tooltip}" aria-label="${tooltip}" aria-describedby="activity-tooltip"></button>`:`<span class="activity-day level-${level}" data-tooltip="${tooltip}" aria-label="${tooltip}" aria-describedby="activity-tooltip"></span>`;}).join('');return`<div class="activity-week"><span class="activity-month">${monthLabel}</span>${days}</div>`;}).join('');return`<section class="submission-activity"><div class="submission-activity-head"><h2>投稿热力图</h2><div class="submission-activity-summary">最近一年 · ${total} 次投稿</div></div><div class="activity-chart-scroll"><div class="activity-chart"><div class="activity-calendar" role="img" aria-label="最近一年投稿活跃日历">${weeks}</div><div class="activity-weekday-labels" aria-hidden="true"><span></span><span>一</span><span></span><span>三</span><span></span><span>五</span><span></span><span></span></div></div></div><div class="activity-legend"><span>少</span><i class="level-0"></i><i class="level-1"></i><i class="level-2"></i><i class="level-3"></i><span>多</span></div></section>`;}
function countManuscripts(records){return new Set(records.map(s=>s.manuscriptId)).size;}
function compareSubmissionNewest(a,b){return(b.submittedAt||'').localeCompare(a.submittedAt||'')||(b.recordedAt||'').localeCompare(a.recordedAt||'')||(b.id||'').localeCompare(a.id||'');}
function statusOf(s){if(s.status!=='PENDING')return s.status;if(s.targetType==='EVENT')return'PENDING';if(s.unlockedAt&&daysUntil(s.unlockedAt)<0)return'UNLOCKED';return'PENDING';}
function resultDate(s){const status=statusOf(s);if(status==='ACCEPTED')return s.acceptedAt||'';if(status==='REJECTED')return s.rejectedAt||'';if(status==='WITHDRAWN')return s.withdrawnAt||'';return '';}
function dayDiff(from,to){if(!from||!to)return null;const start=new Date(`${from}T00:00:00`).getTime(),end=new Date(`${to}T00:00:00`).getTime();if(!Number.isFinite(start)||!Number.isFinite(end))return null;return Math.round((end-start)/86400000);}
function outcomeOfRecord(s,data){const status=statusOf(s);if(status==='ACCEPTED'||status==='REJECTED'||status==='WITHDRAWN')return status;if(isHistoryRecord(s,data))return'ENDED';return status;}
function submissionOutcomes(data){const priority={ACCEPTED:6,PENDING:5,UNLOCKED:4,ENDED:3,REJECTED:2,WITHDRAWN:1},blocks=new Map();for(const s of data.submissions){const key=submissionBlockKey(s),outcome=outcomeOfRecord(s,data),current=blocks.get(key);if(!current||priority[outcome]>(priority[current]||0))blocks.set(key,outcome);}return[...blocks.values()];}
function historyReason(s,data){const status=statusOf(s);if(status==='UNLOCKED')return'已解冻';if(status==='REJECTED')return'投稿失败';if(status==='WITHDRAWN')return'已撤稿';return'活动结束 · 未录用';}
function isHistoryRecord(s,data){const status=statusOf(s);if(status==='ACCEPTED')return false;if(status==='REJECTED'||status==='WITHDRAWN')return true;if(s.targetType!=='EVENT')return false;const journal=data.journals.find(j=>j.id===s.journalId),end=journal?.eventDateTime||s.eventDateTimeSnapshot;return!!end&&new Date(end).getTime()<=Date.now();}
function manuscriptCategory(m){const text=(m.genre||'').trim();if(!text)return'';if(text.includes('短篇'))return'短篇';if(text.includes('中篇'))return'中篇';if(text.includes('长篇'))return'长篇';if(text.includes('诗歌')||text==='诗')return'诗歌';if(text.includes('散文'))return'散文';if(text==='其他')return'其他';return'';}
function categoryMatches(m,j){const detected=manuscriptCategory(m);return !j.category||!detected||j.category===detected;}
function eventHasEnded(j){return j.type==='event'&&!!j.eventDateTime&&new Date(j.eventDateTime).getTime()<=Date.now();}
function eventReady(j){return j.type!=='event'||!!j.submissionDeadline&&new Date(j.submissionDeadline).getTime()>Date.now()&&!(j.eventDateTime&&new Date(j.eventDateTime).getTime()<=Date.now());}
function eventState(j){if(j.eventDateTime&&new Date(j.eventDateTime).getTime()<=Date.now())return'活动已结束';if(!j.submissionDeadline)return'待补截止时间';if(new Date(j.submissionDeadline).getTime()<=Date.now())return'征稿已截止';return'征稿中';}
function recommendationQuality({manuscript,journal}){const category=manuscriptCategory(manuscript),categoryScore=journal.category?(category===journal.category?0:1):2,range=suggestedWordRange(journal);if(!range)return categoryScore;const words=Number(manuscript.wordCount),hasWords=manuscript.wordCount!==''&&manuscript.wordCount!=null;if(!hasWords)return categoryScore+1;const min=journal.suggestedMinWords===''||journal.suggestedMinWords==null?null:Number(journal.suggestedMinWords),max=journal.suggestedMaxWords===''||journal.suggestedMaxWords==null?null:Number(journal.suggestedMaxWords);return categoryScore+(min!==null&&words<min||max!==null&&words>max?2:0);}
function buildRecommendations(data,{dismissed=false,multi=false,afterAccepted=false}={}){const candidates=data.manuscripts.filter(manuscript=>{const hasAccepted=data.submissions.some(s=>s.manuscriptId===manuscript.id&&statusOf(s)==='ACCEPTED');return !manuscript.discarded&&(afterAccepted?hasAccepted:!hasAccepted);}).flatMap(manuscript=>data.journals.filter(j=>!j.archived&&eventReady(j)&&!data.submissions.some(s=>s.manuscriptId===manuscript.id&&s.journalId===j.id)&&categoryMatches(manuscript,j)&&Boolean(manuscript.dismissedJournalIds?.includes(j.id))===dismissed).map(journal=>({manuscript,journal})));if(dismissed||afterAccepted)return candidates.sort((a,b)=>compareManuscriptRecommendationOrder(a.manuscript,b.manuscript)||a.manuscript.title.localeCompare(b.manuscript.title,'zh-CN')||compareRecommendationItems(a,b));const groups=new Map();for(const item of candidates){if(!groups.has(item.manuscript.id))groups.set(item.manuscript.id,[]);groups.get(item.manuscript.id).push(item);}const firstChoice=[],alternatives=[];for(const items of groups.values()){const hasOngoing=data.submissions.some(s=>s.manuscriptId===items[0].manuscript.id&&statusOf(s)==='PENDING'&&!isHistoryRecord(s,data));items.sort(compareRecommendationItems);if(hasOngoing)alternatives.push(...items);else firstChoice.push(...items);}const result=multi?alternatives:firstChoice;return result.sort((a,b)=>compareManuscriptRecommendationOrder(a.manuscript,b.manuscript)||a.manuscript.title.localeCompare(b.manuscript.title,'zh-CN')||compareRecommendationItems(a,b));}
function profileDisplayName(j){const name=j?.name||'未命名刊物',section=(j?.section||'').trim(),category=j?.category||'未分类',accepted=j?.type!=='event'&&acceptedJournalIds.has(j?.id);return`${name}${section?`【${section}】`:''}【${category}】${accepted?'【录用】':''}`;}
function profileDisplayNameMarkup(j){return esc(profileDisplayName(j));}
function suggestedWordRange(journal){const hasMin=journal?.suggestedMinWords!==''&&journal?.suggestedMinWords!=null,hasMax=journal?.suggestedMaxWords!==''&&journal?.suggestedMaxWords!=null;if(!hasMin&&!hasMax)return'';const min=hasMin?Number(journal.suggestedMinWords):null,max=hasMax?Number(journal.suggestedMaxWords):null;return min!==null&&max!==null?`${min}–${max} 字`:min!==null?`至少 ${min} 字`:`不超过 ${max} 字`;}
function wordCountGuidance(manuscript,journal){const range=suggestedWordRange(journal);if(!range)return null;const min=journal.suggestedMinWords===''||journal.suggestedMinWords==null?null:Number(journal.suggestedMinWords),max=journal.suggestedMaxWords===''||journal.suggestedMaxWords==null?null:Number(journal.suggestedMaxWords),hasWords=manuscript.wordCount!==''&&manuscript.wordCount!=null,words=Number(manuscript.wordCount);if(!hasWords)return{range,detail:'稿件未填写字数',fits:false};if(min!==null&&words<min)return{range,detail:`作品 ${words} 字，低于建议`,fits:false};if(max!==null&&words>max)return{range,detail:`作品 ${words} 字，超过建议`,fits:false};return{range,detail:`作品 ${words} 字`,status:'符合建议',fits:true};}
function recommendationOptionMarkup({manuscript,journal},mode='plain',grouped=false){const detected=manuscriptCategory(manuscript),fit=journal.category?(detected?`稿件与刊物分类均为 ${esc(journal.category)}`:`刊物分类：${esc(journal.category)} · 请确认稿件适配`):'刊物未设置分类',wordGuidance=wordCountGuidance(manuscript,journal),actions=mode==='active'?`<button class="mini-button" data-cancel-recommendation="${manuscript.id}" data-recommend-journal-id="${journal.id}">取消建议</button><button class="mini-button accept" data-recommend-manuscript="${manuscript.id}" data-recommend-journal="${journal.id}">开始投稿</button>`:mode==='dismissed'?`<button class="mini-button accept" data-restore-recommendation="${manuscript.id}" data-recommend-journal-id="${journal.id}">恢复建议</button>`:`<button class="mini-button accept" data-recommend-manuscript="${manuscript.id}" data-recommend-journal="${journal.id}">开始投稿</button>`,route=grouped?`<button type="button" class="recommendation-profile-link" data-profile-info="${journal.id}">${profileDisplayNameMarkup(journal)}</button>`:`<button type="button" class="recommendation-profile-link" data-manuscript-info="${manuscript.id}">${esc(manuscript.title)}</button><span>→</span><button type="button" class="recommendation-profile-link" data-profile-info="${journal.id}">${profileDisplayNameMarkup(journal)}</button>`;return`<article class="recommendation-card"><div class="recommendation-copy"><div class="recommendation-route">${route}</div><div class="recommendation-reason">${fit} · 尚未投过该刊物${wordGuidance?` · ${esc(wordGuidance.range)} · ${wordGuidance.status?`${esc(wordGuidance.detail)} · <span class="word-guidance-fit">${wordGuidance.status}</span>`:`<span class="word-guidance-warning">${esc(wordGuidance.detail)}</span>`}`:''}</div></div><div class="recommendation-actions">${actions}</div></article>`;}
function recommendationPreview(items,limit){const ids=[];for(const item of items)if(!ids.includes(item.manuscript.id)&&ids.length<limit)ids.push(item.manuscript.id);return items.filter(item=>ids.includes(item.manuscript.id));}
function recommendationMarkup(items,mode='plain',bucket='single'){if(!items.length)return`<div class="empty-inline">${mode==='dismissed'?'没有已取消的建议':'目前没有符合条件的投稿建议。可以新增稿件或刊物，系统会自动更新。'}</div>`;const groups=new Map();for(const item of items){if(!groups.has(item.manuscript.id))groups.set(item.manuscript.id,{manuscript:item.manuscript,items:[]});groups.get(item.manuscript.id).items.push(item);}return`<div class="recommendation-manuscript-grid">${[...groups.values()].map(({manuscript,items:options})=>`<button type="button" class="recommendation-manuscript-card" data-open-recommendations="${manuscript.id}" data-recommendation-mode="${mode}" data-recommendation-bucket="${bucket}"><span class="recommendation-manuscript-copy"><strong>${esc(manuscript.title)}</strong><small>${esc(manuscriptCategory(manuscript)||'未分类')}${manuscript.wordCount?` · ${manuscript.wordCount} 字`:''}</small><small>最新定稿时间：${(manuscript.latestFinalAt||manuscript.completedAt)?fmt(manuscript.latestFinalAt||manuscript.completedAt,{year:'numeric',month:'2-digit',day:'2-digit'}):'未填写'}</small></span>${mode==='dismissed'?'':`<span class="recommendation-manuscript-count">${options.length}<small>个可投对象</small></span>`}<span class="recommendation-manuscript-arrow" aria-hidden="true">›</span></button>`).join('')}</div>`;}
function journalProfileCard(j,data){const submissions=data.submissions.filter(s=>s.journalId===j.id),accepted=submissions.filter(s=>statusOf(s)==='ACCEPTED').length,link=safeJournalUrl(j.url);return`<article class="journal-card ${j.archived?'archived-card':''}"><div class="card-top"><div><span class="journal-category">刊物${j.category?` · ${esc(j.category)}`:''}${j.archived?' · 已归档':''}</span><h3>${profileDisplayNameMarkup(j)}</h3><p>${esc(j.method||'投稿方式待补充')}${j.freezeDays?` · 默认 ${j.freezeDays} 天解冻`:''}</p>${suggestedWordRange(j)?`<p>建议字数：${esc(suggestedWordRange(j))}</p>`:''}</div></div>${j.email?`<p class="journal-detail"><button type="button" class="email-copy" data-copy-email="${esc(j.email)}" title="复制投稿邮箱">${esc(j.email)}</button></p>`:''}${link?`<a class="journal-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">投稿相关链接 ↗</a>`:''}${j.notes?`<p class="journal-detail journal-notes">${esc(j.notes)}</p>`:''}<div class="journal-card-actions">${j.archived?'':`<button class="mini-button accept" data-submit-journal="${j.id}">投稿</button>`}<button class="mini-button" data-edit-journal="${j.id}">编辑</button>${j.archived?`<button class="mini-button accept" data-restore-journal="${j.id}">恢复</button>`:`<button class="mini-button" data-archive-journal="${j.id}">归档</button>`}<button class="mini-button danger" data-delete-journal="${j.id}">删除</button></div><div class="journal-metrics"><div><b>${submissions.length}</b><span>投稿次数</span></div><div><b>${accepted}</b><span>录用</span></div><div><b>${submissions.length?Math.round(accepted/submissions.length*100):0}%</b><span>录用率</span></div></div></article>`;}
function journalSortValue(j){return Number.isFinite(j?.sortOrder)?j.sortOrder:Number.MAX_SAFE_INTEGER;}
function compareJournals(a,b){return(a.type==='event'?1:0)-(b.type==='event'?1:0)||journalSortValue(a)-journalSortValue(b)||a.name.localeCompare(b.name,'zh-CN')||(a.category||'').localeCompare(b.category||'','zh-CN');}
function compareManuscriptRecommendationOrder(a,b){return(b.latestFinalAt||b.completedAt||'').localeCompare(a.latestFinalAt||a.completedAt||'')||(b.createdAt||'').localeCompare(a.createdAt||'');}
function compareStatisticsTargets(a,b){const rank=j=>j.type==='event'?(j.archived||eventHasEnded(j)?2:0):1;return rank(a)-rank(b)||journalSortValue(a)-journalSortValue(b)||a.name.localeCompare(b.name,'zh-CN')||(a.category||'').localeCompare(b.category||'','zh-CN');}
function compareRecommendationItems(a,b){return(a.journal.type==='event'?1:0)-(b.journal.type==='event'?1:0)||journalSortValue(a.journal)-journalSortValue(b.journal)||recommendationQuality(a)-recommendationQuality(b)||a.journal.name.localeCompare(b.journal.name,'zh-CN')||(a.journal.category||'').localeCompare(b.journal.category||'','zh-CN');}
function groupPublications(items){const grouped=new Map();for(const j of items){const key=j.name.trim().toLocaleLowerCase();if(!grouped.has(key))grouped.set(key,{key,name:j.name.trim(),items:[]});grouped.get(key).items.push(j);}return[...grouped.values()].map(group=>({...group,items:group.items.sort((a,b)=>journalSortValue(a)-journalSortValue(b)||(a.section||'').localeCompare(b.section||'','zh-CN')||(a.category||'').localeCompare(b.category||'','zh-CN'))})).sort((a,b)=>journalSortValue(a.items[0])-journalSortValue(b.items[0])||a.name.localeCompare(b.name,'zh-CN'));}
async function moveJournalGroup(groupKey,direction){const data=await dataset(),groups=groupPublications(data.journals.filter(j=>j.type!=='event')),inProgressIds=new Set(data.submissions.filter(s=>statusOf(s)==='PENDING').map(s=>s.journalId)),visible=groups.filter(group=>(!journalInProgressOnly||group.items.some(j=>inProgressIds.has(j.id)))&&(!journalAcceptedOnly||group.items.some(j=>data.submissions.some(s=>s.journalId===j.id&&statusOf(s)==='ACCEPTED')))),index=visible.findIndex(group=>group.key===groupKey),target=index+direction;if(index<0||target<0||target>=visible.length)return;const from=groups.findIndex(group=>group.key===visible[index].key),to=groups.findIndex(group=>group.key===visible[target].key);[groups[from],groups[to]]=[groups[to],groups[from]];await savePublicationOrder(groups);toast('刊物顺序已保存');render();}
async function movePublicationCategory(id,direction){const data=await dataset(),groups=groupPublications(data.journals.filter(j=>j.type!=='event')),group=groups.find(item=>item.items.some(j=>j.id===id));if(!group)return;const inProgressIds=new Set(data.submissions.filter(s=>statusOf(s)==='PENDING').map(s=>s.journalId)),visible=group.items.filter(j=>(!journalInProgressOnly||inProgressIds.has(j.id))&&(!journalAcceptedOnly||data.submissions.some(s=>s.journalId===j.id&&statusOf(s)==='ACCEPTED'))),index=visible.findIndex(j=>j.id===id),target=index+direction;if(index<0||target<0||target>=visible.length)return;const from=group.items.findIndex(j=>j.id===visible[index].id),to=group.items.findIndex(j=>j.id===visible[target].id);[group.items[from],group.items[to]]=[group.items[to],group.items[from]];await savePublicationOrder(groups);toast('分类顺序已保存');render();}
function animateJournalReorder(previousRects){const cards=$$('[data-sort-group]'),moving=[];for(const card of cards){const previous=previousRects.get(card.dataset.sortGroup);if(!previous)continue;const current=card.getBoundingClientRect(),dx=previous.left-current.left,dy=previous.top-current.top;if(!dx&&!dy)continue;card.classList.add('is-reordering');card.style.transition='none';card.style.transform=`translate(${dx}px,${dy}px)`;moving.push(card);}if(!moving.length)return;void moving[0].offsetWidth;requestAnimationFrame(()=>{for(const card of moving){card.style.transition='';card.style.transform='';}});setTimeout(()=>moving.forEach(card=>{card.classList.remove('is-reordering');card.style.transition='';card.style.transform='';}),340);}
async function reorderJournalGroup(fromKey,toKey){const previousRects=new Map($$('[data-sort-group]').map(card=>[card.dataset.sortGroup,card.getBoundingClientRect()])),journals=(await all('journals')).filter(j=>j.type!=='event'),groups=groupPublications(journals),from=groups.findIndex(group=>group.key===fromKey),to=groups.findIndex(group=>group.key===toKey);if(from<0||to<0||from===to)return;const moved=groups.splice(from,1)[0];groups.splice(to,0,moved);await savePublicationOrder(groups);toast('刊物顺序已保存');await render();animateJournalReorder(previousRects);}
function bindJournalDrag(){const cards=$$('[data-sort-group]');if(!cards.length)return;let draggedKey='';const clear=()=>cards.forEach(card=>card.classList.remove('drag-over','dragging'));cards.forEach(card=>{card.addEventListener('dragstart',event=>{draggedKey=card.dataset.sortGroup;card.classList.add('dragging');if(event.dataTransfer){event.dataTransfer.effectAllowed='move';try{event.dataTransfer.setData('text/plain',draggedKey);}catch(error){}}});card.addEventListener('dragend',()=>{draggedKey='';clear();});card.addEventListener('dragover',event=>{if(!draggedKey||card.dataset.sortGroup===draggedKey)return;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='move';cards.forEach(item=>item.classList.toggle('drag-over',item===card));});card.addEventListener('dragleave',()=>card.classList.remove('drag-over'));card.addEventListener('drop',event=>{event.preventDefault();const target=card.dataset.sortGroup;clear();if(draggedKey&&target&&draggedKey!==target){const source=draggedKey;draggedKey='';reorderJournalGroup(source,target);}});});}
async function savePublicationOrder(groups){const updates=[];groups.forEach((group,position)=>group.items.forEach((j,index)=>updates.push({...j,sortOrder:(position+1)*1000+index})));await putMany('journals',updates);}
async function nextActivitySortOrder(){const values=(await all('journals')).filter(j=>j.type==='event'&&Number.isFinite(j.sortOrder)).map(j=>j.sortOrder);return values.length?Math.min(...values)-10:0;}
function sortActivities(items,baseline){return items.sort((a,b)=>journalSortValue(a)-journalSortValue(b)||baseline(a,b));}
async function moveActivity(id,direction){const activities=(await all('journals')).filter(j=>j.type==='event'),active=activities.filter(j=>!j.archived&&!eventHasEnded(j)),activeBaseline=(a,b)=>{if(!a.submissionDeadline&&!b.submissionDeadline)return a.name.localeCompare(b.name,'zh-CN');if(!a.submissionDeadline)return-1;if(!b.submissionDeadline)return 1;return a.submissionDeadline.localeCompare(b.submissionDeadline);};sortActivities(active,activeBaseline);const list=active,index=list.findIndex(item=>item.id===id),target=index+direction;if(index<0||target<0||target>=list.length)return;[list[index],list[target]]=[list[target],list[index]];const updates=active.map((item,position)=>({...item,sortOrder:(position+1)*10}));await putMany('journals',updates);toast('活动优先级已保存');render();}
function journalDirectoryMarkup(groups,selectedName,data){
  const statusClasses=items=>{
    const ids=new Set(items.map(j=>j.id));
    const records=data.submissions.filter(s=>ids.has(s.journalId));
    const accepted=records.some(s=>statusOf(s)==='ACCEPTED');
    const pending=records.some(s=>statusOf(s)==='PENDING'&&!isHistoryRecord(s,data));
    return `${accepted?' has-accepted':''}${pending?' has-in-progress':''}`;
  };
  return `<button type="button" class="journal-chip all-journals-chip${statusClasses(groups.flatMap(group=>group.items))} ${selectedName===null?'selected':''}" data-select-journal="">全部刊物</button>${groups.map(group=>{
    const archived=group.items.every(j=>j.archived);
    return `<button type="button" class="journal-chip${statusClasses(group.items)} ${selectedName===group.key?'selected':''} ${archived?'archived':''}" data-select-journal="${esc(group.key)}"><strong>${esc(group.name)}${journalFlagMarkup(group.items.some(j=>j.marked))}</strong></button>`;
  }).join('')}`;
}
const manuscriptTypes=['短篇','中篇','长篇','诗歌','散文','其他'];
function manuscriptType(m){return manuscriptCategory(m)||(m.genre?'其他':'未分类');}
function manuscriptCategoryMarkup(manuscripts,selected){const categories=manuscriptTypes.filter(category=>manuscripts.some(m=>manuscriptType(m)===category));if(manuscripts.some(m=>!m.genre))categories.push('未分类');return`<button type="button" class="journal-chip ${selected===''?'selected':''}" data-select-manuscript-category="">全部 <small>${manuscripts.length}</small></button>${categories.map(category=>`<button type="button" class="journal-chip ${selected===category?'selected':''}" data-select-manuscript-category="${esc(category)}">${esc(category)} <small>${manuscripts.filter(m=>manuscriptType(m)===category).length} 篇</small></button>`).join('')}`;}
function manuscriptSubmissionFlags(m,data){const records=data.submissions.filter(s=>s.manuscriptId===m.id),accepted=records.some(s=>statusOf(s)==='ACCEPTED'),active=records.some(s=>{const status=statusOf(s);return(status==='PENDING'||(status==='UNLOCKED'&&isCurrentUnlocked(s,data)))&&!isHistoryRecord(s,data)});return{records,accepted,active,idle:!accepted&&!active};}
function manuscriptsInCategory(data){return data.manuscripts.filter(m=>!selectedManuscriptCategory||manuscriptType(m)===selectedManuscriptCategory);}
function manuscriptStatusMarkup(manuscripts,data,selected){const counts={active:0,idle:0,accepted:0,discarded:0};for(const m of manuscripts){if(m.discarded){counts.discarded++;continue;}const flags=manuscriptSubmissionFlags(m,data);if(flags.active)counts.active++;if(flags.accepted)counts.accepted++;if(flags.idle)counts.idle++;}const options=[['','全部',manuscripts.length],['PENDING','投稿中',counts.active],['UNSUBMITTED','未投稿',counts.idle],['ACCEPTED','已录用',counts.accepted],['DISCARDED','废稿',counts.discarded]];return options.map(([value,label,count])=>`<button type="button" class="journal-chip ${selected===value?'selected':''}" data-select-manuscript-status="${value}">${label} <small>${count}</small></button>`).join('');}
function manuscriptCardsMarkup(data,category='',status='',query=''){const manuscripts=[...data.manuscripts].filter(m=>!category||manuscriptType(m)===category).filter(m=>String(m.title||'').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).filter(m=>{if(!status)return true;const flags=manuscriptSubmissionFlags(m,data);return status==='DISCARDED'?Boolean(m.discarded):m.discarded?false:status==='PENDING'?flags.active:status==='ACCEPTED'?flags.accepted:flags.idle;}).sort((a,b)=>(b.latestFinalAt||b.completedAt||'').localeCompare(a.latestFinalAt||a.completedAt||'')||(b.createdAt||'').localeCompare(a.createdAt||'')||data.manuscripts.indexOf(b)-data.manuscripts.indexOf(a));return manuscripts.length?manuscripts.map(m=>{const subs=data.submissions.filter(s=>s.manuscriptId===m.id);return`<article class="manuscript-card"><div class="card-top"><div><h3>${esc(m.title)}${journalFlagMarkup(m.marked)} <span class="manuscript-type-badge" data-genre="${esc(manuscriptType(m))}">${esc(manuscriptType(m))}</span> ${m.discarded?'<span class="pill rejected">废稿</span>':''}</h3><p class="manuscript-id">ID：${esc(m.id)}</p>${m.markdownFile?`<p class="markdown-file-label">已关联 · ${esc(m.markdownFile.name)}</p>` : ''}<p>${esc(m.genre||'未填写体裁')}${m.wordCount?` · ${m.wordCount} 字`:''}</p>${m.notes?`<p class="journal-detail journal-notes">备注：${esc(m.notes)}</p>`:''}</div><button type="button" class="journal-mark-button activity-mark-button" data-mark-manuscript="${esc(m.id)}" aria-label="标记稿件" aria-pressed="${Boolean(m.marked)}" title="标记稿件">${journalTagIcon()}</button></div><div class="journal-card-actions">${m.discarded?'':`<button class="mini-button accept" data-manuscript-post="${m.id}">投稿</button>`}<button class="mini-button" data-discard-manuscript="${esc(m.id)}">${m.discarded?'恢复稿件':'揉成一团'}</button><button type="button" class="mini-button" data-manuscript-link="${esc(m.id)}">${m.markdownFile?'重新关联':'关联文件'}</button>${m.markdownFile?`<button type="button" class="mini-button" data-manuscript-preview="${esc(m.id)}">读取关联</button>` : ''}<button type="button" class="mini-button ai-ask-button" data-manuscript-ask-ai="${esc(m.id)}">询问 AI</button><button class="mini-button" data-manuscript-submissions="${m.id}">投稿情况</button><button class="mini-button" data-edit-manuscript="${m.id}">编辑</button><button class="mini-button danger" title="删除稿件" data-delete-manuscript="${m.id}">删除</button></div><div class="journal-metrics"><div><b>${subs.length}</b><span>投稿次数</span></div><div><b>${subs.filter(s=>statusOf(s)==='ACCEPTED').length}</b><span>录用</span></div><div><button type="button" class="final-date-link" data-final-timeline="${esc(m.id)}" title="查看定稿时间轴">${(m.latestFinalAt||m.completedAt)?fmt(m.latestFinalAt||m.completedAt,{year:'numeric',month:'2-digit',day:'2-digit'}):'—'}</button><span>最新定稿时间</span></div></div></article>`}).join('') : empty(status==='PENDING'?'没有正在投稿的稿件':status==='ACCEPTED'?'还没有被录用的稿件':status==='UNSUBMITTED'?'没有待投的稿件':category?`${category}类稿件暂时为空`:'还没有稿件',status?'可以切换筛选条件看看其他稿件。':category?'可以在新增或编辑稿件时选择这个分类。':'先建立稿件档案，再为它记录投稿去向。','manuscript');}
function submissionCategoryFor(s,data){const manuscript=data.manuscripts.find(m=>m.id===s.manuscriptId),journal=data.journals.find(j=>j.id===s.journalId);return manuscriptCategory(manuscript||{})||manuscript?.genre||journal?.category||'未分类';}
function submissionCategoryFor(s,data){const manuscript=data.manuscripts.find(m=>m.id===s.manuscriptId),journal=data.journals.find(j=>j.id===s.journalId);return manuscriptCategory(manuscript||{})||manuscript?.genre||journal?.category||'未分类';}
function publicationCardsMarkup(entries,data){if(!entries.length)return'<div class="empty-inline">该刊物暂时没有分类资料</div>';return`<div class="journal-grid">${entries.map((j,index)=>{const records=data.submissions.filter(s=>s.journalId===j.id),accepted=records.filter(s=>statusOf(s)==='ACCEPTED').length,link=safeJournalUrl(j.url),section=(j.section||'').trim(),name=profileDisplayName(j);return`<article class="journal-card publication-category-card${accepted?' has-accepted':''}${records.some(s=>statusOf(s)==='PENDING'&&!isHistoryRecord(s,data))?' has-in-progress':''} ${j.archived?'archived-card':''}"><div class="card-top"><div><span class="journal-category">${esc(section?`${section} · ${j.category||'未分类'}`:j.category||'未分类')}${j.archived?' · 已归档':''}</span><h3>${esc(name)}${journalFlagMarkup(j.marked)}</h3><p>${esc(j.method||'投稿方式待补充')}${j.freezeDays?` · 默认 ${j.freezeDays} 天解冻`:''}</p>${suggestedWordRange(j)?`<p>建议字数：${esc(suggestedWordRange(j))}</p>`:''}</div>${journalCategoryControls(j,index,entries.length,name)}</div>${j.email?`<p class="journal-detail"><button type="button" class="email-copy" data-copy-email="${esc(j.email)}" title="复制投稿邮箱">${esc(j.email)}</button></p>`:''}${link?`<a class="journal-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">投稿相关链接 ↗</a>`:''}${j.notes?`<p class="journal-detail journal-notes">${esc(j.notes)}</p>`:''}<div class="journal-card-actions">${j.archived?'':`<button class="mini-button accept" data-pub-post="${j.id}">投稿</button>`}<button class="mini-button" data-target-submissions="${j.id}">投稿情况</button><button class="mini-button" data-pub-edit="${j.id}">编辑</button><button type="button" class="mini-button" data-copy-journal-body="${esc(j.id)}"${String(j.mailBody || '').trim() ? '' : ' disabled'}>复制邮件正文</button>${j.archived?`<button class="mini-button accept" data-pub-restore="${j.id}">恢复</button>`:`<button class="mini-button" data-pub-archive="${j.id}">归档</button>`}<button class="mini-button danger" data-pub-delete="${j.id}">删除</button></div><div class="journal-metrics"><div><b>${records.length}</b><span>投稿次数</span></div><div><b>${accepted}</b><span>录用</span></div><div><b>${records.length?Math.round(accepted/records.length*100):0}%</b><span>录用率</span></div></div></article>`}).join('')}</div>`;}
function journalSummaryCardsMarkup(groups,data){if(!groups.length)return'<div class="empty-inline">没有符合名称的刊物</div>';return`<div class="journal-summary-grid">${groups.map((group,index)=>{const ids=new Set(group.items.map(j=>j.id)),records=data.submissions.filter(s=>ids.has(s.journalId)),accepted=records.filter(s=>statusOf(s)==='ACCEPTED').length,inProgress=records.some(s=>statusOf(s)==='PENDING'&&!isHistoryRecord(s,data)),statusClasses=`${accepted?' has-accepted':''}${inProgress?' has-in-progress':''}`,tagKey=j=>`${(j.section||'').trim()}\u0001${j.category||'未分类'}`,tagLabels=new Map(group.items.map(j=>[tagKey(j),{section:(j.section||'').trim(),label:j.category||'未分类'}])),tags=[...tagLabels.keys()];return`<article class="journal-summary-card${statusClasses}${journalSortMode?' sortable':''}"${journalSortMode?' draggable="true"':''} data-sort-group="${esc(group.key)}"><button type="button" class="journal-summary-main" data-select-group="${esc(group.key)}"><span class="journal-summary-name">${esc(group.name)}${journalFlagMarkup(group.items.some(j=>j.marked))}</span><span class="journal-summary-tags">${tags.map(key=>{const tag=tagLabels.get(key),tagIds=new Set(group.items.filter(j=>tagKey(j)===key).map(j=>j.id)),count=records.filter(s=>tagIds.has(s.journalId)).length;return`<span class="journal-summary-tag">${tag.section?`${esc(tag.section)}·`:''}${esc(tag.label)} · ${count} 次</span>`}).join('')}</span><span class="journal-summary-metrics">${records.length} 次投稿　·　${accepted} 次录用　·　${tags.length} 个分类</span></button><span class="journal-order-controls"><button type="button" class="journal-mark-button" data-mark-journal-group="${esc(group.items[0].id)}" aria-label="标记刊物" aria-pressed="${group.items.some(j=>j.marked)}">${journalTagIcon()}</button><button type="button" data-journal-order="${esc(group.key)}" data-direction="-1" aria-label="${esc(group.name)}上移" ${index===0?'disabled':''}>↑</button><button type="button" data-journal-order="${esc(group.key)}" data-direction="1" aria-label="${esc(group.name)}下移" ${index===groups.length-1?'disabled':''}>↓</button></span></article>`}).join('')}</div>`;}
function journalContentMarkup(groups,data){if(!groups.length)return'<div class="empty-inline">没有符合名称的刊物</div>';if(selectedJournalName){const group=groups.find(item=>item.key===selectedJournalName)||groups[0];return`<section class="category-publications"><div class="section-head"><div><h2>${esc(group.name)}${journalFlagMarkup(group.items.some(j=>j.marked))} · 分类资料</h2><p class="recommendation-intro">以下每张卡片对应一条已录入的分类资料。</p></div><div class="journal-detail-actions"><button class="mini-button accept" data-add-publication-name="${esc(group.name)}">新增</button><button class="mini-button all-journals-chip" data-show-all-journals>返回全部刊物</button></div></div>${publicationCardsMarkup(group.items,data)}</section>`;}return`<section class="category-overview"><div class="section-head"><div><h2>各稿件分类投稿情况</h2><p class="recommendation-intro">按刊物名称汇总；点击刊物查看它录入的各分类资料。</p></div><span class="stat-note">${groups.length} 个刊物名称</span></div>${journalSummaryCardsMarkup(groups,data)}</section>`;}
function activityProgress(j){const now=Date.now();const deadline=j.submissionDeadline?new Date(j.submissionDeadline).getTime():NaN;const announce=j.eventDateTime?new Date(j.eventDateTime).getTime():NaN;const created=j.createdAt?new Date(/^\d{4}-\d{2}-\d{2}$/.test(j.createdAt)?`${j.createdAt}T00:00:00`:j.createdAt).getTime():NaN;const hasDeadline=Number.isFinite(deadline),hasAnnounce=Number.isFinite(announce);if(!hasDeadline&&!hasAnnounce)return null;const end=hasAnnounce?announce:deadline;const start=Number.isFinite(created)?created:(hasDeadline?Math.min(deadline,end)-30*86400000:end-30*86400000);const span=Math.max(1,end-start);const draftEnd=hasDeadline?Math.max(start,Math.min(deadline,end)):start;const announceEnd=hasAnnounce?Math.max(draftEnd,Math.min(announce,end)):draftEnd;const draftSpan=draftEnd-start,announceSpan=announceEnd-draftEnd;const part=(value,size)=>size<=0?0:Math.max(0,Math.min(100,Math.round(value/size*100)));const label=now<end?(hasDeadline&&now<deadline?countdownText(deadline,'征稿截止'):countdownText(end,hasAnnounce?'公布时间':'征稿截止')):(hasAnnounce?'公布时间已到':'征稿截止时间已到');return{draft:{width:part(draftSpan,span),fill:part(now-start,draftSpan)},announce:{width:part(announceSpan,span),fill:part(now-draftEnd,announceSpan)},label,done:now>=end};}
function activityProgressMarkup(j,{showLegend=true}={}){const info=activityProgress(j);if(!info)return'';const segments=[];if(info.draft.width>0)segments.push(`<span class="progress-seg draft" style="width:${info.draft.width}%"><span class="progress-fill" style="width:${info.draft.fill}%"></span></span>`);if(info.announce.width>0)segments.push(`<span class="progress-seg announce" style="width:${info.announce.width}%"><span class="progress-fill" style="width:${info.announce.fill}%"></span></span>`);const legend=(info.draft.width>0?'<i class="dot draft"></i>征稿':'')+(info.announce.width>0?'<i class="dot announce"></i>公布':'');return`<div class="activity-progress${info.done?' over':''}"><div class="progress-meta"><span>${esc(info.label)}</span>${showLegend?`<span class="progress-legend">${legend}</span>`:''}</div><div class="progress-track" role="img" aria-label="${esc(info.label)}" title="${esc(info.label)}">${segments.join('')}</div></div>`;}
function activityCard(j,data,index=0,total=1,showPriority=true){const link=safeJournalUrl(j.url),canSubmit=!j.archived&&!eventHasEnded(j)&&eventReady(j);return`<article class="journal-card activity-card ${j.archived?'archived-card':''}"><div class="card-top"><div><span class="journal-category">${eventState(j)}${j.archived?' · 已归档':''}</span><h3>${profileDisplayNameMarkup(j)}${journalFlagMarkup(j.marked)}</h3><p>${j.submissionDeadline?`征稿截止：${esc(formatEventTime(j.submissionDeadline))}`:'请编辑资料并填写征稿截止时间'}</p>${j.eventDateTime?`<p>活动结束/公布：${esc(formatEventTime(j.eventDateTime))}</p>`:''}${suggestedWordRange(j)?`<p>建议字数：${esc(suggestedWordRange(j))}</p>`:''}${activityProgressMarkup(j)}</div><button type="button" class="journal-mark-button activity-mark-button" data-mark-activity="${esc(j.id)}" aria-label="标记活动" aria-pressed="${Boolean(j.marked)}" title="标记活动">${journalTagIcon()}</button></div>${j.freezeDays?`<p class="journal-detail">默认解冻周期：${j.freezeDays} 天</p>`:''}${link?`<a class="journal-link" href="${esc(link)}" target="_blank" rel="noopener noreferrer">活动链接 ↗</a>`:''}${j.notes?`<p class="journal-detail journal-notes">${esc(j.notes)}</p>`:''}<div class="journal-card-actions">${canSubmit?`<button class="mini-button accept" data-submit-journal="${j.id}">投稿</button>`:''}<button class="mini-button" data-activity-submissions="${j.id}">投稿情况</button><button class="mini-button" data-edit-journal="${j.id}">编辑</button>${j.archived?`<button class="mini-button accept" data-restore-journal="${j.id}">恢复</button>`:`<button class="mini-button" data-archive-journal="${j.id}">归档</button>`}<button class="mini-button danger" data-delete-journal="${j.id}">删除</button></div>${showPriority?`<div class="activity-priority-controls"><span>优先级</span><button type="button" data-activity-order="${j.id}" data-direction="-1" ${index===0?'disabled':''}>↑ 上移</button><button type="button" data-activity-order="${j.id}" data-direction="1" ${index===total-1?'disabled':''}>↓ 下移</button></div>`:''}</article>`;}
function statusName(s){return({PENDING:'投稿中',UNLOCKED:'已解冻',ACCEPTED:'已录用',REJECTED:'明确退稿',WITHDRAWN:'主动撤稿'})[s]||s;}
function statusClass(s){return s.toLowerCase();}
function eventMilestones(s,journal){return{deadline:journal?.submissionDeadline??s.submissionDeadlineSnapshot??'',announcement:journal?.eventDateTime??s.eventDateTimeSnapshot??''};}
function leftText(s,journal){if(s.manuallyUnlockedAt&&statusOf(s)==='UNLOCKED')return `已解冻 ${Math.max(0,dayDiff(s.manuallyUnlockedAt,today())||0)} 天`;if(s.targetType==='EVENT'){const{deadline,announcement}=eventMilestones(s,journal),now=Date.now(),deadlineAt=deadline?new Date(deadline).getTime():NaN,announcementAt=announcement?new Date(announcement).getTime():NaN;if(Number.isFinite(deadlineAt)&&now<deadlineAt)return countdownText(deadlineAt,'征稿截止');if(Number.isFinite(announcementAt)){if(now<announcementAt)return countdownText(announcementAt,'公布时间');return'公布时间已到';}return Number.isFinite(deadlineAt)?'征稿截止时间已到':'请补充征稿截止时间';}const n=daysUntil(s.unlockedAt);if(n<0)return`已解冻 ${Math.abs(n)} 天`;if(n===0)return'今天解冻';return`剩余 ${n} 天`;}
function countdownText(target,label){const ms=target-Date.now(),days=Math.floor(ms/86400000),hours=Math.floor(ms%86400000/3600000);return`距${label} ${days?`${days}天 `:''}${hours?`${hours}小时`:'不足1小时'}`;}
function leftClass(s,journal){if(s.targetType==='EVENT'){const{deadline,announcement}=eventMilestones(s,journal),now=Date.now(),deadlineAt=deadline?new Date(deadline).getTime():NaN,announcementAt=announcement?new Date(announcement).getTime():NaN,target=Number.isFinite(deadlineAt)&&now<deadlineAt?deadlineAt:Number.isFinite(announcementAt)?announcementAt:deadlineAt;if(!Number.isFinite(target))return'soon';const ms=target-now;return ms<=0?'over':ms<=7*86400000?'soon':'';}const n=daysUntil(s.unlockedAt);return n<0?'over':n<=7?'soon':'';}
function recordDateText(s,status=statusOf(s)){const dateOptions={year:'numeric',month:'2-digit',day:'2-digit'};if(status==='ACCEPTED'&&s.acceptedAt)return`录用时间：${fmt(s.acceptedAt,dateOptions)}`;if(status==='REJECTED')return s.rejectedAt?`退稿时间：${fmt(s.rejectedAt,dateOptions)}`:'已退稿';if(status==='UNLOCKED'&&s.manuallyUnlockedAt)return`解冻时间：${fmt(s.manuallyUnlockedAt,dateOptions)}`;if(status==='UNLOCKED'&&s.unlockedAt)return`解冻时间：${fmt(s.unlockedAt,dateOptions)}`;if(status==='PENDING'&&s.unlockedAt)return`预计解冻：${fmt(s.unlockedAt,dateOptions)}`;return'';}
function elapsedProgress(s,journal){const status=statusOf(s);if(status==='ACCEPTED'&&!s.acceptedAt)return 0;if(status==='WITHDRAWN'||(status==='REJECTED'&&!s.rejectedAt))return 100;let endValue=s.unlockedAt;if(s.targetType==='EVENT'){const{deadline,announcement}=eventMilestones(s,journal),deadlineAt=deadline?new Date(deadline).getTime():NaN,announcementAt=announcement?new Date(announcement).getTime():NaN;endValue=Number.isFinite(announcementAt)&&(!Number.isFinite(deadlineAt)||announcementAt>deadlineAt)?announcement:deadline;}if(!s.submittedAt||!endValue)return 0;const start=new Date(`${s.submittedAt}T00:00:00`).getTime(),end=new Date(endValue).getTime(),progressAt=status==='ACCEPTED'?new Date(`${s.acceptedAt}T00:00:00`).getTime():status==='REJECTED'&&s.rejectedAt?new Date(`${s.rejectedAt}T00:00:00`).getTime():status==='UNLOCKED'?new Date(`${s.manuallyUnlockedAt||s.unlockedAt}T00:00:00`).getTime():Date.now();if(!Number.isFinite(start)||!Number.isFinite(end)||!Number.isFinite(progressAt)||end<=start)return 100;return Math.max(0,Math.min(100,Math.round((progressAt-start)/(end-start)*100)));}
function lookup(data,s){return data.isHistoryView?{manuscript:s.manuscriptSnapshot,journal:s.journalSnapshot}:{manuscript:data.manuscripts.find(x=>x.id===s.manuscriptId),journal:data.journals.find(x=>x.id===s.journalId)};}
function heading(title,subtitle,action='',extra=''){return`<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${(action||extra)?`<div class="heading-actions">${extra}${action?`<button class="small-add" data-action="${action}">＋ 新增${action==='manuscript'?'稿件':action==='writing'?'写作稿件':action==='journal'?'刊物':action==='event'?'活动':'刊物'}</button>`:''}</div>`:''}</div>`;}
function empty(title,desc,button=''){return`<div class="empty-state"><strong>${title}</strong><p>${desc}</p>${button?`<button class="button button-primary" data-action="${button}">＋ ${button==='submission'?'新增投稿':button==='writing'?'新增写作稿件':button==='manuscript'?'新增稿件':button==='event'?'新增活动':'新增刊物'}</button>`:''}</div>`;}
function submissionCard(s,data,showEventProgress=true){const {manuscript,journal}=lookup(data,s),st=statusOf(s),isEvent=s.targetType==='EVENT',eventProgress=showEventProgress&&isEvent&&(st==='PENDING'||st==='UNLOCKED')?activityProgressMarkup({...journal,submissionDeadline:journal?.submissionDeadline||s.submissionDeadlineSnapshot||'',eventDateTime:journal?.eventDateTime||s.eventDateTimeSnapshot||''}):'';return`<article class="submission-card"><div><div class="submission-title"><button type="button" class="submission-link" data-manuscript-info="${s.manuscriptId}" data-submission-context="${esc(s.id)}">${esc(manuscript?.title||'未命名稿件')}</button> <span class="pill ${statusClass(st)}">${statusName(st)}</span></div><div class="submission-meta"><button type="button" class="submission-link" data-profile-info="${s.journalId}">${profileDisplayNameMarkup(journal)}</button> <span>·</span> ${fmt(s.submittedAt,{year:'numeric',month:'2-digit',day:'2-digit'})} 投稿</div>${eventProgress}</div><div class="submission-right">${st==='PENDING'||st==='UNLOCKED'?`<div class="countdown ${leftClass(s,journal)}">${leftText(s,journal)}</div><div class="date-caption">${isEvent?`征稿截止：${formatEventTime(journal?.submissionDeadline||s.submissionDeadlineSnapshot||s.eventDateTimeSnapshot)}`:`${recordDateText(s,st)}`}</div>`:`<div class="date-caption">${recordDateText(s,st)||`投稿于 ${fmt(s.submittedAt)}`}</div>`}<div class="record-actions">${st==='PENDING'||st==='UNLOCKED'?`<button class="mini-button" data-edit="${s.id}">编辑</button><button class="mini-button accept" data-accept="${s.id}">录用</button>`:''}</div></div></article>`;}
async function render(){const data=await dataset(),page=$('#page');checkReminders(data);if(historyNeedsSave&&storageReady){historyNeedsSave=false;persistCurrentData().catch(()=>{historyNeedsSave=true;});}$('#breadcrumb').innerHTML=`工作台 <span>/</span> ${views[currentView]}`;$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===currentView));const pending=data.submissions.filter(s=>statusOf(s)==='PENDING'&&!isHistoryRecord(s,data)),unlocked=data.submissions.filter(s=>isCurrentUnlocked(s,data)),accepted=data.submissions.filter(s=>statusOf(s)==='ACCEPTED'),suggestions=buildRecommendations(data),multiSuggestions=buildRecommendations(data,{multi:true}),acceptedSuggestions=buildRecommendations(data,{afterAccepted:true}),dismissedSuggestions=buildRecommendations(data,{dismissed:true});$('#pending-count').textContent=countManuscripts(pending);$('#unlocked-count').textContent=countManuscripts(unlocked);$('#accepted-count').textContent=accepted.length;
if(currentView==='overview'){const idleDays=daysSinceLastSubmission(data.submissions),idleNote=idleDays===null?`${esc(authorName)}，你还没有投稿记录`:`${esc(authorName)}，你上一次投稿在${idleDays}天前`;const active=[...pending,...unlocked].sort((a,b)=>compareSubmissionNewest(a,b)).slice(0,10);const inProgressJournalIds=new Set(pending.map(s=>s.journalId));const journals=[...data.journals].map(j=>({...j,count:data.submissions.filter(s=>s.journalId===j.id).length,accepted:data.submissions.filter(s=>s.journalId===j.id&&statusOf(s)==='ACCEPTED').length,inProgress:inProgressJournalIds.has(j.id)})).sort((a,b)=>(b.inProgress?1:0)-(a.inProgress?1:0)||compareJournals(a,b)).slice(0,20);page.innerHTML=heading('投稿总览','给每一篇作品一份清晰、从容的投稿记录。','',`<span class="submission-gap-note overview-idle-note">｜${idleNote}</span>`)+writingHeatmapMarkup(data.writingDrafts||[])+`<div class="stats-grid"><div class="stat-card"><div class="stat-label">累计投稿</div><button type="button" class="stat-value stat-link" data-stat-detail="submissions" title="查看累计投稿明细">${countSubmissionBlocks(data.submissions)}</button><div class="stat-note">投稿过的次数，同一批次算一次</div></div><div class="stat-card"><div class="stat-label">投稿中</div><button type="button" class="stat-value stat-link" data-stat-detail="pending" title="查看投稿中明细">${countManuscripts(pending)}</button><div class="stat-note">仍在等待回复的稿件</div></div><div class="stat-card accent"><div class="stat-label">已解冻</div><div class="stat-value">${countManuscripts(unlocked)}</div><div class="stat-note">可以考虑再次投稿</div></div><div class="stat-card"><div class="stat-label">已录用</div><div class="stat-value">${countManuscripts(accepted)}</div><div class="stat-note">值得记下的好消息</div></div></div>${submissionActivityCalendarMarkup(data.submissions)}<section class="recommendation-section"><div class="section-head"><div><h2>可以尝试的投稿机会</h2><p class="recommendation-intro">按尚未投过的刊物和未截止活动筛选；不预测录用概率。</p></div><button data-go="recommendations">全部建议 →</button></div>${recommendationMarkup(recommendationPreview(suggestions,3))}</section><div class="dashboard-columns"><section><div class="section-head"><h2>近期投稿</h2><button data-go="pending">查看全部 →</button></div><div class="submission-list">${active.length?active.map(s=>submissionCard(s,data,false)).join(''):empty('还没有投稿记录','添加第一条投稿，开始建立你的写作档案。','submission')}</div></section><section><div class="section-head"><h2>刊物/活动一览</h2><span class="mini-links"><button data-go="journals">刊物 →</button><button data-go="events">活动 →</button></span></div><div class="journal-mini-list">${journals.length?journals.map(j=>`<div class="journal-mini"><span class="journal-dot ${j.type==='event'?'event-dot':''} ${j.archived?'archived-dot':''}"></span><span class="journal-mini-name"><button type="button" class="journal-mini-link" data-profile-info="${j.id}">${profileDisplayNameMarkup(j)}</button>${j.inProgress?'<small class="journal-mini-active">投稿中</small>':''}${j.type==='event'?'<small class="journal-mini-type">活动</small>':''}${j.archived?'<small class="journal-mini-archived">已归档</small>':''}</span><span class="journal-mini-count">${j.count} 次 · ${j.accepted} 篇录用</span></div>`).join(''):`<div class="empty-inline">添加刊物或活动资料后显示在这里</div>`}</div></section></div>`;
}else if(currentView==='recommendations'){page.innerHTML=heading('投稿建议','发现尚未尝试过的刊物或未截止活动，并一键创建投稿记录。')+`<p class="recommendation-note">建议依据：同一稿件从未投过该刊物或活动；已结束活动不再列入；已录用稿件单独显示在「已录用后的建议」。没有基于录用率的概率排序。</p><section class="recommendation-tier"><div class="section-head"><div><h2>一稿一投·优先选择</h2><p class="recommendation-intro">列出尚未在投的稿件所有符合条件、尚未投过的刊物和活动；每次选择一家投稿即可。</p></div></div>${recommendationMarkup(suggestions,'active','single')}</section><section class="recommendation-tier multi-submit-tier"><div class="section-head"><div><h2>一稿多投的建议</h2><p class="recommendation-intro">这里列出每篇稿件的其他可选投稿对象，可用于一稿多投。</p></div></div>${recommendationMarkup(multiSuggestions,'active','multi')}</section><details class="recommendation-tier accepted-recommendation-tier"><summary class="section-head accepted-recommendation-summary"><div><h2>已录用后的建议</h2><p class="recommendation-intro">为已经录用的稿件查找尚未投过、仍可投稿的刊物或活动。</p></div></summary>${recommendationMarkup(acceptedSuggestions,'active','accepted')}</details><details class="dismissed-recommendations"><summary>已取消的建议（${dismissedSuggestions.length+dismissedSubmittedJournalCount(data)}）</summary>${recommendationMarkup(dismissedRecommendationCards(data),'dismissed','dismissed')}</details>`;}else if(currentView==='history'){const historyData=makeHistoryViewData(data),rows=[...historyData.submissions].sort(compareSubmissionNewest);page.innerHTML=heading('投稿历史','汇总已解冻、退稿、撤稿，以及活动公布时间已到仍未录用的投稿记录。')+`<div class="stat-note history-note">${rows.length} 条历史记录 · 活动记录以公布时间作为结束时间</div><div id="record-table">${renderSubmissionTable(rows,historyData)}</div>`;}else if(['pending','unlocked','accepted'].includes(currentView)){const label=views[currentView],rows=data.submissions.filter(s=>(currentView==='unlocked'?isCurrentUnlocked(s,data):statusOf(s)===currentView.toUpperCase())&&(currentView!=='pending'||!isHistoryRecord(s,data))).sort((a,b)=>compareSubmissionNewest(a,b));page.innerHTML=heading(label,currentView==='pending'?'正在等待回音的稿件，解冻日期会自动计算。':currentView==='unlocked'?'已过解冻日期的投稿，可以重新安排下一站。':'把每一次录用与发表都珍藏起来。')+`<div class="list-toolbar"><input class="search-input" id="search-records" placeholder="搜索稿件或刊物…"><select class="filter-select" id="journal-filter"><option value="">所有刊物</option>${[...data.journals].sort(compareJournals).map(j=>`<option value="${j.id}">${j.type==='event'?'活动':'刊物'} · ${profileDisplayNameMarkup(j)}</option>`).join('')}</select>${currentView==='pending'?'<button type="button" class="mini-button" id="group-selected-batch">将所选投稿归为一批</button>':''}<span class="toolbar-spacer"></span><span class="stat-note">共 ${rows.length} 条记录</span></div><div id="record-table">${renderSubmissionTable(rows,data)}</div>`;
 }else if(currentView==='writing'){
  const allWriting=data.writingDrafts||[];
  const writing=sortedWritingDrafts(allWriting.filter(draft=>!isWritingDraftFinalized(draft,data.manuscripts)));
  const completedWriting=allWriting.filter(draft=>isWritingDraftFinalized(draft,data.manuscripts));
  page.innerHTML=heading('稿件ing',writingSortMode?'拖动正在写作的卡片调整顺序，完成后点击「完成调整」。':'查看正在写作的稿件和每天增加的字数。','writing',`<button type="button" class="small-add ${writingSortMode?'is-active':''}" id="toggle-writing-sort" aria-pressed="${writingSortMode}">${writingSortMode?'完成调整':'⇅ 调整顺序'}</button>`)+
    writingHeatmapMarkup(allWriting)+
    `<section class="writing-manuscripts"><div class="section-head"><h2>正在写作</h2><span class="stat-note">${writing.length} 篇</span></div>
    <div class="journal-grid" id="writing-cards">${writingDraftCardsMarkup(writing,data.manuscripts,true)}</div></section>
    <details class="writing-completed"><summary class="section-head"><h2>已定初稿</h2><span class="stat-note">${completedWriting.length} 篇 · 展开 / 收起</span></summary>
      <div class="journal-grid" id="writing-completed-cards">${completedWriting.length?writingDraftCardsMarkup(completedWriting,data.manuscripts):'<div class="empty-inline">还没有已定初稿的稿件。</div>'}</div>
    </details>`;
}else if(currentView==='settings'){
  page.innerHTML=settingsPageMarkup(data.appSettings||{}, data);
}else if(currentView==='manuscripts'){page.innerHTML=heading(`我的稿件·共${data.manuscripts.reduce((sum,m)=>sum+(Number(m.wordCount)||0),0).toLocaleString('zh-CN')}字`,'先按稿件类型，再按投稿状态筛选；卡片按最新定稿时间从新到旧排列。','manuscript')+`<section class="journal-selector-section manuscript-selector-section"><div class="journal-chip-list" id="manuscript-category-list">${manuscriptCategoryMarkup(data.manuscripts,selectedManuscriptCategory)}</div><div class="journal-chip-list manuscript-status-list" id="manuscript-status-list">${manuscriptStatusMarkup(manuscriptsInCategory(data),data,selectedManuscriptStatus)}</div><input type="search" class="search-input manuscript-search" id="manuscript-search" placeholder="搜索稿件名称…" aria-label="搜索稿件名称" value="${esc(selectedManuscriptSearch)}"></section><div class="journal-grid" id="manuscript-cards">${manuscriptCardsMarkup(data,selectedManuscriptCategory,selectedManuscriptStatus,selectedManuscriptSearch)}</div>`;
}else if(currentView==='journals'){const inProgressJournalIds=new Set(pending.map(s=>s.journalId)),publications=data.journals.filter(j=>j.type!=='event'&&(!journalInProgressOnly||inProgressJournalIds.has(j.id))&&(!journalAcceptedOnly||data.submissions.some(item=>item.journalId===j.id&&statusOf(item)==='ACCEPTED'))),allGroups=groupPublications(publications);if(selectedJournalName!==null&&!allGroups.some(group=>group.key===selectedJournalName))setSelectedJournalName(null);const shownGroups=selectedJournalName?allGroups.filter(group=>group.key===selectedJournalName):allGroups;page.innerHTML=heading('刊物资料',journalSortMode?'光标变为拖动状态：按住卡片拖到目标位置即可调整刊物顺序，完成后点击「完成调整」退出。':journalAcceptedOnly?'只显示有过录用记录的刊物；再次点击「录用」恢复。':journalInProgressOnly?'只显示当前有投稿中记录的刊物；再次点击「投稿中」恢复。':'全部模式下按名称汇总刊物；点击刊物名称可查看该名称下的所有分类资料。','journal',`<button type="button" class="small-add ${journalSortMode?'is-active':''}" id="toggle-journal-sort" aria-pressed="${journalSortMode}">${journalSortMode?'完成调整':'⇅ 调整顺序'}</button><button type="button" class="small-add journal-filter-accepted ${journalAcceptedOnly?'is-active':''}" id="toggle-journal-accepted" aria-pressed="${journalAcceptedOnly}">录用</button><button type="button" class="small-add journal-filter-progress ${journalInProgressOnly?'is-active':''}" id="toggle-journal-progress" aria-pressed="${journalInProgressOnly}">投稿中</button>`)+`<section class="journal-directory-section journal-selector-section"><div class="section-head"><div><h2 class="${journalAcceptedOnly?'journal-filter-title-accepted':journalInProgressOnly?'journal-filter-title-progress':''}">${journalAcceptedOnly?'录用刊物':journalInProgressOnly?'投稿中刊物':'全部刊物'}</h2><p class="recommendation-intro">点击名称可查看该刊物录入的各分类资料。</p></div><span class="stat-note">${allGroups.length} 个刊物，${publications.length} 条类目</span></div><div class="journal-chip-list" id="journal-chip-list">${journalDirectoryMarkup(allGroups,selectedJournalName,data)}</div></section><div id="selected-journal-detail">${journalInProgressOnly&&!allGroups.length?'<div class="empty-inline">当前没有正在投稿的刊物</div>':journalContentMarkup(shownGroups,data)}</div>`;}else if(currentView==='events'){const activities=data.journals.filter(j=>j.type==='event'),active=activities.filter(j=>!j.archived&&!eventHasEnded(j)),ended=activities.filter(j=>j.archived||eventHasEnded(j)),activeBaseline=(a,b)=>{if(!a.submissionDeadline&&!b.submissionDeadline)return a.name.localeCompare(b.name,'zh-CN');if(!a.submissionDeadline)return-1;if(!b.submissionDeadline)return 1;return a.submissionDeadline.localeCompare(b.submissionDeadline);},endedBaseline=(a,b)=>(b.eventDateTime||'').localeCompare(a.eventDateTime||'')||a.name.localeCompare(b.name,'zh-CN'),activeSorted=sortActivities(active,activeBaseline),endedSorted=[...ended].sort(endedBaseline);page.innerHTML=heading('活动资料','活动卡片进度条从活动资料创建日期开始计算；征稿截止后继续保留等待公布；到达活动结束/公布时间后自动归档。','event')+`<section class="event-section"><div class="section-head"><div><h2>征稿中 / 等待公布 / 待补截止时间</h2><p class="recommendation-intro">征稿截止后继续保留在这里；到达活动结束/公布时间后，自动移入历史档案。</p></div><span class="stat-note">${active.length} 项</span></div><div class="journal-grid">${activeSorted.length?activeSorted.map((j,index)=>activityCard(j,data,index,activeSorted.length)).join(''):empty('当前没有征稿中的活动','新增活动资料，或查看已截止活动。','event')}</div></section><details class="event-section ended-events"><summary class="section-head"><div><h2>已归档 / 已结束 · 历史档案</h2><p class="recommendation-intro">手动归档或到达结束/公布时间的活动会保留在这里，按结束/公布时间从近到远排列。</p></div><span class="stat-note">${ended.length} 项</span></summary><div class="journal-grid">${endedSorted.length?endedSorted.map(j=>activityCard(j,data,0,1,false)).join(''):'<div class="empty-inline">还没有已结束的活动</div>'}</div></details>`;}else{const currentYear=String(new Date().getFullYear()),statisticsYears=[...new Set([currentYear,...data.submissions.map(item=>(item.submittedAt||'').slice(0,4)).filter(year=>/^\d{4}$/.test(year))])].sort((a,b)=>b.localeCompare(a));if(selectedStatisticsYear!=='all'&&!statisticsYears.includes(selectedStatisticsYear))selectedStatisticsYear='all';const statsSubmissions=selectedStatisticsYear==='all'?data.submissions:data.submissions.filter(item=>(item.submittedAt||'').startsWith(`${selectedStatisticsYear}-`)),statisticsYearOptions=statisticsYears.map(year=>`<option value="${year}"${year===selectedStatisticsYear?' selected':''}>${year} 年</option>`).join(''),totalBlocks=countSubmissionBlocks(statsSubmissions),acceptedBlocks=new Set(statsSubmissions.filter(s=>statusOf(s)==='ACCEPTED').map(submissionBlockKey)).size,journalRows=data.journals.map(j=>({j,count:statsSubmissions.filter(s=>s.journalId===j.id).length,accepted:statsSubmissions.filter(s=>s.journalId===j.id&&statusOf(s)==='ACCEPTED').length})).sort((a,b)=>compareStatisticsTargets(a.j,b.j)),outcomes=submissionOutcomes({...data,submissions:statsSubmissions}),outcomeTotal=outcomes.length,outcomeColors={ACCEPTED:'#5c7963',PENDING:'#52799e',UNLOCKED:'#a7763b',ENDED:'#8d8b85',REJECTED:'#a85a4b',WITHDRAWN:'#c9c4ba'},outcomeBuckets=[['ACCEPTED','已录用'],['PENDING','投稿中'],['UNLOCKED','已解冻待回'],['ENDED','活动结束未录用'],['REJECTED','退稿'],['WITHDRAWN','撤稿']].map(([key,label])=>({key,label,count:outcomes.filter(item=>item===key).length})).filter(bucket=>bucket.count>0),decided=statsSubmissions.map(s=>({s,date:resultDate(s)})).filter(item=>item.date),waitDays=decided.map(item=>dayDiff(item.s.submittedAt,item.date)).filter(value=>value!==null&&value>=0),avgWait=waitDays.length?Math.round(waitDays.reduce((sum,value)=>sum+value,0)/waitDays.length):null,maxWait=waitDays.length?Math.max(...waitDays):null,offsets=decided.filter(item=>item.s.targetType!=='EVENT'&&item.s.unlockedAt).map(item=>dayDiff(item.s.unlockedAt,item.date)).filter(value=>value!==null),avgOffset=offsets.length?Math.round(offsets.reduce((sum,value)=>sum+value,0)/offsets.length):null,earlyCount=offsets.filter(value=>value<-3).length,onTimeCount=offsets.filter(value=>Math.abs(value)<=3).length,lateCount=offsets.filter(value=>value>3).length;const max=Math.max(1,...journalRows.map(x=>x.count));const months=selectedStatisticsYear==='all'?Array.from({length:6},(_,i)=>{const date=new Date();date.setMonth(date.getMonth()-5+i);const key=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;return{name:`${date.getMonth()+1}月`,count:countSubmissionBlocks(statsSubmissions.filter(s=>s.submittedAt?.startsWith(key)))};}):Array.from({length:12},(_,i)=>{const key=`${selectedStatisticsYear}-${String(i+1).padStart(2,'0')}`;return{name:`${i+1}月`,count:countSubmissionBlocks(statsSubmissions.filter(s=>s.submittedAt?.startsWith(key)))};});page.innerHTML=heading('数据统计','从投稿记录里，慢慢看见自己的写作轨迹。','',`<select class="filter-select statistics-year-select" id="statistics-year" aria-label="统计年份"><option value="all"${selectedStatisticsYear==='all'?' selected':''}>所有年份</option>${statisticsYearOptions}</select>`)+`<div class="stats-grid"><div class="stat-card"><div class="stat-label">累计投稿次数</div><button type="button" class="stat-value stat-link" data-stat-detail="submissions" title="查看每次投稿明细">${totalBlocks}</button><div class="stat-note">同一批次算一次</div></div><div class="stat-card accent"><div class="stat-label">累计录用篇数</div><button type="button" class="stat-value stat-link" data-stat-detail="accepted" title="查看录用明细">${countManuscripts(accepted)}</button><div class="stat-note">按录用稿件统计</div></div><div class="stat-card"><div class="stat-label">投稿录用率</div><div class="stat-value">${totalBlocks?Math.round(acceptedBlocks/totalBlocks*100):0}<small style="font:14px var(--sans)">%</small></div><div class="stat-note">含录用的投稿 ÷ 投稿次数</div></div><div class="stat-card"><div class="stat-label">投稿对象数量</div><button type="button" class="stat-value stat-link" data-stat-detail="targets" title="查看各投稿对象明细">${new Set(statsSubmissions.map(s=>s.journalId)).size}</button><div class="stat-note">有投稿记录的刊物</div></div></div><div class="stats-detail-grid"><section class="panel"><h2>各刊物/活动投稿情况</h2>${journalRows.length?journalRows.map(x=>`<div class="bar-row${x.j.type==='event'&&(x.j.archived||eventHasEnded(x.j))?' expired-event-row':''}"><span title="${esc(profileDisplayName(x.j))}"><button type="button" class="bar-target-link" data-stat-target="${esc(x.j.id)}">${profileDisplayNameMarkup(x.j)}</button></span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(3,x.count/max*100)}%"></div></div><span class="bar-number">${x.count}</span></div>`).join(''):'<div class="empty-inline">添加投稿记录后显示统计</div>'}</section><div class="stats-side">${statisticsCalendarMarkup(data.submissions,data.writingDrafts||[])}<section class="panel"><h2>${selectedStatisticsYear==='all'?'近六个月投稿趋势':`${selectedStatisticsYear} 年投稿趋势`}</h2><div class="month-bars">${months.map(m=>`<div class="month-col"><div class="month-bar" role="img" tabindex="0" aria-label="${m.name}投稿 ${m.count} 次" data-tooltip="${m.name}：${m.count} 次投稿" title="${m.name}：${m.count} 次投稿" style="height:${m.count?Math.max(8,m.count/Math.max(1,...months.map(x=>x.count))*105):2}px"></div><span class="month-name">${m.name}</span></div>`).join('')}</div></section><section class="panel"><h2>回信速度</h2><div class="wait-grid"><div class="wait-metric"><span>平均等待</span><b>${avgWait===null?'—':`${avgWait} 天`}</b><small>${waitDays.length?`基于 ${waitDays.length} 条已出结果的记录，最长 ${maxWait} 天`:'还没有带结果日期的记录'}</small></div><div class="wait-metric"><span>相对预计解冻</span><b>${avgOffset===null?'—':avgOffset===0?'基本准时':`${Math.abs(avgOffset)} 天${avgOffset>0?'晚于':'早于'}预计`}</b><small>${offsets.length?`基于 ${offsets.length} 条日常投稿：提前 ${earlyCount} · 准时 ${onTimeCount} · 延后 ${lateCount}`:'还没有可用于对比的日常投稿'}</small></div></div><p class="panel-note">结果日期取录用/退稿的标记日期；退稿从本版本起才记录日期，更早的退稿记录暂不计入。活动投稿不参与「预计解冻」对比。</p></section><section class="panel"><h2>投稿结果分布</h2>${outcomeTotal?`<div class="outcome-bar">${outcomeBuckets.map(bucket=>`<span class="outcome-seg" style="width:${(bucket.count/outcomeTotal*100).toFixed(2)}%;background:${outcomeColors[bucket.key]}" title="${bucket.label} ${bucket.count} 次"></span>`).join('')}</div><div class="outcome-legend">${outcomeBuckets.map(bucket=>`<div><i style="background:${outcomeColors[bucket.key]}"></i><span>${bucket.label}</span><b>${bucket.count} 次 · ${Math.round(bucket.count/outcomeTotal*100)}%</b></div>`).join('')}</div><p class="panel-note">共 ${outcomeTotal} 次投稿事件；同一批次的多篇按其中最好的结果归类（录用 &gt; 在投 &gt; 退稿）。</p>`:'<div class="empty-inline">还没有投稿记录</div>'}</section></div></div>`}
bindPage(data);bindStatisticsCalendar(data);bindEventMasonry();}
function submissionTableRow(s,data,batchId=''){const {manuscript,journal}=lookup(data,s),st=statusOf(s),hidden=batchId?' hidden':'';return`<tr${hidden}${batchId?' class=\"batch-child-row\"':''} data-batch-child="${esc(batchId)}">${currentView==='pending'?`<td>${batchId?'':`<input type="checkbox" class="batch-row-select" data-batch-select="${s.id}" aria-label="选择这条投稿">`}</td>`:''}<td class="primary-cell batch-manuscript-cell">${currentView==='pending'||currentView==='accepted'||currentView==='unlocked'?`<button type="button" class="record-detail-link" data-manuscript-info="${s.manuscriptId}" data-submission-context="${esc(s.id)}">${esc(manuscript?.title||'未命名')}</button>`:esc(manuscript?.title||'未命名')}</td><td>${currentView==='pending'||currentView==='accepted'||currentView==='unlocked'?`<button type="button" class="record-detail-link" data-profile-info="${s.journalId}">${profileDisplayNameMarkup(journal)}</button>`:profileDisplayNameMarkup(journal)}</td><td>${fmt(s.submittedAt,{year:'numeric',month:'2-digit',day:'2-digit'})}</td><td>${s.targetType==='EVENT'?esc(formatEventTime(journal?.submissionDeadline||s.submissionDeadlineSnapshot||s.eventDateTimeSnapshot)):'日常投稿'}</td><td>${s.targetType==='EVENT'?esc(formatEventTime(journal?.eventDateTime||s.eventDateTimeSnapshot)) :fmt(s.unlockedAt,{year:'numeric',month:'2-digit',day:'2-digit'})}</td>${currentView==='accepted'?`<td>${s.acceptedAt?fmt(s.acceptedAt,{year:'numeric',month:'2-digit',day:'2-digit'}):'—'}</td>`:''}<td><span class="pill ${currentView==='history'&&st!=='UNLOCKED'?'rejected':statusClass(st)}">${currentView==='history'?historyReason(s,data):currentView==='unlocked'?`已解冻·${unlockedElapsedDays(s)}天`:currentView==='pending'&&isCollectingSubmission(s,journal)?'征稿中':currentView==='pending'&&st==='PENDING'?`投稿中·${Math.max(0,dayDiff(s.submittedAt,today())||0)}天`:statusName(st)}</span>${currentView==='unlocked'?'':st==='PENDING'||st==='UNLOCKED'?`<div class="date-caption ${leftClass(s,journal)}">${leftText(s,journal)}</div>`:''}<div class="submission-progress${st==='REJECTED'?' is-rejected':''}${s.targetType!=='EVENT'&&st==='PENDING'&&elapsedProgress(s,journal)>=50?' is-halfway':''}" role="img" aria-label="等待进度 ${elapsedProgress(s,journal)}%" title="等待进度 ${elapsedProgress(s,journal)}%"><span style="width:${elapsedProgress(s,journal)}%"></span></div></td><td><div class="table-actions">${currentView==='history'?`<button data-history-edit="${esc(s.id)}">编辑</button><button data-history-unlock="${esc(s.id)}">放回到已解冻</button>`:currentView==='accepted'?`<button data-edit="${s.id}">查看</button><button data-restore="${s.id}">撤回</button>`:currentView==='unlocked'?`<button data-repost="${esc(s.manuscriptId)}">投稿</button><button data-edit="${s.id}">编辑</button>`:st==='PENDING'||st==='UNLOCKED'?`<button data-edit="${s.id}">编辑</button><button data-accept="${s.id}">录用</button><button data-reject="${s.id}">退稿</button>`:`<button data-edit="${s.id}">查看</button>`}${s.batchId&&currentView==='pending'?`<button data-remove-batch="${s.id}">移出批次</button>`:''}${currentView==='history'?`<button data-history-delete="${esc(s.id)}">删除</button>`:`<button data-delete="${s.id}">删除</button>`}</div></td></tr>`;}
function renderSubmissionTable(rows,data){if(currentView==='unlocked'&&rows.length)return renderUnlockedGroups(rows,data);if(!rows.length)return currentView==='history'?empty('还没有投稿历史','退稿、撤稿，或公布时间已到仍未录用的活动投稿会显示在这里。'):empty('这里暂时空空的','可以新增投稿记录，状态会根据解冻日期自动更新。','submission');const manuscriptNameCount=new Set(rows.map(s=>data.manuscripts.find(m=>m.id===s.manuscriptId)?.title||'未命名')).size,journalNameCount=new Set(rows.map(s=>profileDisplayName(data.journals.find(j=>j.id===s.journalId)))).size;const blocks=new Map();for(const s of rows){const key=s.batchId?`batch:${s.batchId}`:`record:${s.id}`;if(!blocks.has(key))blocks.set(key,{batchId:s.batchId||'',rows:[],sortDate:s.submittedAt});const block=blocks.get(key);block.rows.push(s);if(s.submittedAt>block.sortDate)block.sortDate=s.submittedAt;}const body=[...blocks.values()].sort((a,b)=>b.sortDate.localeCompare(a.sortDate)).map(block=>{const first=block.rows[0],journal=data.isHistoryView?first.journalSnapshot:data.journals.find(j=>j.id===first.journalId),batchTotal=block.batchId?data.submissions.filter(s=>s.batchId===block.batchId).length:0,header=block.batchId?`<tr class="submission-batch-heading"><td colspan="${currentView==='accepted'?8:currentView==='pending'?8:7}"><div class="batch-head"><button type="button" class="batch-toggle" data-batch-toggle="${esc(block.batchId)}" aria-expanded="false"><span class="batch-toggle-icon" aria-hidden="true"></span><span class="batch-toggle-name">${journal?.type==='event'?'活动':'刊物'}：${profileDisplayNameMarkup(journal)}</span>${currentView==='pending'&&isCollectingSubmission(first,journal)?'<span class="pill pending">征稿中</span>':''}<span class="batch-toggle-meta">同一批投稿 · ${fmt(block.sortDate,{year:'numeric',month:'2-digit',day:'2-digit'})} · 共 ${batchTotal} 篇${batchTotal>block.rows.length?` · 本页 ${block.rows.length} 篇`:''}</span></button>${currentView==='pending'?`<span class="batch-actions"><button type="button" class="mini-button accept" data-batch-accept="${esc(block.batchId)}">录用</button><button type="button" class="mini-button" data-batch-reject="${esc(block.batchId)}">退稿</button><button type="button" class="mini-button danger" data-batch-delete="${esc(block.batchId)}">删除</button></span>`:currentView==='accepted'?`<span class="batch-actions"><button type="button" class="mini-button" data-batch-restore="${esc(block.batchId)}">撤回</button></span>`:''}</div></td></tr>`:'';return header+block.rows.map(s=>submissionTableRow(s,data,block.batchId)).join('');}).join('');return`<div class="table-wrap"><table class="data-table"><thead><tr>${currentView==='pending'?'<th>选择</th>':''}<th>稿件${rows.length?` <span class="th-count">${manuscriptNameCount}</span>`:''}</th><th>刊物${rows.length?` <span class="th-count">${journalNameCount}</span>`:''}</th><th>投稿日期</th><th>征稿截止时间</th><th>解冻/公布时间</th>${currentView==='accepted'?'<th>录用时间</th>':''}<th>状态 / 时间</th><th>操作</th></tr></thead><tbody>${body}</tbody></table></div>`;}
function bindManuscriptCards(data){$$('[data-manuscript-ask-ai]').forEach(b=>b.onclick=()=>openManuscriptAi(b.dataset.manuscriptAskAi));$$('[data-manuscript-link]').forEach(b=>b.onclick=()=>linkMarkdownFile(b.dataset.manuscriptLink,'manuscripts'));$$('[data-manuscript-preview]').forEach(b=>b.onclick=()=>previewMarkdownFile(b.dataset.manuscriptPreview,'manuscripts'));$$('[data-mark-manuscript]').forEach(b=>b.onclick=()=>toggleManuscriptMark(b.dataset.markManuscript));$$('[data-final-timeline]').forEach(b=>b.onclick=()=>showManuscriptFinalTimeline(b.dataset.finalTimeline));$$('[data-discard-manuscript]').forEach(b=>b.onclick=()=>toggleDiscardedManuscript(b.dataset.discardManuscript));$$('[data-manuscript-post]').forEach(b=>b.onclick=()=>openModal(null,{manuscriptId:b.dataset.manuscriptPost}));$$('[data-manuscript-submissions]').forEach(b=>b.onclick=()=>showManuscriptSubmissions(b.dataset.manuscriptSubmissions));$$('[data-edit-manuscript]').forEach(b=>b.onclick=()=>openManuscriptModal(b.dataset.editManuscript));$$('[data-delete-manuscript]').forEach(b=>b.onclick=()=>deleteManuscript(b.dataset.deleteManuscript));}
function bindManuscriptFilters(data){const categoryList=$('#manuscript-category-list'),statusList=$('#manuscript-status-list'),cards=$('#manuscript-cards');if(!categoryList||!statusList||!cards)return;const refresh=()=>{categoryList.innerHTML=manuscriptCategoryMarkup(data.manuscripts,selectedManuscriptCategory);statusList.innerHTML=manuscriptStatusMarkup(manuscriptsInCategory(data),data,selectedManuscriptStatus);cards.innerHTML=manuscriptCardsMarkup(data,selectedManuscriptCategory,selectedManuscriptStatus,selectedManuscriptSearch);bindManuscriptCards(data);bindDataActions(cards);bindEventMasonry();};const search=$('#manuscript-search');if(search)search.oninput=()=>{selectedManuscriptSearch=search.value;cards.innerHTML=manuscriptCardsMarkup(data,selectedManuscriptCategory,selectedManuscriptStatus,selectedManuscriptSearch);bindManuscriptCards(data);bindDataActions(cards);bindEventMasonry();};categoryList.onclick=e=>{const chip=e.target.closest('[data-select-manuscript-category]');if(!chip)return;selectedManuscriptCategory=chip.dataset.selectManuscriptCategory;refresh();};statusList.onclick=e=>{const chip=e.target.closest('[data-select-manuscript-status]');if(!chip)return;selectedManuscriptStatus=chip.dataset.selectManuscriptStatus;refresh();};}
function handlePublicationCardAction(e){const button=e.target.closest('[data-pub-post],[data-target-submissions],[data-pub-edit],[data-pub-archive],[data-pub-restore],[data-pub-delete]');if(!button)return;if(button.hasAttribute('data-pub-post'))openModal(null,{journalId:button.dataset.pubPost,noManuscriptPreset:true});else if(button.hasAttribute('data-target-submissions'))showTargetSubmissions(button.dataset.targetSubmissions);else if(button.hasAttribute('data-pub-edit'))openJournalModal(button.dataset.pubEdit);else if(button.hasAttribute('data-pub-archive'))archiveJournal(button.dataset.pubArchive,true);else if(button.hasAttribute('data-pub-restore'))archiveJournal(button.dataset.pubRestore,false);else deleteEntity('journals',button.dataset.pubDelete,'刊物');}
function bindPublicationCards(data){const chipList=$('#journal-chip-list'),detail=$('#selected-journal-detail');if(!detail)return;const filteredPublications=()=>{const inProgressIds=new Set(data.submissions.filter(s=>statusOf(s)==='PENDING'&&!isHistoryRecord(s,data)).map(s=>s.journalId));return data.journals.filter(j=>j.type!=='event'&&(!journalInProgressOnly||inProgressIds.has(j.id))&&(!journalAcceptedOnly||data.submissions.some(item=>item.journalId===j.id&&statusOf(item)==='ACCEPTED')));};$$('[data-pub-order]',detail).forEach(b=>b.onclick=e=>{e.stopPropagation();movePublicationCategory(b.dataset.pubOrder,Number(b.dataset.direction));});detail.onclick=e=>{const mark=e.target.closest('[data-mark-journal],[data-mark-journal-group]');if(mark){e.stopPropagation();toggleJournalMark(mark.dataset.markJournal||mark.dataset.markJournalGroup,Boolean(mark.dataset.markJournalGroup));return;}const summary=e.target.closest('[data-select-group]');if(summary&&!journalSortMode){setSelectedJournalName(summary.dataset.selectGroup);const groups=groupPublications(filteredPublications());chipList.innerHTML=journalDirectoryMarkup(groups,selectedJournalName,data);detail.innerHTML=journalContentMarkup(groups.filter(group=>group.key===selectedJournalName),data);bindPublicationCards(data);return;}const addPublication=e.target.closest('[data-add-publication-name]');if(addPublication){openJournalModal(null,'publication',{name:addPublication.dataset.addPublicationName});return;}if(e.target.closest('[data-show-all-journals]')){setSelectedJournalName(null);const groups=groupPublications(filteredPublications());chipList.innerHTML=journalDirectoryMarkup(groups,null,data);detail.innerHTML=journalContentMarkup(groups,data);bindPublicationCards(data);return;}handlePublicationCardAction(e);};}
function bindSubmissionActions(root=document){$$('[data-unlocked-group-delete]',root).forEach(b=>b.onclick=()=>deleteUnlockedGroup(b.dataset.unlockedGroupDelete));$$('[data-history-unlock]',root).forEach(b=>b.onclick=()=>restoreHistoryToUnlocked(b.dataset.historyUnlock));$$('[data-history-edit]',root).forEach(b=>b.onclick=()=>editSubmissionHistory(b.dataset.historyEdit));$$('[data-history-delete]',root).forEach(b=>b.onclick=()=>deleteSubmissionHistory(b.dataset.historyDelete));$$('[data-unlocked-group]',root).forEach(b=>b.onclick=()=>showUnlockedGroup(b.dataset.unlockedGroup));$$('[data-repost]',root).forEach(b=>b.onclick=()=>openModal(null,{manuscriptId:b.dataset.repost}));$$('[data-edit]',root).forEach(b=>b.onclick=()=>openModal(b.dataset.edit));$$('[data-accept]',root).forEach(b=>b.onclick=()=>changeStatus(b.dataset.accept,'ACCEPTED'));$$('[data-reject]',root).forEach(b=>b.onclick=()=>changeStatus(b.dataset.reject,'REJECTED'));$$('[data-delete]',root).forEach(b=>b.onclick=()=>deleteSubmission(b.dataset.delete));$$('[data-remove-batch]',root).forEach(b=>b.onclick=()=>removeSubmissionFromBatch(b.dataset.removeBatch));$$('[data-restore]',root).forEach(b=>b.onclick=()=>restoreSubmission(b.dataset.restore));$$('[data-batch-accept]',root).forEach(b=>b.onclick=()=>changeBatchStatus(b.dataset.batchAccept,'ACCEPTED'));$$('[data-batch-reject]',root).forEach(b=>b.onclick=()=>changeBatchStatus(b.dataset.batchReject,'REJECTED'));$$('[data-batch-delete]',root).forEach(b=>b.onclick=()=>deleteBatch(b.dataset.batchDelete));$$('[data-batch-restore]',root).forEach(b=>b.onclick=()=>restoreBatch(b.dataset.batchRestore));$$('[data-stat-detail]').forEach(b=>b.onclick=()=>showStatDetail(b.dataset.statDetail));}
function recommendationInProgressMarkup(records,data){if(!records.length)return'<div class="recommendation-empty-note">目前没有正在投稿的记录。</div>';return records.map(s=>{const journal=data.journals.find(item=>item.id===s.journalId);return`<article class="recommendation-active-submission"><div class="recommendation-active-copy"><button type="button" class="recommendation-profile-link" data-profile-info="${s.journalId}">${profileDisplayNameMarkup(journal)}</button><small>投稿日期：${fmt(s.submittedAt,{year:'numeric',month:'2-digit',day:'2-digit'})}</small><small class="${leftClass(s,journal)}">${leftText(s,journal)}</small><div class="submission-progress recommendation-active-progress" role="img" aria-label="等待进度 ${elapsedProgress(s,journal)}%" title="等待进度 ${elapsedProgress(s,journal)}%"><span style="width:${elapsedProgress(s,journal)}%"></span></div></div><span class="pill pending">正在投稿</span></article>`;}).join('');}
function recommendationSubmittedJournals(manuscriptId,data){const seen=new Set(),records=[...(data.submissions||[]),...(data.submissionHistory||[])].filter(record=>{if(record.manuscriptId!==manuscriptId||seen.has(record.id))return false;seen.add(record.id);return true;}),groups=new Map();for(const record of records){if(!groups.has(record.journalId))groups.set(record.journalId,[]);groups.get(record.journalId).push(record);}return[...groups.entries()].map(([journalId,items])=>{const journal=data.journals.find(item=>item.id===journalId)||items.find(item=>item.journalSnapshot)?.journalSnapshot;if(!journal)return null;const accepted=items.some(item=>statusOf(item)==='ACCEPTED'),failed=!accepted&&items.some(item=>{const status=statusOf(item);return status==='REJECTED'||status==='WITHDRAWN'||(isHistoryRecord(item,data)&&status!=='ACCEPTED'&&status!=='UNLOCKED');}),unlocked=!accepted&&!failed&&items.some(item=>statusOf(item)==='UNLOCKED'||isCurrentUnlocked(item,data)),pending=!accepted&&!failed&&!unlocked&&items.some(item=>statusOf(item)==='PENDING'&&!isHistoryRecord(item,data));return{journal,items,accepted,failed,unlocked,pending};}).filter(item=>item&&!item.pending);}
function recommendationSubmittedMarkup(manuscriptId,data,mode='active'){const manuscript=data.manuscripts.find(item=>item.id===manuscriptId),dismissedIds=new Set(manuscript?.dismissedJournalIds||[]),items=recommendationSubmittedJournals(manuscriptId,data).filter(item=>mode==='dismissed'?dismissedIds.has(item.journal.id):!dismissedIds.has(item.journal.id));if(!items.length)return'';return`<section class="recommendation-dialog-section submitted-journals-section"><h3>投过刊物 <span>${items.length}</span></h3>${items.map(item=>{const latest=[...item.items].sort(compareSubmissionNewest)[0],tone=item.accepted?'is-accepted':item.failed?'is-failed':item.unlocked?'is-unlocked':'',label=item.accepted?'已录用':item.failed?'失败':item.unlocked?'已解冻':statusName(statusOf(latest)),pill=item.accepted?'accepted':item.failed?'rejected':item.unlocked?'unlocked':'pending',actions=mode==='dismissed'?`<button class="mini-button accept" data-restore-recommendation="${manuscriptId}" data-recommend-journal-id="${item.journal.id}">恢复建议</button>`:`<button class="mini-button" data-cancel-recommendation="${manuscriptId}" data-recommend-journal-id="${item.journal.id}">取消建议</button><button class="mini-button accept" data-recommend-manuscript="${manuscriptId}" data-recommend-journal="${item.journal.id}">开始投稿</button>`;return`<article class="recommendation-submitted-journal ${tone}"><div class="recommendation-submitted-copy"><button type="button" class="recommendation-profile-link" data-profile-info="${item.journal.id}">${profileDisplayNameMarkup(item.journal)}</button><small>最近投稿：${fmt(latest.submittedAt,{year:'numeric',month:'2-digit',day:'2-digit'})}</small></div><div class="recommendation-submitted-actions"><span class="pill ${pill}">${label}</span><div class="recommendation-actions">${actions}</div></div></article>`;}).join('')}</section>`;}
function dismissedSubmittedJournalCount(data){return(data.manuscripts||[]).reduce((sum,manuscript)=>sum+recommendationSubmittedJournals(manuscript.id,data).filter(item=>manuscript.dismissedJournalIds?.includes(item.journal.id)).length,0);}
function dismissedRecommendationCards(data){const items=[...buildRecommendations(data,{dismissed:true})],ids=new Set(items.map(item=>item.manuscript.id));for(const manuscript of data.manuscripts||[]){if(ids.has(manuscript.id)||manuscript.discarded)continue;if(recommendationSubmittedJournals(manuscript.id,data).some(item=>manuscript.dismissedJournalIds?.includes(item.journal.id)))items.push({manuscript,journal:{id:manuscript.id}});}return items;}
function openRecommendationDialog(data,manuscriptId,mode,bucket){const manuscript=data.manuscripts.find(item=>item.id===manuscriptId);if(!manuscript)return;const options=mode==='dismissed'?buildRecommendations(data,{dismissed:true}):bucket==='accepted'?buildRecommendations(data,{afterAccepted:true}):buildRecommendations(data,{multi:bucket==='multi'}),items=options.filter(item=>item.manuscript.id===manuscriptId),inProgress=bucket==='multi'?data.submissions.filter(s=>s.manuscriptId===manuscriptId&&statusOf(s)==='PENDING'&&!isHistoryRecord(s,data)):[];$('#recommendation-dialog-eyebrow').textContent=bucket==='multi'?'一稿多投 · 其他可投机会':bucket==='accepted'?'已录用 · 其他可投机会':mode==='dismissed'?'已取消的建议':'一稿一投 · 可投对象';$('#recommendation-dialog-title').textContent=manuscript.title;$('#recommendation-dialog-subtitle').textContent=`${manuscriptCategory(manuscript)||'未分类'}${manuscript.wordCount?` · ${manuscript.wordCount} 字`:''}${mode==='dismissed'?'':bucket==='multi'?` · 当前在投 ${inProgress.length} 篇 · 还可投 ${items.length} 个对象`:` · ${items.length} 个可投对象`}`;const progressSection=bucket==='multi'?`<section class="recommendation-dialog-section active-submissions-section"><h3>正在投稿 <span>${inProgress.length}</span></h3>${recommendationInProgressMarkup(inProgress,data)}</section>`:'',submittedSection=recommendationSubmittedMarkup(manuscript.id,data,mode),optionsTitle=mode==='dismissed'?'已取消的投稿对象':bucket==='multi'?'可以继续投稿':'可投刊物 / 活动';$('#recommendation-dialog-content').innerHTML=`<div class="recommendation-dialog-toolbar"><button type="button" class="mini-button recommendation-manuscript-info" data-manuscript-info="${manuscript.id}">查看稿件信息</button><button type="button" class="mini-button" data-discard-manuscript="${esc(manuscript.id)}">揉成一团</button></div>${progressSection}${submittedSection}<section class="recommendation-dialog-section"><h3>${optionsTitle}${mode==='dismissed'?'':` <span>${items.length}</span>`}</h3>${mode!=='dismissed'?'<input type="search" class="search-input recommendation-search" id="recommendation-search" placeholder="搜索刊物或活动全名…" aria-label="搜索刊物或活动全名">':''}${items.length?items.map(item=>recommendationOptionMarkup(item,mode,true)).join(''):'<div class="recommendation-empty-note">目前没有其他符合条件的投稿对象。</div>'}</section>`;$('#recommendation-dialog-backdrop').hidden=false;const recommendationSearch=$('#recommendation-search');if(recommendationSearch)recommendationSearch.oninput=()=>{const query=recommendationSearch.value.trim().toLocaleLowerCase();$$('.recommendation-dialog-section:not(.active-submissions-section) .recommendation-card',$('#recommendation-dialog-content')).forEach(card=>{card.style.display=card.textContent.toLocaleLowerCase().includes(query)?'':'none';});};bindRecommendationActions($('#recommendation-dialog-content'));}
function bindRecommendationActions(root=document){$$('[data-profile-info]',root).forEach(b=>b.onclick=()=>showProfileInfo(b.dataset.profileInfo));$$('[data-manuscript-info]',root).forEach(b=>b.onclick=()=>showManuscriptSubmissions(b.dataset.manuscriptInfo,b.dataset.submissionContext));$$('[data-discard-manuscript]',root).forEach(b=>b.onclick=async()=>{if(b.closest('#recommendation-dialog-content'))$('#recommendation-dialog-backdrop').hidden=true;await toggleDiscardedManuscript(b.dataset.discardManuscript);});$$('[data-target-manuscripts]',root).forEach(b=>b.onclick=()=>showTargetManuscripts(b.dataset.targetManuscripts));$$('[data-recommend-manuscript]',root).forEach(b=>b.onclick=()=>{if(b.closest('#recommendation-dialog-content'))$('#recommendation-dialog-backdrop').hidden=true;openModal(null,{manuscriptId:b.dataset.recommendManuscript,journalId:b.dataset.recommendJournal});});$$('[data-cancel-recommendation]',root).forEach(b=>b.onclick=()=>{if(b.closest('#recommendation-dialog-content'))$('#recommendation-dialog-backdrop').hidden=true;setRecommendationDismissed(b.dataset.cancelRecommendation,b.dataset.recommendJournalId,true);});$$('[data-restore-recommendation]',root).forEach(b=>b.onclick=()=>{if(b.closest('#recommendation-dialog-content'))$('#recommendation-dialog-backdrop').hidden=true;setRecommendationDismissed(b.dataset.restoreRecommendation,b.dataset.recommendJournalId,false);});}
function bindDataActions(root=document){$$('[data-action]',root).forEach(b=>b.onclick=()=>{const action=b.dataset.action;if(action==='submission')openModal();else if(action==='writing')openWritingDraft();else if(action==='manuscript')addManuscript();else if(action==='event')addEvent();else addJournal();});}
function bindPage(data){bindWritingAndSettings(data);$$('[data-mark-activity]').forEach(b=>b.onclick=()=>toggleJournalMark(b.dataset.markActivity));const yearSelect=$('#statistics-year');if(yearSelect)yearSelect.onchange=()=>{selectedStatisticsYear=yearSelect.value;render();};$$('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));bindDataActions();bindSubmissionActions();$$('[data-journal-order]').forEach(b=>b.onclick=e=>{e.stopPropagation();moveJournalGroup(b.dataset.journalOrder,Number(b.dataset.direction));});$$('[data-activity-order]').forEach(b=>b.onclick=()=>moveActivity(b.dataset.activityOrder,Number(b.dataset.direction)));$$('[data-delete-journal]').forEach(b=>b.onclick=()=>deleteEntity('journals',b.dataset.deleteJournal,'刊物'));$$('[data-archive-journal]').forEach(b=>b.onclick=()=>archiveJournal(b.dataset.archiveJournal,true));$$('[data-restore-journal]').forEach(b=>b.onclick=()=>archiveJournal(b.dataset.restoreJournal,false));$$('[data-edit-journal]').forEach(b=>b.onclick=()=>openJournalModal(b.dataset.editJournal));bindRecommendationActions();$$('[data-submit-journal]').forEach(b=>b.onclick=()=>openModal(null,{journalId:b.dataset.submitJournal,noManuscriptPreset:true}));$$('[data-activity-submissions]').forEach(b=>b.onclick=()=>showTargetSubmissions(b.dataset.activitySubmissions));$$('[data-stat-target]').forEach(b=>b.onclick=()=>showTargetSubmissions(b.dataset.statTarget));$$('[data-target-manuscripts]').forEach(b=>b.onclick=()=>showTargetManuscripts(b.dataset.targetManuscripts));$$('[data-open-recommendations]').forEach(b=>b.onclick=()=>openRecommendationDialog(data,b.dataset.openRecommendations,b.dataset.recommendationMode,b.dataset.recommendationBucket));bindManuscriptFilters(data);const chipList=$('#journal-chip-list'),detail=$('#selected-journal-detail');if(chipList){const toggleJournalProgress=$('#toggle-journal-progress');if(toggleJournalProgress)toggleJournalProgress.onclick=()=>{journalInProgressOnly=!journalInProgressOnly;if(journalInProgressOnly)journalAcceptedOnly=false;setSelectedJournalName(null);persistJournalFilter();render();};const toggleJournalAccepted=$('#toggle-journal-accepted');if(toggleJournalAccepted)toggleJournalAccepted.onclick=()=>{journalAcceptedOnly=!journalAcceptedOnly;if(journalAcceptedOnly)journalInProgressOnly=false;setSelectedJournalName(null);persistJournalFilter();render();};const toggleJournalSort=$('#toggle-journal-sort');if(toggleJournalSort)toggleJournalSort.onclick=()=>{journalSortMode=!journalSortMode;if(journalSortMode)setSelectedJournalName(null);render();};if(journalSortMode)bindJournalDrag();chipList.onclick=e=>{const chip=e.target.closest('[data-select-journal]');if(!chip)return;setSelectedJournalName(chip.dataset.selectJournal||null);const inProgressIds=new Set(data.submissions.filter(item=>statusOf(item)==='PENDING'&&!isHistoryRecord(item,data)).map(item=>item.journalId)),groups=groupPublications(data.journals.filter(j=>j.type!=='event'&&(!journalInProgressOnly||inProgressIds.has(j.id))&&(!journalAcceptedOnly||data.submissions.some(item=>item.journalId===j.id&&statusOf(item)==='ACCEPTED')))),shown=selectedJournalName?groups.filter(group=>group.key===selectedJournalName):groups;chipList.innerHTML=journalDirectoryMarkup(groups,selectedJournalName,data);detail.innerHTML=journalContentMarkup(shown,data);bindPublicationCards(data);};bindPublicationCards(data);}bindManuscriptCards(data);const groupBatchButton=$('#group-selected-batch');if(groupBatchButton)groupBatchButton.onclick=async()=>{selectedSubmissionIdsForBatch=$$('[data-batch-select]:checked').map(input=>input.dataset.batchSelect);if(!selectedSubmissionIdsForBatch.length){toast('请至少选择一条投稿记录');return;}const allSubmissions=await all('submissions'),records=allSubmissions.filter(item=>selectedSubmissionIdsForBatch.includes(item.id)),journalIds=[...new Set(records.map(item=>item.journalId))];if(journalIds.length!==1){toast('同一批次只能包含同一刊物或活动的投稿，请分开选择');return;}const journals=(await all('journals')).filter(item=>journalIds.includes(item.id));if(!journals.length){toast('没有可供归批的刊物或活动');return;}$('#batch-target-select').innerHTML=journals.map(j=>`<option value="${esc(j.id)}">${j.type==='event'?'活动':'刊物'} · ${profileDisplayNameMarkup(j)}${data.submissions.some(item=>item.journalId===j.id)?' 【投过】':''}</option>`).join('');const refreshBatchChoices=()=>{const targetId=$('#batch-target-select').value,groups=new Map();for(const item of allSubmissions.filter(x=>x.journalId===targetId&&x.batchId)){if(!groups.has(item.batchId))groups.set(item.batchId,[]);groups.get(item.batchId).push(item);}$('#batch-existing-select').innerHTML='<option value="">新建一批</option>'+[...groups].map(([batchId,items])=>`<option value="${esc(batchId)}">已有批次 · ${fmt(items.reduce((latest,x)=>x.submittedAt>latest?x.submittedAt:latest,items[0].submittedAt),{year:'numeric',month:'2-digit',day:'2-digit'})} · ${items.length} 篇</option>`).join('');if(groups.size===1)$('#batch-existing-select').value=groups.keys().next().value;};$('#batch-target-select').onchange=refreshBatchChoices;refreshBatchChoices();$('#batch-target-backdrop').hidden=false;};const recordTable=$('#record-table');if(recordTable)recordTable.onclick=e=>{const toggle=e.target.closest('[data-batch-toggle]');if(!toggle)return;const batchId=toggle.dataset.batchToggle,rows=$$('[data-batch-child]',recordTable).filter(row=>row.dataset.batchChild===batchId),expanded=toggle.getAttribute('aria-expanded')==='true';rows.forEach(row=>row.hidden=expanded);toggle.setAttribute('aria-expanded',String(!expanded));};const search=$('#search-records'),filter=$('#journal-filter');if(search)for(const el of[search,filter])el.oninput=async()=>{const q=search.value.trim().toLowerCase(),jid=filter.value;const rows=data.submissions.filter(s=>(currentView==='unlocked'?isCurrentUnlocked(s,data):statusOf(s)===currentView.toUpperCase())&&(currentView!=='pending'||!isHistoryRecord(s,data))).filter(s=>{const {manuscript,journal}=lookup(data,s);return(!jid||s.journalId===jid)&&(!q||`${manuscript?.title||''} ${profileDisplayName(journal)}`.toLowerCase().includes(q));});$('#record-table').innerHTML=renderSubmissionTable(rows,data);bindSubmissionActions($('#record-table'));bindRecommendationActions($('#record-table'));bindDataActions($('#record-table'));};}
function go(view){if(view!=='writing')writingSortMode=false;if(journalSortMode)journalSortMode=false;if(journalInProgressOnly)journalInProgressOnly=false;if(journalAcceptedOnly)journalAcceptedOnly=false;currentView=view;if(view==='journals'){setSelectedJournalName(null);}render();window.location.hash=view;}
async function openModal(id,preset={}){const data=await dataset();editingHistoryId=preset.historyRecord?.id||null;if(preset.historyRecord){const record=preset.historyRecord;if(record.manuscriptSnapshot)data.manuscripts=[...data.manuscripts.filter(m=>m.id!==record.manuscriptId),record.manuscriptSnapshot];if(record.journalSnapshot)data.journals=[...data.journals.filter(j=>j.id!==record.journalId),record.journalSnapshot];}const form=$('#submission-form'),s=preset.historyRecord||(id?data.submissions.find(x=>x.id===id):null),selectableJournals=data.journals.filter(j=>s?.journalId===j.id||(!j.archived&&eventReady(j))).sort(compareJournals);const availableManuscripts=data.manuscripts.filter(m=>!m.discarded||m.id===s?.manuscriptId);const methodSelect=form.elements.method;[...methodSelect.querySelectorAll('option[data-legacy]')].forEach(option=>option.remove());for(const method of [...new Set([...data.journals.map(item=>item.method),s?.method].filter(Boolean))].filter(method=>![...methodSelect.options].some(option=>option.value===method))){const option=document.createElement('option');option.value=method;option.textContent=method;option.dataset.legacy='1';methodSelect.appendChild(option);}if(!availableManuscripts.length){toast('请先到「我的稿件」添加稿件');go('manuscripts');return;}if(!selectableJournals.length){toast('当前没有可投稿的刊物或未截止活动');go(data.journals.some(j=>j.type==='event')?'events':'journals');return;}form.reset();form.elements.id.value=s?.id||'';$('#modal-title').textContent=editingHistoryId?'编辑历史记录':s?'编辑投稿':'新增投稿';$('#modal-eyebrow').textContent=editingHistoryId?'仅更新投稿历史':s?'更新这条投稿记录':'投稿记录';$('#manuscript-select').innerHTML=availableManuscripts.map(m=>`<option value="${m.id}" data-completed-at="${esc(m.latestFinalAt||m.completedAt||'')}">${esc(m.title)}</option>`).join('');$('#batch-manuscript-options').innerHTML=batchManuscriptMarkup(availableManuscripts);const manuscriptSearch=$('#batch-manuscript-search');manuscriptSearch.value='';$('#batch-manuscript-empty').hidden=true;manuscriptSearch.oninput=()=>{const query=manuscriptSearch.value.trim().toLocaleLowerCase(),items=$$('[data-batch-manuscript-item]');let matches=0;items.forEach(item=>{const visible=item.textContent.toLocaleLowerCase().includes(query);item.style.display=visible?'':'none';if(visible)matches++;});$('#batch-manuscript-empty').hidden=matches>0;};$('#journal-select').innerHTML=selectableJournals.map(j=>`<option value="${j.id}" data-days="${j.freezeDays||''}" data-method="${esc(j.method||'')}" data-type="${j.type||'publication'}" data-event-at="${esc(j.eventDateTime||'')}" data-deadline="${esc(j.submissionDeadline||'')}">${j.type==='event'?'活动':'刊物'} · ${profileDisplayNameMarkup(j)}</option>`).join('');const journalSearch=$('#journal-search'),journalOptions=$('#journal-options'),journalSelect=$('#journal-select'),renderJournalOptions=(query='')=>{const normalized=query.trim().toLocaleLowerCase(),options=[...journalSelect.options].filter(option=>option.textContent.toLocaleLowerCase().includes(normalized));journalOptions.innerHTML=options.length?options.map(option=>`<button type="button" class="journal-combobox-option" role="option" aria-selected="${option.value===journalSelect.value}" data-journal-option="${esc(option.value)}">${esc(option.textContent)}</button>`).join(''):'<div class="journal-combobox-empty">没有匹配的刊物或活动</div>';};journalSearch.value='';journalSearch.onfocus=()=>{journalSearch.value='';renderJournalOptions();journalOptions.hidden=false;journalSearch.setAttribute('aria-expanded','true');};journalSearch.oninput=()=>{renderJournalOptions(journalSearch.value);journalOptions.hidden=false;journalSearch.setAttribute('aria-expanded','true');};journalSearch.onkeydown=event=>{if(event.key==='Escape'){journalOptions.hidden=true;journalSearch.setAttribute('aria-expanded','false');journalSearch.value=journalSelect.selectedOptions[0]?.textContent||'';}};journalOptions.onmousedown=event=>{if(event.target.closest('[data-journal-option]'))event.preventDefault();};journalOptions.onclick=event=>{const choice=event.target.closest('[data-journal-option]');if(!choice)return;journalSelect.value=choice.dataset.journalOption;journalSelect.dispatchEvent(new Event('change',{bubbles:true}));journalSearch.value=journalSelect.selectedOptions[0]?.textContent||'';journalOptions.hidden=true;journalSearch.setAttribute('aria-expanded','false');};journalSearch.onblur=()=>setTimeout(()=>{journalOptions.hidden=true;journalSearch.setAttribute('aria-expanded','false');journalSearch.value=journalSelect.selectedOptions[0]?.textContent||'';},120);if(s){form.elements.manuscriptId.value=s.manuscriptId;form.elements.journalId.value=s.journalId;form.elements.submittedAt.value=s.submittedAt;form.elements.freezeDays.value=s.freezeDays??'';form.elements.unlockedAt.value=s.unlockedAt||'';form.elements.method.value=s.method||'';form.elements.notes.value=s.notes||'';syncSubmissionTargetMode();}else{form.elements.submittedAt.value=preset.submittedAt||today();form.elements.manuscriptId.value=preset.manuscriptId||'';const journal=selectableJournals.find(j=>j.id===preset.journalId)||selectableJournals[0];if(journal){form.elements.journalId.value=journal.id;form.elements.freezeDays.value=journal.freezeDays===''||journal.freezeDays==null?30:journal.freezeDays;form.elements.method.value=journal.method||'';syncSubmissionTargetMode();if(preset.noManuscriptPreset){$('#batch-manuscript-options').querySelectorAll('input[type=checkbox]').forEach(input=>input.checked=false);form.elements.manuscriptId.value='';}}}$('#journal-search').value=$('#journal-select').selectedOptions[0]?.textContent||'';syncManuscriptIdNote(Boolean(preset.manuscriptId||preset.journalId||s));$('#form-error').hidden=true;$('#modal-backdrop').hidden=false;}
function batchManuscriptMarkup(manuscripts){return [...manuscripts].sort((a,b)=>(b.latestFinalAt||b.completedAt||'').localeCompare(a.latestFinalAt||a.completedAt||'')).map(m=>`<label class="batch-manuscript-option" data-batch-manuscript-item><input type="checkbox" value="${esc(m.id)}"><span class="batch-manuscript-copy"><strong>${esc(m.title)}</strong><small>${esc(m.genre||'未填写分类')}${m.wordCount?` · ${m.wordCount} 字`:''}</small><small>最新定稿时间：${(m.latestFinalAt||m.completedAt)?fmt(m.latestFinalAt||m.completedAt,{year:'numeric',month:'2-digit',day:'2-digit'}):'未填写'}</small><small class="batch-manuscript-id">ID：${esc(m.id)}</small></span></label>`).join('');}
function syncManuscriptIdNote(visible=true){const select=$('#submission-form').elements.manuscriptId,option=select.selectedOptions[0],id=select.value,label=$('#manuscript-id-note'),completedAt=option?.dataset.completedAt;label.textContent=visible&&id?`稿件 ID：${id}\n最新定稿时间：${completedAt?fmt(completedAt,{year:'numeric',month:'2-digit',day:'2-digit'}):'未填写'}`:'';label.hidden=!(visible&&id);}
function syncSubmissionTargetMode(){const f=$('#submission-form'),option=f.elements.journalId.selectedOptions[0],event=option?.dataset.type==='event',batchMode=!f.elements.id.value;f.elements.freezeDays.closest('.field').hidden=event;$('#single-manuscript-field').hidden=batchMode;$('#event-batch-manuscripts').hidden=!batchMode;if(batchMode&&!$('#batch-manuscript-options input:checked')){const selected=$('#batch-manuscript-options input[value=\"'+CSS.escape(f.elements.manuscriptId.value)+'\"]');if(selected)selected.checked=true;}$('#target-date-label').textContent=event?'征稿截止日期':'解冻日期';$('#target-date-help').textContent=event?'使用征稿截止时间倒计时，不按普通刊物解冻周期计算。':'按照投稿日和解冻周期自动计算。';$('#event-date-note').hidden=!event;f.elements.unlockedAt.readOnly=event;if(event){const deadline=option.dataset.deadline||'';f.elements.unlockedAt.value=deadline?deadline.slice(0,10):'';$('#event-date-note').textContent=deadline?`征稿截止：${formatEventTime(deadline)}`:'请先在活动资料中补充征稿截止时间。';}else{$('#event-date-note').textContent='';recalcDate();}}
function recalcDate(){const f=$('#submission-form'),option=f.elements.journalId.selectedOptions[0];if(option?.dataset.type==='event'){syncSubmissionTargetMode();return;}if(!f.elements.submittedAt.value||f.elements.freezeDays.value==='')return;const start=new Date(`${f.elements.submittedAt.value}T00:00:00`),days=Number(f.elements.freezeDays.value);if(Number.isFinite(days)){start.setDate(start.getDate()+days);f.elements.unlockedAt.value=dateString(start);}}
async function changeBatchStatus(batchId,status){const records=(await all('submissions')).filter(s=>s.batchId===batchId);if(!records.length)return;for(const record of records){record.status=status;if(status==='ACCEPTED')record.acceptedAt=today();if(status==='REJECTED')record.rejectedAt=today();await put('submissions',record);}toast(status==='ACCEPTED'?`已记录这一批 ${records.length} 篇的录用，恭喜！`:`已将这一批 ${records.length} 篇标记为退稿`);render();}
async function restoreBatch(batchId){const records=(await all('submissions')).filter(s=>s.batchId===batchId&&(s.status==='ACCEPTED'||s.status==='REJECTED'||s.status==='WITHDRAWN'));if(!records.length)return;for(const record of records){record.status='PENDING';record.manuallyUnlockedAt='';record.acceptedAt=null;record.rejectedAt='';record.withdrawnAt='';await put('submissions',record);}toast(`已撤回这一批 ${records.length} 篇，放回等待回复`);render();}
async function deleteBatch(batchId) {
  const records = (await all('submissions')).filter(item => item.batchId === batchId);
  if (!records.length) return;
  const confirmed = await confirmDeletion({
    heading: '确认删除整批投稿',
    copy: `将删除这一批次的 ${records.length} 条当前投稿记录。投稿历史会保留。`,
    confirmOnly: true
  });
  if (!confirmed || !await removeLiveSubmissions(records.map(item => item.id))) return;
  toast('批次已删除');
  await render();
}

async function changeStatus(id,status){const data=await all('submissions'),s=data.find(x=>x.id===id);if(!s)return;s.status=status;if(status==='UNLOCKED')s.manuallyUnlockedAt=today();if(status==='ACCEPTED')s.acceptedAt=today();if(status==='REJECTED')s.rejectedAt=today();await put('submissions',s);toast(status==='ACCEPTED'?'已记录录用，恭喜！':status==='UNLOCKED'?'已解冻，记录已移至已解冻':'已更新投稿状态');render();}
function confirmDeletion({heading='确认删除',copy='',hint='',expected='确认',confirmOnly=false}={}){const backdrop=$('#delete-confirm-backdrop'),form=$('#delete-confirm-form'),input=$('#delete-confirm-input'),submit=$('#delete-confirm-submit');$('#delete-confirm-title-heading').textContent=heading;const copyEl=$('#delete-confirm-copy');if(copyEl)copyEl.textContent=copy;const name=$('#delete-confirm-name');name.textContent=hint;name.hidden=confirmOnly;input.hidden=confirmOnly;input.value='';submit.disabled=!confirmOnly;backdrop.hidden=false;(confirmOnly?submit:input).focus();return new Promise(resolve=>{let finished=false;const finish=confirmed=>{if(finished)return;finished=true;backdrop.hidden=true;if(resolveDeleteConfirmation===finish)resolveDeleteConfirmation=null;resolve(confirmed);};resolveDeleteConfirmation=finish;input.oninput=()=>{submit.disabled=input.value.trim()!==expected;};form.onsubmit=event=>{event.preventDefault();if(confirmOnly||input.value.trim()===expected)finish(true);};$('#delete-confirm-cancel').onclick=$('#delete-confirm-close').onclick=()=>finish(false);backdrop.onclick=event=>{if(event.target===backdrop)finish(false);};});}
function confirmManuscriptDeletion(title){return confirmDeletion({heading:'确认删除稿件',copy:'删除后无法恢复。请输入完整作品名称以确认：',hint:title,expected:title});}
async function deleteManuscript(id){const data=await dataset(),manuscript=data.manuscripts.find(item=>item.id===id);if(!manuscript)return;if(data.submissions.some(item=>item.manuscriptId===id)){toast('该稿件还有投稿记录，暂时不能删除');return;}if(!await confirmManuscriptDeletion(manuscript.title))return;await remove('manuscripts',id);await removeMarkdownHandle(id,'manuscripts');toast('稿件已删除');render();}
async function restoreSubmission(id){const submissions=await all('submissions'),record=submissions.find(s=>s.id===id);if(!record)return;record.status='PENDING';record.manuallyUnlockedAt='';record.acceptedAt=null;record.rejectedAt='';record.withdrawnAt='';await put('submissions',record);toast(statusOf(record)==='PENDING'?'已撤回，放回投稿中':'已撤回；原解冻日期已过，放入已解冻');render();}
async function removeLiveSubmissions(ids) {
  const selected = new Set(ids);
  const previous = dataStore.submissions;
  // Preserve any completed history before removing the live records.
  syncSubmissionHistory();
  dataStore.submissions = previous.filter(record => !selected.has(record.id));
  try {
    await persistCurrentData();
    return true;
  } catch {
    dataStore.submissions = previous;
    toast('删除失败，请检查数据文件夹后重试');
    return false;
  }
}

async function deleteSubmission(id) {
  const data = await dataset();
  const record = data.submissions.find(item => item.id === id);
  if (!record) { toast('这条投稿记录已不存在'); return false; }
  const manuscript = data.manuscripts.find(item => item.id === record.manuscriptId);
  const journal = data.journals.find(item => item.id === record.journalId);
  const confirmed = await confirmDeletion({
    heading: '确认删除投稿记录',
    copy: `将删除「${manuscript?.title || '未命名稿件'}」投给「${journal ? profileDisplayName(journal) : '未知刊物'}」的这条记录。投稿历史会保留。`,
    confirmOnly: true
  });
  if (!confirmed || !await removeLiveSubmissions([id])) return false;
  toast('投稿记录已删除');
  await render();
  return true;
}

async function removeSubmissionFromBatch(id){const submissions=await all('submissions'),submission=submissions.find(item=>item.id===id);if(!submission?.batchId)return;const group=submissions.filter(item=>item.batchId===submission.batchId),remaining=group.filter(item=>item.id!==id);submission.batchId='';await put('submissions',submission);if(remaining.length===1){remaining[0].batchId='';await put('submissions',remaining[0]);}toast(remaining.length<=1?'已恢复为单条投稿':'稿件已移出该批次');render();}
async function setRecommendationDismissed(manuscriptId,journalId,dismissed){const manuscript=(await all('manuscripts')).find(item=>item.id===manuscriptId);if(!manuscript)return;const ids=new Set(manuscript.dismissedJournalIds||[]);if(dismissed)ids.add(journalId);else ids.delete(journalId);manuscript.dismissedJournalIds=[...ids];await put('manuscripts',manuscript);toast(dismissed?'已取消这条投稿建议':'已恢复这条投稿建议');render();}
async function archiveJournal(id,archived){const items=await all('journals'),journal=items.find(j=>j.id===id);if(!journal)return;journal.archived=archived;await put('journals',journal);toast(archived?`${journal.type==='event'?'活动':'刊物'}已归档，历史记录仍保留`:`${journal.type==='event'?'活动':'刊物'}已恢复`);render();}
async function deleteEntity(store,id,label){const d=await dataset();if(d.submissions.some(s=>s[store==='journals'?'journalId':'manuscriptId']===id)){toast(`该${label}还有投稿记录，暂时不能删除`);return;}if(!confirm(`删除这条${label}资料？`))return;await remove(store,id);toast(`${label}已删除`);render();}
async function addManuscript(){openManuscriptModal();}
async function openManuscriptModal(id){editingWritingDraft=false;const manuscripts=await all('manuscripts'),m=id?manuscripts.find(x=>x.id===id):null,form=$('#manuscript-form');form.reset();form.elements.completedAt.closest('label').hidden=false;form.elements.latestFinalAt.closest('label').hidden=false;form.elements.id.value=m?.id||'';form.elements.title.value=m?.title||'';form.elements.genre.value=m?.genre?(manuscriptCategory(m)||'其他'):'';form.elements.wordCount.value=m?.wordCount||'';form.elements.completedAt.value=m?(m.completedAt||''):today();form.elements.latestFinalAt.value=m?(m.latestFinalAt||m.completedAt||''):'';let followInitial=!m?.finalHistory?.length&&(!m?.latestFinalAt||m.latestFinalAt===m.completedAt);form.elements.latestFinalAt.oninput=()=>{followInitial=false;};form.elements.completedAt.oninput=()=>{if(followInitial)form.elements.latestFinalAt.value=form.elements.completedAt.value;};form.elements.writing.checked=m?m.writing!==false:true;form.elements.notes.value=m?.notes||'';$('#manuscript-modal-title').textContent=m?'编辑稿件':'新增稿件';$('#manuscript-modal-backdrop').hidden=false;}
async function addJournal(){openJournalModal(null,'publication');}
async function addEvent(){openJournalModal(null,'event');}
async function openJournalModal(id,defaultType='publication',preset={}){const journals=await all('journals'),j=id?journals.find(x=>x.id===id):null,form=$('#journal-form'),type=j?.type||defaultType;form.reset();form.elements.id.value=j?.id||'';form.elements.type.value=type;form.elements.name.value=j?.name||preset.name||'';form.elements.category.value=j?.category||'';form.elements.section.value=j?.section||'';form.elements.freezeDays.value=j?.freezeDays||'';form.elements.suggestedMinWords.value=j?.suggestedMinWords??'';form.elements.suggestedMaxWords.value=j?.suggestedMaxWords??'';form.elements.submissionDeadline.value=j?.submissionDeadline||'';form.elements.eventDateTime.value=j?.eventDateTime||'';$('#journal-section-field').hidden=type!=='publication';$('#submission-deadline-field').hidden=type!=='event';$('#event-time-field').hidden=type!=='event';const methodSelect=form.elements.method;[...methodSelect.querySelectorAll('option[data-legacy]')].forEach(option=>option.remove());const method=j?.method||'';if(method&&![...methodSelect.options].some(option=>option.value===method)){const option=document.createElement('option');option.value=method;option.textContent=method;option.dataset.legacy='1';methodSelect.appendChild(option);}methodSelect.value=method;form.elements.method.value=j?method:(defaultType==='publication'?'邮箱':'');form.elements.email.value=j?.email||'';form.elements.mailBody.value=j?.mailBody||'';form.elements.url.value=j?.url||'';form.elements.notes.value=j?.notes||'';$('#journal-modal-title').textContent=j?`编辑${j.type==='event'?'活动':'刊物'}`:`新增${defaultType==='event'?'活动':'刊物'}`;$('#journal-modal-backdrop').hidden=false;}
function safeJournalUrl(value){try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return'';}}
function outcomeLabel(outcome){return{ACCEPTED:'已录用',PENDING:'投稿中',UNLOCKED:'已解冻',ENDED:'活动结束未录用',REJECTED:'退稿',WITHDRAWN:'撤稿'}[outcome]||outcome;}
function outcomePill(outcome){return{ACCEPTED:'accepted',PENDING:'pending',UNLOCKED:'unlocked',ENDED:'rejected',REJECTED:'rejected',WITHDRAWN:'withdrawn'}[outcome]||'pending';}
function blockOutcome(rows,data){const priority={ACCEPTED:6,PENDING:5,UNLOCKED:4,ENDED:3,REJECTED:2,WITHDRAWN:1};let best='';for(const s of rows){const outcome=outcomeOfRecord(s,data);if(!best||priority[outcome]>priority[best])best=outcome;}return best;}
async function showStatDetail(kind){profileInfoReturnState=null;$('#profile-info-done').textContent='关闭';const data=await dataset();if(kind==='pending'){const records=data.submissions.filter(s=>statusOf(s)==='PENDING'&&!isHistoryRecord(s,data)).sort(compareSubmissionNewest);$('#profile-info-title').textContent=`投稿中 ${countManuscripts(records)} 篇`;$('#profile-info-eyebrow').textContent='CURRENT SUBMISSIONS';$('#profile-info-content').innerHTML=records.length?`<div class="profile-info-grid"><div class="profile-info-row"><span>投稿中记录</span><strong class="activity-submission-total">${records.length} 条 · ${countManuscripts(records)} 篇稿件</strong></div>${records.map(record=>{const manuscript=data.manuscripts.find(m=>m.id===record.manuscriptId),journal=data.journals.find(j=>j.id===record.journalId);return`<article class="activity-submission-status-row"><div class="activity-submission-status-copy"><strong><button type="button" class="dialog-link" data-manuscript-info="${record.manuscriptId}" data-submission-context="${esc(record.id)}">${esc(manuscript?.title||'未命名稿件')}</button></strong><small><button type="button" class="dialog-link" data-profile-info="${record.journalId}">${profileDisplayNameMarkup(journal)}</button> · 投稿于 ${fmt(record.submittedAt,{year:'numeric',month:'2-digit',day:'2-digit'})}</small><small>${leftText(record,journal)}</small></div><span class="pill pending">投稿中</span></article>`;}).join('')}</div>`:'<div class="empty-inline">目前没有投稿中的记录</div>';}else if(kind==='submissions'){const blocks=new Map();for(const s of data.submissions){const key=submissionBlockKey(s);if(!blocks.has(key))blocks.set(key,{batchId:s.batchId||'',rows:[],sortDate:s.submittedAt,latest:s});const block=blocks.get(key);block.rows.push(s);if(compareSubmissionNewest(s,block.latest)<0)block.latest=s;if(s.submittedAt>block.sortDate)block.sortDate=s.submittedAt;}const list=[...blocks.values()].sort((a,b)=>compareSubmissionNewest(a.latest,b.latest));$('#profile-info-title').textContent=`累计投稿 ${list.length} 次`;$('#profile-info-eyebrow').textContent='SUBMISSION EVENTS';$('#profile-info-content').innerHTML=list.length?`<div class="profile-info-grid"><div class="profile-info-row"><span>投稿事件</span><strong class="activity-submission-total">${list.length} 个</strong></div>${list.map(block=>{const first=block.rows[0],journal=data.journals.find(j=>j.id===first.journalId),outcome=blockOutcome(block.rows,data),titles=block.rows.map(row=>data.manuscripts.find(m=>m.id===row.manuscriptId)?.title||'未命名稿件'),title=titles.length>1?`${titles[0]} 等 ${titles.length} 篇`:titles[0];return`<article class="activity-submission-status-row"><div class="activity-submission-status-copy"><strong><button type="button" class="dialog-link" data-manuscript-info="${first.manuscriptId}">${esc(title)}</button></strong><small><button type="button" class="dialog-link" data-profile-info="${first.journalId}">${profileDisplayNameMarkup(journal)}</button> · ${fmt(block.sortDate,{year:'numeric',month:'2-digit',day:'2-digit'})}</small>${block.batchId?`<small>同一批次 · ${block.rows.length} 篇稿件</small>`:''}</div><span class="pill ${outcomePill(outcome)}">${outcomeLabel(outcome)}</span></article>`}).join('')}</div>`:'<div class="empty-inline">还没有投稿记录</div>';}else if(kind==='accepted'){const acceptedRecords=data.submissions.filter(s=>statusOf(s)==='ACCEPTED'),groups=new Map();for(const record of acceptedRecords){if(!groups.has(record.manuscriptId))groups.set(record.manuscriptId,{manuscript:data.manuscripts.find(m=>m.id===record.manuscriptId),records:[]});groups.get(record.manuscriptId).records.push(record);}const latest=records=>records.reduce((best,record)=>(record.acceptedAt||'')>(best.acceptedAt||'')?record:best,records[0]);const list=[...groups.values()].map(group=>({...group,latest:latest(group.records)})).sort((a,b)=>(b.latest.acceptedAt||'').localeCompare(a.latest.acceptedAt||''));$('#profile-info-title').textContent=`累计录用 ${list.length} 篇`;$('#profile-info-eyebrow').textContent='ACCEPTED WORKS';$('#profile-info-content').innerHTML=list.length?`<div class="profile-info-grid"><div class="profile-info-row"><span>录用稿件</span><strong class="activity-submission-total">${list.length} 篇</strong></div>${list.map(group=>{const journal=data.journals.find(j=>j.id===group.latest.journalId);return`<article class="activity-submission-status-row"><div class="activity-submission-status-copy"><strong><button type="button" class="dialog-link" data-manuscript-info="${group.manuscript?.id||group.latest.manuscriptId}">${esc(group.manuscript?.title||'未命名稿件')}</button></strong><small><button type="button" class="dialog-link" data-profile-info="${group.latest.journalId}">${profileDisplayNameMarkup(journal)}</button> · 录用于 ${group.latest.acceptedAt?fmt(group.latest.acceptedAt,{year:'numeric',month:'2-digit',day:'2-digit'}):'—'}</small>${group.records.length>1?`<small>共 ${group.records.length} 次录用</small>`:''}</div><span class="pill accepted">已录用</span></article>`}).join('')}</div>`:'<div class="empty-inline">还没有录用记录</div>';}else{const groups=new Map();for(const s of data.submissions){const journal=data.journals.find(j=>j.id===s.journalId);if(!groups.has(s.journalId))groups.set(s.journalId,{journal,count:0,accepted:0,manuscripts:new Set(),latest:s});const group=groups.get(s.journalId);group.count++;if(compareSubmissionNewest(s,group.latest)<0)group.latest=s;if(statusOf(s)==='ACCEPTED')group.accepted++;group.manuscripts.add(s.manuscriptId);}const list=[...groups.values()].sort((a,b)=>compareSubmissionNewest(a.latest,b.latest));$('#profile-info-title').textContent=`投稿对象 ${list.length} 个`;$('#profile-info-eyebrow').textContent='SUBMISSION TARGETS';$('#profile-info-content').innerHTML=list.length?`<div class="profile-info-grid submission-target-list">${list.map(group=>`<div class="profile-info-row submission-target-row"><span><button type="button" class="dialog-link" data-profile-info="${group.journal?.id||''}">${profileDisplayNameMarkup(group.journal)}</button></span><strong><button type="button" class="target-manuscript-link" data-target-manuscripts="${esc(group.journal?.id||'')}">${group.manuscripts.size} 篇稿件</button>${group.accepted?` · ${group.accepted} 次录用`:''}</strong></div>`).join('')}</div>`:'<div class="empty-inline">还没有投稿对象</div>';}$('#profile-info-backdrop').hidden=false;bindRecommendationActions($('#profile-info-content'));}
async function showProfileInfo(id){const journal=(await all('journals')).find(item=>item.id===id);if(!journal)return;const event=journal.type==='event',link=safeJournalUrl(journal.url),details=event? [['资料类型','活动'],['活动状态',eventState(journal)],['稿件分类',journal.category],['建议字数',suggestedWordRange(journal) ],['征稿截止时间',formatEventTime(journal.submissionDeadline)],['活动结束/公布时间',formatEventTime(journal.eventDateTime)],['投稿方式',journal.method],['投稿邮箱',journal.email],['默认解冻周期',journal.freezeDays?`${journal.freezeDays} 天`:'' ]]:[['资料类型','刊物'],['稿件分类',journal.category],['栏目',journal.section],['建议字数',suggestedWordRange(journal) ],['默认解冻周期',journal.freezeDays?`${journal.freezeDays} 天`:'' ],['投稿方式',journal.method],['投稿邮箱',journal.email],['资料状态',journal.archived?'已归档':'使用中']];$('#profile-info-title').innerHTML=profileDisplayNameMarkup(journal);$('#profile-info-eyebrow').textContent=event?'EVENT DETAILS':'JOURNAL DETAILS';$('#profile-info-content').innerHTML=`<div class="profile-info-grid">${details.filter(([,value])=>value).map(([label,value])=>`<div class="profile-info-row"><span>${esc(label)}</span><strong>${esc(String(value))}</strong></div>`).join('')}${link?`<div class="profile-info-row"><span>相关链接</span><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">打开投稿/活动链接 ↗</a></div>`:''}${journal.mailBody?`<div class="profile-info-notes"><span>邮件正文</span><p class="journal-mail-text">${esc(journal.mailBody)}</p></div>`:''}${journal.notes?`<div class="profile-info-notes"><span>备注</span><p>${esc(journal.notes)}</p></div>`:''}</div>`;$('#profile-info-backdrop').hidden=false;}
async function showTargetManuscripts(id){const data=await dataset(),journal=data.journals.find(item=>item.id===id);if(!journal)return;if(!profileInfoReturnState)profileInfoReturnState={title:$('#profile-info-title').innerHTML,eyebrow:$('#profile-info-eyebrow').textContent,content:$('#profile-info-content').innerHTML};$('#profile-info-done').textContent='返回';const groups=new Map();for(const record of data.submissions.filter(item=>item.journalId===id)){if(!groups.has(record.manuscriptId))groups.set(record.manuscriptId,{manuscript:data.manuscripts.find(item=>item.id===record.manuscriptId),latest:record,count:0});const group=groups.get(record.manuscriptId);group.count++;if(compareSubmissionNewest(record,group.latest)<0)group.latest=record;}const list=[...groups.values()].sort((a,b)=>compareSubmissionNewest(a.latest,b.latest));$('#profile-info-title').innerHTML=`${profileDisplayNameMarkup(journal)} · 投稿稿件`;$('#profile-info-eyebrow').textContent='TARGET MANUSCRIPTS';$('#profile-info-content').innerHTML=list.length?`<div class="profile-info-grid"><div class="profile-info-row"><span>相关稿件</span><strong class="activity-submission-total">${list.length} 篇</strong></div>${list.map(group=>`<article class="activity-submission-status-row"><div class="activity-submission-status-copy"><strong><button type="button" class="dialog-link" data-manuscript-info="${group.manuscript?.id||group.latest.manuscriptId}">${esc(group.manuscript?.title||'未命名稿件')}</button></strong><small>${esc(manuscriptCategory(group.manuscript)||'未分类')} · 最近投稿 ${fmt(group.latest.submittedAt,{year:'numeric',month:'2-digit',day:'2-digit'})}${group.count>1?` · 共 ${group.count} 次`:''}</small></div><span class="pill ${statusClass(statusOf(group.latest))}">${statusName(statusOf(group.latest))}</span></article>`).join('')}</div>`:'<div class="empty-inline">这个投稿对象还没有稿件记录。</div>';$('#profile-info-backdrop').hidden=false;bindRecommendationActions($('#profile-info-content'));}
function restoreProfileInfoReturnState(){if(!profileInfoReturnState)return false;$('#profile-info-title').innerHTML=profileInfoReturnState.title;$('#profile-info-eyebrow').textContent=profileInfoReturnState.eyebrow;$('#profile-info-content').innerHTML=profileInfoReturnState.content;profileInfoReturnState=null;$('#profile-info-done').textContent='关闭';bindRecommendationActions($('#profile-info-content'));return true;}
function handleProfileInfoClose(){profileInfoReturnState=null;$('#profile-info-done').textContent='关闭';$('#profile-info-backdrop').hidden=true;}
function handleProfileInfoDone(){if(restoreProfileInfoReturnState())return;handleProfileInfoClose();}
async function showTargetSubmissions(id){const data=await dataset(),activity=data.journals.find(item=>item.id===id);if(!activity)return;const records=data.submissions.filter(item=>item.journalId===id).sort((a,b)=>compareSubmissionNewest(a,b)),isEvent=activity.type==='event';$('#profile-info-title').innerHTML=`${profileDisplayNameMarkup(activity)} 投稿情况`;$('#profile-info-eyebrow').textContent=isEvent?'EVENT SUBMISSION STATUS':'JOURNAL SUBMISSION STATUS';$('#profile-info-content').innerHTML=records.length?`<div class="profile-info-grid"><div class="profile-info-row"><span>投稿记录</span><strong class="activity-submission-total">${records.length} 条</strong></div>${records.map(record=>{const manuscript=data.manuscripts.find(item=>item.id===record.manuscriptId),status=statusOf(record),deadline=activity.submissionDeadline||record.submissionDeadlineSnapshot||'',announcement=activity.eventDateTime||record.eventDateTimeSnapshot||'',progress=isEvent?activityProgressMarkup({...activity,createdAt:record.submittedAt,submissionDeadline:deadline,eventDateTime:announcement},{showLegend:false}):`<div class="submission-progress dialog-progress${status==='REJECTED'?' is-rejected':''}" role="img" aria-label="等待进度 ${elapsedProgress(record,activity)}%" title="等待进度 ${elapsedProgress(record,activity)}%"><span style="width:${elapsedProgress(record,activity)}%"></span></div>`;return`<article class="activity-submission-status-row"><div class="activity-submission-status-copy"><strong>${esc(manuscript?.title||'未命名稿件')}</strong><small>${esc(manuscriptCategory(manuscript)||'未分类')} · 投稿日期 ${fmt(record.submittedAt,{year:'numeric',month:'2-digit',day:'2-digit'})}</small>${status==='PENDING'||status==='UNLOCKED'?`<small>${leftText(record,activity)}</small>`:''}${isEvent&&deadline?`<small>征稿截止：${esc(formatEventTime(deadline))}</small>`:''}${isEvent&&announcement?`<small>公布时间：${esc(formatEventTime(announcement))}</small>`:''}${!isEvent&&recordDateText(record,status)?`<small>${recordDateText(record,status)}</small>`:''}${progress}</div><span class="pill ${statusClass(status)}">${statusName(status)}</span></article>`;}).join('')}</div>`:'<div class="empty-inline">这个投稿对象还没有投稿记录。</div>';$('#profile-info-backdrop').hidden=false;}
async function showManuscriptSubmissions(id, submissionId = null) {
  const data = await dataset();
  const manuscript = data.manuscripts.find(item => item.id === id);
  if (!manuscript) return;
  const records = data.submissions.filter(item => item.manuscriptId === id).sort(compareSubmissionNewest);
  $('#profile-info-title').textContent = manuscript.title;
  $('#profile-info-eyebrow').textContent = 'MANUSCRIPT DETAILS · SUBMISSION HISTORY';
  $('#profile-timeline-button').dataset.manuscriptId = id;
  $('#profile-timeline-button').hidden = false;
  const fullDate = value => {
    const date = String(value || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? fmt(date, { year: 'numeric', month: '2-digit', day: '2-digit' }) : '未记录';
  };
  $('#profile-info-content').innerHTML = `<div class="profile-info-grid">
    <div class="profile-info-row"><span>稿件 ID</span><strong>${esc(manuscript.id)}</strong></div>
    <div class="profile-info-row"><span>稿件分类</span><strong>${esc(manuscript.genre || '未填写')}</strong></div>
    <div class="profile-info-row"><span>${submissionId ? '投稿时字数' : '字数'}</span><strong>${formatManuscriptWordCount(submissionId ? submissionWordCount(records.find(item => item.id === submissionId), manuscript) : manuscript.wordCount)}</strong></div>
    <div class="profile-info-row"><span>${submissionId ? '投稿时最新定稿时间' : '最新定稿时间'}</span><strong>${fullDate(submissionId ? submissionFinalDate(records.find(item => item.id === submissionId), manuscript) : (manuscript.latestFinalAt || manuscript.completedAt))}</strong></div>
    <div class="profile-info-row manuscript-history-count"><span>投稿记录</span><strong class="activity-submission-total">${records.length} 条</strong></div>
    ${records.length ? records.map(record => {
      const journal = data.journals.find(item => item.id === record.journalId);
      const status = statusOf(record);
      let statusLine = '';
      if (status === 'ACCEPTED') statusLine = `录用于 ${fullDate(record.acceptedAt)}`;
      else if (status === 'REJECTED') statusLine = `退稿于 ${fullDate(record.rejectedAt)}`;
      else if (status === 'WITHDRAWN') statusLine = `撤稿于 ${fullDate(record.withdrawnAt)}`;
      else if (status === 'UNLOCKED') statusLine = `解冻于 ${fullDate(record.manuallyUnlockedAt || record.unlockedAt)}`;
      else if (record.targetType === 'EVENT') {
        const deadline = journal?.submissionDeadline || record.submissionDeadlineSnapshot;
        const end = journal?.eventDateTime || record.eventDateTimeSnapshot;
        statusLine = isHistoryRecord(record, data) ? `活动结束于 ${fullDate(end)}` : `征稿截止于 ${fullDate(deadline)}`;
      } else if (record.unlockedAt) statusLine = `预计解冻于 ${fullDate(record.unlockedAt)}`;
      return `<article class="manuscript-history-entry">
        <div class="calendar-card-heading"><strong>${profileDisplayNameMarkup(journal)}</strong><span class="pill ${statusClass(status)}">${statusName(status)}</span></div>
        <small>投稿于 ${fullDate(record.submittedAt)}</small>
        <small>投稿时最新定稿时间 ${fullDate(submissionFinalDate(record, manuscript))}</small>
        <small>投稿时字数 ${formatManuscriptWordCount(submissionWordCount(record, manuscript))}</small>
        ${statusLine ? `<small>${esc(statusLine)}</small>` : ''}
      </article>`;
    }).join('') : '<div class="calendar-empty">还没有投稿记录。</div>'}
  </div>`;
  $('#profile-info-backdrop').hidden = false;
}
function formatEventTime(value){if(!value)return'';const date=new Date(value);return Number.isNaN(date.getTime())?value.replace('T',' '):new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);}
function bindStorageControls(){const chooseFolder=async(forceNew=false)=>{const error=$('#storage-error');error.hidden=true;try{if(window.ImwriterDesktop){if(desktopDataFolder&&!forceNew){await connectDesktopFolder(desktopDataFolder);return true;}const folder=await window.ImwriterDesktop.chooseFolder();if(!folder)return false;await connectDesktopFolder(folder);return true;}if(!('showDirectoryPicker'in window))throw new Error('当前打开网页的浏览器不支持选择本地文件夹，请使用新版 Chrome 或 Edge 打开此网页。');if(directoryHandle&&!forceNew){const permission=await directoryHandle.requestPermission({mode:'readwrite'});if(permission==='granted'){await connectFolder(directoryHandle);return true;}}const handle=await window.showDirectoryPicker({mode:'readwrite'});await connectFolder(handle);return true;}catch(error){if(error.name!=='AbortError')showStorageError(error.message||'无法连接该文件夹，请重新选择并授权。');return false;}};$('#choose-folder').addEventListener('click',()=>chooseFolder(false));$('#choose-another-folder').addEventListener('click',()=>chooseFolder(true));$('#change-folder').addEventListener('click',async()=>{if(await chooseFolder(true))toast('已切换数据存储文件夹');});}
async function flushTemporaryMemo(){if(temporaryMemoSaveTimer){clearTimeout(temporaryMemoSaveTimer);temporaryMemoSaveTimer=null;}if(!storageReady)return;const snapshot=await dataset(),save=temporaryMemoSaveQueue.catch(()=>{}).then(()=>writeFileData(snapshot));temporaryMemoSaveQueue=save;await save;}
function scheduleTemporaryMemoSave(){if(temporaryMemoSaveTimer)clearTimeout(temporaryMemoSaveTimer);temporaryMemoSaveTimer=setTimeout(()=>flushTemporaryMemo().catch(()=>{}),450);}
function bindTemporaryMemo(){const toggle=$('#toggle-temporary-memo'),card=$('#temporary-memo-card'),close=$('#close-temporary-memo'),text=$('#temporary-memo-text'),updated=$('#temporary-memo-updated'),formatTime=value=>{const date=new Date(value);return Number.isNaN(date.getTime())?'—':new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);},showEditedTime=value=>{updated.textContent=`上次编辑时间：${value?formatTime(value):'—'}`;};text.value=temporaryMemo.text;showEditedTime(temporaryMemo.updatedAt);const setOpen=open=>{card.hidden=!open;toggle.setAttribute('aria-expanded',String(open));if(open)text.focus();};const closeAndSave=()=>{setOpen(false);flushTemporaryMemo().catch(()=>{});};toggle.onclick=()=>{if(card.hidden){text.value=temporaryMemo.text;showEditedTime(temporaryMemo.updatedAt);}setOpen(card.hidden);};close.onclick=closeAndSave;text.addEventListener('input',()=>{temporaryMemo={text:text.value,updatedAt:new Date().toISOString()};showEditedTime(temporaryMemo.updatedAt);scheduleTemporaryMemoSave();});document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!card.hidden)closeAndSave();});document.addEventListener('click',event=>{if(!card.hidden&&!card.contains(event.target)&&!toggle.contains(event.target))closeAndSave();});}
function renderAuthorMotto(){const button=$('#author-mode-button'),motto=$('#topbar-motto');setLaunchAuthor(authorName);if(button)button.textContent=authorName;if(motto)motto.textContent=authorMottos.length?authorMottos[authorMottoIndex%authorMottos.length]:'长按右上角称呼添加格言';}

let launchTypingTimer = null, launchTypedName = '', launchManualReady = false, launchManualContent = '';
function setLaunchAuthor(name) {
  const dateLine = $('#launch-date'), authorLine = $('#launch-author');
  const typewriter = $('.launch-typewriter');
  if (!dateLine || !authorLine || !typewriter) return;
  const date = new Date();
  const dateParts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).formatToParts(date).map(part => [part.type, part.value]));
  const dateText = `${dateParts.weekday}, ${dateParts.day} ${dateParts.month} ${dateParts.year}`;
  const authorText = String(name || '作者');
  const value = dateText + '|' + authorText;
  if (value === launchTypedName) return;
  launchTypedName = value;
  launchManualReady = false;
  launchManualContent = '';
  $('#launch-manual-text')?.replaceChildren();
  $('.launch-sheet')?.classList.remove('has-manual-scroll');
  $('.launch-sheet')?.style.removeProperty('transform');
  clearTimeout(launchTypingTimer);
  typewriter.classList.remove('is-returning', 'is-returning-again');
  authorLine.style.fontSize = Math.min(20, 310 / Array.from(authorText).length) + 'px';
  dateLine.textContent = '';
  authorLine.textContent = '';
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    dateLine.textContent = dateText;
    authorLine.textContent = authorText;
    typewriter.classList.add('is-returning', 'is-returning-again');
    launchManualReady = true;
    return;
  }
  function strikeKey() {
    const keys = $$('.launch-key', $('#launch-keys'));
    if (!keys.length) return;
    const key = keys[Math.floor(Math.random() * keys.length)];
    key.classList.remove('is-struck');
    void key.getBoundingClientRect();
    key.classList.add('is-struck');
    setTimeout(() => key.classList.remove('is-struck'), 170);
  }
  function typeLine(element, text, done) {
    const characters = Array.from(text);
    let index = 0;
    function strike() {
      const screen = $('#launch-screen');
      if (!screen || screen.hidden || screen.classList.contains('launch-leaving')) return;
      strikeKey();
      element.textContent = characters.slice(0, ++index).join('');
      if (index < characters.length) launchTypingTimer = setTimeout(strike, 160 + Math.random() * 110);
      else if (done) launchTypingTimer = setTimeout(done, 450);
    }
    launchTypingTimer = setTimeout(strike, 250);
  }
  // The centered masthead is already on the first line.
  launchTypingTimer = setTimeout(() => {
    typewriter.classList.add('is-returning');
    launchTypingTimer = setTimeout(() => typeLine(dateLine, dateText, () => {
      typewriter.classList.add('is-returning-again');
      launchTypingTimer = setTimeout(() => typeLine(authorLine, authorText, () => {
        launchManualReady = true;
        const screen = $('#launch-screen');
        if (!screen.hidden && !screen.classList.contains('launch-leaving') &&
            [document.body, screen].includes(document.activeElement)) {
          $('#launch-input').focus({ preventScroll: true });
        }
      }), 650);
    }), 650);
  }, 600);
}

function strikeLaunchKey(label) {
  const key = $$('.launch-key, .launch-space', $('#launch-keys')).find(node => node.dataset.key === label.toUpperCase());
  if (!key) return;
  key.classList.remove('is-struck');
  void key.getBoundingClientRect();
  key.classList.add('is-struck');
  setTimeout(() => key.classList.remove('is-struck'), 150);
}

function renderLaunchManual() {
  const group = $('#launch-manual-text');
  if (!group) return;
  const ns = 'http://www.w3.org/2000/svg';
  const probe = document.createElementNS(ns, 'text');
  group.replaceChildren(probe);
  const lines = [''];
  for (const char of Array.from(launchManualContent)) {
    if (char === '\n') { lines.push(''); continue; }
    const index = lines.length - 1;
    probe.textContent = lines[index] + char;
    if (lines[index] && probe.getComputedTextLength() > 310) lines.push(char);
    else lines[index] += char;
  }
  group.replaceChildren();
  const scroll = Math.max(0, lines.length - 5);
  lines.forEach((line, index) => {
    if (index < scroll) return;
    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', '160');
    text.setAttribute('y', String(11 + (index - scroll) * 28));
    text.textContent = line;
    group.append(text);
  });
  $('.launch-sheet').classList.toggle('has-manual-scroll', scroll > 0);
}

function writeLaunchText(text) {
  if (!launchManualReady) return;
  launchManualContent += text;
  renderLaunchManual();
}

function launchManualReturn() {
  if (!launchManualReady) return;
  const lever = $('.launch-return-lever');
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    lever.getAnimations().forEach(animation => animation.cancel());
    lever.animate([
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(-19deg)', offset: .42 },
      { transform: 'rotate(0deg)' }
    ], { duration: 340, easing: 'ease-in-out' });
  }
  writeLaunchText('\n');
}

function drawLaunchKeys() {
  const rows = ['1234567890−=', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM,./'];
  const ns = 'http://www.w3.org/2000/svg';
  const holder = $('#launch-keys');
  holder.innerHTML = '';
  function element(tag, attributes) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  }
  rows.forEach((row, rowIndex) => {
    const keys = Array.from(row), spacing = rowIndex === 0 ? 28 : 31;
    keys.forEach((label, index) => {
      const x = 310 + (index - (keys.length - 1) / 2) * spacing;
      const y = 247 + rowIndex * 31;
      const key = element('g', { class: 'launch-key', transform: `translate(${x} ${y})` });
      key.dataset.key = label;
      key.append(element('ellipse', { cx: 3, cy: 10, rx: 13, ry: 8, fill: '#111', opacity: .36 }));
      key.append(element('path', { d: 'M-4 3h8l3 15H-7z', fill: '#666', stroke: '#242424', 'stroke-width': 1.5 }));
      const cap = element('g', { class: 'launch-key-cap' });
      cap.append(element('ellipse', { cx: 0, cy: 4, rx: 12, ry: 9.5, fill: '#88877d', stroke: '#242424', 'stroke-width': 1.4 }));
      cap.append(element('ellipse', { cx: 0, cy: 0, rx: 12, ry: 9, fill: 'url(#tw-key)', stroke: '#d1c7ae', 'stroke-width': 1.2 }));
      cap.append(element('path', { d: 'M-8 -4q8-5 16 0', fill: 'none', stroke: '#fff', 'stroke-width': 1.3, opacity: .9 }));
      const text = element('text', { x: 0, y: 3.5, 'text-anchor': 'middle', fill: '#333', 'font-size': 9, 'font-family': 'Georgia,serif' });
      text.textContent = label;
      cap.append(text);
      key.append(cap);
      holder.append(key);
    });
  });
  const enterKey = element('g', { class: 'launch-key', transform: 'translate(485 340)' });
  enterKey.dataset.key = 'ENTER';
  enterKey.append(element('ellipse', { cx: 3, cy: 10, rx: 15, ry: 8, fill: '#111', opacity: .36 }));
  enterKey.append(element('path', { d: 'M-4 3h8l3 15H-7z', fill: '#666', stroke: '#242424', 'stroke-width': 1.5 }));
  const enterCap = element('g', { class: 'launch-key-cap' });
  enterCap.append(element('ellipse', { cx: 0, cy: 4, rx: 15, ry: 9.5, fill: '#88877d', stroke: '#242424', 'stroke-width': 1.4 }));
  enterCap.append(element('ellipse', { cx: 0, cy: 0, rx: 15, ry: 9, fill: 'url(#tw-key)', stroke: '#d1c7ae', 'stroke-width': 1.2 }));
  const enterLabel = element('text', { x: 0, y: 3.5, 'text-anchor': 'middle', fill: '#333', 'font-size': 12 });
  enterLabel.textContent = '↵';
  enterCap.append(enterLabel);
  enterKey.append(enterCap);
  holder.append(enterKey);
  const space = element('g', { class: 'launch-space' });
  space.dataset.key = ' ';
  space.append(element('path', { d: 'M218 372q0-5 6-5h172q6 0 6 5v7q0 5-6 5H224q-6 0-6-5z', fill: '#333', stroke: '#222', 'stroke-width': 2 }));
  space.append(element('rect', { x: 218, y: 365, width: 184, height: 13, rx: 6, fill: 'url(#tw-key)', stroke: '#d1d0cc', 'stroke-width': 1.5 }));
  holder.append(space);
}

function launchScreenEnabled(settings = dataStore.appSettings) {
  return settings?.launchScreen !== false;
}
function applyLaunchScreenPreference() {
  if (!storageReady || launchScreenEnabled()) return;
  const screen = $('#launch-screen');
  const shell = $('.app-shell');
  if (screen) {
    screen.hidden = true;
    screen.classList.remove('launch-leaving', 'launch-returning');
    screen.style.transform = '';
  }
  if (shell) shell.inert = false;
}
function bindLaunchScreen() {
  const screen = $('#launch-screen');
  const shell = $('.app-shell');
  drawLaunchKeys();
  setLaunchAuthor(authorName);
  const input = $('#launch-input');
  const focusInput = () => input.focus({ preventScroll: true });
  $('.launch-return-hit').addEventListener('pointerdown', event => {
    event.stopPropagation();
    event.preventDefault();
    if (launchManualReady) {
      launchManualReturn();
      focusInput();
    }
  });
  $('#launch-keys').addEventListener('pointerdown', event => {
    const key = event.target.closest('.launch-key, .launch-space');
    if (!key) return;
    event.stopPropagation();
    event.preventDefault();
    if (!launchManualReady) return;
    const label = key.dataset.key;
    strikeLaunchKey(label);
    if (label === 'ENTER') launchManualReturn();
    else writeLaunchText(label === '−' ? '-' : label);
    focusInput();
  });
  input.addEventListener('input', event => {
    if (event.isComposing) return;
    const value = input.value;
    if (value) {
      for (const char of Array.from(value)) strikeLaunchKey(char);
      writeLaunchText(value);
      input.value = '';
    }
  });
  input.addEventListener('compositionend', () => {
    setTimeout(() => {
      if (input.value && launchManualReady) {
        writeLaunchText(input.value);
        input.value = '';
      }
    }, 0);
  });
  let start = null, distance = 0, leaving = false;
  function enter() {
    if (leaving || !storageReady) return;
    leaving = true;
    clearTimeout(launchTypingTimer);
    go('overview');
    shell.inert = false;
    screen.classList.add('launch-leaving');
    const finish = () => { screen.hidden = true; };
    screen.addEventListener('transitionend', finish, { once: true });
    setTimeout(finish, 500);
  }
  screen.addEventListener('pointerdown', event => {
    if (leaving || !event.isPrimary) return;
    start = event.clientY;
    distance = 0;
    screen.setPointerCapture(event.pointerId);
  });
  screen.addEventListener('pointermove', event => {
    if (start === null || leaving) return;
    distance = Math.max(0, start - event.clientY);
    screen.style.transform = `translateY(-${distance}px)`;
  });
  function release() {
    if (start === null) return;
    start = null;
    if (distance >= Math.min(110, window.innerHeight * .15) && storageReady) {
      screen.style.transform = '';
      enter();
    } else {
      screen.classList.add('launch-returning');
      screen.style.transform = '';
      setTimeout(() => screen.classList.remove('launch-returning'), 350);
    }
  }
  screen.addEventListener('pointerup', release);
  screen.addEventListener('pointercancel', release);
  let wheelDistance = 0;
  screen.addEventListener('wheel', event => {
    event.preventDefault();
    wheelDistance += event.deltaY;
    if (wheelDistance > 65) enter();
  }, { passive: false });
  screen.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !launchManualReady) {
      event.preventDefault();
      return;
    }
    if (launchManualReady && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
      if (event.key === 'Enter') {
        event.preventDefault();
        strikeLaunchKey('ENTER');
        launchManualReturn();
        focusInput();
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        launchManualContent = Array.from(launchManualContent).slice(0, -1).join('');
        renderLaunchManual();
        return;
      }
      if (event.key.length === 1) {
        strikeLaunchKey(event.key);
        if (event.target !== input) {
          event.preventDefault();
          writeLaunchText(event.key);
          focusInput();
        }
        return;
      }
    }
    if (['ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); enter(); }
  });
  $('.launch-hint').addEventListener('pointerdown', event => event.stopPropagation());
  $('.launch-hint').addEventListener('click', enter);
}
function bindAuthorMotto(){const button=$('#author-mode-button'),backdrop=$('#author-settings-backdrop'),form=$('#author-settings-form'),close=()=>{backdrop.hidden=true;};let holdTimer=null,longPressed=false;const openSettings=()=>{form.elements.authorName.value=authorName;form.elements.mottos.value=authorMottos.join('\n');backdrop.hidden=false;form.elements.authorName.focus();};button.addEventListener('pointerdown',()=>{longPressed=false;clearTimeout(holdTimer);holdTimer=setTimeout(()=>{longPressed=true;openSettings();},560);});const clearHold=()=>{clearTimeout(holdTimer);holdTimer=null;};button.addEventListener('pointerup',clearHold);button.addEventListener('pointerleave',clearHold);button.addEventListener('pointercancel',()=>{clearHold();longPressed=false;});button.addEventListener('contextmenu',event=>event.preventDefault());button.addEventListener('click',event=>{if(longPressed){event.preventDefault();longPressed=false;return;}if(authorMottos.length){authorMottoIndex=(authorMottoIndex+1)%authorMottos.length;renderAuthorMotto();}});$('#author-settings-close').onclick=$('#author-settings-cancel').onclick=close;backdrop.addEventListener('click',event=>{if(event.target===backdrop)close();});form.onsubmit=async event=>{event.preventDefault();const previousName=authorName,previousMottos=authorMottos;authorName=form.elements.authorName.value.trim()||'作者';authorMottos=form.elements.mottos.value.split(/\r?\n/).map(value=>value.trim()).filter(Boolean);authorMottoIndex=0;renderAuthorMotto();try{await persistCurrentData();close();await render();toast('称呼与格言已保存');}catch{authorName=previousName;authorMottos=previousMottos;renderAuthorMotto();toast('保存失败，请检查数据文件夹后重试');}};renderAuthorMotto();}
function setup(){bindLaunchScreen();$('#submission-compose-mail').onclick=openSubmissionMail;bindManuscriptAiDialog();bindWordPreview();bindWordTemplateEditor();bindMarkdownPreview();bindTodayWriting();bindProfileTimelineControls();bindJournalEmailCopy();bindFormDrafts();bindSubmissionCalendar();bindActivityTooltip();bindAuthorMotto();if(!window.ImwriterDesktop){const favicon=document.createElement('link');favicon.rel='icon';favicon.type='image/png';favicon.href='assets/Imwriter-dmg.png';document.head.append(favicon);}if(window.ImwriterDesktop){document.body.classList.add('desktop-app');const syncFullScreen=value=>document.body.classList.toggle('desktop-fullscreen',Boolean(value));window.ImwriterDesktop.isFullScreen().then(syncFullScreen).catch(()=>{});window.ImwriterDesktop.onFullScreenChange(syncFullScreen);}const sidebarToggle=$('#toggle-sidebar');if(sidebarToggle)sidebarToggle.onclick=()=>{const collapsed=document.querySelector('.app-shell').classList.toggle('sidebar-collapsed');sidebarToggle.setAttribute('aria-expanded',String(!collapsed));sidebarToggle.setAttribute('aria-label',collapsed?'展开侧边栏':'收起侧边栏');sidebarToggle.title=collapsed?'展开侧边栏':'收起侧边栏';sidebarToggle.innerHTML=`<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="3" width="15" height="14" rx="2"/><path d="M7.5 3v14M${collapsed?'9':'13'} 7.5l2.5 2.5-2.5 2.5"/></svg>`;};const date=new Date();$('#today-label').textContent=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'short'}).format(date);$$('.nav-item').forEach(b=>b.onclick=()=>go(b.dataset.view));$('#new-submission').onclick=()=>openModal();$('#modal-close').onclick=$('#modal-cancel').onclick=()=>$('#modal-backdrop').hidden=true;$('#profile-info-close').onclick=handleProfileInfoClose;$('#profile-info-done').onclick=handleProfileInfoDone;$('#recommendation-dialog-close').onclick=$('#recommendation-dialog-done').onclick=()=>$('#recommendation-dialog-backdrop').hidden=true;document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(resolveDeleteConfirmation){resolveDeleteConfirmation(false);return;}const visible=$$('.modal-backdrop').filter(backdrop=>!backdrop.hidden);if(visible.length)visible[visible.length-1].hidden=true;});$('#recommendation-dialog-backdrop').addEventListener('click',e=>{if(e.target.id==='recommendation-dialog-backdrop')e.currentTarget.hidden=true;});$('#profile-info-backdrop').addEventListener('click',e=>{if(e.target.id==='profile-info-backdrop'){profileInfoReturnState=null;$('#profile-info-done').textContent='关闭';e.currentTarget.hidden=true;}});$('#manuscript-modal-close').onclick=$('#manuscript-modal-cancel').onclick=()=>$('#manuscript-modal-backdrop').hidden=true;$('#manuscript-modal-backdrop').addEventListener('click',e=>{if(e.target.id==='manuscript-modal-backdrop')e.currentTarget.hidden=true;});$('#manuscript-form').onsubmit=async e=>{e.preventDefault();if(editingWritingDraft){await saveWritingDraft(e.currentTarget);return;}const f=e.currentTarget,id=f.elements.id.value||uid(),existing=id?(await all('manuscripts')).find(m=>m.id===id):null;const initialChanged=Boolean(existing&&(existing.completedAt||'')!==f.elements.completedAt.value);const wordCountChanged=Boolean(existing&&String(existing.wordCount??'')!==String(f.elements.wordCount.value));if(initialChanged&&!await confirmTimelineReset())return;await put('manuscripts',{...existing,id,title:f.elements.title.value.trim(),genre:f.elements.genre.value.trim(),wordCount:f.elements.wordCount.value?Number(f.elements.wordCount.value):'',...manuscriptWordHistoryFields(existing,f.elements.wordCount.value),completedAt:f.elements.completedAt.value||'',...manuscriptFinalFields(existing,f.elements.completedAt.value,f.elements.latestFinalAt.value,initialChanged,wordCountChanged,f.elements.wordCount.value),notes:f.elements.notes.value.trim(),createdAt:existing?.createdAt||new Date().toISOString(),marked:Boolean(existing?.marked),writing:f.elements.writing.checked,writingTrackedFromCreation:existing?Boolean(existing.writingTrackedFromCreation):true,discarded:Boolean(existing?.discarded),dismissedJournalIds:existing?.dismissedJournalIds||[]});$('#manuscript-modal-backdrop').hidden=true;toast(existing?'稿件资料已更新':'稿件已添加');render();};$('#journal-modal-close').onclick=$('#journal-modal-cancel').onclick=()=>$('#journal-modal-backdrop').hidden=true;$('#journal-modal-backdrop').addEventListener('click',e=>{if(e.target.id==='journal-modal-backdrop')e.currentTarget.hidden=true;});$('#journal-form').elements.type.addEventListener('change',e=>{const isEvent=e.target.value==='event';$('#journal-section-field').hidden=isEvent;$('#submission-deadline-field').hidden=!isEvent;$('#event-time-field').hidden=!isEvent;if(isEvent)e.target.form.elements.section.value='';});$('#journal-form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,minWords=f.elements.suggestedMinWords.value,maxWords=f.elements.suggestedMaxWords.value;if(minWords!==''&&maxWords!==''&&Number(minWords)>Number(maxWords)){toast('建议最小字数不能大于建议最大字数');return;}const id=f.elements.id.value||uid(),journals=await all('journals'),existing=id?journals.find(x=>x.id===id):null,type=f.elements.type.value,name=f.elements.name.value.trim(),duplicateName=type==='publication'&&journals.some(x=>x.type==='publication'&&x.id!==existing?.id&&(x.name||'').trim().toLocaleLowerCase()===name.toLocaleLowerCase()&&(x.category||'')===f.elements.category.value&&(x.section||'').trim()===f.elements.section.value.trim());if(duplicateName){toast('已有相同名称、分类和栏目的刊物资料，不能重复添加');return;}const sortOrder=existing?.type===type?existing.sortOrder:type==='event'?await nextActivitySortOrder():undefined;await put('journals',{id,type,name,category:f.elements.category.value,section:type==='event'?'':f.elements.section.value.trim(),sortOrder,suggestedMinWords:f.elements.suggestedMinWords.value?Number(f.elements.suggestedMinWords.value):'',suggestedMaxWords:f.elements.suggestedMaxWords.value?Number(f.elements.suggestedMaxWords.value):'',archived:existing?.archived||false,marked:existing?Boolean(existing.marked):false,submissionDeadline:f.elements.type.value==='event'?f.elements.submissionDeadline.value:'',freezeDays:f.elements.freezeDays.value?Number(f.elements.freezeDays.value):'',eventDateTime:f.elements.type.value==='event'?f.elements.eventDateTime.value:'',method:f.elements.method.value,email:f.elements.email.value.trim(),mailBody:f.elements.mailBody.value,url:f.elements.url.value.trim(),notes:f.elements.notes.value.trim(),createdAt:existing?.createdAt||today()});$('#journal-modal-backdrop').hidden=true;toast(existing?'资料已更新':'资料已添加');render();};$('#modal-backdrop').addEventListener('click',e=>{if(e.target.id==='modal-backdrop')e.currentTarget.hidden=true;});const form=$('#submission-form');form.elements.manuscriptId.addEventListener('change',()=>syncManuscriptIdNote(true));form.elements.journalId.addEventListener('change',()=>{const option=form.elements.journalId.selectedOptions[0];form.elements.freezeDays.value=option.dataset.days||'';form.elements.method.value=option.dataset.method||'';syncSubmissionTargetMode();});form.elements.submittedAt.addEventListener('change',recalcDate);form.elements.freezeDays.addEventListener('input',recalcDate);$('#batch-manuscript-options').addEventListener('change',e=>{if(e.target.matches('input[type=checkbox]')){const checked=[...$('#batch-manuscript-options').querySelectorAll('input:checked')];if(checked.length)form.elements.manuscriptId.value=checked[0].value;syncManuscriptIdNote(true);}});$('#batch-target-close').onclick=$('#batch-target-cancel').onclick=()=>$('#batch-target-backdrop').hidden=true;$('#batch-target-backdrop').addEventListener('click',e=>{if(e.target.id==='batch-target-backdrop')e.currentTarget.hidden=true;});$('#batch-target-confirm').onclick=async()=>{const targetId=$('#batch-target-select').value,existingBatchId=$('#batch-existing-select').value,records=(await all('submissions')).filter(item=>selectedSubmissionIdsForBatch.includes(item.id));if(!records.length||records.some(item=>item.journalId!==targetId)){toast('只能将同一刊物或活动的投稿归为一批');return;}if(!existingBatchId&&records.length<2){toast('新建批次至少需要选择两条投稿；也可以加入已有批次');return;}const batchId=existingBatchId||uid();for(const record of records){record.batchId=batchId;await put('submissions',record);}$('#batch-target-backdrop').hidden=true;toast(existingBatchId?`已将 ${records.length} 篇稿件加入原有批次`:`已将 ${records.length} 篇稿件归为同一批`);render();};form.onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,existingId=f.elements.id.value,submittedAt=f.elements.submittedAt.value,freezeDays=f.elements.freezeDays.value?Number(f.elements.freezeDays.value):null,selectedJournal=f.elements.journalId.selectedOptions[0],targetType=selectedJournal.dataset.type==='event'?'EVENT':'FREEZE',batchMode=!existingId,selectedManuscriptIds=batchMode?[...$('#batch-manuscript-options').querySelectorAll('input:checked')].map(input=>input.value):[f.elements.manuscriptId.value];if(!selectedManuscriptIds.length){toast('请至少选择一篇稿件');return;}const unlockedAt=f.elements.unlockedAt.value||(freezeDays!=null?(()=>{const d=new Date(`${submittedAt}T00:00:00`);d.setDate(d.getDate()+freezeDays);return dateString(d)})():'');const currentData=await dataset(),previous=existingId?(editingHistoryId?currentData.submissionHistory:currentData.submissions).find(s=>s.id===existingId):null,duplicates=selectedManuscriptIds.map(id=>currentData.manuscripts.find(item=>item.id===id)).filter(manuscript=>manuscript&&currentData.submissions.some(s=>s.id!==previous?.id&&s.manuscriptId===manuscript.id&&s.journalId===selectedJournal.value&&statusOf(s)==='PENDING'&&!isHistoryRecord(s,currentData))),batchId=!previous&&selectedManuscriptIds.length>1?uid():previous?.journalId===selectedJournal.value?(previous.batchId||''):'';if(!editingHistoryId&&duplicates.length){await showSubmissionWarning(
  '已有在投记录',
  duplicates.map(item=>`「${item.title}」`).join('、')+' 已在该刊物投稿中，请更新原记录。',
  false
);return;}
if(!editingHistoryId&&(!previous||previous.journalId!==selectedJournal.value||previous.manuscriptId!==selectedManuscriptIds[0])){
  const priorRecords=[...currentData.submissions,...currentData.submissionHistory].filter(record=>
    record.id!==previous?.id&&selectedManuscriptIds.includes(record.manuscriptId)&&record.journalId===selectedJournal.value
  );
  const priorIds=new Set(priorRecords.map(record=>record.manuscriptId));
  if(priorIds.size){
    const journal=currentData.journals.find(item=>item.id===selectedJournal.value);
    const details=currentData.manuscripts.filter(item=>priorIds.has(item.id)).map(item=>{
      const lastDate=priorRecords.filter(record=>record.manuscriptId===item.id).map(record=>record.submittedAt||'').sort().at(-1);
      const days=dayDiff(lastDate,today());
      const when=days===null?'曾经':days===0?'今天':days>0?`${days} 天前`:`${Math.abs(days)} 天后`;
      return `「${item.title}」于${when}投过「${journal?.name||'该刊物'}」`;
    }).join('。\n');
    if(!await showSubmissionWarning('曾经投稿过',`${details}。\n确认继续投稿吗？`,true))return;
  }
}for(const manuscriptId of selectedManuscriptIds){const id=previous?.id||uid();await put(editingHistoryId?'submissionHistory':'submissions',{...(editingHistoryId?previous:{}),...(editingHistoryId?{manuscriptSnapshot:manuscriptId===previous?.manuscriptId?previous.manuscriptSnapshot:currentData.manuscripts.find(m=>m.id===manuscriptId),journalSnapshot:selectedJournal.value===previous?.journalId?previous.journalSnapshot:currentData.journals.find(j=>j.id===selectedJournal.value)}:{}),id,manuscriptId,journalId:selectedJournal.value,submittedAt,recordedAt:previous?.recordedAt||new Date().toISOString(),freezeDays,unlockedAt,targetType,submissionDeadlineSnapshot:targetType==='EVENT'?selectedJournal.dataset.deadline:'',eventDateTimeSnapshot:targetType==='EVENT'?selectedJournal.dataset.eventAt:'',method:f.elements.method.value,notes:f.elements.notes.value,manuscriptWordCountSnapshot:previous&&previous.submittedAt===submittedAt?(previous.manuscriptWordCountSnapshot??currentData.manuscripts.find(m=>m.id===manuscriptId)?.wordCount??''):(currentData.manuscripts.find(m=>m.id===manuscriptId)?.wordCount??''),manuscriptFinalAtSnapshot:previous&&previous.submittedAt===submittedAt?(previous.manuscriptFinalAtSnapshot??manuscriptFinalAtSubmission(currentData.manuscripts.find(m=>m.id===manuscriptId),submittedAt)):manuscriptFinalAtSubmission(currentData.manuscripts.find(m=>m.id===manuscriptId),submittedAt),status:previous?.status||'PENDING',restoredFromHistoryId:previous?.restoredFromHistoryId||'',restoredToUnlocked:Boolean(previous?.restoredToUnlocked),manuallyUnlockedAt:previous?.manuallyUnlockedAt||'',acceptedAt:previous?.acceptedAt||null,rejectedAt:previous?.rejectedAt||null,batchId});}editingHistoryId=null;$('#modal-backdrop').hidden=true;toast(selectedManuscriptIds.length>1?'同批投稿记录已保存':'投稿记录已保存');render();};$('#export-button').onclick=async()=>{const data=await dataset();const blob=new Blob([JSON.stringify({format:'manuscript-archive',version:1,exportedAt:new Date().toISOString(),...data},null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`稿笺备份-${today()}.json`;a.click();URL.revokeObjectURL(a.href);toast('备份已导出');};$('#import-button').onclick=()=>$('#import-file').click();$('#import-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{const payload=JSON.parse(await file.text());if(!payload||!Array.isArray(payload.manuscripts)||!Array.isArray(payload.journals)||!Array.isArray(payload.submissions))throw Error('格式不正确');if(!confirm('导入会用备份内容替换当前设备的全部数据。继续吗？'))return;await replaceLocalData(payload);await writeFileData(await dataset());toast('备份已导入并保存到所选文件夹');render();}catch(err){toast('无法导入备份，请检查文件格式和文件夹授权');}finally{e.target.value='';}};window.addEventListener('hashchange',()=>{const v=location.hash.slice(1);if(views[v]){currentView=v;restoreJournalRouteState();render();}});}
(async()=>{try{bindStorageControls();if(!window.ImwriterDesktop)db=await openSettingsDB();setup();bindTemporaryMemo();const v=location.hash.slice(1);if(views[v])currentView=v;restoreJournalRouteState();await bootStorage();setInterval(()=>checkReminders(),30000);window.addEventListener('focus',()=>checkReminders());}catch(e){console.error(e);showStorageError('无法读取本地数据，请重新选择数据文件夹后重试。');$('#storage-gate').hidden=false;}})();

function bindSubmissionCalendar() {
  const trigger = $('#today-label');
  const calendar = $('#submission-calendar-backdrop');
  const dayDialog = $('#calendar-day-backdrop');
  let month = new Date();
  let selectedDay = '';
  let records = [];
  let writingDays = new Map();

  function setCalendarOpen(open) {
    calendar.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) trigger.focus();
  }

  function drawCalendar() {
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const first = new Date(year, monthIndex, 1);
    const offset = (first.getDay() + 6) % 7;
    const days = new Date(year, monthIndex + 1, 0).getDate();
    const submittedDays = new Set(records.map(record => String(record.submittedAt || '').slice(0, 10)));
    $('#calendar-month').textContent = `${year}年 ${monthIndex + 1}月`;
    const weekdays = ['一', '二', '三', '四', '五', '六', '日']
      .map(label => `<span class="calendar-weekday">${label}</span>`).join('');
    const blanks = '<span aria-hidden="true"></span>'.repeat(offset);
    const dates = Array.from({ length: days }, (_, index) => {
      const date = dateString(new Date(year, monthIndex, index + 1));
      const hasSubmissions = submittedDays.has(date);
      const hasWriting = writingDays.has(date);
      return `<button type="button" class="calendar-date${date === today() ? ' is-today' : ''}" data-calendar-date="${date}" aria-label="${date}${hasSubmissions ? '，有投稿' : ''}${hasWriting ? '，有写作' : ''}"${date === today() ? ' aria-current="date"' : ''}>
        <span>${index + 1}</span><span class="calendar-dots" aria-hidden="true">${hasSubmissions ? '<i class="submission-dot"></i>' : ''}${hasWriting ? '<i class="writing-dot"></i>' : ''}</span>
      </button>`;
    }).join('');
    $('#calendar-grid').innerHTML = weekdays + blanks + dates;
  }

  async function showDay(date) {
    selectedDay = date;
    const data = await dataset();
    records = data.submissions;
    writingDays = writingActivityByDay(data.writingDrafts || []);
    const matches = records.filter(record => String(record.submittedAt || '').slice(0, 10) === date)
      .sort(compareSubmissionNewest);
    const [year, monthNumber, day] = date.split('-').map(Number);
    $('#calendar-day-title').textContent = `${year}年${monthNumber}月${day}日记录`;
    const content = $('#calendar-day-content');
    const writing = [...(writingDays.get(date) || [])].sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt));
    const submissionCards = matches.map(record => {
      const { manuscript, journal } = lookup(data, record);
      const status = statusOf(record);
      return `<article class="calendar-submission-card"><div class="calendar-card-heading"><strong>${esc(manuscript?.title || '未命名稿件')}</strong><span class="pill ${statusClass(status)}">${statusName(status)}</span></div><p>${profileDisplayNameMarkup(journal)}</p>${record.notes ? `<small>${esc(record.notes)}</small>` : ''}<button type="button" class="mini-button" data-calendar-edit="${esc(record.id)}">查看并编辑</button></article>`;
    }).join('');
    const writingCards = writing.map(entry => `<article class="calendar-submission-card">
      <div class="calendar-card-heading"><strong>${esc(entry.manuscript.title)}</strong>${writingDeltaMarkup(entry.change)}</div>
      <p>${formatManuscriptWordCount(entry.previous)} 改为 ${formatManuscriptWordCount(entry.value)}</p>
    </article>`).join('');
    content.innerHTML = (submissionCards ? `<h3>投稿记录</h3>${submissionCards}` : '') +
      (writingCards ? `<h3>写作记录</h3>${writingCards}` : '') ||
      '<div class="calendar-empty">这一天还没有写作或投稿记录。</div>';
    calendar.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    dayDialog.hidden = false;
    $('#calendar-day-close').focus();
  }

  function backToCalendar() {
    dayDialog.hidden = true;
    setCalendarOpen(true);
    drawCalendar();
    $(`[data-calendar-date="${selectedDay}"]`)?.focus();
  }

  trigger.addEventListener('click', async () => {
    const data = await dataset();
    records = data.submissions;
    writingDays = writingActivityByDay(data.writingDrafts || []);
    month = new Date();
    drawCalendar();
    setCalendarOpen(true);
    $('#calendar-prev').focus();
  });
  $('#calendar-prev').onclick = () => {
    month = new Date(month.getFullYear(), month.getMonth() - 1, 1);
    drawCalendar();
  };
  $('#calendar-next').onclick = () => {
    month = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    drawCalendar();
  };
  $('#calendar-today').onclick = () => { month = new Date(); drawCalendar(); };
  $('#calendar-grid').addEventListener('click', event => {
    const date = event.target.closest('[data-calendar-date]');
    if (date) showDay(date.dataset.calendarDate);
  });
  $('#calendar-close').onclick = () => setCalendarOpen(false);
  calendar.addEventListener('click', event => { if (event.target === calendar) setCalendarOpen(false); });
  $('#calendar-day-close').onclick = () => { dayDialog.hidden = true; trigger.focus(); };
  $('#calendar-day-back').onclick = backToCalendar;
  dayDialog.addEventListener('click', event => {
    if (event.target === dayDialog) { dayDialog.hidden = true; trigger.focus(); }
    const edit = event.target.closest('[data-calendar-edit]');
    if (edit) { dayDialog.hidden = true; openModal(edit.dataset.calendarEdit); }
  });
  $('#calendar-day-add').onclick = () => {
    dayDialog.hidden = true;
    openModal(null, { submittedAt: selectedDay });
  };
}

function statisticsCalendarMarkup(submissions,writingDrafts=[]) {
  const now = new Date();
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  if (!statisticsCalendarMonth || statisticsCalendarMonth > currentMonth) statisticsCalendarMonth = currentMonth;
  const year = statisticsCalendarMonth.getFullYear();
  const month = statisticsCalendarMonth.getMonth();
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const submittedDays = new Set(submissions.map(record => String(record.submittedAt || '').slice(0, 10)));
  const writingDays = writingActivityByDay(writingDrafts);
  const weekdays = ['一', '二', '三', '四', '五', '六', '日']
    .map(label => `<span class="calendar-weekday">${label}</span>`).join('');
  const blanks = '<span aria-hidden="true"></span>'.repeat(offset);
  const dates = Array.from({ length: days }, (_, index) => {
    const date = dateString(new Date(year, month, index + 1));
    const submitted = date <= today() && submittedDays.has(date);
    const written = date <= today() && writingDays.has(date);
    const available = submitted || written;
    const description = [submitted ? '有投稿' : '', written ? '有写作' : ''].filter(Boolean).join('，');
    return `<button type="button" class="calendar-date${date === today() ? ' is-today' : ''}" data-stat-calendar-date="${date}" aria-label="${date}，${description || '无记录'}"${available ? '' : ' disabled'}${date === today() ? ' aria-current="date"' : ''}>
      <span>${index + 1}</span><span class="calendar-dots" aria-hidden="true">${submitted ? '<i class="submission-dot"></i>' : ''}${written ? '<i class="writing-dot"></i>' : ''}</span>
    </button>`;
  }).join('');
  return `<section class="panel statistics-calendar"><h2>投稿与写作日历</h2>
    <div class="submission-calendar-nav">
      <button type="button" class="mini-button" data-stat-calendar-step="-1" aria-label="上个月">‹</button>
      <strong aria-live="polite">${year}年 ${month + 1}月</strong>
      <button type="button" class="mini-button" data-stat-calendar-step="1" aria-label="下个月"${statisticsCalendarMonth >= currentMonth ? ' disabled' : ''}>›</button>
    </div>
    <div class="submission-calendar-grid">${weekdays}${blanks}${dates}</div>
    <div class="submission-calendar-footer statistics-calendar-legend"><span><i class="submission-dot"></i> 有投稿</span><span><i class="writing-dot"></i> 有写作</span></div>
  </section>`;
}

function bindStatisticsCalendar(data) {
  const calendar = $('.statistics-calendar');
  if (!calendar) return;
  calendar.onclick = event => {
    const step = event.target.closest('[data-stat-calendar-step]');
    if (step && !step.disabled) {
      const now = new Date();
      const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      const next = new Date(statisticsCalendarMonth.getFullYear(), statisticsCalendarMonth.getMonth() + Number(step.dataset.statCalendarStep), 1);
      if (next > currentMonth) return;
      statisticsCalendarMonth = next;
      calendar.outerHTML = statisticsCalendarMarkup(data.submissions,data.writingDrafts||[]);
      bindStatisticsCalendar(data);
      $('.statistics-calendar [data-stat-calendar-step="' + step.dataset.statCalendarStep + '"]:not(:disabled)')?.focus();
      return;
    }
    const day = event.target.closest('[data-stat-calendar-date]');
    if (day && !day.disabled) showStatisticsDay(day.dataset.statCalendarDate,data);
  };
}

function isCollectingSubmission(record, journal) {
  if (record.targetType !== 'EVENT' || statusOf(record) !== 'PENDING') return false;
  const deadline = journal?.submissionDeadline || record.submissionDeadlineSnapshot;
  return Boolean(deadline && new Date(deadline).getTime() > Date.now());
}

function bindFormDrafts() {
  const drafts = new Map();
  const forms = [
    ['#modal-backdrop', '#submission-form'],
    ['#journal-modal-backdrop', '#journal-form'],
    ['#manuscript-modal-backdrop', '#manuscript-form'],
    ['#author-settings-backdrop', '#author-settings-form']
  ];
  function key(form) {
    return form.id + ':' + (form.id === 'manuscript-form' && editingWritingDraft ? 'writing:' : '') + (form.elements.id?.value || 'new');
  }
  function snapshot(form) {
    return [...form.elements].filter(field => field.name && field.type !== 'submit' && field.type !== 'button')
      .map(field => ({ name: field.name, value: field.value, checked: field.checked, type: field.type }));
  }
  function restore(form, fields) {
    for (const saved of fields) {
      const candidates = [...form.elements].filter(field => field.name === saved.name);
      for (const field of candidates) {
        if (field.type === 'checkbox' || field.type === 'radio') {
          if (field.value === saved.value) field.checked = saved.checked;
        } else {
          field.value = saved.value;
        }
      }
    }
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const visible = $$('.modal-backdrop').filter(backdrop => !backdrop.hidden);
    const top = visible[visible.length - 1];
    const match = forms.find(([backdrop]) => $(backdrop) === top);
    if (!match) return;
    const form = $(match[1]);
    drafts.set(key(form), snapshot(form));
  }, true);
  for (const [backdropSelector, formSelector] of forms) {
    const backdrop = $(backdropSelector);
    const form = $(formSelector);
    if (!backdrop || !form) continue;
    new MutationObserver(() => {
      if (backdrop.hidden) return;
      const draftKey = key(form);
      const draft = drafts.get(draftKey);
      if (!draft) return;
      restore(form, draft);
      drafts.delete(draftKey);
      if (form.id === 'submission-form') {
        $('#journal-search').value = form.elements.journalId.selectedOptions[0]?.textContent || '';
        const savedTargetDate = form.elements.unlockedAt.value;
        syncSubmissionTargetMode();
        form.elements.unlockedAt.value = savedTargetDate;
      }
      if (form.id === 'journal-form') {
        const isEvent = form.elements.type.value === 'event';
        $('#journal-section-field').hidden = isEvent;
        $('#submission-deadline-field').hidden = !isEvent;
        $('#event-time-field').hidden = !isEvent;
      }
    }).observe(backdrop, { attributes: true, attributeFilter: ['hidden'] });
  }
}

function journalTagIcon() {
  return '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h8l6 6-7 7-7-7z"/><circle cx="7" cy="8" r="1.2"/></svg>';
}

function journalFlagMarkup(marked) {
  return marked ? '<svg class="journal-flag" viewBox="0 0 20 20" role="img" aria-label="已标记"><path d="M4 3v15" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 3h12v10H5z" fill="currentColor"/></svg>' : '';
}

function journalCategoryControls(journal, index, total, name) {
  return `<span class="card-order-controls"><button type="button" class="journal-mark-button" data-mark-journal="${esc(journal.id)}" aria-label="标记刊物" aria-pressed="${Boolean(journal.marked)}">${journalTagIcon()}</button>${total > 1 ? `<button type="button" data-pub-order="${esc(journal.id)}" data-direction="-1" aria-label="上移 ${esc(name)}" ${index === 0 ? 'disabled' : ''}>↑</button><button type="button" data-pub-order="${esc(journal.id)}" data-direction="1" aria-label="下移 ${esc(name)}" ${index === total - 1 ? 'disabled' : ''}>↓</button>` : ''}</span>`;
}

async function toggleJournalMark(id, wholeJournal = false) {
  const journals = await all('journals');
  const journal = journals.find(item => item.id === id);
  if (!journal) return;
  const targets = wholeJournal
    ? journals.filter(item => item.type === 'publication' && item.name.trim().toLocaleLowerCase() === journal.name.trim().toLocaleLowerCase())
    : [journal];
  const marked = !targets.some(item => item.marked);
  await putMany('journals', targets.map(item => ({ ...item, marked })));
  toast(marked ? (journal.type === 'event' ? '活动已标记' : '刊物已标记') : '已取消标记');
  render();
}

async function copyJournalText(text) {
  if (!String(text || '').trim()) { toast('请先填写内容'); return; }
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); copied = true; }
  } catch {}
  if (!copied) {
    const input = document.createElement('textarea');
    input.value = text;
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    try { copied = document.execCommand('copy'); } catch {}
    input.remove();
  }
  toast(copied ? '已复制到剪切板' : '复制失败，请手动复制');
}

function bindJournalEmailCopy() {
  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-copy-email], [data-copy-journal-body]');
    if (!button) return;
    if (button.hasAttribute('data-copy-email')) copyJournalText(button.dataset.copyEmail);
    else {
      const journal = (await all('journals')).find(item => item.id === button.dataset.copyJournalBody);
      copyJournalText(journal?.mailBody);
    }
  });
}

function openSubmissionMail() {
  window.open('https://mail.qq.com/', '_blank', 'noopener,noreferrer');
}

let eventMasonryObserver = null;
let eventMasonryFrame = 0;

function bindEventMasonry() {
  eventMasonryObserver?.disconnect();
  cancelAnimationFrame(eventMasonryFrame);
  const grids = [...document.querySelectorAll('.event-section .journal-grid, #manuscript-cards, #writing-cards, #writing-completed-cards')];
  const arrange = () => {
    for (const grid of grids) {
      if (!grid.isConnected || !grid.clientWidth) continue;
      const cards = [...grid.querySelectorAll(':scope > .activity-card, :scope > .manuscript-card')];
      if (!cards.length) continue;
      const gap = 13;
      const columns = Math.max(1, Math.floor((grid.clientWidth + gap) / (280 + gap)));
      grid.classList.add('is-masonry');
      grid.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
      const heights = Array(columns).fill(0);
      const keepColumns = grid.dataset.masonryColumns === String(columns);
      grid.dataset.masonryColumns = String(columns);
      for (const card of cards) {
        const savedColumn = Number(card.dataset.masonryColumn);
        const column = keepColumns && card.dataset.masonryColumn !== undefined && savedColumn < columns
          ? savedColumn : heights.indexOf(Math.min(...heights));
        card.dataset.masonryColumn = String(column);
        const height = Math.ceil(card.getBoundingClientRect().height);
        card.style.gridColumn = String(column + 1);
        card.style.gridRow = `${heights[column] + 1} / span ${height + gap}`;
        heights[column] += height + gap;
      }
    }
  };
  const schedule = () => {
    cancelAnimationFrame(eventMasonryFrame);
    eventMasonryFrame = requestAnimationFrame(arrange);
  };
  if ('ResizeObserver' in window) {
    eventMasonryObserver = new ResizeObserver(schedule);
    for (const grid of grids) {
      eventMasonryObserver.observe(grid);
      grid.querySelectorAll(':scope > .activity-card, :scope > .manuscript-card').forEach(card => eventMasonryObserver.observe(card));
    }
  }
  schedule();
}

function isCurrentUnlocked(record, data) {
  if (!['UNLOCKED', 'REJECTED'].includes(statusOf(record))) return false;
  if (record.restoredToUnlocked) return true;
  const index = data.submissions.findIndex(item => item.id === record.id);
  return !data.submissions.some((other, otherIndex) => {
    if (other.manuscriptId !== record.manuscriptId || other.id === record.id) return false;
    if (!['PENDING', 'ACCEPTED'].includes(statusOf(other)) || isHistoryRecord(other, data)) return false;
    const dateOrder = (other.submittedAt || '').localeCompare(record.submittedAt || '');
    if (dateOrder !== 0) return dateOrder > 0;
    const createdOrder = (other.recordedAt || '').localeCompare(record.recordedAt || '');
    return createdOrder ? createdOrder > 0 : otherIndex > index;
  });
}

async function toggleDiscardedManuscript(id) {
  const manuscripts = await all('manuscripts');
  const manuscript = manuscripts.find(item => item.id === id);
  if (!manuscript) return;
  manuscript.discarded = !manuscript.discarded;
  await put('manuscripts', manuscript);
  toast(manuscript.discarded ? '已设为废稿' : '稿件已恢复');
  render();
}


function unlockedElapsedDays(record) {
  const date = record.manuallyUnlockedAt || (record.status === 'REJECTED' ? record.rejectedAt : record.unlockedAt);
  return Math.max(0, dayDiff(String(date || '').slice(0, 10), today()) || 0);
}

function manuscriptFinalFields(existing, initialDate, enteredFinalDate, reset = false, wordCountChanged = false, enteredCount = '') {
  const wordChange = wordCountChanged ? {
    previous: existing?.wordCount ?? '',
    value: enteredCount === '' ? '' : Number(enteredCount)
  } : null;
  if (reset) {
    const finalHistory = Array.isArray(existing?.finalHistory) ? [...existing.finalHistory] : [];
    finalHistory.push({
      date: initialDate || '',
      previousDate: existing?.completedAt || '',
      type: 'initial',
      ...(wordChange ? { wordChange } : {}),
      recordedAt: new Date().toISOString()
    });
    return { latestFinalAt: initialDate || '', finalHistory };
  }
  const previousFinal = existing?.latestFinalAt || existing?.completedAt || '';
  const enteredDate = enteredFinalDate || initialDate || '';
  const latestFinalAt = wordCountChanged && enteredDate === previousFinal ? today() : enteredDate;
  const finalHistory = Array.isArray(existing?.finalHistory) ? [...existing.finalHistory] : [];
  if (wordCountChanged || (latestFinalAt && latestFinalAt !== (existing ? previousFinal : initialDate))) {
    finalHistory.push({ date: latestFinalAt, ...(wordChange ? { wordChange } : {}), recordedAt: new Date().toISOString() });
  }
  return { latestFinalAt, finalHistory };
}

async function showManuscriptFinalTimeline(id) {
  const manuscript = (await all('manuscripts')).find(item => item.id === id);
  if (!manuscript) return;
  const formatDate = date => date ? fmt(String(date).slice(0, 10), { year: 'numeric', month: '2-digit', day: '2-digit' }) : '未填写';
  const history = Array.isArray(manuscript.finalHistory) ? [...manuscript.finalHistory] : [];
  const latest = manuscript.latestFinalAt || manuscript.completedAt || '';
  const firstInitialChange = history.find(entry => entry.type === 'initial');
  const initialDate = firstInitialChange ? firstInitialChange.previousDate : manuscript.completedAt;
  let finalNumber = 0;
  const wordHistory = Array.isArray(manuscript.wordCountHistory) ? manuscript.wordCountHistory : [];
  for (const wordEntry of wordHistory) {
    const wordTime = Date.parse(wordEntry.recordedAt || '');
    const matching = history.find(entry => {
      const finalTime = Date.parse(entry.recordedAt || '');
      return Number.isFinite(wordTime) && Number.isFinite(finalTime) && Math.abs(wordTime - finalTime) < 1000;
    });
    const wordChange = { previous: wordEntry.previous, value: wordEntry.value };
    if (matching) matching.wordChange = matching.wordChange || wordChange;
    else history.push({
      date: Number.isFinite(wordTime) ? dateString(new Date(wordTime)) : '',
      recordedAt: wordEntry.recordedAt,
      wordChange
    });
  }
  history.sort((a, b) => (Date.parse(a.recordedAt || '') || 0) - (Date.parse(b.recordedAt || '') || 0));
  if (latest && latest !== manuscript.completedAt && history.at(-1)?.date !== latest) history.push({ date: latest });
  const finalEntries = history.map(entry => {
    finalNumber++;
    return {
      ...entry,
      label: entry.type === 'initial' ? `初稿时间修改 · 定稿第 ${finalNumber} 次` : `定稿第 ${finalNumber} 次`
    };
  });
  const changes = finalEntries.map((entry, index) => ({ ...entry, order: index }))
    .sort((a, b) => {
      const aTime = Date.parse(a.recordedAt || '') || 0;
      const bTime = Date.parse(b.recordedAt || '') || 0;
      return aTime - bTime || a.order - b.order;
    });
  const entries = [{ date: initialDate, label: '初稿' }, ...changes].reverse();
  $('#manuscript-timeline-title').textContent = `${manuscript.title} · 定稿时间轴`;
  $('#manuscript-timeline-content').innerHTML = `<div class="manuscript-timeline">${entries.map((entry, index) => {
    const recorded = entry.recordedAt ? new Date(entry.recordedAt) : null;
    const recordedText = recorded && !Number.isNaN(recorded.getTime())
      ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(recorded) : '';
    const detail = `<span>${esc(formatDate(entry.date))}</span>${entry.wordChange
      ? `<small>字数从 ${formatManuscriptWordCount(entry.wordChange.previous)} 改为 ${formatManuscriptWordCount(entry.wordChange.value)}</small>` : ''}`;
    return `<div class="timeline-entry"><strong>${esc(entry.label)}${index === 0 ? ' · 最新' : ''}</strong>${detail}${entry.type === 'initial' ? `<small>原初稿时间 ${esc(formatDate(entry.previousDate))}</small>` : ''}${recordedText ? `<small>修改记录于 ${esc(recordedText)}</small>` : ''}</div>`;
  }).join('')}</div>`;
  openManuscriptTimelineDialog();
}

function confirmTimelineReset() {
  const backdrop = $('#reset-timeline-backdrop');
  return new Promise(resolve => {
    const finish = confirmed => {
      backdrop.hidden = true;
      document.removeEventListener('keydown', onKey, true);
      $('#reset-timeline-confirm').onclick = null;
      $('#reset-timeline-cancel').onclick = null;
      backdrop.onclick = null;
      resolve(confirmed);
    };
    const onKey = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finish(false);
    };
    $('#reset-timeline-confirm').onclick = () => finish(true);
    $('#reset-timeline-cancel').onclick = () => finish(false);
    backdrop.onclick = event => { if (event.target === backdrop) finish(false); };
    document.addEventListener('keydown', onKey, true);
    backdrop.hidden = false;
    $('#reset-timeline-cancel').focus();
  });
}

function manuscriptFinalAtSubmission(manuscript, submittedAt) {
  if (!manuscript) return '';
  const history = Array.isArray(manuscript.finalHistory) ? manuscript.finalHistory : [];
  if (!history.length) return manuscript.latestFinalAt || manuscript.completedAt || '';
  const firstInitialChange = history.find(entry => entry.type === 'initial');
  let date = firstInitialChange ? firstInitialChange.previousDate : manuscript.completedAt;
  const cutoff = String(submittedAt || '').slice(0, 10);
  for (const entry of history) {
    const recordedDay = String(entry.recordedAt || '').slice(0, 10);
    if (!cutoff || !recordedDay || recordedDay <= cutoff) date = entry.date;
  }
  return date || '';
}

function submissionFinalDate(record, manuscript) {
  if (!record) return manuscript?.latestFinalAt || manuscript?.completedAt || '';
  return record.manuscriptFinalAtSnapshot ?? manuscriptFinalAtSubmission(manuscript, record.submittedAt);
}

function submissionWordCount(record, manuscript) {
  return record?.manuscriptWordCountSnapshot ?? manuscript?.wordCount ?? '';
}

function formatManuscriptWordCount(value) {
  if (value === '' || value == null || !Number.isFinite(Number(value))) return '未填写';
  return `${Number(value).toLocaleString('zh-CN')} 字`;
}

let timelineReturnFocus = null;

function openManuscriptTimelineDialog() {
  timelineReturnFocus = document.activeElement;
  $('#manuscript-timeline-backdrop').hidden = false;
  $('#manuscript-timeline-close').focus();
}

function bindProfileTimelineControls() {
  const button = $('#profile-timeline-button');
  const backdrop = $('#manuscript-timeline-backdrop');
  const close = () => {
    backdrop.hidden = true;
    timelineReturnFocus?.focus();
    timelineReturnFocus = null;
  };
  button.onclick = () => {
    if (button.dataset.manuscriptId) showManuscriptFinalTimeline(button.dataset.manuscriptId);
  };
  $('#manuscript-timeline-close').onclick = close;
  $('#manuscript-timeline-done').onclick = close;
  backdrop.onclick = event => { if (event.target === backdrop) close(); };
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !backdrop.hidden) {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  }, true);
  new MutationObserver(() => {
    button.hidden = $('#profile-info-eyebrow').textContent !== 'MANUSCRIPT DETAILS · SUBMISSION HISTORY' || !button.dataset.manuscriptId;
  }).observe($('#profile-info-eyebrow'), { childList: true, characterData: true, subtree: true });
}

function manuscriptWordHistoryFields(existing, enteredCount) {
  const value = enteredCount === '' ? '' : Number(enteredCount);
  const previous = existing?.wordCount ?? '';
  const history = Array.isArray(existing?.wordCountHistory) ? [...existing.wordCountHistory] : [];
  return {
    initialWordCount: existing?.initialWordCount ?? (existing ? previous : value),
    wordCountHistory: history
  };
}

async function toggleManuscriptMark(id) {
  const manuscript = (await all('manuscripts')).find(item => item.id === id);
  if (!manuscript) return;
  manuscript.marked = !manuscript.marked;
  await put('manuscripts', manuscript);
  const button = $$('[data-mark-manuscript]').find(item => item.dataset.markManuscript === id);
  if (button) {
    button.setAttribute('aria-pressed', String(manuscript.marked));
    const title = button.closest('.card-top')?.querySelector('h3');
    if (title) {
      title.querySelector('.journal-flag')?.remove();
      if (manuscript.marked) title.querySelector('.manuscript-type-badge')?.insertAdjacentHTML('beforebegin', journalFlagMarkup(true));
    }
  }
  toast(manuscript.marked ? '稿件已标记' : '已取消标记');
}

function renderUnlockedGroups(rows, data) {
  const groups = new Map();
  for (const record of rows) {
    if (!groups.has(record.manuscriptId)) groups.set(record.manuscriptId, []);
    groups.get(record.manuscriptId).push(record);
  }
  const body = [...groups.entries()].map(([id, records]) => {
    const journalCount = new Set(records.map(item => item.journalId)).size;
    if (journalCount === 1) return submissionTableRow(records[0], data);
    const manuscript = data.manuscripts.find(item => item.id === id);
    const elapsedDays = Math.min(...records.map(unlockedElapsedDays));
    return `<tr>
      <td class="primary-cell"><button type="button" class="record-detail-link" data-manuscript-info="${esc(id)}" data-submission-context="${esc(records[0].id)}">${esc(manuscript?.title || '未命名')}</button></td>
      <td><button type="button" class="record-detail-link" data-unlocked-group="${esc(id)}">${journalCount} 个刊物</button></td>
      <td>多次投稿</td><td>—</td><td>—</td>
      <td><span class="pill unlocked">已解冻·${elapsedDays}天</span></td>
      <td><div class="table-actions"><button type="button" data-repost="${esc(id)}">投稿</button><button type="button" data-unlocked-group="${esc(id)}">查看</button><button type="button" data-unlocked-group-delete="${esc(id)}">删除</button></div></td>
    </tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>稿件</th><th>刊物</th><th>投稿日期</th><th>征稿截止时间</th><th>解冻/公布时间</th><th>状态 / 时间</th><th>操作</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

async function deleteUnlockedGroup(id) {
  const data = await dataset();
  const records = data.submissions.filter(item => item.manuscriptId === id && isCurrentUnlocked(item, data));
  if (!records.length) { toast('没有可删除的已解冻记录'); return; }
  const title = data.manuscripts.find(item => item.id === id)?.title || '未命名稿件';
  const confirmed = await confirmDeletion({
    heading: '确认删除已解冻记录',
    copy: `将删除《${title}》当前的 ${records.length} 条已解冻记录。投稿历史会保留。`,
    confirmOnly: true
  });
  if (!confirmed || !await removeLiveSubmissions(records.map(item => item.id))) return;
  toast('已解冻记录已删除');
  await render();
}

async function showUnlockedGroup(id) {
  const data = await dataset();
  const manuscript = data.manuscripts.find(item => item.id === id);
  const records = data.submissions.filter(item => item.manuscriptId === id && isCurrentUnlocked(item, data)).sort(compareSubmissionNewest);
  $('#profile-info-title').textContent = `${manuscript?.title || '稿件'} · 已解冻刊物`;
  $('#profile-info-eyebrow').textContent = 'UNLOCKED SUBMISSIONS';
  const content = $('#profile-info-content');
  content.innerHTML = `<div class="profile-info-grid">${records.map(record => {
    const journal = data.journals.find(item => item.id === record.journalId);
    return `<article class="manuscript-history-entry">
      <strong>${profileDisplayNameMarkup(journal)}</strong>
      <small>投稿于 ${esc(fmt(record.submittedAt, { year: 'numeric', month: '2-digit', day: '2-digit' }))}</small>
      <small>${record.status === 'REJECTED' ? '退稿于' : '解冻于'} ${esc(fmt((record.status === 'REJECTED' ? record.rejectedAt : record.manuallyUnlockedAt || record.unlockedAt) || '', { year: 'numeric', month: '2-digit', day: '2-digit' }))}</small>
      <div class="calendar-card-actions"><button type="button" class="mini-button danger" data-unlocked-delete="${esc(record.id)}">删除</button></div>
    </article>`;
  }).join('')}</div>`;
  $$('[data-unlocked-delete]', content).forEach(button => {
    button.onclick = async () => {
      if (!await deleteSubmission(button.dataset.unlockedDelete)) return;
      const refreshed = await dataset();
      if (refreshed.submissions.some(item => item.manuscriptId === id && isCurrentUnlocked(item, refreshed))) {
        await showUnlockedGroup(id);
      } else {
        handleProfileInfoClose();
      }
    };
  });
  $('#profile-info-backdrop').hidden = false;
}

function syncSubmissionHistory() {
  const store = dataStore;
  if (!Array.isArray(store.submissionHistory)) store.submissionHistory = [];
  if (!Array.isArray(store.historyExcludedIds)) store.historyExcludedIds = [];
  const known = new Set([...store.submissionHistory.map(item => item.id), ...store.historyExcludedIds]);
  for (const record of store.submissions) {
    if (known.has(record.id) || record.restoredFromHistoryId) continue;
    const status = statusOf(record);
    if (status !== 'UNLOCKED' && !isHistoryRecord(record, store)) continue;
    const manuscript = store.manuscripts.find(item => item.id === record.manuscriptId);
    const journal = store.journals.find(item => item.id === record.journalId);
    store.submissionHistory.push({
      ...cloneData(record),
      status: status === 'UNLOCKED' ? 'UNLOCKED' : record.status,
      manuscriptSnapshot: manuscript ? cloneData(manuscript) : null,
      journalSnapshot: journal ? cloneData(journal) : null,
      archivedAt: new Date().toISOString()
    });
    known.add(record.id);
    historyNeedsSave = true;
  }
}

function makeHistoryViewData(data) {
  const submissions = data.submissionHistory || [];
  const manuscripts = [...data.manuscripts];
  const journals = [...data.journals];
  for (const record of submissions) {
    if (record.manuscriptSnapshot && !manuscripts.some(item => item.id === record.manuscriptId)) manuscripts.push(record.manuscriptSnapshot);
    if (record.journalSnapshot && !journals.some(item => item.id === record.journalId)) journals.push(record.journalSnapshot);
  }
  return { ...data, manuscripts, journals, submissions, isHistoryView: true };
}

async function editSubmissionHistory(id) {
  const data = await dataset();
  const record = data.submissionHistory.find(item => item.id === id);
  if (!record) return;
  await openModal(null, { historyRecord: record });
}

async function deleteSubmissionHistory(id) {
  const data = await dataset();
  const record = data.submissionHistory.find(item => item.id === id);
  if (!record) return false;
  const confirmed = await confirmDeletion({
    heading: '确认删除历史记录',
    copy: `将删除「${record.manuscriptSnapshot?.title || '未命名稿件'}」的这条投稿历史。请输入「确认」两个字以继续：`,
    hint: '确认', expected: '确认'
  });
  if (!confirmed) return false;
  if (!dataStore.historyExcludedIds.includes(id)) dataStore.historyExcludedIds.push(id);
  await remove('submissionHistory', id);
  toast('历史记录已删除');
  render();
  return true;
}

async function restoreHistoryToUnlocked(id) {
  const data = await dataset();
  const historyRecord = data.submissionHistory.find(item => item.id === id);
  if (!historyRecord) return;
  if (!data.manuscripts.some(item => item.id === historyRecord.manuscriptId) && historyRecord.manuscriptSnapshot) {
    await put('manuscripts', historyRecord.manuscriptSnapshot);
  }
  if (!data.journals.some(item => item.id === historyRecord.journalId) && historyRecord.journalSnapshot) {
    await put('journals', historyRecord.journalSnapshot);
  }
  if (!historyRecord.manuscriptSnapshot || !historyRecord.journalSnapshot) {
    const current = await dataset();
    if (!current.manuscripts.some(item => item.id === historyRecord.manuscriptId) ||
        !current.journals.some(item => item.id === historyRecord.journalId)) {
      toast('缺少原稿件或刊物资料，无法放回已解冻');
      return;
    }
  }
  const live = data.submissions.find(item => item.id === id);
  const reuse = live && ['UNLOCKED', 'REJECTED', 'WITHDRAWN'].includes(statusOf(live));
  const { manuscriptSnapshot, journalSnapshot, archivedAt, ...record } = historyRecord;
  await put('submissions', {
    ...record,
    id: reuse ? live.id : uid(),
    status: 'UNLOCKED',
    manuallyUnlockedAt: today(),
    restoredFromHistoryId: id,
    restoredToUnlocked: true,
    batchId: ''
  });
  toast('已放回已解冻');
  render();
}

function showSubmissionWarning(title, message, allowContinue) {
  const backdrop = $('#submission-warning-backdrop');
  const confirmButton = $('#submission-warning-confirm');
  const cancelButton = $('#submission-warning-cancel');
  $('#submission-warning-title').textContent = title;
  $('#submission-warning-message').textContent = message;
  confirmButton.hidden = !allowContinue;
  cancelButton.textContent = allowContinue ? '取消' : '知道了';
  return new Promise(resolve => {
    const finish = result => {
      backdrop.hidden = true;
      document.removeEventListener('keydown', onKey, true);
      confirmButton.onclick = null;
      cancelButton.onclick = null;
      backdrop.onclick = null;
      resolve(result);
    };
    const onKey = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      finish(false);
    };
    confirmButton.onclick = () => finish(true);
    cancelButton.onclick = () => finish(false);
    backdrop.onclick = event => { if (event.target === backdrop) finish(false); };
    document.addEventListener('keydown', onKey, true);
    backdrop.hidden = false;
    cancelButton.focus();
  });
}

function writingActivityByDay(manuscripts) {
  const days = new Map();
  const add = (date, manuscript, previous, value) => {
    const parsed = new Date(date);
    if (!date || Number.isNaN(parsed.getTime())) return;
    const key = dateString(parsed);
    const change = (Number(value) || 0) - (Number(previous) || 0);
    if (!change) return;
    const entries = days.get(key) || [];
    entries.push({ manuscript, change, previous, value, recordedAt: parsed.toISOString() });
    days.set(key, entries);
  };
  for (const manuscript of manuscripts) {
    if (manuscript.writingTrackedFromCreation && manuscript.createdAt) {
      add(manuscript.createdAt, manuscript, 0, manuscript.initialWordCount);
    }
    const finals = Array.isArray(manuscript.finalHistory) ? manuscript.finalHistory : [];
    const trackedTimes = new Set(finals.filter(entry => entry.wordChange).map(entry => entry.recordedAt));
    for (const entry of finals) {
      if (entry.wordChange) add(entry.recordedAt, manuscript, entry.wordChange.previous, entry.wordChange.value);
    }
    for (const entry of Array.isArray(manuscript.wordCountHistory) ? manuscript.wordCountHistory : []) {
      if ([...trackedTimes].some(time => Math.abs(Date.parse(time) - Date.parse(entry.recordedAt)) < 1000)) continue;
      add(entry.recordedAt, manuscript, entry.previous, entry.value);
    }
  }
  return days;
}

function writingDeltaMarkup(change) {
  if (!change) return '<span class="writing-delta neutral">字数不变</span>';
  const positive = change > 0;
  return `<span class="writing-delta ${positive ? 'added' : 'removed'}">${positive ? '新增' : '删减'} ${Math.abs(change).toLocaleString('zh-CN')} 字</span>`;
}

function writingHeatmapMarkup(manuscripts) {
  const activity = writingActivityByDay(manuscripts);
  const end = new Date();
  end.setHours(12, 0, 0, 0);
  const start = new Date(end);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const weeks = [];
  let lastMonth = -1;
  for (let cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 7)) {
    const weekStart = new Date(cursor);
    const month = weekStart.getMonth();
    const label = month !== lastMonth ? `${month + 1}月` : '';
    lastMonth = month;
    const cells = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(weekStart);
      date.setDate(date.getDate() + index);
      if (date > end) return '<span></span>';
      const key = dateString(date);
      const entries = activity.get(key) || [];
      const added = entries.reduce((sum, entry) => sum + Math.max(0, entry.change), 0);
      const removed = entries.reduce((sum, entry) => sum + Math.max(0, -entry.change), 0);
      const magnitude = added + removed;
      const level = magnitude >= 4000 ? 3 : magnitude >= 3000 ? 2 : magnitude >= 2000 ? 1 : 0;
      const title = `${key} · 变化 ${magnitude.toLocaleString('zh-CN')} 字 · 新增 ${added.toLocaleString('zh-CN')} 字 · 删减 ${removed.toLocaleString('zh-CN')} 字`;
      return entries.length
        ? `<button type="button" class="writing-day level-${level}" data-writing-date="${key}" title="${title}" aria-label="${title}"></button>`
        : `<span class="writing-day level-0" title="${title}"></span>`;
    }).join('');
    weeks.push(`<div class="activity-week"><span class="activity-month">${label}</span>${cells}</div>`);
  }
  const todayEntries = activity.get(today()) || [];
  const todayAdded = todayEntries.reduce((sum, entry) => sum + Math.max(0, entry.change), 0);
  const todayRemoved = todayEntries.reduce((sum, entry) => sum + Math.max(0, -entry.change), 0);
  return `<section class="submission-activity writing-activity">
    <div class="submission-activity-head"><h2>写作热力图</h2><p>今天 <span class="writing-delta added">新增 ${todayAdded.toLocaleString('zh-CN')} 字</span> · <span class="writing-delta removed">删减 ${todayRemoved.toLocaleString('zh-CN')} 字</span></p></div>
    <div class="activity-chart-scroll"><div class="activity-chart">
      <div class="activity-calendar" aria-label="写作字数日历">${weeks.join('')}</div>
      <div class="activity-weekday-labels" aria-hidden="true"><span></span><span>一</span><span></span><span>三</span><span></span><span>五</span><span></span><span></span></div>
    </div></div>
    <div class="writing-legend" aria-label="增删合计字数分档">
      <span>增删合计</span>
      <i class="writing-day level-1" aria-hidden="true"></i><span>2,000+</span>
      <i class="writing-day level-2" aria-hidden="true"></i><span>3,000+</span>
      <i class="writing-day level-3" aria-hidden="true"></i><span>4,000+</span>
    </div>
  </section>`;
}

let sessionMailPassword = '';

const defaultAiPromptPrefix = '看看我刚写的短篇，算不算文学，客观评价下写得如何，分析下故事内容，能不能投稿：';
function getAiPromptPresets(settings = {}) {
  if (Array.isArray(settings.aiPromptPresets) && settings.aiPromptPresets.length) return settings.aiPromptPresets;
  return [{ id: 'default', name: '文学评价', prefix: settings.aiPromptPrefix ?? defaultAiPromptPrefix }];
}

function aiPresetRow(preset) {
  return `<div class="ai-preset-row" data-preset-id="${esc(preset.id || '')}">
    <label class="field full"><span>名称</span><input data-preset-name required maxlength="60" value="${esc(preset.name)}" placeholder="例如 文学评价"></label>
    <label class="field full"><span>提示词前缀</span><textarea data-preset-prefix rows="4" required placeholder="填写提示词前缀">${esc(preset.prefix)}</textarea></label>
    <button type="button" class="mini-button danger" data-preset-remove>删除前缀</button>
  </div>`;
}

function bindAiSettings() {
  const form = $('#ai-settings-form');
  if (!form) return;
  const list = $('#ai-preset-list');
  const updateRemove = () => list.querySelectorAll('[data-preset-remove]').forEach(button => {
    button.disabled = list.children.length <= 1;
  });
  $('#ai-preset-add').onclick = () => {
    list.insertAdjacentHTML('beforeend', aiPresetRow({ name: '', prefix: '' }));
    updateRemove();
    list.lastElementChild.querySelector('input').focus();
  };
  list.onclick = event => {
    const button = event.target.closest('[data-preset-remove]');
    if (button && list.children.length > 1) { button.closest('.ai-preset-row').remove(); updateRemove(); }
  };
  updateRemove();
  form.onsubmit = async event => {
    event.preventDefault();
    const presets = [...list.children].map(row => ({
      id: row.dataset.presetId || (row.dataset.presetId = uid()),
      name: row.querySelector('[data-preset-name]').value.trim(),
      prefix: row.querySelector('[data-preset-prefix]').value.trim()
    }));
    if (presets.some(item => !item.name || !item.prefix)) { toast('请填写每个前缀的名称和内容'); return; }
    const previous = dataStore.appSettings;
    dataStore.appSettings = { ...previous, aiPromptPresets: presets };
    try { await persistCurrentData(); toast('AI 配置已保存'); }
    catch { dataStore.appSettings = previous; toast('保存失败，请检查数据文件夹'); }
  };
}
const aiProviders = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { name: 'Gemini', url: 'https://gemini.google.com/' },
  { name: 'Grok', url: 'https://grok.com/' },
  { name: 'Claude', url: 'https://claude.ai/' }
];

async function readManuscriptMarkdown(manuscript) {
  if (window.ImwriterDesktop) {
    if (!manuscript.markdownFile?.path) throw new Error('请在此设备重新关联文件。');
    return window.ImwriterDesktop.readMarkdown(manuscript.markdownFile.path);
  }
  const handle = await getSetting(markdownHandleKey(manuscript.id, 'manuscripts'));
  if (!handle) throw new Error('请在此浏览器重新关联文件。');
  if (await handle.queryPermission({ mode: 'read' }) !== 'granted' &&
      await handle.requestPermission({ mode: 'read' }) !== 'granted') throw new Error('请授权读取关联文件。');
  const file = await handle.getFile();
  return { name: file.name, text: await file.text() };
}

async function copyAiPrompt() {
  const field = $('#manuscript-ai-prompt');
  try {
    if (!navigator.clipboard?.writeText) throw new Error('剪切板不可用');
    await navigator.clipboard.writeText(field.value);
  } catch {
    field.focus();
    field.select();
    if (!document.execCommand('copy')) {
      $('#manuscript-ai-status').textContent = '复制失败，请手动复制发送内容。';
      return false;
    }
  }
  $('#manuscript-ai-status').textContent = '已复制到剪切板，请在 AI 对话框粘贴发送。';
  return true;
}

async function openManuscriptAi(id) {
  const manuscript = (await all('manuscripts')).find(item => item.id === id);
  if (!manuscript) { toast('稿件已不存在'); return; }
  const backdrop = $('#manuscript-ai-backdrop');
  const field = $('#manuscript-ai-prompt');
  const status = $('#manuscript-ai-status');
  const presets = getAiPromptPresets(dataStore.appSettings);
  const select = $('#manuscript-ai-preset');
  select.innerHTML = presets.map((preset, index) => `<option value="${index}">${esc(preset.name)}</option>`).join('');
  let prefix = presets[0].prefix;
  const compose = body => [prefix, manuscript.title, body].filter(value => String(value || '').trim()).join('\n\n');
  select.onchange = () => {
    const next = presets[Number(select.value)].prefix;
    const current = field.value;
    field.value = current.startsWith(prefix + '\n\n')
      ? next + current.slice(prefix.length)
      : [next, current].filter(Boolean).join('\n\n');
    prefix = next;
  };
  field.value = compose('');
  status.textContent = manuscript.markdownFile ? '正在读取关联文件…' : '尚未关联正文，可以直接在发送内容中粘贴正文。';
  $('#manuscript-ai-providers').innerHTML = aiProviders.map((provider, index) =>
    `<button type="button" class="button button-quiet" data-ai-provider="${index}">${esc(provider.name)}</button>`
  ).join('');
  $('#manuscript-ai-providers').querySelectorAll('[data-ai-provider]').forEach(button => {
    button.onclick = async () => {
      const provider = aiProviders[Number(button.dataset.aiProvider)];
      const copying = copyAiPrompt();
      window.open(provider.url, '_blank', 'noopener,noreferrer');
      await copying;
    };
  });
  backdrop.hidden = false;
  select.disabled = Boolean(manuscript.markdownFile);
  field.readOnly = Boolean(manuscript.markdownFile);
  $('#manuscript-ai-providers').querySelectorAll('button').forEach(button => { button.disabled = Boolean(manuscript.markdownFile); });
  if (manuscript.markdownFile) {
    try {
      const file = await readManuscriptMarkdown(manuscript);
      const lines = String(file.text || '').split(/\r?\n/);
      const first = lines.findIndex(line => line.trim());
      if (first >= 0 && lines[first].replace(/^\s*#{1,6}\s*/, '').trim() === String(manuscript.title).trim()) lines.splice(first, 1);
      field.value = compose(lines.join('\n').trim());
      status.textContent = '';
    } catch (error) {
      status.textContent = (error.message || '读取文件失败。') + ' 可以手动粘贴正文。';
    } finally {
      select.disabled = false;
      field.readOnly = false;
      $('#manuscript-ai-providers').querySelectorAll('button').forEach(button => { button.disabled = false; });
    }
  }
}

function bindManuscriptAiDialog() {
  const backdrop = $('#manuscript-ai-backdrop');
  const close = () => { backdrop.hidden = true; };
  $('#manuscript-ai-close').onclick = $('#manuscript-ai-done').onclick = close;
  $('#manuscript-ai-copy').onclick = copyAiPrompt;
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
}

let editingWordTemplateId = null;

function getWordTemplates(settings = {}) {
  return Array.isArray(settings?.wordTemplates) && settings.wordTemplates.length
    ? settings.wordTemplates : [ImwriterMarkdown.defaultTemplate()];
}

function getDefaultWordTemplateId(templates, settings = {}) {
  return templates.some(item => item.id === settings?.defaultWordTemplateId)
    ? settings.defaultWordTemplateId : templates[0].id;
}

function wordTemplateListMarkup(settings) {
  const templates = getWordTemplates(settings);
  const defaultId = getDefaultWordTemplateId(templates, settings);
  return `<label class="field word-default-field"><span>默认导出模板</span>
    <select id="word-default-template">${templates.map(item => `<option value="${esc(item.id)}"${item.id === defaultId ? ' selected' : ''}>${esc(item.name)}</option>`).join('')}</select></label>
    <div class="word-template-list">${templates.map(item => {
      const titleSize = ImwriterMarkdown.fontSizes.find(size => size[1] === item.titleSize)?.[0] || item.titleSize + ' 磅';
      const bodySize = ImwriterMarkdown.fontSizes.find(size => size[1] === item.bodySize)?.[0] || item.bodySize + ' 磅';
      const align = { left: '左对齐', center: '居中', right: '右对齐' }[item.titleAlign] || '居中';
      return `<article class="word-template-item"><div><strong>${esc(item.name)}</strong>
        <small>标题 ${esc(item.titleFont)} · ${esc(titleSize)}${item.titleBold ? ' · 加粗' : ''} · ${align}</small>
        <small>正文 ${esc(item.bodyFont)} · ${esc(bodySize)} · 段首空 ${item.firstLine} 字 · ${item.lineSpacing} 倍行距</small>
        ${item.authorName ? `<small>作者 ${esc(item.authorName)}</small>` : ''}
        ${item.endingInfo ? '<small>包含末尾信息</small>' : ''}</div>
        <div class="word-template-actions"><button type="button" class="mini-button" data-word-edit="${esc(item.id)}">修改</button>
        <button type="button" class="mini-button danger" data-word-delete="${esc(item.id)}"${templates.length === 1 ? ' disabled' : ''}>删除</button></div></article>`;
    }).join('')}</div>`;
}

function wordTemplatesMarkup(settings) {
  return `<section class="panel settings-panel word-templates-panel" id="word-templates-panel">
    <div class="section-head"><div><h2>Word 模板</h2><p class="panel-note">配置生成 Word 时的标题和正文格式。</p></div>
    <button type="button" class="button button-quiet" id="word-template-add">新增模板</button></div>
    <div id="word-template-list-content">${wordTemplateListMarkup(settings)}</div>
  </section>`;
}

function refreshWordTemplateList() {
  const content = $('#word-template-list-content');
  if (content) content.innerHTML = wordTemplateListMarkup(dataStore.appSettings || {});
}

async function saveWordTemplates(templates, defaultId) {
  dataStore.appSettings = { ...dataStore.appSettings, wordTemplates: templates, defaultWordTemplateId: defaultId };
  await persistCurrentData();
  refreshWordTemplateList();
}

function openWordTemplateEditor(id = null) {
  const templates = getWordTemplates(dataStore.appSettings);
  const template = { ...ImwriterMarkdown.defaultTemplate(), ...templates.find(item => item.id === id) };
  editingWordTemplateId = id;
  const form = $('#word-template-form');
  form.reset();
  const options = ImwriterMarkdown.fontSizes.map(([label, size]) => `<option value="${size}">${label}（${size} 磅）</option>`).join('');
  form.elements.titleSize.innerHTML = options;
  form.elements.bodySize.innerHTML = options;
  for (const key of ['name', 'titleFont', 'titleSize', 'titleAlign', 'bodyFont', 'bodySize', 'firstLine', 'lineSpacing', 'authorName', 'endingInfo']) form.elements[key].value = template[key];
  form.elements.titleBold.checked = Boolean(template.titleBold);
  $('#word-template-title').textContent = id ? '修改 Word 模板' : '新增 Word 模板';
  $('#word-template-backdrop').hidden = false;
  form.elements.name.focus();
}

function bindWordTemplatePanel() {
  const panel = $('#word-templates-panel');
  if (!panel) return;
  panel.onclick = async event => {
    if (event.target.closest('#word-template-add')) { openWordTemplateEditor(); return; }
    const edit = event.target.closest('[data-word-edit]');
    if (edit) { openWordTemplateEditor(edit.dataset.wordEdit); return; }
    const del = event.target.closest('[data-word-delete]');
    if (!del) return;
    const templates = getWordTemplates(dataStore.appSettings);
    const item = templates.find(template => template.id === del.dataset.wordDelete);
    if (!item || templates.length < 2) return;
    const confirmed = await confirmDeletion({ heading: '删除 Word 模板', copy: `将删除「${item.name}」模板。请输入模板名称确认。`, hint: item.name, expected: item.name });
    if (!confirmed) return;
    const remaining = templates.filter(template => template.id !== item.id);
    await saveWordTemplates(remaining, getDefaultWordTemplateId(remaining, dataStore.appSettings));
    toast('模板已删除');
  };
  panel.onchange = async event => {
    if (event.target.id !== 'word-default-template') return;
    await saveWordTemplates(getWordTemplates(dataStore.appSettings), event.target.value);
    toast('默认模板已更新');
  };
}

function bindWordTemplateEditor() {
  const backdrop = $('#word-template-backdrop');
  const form = $('#word-template-form');
  const close = () => { backdrop.hidden = true; editingWordTemplateId = null; };
  $('#word-template-close').onclick = $('#word-template-cancel').onclick = close;
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  form.onsubmit = async event => {
    event.preventDefault();
    const fields = form.elements;
    const name = fields.name.value.trim();
    if (!name) return;
    const templates = getWordTemplates(dataStore.appSettings);
    const template = {
      id: editingWordTemplateId || uid(), name,
      titleFont: fields.titleFont.value.trim(), titleSize: Number(fields.titleSize.value),
      titleBold: fields.titleBold.checked, titleAlign: fields.titleAlign.value,
      bodyFont: fields.bodyFont.value.trim(), bodySize: Number(fields.bodySize.value),
      firstLine: Number(fields.firstLine.value), lineSpacing: Number(fields.lineSpacing.value),
      authorName: fields.authorName.value.trim(), endingInfo: fields.endingInfo.value.trim()
    };
    const updated = editingWordTemplateId ? templates.map(item => item.id === editingWordTemplateId ? template : item) : [...templates, template];
    await saveWordTemplates(updated, getDefaultWordTemplateId(updated, dataStore.appSettings));
    close();
    toast('Word 模板已保存');
  };
}

function writingActivityDates(data = dataStore) {
  return [...writingActivityByDay(data.writingDrafts || []).keys()].sort();
}
function submissionActivityDates(data = dataStore) {
  return [...new Set((data.submissions || [])
    .map(record => String(record.submittedAt || '').slice(0, 10))
    .filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)))].sort();
}
function reminderIdleDays(kind, data = dataStore) {
  const last = (kind === 'writing' ? writingActivityDates(data) : submissionActivityDates(data)).at(-1);
  return last ? dayDiff(last, today()) : null;
}
function reminderIdleNote(kind, data = dataStore) {
  const label = kind === 'writing' ? '写作' : '投稿';
  const days = reminderIdleDays(kind, data);
  if (days === null) return kind === 'writing' ? '至今还没有写作记录' : `还没有${label}记录`;
  if (days <= 0) return `今天已有${label}记录`;
  return `目前是第 ${days} 天未${label}`;
}
function settingsPageMarkup(settings, data = dataStore) {
  const mail = settings.mail || {};
  return heading('其他配置', '保存系统的个人配置。') + `<div class="settings-layout"><div class="settings-sections">
    <section class="settings-group"><div class="settings-group-heading"><span>HOME</span><h2>首页</h2></div>
    <section class="panel settings-panel launch-screen-settings-panel">
    <h2>启动首页</h2><p class="panel-note">打开应用时先显示打字机首页，向上滑动或按回车后进入总览。</p>
    <label class="notification-toggle"><input type="checkbox" id="launch-screen-enabled"${launchScreenEnabled(settings) ? ' checked' : ''}><span>启动时显示首页</span></label>
    <p class="mail-test-status" id="launch-screen-status" role="status" aria-live="polite"></p>
  </section></section>
    <section class="settings-group"><div class="settings-group-heading"><span>WORD</span><h2>Word</h2></div>
    ` + wordTemplatesMarkup(settings) + `</section>
    <section class="settings-group"><div class="settings-group-heading"><span>AI</span><h2>AI</h2></div>
      <section class="panel settings-panel"><h2>询问 AI</h2><p class="panel-note">选择 AI 时，提示词前缀会与稿件标题、正文组合并复制到剪切板。</p>
      <form id="ai-settings-form"><div id="ai-preset-list">${getAiPromptPresets(settings).map(aiPresetRow).join('')}</div>
      <button type="button" class="button button-quiet" id="ai-preset-add">新增前缀</button>
      <div class="modal-actions"><button type="submit" class="button button-primary">保存配置</button></div></form></section></section>
    <section class="settings-group"><div class="settings-group-heading"><span>NOTIFICATIONS</span><h2>通知</h2></div>
    <section class="panel settings-panel desktop-notification-panel">
    <h2>桌面通知</h2><p class="panel-note">使用系统通知显示消息，位置和展示方式由操作系统决定。</p>
    <div class="notification-settings-row">
      <label class="notification-toggle"><input type="checkbox" id="desktop-notification-enabled"${settings.desktopNotifications ? ' checked' : ''}><span>启用桌面通知</span></label>
      <button type="button" class="button button-quiet" id="desktop-notification-test">测试通知</button>
    </div>
    <p class="mail-test-status" id="desktop-notification-status" role="status" aria-live="polite"></p>
  </section><section class="panel settings-panel reminder-settings-panel">
    <h2>习惯提醒</h2><p class="panel-note">应用运行期间，到达设定时间后发送当天的习惯提醒和解冻通知。消息显示距上次写作或投稿的累计天数。</p>
    <label class="notification-time-field"><span>通知时间</span><input type="time" id="notification-time" value="${esc(normalizeNotificationTime(settings.notificationTime))}" aria-label="通知时间"><small>例如设为 20:00，之后会在晚上八点通知。若当时应用未打开，下次打开且已过该时间时补发一次。</small></label>
    ${[['writing', '写作', 1, 30, 7], ['submission', '投稿', 15, 90, 30]].map(([key, label, min, max, fallback]) => {
      const value = settings.reminders?.[key] || {};
      const days = Math.min(max, Math.max(min, Number(value.days) || fallback));
      return `<div class="reminder-setting">
        <label class="notification-toggle"><input type="checkbox" data-reminder-enabled="${key}"${value.enabled ? ' checked' : ''}><span>长时间未${label}提醒</span></label>
        <label class="reminder-range"><span>未${label} <strong data-reminder-value="${key}">${days}</strong> 天</span>
          <input type="range" min="${min}" max="${max}" step="1" value="${days}" data-reminder-days="${key}" aria-label="未${label}提醒天数">
          <small><span>${min} 天</span><span>${max} 天</span></small></label>
        <small class="reminder-idle-note">${esc(reminderIdleNote(key, data))}</small></div>`;
    }).join('')}
    <p class="mail-test-status" id="reminder-settings-status" role="status"></p>
  </section><section class="panel settings-panel">
    <h2>邮件通知配置</h2><p class="panel-note">填写发件邮箱的 SMTP 信息，发送一封测试邮件确认配置。</p>
    <form id="app-settings-form"><div class="form-grid">
      <label class="field"><span>发件邮箱</span><input type="email" name="mailSender" value="${esc(mail.sender || '')}" placeholder="例如 name@qq.com" required></label>
      <label class="field"><span>通知收件邮箱</span><input type="email" name="notificationEmail" value="${esc(mail.recipient || settings.notificationEmail || '')}" placeholder="接收通知的邮箱" required></label>
      <label class="field full"><span>邮箱授权码 / 应用专用密码</span><input type="password" name="mailPassword" autocomplete="new-password" placeholder="输入授权码"><small id="mail-password-note">请使用邮箱服务商提供的授权码或应用专用密码。</small></label>
      <label class="field full"><span>SMTP 服务器</span><input name="mailHost" value="${esc(mail.host || 'smtp.qq.com')}" placeholder="例如 smtp.qq.com" required></label>
      <label class="field"><span>SMTP 端口</span><input type="number" name="mailPort" min="1" max="65535" value="${esc(mail.port || 465)}" required></label>
      <label class="field"><span>连接方式</span><select name="mailSecure"><option value="tls"${mail.secure !== false ? ' selected' : ''}>SSL/TLS</option><option value="starttls"${mail.secure === false ? ' selected' : ''}>STARTTLS</option></select></label>
      <label class="field full"><span>配置备注</span><textarea name="notes" rows="3" placeholder="可选">${esc(settings.notes || '')}</textarea></label>
    </div><p class="mail-test-status" id="mail-test-status" role="status" aria-live="polite"></p>
    <div class="modal-actions"><button type="button" class="button button-quiet" id="mail-test">发送测试邮件</button><button type="submit" class="button button-primary">保存配置</button></div></form>
  </section></section>
  </div></div>`;
}

let notificationPermissionRequested = false;

function normalizeNotificationTime(value) {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return '20:00';
  const hour = Number(match[1]), minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour > 23 || minute > 59) return '20:00';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
function currentClockTime() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}
function notificationTimeReached(settings = dataStore.appSettings) {
  return currentClockTime() >= normalizeNotificationTime(settings?.notificationTime);
}

const reminderStateCache = new Map();
async function deliverReminder(title, body) {
  if (dataStore.appSettings?.desktopNotifications) {
    try {
      if (window.ImwriterDesktop) { await window.ImwriterDesktop.showNotification(title, body); return; }
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body }); return;
      }
    } catch {}
  }
  toast(title + ' · ' + body);
}

function checkReminders(data = dataStore) {
  if (!storageReady) return;
  const key = 'imwriter-reminders:' + (desktopDataFolder || directoryHandle?.name || 'default');
  let state = reminderStateCache.get(key);
  if (!state) {
    try { state = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
    state ||= { unlocked: null, started: today(), writing: '', submission: '' };
    reminderStateCache.set(key, state);
  }
  const due = notificationTimeReached(data.appSettings);
  const unlocked = data.submissions.filter(record => isCurrentUnlocked(record, data));
  const signature = record => [record.id, statusOf(record), record.manuallyUnlockedAt || record.rejectedAt || record.unlockedAt || ''].join('|');
  const current = unlocked.map(signature);
  if (due && Array.isArray(state.unlocked)) {
    const added = unlocked.filter(record => !state.unlocked.includes(signature(record)));
    if (added.length) {
      const changedAt = record => String(record.manuallyUnlockedAt || record.rejectedAt || record.unlockedAt || record.submittedAt || '');
      const record = [...added].sort((a, b) =>
        changedAt(b).localeCompare(changedAt(a)) || compareSubmissionNewest(a, b)
      )[0];
      {
        const manuscript = data.manuscripts.find(m => m.id === record.manuscriptId)?.title || '未命名稿件';
        const journal = data.journals.find(j => j.id === record.journalId)?.name || '未知刊物';
        const ended = record.manuallyUnlockedAt || record.rejectedAt || record.unlockedAt || today();
        const days = Math.max(0, dayDiff(String(record.submittedAt || '').slice(0, 10), String(ended).slice(0, 10)) || 0);
        const message = statusOf(record) === 'REJECTED'
          ? `《${manuscript}》投稿《${journal}》等待${days}天后已退稿。`
          : `《${manuscript}》已等待《${journal}》${days}天未回复，已解冻。`;
        void deliverReminder('新增已解冻', message);
      }
    }
  }
  if (due) state.unlocked = current;
  const writingDates = writingActivityDates(data);
  const submissionDates = submissionActivityDates(data);
  for (const [kind, label, dates, fallback, min, max] of [
    ['writing', '写作', writingDates, 7, 1, 30],
    ['submission', '投稿', submissionDates, 30, 15, 90]
  ]) {
    const setting = data.appSettings?.reminders?.[kind] || {};
    if (!setting.enabled) { state[kind] = ''; continue; }
    if (!due) continue;
    const threshold = Math.min(max, Math.max(min, Number(setting.days) || fallback));
    const last = dates.at(-1);
    const elapsed = reminderIdleDays(kind, data);
    const period = elapsed === null ? (kind === 'writing' ? 1 : 0) : Math.floor(elapsed / threshold);
    const reminderKey = (last || 'none') + '|' + threshold + '|' + period + '|' + normalizeNotificationTime(data.appSettings?.notificationTime);
    if (period >= 1 && state[kind] !== reminderKey) {
      state[kind] = reminderKey;
      void deliverReminder('今日提醒', `${authorName}，${reminderIdleNote(kind, data)}。`);
    }
  }
  try { localStorage.setItem(key, JSON.stringify(state)); } catch {}
}

function bindReminderSettings() {
  const panel = $('.reminder-settings-panel');
  if (!panel) return;
  const status = $('#reminder-settings-status');
  panel.querySelectorAll('[data-reminder-days]').forEach(input => {
    input.oninput = () => { $(`[data-reminder-value="${input.dataset.reminderDays}"]`).textContent = input.value; };
  });
  let queue = Promise.resolve();
  const timeInput = $('#notification-time');
  const save = () => {
    const reminders = {};
    panel.querySelectorAll('[data-reminder-days]').forEach(input => {
      const key = input.dataset.reminderDays;
      reminders[key] = { days: Number(input.value), enabled: panel.querySelector(`[data-reminder-enabled="${key}"]`).checked };
    });
    const notificationTime = normalizeNotificationTime(timeInput?.value);
    if (timeInput) timeInput.value = notificationTime;
    dataStore.appSettings = { ...dataStore.appSettings, reminders, notificationTime };
    queue = queue.catch(() => {}).then(() => persistCurrentData()).then(() => {
      status.textContent = `提醒设置已保存，将在 ${notificationTime} 通知`;
      checkReminders();
    }).catch(() => { status.textContent = '保存失败，请检查数据文件夹'; });
  };
  if (timeInput) timeInput.onchange = () => save();
  panel.querySelectorAll('[data-reminder-days], [data-reminder-enabled]').forEach(input => {
    input.onchange = () => {
      save();
      if (input.dataset.reminderEnabled && input.checked) {
        const kind = input.dataset.reminderEnabled;
        const days = panel.querySelector(`[data-reminder-days="${kind}"]`).value;
        void deliverReminder('测试消息', `${authorName}，你已经${days}天没${kind === 'writing' ? '写作' : '投稿'}了。`);
      }
    };
  });
}

function bindLaunchScreenSettings() {
  const toggle = $('#launch-screen-enabled');
  if (!toggle) return;
  const status = $('#launch-screen-status');
  toggle.onchange = async () => {
    const enabled = toggle.checked;
    toggle.disabled = true;
    dataStore.appSettings = { ...dataStore.appSettings, launchScreen: enabled };
    try {
      await persistCurrentData();
      if (status) status.textContent = enabled ? '下次启动会显示首页。' : '下次启动会直接进入应用。';
    } catch {
      toggle.checked = !enabled;
      dataStore.appSettings = { ...dataStore.appSettings, launchScreen: !enabled };
      if (status) status.textContent = '保存失败，请检查数据文件夹';
    } finally {
      toggle.disabled = false;
    }
  };
}
function bindDesktopNotifications() {
  const toggle = $('#desktop-notification-enabled');
  if (!toggle) return;
  const test = $('#desktop-notification-test');
  const status = $('#desktop-notification-status');
  const show = (message, kind) => { status.textContent = message; status.dataset.kind = kind; };
  async function allowNotifications() {
    if (window.ImwriterDesktop) return;
    if (!('Notification' in window)) throw new Error('当前浏览器不支持通知。');
    let permission = Notification.permission;
    if (permission === 'default' && !notificationPermissionRequested) {
      notificationPermissionRequested = true;
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      throw new Error('通知权限尚未允许，请在浏览器地址栏的网站设置中允许通知。');
    }
  }
  toggle.onchange = async () => {
    const enabled = toggle.checked;
    toggle.disabled = true;
    try {
      if (enabled) await allowNotifications();
      dataStore.appSettings = { ...dataStore.appSettings, desktopNotifications: enabled };
      await persistCurrentData();
      show(enabled ? '桌面通知已启用。' : '桌面通知已关闭。', 'success');
      if (enabled) await deliverReminder('测试消息', `${authorName}，桌面通知已启用。`);
    } catch (error) {
      toggle.checked = false;
      show(error.message || '无法启用桌面通知。', 'error');
    } finally { toggle.disabled = false; }
  };
  test.onclick = async () => {
    test.disabled = true;
    try {
      await allowNotifications();
      if (window.ImwriterDesktop) await window.ImwriterDesktop.testNotification();
      else new Notification('Imwriter', { body: '这是一条来自 Imwriter 的测试通知。' });
      show('测试通知已发送，请查看系统通知。', 'success');
    } catch (error) {
      show(String(error.message || '无法发送通知。').replace(/^Error invoking remote method .*?: Error: /, ''), 'error');
    } finally { test.disabled = false; }
  };
}

function bindMailSettings(form) {
  const password = form.elements.mailPassword;
  const status = $('#mail-test-status');
  const note = $('#mail-password-note');
  let savedCredential = false;
  const desktop = window.ImwriterDesktop;
  if (desktop) {
    desktop.hasMailCredential().then(has => {
      savedCredential = has;
      if (has) {
        password.placeholder = '已保存，留空使用已保存的授权码';
        note.textContent = '授权码保存在本机系统加密存储中。';
      } else note.textContent = '保存时授权码将存入本机系统加密存储。';
    }).catch(() => { note.textContent = '无法读取本机授权码，请重新填写。'; });
  } else {
    password.placeholder = sessionMailPassword ? '本次会话已填写，留空可继续使用' : '输入授权码';
    note.textContent = '网页端授权码仅保留在本次页面会话，刷新后需重新填写。';
  }
  const config = () => ({
    sender: form.elements.mailSender.value.trim(),
    recipient: form.elements.notificationEmail.value.trim(),
    host: form.elements.mailHost.value.trim(),
    port: Number(form.elements.mailPort.value),
    secure: form.elements.mailSecure.value === 'tls'
  });
  const showStatus = (message, kind) => {
    status.textContent = message;
    status.dataset.kind = kind;
  };
  $('#mail-test').onclick = async () => {
    if (!form.reportValidity()) return;
    const secret = password.value || (desktop ? '' : sessionMailPassword);
    if (!secret && !(desktop && savedCredential)) { showStatus('请先填写邮箱授权码。', 'error'); password.focus(); return; }
    const button = $('#mail-test');
    button.disabled = true;
    showStatus('正在发送测试邮件…', 'pending');
    try {
      if (desktop) await desktop.testMail(config(), secret);
      else {
        let response;
        try {
          response = await fetch('/api/mail/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: config(), password: secret }) });
        } catch { throw new Error('请通过 npm run web 启动本地邮件服务后再试。'); }
        if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('当前静态网页无法发送邮件，请通过 npm run web 启动本地服务。');
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '邮件发送失败。');
      }
      showStatus('测试邮件已提交给邮箱服务器，请检查收件箱及垃圾邮件。', 'success');
    } catch (error) {
      showStatus(String(error.message || '发送失败。').replace(/^Error invoking remote method .*?: Error: /, ''), 'error');
    } finally { button.disabled = false; }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const mail = config();
    try {
      if (password.value) {
        if (desktop) { await desktop.saveMailCredential(password.value); savedCredential = true; }
        else sessionMailPassword = password.value;
      }
      dataStore.appSettings = { ...dataStore.appSettings, mail, notificationEmail: mail.recipient, notes: form.elements.notes.value.trim() };
      await persistCurrentData();
      password.value = '';
      password.placeholder = desktop ? (savedCredential ? '已保存，留空使用已保存的授权码' : '输入授权码') : (sessionMailPassword ? '本次会话已填写' : '输入授权码');
      if (desktop && savedCredential) note.textContent = '授权码保存在本机系统加密存储中。';
      toast('配置已保存');
    } catch (error) { showStatus(error.message || '保存配置失败。', 'error'); }
  };
}

function bindWritingAndSettings(data) {
  const sortToggle = $('#toggle-writing-sort');
  if (sortToggle) sortToggle.onclick = () => { writingSortMode = !writingSortMode; render(); };
  bindWritingDrag();
  $$('[data-writing-initial]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    try { await finalizeWritingDraft(b.dataset.writingInitial); }
    finally { if (b.isConnected) b.disabled=false; }
  });
  $$('[data-writing-move]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await moveWritingDraft(b.dataset.writingMove, Number(b.dataset.direction)); }
    finally { if (b.isConnected) b.disabled = false; }
  });
  $$('[data-writing-link]').forEach(b => b.onclick = () => linkMarkdownFile(b.dataset.writingLink));
  $$('[data-writing-preview]').forEach(b => b.onclick = () => previewMarkdownFile(b.dataset.writingPreview));
  $$('[data-writing-edit]').forEach(b=>b.onclick=()=>openWritingDraft(b.dataset.writingEdit));
  $$('[data-writing-delete]').forEach(b=>b.onclick=()=>deleteWritingDraft(b.dataset.writingDelete));
  $$('[data-writing-timeline]').forEach(b=>b.onclick=()=>showWritingDraftTimeline(b.dataset.writingTimeline));
  bindDesktopNotifications();
  bindLaunchScreenSettings();
  bindReminderSettings();
  bindAiSettings();
  bindWordTemplatePanel();
  const form = $('#app-settings-form');
  if (form) bindMailSettings(form);
  $$('[data-writing-date]').forEach(button => button.onclick = () => {
    const date = button.dataset.writingDate;
    const entries = [...(writingActivityByDay(data.writingDrafts||[]).get(date) || [])].sort((a,b)=>b.recordedAt.localeCompare(a.recordedAt));
    $('#profile-info-title').textContent = `${date} · 写作记录`;
    $('#profile-info-eyebrow').textContent = 'WRITING ACTIVITY';
    $('#profile-info-content').innerHTML = `<div class="profile-info-grid">${entries.map(entry =>
      `<article class="manuscript-history-entry"><strong>${esc(entry.manuscript.title)}</strong>
      <small>${formatManuscriptWordCount(entry.previous)} 改为 ${formatManuscriptWordCount(entry.value)} · ${writingDeltaMarkup(entry.change)}</small><small>${esc(new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(entry.recordedAt)))}</small></article>`
    ).join('')}</div>`;
    $('#profile-info-backdrop').hidden = false;
  });
}

function sortedWritingDrafts(drafts) {
  return drafts.map((draft, index) => ({ draft, index })).sort((a, b) =>
    (Number.isFinite(a.draft.writingOrder) ? a.draft.writingOrder : Number.MAX_SAFE_INTEGER) -
    (Number.isFinite(b.draft.writingOrder) ? b.draft.writingOrder : Number.MAX_SAFE_INTEGER) || a.index - b.index
  ).map(item => item.draft);
}

async function reorderWritingDraft(fromId, toId) {
  const data = await dataset();
  const drafts = sortedWritingDrafts((data.writingDrafts || []).filter(draft => !isWritingDraftFinalized(draft, data.manuscripts)));
  const from = drafts.findIndex(draft => draft.id === fromId);
  const to = drafts.findIndex(draft => draft.id === toId);
  if (from < 0 || to < 0 || from === to) return;
  const [moved] = drafts.splice(from, 1);
  drafts.splice(to, 0, moved);
  await putMany('writingDrafts', drafts.map((draft, position) => ({ ...draft, writingOrder: position })));
  await render();
}

function bindWritingDrag() {
  const cards = $$('[data-writing-drag]');
  let source = '';
  const clear = () => cards.forEach(card => card.classList.remove('drag-over', 'dragging'));
  cards.forEach(card => {
    card.addEventListener('dragstart', event => {
      source = card.dataset.writingDrag;
      card.classList.add('dragging');
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', source);
      }
    });
    card.addEventListener('dragend', () => { source = ''; clear(); });
    card.addEventListener('dragover', event => {
      if (!source || source === card.dataset.writingDrag) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      cards.forEach(item => item.classList.toggle('drag-over', item === card));
    });
    card.addEventListener('dragleave', event => {
      if (!card.contains(event.relatedTarget)) card.classList.remove('drag-over');
    });
    card.addEventListener('drop', event => {
      if (!source) return;
      event.preventDefault();
      const from = source;
      source = '';
      clear();
      reorderWritingDraft(from, card.dataset.writingDrag);
    });
  });
}

async function moveWritingDraft(id, direction) {
  const data = await dataset();
  const drafts = sortedWritingDrafts((data.writingDrafts || []).filter(draft => !isWritingDraftFinalized(draft, data.manuscripts)));
  const index = drafts.findIndex(draft => draft.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= drafts.length) return;
  [drafts[index], drafts[target]] = [drafts[target], drafts[index]];
  await putMany('writingDrafts', drafts.map((draft, position) => ({ ...draft, writingOrder: position })));
  render();
}

function writingDraftCardsMarkup(drafts, manuscripts, adjustable = false) {
  if (!drafts.length) return empty('还没有写作稿件', '新增一篇稿件，开始记录写作字数。', 'writing');
  return drafts.map((draft, index) => `<article class="manuscript-card writing-draft-card${adjustable && writingSortMode ? ' sortable' : ''}"${adjustable && writingSortMode ? ` draggable="true" data-writing-drag="${esc(draft.id)}"` : ''}>
    <div class="card-top"><div><h3>${esc(draft.title)}</h3><p>${esc(draft.genre || '未填写体裁')}</p>
    ${draft.notes ? `<p class="journal-detail journal-notes">${esc(draft.notes)}</p>` : ''}</div></div>
    <div class="journal-metrics"><div><b>${formatManuscriptWordCount(draft.wordCount)}</b><span>当前字数</span></div></div>
    ${draft.markdownFile ? `<p class="markdown-file-label">已关联 · ${esc(draft.markdownFile.name)}</p>` : ''}
    <div class="journal-card-actions">
      <button type="button" class="mini-button accept" data-writing-initial="${esc(draft.id)}"${manuscripts.some(item=>item.id===draft.manuscriptId)?' disabled':''}>${manuscripts.some(item=>item.id===draft.manuscriptId)?'已定初稿':'定初稿'}</button>
      <button type="button" class="mini-button" data-writing-link="${esc(draft.id)}">${draft.markdownFile ? '重新关联' : '关联文件'}</button>
      ${draft.markdownFile ? `<button type="button" class="mini-button" data-writing-preview="${esc(draft.id)}">读取关联</button>` : ''}
      <button type="button" class="mini-button" data-writing-timeline="${esc(draft.id)}">记录</button>
      <button type="button" class="mini-button" data-writing-edit="${esc(draft.id)}">编辑</button>
      <button type="button" class="mini-button danger" data-writing-delete="${esc(draft.id)}">删除</button>
    </div>
    ${adjustable ? `<div class="writing-order-actions"><span>顺序</span><button type="button" class="mini-button" data-writing-move="${esc(draft.id)}" data-direction="-1"${index === 0 ? ' disabled' : ''}>↑ 上移</button><button type="button" class="mini-button" data-writing-move="${esc(draft.id)}" data-direction="1"${index === drafts.length - 1 ? ' disabled' : ''}>↓ 下移</button></div>` : ''}
  </article>`).join('');
}

let markdownPreview = null;

function markdownHandleKey(id, store = 'writingDrafts') {
  return store === 'manuscripts' ? 'markdown:manuscripts:' + id : 'markdown:' + id;
}

async function removeMarkdownHandle(id, store = 'writingDrafts') {
  if (window.ImwriterDesktop) return;
  return new Promise((resolve, reject) => {
    const request = db.transaction('settings', 'readwrite').objectStore('settings').delete(markdownHandleKey(id, store));
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  });
}

async function linkMarkdownFile(id, store = 'writingDrafts') {
  try {
    let file, handle;
    if (window.ImwriterDesktop) {
      file = await window.ImwriterDesktop.chooseMarkdown();
      if (!file) return;
    } else {
      if (!window.showOpenFilePicker) throw new Error('当前浏览器不支持持续关联文件，请使用支持文件访问的 Chromium 浏览器。');
      [handle] = await window.showOpenFilePicker({
        multiple: false, types: [{ description: 'Markdown 文件', accept: { 'text/markdown': ['.md', '.markdown'] } }]
      });
      const selected = await handle.getFile();
      file = { name: selected.name, text: await selected.text() };
    }
    const draft = (await all(store)).find(item => item.id === id);
    if (!draft) { toast('稿件已不存在'); return; }
    if (handle) await setSetting(markdownHandleKey(id, store), handle);
    await put(store, { ...draft, markdownFile: { name: file.name, ...(file.path ? { path: file.path } : {}) } });
    await render();
    showMarkdownPreview(draft, file, store);
  } catch (error) {
    if (error.name !== 'AbortError') toast(error.message || '关联文件失败');
  }
}

async function previewMarkdownFile(id, store = 'writingDrafts') {
  try {
    const draft = (await all(store)).find(item => item.id === id);
    if (!draft?.markdownFile) { toast('请先关联文件'); return; }
    let file;
    if (window.ImwriterDesktop) {
      if (!draft.markdownFile.path) throw new Error('请在此设备重新关联文件。');
      file = await window.ImwriterDesktop.readMarkdown(draft.markdownFile.path);
    } else {
      const handle = await getSetting(markdownHandleKey(id, store));
      if (!handle) throw new Error('请在此浏览器重新关联文件。');
      if (await handle.queryPermission({ mode: 'read' }) !== 'granted' &&
          await handle.requestPermission({ mode: 'read' }) !== 'granted') throw new Error('请授权读取关联文件。');
      const selected = await handle.getFile();
      file = { name: selected.name, text: await selected.text() };
    }
    showMarkdownPreview(draft, file, store);
  } catch (error) {
    toast(error.message || '读取文件失败，请重新关联。');
  }
}

function showMarkdownPreview(draft, file, store = 'writingDrafts') {
  const details = ImwriterMarkdown.wordCountDetails(file.text);
  const count = details.count;
  markdownPreview = { id: draft.id, store, title: draft.title, name: file.name, text: file.text, count };
  $('#markdown-preview-content').innerHTML = `<div class="markdown-preview-info">
    <p>关联文件 <strong>${esc(file.name)}</strong></p>
    <div class="markdown-count"><span>识别字数</span><strong>${count.toLocaleString('zh-CN')} 字</strong></div>
    <p>稿件当前字数 <strong>${formatManuscriptWordCount(draft.wordCount)}</strong></p>
    <p>含标点和符号的字符数 <strong>${details.total.toLocaleString('zh-CN')}</strong> · 标点 <strong>${details.punctuation.toLocaleString('zh-CN')}</strong> · 符号 <strong>${details.symbols.toLocaleString('zh-CN')}</strong></p>
    <small>更新字数时计入标点，排除空白和其他符号。统计包含 Markdown 标题及正文，模板额外添加的作者和末尾信息不计入。英文按字母逐个计数。</small>
    ${store === 'manuscripts' ? '<small>更新字数会将最新定稿时间设为今天，并记录到定稿时间轴。</small>' : ''}
  </div>`;
  const templates = getWordTemplates(dataStore.appSettings);
  const selected = getDefaultWordTemplateId(templates, dataStore.appSettings);
  $('#markdown-word-template').innerHTML = templates.map(template => `<option value="${esc(template.id)}"${template.id === selected ? ' selected' : ''}>${esc(template.name)}</option>`).join('');
  $('#markdown-preview-status').textContent = '';
  $('#markdown-preview-backdrop').hidden = false;
  $('#markdown-preview-close').focus();
}

async function makeMarkdownWord(preview) {
  const templates = getWordTemplates(dataStore.appSettings);
  const template = templates.find(item => item.id === $('#markdown-word-template').value) || templates[0];
  return ImwriterMarkdown.wordBlob(preview.text, template, preview.title);
}

async function saveMarkdownWord(preview, blob) {
  const templates = getWordTemplates(dataStore.appSettings);
  const template = templates.find(item => item.id === $('#markdown-word-template').value) || templates[0];
  const title = preview.title || preview.name.replace(/\.(md|markdown)$/i, '') || '稿件';
  const author = String(template.authorName || authorName || '作者').trim() || '作者';
  const safePart = value => String(value).replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').replace(/[. ]+$/g, '').trim() || '_';
  const name = `${safePart(title)}+${safePart(author)}+${preview.count}字.docx`;
  if (window.ImwriterDesktop) {
    const saved = await window.ImwriterDesktop.saveWord(name, new Uint8Array(await blob.arrayBuffer()));
    return saved ? 'Word 文件已保存。' : '已取消保存。';
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'Word 文件已交给浏览器下载。';
}

let pdfMakeLoading = null;
let pdfFontsLoading = null;

function loadPdfMake() {
  if (!pdfMakeLoading) pdfMakeLoading = new Promise((resolve, reject) => {
    if (window.pdfMake) { resolve(window.pdfMake); return; }
    const script = document.createElement('script');
    script.src = 'assets/vendor/pdfmake.js';
    script.onload = () => window.pdfMake ? resolve(window.pdfMake) : reject(new Error('PDF 组件加载失败。'));
    script.onerror = () => reject(new Error('PDF 组件加载失败。'));
    document.head.append(script);
  }).catch(error => { pdfMakeLoading = null; throw error; });
  return pdfMakeLoading;
}

function loadPdfFonts() {
  if (!pdfFontsLoading) pdfFontsLoading = new Promise((resolve, reject) => {
    if (window.ImwriterPdfFonts) { resolve(window.ImwriterPdfFonts); return; }
    const script = document.createElement('script');
    script.src = 'assets/vendor/noto-serif-sc-vfs.js';
    script.onload = () => window.ImwriterPdfFonts
      ? resolve(window.ImwriterPdfFonts)
      : reject(new Error('PDF 中文字体加载失败。'));
    script.onerror = () => reject(new Error('PDF 中文字体文件无法加载，请刷新页面。'));
    document.head.append(script);
  }).catch(error => { pdfFontsLoading = null; throw error; });
  return pdfFontsLoading;
}

async function makeMarkdownPdf(preview) {
  const templates = getWordTemplates(dataStore.appSettings);
  const template = templates.find(item => item.id === $('#markdown-word-template').value) || templates[0];
  const [pdfMake, vfs] = await Promise.all([loadPdfMake(), loadPdfFonts()]);
  const fonts = { NotoSerifSC: {
    normal: 'NotoSerifSC-Regular.ttf', bold: 'NotoSerifSC-Bold.ttf',
    italics: 'NotoSerifSC-Regular.ttf', bolditalics: 'NotoSerifSC-Bold.ttf'
  } };
  const definition = ImwriterMarkdown.pdfDefinition(preview.text, template, preview.title);
  return new Promise((resolve, reject) => {
    try { pdfMake.createPdf(definition, undefined, fonts, vfs).getBlob(resolve); }
    catch (error) { reject(error); }
  });
}

function bindPdfPreview() {
  const button = $('#markdown-pdf-preview');
  const note = $('#markdown-preview-status');
  button.onclick = async () => {
    const preview = markdownPreview;
    if (!preview) return;
    let tab = null;
    let tabDocument = null;
    if (!window.ImwriterDesktop) {
      tab = window.open('about:blank', '_blank');
      if (!tab) { note.textContent = '请允许浏览器打开新标签页。'; note.dataset.kind = 'error'; return; }
      try {
        tabDocument = tab.document;
        tabDocument.title = 'PDF 预览';
        tabDocument.body.textContent = '正在生成 PDF，请稍候…';
        tab.opener = null;
      } catch (error) {
        note.textContent = '无法访问新标签页，请检查浏览器设置。';
        note.dataset.kind = 'error';
        return;
      }
    }
    button.disabled = true;
    note.textContent = '正在生成 PDF，首次加载中文字体可能需要一些时间…';
    note.dataset.kind = 'pending';
    try {
      const blob = await makeMarkdownPdf(preview);
      if (window.ImwriterDesktop) await window.ImwriterDesktop.openPdf(new Uint8Array(await blob.arrayBuffer()));
      else if (tab && !tab.closed && tabDocument) {
        const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
        const frame = tabDocument.createElement('iframe');
        frame.title = 'PDF 预览';
        frame.src = url;
        frame.style.cssText = 'display:block;width:100%;height:100vh;border:0';
        tabDocument.body.style.cssText = 'margin:0;overflow:hidden';
        tabDocument.body.replaceChildren(frame);
        setTimeout(() => URL.revokeObjectURL(url), 60 * 60 * 1000);
      }
      note.textContent = 'PDF 已打开。';
      note.dataset.kind = 'success';
    } catch (error) {
      const message = error.message || '打开 PDF 失败。';
      note.textContent = message;
      note.dataset.kind = 'error';
      if (tab && !tab.closed && tabDocument) {
        try { tabDocument.body.textContent = 'PDF 生成失败：' + message; } catch {}
      }
    } finally { button.disabled = false; }
  };
}

function bindWordPreview() {
  bindPdfPreview();
  const backdrop = $('#word-preview-backdrop');
  const content = $('#word-preview-content');
  const styles = $('#word-preview-styles');
  const note = $('#word-preview-note');
  const save = $('#word-preview-save');
  const open = $('#markdown-word-preview');
  let generation = 0, current = null;
  const close = () => {
    generation++;
    current = null;
    backdrop.hidden = true;
    content.replaceChildren(); styles.replaceChildren();
    open.focus();
  };
  $('#word-preview-close').onclick = $('#word-preview-done').onclick = close;
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !backdrop.hidden) {
      event.preventDefault(); event.stopPropagation(); close();
    }
  }, true);
  open.onclick = async () => {
    const preview = markdownPreview;
    if (!preview) return;
    const request = ++generation;
    current = null;
    content.replaceChildren(); styles.replaceChildren();
    note.textContent = '正在生成预览…';
    save.disabled = true;
    backdrop.hidden = false;
    $('#word-preview-close').focus();
    try {
      const blob = await makeMarkdownWord(preview);
      const body = document.createElement('div');
      const css = document.createElement('div');
      await window.ImwriterWordRenderer.renderAsync(blob, body, css, {
        className: 'imwriter-word', inWrapper: true, breakPages: true, useBase64URL: true
      });
      if (request !== generation) return;
      content.replaceChildren(...body.childNodes);
      styles.replaceChildren(...css.childNodes);
      current = { preview, blob };
      save.disabled = false;
      note.textContent = '使用当前模板预览。分页和字体显示可能与 Word 略有差异。';
    } catch (error) {
      if (request === generation) note.textContent = error.message || '预览生成失败。';
    }
  };
  save.onclick = async () => {
    if (!current) return;
    save.disabled = true;
    try { note.textContent = await saveMarkdownWord(current.preview, current.blob); }
    catch (error) { note.textContent = error.message || '保存 Word 失败。'; }
    finally { save.disabled = false; }
  };
}

function bindMarkdownPreview() {
  const backdrop = $('#markdown-preview-backdrop');
  const status = $('#markdown-preview-status');
  const close = () => { backdrop.hidden = true; markdownPreview = null; };
  $('#markdown-preview-close').onclick = close;
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  $('#markdown-update').onclick = async () => {
    const preview = markdownPreview;
    if (!preview) return;
    const store = preview.store || 'writingDrafts';
    const draft = (await all(store)).find(item => item.id === preview.id);
    if (!draft) { close(); toast('稿件已不存在'); return; }
    const previous = draft.wordCount ?? '';
    if (Number(previous) !== preview.count) {
      if (store === 'manuscripts') {
        await put(store, {
          ...draft, wordCount: preview.count,
          ...manuscriptWordHistoryFields(draft, preview.count),
          ...manuscriptFinalFields(draft, draft.completedAt, draft.latestFinalAt || draft.completedAt, false, true, preview.count)
        });
      } else {
        const history = Array.isArray(draft.wordCountHistory) ? [...draft.wordCountHistory] : [];
        history.push({ previous, value: preview.count, recordedAt: new Date().toISOString() });
        await put(store, { ...draft, wordCount: preview.count, wordCountHistory: history });
      }
      await render();
      toast('稿件字数已更新');
    } else toast('字数没有变化');
    close();
  };

  $('#markdown-unlink').onclick = async () => {
    if (!markdownPreview) return;
    const store = markdownPreview.store || 'writingDrafts';
    const draft = (await all(store)).find(item => item.id === markdownPreview.id);
    if (draft) {
      await removeMarkdownHandle(draft.id, store);
      const { markdownFile, ...rest } = draft;
      await put(store, rest);
      await render();
    }
    close();
    toast('已解除文件关联');
  };

  $('#markdown-export').onclick = async () => {
    const preview = markdownPreview;
    if (!preview) return;
    const button = $('#markdown-export');
    button.disabled = true;
    status.textContent = '正在生成 Word…';
    status.dataset.kind = 'pending';
    try {
      const blob = await makeMarkdownWord(preview);
      status.textContent = await saveMarkdownWord(preview, blob);
      status.dataset.kind = 'success';
    } catch (error) {
      status.textContent = error.message || '生成 Word 失败。';
      status.dataset.kind = 'error';
    } finally { button.disabled = false; }
  };
}

function bindTodayWriting() {
  const backdrop = $('#today-writing-backdrop');
  const form = $('#today-writing-form');
  const search = form.elements.draftSearch;
  const count = form.elements.wordCount;
  const results = $('#today-writing-results');
  const detail = $('#today-writing-detail');
  const save = form.querySelector('[type="submit"]');
  let drafts = [];
  let selectedId = '';
  let activeIndex = -1;
  const picker = $('#today-writing-picker');
  function positionPicker() {
    const rect = search.getBoundingClientRect();
    results.style.left = `${rect.left}px`;
    results.style.top = `${rect.bottom + 4}px`;
    results.style.width = `${rect.width}px`;
    results.style.maxHeight = `${Math.max(70, Math.min(190, window.innerHeight - rect.bottom - 12))}px`;
  }
  function setPickerOpen(open) {
    if (open) positionPicker();
    results.hidden = !open;
    search.setAttribute('aria-expanded', String(open));
    search.removeAttribute('aria-activedescendant');
    if (!open) activeIndex = -1;
  }
  const close = () => { setPickerOpen(false); backdrop.hidden = true; };
  const selectedDraft = () => drafts.find(item => item.id === selectedId);
  function drawResults(queryText = '') {
    activeIndex = -1;
    search.removeAttribute('aria-activedescendant');
    const query = queryText.trim().toLocaleLowerCase();
    const matches = drafts.filter(draft => String(draft.title || '').toLocaleLowerCase().includes(query));
    results.innerHTML = matches.length ? matches.map((draft, index) =>
      `<button type="button" role="option" tabindex="-1" id="today-writing-option-${index}" aria-selected="${draft.id === selectedId}" class="today-writing-result${draft.id === selectedId ? ' selected' : ''}" data-today-draft="${esc(draft.id)}" aria-pressed="${draft.id === selectedId}">
        <span>${esc(draft.title || '未命名稿件')}</span><small>${formatManuscriptWordCount(draft.wordCount)}</small>
      </button>`).join('') : `<div class="calendar-empty">${drafts.length ? '没有找到匹配的稿件。' : '请先在稿件ing中添加正在写作的稿件。'}</div>`;
  }
  function drawDetail() {
    const draft = selectedDraft();
    detail.hidden = !draft;
    count.disabled = !draft;
    save.disabled = !draft;
    count.value = draft?.wordCount ?? '';
    if (!draft) return;
    $('#today-writing-current').textContent = `当前记录为 ${formatManuscriptWordCount(draft.wordCount)}，保存后记录今天的字数变化。`;
    const entries = (Array.isArray(draft.wordCountHistory) ? [...draft.wordCountHistory] : [])
      .sort((a, b) => (Date.parse(b.recordedAt) || 0) - (Date.parse(a.recordedAt) || 0));
    const timeline = entries.map(entry => {
      const date = new Date(entry.recordedAt);
      const time = Number.isNaN(date.getTime()) ? '时间未记录' : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
      return `<div class="timeline-entry"><strong>字数修改</strong><span>${formatManuscriptWordCount(entry.previous)} → ${formatManuscriptWordCount(entry.value)}</span><span>${writingDeltaMarkup((Number(entry.value) || 0) - (Number(entry.previous) || 0))}</span><small>${esc(time)}</small></div>`;
    }).join('');
    const created = new Date(draft.createdAt);
    const initial = draft.writingTrackedFromCreation && !Number.isNaN(created.getTime())
      ? `<div class="timeline-entry"><strong>建立写作稿件</strong><span>${formatManuscriptWordCount(draft.initialWordCount ?? draft.wordCount)}</span><small>${esc(new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(created))}</small></div>` : '';
    $('#today-writing-timeline').innerHTML = timeline || initial
      ? `<div class="manuscript-timeline">${timeline}${initial}</div>`
      : '<div class="calendar-empty">还没有字数修改记录。</div>';
  }
  $('#today-writing-open').onclick = async () => {
    const data = await dataset();
    drafts = sortedWritingDrafts((data.writingDrafts || []).filter(draft => !isWritingDraftFinalized(draft, data.manuscripts)));
    form.reset();
    selectedId = '';
    setPickerOpen(false);
    drawResults();
    drawDetail();
    backdrop.hidden = false;
    $('#today-writing-close').focus();
  };
  function chooseDraft(id) {
    const draft = drafts.find(item => item.id === id);
    if (!draft) return;
    selectedId = id;
    search.value = draft.title || '未命名稿件';
    setPickerOpen(false);
    drawDetail();
    count.focus();
  }
  function openPicker() {
    if (!results.hidden) return;
    drawResults(selectedDraft() && search.value === (selectedDraft().title || '未命名稿件') ? '' : search.value);
    setPickerOpen(true);
  }
  search.addEventListener('focus', openPicker);
  search.addEventListener('click', openPicker);
  search.oninput = () => {
    selectedId = '';
    drawDetail();
    drawResults(search.value);
    setPickerOpen(true);
  };
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !results.hidden) {
      event.preventDefault();
      event.stopPropagation();
      setPickerOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openPicker();
      const options = $$('[data-today-draft]', results);
      if (!options.length) return;
      activeIndex = event.key === 'ArrowDown' ? (activeIndex + 1) % options.length : (activeIndex <= 0 ? options.length - 1 : activeIndex - 1);
      options.forEach((option, index) => option.classList.toggle('keyboard-active', index === activeIndex));
      search.setAttribute('aria-activedescendant', options[activeIndex].id);
      options[activeIndex].scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && !results.hidden) {
      event.preventDefault();
      const options = $$('[data-today-draft]', results);
      if (options.length && (activeIndex >= 0 || options.length === 1)) chooseDraft(options[Math.max(0, activeIndex)].dataset.todayDraft);
    }
  });
  results.addEventListener('mousedown', event => event.preventDefault());
  results.onclick = event => {
    const button = event.target.closest('[data-today-draft]');
    if (button) chooseDraft(button.dataset.todayDraft);
  };
  document.addEventListener('pointerdown', event => {
    if (!picker.contains(event.target)) setPickerOpen(false);
  });
  picker.addEventListener('focusout', event => {
    if (!picker.contains(event.relatedTarget)) setPickerOpen(false);
  });
  window.addEventListener('resize', () => { if (!results.hidden) positionPicker(); });
  window.addEventListener('scroll', () => { if (!results.hidden) positionPicker(); }, true);
  $('#today-writing-close').onclick = $('#today-writing-cancel').onclick = close;
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  form.onsubmit = async event => {
    event.preventDefault();
    const draft = (await all('writingDrafts')).find(item => item.id === selectedId);
    if (!draft) { toast('稿件已不存在，请重新选择'); close(); return; }
    const value = Number(count.value);
    if (!Number.isInteger(value) || value < 0) return;
    const previous = draft.wordCount ?? '';
    if (Number(previous) === value) { toast('字数没有变化'); close(); return; }
    const history = Array.isArray(draft.wordCountHistory) ? [...draft.wordCountHistory] : [];
    history.push({ previous, value, recordedAt: new Date().toISOString() });
    await put('writingDrafts', { ...draft, wordCount: value, wordCountHistory: history });
    close();
    toast('今日写作记录已保存');
    render();
  };
}

async function openWritingDraft(id) {
  const drafts = await all('writingDrafts');
  const draft = id ? drafts.find(item => item.id === id) : null;
  const form = $('#manuscript-form');
  editingWritingDraft = true;
  form.reset();
  form.elements.id.value = draft?.id || '';
  form.elements.title.value = draft?.title || '';
  form.elements.genre.value = draft?.genre ? (manuscriptCategory(draft) || '其他') : '';
  form.elements.wordCount.value = draft?.wordCount ?? '';
  form.elements.notes.value = draft?.notes || '';
  form.elements.completedAt.closest('label').hidden = true;
  form.elements.latestFinalAt.closest('label').hidden = true;
  $('#manuscript-modal-title').textContent = draft ? '编辑写作稿件' : '新增写作稿件';
  $('#manuscript-modal-backdrop').hidden = false;
}

async function saveWritingDraft(form) {
  const id = form.elements.id.value || uid();
  const drafts = await all('writingDrafts');
  const existing = drafts.find(item => item.id === id);
  const rawCount = form.elements.wordCount.value;
  const count = rawCount === '' ? '' : Number(rawCount);
  const changes = Array.isArray(existing?.wordCountHistory) ? [...existing.wordCountHistory] : [];
  if (existing && String(existing.wordCount ?? '') !== String(count)) {
    changes.push({ previous: existing.wordCount ?? '', value: count, recordedAt: new Date().toISOString() });
  }
  await put('writingDrafts', {
    ...existing,
    id,
    title: form.elements.title.value.trim(),
    genre: form.elements.genre.value,
    notes: form.elements.notes.value.trim(),
    wordCount: count,
    initialWordCount: existing?.initialWordCount ?? (existing ? existing.wordCount : count),
    wordCountHistory: changes,
    createdAt: existing?.createdAt || new Date().toISOString(),
    writingTrackedFromCreation: existing ? Boolean(existing.writingTrackedFromCreation) : true
  });
  editingWritingDraft = false;
  $('#manuscript-modal-backdrop').hidden = true;
  toast(existing ? '写作稿件已更新' : '写作稿件已添加');
  render();
}

async function deleteWritingDraft(id) {
  const draft = (await all('writingDrafts')).find(item => item.id === id);
  if (!draft) return;
  const confirmed = await confirmDeletion({
    heading: '确认删除写作稿件',
    copy: `将删除写作清单中的「${draft.title}」及其写作记录。请输入「确认」继续。`,
    hint: '确认', expected: '确认'
  });
  if (!confirmed) return;
  await remove('writingDrafts', id);
  await removeMarkdownHandle(id);
  toast('写作稿件已删除');
  render();
}

async function showWritingDraftTimeline(id) {
  const draft = (await all('writingDrafts')).find(item => item.id === id);
  if (!draft) return;
  const entries = [];
  for (const entry of Array.isArray(draft.finalHistory) ? draft.finalHistory : []) {
    if (entry.wordChange) entries.push({ ...entry.wordChange, recordedAt: entry.recordedAt });
  }
  for (const entry of Array.isArray(draft.wordCountHistory) ? draft.wordCountHistory : []) {
    if (!entries.some(item => Math.abs(Date.parse(item.recordedAt) - Date.parse(entry.recordedAt)) < 1000)) entries.push(entry);
  }
  entries.sort((a, b) => (Date.parse(b.recordedAt) || 0) - (Date.parse(a.recordedAt) || 0));
  $('#manuscript-timeline-title').textContent = `${draft.title} · 写作记录`;
  $('#manuscript-timeline-content').innerHTML = `<div class="manuscript-timeline">${entries.length ? entries.map(entry => {
    const date = new Date(entry.recordedAt);
    const time = Number.isNaN(date.getTime()) ? '时间未记录' : new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
    return `<div class="timeline-entry"><strong>字数修改</strong><span>从 ${formatManuscriptWordCount(entry.previous)} 改为 ${formatManuscriptWordCount(entry.value)}</span><span>${writingDeltaMarkup((Number(entry.value)||0)-(Number(entry.previous)||0))}</span><small>${esc(time)}</small></div>`;
  }).join('') : '<div class="calendar-empty">还没有字数修改记录。</div>'}</div>`;
  openManuscriptTimelineDialog();
}

async function finalizeWritingDraft(id) {
  const data = await dataset();
  const draft = data.writingDrafts.find(item => item.id === id);
  if (!draft) return;
  if (data.manuscripts.some(item => item.id === draft.manuscriptId)) {
    toast('这篇稿件已定初稿');
    return;
  }
  const manuscriptId = uid();
  const date = today();
  let linkedFile = draft.markdownFile;
  if (linkedFile && !window.ImwriterDesktop) {
    try {
      const handle = await getSetting(markdownHandleKey(draft.id));
      if (handle) await setSetting(markdownHandleKey(manuscriptId, 'manuscripts'), handle);
      else linkedFile = null;
    } catch { linkedFile = null; }
  }
  await put('manuscripts', {
    id: manuscriptId,
    ...(linkedFile ? { markdownFile: linkedFile } : {}),
    title: draft.title,
    genre: draft.genre || '',
    wordCount: draft.wordCount ?? '',
    initialWordCount: draft.wordCount ?? '',
    completedAt: date,
    latestFinalAt: date,
    finalHistory: [],
    wordCountHistory: [],
    notes: draft.notes || '',
    createdAt: new Date().toISOString(),
    writing: false,
    writingTrackedFromCreation: false,
    discarded: false,
    marked: false
  });
  await put('writingDrafts', { ...draft, manuscriptId, initialDraftAt: date });
  toast('初稿已放入我的稿件');
  render();
}


function isWritingDraftFinalized(draft, manuscripts) {
  return Boolean(draft.manuscriptId && manuscripts.some(item => item.id === draft.manuscriptId));
}

function showStatisticsDay(date, data) {
  const submissions = data.submissions.filter(record => String(record.submittedAt || '').slice(0, 10) === date)
    .sort(compareSubmissionNewest);
  const writing = [...(writingActivityByDay(data.writingDrafts || []).get(date) || [])]
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  $('#profile-info-title').textContent = `${date} · 当日记录`;
  $('#profile-info-eyebrow').textContent = 'DAILY ACTIVITY';
  const content = $('#profile-info-content');
  content.innerHTML = `<div class="profile-info-grid">
    ${submissions.length ? `<div class="profile-info-row"><span>投稿记录</span><strong>${submissions.length} 条</strong></div>
      ${submissions.map(record => {
        const { manuscript, journal } = lookup(data, record);
        return `<article class="manuscript-history-entry"><strong>${esc(manuscript?.title || '未命名稿件')}</strong>
          <small>${profileDisplayNameMarkup(journal)} · ${statusName(statusOf(record))}</small></article>`;
      }).join('')}` : ''}
    ${writing.length ? `<div class="profile-info-row"><span>写作记录</span><strong>${writing.length} 条</strong></div>
      ${writing.map(entry => `<article class="manuscript-history-entry"><strong>${esc(entry.manuscript.title)}</strong>
        <small>${formatManuscriptWordCount(entry.previous)} 改为 ${formatManuscriptWordCount(entry.value)} · ${writingDeltaMarkup(entry.change)}</small></article>`).join('')}` : ''}
  </div>`;
  $('#profile-info-backdrop').hidden = false;
}
