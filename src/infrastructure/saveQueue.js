// Fields are JSON values. Keep a single patch alongside the last known server
// values so a reload can distinguish a pending local edit from a new cloud save.
const INTERVAL = 60_000;
const MIN_GAP = 10_000;
const MAX_RETRY = 300_000;
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const fields = (data,keys) => Object.fromEntries(keys.map(k=>[k,data[k]]));

export function createSaveQueue({key, profile, send, storage, active=()=>true}) {
  let base = {...profile};
  let patch = {};
  let sent = null;
  let timer, flight, stopped = false;
  let earliest = 0, retry = INTERVAL;
  const dirty = () => Object.keys(patch).length > 0;
  function persist() {
    try {
      if (!dirty()) storage?.removeItem(key);
      else storage?.setItem(key,JSON.stringify({patch,base:fields(base,Object.keys(patch)),sent}));
    } catch { /* Memory and cloud still work when browser storage is disabled. */ }
  }
  function schedule(delay=INTERVAL) {
    if (stopped || timer || flight || !dirty()) return;
    timer = setTimeout(flush,Math.max(delay,earliest-Date.now()));
    timer.unref?.();
  }
  function stage(data) {
    const edits = {};
    for (const [k,v] of Object.entries(data)) {
      if (equal(v,Object.hasOwn(patch,k)?patch[k]:base[k])) continue;
      edits[k] = v;
    }
    if (!Object.keys(edits).length) return false;
    Object.assign(patch,structuredClone(edits));
    // Reverting an unsent change is free. If a request may already have
    // reached the server, the revert must be delivered too.
    for (const k of Object.keys(edits)) {
      if (!Object.hasOwn(sent??{},k) && equal(patch[k],base[k])) delete patch[k];
    }
    persist();
    if (!dirty()) { clearTimeout(timer); timer=undefined; }
    schedule();
    return true;
  }
  function flush() {
    clearTimeout(timer);
    timer=undefined;
    if (flight) return flight;
    if (stopped || !dirty() || !active()) return;
    if (Date.now()<earliest) { schedule(0); return; }
    earliest=Date.now()+MIN_GAP;
    sent={...patch};
    persist();
    const batch=sent;
    flight=(async()=>{
      try {
        if (await send(structuredClone(batch))===false) throw Error('Sync declined');
        if (stopped || !active()) return;
        Object.assign(base,batch);
        for (const k of Object.keys(batch)) if (equal(patch[k],batch[k])) delete patch[k];
        sent=null;
        retry=INTERVAL;
        persist();
      } catch {
        earliest=Date.now()+retry;
        retry=Math.min(MAX_RETRY,retry*2);
      }
    })().finally(()=>{
      flight=null;
      schedule();
    });
    return flight;
  }

  let pending;
  try { pending=JSON.parse(storage?.getItem(key)); } catch { /* No readable local patch. */ }
  if (pending?.patch && pending.base) {
    const keys=Object.keys(pending.patch);
    const matches=data=>keys.every(k=>equal(base[k],data[k]));
    // An interrupted upload may have completed before the page closed.
    if (!matches(pending.patch) && (matches(pending.base) ||
        (pending.sent && matches({...pending.base,...pending.sent})))) {
      patch=pending.patch;
      sent=pending.sent;
      schedule();
    } else persist();
  }
  return {
    stage, flush,
    read:()=>({...base,...patch}),
    stop(){ stopped=true;clearTimeout(timer); },
  };
}
