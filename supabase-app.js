/* 野球局 Supabase data adapter. Requires supabase-config.js and the SQL schema. */
(() => {
  const sb = window.supabase?.createClient(window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.publishableKey);
  if (!sb) return;
  const gamesEl = document.querySelector('#games');
  const toast = (message) => { const el=document.querySelector('#toast'); el.textContent=message; el.style.display='block'; setTimeout(()=>el.style.display='none',2600); };
  const courtName = (court) => `北邮沙河校区 · ${court}`;
  let remoteGames = [];
  let currentUser = null;
  const authButton = document.createElement('button');
  authButton.className='btn'; authButton.style.marginRight='12px';
  document.querySelector('.topright').prepend(authButton);

  async function loadGames() {
    const {data: rows,error} = await sb.from('games').select('id,title,starts_at,court,max_players,status,registrations(player_id,profiles(nickname))').neq('status','cancelled').gte('starts_at',new Date(Date.now()-3600000).toISOString()).order('starts_at');
    if(error) { toast('云端球局读取失败：请确认已在 Supabase 执行数据库脚本'); return; }
    remoteGames = (rows||[]).map(g=>({id:g.id,time:new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai'}).format(new Date(g.starts_at)),level:'约球中',type:'室外',name:g.title,place:courtName(g.court),dist:'校内',players:g.registrations?.length||0,total:g.max_players,people:(g.registrations||[]).slice(0,4).map(x=>x.profiles?.nickname||'球友')}));
    window.draw('all');
  }
  window.draw = function(filter='all') {
    const visible=remoteGames.filter(g=>filter==='all'||g.type===filter||g.level===filter);
    gamesEl.innerHTML=visible.length?'':'<div class="game" style="grid-column:1/-1;color:var(--muted)">暂时还没有约球，发起第一场吧。</div>';
    visible.forEach(g=>gamesEl.insertAdjacentHTML('beforeend',`<article class="game"><div class="gamebar"><span>${g.time}</span><span class="badge">${g.level}</span></div><h3>${g.name}</h3><div class="place">⌖ ${g.place}</div><div class="details"><span class="detail">◉ 室外</span><span class="detail">♧ 校园野球</span></div><div class="roster"><div class="faces">${g.people.slice(0,4).map(p=>`<span class="face">${String(p).slice(0,1)}</span>`).join('')}<span class="slots"><strong>${Math.max(0,g.total-g.players)}</strong> 个空位</span></div><button class="join" data-id="${g.id}" ${g.players>=g.total?'disabled':''}>${g.players>=g.total?'已满员':'加入球局 →'}</button></div></article>`));
    gamesEl.querySelectorAll('.join:not(:disabled)').forEach(button=>button.onclick=async()=>{if(!currentUser)return toast('先点右上角登录，再报名球局');const {error}=await sb.rpc('join_game',{p_game_id:button.dataset.id,p_position:null});if(error)toast(error.message.includes('已满')?'球局已满':error.message);else{toast('报名成功');await loadGames();}});
  };
  async function ensureProfile() {
    const nickname=currentUser.user_metadata?.nickname||currentUser.email?.split('@')[0]||'球友';
    const {error}=await sb.from('profiles').upsert({id:currentUser.id,nickname},{onConflict:'id'});
    if(error) throw error;
  }
  async function refreshAuth() {
    const {data}=await sb.auth.getUser(); currentUser=data.user;
    authButton.textContent=currentUser?`退出 · ${(currentUser.user_metadata?.nickname||currentUser.email||'球友').slice(0,12)}`:'邮箱登录';
  }
  authButton.onclick=async()=>{
    if(currentUser){await sb.auth.signOut();await refreshAuth();return toast('已退出登录');}
    const email=prompt('输入邮箱接收 Supabase 登录链接：'); if(!email)return;
    const nickname=prompt('设置球友昵称：')||'球友';
    const {error}=await sb.auth.signInWithOtp({email,options:{data:{nickname}}});
    if(error)toast(error.message);else toast('登录链接已发送，请查收邮箱');
  };
  document.querySelector('#publish').onclick=async()=>{
    if(!currentUser)return toast('先点右上角登录，再发起约球');
    const title=document.querySelector('#name').value.trim(); if(title.length<2)return toast('球局名称至少 2 个字');
    try{await ensureProfile();}catch(e){return toast('个人资料初始化失败：'+e.message);}
    const timeText=document.querySelector('#time').value;
    const base=new Date(); if(timeText.includes('明天'))base.setDate(base.getDate()+1);
    const match=timeText.match(/(\d{1,2}):(\d{2})/); if(!match)return toast('请选择有效时间');
    base.setHours(Number(match[1]),Number(match[2]),0,0);
    const {data:game,error}=await sb.from('games').insert({host_id:currentUser.id,title,starts_at:base.toISOString(),court:document.querySelector('#type').value,max_players:Number.parseInt(document.querySelector('#need').value)+1}).select('id').single();
    if(error)return toast('创建失败：'+error.message);
    const {error:joinError}=await sb.rpc('join_game',{p_game_id:game.id,p_position:null});
    if(joinError)toast('球局创建成功，但主办人报名失败：'+joinError.message);else toast('球局已发布');
    document.querySelector('#back').style.display='none'; await loadGames();
  };
  sb.auth.onAuthStateChange(async(_event,session)=>{currentUser=session?.user||null;authButton.textContent=currentUser?'退出登录':'邮箱登录';if(currentUser){try{await ensureProfile();}catch(e){console.warn(e);}}});
  refreshAuth().then(loadGames).catch(e=>toast('连接 Supabase 失败：'+e.message));
})();
