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

  const authStyles=document.createElement('style');
  authStyles.textContent='.auth-shade{position:fixed;inset:0;background:#08100dcc;display:grid;place-items:center;z-index:20;padding:18px}.auth-card{width:min(420px,100%);background:var(--panel,#182630);color:var(--ink,#eef2e8);border:1px solid var(--line,#34454b);padding:24px;box-shadow:0 20px 70px #0006}.auth-card h2{margin:0 0 8px}.auth-card p{color:var(--muted,#9eaca6);font-size:14px;line-height:1.5}.auth-card label{display:grid;gap:7px;margin:18px 0;color:var(--muted,#9eaca6);font-size:13px}.auth-card input{width:100%;padding:12px;background:#101820;border:1px solid var(--line,#34454b);color:var(--ink,#eef2e8);font:inherit}.auth-actions{display:flex;gap:9px;justify-content:flex-end;margin-top:18px}.auth-actions button{padding:11px 15px}.auth-error{color:#ff805c!important;min-height:1.3em}.auth-close{float:right;border:0;background:transparent;color:inherit;font-size:22px;cursor:pointer}';
  document.head.append(authStyles);
  let authShade=null;
  function closeAuth(){authShade?.remove();authShade=null;}
  function showAuthStep(step,email='',nickname=''){
    closeAuth();
    authShade=document.createElement('div');authShade.className='auth-shade';
    authShade.innerHTML=step==='email'?`<section class="auth-card" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button class="auth-close" aria-label="关闭">×</button><h2 id="auth-title">邮箱登录</h2><p>输入邮箱，我们会发送 6 位验证码。无需打开邮件链接。</p><label>邮箱<input id="auth-email" type="email" autocomplete="email" placeholder="name@example.com" required></label><label>球友昵称<input id="auth-nickname" maxlength="24" autocomplete="nickname" placeholder="怎么称呼你"></label><p class="auth-error" aria-live="polite"></p><div class="auth-actions"><button class="btn" data-cancel>取消</button><button class="btn primary" data-send>发送验证码</button></div></section>`:`<section class="auth-card" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button class="auth-close" aria-label="关闭">×</button><h2 id="auth-title">输入邮箱验证码</h2><p>验证码已发送到 <b>${email.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</b>。请查看收件箱或垃圾邮件。</p><label>6 位验证码<input id="auth-token" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="123456" required></label><p class="auth-error" aria-live="polite"></p><div class="auth-actions"><button class="btn" data-back>返回</button><button class="btn primary" data-verify>验证并登录</button></div></section>`;
    document.body.append(authShade);
    authShade.querySelector('.auth-close').onclick=closeAuth;
    authShade.querySelector('[data-cancel]')?.addEventListener('click',closeAuth);
    authShade.querySelector('[data-back]')?.addEventListener('click',()=>showAuthStep('email',email,nickname));
    authShade.querySelector('[data-send]')?.addEventListener('click',async()=>{
      const address=authShade.querySelector('#auth-email').value.trim();const nick=authShade.querySelector('#auth-nickname').value.trim()||'球友';const errorBox=authShade.querySelector('.auth-error');
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)){errorBox.textContent='请输入有效的邮箱地址';return;}
      const button=authShade.querySelector('[data-send]');button.disabled=true;button.textContent='正在发送…';
      const {error}=await sb.auth.signInWithOtp({email:address,options:{data:{nickname:nick},shouldCreateUser:true}});
      if(error){errorBox.textContent=error.message;button.disabled=false;button.textContent='重新发送验证码';return;}
      showAuthStep('code',address,nick);
    });
    authShade.querySelector('[data-verify]')?.addEventListener('click',async()=>{
      const token=authShade.querySelector('#auth-token').value.trim();const errorBox=authShade.querySelector('.auth-error');
      if(!/^\d{6,8}$/.test(token)){errorBox.textContent='请输入邮件中的验证码';return;}
      const button=authShade.querySelector('[data-verify]');button.disabled=true;button.textContent='正在验证…';
      const {error}=await sb.auth.verifyOtp({email,token,type:'email'});
      if(error){errorBox.textContent=error.message;button.disabled=false;button.textContent='验证并登录';return;}
      await refreshAuth();closeAuth();toast('登录成功');await loadGames();
    });
    const focus=authShade.querySelector(step==='email'?'#auth-email':'#auth-token');focus?.focus();
  }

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
    showAuthStep('email');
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
