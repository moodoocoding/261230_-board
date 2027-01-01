// User-defined operating lines roll up into the eight columns of the supplied 2026 form.

// An item identifies one plan line, while its code identifies a column in the settlement.
let sheetFocus=''
const wonDigits=n=>Number(n).toLocaleString('ko-KR')
const categoryTotals=a=>[a.slice(0,4),a.slice(4,6),a.slice(6)].map(v=>v.reduce((a,b)=>a+b,0))
function budgetTransfer(before,after){
 const a=categoryTotals(before),b=categoryTotals(after)
 return a.some((x,i)=>x>b[i])&&a.some((x,i)=>x<b[i])
}
function budgetIssue(v){
 const s=(v.basis||'').replace(/[, \t]/g,'')
 for(const m of s.matchAll(/(\d+)원((?:[*×xX]\d+(?:회|명|개|시간|권|식|월|개월|종|일|매|인|세트)?)+)=(\d+)원/g)){
  const product=m[2].match(/\d+/g).reduce((n,x)=>n*Number(x),Number(m[1]))
  if(Number.isSafeInteger(product)&&product!==+m[3])return '산출식 계산은 '+cash(product)+'입니다. 계획서에 적힌 '+cash(+m[3])+'과 다릅니다.'
 }
 return ''
}
// A shared settlement code alone cannot tell a software subscription from a venue.
function proposedItem(items,code,category,name=''){
 const candidates=items.filter(v=>v.code===code&&code&&!v.archived)
 const named=candidates.filter(v=>tidy(v.name)&&tidy(v.name)===tidy(name))
 if(named.length===1)return named[0]
 // A single settlement category can include several budget lines, e.g. instructor and manuscript fees.
 const purposes=['강사','원고','소모품','인쇄','제본'].filter(word=>tidy(name).includes(word))
 if(purposes.length){
  const lines=candidates.filter(v=>purposes.every(word=>tidy(v.name).includes(word)))
  if(lines.length===1)return lines[0]
  if(purposes.length>1||candidates.some(v=>/강사|원고|소모품|인쇄|제본/.test(v.name)))return
 }
 if(candidates.length!==1)return
 const one=candidates[0]
 if(category==='AI·서비스'&&/시설|공간|장소|대관|차량/.test(one.name))return
 if(category==='물품 구입'&&/인쇄|제본/.test(one.name)&&!/인쇄|제본/.test(name))return
 return one
}
function accountLine(r){
 const has=year.items.find(v=>v.id===r.item)
 if(has)return has.id
 if(r.item)return 'other'
 return proposedItem(year.items,r.type,r.category||guessCategory(r.name,r.type),r.name)?.id||'other'
}
function budgetRows(){
 const all=year.items.map((v,i)=>({...v,i,spent:0,held:0,count:0,issue:budgetIssue(v)}))
 const extra={name:'항목 미지정',id:'other',code:'분류 필요',i:-1,amount:0,spent:0,held:0,count:0}
 const byId=new Map(all.map(v=>[v.id,v]))
 const row=r=>byId.get(accountLine(r))||extra
 for(const r of expenses){row(r).spent+=net(r);row(r).count++}
 for(const r of year.preps)if(!r.cancelled&&r.order==null&&!approvalIssue(r))row(r).held+=r.amount
 for(const o of orders)if(o.state==='주문 확정')row(o).held+=o.amount
 if(extra.count||extra.held||year.preps.some(r=>accountLine(r)==='other'))all.push(extra)
 return all
}
function sheetAmount(v){
 const raw=year.sheetDraft?.[v.id]
 if(raw==null)return v.amount
 if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw.trim())||+raw.replaceAll(',','')>9999999999)return null
 return +raw.replaceAll(',','')
}
function meter(amount,spent){
 const pct=amount>0?spent/amount*100:0
 return `<span class="usage ${spent>amount?'over':''}"><span><i style="width:${Math.min(100,pct)}%"></i></span>${amount>0?Math.round(pct*10)/10+'%':spent?'초과':'—'}</span>`
}
function sheetRow(v){
 const item=v.i>=0,active=sheetFocus===v.id,amount=sheetAmount(v),name=esc(v.name)
 const value=esc(year.sheetDraft?.[v.id]??wonDigits(v.amount))
 const editable=item&&!v.archived&&!year.budgetDraft
 return `<tr data-line-id="${v.id}" class="${active?'chosen ':''}${v.archived?'retired':''}">
 <td><span class="sheetCode">${esc(v.code||'미분류')}</span></td>
 <td><button type="button" class="sheetName" data-act="selectLine:${v.i}" aria-pressed="${active}" title="${name} 내역 보기"><span>${name}${v.archived?' · 보관':''}</span>${v.issue?'<small>산출식 확인</small>':''}</button></td>
 <td>${editable?`<input class="sheetInput" aria-label="${name} 편성액" inputmode="numeric" autocomplete="off" data-amt="${v.i}" value="${value}">`:item?wonDigits(v.amount):'—'}</td>
 <td>${wonDigits(v.spent)}</td><td>${wonDigits(v.held)}</td>
 <td class="remaining"><b></b></td><td class="barCell">${meter(amount,v.spent)}</td>
 <td>${item&&!v.archived?`<button class="rowAdd" data-act="lineExpense:${v.i}" aria-label="${name} 지출 추가" title="${name} 지출 추가">${ico('plus',16)}<span>지출</span></button>`:item?'':btn('assignLines','연결','textbtn')}</td></tr>`
}
function budgetMenu(){
 const tools=[['','예산 업무'],['deposits','입금 관리'],['prepList','집행 준비 '+year.preps.length+'건'],['orders','구매·수령'],['receiptList','수령부 출력'],['bankScan','통장 PDF 대조'],['bankEntry','거래표 입력'],['groups','정산 묶음'],['reports','정산·출력']]
 return `<select aria-label="예산 업무" id="budgetTools">${options(tools,'')}</select>`
}
function wireBudgetMenu(){
 $('#budgetTools').onchange=e=>{const op=e.target.value;e.target.value='';if(op)act(op)}
}
function moneyPage(){
 const rows=budgetRows(),chosen=rows.find(v=>v.id===sheetFocus)
 if(!chosen)sheetFocus=''
 const relevant=r=>!chosen||accountLine(r)===chosen.id
 const list=expenses.filter(e=>relevant(e)&&(!filter||stateOf('money',e)===filter)).reverse().sort((a,b)=>b.date.localeCompare(a.date))
 const preps=year.preps.map((r,n)=>({r,n})).filter(v=>relevant(v.r))
 const pending=orders.map((r,n)=>({r,n})).filter(v=>v.r.state==='주문 확정'&&relevant(v.r)&&!year.preps.some(t=>usesOrder(t,v.n)))
 const cap=group.budget,spent=paid(),held=planned(),total=listSum(year.items)
 const stats=[['선정 지원금',cap],['실제 집행',spent],['집행 예약',held],['편성 잔액',cap==null?null:cap-spent-held],['계좌 잔액',received()-spent]]
 const add=chosen&&chosen.i>=0&&!chosen.archived?'lineExpense:'+chosen.i:'add:money'
 const lines=year.items.length
 const selected=chosen?esc(chosen.name):'전체'
 const warning=[...rows.filter(v=>v.issue).map(v=>v.name+' · '+v.issue),...issues()]
 const docsAvailable=planTables().length
 return `<div class="page stack moneyPage">
 <div class="moduleTitle"><div><h1>예산 현황</h1><p>편성액을 직접 수정하거나 항목을 선택해 지출 내역을 확인하세요.</p></div>
 <div class="sheetTools">${budgetMenu()}${btn(add,ico('plus',18)+'지출 등록','btn primary')}</div></div>
 <div class="summary">${stats.map(([k,v],n)=>n===1&&cap>0?progressCell(ico('trend',16)+k,cash(v),v,cap):`<div><small>${ico(['money','trend','clock','list','bank'][n],16)}${k}</small><b class="${v<0?'deficit':''}">${k==='계좌 잔액'&&!income.length?btn('deposits','입금 등록','textbtn'):cash(v)}</b></div>`).join('')}</div>
 ${cap!=null&&(interest()||paid()!==sum(grouped()))?'<div class="reconcileBar">지원금 '+cash(cap)+' + 이자·할인 '+cash(interest())+' − 정산 포함액 '+cash(sum(grouped()))+' <b>정산 잔액 '+cash(cap+interest()-sum(grouped()))+'</b>'+btn('reports','차액 확인','textbtn')+'</div>':''}
 <section class="card budgetSheet">

 <div class="line sheetHead"><h2>${ico('grid',19)}항목별 예산 <small>단위 원</small></h2>
 <div id="sheetSave" hidden><span>변경안</span>${btn('sheetCancel','취소')+btn('sheetSave','편성 반영','btn primary')}</div><div class="links" id="sheetActions">${docsAvailable?btn('fromPlan:money',ico('import',16)+'계획서에서 가져오기'):''}${btn('allocation',ico('edit',16)+(year.budgetDraft?'변경안 이어서 편집':'항목·총액 편집'))}</div></div>
 ${year.budgetDraft?notice('별도로 저장된 변경안이 있습니다. 변경안을 반영하거나 취소하면 표에서 금액을 수정할 수 있습니다.'):''}
 ${rows.length?`<div class="sheetScroll"><table class="moneyGrid" aria-label="항목별 예산 및 집행 내역"><thead><tr><th>세목</th><th>운영 항목</th><th>편성액</th><th>집행액</th><th>예약액</th><th>가용 잔액</th><th>집행률</th><th>등록</th></tr></thead>
 <tbody>${rows.map(sheetRow).join('')}</tbody><tfoot><tr><td colspan="2">합계 <small>${lines}개 항목</small></td><td id="sheetTotal">${wonDigits(total)}</td><td>${wonDigits(spent)}</td><td>${wonDigits(held)}</td><td id="sheetLeft"></td><td class="barCell" id="sheetMeter"></td><td></td></tr></tfoot></table></div>`:''}
 ${!lines?'<div class="sheetEmpty">등록한 계획서에서 예산을 가져오거나 항목·총액 편집에서 첫 항목을 추가하세요.</div>':''}
 <div class="sheetFoot"><span id="sheetBalance" aria-live="polite"></span>
 ${btn('lineJournal',sheetFocus?'선택 항목 세부내역 '+ico('next',15):'전체 세부내역 '+ico('next',15),'textbtn')}
 ${warning.length?`<details class="budgetNotes"><summary>예산 점검 ${warning.length}건</summary>${warning.map(w=>'<p>'+esc(w)+'</p>').join('')}</details>`:''}</div>
 </section>
 ${!chosen&&!preps.length&&!pending.length?'':`<section class="card memberpane sheetLedger" id="ledgerPanel">
 <div class="line tabletop"><h2>${chosen?selected+' 지출 <span class="green">'+list.length+'</span>건':'집행 준비 및 확정 주문'}</h2>
 <div class="links"><select id="lineFilter" aria-label="지출 항목 필터">${options([['','모든 항목'],...rows.map(v=>[v.id,v.name])],sheetFocus)}</select>
 <select id="filter" ${chosen?'':'hidden'} aria-label="기안 확인 필터">${options([['','모든 기안'],...groupBy.money],filter)}</select></div></div>
 ${chosen?.basis?`<div class="lineBasis"><strong>산출 근거</strong> ${esc(chosen.basis)}${chosen.issue?'<p class="deficit">'+esc(chosen.issue)+'</p>':''}</div>`:''}
 ${preps.map(({r,n})=>btn('prep:'+n,esc('집행 준비 · '+r.date+' · '+r.name+' · '+cash(r.amount)+' · '+(approvalIssue(r)||'결재 완료')),'queued')).join('')}
 ${pending.map(({r,n})=>btn('orders:'+n,esc('주문 확정 · '+r.name+' · '+cash(r.amount)),'queued')).join('')}
 ${!chosen?'':list.length?listing('money',list):`<div class="sheetEmpty">${filter?'조건에 맞는 결제가 없습니다.':chosen?'이 항목에 결제한 내역이 없습니다.':'항목 옆의 + 지출을 눌러 첫 집행을 준비하세요.'}</div>`}
 </section>`}
 </div>`
}
function refreshSheet(){
 const all=budgetRows(),draft=year.sheetDraft,invalid=all.some(r=>sheetAmount(r)==null)
 const total=all.reduce((s,r)=>s+(sheetAmount(r)||0),0),cap=group.budget
 const pending=!!draft&&Object.keys(draft).length>0
 const excess=cap!=null&&total>cap
 const text=invalid?'편성액에 0 이상의 원 단위 숫자를 입력하세요.':cap==null?'선정 지원금을 먼저 확인하세요.':excess?'지원금보다 '+cash(total-cap)+' 많습니다. 다른 항목을 조정하세요.':total<cap?'미배정 '+cash(cap-total):'지원금 전액 편성'
 $('#sheetBalance').textContent=text+(pending?' · 반영 전':'')
 $('#sheetBalance').classList.toggle('deficit',invalid||excess)
 $('#sheetSave').hidden=!pending
 $('#sheetActions').hidden=pending
 $('#sheetSave [data-act="sheetSave"]').disabled=invalid||excess
 if(!$('#sheetTotal'))return
 const balance=(cell,value)=>{cell.textContent=value==null?'—':wonDigits(value);cell.classList.toggle('deficit',value<0)}
 balance($('#sheetTotal'),invalid?null:total)
 balance($('#sheetLeft'),invalid?null:total-paid()-planned())
 $('#sheetMeter').innerHTML=invalid?'':meter(total,paid())
 const trs=manyRows()
 all.forEach((v,i)=>{
   const tr=trs[i],amount=sheetAmount(v)
   balance(tr.querySelector('.remaining b'),amount==null||v.i<0?null:amount-v.spent-v.held)
   tr.querySelector('.barCell').innerHTML=amount==null||v.i<0?'—':meter(amount,v.spent)
   tr.querySelector('input')?.classList.toggle('modified',amount!==v.amount)
 })
}
const manyRows=()=>document.querySelectorAll('.moneyGrid tbody tr')
function wireSheet(){
 refreshSheet()
 wireBudgetMenu()
 if($('#lineFilter'))$('#lineFilter').onchange=e=>selectLine(e.target.value,true)
 for(const el of document.querySelectorAll('.sheetInput')){
  const item=year.items[+el.dataset.amt]
  el.onfocus=()=>{el.select()}
  el.oninput=()=>{
    year.sheetDraft??={};year.sheetDraft[item.id]=el.value
    if(sheetAmount(item)===item.amount)delete year.sheetDraft[item.id]
    if(!Object.keys(year.sheetDraft).length)delete year.sheetDraft
    refreshSheet();persist()
  }
  el.onblur=()=>{const n=sheetAmount(item);if(n!=null)el.value=wonDigits(n)}
  el.onkeydown=e=>{
   if(e.key==='Escape'){el.value=wonDigits(item.amount);el.oninput();el.blur()}
   if(['Enter','ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault()
    const next=Array.from(document.querySelectorAll('.sheetInput'))
    const target=next[next.indexOf(el)+(e.key==='ArrowUp'?-1:1)]
    if(target)target.focus();else el.blur()
   }
  }
 }
 for(const tr of manyRows())tr.onclick=e=>{
  if(!e.target.closest('input,button'))selectLine(tr.dataset.lineId)
 }
}
function selectLine(id,explicit=false){
 sheetFocus=!explicit&&sheetFocus===id?'':id
 filter='';render()
 const panel=$('#ledgerPanel')
 if(panel&&panel.getBoundingClientRect().top>innerHeight-150)panel.scrollIntoView({block:'center'})
}
function lineExpense(n){
 const line=year.items[n];if(!line||line.archived)return
 if(year.sheetDraft)return alert('표에서 수정한 금액을 먼저 반영하거나 취소하세요.')
 if(!line.code)return alert('항목·총액 편집에서 이 항목의 정산 세목을 먼저 지정하세요.')
 sheetFocus=line.id;filter='';render()
 return expenseEditor(undefined,undefined,{item:line.id,type:line.code,lineName:line.name,plan:plans[line.plan]?line.plan:year.base,page:line.source||''})
}
function assignLines(){
 const targets=[...expenses,...year.preps,...orders].filter(r=>accountLine(r)==='other')
 popup('운영 항목 연결',form(notice('정산 세목이 같은 항목 중에서 선택하세요. 결제액과 기안 기록은 그대로 둡니다.')+targets.map((r,i)=>choice('target'+i,[r.date,r.name,r.type,cash(r.amount)].filter(Boolean).join(' · '),[['','미지정'],...year.items.filter(v=>v.code===r.type).map(v=>[v.id,v.name])],'')).join(''),'연결 저장'),'wide')
 handle(d=>{
   const changes=targets.filter((r,n)=>d['target'+n])
   if(!changes.length)return error('연결할 항목을 선택하세요.')
   logChange('운영 항목 연결',changes.length+'건',clone(changes))
   targets.forEach((r,n)=>{if(d['target'+n])r.item=d['target'+n]})
   sheetFocus='';return commit('운영 항목에 연결했습니다.')
 })
}
function saveSheet(){
 const d={budget:group.budget,items:year.items.map(v=>({...v,amount:sheetAmount(v)}))}
 if(d.items.some(v=>v.amount==null))return alert('편성액을 확인하세요.')
 try{finishBudget(d)}catch(e){return alert(e.message)}
 const next=aggregate(d.items),moved=budgetTransfer(year.alloc,next)
 const changed=d.items.filter((v,n)=>v.amount!==year.items[n].amount)
 const save=(official='',reason='항목별 예산표 수정')=>{
  logChange('예산 편성',annualDay()+' '+reason+' '+official,{budget:group.budget,alloc:year.alloc,items:year.items})
  year.items=d.items;year.alloc=next;delete year.sheetDraft
  return commit('편성액을 반영했습니다.')
 }
 if(!moved)return save()
 popup('대항목 간 예산 변경',form(info(changed.map(v=>[esc(v.name),cash(year.items.find(t=>t.id===v.id).amount)+' → '+cash(v.amount)]))+input('official','변경 공문 번호')+input('reason','변경 사유','항목 간 예산 조정'),'편성 반영'))
 handle(d=>save(d.official,d.reason))
}


// One row per posted bank movement. This view never copies transactions into storage.
let journal={},wideBook=false
function resetJournal(line=''){
 journal={month:'',flow:'',code:'',line,q:'',desc:false}
 wideBook=false
}
function journalDetails(r){
 const ids=r.purchases?.length?r.purchases:r.order!=null?[r.order]:[]
 const parts=ids.map(i=>orders[i]).filter(Boolean).map(o=>({
  name:o.name,party:o.recipient||members[o.owner]?.name||'',price:+o.price,qty:+o.qty,shipping:+o.shipping||0,amount:o.amount
 }))
 const one=parts.length===1?parts[0]:null
 const people=[...new Set(parts.map(p=>p.party).filter(Boolean))]
 return {parts,party:r.party||(people.length>1?people[0]+' 외 '+(people.length-1)+'명':people[0]||''),
  price:+r.unitCost||one?.price||null,qty:+r.quantity||one?.qty||null,shipping:one?.shipping||0}
}
function expenseBreakdown(r){
 const source=journalDetails(r)
 const target=opt('party','대상 · 지급처',r.party,'text','placeholder="'+esc(source.party||'사람 또는 업체명')+'"')
 const fields=source.parts.length?target+purchaseTable(source.parts):
  '<div class="unitFields">'+target+amount('unitCost','단가 (원)',r.unitCost)+amount('quantity','수량',r.quantity)+'</div>'
 return '<details class="costFields" id="costFields" '+(r.unitCost||r.quantity?'open':'')+'><summary>대상 · 단가 · 수량 <small>'+(source.parts.length?'연결된 주문 '+source.parts.length+'건':'선택 입력')+'</small></summary>'+fields+
  (source.parts.length?'':'<small>단가와 수량을 입력하면 결제액을 자동 계산합니다.</small>')+'</details>'
}
function wireBreakdown(f){
 const price=val(f,'unitCost'),qty=val(f,'quantity')
 if(!price||!qty)return
 const recalc=()=>{
  if(price.value&&qty.value){
   val(f,'amount').value=String(+price.value*(+qty.value))
   val(f,'amount').dispatchEvent(new Event('input',{bubbles:true}))
  }
 }
 price.oninput=qty.oninput=recalc
}
function purchaseTable(parts){
 const head=['대상','품목','단가','수량','배송비','주문액']
 const rows=parts.map(p=>[p.party||'—',p.name,p.price?wonDigits(p.price):'—',p.qty||'—',wonDigits(p.shipping),wonDigits(p.amount)])
 return '<div class="orderParts">'+tabular(head,rows)+'</div>'
}
function journalRows(){
 const labels=new Map()
 for(const batch of grouped())for(const index of batch.indices)labels.set(index,batch.no)
 const items=new Map(year.items.map(t=>[t.id,t.name]))
 const rows=income.map((r,i)=>({flow:'세입',date:r.date,time:r.time,code:r.type,item:'',party:r.party,
  name:r.name||r.type,amount:r.amount,note:r.note,action:'deposits:'+i}))
 expenses.forEach((r,i)=>{
  const line=accountLine(r),item=items.get(line)||'미지정',meta=journalDetails(r)
  const ref=r.ref&&labels.get(i),approval=r.approval
  const memo=[r.note,meta.shipping?'배송비 '+cash(meta.shipping):'',ref].filter(Boolean).join(' · ')
  rows.push({...meta,flow:'세출',date:r.date,time:r.time,code:r.type||'미분류',line,item,name:r.name,
   amount:r.amount,approval,note:memo,proof:r.ref,action:'detail:money:'+i,index:i})
  if(r.refund>0)rows.push({flow:'세입',date:r.refundDate||r.date,time:r.refundTime,code:'취소·환불',line,item,party:meta.party,
   name:r.name+' 환불',amount:r.refund,approval,note:r.refundNote,action:'refund:'+i})
 })
 return rows.sort((a,b)=>(journal.desc?-1:1)*byDate(a,b))
}
function filterJournal(rows){
 const j=journal
 const norm=t=>String(t).toLowerCase().replace(/[\s,]/g,'')
 const term=norm(j.q)
 return rows.filter(r=>(!j.month||r.date.slice(5,7)===j.month)&&(!j.flow||j.flow===r.flow)&&
  (!j.code||j.code===r.code)&&(!j.line||j.line===r.line)&&
  (!term||norm([r.date,r.time,r.code,r.item,r.party,r.name,r.note,r.amount,r.approval,r.proof,...(r.parts||[]).map(o=>o.party+' '+o.name)].join(' ')).includes(term)))
}
const journalCols=['순','세입·세출','세목','운영 항목','일시','대상','내용','단가','수량','금액','비고']
function journalCSV(){
 return [[...journalCols,'내부기안 번호'],...filterJournal(journalRows()).map((r,i)=>[i+1,r.flow,r.code,r.item,
  [r.date,r.time].filter(Boolean).join(' '),r.party,r.name,r.price,r.qty,r.amount,r.note,r.approval])]
}
function journalPage(){
 const rows=journalRows(),j=journal
 const codes=[...new Set(rows.map(r=>r.code))]
 const lines=year.items.map(t=>[t.id,t.name])
 if(rows.some(r=>r.line==='other'))lines.push(['other','미지정'])
 if(!codes.includes(j.code))j.code=''
 if(!lines.some(([id])=>id===j.line))j.line=''
 const pickList=(key,label,items)=>'<select data-search="'+key+'" aria-label="'+label+'">'+options([['',label],...items],j[key])+'</select>'
 const months=Array.from({length:12},(_,i)=>[pad(i+1),(i+1)+'월'])
 
 return `<div class="page stack moneyPage journalPage ${wideBook?'wideBook':''}">
 <div class="moduleTitle"><div><h1>예산지출 세부내역</h1><p>거래 행을 선택해 입금 내역이나 지출 증빙을 확인하세요.</p></div>
 <div class="sheetTools">${budgetMenu()}${btn('deposits','입금 등록')}<button type="button" id="journalAdd" data-act="add:money" class="btn primary">${ico('plus',18)}지출 등록</button></div></div>
 <div class="summary" id="journalTotals" aria-live="polite"></div>
 <section class="card bookCard">
 <div class="journalFilters">
 ${pickList('month','전체 월',months)}${pickList('flow','세입·세출',['세입','세출'])}${pickList('code','모든 세목',codes)}${pickList('line','모든 운영 항목',lines)}
 <label class="journalQuery">${ico('search',16)}<input type="search" data-search="q" aria-label="거래 검색" placeholder="대상, 내용, 금액 검색" value="${esc(j.q)}"></label>
 ${btn('clearJournal','필터 해제','textbtn')}${btn('csv:transactions','CSV 저장','btn')}<button type="button" id="wideBook" aria-pressed="${wideBook}" title="표 크게 보기 전환 (Esc)" class="btn">${wideBook?'기본 보기':'표 크게 보기'}</button>
 </div>
 <div class="bookViewport" tabindex="0" aria-label="세입 및 세출 거래 목록">
 <table class="journalGrid" aria-label="예산지출 세부내역"><thead><tr>${journalCols.map((h,n)=>n===4?`<th scope="col" aria-sort="${j.desc?'descending':'ascending'}"><button type="button" id="dateOrder">일시 ${j.desc?'↓':'↑'}</button></th>`:`<th scope="col"${h==='금액'?' class="journalAmount"':''}>${h}</th>`).join('')}</tr></thead>
 <tbody id="journalBody"></tbody></table></div>
 <div class="bookNote"><b id="journalCount"></b><span>환불은 처리일의 세입에 포함합니다. 금액 단위는 원입니다.</span></div>
 </section></div>`
}
function journalRow(r,i){
 const out=r.flow==='세출'
 const color=out?'type'+moneyTypes.indexOf(r.code):r.code==='지원금'?'grant':r.code==='취소·환불'?'return':'gain'
 const parts=r.parts?.length>1
 const show=t=>esc(t||'—'),number=v=>v==null?'—':wonDigits(v)
 const dateLabel=r.date.slice(2).replaceAll('-','.')
 return `<tr data-act="${r.action}" class="journalEntry ${out?'debit':'credit'}">
 <td>${i+1}</td><td><span class="flowTag">${r.flow}</span></td><td><span class="codeTag ${color}">${esc(r.code)}</span></td>
 <td>${show(r.item)}</td><td>${dateLabel}${r.time?'<small>'+esc(r.time)+'</small>':''}</td><td>${show(r.party)}</td>
 <td><button type="button" class="journalName" aria-label="${esc(r.name)} ${cash(r.amount)} 상세 보기">${esc(r.name)}</button>
 ${parts?`<button type="button" data-parts="${i}" aria-expanded="false" class="orderToggle">주문 ${r.parts.length}건 ${ico('drop',13)}</button>`:''}</td>
 <td>${number(r.price)}</td><td>${number(r.qty)}</td><td class="journalAmount">${wonDigits(r.amount)}</td><td>${esc(r.note)}</td>
 </tr>`
}
function toggleJournal(){
 const page=$('.journalPage')
 if(!page)return
 wideBook=!wideBook
 page.classList.toggle('wideBook',wideBook)
 $('#wideBook').setAttribute('aria-pressed',wideBook)
 $('#wideBook').textContent=wideBook?'기본 보기':'표 크게 보기'
 window.scrollTo(0,0)
}
function wireJournal(){
 $('#wideBook').onclick=toggleJournal
 wireBudgetMenu()
 const all=journalRows(),body=$('#journalBody'),box=$('.bookViewport'),sort=$('#dateOrder')
 let rows=[]
 const paint=()=>{
  rows=filterJournal(all)
  const incoming=sum(rows.filter(r=>r.flow==='세입')),outgoing=sum(rows.filter(r=>r.flow==='세출'))
  const selected=!!(journal.month||journal.flow||journal.code||journal.line||journal.q)
  const top=[['세입 합계',incoming],['세출 합계',outgoing],...(selected?[['차액',incoming-outgoing]]:[]),['전체 계좌 잔액',received()-paid()]]
  $('#journalTotals').innerHTML=top.map(([k,v],n)=>'<div><small>'+ico(n===0?'plus':n===1?'trend':k==='차액'?'list':'bank',16)+(selected&&n<3?'조회 ':'')+k+'</small><b class="'+(v<0?'deficit':'')+'">'+cash(v)+'</b></div>').join('')
  $('#journalCount').textContent=(selected?'조회 '+rows.length+'건 / ':'')+'전체 '+all.length+'건'
  const i=year.items.findIndex(x=>x.id===journal.line&&!x.archived)
  $('#journalAdd').dataset.act=i>=0?'lineExpense:'+i:'add:money'
  $('.journalFilters [data-act="clearJournal"]').disabled=!selected
  $('.journalFilters [data-act="csv:transactions"]').disabled=!rows.length
  body.innerHTML=rows.map(journalRow).join('')||'<tr class="journalEmpty"><td colspan="11">'+(all.length?'조건에 맞는 거래가 없습니다. 필터를 해제하거나 검색어를 바꿔 보세요.':'등록된 거래가 없습니다. 입금이나 실제 결제를 등록하면 여기에 표시됩니다.')+'</td></tr>'
  box.scrollTop=0;journal.scroll=0
 }
 sort.onclick=()=>{
  journal.desc=!journal.desc
  all.sort((a,b)=>(journal.desc?-1:1)*byDate(a,b))
  sort.parentNode.setAttribute('aria-sort',journal.desc?'descending':'ascending')
  sort.textContent='일시 '+(journal.desc?'↓':'↑')
  paint()
 }
 for(const control of document.querySelectorAll('[data-search]')){
  control[control.tagName==='SELECT'?'onchange':'oninput']=()=>{journal[control.dataset.search]=control.value;paint()}
 }
 body.onclick=e=>{
  const toggle=e.target.closest('[data-parts]')
  if(!toggle)return
  e.stopPropagation()
  const tr=toggle.closest('tr'),open=toggle.getAttribute('aria-expanded')==='true'
  toggle.setAttribute('aria-expanded',!open)
  if(open)tr.nextElementSibling.remove()
  else tr.insertAdjacentHTML('afterend','<tr class="journalParts"><td colspan="11">'+purchaseTable(rows[+toggle.dataset.parts].parts)+'</td></tr>')
 }
 const priorTop=journal.scroll||0
 paint()
 box.scrollTop=priorTop
 box.onscroll=()=>{if(box.isConnected)journal.scroll=box.scrollTop}
}

function aggregate(items){
 return moneyTypes.map(code=>listSum(items.filter(r=>r.code===code)))
}
function budgetEditor(d){
 return amount('budget','선정 지원금 (원)',d.budget)+'<div class="line"><b>정산 세목과 운영 항목</b>'+btn('newLine','항목 추가')+'</div><div id="lines" class="grid"></div><div class="box" id="balance"></div>'+notice('직접 쓴 항목명으로 관리하고 서식 4의 세목에 모읍니다. 입금은 통장 내역을 확인한 후 별도로 기록하세요.')
}
function booked(id){
 return expenses.filter(e=>accountLine(e)===id).reduce((a,e)=>a+net(e),0)
}
function reserved(id){
 return listSum(year.preps.filter(r=>(!id||accountLine(r)===id)&&!r.cancelled&&r.order==null&&!approvalIssue(r)))+
 sum(orders.filter(o=>o.state==='주문 확정'&&(!id||accountLine(o)===id)))
}
function wireBudget(d,save,editing=false){
 const f=getForm(),target=$('#lines')
 function update(){
   const value=f.budget.value;d.budget=value===''?null:+value
   $('#balance').textContent='편성 '+cash(listSum(d.items))+'　·　'+(value===''?'지원금 미정':'미배정 '+cash(+value-listSum(d.items)))+'　·　세목 미분류 '+d.items.filter(v=>!v.code&&v.name).length+'개'
   save?.()
 }
 function renderLines(){
  target.innerHTML=d.items.map((v,i)=>{
    const active=editing&&[...expenses,...year.preps,...orders].some(r=>r.item===v.id)
    const used=editing?booked(v.id):0,hold=editing?reserved(v.id):0,prior=editing&&year.items.find(x=>x.id===v.id)
    return `<div class="entry" data-line="${i}"><div class="budgetrow"><label>정산 세목<select data-item="code" ${active?'disabled':''}>${options([['','미분류'],...moneyTypes],v.code)}</select></label><label>운영 항목<input aria-label="항목명" data-item="name" value="${esc(v.name)}" placeholder="예) 강사료"></label><label>편성액 (원)<input type="number" min="0" step="1" max="9999999999" data-item="amount" value="${v.amount??''}"></label></div>
    <div class="line"><small>${editing?'집행 '+cash(used)+' · 예약 '+cash(hold)+' · 가용 '+cash(v.amount-used-hold)+(prior?' · 변경 '+cash(v.amount-prior.amount):''):esc(v.source||'직접 편성')}</small><div class="links"><button type="button" class="textbtn" data-move="up">위로</button><button type="button" class="textbtn" data-move="down">아래로</button><button type="button" class="textbtn" data-move="${active?'archive':'remove'}">${active?v.archived?'복원':'보관':'삭제'}</button></div></div>
    <details><summary>${v.archived?'보관 중 · ':''}산출 근거</summary><textarea data-item="basis" rows="2">${esc(v.basis)}</textarea></details></div>`
  }).join('')||notice('항목 추가를 눌러 계획서의 용도와 금액을 입력하세요. 나중에 편성할 수도 있습니다.')
  update()
 }
 target.oninput=e=>{
   const key=e.target.dataset.item
   if(!key)return
   const r=d.items[+e.target.closest('[data-line]').dataset.line]
   r[key]=key==='amount'?Number(e.target.value):e.target.value
   if(key==='name'&&!r.code){const code=inferCode(r.name);if(code){r.code=code;e.target.closest('.entry').querySelector('select').value=code}}
   if(editing){
    const prev=year.items.find(a=>a.id===r.id),u=booked(r.id),h=reserved(r.id)
    e.target.closest('.entry').querySelector('small').textContent='집행 '+cash(u)+' · 예약 '+cash(h)+' · 가용 '+cash(r.amount-u-h)+(prev?' · 변경 '+cash(r.amount-prev.amount):'')
   }
   update()
 }
 target.onclick=e=>{
   const op=e.target.dataset.move;if(!op)return
   const idx=+e.target.closest('[data-line]').dataset.line
   if(op==='archive')d.items[idx].archived=!d.items[idx].archived
   else if(op==='remove')d.items.splice(idx,1)
   else d.items.splice(Math.max(0,idx+(op==='up'?-1:1)),0,d.items.splice(idx,1)[0])
   renderLines()
 }
 $('[data-act="newLine"]').onclick=()=>{d.items.push({id:uid(),name:'',amount:0,code:''});renderLines();target.lastChild.querySelector('input').focus()}
 f.budget.oninput=update;renderLines()
}
function finishBudget(d){
 d.items=d.items.filter(r=>r.name.trim()||r.amount)
 const set=new Set()
 for(const r of d.items){
   r.name=r.name.trim()
   if(!r.name||set.has(tidy(r.name)))throw Error('운영 항목명 누락 또는 중복을 확인하세요.')
   if(!Number.isSafeInteger(+r.amount)||r.amount<0)throw Error('금액은 0 이상의 원 단위로 입력하세요.')
   set.add(tidy(r.name))
 }
 d.budget=d.budget===''||d.budget==null?null:Number(d.budget)
 if(d.budget!=null&&listSum(d.items)>d.budget)throw Error('편성액이 선정 지원금보다 큽니다. 총액과 산출 내역을 대조하세요.')
}
function allocation(p){
 if(year.sheetDraft)return alert('예산 관리 표의 편성액 변경을 먼저 반영하거나 취소하세요.')
 if(p&&year.budgetDraft)return alert('기존 변경안을 먼저 반영하거나 취소하세요.')
 const d=clone(year.budgetDraft||{budget:group.budget,items:year.items})
 if(p){
   d.items=clone(year.items).filter(v=>v.amount||v.basis||[...year.preps,...expenses,...orders].some(r=>r.item===v.id))
   for(const row of p.items){
    const old=d.items.find(v=>tidy(v.name)===tidy(row.name))
    const props={amount:row.amount,basis:row.basis,source:row.source,plan:p.plan}
    if(old){Object.assign(old,props);if(!old.code)old.code=row.code}
    else d.items.push({...clone(row),plan:p.plan})
   }
   d.budget=group.budget||p.total||listSum(p.items)
 }
 popup('편성 및 변경',form((p?notice('계획서의 같은 항목은 금액을 비교하고 새 용도는 마지막에 추가했습니다. 변경 전 편성액과 차이를 확인하세요.'):year.budgetDraft?notice('임시 저장한 변경안입니다. 현재 집행 기준은 반영 전까지 유지됩니다.'):'')+
  budgetEditor(d)+cols2(when('date','적용일',d.date),opt('official','변경 공문 번호',d.official))+input('reason','편성·변경 근거',p?.file.name||d.reason||'연구회 계획서')+notice('대항목 간 이동에는 변경 공문 번호가 필요합니다. 집행 내역이 있는 항목의 분류는 유지합니다.'),'편성 반영',btn('draftBudget','변경안 저장')+(year.budgetDraft?btn('discardBudget','변경안 취소'):'')),'spacious')
 wireBudget(d,null,true)
 $('[data-act="draftBudget"]').onclick=()=>{year.budgetDraft={...d,...fieldsOf(getForm())};return commit('변경안을 저장했습니다.')}
 handle(v=>{
  try{finishBudget(d)}catch(e){return error(e.message)}
  const next=aggregate(d.items)
  if(budgetTransfer(year.alloc,next)&&!v.official)return error('대항목 간 이동은 변경 공문 번호를 확인하세요.')
  logChange('예산 편성',v.date+' '+v.reason+' '+v.official,{budget:group.budget,alloc:year.alloc,items:year.items})
  group.budget=d.budget;year.items=d.items;year.alloc=next;delete year.budgetDraft
  return commit('예산을 반영했습니다.',()=>go('money'))
 })
}
const kinds=['협의회','도서 구입','물품 구입','AI·서비스','강사비','일반']
function guessCategory(name,type){
 if(/AI|서비스|소프트웨어|라이[선센]스|구독/i.test(name))return kinds[3]
 if(/강사|원고|연수/.test(name))return kinds[4]
 if(/협의|워크숍|공유회|식비|간식/.test(name)||type===moneyTypes[2])return kinds[0]
 if(/도서|책/.test(name)||type===moneyTypes[4])return kinds[1]
 if(/물품|소모품|교구/.test(name)||type===moneyTypes[6])return kinds[2]
 return '일반'
}
function normalizeDoc(s){return tidy(s).normalize('NFKC').toUpperCase().replace(/[‐‑‒–—―]/g,'-').replace(/호$/,'').replace(/(^|-)0+(?=\d)/g,'$1')}
function approvalIssue(r){
 if(!r.approval?.trim())return '사전기안 번호 미등록'
 if(!/\d/.test(r.approval))return '문서번호 확인'
 if([r.official,events[r.event]?.official].some(s=>s&&normalizeDoc(s)===normalizeDoc(r.approval)))return '관련 공문과 별도의 사전기안 번호 필요'
 if([...expenses,...year.preps].some(x=>x.id!==r.id&&x.approval&&normalizeDoc(x.approval)===normalizeDoc(r.approval)))return '다른 집행 건에서 사용한 기안번호'
 if(r.approved!=='결재 완료'||!r.approvedOn)return '결재 완료 확인 필요'
 if(r.approvedOn>TODAY)return '미래 결재일'
 if(r.date&&r.approvedOn>r.date)return '사후결재'
 if(r.approvedOn===r.date&&!r.sequence?.trim())return '당일 사전결재 근거 필요'
 if(r.ceiling&&r.amount>+r.ceiling)return '승인액 초과'
 if(events[r.event]?.status==='취소')return '취소된 일정'
 if(r.needsRecheck)return '변경된 집행 범위 확인'
 return ''
}
function itemOptions(r){
 return [['','세목으로 직접 분류'],...year.items.filter(x=>x.name&&(!x.archived||x.id===r.item)).map(x=>[x.id,x.name+' · '+cash(x.amount-booked(x.id)-reserved(x.id))])]
}
function prepList(){
 popup('집행 준비',`<div class="grid">${notice('기안 중인 건을 열어 결재를 확인하고 실제 결제 후 같은 건을 전환합니다.')}${year.preps.map((r,i)=>`<div class="entry"><b>${esc(r.name)} · ${cash(r.amount)}</b><p>${esc(r.date+' · '+(approvalIssue(r)||'사전결재 확인')+' · '+(r.approval||'번호 미등록'))}</p><div class="links">${btn('prep:'+i,'열기','btn primary')}${btn('cancelPrep:'+i,'예정 취소')}</div></div>`).join('')||tip('준비 중인 지출이 없습니다.')}${btn('add:money','지출 준비·등록')}</div>`,'wide')
}
function expenseEditor(i,event,copy={},prepIndex,scan){
 const old=expenses[i],prep=year.preps[prepIndex]
 const r=old||prep||copy,baseEvent=r.event??event??-1
 const existing=!!(old||prep)
 const usedFields=new Set(existing?['name','date','type','item','official','page','plan','category']:[])
 staged={files:[],approvalFiles:[]}
 if(scan)usedFields.add('date')
 const modes=old?['결제 확인','누락 실거래']:['집행 준비','결제 확인','누락 실거래']
 const startMode=old?old.mode||'결제 확인':prep&&!approvalIssue(prep)?'결제 확인':'집행 준비'
 const title=input('name','지출명',r.name,'text','maxlength="140"')
 const category=choice('category','지출 유형',kinds,r.category||guessCategory(r.name||'',r.type))
 const method=choice('method','지급 방법',[['','선택'],'카드','계좌이체','기타'],r.method)
 const official=opt('official','관련 공문 번호 (행사·계획 등)',r.official)
 const classification=cols2(choice('type','정산 세목',[['','선택'],...moneyTypes],r.type),choice('item','운영 항목 · 가용액',itemOptions(r),r.item))
 const body=(scan?
  bankOrigin(scan)+bankPrepOptions(scan,prepIndex)+
   '<input type="hidden" name="mode" value="결제 확인"><input type="hidden" name="date" value="'+esc(scan.row.date)+'"><input type="hidden" name="amount" value="'+scan.row.amount+'">'+
   cols2(eventSelect(baseEvent),title)+classification+cols2(category,method):
  eventSelect(baseEvent)+(!existing?'<div id="savedPrep"></div>':'')+
   cols2(choice('mode','기록 단계',modes,startMode),category)+title+
   cols2(when('date','결제일 · 준비 중에는 예정일',r.date),amount('amount','결제액 (원) · 준비 중에는 예정액',r.amount,true))+
   classification+expenseBreakdown(r)+cols2(method,official)+recentOfficial())+
  `<section class="approval grid"><div class="line"><h3>이 건의 사전 내부기안</h3><span id="approvalCheck" aria-live="polite"></span></div>`+
  cols2(opt('approval','내부기안 공문번호',r.approval,'text','placeholder="기관명-문서번호"'),choice('approved','결재 상태',['미상신','결재 중','결재 완료','반려','취소'],r.approved))+
  cols2(opt('approvedOn','결재 완료일',r.approvedOn,'date'),amount('ceiling','승인액 (원) · 선택',r.ceiling))+
  '<div id="sameDay">'+opt('sequence','당일 선후 확인 근거 (결재·결제 시각 등)',r.sequence)+'</div>'+
  '<div id="exception">'+input('exception','이미 지급한 건의 기안 누락 사유',r.exception)+'</div>'+
  '<div id="reconfirm">'+choice('reconfirm','변경한 조건이 결재 범위에 포함되나요?',['재확인 필요','확인함'],'재확인 필요')+'</div>'+
  '<details><summary>결재 자료 보관 · 내부용</summary>'+linked(r.approvalFiles)+picker('결재 문서','approvalFiles')+'</details></section>'+
  (scan?expenseBreakdown(r)+'<details class="bankBasis"><summary>근거 계획서 · 관련 공문</summary><div class="grid">'+official+recentOfficial():
   '<div id="paymentProof">'+picker('영수증 또는 이체확인증','files','proof')+'</div>')+
  cols2(planSelect(r.plan),opt('page','계획서 쪽·절·표',r.page))+
  (scan?'</div></details><details><summary>영수증 · 이체확인증</summary><div id="paymentProof">'+picker('영수증 또는 이체확인증','files','proof')+'</div></details>':'')+
  '<details class="grid"><summary>정산 배분 · 차액 · 메모</summary>'+cols2(amount('included','정산 포함액 (공란은 순지출)',r.included),opt('reason','정산 차액 근거',r.reason))+note(r)+'</details>'
 popup(scan?'통장에서 지출 등록':old?'지출 수정':prep?'집행 준비 및 결제 전환':'지출 등록',form(body,'저장',scan?bankBack():btn('prepNote','기안용 요약 저장')),scan?'wide bankPost':'wide')
 const f=getForm(),field=k=>val(f,k)
 if(scan){
  $('#backToScan').onclick=scan.back
  const pick=field('bankPrep')
  if(pick)pick.onchange=()=>{
   if(!pick.value){if(prep)pick.value=String(prepIndex);return}
   const index=pick.value==='new'?undefined:+pick.value
   if(index===undefined&&!prep)return
   if((f.dataset.edited||staged.files.length||staged.approvalFiles.length)&&!confirm('준비 건을 바꾸면 이 화면에서 아직 저장하지 않은 입력은 사라집니다. 바꿀까요?')){
    pick.value=prep?String(prepIndex):'new';return
   }
   scan.expense(index)
  }
  const hint=$('#costFields>small')
  if(hint)hint.textContent='단가와 수량을 입력하면 통장 결제액과 일치하는지 확인합니다.'
 }else wireBreakdown(f)
 wireOfficial(f)
 const proposal=(key,value)=>{if(!usedFields.has(key))field(key).value=value??''}
 function suggest(){
   const ev=events[+field('event').value]
   proposal('name',copy.name||ev?.name||copy.lineName||'')
   proposal('date',ev?.date||annualDay())
   proposal('plan',ev&&ev.plan>=0?ev.plan:plans[copy.plan]?copy.plan:currentPlan?year.base:-1);proposal('page',ev?.page||(ev&&ev.plan>=0&&ev.plan!==copy.plan?'':copy.page||''))
   proposal('official',ev?.official||'')
   const cat=guessCategory(copy.lineName||copy.name||ev?.name||'',copy.type)
   proposal('category',cat)
   const proposed=copy.type||[moneyTypes[2],moneyTypes[4],moneyTypes[6],moneyTypes[5],moneyTypes[1],''][kinds.indexOf(cat)]
   proposal('item',copy.item||proposedItem(year.items,proposed,cat,field('name').value)?.id||'')
   proposal('type',proposed)
   if($('#savedPrep')){
    const pending=year.preps.map((v,n)=>[n,v]).filter(([,v])=>v.event===+field('event').value)
    $('#savedPrep').innerHTML=pending.length?choice('reuse','이미 준비한 건 열기',[['','새 집행 건'],...pending.map(([n,v])=>[n,v.name+' · '+cash(v.amount)])],''):''
    if(field('reuse'))field('reuse').onchange=()=>{if(field('reuse').value!=='')expenseEditor(undefined,undefined,{},+field('reuse').value)}
   }
 }
 const collect=()=>{
   const d=fieldsOf(f)
   d.party=d.party?.trim()||''
   for(const k of ['name','approval','official','sequence','reason','exception'])d[k]=d[k]?.trim()||''
   d.event=+d.event;d.plan=plans[d.plan]?+d.plan:-1;d.amount=+d.amount;d.included=d.included===''?null:+d.included
   if(scan){
    delete d.bankPrep
    Object.assign(d,{date:scan.row.date,time:scan.row.time,amount:scan.row.amount,mode:'결제 확인',bankKey:scan.row.key})
   }
   const line=year.items.find(v=>v.id===d.item)
   if(line?.code)d.type=line.code
   const changed=existing&&r.approved==='결재 완료'&&['event','name','method','category','type','date','item','amount','ceiling','approval','approvedOn','plan','page'].some(k=>String(r[k]??'')!==String(d[k]??''))
   d.needsRecheck=!!(changed||r.needsRecheck)&&d.reconfirm!=='확인함'
   d.id=r.id||''
   return d
 }
 const update=()=>{
  const d=collect(),status=approvalIssue(d)
  $('#sameDay').hidden=!d.approvedOn||d.approvedOn!==d.date
  $('#exception').hidden=d.mode!=='누락 실거래';field('exception').required=!$('#exception').hidden
  $('#reconfirm').hidden=!d.needsRecheck&&d.reconfirm!=='확인함'
  $('#paymentProof').hidden=d.mode==='집행 준비'
  $('#approvalCheck').innerHTML=statusTag(status||'사전결재 확인',status?'warn':'ok')
  f.querySelector('[type=submit]').textContent=d.mode==='집행 준비'?'예정 건 저장':d.mode==='누락 실거래'?'보류로 기록':'결제 등록'
 }
 if(!existing)suggest()
 f.addEventListener('input',e=>{
  const k=e.target.name
  if(scan&&k==='bankPrep')return
  if(scan&&k){f.dataset.edited='yes';f.querySelector('.error').textContent=''}
  if(k==='event')suggest()
  else if(k)usedFields.add(k)
  if(k==='item'){
   const item=year.items.find(a=>a.id===field(k).value);field('type').value=item?.code||''
   if(!existing&&item){
    usedFields.add('type');proposal('category',guessCategory(item.name,item.code));usedFields.add('category')
    if(!events[+field('event').value]){proposal('name',item.name);proposal('page',item.source||'');if(plans[item.plan])proposal('plan',item.plan)}
   }
  }
  if(k==='type'&&year.items.find(a=>a.id===field('item').value)?.code!==field('type').value){
   field('item').value=proposedItem(year.items,field('type').value,field('category').value,field('name').value)?.id||'';usedFields.add('item')
  }
  if(k==='category'&&!existing&&!copy.item){
   const code=moneyTypes[[2,4,6,5,1][kinds.indexOf(field(k).value)]]||''
   proposal('type',code)
   proposal('item',proposedItem(year.items,field('type').value,field(k).value,field('name').value)?.id||'')
  }
  if(['date','approvedOn','approval'].includes(k))field('sequence').value=''
  if(['event','name','method','category','type','date','item','amount','ceiling','approval','approvedOn','plan','page'].includes(k))field('reconfirm').value='재확인 필요'
  update()
 })
 field('event').onchange=()=>{suggest();update()}
 update();(field('bankPrep')||field('event')).focus({preventScroll:true})
 handle(async()=>{
  let d=collect();const status=approvalIssue(d)
  if(scan){
   if(!scan.valid())return error('이미 처리했거나 다시 확인할 거래입니다. 대조 화면에서 확인하세요.')
   if(field('bankPrep')&&!field('bankPrep').value)return error('날짜·금액이 같은 준비 건을 확인하고 기존 기안 또는 새 지출을 선택하세요.')
   if(prep&&year.preps[prepIndex]!==prep)return error('선택한 집행 준비 건을 다시 확인하세요.')
   if(status){
    const focus=d.needsRecheck?'reconfirm':status==='당일 사전결재 근거 필요'?'sequence':
     status==='승인액 초과'?'ceiling':!d.approval?'approval':d.approved!=='결재 완료'?'approved':
     !d.approvedOn||status==='사후결재'||status==='미래 결재일'?'approvedOn':'approval'
    field(focus).focus({preventScroll:true})
    field(focus).scrollIntoView({block:'center'})
    return error(status+' · 이 거래의 사전 내부기안을 확인하세요.')
   }
  }
  if(!d.name||!d.amount)return error('지출명과 금액을 입력하세요.')
  if(d.unitCost||d.quantity){
   if(!(+d.unitCost>0&&+d.quantity>0)||+d.unitCost*(+d.quantity)!==d.amount){
    const panel=$('#costFields');if(panel)panel.open=true
    return error('단가 × 수량을 결제액과 맞춰 주세요. 결제 총액만 관리하려면 단가와 수량을 모두 비우세요.')
   }
   d.unitCost=+d.unitCost;d.quantity=+d.quantity
  }
  if(d.approval&&[...year.preps,...expenses].some(e=>e.id!==d.id&&normalizeDoc(e.approval)===normalizeDoc(d.approval)))return error('다른 집행 건의 기안번호입니다. 해당 건에 대한 별도 기안을 확인하세요.')
  if(d.mode==='결제 확인'&&status)return error(status+' · 준비 중이면 집행 준비로 저장하세요.')
  if(d.mode==='누락 실거래'&&!d.exception)return error('누락 사유를 입력하세요.')
  if(d.mode!=='집행 준비'&&(!d.type||!d.method||d.date>TODAY))return error('실제 결제일·세목·지급 방법을 확인하세요.')
  if(d.mode==='집행 준비'&&staged.files.length)return error('실제 결제 증빙은 결제 전환 시 등록하세요.')
  if(d.amount<(r.refund||0)||d.included!=null&&d.included>d.amount-(r.refund||0))return error('환불·정산 포함액이 실지출을 초과합니다.')
  if(d.item&&year.items.find(v=>v.id===d.item)?.code!==d.type&&d.mode!=='집행 준비')return error('운영 항목의 정산 세목을 먼저 연결하세요.')
  const paidMode=d.mode!=='집행 준비'
  if(paidMode&&!old&&expenses.some(x=>x.name===d.name&&x.date===d.date&&x.amount===d.amount&&(!scan||!x.time||x.time===d.time))&&!confirm('같은 결제일·지출명·금액이 있습니다. 별도 결제인가요?'))return
  if(staged.files.some(f=>docs.some(t=>t.file.hash===f.hash)))return error('이미 있는 증빙입니다. 증빙자료에서 기존 파일을 연결하세요.')
  if(old&&(r.amount!==d.amount||r.type!==d.type||r.included!==d.included))d.split=null
  d.approvalFiles=[...(r.approvalFiles||[]),...staged.approvalFiles]
  d.id=r.id||uid();d.order=r.order;d.purchases=r.purchases|| (r.order!=null?[r.order]:[])
  if(!old&&d.purchases.some(n=>orders[n]?.state!=='주문 확정'||orders[n].expense!=null||year.preps.some(x=>x!==prep&&usesOrder(x,n))))return error('이미 전환되었거나 취소된 주문이 있습니다.')
  if(paidMode&&old&&(old.amount!==d.amount||old.method!==d.method||old.date!==d.date))for(const doc of proofOf(i).filter(paymentDoc))doc.status='확인 필요'
  if(old||prep)logChange('집행 기록',r.name,clone(r))
  if(!paidMode){
    if(prep)Object.assign(prep,d);else year.preps.push(d)
    return commit('집행 예정 건을 저장했습니다.',()=>{render();prepList()})
  }
  if(prep)year.preps.splice(prepIndex,1)
  if(old)Object.assign(old,d);else expenses.push(d)
  const index=old?i:expenses.length-1
  for(const file of staged.files)docs.push({file,links:[index],type:d.method==='계좌이체'?'이체확인증':'영수증',status:'확인 필요'})
  if(!old)for(const n of d.purchases){
    const o=orders[n];o.state='결제 완료';o.expense=index
    for(const file of filesFor(o).filter(approvedFiles)){
      let doc=docs.find(a=>a.file.hash===file.hash)
      if(!doc)docs.push({file,links:[index],type:o.type===moneyTypes[4]?'도서수령부':'물품수령부',status:'확인 필요'})
      else if(!doc.links.includes(index))doc.links.push(index)
    }
  }
  if(view==='money'&&sheetFocus)sheetFocus=accountLine(d)
  filter='';return scan?scan.finish('지출 등록'):commit('지출을 기록했습니다.')
 })
}

function usesOrder(r,n){return r.order===n||r.purchases?.includes(n)}
function combinedPayment(){
 const choices=orders.map((o,n)=>o.state==='주문 확정'&&!year.preps.some(x=>usesOrder(x,n))?`<option value="${n}">${esc(o.name+' · '+members[o.owner]?.name+' · '+cash(o.amount))}</option>`:'').join('')
 if(!choices)return alert('지출로 전환할 확정 주문이 없습니다.')
 popup('한 번에 결제한 주문 선택',form(`<label>주문 목록 · Ctrl로 복수 선택<select multiple size="7" name="many">${choices}</select></label>`+notice('같은 항목과 일정의 신청만 모아 한 건으로 준비합니다. 여러 번 나누어 결제할 때는 주문별로 기안을 확인하세요.'),'집행 준비'))
 handle((d,f)=>{
  const ids=new FormData(f).getAll('many').map(Number),chosen=ids.map(n=>orders[n]),first=chosen[0]
  if(!first||chosen.some(o=>o.item!==first.item||o.type!==first.type||o.event!==first.event))return error('같은 항목·일정의 주문을 선택하세요.')
  expenseEditor(undefined,first.event,{name:first.name+(ids.length>1?' 외 '+(ids.length-1)+'건':''),amount:sum(chosen),order:ids[0],purchases:ids,type:first.type,item:first.item})
 })
}
function divideOrder(i){
 const o=orders[i]
 if(year.preps.some(x=>usesOrder(x,i))||o.state!=='주문 확정'||o.expense!=null)return alert('이미 연결되었거나 확정 전인 주문입니다.')
 popup('두 번으로 나눠 결제',form(info([['품목',o.name],['주문액',cash(o.amount)]])+amount('first','첫 결제액 (원)',null,true)+notice('두 결제를 각각 별도 주문으로 관리합니다. 각 결제에 사전기안이 필요하며 원래 수량과 단가는 변경 이력에 남습니다.'),'두 건으로 나누기'))
 handle(d=>{
   if(+d.first>=o.amount)return error('첫 결제액은 총액보다 작아야 합니다.')
   const part=(no,amount)=>({...o,id:uid(),amount,qty:1,price:amount,shipping:0,name:o.name+' ('+no+'/2)'})
   logChange('주문 분할',o.name,clone(o))
   const second=part(2,o.amount-Number(d.first));orders[i]={...part(1,Number(d.first)),id:o.id};orders.push(second)
   return commit('주문을 나눴습니다.',()=>{render();ordersView()})
 })
}
function preparationNote(){
 const d=fieldsOf(getForm())
 const html=htmlDoc(group.name+' 연구비 집행 계획',tabular(['항목','내용'],[
  ['연구 주제',group.topic],['집행 목적',d.name],['관련 일정',events[d.event]?.name],['계획서',plans[d.plan]?.name],['위치',d.page],['관련 공문',d.official],['예정일',d.date],['항목',year.items.find(x=>x.id===d.item)?.name||d.type],['예정 금액',cash(+d.amount)],['지급 수단',d.method],['산출 근거',year.items.find(x=>x.id===d.item)?.basis],['비고',d.note]
 ])+'<p>내부기안 작성 참고용입니다. 결재 후 해당 집행 건에 공문번호와 완료일을 기록하세요.</p>')
 return rpc('export',{name:group.year+'_'+d.name+'_기안참고',kind:'html',body:html})
}

