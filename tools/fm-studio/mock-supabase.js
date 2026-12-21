window.__MOCK = window.__MOCK || {};
(function(){
  const M = window.__MOCK;
  const builds = [
    {id:'air-exciter',kind:'drop',sort:1,title:'Free Air Exciter',summary:'High-shelf air',inspired_by:'The most downloaded plugin on Plugin Gallery',status:'next',session_no:1},
    {id:'warmth-knob',kind:'drop',sort:2,title:'One-Knob Warmth',summary:'Saturation',status:'planned',session_no:2},
    {id:'core-mixer',kind:'core',sort:104,title:'Mixer',summary:'Faders',status:'shipped',session_no:0,hours:3,cost_zar:120,ai_prompts:2}
  ];
  const tables = { fm_studio_builds: builds, fm_studio_projects: [], fm_studio_chains: [{id:'c1',name:'Test Chain',author_name:'Tester',steps:[{plugin:'drive',params:{drive:0.5}}],uses:3}], listening_sessions: M.live ? [{id:'l1'}] : [], bug_reports: [], fm_studio_votes: [], artists: [{artist_name:'Steve'}], fm_studio_sounds: [{id:'s1',name:'My Vox Take',folder:'My Loops',path:'u1/sounds/x.wav',bytes:2000000,duration:4.2}], fm_studio_presets: [] };
  M.log = [];
  function builder(t){
    let rows = tables[t] || [], op='select', payload=null;
    const b = {
      select(){ return b; }, eq(){ return b; }, neq(){ return b; }, in(){ return b; }, order(){ return b; }, limit(){ return b; },
      insert(p){ op='insert'; payload=p; M.log.push(['insert',t,p]); return b; },
      update(p){ op='update'; payload=p; M.log.push(['update',t,p]); return b; },
      upsert(p){ op='upsert'; payload=p; M.log.push(['upsert',t,p]); return b; },
      delete(){ op='delete'; return b; },
      single(){ return Promise.resolve({ data: op==='insert' ? {id:'proj-1'} : (rows[0]||null), error: null }); },
      maybeSingle(){ return Promise.resolve({ data: rows[0]||null, error: null }); },
      then(res, rej){ return Promise.resolve({ data: op==='select'? rows : null, error: null }).then(res, rej); }
    };
    return b;
  }
  const rpcs = {
    fm_studio_my_access: () => M.access,
    fm_studio_vote_counts: () => [{build_id:'air-exciter',title:'Free Air Exciter',votes:4},{build_id:'warmth-knob',title:'One-Knob Warmth',votes:1}],
    fm_studio_budget: () => [{label:'Claude plan',zar_month:400},{label:'Netlify',zar_month:null}],
    platform_host_artist_ids: () => [{artist_id:'a1'}],
    fm_studio_storage_status: () => ({used: 5*1048576, total: 100*1048576, file: 20*1048576}),
    fm_studio_suggested_chains: () => [{id:'x',chain_type:'vocal',name:'Trap Vocal',genre:'Trap',chain_steps:[{order:1,purpose:'Pitch correction',plugin_name:'Melodyne'},{order:2,purpose:'EQ',plugin_name:'Pro-Q',settings_hint:'cut mud'},{order:3,purpose:'Compression'},{order:4,purpose:'Reverb'}]}],
  };
  window.supabase = { createClient: () => ({
    auth: { getSession: async () => ({ data: { session: M.access && M.access.signed_in ? { user: { id: 'u1' } } : null } }) },
    rpc: async (n) => { M.log.push(['rpc', n]); return { data: rpcs[n] ? rpcs[n]() : null, error: null }; },
    from: builder,
    storage: { from: () => ({ upload: async (p) => { M.log.push(['upload', p]); return { error: null }; }, download: async () => ({ error: 'x' }), list: async () => ({ data: [] }), remove: async () => ({}) }) }
  }) };
})();
