;(async()=>{
let steps=[]
const check=(v,t)=>{if(!v)throw Error('검사 실패 '+t);steps.push(t)}
const fill=(values)=>{const f=m.querySelector('form');for(const [key,v] of Object.entries(values)){f.elements.namedItem(key).value=v}return f}
async function submit(values={}){
 const f=fill(values)
 if(!f.checkValidity())throw Error('입력 오류 '+[...f.querySelectorAll(':invalid')].map(e=>e.name))
 await f.onsubmit({target:f,preventDefault(){}})
 if($('.error')?.textContent)throw Error($('.error').textContent)
}
try{
 await started
 check(!!m.open&&!year,'빈 DB 설정')
 TODAY='2026-12-29'
 const originalFixture=(await rpc('test',{action:'fixture',format:'hwpx'}))[0]
 draft.files.push(originalFixture)
 await analyzeInitial([originalFixture])
 check(draft.people.length===19&&draft.ideas.length===1&&draft.items.length===7&&draft.budget===2500000&&draft.chair==='홍회장','HWPX 표 19명·예산 7줄·250만원·월별 후보 추출')
 await submit()
 await submit()
 check((await rpc('load')).draft.step===2,'중단 지점 저장')
 await submit();await submit()
 check(year.members.length===19&&group.year===2026&&year.alloc.join()==='0,560000,750000,0,250000,40000,900000,0','자동 편성과 8개 세목 합계')
 check(document.querySelectorAll('.homeNumbers [data-summary]').length===4&&$('.homePage .land')&&!$('.homePage .metrics'),'A안 연간 배너와 네 금액 요약')
 check(homeBankState().text==='입출금 기록 없음'&&$('[data-summary=budget]').innerText.includes('2,500,000'),'거래 전 장부와 계획서 예산 연동')
 // Keep these scenarios outside the active year and the persistent test data.
 {
  year.ledgerFiles.push({...originalFixture,name:'읽을 수 없는 파일.pdf'})
  try{
   await scanBank()
   check(m.innerText.includes('장부는 그대로입니다.')&&!$('#confirmScan')&&!year.reconciled,'지원하지 않는 파일에서 대조 중단 · 장부 보존')
  }finally{year.ledgerFiles.pop();end()}
  const keep=[income,expenses],date='2026-05-04'
  try{
   income=[{date,type:'지원금',amount:10000}]
   expenses=[{date,name:'회의',time:'10:00:01',amount:4000,refund:4000,refundDate:date,refundTime:'10:40:02'},
    {date,name:'자료',time:'10:00:03',amount:4000}]
   const rows=[['09:00:00','입금',10000,10000],['10:00:01','출금',4000,6000],['10:00:03','출금',4000,2000],['10:40:02','입금',4000,6000]]
    .map(([time,kind,amount,balance])=>({date,time,kind,amount,balance})).reverse()
   const change=(i,values)=>compareBank(rows.map((r,j)=>j===i?{...r,...values}:r))
   const result=compareBank(rows)
   check(result.ready&&result.matched===4&&result.checks[1].hit.name==='자료','통장 PDF 역순 거래 · 동일 금액 시각 식별 · 환불 대조')
   check(!change(1,{amount:4001}).ready&&change(1,{amount:4001}).rest.length===1,'통장 1원 차이와 장부 미대조 감지')
   check(!change(1,{balance:1999}).ready&&!change(0,{balance:5999}).ready,'중간 잔액과 최종 잔액 모두 검증')
   check(!change(2,{time:'10:00:02'}).ready&&!change(2,{kind:'입금'}).ready,'거래 시각과 입출금 구분 오류 감지')
   check(!change(0,{warning:'금액'}).ready&&change(0,{warning:'금액',checked:true}).ready,'불확실한 금액은 원본 확인 전 완료 금지')
   check(change(1,{inferred:'잔액'}).ready&&!change(0,{inferred:'잔액'}).ready&&!change(3,{inferred:'금액'}).ready,'추정 금액·잔액의 전후 검산 조건')
   check(!change(1,{amount:null}).ready&&!change(0,{time:''}).ready&&!change(0,{date:''}).ready,'숫자와 일시 판독 불가 감지')
   check(!compareBank([rows[1],...rows]).ready&&compareBank([{...rows[1],excluded:'중복 쪽'},...rows]).ready,'같은 행 중복 판독 방지 · 사유 있는 중복 제외')
   check(!compareBank(rows.slice(1)).ready&&!change(2,{excluded:'제외'}).ready,'통장에서 빠진 장부 내역 확인')
   check(sameScanFields({...rows[1],time:'10:00:03'},bankFields(rows[1]))&&!sameScanFields(rows[0],rows[1]),'사본 재대조 시 속성 순서와 무관하게 원래 값 확인')
   expenses.forEach(r=>r.time='')
   check(!compareBank(rows).ready,'시각 없는 동액 지출은 임의로 연결하지 않음')
  }finally{[income,expenses]=keep}
 }
 // Post through the actual dialogs; restore the isolated test year for subsequent workflows.
 {
  const base=structuredClone(root),day='2026-05-04'
  const rows=[['08:00:01','입금',8000,8000],['09:00:02','출금',3000,5000],['10:01:00','입금',3000,8000],
   ['11:00:03','출금',2000,6000]].map(([time,kind,amount,balance],i)=>({key:'test/0/'+i,place:'1쪽 '+(i+1)+'행',date:day,time,kind,amount,balance}))
  const entry=i=>m.querySelector('[data-register="'+i+'"]')
  const blocked=async data=>{try{await submit(data);return false}catch{return !!$('.error')?.textContent}}
  try{
   events.push({date:'2026-05-02',name:'자료 협의회',status:'실시',official:'행사-88',plan:0,page:'4쪽'})
   const event=events.length-1
   showScan([],rows)
   check(!!$('#scanBatch'),'통장에만 있는 여러 거래 분류 가능')
   const originalConfirm=window.confirm
   try{window.confirm=()=>true;await $('#scanBatch').onclick()}finally{window.confirm=originalConfirm}
   check(getForm().batch.options.length===4&&!!$('#backToScan')&&!income.length&&!expenses.length,'분류 전 거래를 쓰지 않고 건수만 확인')
   await act('close')
   check(!!entry(0)&&year.bankReview?.draft,'분류 닫기 후 통장 검토로 돌아가기')
   delete year.bankReview
   check(entry(0)&&entry(1)&&entry(2)&&entry(3),'통장만 있는 네 건에 각각 입금·지출 버튼 표시')
   check($('.scanRing b').textContent==='0%'&&$('.scanStatus').innerText.includes('4건 확인 필요'),'최초 대조 진행률과 남은 건수 표시')
   $('[data-scan="1"]').click()
   check(!!$('#scanBack')&&!$('.scanList').offsetHeight&&$('#confirmScan').disabled,'원본 확인 화면에서 거래 목록·완료 버튼 숨김')
   await act('close')
   check(!!entry(1)&&!$('#scanBack')&&$('.scanList').offsetHeight>0,'원본 검토 닫기 후 같은 대조 목록 복귀')
   entry(0).click();await act('close')
   check(!income.length&&entry(0)&&!year.bankReview,'등록 창 닫기 시 원래 목록으로 복귀')
   entry(0).click()
   check(await blocked({type:''})&&!income.length,'세입 구분 미선택 방지')
   await submit({type:'지원금'})
   check(!entry(0)&&income[0].amount===8000&&income[0].time==='08:00:01'&&income[0].date===day&&year.bankReview.draft&&!year.reconciled,'입금 원본 값 보존 · 대조 완료는 별도 확인')
   entry(1).click()
   const f=getForm()
   f.event.value=event;f.event.onchange()
   check(f.date.value===day&&val(f,'name').value==='자료 협의회'&&f.official.value==='행사-88'&&f.page.value==='4쪽','일정과 다른 결제일 유지 · 일정명과 계획서 자동 반영')
   const d={method:'카드',type:moneyTypes[2],approval:'학교-900',approved:'결재 완료',approvedOn:'2026-05-01'}
   check(await blocked({...d,approval:''})&&await blocked({...d,approvedOn:'2026-05-05'})&&!expenses.length,'기안 미등록과 사후결재 지출 차단')
   check(await blocked({...d,approvedOn:day})&&!expenses.length,'당일 결재 시 선후 근거 확인')
   await submit({...d,date:'2026-05-10',amount:'9900'})
   check(expenses[0].date===day&&expenses[0].amount===3000&&expenses[0].time==='09:00:02'&&expenses[0].event===event&&!entry(1),'통장 금액·시각 잠금 · 등록 직후 장부 일치')
   entry(2).click();getForm().type.value='취소·환불';getForm().type.onchange()
   check(await blocked({payment:''})&&!expenses[0].refund,'원거래 없는 환불 금지')
   await submit({payment:'0'})
   check(expenses[0].refund===3000&&expenses[0].refundTime==='10:01:00'&&income.length===1&&paid()===0,'취소 입금 한 번만 계산')
   year.preps.push({...d,id:uid(),date:day,amount:2000,event,plan:0,page:'4쪽',name:'준비 지출',category:kinds[0],approval:'학교-902',official:'행사-88'})
   entry(3).click()
   check(getForm().bankPrep.value===''&&await blocked({...d,name:'지출',approval:'학교-901'}),'같은 날 같은 금액의 집행 준비 확인')
   getForm().bankPrep.value='0';getForm().bankPrep.onchange()
   check(await blocked({approval:'학교-0900호'})&&year.preps.length===1,'기존 기안번호 중복 시 예정 건 유지')
   await submit({approval:'학교-902'})
   check(!year.preps.length&&expenses[1].approval==='학교-902'&&expenses[1].time===rows[3].time&&year.bankReview.matched===4&&compareBank(rows).ready,'준비 건을 실제 지출로 전환하고 즉시 4건 재대조')
   check($('.scanRing b').textContent==='100%'&&$('.scanStatus').innerText.includes('대조 기록 가능')&&$('.scanValue.equal b').textContent==='0원','대조 대상 일치와 잔액 차이 표시')
   const saved=(await rpc('load')).years['2026']
   check(saved.money.length===2&&saved.income.length===1&&!saved.reconciled&&!entry(3),'장부 저장과 대조 완료 분리 · 일치한 행 재등록 방지')
   check(!homeBankState().ok&&homeBankState().text==='대조 진행 중','통장 중간 저장 후 대조 미완료')
   const file=(await rpc('test',{action:'mockPdf',ref:600,number:1}))[0]
   showScan([file],rows)
   try{window.confirm=()=>true;await $('#confirmScan').onclick()}finally{window.confirm=originalConfirm}
   end()
   check(homeBankState().text==='통장 4건 대조 완료'&&paid()===2000&&sum(grouped())===2000,'PDF 대조 건수와 취소 차감 · 정산 합계')
   reconcile();await submit({checked:'대조 완료',balance:'6000'});end()
   check(homeBankState().text==='대조 완료'&&!year.bankReview.matched,'수동 대조 시 이전 PDF 건수 해제')
   expenses[1].date='2026-05-03'
   check(homeBankState().text==='다시 대조','기록 변경 후 재대조 표시')
   showScan([],rows)
   check(!entry(3)&&!compareBank(rows).ready,'원본 행에 연결한 장부가 바뀌어도 중복 추가 금지')
   const bad=rows.map((r,i)=>i===3?{...r,warning:'금액',key:'다른 파일'}:r)
   showScan([],bad)
   check(!entry(3)&&!$('#scanBatch'),'판독 미확인 행은 등록 금지')
  }finally{end();root=base;bind(true);await persist();render()}
 }
 const excel=(await rpc('test',{action:'fixture',format:'xlsx'}))[0]
 await importScreen(excel);await submit()
 check(members.length===19&&members[2].contact==='000-0000-0002','엑셀 XLSX 명단 보완·앞자리 0 유지')
 const xls=(await rpc('test',{action:'fixture',format:'xls'}))[0]
 const legacy=await parseFile(xls)
 check(legacy.people.length===19&&legacy.people[0].office==='000-000','엑셀 XLS 명단 추출')
 await importScreen(xls);let nochange=false;try{await submit()}catch{nochange=true}
 check(nochange&&members.length===19,'동일 명단 중복 방지');end()
 const faked=clone(root);faked.schema=1;delete faked.years['2026'].items
 await rpc('save',faked);root=await rpc('load');await upgrade();bind(true)
 check(root.schema===2&&year.items.length===8,'1.0 자료 변환')
 year.items=clone(draft?.items||[]);year.items=(await parseFile(originalFixture)).items;await persist()
 for(const k of Object.keys(names))go(k)
 go('home');editor('plan');await submit({name:'수정 계획서'})
 editor('events');await submit({name:'협의회',date:'2026-04-20',plan:'0',page:'계획서 7쪽',official:'안내-101',status:'실시',result:'공동 수업안 검토'})
 year.base=1;bind()
 editor('money');const selected=getForm().event
 check(document.activeElement===selected&&getForm().querySelector('input,select')===selected,'지출 첫 초점 관련 일정')
 selected.value=0;selected.dispatchEvent(new Event('change'))
 const prefill=fieldsOf(getForm())
 check(prefill.name==='협의회'&&prefill.date==='2026-04-20'&&prefill.page==='계획서 7쪽'&&prefill.plan==='0'&&!prefill.approval,'지출명·날짜·기존 근거본·쪽 자동 입력, 기안 분리')
 getForm().date.value='2026-04-21';getForm().date.dispatchEvent(new Event('input',{bubbles:true}));selected.dispatchEvent(new Event('change'))
 check(getForm().date.value==='2026-04-21','직접 수정한 결제일 보호')
 end()
 attendance(0);await submit({r0:'참석',a0:'출석',r1:'참석',a1:'미확인'})
 attendance(0);await submit({r1:'불참'})
 check(events[0].att[1].actual==='미확인'&&events[0].att[0].actual==='출석','회신과 출석')
 editor('work',undefined,0);check(getForm().page.value==='계획서 7쪽','일정에서 과업 근거 연결');await submit({name:'공동 연구'})
 const files=await rpc('test',{action:'file'})
 for(const n of [0,1]){
  collect(0,n);staged.files=files;await submit({state:'최종 확정'})
  check(final()===n+1&&works[0].state===(n?'최종 확정':'미제출'),'필수 제출물 '+n)
 }
 const rows=[200000,600000,60000,170000,150000,660000,100000,280000,260000,30000,110000]
 const dates=['04-20','10-22','11-02','11-02','11-07','11-09','11-09','11-16','11-19','12-01','04-20']
 const types=['협의회','도서 구입','협의회','협의회','AI·서비스','물품 구입','AI·서비스','강사비','물품 구입','물품 구입','협의회']
 const draftTest={date:'2026-04-20',name:'지출0',type:moneyTypes[2],amount:200000,method:'카드',official:'관련-1',approval:'검증-100',approved:'결재 완료',approvedOn:'2026-04-19'}
 editor('money',undefined,0);await submit(draftTest)
 check(year.preps.length===1&&!expenses.length&&reserved()===200000,'사전기안 예정액만 예약')
 expenseEditor(undefined,undefined,{},0);await submit()
 check(year.preps.length===0&&paid()===200000&&expenses[0].approval==='검증-100','같은 예정 건의 결재·지출 전환')
 check(['관련-01호','안내-101'].every(approval=>approvalIssue({...expenses[0],approval}).includes('관련 공문')),'행사 안내 및 관련 공문 재입력으로 기안 대체 불가')
 check(hold(expenses[0])===''&&approvalIssue({...expenses[0],approvedOn:'2026-04-21'})==='사후결재'&&approvalIssue({...expenses[0],approvedOn:'2026-04-20'}).includes('당일'),'결재 선후 판정')
 editor('money',undefined,0);let rejected=false;try{await submit({...draftTest,mode:'결제 확인',approval:'검증-0100호'})}catch{rejected=true}
 check(rejected&&expenses.length===1,'같은 일정의 별도 기안 의무·번호 중복 거절');end()
 editor('money',undefined,0);rejected=false;try{await submit({...draftTest,mode:'결제 확인',approval:''})}catch{rejected=true}
 check(rejected,'기안 누락 상태에서 정상 집행 거절');end()
 for(const [n,amount] of rows.entries()){
   if(!n)continue
   editor('money',undefined,0);await submit({name:'지출'+n,amount,mode:'결제 확인',date:'2026-'+dates[n],category:types[n],type:moneyTypes[[2,4,2,2,5,6,5,1,6,6,2][n]],item:'',method:n===7?'계좌이체':'카드',included:n===9?23000:'',official:'공문-'+n,approval:'검증-'+(100+n),approvedOn:'2026-04-01',approved:'결재 완료'})
 }
 expenses[2].bundle=expenses[3].bundle='공동 구매'
 check(grouped().length===11,'같은 이름 자동 합산 금지')
 groupEditor();for(const o of getForm().indices.options)o.selected=['2','3'].includes(o.value)
 await submit({bundle:'개발 워크숍'})
 check(issues().some(s=>s.includes('차액')),'정산 차액 검출')
 const before=expenses
 expenses=[{amount:750000,type:'업무추진비'}]
 check(!issues().some(s=>s.includes('한도 초과')),'업무추진비 750,000원 경계')
 expenses[0].amount++
 check(issues().some(s=>s.includes('한도 초과')),'업무추진비 750,001원 경고')
 expenses=before
 splitExpense(4);await submit({v5:'150000'})
 check(allocatedTest(),'세목 배분 보존')
 function allocatedTest(){return expenses[4].split[5]===150000}
 refund(10);await submit({refund:110000,refundNote:'오결제 취소'})
 check(grouped().length===9&&grouped()[2].amount===230000&&sum(grouped())===2503000&&paid()===2510000,'취소 및 정산 9건 대조')
 deposits();await submit({type:'이자·할인',amount:3000})
 deposits();await submit({type:'지원금',amount:2500000});deposits();await submit({type:'기타 입금',amount:7000})
 attach(0);staged.files=files;await submit({status:'확인 완료'})
 check(missing()===9&&expenses[0].ref,'증빙 연결')
 const originalAmount=expenses[1].amount
 expenses[1].refund=2000;attach(1)
 check(+getForm().elements.namedItem('amount').value===originalAmount,'부분 환불해도 원전표는 결제액으로 검증')
 delete expenses[1].refund;end()
 go('money')
 check([...document.querySelectorAll('.moneyGrid th')].slice(0,2).map(a=>a.innerText).join()==='세목,운영 항목','세목 다음 운영 항목 순서')
 check(document.querySelectorAll('#budgetChildren .budgetChild').length===2,'예산 현황과 세부내역 메뉴')
 go('transactions')
 const posted=journalRows()
 const header=$('.journalGrid th.journalAmount'),cell=$('.journalEntry td.journalAmount')
 check(header?.textContent==='금액'&&cell?.cellIndex===header.cellIndex&&cell.textContent===wonDigits(posted[0].amount)&&getComputedStyle(cell).backgroundColor!==getComputedStyle(cell.previousElementSibling).backgroundColor,'세부내역 금액 열만 강조 · 일치하는 실제 거래금액 표시')
 check(posted.length===income.length+expenses.length+1&&document.querySelectorAll('.journalEntry').length===posted.length,'실입금·결제·환불 한 건씩 표시')
 check(posted.every((r,i)=>!i||byDate(posted[i-1],r)<=0)&&posted.some(r=>r.code==='취소·환불'&&r.amount===110000),'날짜순 처리와 취소 입금')
 check(sum(posted.filter(r=>r.flow==='세입'))-sum(posted.filter(r=>r.flow==='세출'))===0&&received()-paid()===0&&sum(grouped())===2503000,'장부 잔액 0원과 정산액 분리')
 check(posted.find(r=>r.index===0).note.includes('영수증 #1'),'비고에 연결 영수증 번호 표시')
 const flowSelect=$('[data-search=flow]');flowSelect.value='세출';flowSelect.dispatchEvent(new Event('change'))
 check(journalCSV().length===expenses.length+1&&document.querySelectorAll('.journalEntry').length===expenses.length,'화면과 내보내기에서 같은 세출 필터')
 toggleJournal();check(!!$('.journalPage.wideBook'),'세부내역 확대');toggleJournal()
 go('money')
 let dup=false;attach(1);staged.files=files;try{await submit()}catch{dup=true}
 check(dup&&docs.length===1,'같은 증빙 중복 방지');end()
 go('proof');detail('proof',0);go('money');reports()
 const data={action:'report',group,rows:grouped(),name:'official',year:2026,interest:interest()}
 await rpc('test',data)
 await rpc('test',{...data,name:'extended',rows:[...data.rows,...data.rows,...data.rows]})
 check(settlementBlocks().length>0,'미비 자료가 있을 때 확정 보류')
 const fake=async(ref,number=1)=>(await rpc('test',{action:'mockPdf',number,ref}))[0]
 let seq=0
 for(let i=0;i<10;i++){
   for(const type of requirementsFor(expenses[i])){
    if(i===0&&type==='영수증')continue
    attach(i,-1,type);staged.files=[await fake(++seq,type==='교안'?59:1)];await submit({status:'확인 완료',pages:type==='교안'?'1,3':''})
   }
 }
 year.signed=[await fake(80)];year.signKey=signKey();year.ledgerFiles=[await fake(81)]
 reconcile();await submit({checked:'대조 완료',balance:'0'})
 check(settlementBlocks().some(s=>s.includes('차액')),'차액 근거 없으면 정산 확정 보류')
 check(settlementBlocks().some(s=>s.includes('기타 입금')),'기타 입금 근거 없으면 보류')
 income[2].note='가상 분담금 입금 확인'
 check(year.reconciled!==accountKey(),'입금 근거 수정 후 대조 갱신')
 delete year.signKey
 check(settlementBlocks().some(x=>x.includes('서명본')),'대조 기준 없는 기존 서명본 재확인')
 year.signKey=signKey()
 expenses[9].reason='가상 분담액 대조';reconcile();await submit({checked:'대조 완료',balance:'0'})
 check(!settlementBlocks().length,'정산과 지출 독립 확인 '+settlementBlocks().join(' '))
 check(grouped()[6].no==='이체내역서 #01'&&grouped()[8].no==='영수증 #8','이체와 영수증 별도 번호 부여')
 const packet=bundleRows()
 check(packet[0].no==='서명본'&&packet.some(x=>x.no==='교안')&&packet.some(x=>x.no==='도서수령부'),'서명본·거래내역·수령부·등록부·강사자료 연결')
 await rpc('export',{name:'packet',kind:'bundle',rows:packet,year:2026,state:'제출용'})
 year.report.p4='검증용 성과'
 check(reportMarkup().includes('공동 수업안 검토')&&reportMarkup().includes('지도안')&&reportMarkup().includes('교사1')&&!reportMarkup(true).includes('교사1')&&!reportMarkup().includes('000-0000'),'연말 보고서 명단·실시 활동·확정 결과물과 공개 범위')
 const model=[...new DOMParser().parseFromString(reportMarkup(),'text/html').querySelectorAll('h1,h2,p,table')].map(node=>({tag:node.tagName,text:node.textContent,rows:[...(node.rows||[])].map(row=>[...row.cells].map(cell=>cell.textContent))}))
 const image=await rpc('test',{action:'photo'})
 events[0].files=[image];events[0].photo='수업안 나눔 현장'
 check(activityPhotos().length===1&&!reportMarkup(true).includes('나눔 현장'),'행사 사진과 공개 문안 분리')
 await rpc('export',{name:'draft',kind:'word',model,photos:activityPhotos()})
 await rpc('pdf',{name:'내부',body:reportMarkup()})
 check(true,'내부용 PDF와 편집용 DOCX')
 const oldConfirm=window.confirm,oldAlert=window.alert
 try{
  window.confirm=()=>true;window.alert=()=>{}
  await exportPackage(false)
  check(await rpc('test',{action:'archiveCheck',name:group.year+'_연구회_검토용'}),'검토용 ZIP · 원고·정산·증빙·검토 목록')
  const originalReport=clone(year.report)
  year.report.purpose='주제 없는 연구 목적'
  check(reportIssues({...reportContent(),topic:''}).some(t=>t.includes('연구 주제')),'연구 목적만 입력 시 주제 누락 차단')
  year.report.finalTopic='가상 검증 연구'
  check(reportIssues(reportContent()).length===0,'제출 준비 요건 '+reportIssues(reportContent()).join(' / '))
  await exportPackage(true)
  check(await rpc('test',{action:'archiveCheck',name:group.year+'_연구회_제출준비용',state:'final'}),'제출 준비용 ZIP 세 문서 재개봉 · 내부 대조 명단 제외')
  year.report=originalReport
  check(await rpc('preview',image),'이미지 미리보기')
  check(await rpc('preview',packet[0].files[0]),'PDF 미리보기')
 }finally{window.confirm=oldConfirm;window.alert=oldAlert}
 check(await rpc('pdf',{name:'공개 검토',body:reportMarkup(true)}),'공개 PDF')
 await rpc('snapshot')
 const original=year
 root.years['2027']=blank({...group,year:2027});root.active='2027';bind(true);await persist()
 check(!expenses.length&&!members.length,'연도 분리')
 root=await rpc('load');root.active='2026';bind(true);await persist()
 check(members.length===19&&expenses.length===11&&final()===2&&expenses[0].approval==='검증-100'&&!settlementBlocks().length,'SQLite 재로딩')
 const current=clone(root)
 expenses[0].official='정정-101';check(settlementBlocks().some(s=>s.includes('서명본 교체')),'정산 변경 시 이전 서명본 경고');expenses[0].official='관련-1'
 const tied=members[0].id,orderRef=events[0].id
 const reverse=clone(year);reverse.members.reverse();hydrate(reverse,true)
 check(reverse.members[18].id===tied&&reverse.events[0].att[18].actual==='출석'&&reverse.money[0].event===0,'재정렬 후 출석·지출 연결')
 check(bankMatches('2026-04-20\t200,000\t').some(a=>a[4]==='지출0'),'붙여넣은 입출금과 금액·날짜 일치 후보')
 editor('money')
 await submit({mode:'누락 실거래',name:'이미 결제한 구입',amount:3000,date:'2026-11-02',method:'카드',type:moneyTypes[6],exception:'기안서 확인 중'})
 check(paid()===2513000&&settlementBlocks().some(x=>x.includes('누락 실거래')),'누락 실거래 장부 반영과 확정 보류')
 const p=year.items[3]
 for(let n=0;n<2;n++){ordersView();await submit({name:'도서'+n,owner:n,type:moneyTypes[4],state:'주문 확정',price:10000,qty:1,item:p.id})}
 combinedPayment();for(const o of getForm().many.options)o.selected=true
 await submit()
 check(getForm().amount.value==='20000'&&getForm().approval.value==='','복수 주문 단일 결제와 빈 기안')
 await submit({method:'카드',approved:'결재 완료',approvedOn:'2026-10-01',approval:'검증-400',date:'2026-10-15'})
 check(planned()===20000,'주문과 기안 중복 예약 방지')
 expenseEditor(undefined,undefined,{},0);await submit()
 check(orders[0].expense===orders[1].expense&&orders[0].expense!=null&&planned()===0,'주문 일괄 전환 후 예약 해제')
 ordersView();await submit({name:'분할 물품',owner:0,state:'주문 확정',price:15000,qty:2})
 divideOrder(2);await submit({first:11000})
 check(orders[2].amount===11000&&orders[3].amount===19000&&planned()===30000,'주문 분할 단위별 기안 준비')
 root=current;bind(true);await persist()
 check(await rpc('test',{action:'backup'}),'암호화·신규 DB 복원·재실행')
 const preserved=clone(root)
 const bankRows='2026-10-22 20:10:11\t출금\t-3,500\n2026-10-22 20:11:12\t출금\t-3,500'
 bankEntry();await submit({paste:bankRows})
 const multi=getForm().batch
 multi.options[0].selected=true;multi.onchange();$('#allDay').click()
 check(multi.selectedOptions.length===2&&$('#batchTotal').textContent.includes('7,000'),'같은 날 출금 전체 선택 및 합계')
 check(!proposedItem([{name:'시설사용료',code:moneyTypes[5]}],moneyTypes[5],'AI·서비스','AI 이용권'),'세목이 같아도 AI 구입과 시설 사용을 분리')
 await submit({name:'연구용 도서',category:'도서 구입',type:moneyTypes[4],official:'교무-200',review:'분류와 금액 확인'})
 const batch=expenses.slice(-2),g=grouped().find(r=>r.name==='연구용 도서')
 check(g.amount===7000&&g.indices.length===2&&batch.every(r=>!r.approval&&hold(r)),'같은 일자·금액 두 건 분리, 기안 보류와 정산 합계')
 check(matchLedger(readBank(bankRows)).matches.every(r=>r.hit)&&matchLedger(readBank('2026-10-22\t출금\t-3500')).matches[0].ambiguous,'시각 일치와 시각 없는 중복 판정')
 reconcile();$('#useRecent').click()
 check(getForm().bankPaste.value.split('\n').length===2&&$('#matched').textContent.includes('일치 2건'),'한 번 입력한 거래표를 대조에 재사용')
 getForm().checked.selectedIndex=1;getForm().bankPaste.oninput()
 check(getForm().checked.selectedIndex===0,'대조 자료를 바꾸면 확인 상태 해제');end()
 check(paymentCaption(batch[0])!==paymentCaption(batch[1]),'시각으로 같은 날 동일 금액 지출 구분')
 await bindLetters([{...await fake(132),name:'(교무-200 (본문)) 안내.pdf'}]);await submit()
 check(docs.at(-1).links.length===2&&docs.at(-1).exclude&&batch.every(x=>!x.approval),'공문 일괄 연결과 사전기안 분리')
 const pp=await fake(133,59)
 await receiptPages(pp);let conflict=false
 try{await submit({page0:'1-2',page1:'2'})}catch{conflict=true}
 check(conflict&&!docs.some(d=>d.file.hash===pp.hash),'겹치는 PDF 쪽 차단')
 await submit({page0:'1-2',page1:'3'})
 check(docs.filter(d=>d.file.hash===pp.hash).length===2,'모음 PDF에서 다른 범위 재사용')
 const run=reportContent()
 check([1,2,3,4,5,6].every(n=>reportMarkup().includes('<h2>'+n+'.'))&&run.rows.length===1,'서식 3 여섯 항목과 실시 일정')
 await rpc('export',{name:'sections',kind:'bundle',layout:'official',rows:bundleRows(),year:2026,state:'검토용'})
 await rpc('pdf',{name:'activity',body:reportMarkup(false,activityPhotos()),photos:activityPhotos(),includePhotos:true,privateDraft:true})
 check(true,'구분지 합본과 선택 사진 인쇄')
 {
  const event=events.find(e=>e.status==='실시')
  year.paper={activities:[['기간',event.name,'원고 설명','', '']],eventIds:[''],photos:[],posts:[]}
  check(reportContent().unlinked.length===1&&reportContent().rows.length===2,'나중에 생긴 실시 일정과 원고 중복 경고')
  relinkReport();await submit();end()
  check(reportContent().rows.length===1&&year.paper.eventIds[0]===event.id,'원고를 다시 읽지 않고 한 활동으로 연결')
  relinkReport();await submit({ev0:''});end()
  check(!reportContent().unlinked.length&&reportContent().rows.length===2,'동일 제목을 별개 활동으로 명시한 선택 유지')
  const amb={activities:[['',event.name],['',event.name]]}
  check(reportLinks(amb).every(r=>!r.html.includes('value="'+event.id+'" selected')),'중복된 원고 제목 자동 연결 금지')
  year.paper.eventIds=[event.id];event.status='취소'
  check(reportContent().unlinked.length===1&&reportContent().rows.length===1,'연결된 일정 취소 시 원고 행 보존과 확인 요청')
  event.status='실시';delete year.paper
  const letter=docs.find(d=>d.type==='내부공문'&&docNumber(d.file)==='교무-200'),size=docs.length
  letter.links.pop()
  await bindLetters([]);await submit()
  check(docs.length===size&&letter.links.length===2&&letter.exclude&&batch.every(x=>!x.approval),'기존 내부공문 재연결 시 중복과 자동 결재 방지')
  await receiptPages();await submit()
  check(getForm().page0.value==='1-2'&&getForm().page1.value==='3','보관 전표 쪽 범위 재사용')
  await submit()
  check(docs.length===size,'저장된 전표 재확인 후 중복 없음')
  const lines=['강사료','원고료','인쇄비','소모품 구입비'].map((name,i)=>({name,code:i<2?moneyTypes[1]:moneyTypes[6]}))
  check(proposedItem(lines,moneyTypes[1],kinds[4],'강사비 지급')===lines[0]&&proposedItem(lines,moneyTypes[6],kinds[2],'소모품 구입')===lines[3]&&!proposedItem(lines,moneyTypes[1],kinds[4],'연수 비용'),'같은 세목의 운영 항목 구분 및 불명확한 용도 보류')
  const date='2026-12-23',money=(id,index)=>({id,name:id,amount:1234,method:'카드',date,type:moneyTypes[2],settlementRow:{date,sheet:'test',index}})
  expenses.push(money('두번째',1),money('첫번째',0))
  check(grouped().filter(o=>o.date===date&&o.amount===1234).map(o=>o.name).join()==='첫번째,두번째','같은 날 역순 등록해도 서식 4 순서로 출력')
  expenses.splice(-2)
  bankBatch([{kind:'출금',date:event.date,amount:3214,time:'11:01:02'}])
  const f=getForm();f.batch.options[0].selected=true;f.batch.onchange()
  f.event.value=String(events.indexOf(event));f.event.onchange()
  check(val(f,'name').value===event.name,'일정에서 거래표의 지출명 제안')
  f.event.value='-1';f.event.onchange()
  check(!val(f,'name').value&&!f.official.value&&!f.type.value,'일정 연결 해제 시 자동 입력된 근거와 분류 제거')
  end()
  const row=['1',date,'용도',0,0,1234,0,0,0,0,0,1234,'카드','시험-456','']
  const select=(original,amount=1234)=>{
   bankBatch([{kind:'출금',date,amount,time:'22:10:09'}],{original})
   const f=getForm();f.batch.options[0].selected=true;f.batch.onchange()
   return f
  }
  let formTest=select([row])
  check(formTest.refRow.value==='0'&&val(formTest,'name').value==='용도'&&!formTest.review.selectedIndex,'정확한 분류 한 건 제안 후 확인 대기')
  formTest.batch.options[0].selected=false;formTest.batch.onchange()
  check(!val(formTest,'name').value&&!formTest.official.value&&!formTest.item.value,'거래 선택 해제 시 이전 값 제거')
  end()
  check(!select([row,row]).refRow.value&&!select([row],1300).refRow.value,'여러 후보 또는 차액이 있는 행은 직접 선택')
  end()
 }
 // Dashboard projections in this block are discarded before restoring the original fixture.
 {
  const last=expenses.length-1
  const pair=homeLists().approval.filter(r=>r.op==='checkApproval:'+last||r.op==='checkApproval:'+(last-1))
  check(pair.length===2&&pair[0].op!==pair[1].op,'동일 날짜·금액·이름인 두 지출의 기안 별도 유지')
  Object.assign(expenses[last],{included:3000,item:'',reason:''})
  bind();go('home')
  check(homeLists().first.some(r=>r.op==='assignLine:'+last),'세목 추정과 직접 지정한 운영 항목 구분')
  await act('explain:'+last)
  check(document.activeElement.name==='reason'&&val(getForm(),'name').value===expenses[last].name,'해당 지출 차액 사유 칸 펼치기')
  end()
  await act('assignLine:'+last)
  check(document.activeElement.name==='item','세목과 구별하여 운영 항목에 초점')
  end()
  group.budget=null;render()
  check($('[data-summary=budget]').innerText.includes('미정'),'편성 전 예산 미정')
  group.budget=0;render()
  check($('[data-summary=budget] strong').textContent==='0원','예산 0원과 미정 구분')
  homeTab='proof';pick='2026-04-20'
  root.years['2025']=blank({...group,year:2025,start:'2025-03-01',finish:'2025-12-31'})
  root.active='2025';bind(true);render()
  check(homeTab==='first'&&pick==='2025-03-01'&&$('.campus .dt').textContent.includes('2025년'),'지난 운영 연도와 달력·탭 초기화')
  check(!homeLists().approval.length&&!homeLists().proof.length&&homeBankState().text==='입출금 기록 없음','다른 연도 거래 미노출')
 }
 root=preserved;bind(true);await persist()
 check(!recentLedger.has(year),'교체된 데이터에 이전 거래표를 표시하지 않음')
 const actualRoot=clone(root)
 root.years['2028']=blank({...group,year:2028,start:'2028-03-01',finish:'2028-12-31',name:'테스트',chair:'테스트'})
 root.active='2028';bind(true);members.push({role:'회장',name:'테스트'});await persist()
 memberImport({people:Array.from({length:17},(_,i)=>({name:'보드'+i,role:i===0?'회장':i===1?'총무':i>14?'자문':'회원',school:'가상학교'}))})
 check(getForm().useFull.value==='replace','임시 회장 한 명을 실명 명단으로 변경 제안')
 await submit()
 check(members.length===17&&group.chair==='보드0'&&members.filter(a=>a.role==='회장').length===1,'회장·명단 동시 반영')
 events.push({name:'테스트 일정',status:'실시',date:'2028-04-01',att:{0:{actual:'출석'}}})
 await persist()
 memberImport({people:[{name:'기존 외 회장',role:'회장',school:'새학교'}]})
 check(![...getForm().useFull.options].some(o=>o.value==='replace'),'출석이 연결된 명단 교체 방지')
 await submit({useFull:'incoming'})
 check(members[0].role==='회원'&&group.chair==='기존 외 회장'&&events[0].att[0].actual==='출석','회장 변경 시 이전 회원·출석 연결 유지')
 root=actualRoot;bind(true);await persist();go('money')
 check(manyRows().length>=year.items.length&&$('#sheetTotal').textContent===wonDigits(listSum(year.items)),'기존 편성 항목·합계 즉시 표시')
 const line=year.items.findIndex(v=>v.code===moneyTypes[2])
 await act('lineExpense:'+line)
 check(getForm().item.value===year.items[line].id&&getForm().type.value===moneyTypes[2]&&!getForm().approval.value,'행에서 지출 추가·기안번호 별도')
 end()
 const ledgerBefore=clone(root)
 go('transactions');expenseEditor()
 const costForm=getForm()
 fill({party:'입력 시험',unitCost:'1350',quantity:'7'})
 costForm.quantity.dispatchEvent(new Event('input',{bubbles:true}))
 check(+costForm.amount.value===9450,'단가와 수량으로 결제액 계산')
 await submit({name:'단가 시험',date:'2026-10-05',mode:'집행 준비',type:'업무추진비'})
 end();check(!journalRows().some(r=>r.name==='단가 시험'),'집행 준비 건을 장부 집계에서 제외')
 root=await rpc('load');bind(true)
 check(year.preps.some(t=>t.party==='입력 시험'&&t.quantity===7&&t.unitCost===1350),'추가 입력값 SQLite 재실행')
 root=ledgerBefore;bind(true);await persist();go('money')
 const prior=clone(root)
 resetAll();check(getForm().querySelector('[type=submit]').disabled,'초기화 문구 보호')
 let blocked=false;try{await rpc('resetAll',{phrase:'잘못된 문구'})}catch{blocked=true}
 check(blocked&&(await rpc('load')).active===root.active,'초기화 문구 오류 시 DB 보존')
 await act('cancelReset');end()
 check((await rpc('load')).years['2026'].members.length===19,'초기화 취소 시 기존 자료 보존')
 settings();await act('resetAll');getForm().phrase.value='전체 초기화';getForm().phrase.dispatchEvent(new Event('input',{bubbles:true}));await submit()
 check(!year&&root.draft.step===0&&!Object.keys(root.years).length&&(await rpc('load'))===null&&!$('#side').textContent,'모든 연도 초기화 및 첫 설정 복귀')
 root=await rpc('test',{action:'recoverReset',hash:originalFixture.hash});draft=null;end();await upgrade();bind(true)
 check(JSON.stringify(prior)===JSON.stringify(root)&&members.length===19&&year.docs.length>0,'첨부 제거 검증 후 초기화 전 자동 백업으로 전 연도 복원')
 bridge.postMessage({op:'finish',result:steps.join('\n')+'\nPASS',code:0})
}catch(e){bridge.postMessage({op:'finish',result:steps.join('\n')+'\n'+e.stack+' '+e.message,code:1})}
})()
