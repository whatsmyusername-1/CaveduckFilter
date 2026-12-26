'use strict';
const CDFilter = (() => {
  const defaults = Object.freeze({enabled:true, byCount:true, byMean:true, minimum:4, ceiling:200, strict:false, allow:[]});
  const id = value => typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value) ? value.toLowerCase() : '';
  const slug = value => typeof value === 'string' && /^[\p{L}\p{M}\p{N}_.-]{1,100}$/u.test(value) && !/^\.+$/.test(value) ? value : '';
  const natural = n => Number.isSafeInteger(n) && n>=0;
  function settings(raw={}) {
    const o={...defaults};
    for (const k of ['enabled','byCount','byMean','strict']) if (typeof raw?.[k]==='boolean') o[k]=raw[k];
    if (natural(raw?.minimum) && raw.minimum>=1 && raw.minimum<=999) o.minimum=raw.minimum;
    if (natural(raw?.ceiling) && raw.ceiling<=1e8) o.ceiling=raw.ceiling;
    if (Array.isArray(raw?.allow)) o.allow=[...new Set(raw.allow.map(slug).filter(Boolean))];
    return o;
  }
  // public_at in the recent feed is the listing time. Never use the profile's timestamp here.
  async function scan(load, now, changed=()=>{}) {
    const works=new Map(), cursors=new Set();
    let cursor='start', previous=Infinity, reliable=true;
    const since=now-86400000;
    for (let page=0;page<18;page++) {
      if (cursors.has(cursor)) break;
      cursors.add(cursor);
      const data=await load(cursor);
      if (!Array.isArray(data?.items)) break;
      let past=false;
      for (const x of data.items) {
        const key=id(x?.uuid), who=slug(x?.creator);
        const at=typeof x?.public_at==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(x.public_at) ? Date.parse(x.public_at) : NaN;
        if (!key || !Number.isFinite(at)) { reliable=false; continue; }
        if (at>previous && !works.has(key)) reliable=false;
        previous=Math.min(at,previous);
        if (at<since) { past=true; continue; }
        if (!who || at>now || x.visibility!==1 || x.is_draft || x.is_block || x.show_owner===0) continue;
        if (works.has(key) && works.get(key).who!==who) throw Error('conflict');
        works.set(key,{who,at});
      }
      changed(works);
      if (past || data.hasNext===false) return {works,complete:reliable};
      if (!data.items.length || typeof data.nextCursor!=='string' || !data.nextCursor || data.nextCursor.length>512) break;
      cursor=data.nextCursor;
    }
    return {works,complete:false};
  }
  function tally(works,now) {
    const counts=new Map();
    for(const {who,at} of works.values()) if (at>=now-86400000 && at<=now) counts.set(who,(counts.get(who)||0)+1);
    return counts;
  }
  // An early "above" is conclusive even if every remaining message count were zero.
  async function profile(load,ceiling,who) {
    const seen=new Set();
    let total,sum=0;
    for(let page=0;page<40;page++) {
      const data=await load(page);
      total??=data?.total;
      if (!natural(total) || total===0 || total!==data?.total || !Array.isArray(data.items) || !data.items.length) break;
      for(const item of data.items) {
        const key=id(item?.uuid);
        if (!key || seen.has(key) || item.visibility!==1 || item.is_draft || item.is_block ||
            (item.creator!=null && item.creator!==who) || !natural(item.messages)) return {unknown:true};
        seen.add(key);
        sum+=item.messages;
      }
      if (seen.size>total || !natural(sum) || !natural(ceiling*total)) break;
      if (seen.size===total) return {total,sum,low:sum<=ceiling*total};
      if (sum>ceiling*total) return {total,above:true,low:false};
    }
    return {unknown:true};
  }
  function decision(s, who, n, feed, profile) {
    if (!s.enabled || (!s.byMean && !s.byCount) || s.allow.includes(who)) return 'show';
    if (!who) return s.strict?'uncertain':'unknown';
    if (s.byCount && n>=s.minimum) return 'count';
    if (s.byMean && profile?.low) return 'mean';
    if ((s.byCount && feed==='loading') || (s.byMean && !profile)) return 'wait';
    if ((s.byCount && feed!=='ok') || (s.byMean && profile?.unknown)) return s.strict?'uncertain':'unknown';
    return 'show';
  }
  return {settings,defaults,id,slug,scan,tally,profile,decision};
})();
if (typeof module !== 'undefined') module.exports=CDFilter;
