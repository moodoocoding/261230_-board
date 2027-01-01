// The OCR result is a proposal. No scan creates payments, approvals or a reconciliation by itself.
const bankStamp=r=>r.date+' '+r.time
const bankFields=r=>({date:r.date,time:r.time,kind:r.kind,amount:r.amount,balance:r.balance})
const sameScanFields=(a,b)=>Object.keys(bankFields(b)).every(k=>a?.[k]===b[k])
function scanProblem(r){
 if(!/^\d{4}-\d\d-\d\d$/.test(r.date)||!/^\d\d:\d\d:\d\d$/.test(r.time))return '거래일시 확인'
 if(!Number.isSafeInteger(r.amount)||r.amount<=0||!Number.isSafeInteger(r.balance))return '금액·잔액 확인'
 if(!['입금','출금'].includes(r.kind))return '입출금 확인'
 if(!r.checked&&r.warning)return r.warning+' 확인'
 return ''
}
function compareBank(rows){
 // Validate balances before any scope exclusions, independently from the app ledger.
 const checks=rows.map(r=>({r,issue:scanProblem(r),before:false,after:false}))
 // An overlapping page is a second copy, not a second change in the bank balance.
 const ordered=checks.filter(({r})=>!r.excluded||!checks.some(c=>!c.r.excluded&&sameScanFields(r,c.r))).sort((a,b)=>bankStamp(a.r).localeCompare(bankStamp(b.r)))
 for(let i=1;i<ordered.length;i++){
  const prev=ordered[i-1],next=ordered[i],r=next.r
  if(bankStamp(prev.r)===bankStamp(r)){
   if(sameScanFields(prev.r,r)){
    prev.issue=next.issue='중복 스캔 확인'
   }else if(!r.checked||!prev.r.checked){prev.issue=next.issue='동일 시각 확인'}
   continue
  }
  if(![prev.r.balance,r.balance,r.amount].every(Number.isSafeInteger))continue
  if(r.balance-prev.r.balance===(r.kind==='출금'?-r.amount:r.amount)){
    prev.after=true;next.before=true
  }else{
    if(!next.issue)next.issue='전후 잔액 불일치'
    if(!prev.issue)prev.issue='다음 거래 잔액 확인'
  }
 }
 for(const c of checks){
  const r=c.r
  if(r.inferred&&!r.checked&&!c.issue){
   if(r.inferred.includes('금액')&&!c.before||r.inferred.includes('잔액')&&(!c.before||!c.after))c.issue='숫자 판독 확인'
  }
  if(!r.excluded&&!c.issue&&!r.date.startsWith(group.year+'-'))c.issue='운영 연도 확인'
 }
 const includedRows=checks.filter(c=>!c.r.excluded)
 const {matches,rest}=matchLedger(includedRows.map(c=>c.r))
 includedRows.forEach((c,i)=>{
  const {hit,ambiguous}=matches[i]
  c.hit=hit
  if(ambiguous&&!c.issue)c.issue='중복 후보'
  if(!hit&&!ambiguous){
   const similar=rest.filter(v=>v.date===c.r.date&&v.kind===c.r.kind&&((v.time&&v.time===c.r.time)||v.amount===c.r.amount))
   if(similar.length===1)c.hint=similar[0]
   if(similar.length>1&&!c.issue)c.issue='장부 후보 확인'
   if(c.r.key&&[...income,...expenses].some(x=>x.bankKey===c.r.key||x.refundBankKey===c.r.key))c.issue='등록한 거래 확인'
   if(c.r.date>TODAY&&!c.issue)c.issue='미래 거래일'
  }
 })
 for(const c of checks){
  c.status=c.r.excluded?'excluded':c.issue?'review':c.hit?'match':'bank'
  c.label=c.r.excluded?'제외':c.issue|| (c.hit?'일치':c.hint?(c.hint.amount===c.r.amount?'시각 차이':'금액 차이'):'통장에만')
 }
 const matched=checks.filter(c=>c.status==='match').length
 const excluded=checks.length-includedRows.length
 const pending=includedRows.length-matched
 const balance=ordered.at(-1)?.r.balance
 return {checks,rest,matched,excluded,pending,balance,
  ready:includedRows.length>0&&!pending&&!rest.length&&balance===received()-paid()}
}

async function scanBank(choose=false){
 const target=year,stored=target.ledgerFiles
 let files=stored.filter(f=>/\.pdf$/i.test(f.name))
 if(choose||!files.length){
  const picked=await rpc('pick',{kind:'bank'})
  if(!picked.length||year!==target)return
  files=[...new Map(picked.map(f=>[f.hash,f])).values()]
 }
 const rows=[]
 popup('통장 PDF 대조','<section class="bankLoading"><div>'+ico('bank',30)+'</div><h3>이 PC에서 거래내역을 읽고 있습니다</h3><p id="bankProgress" role="status"></p><small>닫으면 다음 쪽부터 중단합니다. 장부는 변경되지 않습니다.</small></section>','wide')
 const state=$('#bankProgress')
 try{
  for(const [n,file] of files.entries()){
   let count=1
   for(let page=0;page<count;page++){
    if(!state.isConnected||year!==target)return
    state.textContent=file.name+' · '+(page+1)+'쪽'+(page?' / '+count+'쪽':'')+' · '+rows.length+'건 인식'
    let result
    try{result=await rpc('scanBank',{hash:file.hash,page})}
    catch(e){throw Error(file.name+' '+(page+1)+'쪽 · '+e.message)}
    if(!state.isConnected||year!==target)return
    if(!result?.rows?.length)throw Error('거래를 읽지 못했습니다. 스캔 방향과 표 제목을 확인하세요.')
    count=result.count
    if(rows.length+result.rows.length>500)throw Error('한 번에 500건까지 대조할 수 있습니다. 범위를 나누어 확인하세요.')
    result.rows.forEach((r,index)=>{
     const key=file.hash+'/'+page+'/'+index,source=bankFields(r)
     const saved=target.bankReview?.changes?.find(c=>c.key===key&&sameScanFields(c.source,source))
     rows.push({...r,...saved?.values,checked:!!saved?.checked,excluded:saved?.excluded||'',source,key,
      place:(files.length>1?(n+1)+'번 파일 · ':'')+(page+1)+'쪽 '+(index+1)+'행'})
    })
   }
  }
  showScan(files,rows)
 }catch(e){
  if(state.isConnected)popup('통장 PDF 대조',notice(esc(e.message))+notice('일부만 읽은 결과는 사용하지 않았습니다. 장부는 그대로입니다.')+
    '<div class="df">'+btn('reconcile','수동 대조')+btn('bankChoose','다른 PDF 선택','btn primary')+'</div>','wide')
 }
}
// Only explicit, single-row registration can write a transaction. Recheck just before mutation.
function bankCanRegister(c){
 return c?.status==='bank'&&!c.hint&&c.r.date<=TODAY
}
function bankOrigin(scan){
 const r=scan.row
 return '<section class="bankOrigin"><div><span>'+ico('file',17)+esc(r.place)+' · '+esc(bankStamp(r))+'</span><b>'+esc(r.kind)+' '+cash(r.amount)+'</b></div>'+
  (r.image?'<img src="data:image/png;base64,'+r.image+'" alt="거래내역서 원본 행">':'')+
  '<small>원본을 확인하세요. 등록 시 PDF도 이 PC에 보관합니다.</small></section>'
}
const bankBack=()=>'<button type="button" class="btn" id="backToScan">'+ico('prev',16)+' 대조로 돌아가기</button>'
function bankPrepOptions(scan,prepIndex){
 if(!year.preps.length)return ''
 const list=year.preps.map((p,i)=>({p,i,score:(p.amount===scan.row.amount?2:0)+(p.date===scan.row.date?1:0)})).sort((a,b)=>b.score-a.score)
 const options=list.map(({p,i,score})=>[i,(score===3?'날짜·금액 일치 · ':'')+p.name+' · '+cash(p.amount)+' · '+p.date+' · '+(p.approval||'기안 미등록')])
 const same=list.filter(x=>x.score===3).length
 if(same)options.unshift(['','같은 날짜·금액의 준비 건 '+same+'건 · 확인 후 선택'])
 options.splice(same?1:0,0,['new','새 지출로 등록 · 기안 직접 입력'])
 return choice('bankPrep','기존 집행 준비 · 내부기안 연결',options,prepIndex??(same?'':'new'))
}
function bankDeposit(scan){
 const r=scan.row
 const eligible=expenses.map((e,i)=>[i,e]).filter(([,e])=>!e.refund&&!e.split&&e.amount>=r.amount&&
  (e.date<r.date||e.date===r.date&&(!e.time||e.time<=r.time)))
  .sort(([,a],[,b])=>Number(b.amount===r.amount)-Number(a.amount===r.amount)||b.date.localeCompare(a.date))
 const refunds=eligible.map(([i,e])=>[i,e.date+' '+(e.time||'')+' · '+e.name+' · '+cash(e.amount)+(e.approval?' · '+e.approval:'')])
 const types=[['','입금 종류 선택'],'지원금','이자·할인','기타 입금','취소·환불']
 popup('통장에서 입금 등록',form(bankOrigin(scan)+choice('type','세입 구분',types,'')+
  '<div id="bankIncome" class="grid">'+cols2(opt('party','대상 · 입금처'),opt('name','내용','','text','placeholder="비워 두면 세입 구분으로 표시"'))+'</div>'+
  '<div id="bankRefund" hidden>'+choice('payment','취소·환불할 원래 지출',[['','결제 내역 선택'],...refunds],'')+
   notice('수입에 더하지 않고 원래 지출에서 차감합니다. 이미 환불했거나 정산을 나눈 지출은 지출 내역에서 확인하세요.')+'</div>'+
  opt('note','비고 · 거래 근거')+'<div id="bankOther" hidden>'+notice('기타 입금은 정산 수입에서 제외합니다. 마감 전 비고에 근거를 남겨 주세요.')+'</div>',
  '입금 등록',bankBack()),'bankPost')
 const f=getForm()
 $('#backToScan').onclick=scan.back
 f.type.onchange=()=>{
  const refund=f.type.value==='취소·환불'
  $('#bankIncome').hidden=refund;$('#bankRefund').hidden=!refund;$('#bankOther').hidden=f.type.value!=='기타 입금'
  f.querySelector('[type="submit"]').textContent=refund?'환불 연결':'입금 등록'
 }
 f.type.focus({preventScroll:true})
 handle(d=>{
  if(!scan.valid())return error('이미 처리했거나 다시 확인할 거래입니다. 대조 화면에서 확인하세요.')
  if(d.type==='취소·환불'){
   const e=expenses[d.payment]
   if(!e||!eligible.some(([,v])=>v===e)||e.refund||e.split||e.amount<r.amount)return error('환불할 원래 결제를 선택하세요.')
   logChange('통장 환불 연결',e.name,clone(e))
   Object.assign(e,{refund:r.amount,refundDate:r.date,refundTime:r.time,refundNote:d.note||'통장 거래내역서 · '+r.place,refundBankKey:r.key})
   if(e.included!=null)e.included=Math.min(e.included,net(e))
   return scan.finish('환불 연결')
  }
  if(!['지원금','이자·할인','기타 입금'].includes(d.type))return error('세입 구분을 선택하세요.')
  income.push({date:r.date,time:r.time,amount:r.amount,type:d.type,party:d.party,name:d.name,note:d.note,bankKey:r.key})
  return scan.finish('입금 등록')
 })
}

function showScan(files,rows,resume){
 const data=compareBank(rows),extra=year.ledgerFiles.filter(f=>!files.some(s=>s.hash===f.hash))
 const ready=data.ready&&!extra.length
 const latest=data.balance
 const needs=data.pending+data.rest.length
 const fmt=v=>Number.isSafeInteger(v)?cash(v):'판독 확인'
 const names=files.map(v=>esc(v.name)).join(' · ')
 const tabs=[['problems','차이·확인 '+needs],['all','전체 '+(rows.length+data.rest.length)],['match','일치 '+data.matched],['excluded','제외 '+data.excluded]]
 const inferred=rows.filter(r=>r.inferred&&!r.checked&&!r.excluded).length
 if(inferred)tabs.push(['inferred','숫자 재검산 '+inferred])
 const available=data.checks.filter(bankCanRegister).length
 const canBatch=!extra.length&&(available>=2||available===1&&year.settlementSource&&year.bankReview?.draft)&&available<=500&&!data.rest.length&&data.pending===available
 if(available)tabs.push(['register','등록 가능 '+available])
 const start=resume&&tabs.some(([k])=>k===resume.mode)&&(needs||resume.mode==='all')?resume.mode:needs?'problems':'all'
 const ledger=received()-paid(),delta=Number.isSafeInteger(latest)?Math.abs(latest-ledger):null
 const target=rows.length-data.excluded,percent=target?Math.floor(100*data.matched/target):0
 const review=needs?needs+'건 확인 필요':ready?'대조 기록 가능':'확인 필요'
 const balances=[['통장 잔액',fmt(latest)],['장부 잔액',fmt(ledger)],['잔액 차이',fmt(delta)]]
 const totals='<section class="scanTotals" aria-label="통장과 장부 요약">'+
  '<div class="scanMeter"><span class="scanRing" role="img" aria-label="통장 거래 일치율 '+percent+'%" style="--pct:'+percent+'%"><b>'+percent+'%</b></span>'+
   '<div><span>통장 '+target+'건 중</span><strong>'+data.matched+'건 일치</strong></div></div>'+
  balances.map(([l,v],i)=>'<div class="scanValue'+(i===2?(delta===0?' equal':' gap'):'')+'"><span>'+l+'</span><b>'+v+'</b></div>').join('')+'</section>'
 popup('통장 PDF 대조','<div class="bankReview">'+totals+
  '<div class="bankSummary"><div class="scanStatus"><b class="'+(ready?'complete':'pending')+'">'+ico(ready?'check':'pending',16)+review+'</b>'+
   '<span>통장 미확인 '+data.pending+'건</span><span>장부에만 '+data.rest.length+'건</span><span>제외 '+data.excluded+'건</span></div>'+
   '<label><span>보기</span><select id="scanFilter" aria-label="대조 내역 필터">'+options(tabs,start)+'</select></label></div>'+
  '<div class="scanList" role="region" aria-label="거래별 대조" tabindex="0"></div><div id="scanDetail"></div>'+
  (extra.length?notice('빠진 통장 첨부가 있습니다. 보고·정산에서 확인하거나 전체 PDF를 함께 선택하세요.'):'')+
  '<div class="scanFooter"><div id="scanHelp">'+(inferred?'<button type="button" id="reviewNumbers" class="textbtn">'+ico('search',15)+'숫자 재검산 '+inferred+'건</button>':'')+
    '<span>'+(ready?'원본과 제외 사유를 확인한 뒤 기록하세요.':delta!==0?'조회 기간과 누락된 입출금·환불을 확인하세요.':available?'장부에 없는 거래부터 등록하세요.':'거래를 눌러 원본을 확인하세요.')+'</span></div>'+
  (group.year!==2026?'<label><input type="checkbox" id="scanForm">올해 서식 확인</label>':'')+
  '<div class="links">'+btn('reconcile','수동 대조','textbtn')+
  (canBatch?'<button type="button" class="btn" id="scanBatch">'+(available===1?'마지막 거래 분류':'여러 건 분류')+'</button>':'')+
  (!ready?'<button type="button" class="btn primary" id="saveBankDraft">중간 저장</button>':'')+
  '<button type="button" class="btn primary" id="confirmScan" '+(ready?'':'disabled hidden')+'>대조 기록</button></div></div></div>','spacious bankDialog')
 const header=m.querySelector('.dh')
 header.querySelector('h2').insertAdjacentHTML('afterbegin',ico('bank',22))
 header.querySelector('.mini').insertAdjacentHTML('beforebegin','<div class="bankName"><span title="'+names+'">'+names+'</span>'+btn('bankChoose','PDF 변경','textbtn')+'</div>')
 const filter=$('#scanFilter'),pane=$('.scanList'),detail=$('#scanDetail')
 if(resume?.formChecked&&$('#scanForm'))$('#scanForm').checked=true
 const viewState=()=>({mode:filter.value,top:pane.scrollTop,formChecked:!!$('#scanForm')?.checked})
 const cells=r=>'<span class="scanDate">'+esc(r.date||'일자 미확인')+' <small>'+esc(r.time)+'</small></span>'+
   '<span class="scanKind '+(r.kind==='입금'?'credit':r.kind==='출금'?'debit':'')+'">'+esc(r.kind||'—')+'</span><b>'+fmt(r.amount)+'</b>'
 function draw(){
  const mode=filter.value
  const items=data.checks.map((c,i)=>{
   const {r,status,label,hit,hint}=c
   if(!(mode==='all'||mode==='register'&&bankCanRegister(c)||status===mode||mode==='inferred'&&r.inferred&&!r.checked&&!r.excluded||mode==='problems'&&['bank','review'].includes(status)))return ''
   const note=r.excluded|| (hit?hit.name:hint?'장부 후보 '+hint.name+' · '+(hint.time||'')+' '+cash(hint.amount)+(hint.amount!==r.amount&&Number.isSafeInteger(r.amount)?' · '+cash(Math.abs(hint.amount-r.amount))+' 차이':''):'일치 내역 없음')
   if(bankCanRegister(c)){
    const action=r.kind==='입금'?'입금 등록':'지출 등록'
    return '<div class="scanRow bank scanMissing" tabindex="-1" data-scan="'+i+'">'+cells(r)+
     '<button type="button" class="scanSource" aria-label="'+esc(bankStamp(r))+' 원본 보기">'+ico('file',16)+'통장에만<span>원본 보기</span></button>'+
     '<button type="button" class="btn scanRegister" data-register="'+i+'" aria-label="'+esc(bankStamp(r))+' '+fmt(r.amount)+' '+action+'">'+ico('plus',15)+action+'</button></div>'
   }
   return '<button type="button" data-scan="'+i+'" class="scanRow '+status+'">'+cells(r)+'<span>'+esc(note)+'</span><strong>'+esc(label)+'</strong></button>'
  })
  if(mode==='all'||mode==='problems')for(const r of data.rest){
   items.push('<div class="scanRow ledgerOnly">'+cells(r)+'<span>'+esc(r.name)+'</span><strong>장부에만</strong></div>')
  }
  pane.innerHTML='<div class="scanRow scanHeader"><span>거래일시</span><span>구분</span><span>거래금액</span><span>장부 내역 · 원본</span><span>처리</span></div>'+(items.join('')||notice('이 조건에 해당하는 거래가 없습니다.'))
  pane.scrollTop=0;detail.innerHTML='';$('#confirmScan').disabled=!ready
 }
 function edit(i){
  const r=rows[i],c=data.checks[i],position=viewState()
  const candidate=r.inferred&&!r.checked?' · '+r.inferred+' 후보값'+(!c.issue?' · 잔액 검산 일치':' 확인 필요'):''
  for(const el of pane.querySelectorAll('[data-scan]'))el.classList.toggle('active',Number(el.dataset.scan)===i)
  $('#confirmScan').disabled=true
  detail.innerHTML='<form class="grid scanEdit"><div class="line"><b>원본 '+esc(r.place+candidate)+'</b><button type="button" class="textbtn" id="scanBack">목록으로</button></div>'+
   '<img alt="해당 거래의 스캔 원본" src="data:image/png;base64,'+r.image+'">'+
   '<div class="scanValues">'+input('date','거래일',r.date,'date')+input('time','시각',r.time,'time','step="1"')+
   choice('kind','구분',[['','선택'],'입금','출금'],r.kind)+amount('amount','거래금액',r.amount,true)+input('balance','거래 후 잔액',r.balance??'','number','step="1" min="-9999999999" max="9999999999"')+'</div>'+
   '<div class="scanResolve">'+opt('reason','연구비 외 거래인 경우 제외 사유',r.excluded,'text','maxlength="160" placeholder="예) 지원금 입금 전 거래"')+
   '<button type="button" class="btn" id="scanExclude">'+(r.excluded?'대조에 복귀':'대조 제외')+'</button>'+
   '<button type="submit" class="btn primary">원본 확인·다시 대조</button></div><div class="error" role="alert"></div></form>'
  const form=detail.querySelector('form')
  form.oninput=()=>{form.dataset.dirty='1';const post=$('#scanPost');if(post)post.disabled=true}
  if(bankCanRegister(c)){
   const add=document.createElement('button')
   add.type='button';add.className='btn';add.id='scanPost'
   add.textContent=r.kind==='입금'?'입금 등록':'지출 등록'
   add.onclick=()=>register(i)
   form.querySelector('.line').insertBefore(add,$('#scanBack'))
  }
  $('#scanBack').onclick=()=>{detail.innerHTML='';$('#confirmScan').disabled=!ready;pane.scrollTop=position.top;pane.querySelector('[data-scan="'+i+'"]')?.focus()}
  const save=()=>{
   r.excluded=r.excluded?'':form.reason.value.trim()
   showScan(files,rows,position)
  }
  $('#scanExclude').onclick=()=>{
   if(!r.excluded&&!form.reason.value.trim())return error('제외 사유를 입력하세요.')
   if(!r.excluded&&c.hit&&!confirm('장부와 일치한 거래를 대조에서 제외할까요?'))return
   save()
  }
  form.onsubmit=e=>{
   e.preventDefault()
   const next=fieldsOf(form)
   if(!next.kind)return error('입출금 구분을 확인하세요.')
   Object.assign(r,{date:next.date,time:next.time.length===5?next.time+':00':next.time,kind:next.kind,amount:+next.amount,balance:+next.balance,checked:true,excluded:''})
   showScan(files,rows,position)
  }
  requestAnimationFrame(()=>{
   if(form.isConnected){m.scrollTop=0;$('#scanBack').focus({preventScroll:true})}
  })
 }
 function register(i){
  if(detail.querySelector('form[data-dirty]'))return error('수정한 원본 값을 먼저 반영하거나 원본을 접어 주세요.')
  const row=rows[i],target=year,original=bankFields(row)
  const position=viewState()
  let saving=false
  const valid=()=>!saving&&target===year&&sameScanFields(row,original)&&bankCanRegister(compareBank(rows).checks[i])
  if(!valid())return
  const scan={row,valid,
   back(){if(!saving)showScan(files,rows,position)},
   finish(action){
    saving=true
    record(true)
    logChange('통장 '+action,bankStamp(row)+' · '+cash(row.amount)+' · '+row.place)
    return commit(action+' 완료 · '+cash(row.amount),()=>{render();showScan(files,rows,position)})
   }}
  if(row.kind==='입금')return bankDeposit(scan)
  const same=events.map((e,n)=>[e,n]).filter(([e])=>e.date===row.date&&e.status!=='취소')
  const event=same.length===1?same[0][1]:-1
  scan.expense=n=>expenseEditor(undefined,event,{},n,scan)
  scan.expense()
 }
 pane.onclick=e=>{
  const add=e.target.closest('[data-register]'),b=e.target.closest('[data-scan]')
  if(add)return register(+add.dataset.register)
  if(b)edit(+b.dataset.scan)
 }
 filter.onchange=draw;draw()
 if(inferred)$('#reviewNumbers').onclick=()=>{filter.value='inferred';draw();pane.focus()}
 if(resume&&start===resume.mode)pane.scrollTop=resume.top
 function record(draft){
  for(const f of files)if(!year.ledgerFiles.some(x=>x.hash===f.hash))year.ledgerFiles.push(f)
  year.bankReview={date:today(),draft,matched:compareBank(rows).matched,files:files.map(f=>f.hash),
   changes:rows.filter(r=>r.checked||r.excluded).map(r=>({key:r.key,source:r.source,values:bankFields(r),checked:r.checked,excluded:r.excluded}))}
  year.reconciled=draft?'':accountKey()
 }
 if(canBatch)$('#scanBatch').onclick=async()=>{
  if(detail.firstChild)return
  const current=compareBank(rows),pending=current.checks.filter(bankCanRegister)
  if(current.rest.length||current.pending!==pending.length||pending.length!==available)return
  if(!confirm('통장 대조를 중간 저장하고 미등록 '+available+'건의 분류를 시작할까요? 선택한 거래만 저장되며, 지출마다 사전기안을 따로 확인해야 합니다.'))return
  const position=viewState()
  const list=pending.map(({r})=>({...bankFields(r),bankKey:r.key})).sort((a,b)=>bankStamp(a).localeCompare(bankStamp(b)))
  const reference=await reuseSettlement()
  const full=rows.filter(r=>!r.excluded).map(r=>({...bankFields(r),bankKey:r.key})).sort((a,b)=>bankStamp(a).localeCompare(bankStamp(b)))
  record(true)
  logChange('통장 대조 중간 저장',available+'건 분류 시작')
  await commit('분류할 거래를 불러왔습니다.',()=>{recentLedger.set(year,full);bankBatch(list,reference,()=>showScan(files,rows,position))})
 }
 const draftButton=$('#saveBankDraft')
 if(draftButton)draftButton.onclick=async()=>{
  if(detail.firstChild||!confirm('통장 PDF, 반영한 정정과 제외 사유를 이 PC에 보관할까요? 대조는 미완료 상태로 남습니다. 장부를 확인한 뒤 통장 PDF 대조를 다시 여세요.'))return
  record(true)
  logChange('통장 대조 중간 저장',data.matched+'건 일치 · '+data.excluded+'건 제외')
  await commit('중간 저장했습니다. 통장 PDF 대조에서 이어갈 수 있습니다.')
 }
 $('#confirmScan').onclick=async()=>{
  if(!ready||detail.firstChild||!compareBank(rows).ready)return
  if(!confirm('통장 PDF와 장부의 일치 내역 '+data.matched+'건, 제외 '+data.excluded+'건을 확인했나요? 대조 기록과 PDF를 이 PC에 보관합니다.'))return
  record(false)
  if($('#scanForm'))year.formReview=$('#scanForm').checked
  logChange('통장 PDF 대조 완료',data.matched+'건 일치 · '+data.excluded+'건 제외')
  await commit('통장 대조 결과를 저장했습니다.',reports)
 }
}
