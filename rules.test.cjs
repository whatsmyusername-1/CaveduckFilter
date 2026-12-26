'use strict';
const R = require('./rules.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const now=Date.parse('2026-12-26T03:00:00Z'), DAY=86400000;
const work=(n,m=0,elapsed=n)=>({creator:'a',visibility:1,messages:m,public_at:new Date(now-elapsed).toISOString(),uuid:'00000000-0000-0000-0000-'+String(n).padStart(12,'0')});
const decide=(n,p,s={},feed='ok')=>R.decision(R.settings(s),'a',n,feed,p);
test('4개 이상과 평균 200 이하를 각각 적용',()=>{
  assert.equal(decide(4,{low:false}),'count');
  assert.equal(decide(3,{low:false}),'show');
  assert.equal(decide(1,{low:true}),'mean');
  assert.equal(decide(4,null,{},'loading'),'count');
  assert.equal(decide(3,{low:true},{},'partial'),'mean');
});
test('24시간 경계, 미래 시각, 작품 중복, 페이지 연결',async()=>{
 const p=await R.scan(c=>c==='start'?{items:[work(0,0,-1),work(1),work(2)],hasNext:true,nextCursor:'b'}:{items:[work(2),work(3),work(4,0,DAY),work(5,0,DAY+1)]},now);
 assert.equal(p.complete,true);
 assert.equal(R.tally(p.works,now).get('a'),4);
 assert.equal(R.tally(p.works,now+1).get('a'),3);
});
test('페이지 전체 합계와 0회 포함, 평균값 반올림 금지',async()=>{
 for(const n of [400,401]){
 const r=await R.profile(i=>({items:[work(i,i?n:0)],total:2}),200,'a');
 assert.equal(r.low,n===400);assert.equal(r.sum,n);
 }
});
test('공개작 1개도 적용',async()=>{
 const r=await R.profile(()=>({items:[work(1,200)],total:1}),200,'a');
 assert.equal(r.low,true);
});
test('누락, 중복, 빈 목록은 미확인',async()=>{
 for(const data of [{items:[],total:0},{items:[work(1)],total:2},{items:[work(1,null)],total:1},{items:[work(1),work(1)],total:2}]){
 assert.equal((await R.profile(()=>data,200,'a')).unknown,true);
 }
 assert.equal(decide(0,{unknown:true}),'unknown');
 assert.equal(decide(0,{unknown:true},{strict:true}),'uncertain');
});
test('이미 평균 초과가 확정되면 다음 페이지 생략',async()=>{
 let calls=0;
 const p=await R.profile(()=>{calls++;return {items:[work(1,401)],total:2}},200,'a');
 assert.equal(calls,1);assert.equal(p.low,false);
});
test('조회 실패와 항상 표시 예외',async()=>{
 const p=await R.scan(()=>({items:[work(1)],nextCursor:'start',hasNext:true}),now);
 assert.equal(p.complete,false);
 assert.equal(decide(1,{low:false},{},'partial'),'unknown');
 assert.equal(decide(7,{low:true},{allow:['a']}),'show');
 assert.equal(decide(7,{low:true},{enabled:false}),'show');
 assert.equal(decide(7,{low:false},{byCount:false}),'show');
});
