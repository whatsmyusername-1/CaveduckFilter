'use strict';
const $=id=>document.getElementById(id);
const R=CDFilter;
let options,tab,view='results',data={},last='',busy=false;
function draw(){
  $('enabled').checked=options.enabled;
  for(const k of ['byCount','byMean','strict']) $(k).checked=options[k];
  for(const k of ['minimum','ceiling']) $(k).value=options[k];
}
async function save(o) {
  try{
    await chrome.storage.local.set({settings:o});
    options=o;last='';draw();updateList();
    $('save').textContent='저장 완료';
    setTimeout(()=>$('save').textContent='조건 저장',1000);
  }catch{$('save').textContent='저장 실패 · 다시 시도';}
}
function updateList(){
  const list=$('list'),allow=view==='except';
  const rows=allow?options.allow.map(who=>({who})):(data.rows||[]).filter(x=>['count','mean','uncertain'].includes(x.state)&&!options.allow.includes(x.who));
  const key=JSON.stringify([view,rows,options.allow.length]);
  if(last===key)return;
  last=key;
  $('except').textContent='항상 표시 ('+options.allow.length+')';
  $('results').setAttribute('aria-pressed',String(!allow));$('except').setAttribute('aria-pressed',String(allow));
  list.replaceChildren();
  if(!rows.length)list.textContent=allow?'예외로 지정한 제작자가 없습니다.':'현재 숨긴 제작자가 없습니다.';
  for(const row of rows) {
    const entry=document.createElement('div'),desc=document.createElement('div'),name=document.createElement('b'),button=document.createElement('button');
    entry.className='entry';name.textContent='@'+row.who;desc.append(name);
    if(!allow)desc.append(row.state==='count'?'24시간 내 신작 '+row.n+'개':row.state==='mean'?'공개작 '+row.total+'개 · 평균 '+(row.sum/row.total).toLocaleString('ko-KR',{maximumFractionDigits:2})+'회':'판정 자료 부족');
    button.textContent=allow?'예외 해제':'항상 표시';
    button.onclick=()=>save({...options,allow:allow?options.allow.filter(w=>w!==row.who):[...options.allow,row.who]});
    entry.append(desc,button);list.append(entry);
  }
}
async function poll(type='status'){
  if(busy)return;
  busy=true;
  try{data=await chrome.tabs.sendMessage(tab,{type})||{};}catch{data={};}
  busy=false;
  const on=options.enabled&&(options.byCount||options.byMean);
  $('reload').hidden=!(on && data.active);
  $('stats').textContent=!on?'필터 꺼짐':!data.active?'신작 탭 대기 중':data.pause?'원본을 보고 있습니다':data.total==null?'카드를 기다리고 있습니다':'신작 '+data.total+'개 중 '+data.hidden+'개 숨김';
  const notes=[];
  if(!on)notes.push('조건과 상단 스위치를 켜면 적용됩니다.');
  else if(!data.active)notes.push('케이브덕 신작 탭에서 확인하세요. 설치 직후에는 페이지를 새로고침하세요.');
  else if(data.pause)notes.push('페이지 오른쪽 아래에서 필터를 다시 켤 수 있습니다.');
  else{
    if(data.waiting)notes.push('확인 중 '+data.waiting+'개');
    if(data.unknown)notes.push('미확인 '+data.unknown+'개');
    if(data.stopped)notes.push('조회 중단 · 잠시 후 다시 시도하세요.');
    else if(data.feed==='partial')notes.push('24시간 목록 일부만 확인됨');
    else if(!notes.length)notes.push('현재 열람 가능한 공개작 기준');
  }
  $('hint').textContent=notes.join(' · ');updateList();
}
(async()=>{
  options=R.settings((await chrome.storage.local.get('settings')).settings);
  tab=(await chrome.tabs.query({active:true,currentWindow:true}))[0]?.id;
  draw();
  $('rules').onsubmit=e=>{
    e.preventDefault();
    const o={...options};
    for(const k of ['byMean','byCount','strict'])o[k]=$(k).checked;
    for(const k of ['minimum','ceiling'])o[k]=Number($(k).value);
    save(R.settings(o));
  };
  $('enabled').onchange=()=>save({...options,enabled:$('enabled').checked});
  $('reset').onclick=()=>save({...R.defaults,allow:options.allow});
  $('reload').onclick=()=>poll('refresh');
  for(const k of ['results','except'])$(k).onclick=()=>{view=k;updateList();};
  poll();setInterval(()=>poll(),850);
})();
