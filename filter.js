(() => {
  'use strict';
  const R=CDFilter, ORIGIN='https://caveduck.io';
  const recentPath='/api/character/recently-released', publicPath='/api/character/public';
  const home=()=>/^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/?)?$/i.test(location.pathname);
  function active() {
    if (!home()) return false;
    const q=new URLSearchParams(location.search);
    if (q.get('content')==='worldScenario') return false;
    const pressed=Array.from(document.querySelectorAll('main button[aria-pressed="true"]'),b=>b.textContent.trim());
    if (pressed.some(t=>['세계관','World Scenario','ワールドシナリオ'].includes(t))) return false;
    if (pressed.some(t=>['신작','Recent','新作'].includes(t))) return true;
    return q.get('tab')==='recent' && !pressed.some(t=>['추천','급상승','인기','Featured','Trending','Popular','おすすめ','急上昇','人気'].includes(t));
  }
  const mark=on=>document.documentElement?.toggleAttribute('data-cdf',on);
  if (active()) mark(true);
  let config,run,queued=false,bar,pause=false,summary={},cooldown=0,nextTime=0,ready=false;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const age=()=>Date.now();
  const locale=()=>location.pathname.split('/')[1]||document.documentElement.lang||'ko';
  const initialPath=location.pathname+location.search;
  // Read only the initial public character list, as plain JSON. Never execute site text.
  function initialFeed() {
    if (location.pathname+location.search!==initialPath || new URLSearchParams(location.search).get('tab')!=='recent') return;
    const parts=[];
    for (const script of document.scripts) {
      const t=script.textContent.trim();
      if(!t.startsWith('self.__next_f.push([1,')) continue;
      try { parts.push(JSON.parse(t.slice(t.indexOf('['),t.lastIndexOf(']')+1))[1]); } catch {}
    }
    for (const line of parts.join('').split('\n')) {
      if(!line.includes('"queryKey":["recently-released"')) continue;
      try {
        const v=JSON.parse(line.slice(line.indexOf('["$"')));
        const q=v[3].state.queries.find(x=>x.queryKey?.[0]==='recently-released');
        const k=q.queryKey,first=q.state.data.pages[0];
        if(k[2]!=='cursor' || !Array.isArray(first.items)) continue;
        return {first,stamp:q.state.dataUpdatedAt,params:params(k[3]===true,k[5],k[6],k[7])};
      } catch {}
    }
  }
  function params(adult,lang,audience,range) {
    const p=new URLSearchParams({responseSchema:'origin-lang-reco-receipt-v1'});
    if(audience && audience!=='$undefined') p.set('audience',audience);
    p.set('cursor','start');p.set('showNsfw',String(adult===true));p.set('locale',lang||locale());
    if (range && range!=='$undefined') p.set('display_range',range);
    return p;
  }
  let hydrated, native;
  const own=new Set();
  function observeEntry(e) {
    if (!home() || e.initiatorType!=='fetch' || own.delete(e.name)) return;
    const url=new URL(e.name);
    if (url.origin!==ORIGIN || !(url.pathname===recentPath || (url.pathname===publicPath && url.searchParams.get('view')==='recent'))) return;
    const q=url.searchParams;
    if (q.has('locale') && q.get('locale')!==locale()) return;
    const p=params(q.get('showNsfw')==='true',locale(),q.get('audience'),q.get('display_range'));
    if (native?.toString()===p.toString()) return;
    native=p;
    if (run && p.toString()!==run.params.toString()) { stop(); schedule(); }
  }
  // Only look at the locale and filter options from recent-list resource URLs.
  const observer=new PerformanceObserver(list=>list.getEntries().forEach(observeEntry));
  observer.observe({type:'resource',buffered:true});
  async function get(r,path,query) {
    if (!path.startsWith('/api/character/')) throw Error('path');
    const start=Math.max(age(),nextTime);
    nextTime=start+500;
    if(start>age()) await delay(start-age());
    if(r!==run || cooldown>age() || r.stopped) throw Error('paused');
    const address=ORIGIN+path+'?'+query;
    if(path===recentPath) own.add(address);
    const res=await fetch(address,{method:'GET',credentials:'same-origin',mode:'same-origin',
      redirect:'error',referrerPolicy:'same-origin',signal:AbortSignal.any([r.controller.signal,AbortSignal.timeout(10000)])});
    if (!res.ok) {
      if ([401,403,429].includes(res.status)) {
        cooldown=age()+Math.max(60,Number(res.headers.get('Retry-After'))||0)*1000;
        r.stopped=true;
      }
      throw Error('http');
    }
    return res.json();
  }
  async function scan(r,first) {
    r.feed='loading';
    try {
      const result=await R.scan(cursor=>{
        if(cursor==='start' && first) return first;
        const p=new URLSearchParams(r.params);
        p.set('cursor',cursor);
        return get(r,recentPath,p);
      },age(),works=>{r.works=works;schedule();});
      r.feed=result.complete?'ok':'partial';
    } catch { r.feed='partial'; }
    schedule();
  }
  function start() {
    const p=native||hydrated?.params||params(false,locale(),'all_audience',locale()==='ko'?'recommended':'all-languages');
    const r=run={params:p,controller:new AbortController(),started:age(),feed:'ok',works:new Map(),
      profiles:new Map(),busy:new Set(),stopped:false,failures:0};
    const first=hydrated && age()-hydrated.stamp<120000 && p.toString()===hydrated.params.toString()?hydrated.first:null;
    hydrated=null;
    if(config.byCount) scan(r,first);
  }
  async function check(r,who) {
    r.busy.add(who);
    try {
      const value=await R.profile(page=>{
        const p=new URLSearchParams({page,pageSize:15,nsfw:r.params.get('showNsfw'),pinnedFirst:false,locale:locale()});
        return get(r,'/api/character/created-by/'+encodeURIComponent(who),p);
      },config.ceiling,who);
      r.profiles.set(who,value);
      r.failures=0;
    } catch {
      r.profiles.set(who,{unknown:true});
      if(++r.failures>=3) r.stopped=true;
    } finally {r.busy.delete(who);schedule();}
  }
  function stop() {
    run?.controller.abort();run=null;
    mark(false);
    document.querySelectorAll('[data-cdf-card]').forEach(e=>e.removeAttribute('data-cdf-card'));
    bar?.remove();bar=null;summary={};
  }
  function status(label) {
    if (!bar) {
      bar=document.createElement('div');
      const root=bar.attachShadow({mode:'closed'});
      const style=document.createElement('style');
      style.textContent=':host{all:initial;position:fixed;right:16px;bottom:20px;z-index:2147483600;font:12px system-ui,sans-serif;color:white}div{display:flex;align-items:center;gap:11px;padding:7px 8px 7px 14px;background:#172a31;border:1px solid #50656b;border-radius:24px;box-shadow:0 4px 16px #0002}button{cursor:pointer;font:bold 12px system-ui;border:0;background:#baf4d9;color:#113a32;border-radius:18px;padding:6px 11px}button:hover{background:white}@media(max-width:760px){:host{bottom:80px;right:8px}}';
      const box=document.createElement('div'),text=document.createElement('span'),button=document.createElement('button');
      button.onclick=()=>{pause=!pause;schedule();};
      box.append(text,button);root.append(style,box);
      bar.update=(value)=>{text.textContent=value;button.textContent=pause?'필터 적용':'원본 보기';};
    }
    if(!bar.isConnected) document.body.append(bar);
    bar.update(label);
  }
  function collect() {
    const cards=[];
    for(const a of document.querySelectorAll('main section .grid a[href*="/characters/"]')) {
      const key=R.id(new URL(a.href).pathname.split('/characters/')[1]?.split('/')[0]);
      if(a.origin!==ORIGIN || a.closest('dialog,[role=dialog]')) continue;
      const grid=a.closest('.grid');
      let el=a;
      while(el.parentElement && el.parentElement!==grid) el=el.parentElement;
      if(el!==a && el.querySelectorAll('a[href*="/characters/"]').length!==1) continue;
      const tag=a.querySelector('.text-creator[title],span[title][class*="semantic-name"]');
      const who=R.slug(tag?.title)||R.slug(Array.from(a.querySelectorAll('span[title]')).find(n=>n.textContent.trim()==='@'+n.title)?.title);
      cards.push({el,who,key});
    }
    return cards;
  }
  function render() {
    queued=false;
    if(!config){mark(active());return;}
    if(!active() || !config.enabled || (!config.byCount && !config.byMean)) {
      if(!active()) pause=false;
      if(run || bar) stop();
      mark(false);return;
    }
    mark(!pause);
    if(!ready || !document.body) return;
    if(pause) {status('신작 필터 일시 정지');return;}
    const cards=collect();
    if(!cards.length && !run) {mark(false);return;}
    if(!run) start();
    const r=run,counts=R.tally(r.works,age()),rows=new Map();
    let hidden=0,waiting=0,unknown=0;
    for(const {el,who:label,key} of cards) {
      const listed=r.works.get(key)?.who;
      const who=listed && label && label!==listed ? '' : label;
      const n=counts.get(who)||0;
      if (r.stopped && !r.profiles.has(who) && !r.busy.has(who)) r.profiles.set(who,{unknown:true});
      const p=r.profiles.get(who);
      const state=R.decision(config,who,n,r.feed,p);
      if(el.getAttribute('data-cdf-card')!==state) el.setAttribute('data-cdf-card',state);
      if(['count','mean','uncertain'].includes(state)) hidden++;
      if(state==='wait') waiting++;
      if(['unknown','uncertain'].includes(state)) unknown++;
      if(who && !rows.has(who)) rows.set(who,{who,n,state,total:p?.total,sum:p?.sum});
      if(state==='wait' && config.byMean && who && !p && !r.busy.has(who) && r.busy.size<2 && !document.hidden && age()>=cooldown) check(r,who);
      if(age()<cooldown) r.stopped=true;
    }
    summary={total:cards.length,hidden,waiting,unknown,feed:r.feed,rows:[...rows.values()],stopped:r.stopped};
    status('신작 '+cards.length+' · 숨김 '+hidden+(waiting?' · 확인 중 '+waiting:'')+(unknown?' · 미확인 '+unknown:''));
  }
  function schedule(){
    if(!queued){queued=true;queueMicrotask(()=>{try{render();}catch{config=R.settings({enabled:false});stop();}});}
  }
  const changes=new MutationObserver(()=>{if(home()||run||bar)schedule();});
  changes.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-pressed','href','title']});
  addEventListener('popstate',schedule);
  document.addEventListener('visibilitychange',schedule);
  function init(){
    if(ready)return;
    hydrated=initialFeed();ready=true;schedule();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  chrome.storage.local.get('settings').then(v=>{config=R.settings(v.settings);schedule();}).catch(()=>{config=R.settings({enabled:false});stop();});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local'||!changes.settings)return;
    const prev=config;
    config=R.settings(changes.settings.newValue);pause=false;
    if(prev?.ceiling!==config.ceiling || prev?.byCount!==config.byCount || prev?.byMean!==config.byMean || !config.enabled)stop();
    schedule();
  });
  chrome.runtime.onMessage.addListener((m,_sender,reply)=>{
    if(m?.type==='refresh'){stop();pause=false;schedule();}
    if(m?.type==='status'||m?.type==='refresh') reply({...summary,active:active(),pause});
  });
  setInterval(()=>{
    if(document.hidden)return;
    if(!chrome.runtime?.id){changes.disconnect();observer.disconnect();stop();return;}
    if(run && !pause && age()-run.started>600000 && cooldown<=age() && !run.busy.size && !run.stopped && !summary.waiting)stop();
    if (run || bar || active()) schedule();
  },2500);
})();
