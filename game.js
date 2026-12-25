(() => {
  'use strict';

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const gameCanvas = $('#gameCanvas');
  const ctx = gameCanvas.getContext('2d');
  const W = 960, H = 540;
  gameCanvas.width = W; gameCanvas.height = H;

  let storedSettings = {};
  try { storedSettings = JSON.parse(localStorage.getItem('magmaSettings') || '{}') || {}; } catch (_) {}
  const settings = storedSettings;
  settings.music = settings.music !== false;
  settings.sfx = settings.sfx !== false;
  settings.volume = settings.volume ?? .55;
  settings.sensitivity = settings.sensitivity ?? 1;
  $('#musicToggle').checked = settings.music;
  $('#sfxToggle').checked = settings.sfx;
  $('#volumeRange').value = settings.volume;
  $('#sensitivityRange').value = settings.sensitivity;

  let audio, ambience, screen='menu', level=1, gameState='menu', last=performance.now();
  let score=0, startScore=0, health=5, tokens=[], wheels=[], platforms=[], vents=[], player, portal;
  let elapsed=0, windTimer=0, wind=0, shake=0, tutorialStep=0, activeWheel=-1;
  let keys={}, highScore=+localStorage.getItem('magmaHighScore') || 0;
  let optionsOrigin = 'menu';
  const stars=['✦','△','☽','◇','✧','◈'];

  function ensureAudio(){
    if(audio) return;
    audio = new (window.AudioContext || window.webkitAudioContext)();
    if(audio.state === 'suspended') audio.resume();
  }
  function tone(freq=440,dur=.12,type='sine',gain=.08,slide=0){
    if(!settings.sfx) return;
    ensureAudio();
    const o=audio.createOscillator(), g=audio.createGain();
    o.type=type; o.frequency.setValueAtTime(freq,audio.currentTime);
    if(slide) o.frequency.exponentialRampToValueAtTime(Math.max(30,freq+slide),audio.currentTime+dur);
    g.gain.setValueAtTime(gain*settings.volume,audio.currentTime);
    g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime+dur);
  }
  function sfx(name){
    const sounds={click:[300,.07,'triangle',.05,120],rotate:[180,.1,'sine',.06,70],token:[720,.12,'sine',.07,300],align:[520,.35,'triangle',.12,500],portal:[100,.9,'sawtooth',.1,900],hurt:[90,.25,'square',.12,-40],jump:[220,.09,'sine',.04,100],win:[440,.7,'triangle',.12,600],lose:[150,.8,'sawtooth',.12,-100]};
    const s=sounds[name]; if(s) tone(s[0],s[1],s[2],s[3],s[4]);
  }
  function startAmbience(){
    if(!settings.music || ambience) return;
    ensureAudio();
    const osc=audio.createOscillator(), filter=audio.createBiquadFilter(), gain=audio.createGain();
    osc.type='sawtooth'; osc.frequency.value=45; filter.type='lowpass'; filter.frequency.value=180;
    gain.gain.value=.018*settings.volume; osc.connect(filter).connect(gain).connect(audio.destination); osc.start(); ambience={osc,gain};
  }
  function updateAmbience(){ if(ambience) ambience.gain.gain.setTargetAtTime(settings.music ? .018 * settings.volume : 0,audio.currentTime,.08); }

  function show(id){
    $$('.screen').forEach(s=>s.classList.remove('active'));
    if(id) $(id).classList.add('active');
  }
  function menu(){
    gameState='menu'; screen='menu'; show('#menuScreen');
  }

  $$('[data-action]').forEach(b=>b.addEventListener('click',()=>{
    sfx('click');
    const a=b.dataset.action;
    if(a==='menu'){menu(); if(gameState==='playing') stopGameLoop();}
    if(a==='play') startLevel(level);
    if(a==='levels') show('#levelsScreen');
    if(a==='help') show('#helpScreen');
    if(a==='settings') show('#settingsScreen');
    if(a==='about') show('#aboutScreen');
    if(a==='resume') resume();
    if(a==='restart') startLevel(level);
    if(a==='pauseSettings'){ optionsOrigin='pause'; show('#settingsScreen'); }
  }));
  $('#helpBack').addEventListener('click',()=>{ sfx('click'); show(optionsOrigin==='pause'?'#pauseScreen':'#menuScreen'); });
  $('#settingsBack').addEventListener('click',()=>{ sfx('click'); show(optionsOrigin==='pause'?'#pauseScreen':'#menuScreen'); });
  $('#helpBack').removeAttribute('data-action');
  $('#settingsBack').removeAttribute('data-action');
  const helpAction = $$('[data-action]').find(b=>b.dataset.action==='help');
  if(helpAction) helpAction.addEventListener('click',()=>{ optionsOrigin = gameState==='paused'?'pause':'menu'; });
  $$('[data-action="pauseSettings"],[data-action="settings"]').forEach(b=>b.addEventListener('click',()=>{ optionsOrigin=b.dataset.action==='pauseSettings'?'pause':'menu'; }));
  $$('.level-card').forEach(b=>b.addEventListener('click',()=>{sfx('click');startLevel(+b.dataset.level)}));
  $('#pauseBtn').addEventListener('click',pause);
  $('#tutorialNext').addEventListener('click',()=>{
    tutorialStep++; sfx('click');
    if(tutorialStep>=3) $('#tutorial').classList.add('hidden');
    else updateTutorial();
  });
  $('#nextLevel').addEventListener('click',()=>startLevel(level>=2?1:level+1));
  $('#musicToggle').addEventListener('change',e=>{settings.music=e.target.checked;saveSettings();startAmbience();updateAmbience()});
  $('#sfxToggle').addEventListener('change',e=>{settings.sfx=e.target.checked;saveSettings()});
  $('#volumeRange').addEventListener('input',e=>{settings.volume=+e.target.value;saveSettings();updateAmbience()});
  $('#sensitivityRange').addEventListener('input',e=>{settings.sensitivity=+e.target.value;saveSettings()});
  function saveSettings(){localStorage.setItem('magmaSettings',JSON.stringify(settings))}

  function startLevel(n){
    level=n; screen='game'; score=0; health=5; elapsed=0; windTimer=0; wind=0; shake=0;
    show('#gameScreen'); $$('.screen').forEach(s=>{if(s.id==='gameScreen')s.classList.add('active')});
    setupLevel(); gameState='playing'; last=performance.now(); updateHud();
    $('#tutorial').classList.toggle('hidden',level!==1);
    if(level===1){tutorialStep=0;updateTutorial()}
    ensureAudio(); startAmbience();
  }
  function stopGameLoop(){/* loop continues for menu animation; gameplay guarded */ }
  function setupLevel(){
    player={x:70,y:410,w:28,h:42,vx:0,vy:0,onGround:false,facing:1,inv:0};
    platforms=[];
    if(level===1){
      platforms=[{x:0,y:470,w:960,h:70},{x:170,y:385,w:145,h:18},{x:390,y:330,w:160,h:18},{x:650,y:385,w:130,h:18}];
      wheels=[{x:270,y:335,r:47,angle:2,target:0,done:false},{x:470,y:280,r:47,angle:1,target:0,done:false},{x:710,y:335,r:47,angle:3,target:0,done:false}];
      tokens=[mkToken(205,345),mkToken(445,290),mkToken(760,345),mkToken(850,425)];
      vents=[]; portal={x:890,y:390,w:48,h:80,active:false};
    }else{
      platforms=[{x:0,y:470,w:170,h:70},{x:220,y:470,w:190,h:70},{x:470,y:470,w:180,h:70},{x:710,y:470,w:250,h:70},{x:175,y:360,w:110,h:18},{x:420,y:300,w:130,h:18},{x:650,y:365,w:120,h:18}];
      wheels=[{x:230,y:310,r:47,angle:2,target:0,done:false},{x:485,y:250,r:47,angle:3,target:0,done:false},{x:710,y:315,r:47,angle:1,target:0,done:false}];
      tokens=[mkToken(210,320),mkToken(485,260),mkToken(690,325),mkToken(820,430),mkToken(340,430)];
      vents=[{x:410,y:450,w:45,h:20,cycle:0,active:false},{x:660,y:450,w:45,h:20,cycle:2.2,active:false}];
      portal={x:900,y:390,w:48,h:80,active:false};
    }
  }
  function mkToken(x,y){return{x,y,r:9,taken:false,phase:Math.random()*6}}
  function updateTutorial(){
    const texts=[
      ['ANCIENT STAR-WHEEL','Stand near a glowing wheel. Press Q/E or tap the ↺ ↻ controls to rotate it. Align it with the gold constellation.'],
      ['CONNECTIONS','Each wheel can hold a different symbol. The matching glow appears when the constellation is correctly aligned.'],
      ['AWAKEN THE SKY','Align all three wheels to open the portal. Then move right and enter the portal.']
    ];
    $('#tutorialTitle').textContent=texts[tutorialStep][0]; $('#tutorialText').textContent=texts[tutorialStep][1];
  }

  function pause(){if(gameState==='playing'){gameState='paused';show('#pauseScreen')}}
  function resume(){if(gameState==='paused'){gameState='playing';show('#gameScreen');last=performance.now()}}

  function update(dt){
    if(gameState==='playing'){
      elapsed+=dt;
      if(level===2){
        windTimer-=dt; if(windTimer<=0){wind=(Math.random()>.5?1:-1)*(150+Math.random()*100);windTimer=4+Math.random()*3}
        if(windTimer<.8) wind*=.99;
        vents.forEach(v=>{v.cycle+=dt;v.active=(v.cycle%5)>3.15&&(v.cycle%5)<4.25});
      }
      updatePlayer(dt); updateWheels(); updateTokens(dt); updateHazards(dt);
      portal.active=wheels.every(w=>w.done);
      if(portal.active && !portal.awake){portal.awake=true;sfx('portal');toast(level===1?'THE ANCIENT SKY HAS AWAKENED!':'THE FINAL PORTAL AWAITS!')}
      if(portal.active && rects(player,portal)) completeLevel();
      if(level===2 && elapsed>120) loseLevel();
      updateHud();
    }
  }
  function updatePlayer(dt){
    const sens=settings.sensitivity;
    let ax=0;if(keys.ArrowLeft||keys.a||keys.left) ax-=1;if(keys.ArrowRight||keys.d||keys.right) ax+=1;
    player.vx += ax*900*dt*sens; player.vx*=Math.pow(.003,dt);player.vx=Math.max(-230,Math.min(230,player.vx));
    if(ax) player.facing=ax;
    if((keys.ArrowUp||keys.w||keys[' ']||keys.jump)&&player.onGround){player.vy=-480;sfx('jump');player.onGround=false}
    player.vy+=1150*dt; player.x+=player.vx*dt; player.y+=player.vy*dt;
    player.x=Math.max(0,Math.min(W-player.w,player.x));
    player.onGround=false;
    platforms.forEach(p=>{
      if(player.x+player.w>p.x&&player.x<p.x+p.w&&player.y+player.h>=p.y&&player.y+player.h<=p.y+20&&player.vy>=0){
        player.y=p.y-player.h;player.vy=0;player.onGround=true;
      }
    });
    if(player.y>H+30) damage(2,true);
    if(player.inv>0)player.inv-=dt;
  }
  function updateWheels(){
    activeWheel=-1;
    wheels.forEach((w,i)=>{
      const d=Math.hypot(player.x+14-w.x,player.y+20-w.y);
      if(d<75) activeWheel=i;
      w.done=((Math.round(w.angle)%4+4)%4)===(w.target%4);
      if(w.done&&!w.awarded){w.awarded=true;score+=250;sfx('align');toast('CONSTELLATION AWAKENED  +250')}
    });
  }
  function updateTokens(dt){
    tokens.forEach(t=>{
      if(t.taken)return;
      if(wind&&level===2)t.x+=wind*dt*.12;
      t.x=Math.max(10,Math.min(W-10,t.x));
      if(Math.hypot(player.x+14-t.x,player.y+20-t.y)<20){t.taken=true;score+=100;updateHud();sfx('token')}
    });
  }
  function updateHazards(dt){
    if(player.inv>0)return;
    if(level===2){
      vents.forEach(v=>{if(v.active&&player.x+player.w>v.x&&player.x<v.x+v.w&&player.y+player.h>v.y-55&&player.y+player.h<v.y+25)damage(1,false)});
    }
    // lava along the unsupported portions of the lower chamber
    if(level===2 && player.y+player.h>470 && (player.x+player.w<220|| (player.x>410&&player.x<470)||(player.x>650&&player.x<710)))damage(2,true);
  }
  function damage(n,respawn){
    if(player.inv>0)return;
    health-=n;player.inv=1.2;shake=12;sfx('hurt');
    if(respawn){player.x=70;player.y=400;player.vx=0;player.vy=0}
    if(health<=0){health=0;loseLevel()}
  }
  function rotateWheel(dir){
    if(gameState!=='playing'||activeWheel<0)return;
    const w=wheels[activeWheel];w.angle=(w.angle+dir+4)%4;sfx('rotate');
  }
  function completeLevel(){
    if(gameState!=='playing')return;
    gameState='complete';sfx('win');
    let bonus=health===5?200:0;score+=500+bonus;
    if(score>highScore){highScore=score;localStorage.setItem('magmaHighScore',highScore)}
    showResult(true,bonus);
  }
  function loseLevel(){if(gameState==='playing'){gameState='over';sfx('lose');showResult(false,0)}}
  function showResult(win,bonus){
    show('#resultScreen'); $('#resultKicker').textContent=win?'CHAMBER CLEARED':'GAME OVER';
    $('#resultTitle').textContent=win?(level===1?'THE ANCIENT SKY HAS AWAKENED!':'THE FINAL PORTAL AWAITS!'):'THE CHAMBER CLAIMED YOU';
    $('#resultScore').textContent=score;$('#resultTime').textContent=formatTime(elapsed);
    $('#resultTokens').textContent=tokens.filter(t=>t.taken).length+'/'+tokens.length;
    const starCount=wheels.filter(w=>w.done).length;$('#resultStars').textContent='★'.repeat(Math.max(1,starCount))+ '☆'.repeat(Math.max(0,3-Math.max(1,starCount)));
    $('#nextLevel').style.display=(win&&level<2)?'inline-block':'none';
  }
  function toast(text){const t=$('#toast');t.textContent=text;t.classList.remove('hidden');clearTimeout(t.hide);t.hide=setTimeout(()=>t.classList.add('hidden'),2600)}
  function rects(a,b){return a.x+a.w>b.x&&a.x<b.x+b.w&&a.y+a.h>b.y&&a.y<b.y+b.h}
  function formatTime(s){return String(Math.floor(s/60)).padStart(2,'0')+':'+String(Math.floor(s%60)).padStart(2,'0')}
  function updateHud(){
    $('#levelName').textContent=level===1?'I · CAVERN':'II · ABYSS';$('#score').textContent=score;$('#highScore').textContent=highScore;
    $('#tokens').textContent=tokens.filter(t=>t.taken).length+'/'+tokens.length;$('#stars').textContent=wheels.filter(w=>w.done).length+'/'+wheels.length;$('#timer').textContent=formatTime(elapsed);
    $('#healthPips').innerHTML=[0,1,2,3,4].map(i=>`<i class="${i>=health?'empty':''}"></i>`).join('');
  }

  function draw(){
    if(gameState==='menu'||screen==='menu')return;
    ctx.save();if(shake>0){ctx.translate((Math.random()-.5)*shake,(Math.random()-.5)*shake);shake*=.85}
    drawCave(ctx);
    platforms.forEach(p=>drawPlatform(p));
    drawVents(); drawPortal(); wheels.forEach(drawWheel); tokens.forEach(drawToken); drawPlayer();
    ctx.restore();
  }
  function drawCave(c){
    const g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,'#17122a');g.addColorStop(.55,'#28151d');g.addColorStop(1,'#09080c');c.fillStyle=g;c.fillRect(0,0,W,H);
    c.fillStyle='#34202c';c.beginPath();c.moveTo(0,150);c.lineTo(100,70);c.lineTo(180,180);c.lineTo(310,55);c.lineTo(430,190);c.lineTo(560,60);c.lineTo(690,160);c.lineTo(820,50);c.lineTo(960,150);c.lineTo(960,470);c.lineTo(0,470);c.fill();
    c.fillStyle='#15131f';for(let i=0;i<10;i++){c.beginPath();c.arc(i*110+40,110+(i%3)*35,70+((i*31)%50),0,Math.PI*2);c.fill()}
    c.fillStyle='#ff5a20';c.globalAlpha=.22;c.fillRect(0,495,W,45);c.globalAlpha=1;
    c.fillStyle='#ffb22e';for(let i=0;i<35;i++){let x=(i*83+elapsed*17)%W,y=500-Math.abs(Math.sin(i*2+elapsed*1.7))*32;c.beginPath();c.arc(x,y,1+(i%3),0,7);c.fill()}
  }
  function drawPlatform(p){
    ctx.fillStyle='#29232c';ctx.fillRect(p.x,p.y,p.w,p.h);
    ctx.fillStyle='#6c5148';ctx.fillRect(p.x,p.y,p.w,7);ctx.fillStyle='#17151d';
    for(let x=p.x;x<p.x+p.w;x+=26){ctx.strokeStyle='#54404a';ctx.strokeRect(x,p.y+8,24,18)}
  }
  function drawWheel(w,i){
    ctx.save();ctx.translate(w.x,w.y);ctx.rotate(w.angle*Math.PI/2);
    ctx.strokeStyle=w.done?'#ffd86a':'#8d64a6';ctx.lineWidth=6;ctx.shadowBlur=w.done?25:12;ctx.shadowColor=w.done?'#ff9d38':'#b66cff';ctx.beginPath();ctx.arc(0,0,w.r,0,7);ctx.stroke();
    ctx.strokeStyle='#d9ae69';ctx.lineWidth=2;for(let k=0;k<8;k++){ctx.rotate(Math.PI/4);ctx.beginPath();ctx.moveTo(w.r*.55,0);ctx.lineTo(w.r*.82,0);ctx.stroke()}
    ctx.fillStyle=w.done?'#fff3b4':'#8d75bb';ctx.beginPath();ctx.arc(0,0,8,0,7);ctx.fill();
    ctx.font='28px serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=w.done?'#fff2a0':'#c99cff';ctx.fillText(stars[i%stars.length],0,-20);
    ctx.restore();
  }
  function drawPortal(){
    ctx.save();ctx.translate(portal.x,portal.y);
    ctx.shadowBlur=portal.active?35:8;ctx.shadowColor=portal.active?'#ba65ff':'#5b2c64';
    ctx.fillStyle=portal.active?'#311252':'#17121d';ctx.beginPath();ctx.ellipse(24,40,22,40,0,0,7);ctx.fill();
    ctx.strokeStyle=portal.active?'#f5bdff':'#806187';ctx.lineWidth=5;ctx.beginPath();ctx.ellipse(24,40,26,43,0,0,7);ctx.stroke();
    if(portal.active){ctx.fillStyle='#a979ff';ctx.globalAlpha=.35+.2*Math.sin(elapsed*5);ctx.beginPath();ctx.ellipse(24,40,16,34,0,0,7);ctx.fill()}
    ctx.restore();
  }
  function drawToken(t){
    if(t.taken)return;ctx.save();ctx.translate(t.x,t.y+Math.sin(elapsed*3+t.phase)*5);ctx.shadowBlur=18;ctx.shadowColor='#7eeaff';ctx.fillStyle='#8ff6ff';ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(8,0);ctx.lineTo(0,10);ctx.lineTo(-8,0);ctx.fill();ctx.restore();
  }
  function drawVents(){
    vents.forEach(v=>{
      ctx.fillStyle='#29232c';ctx.fillRect(v.x,v.y,v.w,20);
      if(v.active){ctx.fillStyle='#ffb52c';ctx.shadowBlur=25;ctx.shadowColor='#ff3b18';ctx.beginPath();ctx.moveTo(v.x,v.y);ctx.quadraticCurveTo(v.x+v.w/2,v.y-70-Math.sin(elapsed*10)*15,v.x+v.w,v.y);ctx.fill();ctx.shadowBlur=0}
      else if(v.cycle%5>2.7){ctx.fillStyle='rgba(255,120,40,.35)';ctx.beginPath();ctx.moveTo(v.x,v.y);ctx.lineTo(v.x+v.w/2,v.y-35);ctx.lineTo(v.x+v.w,v.y);ctx.fill()}
    });
  }
  function drawPlayer(){
    ctx.save();ctx.translate(player.x+14,player.y+21);if(player.facing<0)ctx.scale(-1,1);
    ctx.globalAlpha=player.inv&&Math.floor(player.inv*12)%2?.35:1;
    ctx.fillStyle='#e8bb86';ctx.beginPath();ctx.arc(0,-13,8,0,7);ctx.fill();
    ctx.fillStyle='#55252b';ctx.fillRect(-10,-5,20,23);
    ctx.fillStyle='#f0d2a3';ctx.fillRect(-10,18,7,17);ctx.fillRect(3,18,7,17);
    ctx.fillStyle='#ff7425';ctx.fillRect(-11,-4,22,5);ctx.restore();
  }

  const menuCanvas=$('#menuCanvas'),mctx=menuCanvas.getContext('2d');
  function resizeMenu(){const d=window.devicePixelRatio||1;menuCanvas.width=innerWidth*d;menuCanvas.height=innerHeight*d;menuCanvas.style.width=innerWidth+'px';menuCanvas.style.height=innerHeight+'px';mctx.setTransform(d,0,0,d,0,0)}
  function drawMenu(t){
    const w=innerWidth,h=innerHeight;mctx.fillStyle='#090912';mctx.fillRect(0,0,w,h);
    const g=mctx.createRadialGradient(w*.68,h*.5,20,w*.68,h*.5,w*.48);g.addColorStop(0,'#56304a');g.addColorStop(.45,'#251724');g.addColorStop(1,'#08080d');mctx.fillStyle=g;mctx.fillRect(0,0,w,h);
    mctx.fillStyle='#251921';mctx.beginPath();mctx.moveTo(w*.42,h);mctx.lineTo(w*.55,h*.3);mctx.lineTo(w*.62,h*.75);mctx.lineTo(w*.72,h*.22);mctx.lineTo(w*.82,h*.7);mctx.lineTo(w,h*.38);mctx.lineTo(w,h);mctx.fill();
    mctx.fillStyle='#ff541f';mctx.shadowBlur=35;mctx.shadowColor='#ff541f';mctx.beginPath();mctx.moveTo(w*.64,h);mctx.bezierCurveTo(w*.68,h*.45,w*.72,h*.55,w*.69,h*.15);mctx.bezierCurveTo(w*.76,h*.5,w*.73,h*.7,w*.77,h);mctx.fill();mctx.shadowBlur=0;
    for(let i=0;i<55;i++){const x=(i*137+t*.012*(i%3+1))%(w*1.1),y=(h*.85-(i*71+t*.025*(i%5+1))%h*.75);mctx.fillStyle=`rgba(255,${100+(i%8)*15},50,.${i%4+3})`;mctx.fillRect(x,y,1+(i%3),1+(i%3))}
  }

  addEventListener('resize',resizeMenu);resizeMenu();

  addEventListener('keydown',e=>{
    const k=e.key.length===1?e.key.toLowerCase():'';
    keys[e.key]=true;if(k)keys[k]=true;
    if(['ArrowLeft','ArrowRight','ArrowUp',' ','w','a','d','q','e'].includes(e.key)||['q','e','w','a','d',' '].includes(k)){e.preventDefault()}
    if(k==='q')rotateWheel(-1);if(k==='e')rotateWheel(1);
    if(e.key==='Escape'){if(gameState==='playing')pause();else if(gameState==='paused')resume()}
  });
  addEventListener('keyup',e=>{keys[e.key]=false;const k=e.key.length===1?e.key.toLowerCase():'';if(k)keys[k]=false});

  function bindHold(el,key){
    const on=e=>{e.preventPreventDefault?.();e.preventDefault?.();keys[key]=true;sfx('click')};
    const off=e=>{e.preventDefault?.();keys[key]=false};
    el.addEventListener('pointerdown',on);el.addEventListener('pointerup',off);el.addEventListener('pointercancel',off);el.addEventListener('pointerleave',off);
  }
  bindHold($('[data-control="left"]'),'left');bindHold($('[data-control="right"]'),'right');bindHold($('[data-control="jump"]'),'jump');
  $('[data-control="rotLeft"]').addEventListener('pointerdown',e=>{e.preventDefault();rotateWheel(-1)});
  $('[data-control="rotRight"]').addEventListener('pointerdown',e=>{e.preventDefault();rotateWheel(1)});

  gameCanvas.addEventListener('pointerdown',e=>{
    if(gameState!=='playing')return;
    const r=gameCanvas.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*W,y=(e.clientY-r.top)/r.height*H;
    wheels.forEach((w,i)=>{if(Math.hypot(x-w.x,y-w.y)<w.r*1.5){activeWheel=i;rotateWheel(x<w.x?-1:1)}});
  });

  function loop(t){
    const dt=Math.min(.033,(t-last)/1000||0);last=t;
    drawMenu(t);update(dt);draw();
    requestAnimationFrame(loop);
  }
  highScore=+localStorage.getItem('magmaHighScore')||0;
  requestAnimationFrame(loop);
})();
