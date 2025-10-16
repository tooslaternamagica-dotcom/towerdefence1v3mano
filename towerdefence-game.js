// Minimal Tower Defence game (duplicate in troep folder)
(() => {
    const canvas = document.getElementById('game');
    if(!canvas){ console.error('Canvas #game not found'); return; }
    const ctx = canvas.getContext('2d');
    if(!ctx){ console.error('2D context not available'); return; }
    const moneyEl = document.getElementById('money');
    const waveEl = document.getElementById('wave');
    const livesEl = document.getElementById('lives');
    const selectedEl = document.getElementById('selected');
    const turretInfo = document.getElementById('turret-info');
    const upgradeBtn = document.getElementById('upgrade');

    let money = 100;
    let wave = 0;
    let lives = 10;

    const gridSize = 40; // tile size
    const pathY = 250;

    const enemies = [];
    const turrets = [];
    const projectiles = [];
    const bananas = [];
    // approximate troop core radius used for banana sizing
    const TROOP_RADIUS = 11;

    const turretTypes = {
    basic: {cost:50,range:100,rate:600,damage:8,upgradeCost:40,upgradeFactor:1.5,speedUpgrade:0.90,name:'Basic'},
        slow: {cost:70,range:90,rate:900,damage:6,slow:0.75,upgradeCost:50,upgradeFactor:1.4,speedUpgrade:0.97,name:'Slow'},
        splash: {cost:100,range:80,rate:1200,damage:8,splash:30,upgradeCost:70,upgradeFactor:1.6,speedUpgrade:0.92,name:'Splash'},
        minigun: {cost:120,range:90,rate:120,damage:3,upgradeCost:80,upgradeFactor:1.25,speedUpgrade:0.88,name:'Minigun'},
        pirate: {cost:80,range:90,rate:800,damage:5,upgradeCost:60,upgradeFactor:1.2,speedUpgrade:1.0,name:'Pirate Ship'},
        banana: {cost:150, range:0, rate:0, damage:0, upgradeCost:90, upgradeFactor:1.3, payoutBase:5, payoutInterval:4000, name:'Banana Farm'},
        collector: {cost:500, range:120, rate:0, damage:0, name:'Banana Collector'},
        missile: {cost:400, range:220, rate:10000, damage:25, splash:50, name:'Missile Launcher'},
    };

    // If the game script is hot-reloaded while turrets exist in memory, sync existing basic turrets
    if(turrets && turrets.length){
        turrets.forEach(t=>{ if(t.type === 'basic') t.damage = turretTypes.basic.damage; });
    }

    let selectedTurret = null;
    let placingType = null;
    // upgrade path names
    const upgradePaths = ['speed','range','damage'];
    // per-path upgrade cost tiers (levels 1..5)
    const pathUpgradeCosts = [100,250,700,1400,9000];

    function spawnWave(){
        wave++;
        waveEl.textContent = wave;
        // progressive difficulty: introduce colors over waves
        // wave 1: only red (weak)
        // wave 2: red + blue
        // wave 3: add yellow
        // wave 4+: add green and increase total count
        const allColors = ['red','blue','yellow','green'];
        const baseHpMap = { red:5, blue:8, yellow:15, green:20 };

        // determine which colors are active this wave
        let activeColors = [];
        if(wave === 1) activeColors = ['red'];
        else if(wave === 2) activeColors = ['red','blue'];
        else if(wave === 3) activeColors = ['red','blue','yellow'];
        else activeColors = allColors.slice(0,4);

        // compute total count (make wave1 = 10 as requested, otherwise grow slowly)
        const totalCount = (wave === 1) ? 10 : Math.min(30, 6 + wave * 3);

        // distribute enemies among active colors: earlier colors (weaker) get slightly more
        const weights = activeColors.map((c,idx)=> Math.max(1, (activeColors.length - idx)) );
        const weightSum = weights.reduce((s,v)=>s+v,0);

        let created = 0;
        for(let i=0;i<activeColors.length;i++){
            const c = activeColors[i];
            // proportional count based on weight
            const cnt = Math.round(totalCount * (weights[i] / weightSum));
            for(let j=0;j<cnt;j++){
                const iGlobal = created;
                const base = baseHpMap[c] || 8;
                const hp = base + Math.floor(wave * 2);
                enemies.push({x:-30 - iGlobal*40,y:pathY,spd:1+wave*0.05,color:c,maxHp:hp,hp:hp,alive:true});
                created++;
            }
        }
        // if rounding left some to reach totalCount, add weakest-color extras
        while(created < totalCount){
            const c = activeColors[0];
            const base = baseHpMap[c] || 8;
            const hp = base + Math.floor(wave * 2);
            enemies.push({x:-30 - created*40,y:pathY,spd:1+wave*0.05,color:c,maxHp:hp,hp:hp,alive:true});
            created++;
        }
    }

    function placeTurret(x,y,typeKey){
        const t = turretTypes[typeKey];
        if(!t) return;
        if(money < t.cost) return alert('Not enough money');
        money -= t.cost; updateMoney();
        // add visual and upgrade state: barrelAngle, muzzleFlash (ms remaining), and per-path levels
        const base = {x:x,y:y,type:typeKey,level:1,range:t.range,rate:t.rate,damage:t.damage,lastShot:0,barrelAngle:0,muzzleFlash:0, shotCount:0, pirateDoubleShot:false, upgrades:{speed:0,range:0,damage:0}};
        // Banana farm specific fields: nextPayout timestamp
        if(typeKey === 'banana'){
            base.nextPayout = Date.now() + (t.payoutInterval || 4000);
            base.payoutInterval = t.payoutInterval || 4000;
            base.payoutBase = t.payoutBase || 5;
        }
        turrets.push(base);
    }

    function updateMoney(){ moneyEl.textContent = Math.floor(money); }
    function updateLives(){ livesEl.textContent = lives; }

    function gameLoop(){ update(); draw(); requestAnimationFrame(gameLoop); }

    function update(){
        enemies.forEach(e=>{
            if(!e.alive) return;
            e.x += e.spd;
            if(e.x > 820){ e.alive=false; lives--; updateLives(); }
        });
        const now = Date.now();
        turrets.forEach((t)=>{
            // Banana Farm passive income handling
            if(t.type === 'banana'){
                const now = Date.now();
                if(t.nextPayout && now >= t.nextPayout){
                    // payout is base * (1 + 0.2 * damageLevel) as a simple upgrade effect if damage path used
                    const pbase = t.payoutBase || 5;
                    const dmgLvl = (t.upgrades && t.upgrades.damage) ? t.upgrades.damage : 0;
                    const payout = Math.floor(pbase * (1 + 0.2 * dmgLvl));
                    // spawn a collectible banana instead of immediately granting money
                    const br = Math.max(3, Math.round(TROOP_RADIUS * 0.5));
                    bananas.push({x: t.x, y: t.y - 6, r: br, value: payout, life: 20000, farm: t});
                    t.nextPayout = now + (t.payoutInterval || 4000);
                }
                return; // banana farms don't fire projectiles
            }
            const cfg = turretTypes[t.type];
            // Banana Collector: automatically collect bananas in range
            if(t.type === 'collector'){
                // find bananas within range and collect them
                for(let i=bananas.length-1;i>=0;i--){ const b = bananas[i]; if(Math.hypot(b.x - t.x, b.y - t.y) <= (t.range || cfg.range || 120)){ money += b.value; updateMoney(); projectiles.push({x:b.x, y:b.y - 10, tx:null, spd:0, damage:0, type:'coin', from:null, life:30, text:'+'+b.value}); bananas.splice(i,1); }}
                return; // collectors don't shoot
            }
            const fireRate = t.rate || cfg.rate; // use instance rate (updated on upgrade) if present
            if(now - (t.lastShot||0) < fireRate) return;
            let target=null; let bestDist=9999;
            enemies.forEach(e=>{ if(!e.alive) return; const d = Math.hypot(e.x-t.x,e.y-t.y); if(d<bestDist && d<=t.range){ bestDist=d; target=e; }});
            if(target){
                t.lastShot=now;
                // visual feedback: set muzzle flash and rotate barrel toward target
                t.muzzleFlash = 120; // milliseconds
                t.barrelAngle = Math.atan2(target.y - t.y, target.x - t.x);
                // increment shot count for special behaviours
                t.shotCount = (t.shotCount || 0) + 1;
                // normal primary projectile
                projectiles.push({x:t.x + Math.cos(t.barrelAngle)*10, y:t.y + Math.sin(t.barrelAngle)*10, tx:target, spd:4, damage:t.damage, type:t.type, from:t, flame:false});
                // pirate special: if flagged for double shot, fire a second dart with a slight angle offset, then clear flag
                if(t.type === 'pirate' && t.pirateDoubleShot){
                    const angle = t.barrelAngle + 0.12; // small spread
                    projectiles.push({x:t.x + Math.cos(angle)*10, y:t.y + Math.sin(angle)*10, tx:target, spd:4, damage:t.damage, type:t.type, from:t, flame:false});
                    t.pirateDoubleShot = false;
                }
                // pirate flaming volley: after 2+ speed upgrades, every 3rd shot fire 4 flaming darts that do immediate 4 damage and apply burn
                const pirateSpeedLevel = (t.upgrades && t.upgrades.speed) ? t.upgrades.speed : 0;
                if(t.type === 'pirate' && pirateSpeedLevel >= 2 && (t.shotCount % 3) === 0){
                    const baseAngle = t.barrelAngle;
                    const angles = [baseAngle - 0.4, baseAngle - 0.13, baseAngle + 0.13, baseAngle + 0.4];
                    angles.forEach(a=>{ projectiles.push({x:t.x + Math.cos(a)*10, y:t.y + Math.sin(a)*10, tx:target, spd:4, damage:4, type:t.type, from:t, flame:true}); });
                }
            }
        });
        projectiles.forEach((p,pi)=>{
            // coin popup (visual only)
            if(p.type === 'coin'){
                p.life = (p.life || 30) - 1;
                p.y -= 0.5; // float up
                if(p.life <= 0) projectiles.splice(pi,1);
                return;
            }
            // missile projectile travel towards targetPos
            if(p.type === 'missile'){
                // move towards targetPos
                const dx = p.targetPos.x - p.x; const dy = p.targetPos.y - p.y; const d = Math.hypot(dx,dy);
                if(d < 6){
                    // explode: damage all enemies within splash radius
                    enemies.forEach(e=>{ if(e.alive && Math.hypot(e.x - p.targetPos.x, e.y - p.targetPos.y) <= (p.splash || 50)){ e.hp -= p.damage; if(e.hp <= 0){ e.alive=false; const reward = (e.maxHp && !isNaN(e.maxHp)) ? Math.floor(e.maxHp) : (10 + Math.floor(wave*2)); money += reward; updateMoney(); } }});
                    // visual explosion (temporary projectile entry)
                    projectiles.push({x:p.targetPos.x, y:p.targetPos.y, tx:null, spd:0, damage:0, type:'explosion', life:30, radius: p.splash || 50});
                    projectiles.splice(pi,1);
                    return;
                }
                p.x += (dx/d) * p.spd; p.y += (dy/d) * p.spd; return;
            }
            // explosion visuals age
            if(p.type === 'explosion'){
                p.life = (p.life||30) - 1; p.radius = p.radius || 40; ctx.beginPath(); ctx.fillStyle = 'rgba(255,140,0,0.25)'; ctx.arc(p.x,p.y,p.radius * (1 - p.life/30),0,Math.PI*2); ctx.fill(); if(p.life<=0) projectiles.splice(pi,1); return; }
            if(!p.tx || !p.tx.alive){ projectiles.splice(pi,1); return; }
            const dx = p.tx.x - p.x; const dy = p.tx.y - p.y; const d = Math.hypot(dx,dy);
            if(d < 4){ p.tx.hp -= p.damage;
                // if projectile is flaming, apply burn effect: 1 DPS for 4 seconds
                if(p.flame){
                    p.tx.burn = p.tx.burn || {remaining:0, dps:0};
                    p.tx.burn.remaining = Math.max(p.tx.burn.remaining, 4.0); // seconds
                    p.tx.burn.dps = 1; // damage per second
                }
                if(turretTypes[p.type].slow){ p.tx.spd *= turretTypes[p.type].slow; }
                if(turretTypes[p.type].splash){ enemies.forEach(e=>{ if(e.alive && Math.hypot(e.x-p.tx.x,e.y-p.tx.y) <= turretTypes[p.type].splash){ e.hp -= p.damage*0.7; }});
                }
                if(p.tx.hp <= 0){ p.tx.alive=false; // reward equals enemy max HP
                    const reward = (p.tx.maxHp && !isNaN(p.tx.maxHp)) ? Math.floor(p.tx.maxHp) : (10 + Math.floor(wave*2));
                    money += reward; updateMoney(); }
                projectiles.splice(pi,1); return; }
            p.x += dx/d * p.spd; p.y += dy/d * p.spd;
        });
        // process enemy burn effects (tick at ~60Hz using delta)
        const burnDelta = 1/60;
        enemies.forEach(e=>{
            if(e.burn && e.burn.remaining > 0){
                const tick = e.burn.dps * burnDelta;
                e.hp -= tick;
                e.burn.remaining -= burnDelta;
                if(e.hp <= 0){ e.alive=false; // reward equals enemy max HP
                    const reward = (e.maxHp && !isNaN(e.maxHp)) ? Math.floor(e.maxHp) : (10 + Math.floor(wave*2));
                    money += reward; updateMoney(); }
            }
        });
        for(let i=enemies.length-1;i>=0;i--){ if(!enemies[i].alive) enemies.splice(i,1); }
    }

    function draw(){
        ctx.clearRect(0,0,canvas.width,canvas.height);
    // freeform placement (grid removed)
        // path (thicker and darker)
        ctx.strokeStyle='#2f2f2f'; ctx.lineWidth=48; ctx.lineCap='round'; ctx.beginPath(); ctx.moveTo(0,250); ctx.lineTo(canvas.width,250); ctx.stroke();
        // inner highlight to show lane center
        ctx.strokeStyle='rgba(255,255,255,0.03)'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(0,250); ctx.lineTo(canvas.width,250); ctx.stroke();
        // draw turrets with distinct visuals per type and apply barrel rotation + muzzle flash
    // draw water area (bottom-right quadrant as example)
    const water = {x:560, y:300, w:220, h:180};
    ctx.fillStyle = 'rgba(40,110,200,0.15)'; ctx.fillRect(water.x, water.y, water.w, water.h);
    ctx.strokeStyle = 'rgba(40,110,200,0.3)'; ctx.strokeRect(water.x, water.y, water.w, water.h);

        turrets.forEach(t=>{
            ctx.save();
            ctx.translate(t.x,t.y);
            // base circle
            if(t.type === 'basic'){
                // basic: gray body with a dark barrel
                // drop shadow
                ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(2,3,15,0,Math.PI*2); ctx.fill();
                ctx.fillStyle = '#b3b3b3'; ctx.beginPath(); ctx.arc(0,0,16,0,Math.PI*2); ctx.fill();
                // barrel (rotate if barrelAngle set)
                ctx.save();
                ctx.translate(0,0);
                ctx.rotate(t.barrelAngle || 0);
                ctx.fillStyle = '#222'; ctx.fillRect(6,-4,10,8);
                // muzzle flash
                if(t.muzzleFlash > 0){ ctx.fillStyle='orange'; ctx.beginPath(); ctx.arc(16,0,6,0,Math.PI*2); ctx.fill(); }
                ctx.restore();
                // small highlight
                ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth=1; ctx.beginPath(); ctx.arc(0,0,15,0,Math.PI*2); ctx.stroke();
            } else if(t.type === 'slow'){
                // slow: bluish turret with icy spokes
                ctx.fillStyle = '#5eb2ff'; ctx.beginPath(); ctx.arc(0,0,16,0,Math.PI*2); ctx.fill();
                // spokes
                ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth=2;
                for(let i=0;i<6;i++){ ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(i*Math.PI/3)*12, Math.sin(i*Math.PI/3)*12); ctx.stroke(); }
                // center hub and barrel
                ctx.fillStyle='#083b66'; ctx.beginPath(); ctx.arc(0,0,5,0,Math.PI*2); ctx.fill();
                ctx.save(); ctx.rotate(t.barrelAngle || 0); ctx.fillStyle='#022b44'; ctx.fillRect(6,-3,10,6); if(t.muzzleFlash>0){ ctx.fillStyle='rgba(200,240,255,0.9)'; ctx.beginPath(); ctx.arc(16,0,5,0,Math.PI*2); ctx.fill(); } ctx.restore();
            } else if(t.type === 'splash'){
                // splash: orange turret with ring and small droplets
                ctx.fillStyle = '#ffc37a'; ctx.beginPath(); ctx.arc(0,0,16,0,Math.PI*2); ctx.fill();
                // outer ring
                ctx.strokeStyle = '#d97706'; ctx.lineWidth=3; ctx.beginPath(); ctx.arc(0,0,16,0,Math.PI*2); ctx.stroke();
                // droplets
                ctx.fillStyle = '#fff';
                for(let a=0;a<6;a++){ const ax = Math.cos(a*Math.PI/3)*20, ay = Math.sin(a*Math.PI/3)*20; ctx.beginPath(); ctx.arc(ax,ay,3,0,Math.PI*2); ctx.fill(); }
                // barrel
                ctx.save(); ctx.rotate(t.barrelAngle || 0); ctx.fillStyle='#8a4b00'; ctx.fillRect(6,-4,10,8); if(t.muzzleFlash>0){ ctx.fillStyle='rgba(255,240,200,0.95)'; ctx.beginPath(); ctx.arc(16,0,6,0,Math.PI*2); ctx.fill(); } ctx.restore();
            } else {
                // fallback
                ctx.fillStyle = '#999'; ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.fill();
            }
            // pirate ship visual
            if(t.type === 'pirate'){
                ctx.save(); ctx.rotate(t.barrelAngle || 0);
                // hull
                ctx.fillStyle = '#6b3b2c'; ctx.beginPath(); ctx.ellipse(0,4,18,10,0,0,Math.PI*2); ctx.fill();
                // mast
                ctx.fillStyle='#3b2b1f'; ctx.fillRect(-2,-10,4,12);
                // larger cannon: if pirate has a speed upgrade, render twin barrels
                const twin = !!(t.upgrades && (t.upgrades.speed || 0) > 0);
                if(twin){
                    // two smaller barrels, slightly offset vertically
                    ctx.fillStyle = '#222';
                    ctx.fillRect(8,-6,14,5);
                    ctx.fillRect(8,3,14,5);
                    if(t.muzzleFlash>0){ ctx.fillStyle='orange'; ctx.beginPath(); ctx.arc(26,-3,6,0,Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(26,6,6,0,Math.PI*2); ctx.fill(); }
                } else {
                    // single, larger cannon
                    ctx.fillStyle = '#222'; ctx.fillRect(8,-4,18,8);
                    if(t.muzzleFlash>0){ ctx.fillStyle='orange'; ctx.beginPath(); ctx.arc(30,0,7,0,Math.PI*2); ctx.fill(); }
                }
                ctx.restore();
            }
            // banana farm visual
            if(t.type === 'banana'){
                ctx.save();
                // base crate
                ctx.fillStyle = '#6b8e23'; ctx.beginPath(); ctx.rect(-18, -12, 36, 24); ctx.fill();
                // banana bunch (yellow)
                ctx.fillStyle = '#ffea00'; ctx.beginPath(); ctx.arc(0,-6,6,0,Math.PI*2); ctx.fill();
                ctx.beginPath(); ctx.arc(6,-4,5,0,Math.PI*2); ctx.fill();
                ctx.beginPath(); ctx.arc(-6,-4,5,0,Math.PI*2); ctx.fill();
                // small sign
                ctx.fillStyle = '#000'; ctx.font='10px sans-serif'; ctx.fillText('BAN', -12, 10);
                ctx.restore();
            }
            // draw minigun (if present) as a small purple rapid-firing barrel
            if(t.type === 'minigun'){
                ctx.save(); ctx.rotate(t.barrelAngle || 0);
                ctx.fillStyle = '#7b4cff'; ctx.fillRect(6,-3,18,6);
                if(t.muzzleFlash>0){ ctx.fillStyle='yellow'; ctx.beginPath(); ctx.arc(22,0,4,0,Math.PI*2); ctx.fill(); }
                ctx.restore();
            }
            // draw selection/range if selected
            ctx.restore();
            if(selectedTurret===t){ ctx.strokeStyle='rgba(200,200,200,0.25)'; ctx.beginPath(); ctx.arc(t.x,t.y,t.range,0,Math.PI*2); ctx.stroke(); }
        });
        // reduce muzzleFlash timers
        const now = Date.now();
    turrets.forEach(t=>{ if(t.muzzleFlash > 0) t.muzzleFlash -= 16; });
        // update upgrade panel state display (if selected turret)
        const upPanel = document.getElementById('upgrade-panel');
    if(selectedTurret && upPanel && selectedTurret.type !== 'collector'){
            upPanel.style.display = 'block';
            const cfg = turretTypes[selectedTurret.type];
            // compute costs per path using defined tiers and show MAX when at cap
            const speedLevel = selectedTurret.upgrades.speed || 0;
            const rangeLevel = selectedTurret.upgrades.range || 0;
            const dmgLevel = selectedTurret.upgrades.damage || 0;
            // show label as: path(level)locked OR path(level)notlocked (all lowercase, no spaces) per user request
            const levels = { speed: speedLevel, range: rangeLevel, damage: dmgLevel };
            // determine which path (if any) is currently locked according to our rules
            const upgradedLevels = upgradePaths.map(p=> ({path:p, level: (selectedTurret.upgrades[p]||0)}));
            const pathsWithAny = upgradedLevels.filter(x=> x.level > 0).map(x=>x.path);
            let lockedPath = null;
            if(pathsWithAny.length >= 2){
                const oneAboveTwo = upgradedLevels.some(x=> x.level > 2);
                if(oneAboveTwo){ lockedPath = upgradePaths.find(p=> !pathsWithAny.includes(p)); }
            }
            // set each button label in the requested compact format and show next cost (or MAX)
            upgradePaths.forEach(p=>{
                const btn = document.getElementById('upgrade-'+p);
                if(!btn) return;
                const lvl = levels[p] || 0;
                const isLocked = (lockedPath && lockedPath === p);
                const nextCost = (lvl >= pathUpgradeCosts.length) ? 'MAX' : (pathUpgradeCosts[lvl] + '$');
                btn.textContent = `${p}(${lvl}) ${nextCost}` + (isLocked ? ' locked' : '');
            });
            // apply .locked class based on lockedPath computed above
            upgradePaths.forEach(p=>{ const btn = document.getElementById('upgrade-'+p); if(!btn) return; if(lockedPath && p===lockedPath) btn.classList.add('locked'); else btn.classList.remove('locked'); });
            // show lock-target if selected turret is missile
            if(selectedTurret.type === 'missile'){ if(lockBtn) lockBtn.style.display='block'; } else { if(lockBtn) lockBtn.style.display='none'; }
        } else if(upPanel) { upPanel.style.display = 'none'; }
        enemies.forEach(e=>{
            // enemy shadow / outline
            ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(e.x+2,e.y+3,14,0,Math.PI*2); ctx.fill();
            ctx.fillStyle='black'; ctx.beginPath(); ctx.arc(e.x,e.y,13,0,Math.PI*2); ctx.fill();
            ctx.fillStyle=e.color; ctx.beginPath(); ctx.arc(e.x,e.y,11,0,Math.PI*2); ctx.fill();
            // small inner highlight
            ctx.fillStyle='rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.arc(e.x-3,e.y-3,3,0,Math.PI*2); ctx.fill();
        });
        projectiles.forEach(p=>{ ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(p.x,p.y,4,0,Math.PI*2); ctx.fill(); });
        // draw coin/pop-up texts (projectiles with type 'coin')
        projectiles.filter(p=> p.type === 'coin').forEach(p=>{
            ctx.fillStyle = 'gold'; ctx.font='12px sans-serif'; ctx.fillText(p.text || '+', p.x - 6, p.y);
        });

        // draw preview ghost if placing
        if(placingType && previewPos){
            const rx = Math.floor(previewPos.x/40)*40+20; const ry = Math.floor(previewPos.y/40)*40+20;
            // reuse onPath and inWater from click handler logic
            const onPath = (px,py) => Math.abs(py - pathY) < 26;
            const water = {x:560, y:300, w:220, h:180};
            const inWater = (px,py) => px >= water.x && px <= water.x+water.w && py >= water.y && py <= water.y+water.h;
            let ok = true;
            if(onPath(rx,ry)) ok = false;
            if(placingType === 'pirate'){ if(!inWater(rx,ry)) ok = false; }
            else { if(inWater(rx,ry)) ok = false; }
            ctx.save(); ctx.globalAlpha = 0.6; ctx.translate(rx,ry);
            // ghost turret appearance: circle with green/red border
            ctx.fillStyle = ok ? 'rgba(100,220,100,0.6)' : 'rgba(220,100,100,0.5)'; ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.fill();
            ctx.strokeStyle = ok ? 'rgba(0,180,0,0.9)' : 'rgba(180,0,0,0.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0,0,16,0,Math.PI*2); ctx.stroke();
            ctx.restore();
        }
        // draw bananas (collectible) and check mouse overlap for auto-collect
        bananas.forEach((b,bi)=>{
            ctx.save(); ctx.beginPath(); ctx.fillStyle = '#ffe135'; ctx.arc(b.x,b.y,b.r,0,Math.PI*2); ctx.fill(); ctx.strokeStyle='#aa7a00'; ctx.lineWidth=2; ctx.stroke(); ctx.restore();
            // collect only when actual mouse cursor is over banana
            const mx = mouseX, my = mouseY;
            if(Math.hypot(mx-b.x,my-b.y) <= b.r){
                // collect
                money += b.value; updateMoney();
                projectiles.push({x:b.x, y:b.y - 10, tx:null, spd:0, damage:0, type:'coin', from:null, life:30, text:'+'+b.value});
                bananas.splice(bi,1);
            }
        });
        // draw aiming cursor if in aiming mode
        if(aimingMode){ ctx.save(); ctx.strokeStyle='rgba(255,0,0,0.9)'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(mouseX-12, mouseY); ctx.lineTo(mouseX+12, mouseY); ctx.moveTo(mouseX, mouseY-12); ctx.lineTo(mouseX, mouseY+12); ctx.stroke(); ctx.restore(); }
    }

    // input handlers and placement preview
    let previewPos = null; // {x,y}
    let mouseX = 0, mouseY = 0;
    let aimingMode = false;
    let aimingLauncher = null;
    const lockBtn = document.getElementById('lock-target');
    canvas.addEventListener('mousemove', e=>{
        const rect = canvas.getBoundingClientRect(); const x=e.clientX-rect.left; const y=e.clientY-rect.top;
        mouseX = x; mouseY = y;
        if(placingType){ previewPos = {x,y}; } else { previewPos = null; }
    });
    canvas.addEventListener('click',e=>{
        const rect = canvas.getBoundingClientRect(); const x=e.clientX-rect.left; const y=e.clientY-rect.top;
        // compute snapped position
    const gx = x; const gy = y;
        // helper: check if point is on path (y near pathY within half path width)
        function onPath(px,py){ return Math.abs(py - pathY) < 26; }
        // helper: check if point in water
        const water = {x:560, y:300, w:220, h:180};
        function inWater(px,py){ return px >= water.x && px <= water.x+water.w && py >= water.y && py <= water.y+water.h; }

        if(placingType){
            // placement rules (freeform coordinates)
            if(onPath(gx,gy)) return alert('Cannot place turrets on the road');
            if(placingType === 'pirate'){
                if(!inWater(gx,gy)) return alert('Pirate Ship must be placed in water');
            } else {
                // non-pirate cannot be placed in water
                if(inWater(gx,gy)) return alert('Only Pirate Ship can be placed in water');
            }
            placeTurret(gx,gy,placingType);
            placingType=null; previewPos=null; document.getElementById('selected').textContent='None';
            return;
        }
        // if in aiming mode and user clicks, fire missile at clicked location
        if(aimingMode && aimingLauncher){
            const rect = canvas.getBoundingClientRect(); const tx=e.clientX-rect.left; const ty=e.clientY-rect.top;
            // spawn a missile projectile that targets the clicked point (slow travel)
            projectiles.push({x:aimingLauncher.x, y:aimingLauncher.y, tx:null, targetPos:{x:tx,y:ty}, spd:2.0, damage: turretTypes.missile.damage, type:'missile', from:aimingLauncher, splash: turretTypes.missile.splash});
            aimingMode = false; aimingLauncher = null; if(lockBtn) lockBtn.style.display='none';
            return;
        }
        // selection when not placing
        selectedTurret=null; for(const t of turrets){ if(Math.hypot(t.x-x,t.y-y) < 20){ selectedTurret=t; break; }} selectedEl.textContent = selectedTurret ? (turretTypes[selectedTurret.type].name+' Lv'+selectedTurret.level) : 'None'; if(selectedTurret){ turretInfo.innerHTML = `Damage: ${selectedTurret.damage || turretTypes[selectedTurret.type].damage}<br>Range: ${selectedTurret.range}`; } else { turretInfo.innerHTML=''; }
    });

    document.getElementById('place-basic').addEventListener('click',()=>{ placingType='basic'; document.getElementById('selected').textContent='Placing Basic'; });
    document.getElementById('place-slow').addEventListener('click',()=>{ placingType='slow'; document.getElementById('selected').textContent='Placing Slow'; });
    document.getElementById('place-splash').addEventListener('click',()=>{ placingType='splash'; document.getElementById('selected').textContent='Placing Splash'; });
    // minigun placement
    const minigunBtn = document.getElementById('place-minigun');
    if(minigunBtn) minigunBtn.addEventListener('click',()=>{ placingType='minigun'; document.getElementById('selected').textContent='Placing Minigun'; });
    const pirateBtn = document.getElementById('place-pirate');
    if(pirateBtn) pirateBtn.addEventListener('click',()=>{ placingType='pirate'; document.getElementById('selected').textContent='Placing Pirate Ship'; });
    const bananaBtn = document.getElementById('place-banana');
    if(bananaBtn) bananaBtn.addEventListener('click',()=>{ placingType='banana'; document.getElementById('selected').textContent='Placing Banana Farm'; });
    const collectorBtn = document.getElementById('place-collector');
    if(collectorBtn) collectorBtn.addEventListener('click',()=>{ placingType='collector'; document.getElementById('selected').textContent='Placing Banana Collector'; });
    const missileBtn = document.getElementById('place-missile');
    if(missileBtn) missileBtn.addEventListener('click',()=>{ placingType='missile'; document.getElementById('selected').textContent='Placing Missile Launcher'; });
    // lock-target button - enter aiming mode for selected missile launcher
    if(lockBtn){ lockBtn.addEventListener('click', ()=>{
        if(!selectedTurret) return alert('Select a Missile Launcher first');
        if(selectedTurret.type !== 'missile') return alert('Select a Missile Launcher to lock target');
        aimingMode = true; aimingLauncher = selectedTurret; lockBtn.style.display='none';
    }); }

    // upgrade button handlers (guarded)
    const upSpeedBtn = document.getElementById('upgrade-speed'); if(upSpeedBtn) upSpeedBtn.addEventListener('click',()=>{ applyUpgrade('speed'); });
    const upRangeBtn = document.getElementById('upgrade-range'); if(upRangeBtn) upRangeBtn.addEventListener('click',()=>{ applyUpgrade('range'); });
    const upDmgBtn = document.getElementById('upgrade-damage'); if(upDmgBtn) upDmgBtn.addEventListener('click',()=>{ applyUpgrade('damage'); });

    function applyUpgrade(path){
        if(!selectedTurret) return alert('Select a turret first');
        if(selectedTurret.type === 'collector') return alert('Banana Collector cannot be upgraded');
        const cfg = turretTypes[selectedTurret.type];
        const up = selectedTurret.upgrades || {speed:0,range:0,damage:0};
        // locking: allow two paths to reach level 2. Only lock the remaining path when one of the chosen paths exceeds level 2 (goes to level 3+).
        const lvls = upgradePaths.map(p=> ({path:p, level: (up[p]||0)}));
        const chosen = lvls.filter(x=> x.level > 0).map(x=>x.path);
        if(chosen.length >= 2 && !chosen.includes(path)){
            // if any chosen path already went above level 2, the remaining path is locked
            const anyAboveTwo = lvls.some(x=> x.level > 2);
            if(anyAboveTwo) return alert('This path is locked after one chosen path exceeds level 2');
        }
    // cost from tiers and max level enforcement
    const curLevel = up[path] || 0;
    if(curLevel >= pathUpgradeCosts.length) return alert('This path is already at max level');
    const cost = pathUpgradeCosts[curLevel];
    if(money < cost) return alert('Not enough money');
        money -= cost; updateMoney();
        up[path] = (up[path]||0) + 1;
        selectedTurret.upgrades = up;
        // apply the upgrade effect
        if(path === 'speed'){
            // reduce fire rate (smaller is faster)
            selectedTurret.rate = Math.max(40, Math.round((selectedTurret.rate || cfg.rate) * 0.85));
            // pirate: first speed upgrade grants a one-time double-shot on next fire
            if(selectedTurret.type === 'pirate' && (selectedTurret.upgrades.speed || 0) === 1){
                selectedTurret.pirateDoubleShot = true;
            }
        } else if(path === 'range'){
            selectedTurret.range = Math.round((selectedTurret.range||cfg.range) * 1.15);
        } else if(path === 'damage'){
            selectedTurret.damage = Math.round((selectedTurret.damage||cfg.damage) * 1.25);
        }
        // reflect UI immediately
        selectedEl.textContent = (turretTypes[selectedTurret.type].name+' Lv'+selectedTurret.level);
    }

    if(upgradeBtn){
        upgradeBtn.addEventListener('click',()=>{
            if(!selectedTurret) return;
            const cfg = turretTypes[selectedTurret.type];
            const cost = Math.floor(cfg.upgradeCost * selectedTurret.level);
            if(money < cost) return alert('Not enough money');
            money -= cost; updateMoney();
            selectedTurret.level++;
            selectedTurret.damage = Math.round((selectedTurret.damage || cfg.damage) * cfg.upgradeFactor);
            selectedTurret.range = Math.round(selectedTurret.range * 1.1);
            // make the turret shoot slightly faster on each upgrade using type-specific multiplier
            const speedMult = cfg.speedUpgrade || 0.95; // e.g. basic 0.90, slow 0.97, splash 0.92
            selectedTurret.rate = Math.max(80, Math.round((selectedTurret.rate || cfg.rate) * speedMult));
            selectedEl.textContent = (turretTypes[selectedTurret.type].name+' Lv'+selectedTurret.level);
            upgradeBtn.textContent = 'Upgrade ('+ Math.floor(cfg.upgradeCost * selectedTurret.level) +')';
        });
    }

    setInterval(()=>{ if(enemies.length===0) spawnWave(); },3000);
    updateMoney(); updateLives(); gameLoop();
})();
