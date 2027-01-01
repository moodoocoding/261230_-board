// Immutable record IDs back the saved relationships. Array indexes are local view positions only.
const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('')
const clone=x=>structuredClone(x)
const tidy=s=>String(s??'').replace(/\s+/g,'').trim()
const getForm=()=>m.querySelector('form')
const val=(f,k)=>f.elements.namedItem(k)
const fieldsOf=f=>Object.fromEntries(new FormData(f))
const listSum=rows=>rows.reduce((a,x)=>a+(Number(x.amount)||0),0)
const approvedFiles=f=>/\.(pdf|png|bmp|jpe?g)$/i.test(f.name)
function hydrate(y,reading=false){
 for(const field of ['preps','ideas','imports','signed','ledgerFiles','docs','orders','submissions'])y[field]??=[]
 for(const field of ['members','plan','events','work','money','docs','orders','preps','ideas'])for(const r of y[field])r.id??=uid()
 y.items??=moneyTypes.map((name,i)=>({id:uid(),name,code:name,amount:y.alloc[i]||0}))
 
 const each=(a,key,ref,multi=false)=>{
   const ids=y[ref].map(r=>r.id),prop=key+'Ids'
   if(reading&&a[prop]!=null){
     const next=a[prop].map(id=>ids.indexOf(id))
     if(next.includes(-1))throw Error('기존 연결이 손상되었습니다. 백업을 확인하세요.')
     if(multi)a[key]=next;else a[key]=next[0]??-1
   }else if(a[key]!=null){
     const indexes=multi?a[key]:[a[key]]
     if(indexes.some(i=>i!==-1&&!ids[i]))throw Error('자료 연결 오류 · '+ref)
     a[prop]=indexes.filter(i=>i>=0).map(i=>ids[i])
   }
 }
 if(y.plan.length)each(y,'base','plan')
 for(const e of y.events){
   each(e,'plan','plan')
   if(reading&&e.attendanceById)e.att=Object.fromEntries(Object.entries(e.attendanceById).map(([key,v])=>{let n=y.members.findIndex(x=>x.id===key);if(n<0)throw Error('출석부 연결 오류');return [n,v]}))
   if(e.att)e.attendanceById=Object.fromEntries(Object.entries(e.att).map(([i,v])=>[y.members[i].id,v]))
 }
 for(const w of y.work){each(w,'owners','members',true);each(w,'event','events');each(w,'plan','plan')}
 for(const d of y.docs)each(d,'links','money',true)
 for(const o of y.orders){each(o,'owner','members');each(o,'expense','money');each(o,'event','events')}
 for(const r of [...y.money,...y.preps]){
   each(r,'event','events');each(r,'plan','plan');each(r,'order','orders');each(r,'purchases','orders',true)
   if(!r.category)r.category=guessCategory(r.name,r.type)
   if(r.item==null)r.item=proposedItem(y.items,r.type,r.category,r.name)?.id||''
   if(r.bundle&&!r.bundleId){r.bundleId=uid();r.oldBundle=true}
 }
}
async function upgrade(){
 const prior=root.schema===1
 for(const y of Object.values(root.years))hydrate(y,true)
 if(prior){root.schema=2;await persist()}
}
function fieldRow(v,i){
 const match=regex=>v.findIndex(x=>regex.test(tidy(x)))
 const role=match(/직책|역할|담당업무|구분|회원종류/),position=match(/^직$|^직위$/)
 return {name:match(/성명|이름|회원명$|교사명/),school:match(/소속|학교명|근무교/),role,position,contact:match(/휴대|핸드|개인전화|모바일/),office:match(/학교전화|직장전화|학교연락/),other:match(/연락처|전화|전화번호/),header:i}
}
function peopleOf(t,map){
 const out=[]
 for(let n=map.header+1;n<t.rows.length;n++){
   const r=t.rows[n],v=k=>String(r[map[k]]??'').trim()
   let name=v('name'),school=v('school'),role=v('role'),contact=v('contact'),office=v('office')
   if(!contact&&map.contact<0&&map.other!==map.office)contact=v('other')
   if(!name||/^(성명|이름|합계|총계|소계|계|총\s*\d+명)$/.test(name)||name.length>30)continue
   out.push({name,school,contact,office,position:v('position'),role:/자문/.test(role)?'자문':/총무/.test(role)?'총무':/^회장|^대표/.test(role)?'회장':'회원',source:t.name+' '+(n+1)+'행'})
 }
 return out
}
function inferCode(v){
 const s=tidy(v)
 const codes=[/연구활동비|자문료/,/연구회의비|강사|원고/,/업무추진비|협의회|간식|식비|다과/,/여비|교통/,/문헌|도서|서적/,/임대|사용료|구독|라이선스|라이센스|AI/i,/인쇄|수용비|소모품|사무용품/,/공공요금|잡비/]
 return moneyTypes[codes.findIndex(r=>r.test(s))]||''
}
function extract(raw,file){
 const parsed={file,format:raw.format,people:[],items:[],ideas:[],maps:[],basic:{}}
 const b=parsed.basic,unit=/천원/
 for(const t of raw.tables){
  const rows=t.rows
  for(const [i,r] of rows.entries()){
   let h=r.map(tidy)
   for(let j=0;j<h.length;j++){
    const next=r.slice(j+1).find(x=>tidy(x))
    if(!next)continue
    if(/^회원수$/.test(h[j])&&/\d+명/.test(tidy(next)))b.headcount=Number(tidy(next).match(/(\d+)명/)[1])
    if(/^((교육)?연구회명|연구회이름|연구회명칭|연구회명\(칭\))$/.test(h[j]))b.name??=next
    if(/^(연구주제|연구과제명|연구과제)$/.test(h[j]))b.topic??=next
    if(/^(연구기간|운영기간)$/.test(h[j])){
      const dates=next.match(/\d{4}[. -]+\d{1,2}[. -]+\d{1,2}/g)
      if(dates?.length===2)[b.start,b.finish]=dates.map(v=>v.split(/\D+/).map(pad).join('-'))
    }
   }
   const map=fieldRow(r,i)
   if(map.name>=0&&[map.school,map.role,map.other,map.contact].some(n=>n>=0)&&!parsed.maps.some(x=>x.table===t)){
     let next=rows[i+1]||[]
     if(next.some(v=>/학교전화|휴대전화|휴대폰/.test(tidy(v)))&&!next[map.name]){
       Object.assign(map,fieldRow(h.map((v,n)=>tidy(next[n])||v),i+1))
     }
     const people=peopleOf(t,map)
     parsed.maps.push({table:t,map,people})
     if(people.length>parsed.people.length)parsed.people=people
   }
   const money=h.findIndex(s=>/^(금액|편성액|예산액|소요액|계획액|예산금액|지원금|예산)(\(|원|$)/.test(s))
   const sort=h.findIndex(s=>/세목|항목|비목|산출|구분|내역/.test(s))
   if(money>=0&&sort>=0&&money!==sort){
    let code='',sub=h.findIndex(v=>v.includes('세목'))
    const factor=unit.test(h.join(''))?1000:1
    for(let j=i+1;j<rows.length;j++){
     const line=rows[j].map(tidy),amt=line[money]||'',amount=Number(amt.replace(/[₩,원]/g,''))*factor
     if(!amt||!Number.isSafeInteger(amount)||amount<0)continue
     if(line.some(s=>/^(합계|총계|총액|계)$/.test(s))){parsed.total=amount;break}
     if(line.some(s=>/소계|합계/.test(s)))continue
     if(line[sub])code=line[sub]
     const names=rows[j].slice(0,money).filter(v=>v&&!/[\d=×*]/.test(v)&&v.length<=40)
     const name=names.at(-1)||code
     if(name)parsed.items.push({id:uid(),name,amount,code:inferCode(code)||inferCode(name),basis:rows[j].slice(0,money).filter(Boolean).join(' · '),source:t.name+' '+(j+1)+'행'})
    }
   }
   const period=h.findIndex(v=>/^(시기|시기별|기간|일시|일정|월별|일자)$/.test(v)),topic=h.findIndex(v=>/추진내용|활동내용|연구내용|내용|행사명/.test(v))
   if(period>=0&&topic>=0){
    for(const [n,row] of rows.slice(i+1).entries())if(row[period]&&row[topic]){
     const date=tidy(row[period]).match(/^(\d{4}|\d{2})[.-](\d{1,2})[.-](\d{1,2})\.?$/)
     parsed.ideas.push({id:uid(),period:row[period],name:row[topic].replace(/^[▶•\s-]+/,'').split(/\s+-\s+/)[0].slice(0,88),note:row[topic],date:date?(date[1].length===2?'20':'')+date[1]+'-'+pad(date[2])+'-'+pad(date[3]):'',source:t.name+' '+(i+2+n)+'행'})
    }
   }
  }
 }
 if(!parsed.maps.length&&/^XLS/.test(raw.format)){
   for(const t of raw.tables)if(t.rows.length)parsed.maps.push({table:t,map:{...fieldRow(t.rows[0],0),name:0,school:1},people:[]})
 }
 const match=[file.name,...raw.lines].join(' ').match(/20\d{2}/)
 if(match)b.year=Number(match[0])
 if(/연구회/.test(file.name))b.fileGroup=file.name.replace(/^\s*20\d\d[.년\s]*/,'').match(/^(.+?연구회)/)?.[1]
 if(!b.name)b.name=b.fileGroup
 if(b.name)b.name=b.name.replace(/^\s*20\d\d[.년\s]*/,'').trim()
 b.chair=parsed.people.find(r=>r.role==='회장')?.name
 return parsed
}
async function parseFile(file){
 const raw=await rpc('parse',file)
 return extract(raw,file)
}
function masked(s){return /[○◯〇Ｏ*ㅇ●□△◎]|[가-힣][0OxX]+[가-힣]/.test(s||'')}
function matchPerson(a,b){return tidy(a.name)===tidy(b.name)&&tidy(a.school)===tidy(b.school)}
const personCols=['name','school','role','contact','office','position']
const personLabels=['성명','소속','역할','휴대전화','학교전화','직위']
const roles=['회장','총무','회원','자문']
function mergePerson(a,b,overwrite=false){
 const r={...a};for(const k of personCols)if(b[k]&&(!a[k]||overwrite))r[k]=b[k];return r
}
function prepareDraft(d){
 d.people??=[]
 d.items??=moneyTypes.map((name,i)=>({id:uid(),name,amount:d.alloc?.[i]||0,code:name})).filter(x=>x.amount)
 d.ideas??=[];d.read??=[]
}
function initialData(d,p){
 const b=p.basic
 if(b.headcount)d.headcount=b.headcount
 if(b.fileGroup&&b.name&&tidy(b.name)!==tidy(b.fileGroup)){d.altName=b.fileGroup;d.tableName=b.name}
 for(const k of ['name','topic','chair'])if(!d[k]&&b[k])d[k]=b[k]
 if(!d.changedYear&&!d.read.length&&b.year&&b.year>=2000&&b.year<=2199){
   d.year=b.year;d.start=b.start||b.year+'-01-01';d.finish=b.finish||b.year+'-12-31'
 }
 if(p.people.length){
   d.sources??=[]
   if(!d.sources.some(s=>s.file.hash===p.file.hash))d.sources.push({file:p.file,people:clone(p.people)})
   const priorMask=d.people.some(r=>masked(r.name)),nextMask=p.people.some(r=>masked(r.name))
   if(priorMask&&!nextMask){
      if(!d.chair||masked(d.chair))d.chair=b.chair||''
      d.people=clone(p.people);d.sourceHash=p.file.hash
   }else if(!d.people.length){d.sourceHash=p.file.hash;d.people=clone(p.people)}
   else if(!nextMask&&!priorMask){
    for(const a of p.people){
   const same=d.people.filter(x=>matchPerson(a,x))
   if(same.length===1){
    let target=same[0]
    if(personCols.some(k=>a[k]&&target[k]&&a[k]!==target[k]))d.people.push({...a,conflict:true})
    else Object.assign(target,mergePerson(target,a))
   }else d.people.push({...a})
    }
   }
 }
 if(p.items.length&&!d.items.length){d.items=p.items;d.budget=p.total??listSum(p.items)}
 for(const a of p.ideas)if(!d.ideas.some(v=>v.period===a.period&&v.name===a.name))d.ideas.push(a)
 d.read.push({file:p.file,n:p.people.length,b:p.items.length,a:p.ideas.length,format:p.format})
}
async function analyzeInitial(chosen){
 const d=draft
 const f=getForm()
 if(!f||!d)return
 const target=$('#analysis')
 document.body.inert=true
 try{
  for(const file of chosen.filter(x=>/\.(hwpx?|xlsx?)$/i.test(x.name)&&!d.read.find(r=>r.file.hash===x.hash))){
   if(target)target.textContent='표 확인 중 · '+file.name
   try{const result=await parseFile(file);initialData(d,result)}
   catch(e){d.read.push({file,error:e.message})}
  }
  await persist();setup(0)
 }finally{document.body.inert=false}
}
function editablePeople(rows,existing=false){
 return `<div class="scrollgrid"><table class="editgrid"><thead><tr>${existing?'<th>반영 방법</th>':''}${personLabels.map(l=>'<th>'+l+'</th>').join('')}<th></th></tr></thead><tbody>${rows.map((r,i)=>`<tr data-person="${i}">${existing?'<td class="match">'+mergeChoice(r)+'</td>':''}${personCols.map((k,j)=>'<td data-label="'+esc(personLabels[j])+'">'+(k==='role'?`<select data-field="role" aria-label="역할">${options(roles,r.role)}</select>`:`<input data-field="${k}" aria-label="${personLabels[j]}" value="${esc(r[k])}">`)+'</td>').join('')}<td>${btn('removePerson:'+i,'제외','textbtn')}</td></tr>`).join('')}</tbody></table></div>`
}
function wirePeople(rows,refresh,change){
 const container=$('#peopleGrid');container.innerHTML=editablePeople(rows,!!refresh)
 container.oninput=e=>{
   const k=e.target.dataset.field,i=e.target.closest('tr')?.dataset.person
   if(k&&i!=null){rows[i][k]=e.target.value;if(refresh){delete rows[i].decision;e.target.closest('tr').querySelector('.match').innerHTML=mergeChoice(rows[i])}}
   if(e.target.classList.contains('mergeSelect'))rows[i].decision=e.target.value
   change?.()
 }
 container.onclick=e=>{
   const b=e.target.closest('[data-act^="removePerson:"]');if(!b)return
   e.stopPropagation();rows.splice(Number(b.dataset.act.split(':')[1]),1);wirePeople(rows,refresh,change);change?.()
 }
}
function parseText(text){
 const rows=text.split(/\r?\n/).map(l=>l.split(l.includes('\t')?'\t':',').map(x=>x.trim())).filter(r=>r.some(Boolean))
 let h=rows.findIndex(r=>fieldRow(r,0).name>=0)
 if(h>=0)return peopleOf({rows,name:'붙여넣기'},fieldRow(rows[h],h))
 return rows.map(([name,school,role,contact,office,position])=>({name,school,role:role||'회원',contact,office,position}))
}
function validatePeople(rows,chair){
 for(const [idx,r] of rows.entries()){
  for(const k of personCols)r[k]=String(r[k]||'').trim()
  if(!r.name||!roles.includes(r.role))throw Error((idx+1)+'행 성명과 역할을 확인하세요.')
  if(rows.slice(0,idx).some(a=>matchPerson(a,r)&&(!a.contact||!r.contact||a.contact===r.contact)))throw Error(r.name+' · 같은 이름과 소속이 있습니다. 중복 행을 제외하거나 서로 다른 연락처를 확인하세요.')
 }
 if(rows.filter(x=>x.role==='회장').length!==1||!rows.some(x=>x.role==='회장'&&x.name===chair))throw Error('연구회 정보의 회장과 일치하는 한 명을 회장으로 지정하세요.')
 return rows
}
function peopleStep(d){
 if(d.roster&&!d.pasted){d.people=parseText(d.roster);d.pasted=true;d.roster=''}
 if(masked(d.people.find(x=>x.role==='회장')?.name)&&!masked(d.chair))d.people.find(x=>x.role==='회장').name=d.chair
 if(!d.people.some(a=>a.name===d.chair)&&!d.people.some(a=>a.role==='회장'))d.people.unshift({name:d.chair,role:'회장'})
 const named=d.people.find(a=>a.role==='회장')
 const pick=named&&named.name!==d.chair?choice('setupChair','파일과 연구회 정보의 회장이 다릅니다.',[['file','파일 회장 사용 · '+named.name],['local','기존 회장 유지 · '+d.chair+' (파일 회장은 회원)']],'file'):''
 return pick+`<div class="line"><b id="nPeople"></b>${btn('addPerson','한 명 추가')}</div><div id="peopleGrid"></div><details><summary>표 붙여넣기</summary>${memo('roster','성명, 소속, 역할, 연락처 순서 또는 머리글 포함',d.roster,3)}</details>`
}
function setup(step){
 draft=root.draft;const d=draft;d.step=step;prepareDraft(d);staged={initial:d.files||[]}
 const tabs=['연구회 정보','회원 명단','연구 예산','확인·시작']
 const summary=()=>d.read.length?'<details class="importStats"'+(d.read.some(r=>r.error)?' open':'')+'><summary>읽은 결과　명단 '+d.people.length+'명 · 예산 '+d.items.length+'개 · 활동 '+d.ideas.length+'개'+(d.read.some(r=>r.error)?' · 파일 확인 필요':'')+'</summary>'+d.read.map((r,i)=>'<p>'+esc(r.file.name)+'<br>'+(r.error?esc(r.error):esc(r.format)+'　명단 '+r.n+'명 · 예산 '+r.b+'개 · 활동 '+r.a+'개')+(r.b&&d.read.find(x=>x.b)?.file.hash!==r.file.hash?' · 첫 계획서 예산 유지':'')+'</p>').join('')+'</details>':''
 let main
 if(step===0)main=picker('계획서 · 명단 · 공문<small>한글이나 엑셀 파일에서 명단과 예산을 읽어옵니다.</small>','initial')+
  '<div id="analysis" aria-live="polite">'+summary()+'</div>'+
  (d.sources?.some(s=>s.people.some(x=>masked(x.name)))?notice(d.people.some(x=>masked(x.name))?'가려진 성명은 실명 명단을 추가해 확인하세요.':'가려진 성명 대신 실명 명단을 사용합니다.'):'')+
  (d.sources?.length>1?choice('sourceHash','명단 기준 파일 · 변경하면 선택한 원본으로 다시 채움',d.sources.map(s=>[s.file.hash,s.file.name]),d.sourceHash):'')+
  (d.items.length&&d.budget!=null&&Number(d.budget)!==listSum(d.items)?notice('계획서 합계와 항목 합계가 다릅니다. 예산 단계에서 확인하세요.'):'')+
  (d.altName?choice('sourceName','표와 파일명이 다릅니다. 정식 연구회명을 선택하세요.',[['','현재 입력 유지'],[d.altName,'파일명 · '+d.altName],[d.tableName||d.name,'표 · '+(d.tableName||d.name)]],d.sourceName===d.name?d.sourceName:''):'')+
  input('name','연구회명',d.name,'text','maxlength="90" placeholder="계획서에서 가져오거나 직접 입력하세요"')+cols2(input('year','운영 연도',d.year,'number','min="2000" max="2199"'),input('chair','회장',d.chair))+
  cols2(input('start','운영 시작일',d.start,'date'),input('finish','운영 종료일',d.finish,'date'))+opt('topic','연구 주제',d.topic)
 if(step===1)main=(d.headcount&&d.headcount!==d.people.length?notice('계획 표기 '+d.headcount+'명 · 명단 '+d.people.length+'명(자문 포함)입니다. 빈 행과 참여 변경을 확인하세요.'):'')+peopleStep(d)
 if(step===2)main=budgetEditor(d)
 if(step===3)main=info([['연구회명',d.name],['운영 기간',d.start+' ~ '+d.finish],['회장',d.chair],['회원 · 자문',d.people.filter(x=>x.role!=='자문').length+'명 · '+d.people.filter(x=>x.role==='자문').length+'명'],['선정 지원금',cash(d.budget)],['세부 편성',d.items.length+'개 · '+cash(listSum(d.items))],['첨부',d.files.length+'개'],['일정 후보',d.ideas.length+'건']])+notice('일정에서 활동 날짜를 확정하고, 예산 관리에서 실제 입금을 기록하세요.')
 popup('연구회 설정'+(step||d.files.length?' · '+tabs[step]:''),`<div class="banner wintro">${$('#campus').innerHTML}<strong>처음 시작하기</strong><h2>${tabs[step]}</h2></div><div class="wsteps">${tabs.map((l,i)=>`<span class="${i===step?'sel':i<step?'past':''}" ${i===step?'aria-current="step"':''}><i>${i<step?ico('check',14):i+1}</i>${l}</span>`).join('')}</div>`+form(main,step===3?'운영 시작':'다음 단계 '+ico('pointer',16),step?btn('backstep:'+step,'이전'):btn('restore','백업 복원','textbtn')+(!year&&(d.files?.length||d.chair||d.name)?btn('resetAll','전체 초기화','textbtn deficit'):'')),'wizard'+(step===1||step===2?' spacious':'')+(step||d.files.length?' populated':'')+(step===0&&d.files.length?' hasImports':''))
 if(!year)m.querySelector('.dh button').remove()
 showFiles('initial')
 const f=getForm()
 if(step===1){
  const change=()=>{$('#nPeople').textContent='명단 '+d.people.length+'명 · 회장 포함';persist()}
  wirePeople(d.people,false,change);change()
  $('[data-act="addPerson"]').onclick=()=>{d.people.push({role:'회원'});wirePeople(d.people,false,change);change();$('#peopleGrid tr:last-child input').focus()}
 }
 if(step===2)wireBudget(d,()=>persist())
 if(step===0&&val(f,'sourceHash'))val(f,'sourceHash').onchange=e=>{
   const s=d.sources.find(v=>v.file.hash===e.target.value)
   if(!s)return
   d.people=clone(s.people);d.chair=d.people.find(a=>a.role==='회장')?.name||d.chair
   d.sourceHash=s.file.hash;setup(0);persist()
 }
 if(step===0&&f.sourceName){
  f.sourceName.onchange=()=>{
   d.sourceName=f.sourceName.value
   if(d.sourceName)val(f,'name').value=d.name=d.sourceName
   persist()
  }
  val(f,'name').addEventListener('input',()=>{if(f.sourceName.value!==val(f,'name').value)f.sourceName.value=''})
 }
 if(step===0)f.year.onchange=()=>{
  if(!/^\d{4}$/.test(f.year.value))return
  for(const [field,fallback] of [[f.start,'-01-01'],[f.finish,'-12-31']]){
   const rest=field.value.slice(4)||fallback
   field.value=f.year.value+rest
   if(!field.value&&rest==='-02-29')field.value=f.year.value+'-02-28'
  }
  Object.assign(d,fieldsOf(f));persist()
 }
 f.addEventListener('input',e=>{if(['year','start','finish'].includes(e.target.name))d.changedYear=true;Object.assign(d,fieldsOf(f));persist()})
 handle(async values=>{
  Object.assign(d,values)
  try{
   if(step===0){
    if(root.years[d.year])return error('이미 있는 운영 연도입니다. 연도 선택에서 열어 주세요.')
    if(!/^\d{4}$/.test(d.year)||d.start>d.finish||!d.start.startsWith(d.year)||!d.finish.startsWith(d.year))return error('선택한 연도 안에서 시작일과 종료일을 확인하세요.')
    d.year=Number(d.year)
   }else if(step===1){
    let list=clone(d.people)
    if(values.roster)for(const r of parseText(values.roster)){
     if(r.name===d.chair&&list.filter(p=>p.name===d.chair).length===1){const a=list.find(p=>p.name===d.chair);Object.assign(a,mergePerson(a,r,true),{role:'회장'})}
     else list.push(r)
    }
    if(values.setupChair==='file')d.chair=list.find(a=>a.role==='회장')?.name||d.chair
    if(values.setupChair==='local'){
     for(const a of list)if(a.role==='회장')a.role='회원'
     const own=list.find(a=>a.name===d.chair);if(own)own.role='회장';else list.unshift({name:d.chair,role:'회장'})
    }
    d.people=validatePeople(list,d.chair);d.roster=''
   }else if(step===2){
    finishBudget(d)
   }else{
    const {name,chair,year:y,topic,start,finish,budget,people,files,items,ideas}=d
    if(root.years[y])return error('이미 있는 운영 연도입니다.')
    const obj=blank({name,chair,year:Number(y),topic,start,finish,budget,headcount:d.headcount})
    obj.members=people;obj.items=items.map(v=>v.source&&files.length?{...v,plan:0}:v);obj.alloc=aggregate(items);obj.ideas=ideas.map(a=>({...a,plan:0}))
    if(files.length)obj.plan.push({name:files.find(x=>/계획/.test(x.name))?.name||'선정 계획서 및 공문',date:start,topic,files})
    root.active=String(y);root.years[y]=obj;root.draft=null;draft=null;bind(true)
    return commit('연구회 운영을 시작했습니다.')
   }
   setup(step+1);await persist()
  }catch(e){error(e.message)}
 })
}
function mergeChoice(r){
 const same=members.map((x,i)=>({x,i})).filter(({x})=>tidy(x.name)===tidy(r.name))
 if(!same.length&&!masked(r.name))same.push(...members.map((x,i)=>({x,i})).filter(({x})=>masked(x.name)&&x.role===r.role))
 const eq=same.filter(({x})=>matchPerson(x,r))
 const prev=eq.length===1?eq[0]:null
 const conflict=prev&&personCols.some(k=>r[k]&&prev.x[k]&&prev.x[k]!==r[k])
 const def=r.decision??(same.length===0?'add':prev&&same.length===1&&r.school&&!conflict?'fill'+prev.i:'')
 return `<select aria-label="반영 방법" class="mergeSelect">${options([['','직접 확인'],['add','새 회원'],...same.flatMap(({x,i})=>[...(!masked(x.name)||x.name===r.name?[['fill'+i,x.school+' · 빈칸 보완']]:[]),['update'+i,x.name+' '+x.school+' · 변경']]),['skip','제외']],def)}</select>`+(same.length?'<small>'+same.map(({x})=>esc([x.school,x.role,x.contact].join(' · '))).join('<br>')+'</small>':'')
}
function planTables(){
 return plans.flatMap((p,i)=>filesFor(p).filter(f=>/\.(hwpx?|xlsx?)$/i.test(f.name)).map(file=>({file,i}))).sort((a,b)=>Number(b.i===year.base)-Number(a.i===year.base))
}
function fromPlan(purpose){
 const list=planTables()
 const open=async n=>{
  const {file,i}=list[n]
  if(purpose==='members')return importScreen(file)
  const p=await parseFile(file)
  if(!p.items.length)throw Error('예산 항목을 찾지 못했습니다. 금액 열과 항목명이 있는 계획서를 선택하세요.')
  p.plan=i
  return allocation(p)
 }
 if(list.length===1)return open(0)
 popup('등록한 계획서 선택',form(choice('fileNo','표를 읽을 파일',list.map(({file,i},n)=>[n,(i===year.base?'기준본 · ':'')+file.name]),0),'표 불러오기'),'wide')
 handle(d=>open(+d.fileNo))
}
function rosterReferences(){
 return orders.length||works.some(w=>w.owners?.length)||events.some(e=>Object.keys(e.att||{}).length)
}
function memberImport(p,idx=0,map=null){
 if(year.locked)return roster()
 const entry=p.maps?.[idx],t=entry?.table
 if(t&&!map)map=clone(entry.map)
 const rows=t?peopleOf(t,map):clone(p.people)
 const mapping=t?(p.maps.length>1?choice('table','명단 표',p.maps.map((v,n)=>[n,v.table.name+' · '+v.people.length+'명']),idx):'')+
  '<details><summary>'+esc(t.name)+' · 열 연결 확인</summary><div class="twocol">'+personCols.map((k,i)=>choice(k,personLabels[i],[[-1,'사용 안 함'],...t.rows[map.header].map((s,n)=>[n,(n+1)+'열 '+(s||t.rows[0][n]||'')+' · '+(t.rows[map.header+1]?.[n]||'')])],map[k])).join('')+'</div>'+btn('remap','열 다시 적용')+'</details>':''
 const oldChair=members.find(a=>a.role==='회장')
 const initial=!year.rosterDate&&!year.submissions.length&&!rosterReferences()&&members.length>0&&(members.length===1||members.every(a=>masked(a.name)))
 const incoming=rows.filter(r=>r.role==='회장')
 const single=incoming.length===1&&incoming[0].name&&!masked(incoming[0].name)
 const conflict=single&&oldChair&&tidy(incoming[0].name)!==tidy(oldChair.name)
 const replaceable=!!(initial&&single&&rows.every(r=>!masked(r.name)))
 const fresh=members.length===1&&oldChair&&(!oldChair.school&&!oldChair.contact&&!oldChair.office||/^(테스트|예시|임시|미정|test)$/i.test(tidy(oldChair.name)))
 const usePlan=replaceable&&((fresh&&(conflict||!oldChair.school))||members.every(a=>masked(a.name)))
 const choices=[
  ...(replaceable?[['replace','파일 명단으로 교체 · 연구회 회장도 함께 변경']]:[]),
  ...(conflict?[['incoming','파일 회장을 회장으로 · 기존 회장은 회원으로 유지'],['current','기존 회장 유지 · 파일 회장은 회원으로 추가']]:[]),
  ['merge','기존 명단과 개별 대조']]
 const defaultMode=usePlan?'replace':conflict?'current':'merge'
 popup('회원 명단 검토',form((choices.length>1?choice('useFull','명단 반영 방법',choices,defaultMode):'')+
 '<div class="reviewSummary" id="mergeStatus" aria-live="polite"></div>'+mapping+
 '<div id="peopleGrid"></div>'+cols2(input('reason','변경 근거',p.file?.name||'표 붙여넣기'),when('date','변경 기준일')),'선택 반영'),'spacious')
 const f=getForm(),mode=()=>f.useFull?.value||'merge'
 function preview(){
  const full=mode()==='replace',candidate=rows.find(r=>r.role==='회장')
  const message=full?'현재 명단 '+members.length+'명 → 파일 명단 '+rows.length+'명 · 회장 '+group.chair+' → '+(candidate?.name||'지정 필요')+' · 반영 후 되돌릴 수 있습니다.':
    mode()==='incoming'?'회장 '+group.chair+' → '+(candidate?.name||'지정 필요')+' · 기존 활동과 출석은 원래 회원에게 남습니다.':
    mode()==='current'?'회장 '+group.chair+' 유지 · 파일의 회장은 일반 회원으로 반영합니다.':
    '기존 '+members.length+'명과 비교합니다. 정보가 충돌하는 행은 반영 방법을 선택하세요.'
  $('#mergeStatus').innerHTML='<b>파일 '+rows.length+'명　·　회원 '+rows.filter(a=>a.role!=='자문').length+'명　·　자문 '+rows.filter(a=>a.role==='자문').length+'명</b><p>'+esc(message)+'</p>'
  f.querySelector('button[type=submit]').textContent=full?'명단 '+rows.length+'명으로 교체':'선택 반영'
 }
 const draw=()=>{wirePeople(rows,mode()!=='replace',preview);preview()}
 if(f.useFull)f.useFull.onchange=draw
 draw()
 if(t){
  if(val(f,'table'))val(f,'table').onchange=e=>memberImport(p,+e.target.value)
  $('[data-act="remap"]').onclick=()=>{for(const k of personCols)map[k]=+val(f,k).value;map.other=-1;memberImport(p,idx,map)}
 }
 handle(async d=>{
  if(year.locked)return roster()
  try{
   if(!rows.length)return error('반영할 회원이 없습니다.')
   const replace=mode()==='replace'
   const list=replace?rows.map(r=>{const {decision,...person}=r;return {...person,id:uid(),date:d.date}}):clone(members)
   const decisions=[...f.querySelectorAll('.mergeSelect')],targets=new Set()
   let chairTarget=-1
   for(const [i,entry] of (replace?[]:rows).entries()){
    const action=decisions[i].value
    if(!action)return error((i+1)+'행의 반영 방법을 선택하세요.')
    if(action==='skip')continue
    const {decision,...r}=entry
    if(mode()==='current'&&r.role==='회장')r.role='회원'
    let n
    if(action==='add'){n=list.length;list.push({...r,id:uid(),date:d.date})}
    else{
     n=+action.replace(/\D/g,'')
     if(targets.has(n))return error('기존 한 사람에게 여러 행이 연결됩니다. 중복을 확인하세요.')
     targets.add(n);list[n]=mergePerson(list[n],r,action.startsWith('update'))
    }
    if(mode()==='incoming'&&r.role==='회장'){
      if(chairTarget>=0)return error('파일에서 회장을 한 명만 지정하세요.')
      chairTarget=n
    }
   }
   if(mode()==='incoming'){
     if(chairTarget<0)return error('파일 회장을 반영 대상에 포함하세요.')
     for(const [i,a] of list.entries())if(i===chairTarget)a.role='회장';else if(a.role==='회장')a.role='회원'
   }
   if(mode()==='current'&&oldChair)list[members.indexOf(oldChair)].role='회장'
   const chair=list.find(a=>a.role==='회장')?.name
   if(list.filter(a=>a.role==='회장').length>1)return error('회장이 두 명입니다. 위에서 회장 반영 방법을 고르거나 한 명의 역할을 바꿔 주세요.')
   if(replace&&(!replaceable||rosterReferences()||!chair||masked(chair)))return error('실명 회장이 있는 초기 명단만 교체할 수 있습니다.')
   validatePeople(list,replace||mode()==='incoming'||masked(group.chair)?chair:group.chair)
   if(JSON.stringify(list)===JSON.stringify(members))return error('반영할 변경이 없습니다. 기존 명단을 그대로 유지합니다.')
   await rpc('snapshot')
   year.undoRoster={prev:clone(members),after:clone(list),chair:group.chair,replace};group.chair=chair
   logChange('명단 일괄 변경',d.date+' '+d.reason,clone(members));year.members=list
   if(p.file&&!year.imports.some(x=>x.hash===p.file.hash))year.imports.push(p.file)
   return commit('명단에 반영했습니다.',()=>go('members'))
  }catch(e){error(e.message)}
 })
}
async function undoRoster(){
 const undo=year.undoRoster
 if(!undo||year.locked||JSON.stringify(undo.after)!==JSON.stringify(members))return alert('명단이 변경되었거나 잠겨 있습니다. 변경 이력을 확인하세요.')
 const added=i=>undo.replace||+i>=undo.prev.length
 if(orders.some(o=>added(o.owner))||events.some(e=>Object.keys(e.att||{}).some(added))||works.some(w=>w.owners.some(added)))return alert('추가된 회원에 연결된 기록이 있어 되돌릴 수 없습니다.')
 if(!confirm('마지막 명단 가져오기를 되돌릴까요?'))return
 logChange('명단 되돌림','가져오기 취소',clone(members));year.members=undo.prev;group.chair=undo.chair;delete year.undoRoster;return commit()
}
async function importScreen(source,plan){
 const file=source||(await rpc('pick',{kind:'table'}))[0];if(!file)return
 const p=await parseFile(file)
 if(plan==null){
   if(!p.maps.length){
    if(!p.people.length)throw Error('명단을 찾지 못했습니다. 성명·소속 머리글을 포함해 표를 붙여 넣으세요.')
   }
   return memberImport(p,Math.max(0,p.maps.findIndex(m=>m.people===p.people)))
 }
 popup('보관한 파일 분석',`<div class="grid">${notice(esc(file.name)+' · '+p.format)}${info([['연구회명 후보',p.basic.name],['연구 주제',p.basic.topic],['회장',p.basic.chair],['명단',p.people.length+'명'],['예산',p.items.length+'개 · '+cash(listSum(p.items))],['일정 후보',p.ideas.length+'건']])}<div id="importOptions" class="grid"></div></div>`)
 const add=(name,go)=>{const button=document.createElement('button');button.className='btn';button.textContent=name;button.onclick=go;$('#importOptions').append(button)}
 if(p.people.length)add('회원 명단 가져오기',()=>memberImport(p,p.maps.findIndex(m=>m.people===p.people)))
 if(p.items.length)add('예산 항목 가져오기',()=>allocation({...p,plan}))
 if(p.ideas.length)add('일정 후보 추가',async()=>{
  for(const a of p.ideas)if(!year.ideas.some(v=>v.name===a.name&&v.period===a.period))year.ideas.push({...a,plan})
  await commit('일정 후보를 확인하세요.',()=>go('events'))
 })
 if(p.basic.name||p.basic.topic)add('기본 정보 비교',()=>{
   popup('기본 정보 비교',form(info([['기존 이름',group.name],['기존 주제',group.topic]])+input('name','연구회명',p.basic.name||group.name)+opt('topic','연구 주제',p.basic.topic||group.topic),'변경 저장'))
   handle(d=>{logChange('기본 정보','계획서 반영',clone(group));Object.assign(group,d);return commit()})
 })
}
function ideasList(){
 const pending=year.ideas.filter(a=>!events.some(e=>e.idea===a.id))
 popup('계획서에서 읽은 일정',notice('기간만 있는 활동은 실제 날짜를 선택하면 일정에 등록됩니다.')+'<div class="items">'+(pending.map(v=>btn('idea:'+year.ideas.indexOf(v),esc(v.period+'　'+v.name),'result')).join('')||tip('계획서의 보관한 파일 분석에서 일정을 추가하세요.'))+'</div>','wide')
}

