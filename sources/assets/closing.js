const proofTypes=['영수증','이체확인증','등록부','도서수령부','물품수령부','강사카드','교안','이용 증빙','내부공문','기타']
const paymentDoc=d=>['결제 증빙','영수증','이체확인증'].includes(d.type)
const submitted=d=>!d.exclude&&d.type!=='내부공문'
function requirementsFor(r){
 const main=r.method==='계좌이체'?'이체확인증':'영수증'
 return [main,...({'협의회':['등록부'],'도서 구입':['도서수령부'],'물품 구입':['물품수령부'],'강사비':['등록부','강사카드','교안']})[r.category]||[]]
}
function actualType(d,r){return d.type==='결제 증빙'?(r.method==='계좌이체'?'이체확인증':'영수증'):d.type}
function proofGaps(i){
 const r=expenses[i],all=proofOf(i).filter(submitted)
 if(!r||!net(r))return []
 const missing=requirementsFor(r).filter(t=>!all.some(d=>actualType(d,r)===t))
 const review=all.filter(d=>d.status!=='확인 완료')
 return [...missing.map(type=>({type,missing:true,status:'미등록'})),...review.map(d=>({type:actualType(d,r),missing:false,status:d.status||'확인 필요'}))]
}
function checkProof(i){return proofGaps(i).map(g=>g.type+' '+g.status)}
function hold(r){
 return r.mode==='누락 실거래'?'누락 실거래':approvalIssue(r)
}
function paymentCaption(r){
 return [r.date?.slice(5).replace('-','.'),r.time,cash(r.amount),net(r)?'':'전액 취소'].filter(Boolean).join(' · ')
}
function preflightTasks(){
 year.preps.forEach((r,i)=>tasks.push({name:(approvalIssue(r)?'기안 확인 · ':'결제 확인 · ')+r.name,kind:'money',date:r.date,auto:true,setup:'prep:'+i}))
 expenses.forEach((r,i)=>{
   if(hold(r))tasks.push({name:'사전기안 확인 · '+r.name,context:paymentCaption(r),kind:'money',date:r.date,auto:true,setup:'edit:money:'+i})
   if(!net(r))return
   const check=checkProof(i)
   if(check.length)tasks.push({name:r.name+' · '+check[0]+(check.length>1?' 외 '+(check.length-1)+'건':''),context:paymentCaption(r),kind:'proof',link:i,date:r.date,auto:true,setup:'proofCheck:'+i})
 })
 orders.forEach((o,i)=>{if(o.state==='결제 완료'&&receivable(o))tasks.push({name:'수령 확인 · '+o.name,kind:'money',date:expenses[o.expense]?.date||group.start,auto:true,setup:'orders:'+i})})
}
function proofBox(i){
 const r=expenses[i],all=proofOf(i)
 const checklist=requirementsFor(r).map(t=>{
   return '<div class="line"><span>'+t+'</span>'+evidenceCell(i,t)+'</div>'
 }).join('')
 return `<div class="grid"><div class="line"><b>사전 내부기안</b>${btn('edit:money:'+i,esc(hold(r)||r.approval),'textbtn')}</div>${checklist}${all.map(d=>btn('manageDoc:'+docs.indexOf(d),esc(d.type+' · '+d.file.name+' · '+(submitted(d)?d.status:'보관 전용')),'result')).join('')}</div>`
}

const docNumber=f=>f.name.match(/([가-힣a-zA-Z0-9·]+-\d{2,})\s*(?:호|\(|\)|\.|\s)/)?.[1]||''
function recentOfficial(){
 const seen=[...new Set([...expenses,...events,...plans].map(r=>r.official).filter(Boolean).reverse())]
 return seen.length?choice('reuseOffice','이전에 쓴 관련 공문 · 기안번호와 별개',[['','필요할 때 선택'],...seen],''):''
}
function wireOfficial(f){
 if(f.reuseOffice)f.reuseOffice.onchange=()=>{if(f.reuseOffice.value){f.official.value=f.reuseOffice.value;f.official.dispatchEvent(new Event('input',{bubbles:true}));f.reuseOffice.value=''}}
}
function storedOfficials(){
 const list=[...events,...orders,...plans,...expenses,...year.preps].flatMap(v=>[...filesFor(v),...(v.approvalFiles||[])])
 return [...new Map(list.filter(f=>docNumber(f)&&approvedFiles(f)&&!docs.some(d=>d.file.hash===f.hash)).map(f=>[f.hash,f])).values()]
}
function letterLinks(file){
 const code=docNumber(file)
 if(!code)return []
 return expenses.flatMap((r,i)=>net(r)>0&&[r.official,events[r.event]?.official,r.approval].some(s=>s&&normalizeDoc(s)===normalizeDoc(code))?[i]:[])
}
function reusableLetters(){
 return docs.filter(d=>d.type==='내부공문'&&d.exclude&&letterLinks(d.file).some(i=>!d.links.includes(i)))
}
async function bindLetters(files){
 const reuse=reusableLetters()
 if(!files&&reuse.length){
  popup('내부공문 연결',notice('보관한 공문 '+reuse.length+'개와 번호가 같은 미연결 지출이 있습니다.')+btn('reuseLetters','보관 공문 연결 검토')+btn('newLetters','공문 파일 추가'))
  return
 }
 files??=await rpc('pick',{kind:'proof'})
 const saved=new Map(reuse.map(d=>[d.file.hash,d]))
 const fresh=[...storedOfficials(),...files].filter(f=>!docs.some(d=>d.file.hash===f.hash))
 const inputs=[...new Map([...reuse.map(d=>d.file),...fresh].map(f=>[f.hash,f])).values()]
 if(!inputs.length)return alert('추가할 공문이 없습니다.')
 const proposed=inputs.map(f=>letterLinks(f).filter(i=>!saved.get(f.hash)?.links.includes(i)))
 const options=grouped().map((g,n)=>[n,g.no+' · '+g.date+' '+g.name])
 popup('공문번호로 지출 연결',form(notice('번호가 같은 지출만 제안합니다. 보관한 공문에는 선택한 연결만 추가합니다. 결재 상태와 기안번호는 바꾸지 않습니다.')+
 inputs.map((f,i)=>choice('target'+i,(saved.has(f.hash)?'보관 중 · ':'')+esc(f.name),[['','건너뛰기'],...(proposed[i].length?[['auto',docNumber(f)+' · 새로 연결 '+proposed[i].length+'건']]:[]),...options],proposed[i].length&&!/첨부/.test(f.name)?'auto':'')).join(''),'내부 보관'),'wide')
 handle(d=>{
  const rows=grouped()
  let changed=0
  inputs.forEach((file,i)=>{
   const val=d['target'+i],prior=saved.get(file.hash)
   if(!val)return
   const links=(val==='auto'?proposed[i]:rows[+val]?.indices||[]).filter(n=>!prior?.links.includes(n))
   if(!links.length)return
   if(prior)prior.links.push(...links)
   else docs.push({file,type:'내부공문',status:'확인 필요',links,exclude:true})
   changed++
  })
  if(!changed)return error('새로 연결할 지출을 선택하세요.')
  return commit(changed+'개 공문에 지출을 연결했습니다.')
 })
}

function existingFiles(i){
 const items=[]
 for(const e of i>=0?[events[expenses[i]?.event],...(expenses[i]?.purchases||[expenses[i]?.order]).map(n=>orders[n]),expenses[i]]:[...events,...orders,...expenses])
  if(e)items.push(...filesFor(e),...(e.approvalFiles||[]))
 items.push(...docs.map(d=>d.file))
 return [...new Map(items.filter(approvedFiles).map(f=>[f.hash,f])).values()]
}
function attach(i,j=-1,type){
 const d=docs[j]||{},r=expenses[i]||expenses[d.links?.[0]],prior=existingFiles(i)
 staged={}
 const selected=d.links||indicesFor(type||d.type,i)
 const eventFile=file=>r?.event>=0&&filesFor(events[r.event]).some(f=>file.hash===f.hash)
 const list=expenses.map((e,n)=>`<option value="${n}" ${selected.includes(n)?'selected':''}>${esc(e.date+' '+(e.time||'')+' · '+e.name+' · '+cash(net(e)))}</option>`).reverse().join('')
 const first=d.type==='결제 증빙'?actualType(d,r||{}):d.type||type||(r?.method==='계좌이체'?'이체확인증':'영수증')
 popup('증빙자료 '+(j<0?'등록':'검토'),form(
  (j<0?picker('PDF 또는 사진 · 여러 장 선택 가능','files','proof')+(prior.length?choice('existing','보관한 일정·주문·증빙에서 선택',[['','새 파일 사용'],...prior.map((v,n)=>[n,(eventFile(v)?'이 일정 · ':'')+v.name])],''):''):linked([d.file]))+
  cols2(choice('type','자료 종류',proofTypes,first),choice('status','내용 검토',['확인 필요','확인 완료','추가 자료 필요','금액 불일치'],d.status))+
  `<div class="grid linkPayments"><div class="line"><b id="linkedAmount" aria-live="polite"></b><button type="button" class="textbtn" id="missingLinks" hidden></button></div><label>연결할 지출 · Ctrl로 추가 또는 해제<select multiple name="links" size="5">${list}</select></label></div>`+
  cols2(choice('send','증빙 합본',['포함','보관만'],d.exclude||first==='내부공문'?'보관만':'포함'),opt('pages','PDF 선택 쪽 · 비우면 전체',d.pages,'text','placeholder="1-3, 6-19, 21-26"'))+
  amount('amount','전표 금액 · 환불 전 결제액 대조',d.amount??(selected.length===1&&paymentDoc({type:first})?expenses[selected[0]].amount:''))+opt('note','수령·검토·차액 근거',d.note)+notice('같은 공통 등록부는 여러 지출에 연결해도 한 번만 출력합니다. 내부공문은 내부 보관용입니다.'),'저장'),'wide')
 const f=getForm()
 if(j<0&&first==='등록부'&&f.existing&&r?.event>=0){
   const available=prior.filter(v=>eventFile(v)&&!docNumber(v)&&!docs.some(d=>d.file.hash===v.hash))
   const candidates=available.filter(v=>/등록부|출석/.test(v.name))
   if(candidates.length===1)f.existing.value=String(prior.indexOf(candidates[0]))
   else if(!candidates.length&&available.length===1){
    const button=document.createElement('button')
    button.type='button';button.className='textbtn';button.id='reuseEvent'
    button.textContent='일정 첨부 사용 · '+available[0].name
    button.onclick=()=>{f.existing.value=String(prior.indexOf(available[0]));button.remove()}
    f.existing.closest('label').after(button)
   }
 }
 const quick=$('#missingLinks')
 function showSelection(){
  const kind=val(f,'type').value
  const chosen=[...f.links.selectedOptions].map(o=>expenses[+o.value])
  $('#linkedAmount').textContent='선택 '+chosen.length+'건 · '+cash(chosen.reduce((s,r)=>s+net(r),0))
  const missing=['도서수령부','물품수령부'].includes(kind)?expenses.flatMap((r,n)=>proofGaps(n).some(g=>g.missing&&g.type===kind)&&!f.links.querySelector('option[value="'+n+'"]').selected?[n]:[]):[]
  quick.hidden=!missing.length
  quick.textContent=kind+' 미등록 '+missing.length+'건 추가 선택'
  quick.onclick=()=>{
   for(const o of f.links.options)if(missing.includes(+o.value))o.selected=true
   f.links.onchange()
  }
 }
 f.links.onchange=()=>{if(j<0)f.amount.value='';else f.status.value='확인 필요';showSelection()}
 showSelection()
 if(f.links.selectedOptions.length)f.links.scrollTop=Math.max(0,f.links.selectedOptions[0].offsetTop-f.links.options[0].offsetTop)
 f.elements.namedItem('type').onchange=e=>{if(j<0){f.amount.value='';if(f.existing)f.existing.value=''};f.send.value=e.target.value==='내부공문'?'보관만':'포함';showSelection()}
 handle(async(data,form)=>{
  const files=j<0?[...(staged.files||[]),...(data.existing? [prior[+data.existing]]:[])]:[d.file]
  if(!files.length)return error('파일을 선택하세요.')
  if(j<0&&data.existing&&staged.files?.length)return error('새 파일을 넣으려면 보관 자료 선택을 ‘새 파일 사용’으로 바꾸세요.')
  data.links=new FormData(form).getAll('links').map(Number)
  data.exclude=data.type==='내부공문'||data.send==='보관만'
  data.pages=data.pages.replace(/~/g,'-').replace(/\s/g,'')
  if(files.length>1&&data.amount&&paymentDoc(data))return error('전표 금액은 한 파일씩 기록하세요. 여러 파일을 넣을 때에는 비워 주세요.')
  if(data.amount&&paymentDoc(data)&&Number(data.amount)!==data.links.reduce((s,n)=>s+expenses[n].amount,0)&&!data.note)data.status='금액 불일치'
  for(const file of files){
   try{
    const count=await rpc('pages',file)
    pageList(data.pages,count)
    const dupe=docs.findIndex((t,n)=>n!==j&&t.file.hash===file.hash&&overlaps(t,data.pages,count))
    if(dupe>=0){$('.error').innerHTML='이미 등록한 자료 또는 겹치는 쪽입니다. '+btn('manageDoc:'+dupe,'기존 자료 연결','textbtn');return}
   }catch(e){return error(e.message||'선택한 쪽과 PDF를 확인하세요.')}
  }
  if(j>=0)Object.assign(d,data);else for(const file of new Map(files.map(x=>[x.hash,x])).values())docs.push({...data,file})
  receipt=data.links[0]??0;filter='';return commit('증빙을 저장했습니다.')
 })
}
function allProof(){
 popup('전체 증빙자료',`<div class="grid">${choice('type','자료 종류',[['','전체'],...proofTypes],'')}<div id="allProof" class="grid"></div>${btn('attach:-1','증빙 보관','btn primary')}</div>`,'wide')
 const select=m.querySelector('select')
 select.onchange=()=>{$('#allProof').innerHTML=docs.map((d,j)=>select.value&&d.type!==select.value?'':btn('manageDoc:'+j,esc(d.type+' · '+d.file.name+' · '+d.links.length+'건 연결 · '+d.status),'result')).join('')||tip('등록된 자료가 없습니다.')}
 select.onchange()
}
function groupEditor(){
 const groups=grouped().filter(r=>r.indices.length>1||expenses[r.indices[0]].bundle)
 popup('정산 묶음 관리',form(opt('bundle','묶음 이름')+`<label>합칠 지출을 선택하세요 · Ctrl로 복수 선택<select name="indices" multiple size="8">${expenses.map((e,n)=>included(e)?`<option value="${n}">${esc(e.date+' · '+e.name+' · '+cash(included(e))+(e.bundle?' / '+e.bundle:''))}</option>`:'').join('')}</select></label>`+notice('이름이 같아도 직접 선택한 건만 합칩니다. 이름을 비우면 선택한 지출을 묶음에서 분리합니다.')+info(groups.map(o=>[esc(o.no),o.name+' · '+o.indices.length+'건'])),'선택 반영'),'wide')
 handle((d,f)=>{
  const indices=new FormData(f).getAll('indices').map(Number)
  if(!indices.length||d.bundle&&indices.length<2)return error('묶을 지출을 두 건 이상 선택하세요.')
  if(d.bundle&&new Set(indices.map(n=>expenses[n].date)).size>1)return error('날짜가 다른 결제는 나누어 주세요.')
  if(d.bundle&&new Set(indices.map(n=>expenses[n].method)).size>1)return error('카드 영수증과 이체내역서는 각각 묶어 주세요.')
  const id=uid()
  for(const n of indices)Object.assign(expenses[n],{bundle:d.bundle,bundleId:d.bundle?id:'',oldBundle:false})
  return commit('정산 묶음을 갱신했습니다.')
 })
}
function grouped(){
 const map=new Map()
 expenses.map((r,i)=>({r,i})).sort((a,b)=>a.r.date.localeCompare(b.r.date)).forEach(({r,i})=>{
  if(!included(r))return
  const key=r.bundleId||r.id||'i'+i
  if(!map.has(key))map.set(key,{name:r.bundle||r.name,date:r.date,methods:new Set(),offices:new Set(),amount:0,amounts:Array(8).fill(0),indices:[],files:[]})
  const o=map.get(key)
  o.methods.add(r.method);if(r.official)o.offices.add(r.official)
  o.amount+=included(r);allocationOf(r).forEach((v,n)=>o.amounts[n]+=v);o.indices.push(i)
  for(const d of proofOf(i).filter(d=>paymentDoc(d)&&submitted(d)))if(!o.files.some(f=>f.hash===d.file.hash&&f.pages===(d.pages||'')))o.files.push(docFile(d))
 })
 // Within one date, keep rows from a shared settlement in its original order.
 // Leave unrelated entries in their own slots, including manually regrouped payments.
 const ordered=[...map.values()],bySheet=new Map()
 ordered.forEach((o,index)=>{
  const source=expenses[o.indices[0]].settlementRow
  if(!source||source.date!==o.date||!o.indices.every(i=>{
   const ref=expenses[i].settlementRow
   return ref?.sheet===source.sheet&&ref.date===source.date&&ref.index===source.index
  }))return
  const key=source.date+'/'+source.sheet
  if(!bySheet.has(key))bySheet.set(key,[])
  bySheet.get(key).push({index,row:source.index,value:o})
 })
 for(const slots of bySheet.values()){
  const sorted=slots.slice().sort((a,b)=>a.row-b.row)
  slots.forEach(({index},n)=>ordered[index]=sorted[n].value)
 }
 let card=0,transfer=0
 return ordered.map(o=>({name:o.name,date:o.date,amount:o.amount,amounts:o.amounts,method:[...o.methods].join(', '),official:[...o.offices].join(', '),indices:o.indices,files:o.files,label:cash(o.amount),no:o.methods.has('계좌이체')?'이체내역서 #'+pad(++transfer):'영수증 #'+(++card)}))
}
function docFile(d){return {...d.file,pages:d.pages||''}}
function bundleRows(){
 const rows=grouped(),ids=new Set(rows.flatMap(x=>x.indices))
 const sections=[{no:'서명본',name:'정산보고서',files:year.signed},{no:'계좌',name:'전체 거래내역',files:year.ledgerFiles},...rows]
 for(const type of ['도서수령부','물품수령부','등록부','강사카드','교안','이용 증빙','기타','수령부','공문']){
   const files=docs.filter(d=>d.type===type&&submitted(d)&&d.links.some(n=>ids.has(n))).map(docFile)
   files.forEach((f,i)=>sections.push({no:type,name:(i+1)+' · '+f.name,label:f.pages?'선택 쪽':'전체',files:[f]}))
 }
 return sections
}
function closingIssues(){
 const blockers=[]
 const add=(text,op)=>blockers.push({text,op})
 if(grouped().some(o=>new Set(o.indices.map(i=>expenses[i].date)).size>1||new Set(o.indices.map(i=>expenses[i].method)).size>1))add('날짜·지급 방법이 다른 정산 묶음 확인','groups')
 if(!year.signed.length)add('서명한 정산보고서 필요','signed')
 if(year.signed.length&&year.signKey!==signKey())add(year.signKey?'서명본 등록 후 정산 내역 변경 · 서명본 교체 필요':'서명본 대조 기준 없음 · 재등록 필요','signed')
 income.forEach((r,n)=>{if(r.type==='기타 입금'&&!r.note?.trim())add(r.date+' · 기타 입금 '+cash(r.amount)+' 근거 확인','deposits:'+n)})
 if(!year.ledgerFiles.length)add('거래내역서 필요','bank')
 if(group.budget==null||sum(income.filter(x=>x.type==='지원금'))!==group.budget)add('지원금·실입금 대조','deposits')
 if(group.budget+interest()-sum(grouped())!==0)add('정산 잔액 대조','reconcile')
 if(year.sheetDraft||year.budgetDraft)add('편성 변경안 확인','go:money')
 if(year.items.some(r=>r.name&&!r.code))add('미분류 운영 항목','allocation')
 if(year.preps.length)add('남은 예정 건 확인','prepList')
 if(orders.some(o=>o.state==='주문 확정'))add('확정 주문 결제 확인','orders')
 if(!year.reconciled||year.reconciled!==accountKey())add('거래내역 대조 확인','reconcile')
 if(group.year!==2026&&year.formReview!==true)add('올해 서식 대조 필요','reconcile')
 const food=expenses.reduce((s,r)=>s+allocationOf(r)[2],0)
 if(group.year===2026&&food*10>group.budget*3)add('업무추진비 30% 초과','go:money')
 for(const [i,r] of expenses.entries()){
   const item=(reason,op)=>add(r.name+' · '+paymentCaption(r)+' · '+reason,op)
   if(hold(r))item(net(r)?hold(r):'취소 전 사전기안 확인','edit:money:'+i)
   if(!net(r))continue
   const gaps=checkProof(i)
   if(gaps.length)item(gaps.join(' · '),'evidence:'+i)
   if(r.oldBundle)item('이전 묶음 확인','groups')
   if(included(r)!==net(r)&&!r.reason?.trim())item('차액 근거 확인','edit:money:'+i)
   if(!r.official?.trim())item('관련 공문 확인','edit:money:'+i)
   if(listSumParts(r)!==included(r))item('세목 배분 확인','split:'+i)
 }
 for(const [i,o] of orders.entries())if(o.state==='결제 완료'&&receivable(o))add(o.name+' · 수령 확인','orders:'+i)
 return blockers
}
function settlementBlocks(){return closingIssues().map(issue=>issue.text)}
function listSumParts(r){return allocationOf(r).reduce((a,b)=>a+b,0)}
function signKey(){return JSON.stringify([group.name,group.chair,group.start,group.finish,group.topic,group.budget,interest(),grouped().map(r=>[r.name,r.amounts,r.no,r.date,r.official,r.method])])}
function accountKey(){return JSON.stringify([year.ledgerFiles.map(f=>f.hash),group.budget,income.map(r=>[r.date,r.type,r.amount,r.time,...(r.type==='기타 입금'?[r.note||'']:[])]),expenses.map(r=>[r.id,r.date,r.amount,r.refund,r.refundDate,r.time,r.refundTime,r.included,r.reason,r.method])])}

// Transaction times distinguish multiple same-day payments with identical amounts.
function readBank(raw){
 const list=[]
 for(const [i,line] of raw.split(/\r?\n/).entries()){
  if(!line.trim())continue
  const [stamp='',out='',inc='']=line.split('\t').map(s=>s.trim())
  if(!list.length&&/일자|일시|날짜/.test(stamp))continue
  const m=stamp.match(/^(\d{4})[.\/\- ]+\s*(\d{1,2})[.\/\- ]+\s*(\d{1,2})\.?(?:[ T]+(\d{1,2}):(\d\d)(?::(\d\d))?)?$/)
  const num=s=>Math.abs(Number(s.replace(/[원₩,\s]/g,'')))
  const date=m&&m[1]+'-'+pad(m[2])+'-'+pad(m[3])
  const time=m&&m[4]?pad(m[4])+':'+m[5]+':'+(m[6]||'00'):''
  const kind=/^출금$|^입금$/.test(out)?out:num(out)?'출금':'입금'
  const amount=/^출금$|^입금$/.test(out)?num(inc):num(out)+num(inc)
  if(!m||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||time&&(+m[4]>23||+m[5]>59||+m[6]>59)||!amount||!Number.isSafeInteger(amount)||amount>9999999999||num(out)&&num(inc))throw Error((i+1)+'행의 거래일과 입출금액을 확인하세요.')
  list.push({date,time,amount,kind,row:i+1})
 }
 if(!list.length||list.length>500)throw Error('거래 1~500행을 붙여 넣으세요.')
 return list
}
function matchLedger(list){
 const ledger=[...income.map(r=>({...r,kind:'입금',name:r.type})),...expenses.map(r=>({...r,kind:'출금'})),...expenses.filter(x=>x.refund).map(r=>({date:r.refundDate,time:r.refundTime,kind:'입금',amount:r.refund,name:r.name+' 취소'}))]
 const used=new Set()
 const matches=list.map(x=>{
  const choices=ledger.filter(v=>v.date===x.date&&v.kind===x.kind&&v.amount===x.amount)
  const exact=x.time?choices.filter(y=>y.time===x.time):[]
  const possible=exact.length?exact:choices.filter(y=>!x.time||!y.time)
  const hit=possible.length===1&&!used.has(possible[0])?possible[0]:null
  if(hit)used.add(hit)
  return {hit,ambiguous:possible.length>0&&!hit}
 })
 return {matches,rest:ledger.filter(x=>!used.has(x))}
}
function bankMatches(raw){
 try{
  const list=readBank(raw),{matches,rest}=matchLedger(list)
  return [...list.map((x,i)=>[x.row,x.date+' '+x.time,x.kind,cash(x.amount),matches[i].hit?.name||(matches[i].ambiguous?'중복 대조':'수동 대조')]),...rest.map(x=>['장부',x.date,x.kind,cash(x.amount),x.name+' · 대조 필요'])]
 }catch(e){return [['','','','',e.message]]}
}
// Keep the recent bank comparison in memory. Persist only the selected local settlement file per year.
const recentLedger=new WeakMap()
async function readSettlement(file){
 const tab=(await rpc('parse',file)).tables.find(t=>tidy(t.rows[6]?.[1])==='지출일'&&tidy(t.rows[6]?.[2])==='지출내역')
 if(!tab)throw Error('서식 4의 집행내역 시트를 찾지 못했습니다.')
 const original=tab.rows.slice(8).filter(r=>/^\d+$/.test(r[0])&&r[1]&&r[2])
 return {tab,original}
}
function sameSettlement({tab,original}){
 return tidy(tab.rows[2]?.[2])===tidy(group.name)&&original.length>0&&original.every(r=>String(r[1]).startsWith(group.year+'-'))
}
async function reuseSettlement(){
 const file=year.settlementSource
 if(!file)return
 try{
  const ref=await readSettlement(file)
  if(sameSettlement(ref))return ref
 }catch{}
 alert('보관한 정산서의 연구회명·연도 또는 파일을 확인하세요. 다른 파일을 선택할 수 있습니다.')
}
function bankEntry(){
 popup('통장 거래표로 장부 채우기',form(notice('기존 거래와 먼저 대조합니다. 복사한 표의 거래일시, 출금액, 입금액 또는 거래일시, 구분(입금·출금), 금액 세 열을 사용합니다. 계좌번호와 상대방 이름은 붙이지 마세요.')+memo('paste','연구비에 해당하는 행만 붙여넣기','',8)+notice('집행 후 장부를 보완하는 기능입니다. 각 지급은 기안 확인 전까지 보류되며 기존 집행 준비 건은 원래 건에서 결제로 전환하세요.'),'중복 대조'),'wide')
 handle(async(d,f)=>{try{const rows=readBank(f.paste.value);recentLedger.set(year,rows);return bankBatch(rows,await reuseSettlement())}catch(e){error(e.message)}})
}
function bankBatch(list,reference,back){
 const {matches}=matchLedger(list)
 const rows=list.map((x,n)=>({...x,n})).filter(x=>!matches[x.n].hit)
 if(!rows.length){popup('거래표 확인',notice('모든 거래가 이미 장부에 있습니다. 새로 입력할 내역이 없습니다.'));return}
 const selection=rows.map(x=>[x.n,x.date+' '+x.time+'　'+x.kind+'　'+cash(x.amount)+(matches[x.n].ambiguous?' · 중복 확인':'')])
 const refunds=expenses.map((v,n)=>[n,v]).filter(([,e])=>net(e)>0&&!e.refund&&!e.split).map(([i,e])=>[i,e.date+' '+(e.time||'')+' '+e.name+' '+cash(e.amount)])
 popup('거래표에서 선택 등록',form(
 '<div class="bankSplit"><section class="batchRows grid">'+
 '<div class="line"><b>미처리 '+rows.length+'건</b><button type="button" class="textbtn" id="allDay">같은 날 출금 선택</button></div>'+
 '<label>거래 선택 · Ctrl 또는 Shift로 여러 행 선택<select name="batch" multiple size="10">'+options(selection,'')+'</select></label><b id="batchTotal" aria-live="polite"></b>'+
 '<p class="hint">같은 용도의 결제를 한 번에 분류합니다. 같은 날 여러 건을 묶어도 사전기안은 지급마다 확인합니다.</p></section>'+
 '<section class="grid batchFields">'+choice('action','처리 방법',['결제 · 기안 확인 보류','지원금','이자·할인','기타 입금','전액 취소 입금','이번 표에서 제외'],'결제 · 기안 확인 보류')+
 '<div class="grid" id="batchPayment">'+eventSelect(-1)+
 '<div class="batchRef"><button class="textbtn" type="button" id="loadRef">기존 정산서에서 분류 가져오기</button><small class="hint" id="refHint">선택한 파일을 이 연도에 보관해 마감 대조에도 사용합니다.</small><div id="refRows"></div></div>'+
 cols2(opt('name','정산 지출명'),opt('official','관련 공문 번호'))+recentOfficial()+
 cols2(choice('category','유형',kinds,'일반'),choice('type','정산 세목',[['','선택'],...moneyTypes],''))+
 choice('item','운영 항목',[['','세목을 먼저 선택하세요']],'')+
 cols2(choice('method','지급 방법',['카드','계좌이체','기타'],'카드'),amount('included','정산 포함액 · 1건만'))+
 choice('combine','정산 방식',['같은 날 한 행','각각 별도 행'],'같은 날 한 행')+'</div><div id="batchRefund">'+choice('refund','취소 대상',[['','선택'],...refunds],'')+'</div>'+opt('note','참고 · 차액 사유 또는 제외 근거')+'</section></div>'+
 choice('review','검토',['선택 확인 필요','분류와 금액 확인'],'선택 확인 필요'),'선택 건 저장',back?bankBack():''),'spacious batchDialog')
 if(back)$('#backToScan').onclick=back
 const f=getForm(),selected=()=>[...f.batch.selectedOptions].map(o=>list[+o.value])
 const action=val(f,'action'),name=val(f,'name')
 if(back)action.options[5].remove()
 function setItems(){
   const lines=year.items.filter(x=>!x.archived&&x.code&&x.code===f.type.value)
   const proposed=proposedItem(lines,f.type.value,f.category.value,name.value)
   f.item.innerHTML=options([['',f.type.value?'항목 미지정 · 나중에 연결':'세목을 먼저 선택하세요'],...lines.map(x=>[x.id,x.name+' · '+cash(x.amount-booked(x.id)-reserved(x.id))])],proposed?.id||'')
 }
 function resetReference(){
  f.refRow.value=''
  name.value=f.official.value=f.included.value=f.type.value=''
  f.category.value='일반';f.method.value='카드'
  if(+f.event.value>=0)f.event.onchange()
  else setItems()
 }
 function suggestReference(auto=false){
   if(!reference)return
   const set=selected(),total=sum(set)
   const candidates=reference.original.map((r,i)=>[i,r]).filter(([,r])=>set.length&&set.every(x=>x.kind==='출금'&&x.date===r[1])&&Number(r[11])>0&&Number(r[11])<=total&&moneyTypes.filter((_,n)=>+r[3+n]>0).length===1&&moneyTypes.some((_,n)=>+r[3+n]===+r[11]))
   $('#loadRef').textContent='서식 4 교체'
   $('#refHint').textContent=year.settlementSource?.name||'정산서 참고 중'
   $('#refRows').innerHTML=choice('refRow','해당 일자 정산 행',[['',candidates.length?'직접 입력 또는 행 선택':'일치하는 행 없음'],...candidates.map(([i,r])=>[i,r[2]+' · '+cash(+r[11])+(+r[11]!==total?' (차액 확인)':'')])],'')
   f.refRow.onchange=()=>{
     $('#refHint').textContent=year.settlementSource?.name||'정산서 참고 중'
     if(!f.refRow.value){resetReference();return}
     const r=reference.original[+f.refRow.value],difference=total-Number(r[11])
     if(difference&&set.length!==1){resetReference();return error('합계가 다릅니다. 차액이 있는 결제는 한 건씩 분류하세요.')}
     $('.error').textContent=''
     name.value=r[2];f.official.value=r[13]||''
     f.type.value=moneyTypes.find((_,n)=>+r[3+n]>0)
     f.category.value=guessCategory(name.value,f.type.value)
     f.method.value=r[12];f.included.value=difference?r[11]:''
     setItems();f.review.selectedIndex=0
     if(eventFill){f.event.value='-1';eventFill=null}
     if(f.event.value==='-1')suggestEvent()
   }
   const exact=candidates.filter(([,r])=>+r[11]===total)
   if(auto&&exact.length===1){
    const [idx,r]=exact[0]
    const used=expenses.some(e=>net(e)>0&&e.settlementRow?.sheet===year.settlementSource?.hash&&e.settlementRow?.index===idx)||grouped().some(g=>g.date===r[1]&&g.name===r[2]&&g.amount===total)
    if(!used){f.refRow.value=String(idx);f.refRow.onchange();$('#refHint').textContent='일자·금액 일치 · '+(year.settlementSource?.name||'분류 확인 필요')}
   }
 }
 $('#loadRef').onclick=async()=>{
   try{
    const file=(await rpc('pick',{kind:'table'}))[0];if(!file)return
    const next=await readSettlement(file)
    if(!sameSettlement(next))return error('연구회명과 운영 연도가 일치하는 정산서를 선택하세요.')
    const previous=year.settlementSource
    year.settlementSource=file
    try{await persist()}catch(e){year.settlementSource=previous;throw e}
    if(f.refRow?.value)resetReference()
    reference=next;$('.error').textContent='';suggestReference(true)
   }catch(e){error(e.message)}
 }
 let lastSelection=null,eventFill=null
 function suggestEvent(){
  const set=selected()
  if(!set.length||!set.every(x=>x.kind==='출금'&&x.date===set[0].date))return
  const related=events.map((v,n)=>[v,n]).filter(([v])=>v.date===set[0].date&&v.status!=='취소'&&
   (!f.refRow?.value||(v.official&&f.official.value&&normalizeDoc(v.official)===normalizeDoc(f.official.value))||tidy(v.name)===tidy(name.value)))
  if(related.length===1){
   f.event.value=String(related[0][1]);f.event.onchange()
   if(f.refRow?.value)eventFill={eventOnly:true}
  }
 }
 function refresh(){
  const set=selected()
  $('.error').textContent=''
  $('#batchTotal').textContent=set.length+'건 · '+cash(sum(set))
  $('#batchPayment').hidden=action.selectedIndex!==0
  $('#batchRefund').hidden=action.selectedIndex!==4
  $('#allDay').disabled=!set.length||!set.every(x=>x.kind==='출금'&&x.date===set[0].date)
  f.review.selectedIndex=0
  const key=[...f.batch.selectedOptions].map(o=>o.value).join(',')
  if(key===lastSelection)return
  lastSelection=key;eventFill=null
  f.included.readOnly=set.length!==1
  f.event.value='-1';name.value=f.official.value=f.included.value=f.type.value=f.note.value=f.refund.value=''
  f.category.value='일반';f.method.value='카드';setItems()
  if(f.refRow)f.refRow.value=''
  suggestReference(true)
  if(!f.refRow?.value)suggestEvent()
 }
 $('#allDay').onclick=()=>{
  const day=selected()[0]?.date
  for(const opt of f.batch.options){const x=list[+opt.value];opt.selected=x.date===day&&x.kind==='출금'}
  refresh()
 }
 f.batch.onchange=action.onchange=refresh;wireOfficial(f)
 f.event.onchange=()=>{
  if(f.refRow?.value){eventFill=null;return}
  const v=events[+f.event.value]
  if(v){
   name.value=v.name;f.official.value=v.official||'';f.category.value=guessCategory(v.name);f.category.onchange()
   eventFill={name:name.value,official:f.official.value,category:f.category.value,type:f.type.value,item:f.item.value}
  }else if(eventFill){
   if(name.value===eventFill.name)name.value=''
   if(f.official.value===eventFill.official)f.official.value=''
   if(f.category.value===eventFill.category&&f.type.value===eventFill.type&&f.item.value===eventFill.item){
    f.category.value='일반';f.type.value='';setItems()
   }
   eventFill=null
  }
 }
 f.category.onchange=()=>{f.type.value=moneyTypes[[2,4,6,5,1][f.category.selectedIndex]]||'';setItems()}
 f.type.onchange=setItems;refresh()
 f.oninput=e=>{if(e.target!==f.review)f.review.selectedIndex=0}
 handle(async(d,f)=>{
   const entries=selected(),idx=val(f,'action').selectedIndex,remaining=list.filter(v=>!entries.includes(v))
   if(!entries.length||!f.review.selectedIndex)return error('거래를 선택하고 분류와 금액을 확인하세요.')
   if(idx===5){if(!d.note)return error('이번 표에서 제외할 근거를 적어 주세요.');logChange('거래표 제외',entries.length+'건 · '+d.note)}
   else{
    if(entries.some(x=>!x.date.startsWith(group.year+'-')||x.date>TODAY||x.kind!==(idx?'입금':'출금')))return error('연도·일자 또는 입출금 구분을 확인하세요.')
    const keys=new Set()
    for(const x of entries){
     const k=x.date+x.time+x.amount
     if(keys.has(k)||matchLedger([x]).matches.some(a=>a.hit||a.ambiguous))return error('동일 거래를 구분할 수 없습니다. 시각까지 확인하거나 개별 등록하세요.')
     keys.add(k)
    }
    if(!idx){
     if(entries.some(x=>entries.some(y=>y!==x&&x.date===y.date&&x.amount===y.amount&&(!x.time||!y.time))))return error('같은 날 동일 금액은 시각을 함께 넣어 주세요.')
     const line=year.items.find(v=>v.id===d.item)
     if(d.item&&(!line||line.archived||line.code!==d.type))return error('정산 세목에 맞는 운영 항목을 선택하세요.')
     if(!d.method||!d.name||!d.type||d.included!==''&&(entries.length!==1||+d.included>entries[0].amount))return error('지출명, 세목과 정산 포함액을 확인하세요.')
     if(entries.some(x=>year.preps.some(r=>r.date===x.date&&r.amount===x.amount)))return error('같은 날짜와 금액의 집행 준비 건이 있습니다. 기존 건을 먼저 확인하세요.')
     const v=events[d.event],ids=new Map()
     const settlementRow=d.refRow&&year.settlementSource?{sheet:year.settlementSource.hash,index:+d.refRow,date:entries[0].date}:null
     for(const x of entries){
      const merge=!f.combine.selectedIndex&&entries.filter(y=>y.date===x.date).length>1
      if(merge&&!ids.has(x.date))ids.set(x.date,uid())
      expenses.push({id:uid(),settlementRow,bankKey:x.bankKey,date:x.date,time:x.time,amount:x.amount,event:+d.event,plan:plans[v?.plan]?v.plan:plans[line?.plan]?line.plan:currentPlan?year.base:-1,page:v?.page||(!v||v.plan===line?.plan?line?.source:'')||'',item:d.item||'',name:d.name,category:d.category,type:d.type,method:d.method,official:d.official,reason:d.note,included:d.included===''?null:+d.included,bundle:merge?d.name:'',bundleId:ids.get(x.date)||'',mode:'누락 실거래',exception:'거래표에서 등록 · 건별 사전기안 확인 대기',approval:''})
     }
    }else if(idx===4){
     const v=expenses[d.refund],x=entries[0]
     if(!v||entries.length!==1||v.amount!==x.amount||v.date>x.date||v.date===x.date&&v.time&&x.time&&v.time>x.time)return error('동일 금액의 앞선 결제 한 건과 전액 취소 입금을 연결하세요.')
     Object.assign(v,{refund:v.amount,refundBankKey:x.bankKey,refundDate:x.date,refundTime:x.time,refundNote:d.note||'거래표에서 취소 입금 확인',included:null})
    }else for(const x of entries)income.push({date:x.date,time:x.time,type:d.action,amount:x.amount,note:d.note,bankKey:x.bankKey})
   }
   await commit(entries.length+'건 처리',()=>{render();if(remaining.length)bankBatch(remaining,reference,back);else back?.()})
 })
}
async function checkSheet(file,replace=false){
 const saved=!file&&!replace&&await reuseSettlement()
 file??=saved?year.settlementSource:(await rpc('pick',{kind:'table'}))[0];if(!file)return
 const {tab,original}=saved||await readSettlement(file),rows=grouped()
 const differences=[]
 const compare=(n,k,a,b)=>{if(String(a??'')!==String(b??''))differences.push([n,k,a??'',b??''])}
 compare('기본','연구회명',group.name,tab.rows[2][2]);compare('기본','회장',group.chair,tab.rows[3][2])
 compare('기본','지원금',group.budget,tab.rows[2][11]);compare('기본','이자 등',interest(),tab.rows[3][11]);compare('기본','정산액',sum(rows),tab.rows[4][11])
 for(let i=0;i<Math.max(rows.length,original.length);i++){
  const a=rows[i],b=original[i]||[]
  if(!a||!b.length){differences.push([i+1,'행 확인',a?.name||'',b[2]||'']);continue}
  const values=[i+1,a.date,a.name,...a.amounts,a.amount,a.method,a.official,a.no]
  values.forEach((v,j)=>compare(i+1,['순','일자','용도',...moneyTypes,'합계','수단','공문','증빙'][j],v,j>=3&&j<=11?Number(b[j]||0):b[j]))
 }
 const linkedSource=file.hash===year.settlementSource?.hash
 const sourceAction=linkedSource?'분류 참고 해제':sameSettlement({tab,original})?'이 파일을 분류에도 사용':''
 popup('서식 4 대조 결과',notice(esc(file.name)+' · 장부 '+rows.length+'행 · 파일 '+original.length+'행 · 차이 '+differences.length+'건. 기본 5항목과 집행 행 15열을 비교했습니다. 원본과 장부는 변경하지 않습니다.')+(differences.length?tabular(['순','항목','장부','파일'],differences):'')+btn('replaceSheet','다른 정산서와 비교')+(sourceAction?'<button type="button" class="btn" id="referenceToggle">'+sourceAction+'</button>':'')+btn('reports','마감으로 돌아가기'),'spacious')
 if(sourceAction)$('#referenceToggle').onclick=()=>{
  if(linkedSource)delete year.settlementSource
  else year.settlementSource=file
  return commit(linkedSource?'기존 지출은 유지하고 분류 참고를 해제했습니다.':'이 연도의 분류와 대조에 사용할 정산서를 보관했습니다.',reports)
 }
 return differences
}

function indicesFor(type,i){
 const r=expenses[i]
 if(!r)return []
 if(type==='등록부'&&r.event>=0)return expenses.map((v,n)=>v.event===r.event&&net(v)&&(n===i||requirementsFor(v).includes(type))?n:-1).filter(n=>n>=0)
 if(!['도서수령부','물품수령부','등록부'].includes(type))return [i]
 return r.bundleId?expenses.map((v,n)=>v.bundleId===r.bundleId&&net(v)&&(n===i||requirementsFor(v).includes(type))?n:-1).filter(n=>n>=0):[i]
}
function pageList(s,max){
 if(!s)return []
 const result=new Set()
 for(const item of s.replace(/~/g,'-').replace(/\s/g,'').split(',')){
  const [a,b=a]=item.split('-').map(Number)
  if(!/^\d+(-\d+)?$/.test(item)||a<1||b<a||b>max||b-a>5000)throw Error('PDF 1~'+max+'쪽 범위에서 선택하세요.')
  for(let i=a;i<=b;i++){if(result.has(i))throw Error('선택 범위 안에 겹치는 쪽이 있습니다.');result.add(i)}
 }
 return [...result]
}
function overlaps(d,pages,max){
 if(!d.pages||!pages)return true
 const prev=new Set(pageList(d.pages,max))
 return pageList(pages,max).some(p=>prev.has(p))
}
async function receiptPages(file){
 if(!file){
  const saved=[...new Map(docs.filter(d=>paymentDoc(d)&&d.pages&&/\.pdf$/i.test(d.file.name)).map(d=>[d.file.hash,d.file])).values()]
  if(saved.length){
   popup('전표 모음 연결',form(choice('source','보관한 PDF 또는 새 파일',[...saved.map((f,i)=>[i,f.name]),['','새 PDF 선택…']],0),'쪽 연결 열기'))
   return handle(async d=>{
    const selected=d.source===''?(await rpc('pick',{kind:'proof'}))[0]:saved[+d.source]
    if(selected)await receiptPages(selected)
   })
  }
 }
 file??=(await rpc('pick',{kind:'proof'}))[0];if(!file)return
 const count=await rpc('pages',file),rows=grouped()
 if(!rows.length)throw Error('정산 대상인 지출을 먼저 등록하세요.')
 const assigned=rows.map(r=>docs.find(d=>paymentDoc(d)&&d.file.hash===file.hash&&d.links.length===r.indices.length&&r.indices.every(i=>d.links.includes(i))))
 popup('전표 모음에서 쪽 연결',form(notice(esc(file.name)+' · '+count+'쪽. 정산 번호마다 해당 쪽을 지정하세요. 묶음 결제 전체에 한 번에 연결합니다. 빈 칸은 건너뜁니다.')+
 '<div class="pageAssignments">'+rows.map((r,i)=>`<label><b>${esc(r.no)}</b><span>${esc(r.name)} <small>${esc(r.date.slice(5))} · ${r.indices.length}건</small></span><strong>${esc(r.label)}</strong><input type="text" name="page${i}" value="${esc(assigned[i]?.pages||'')}" placeholder="예) 3-4"></label>`).join('')+'</div>'+
 choice('status','새로 연결할 전표 검토 상태',['확인 필요','확인 완료'],'확인 필요'),'선택 쪽 연결'),'wide')
 handle(d=>{
  try{
   const changes=[],existing=docs.filter(t=>t.file.hash===file.hash&&!assigned.some((a,i)=>t===a&&d['page'+i]))
   for(const [i,r] of rows.entries()){
    const pages=d['page'+i].replace(/~/g,'-').replace(/\s/g,'')
    if(!pages)continue
    pageList(pages,count)
    if(existing.some(t=>overlaps(t,pages,count)))return error(r.no+'에 이미 연결된 쪽이 포함돼 있습니다.')
    const target=assigned[i]
    const type=r.method==='계좌이체'?'이체확인증':'영수증'
    const item={file,links:r.indices.slice(),pages,type,status:target?.pages===pages&&target.type===type?target.status:d.status}
    changes.push({target,item});existing.push(item)
   }
   if(!changes.length)return error('연결할 쪽을 입력하세요.')
   for(const {target,item} of changes)if(target)Object.assign(target,item);else docs.push(item)
   return commit(changes.length+'개 정산 행에 전표를 연결했습니다.')
  }catch(e){error(e.message)}
 })
}

function reconcile(){
 const recent=recentLedger.get(year)
 const rows=[...income.map(r=>[r.date+' '+(r.time||''),r.type,cash(r.amount),'','']),...expenses.map(r=>[r.date+' '+(r.time||''),r.name,'',cash(r.amount),cash(included(r))]),...expenses.filter(r=>r.refund).map(r=>[r.refundDate+' '+(r.refundTime||''),r.name+' 취소',cash(r.refund),'',''])].sort((a,b)=>String(a[0]).localeCompare(b[0]))
 popup('통장 거래 대조',form(btn('bankScan',ico('bank',17)+'통장 PDF 자동 대조')+linked(year.ledgerFiles)+notice('사본과 대조해 누락된 입금·개별 결제·환불을 확인하세요. 통장 잔액과 정산액을 각각 계산합니다.')+'<details'+(recent?' open':'')+'><summary>입출금 표와 자동 대조</summary>'+(recent?'<button type="button" id="useRecent" class="textbtn">방금 입력한 거래 '+recent.length+'건 불러오기</button>':'')+memo('bankPaste','거래일시·출금액·입금액 또는 거래일시·입출금 구분·금액을 복사하세요. 원문은 저장하지 않습니다.','',3)+'<div id="matched"></div></details><details class="bankHistory"'+(recent?'':' open')+'><summary>장부 '+rows.length+'건 · 일자별 내역</summary><div>'+tabular(['일자','내역','입금','출금','정산'],rows)+'</div></details>'+info([['계좌 잔액',cash(received()-paid())],['정산 합계',cash(sum(grouped()))]])+(group.year!==2026?choice('formChecked','2026년 양식을 올해 적용할 수 있는지 확인',['미확인','확인 완료'],year.formReview?'확인 완료':'미확인'):'')+amount('balance','통장 최종 잔액 (원)',null)+choice('checked','건별 입출금 확인',['미확인','대조 완료'],'미확인'),'대조 기록'),'wide')
 const paste=getForm().bankPaste
 getForm().balance.oninput=()=>{val(getForm(),'checked').selectedIndex=0}
 paste.oninput=()=>{
  val(getForm(),'checked').selectedIndex=0
  const table=bankMatches(paste.value)
  $('#matched').innerHTML='<details><summary>대조 내역 '+table.length+'행 · 펼쳐 보기</summary>'+tabular(['행','일자','구분','금액','일치 후보'],table)+'</details>'
  try{
   const {matches,rest}=matchLedger(readBank(paste.value)),hit=matches.filter(v=>v.hit).length
   $('#matched').insertAdjacentHTML('afterbegin',notice('일치 '+hit+'건 · 통장에만 '+(matches.length-hit)+'건 · 장부에만 '+rest.length+'건'))
  }catch(e){$('#matched').textContent=e.message}
 }
 if(recent)$('#useRecent').onclick=()=>{paste.value=recent.map(x=>[x.date+' '+x.time,x.kind,x.amount].join('\t')).join('\n');paste.oninput()}
 handle(d=>{
   if(!year.ledgerFiles.length||d.balance===''||+d.balance!==received()-paid()||d.checked!=='대조 완료')return error('통장 내역 첨부, 건별 대조와 최종 잔액을 확인하세요.')
   if(d.bankPaste){
    let raw;try{raw=readBank(d.bankPaste)}catch(e){return error(e.message)}
    const {matches,rest}=matchLedger(raw)
    if(rest.length||matches.some(a=>!a.hit))return error('표와 장부의 누락·중복 행을 확인하세요. 표를 지우면 직접 대조할 수 있습니다.')
   }
   // A manual check supersedes the OCR count but keeps the corrections for future scans.
   if(year.bankReview){delete year.bankReview.matched;year.bankReview.draft=false}
   year.reconciled=accountKey();year.formReview=d.formChecked==='확인 완료'
   return commit('대조 결과를 저장했습니다.',reports)
 })
}

const sectionLabels=['연구 주제와 목적','활동 개요','활동 내용과 결과','활동 결과 공유','연구 성과 및 제언']
function readSections(raw){
 const lines=raw.lines,loc=n=>lines.findIndex(s=>s.startsWith(n+'.'))
 const [a,b,c]=[4,5,6].map(loc)
 const table=re=>raw.tables.find(t=>re.test(tidy(t.rows[0].join(''))))?.rows||[]
 const org=table(/구분직위성명소속/),activities=table(/날짜.*활동.*주요내용/),sharing=table(/게시물번호.*연구회명/)
 if(a<0||b<=a||c<=b||!activities.length)throw Error('서식 3의 활동 개요와 4~6번 항목을 확인할 수 없습니다.')
 const body=lines.slice(a+1,b),topic=body.find(v=>/연구\s*주제\s*[:：]/.test(v)),purpose=body.find(v=>/연구\s*목적\s*[:：]/.test(v))
 const after=s=>s?.split(/[:：]/).slice(1).join(':').trim()||''
 const captions=[],quotes=[],notes={}
 let period=''
 for(const t of raw.tables){
  if(t.rows[0].length!==2)continue
  for(const [i,row] of t.rows.entries())for(const [j,s] of row.entries())if(s){
   if(i%2===0){if(t.rows[i+1]?.[j])notes[t.rows[i+1][j]]=s;else quotes.push(s)}
   else captions.push((notes[s]?notes[s]+'\n':'')+s)
  }
 }
 const counts=tidy(org.at(-1)?.join('')).match(/회원수(\d+)명.*자문(?:위원)?(\d+)명/)
 return {name:after(lines.find(s=>/교육연구회명\s*[:：]/.test(s))),school:after(lines.find(s=>s.includes('중심학교명'))),
  size:counts?[+counts[1],+counts[2]]:null,topic:after(topic),purpose:after(purpose),
  narrative:body.filter(s=>s!==topic&&s!==purpose).concat(quotes).join('\n'),shared:lines.slice(b+1,c).join('\n'),outcomes:lines.slice(c+1).join('\n'),
  captions,activities:activities.slice(1).filter(r=>r[1]).map(r=>[period=r[0]||period,...r.slice(1).map(v=>v||'')]),posts:sharing.slice(1).filter(r=>r[0]&&r[2])}
}
function reportLinks(p){
 const done=events.filter(e=>e.status==='실시').sort(byDate)
 const taken=new Set((p.eventIds||[]).filter(Boolean))
 return p.activities.map((row,i)=>{
  const title=tidy(row[1]),id=p.eventIds?.[i]||''
  const matches=done.filter(e=>!taken.has(e.id)&&title&&tidy(e.name)===title)
  const prior=p.separateIds?.[i]||[]
  const fresh=matches.filter(e=>!prior.includes(e.id))
  const unique=fresh.length===1&&matches.length===1&&p.activities.filter(r=>tidy(r[1])===title).length===1
  const stale=!!id&&!done.some(e=>e.id===id)
  const selected=id||(unique?fresh[0].id:'')
  const list=[['','원고에만 유지'],...done.map(e=>[e.id,e.date+' '+e.name])]
  if(stale)list.unshift([id,'기존 일정이 미실시 상태입니다 · 다시 선택'])
  return {matches,stale,review:stale||(!id&&fresh.length>0),html:choice('ev'+i,esc(row[0]+' · '+row[1]),list,selected)}
 })
}
function relinkReport(){
 const p=year.paper
 if(!p?.activities?.length)return
 const links=reportLinks(p)
 popup('원고와 실시 일정 연결',form(notice('한 활동에 일정을 연결하면 보고서에 한 번만 표시합니다. 같은 제목이 한 쌍일 때만 미리 선택합니다. 서로 다른 활동이면 원고에만 유지하세요. 본문과 사진은 유지됩니다.')+
  links.map(v=>v.html).join(''),'연결 저장'),'wide')
 handle(d=>{
  const ids=links.map((_,i)=>d['ev'+i]||''),used=ids.filter(Boolean)
  if(new Set(used).size!==used.length)return error('한 일정을 두 행에 연결했습니다.')
  if(used.some(id=>!events.some(e=>e.id===id&&e.status==='실시')))return error('미실시 일정을 바꾸거나 원고에만 유지하세요.')
  if(JSON.stringify(p.eventIds)!==JSON.stringify(ids))delete year.reportReview
  p.eventIds=ids
  p.separateIds=reportLinks(p).map((link,i)=>ids[i]?[]:link.matches.map(e=>e.id))
  return commit('일정 연결을 저장했습니다.',reports)
 })
}
async function readReport(file){
 file??=(await rpc('pick',{kind:'table'}))[0];if(!file)return
 if(file.hash===year.paper?.file?.hash){
  if(year.paper.activities?.length)return relinkReport()
  throw Error('이미 반영한 원고입니다.')
 }
 const raw=await rpc('parse',file),src=readSections(raw)
 const photos=['HWP','HWPX'].includes(raw.format)?await rpc('reportPhotos',file):[]
 src.photos=photos.map((f,i)=>({...f,anchor:raw.anchors?.[f.name.replace(/\.[^.]+$/,'')],label:src.captions.length===photos.length?src.captions[i]:'자료 '+(i+1)}))
 const links=reportLinks(src)
 popup('기존 결과보고서와 비교',form(info([['원고 연구회명',src.name],['중심학교',src.school],['연구 주제',src.topic],['조직',src.size?.join('명 · 자문 ')+'명'],['활동',src.activities.length+'건'],['게시 기록',src.posts.length+'건'],['추출 사진',photos.length+'개']])+notice('계획과 명단은 보존합니다. 실시 일정과 연결하면 일자와 출석을 가져오고 원고의 기간과 요약을 유지합니다. 연결하지 않은 행은 보고서에만 넣습니다.')+
 links.map(v=>v.html).join('')+
 notice('추가 문안은 그대로 유지합니다. 가져온 한글 본문·사진은 공개 검토본에서 기본 제외합니다. 한글 파일의 내장 사진은 순서와 설명을 검토한 뒤 선택하세요.')+
 choice('replace','원고 적용',[['','선택하세요'],['yes',year.paper?'이전 불러온 원고 교체':'비공개 원고로 보관']]),'원고 반영'),'wide')
 handle(d=>{
  if(!d.replace)return error('적용 방법을 선택하세요.')
  const eventIds=src.activities.map((_,i)=>d['ev'+i])
  if(new Set(eventIds.filter(Boolean)).size!==eventIds.filter(Boolean).length)return error('한 일정을 두 행에 연결했습니다.')
  if(year.paper)logChange('보고 원고 교체',year.paper.file.name,year.paper)
  year.paper={...src,file,eventIds}
  year.paper.separateIds=reportLinks(year.paper).map((link,i)=>eventIds[i]?[]:link.matches.map(e=>e.id))
  delete year.reportReview
  year.report.shareText='';year.report.shareActivities=''
  return commit('원고와 연결을 저장했습니다.',reports)
 })
}
function reportContent(){
 const done=events.filter(e=>e.status==='실시').sort(byDate),p=year.paper||{},u=year.report
 const count=e=>{const list=Object.values(e.att||{});return list.some(v=>['출석','결석'].includes(v.actual))?String(list.filter(v=>v.actual==='출석').length):e.participants}
 const finals=works.flatMap(w=>w.parts.filter(p=>p.state==='최종 확정').map(p=>[w.name,w.lesson,p.name,w.who,w.applied,p.versions.at(-1)?.date||'']))
 const roster=year.roster||members,staff=roster.filter(r=>['회장','총무'].includes(r.role))
 const size=[roster.filter(r=>r.role!=='자문').length,roster.filter(r=>r.role==='자문').length]
 const rows=[],warnings=[],unlinked=[],used=new Set()
 const add=(e,src=[])=>{
  if(e)used.add(e.id)
  const value=e&&count(e)
  if(value&&src[3]&&/^\d+$/.test(src[3])&&value!==src[3])warnings.push(e.name+' · 출석 '+value+'명, 원고 '+src[3]+'명')
  rows.push([e?.period||src[0]||e?.date,e?.name||src[1],e?.brief||src[2]||e?.result||'',value||src[3]||'–',e?.channel||src[4]||''])
 }
 const links=p.activities?reportLinks(p):[]
 for(const [i,r] of (p.activities||[]).entries()){
  const id=p.eventIds?.[i],e=done.find(x=>x.id===id)
  if(links[i].review)unlinked.push(r[1]+(links[i].stale?' · 연결한 일정의 실시 여부 확인':' · 같은 이름의 실시 일정과 연결 확인'))
  add(e,r)
 }
 done.filter(e=>!used.has(e.id)).forEach(e=>add(e))
 if(p.size&&p.size.join()!==size.join())warnings.push('명단 기준 회원 '+size[0]+'명·자문 '+size[1]+'명 / 원고 회원 '+p.size[0]+'명·자문 '+p.size[1]+'명. 명단과 변경 근거를 확인하세요.')
 if(group.headcount&&roster.length!==group.headcount)warnings.push('계획 표기 '+group.headcount+'명 / 명단 '+roster.length+'명(자문 포함)')
 if(p.name&&tidy(p.name)!==tidy(group.name))warnings.push('연구회명이 원고와 다릅니다. 설정에서 확인하세요.')
 if(p.topic&&tidy(p.topic)!==tidy(group.topic))warnings.push('계획과 결과의 연구 주제가 다릅니다. 최종 연구 주제를 확인하세요.')
 const posts=works.filter(w=>w.postId).map(w=>[w.postId,group.name,w.postTitle||w.name,w.postAuthor||w.who,w.post||''])
 for(const r of p.posts||[])if(!posts.some(a=>a[0]===r[0]))posts.push(r)
 const topic=u.finalTopic||p.topic||group.topic||currentPlan?.topic||''
 const body=[['연구 주제　'+topic,(u.purpose||p.purpose)?'연구 목적　'+(u.purpose||p.purpose):''].filter(Boolean).join('\n'),
  rows.map(r=>r.join(' · ')).join('\n'),
  [p.narrative,...done.map(e=>[e.result&&e.result!==e.brief&&!p.narrative?.includes(e.result)?e.result:'',e.photo].filter(Boolean).join('\n')).filter(Boolean)].filter(Boolean).join('\n\n'),
  [p.shared,...works.filter(w=>w.post&&!w.postId).map(w=>w.name+' · '+w.post)].filter(Boolean).join('\n'),
  p.outcomes||(finals.length?'최종 확정한 결과물 '+finals.length+'건':'')]
 return {body,topic,finals,roster,done,staff,size,rows,posts,warnings,unlinked,school:u.school||p.school||staff.find(r=>r.role==='회장')?.school||''}
}
function reportMarkup(pub=false,photos=[],appendix=true){
 const {body,finals,roster,staff,size,rows,posts,school}=reportContent(),u=year.report,p=year.paper||{}
 const show=!pub||u.shareActivities==='yes',prose=!pub||u.shareText==='yes'
 const para=(...texts)=>texts.filter(Boolean).map(text=>'<p>'+esc(text)+'</p>').join('')
 const chair=staff.find(r=>r.role==='회장')
 const counts=p.size&&u.useCounts==='paper'?p.size:size
 let html='<section><h2>1. 교육연구회명　'+esc(group.name)+'</h2>'
 if(!pub)html+=para('중심학교명　'+school+'　　작성자　'+(u.writer||group.chair)+(u.phone||chair?.office?'　　연락처　'+(u.phone||chair.office):''))
 html+='<h2>2. 교육연구회 조직 현황</h2>'
 if(!pub)html+=tabular(['구분','직위','성명','소속','학교전화','비고'],staff.map(r=>[r.role,r.position,r.name,r.school,r.office,'']))
 html+=para('회원수 '+counts[0]+'명(회장·총무 포함), 자문위원 '+counts[1]+'명 별도')
 html+='<h2>3. 활동 개요</h2>'+(show?tabular(['날짜(기간)','활동','주요 내용','참석자 수','비고'],rows).replace('<table>','<table class="eventsTable">'):'')+para(u.p1)+'</section>'
 html+='<section class="chapter"><h2>4. 활동 내용 및 결과</h2>'+para(prose?body[0]:'',u.p0)
 const chunks=prose?body[2].split(/\n(?=[가-힣]\. )/):[]
 const assigned=new Set()
 const art=ids=>ids.length?'<div data-art="'+ids.join(',')+'"></div>':''
 chunks.forEach((chunk,i)=>{
   const [heading,...rest]=chunk.split('\n'),named=/^[가-힣]\. /.test(heading)
   const ids=photos.map((f,n)=>f.anchor===heading&&!assigned.has(n)?n:-1).filter(n=>n>=0)
   ids.forEach(n=>assigned.add(n))
   if(named&&i&&ids.length)html+='</section><section class="chapter">'
   html+=named?'<h3>'+esc(heading)+'</h3>'+para(...rest):para(chunk)
   html+=art(ids)
 })
 html+=para(u.p2)
 if(!pub&&p.captions?.length&&p.photos?.length!==p.captions.length)html+=para(p.captions.join('\n'))
 html+='</section><section class="chapter"><h2>5. 교육연구회 활동 결과 공유</h2>'+para(prose?body[3]:'',u.p3)
 if(show&&posts.length)html+=tabular(['게시물 번호','교육연구회명','연구 결과자료 제목','작성자','비고'],posts.map(r=>pub?[r[0],group.name,r[2],'','']:r))
 html+='<h2>6. 연구 성과 및 제언</h2>'+para(prose?body[4]:'',u.p4)+'</section>'
 const more=photos.map((f,n)=>n).filter(n=>!assigned.has(n))
 if(more.length)html+='<section class="chapter"><h2>활동 사진과 자료</h2>'+art(more)+'</section>'
 if(!pub&&appendix&&u.appendix!=='no')html+='<section class="chapter"><h2>내부 대조용 명단</h2>'+tabular(['성명','소속','역할'],roster.map(r=>[r.name,r.school,r.role]))+(finals.length?'<h2>확정 결과물</h2>'+tabular(['과업','차시','결과물','담당','적용과 보완','확정일'],finals):'')+'</section>'
 return htmlDoc(group.year+'. '+group.name+' 운영 결과보고서',html).replace('</style>','body{font-size:14px;line-height:1.6;margin:0 auto}h1{font-size:23px;margin:0 0 8px}h2{font-size:18px;margin:14px 0 5px;break-after:avoid}p{margin:6px 0;orphans:2;widows:2}td,th{font-size:12px;padding:5px;white-space:pre-line;word-break:keep-all;overflow-wrap:anywhere}h3{font-size:17px;color:#175349;break-after:avoid;margin:12px 0 6px}.eventsTable{table-layout:fixed}.eventsTable th:nth-child(1){width:10%}.eventsTable th:nth-child(2){width:17%}.eventsTable th:nth-child(4){width:9%}.eventsTable th:nth-child(5){width:10%}.eventsTable td,.eventsTable th{line-height:1.45;padding:5px 4px}.eventsTable td:not(:nth-child(3)){text-align:center}.photos{display:flex;break-inside:avoid;gap:4mm;margin-top:3mm}.photos figure{margin:0;width:49%;text-align:center;font-size:12px}.photos img{width:100%;height:40mm;object-fit:contain}.photos figcaption{line-height:1.3}</style>')
}
function reportPhotos(){return activityPhotos().filter(f=>year.photoIds?.includes(f.hash))}
function reportFields(auto){
 const u=year.report,p=year.paper||{},chair=auto.staff.find(r=>r.role==='회장')
 return (auto.unlinked.length?notice(auto.unlinked.map(esc).join('<br>')):'')+(auto.warnings.length?notice(auto.warnings.map(esc).join('<br>'))+btn('reviewReport','원고 차이와 근거 확인'):'')+btn('readReport','기존 결과보고서 한글 원고 불러오기')+(year.paper?.activities?.length?btn('relinkReport','원고와 실시 일정 연결'):'')+
 form('<details open class="entry"><summary>조직 현황과 연구 주제</summary>'+
 cols2(opt('school','중심학교명',u.school,'text','placeholder="'+esc(auto.school)+'"'),opt('writer','작성자',u.writer,'text','placeholder="'+esc(group.chair)+'"'))+
 cols2(opt('phone','연락처 · 공란은 학교전화',u.phone,'text','placeholder="'+esc(chair?.office)+'"'),choice('appendix','내부 명단·결과물 부록',[['yes','포함'],['no','제외']],u.appendix||'yes'))+
 (p.size&&p.size.join()!==auto.size.join()?choice('useCounts','보고서 인원 기준',[['','명단 집계'],['paper','기존 원고 표기 유지 · 차이 확인 필요']],u.useCounts):'')+
 opt('finalTopic','최종 연구 주제 · 공란은 자동',u.finalTopic)+memo('purpose','연구 목적 · 공란은 원고 사용',u.purpose,2)+'</details>'+
 sectionLabels.map((s,i)=>'<details class="entry"><summary>'+s+'</summary><p class="long">'+esc(auto.body[i]||'연결된 내용이 없습니다.')+'</p>'+(i===3?auto.posts.map(r=>'<p>'+esc(r.join(' · '))+'</p>').join(''):'')+memo('p'+i,'추가 문안 · 공개 검토본에도 포함',u['p'+i]||'',3)+'</details>').join('')+
 notice('공개본에는 연구회명·명단 집계·추가 문안만 기본 포함됩니다. 자동 내용을 추가할 때에는 본문과 표의 개인정보를 먼저 검토하세요.')+
 cols2(choice('shareActivities','활동 표·게시 표',[['','공개 제외'],['yes','검토 후 공개 포함']],u.shareActivities),choice('shareText','연구 주제·목적·활동 본문·성과',[['','공개 제외'],['yes','검토 후 공개 포함']],u.shareText)),'원고 저장')
}
function activityPhotos(){
 return [...new Map([...(year.paper?.photos||[]),...events.filter(e=>e.status==='실시').flatMap(e=>filesFor(e).filter(f=>/\.(png|jpg|jpeg|bmp)$/i.test(f.name)).map(f=>({hash:f.hash,name:f.name,label:[e.date,e.name,e.place,e.photo].filter(Boolean).join(' · ')})))].map(f=>[f.hash,f])).values()]
}
function photoOptions(){
 const items=activityPhotos()
 return items.length?`<details class="entry"><summary>내부 PDF·DOCX에 넣을 사진 선택 · ${items.length}개</summary><label class="photoline allPhotos"><input type="checkbox" id="allPhotos">내부용 사진 전체 선택</label>${items.map((f,n)=>`<label class="photoline"><input type="checkbox" data-photo="${n}" ${year.photoIds?.includes(f.hash)?'checked':''}>${esc(f.label+' · '+f.name)}</label>`).join('')}</details>`:''
}
// Keep the active year-end section in view when the user scrolls or jumps.
function updateClosingStep(){
 const nav=m.querySelector('.closingNav')
 if(!nav)return
 const edge=nav.getBoundingClientRect().bottom+32
 const sections=[...m.querySelectorAll('.closingBody>h3')]
 const bottom=m.scrollTop>0&&m.scrollTop+m.clientHeight>=m.scrollHeight-2
 const index=bottom?sections.length-1:Math.max(0,sections.findLastIndex(s=>s.getBoundingClientRect().top<=edge))
 ;[...nav.children].forEach((button,i)=>{
  if(i===index)button.setAttribute('aria-current','step')
  else button.removeAttribute('aria-current')
 })
}
m.addEventListener('scroll',updateClosingStep,{passive:true})
const reportFilters=new WeakMap()
const categoryOfIssue=b=>b.op.startsWith('evidence:')?'증빙':b.op.startsWith('edit:money:')?'지출·기안':'입금·정산 등'
function closingReview(blocks){
 if(!blocks.length)return notice('기안과 증빙 확인을 마쳤습니다. 최종 서식과 발송 자료를 확인하세요.')
 const counts=new Map()
 for(const b of blocks)counts.set(categoryOfIssue(b),(counts.get(categoryOfIssue(b))||0)+1)
 const pick=counts.size>1?'<select id="reviewFilter" aria-label="제출 전 확인 항목">'+options([['','전체 '+blocks.length+'건'],...[...counts].map(([k,n])=>[k,k+' '+n+'건'])],reportFilters.get(year)||'')+'</select>':''
 return '<details open class="attention"><summary>제출 전 확인 · '+blocks.length+'건</summary>'+pick+
  '<div class="issueLinks">'+blocks.map(b=>btn(b.op,esc(b.text)+ico('next',16),'resolveIssue')).join('')+'</div></details>'
}
function reports(){
 staged={}
 const rows=grouped(),blocks=closingIssues(),bal=(group.budget||0)+interest()-sum(rows),auto=reportContent()
 const ensure=(list,op)=>list.map((f,n)=>linked([f])+btn('removeCover:'+op+':'+n,'제외','textbtn')).join('')
 popup('12월 보고·정산',`<div class="grid closingBody">
 <nav class="closingNav" aria-label="보고·정산 단계">${['정산 대조','증빙 편철','결과보고','제출 보관'].map((n,i)=>btn('jump:'+i,'<i>'+(i+1)+'</i>'+n)).join('')}</nav>
 <h3>1　정산 대조</h3>${info([['지원금',cash(group.budget)],['이자·할인',cash(interest())],['순지출',cash(paid())],['정산 포함액',cash(sum(rows))+' · '+rows.length+'행'],['정산 잔액',cash(group.budget==null?null:bal)],['계좌 잔액',cash(received()-paid())],['기안 보류액',cash(expenses.filter(r=>hold(r)).reduce((t,r)=>t+net(r),0))],['연결한 증빙',docs.length+'개']])}
 ${balanceExplanation()}
 ${closingReview(blocks)}
 <details><summary>정산 행 · 관련 공문 · 사전기안 대조</summary>${rows.map(r=>`<div class="entry"><b>${esc(r.no+' · '+r.name+' · '+r.label)}</b><p>관련 공문　${esc(r.official||'미확인')}</p>${r.indices.map(n=>btn('detail:money:'+n,esc(expenses[n].name+' · '+(expenses[n].approval||'기안 미확인')),'result')).join('')}</div>`).join('')}</details>
 <div class="links">${btn('ledger','서식 4 검토용 엑셀')+btn('checkSheet','기존 정산서와 비교')+btn('csv:money','내부 대조 원장')+btn('groups','정산 묶음 관리')}</div>
 <h3>2　증빙자료 편철</h3>
 ${notice('서명한 정산서와 통장 내역 뒤에 카드·이체 증빙, 수령부, 등록부, 강사 서류를 넣습니다. 내부공문은 별도 보관합니다.')}
 <div class="links">${btn('signed','정산 서명본 추가')+btn('bank','통장 내역 추가')+btn('bankScan','통장 PDF 대조')+btn('reconcile','수동 대조')}</div>
 ${ensure(year.signed,'signed')+ensure(year.ledgerFiles,'ledgerFiles')}
 <details><summary>합본 구성과 선택한 쪽</summary>${bundleRows().map(r=>'<div class="entry"><b>'+esc(r.no+' · '+r.name)+'</b><br>'+r.files.map(f=>esc(f.name+' · '+(f.pages||'전체'))).join('<br>')+'</div>').join('')}</details>
 ${choice('paperStyle','합본 구성',['목차 먼저','서명본 먼저 · 구분지 5종'],year.paperStyle)}
 <div class="links">${btn('bundle','검토용 합본 PDF')+btn('receiptPages','전표 모음 연결')+btn('bindLetters','내부공문 일괄 연결')+btn('allProof','전체 증빙자료')}</div>
 <h3>3　서식 3 결과보고서 초안</h3>
 ${notice('내부용은 기준 명단 '+auto.roster.length+'명, 실시 활동 '+auto.done.length+'건, 확정 결과물 '+auto.finals.length+'건을 자동 반영합니다. 공개 검토본은 공개 범위를 따로 고릅니다.')}
 ${reportFields(auto)}
 ${photoOptions()}
 <label class="photoline"><input type="checkbox" id="reviewedPhotos">이번 공개 PDF에도 선택한 사진과 설명 포함 · 초상권과 개인정보 검토 후 선택</label>
 <div class="links">${btn('reportDoc','편집용 DOCX')+btn('reportPDF','내부용 PDF')+btn('report','내부용 HTML')+btn('publicPDF','공개 검토 PDF')+btn('public','공개 검토 HTML')}</div>
 <h3>4　제출본 확인과 보관</h3>
 ${notice('서식 4는 2026년 서식 기반입니다. 공문 제출 전 해당 연도 서식, 공개 범위와 합본의 모든 쪽을 확인하세요.')}
 <div id="packageArea">${packagePanel(blocks,auto)}</div>
 <div class="links">${btn('finalLedger','정산서 확정 출력')+btn('finalBundle','증빙 확정 출력')+btn('submission','발송·게시 기록')+btn('archive','현재 전체 백업')}</div>
 ${year.submissions.map(s=>`<div class="entry"><b>${esc(s.date+' · '+s.state+' · '+s.code)}</b>${esc(s.note)}${linked(s.files)}</div>`).join('')}</div>`,'spacious')
 const nav=$('.closingNav')
 const measure=()=>m.style.setProperty('--dialog-head',m.querySelector('.dh').offsetHeight+'px')
 measure()
 const header=new ResizeObserver(()=>{if(!nav.isConnected){header.disconnect();return}measure()})
 header.observe(m.querySelector('.dh'))
 const review=$('#reviewFilter')
 if(review){
  const links=$('.issueLinks')
  review.onchange=()=>{
   reportFilters.set(year,review.value)
   ;[...links.children].forEach((el,i)=>{el.hidden=!!review.value&&categoryOfIssue(blocks[i])!==review.value})
   links.scrollTop=0
  }
  review.onchange()
 }
 updateClosingStep()
 m.querySelector('[name=paperStyle]').onchange=e=>{year.paperStyle=e.target.value;persist()}
 const photos=[...m.querySelectorAll('[data-photo]')],all=$('#allPhotos')
 if(all){
  const list=activityPhotos()
  const update=save=>{
   const selected=photos.filter(t=>t.checked)
   all.checked=photos.length===selected.length;all.indeterminate=selected.length>0&&!all.checked
   if(save){year.photoIds=selected.map(x=>list[x.dataset.photo].hash);persist()}
  }
  for(const tag of photos)tag.onchange=()=>update(true)
  all.onchange=()=>{for(const tag of photos)tag.checked=all.checked;update(true)}
  update(false)
 }
 getForm().oninput=e=>{if(e.target.name){year.report[e.target.name]=e.target.value;persist()
  if(['finalTopic','useCounts'].includes(e.target.name))$('#packageArea').innerHTML=packagePanel(blocks,reportContent())}}
 handle(d=>{year.report=d;return commit('원고를 저장했습니다.',reports)})
}
async function deliver(op){
 const final=op.startsWith('final'),bundle=/bundle/i.test(op),rows=grouped()
 if(!rows.length||group.budget==null)return alert('선정 지원금과 지출을 먼저 기록하세요.')
 const incomplete=closingIssues().filter(b=>bundle||b.op!=='signed').map(b=>b.text)
 if(final&&incomplete.length)return alert('확정 보류 · '+incomplete[0]+' 등 '+incomplete.length+'건을 확인하세요.')
 if(bundle&&!confirm('선택한 쪽과 개인정보 포함 범위를 확인했나요? 증빙은 공개 게시용으로 사용하지 마세요.'))return
 const state=final?'제출용':'검토용'
 const ok=await rpc('export',{kind:bundle?'bundle':'ledger',name:group.year+'_'+(bundle?'증빙자료':'서식4_정산보고서')+'_'+state,rows:bundle?bundleRows():rows,layout:year.paperStyle?.startsWith('서명본')?'official':'index',state,group,year:group.year,interest:interest()})
 if(ok)alert(state+' 파일을 저장했습니다.')
}

