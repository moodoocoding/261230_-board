// Operational views shared by the dashboard, activity log and closeout.

// A payment, its prior approval and each required attachment have separate identities.
const evidenceColumns=proofTypes.filter(t=>t!=='내부공문')
function labelCells(table){
 const headers=[...table.querySelectorAll('thead th')].map(cell=>cell.textContent)
 for(const row of table.tBodies[0].rows)for(const cell of row.cells)if(cell.colSpan===1)cell.dataset.label=headers[cell.cellIndex]
}
let evidenceView={status:'',kind:'',query:''}
function documentsFor(i,type){
 return proofOf(i).filter(d=>actualType(d,expenses[i])===type&&submitted(d))
}
function openEvidence(i,index){
 const type=proofTypes[index],items=documentsFor(i,type)
 if(!items.length)return attach(i,-1,type)
 if(items.length===1)return attach(i,docs.indexOf(items[0]))
 popup(type+' · '+expenses[i].name,'<div class="grid">'+items.map(d=>btn('manageDoc:'+docs.indexOf(d),esc([d.status,d.file.name,d.pages].filter(Boolean).join(' · ')),'result')).join('')+btn('addDoc:'+i+':'+index,'자료 추가')+'</div>')
}
function evidenceButton(action,label,tone,title){
 return '<button class="evButton '+tone+'" type="button" data-act="'+action+'" title="'+esc(title)+'" aria-label="'+esc(title+' · '+label)+'">'+(tone==='ready'?ico('check',15):'')+esc(label)+'</button>'
}
function evidenceCell(i,t){
 const r=expenses[i],all=documentsFor(i,t),k=proofTypes.indexOf(t)
 if(!all.length&&!requirementsFor(r).includes(t))return '<span class="notDue">—</span>'
 const title=r.name+' · '+t
 if(!all.length)return evidenceButton('addDoc:'+i+':'+k,'+ 등록','absent',title)
 const ok=all.every(d=>d.status==='확인 완료')
 return evidenceButton('proofCell:'+i+':'+k,ok?'완료':'검토',ok?'ready':'review',title+' '+all.length+'개')
}
function proofSummary(){
 const lineNo=new Map()
 for(const g of grouped())for(const n of g.indices)lineNo.set(n,g.no)
 return expenses.flatMap((r,i)=>{
  if(!net(r))return []
  const missing=proofGaps(i),approval=hold(r),no=lineNo.get(i)||'정산 제외'
  return [{r,i,no,approval,missing,clear:!approval&&!missing.length}]
 }).sort((a,b)=>byDate(a.r,b.r)||a.i-b.i)
}
function summaryStrip(stats,rows){
 return '<div class="summary flowStats">'+stats.map(([title,value],n)=>n===3?progressCell(ico('done',16)+title,esc(value),rows.filter(r=>r.clear).length,rows.length):'<div><small>'+ico(['money','approval','proof','done'][n],16)+title+'</small><b>'+esc(value)+'</b></div>').join('')+'</div>'
}
function proofPage(){
 const all=proofSummary(),state=evidenceView
 const kinds=evidenceColumns.filter(t=>all.some(({r,i})=>requirementsFor(r).includes(t)||documentsFor(i,t).length))
 if(!kinds.includes(state.kind))state.kind=''
 const stats=[['순지출',all.length+'건'],['기안 확인 필요',all.filter(t=>t.approval).length+'건'],['증빙 보완',all.filter(t=>t.missing.length).length+'건'],['기안·증빙 완료',all.filter(t=>t.clear).length+'건']]
 const menu=[['','증빙 업무'],['receiptPages','전표 모음 연결'],['bindLetters','내부공문 연결'],['allProof','전체 증빙 '+docs.length+'개'],['inbox','미연결 '+docs.filter(d=>!d.links.length).length+'건'],['receiptList','수령부 출력'],['reports','보고·정산']]
 $('#content').innerHTML=`<div class="page stack flowPage">
 <div class="moduleTitle"><div><h1>증빙자료</h1><p>항목을 눌러 서류를 등록하거나 검토하세요. 필요한 서류는 지출 유형에 따라 달라집니다.</p></div>
 <div class="sheetTools"><select id="evidenceMenu" aria-label="증빙 업무">${options(menu,'')}</select>${btn('attach:-1',ico('plus',17)+'증빙 등록','btn primary')}</div></div>
 ${summaryStrip(stats,all)}
 <section class="card flowCard"><div class="flowHead"><h2>${ico('grid',19)}지출별 확인 <span id="evCount"></span></h2>
 <div class="links"><select aria-label="분류" id="evStatus">${options([['','전체 상태'],'보완 필요','기안 확인','증빙 누락','검토 필요','완료'],state.status)}</select>
 <select aria-label="자료 종류" id="evKind">${options([['','모든 자료'],...kinds],state.kind)}</select>
 <input type="search" id="evQuery" placeholder="지출명, 시각, 금액, 공문" aria-label="증빙 검색" value="${esc(state.query)}"></div></div>
 <div class="flowScroll"><table id="proofGrid" class="flowGrid"><thead><tr>${['지출명 · 정산 번호','순지출액','내부기안',...kinds,'상태'].map(h=>'<th scope="col">'+esc(h)+'</th>').join('')}</tr></thead><tbody></tbody></table></div>
 <div class="flowFoot"><span>— 해당 없음　·　전액 취소 건은 예산지출 세부내역에서 확인합니다.</span>${btn('inbox','미연결 자료 '+docs.filter(d=>!d.links.length).length+'건','textbtn')}</div></section></div>`
 const paint=()=>{
  const list=all.filter(({r,i,no,approval,missing,clear})=>{
   const t=state.kind
   if(t&&!requirementsFor(r).includes(t)&&!documentsFor(i,t).length)return false
   const issues=t?missing.filter(x=>x.type===t):missing
   const cond={'기안 확인':approval,'증빙 누락':issues.some(x=>x.missing),'검토 필요':issues.some(x=>!x.missing),'완료':clear,'보완 필요':approval||issues.length}
   return (!state.status||cond[state.status])&&[r.name,r.approval,r.official,r.date,r.time,net(r),cash(net(r)),r.type,no,...proofOf(i).map(d=>d.file.name)].join(' ').toLowerCase().includes(state.query.trim().toLowerCase())
  })
  $('#evCount').textContent=list.length+'건'
  $('#proofGrid tbody').innerHTML=list.map(({r,i,no,approval,clear})=>`<tr>
  <td>${btn('evidence:'+i,esc(r.name)+'<small>'+esc(short(r.date)+(r.time?' '+r.time:'')+' · '+no)+'</small>','flowLink')}</td>
  <td>${wonDigits(net(r))}</td>
  <td>${evidenceButton('edit:money:'+i,approval?'확인':'완료',approval?'review':'ready',r.name+' · '+(approval||r.approval))}</td>
  ${kinds.map(t=>'<td>'+evidenceCell(i,t)+'</td>').join('')}
  <td>${evidenceButton('evidence:'+i,clear?'완료':'보완',clear?'ready':'need',r.name+' 전체 증빙')}</td></tr>`).join('')||'<tr><td colspan="'+(4+kinds.length)+'">'+(all.length?'조건에 해당하는 지출이 없습니다.':'결제한 지출이 없습니다. '+btn('go:money','예산 현황 열기','textbtn'))+'</td></tr>'
  labelCells($('#proofGrid'))
 }
 $('#evidenceMenu').onchange=e=>{const op=e.target.value;e.target.value='';if(op)act(op)}
 $('#evStatus').onchange=e=>{state.status=e.target.value;paint()}
 $('#evKind').onchange=e=>{state.kind=e.target.value;paint()}
 $('#evQuery').oninput=e=>{state.query=e.target.value;paint()}
 paint()
}
function evidenceDetail(i){
 if(!net(expenses[i]))return detail('money',i)
 receipt=i
 popup('지출별 증빙 확인',receiptPanel())
}

function flowActions(items,empty='확인할 내역이 없습니다.'){
 return items.map(([op,title,desc])=>btn(op,'<span>'+esc(title)+'<small>'+esc(desc)+'</small></span>'+ico('next',16),'flowAction')).join('')||notice(empty)
}
function eventActions(i){
 const list=[]
 year.preps.forEach((r,n)=>{if(r.event===i)list.push(['prep:'+n,r.name+' · '+cash(r.amount),approvalIssue(r)||'결재 완료 · 결제 확인'])})
 expenses.forEach((r,n)=>{
  if(r.event!==i)return
  list.push(['detail:money:'+n,r.name+' · '+cash(net(r)),[r.date,hold(r)||r.approval].filter(Boolean).join(' · ')])
  if(net(r))list.push(['evidence:'+n,'증빙 · '+r.name,checkProof(n).join(' · ')||'확인 완료'])
 })
 orders.forEach((r,n)=>{if(r.event===i&&r.state!=='취소')list.push(['orders:'+n,r.name,r.state])})
 works.forEach((w,n)=>{if(w.event===i)list.push(['detail:work:'+n,w.name,w.who+' · '+w.state])})
 const event=events[i],done=event.status==='실시'
 return '<section class="grid flowActions"><h3>연결된 업무</h3>'+flowActions(list,'아직 연결된 지출이나 과업이 없습니다.')+
   btn('edit:events:'+i,done?'활동 결과·사진 수정':'실시 여부·활동 기록')+
   (done?btn('reports','결과보고서 반영 확인','textbtn'):'')+'</section>'
}
function memberParts(i){
 return works.flatMap((w,n)=>w.owners.includes(i)?w.parts.map((p,j)=>({w,p,n,j})):[])
}
function receivable(o){
 const payment=expenses[o.expense]
 return [moneyTypes[4],moneyTypes[6]].includes(o.type)&&!['취소','반품'].includes(o.state)&&!!payment&&net(payment)>0
}
function assignedOrders(i){
 return orders.filter(o=>o.owner===i&&receivable(o))
}
function memberTasks(i){
 const list=memberParts(i).map(({p,w,n,j})=>['collect:'+n+':'+j,w.name+' · '+p.name,[p.required?'필수':'선택',p.state,w.date,w.owners.length>1?'공동 과업':''].filter(Boolean).join(' · ')])
 popup(members[i].name+' · 결과물 수합','<div class="grid">'+flowActions(list,'담당하는 과업이 없습니다.')+btn('memberMatrix','회원 활동표로 돌아가기')+'</div>')
}
function memberActivity(i){
 const list=[]
 for(const [n,e] of events.entries())if(e.att?.[i])list.push(['detail:events:'+n,e.name,e.date+' · '+e.att[i].reply+' / '+e.att[i].actual])
 const tx=new Set()
 for(const [n,o] of orders.entries())if(o.owner===i){
  list.push(['orders:'+n,o.name,o.state+' · '+cash(o.amount)])
  if(expenses[o.expense])tx.add(o.expense)
 }
 for(const n of tx)list.push(['detail:money:'+n,expenses[n].name,'연결된 결제 전체 · '+cash(net(expenses[n]))])
 return '<div class="grid">'+btn('memberTasks:'+i,'담당 결과물 확인')+flowActions(list,'연결된 출석·구매 이력이 없습니다.')+'</div>'
}
function memberMatrix(){
 const head=['회원','출석 / 대상','확정 / 필수','도서 수령','물품 수령','미완료']
 const rows=members.map((r,i)=>{
  const attendance=events.filter(e=>e.status==='실시'&&e.att?.[i]&&e.att[i].reply!=='대상 아님').map(e=>e.att[i])
  const parts=memberParts(i).map(t=>t.p).filter(p=>p.required)
  const pending=parts.filter(p=>p.state!=='최종 확정').length
  const ordered=assignedOrders(i).filter(o=>['결제 완료','수령 확인'].includes(o.state))
  const count=(a,n)=>a.length?n+' / '+a.length:'—'
  const receive=code=>{const group=ordered.filter(o=>o.type===code);return group.length?btn('detail:members:'+i,count(group,group.filter(o=>o.state==='수령 확인').length),'textbtn'):'—'}
  const left=pending+ordered.filter(o=>o.state==='결제 완료').length
  return `<tr><td>${btn('detail:members:'+i,esc(r.name)+'<small>'+esc(r.school)+'</small>','flowLink')}</td>
  <td>${count(attendance,attendance.filter(t=>t.actual==='출석').length)}</td>
  <td>${evidenceButton('memberTasks:'+i,count(parts,parts.length-pending),pending?'review':'ready',r.name+' 필수 결과물')}</td>
  <td>${receive(moneyTypes[4])}</td><td>${receive(moneyTypes[6])}</td>
  <td>${left?evidenceButton('detail:members:'+i,left+'건','need',r.name+' 미완료'):'—'}</td></tr>`
 }).join('')
 popup('회원별 활동과 수합','<div class="grid">'+notice('실시한 일정의 출석과 신청자별로 결제한 주문의 수령 현황입니다. 대리 수령도 신청자 기준으로 집계합니다. 미완료는 미확정 필수 결과물과 수령 대기 건입니다. 공동 과업의 상태는 담당자에게 함께 반영됩니다.')+
 '<div class="flowScroll"><table id="memberMatrix" class="flowGrid"><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div></div>','spacious')
 labelCells($('#memberMatrix'))
}
function nextActions(){
 const end=new Date(TODAY+'T12:00:00');end.setDate(end.getDate()+6)
 const upcoming=events.filter(e=>e.status!=='취소'&&e.date>=TODAY&&date(e.date)<=end).sort(byDate).map(e=>['detail:events:'+events.indexOf(e),e.name,(e.date===TODAY?'오늘':dt(e.date))+' '+(e.time||'')])
 const approval=[],proof=[],work=[]
 year.preps.forEach((r,i)=>{const status=approvalIssue(r);if(status)approval.push(['prep:'+i,r.name,status])})
 expenses.forEach((r,n)=>{
  const issue=hold(r),missing=checkProof(n)
  if(issue)approval.push(['edit:money:'+n,r.name,paymentCaption(r)+' · '+issue])
  if(missing.length)proof.push(['evidence:'+n,r.name,paymentCaption(r)+' · '+missing.join(' · ')])
 })
 works.forEach((w,n)=>w.parts.forEach((p,j)=>{if(p.required&&p.state!=='최종 확정')work.push(['collect:'+n+':'+j,w.name+' · '+p.name,[w.who,p.state,w.date].join(' · ')])}))
 return {events:['오늘부터 7일',upcoming],approval:['사전기안 확인',approval],proof:['증빙 보완',proof],work:['결과물 확인',work]}
}
function openQueue(key){
 const [title,list]=nextActions()[key]
 popup(title+' · '+list.length+'건','<div class="grid">'+flowActions(list)+'</div>')
}
function focusStrip(queue=nextActions(),blocked=settlementBlocks().length){
 const items=Object.entries(queue).map(([key,[label,list]])=>['openQueue:'+key,label,list.length])
 items.push(['reports','정산 제출 전 확인',blocked])
 const icons=['events','approval','proof','work','closeout']
 return '<section id="workNow" aria-label="우선 확인할 업무">'+items.map(([op,label,n],i)=>btn(op,ico(icons[i],19)+'<span>'+label+'</span><b>'+n+'건</b>',n?'pending':'')).join('')+'</section>'
}

// Return the register as a blank signature sheet. A printout is never proof of receipt.
function registerRows(type){
 const lines=[]
 for(const [i,r] of expenses.entries()){
  const kind=type===moneyTypes[4]?'도서수령부':'물품수령부'
  if(!net(r)||!requirementsFor(r).includes(kind))continue
  const linked=orders.filter((o,n)=>o.expense===i||usesOrder(r,n))
  if(!linked.length)lines.push([r.name,r.quantity||'','','','',''])
  for(const o of linked){
   if(['반품','취소'].includes(o.state))continue
   const owner=members[o.owner],recipient=o.recipient||owner?.name||''
   lines.push([o.name,o.qty||'',recipient===owner?.name?owner.school:'',recipient,o.receivedDate||'',''])
  }
 }
 return lines
}
function registerDocument(type){
 const label=type===moneyTypes[4]?'도서 수령부':'물품 수령부'
 const rows=registerRows(type).map((v,n)=>[n+1,...v])
 return {label,html:htmlDoc(group.year+'년 '+label,'<p>'+esc(group.name)+'</p>'+tabular(['순','품목','수량','소속','수령자','수령일','서명'],rows))}
}
function receiptList(){
 popup('수령부 출력',form(choice('kind','구분',[[moneyTypes[4],'도서 수령부'],[moneyTypes[6],'물품 수령부']],moneyTypes[4])+
  notice('결제한 주문에서 품목·수량·수령자를 가져옵니다. 직접 결제한 건의 빈칸은 확인 후 작성하세요. 실제 서명본은 증빙자료에 따로 등록하세요.')+'<div id="registerPreview"></div>','인쇄용 문서 저장'),'wide')
 const input=getForm().kind
 input.onchange=()=>{
  const data=registerRows(input.value)
  $('#registerPreview').innerHTML=data.length?tabular(['품목','수량','소속','수령자','수령일','서명'],data):notice('선택한 구분에 결제 내역이 없습니다.')
  getForm().querySelector('[type=submit]').disabled=!data.length
 }
 input.onchange()
 handle(async d=>{
  const doc=registerDocument(d.kind)
  if(await rpc('export',{kind:'register',name:group.year+'_'+doc.label,body:doc.html}))notify('수령부를 저장했습니다.')
 })
}
function balanceExplanation(){
 const other=sum(income.filter(r=>r.type==='기타 입금')),excluded=paid()-sum(grouped())
 const support=sum(income.filter(r=>r.type==='지원금'))
 const rows=expenses.flatMap((r,n)=>net(r)!==included(r)?[['edit:money:'+n,r.date+' · '+r.name+' · '+cash(net(r)-included(r)),r.reason||'정산 차액 근거 필요']]:[])
 const otherRows=income.flatMap((r,n)=>r.type==='기타 입금'?[['deposits:'+n,r.date+' · 기타 입금 '+cash(r.amount),r.note||'입금 근거 확인']]:[])
 return '<details class="moneyDifference"><summary>계좌와 정산 차이 · 기타 입금 '+cash(other)+' / 정산 제외 '+cash(excluded)+'</summary>'+
  notice('계좌 잔액은 실제 지원금 '+cash(support)+'과 이자·할인, 기타 입금에서 순지출을 뺀 값입니다. 정산은 선정 지원금과 이자·할인에서 정산 포함액을 뺍니다. 금액이 같아도 거래의 관계는 직접 확인하세요.')+
  flowActions([...otherRows,...rows],'별도 입금이나 제외액이 없습니다.')+'</details>'
}
function reviewKey(auto){
 const p=year.paper||{}
 return JSON.stringify([p.file?.hash,p.eventIds,group.name,group.topic,p.topic,auto.topic,auto.warnings,year.report.useCounts||'',auto.roster.map(m=>[m.name,m.school,m.role])])
}
function reportChecked(auto){return year.reportReview?.key===reviewKey(auto)&&!!year.reportReview?.reason?.trim()}
function reviewReport(){
 const auto=reportContent(),p=year.paper||{},prev=reportChecked(auto)
 popup('결과보고서 차이 확인',form(
  notice(auto.warnings.map(esc).join('<br>'))+info([['인원 기준',year.report.useCounts==='paper'?'기존 원고 표기':'명단 집계'],['계획 주제',group.topic],['원고 주제',p.topic],['보고할 주제',auto.topic]])+
  memo('reason','확인한 근거 · 변경 공문 또는 재확인 내용',prev?year.reportReview.reason:'',3)+
  notice('인원 기준과 최종 연구 주제는 결과보고에서 고칩니다. 명단이나 선택한 기준이 달라지면 다시 확인합니다.'),'확인 기록',btn('reports','보고·정산으로 돌아가기')),'wide')
 handle(d=>{
  if(!d.reason.trim())return error('차이를 확인한 근거를 입력하세요.')
  if(year.reportReview)logChange('보고서 차이 확인',TODAY,year.reportReview)
  year.reportReview={key:reviewKey(auto),reason:d.reason.trim(),date:TODAY}
  return commit('대조 근거를 기록했습니다.',reports)
 })
}
function reportTasks(auto){
 const issues=auto.unlinked.map(text=>({text,op:'relinkReport'}))
 if(auto.warnings.length&&!reportChecked(auto))issues.push({text:'계획·명단과 원고의 차이 '+auto.warnings.length+'건 확인',op:'reviewReport'})
 if(!auto.rows.length)issues.push({text:'실시 활동과 결과 원고를 확인하세요.',op:'jump:2'})
 if(!auto.roster.length)issues.push({text:'회원 명단을 확인하세요.',op:'go:members'})
 if(!auto.topic.trim())issues.push({text:'연구 주제를 확인하세요.',op:'jump:2'})
 if(requirements().some(p=>p.state!=='최종 확정'))issues.push({text:'필수 결과물을 확인하세요.',op:'openQueue:work'})
 return issues
}
function reportIssues(auto){return reportTasks(auto).map(x=>x.text)}
function packagePanel(blocks,auto){
 const gaps=reportTasks(auto)
 return '<section class="box grid"><h3>연말 자료 한 번에 저장</h3>'+
 '<p>내부용 결과보고서 DOCX, 정산서 XLSX, 증빙 PDF를 ZIP으로 저장합니다. 제출 준비용은 내부 대조 부록을 뺍니다. 개인정보가 있어 공개용으로 사용할 수 없습니다.</p>'+
 (blocks.length?btn('jump:0','정산 대조 '+blocks.length+'건 확인','resolveIssue'):'')+
 gaps.map(x=>btn(x.op,esc(x.text)+ico('next',16),'resolveIssue')).join('')+
 '<div class="links">'+btn('draftAll','검토용 ZIP 저장')+'<button type="button" class="btn primary" data-act="deliverAll" '+(blocks.length||gaps.length?'disabled':'')+'>제출 준비용 ZIP 저장</button></div></section>'
}
function reportModel(body){
 return [...new DOMParser().parseFromString(body,'text/html').querySelectorAll('h1,h2,h3,p,table,[data-art]')].map(node=>({tag:node.tagName,art:node.dataset.art||'',start:node.matches('.chapter>h3:first-child'),text:node.textContent,rows:[...(node.rows||[])].map(row=>[...row.cells].map(cell=>cell.textContent))}))
}
async function exportPackage(final){
 const rows=grouped(),review=[...settlementBlocks(),...reportIssues(reportContent())]
 if(!rows.length||group.budget==null)return alert('선정 지원금과 정산할 내역을 먼저 확인하세요.')
 if(final&&review.length)return alert('제출 준비 보류 · '+review[0])
 const state=final?'제출준비용':'검토용'
 if(!confirm(state+' ZIP에 내부 결과보고서와 개인정보가 포함됩니다. 서명과 첨부 범위를 확인한 뒤 PC에 저장할까요?'))return
 const photos=reportPhotos(),body=reportMarkup(false,photos,!final)
 const payload={kind:'package',state,review,name:group.year+'_연구회_'+state,
  report:{model:reportModel(body),photos,includePhotos:photos.length>0},
  ledger:{group,rows,interest:interest(),year:group.year,state},
  bundle:{rows:bundleRows(),layout:year.paperStyle?.startsWith('서명본')?'official':'index',state,year:group.year}}
 document.body.inert=true
 try{
  await writes
  if(await rpc('export',payload))alert(state+' ZIP을 저장했습니다. 발송과 공개는 별도로 진행하세요.')
 }catch(e){alert('저장하지 못했습니다. '+e.message)}
 finally{document.body.inert=false}
}

// The home view is computed from the current year's records. Never store a second to-do list.
let homeTab='first'
const homeTabs={first:'우선 확인',approval:'사전기안',proof:'증빙자료',report:'보고서'}
function homeBankState(){
 const review=year.bankReview
 if(year.reconciled&&year.reconciled===accountKey()&&year.ledgerFiles.length){
  // Older records cannot reliably distinguish a manual check after a PDF review.
  const current=review?.draft===false&&review.matched===expenses.length+income.length+expenses.filter(r=>r.refund).length&&
   review.files?.length===year.ledgerFiles.length&&review.files.every(h=>year.ledgerFiles.some(f=>f.hash===h))&&
   historyLog.some(r=>r.type==='통장 PDF 대조 완료'&&r.at?.startsWith(review.date))
  return {ok:true,text:(current?'통장 '+review.matched+'건 ':'')+'대조 완료'}
 }
 return {ok:false,text:review?.draft?'대조 진행 중':year.reconciled?'다시 대조':income.length||expenses.length?'대조 필요':'입출금 기록 없음'}
}
function homeNumbers(){
 const bank=homeBankState(),paidTotal=paid(),budget=group.budget
 const over=budget!=null&&paidTotal>budget,refund=sum(expenses,'refund')
 const allocation=budget==null?'편성 전':listSum(year.items)!==budget?'항목별 편성 확인':'선정 지원금'
 const data=[
  ['budget','money','편성 예산',budget,allocation,'go:money'],
  ['spent','proof','순지출',paidTotal,over?'편성액 대비 +'+cash(paidTotal-budget):refund?'취소 '+cash(refund)+' 반영':'취소·환불 반영','go:transactions'],
  ['settled','closeout','정산액',sum(grouped()),interest()?'이자·할인 '+cash(interest()):'정산서 포함액','reports'],
  ['balance','bank','계좌 잔액',received()-paidTotal,bank.text,'reconcile']
 ]
 return '<section class="homeNumbers card" aria-label="예산과 정산 요약">'+data.map(([id,icon,title,v,desc,op])=>{
   const style=id==='balance'&&bank.ok?'verified':(id==='spent'&&over||id==='budget'&&allocation!=='선정 지원금')?'attentionText':''
   return '<button data-summary="'+id+'" data-act="'+op+'"><span class="row">'+ico(icon,19)+title+'</span><strong>'+(v==null?'미정':v.toLocaleString('ko-KR')+'<em>원</em>')+'</strong><small class="'+style+'">'+(style==='verified'?ico('done',16):'')+desc+'</small></button>'
 }).join('')+'</section>'
}
function homeLists(){
 const q=nextActions(),urgent=[],routine=[],difference=[],unassigned=[]
 const approval=q.approval[1].map(([op,name,desc])=>{
  const prep=op.startsWith('prep:'),index=+op.split(':').at(-1)
  return {op:(prep?'checkPrep:':'checkApproval:')+index,date:(prep?year.preps:expenses)[index].date,name,desc,tag:'기안',cta:'기안 확인'}
 }).sort(byDate)
 const proof=q.proof[1].map(([op,name,desc])=>({op,name,desc,date:expenses[+op.split(':')[1]].date,tag:'증빙',cta:'증빙 확인'})).sort(byDate)
 const work=q.work[1].map(([op,name,desc])=>({op,name,desc,tag:'수합',cta:'자료 검토'}))
 const closing=stageIndex()===3,hasItems=year.items.some(v=>!v.archived&&v.name)
 const auto=reportContent()
 const report=reportTasks(auto).filter(r=>r.op!=='openQueue:work').map(r=>{
   const compare=r.op==='reviewReport'&&auto.size&&year.paper?.size&&auto.size.join()!==year.paper.size.join()
   return {tag:'보고서',op:r.op.startsWith('jump:')?'reportPart:2':r.op,
    name:compare?'결과보고서 회원 수 대조':r.text,cta:compare?'명단 비교':'보고서 확인',
    desc:compare?'명단 '+auto.size[0]+'명 · 원고 '+year.paper.size[0]+'명'+(auto.size[1]!==year.paper.size[1]?' · 자문 '+auto.size[1]+'명 / '+year.paper.size[1]+'명':''):'결과보고'}
 })
 const issues=closingIssues()
 const ready=new Set(q.approval[1].map(([op])=>op))
 tasks.forEach((t,index)=>{
  if(t.done||t.kind==='proof'&&t.auto||t.setup&&ready.has(t.setup))return
  if(t.auto&&t.kind==='work')return
  const init=!!t.setup&&!/^(prep|orders):/.test(t.setup)
  const row={op:t.setup||'detail:task:'+index,name:t.name,desc:t.context||(!t.setup?stamp(t.date)+' 마감':'연구회 운영'),
   tag:init?'설정':cat[t.kind]||'할 일',cta:init?'설정 확인':'열기',date:t.date,check:!t.auto?index:null}
  if(!t.setup&&t.date<=TODAY||init)urgent.push(row)
  else if(!t.auto||t.setup)routine.push(row)
 })
 const byDue=(a,b)=>Number(b.date===TODAY)-Number(a.date===TODAY)||byDate(a,b)
 routine.sort(byDate)
 expenses.forEach((r,n)=>{
  if(!net(r))return
  if(included(r)!==net(r)&&!r.reason?.trim())difference.push({date:r.date,op:'explain:'+n,name:r.name,tag:'차액',cta:'근거 확인',
   desc:short(r.date)+'  ·  결제 '+cash(r.amount)+'  ·  정산 제외 '+cash(net(r)-included(r))})
  if(!r.split&&hasItems&&(!r.item||accountLine(r)==='other'))unassigned.push({date:r.date,op:'assignLine:'+n,name:r.name,tag:'예산',cta:'항목 선택',
   desc:short(r.date)+'  ·  '+cash(net(r))+'  ·  운영 항목 미지정'})
 })
 const otherWork=[]
 work.forEach(row=>{
  // A submitted document awaiting review is not an overdue submission.
  const [,i,j]=row.op.split(':')
  const task=works[i],received=task.parts[j].state==='검토 중'
  row.date=task.date
  if(!received&&row.date<=TODAY)urgent.push(row)
  else otherWork.push(row)
 })
 urgent.sort(byDue)
 const groups=[difference.sort(byDate),approval,proof,unassigned.sort(byDate),...(closing?[report]:[]),routine,otherWork.sort(byDate)]
 const first=urgent.slice()
 // Interleave categories so a run of identical missing receipts cannot hide all other tasks.
 for(let n=0;groups.some(rows=>rows.length>n);n++)for(const rows of groups)if(rows[n])first.push(rows[n])
 return {first,approval,proof,report,q,issues}
}
function homeRows(rows){
 return rows.map(({tag,op,name,desc,cta,check})=>'<div class="taskline reviewLine">'+
  (check!=null?'<button class="check" data-act="check:'+check+'" role="checkbox" aria-checked="false" aria-label="'+esc(name)+' 완료"></button>':'')+
  '<button class="reviewAction" data-act="'+op+'"><span class="workTag" data-kind="'+esc(tag)+'">'+esc(tag)+'</span>'+
  '<span class="reviewInfo"><b>'+esc(name)+'</b><small>'+esc(desc)+'</small></span>'+
  '<span class="reviewCta">'+esc(cta)+ico('next',16)+'</span></button></div>').join('')||notice('이 목록에서 확인할 일이 없습니다. 전체 보기에서 다른 업무를 확인하세요.')
}
function homeReview(){
 const lists=homeLists(),rows=lists[homeTab],keys=Object.keys(homeTabs)
 const tabs=keys.map(k=>'<button role="tab" id="ht-'+k+'" aria-controls="homePanel" aria-selected="'+(homeTab===k)+'" tabindex="'+(homeTab===k?0:-1)+'" data-act="homeTab:'+k+'">'+homeTabs[k]+'</button>').join('')
 const title=homeTab==='first'?(stageIndex()===3?'마감 전 확인할 일':'오늘 확인할 일'):homeTabs[homeTab]+' 확인'
 return '<section class="tasks panel card homeTasks"><div class="head"><h2>'+title+'</h2><div class="row">'+mini('add:task','plus','할 일 추가')+
  btn('homeAll','전체 보기 '+ico('next',16),'textbtn')+'</div></div>'+
  '<div id="homeTabs" role="tablist" aria-label="업무 선택">'+tabs+'</div><select id="homeChoice" aria-label="업무 선택">'+options(Object.entries(homeTabs),homeTab)+'</select>'+
  '<div id="homePanel" role="tabpanel" aria-labelledby="ht-'+homeTab+'">'+homeRows(rows.slice(0,4))+'</div>'+
  '<div class="homeFoot">'+btn('go:task','할 일 목록','textbtn')+
  btn('openQueue:work','수합 '+final()+'/'+requirements().length,'textbtn')+
  btn('openQueue:proof','증빙 보완 '+lists.proof.length+'건','textbtn')+
  btn('reports','정산 확인 '+lists.issues.length+'건','textbtn')+'</div></section>'
}
function homeAll(){
 const lists=homeLists(),rows=lists[homeTab]
 popup(homeTabs[homeTab]+' · '+rows.length+'건',focusStrip(lists.q,lists.issues.length)+
  '<div class="homeAll">'+homeRows(rows)+'</div><div class="links">'+btn('go:task','할 일 목록과 완료 기록')+btn('go:work','결과물 수합')+btn('reports','보고·정산')+'</div>','wide')
 guardHomeLinks(m)
}
function changeHomeTab(key,control){
 if(!Object.hasOwn(homeTabs,key))return
 homeTab=key
 const old=$('.homeTasks')
 if(!old)return
 old.outerHTML=homeReview()
 guardHomeLinks($('.homeTasks'))
 $(control==='select'?'#homeChoice':'#ht-'+key)?.focus({preventScroll:true})
}
function focusExpense(index,field,prep=false){
 if(!(prep?year.preps:expenses)[index])return
 if(prep)expenseEditor(undefined,undefined,{},index)
 else expenseEditor(index)
 const input=getForm().elements.namedItem(field)
 if(!input)return
 const extra=input.closest('details')
 if(extra)extra.open=true
 input.focus({preventScroll:true})
 input.scrollIntoView({block:'center'})
}
function guardHomeLinks(container){
 const origin=year
 for(const node of container.querySelectorAll('[data-act]')){
  const [kind,key,index]=node.dataset.act.split(':')
  const source=()=>kind==='detail'?db[key]?.[+index]:kind==='edit'?db[key]?.[+index]:
   kind==='analyze'?plans[+key]:['explain','assignLine','evidence','checkApproval'].includes(kind)?expenses[+key]:kind==='check'?tasks[+key]:
   ['prep','checkPrep'].includes(kind)?year.preps[+key]:kind==='collect'?works[+key]?.parts?.[+index]:kind==='orders'?orders[+key]:null
  const item=source()
  if(!item&&kind!=='day')continue
  node.addEventListener('click',e=>{
   if(origin===year&&item===source()&&root.years[root.active]===origin)return
   e.stopPropagation();end();bind();render();notify('기록이 바뀌어 목록을 갱신했습니다. 다시 선택하세요.')
  })
 }
}

