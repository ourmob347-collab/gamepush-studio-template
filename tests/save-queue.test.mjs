import test from 'node:test';
import assert from 'node:assert/strict';
import {createSaveQueue} from '../src/infrastructure/saveQueue.js';

function setup(t,send,profile={}) {
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1000});
  const map=new Map();
  const storage={
    getItem:k=>map.get(k),
    setItem:(k,v)=>map.set(k,v),
    removeItem:k=>map.delete(k),
  };
  const make=(data=profile)=>createSaveQueue({key:'p',profile:data,send,storage});
  return {make,storage,map};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('Continuous actions coalesce without postponing the deadline. Idle sessions stay silent',async t=>{
  const calls=[];
  const {make,map}=setup(t,d=>calls.push(d),{muted:false});
  const q=make();
  const run={hp:100};
  for(let n=0;n<60;n++){
    run.hp--;
    q.stage({run,muted:false});
    assert.equal(calls.length,0);
    t.mock.timers.tick(1000);
  }
  run.hp=0;
  await settle();
  assert.deepEqual(calls,[{run:{hp:40}}]);
  assert.equal(map.size,0);
  q.stage({run:{hp:40}});
  q.stage({muted:true});q.stage({muted:false});
  t.mock.timers.tick(300_000);
  assert.equal(calls.length,1);
});

test('Slow sync never overlaps. Pending edits survive a reload even if the previous sync landed',async t=>{
  const calls=[];
  let finish;
  const {make}=setup(t,d=>{calls.push(d);return new Promise(r=>{finish=r;});},{best:1});
  const q=make();
  q.stage({best:2});
  const sent=q.flush();
  q.stage({best:3});
  q.stage({lang:'ru'});
  t.mock.timers.tick(120_000);
  q.flush();
  assert.deepEqual(calls,[{best:2}]);
  q.stop();
  finish(true);
  await sent;
  const next=make({best:2});
  assert.deepEqual(next.read(),{best:3,lang:'ru'});
  const last=next.flush();
  finish(true);
  await last;
  assert.deepEqual(calls.at(-1),{best:3,lang:'ru'});
});

test('Retry only the latest state after errors, even when the SDK returns false',async t=>{
  const calls=[];
  const {make,map}=setup(t,d=>{
    calls.push(d);
    if(calls.length===1)throw Error('offline');
    return calls.length>2;
  });
  const q=make();
  q.stage({n:1});
  await q.flush();
  q.stage({n:2});
  await q.flush();
  assert.equal(calls.length,1);
  t.mock.timers.tick(60_000);
  await settle();
  q.stage({n:3});
  t.mock.timers.tick(119_999);
  assert.equal(calls.length,2);
  t.mock.timers.tick(1);
  await settle();
  assert.deepEqual(calls,[{n:1},{n:2},{n:3}]);
  assert.equal(map.size,0);
});

test('Conflicting remote progress takes precedence over a stale pending session',async t=>{
  const {make}=setup(t,()=>assert.fail('stale upload'),{run:1});
  const q=make();
  q.stage({run:2});
  q.stop();
  const next=make({run:9});
  assert.equal(next.read().run,9);
  await next.flush();
});

test('Adapter checkpoints immediately, recovers on reload and flushes once on hide', async t=>{
  const {storage,map}=setup(t);
  const win=new EventTarget(), doc=new EventTarget(), calls=[];
  const player={id:123,data:{best:1},set(d){calls.push(d);},async sync(){calls.push('sync');}};
  win.gamePush={player};
  for(const [k,v] of Object.entries({window:win,document:doc,localStorage:storage})){
    Object.defineProperty(globalThis,k,{configurable:true,value:v});
    t.after(()=>{delete globalThis[k];});
  }
  const {GamePush:sdk,setStorageKey}=await import('../src/infrastructure/gamepush.js?batch');
  setStorageKey('game');
  await sdk.init();
  for(let n=2;n<=100;n++)await sdk.save({best:n});
  assert.equal(JSON.parse(storage.getItem('game.save.fallback')).best,100);
  assert.equal(calls.length,0);
  player.id=456;
  await sdk.init();
  assert.deepEqual(await sdk.load(),{best:1});
  player.id=123;
  await sdk.init();
  assert.deepEqual(await sdk.load(),{best:100});
  doc.hidden=true;
  doc.dispatchEvent(new Event('visibilitychange'));
  win.dispatchEvent(new Event('pagehide'));
  await settle();
  assert.deepEqual(calls,[{best:100},'sync']);
  assert.equal(map.has('game.save.pending.id-123'),false);
  delete win.gamePush;
  Object.defineProperty(globalThis,'location',{configurable:true,value:{search:'?mock=1'}});
  t.after(()=>delete globalThis.location);
  await sdk.init();
  assert.deepEqual(await sdk.load(),{best:100});
});

test('An edit while syncing is not acknowledged by an older response',async t=>{
  const calls=[];
  let finish;
  const {make,map}=setup(t,d=>{calls.push(d);return new Promise(r=>{finish=r;});},{run:1});
  const q=make();
  q.stage({run:2});
  const first=q.flush();
  q.stage({run:1});
  finish(true);
  await first;
  assert.equal(map.size,1);
  assert.deepEqual(q.read(),{run:1});
  t.mock.timers.tick(60_000);
  assert.deepEqual(calls,[{run:2},{run:1}]);
  finish(true);
  await settle();
  assert.equal(map.size,0);
});
