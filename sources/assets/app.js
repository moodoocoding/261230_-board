'use strict';
const $=s=>document.querySelector(s), esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const ico=(name,size=20)=>`<svg class="icon" data-icon="${name}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`
const mini=(act,icon,txt,cls='')=>`<button class="mini ${cls}" data-act="${act}" title="${txt}" aria-label="${txt}">${ico(icon,20)}</button>`
const cash=v=>v==null?'미정':v.toLocaleString('ko-KR')+'원',pad=n=>String(n).padStart(2,'0')
function today(){const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())}
let TODAY=today()
const date=(s)=>new Date(s+'T12:00:00'), iso=(m,n)=>[m.getFullYear(),pad(m.getMonth()+1),pad(n)].join('-')
const dt=s=>`${Number(s.slice(5,7))}월 ${Number(s.slice(-2))}일`,short=s=>s.slice(5).replace('-','.'),week='일월화수목금토'
const names={home:'대시보드',plan:'계획서',members:'회원 명단',events:'일정',work:'결과물 수합',money:'예산 현황',transactions:'예산지출 세부내역',proof:'증빙자료',task:'할 일'}
const cat={plan:'계획서',members:'회원',events:'일정',work:'결과물',money:'예산',proof:'증빙',task:'기타'}
const phases=['운영 준비','공동연구','구매·행사','성과·마감']
const phaseInfo=[
 ['선정 직후 ~ 4월','선정 공문과 계획서 확인','회원·자문 명단 확정','운영 현황과 서약서 제출','지원금 입금 확인','수정 계획 확정 및 게시'],
 ['4 ~ 10월','비전 공유회와 집필 분담','공동 수업안 초안 검토','중간 협의와 적용 사례 수집','교사용 누리집 게시 기록','수업 적용 후 보완'],
 ['10 ~ 11월 집중','도서 주문과 수령 확인','개발 워크숍과 지출 정리','물품 신청과 수령 확인','역량 강화 연수와 강사료 지급'],
 ['11 ~ 12월','수업꾸러미 검수와 보급','일반화 자료 게시와 결과보고','거래 대조와 증빙 편철','공문 제출과 보완','보관과 다음 연도 준비']]
const moneyTypes=['연구활동비','연구회의비','업무추진비','여비','문헌비','사용료·임대료','인쇄비·수용비','공공요금 등 잡비']
let root,year,group,members,plans,currentPlan,events,works,expenses,tasks,db,docs,orders,income,historyLog,proofRows,deadlines
let view='home',pick=TODAY,month=date(TODAY),taskFilter='open',filter='',draft=null,noticeTimer,focusBefore=null
let seq=0;const pending=new Map()
const bridge=window.chrome.webview
bridge.addEventListener('message',e=>{
 const {id,value,error}=e.data,p=pending.get(id)
 if(!p)return
 pending.delete(id)
 if(error)p.reject(new Error(error));else p.resolve(value)
})
function rpc(op,data={}){return new Promise((resolve,reject)=>{
 const id=++seq;pending.set(id,{resolve,reject});bridge.postMessage({id,op,data})
})}
function fail(e){const msg=e?.message||String(e);if($('.error'))error(msg);else alert(msg)}
window.addEventListener('unhandledrejection',e=>{fail(e.reason);e.preventDefault()})
window.addEventListener('error',e=>fail(e.error||e.message))
function blank(group){
 return {group,members:[],task:[],plan:[],work:[],events:[],money:[],income:[],docs:[],orders:[],history:[],submissions:[],base:0,stages:{},alloc:Array(8).fill(0),ledgerFiles:[],report:{}}
}
const sum=(items,field='amount')=>items.reduce((s,t)=>s+(t[field]||0),0)
const paid=()=>sum(expenses)-sum(expenses,'refund')
const net=r=>r.amount-(r.refund||0)
const included=r=>r.included??net(r)
const received=()=>sum(income)
const interest=()=>sum(income.filter(i=>i.type==='이자·할인'))
const planned=()=>reserved()
const requirements=()=>works.flatMap(w=>w.parts.filter(p=>p.required))
const final=()=>requirements().filter(p=>p.state==='최종 확정').length
const proofOf=i=>docs.filter(d=>d.links.includes(i))
const missing=()=>proofRows.filter(e=>!e.ref).length
const ownerNames=w=>w.owners.map(i=>members[i]?.name).filter(Boolean).join(', ')||'미배정'
const taskTitle=(r,k)=>k==='work'?'결과물 확인 · '+r.name:k==='proof'?'영수증 등록 · '+r.name:r.name
const annualDay=()=>String(group.year)===TODAY.slice(0,4)?TODAY:group.start
const chooseDay=d=>{pick=d;month=date(d)}
const stageIndex=()=>group.stage==null?Math.min(3,group.year<Number(TODAY.slice(0,4))?3:group.year>Number(TODAY.slice(0,4))?0:date(TODAY).getMonth()<3?0:date(TODAY).getMonth()<9?1:date(TODAY).getMonth()<11?2:3):group.stage
function bind(reset=false){
 year=root.years[root.active]
 if(!year)return
 hydrate(year)
 group=year.group;members=year.members;plans=year.plan;currentPlan=plans[year.base];events=year.events;works=year.work;expenses=year.money;docs=year.docs;orders=year.orders;income=year.income;historyLog=year.history
 tasks=year.task.slice()
 works.forEach((w,i)=>{
  w.who=ownerNames(w)
  const parts=w.parts.filter(p=>p.required)
  w.state=parts.every(p=>p.state==='최종 확정')?'최종 확정':parts.some(p=>p.state==='보완 요청')?'보완 요청':parts.some(p=>p.state==='미제출')?'미제출':'검토 중'
  if(w.state!=='최종 확정')tasks.push({name:taskTitle(w,'work'),kind:'work',link:i,date:w.date,auto:true})
 })
 expenses.forEach((r,i)=>{
  r.ref=proofOf(i).find(d=>paymentDoc(d)&&submitted(d)&&actualType(d,r)===requirementsFor(r)[0])?.file.name||''
 })
 preflightTasks()
 proofRows=expenses.filter(r=>net(r)>0)
 if(members.length<=1&&currentPlan?.files?.some(f=>/\.(hwpx?|xlsx?)$/i.test(f.name)))tasks.push({name:'보관한 계획서에서 명단·예산 읽기',kind:'plan',date:group.start,auto:true,setup:'analyze:'+year.base+':'+currentPlan.files.findIndex(f=>/\.(hwpx?|xlsx?)$/i.test(f.name))})
 if(!plans.length)tasks.push({name:'선정 계획서 등록',kind:'plan',date:group.start,auto:true,setup:'add:plan'})
 if(members.length<=1&&!year.rosterDate)tasks.push({name:'회원 명단 확인',kind:'members',date:group.start,auto:true,setup:'go:members'})
 if(group.budget==null||year.alloc.reduce((s,n)=>s+n,0)<group.budget)tasks.push({name:'연구 예산 편성 확인',kind:'money',date:group.start,auto:true,setup:'allocation'})
 if(!events.length)tasks.push({name:'첫 제출 기한 등록',kind:'events',date:group.start,auto:true,setup:'add:events'})
 deadlines=[...events.filter(e=>e.status!=='취소'),...tasks.filter(t=>!t.done&&!t.setup&&t.kind!=='proof')]
 db={plan:plans,members,events,work:works,money:expenses,proof:expenses,task:tasks}
 if(reset){homeTab='first';evidenceView={status:'',kind:'',query:''};resetJournal();sheetFocus='';chooseDay(annualDay());filter='';view='home';taskFilter='open';receipt=0}
}
let writes=Promise.resolve()
function persist(){
 for(const y of Object.values(root.years))hydrate(y)
 const data=structuredClone(root)
 writes=writes.catch(()=>{}).then(()=>rpc('save',data))
 return writes
}
async function commit(msg='저장했습니다.',next){
 bind()
 document.body.inert=true
 try{await persist()}
 catch(e){root=await rpc('load');bind(true);end();if(year)render();else setup(0);alert('저장하지 못했습니다. 이전 기록을 다시 열었습니다. '+e.message);return}
 finally{document.body.inert=false}
 const back=(focusBefore||document.activeElement)?.closest('.homePage [data-act]')?.dataset.act
 end()
 if(!next||view==='home')render()
 if(next)next()
 notify(msg)
 if(back&&!m.open&&view==='home'){
  const target=[...document.querySelectorAll('.homePage [data-act]')].find(b=>b.dataset.act===back)
  const fallback=$('#homeChoice')?.offsetWidth?$('#homeChoice'):$('#homeTabs [aria-selected=true]')
  ;(target||fallback)?.focus({preventScroll:true})
 }
}
function logChange(type,text,record=null){
 historyLog.unshift({at:today()+' '+new Date().toTimeString().slice(0,5),type,text,record})
}
const filesFor=r=>r?.files||[]
function linked(files=[],mode='open'){
 return files.map(f=>`<div class="bundle"><button type="button" data-act="file:${f.hash}" title="열기">${ico('file',16)} ${esc(f.name)}</button>${approvedFiles(f)?btn('preview:'+f.hash,'미리보기','textbtn'):''}<button type="button" data-act="download:${f.hash}" title="사본 저장">저장</button></div>`).join('')
}
function findFile(key,node=root){
 if(node&&typeof node==='object'){if(node.hash===key)return node;for(const n of Object.values(node)){const found=findFile(key,n);if(found)return found}}
}
function btn(act,t,style='btn'){return `<button type="button" data-act="${act}" class="${style}">${t}</button>`}
function extra(k){
 const menu={
 members:[['memberMatrix','회원별 활동표'],...(planTables().length?[['fromPlan:members','계획서 명단 가져오기']]:[]),['importPeople','파일로 추가'],...(year.undoRoster?[['undoRoster','가져오기 되돌리기']]:[]),['roster',year.rosterDate?'확정 명단 보기':'명단 확정'],['csv:members','명단 내보내기']],
 plan:[['reports','보고·정산'],['history','변경 이력']],
 work:[['memberMatrix','회원별 수합 현황'],['csv:work','분담표 내보내기']],
 events:[['ideas','일정 후보 '+year.ideas.filter(a=>!events.some(e=>e.idea===a.id)).length+'건'],['csv:events','일정 내보내기']],
 money:[['prepList','집행 준비 '+year.preps.length+'건'],['bankEntry','거래표 입력'],['groups','정산 묶음'],['allocation','편성·변경'],['deposits','입금'],['orders','구매·수령'],['reports','정산·출력']],
 proof:[['receiptPages','전표 모음 연결'],['bindLetters','내부공문 연결'],['allProof','전체 증빙 '+docs.length+'개'],['inbox','미연결 '+docs.filter(d=>!d.links.length).length+'건'],['attach:-1','증빙 먼저 보관'],['reports','증빙 PDF']]
 }
 const glyphs={memberMatrix:'grid',fromPlan:'plan',importPeople:'import',roster:'approval',csv:'download',ideas:'events',reports:'closeout',history:'clock'}
 return '<div class="links moduleTools">'+menu[k].map(([a,t])=>{
  const name=glyphs[a.split(':')[0]]
  return btn(a,(name?ico(name,16):'')+t)
 }).join('')+'</div>'
}
const statusTag=(name,c='')=>`<span class="tag ${c}">${esc(name)}</span>`,tag=k=>statusTag(cat[k],k)
const stamp=s=>s===TODAY?'오늘':(date(s)-date(TODAY))===86400000?'내일':dt(s)
const byDate=(a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||'')
const addBtn=(type,title='등록')=>`<button class="btn primary" data-act="add:${type}">${ico('plus',19)}${title}</button>`
const options=(values,v)=>values.map(item=>{const [id,text]=Array.isArray(item)?item:[item,item];return `<option value="${esc(id)}" ${String(id)===String(v)?'selected':''}>${esc(text)}</option>`}).join('')
const tip=txt=>`<div class="empty"><span class="emptyGlyph">${ico('empty',23)}</span>${txt}</div>`
function notify(t){clearTimeout(noticeTimer);$('#notice').textContent=t;$('#notice').className='on';noticeTimer=setTimeout(()=>$('#notice').className='',2600)}
let budgetOpen=true
function budgetNav(){
 const current=view==='money'||view==='transactions'
 const child=(k,icon)=>`<button class="navb budgetChild ${view===k?'active':''}" ${view===k?'aria-current="page"':''} data-act="go:${k}" title="${names[k]}" aria-label="${names[k]}">${ico(icon,18)}<span>${names[k]}</span></button>`
 return `<button class="navb budgetParent ${current?'here':''}" data-act="toggleBudget" aria-controls="budgetChildren" aria-expanded="${budgetOpen}">${ico('money',21)}<span>예산 관리</span>${ico('drop',16)}</button>
 <div id="budgetChildren" class="${budgetOpen?'':'closed'}">${child('money','trend')}${child('transactions','list')}</div>`
}
function shell(){
 const outstanding=proofSummary().filter(t=>!t.clear).length
 const nav=k=>`<button class="navb ${view===k?'active':''}" ${view===k?'aria-current="page"':''} data-act="go:${k}" title="${names[k]}">${ico(k,21)}<span>${names[k]}</span>${k==='proof'&&outstanding?'<span class="badge">'+outstanding+'</span>':''}</button>`
 $('#side').innerHTML=`<button class="logo" data-act="go:home" aria-label="연구회 보드 홈">${$('#logo').innerHTML}<b>연구회 보드</b></button>
 <nav aria-label="주요 메뉴">${nav('home')}<div class="navlabel">연구회 운영</div>${['plan','members','events','work'].map(nav).join('')}
 <div class="navlabel">회계 관리</div>${budgetNav()}${nav('proof')}</nav><div class="spacer"></div>
 <button class="navb" title="보고·정산" data-act="reports">${ico('closeout')}<span>보고·정산</span></button>
 <button class="navb" title="연구회 설정" data-act="prefs">${ico('prefs')}<span>연구회 설정</span></button>
 <button class="identity" data-act="about" title="저장 및 백업"><span class="avatar">${esc(group.chair[0])}</span><span class="fill clip">${esc(group.chair)} 회장<small><i class="savedDot"></i>내 PC에 저장</small></span>${ico('archive',18)}</button>`
 $('#top').innerHTML=`<div class="row fill">${mini('sidebar','panel','메뉴 접기 또는 펼치기')}<span class="vert"></span><h1 class="clip">${esc(group.name)}</h1><button class="year" data-act="years">${group.year}년 ${ico("drop",14)}</button></div>
 <div class="row toolbar"><button class="search" aria-label="통합 검색" data-act="search">${ico('search',18)}<span>통합 검색</span><kbd>Ctrl K</kbd></button>
 ${mini('alerts','bell','알림',tasks.some(t=>!t.done&&t.date<=TODAY)||proofSummary().some(v=>!v.clear)?'mark':'')}
 ${view==='home'?`<button class="btn primary" data-act="new" aria-haspopup="true" aria-expanded="false" aria-label="새로 등록">${ico('plus',19)}<span>새로 등록</span>${ico('drop',15)}</button>`:''}</div>`
}
const awaitingReview=t=>t.auto&&t.kind==='work'&&works[t.link]?.state==='검토 중'
const dueToday=t=>!awaitingReview(t)&&!t.setup&&t.kind!=='proof'&&!t.done&&t.date===TODAY
function banner(){
 const n=tasks.filter(dueToday).length,late=tasks.filter(t=>!t.done&&!awaitingReview(t)&&(t.date<TODAY||t.setup||t.kind==='proof')).length,stage=stageIndex()
 const finished=i=>reference.slice([0,5,10,14][i],[5,10,14,19][i]).every(t=>year.stages[t.id])
 return `<section class="dashboardHead card"><div class="banner campus">${$('#landscape').innerHTML}<div class="row dt">${ico('events',18)}${String(group.year)===TODAY.slice(0,4)?group.year+'년 '+dt(TODAY)+' '+week[date(TODAY).getDay()]+'요일':group.year+'년 연구회 · '+phases[stage]}</div>
  <h1>${n?'오늘 마감할 일이 <b>'+n+'건</b> 있어요':stage===3?'<b>12월 보고·정산</b>을 준비해요':late?'확인이 필요한 일이 <b>'+late+'건</b> 있어요':tasks.some(t=>!t.done)?'오늘 마감할 일이 없어요':'오늘 할 일을 모두 마쳤어요'}</h1>
 <div class="steps">${phases.map((v,i)=>`<button data-act="phase:${i}" title="${v} 절차 보기" ${i===stage?'aria-current="step"':''} class="stage ${finished(i)?'':i===stage?'live':'future'}"><i>${finished(i)?ico('check',13):''}</i>${v}</button>`).join('<div class="stem"></div>')}</div></div></section>`
}
function ring(value,total,color){
 const pct=total?Math.round(value/total*100):0
 const label=!total?'—':value>total&&pct<=100?'초과':value<total&&pct===100?'<100%':pct+'%'
 return `<span class="ring" style="color:${color}"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" stroke="currentColor" stroke-opacity=".12" stroke-width="7" fill="none"/><circle cx="40" cy="40" r="34" stroke="currentColor" stroke-width="7" fill="none" pathLength="100" stroke-linecap="round" stroke-dasharray="${Math.min(pct,100)} 100" opacity="${pct?1:0}"/></svg><b>${esc(label)}</b></span>`
}
function taskCard(full=false){
 const list=tasks.filter(t=>taskFilter==='all'||(taskFilter==='done'?t.done:taskFilter==='today'?dueToday(t):!t.done)).sort(full?byDate:(a,b)=>Number(dueToday(b))-Number(dueToday(a))||byDate(a,b))
 return `<section class="tasks panel card"><div class="head"><h2 class="row" style="gap:8px">${ico('task',20)}할 일 <span class="count">${list.length}</span></h2>
 <div class="tasktop"><select aria-label="할 일 필터" id="taskfilter">${options([['open','진행 중'],['today','오늘 마감'],['done','완료'],['all','전체']],taskFilter)}</select>${mini('add:task','plus','할 일 추가')}</div></div>
 ${list.slice(0,full?list.length:5).map(t=>`<div class="taskline">${t.auto?'':`<button class="check ${t.done?'done':''}" role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.name)} 완료" data-act="check:${tasks.indexOf(t)}">${t.done?ico('check',16):''}</button>`}<button data-act="detail:task:${tasks.indexOf(t)}" class="taskrow">${tag(t.kind)}<span class="fill clip" title="${esc(t.name)}">${esc(t.name)}${t.context?'<small class="taskPayment">'+esc(t.context)+'</small>':''}</span><span class="date ${!t.setup&&t.date<=TODAY&&!t.done?'hot':''}">${t.setup?"확인":t.auto&&t.kind==="proof"?"미등록":stamp(t.date)}</span>${ico('next',16)}</button></div>`).join('')||tip('해당하는 할 일이 없습니다.')}
 ${full?'':`<button class="more" data-act="go:task">할 일 전체 보기 ${ico('next',15)}</button>`}</section>`
}
function calendarRecords(){
 return view==='home'?[...deadlines,...expenses]:deadlines
}
function calendarTarget(e){
 return expenses.includes(e)?'detail:money:'+expenses.indexOf(e):events.includes(e)?'detail:events:'+events.indexOf(e):'detail:task:'+tasks.indexOf(e)
}
function calendarCaption(e){
 return expenses.includes(e)?[e.time,cash(e.amount)].filter(Boolean).join(' '):e.time||''
}
function calendar(){
 const records=calendarRecords()
 const m=month.getMonth(),y=month.getFullYear(),first=new Date(y,m,1).getDay(),days=new Date(y,m+1,0).getDate(),list=records.filter(e=>e.date===pick).sort(byDate),e=list[0]
 let html=Array.from(week,t=>'<span>'+t+'</span>').join('')
 for(let n=1-first;n<=Math.ceil((days+first)/7)*7-first;n++){
  const d=new Date(y,m,n),s=iso(d,d.getDate()),has=records.some(e=>e.date===s)
  html+=`<button ${s.startsWith(group.year)?"":"disabled"} data-act="pick:${s}" aria-label="${s}${has?' 기록 있음':''}" aria-pressed="${s===pick}" class="${m===d.getMonth()?'':'out'} ${s===TODAY?'today':''} ${s===pick?'chosen':''} ${has?'dot':''}">${d.getDate()}</button>`
 }
 return `<section class="panel cal card"><div class="head"><h2><button data-act="go:events" title="일정 전체 보기">${view==='home'?'':ico('events',20)}${y}년 ${m+1}월${view==='home'?'':' 일정'} ${ico('next',16)}</button></h2><div class="row" style="gap:4px">${m===0?'<span class="mini" aria-hidden="true"></span>':mini('month:-1','prev','이전 달')}<button class="slim" data-act="pick:${annualDay()}">${annualDay()===TODAY?"오늘":"시작일"}</button>${m===11?'<span class="mini" aria-hidden="true"></span>':mini('month:1','next','다음 달')}</div></div><div class="days">${html}</div>
 <button class="agenda" data-act="${list.length>1?'day':e?calendarTarget(e):'add:events'}"><b>${stamp(pick)}</b><span class="clip">${e?esc(e.name)+(list.length>1?' 외 '+(list.length-1)+'건':''):'일정 추가'}</span><span class="muted">${e&&list.length===1?esc(calendarCaption(e)):''}</span>${ico(e?'next':'plus',16)}</button></section>`
}
function render(){if(!year)return;shell();if(view==='proof')return proofPage();if(view==='transactions'){$('#content').innerHTML=journalPage();wireJournal();return}if(view==='money'){$('#content').innerHTML=moneyPage();wireSheet();return}$('#content').innerHTML=view==='home'?`<div class="page stack homePage">${banner()}${homeNumbers()}<div class="maincols">${homeReview()}${calendar()}</div></div>`:view==='task'?`<div class="page stack"><div><button data-act="go:home" class="textbtn">${ico('prev',16)} 대시보드</button></div>${taskCard(true)}</div>`:modulePage();if(view==='home')guardHomeLinks($('.homePage'))}
let receipt=0
const labels={plan:'계획서 등록',members:'회원 추가',events:'일정 등록',money:'지출 등록',work:'과업 등록',proof:'증빙 등록',task:'할 일 추가'}
const descriptions={plan:'올해의 기준 계획서와 이전 버전을 확인합니다.',members:'역할과 소속을 기준으로 참여 명단을 관리합니다.',events:'행사와 제출 기한을 확인하고 활동 내역을 기록합니다.',money:'실제 결제한 지출과 남은 연구비를 확인합니다.',work:'담당자별로 받은 자료를 검토하고 최종본을 확정합니다.',proof:'결제 증빙부터 수령부·등록부·강사 자료까지 집행 건별로 대조합니다.'}
const cols={plan:['문서명','등록일','적용 상태'],members:['이름','소속','구분','담당 과업'],events:['일정명','일자','시각','장소'],work:['과업명','담당자','마감','수합 상태'],money:['지출명','결제일','항목','사전기안','지출액'],proof:['지출명','결제일','등록 상태','지출액']}
const states=['미제출','검토 중','보완 요청','최종 확정']
const groupBy={plan:[],members:['회장','총무','회원','자문'],events:['예정','종료','취소'],work:states,money:['결재 완료','확인 필요'],proof:['미등록','검토 필요','확인 완료']}
const receiptState=r=>net(r)===0?'취소':!r.ref?'미등록':hold(r)||checkProof(expenses.indexOf(r)).length?'검토 필요':'확인 완료'
const pill=s=>statusTag(s,({'최종 확정':'ok','등록':'ok','확인 완료':'ok','검토 필요':'gold','확인 필요':'warn','결재 완료':'ok','기준본':'ok','보완 요청':'gold','미등록':'warn','검토 중':'purple','회장':'ok','예정':'blue','총무':'blue'})[s])
const stateOf=(k,r)=>k==='members'?r.role:k==='events'?(r.status==='취소'?'취소':r.status==='실시'||r.date<TODAY?'종료':'예정'):k==='work'?r.state:k==='plan'?(r===currentPlan?'기준본':'이전 버전'):k==='money'?(hold(r)?'확인 필요':'결재 완료'):receiptState(r)
function lineCells(k,r){
 const label=pill(stateOf(k,r))
 switch(k){
  case 'plan':return [r.date,label]
  case 'members':return [esc(r.school),label,works.filter(w=>w.owners.includes(members.indexOf(r))).length+'건']
  case 'events':return [r.date,esc(r.time),r.status==='취소'?pill('취소'):esc(r.place)||'—']
  case 'work':return [esc(r.who),r.date,label]
  case 'money':return [r.date,r.split?'세목 배분':esc(year.items.find(x=>x.id===r.item)?.name||r.type),pill(hold(r)?'확인 필요':'결재 완료'),cash(net(r))]
  default:return [r.date,label,cash(net(r))]
 }
}
function progressCell(label,value,n,total){
 const color=n>total?'#ffad94':n===total&&total?'#87e5cf':'#b6b9ff'
 return '<div class="progressCell">'+ring(n,total,color)+'<div><small>'+label+'</small><b>'+value+'</b></div></div>'
}
function summary(k){
 const expenses=proofRows
 const sum={
  plan:[['기준 계획서',esc(currentPlan?.name||'미지정')],['등록한 버전',plans.length+'개']],
  members:[['회원',members.filter(r=>r.role!=='자문').length+'명'],['자문',members.filter(r=>r.role==='자문').length+'명'],['전체 인원',members.length+'명']],
  events:[['예정된 일정',events.filter(r=>stateOf('events',r)==='예정').length+'건'],['이번 달',events.filter(r=>r.status!=='취소'&&r.date.slice(0,7)===TODAY.slice(0,7)).length+'건'],['실시한 일정',events.filter(r=>r.status==='실시').length+'건']],
  work:states.map(s=>[s,works.filter(r=>r.state===s).length+'건']),
  money:[['편성 예산',cash(group.budget)],['집행액',cash(paid())],['예산 잔액',cash(group.budget==null?null:group.budget-paid())],['계좌 잔액',cash(received()-paid())],['추가 집행 가능',cash(group.budget==null?null:group.budget-paid()-planned())]],
  proof:[['지출',expenses.length+'건'],...groupBy.proof.map(label=>[label,expenses.filter(r=>receiptState(r)===label).length+'건'])]
 }
 const glyphs={plan:['plan','clock'],members:['members','book','grid'],events:['events','clock','done'],work:['clock','search','edit','done']}
 return '<div class="summary">'+sum[k].map(([name,v],i)=>{
  const label=ico(glyphs[k]?.[i]||'list',16)+name
  if(k==='work'&&i===states.length-1)return progressCell(label,v,works.filter(r=>r.state===states[i]).length,works.length)
  if(k==='events'&&i===2)return progressCell(label,v,events.filter(r=>r.status==='실시').length,events.filter(r=>r.status!=='취소').length)
  return `<div class="${k==='plan'&&!i?'big':''}"><small>${label}</small><b>${v}</b></div>`
 }).join('')+'</div>'
}
function listing(k,rows){
 if(!rows.length)return tip(filter?'조건에 맞는 항목이 없습니다.':({plan:'선정 계획서를 등록하면 일정과 과업에 연결할 수 있습니다.',events:'선정 공문에서 확인한 첫 제출 기한을 등록하세요.',work:'담당자와 마감일을 정하고 필수 결과물을 등록하세요.',money:'실제 지원금은 입금에서, 결제한 내역은 지출 등록에서 입력하세요.',proof:'지출을 먼저 등록하거나 증빙 먼저 보관을 선택하세요.'})[k]||'표시할 항목이 없습니다.')
 return `<div class="tablist"><table><thead><tr>${cols[k].map(h=>`<th class="${h==='지출액'?'amount':''}">${h}</th>`).join('')}<th></th></tr></thead><tbody>${rows.map(r=>{
  const i=db[k].indexOf(r)
  return `<tr data-act="detail:${k}:${i}" class="${k==='proof'&&receipt===i?'hit':''}"><td><button data-act="detail:${k}:${i}">${k==='members'?'<span class="avatar">'+esc(r.name[0])+'</span>':''}<span class="clip">${esc(r.name)}</span></button></td>${lineCells(k,r).map((c,n)=>`<td class="${cols[k][n+1]==='지출액'?'amount':''}">${c}</td>`).join('')}<td>${ico('next',16)}</td></tr>`
 }).join('')}</tbody></table></div>`
}
function receiptPanel(){
 const e=expenses[receipt]
 return `<section class="card panel receiptBox"><div class="line"><h2>증빙 확인</h2>${pill(receiptState(e))}</div>
 <div class="paper"><h3>${esc(e.name)}</h3><div class="line"><span class="muted">결제일</span>${esc([e.date,e.time].filter(Boolean).join(' '))}</div><div class="line"><span class="muted">항목</span>${esc(e.type)}</div><b>${cash(net(e))}</b></div>
  ${proofBox(receipt)} ${btn("attach:"+receipt,"증빙 추가","btn primary")}
 <button class="textbtn" data-act="detail:money:${receipt}">연결된 지출 보기 ${ico('next',15)}</button></section>`
}
function modulePage(){
 const k=view,rows=db[k].filter(r=>(k!=="proof"||net(r)>0)&&(!filter||stateOf(k,r)===filter))
 if(['proof','money','plan'].includes(k))rows.reverse().sort((a,b)=>b.date.localeCompare(a.date))
 if(k==='events')rows.sort(byDate)
 if(k==='proof'&&rows.length&&!rows.includes(expenses[receipt]))receipt=expenses.indexOf(rows[0])
 const tabs=groupBy[k].length?`<select aria-label="목록 필터" id="filter">${options([['','전체 보기'],...groupBy[k]],filter)}</select>`:''
 return `<div class="page stack"><div class="moduleTitle"><div><h1>${names[k]}</h1><p>${descriptions[k]}</p></div>${k==='proof'?'':addBtn(k,labels[k])}</div>
 ${summary(k)}${extra(k)}${k==="money"?budgetWarnings():""}<div class="${k==='events'||k==='proof'?'layout':''}"><section class="card memberpane"><div class="line tabletop"><h3>${filter||'전체'} <span class="green">${rows.length}</span>${k==='members'?'명':'건'}</h3>${tabs}</div>${listing(k,rows)}</section>
 ${k==='events'?'<div class="eventsPane">'+calendar()+'</div>':k==='proof'&&rows.length?receiptPanel():''}</div></div>`
}
const m=$('#modal')
function hideMenu(){$('#menu').hidden=true;$('[data-act="new"]')?.setAttribute('aria-expanded','false')}
function popup(title,body,cls=''){
 hideMenu();m.className=cls
 const section=/예산|입금|지출|정산|결제|회계/.test(title)?'money':/공문|증빙|영수|기안/.test(title)?'proof':/보고|마감|계획/.test(title)?'plan':/명단|회원|참석/.test(title)?'members':/통장|거래표/.test(title)?'bank':/일정/.test(title)?'events':/과업|결과물/.test(title)?'work':null
 const symbol=(cls.includes('wizard')||title==='연구회 설정')?$('#logo').innerHTML:section&&!cls.includes('bankDialog')?ico(section,22):''
 m.innerHTML=`<div class="dh line"><h2 id="dialogTitle">${symbol}${esc(title)}</h2>${mini('close','x','닫기')}</div><div class="db">${body}</div>`
 if(!m.open){focusBefore=document.activeElement;m.showModal()}
 m.scrollTop=0
 ;(m.querySelector('[autofocus]')||m.querySelector('.dh button')).focus({preventScroll:true})
}
function leaveDialog(){
 const back=m.querySelector('#backToScan, #scanBack')
 if(back)back.click()
 else end()
}
function end(){if(!m.open)return;m.close();m.innerHTML='';if(focusBefore?.isConnected)focusBefore.focus({preventScroll:true});focusBefore=null}
function go(k,line=''){
 if(k==='proof')evidenceView={status:'',kind:'',query:''}
 if(k==='transactions')resetJournal(line)
 if(k==='money'||k==='transactions')budgetOpen=true
 if(m.open)end();hideMenu();view=k;filter='';sheetFocus='';if(k==='task')taskFilter='all';if(k==='home')taskFilter='open'
 document.body.classList.remove('expanded');render();window.scrollTo(0,0)
}
const info=rows=>`<div class="details">${rows.map(([l,t])=>`<div><span>${l}</span><b>${esc(t??'—')}</b></div>`).join('')}</div>`
const input=(n,label,v='',type='text',extra='')=>`<label>${label}<input type="${type}" name="${n}" value="${esc(v)}" ${extra} required></label>`
const choice=(n,label,items,current)=>`<label>${label}<select name="${n}">${options(items,current)}</select></label>`
const form=(inner,title,other='')=>`<form class="grid">${inner}<div class="error" role="alert"></div><div class="df sticky">${other}<button type="submit" class="btn primary">${title}</button></div></form>`
const error=t=>{$('.error').textContent=t}
function handle(callback){m.querySelector('form').onsubmit=e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));for(const key in data)if(typeof data[key]==='string'&&!['pass','confirm'].includes(key))data[key]=data[key].trim()
 if([...e.target.querySelectorAll('input[required]:not([type=file])')].some(f=>!f.value.trim()))return error('필수 항목을 채워 주세요.')
 return callback(data,e.target)}}
const opt=(n,l,v='',type='text',extra='')=>input(n,l,v,type,extra).replace(' required>','>')
const memo=(n,l,v='',rows=3)=>`<label>${l}<textarea name="${n}" rows="${rows}">${esc(v)}</textarea></label>`
const cols2=(...v)=>'<div class="twocol">'+v.join('')+'</div>'
const amount=(name,title,v='',req=false)=>(req?input:opt)(name,title,v??'','number','min="'+(req?'1':'0')+'" max="9999999999" step="1"')
const notice=t=>`<p class="hint">${t}</p>`
const picker=(label='첨부 파일',key='files',kind='')=>`<div class="filebox"><b>${label}</b><div class="files" id="${key}"></div>${btn('pickfiles:'+key+':'+kind,ico('file',17)+'파일 선택')}</div>`
let staged={}
function showFiles(key){
 const elem=document.getElementById(key);if(!elem)return
 elem.innerHTML=(staged[key]||[]).map((f,i)=>`<div class="line"><span>${esc(f.name)}</span>${btn('unfile:'+key+':'+i,'제외','textbtn')}</div>`).join('')
}
async function selectFiles(key,kind){
 const chosen=await rpc('pick',{kind})
 const files=staged[key]??=[]
 if(chosen.length&&key==='files'&&getForm()?.existing)getForm().existing.value=''
 for(const f of chosen)if(!files.some(g=>g.hash===f.hash))files.push(f)
 showFiles(key)
 if(chosen.length===1&&getForm()){
   const id=docNumber(chosen[0])
   const k=key==='approvalFiles'?'approval':'official',control=val(getForm(),k)
   if(id&&control&&!control.value&&(!/approval/.test(k)||![...expenses,...year.preps].some(x=>normalizeDoc(x.approval)===normalizeDoc(id)))){
    control.value=id;control.dispatchEvent(new Event('input',{bubbles:true}));notify('파일명에서 문서번호를 읽었습니다. 원문과 대조하세요.')
   }
 }
 if(draft&&key==='initial'){draft.files=files;await persist();await analyzeInitial(chosen)}
}
const startDraft=()=>{const yr=new Date().getFullYear()+(year?1:0);root.draft={step:0,name:'',chair:'',year:yr,start:yr+'-01-01',finish:yr+'-12-31',roster:'',files:[],alloc:Array(8).fill(0)};setup(0)}
const allocFields=(alloc)=>'<div class="moneyrow">'+moneyTypes.map((s,i)=>amount('v'+i,s,alloc?.[i]||'')).join('')+'</div>'
let resetting=false
function resetZone(){
 return '<section class="dangerZone"><div><b>모든 연도 초기화</b><small>자동 백업 후 처음 설정으로 돌아갑니다.</small></div>'+btn('resetAll','전체 초기화','btn dangerButton')+'</section>'
}
function resetAll(){
 const years=Object.keys(root.years)
 popup('연구회 보드 전체 초기화',form(
  notice('이 PC의 연구회 보드에 저장한 모든 연도와 작성 중인 설정을 지웁니다. 회원, 일정, 과업, 예산, 지출, 첨부 사본과 변경 이력이 포함됩니다.')+
  info([['대상 연도',years.length?years.join(', ')+'년':'초기 설정만'],['연구회 수',years.length+'개']])+
  '<p>초기화 전에 Backups 폴더에 복원용 사본을 만듭니다. 백업 확인에 실패하면 초기화를 중단합니다. 원본 파일, 열람용 사본, 내보낸 문서와 백업은 유지됩니다.</p>'+
  input('phrase','계속하려면 ‘전체 초기화’를 입력하세요.','','text','autocomplete="off" placeholder="전체 초기화"'),'전체 초기화',btn('cancelReset','취소')))
 const button=getForm().querySelector('[type=submit]')
 button.classList.add('dangerConfirm');button.disabled=true
 getForm().phrase.oninput=e=>{button.disabled=e.target.value.trim()!=='전체 초기화'}
 handle(async d=>{
  if(resetting||d.phrase!=='전체 초기화')return error('확인 문구가 다릅니다.')
  resetting=true;m.inert=true
  try{
   await writes
   const file=await rpc('resetAll',{phrase:d.phrase})
   if(file===null)return
   end();hideMenu()
   for(const el of ['#side','#top','#content','#menu'])$(el).replaceChildren()
   group=year=members=plans=currentPlan=events=works=expenses=tasks=db=docs=orders=income=historyLog=proofRows=deadlines=draft=null
   root={schema:2,years:{},active:'',draft:null}
   view='home';resetJournal();filter=sheetFocus='';receipt=0;taskFilter='open';staged={};focusBefore=null
   document.body.classList.remove('expanded','compact')
   startDraft()
   if(file)$('#analysis').textContent='초기화를 마쳤습니다. 복원용 백업은 Backups 폴더의 '+file+'입니다.'
  }catch(e){error('초기화를 중단했습니다. '+e.message)}
  finally{resetting=false;m.inert=false}
 })
}
function settings(){
 popup('연구회 설정',form(input('name','연구회명',group.name)+opt('topic','연구 주제',group.topic)+cols2(input('start','운영 시작일',group.start,'date'),input('finish','운영 종료일',group.finish,'date'))+choice('stage','홈에 표시할 운영 단계',[['','월에 따라 표시'],...phases.map((s,i)=>[i,s])],group.stage??'')+notice('회장 이름과 소속은 회원 명단, 지원금은 예산 관리에서 수정합니다.')+'<div class="links">'+btn('years','연도 선택')+btn('about','백업·복원')+btn('history','변경 이력')+'</div>'+resetZone(),'설정 저장'))
 handle(d=>{
  if(d.start>d.finish||!d.start.startsWith(group.year)||!d.finish.startsWith(group.year))return error('운영 기간과 연도를 확인해 주세요.')
  logChange('기본 정보',group.name,{...group});d.stage=d.stage===''?null:Number(d.stage);Object.assign(group,d)
  return commit()
 })
}
function years(){
 popup('운영 연도',`<div class="grid">${Object.entries(root.years).sort().reverse().map(([k,v])=>btn('year:'+k,k+'년　'+esc(v.group.name)+(v===year?'　· 현재':''))).join('')}${btn('newyear',root.draft?'설정 이어서 하기':'다른 연도 시작','btn primary')}</div>`)
}
function backupSettings(){
 popup('저장 및 백업',`<div class="grid">${notice('모든 연도의 기록과 첨부 사본을 이 PC의 사용자 폴더에 보관합니다. 변경한 날 종료 시 최근 자동 백업 3개를 유지합니다. 별도 장치에도 암호화 백업을 저장해 주세요.')}
 ${btn('folder','저장 폴더 열기') }${btn('backup','암호화 백업 만들기','btn primary')}${btn('restore','백업 복원')}${resetZone()}</div>`)
}
function backup(op){
 const restore=op==='restore'
 popup(restore?'전체 백업 복원':'암호화 백업',form(notice(restore?'모든 연도의 기록을 교체합니다. 자동 백업(.sqlite)은 암호를 비워 두세요. 신뢰하는 연구회 보드 백업만 선택하세요.':'암호를 잊으면 복원할 수 없습니다. 이 PC 외의 장소에 보관하세요.')+opt('pass','백업 암호','','password','autocomplete="new-password"')+(restore?'':input('confirm','암호 확인','','password','autocomplete="new-password"')),restore?'백업 선택':'백업 저장',btn('return','취소')))
 handle(async d=>{
  if(!restore&&(d.pass.length<8||d.pass!==d.confirm))return error('8자 이상으로 같은 암호를 두 번 입력해 주세요.')
  await writes;const out=await rpc(op,{pass:d.pass});if(!out)return
  if(restore){root=out;await upgrade();bind(true);end();if(!year){setup(root.draft?.step||0);return}render()}else end()
  notify(restore?'복원을 완료했습니다.':'백업을 저장했습니다.')
 })
}
function historyView(){
 popup('변경 이력',`<div class="grid">${historyLog.map(h=>`<details class="entry"><summary>${esc(h.type)} · ${esc(h.text)}<small>　${esc(h.at)}</small></summary>${historyContent(h.record)}</details>`).join('')||tip('변경 이력이 없습니다.')}</div>`,'wide')
}
function historyContent(o){
 if(!o)return ''
 if(Array.isArray(o))return '<div class="long">'+o.map(t=>esc(t.name+' · '+t.school+' · '+t.role)).join('<br>')+'</div>'
 return info([['이전 이름',o.name],['내부기안 번호',o.approval],['결재 완료일',o.approvedOn],['기준일',o.date||o.start],['소속',o.school],['역할',o.role],['이전 금액',cash(o.amount??o.budget)],['변경 전 편성',o.alloc?.map((x,i)=>moneyTypes[i]+' '+cash(x)).join(', ')],['메모',o.note]])+linked(o.files||[])
}
const eventSelect=i=>choice('event','관련 일정',[[-1,'일정 없는 구매·구독 / 직접 입력'],...events.map((e,n)=>[n,e.date+' · '+e.name+(e.place?' · '+e.place:'')]).filter(([n])=>events[n].status!=='취소'||n===i).sort((a,b)=>b[1].localeCompare(a[1]))],i??-1)
const planSelect=i=>choice('plan','근거 계획서',[[-1,'선택 안 함'],...plans.map((p,n)=>[n,p.name])],i??year.base)
const when=(n,label,v)=>input(n,label,v||annualDay(),'date',`min="${group.year}-01-01" max="${group.year}-12-31"`)
const memberOpts=()=>members.map((r,i)=>[i,r.name+' · '+(r.school||'')+' · '+r.role])
const note=r=>memo('note','메모',r.note)
const linkBtn=(k,r)=>btn('detail:'+k+':'+db[k].indexOf(r),esc(r.name),'textbtn')
function roster(){
 const snap=year.roster
 popup('기준 명단',`<div class="grid">${snap?notice(esc(year.rosterDate)+' 확정 · '+snap.length+'명 / 현재 '+members.length+'명')+historyContent(snap):notice('회원과 자문을 구분해 현재 명단을 보관합니다. 명단을 확정하면 회원 추가와 역할 변경이 잠깁니다. 소속과 이름 정정은 가능합니다.')}
 ${btn('lock',year.locked?'변경 사유를 남기고 잠금 해제':'현재 명단 확정','btn primary')}</div>`)
}
function autoAction(t){
 if(t.setup)return act(t.setup)
 if(t.kind==='proof')return attach(t.link)
 detail(t.kind,t.link)
}
function detail(k,i){
 const r=db[k][i]
 if(k==='task'&&r.auto)return autoAction(r)
 if(k==='proof')return evidenceDetail(i)
 const fields=[],buttons=[],links=[]
 let extra=''
 if(k==='task'){
  fields.push(['마감일',r.date],['유형',cat[r.kind]],['상태',r.done?'완료':'진행 중'])
  buttons.push(btn('go:'+r.kind,names[r.kind]+' 보기'),btn('check:'+i,r.done?'다시 열기':'완료 처리','btn primary'))
 }else if(k==='plan'){
  fields.push(['작성일',r.date],['적용일',r.applied],['연구 주제',r.topic],['공문',r.official],['발송·게시',r.post],['변경 사유',r.reason])
  for(const key of ['events','work','money'])db[key].filter(t=>t.plan===i).forEach(t=>links.push(linkBtn(key,t)))
  if(currentPlan!==r){
   extra=notice('현재 기준본　'+esc(currentPlan?.name)+'<br>적용일　'+esc(currentPlan?.applied||currentPlan?.date)+' → '+esc(r.applied||r.date)+'<br>직접 연결한 기존 행사·과업·지출은 그대로 유지됩니다.')
   buttons.push(btn('base:'+i,'기준본으로 지정','btn primary'))
  }
  buttons.push(btn('revise:'+i,'수정본 등록'))
  filesFor(r).forEach((f,j)=>{if(/\.(hwpx?|xlsx?)$/i.test(f.name))buttons.push(btn('analyze:'+i+':'+j,'보관한 파일 분석 · '+esc(f.name)))})
 }else if(k==='members'){
  fields.push(['소속',r.school],['역할',r.role],['연락처',r.contact],['기준일',r.date],['변경 근거',r.reason])
  fields.push(['학교전화',r.office],['직위',r.position])
  works.filter(w=>w.owners.includes(i)).forEach(w=>links.push(linkBtn('work',w)))
  extra=memberActivity(i)
 }else if(k==='events'){
  const att=Object.values(r.att||{}),tx=expenses.filter(e=>e.event===i)
  fields.push(['분류',r.type],['일시',r.date+' '+r.time],['장소',r.place],['회신 기한',r.replyBy],['대상·출석',att.length+'명 중 '+att.filter(t=>t.actual==='출석').length+'명 출석'],['준비물',r.prep],['진행',r.status],['협의 결과',r.result],['공문',r.official],['연결 지출',cash(tx.reduce((s,e)=>s+net(e),0))])
  fields.push(['사진 설명',r.photo])
  buttons.push(btn('attendance:'+i,'회신·출석','btn primary'),btn('add:money:'+i,'지출 추가'),btn('add:work:'+i,'후속 과업'))
  extra=eventActions(i)
 }else if(k==='money'){
  fields.push(['결제일',[r.date,r.time].filter(Boolean).join(' ')],['결제액',cash(r.amount)],['취소·환불',cash(r.refund||0)],['순지출',cash(net(r))],['정산 포함',cash(included(r))],['차액 근거',net(r)===included(r)?'일치':r.reason||'확인 필요'],['세목',r.type],['관련 일정',events[r.event]?.name],['지급 방법',r.method],['정산 묶음',r.bundle],['공문',r.official])
  extra=proofOf(i).map(f=>`<div class="entry">${esc(f.type)} · ${esc(f.status)}${linked([f.file])}${btn('manageDoc:'+docs.indexOf(f),'연결·검토 상태 수정','textbtn')}</div>`).join('')
  const sale=journalDetails(r)
  fields.push(['운영 항목',year.items.find(v=>v.id===accountLine(r))?.name],['대상',sale.party||null],['단가',sale.price?cash(sale.price):null],['수량',sale.qty||null])
  fields.push(['내부기안 번호',r.approval],['결재 완료일',r.approvedOn],['사전기안',hold(r)||'확인 완료'],['증빙 확인',checkProof(i).join(' · ')||'완료'])
  extra=linked(r.approvalFiles)+extra
  buttons.push(btn('repeat:'+i,'새 집행으로 복제'))
  if(r.split)fields.push(['배분',moneyTypes.map((t,j)=>r.split[j]?t+' '+cash(r.split[j]):'').filter(Boolean).join(', ')])
  buttons.push(btn('attach:'+i,'증빙 추가','btn primary'),btn('refund:'+i,'취소·환불'),btn('split:'+i,'세목 배분'))
 }else if(k==='work'){
  fields.push(['담당자',r.who],['마감일',r.date],['진행 상태',r.state],['차시',r.lesson],['적용·보완',r.applied],['보급 기록',r.post])
  extra=r.parts.map((p,j)=>`<section class="entry"><div class="line"><b>${esc(p.name)} · ${p.required?'필수':'선택'}</b>${pill(p.state)}</div>${p.versions.map((v,n)=>`<div class="box">v${n+1} · ${esc(v.date)} · ${esc(v.state)}<div class="long">${esc(v.note)} ${esc(v.link)}</div>${linked(v.files)}</div>`).join('')}${btn('collect:'+i+':'+j,'접수·검토')}</section>`).join('')
 }
 if(plans[r.plan])fields.push(['계획 근거',plans[r.plan].name+' '+(r.page||'')])
 if(k==='work')buttons.push(btn('part:'+i,'제출 항목 추가'))
 if(k!=='events')buttons.unshift(btn('edit:'+k+':'+i,'수정',buttons.length?'btn':'btn primary'))
 popup(r.name,`<div class="grid">${info(fields)}${r.note?notice(esc(r.note)):''}${linked(filesFor(r))}${extra}${links.length?'<div class="links">'+links.join('')+'</div>':''}<div class="df sticky">${buttons.join('')}</div></div>`,['events','members','work'].includes(k)?'wide':'')
}
function editor(k,i,event,copy){
 if(k==='money')return expenseEditor(i,event,copy)
 if(k==='members'&&year.locked&&i==null)return roster()
 if(k==='work'&&i==null&&events[event]){const e=events[event];copy={name:e.name,plan:e.plan,page:e.page,date:e.date,owners:Object.keys(e.att||{}).filter(j=>e.att[j].actual==='출석').map(Number)}}
 const old=db[k][i],r=old||copy||{},title=copy&&k==='plan'?'수정 계획서 등록':old?names[k]+' 수정':labels[k]
 staged={}
 const day=when('date',['task','work'].includes(k)?'마감일':k==='money'?'결제일':k==='members'?'기준일':'날짜',r.date||(k==='events'?pick:null))
 let body=input('name',k==='task'?'할 일':cols[k][0],copy&&k==='plan'?r.name+' (수정)':r.name,'text','autofocus maxlength="90"')
 if(k==='members')body+=cols2(opt('school','소속',r.school),choice('role','역할',year.locked||r.role==='회장'?[r.role]:['회원','총무','자문'],r.role))+cols2(opt('contact','연락처',r.contact),day)+(old?input('reason','정정·변경 근거',r.reason):'')
 if(k==='members')body=(old?'':choice('inputMethod','입력 방식',['한 명 입력','한글·엑셀 파일','표 붙여넣기'],'한 명 입력'))+body+cols2(opt('office','학교전화',r.office),opt('position','직위',r.position))
 if(k==='events')body+=cols2(day,input('time','시각',r.time||'16:00','time'))+cols2(choice('type','분류',['협의회','워크숍','연수','중간 협의','결과물 마감','행정 제출','기타'],r.type),choice('status','진행',['예정','실시','취소'],r.status))+cols2(opt('place','장소·온라인 주소',r.place),opt('replyBy','회신 기한',r.replyBy,'date'))+opt('prep','준비물',r.prep)+memo('result','활동 내용·결정 사항',r.result,2) +cols2(opt('period','보고서 표시 기간 · 공란은 실제 날짜',r.period),choice('channel','활동 방식',['','대면','온라인','혼합'],r.channel))+cols2(opt('participants','등록부 참석 인원 · 개인 출석 우선',r.participants,'number','min="0" max="9999"'),opt('brief','개요용 요약 · 공란은 활동 내용 사용',r.brief))+opt('photo','사진 설명 · 일시와 장소',r.photo)+picker('등록부·사진·공문 등')
 if(k==='task')body+=cols2(choice('kind','관련 메뉴',Object.keys(cat).filter(c=>c!=='task').map(c=>[c,names[c]]),r.kind),day)
 if(k==='work'){
  body+=cols2(day,opt('lesson','주제·차시',r.lesson))+eventSelect(r.event??event)+`<label>공동 담당자 (Ctrl로 여러 명 선택)<select name="owners" multiple size="4">${memberOpts().map(([idx,name])=>`<option value="${idx}" ${r.owners?.includes(idx)?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`
  if(!old)body+=input('items','필수 제출물 (쉼표로 구분)','지도안, 활동지')
  else body+=memo('applied','교실 적용과 보완 사항',r.applied,2)+opt('post','게시일·채널·게시 번호 또는 주소',r.post)+cols2(opt('postId','일반화 게시물 번호',r.postId),opt('postAuthor','작성자 · 공란은 담당자',r.postAuthor))+opt('postTitle','공개한 자료명 · 공란은 과업명',r.postTitle)
 }
 if(k==='plan')body+=cols2(day,when('applied','적용일',r.applied))+opt('topic','연구 주제',r.topic||group.topic)+opt('reason','변경 사유',copy?'':r.reason)+opt('post','발송 번호·게시일·주소',copy?'':r.post)+picker('계획서·공문')
 if(['events','work','money'].includes(k))body+=cols2(planSelect(r.plan),opt('page','계획서 쪽',r.page))
 if(['events','money','plan'].includes(k))body+=opt('official','관련 공문 번호',copy?'':r.official)
 body+=note(r)
 if(old&&r.files?.length)body+=linked(r.files)
 popup(title,form(body,'저장'),['events','work','money','plan'].includes(k)?'wide':'')
 if(k==='members'&&!old)val(getForm(),'inputMethod').onchange=async e=>{
  const n=e.target.selectedIndex;e.target.selectedIndex=0
  if(n===1)return importScreen()
  if(n===2){popup('표 붙여넣기',form(memo('paste','성명, 소속, 역할, 연락처 순서 또는 머리글 포함','',7),'명단 검토'));handle(d=>memberImport({people:parseText(d.paste)}))}
 }
 if(k==='events'&&copy?.idea&&!r.date)getForm().date.value=''
 if(k==='work'&&!old)getForm().event.onchange=e=>{
   const v=events[+e.target.value],f=getForm();if(!v)return
   if(!val(f,'name').value)val(f,'name').value=v.name
   if(!f.page.value)f.page.value=v.page||''
   if(v.plan>=0)f.plan.value=v.plan
 }
 handle(async(d,f)=>{
  if('event'in d)d.event=Number(d.event)
  if('plan'in d)d.plan=plans[d.plan]?Number(d.plan):-1
  if(k==='work'){
   d.owners=new FormData(f).getAll('owners').map(Number)
   if(!old){d.parts=[...new Set(d.items.split(/[,，]/).map(s=>s.trim()).filter(Boolean))].map(name=>({name,required:true,state:'미제출',versions:[]}))
    if(!d.parts.length)return error('필수 제출물을 입력하세요.')
    delete d.items}
  }
  if(k==='members'){
   if(members.some(t=>t!==old&&matchPerson(t,d)))return error('동일 이름과 소속이 있습니다. 파일 가져오기에서 연락처로 구분하세요.')
   if(r.role==='회장')group.chair=d.name
  }
  if(k==='events'&&copy?.idea)d.idea=copy.idea
  if(staged.files)d.files=[...(old?.files||[]),...staged.files]
  if(old){logChange(names[k],r.name,structuredClone(old));Object.assign(old,d)}
  else {if(k==='task')d.done=false;year[k].push(d)}
  if(k==='events')chooseDay(d.date)
  if(view===k)filter=''
  if(k==='task')taskFilter='open'
  await commit('저장했습니다.',k==='plan'&&d.files?.some(x=>/\.(hwpx?|xlsx?)$/i.test(x.name))?()=>{render();detail('plan',old?i:plans.length-1)}:k==='work'?()=>{render();detail('work',old?i:works.length-1)}:null)
 })
}
function attendance(i){
 const e=events[i],a=e.att||{}
 const html=members.map((r,j)=>{
  const target=a[j]||(e.att?{reply:'대상 아님'}:{reply:r.role==='자문'?'대상 아님':'미회신'})
  return `<div class="attend"><span>${esc(r.name)} <small>${esc(r.school)}</small></span><select aria-label="${esc(r.name)} 회신" name="r${j}">${options(['대상 아님','미회신','참석','불참'],target.reply)}</select><select aria-label="${esc(r.name)} 출석" name="a${j}">${options(['미확인','출석','결석'],target.actual)}</select></div>`
 }).join('')
 popup('회신과 실제 출석',form(`<h3>${esc(e.name)}</h3><div class="box" id="attStats"></div><div class="attend muted"><span>이름 · 학교</span><span>참석 의향</span><span>실제 출석</span></div>${html}`,'출석 저장',btn('register:'+i,'등록부 출력')),'wide')
 const read=()=>{const map={};members.forEach((r,j)=>{let reply=$('[name=r'+j+']').value,actual=$('[name=a'+j+']').value;if(reply!=='대상 아님')map[j]={reply,actual}});return map}
 const stats=()=>{const records=read(),v=Object.values(records);$('#attStats').textContent='대상 '+v.length+'명  ·  참석 예정 '+v.filter(x=>x.reply==='참석').length+'명  ·  실제 출석 '+v.filter(x=>x.actual==='출석').length+'명  ·  미회신 '+(Object.keys(records).filter(k=>records[k].reply==='미회신').map(k=>members[k].name).join(', ')||'없음')}
 m.querySelector('form').onchange=stats;stats()
 handle(()=>{e.att=read();return commit('회신과 출석을 기록했습니다.')})
}
function collect(i,j){
 const w=works[i],p=w.parts[j],last=p.versions.at(-1);staged={}
 popup(p.name,form(when('date','수신·검토일')+choice('state','수합 상태',states.slice(1),p.state==='미제출'?'검토 중':p.state)+picker('새 파일 (기존 파일은 이전 버전에 유지)')+linked(last?.files||[])+opt('link','자료 주소',last?.link,'url')+memo('note','검토 의견·보완 기한')+notice('추가 파일이 없으면 직전 버전의 파일을 유지합니다.'),'반영'))
 handle(d=>{
  d.files=staged.files?.length?staged.files:last?.files||[]
  if(!d.files.length&&!d.link)return error('파일이나 열람 가능한 주소를 등록해 주세요.')
  if(d.link&&!/^https?:\/\//i.test(d.link))return error('웹 주소를 확인해 주세요.')
  p.versions.push(d);p.state=d.state
  return commit('검토 결과를 반영했습니다.',()=>{render();detail('work',i)})
 })
}
function part(i){
 popup('제출 항목 추가',form(input('name','제출 항목')+choice('required','필수 여부',['필수','선택']),'추가'))
 handle(d=>{
  if(works[i].parts.some(p=>p.name===d.name))return error('이미 등록한 항목입니다.')
  works[i].parts.push({name:d.name,required:d.required==='필수',state:'미제출',versions:[]})
  return commit('제출 항목을 추가했습니다.',()=>{render();detail('work',i)})
 })
}
function issues(){
 const messages=[],b=group.budget
 if(b==null)messages.push('지원금 미정')
 if(b!=null&&paid()>b+interest())messages.push('순지출이 지원금과 이자 합계를 넘습니다. 정산 차액을 확인하세요.')
 const food=expenses.reduce((s,r)=>s+allocationOf(r)[2],0)
 if(b!=null&&group.year===2026&&food*10>b*3)messages.push('2026년 업무추진비 30% 한도 초과')
 if(group.year===2026&&b>0&&year.alloc.some(n=>n*10>=b*4))messages.push('편성액 40% 이상인 세목이 있습니다. 적용 기준을 확인하세요.')
 const diff=expenses.filter(r=>included(r)!==net(r)&&!r.reason).length
 if(diff)messages.push('정산 차액 근거 미확인 '+diff+'건')
 if(planned())messages.push('미결제 주문 '+cash(planned()))
 return messages
}
function allocationOf(r){
 if(r.split&&r.split.reduce((a,b)=>a+b,0)===included(r))return r.split
 return moneyTypes.map(t=>t===r.type?included(r):0)
}
function splitExpense(i){
 const r=expenses[i],current=allocationOf(r)
 popup('세목별 정산 배분',form(info([['지출명',r.name],['정산 포함액',cash(included(r))]])+notice('여러 세목에 나눠도 거래와 영수증은 한 건으로 유지됩니다. 금액이나 기본 세목을 바꾸면 다시 배분해 주세요.')+allocFields(current)+'<div class="box" id="splitLeft"></div>','배분 저장'),'wide')
 const f=m.querySelector('form')
 const values=()=>moneyTypes.map((_,n)=>Number(f['v'+n].value))
 const total=()=>values().reduce((a,b)=>a+b,0)
 f.oninput=()=>$('#splitLeft').textContent='남은 금액 '+cash(included(r)-total())
 f.oninput()
 handle(()=>{if(total()!==included(r))return error('세목 합계가 정산 포함액과 일치해야 합니다.')
  logChange('정산 배분',r.name,structuredClone(r));r.split=values();return commit('세목별 배분을 저장했습니다.')})
}
function budgetWarnings(){const a=issues();return a.length?notice(esc(a.join('  /  '))):''}
function deposits(i=-1){
 const t=income[i]||{}
 const prior=`<div class="grid entryList">${income.map((x,j)=>btn('deposits:'+j,esc([x.date,x.type,cash(x.amount),x.party||x.note].filter(Boolean).join(' · ')),'result')).join('')}</div>`
 const body=cols2(when('date','실입금일',t.date),choice('type','세입 구분',['지원금','이자·할인','기타 입금'],t.type))+
  cols2(opt('party','대상 · 입금처',t.party),amount('amount','입금액 (원)',t.amount,true))+
  opt('name','내용',t.name,'text','placeholder="비워두면 세입 구분으로 표시"')+opt('note','비고 · 거래 근거',t.note)+
  notice('기타 입금은 정산 수입에서 제외합니다. 마감 전 비고에 입금 근거를 적어 주세요.')+
  (income.length?`<details><summary>기존 입금 ${income.length}건</summary>${prior}</details>`:'')
 popup(i<0?'입금 관리':'입금 수정',form(body,i<0?'입금 추가':'변경 반영',i<0?'':btn('deposits','새 입금')))
 handle(d=>{d.amount=Number(d.amount);if(i<0)income.push(d);else{logChange('입금 변경',t.type,t);income[i]={...t,...d}}return commit()})
}
function ordersView(i=-1){
 const o=orders[i]||{}
 staged={}
 const related=expenses[o.expense]
 const refundDone=related&&!net(related)
 const receiptType=type=>type===moneyTypes[4]?'도서수령부':type===moneyTypes[6]?'물품수령부':'이용 증빙'
 const shared=related?documentsFor(o.expense,receiptType(o.type)).filter(d=>d.status==='확인 완료'):[]
 const state=o.expense!=null?['결제 완료','수령 확인','반품']:['신청','주문 확정','취소']
 const body=btn('combineOrders','여러 주문을 한 번에 결제')+`<div class="items">${orders.map((r,j)=>btn('orders:'+j,esc(r.name+' · '+r.state+' · '+cash(r.amount)),'result')).join('')}</div>`+
 input('name','품목',o.name)+cols2(choice('owner','신청자',memberOpts(),o.owner),choice('type','세목',moneyTypes,o.type||'문헌비'))+
 cols2(amount('price','단가',o.price,true),amount('qty','수량',o.qty||1,true))+cols2(amount('shipping','배송비',o.shipping),choice('state','상태',state,o.state))+
 eventSelect(o.event)+choice('item','운영 항목',itemOptions(o),o.item)+opt('note','활용 목적·배송·이용 기간',o.note)+cols2(opt('recipient','실제 수령자 (공란은 신청자)',o.recipient),opt('receivedDate','수령 확인일',o.receivedDate,'date'))+picker('수령부·이용 증빙','files','proof')+linked(filesFor(o))+(shared.length?notice('연결 지출에 등록된 수령 자료입니다. 이 신청 건의 수령자와 서명을 확인한 뒤 상태를 바꾸세요.')+linked(shared.map(d=>d.file)):'')+(refundDone?notice('전액 환불한 지출입니다. 수령 대기와 수령부에서 제외합니다.'):'')
 popup('구매 신청 및 수령',form(body,i<0?'신청 추가':'변경 저장',i<0?'':btn('orders','새 신청')+(o.state==='주문 확정'?btn('pay:'+i,'지출로 전환')+btn('divideOrder:'+i,'분할 결제'):o.expense!=null?btn('detail:money:'+o.expense,'연결 지출'):'')),'wide')
 handle(d=>{
  d.owner=Number(d.owner);d.amount=d.price*d.qty+Number(d.shipping||0)
  d.event=+d.event;if(d.item)d.type=year.items.find(a=>a.id===d.item)?.code||d.type
  if(!Number.isSafeInteger(d.amount)||d.amount>9999999999)return error('주문 금액을 확인하세요.')
  d.files=[...filesFor(o),...(staged.files||[])]
  if(d.state==='수령 확인'&&!d.recipient)d.recipient=members[d.owner]?.name||''
  if(d.state==='수령 확인'&&refundDone)return error('전액 환불한 건입니다.')
  if(related&&(d.type!==o.type||d.amount!==o.amount))return error('지출과 연결된 주문입니다. 금액과 세목은 지출 내역을 확인하세요.')
  if(d.state==='수령 확인'&&!d.files.length&&!shared.length)return error('수령 확인 자료를 첨부하거나 연결된 증빙의 검토를 마쳐 주세요.')
  if(i>=0&&year.preps.some(r=>usesOrder(r,i))&&(d.amount!==o.amount||d.state!=='주문 확정'||d.type!==o.type||d.item!==o.item))return error('집행 준비 건을 먼저 취소한 뒤 주문 조건을 변경하세요.')
  if(i<0)orders.push(d);else Object.assign(o,d)
  if(o.expense!=null)for(const file of staged.files||[]){let doc=docs.find(a=>a.file.hash===file.hash);if(!doc)docs.push({file,links:[o.expense],type:receiptType(d.type),status:'확인 필요'});else if(!doc.links.includes(o.expense))doc.links.push(o.expense)}
  return commit('구매 기록을 저장했습니다.',()=>{render();ordersView()})
 })
}
function refund(i){
 const r=expenses[i]
 popup('취소·환불',form(info([['지출',r.name],['결제액',cash(r.amount)]])+amount('refund','누적 취소액 (원)',r.refund||0)+when('refundDate','처리일',r.refundDate)+input('refundNote','처리 근거',r.refundNote)+notice('누적 금액을 한 번만 차감합니다. 정산 포함액은 순지출 이하로 조정합니다.'),'반영'))
 handle(d=>{
  d.refund=Number(d.refund||0);if(d.refund&&(d.refundDate<r.date||d.refundDate>TODAY))return error('취소일은 실제 결제일 이후부터 오늘까지여야 합니다.')
  if(d.refund>r.amount)return error('결제액보다 큰 금액은 취소할 수 없습니다.')
  logChange('취소·환불',r.name+' · '+d.refundNote,structuredClone(r));Object.assign(r,d);r.split=null
  if(r.included!=null)r.included=Math.min(r.included,net(r))
  return commit()
 })
}
function inbox(){
 popup('미연결 증빙',`<div class="grid">${docs.map((d,i)=>d.links.length?'':btn('manageDoc:'+i,esc(d.file.name))).join('')||tip('미연결 자료가 없습니다.')}${btn('attach:-1','파일 추가','btn primary')}</div>`)
}
function submission(){
 staged={}
 popup('제출·게시 기록',form(cols2(when('date','일자'),choice('state','상태',['생성','탑재','공문 발송','접수','보완 요청','재제출','보관']))+input('code','게시 주소·공문 번호·보관 위치')+memo('note','설명과 담당자')+picker('제출 당시 파일 사본'),'기록'))
 handle(d=>{year.submissions.unshift({...d,files:staged.files||[],name:group.name,people:structuredClone(members),amount:sum(grouped())});return commit('제출 기록을 보관했습니다.',reports)})
}
function htmlDoc(title,body){
 return '<!doctype html><html lang="ko"><meta charset="utf-8"><title>'+esc(title)+'</title><style>@page{size:A4;margin:20mm}body{font:16px/1.7 "Malgun Gothic",sans-serif;max-width:850px;margin:32px auto;color:#1c1d31;overflow-wrap:anywhere}h1{border-bottom:2px solid #22265e;padding-bottom:12px}h2{font-size:21px;margin-top:26px}p{white-space:pre-line}table{width:100%;border-collapse:collapse}td,th{border:1px solid #b1b2c3;padding:9px}tr{break-inside:avoid}th{background:#eff0f7}.chapter{break-before:page}.chapter:first-of-type{break-before:auto}</style><body><h1>'+esc(title)+'</h1>'+body+'</body></html>'
}
const tabular=(headers,rows)=>'<table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
async function output(op,k){
 let kind=op,body='',name='',rows=grouped()
 if(['ledger','bundle','finalLedger','finalBundle'].includes(op))return deliver(op)
 if(op==='csv'){
  name=k==='money'?'예산 관리':names[k]
  const values={
   transactions:k==='transactions'?journalCSV():[],
   members:[['이름','소속','역할','휴대전화','학교전화','직위'],...members.map(r=>[r.name,r.school,r.role,r.contact,r.office,r.position])],
   work:[['과업','담당자','기한','제출물','구분','상태'],...works.flatMap(w=>w.parts.map(p=>[w.name,w.who,w.date,p.name,p.required?'필수':'선택',p.state]))],
   events:[['일자','시각','행사','장소','상태','출석'],...events.map(e=>[e.date,e.time,e.name,e.place,e.status,Object.values(e.att||{}).filter(x=>x.actual==='출석').length])],
   money:[['지출일','지출명','세목','결제액','환불','순지출','정산액','차액 근거','관련 공문','증빙','내부기안','결재일','확인 결과','정산행'],...expenses.map(e=>[[e.date,e.time].filter(Boolean).join(' '),e.name,e.type,e.amount,e.refund||0,net(e),included(e),e.reason,e.official,e.ref,e.approval,e.approvedOn,hold(e)||'확인 완료',rows.find(r=>r.indices.includes(expenses.indexOf(e)))?.no])]}
  body=values[k].map(r=>r.map(v=>{let x=String(v??'');if(/^\s*[=+@-]/.test(x))x="'"+x;return '"'+x.replaceAll('"','""')+'"'}).join(',')).join('\r\n')
 }else if(op==='register'){
  const e=events[k];name=e.name+'_등록부'
  const list=members.filter((r,i)=>$('[name=r'+i+']').value!=='대상 아님')
  body=htmlDoc(e.name+' 등록부','<p>'+esc(e.date+' '+e.time+' '+e.place)+'</p>'+tabular(['순','소속','이름','서명'],list.map((r,i)=>[i+1,r.school,r.name,'　'])))
 }else{
  const pub=op==='public'||op==='publicPDF';name=pub?'공개_검토본':'내부_결과보고_원고'
  if(pub&&!year.report.shareActivities&&!year.report.shareText&&!Object.entries(year.report).some(([k,t])=>/^p\d/.test(k)&&t.trim()))return alert('공개할 문안을 먼저 작성하세요.')
  const photos=(op==='reportPDF'||op==='reportDoc'||op==='publicPDF'&&$('#reviewedPhotos')?.checked)?reportPhotos():[]
  body=reportMarkup(pub,photos)
  if(op==='publicPDF'){
    if(!confirm('공개 PDF에 포함할 본문·표와 사진 '+photos.length+'개의 개인정보를 확인하셨나요?'))return
    if(await rpc('pdf',{name:group.year+'_'+name,body,photos,includePhotos:photos.length>0}))alert('공개 검토용 PDF를 저장했습니다. 게시 전에 쪽수와 내용을 확인하세요.')
    return
  }
  if(op==='reportPDF'||op==='reportDoc'){
    const model=reportModel(body)
    const ok=await rpc(op==='reportPDF'?'pdf':'export',{body,model,photos,includePhotos:photos.length>0,kind:'word',name:group.year+'_운영결과보고서_초안',privateDraft:true})
    if(ok)alert('결과보고서 초안을 저장했습니다.')
    return
  }
 }
 const payload={kind,body,rows,group,year:group.year,interest:interest(),name:group.year+'_'+name}
 const ok=await rpc('export',payload)
 if(ok)alert('저장했습니다.'+(body&&kind!=='csv'?' 브라우저에서 열어 인쇄하거나 PDF로 저장할 수 있습니다.':''))
}
function results(items){
 return '<div class="items">'+(items.map(([k,r])=>`<button class="result" data-act="detail:${k}:${db[k].indexOf(r)}">${tag(k)}<span class="fill clip">${esc(r.name)}<small>${esc(k==='members'?r.school+' · '+r.role:[r.date,r.time,k==='money'?cash(r.amount):'',k==='task'?(r.done?'완료':'진행 중'):'',k==='proof'||k==='work'?stateOf(k,r):''].filter(Boolean).join(' · '))}</small></span>${ico('next',16)}</button>`).join('')||tip('해당하는 항목이 없습니다.'))+'</div>'
}
function search(){
 popup('통합 검색','<input autofocus class="searchbox" aria-label="통합 검색" placeholder="업무, 회원, 자료, 지출 검색"><div class="results"></div>')
 const input=$('.searchbox')
 const update=()=>{
  const q=input.value.trim().toLowerCase()
  const items=q?Object.entries(db).filter(([k])=>k!=='proof').flatMap(([k,arr])=>arr.filter(x=>[x.name,x.approval,x.official,x.role,x.school,x.who,x.ref,x.type,x.note,x.party,x.amount,x.date,names[k]].filter(Boolean).join(' ').toLowerCase().includes(q)).map(x=>[k,x])):tasks.filter(t=>!t.done).map(t=>['task',t])
  $('.results').innerHTML=results(items)
 }
 input.oninput=update;input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('.results button')?.click()}};update()
}
function alerts(){
 const rows=tasks.filter(t=>!t.done&&t.date<=TODAY&&!(t.kind==='proof'&&t.auto)).map(t=>['task',t])
 const list=nextActions().proof[1]
 popup('확인할 항목',`<div class="grid"><h3>기한·설정 확인 · ${rows.length}건</h3>${results(rows)}<h3>증빙 보완 · ${list.length}건</h3>${flowActions(list)}</div>`)
}
const reference=[{"id":"W01","action":"① 연도·연구회명·기간·회장을 입력한다. 선정 계획서가 있으면 붙인다. ② 회원과 자문을 구분해 명단을 만든다. ③ 지원금과 항목별 편성액을 입력한다. ④ 요약을 확인하고 ‘운영 시작’을 누른다.","review":"도중에 닫으면 입력하던 단계부터 이어 간다. 미정 금액과 0원, 입금 예정과 실제 입금을 구분한다.","done":"홈에서 첫 제출 기한과 미정인 항목을 확인한다. 다음 실행부터 해당 연도의 홈이 열린다."},{"id":"W02","action":"대표자 전용계좌의 시작 잔액과 개인 거래 연결을 확인한다. 운영 현황에 계좌정보를 적고 회장 서명 서약서와 통장 사본을 각각 PDF로 준비한다.","review":"통장 사본이 그림 파일이면 내용·방향·가독성을 확인해 별도 PDF로 만든다. 공개 자료에서는 제외한다.","done":"서식 1, 서식 2 서명본, 통장 사본 PDF와 공문 발송 기록"},{"id":"W03","action":"협의 내용을 기록한다. 거래내역을 확인하고 예산에 입금 예정일과 실제 입금일을 구분해 적는다.","review":"운영부서 담당자 대상 협의에는 회원 출석 요청을 생성하지 않는다.","done":"협의 메모, 실제 입금액과 거래 연결"},{"id":"W04","action":"운영부서 협의 후 변경이 있으면 중심학교에서 연구정보원과 운영부서에 동시 제출한다. 명단의 역할·인원 차이를 확인하고 확정 당시 버전을 보관한다.","review":"수정 기간 이후에는 명단을 잠근다. 프로필 정정과 회원 교체는 별도로 관리한다.","done":"변경 공문·수정본 또는 변경 없음 기록, 기준 명단"},{"id":"W05","action":"개인정보·글꼴·저작권을 검토한 PDF를 교육연구정보원 홈페이지의 교육연구회 계획서 게시판에 직접 올린다.","review":"게시판은 교직원 로그인이 필요하다. 계획서 공문 발송만으로 탑재 완료 처리하지 않는다.","done":"공개 검토본, 탑재 일시와 게시 근거"},{"id":"W06","action":"일정과 안건을 안내한 뒤 행사에서 회원별 참석 회신을 기록한다. 당일 등록부로 실제 출석을 확인하고, 결정 사항과 후속 과업을 남긴다.","review":"계획 인원과 실제 참석 인원을 분리한다. 오결제와 취소를 연결해 순지출을 확인한다.","done":"등록부·결정 사항·담당 과업·거래 및 영수증"},{"id":"W07","action":"담당자·기한·필수 자료를 정해 안내한다. 받은 파일을 과업에 붙여 수업안·활동지별로 검토한다. 빠진 항목은 해당 담당자에게 다시 요청한다.","review":"두 차시를 묶은 자료는 과업 하나로 관리한다. 미배정 과업에 담당자를 추정해 넣지 않는다.","done":"과업별 초안, 동료 검토 의견과 보완 기한"},{"id":"W08","action":"7월 중간 협의에 쓸 운영 현황과 자료 개발 상태를 묶는다. 질문 중심 사례를 수집하고 컨설팅 의견별 반영 담당과 기한을 둔다.","review":"부서 계획의 중간 협의와 결과보고서의 개별 연구를 구분한다. 협의 개최 여부는 기록으로 확인한다.","done":"중간 점검표, 사례 목록, 수정 이력"},{"id":"W09","action":"게시한 단원·차시의 주소와 자료 버전을 기록한다. 회원이 알려 온 프로필 정정은 확인 후 명단에 반영한다. 회원 자격 변경과 구분한다.","review":"대시보드에서 기존 수업 웹앱을 수정하거나 재배포하지 않는다.","done":"연결 주소·확인일·자료 버전·프로필 검토 이력"},{"id":"W10","action":"수업 적용 사례에 최초 질문, 근거 자료, 답글, 교사 피드백, 작품을 연결한다. 보완 항목을 집필 과업으로 보낸다.","review":"학생 원본은 접근을 제한한다. 사례를 공개할 때에는 비식별 사본과 검토 기록을 다시 확인한다.","done":"비식별 적용 기록·수정 사유·후속 과업"},{"id":"W11","action":"예산에서 신청 회원을 고르고 도서명과 가격을 입력한다. 주문 확정 후 실제 결제와 영수증을 등록하고 학교 배송과 서명한 수령부를 대조한다.","review":"신청 기한과 실제 결제일을 대조한다. 1인 한도를 넘는 신청의 부담 구분도 확인한다.","done":"신청·주문·전표·수령 확인서 연결표"},{"id":"W12","action":"등록부와 협의 결과를 남기고 보완할 과업을 정한다. 카페와 식사를 따로 결제했다면 두 지출로 등록하고 각각 영수증을 붙인다.","review":"결과보고서상 참석 인원과 실제 식비 인원은 각 근거로 확인한다. 체크리스트에 없는 전표도 대조한다.","done":"등록부, 결과 메모, 두 전표와 정산 묶음"},{"id":"W13","action":"신청 마감, 배송비 포함 한도와 해외 배송 제외 조건을 확인한다. 소모품과 소프트웨어 이용료를 구별하고 주문·전표·수령을 연결한다.","review":"신청만으로 잔액을 차감하지 않는다. 개인별 한도와 비소모품 여부를 따로 확인한다.","done":"주문 목록, 물품 수령부 또는 이용 증빙, 지출 분류"},{"id":"W14","action":"연수의 내용과 참석을 기록한다. 지급 공문과 강사카드·교안·송금확인서를 연결한다.","review":"연수일과 지급일, 연수 대상과 실제 참석을 각각 기록한다.","done":"연수 실적, 참석 인원, 강사비와 원고료"},{"id":"W15","action":"필수 자료별로 받은 버전과 보완 요청을 점검한다. 최종본을 묶은 뒤 수업꾸러미 탑재와 성과공유회 참여 근거를 각각 남긴다.","review":"집필 과업 완료 건수와 보급 주제 수는 집계 단위가 다르다.","done":"주제별 보급 이력, 공유회 기록 또는 확인 대기"},{"id":"W16","action":"연구정보원 일반화 자료 게시판에 먼저 올리고 게시물 번호·제목·작성자를 결과보고서에 반영한다. 제출용과 탑재용을 따로 검토하고 공개 보고서를 해당 게시판에 올린다.","review":"일반화 자료 게시물 번호를 보고서 게시 번호나 발송 번호로 재사용하지 않는다.","done":"일반화 자료 게시 정보, 5쪽 이상 결과보고서와 공개본 탑재 근거"},{"id":"W17","action":"통장 거래를 원장과 대조한다. 정산 포함액과 별도 부담액을 확인하고 서식 4의 집행내역을 채운다. 거래 전체 내역과 지출 순서별 증빙을 한 PDF로 만든다.","review":"기타 입금의 근거와 공문 번호·증빙 가독성을 확인한다. 계좌·서명 원본은 공개본에서 뺀다.","done":"정산 XLSX, 원본과 대조한 증빙 PDF, 차액·누락 확인 기록"},{"id":"W18","action":"중심학교에서 담당 기관으로 결과보고서·정산보고서·증빙 PDF를 공문으로 보낸 뒤 발송 번호와 첨부 버전을 기록한다.","review":"내보내기, 탑재, 발송, 접수를 따로 표시한다. 보완할 때에는 해당 파일과 영향을 받는 집계만 다시 검토한다.","done":"공문 발송 근거와 각 첨부 버전, 보완 요청 시 재제출 이력"},{"id":"W19","action":"대표자가 지출 증빙 원본을 5년간 보관할 위치와 담당자를 남긴다. 운영 기록과 첨부 파일을 백업하고 복원한 금액·건수·파일을 확인한 뒤 연도를 닫는다.","review":"이전 계획 본문·회원·학생 자료·금액·마감은 자동 복사하지 않는다. 보관 기한 도래 시 검토 대상으로만 표시한다.","done":"보관대장, 복원 결과, 인수인계 확인"}]
function phase(i){
 const [period,...info]=phaseInfo[i],targets=[['plan','members','plan','money','plan'],['events','work','work','work','work'],['money','events','money','events'],['work','reports','reports','reports','reports']][i]
 const offset=[0,5,10,14][i]
 popup(phases[i],notice('2026년 운영 사례 · '+period+'<br>선정 연도 공문의 실제 기한과 금액을 확인한 뒤 기록하세요.')+'<div class="items">'+info.map((t,n)=>{
 const r=reference[offset+n]
 return `<details class="entry"><summary>${year.stages[r.id]?'✓ ':''}${r.id}　${t}</summary><p>${esc(r.action)}</p>${notice(esc(r.review))}<small>완료 기준　${esc(r.done)}</small><div class="links">${btn(targets[n]==='reports'?'reports':'go:'+targets[n],'관련 화면 열기')+btn('stage:'+i+':'+(offset+n),year.stages[r.id]?'다시 열기':'확인 완료','btn primary')}</div></details>`
 }).join('')+'</div>','wide')
}
function toggleMenu(){
 const menu=$('#menu')
 if(!menu.hidden){hideMenu();return}
 menu.innerHTML='<div class="pop">'+['task','events','work','money','proof','plan','members'].map(k=>`<button data-act="${k==='proof'?'proofs':'add:'+k}">${ico(k,18)}${labels[k]}</button>`).join('')+'</div>'
 menu.hidden=false;$('[data-act="new"]').setAttribute('aria-expanded','true');menu.querySelector('button').focus()
}
async function act(s){
 const [a,k,index]=s.split(':'),i=index===undefined?undefined:Number(index)
 if(a!=='new')hideMenu()
 if(a!=='sidebar'&&a!=='toggleBudget')document.body.classList.remove('expanded')
 switch(a){
  case 'bankScan':return scanBank()
  case 'bankChoose':return scanBank(true)
  case 'bankEntry':return bankEntry()
  case 'bindLetters':return bindLetters()
  case 'reuseLetters':return bindLetters([])
  case 'newLetters':return bindLetters(await rpc('pick',{kind:'proof'}))
  case 'receiptPages':return receiptPages()
  case 'reviewReport':return reviewReport()
  case 'readReport':return readReport()
  case 'checkSheet':return checkSheet()
  case 'replaceSheet':return checkSheet(null,true)
  case 'relinkReport':return relinkReport()
  case 'jump':return m.querySelectorAll('.closingBody>h3')[+k].scrollIntoView({block:'start'})
  case 'prepNote':return preparationNote()
  case 'combineOrders':return combinedPayment()
  case 'divideOrder':return divideOrder(+k)
  case 'prepList':return prepList()
  case 'prep':return expenseEditor(undefined,undefined,{},+k)
  case 'cancelPrep':if(confirm('예정 건을 취소할까요?')){logChange('집행 준비 취소',year.preps[+k].name,year.preps.splice(+k,1)[0]);return commit()}return
  case 'repeat':{const r=expenses[+k];return expenseEditor(undefined,r.event,{name:r.name,item:r.item,type:r.type})}
  case 'discardBudget':delete year.budgetDraft;return commit()
  case 'ideas':return ideasList()
  case 'idea':{const r=year.ideas[+k];return editor('events',undefined,undefined,{...r,idea:r.id,plan:r.plan??year.base,page:r.source})}
  case 'importPeople':return importScreen()
  case 'undoRoster':return undoRoster()
  case 'analyze':return importScreen(plans[+k].files[i],+k)
  case 'groups':return groupEditor()
  case 'allProof':return allProof()
  case 'receiptList':return receiptList()
  case 'draftAll':case 'deliverAll':return exportPackage(a==='deliverAll')
  case 'homeAll':return homeAll()
  case 'homeTab':return changeHomeTab(k)
  case 'reportPart':reports();return act('jump:'+k)
  case 'checkApproval':return focusExpense(+k,'approval')
  case 'checkPrep':return focusExpense(+k,'approval',true)
  case 'explain':return focusExpense(+k,'reason')
  case 'assignLine':return focusExpense(+k,'item')
  case 'openQueue':return openQueue(k)
  case 'memberMatrix':return memberMatrix()
  case 'memberTasks':return memberTasks(+k)
  case 'proofCheck':case 'evidence':return evidenceDetail(+k)
  case 'proofCell':return openEvidence(+k,i)
  case 'addDoc':return attach(+k,-1,proofTypes[i])
  case 'reconcile':return reconcile()
  case 'removeCover':if(['signed','ledgerFiles'].includes(k)){year[k].splice(i,1);return commit('제외했습니다.',reports)}return
  case 'new':return toggleMenu()
  case 'toggleBudget':budgetOpen=!budgetOpen;$('#budgetChildren').classList.toggle('closed',!budgetOpen);$('.budgetParent').setAttribute('aria-expanded',budgetOpen);return
  case 'clearJournal':{const wide=wideBook;resetJournal();wideBook=wide;return render()}
  case 'lineJournal':return go('transactions',sheetFocus)
  case 'go':return go(k)
  case 'phase':return phase(Number(k))
  case 'alerts':return alerts()
  case 'search':return search()
  case 'setup':return root.draft?setup(root.draft.step):startDraft()
  case 'about':return backupSettings()
  case 'resetAll':return resetAll()
  case 'cancelReset':return year?settings():setup(root.draft.step)
  case 'prefs':return settings()
  case 'stage':{const id=reference[i].id;year.stages[id]=!year.stages[id];return commit('확인 상태를 저장했습니다.',()=>phase(+k))}
  case 'years':return years()
  case 'newyear':return root.draft?setup(root.draft.step):startDraft()
  case 'year':root.active=k;bind(true);return commit('운영 연도를 변경했습니다.')
  case 'backup':case 'restore':return backup(a)
  case 'return':return year?backupSettings():setup(root.draft.step)
  case 'folder':return rpc('folder')
  case 'roster':return roster()
  case 'lock':{
   if(year.locked){const reason=prompt('잠금을 해제하는 사유');if(!reason?.trim())return;logChange('잠금 해제',reason,year.roster);year.locked=false}
   else{await rpc('snapshot');year.roster=structuredClone(members);year.rosterDate=TODAY;year.locked=true;logChange('명단 확정',members.length+'명',year.roster)}
   return commit()
  }
  case 'base':logChange('기준 계획서',currentPlan.name,currentPlan);year.base=+k;return commit('기준본을 변경했습니다.')
  case 'revise':return editor('plan',undefined,undefined,plans[+k])
  case 'backstep':return setup(+k-1)
  case 'part':return part(+k)
  case 'collect':return collect(+k,i)
  case 'attendance':return attendance(+k)
  case 'sheetSave':return saveSheet()
  case 'sheetCancel':delete year.sheetDraft;return commit('편성액 수정을 취소했습니다.')
  case 'selectLine':return selectLine(+k<0?'other':year.items[+k].id)
  case 'lineExpense':return lineExpense(+k)
  case 'assignLines':return assignLines()
  case 'fromPlan':return fromPlan(k)
  case 'allocation':return allocation()
  case 'orders':return ordersView(k===undefined?-1:+k)
  case 'pay':{const o=orders[+k];if(o.expense!=null||o.state!=='주문 확정')return;const n=year.preps.findIndex(x=>usesOrder(x,+k));if(n>=0)return expenseEditor(undefined,undefined,{},n);return editor('money',undefined,o.event,{name:o.name,amount:o.amount,type:o.type,item:o.item,order:+k})}
  case 'deposits':return deposits(k===undefined?-1:+k)
  case 'archive':await rpc('snapshot');logChange('보관본',group.year+'년 운영 기록과 첨부 보관');return commit('Backups 폴더에 보관본을 만들었습니다.')
  case 'reports':return reports()
  case 'submission':return submission()
  case 'signed':case 'bank':{const files=await rpc('pick',{kind:'proof'});if(!files.length)return;const list=a==='signed'?year.signed:year.ledgerFiles;if(a==='signed'){if(list.length&&!confirm('기존 정산 서명본을 교체할까요? 기존 파일은 변경 이력에 남습니다.'))return;if(list.length)logChange('서명본 교체',TODAY,{files:clone(list)});list.length=0;year.signKey=signKey()}for(const file of files)if(!list.some(x=>x.hash===file.hash))list.push(file);return commit('사본을 보관했습니다.',a==='bank'&&list.every(x=>/\.pdf$/i.test(x.name))?()=>scanBank():reports)}
  case 'history':return historyView()
  case 'reportPDF':case 'reportDoc':case 'finalLedger':case 'finalBundle':case 'csv':case 'ledger':case 'bundle':case 'register':case 'report':case 'publicPDF':case 'public':return output(a,k)
  case 'preview':try{return await rpc('preview',findFile(k))}catch(e){return alert(e.message)}
  case 'file':case 'download':return rpc('file',{...findFile(k),mode:a==='file'?'open':'save'})
  case 'pickfiles':return selectFiles(k,index)
  case 'unfile':{
    const file=staged[k][i]
    if(k==='initial'&&draft.read.some(r=>r.file.hash===file.hash)&&!confirm('첨부를 제외할까요? 이미 채운 값은 유지됩니다.'))return
    staged[k].splice(i,1);showFiles(k);if(k==='initial'){draft.read=draft.read.filter(x=>x.file.hash!==file.hash);draft.sources=draft.sources?.filter(x=>x.file.hash!==file.hash);setup(0);await persist()}return
  }
  case 'inbox':return inbox()
  case 'attach':return attach(+k)
  case 'manageDoc':return attach(-1,+k)
  case 'split':return splitExpense(+k)
  case 'refund':return refund(+k)
  case 'sidebar':return document.body.classList.toggle(innerWidth<=1000?'expanded':'compact')
  case 'detail':return detail(k,i)
  case 'edit':return editor(k,i)
  case 'add':return editor(k,undefined,i)
  case 'proofs':return proofRows.length?popup('영수증을 연결할 지출',btn('attach:-1','증빙 먼저 보관')+results(proofRows.filter(e=>!e.ref).map(e=>['proof',e]))):attach(-1)
  case 'check':{
   const t=tasks[Number(k)]
   if(t.auto)return autoAction(t)
   t.done=!t.done;return commit(t.done?'할 일을 완료했습니다.':'진행 중으로 되돌렸습니다.')
  }
  case 'close':if(!year)return setup(root.draft.step);return leaveDialog()
  case 'month':month=new Date(month.getFullYear(),month.getMonth()+Number(k),1);pick=iso(month,1);if(iso(month,6)===TODAY)pick=TODAY;render();($('.cal [data-act="'+s+'"]')||$('.cal .chosen'))?.focus({preventScroll:true});break
  case 'pick':pick=k;month=date(k);render();$('.cal .chosen')?.focus({preventScroll:true});break
  case 'day':{
   const rows=calendarRecords().filter(e=>e.date===pick).sort(byDate)
   popup(dt(pick)+' · '+rows.length+'건','<div class="grid">'+flowActions(rows.map(r=>[calendarTarget(r),r.name,calendarCaption(r)]))+btn('add:events','일정 추가')+'</div>')
   return guardHomeLinks(m)
  }
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-act]')
 if(b)act(b.dataset.act);else hideMenu()
})
document.addEventListener('change',e=>{
 if(e.target.id==='homeChoice')changeHomeTab(e.target.value,'select')
 if(e.target.id==='taskfilter'){taskFilter=e.target.value;render();$('#taskfilter').focus({preventScroll:true})}
 if(e.target.id==='filter'){filter=e.target.value;render();$('#filter').focus({preventScroll:true})}
})
document.addEventListener('keydown',e=>{
 if(e.target.matches('#homeTabs [role=tab]')&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
  e.preventDefault()
  const keys=Object.keys(homeTabs),n=keys.length
  return changeHomeTab(keys[e.key==='Home'?0:e.key==='End'?n-1:(keys.indexOf(homeTab)+(e.key==='ArrowRight'?1:-1)+n)%n])
 }
 if(e.key==='Escape'){if(!m.open&&view==='transactions'&&wideBook&&!e.target.matches('input[type=search]'))toggleJournal();document.body.classList.remove('expanded');hideMenu()}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(!m.open)search()}
 if(!$('#menu').hidden&&e.key==='Tab')hideMenu()
 if(!$('#menu').hidden&&['ArrowDown','ArrowUp'].includes(e.key)){
 e.preventDefault();const opts=[...document.querySelectorAll('#menu button')];opts[(opts.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)+opts.length)%opts.length].focus()
 }
})
m.addEventListener('cancel',e=>{e.preventDefault();if(resetting)return;if(year)leaveDialog();else setup(root.draft.step)})
m.addEventListener('click',e=>{if(resetting)return;if(year&&e.target===m){const r=m.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)leaveDialog()}})
async function boot(){
 root=await rpc('load')||{schema:2,years:{},active:'',draft:null}
 await upgrade()
 bind(true)
 if(year)render()
 else if(root.draft)setup(root.draft.step)
 else startDraft()
}
const started=boot()
setInterval(()=>{const now=today();if(now!==TODAY&&!m.open&&year){TODAY=now;chooseDay(annualDay());render()}},30000)

