'use strict';
/* HUNTER'S LEDGER: architecture
   One global state object S (see defaultState) holds everything: player, quests, health, XP, inventory, hunts, journal, cards, settings.
   Every system reads and writes S only; save() serialises it to localStorage and migrate() repairs old or partial saves.
   Layout of this file, top to bottom:
   dates and state > XP/levels > health > quests, resets, bonus > bad habits > shop > UI helpers and pages (V) > actions (ACT) and forms (FORM)
   > Stage 2 gear, skills, achievements > Stage 3 hunting world > Stage 4 journal > Stage 5 combat > Stage 6 weekly prep > Stage 7 extra hunts
   Rendering: render() rebuilds the active page from V[page](); clicks use data-a="action:id" routed to ACT; forms use data-f routed to FORM. */
const SAVE_KEY='hunters-ledger',VERSION=1;let lastDone=null;
const DIFF={'Very Easy':5,'Easy':10,'Medium':20,'Hard':35,'Very Hard':50};
const BOSS_DMG={'Very Easy':10,'Easy':20,'Medium':40,'Hard':70,'Very Hard':100};
const $=(s,r=document)=>r.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Math.random().toString(36).slice(2,9);

/* ---------- dates (local time) ---------- */
const pad=n=>String(n).padStart(2,'0');
const dayKey=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const monthKey=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}`;
function weekKey(d,startDay){const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()-((x.getDay()-startDay+7)%7));return dayKey(x)}
const periodKey=(cat,d=new Date())=>cat==='daily'?dayKey(d):cat==='weekly'?weekKey(d,S.settings.weekStart):cat==='monthly'?monthKey(d):'once';

/* ---------- shared data model ---------- */
function defaultState(){return{version:VERSION,
 player:{name:'Hunter',hp:100,lifetimeXp:0,xpSpent:0,skillPoints:0,gameUnlocked:false,injuredUntil:null,lastRest:null},
 settings:{weekStart:1,maxHp:100,penalties:true,penaltyScale:1,regenPerDay:2,missHpDaily:3,missHpWeekly:10,missHpMonthly:20,healPerQuest:2,sound:true,anim:true},
 quests:[],completions:[],damageLog:[],bad:[],badLog:[],
 rewards:[
  {id:uid(),name:'Favourite sweet drink',cost:100,type:'real'},
  {id:uid(),name:'Extra TV episode',cost:150,type:'real'},
  {id:uid(),name:'Order takeaway',cost:250,type:'real'},
  {id:uid(),name:'Gaming evening',cost:500,type:'real'},
  {id:uid(),name:'Healing Potion (+30 HP)',cost:60,type:'game',effect:'heal',amount:30},
  {id:uid(),name:'XP Boost (+25% for 48h)',cost:120,type:'game',effect:'xpboost',hours:48}],
 redemptions:[],effects:[],
 bonus:{day:null,id:null,claimed:false,history:[]},
 boss:{name:'Ancient Forest Wyrm',maxHp:5000,hp:5000,defeated:[]},
 stats:{streak:0,bestStreak:0,lastStreakDay:null},
 hunt:{started:false,clues:[],talked:[],done:false,x:80,y:200,log:[],times:{}},mon:{thornmaw:{enc:0,wins:0,losses:0,first:null,firstWin:null,fastest:null,maxDmg:0},cinder:{enc:0,wins:0,losses:0,first:null,firstWin:null,fastest:null,maxDmg:0},mire:{enc:0,wins:0,losses:0,first:null,firstWin:null,fastest:null,maxDmg:0}},deckCfg:{},active:'thorn',hs:{stam:0,scroll:0,gear:0},debuffs:[],prep:null,prepWeek:null,jr:{},cards:{strike:4,block:3,heavy:1,pierce:1,poison:1,focus:1,disrupt:1,adrenaline:1,timewarp:1},cons:{},inv:[],equip:{},skills:{},mats:{},ach:{},lastTick:null,feed:[]};}
let storageOK=true;try{localStorage.setItem('__t','1');localStorage.removeItem('__t')}catch(e){storageOK=false}
let S=load();
function load(){try{const r=localStorage.getItem(SAVE_KEY);if(!r)return migrate(defaultState());return migrate(JSON.parse(r))}catch(e){console.warn('Save unreadable, starting fresh',e);return migrate(defaultState())}}
function migrate(d){const base=defaultState();const m={...base,...d,player:{...base.player,...d.player},settings:{...base.settings,...d.settings},bonus:{...base.bonus,...d.bonus},boss:{...base.boss,...d.boss},stats:{...base.stats,...d.stats}};m.version=VERSION;m.mon={...base.mon,...d.mon};m.hunts=d.hunts||{};m.hunts.thorn={...base.hunt,...(m.hunts.thorn||d.hunt||{})};m.hunts.ember={...base.hunt,...(m.hunts.ember||{})};m.hunts.swamp={...base.hunt,...(m.hunts.swamp||{})};m.active=d.active||'thorn';m.hunt=m.hunts[m.active];m.hunt={...base.hunt,...(d.hunt||{})};if(!m.rewards.some(r=>r.effect==='heal'&&r.amount===60))m.rewards.push({id:uid(),name:'Greater Healing Potion (+60 HP)',cost:110,type:'game',effect:'heal',amount:60});if(!m.rewards.some(r=>r.effect==='unlock'))m.rewards.push({id:uid(),name:'Unlock Monster Hunting (permanent)',cost:500,type:'game',effect:'unlock'});m.cards={...base.cards,...d.cards};m.player.everUnlocked=!!(d.player&&(d.player.everUnlocked||d.player.gameUnlocked));m.rewards.forEach(r=>{if(r.effect==='unlock')r.name='Hunting Licence: unlocks one hunt (spent when you win)'});return m}
function save(){try{localStorage.setItem(SAVE_KEY,JSON.stringify(S))}catch(e){toast('Could not save: storage full or blocked','bad')}}

/* ---------- XP / levels ---------- */
const need=l=>l<=4?[100,150,225,325][l-1]:Math.round(325*Math.pow(1.4,l-4)/5)*5;
function levelInfo(){let xp=S.player.lifetimeXp,l=1;while(xp>=need(l)){xp-=need(l);l++}return{level:l,cur:xp,next:need(l)}}
const xpMult=()=>{expireEffects();return (S.effects.some(e=>e.kind==='xpboost')?1.25:1)*(1+bonus('xp')/100)*(S.player.injuredUntil?0.8:1)*(S.effects.some(e=>e.kind==='rested')?1.1:1)};
const spendable=()=>S.player.lifetimeXp-S.player.xpSpent;
function addXp(n,why){
 const before=levelInfo().level;n=Math.round(n*xpMult());
 S.player.lifetimeXp+=n;S.feed.unshift({t:Date.now(),text:`+${n} XP · ${why}`});S.feed=S.feed.slice(0,30);
 toast(`+${n} XP — ${why}`);floatXp(n);beep(660,.08);
 const after=levelInfo().level;
 if(after>before){beep(880,.3);const g=after-before;S.player.skillPoints+=g;S.player.hp=maxHp();
  const o=document.createElement('div');o.className='lvl';o.textContent=`Level ${after}!`+(after>before?` · +${after-before} skill point${after-before>1?'s':''}`:'')+levelUnlocks(before,after);document.body.append(o);setTimeout(()=>o.remove(),1800);}
}
const maxHp=()=>S.settings.maxHp+(levelInfo().level-1)*5+bonus('hp');
function expireEffects(){const n=Date.now();S.effects=S.effects.filter(e=>e.until>n)}

/* ---------- health ---------- */
function damage(n,why,key){
 if(!S.settings.penalties)return;n=Math.round(n*S.settings.penaltyScale);if(n<=0)return;
 if(key&&S.damageLog.some(d=>d.key===key))return; // once per occurrence
 S.player.hp=Math.max(0,S.player.hp-n);S.damageLog.unshift({t:Date.now(),amount:n,why,key});
 toast(`−${n} HP — ${why}`,'bad');
 if(S.player.hp===0&&!S.player.injuredUntil){S.player.injuredUntil=Date.now()+864e5;toast('You are injured. Heal with a potion or rest a day.','bad')}
}
function recoverCheck(){if(S.player.injuredUntil&&S.player.hp>=Math.ceil(maxHp()*0.25)){S.player.injuredUntil=null;toast('You have recovered from your injury.')}}
function heal(n){S.player.hp=Math.min(maxHp(),S.player.hp+n)}

/* ---------- quests ---------- */
const periodState=q=>{const k=periodKey(q.category);return q.progressKey===k?q.progress:0};
function isDone(q){if(q.cheat)return false;return q.category==='todo'?q.completed:periodState(q)>=q.target}
function completeQuest(id){
 const q=S.quests.find(x=>x.id===id);if(!q||isDone(q))return;lastDone=q.id;
 if(q.cheat){S.completions.push({key:q.id+'|'+Date.now()+'|'+Math.random(),id:q.id,name:q.name,cat:q.category,tag:'',day:dayKey(new Date()),t:Date.now()});addXp(q.xp,q.name);S.boss.hp=Math.max(0,S.boss.hp-BOSS_DMG[q.difficulty]);if(S.boss.hp===0)bossDefeated();checkBonus();updateStreak();save();render();return}
 const k=periodKey(q.category);if(q.progressKey!==k){q.progressKey=k;q.progress=0}
 q.progress++;
 if(q.progress<q.target){toast(`${q.name}: ${q.progress}/${q.target}`);save();render();return}
 if(q.category==='todo')q.completed=true;
 const ck=`${q.id}|${k}`; // one XP award per quest per period
 if(S.completions.some(c=>c.key===ck||(q.category!=='todo'&&c.pk===k&&c.cat===q.category&&c.name===q.name))){toast('XP for this quest was already earned this period')}else{
  S.completions.push({key:ck,pk:k,id:q.id,name:q.name,cat:q.category,tag:q.tag||'',day:dayKey(new Date()),t:Date.now()});
  addXp(q.xp,q.name);heal(S.settings.healPerQuest);recoverCheck();
  const bd=Math.round((BOSS_DMG[q.difficulty]||20));S.boss.hp=Math.max(0,S.boss.hp-bd);
  if(S.boss.hp===0)bossDefeated();
 }
 checkBonus();updateStreak();save();render();
}
function bossDefeated(){S.mats.wyrm_scale=(S.mats.wyrm_scale||0)+2;toast('Looted 2 Wyrm Scales');S.boss.defeated.push({name:S.boss.name,t:Date.now()});addXp(200,`Defeated ${S.boss.name}`);S.player.skillPoints++;
 S.boss.maxHp=Math.round(S.boss.maxHp*1.5);S.boss.hp=S.boss.maxHp;toast('Boss defeated! +1 skill point','gold')}
// Quests deliberately cannot be un-completed: that would allow XP exploits.
function counts(cat){const qs=S.quests.filter(q=>q.category===cat&&!q.archived&&!q.cheat);const done=qs.filter(isDone).length;return{done,total:qs.length}}

/* ---------- resets & missed damage ---------- */
function tick(){
 const now=new Date(),today=dayKey(now);
 const last=S.lastTick;
 if(last!==today){
  // evaluate every period that ended since last visit (cap lookback to 14 days)
  S.quests.filter(q=>q.category!=='todo'&&!q.archived&&q.createdKey).forEach(q=>{
   const pk=q.progressKey;if(!pk)return;
   const cur=periodKey(q.category);
   if(pk!==cur&&q.progress<q.target&&pk>=q.createdKey)damage(q.missHp,`Missed ${q.category}: ${q.name}`,`miss|${q.id}|${pk}`);
  });
  S.quests.forEach(q=>{if(q.category!=='todo'&&q.progressKey!==periodKey(q.category)){}});
  // missed days with no interaction at all
  if(last){const d=new Date(last+'T00:00');d.setDate(d.getDate()+1);let n=0;
   while(dayKey(d)<today&&n++<14){S.quests.filter(q=>q.category==='daily'&&!q.archived&&q.createdKey&&q.createdKey<=dayKey(d)&&q.progressKey!==dayKey(d)).forEach(q=>damage(q.missHp,`Missed daily: ${q.name}`,`miss|${q.id}|${dayKey(d)}`));d.setDate(d.getDate()+1)}
   const days=Math.min(14,Math.round((new Date(today+'T00:00')-new Date(last+'T00:00'))/864e5));
   heal(days*S.settings.regenPerDay);recoverCheck();
  }
  if(S.player.injuredUntil&&Date.now()>S.player.injuredUntil){S.player.injuredUntil=null;S.player.hp=Math.max(S.player.hp,Math.round(maxHp()/2));toast('You have recovered from your injury.')}
  S.lastTick=today;
 }
 weeklyPrep();if(S.bonus.day!==today)newBonus(today);
 // bad-habit penalties are applied at log time; here we only expire effects
 expireEffects();save();
}
function updateStreak(){
 const today=dayKey(new Date()),c=counts('daily');
 if(c.total&&c.done===c.total&&S.stats.lastStreakDay!==today){
  const y=new Date();y.setDate(y.getDate()-1);
  S.stats.streak=S.stats.lastStreakDay===dayKey(y)?S.stats.streak+1:1;
  S.stats.lastStreakDay=today;S.stats.bestStreak=Math.max(S.stats.bestStreak,S.stats.streak);
 }
}

/* ---------- daily bonus ---------- */
const BONUSES=[
 {id:'all',text:'Complete all daily quests',xp:50,test:()=>{const c=counts('daily');return[c.done,Math.max(c.total,1)]}},
 {id:'three',text:'Complete three quests today',xp:30,test:()=>[Math.min(3,todayCount()),3]},
 {id:'hard',text:'Complete a Hard or Very Hard quest',xp:30,test:()=>[todayDone(q=>DIFF[q.difficulty]>=35)?1:0,1]},
 {id:'todo',text:'Finish a to-do quest',xp:15,test:()=>[todayDone(q=>q.category==='todo')?1:0,1]}];
const todayCount=()=>S.completions.filter(c=>c.day===dayKey(new Date())).length;
const todayDone=f=>S.completions.some(c=>c.day===dayKey(new Date())&&f(S.quests.find(q=>q.id===c.id)||{}));
function newBonus(today){S.bonus.day=today;S.bonus.id=BONUSES[Math.floor(Math.random()*BONUSES.length)].id;S.bonus.claimed=false}
const curBonus=()=>BONUSES.find(b=>b.id===S.bonus.id)||BONUSES[0];
function checkBonus(){const b=curBonus(),[a,t]=b.test();if(a>=t&&!S.bonus.claimed){S.bonus.claimed=true;S.bonus.history.push({day:S.bonus.day,text:b.text,xp:b.xp});addXp(b.xp,`Bonus: ${b.text}`)}}

/* ---------- bad habits ---------- */
function logBad(id,amount){
 const h=S.bad.find(x=>x.id===id);if(!h)return;amount=Number(amount)||1;
 const entry={id:uid(),habit:id,amount,t:Date.now(),day:dayKey(new Date())};S.badLog.push(entry);
 const total=badToday(h);
 // penalty only when crossing the limit, once per day per habit; never on a single occurrence under target
 if(total>h.limit)damage(h.hp,`Over limit: ${h.name}`,`bad|${h.id}|${entry.day}`);
 else toast(`Logged ${h.name} (${total}/${h.limit} today)`);
 save();render();
}
const badToday=h=>S.badLog.filter(l=>l.habit===h.id&&l.day===dayKey(new Date())).reduce((a,l)=>a+l.amount,0);
function badStreak(h){let n=0;const d=new Date();while(n<365){const k=dayKey(d);if(k<h.createdKey)break;const t=S.badLog.filter(l=>l.habit===h.id&&l.day===k).reduce((a,l)=>a+l.amount,0);if(t>h.limit)break;n++;d.setDate(d.getDate()-1)}return n}
function claimBadReward(h){const s=badStreak(h);h.rewarded=h.rewarded||[];
 for(const [d,xp] of [[3,15],[7,40],[30,150]])if(s>=d&&!h.rewarded.includes(d)){h.rewarded.push(d);addXp(xp,`${d} days within target: ${h.name}`)}}

/* ---------- shop ---------- */
function buy(id){
 const r=S.rewards.find(x=>x.id===id);if(!r)return;
 if(spendable()<r.cost){toast('Not enough spendable XP','bad');return}
 if(r.type==='game'&&r.effect==='unlock'&&S.player.gameUnlocked){return}
 S.player.xpSpent+=r.cost;S.redemptions.unshift({t:Date.now(),name:r.name,cost:r.cost});
 if(r.effect==='heal'){S.cons[r.amount]=(S.cons[r.amount]||0)+1;toast('Added to your pack')}
 if(r.effect==='xpboost')S.effects.push({kind:'xpboost',until:Date.now()+r.hours*36e5});
 if(r.effect==='unlock'){S.player.gameUnlocked=true;S.player.everUnlocked=true}
 toast(`Purchased: ${r.name}`);save();render();
}

/* ---------- UI helpers ---------- */
function toast(t,kind=''){const d=document.createElement('div');d.className='toast '+(kind==='bad'?'bad':'');d.textContent=t;$('#toasts').append(d);setTimeout(()=>d.remove(),3200)}
const PAGES=['Dashboard','Quests','Bad Habits','Boss Board','Character','Health','Skill Tree','Equipment','Achievements','Rewards','Monster Hunts','Monster Journal','Hunt Prep','Statistics','Settings'];
let page='Dashboard';
function ring(label,c,color){const p=c.total?c.done/c.total:0;return`<div class="ring"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="45"/><circle class="fg" cx="50" cy="50" r="45" stroke="${color}" style="stroke-dashoffset:${283*(1-p)}"/></svg><b>${c.done}/${c.total}</b><div>${label} · ${Math.round(p*100)}%</div></div>`}
const bar=(cls,p)=>`<div class="bar ${cls}"><i style="width:${Math.max(0,Math.min(100,p*100))}%"></i></div>`;
function nav(){$('#nav').innerHTML=`<h2 style="padding:0 18px">Hunter's Ledger</h2>`+PAGES.map(p=>`<button class="${p===page?'on':''}" data-p="${p}">${p}</button>`).join('')}
document.addEventListener('click',e=>{const b=e.target.closest('[data-p]');if(b){page=b.dataset.p;render()}
 const a=e.target.closest('[data-a]');if(!a)return;const[act,id]=a.dataset.a.split(':');ACT[act]?.(id,a)});
document.addEventListener('submit',e=>{e.preventDefault();FORM[e.target.dataset.f]?.(Object.fromEntries(new FormData(e.target)),e.target)});

/* ---------- pages ---------- */
const V={
Dashboard(){
 const L=levelInfo(),p=S.player,b=curBonus(),[ba,bt]=b.test(),open=S.quests.filter(q=>q.category==='todo'&&!q.completed);
 return`<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><h1>${esc(p.name)}, Level ${L.level}</h1><button class="btn gold" data-a="quickadd:">+ Quick add quest</button></div>
 <div class="grid"><div class="panel"><h2>Character</h2><div style="display:flex;gap:12px;align-items:center"><div style="font-size:3.2rem">🧙</div><div><small>Rank: ${rank()}</small><br><small>Weapon: ${esc((ITEMS[S.equip.weapon]||{}).name||'none')}</small><br><small>Armour: ${esc((ITEMS[S.equip.armour]||{}).name||'none')}</small></div></div>
  <div>XP ${L.cur.toLocaleString()}/${L.next.toLocaleString()} <small>· ${(L.next-L.cur).toLocaleString()} to next level</small></div><div><small>Lifetime ${p.lifetimeXp.toLocaleString()} · spendable ${spendable().toLocaleString()}</small></div>${bar('xp',L.cur/L.next)}
  <div>HP ${p.hp}/${maxHp()}${p.injuredUntil?' <span class="tag">Injured (−20% XP)</span>':''}</div>${bar('hp',p.hp/maxHp())}
  <div>Streak: ${S.stats.streak} days (best ${S.stats.bestStreak}) · Skill points: ${p.skillPoints}</div>
  <div>Quests completed: ${S.completions.length}</div>
  <div style="margin-top:6px"><small>Status:</small> ${statusTags()}</div></div>
 <div class="panel"><h2>Daily bonus</h2><p>${b.text}</p>${bar('xp',ba/bt)}<small>${S.bonus.claimed?'Claimed':'Reward'}: ${b.xp} XP</small></div></div>
 <div class="panel"><div class="rings">${ring('Daily',counts('daily'),'#5fbf8a')}${ring('Weekly',counts('weekly'),'#5b9bd5')}${ring('Monthly',counts('monthly'),'#d4a84b')}</div></div>
 <div class="grid"><div class="panel"><h2>Boss: ${esc(S.boss.name)}</h2>${bar('boss',S.boss.hp/S.boss.maxHp)}<small>${S.boss.hp}/${S.boss.maxHp} HP</small></div>
 <div class="panel"><h2>To-do quests</h2>${open.map(q=>questRow(q)).join('')||'<small>No open to-dos. Add one in Quests.</small>'}</div></div>
 <div class="panel"><h2>Recent XP</h2>${S.feed.slice(0,6).map(f=>`<div class="row"><div class="g">${esc(f.text)}</div></div>`).join('')||'<small>Complete a quest to earn your first XP.</small>'}</div>
 <div class="grid"><div class="panel"><h2>Recent completions</h2>${S.completions.slice(-5).reverse().map(c=>`<div class="row"><div class="g">${esc(c.name)}<small>${c.cat} · ${c.day}</small></div></div>`).join('')||'<small>Nothing completed yet.</small>'}</div>
 <div class="panel"><h2>Bad habits</h2>${S.bad.map(h=>`<div class="row"><div class="g">${esc(h.name)}<small>${badToday(h)}/${h.limit} today · ${badStreak(h)} days within target</small></div></div>`).join('')||'<small>None tracked.</small>'}</div>
 <div class="panel"><h2>Rewards</h2>${S.rewards.filter(r=>!(r.effect==='unlock'&&p.gameUnlocked)).sort((a,b)=>a.cost-b.cost).slice(0,4).map(r=>`<div class="row"><div class="g">${esc(r.name)}<small>${r.cost.toLocaleString()} XP${r.cost>spendable()?' · need '+(r.cost-spendable()).toLocaleString()+' more':''}</small></div><button class="btn sm gold" data-a="buy:${r.id}" ${r.cost>spendable()?'disabled':''}>Buy</button></div>`).join('')}</div>
 <div class="panel"><h2>Recent achievements</h2>${Object.entries(S.ach).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([id])=>{const a=ACH.find(x=>x.id===id);return a?`<div class="row"><div style="font-size:1.4rem">${a.icon}</div><div class="g">${a.name}<small>${a.desc}</small></div></div>`:''}).join('')||'<small>None yet.</small>'}</div>
 ${huntsPanel()}${prepPanel()}</div>`},
Quests(){
 const sec=(cat,label)=>`<div class="panel"><h2>${label}</h2>${S.quests.filter(q=>q.category===cat&&!q.archived&&!(cat==='todo'&&q.completed)).sort(byDue).map(questRow).join('')||'<small>None yet.</small>'}</div>`;
 return`<h1>Quests</h1>${S.quests.length?'':`<div class="panel"><p>New here? Add the example quests from the brief to get started, then edit or delete them.</p><button class="btn gold" data-a="seed:">Add example quests</button></div>`}<div class="panel"><h2>New quest</h2><form data-f="quest">
 <div><label>Name</label><input name="name" required></div><div><label>Description</label><input name="desc"></div>
 <div><label>Category</label><select name="category"><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="todo">To-do</option></select></div>
 <div><label>Difficulty</label><select name="difficulty">${Object.keys(DIFF).map(d=>`<option ${d==='Medium'?'selected':''}>${d}</option>`).join('')}</select></div>
 <div><label>Custom XP (optional)</label><input name="xp" type="number" min="1"></div>
 <div><label>Times per period</label><input name="target" type="number" min="1" value="1"></div>
 <div><label>Habit type (helps hunts)</label><select name="tag"><option value="">None</option><option value="exercise">Exercise</option><option value="reading">Reading</option><option value="organise">Organisation</option><option value="sleep">Sleep</option></select></div>
 <div><label>Icon</label><input name="icon" maxlength="2" placeholder="⚔"></div>
 <div><label>Due date (optional)</label><input name="due" type="date"></div>
 <div><label>HP lost if missed</label><input name="missHp" type="number" min="0" placeholder="category default"></div>
 <button class="btn gold">Add quest</button></form></div>
 ${sec('daily','Daily')}${sec('weekly','Weekly')}${sec('monthly','Monthly')}${sec('todo','To-do')}${completedTodos()}<div class="panel"><small>Want the example quests from the brief?</small> <button class="btn sm" data-a="seed:">Add example quests</button> <small>(skips ones you already have)</small></div>`},
'Bad Habits'(){
 return`<h1>Bad habits</h1><div class="panel"><h2>Track a habit to reduce</h2><form data-f="bad">
 <div><label>Name</label><input name="name" required></div><div><label>Goal</label><input name="goal" placeholder="Under 30 min a day"></div>
 <div><label>Daily limit</label><input name="limit" type="number" min="0" value="1"></div><div><label>Unit</label><input name="unit" value="times"></div>
 <div><label>HP penalty when over limit</label><input name="hp" type="number" min="0" value="3"></div>
 <button class="btn gold">Add habit</button></form></div>
 ${S.bad.map(h=>{const t=badToday(h);return`<div class="panel"><h2>${esc(h.name)}</h2><small>${esc(h.goal)}</small>
 <div>Today: ${t}/${h.limit} ${esc(h.unit)} · ${badStreak(h)} days within target</div>${bar(t>h.limit?'hp':'xp',h.limit?t/h.limit:1)}
 <form data-f="badlog" style="margin-top:8px"><input type="hidden" name="id" value="${h.id}"><div><label>Amount</label><input name="amount" type="number" min="1" value="1"></div><button class="btn">Log occurrence</button><button type="button" class="btn ghost" data-a="delbad:${h.id}">Delete</button></form></div>`}).join('')||'<div class="panel"><small>No habits tracked yet. One slip is not failure; improvement is the goal.</small></div>'}`},
'Boss Board'(){return`<h1>Boss board</h1><div class="panel"><h2>${esc(S.boss.name)}</h2>${bar('boss',S.boss.hp/S.boss.maxHp)}<div>${S.boss.hp} HP left of ${S.boss.maxHp}</div>
 <small>Each quest deals damage by difficulty: ${Object.entries(BOSS_DMG).map(([k,v])=>k+' '+v).join(', ')}.</small></div>
 <div class="panel"><h2>Defeated</h2>${S.boss.defeated.map(d=>`<div class="row"><div class="g">${esc(d.name)}<small>${new Date(d.t).toLocaleDateString()}</small></div></div>`).join('')||'<small>None yet.</small>'}</div>`},
Rewards(){
 const row=r=>`<div class="row"><div class="g"><strong>${esc(r.name)}</strong><small>${r.cost} XP</small></div><button class="btn sm gold" data-a="buy:${r.id}" ${spendable()<r.cost?'disabled':''}>Buy</button>${r.custom?`<button class="btn sm ghost" data-a="delrew:${r.id}">✕</button>`:''}</div>`;
 return`<h1>Reward shop</h1><div class="panel">Spendable XP: <strong>${spendable()}</strong> <small>(spending never lowers your level)</small></div>
 <div class="grid"><div class="panel"><h2>Real-life rewards</h2>${S.rewards.filter(r=>r.type==='real').map(row).join('')}
 <form data-f="reward" style="margin-top:10px"><div><label>Custom reward</label><input name="name" required></div><div><label>XP cost</label><input name="cost" type="number" min="1" required></div><button class="btn">Add</button></form></div>
 <div class="panel"><h2>In-game rewards</h2>${S.rewards.filter(r=>r.type==='game'&&!(r.effect==='unlock'&&S.player.gameUnlocked)).map(row).join('')}</div></div>
 <div class="panel"><h2>History</h2>${S.redemptions.slice(0,10).map(r=>`<div class="row"><div class="g">${esc(r.name)} <small>−${r.cost} XP · ${new Date(r.t).toLocaleString()}</small></div></div>`).join('')||'<small>No purchases.</small>'}</div>`},
Statistics(){
 const days=[];for(let i=27;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const k=dayKey(d);days.push([k,S.completions.filter(c=>c.day===k).length])}
 const mx=Math.max(1,...days.map(d=>d[1]));
 return`<h1>Statistics</h1><div class="grid"><div class="panel"><h2>Progress</h2>
 <div>Lifetime XP: ${S.player.lifetimeXp}</div><div>Spendable XP: ${spendable()}</div><div>XP spent: ${S.player.xpSpent}</div>
 <div>Quests completed: ${S.completions.length}</div><div>Current streak: ${S.stats.streak}</div><div>Longest streak: ${S.stats.bestStreak}</div>
 <div>Bosses defeated: ${S.boss.defeated.length}</div></div>
 <div class="panel"><h2>Completion rates</h2>${['daily','weekly','monthly'].map(c=>{const x=counts(c);return`<div>${c}: ${x.done}/${x.total}</div>`+bar('xp',x.total?x.done/x.total:0)}).join('')}</div></div>
 <div class="panel"><h2>Last 28 days</h2><div style="display:grid;grid-template-columns:repeat(14,1fr);gap:4px">${days.map(([k,n])=>`<div title="${k}: ${n}" style="aspect-ratio:1;border-radius:3px;background:rgba(95,191,138,${n?0.25+0.75*n/mx:0.07})"></div>`).join('')}</div></div>
 <div class="panel"><h2>Damage history</h2>${S.damageLog.slice(0,10).map(d=>`<div class="row"><div class="g">−${d.amount} HP · ${esc(d.why)}<small>${new Date(d.t).toLocaleString()}</small></div></div>`).join('')||'<small>No damage taken.</small>'}</div>`},
Settings(){const s=S.settings;return`<h1>Settings</h1><div class="panel"><form data-f="settings">
 <div><label>Character name</label><input name="name" value="${esc(S.player.name)}"></div>
 <div><label>Base max HP</label><input name="maxHp" type="number" min="20" value="${s.maxHp}"></div>
 <div><label>Daily HP regeneration</label><input name="regenPerDay" type="number" min="0" value="${s.regenPerDay}"></div>
 <div><label>Default HP lost: missed daily</label><input name="missHpDaily" type="number" min="0" value="${s.missHpDaily}"></div>
 <div><label>Default HP lost: missed weekly</label><input name="missHpWeekly" type="number" min="0" value="${s.missHpWeekly}"></div>
 <div><label>Default HP lost: missed monthly</label><input name="missHpMonthly" type="number" min="0" value="${s.missHpMonthly}"></div>
 <div><label>HP healed per completed quest</label><input name="healPerQuest" type="number" min="0" value="${s.healPerQuest}"></div>
 <div><label>Penalty strength (0–2)</label><input name="penaltyScale" type="number" step="0.1" min="0" max="2" value="${s.penaltyScale}"></div>
 <div><label>Week starts on</label><select name="weekStart">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d,i)=>`<option value="${i}" ${i===s.weekStart?'selected':''}>${d}</option>`).join('')}</select></div>
 <div><label>Sound effects</label><select name="sound"><option value="1" ${s.sound?'selected':''}>On</option><option value="0" ${!s.sound?'selected':''}>Off</option></select></div>
 <div><label>Animations</label><select name="anim"><option value="1" ${s.anim?'selected':''}>On</option><option value="0" ${!s.anim?'selected':''}>Off</option></select></div>
 <div><label>Penalties</label><select name="penalties"><option value="1" ${s.penalties?'selected':''}>Enabled</option><option value="0" ${!s.penalties?'selected':''}>Disabled</option></select></div>
 <button class="btn gold">Save settings</button></form></div>
 <div class="panel"><h2>Backup</h2><button class="btn" data-a="export:">Export JSON</button> <label class="btn ghost" style="display:inline-block">Import JSON<input type="file" accept=".json" id="imp" style="display:none"></label>
 <button class="btn ghost" data-a="reset:">Reset everything</button><p><small>Saves live in this browser only. Private or incognito windows erase them when closed, so export a JSON backup before you leave.</small></p></div>`},
'Monster Journal'(){return journalView()},
'Monster Hunts'(){const H=S.hunt;if(C)return combatView();
 if(!S.player.gameUnlocked){const r=S.rewards.find(x=>x.effect==='unlock');return`<h1>Monster hunts</h1><div class="panel"><h2>The hunting lodge is closed</h2><p>Buy a hunting licence for ${r.cost} XP. It opens the world for one hunt and is spent when you win, so you'll need to earn another. Your level is not affected. You have ${spendable()} spendable XP.</p><button class="btn gold" data-a="buy:${r.id}" ${spendable()<r.cost?'disabled':''}>Unlock for ${r.cost} XP</button></div>`}
 return`<h1>Monster hunts</h1><div class="panel">${Object.entries(HUNTS).map(([k,h])=>`<button class="btn sm ${S.active===k?'gold':'ghost'}" data-a="sethunt:${k}" ${!unlocked(k)?'disabled':''}>${h.title}</button> `).join('')}<small>Each contract unlocks after you defeat the previous monster.</small></div><div class="panel"><canvas id="cv" width="640" height="360" style="width:100%;max-width:640px;background:#000;border:1px solid var(--edge)"></canvas>
 <div id="hint" style="min-height:1.5em;color:var(--gold)"></div><div id="dlg" class="panel" style="display:none"></div>
 <div>Move: arrow keys or WASD · Interact: E or Space &nbsp; <span class="pad"><button class="btn ghost" data-k="L">◀</button><button class="btn ghost" data-k="U">▲</button><button class="btn ghost" data-k="D">▼</button><button class="btn ghost" data-k="R">▶</button> <button class="btn gold" data-a="act:">Interact</button></span></div></div>
 <div class="grid"><div class="panel"><h2>Contract: ${HUNTS[S.active].title}</h2>${H.done?`<p>Complete. ${HUNTS[S.active].done}</p><button class="btn gold" data-a="fight:">Hunt the ${HUNTS[S.active].mon.name}</button>`:H.started?`<p>Follow the trail and gather every clue. Research reveals its moves and weak point; fighting blind means a tougher monster.</p><button class="btn ghost" data-a="fight:">Ambush it now (${Math.round(S.hunt.clues.length/CLUES.length*100)}% researched)</button>`:`<p>Speak to ${HUNTS[S.active].giver}.</p>`}
 ${S.hs.scroll>0&&H.started&&!H.done?`<button class="btn sm" data-a="scroll:">Read investigation scroll ×${S.hs.scroll}</button>`:''}<div>Clues: ${H.clues.length}/${CLUES.length}</div>${bar('xp',H.clues.length/CLUES.length)}
 ${CLUES.filter(c=>H.clues.includes(c.id)).map(c=>`<div class="row"><div class="g"><strong>${c.name}</strong><small>${c.text}</small></div></div>`).join('')}</div>
 <div class="panel"><h2>Hunter's journal</h2>${H.log.slice(0,12).map(l=>`<div class="row"><div class="g">${esc(l.text)}<small>${new Date(l.t).toLocaleString()}</small></div></div>`).join('')||'<small>Your adventure begins in the village.</small>'}</div></div>`},
Health(){const p=S.player,rested=p.lastRest===dayKey(new Date());
 const pots=Object.entries(S.cons).filter(([,n])=>n>0);
 return`<h1>Health</h1><div class="grid"><div class="panel"><h2>${p.hp}/${maxHp()} HP</h2>${bar('hp',p.hp/maxHp())}
 ${p.injuredUntil?`<div><span class="tag">Injured</span> −20% XP until you reach ${Math.ceil(maxHp()*.25)} HP (or ${new Date(p.injuredUntil).toLocaleString()})</div>`:'<div>No injuries.</div>'}
 ${S.effects.map(e=>`<div><span class="tag">${e.kind==='rested'?'Rested (+10% XP)':'XP boost'}</span> until ${new Date(e.until).toLocaleString()}</div>`).join('')}
 <p><button class="btn gold" data-a="rest:" ${rested?'disabled':''}>${rested?'Rested today':'Rest: heal 10% and +10% XP for 12h'}</button></p>
 <small>Recovery: +${S.settings.healPerQuest} HP per completed quest, +${S.settings.regenPerDay} HP per day, potions and rest. Penalties are ${S.settings.penalties?'on':'off'} (change in Settings).</small></div>
 <div class="panel"><h2>Potions</h2>${pots.map(([a,n])=>`<div class="row"><div class="g">Healing potion (+${a} HP) ×${n}</div><button class="btn sm" data-a="usepot:${a}" ${p.hp>=maxHp()?'disabled':''}>Use</button></div>`).join('')||'<small>None. Buy some in the reward shop.</small>'}</div></div>
 <div class="panel"><h2>Damage history</h2>${S.damageLog.slice(0,30).map(d=>`<div class="row"><div class="g">−${d.amount} HP · ${esc(d.why)}<small>${new Date(d.t).toLocaleString()}</small></div></div>`).join('')||'<small>No damage taken.</small>'}</div>`},
Character(){const L=levelInfo(),p=S.player;const slot=s=>{const id=S.equip[s];return`<div class="row"><div class="g"><strong>${s}</strong><small>${id?esc(ITEMS[id].name)+' · '+itemStats(ITEMS[id]):'Empty'}</small></div>${id?`<button class="btn sm ghost" data-a="unequip:${id}">Unequip</button>`:''}</div>`};
 return`<h1>${esc(p.name)}</h1><div class="grid"><div class="panel"><div style="font-size:4rem">🧙</div><div>Level ${L.level} · XP ${L.cur}/${L.next}</div>${bar('xp',L.cur/L.next)}<div>HP ${p.hp}/${maxHp()}</div>${bar('hp',p.hp/maxHp())}
 <div>Skill points: ${p.skillPoints}</div><div>Gear bonus: +${bonus('hp')} HP, +${bonus('xp')}% XP</div><div>Skills now shape your combat. See the Skill Tree.</div></div>
 <div class="panel"><h2>Equipped</h2>${['weapon','armour','accessory'].map(slot).join('')}</div></div>`},
'Skill Tree'(){return`<h1>Skill tree</h1><div class="panel">Skill points: <strong>${S.player.skillPoints}</strong> (earned from levelling, achievements and bosses) <button class="btn sm ghost" data-a="respec:">Reset skills (100 XP)</button></div>
 <div class="grid">${Object.entries(SKILLS).map(([id,k])=>`<div class="panel"><h2>${k.icon} ${k.name}</h2><small>${k.desc}</small><div>Level ${sk(id)}/${k.max}</div>${bar('xp',sk(id)/k.max)}<button class="btn sm gold" data-a="skill:${id}" ${S.player.skillPoints<1||sk(id)>=k.max?'disabled':''}>Upgrade (1 point)</button></div>`).join('')}</div>`},
Equipment(){const eq=Object.values(S.equip);
 const row=(id,btns)=>{const it=ITEMS[id];return`<div class="row"><div class="g"><strong>${esc(it.name)}</strong> <span class="tag">${it.rarity}</span><small>${it.slot} · lvl ${it.lvl} · ${itemStats(it)}</small></div>${btns}</div>`};
 return`<h1>Equipment</h1><div class="panel"><h2>Inventory</h2>${S.inv.map(id=>row(id,eq.includes(id)?`<button class="btn sm ghost" data-a="unequip:${id}">Unequip</button>`:`<button class="btn sm" data-a="equip:${id}">Equip</button>`)).join('')||'<small>Nothing owned yet. Buy gear below.</small>'}</div>
 <div class="panel"><h2>Shop (spendable XP: ${spendable()})</h2>${Object.keys(ITEMS).filter(id=>!RECIPES[id]&&!S.inv.includes(id)).map(id=>row(id,`<button class="btn sm gold" data-a="buyitem:${id}" ${spendable()<ITEMS[id].cost?'disabled':''}>${ITEMS[id].cost} XP</button>`)).join('')||'<small>Sold out.</small>'}</div>
 <div class="panel"><h2>Crafting</h2><div>Materials: ${Object.entries(S.mats).filter(([,n])=>n>0).map(([k,n])=>k.replace('_',' ')+' ×'+n).join(', ')||'none yet'} <small>(from bosses and hunts)</small></div>${Object.entries(RECIPES).map(([id,r])=>row(id,S.inv.includes(id)?'<span class="tag">Crafted</span>':`<button class="btn sm gold" data-a="craft:${id}" ${(S.mats[r.mat]||0)<r.n?'disabled':''}>${r.n} ${r.mat.replace('_',' ')}</button>`)).join('')}</div>`},
Achievements(){return`<h1>Trophy room</h1><div class="grid">${ACH.map(a=>{const[c,t]=a.p(),u=S.ach[a.id];return`<div class="panel" style="${u?'border-color:var(--gold)':'opacity:.65'}"><h2>${u?a.icon:'🔒'} ${a.name}</h2><small>${a.desc} · Reward: ${a.xp} XP${a.sp?' + 1 skill point':''}</small>${bar('xp',Math.min(1,c/t))}<small>${Math.min(c,t)}/${t}</small></div>`}).join('')}</div>`}
};
function questRow(q){const done=isDone(q),pr=q.category==='todo'?(q.completed?1:0):periodState(q);
 return`<div class="row ${done?'done':''} ${lastDone===q.id?'flash':''}"><div style="font-size:1.4rem">${esc(q.icon||'⚔')}</div><div class="g"><strong>${esc(q.name)}</strong><small>${esc(q.desc||'')} ${q.target>1?`· ${pr}/${q.target}`:''} · ${q.xp.toLocaleString()} XP · ${q.difficulty}${q.category!=='todo'?' · −'+q.missHp+' HP if missed':''}${q.due?(!isDone(q)&&q.due<dayKey(new Date())?' · overdue (was due '+q.due+')':' · due '+q.due):''}</small></div>
 <button class="btn sm gold" data-a="done:${q.id}" ${done?'disabled':''}>${done?'Done':q.target>1?'+1':'Complete'}</button><button class="btn sm ghost" data-a="editq:${q.id}">Edit</button><button class="btn sm ghost" data-a="delq:${q.id}">✕</button></div>`}

const ACT={
 done:id=>completeQuest(id),
 delq:id=>{if(confirm('Delete this quest? Earned XP is kept.')){S.quests=S.quests.filter(q=>q.id!==id);save();render()}},
 delbad:id=>{S.bad=S.bad.filter(h=>h.id!==id);save();render()},
 delrew:id=>{S.rewards=S.rewards.filter(r=>r.id!==id);save();render()},
 stam:()=>{if(!C||C.done||S.hs.stam<1)return;S.hs.stam--;C.en+=2;save();render()},
 scroll:()=>{const c=CLUES.find(avail);if(!c||S.hs.scroll<1||dc.length)return;S.hs.scroll--;near={id:c.id,clue:c};interact();save()},
 sethunt:id=>{if(!HUNTS[id]||!unlocked(id)){toast('Defeat the previous monster first','bad');return}S.active=id;setActive(id);save();render()},
 deckup:id=>{const c=S.deckCfg[id]??S.cards[id];S.deckCfg[id]=Math.min(S.cards[id],c+1);save();render()},
 deckdn:id=>{if(deckSize()<=8){toast('A deck needs at least 8 cards','bad');return}const c=S.deckCfg[id]??S.cards[id];S.deckCfg[id]=Math.max(0,c-1);save();render()},
 tgt:k=>{if(C&&!C.done&&PARTS[k]&&!C.brk[k]){C.tgt=k;render()}},
 fight:()=>fight(),play:i=>playCard(+i),endturn:()=>endTurn(),retreat:()=>{C=null;render()},closefight:()=>{C=null;render()},
 rest:()=>{const t=dayKey(new Date());if(S.player.lastRest===t)return;S.player.lastRest=t;heal(Math.ceil(maxHp()*0.1));S.effects.push({kind:'rested',until:Date.now()+12*36e5});recoverCheck();toast('You rest and feel better.');save();render()},
 usepot:a=>{if(!S.cons[a])return;S.cons[a]--;heal(+a);recoverCheck();save();render()},
 editq:id=>{editId=id;render();scrollTo(0,0)},
 seed:()=>seedQuests(),
 canceledit:()=>{editId=null;render()},
 quickadd:()=>{page='Quests';editId=null;render();setTimeout(()=>{const i=document.querySelector('form[data-f=quest] input[name=name]');if(i&&i.focus)i.focus()},0)},
 buy:id=>buy(id),jsel:id=>{jsel=id;render()},jf:id=>{jf=id;render()},dlg:i=>pickChoice(+i),act:()=>interact(),
 equip:id=>{const it=ITEMS[id];if(levelInfo().level<it.lvl){toast(`Requires level ${it.lvl}`,'bad');return}S.equip[it.slot]=id;clampHp();save();render()},
 unequip:id=>{delete S.equip[ITEMS[id].slot];clampHp();save();render()},
 buyitem:id=>{const it=ITEMS[id];if(S.inv.includes(id)||spendable()<it.cost){toast('Cannot buy','bad');return}S.player.xpSpent+=it.cost;S.inv.push(id);S.redemptions.unshift({t:Date.now(),name:it.name,cost:it.cost});toast('Bought '+it.name);save();render()},
 craft:id=>{const r=RECIPES[id];if(S.inv.includes(id)||(S.mats[r.mat]||0)<r.n){toast('Missing materials','bad');return}S.mats[r.mat]-=r.n;S.inv.push(id);toast('Crafted '+ITEMS[id].name);save();render()},
 skill:id=>{const k=SKILLS[id];if(S.player.skillPoints<1||sk(id)>=k.max){toast('Cannot upgrade','bad');return}S.player.skillPoints--;S.skills[id]=sk(id)+1;save();render()},
 respec:()=>{const c=100;if(spendable()<c){toast('Respec costs 100 spendable XP','bad');return}const n=Object.values(S.skills).reduce((a,b)=>a+b,0);if(!n)return;S.player.xpSpent+=c;S.player.skillPoints+=n;S.skills={};clampHp();save();render()},
 export:()=>{S.lastExport=Date.now();save();updateBanner();const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(S,null,1)],{type:'application/json'}));a.download=`hunters-ledger-${dayKey(new Date())}.json`;a.click()},
 reset:()=>{if(confirm('Erase ALL data? This cannot be undone.')){localStorage.removeItem(SAVE_KEY);S=migrate(defaultState());setActive(S.active);tick();render()}}
};
const FORM={
 quest:f=>{if(f.id)return editQuest(f);const cat=f.category;S.quests.push({id:uid(),name:f.name.trim(),desc:f.desc,category:cat,difficulty:f.difficulty,xp:Number(f.xp)||DIFF[f.difficulty],
  target:cat==='todo'?1:Math.max(1,Number(f.target)||1),icon:f.icon,due:f.due,missHp:f.missHp===''?(cat==='todo'?0:S.settings['missHp'+({daily:'Daily',weekly:'Weekly',monthly:'Monthly'}[cat])]):Math.max(0,Number(f.missHp)||0),progress:0,progressKey:periodKey(cat),createdKey:periodKey(cat),completed:false,tag:f.tag||''});applyCheat(S.quests[S.quests.length-1]);save();render()},
 bad:f=>{S.bad.push({id:uid(),name:f.name.trim(),goal:f.goal,limit:Number(f.limit)||0,unit:f.unit,hp:Number(f.hp)||0,createdKey:dayKey(new Date()),rewarded:[]});save();render()},
 badlog:f=>logBad(f.id,f.amount),
 reward:f=>{S.rewards.push({id:uid(),name:f.name.trim(),cost:Number(f.cost),type:'real',custom:true});save();render()},
 settings:f=>{S.player.name=f.name||'Hunter';S.settings.maxHp=Number(f.maxHp)||100;S.settings.regenPerDay=Number(f.regenPerDay)||0;
  S.settings.penaltyScale=Number(f.penaltyScale);S.settings.weekStart=Number(f.weekStart);S.settings.penalties=f.penalties==='1';S.settings.sound=f.sound==='1';S.settings.anim=f.anim==='1';
  ['missHpDaily','missHpWeekly','missHpMonthly','healPerQuest'].forEach(k=>S.settings[k]=Math.max(0,Number(f[k])||0));S.player.hp=Math.min(S.player.hp,maxHp());save();toast('Settings saved');render()}
};
function render(){checkAch();checkJournal();nav();S.bad.forEach(claimBadReward);updateBanner();const old=snapUI();$('#view').innerHTML=V[page]();lastDone=null;animateUI(old);fillEdit();if(document.body.classList)document.body.classList.toggle('noanim',!S.settings.anim);if(page==='Monster Hunts')startGame();else stopGame();
 const imp=$('#imp');if(imp)imp.onchange=ev=>{const r=new FileReader();r.onload=()=>{try{S=migrate(JSON.parse(r.result));setActive(S.active);save();tick();toast('Import complete');render()}catch(e){toast('That file is not a valid save','bad')}};r.readAsText(ev.target.files[0])}}
const ITEMS={
 iron_sword:{name:'Iron Sword',slot:'weapon',rarity:'Common',lvl:1,hp:0,xp:2,cost:80},
 hunter_bow_axe:{name:'Hunter\'s Axe',slot:'weapon',rarity:'Uncommon',lvl:3,hp:5,xp:3,cost:200},
 leather_vest:{name:'Leather Vest',slot:'armour',rarity:'Common',lvl:1,hp:15,xp:0,cost:80},
 chain_mail:{name:'Chain Mail',slot:'armour',rarity:'Rare',lvl:4,hp:30,xp:0,cost:300},
 lucky_charm:{name:'Lucky Charm',slot:'accessory',rarity:'Uncommon',lvl:2,hp:0,xp:5,cost:250},
 wyrm_blade:{name:'Wyrmfang Blade',slot:'weapon',rarity:'Epic',lvl:5,hp:10,xp:8,cost:0},
 wyrm_armour:{name:'Wyrmscale Armour',slot:'armour',rarity:'Epic',lvl:5,hp:50,xp:3,cost:0},
 thorn_cuirass:{name:'Thornmaw Cuirass',slot:'armour',rarity:'Rare',lvl:3,hp:35,xp:2,cost:0},
 thorn_spear:{name:'Thorn Spear',slot:'weapon',rarity:'Rare',lvl:3,hp:5,xp:6,cost:0}};
const RECIPES={wyrm_blade:{mat:'wyrm_scale',n:4},wyrm_armour:{mat:'wyrm_scale',n:6},thorn_cuirass:{mat:'thorn_scale',n:4},thorn_spear:{mat:'thorn_scale',n:3}};
const SKILLS={str:{name:'Breaker',icon:'🔨',max:3,desc:'Every attack adds +4 per level to the part-break meter of the part you target, so tails and heads snap sooner.'},
 int:{name:'Analyst',icon:'📖',max:2,desc:'Draw +1 card at the start of every turn, per level.'},
 dis:{name:'Focus',icon:'🧘',max:3,desc:'Unspent energy carries over: keep up to 1 per level into your next turn.'},
 end:{name:'Bulwark',icon:'🛡',max:3,desc:'Keep 25% per level of your unused block at the start of your next turn.'},
 trk:{name:'Keen Eye',icon:'👁',max:2,desc:'Level 1: read monster moves after researching a third of the clues. Level 2: reveal the weak part after half.'},
 ls:{name:'Last Stand',icon:'🔥',max:1,desc:'Below 30% HP you gain +2 energy each turn.'}};
const sk=id=>S.skills[id]||0;
const bonus=stat=>Object.values(S.equip).reduce((a,id)=>a+((ITEMS[id]||{})[stat]||0),0);
const itemStats=it=>[it.hp?`+${it.hp} HP`:'',it.xp?`+${it.xp}% XP`:'',it.atk?`+${it.atk} card damage`:'',it.def?`+${it.def} block each turn`:''].filter(Boolean).join(', ')||'no bonus';
function clampHp(){S.player.hp=Math.min(S.player.hp,maxHp())}
const nQ=()=>S.completions.length;
const ACH=[
 {id:'q1',icon:'🗡',name:'First Blood',desc:'Complete 1 quest',xp:10,p:()=>[nQ(),1]},
 {id:'q50',icon:'⚒',name:'Journeyman',desc:'Complete 50 quests',xp:75,p:()=>[nQ(),50]},
 {id:'q100',icon:'🏅',name:'Veteran',desc:'Complete 100 quests',xp:150,sp:1,p:()=>[nQ(),100]},
 {id:'q500',icon:'👑',name:'Legend',desc:'Complete 500 quests',xp:500,sp:1,p:()=>[nQ(),500]},
 {id:'s3',icon:'🔥',name:'Kindled',desc:'3-day streak',xp:30,p:()=>[S.stats.bestStreak,3]},
 {id:'s7',icon:'🌟',name:'Unbroken',desc:'7-day streak',xp:100,sp:1,p:()=>[S.stats.bestStreak,7]},
 {id:'s30',icon:'🌋',name:'Relentless',desc:'30-day streak',xp:400,sp:1,p:()=>[S.stats.bestStreak,30]},
 {id:'l5',icon:'📈',name:'Rising Hunter',desc:'Reach level 5',xp:50,p:()=>[levelInfo().level,5]},
 {id:'l10',icon:'🏔',name:'Seasoned',desc:'Reach level 10',xp:150,sp:1,p:()=>[levelInfo().level,10]},
 {id:'sk1',icon:'✨',name:'First Skill',desc:'Unlock your first skill',xp:20,p:()=>[Object.values(S.skills).reduce((a,b)=>a+b,0),1]},
 {id:'gear',icon:'🛡',name:'Fully Kitted',desc:'Equip weapon, armour and accessory',xp:60,p:()=>[Object.keys(S.equip).length,3]},
 {id:'prep1',icon:'📜',name:'Prepared',desc:'Receive your first weekly hunting report',xp:40,p:()=>[S.prep?1:0,1]},
 {id:'win5',icon:'🏹',name:'Seasoned Hunter',desc:'Win 5 hunts',xp:150,sp:1,p:()=>[Object.values(S.mon).reduce((a,x)=>a+x.wins,0),5]},
 {id:'win3',icon:'🐊',name:'Bog Breaker',desc:'Defeat the Bogmother',xp:200,sp:1,p:()=>[S.mon.mire.wins>0?1:0,1]},
 {id:'win2',icon:'🐲',name:'Wyrmbane',desc:'Defeat the Cinderback Wyrm',xp:150,sp:1,p:()=>[S.mon.cinder.wins>0?1:0,1]},
 {id:'win1',icon:'⚔',name:'First Hunt',desc:'Defeat your first monster',xp:75,sp:1,p:()=>[S.mon.thornmaw.wins>0?1:0,1]},
 {id:'flaw',icon:'💎',name:'Untouched',desc:'Defeat a monster without taking damage',xp:100,p:()=>[S.hunt.flawless?1:0,1]},
 {id:'inv1',icon:'🔍',name:'Tracker',desc:'Complete your first investigation',xp:50,p:()=>[S.hunt.done?1:0,1]},
 {id:'allclues',icon:'👣',name:'Every Clue',desc:'Discover every clue in an investigation',xp:50,p:()=>[S.hunt.clues.length,CLUES.length]},
 {id:'boss1',icon:'🐉',name:'Wyrm Slayer',desc:'Defeat your first boss',xp:100,sp:1,p:()=>[S.boss.defeated.length,1]},
 {id:'bad7',icon:'🌱',name:'Steady Will',desc:'7 days within a bad-habit target',xp:80,p:()=>[Math.max(0,...S.bad.map(badStreak)),7]}];
function checkAch(){let ch=false;ACH.forEach(a=>{if(S.ach[a.id])return;const[c,t]=a.p();if(c>=t){S.ach[a.id]=Date.now();if(a.sp)S.player.skillPoints++;addXp(a.xp,`Achievement: ${a.name}`);ch=true}});if(ch)save()}
/* ---------- Stage 3: monster hunting ---------- */
const keys={},cl=(v,a,b)=>Math.max(a,Math.min(b,v));let raf=0,near=null,dc=[];
let NPCS={edda:{n:'Edda',x:210,y:130,c:'#d4a84b',node:()=>eddaNode()},bram:{n:'Bram',x:140,y:290,c:'#5b9bd5',node:()=>bramNode()}};
let CLUES=[
 {id:'prints',x:330,y:250,name:'Huge footprints',text:'Deep three-toed prints a metre long. Something very heavy walks on two legs and drags a tail.'},
 {id:'branches',x:520,y:150,need:'prints',name:'Broken branches',text:'Branches snapped four metres up. The creature is enormous and heads east, away from the road.'},
 {id:'scratch',x:620,y:280,need:'branches',name:'Scratched tree',text:'Claw gouges high on the bark mark territory. From the spacing, about five metres tall.'},
 {id:'dung',x:740,y:170,need:'scratch',name:'Dung',text:'Full of wool and bone fragments. A meat-eater, feeding on livestock. Not a bear.'},
 {id:'remains',x:850,y:290,need:'dung',name:'Animal remains',text:'A sheep bitten clean through. Powerful jaws, and it kills where it hunts.'},
 {id:'nest',x:940,y:200,need:'remains',name:'Nesting hollow',text:'Flattened bracken and shed thorny scales. This is the den of the Thornmaw Stalker.'}];
const TREES=(()=>{let s=7;const r=()=>(s=s*16807%2147483647)/2147483647,a=[];for(let i=0;i<70;i++)a.push([400+r()*600,20+r()*320]);return a})();
const hlog=t=>{S.hunt.log.unshift({t:Date.now(),text:t});save()};
const avail=c=>S.hunt.started&&!S.hunt.clues.includes(c.id)&&(!c.need||S.hunt.clues.includes(c.need));
const bye=t=>({text:t,choices:[{t:'Continue'}]});
function eddaNode(){const H=S.hunt;
 if(H.done)return bye('The Stalker has a name now, thanks to you. My sheep sleep soundly.');
 if(H.started)return bye('Follow the tracks east, past the well. Be careful out there.');
 return{text:'Three nights, six sheep gone. Will you look into it?',choices:[
  {t:"I'll investigate.",act:()=>{H.started=true;hlog("Accepted Edda's contract: the vanishing sheep")},next:()=>bye('Thank you. Start with the mud east of the village.')},
  {t:'What did you see?',next:()=>({text:'Heavy thuds at night on the east road. The dogs would not bark.',choices:[{t:'Back',next:eddaNode}]})}]}}
function bramNode(){const H=S.hunt;
 if(H.clues.includes('dung'))return bye('Wool in the dung? Not a bear, then. I was wrong, lad.');
 return{text:'Bears, I say. Bears take sheep.',choices:[
  {t:'Are you sure?',next:()=>bye('Hm. Bears do not snap branches four metres up. Trust the tracks over my guess.')},
  {t:'Noted.',act:()=>hlog('Bram suspects a bear (unverified)')}].concat(trailHint())}}
function say(node,who){dc=node.choices;const d=$('#dlg');if(!d)return;d.style.display='block';d.innerHTML=`<p>${who?`<strong>${who}:</strong> `:''}${esc(node.text)}</p>`+dc.map((c,i)=>`<button class="btn sm" data-a="dlg:${i}">${esc(c.t)}</button> `).join('')}
function pickChoice(i){const c=dc[i];if(!c)return;c.act?.();const who=near&&NPCS[near.id]?NPCS[near.id].n:'';if(c.next){say(c.next(),who)}else{dc=[];$('#dlg').style.display='none'}save();render2()}
const render2=()=>{if(page==='Monster Hunts'&&!dc.length)render()};
function interact(){if(dc.length||!near)return;const H=S.hunt;
 if(NPCS[near.id]){if(!H.talked.includes(near.id)){H.talked.push(near.id);hlog(`Met ${NPCS[near.id].n}`)}say(NPCS[near.id].node(),NPCS[near.id].n);return}
 const c=near.clue;H.clues.push(c.id);H.times=H.times||{};H.times[c.id]=Date.now();addXp(15,`Clue: ${c.name}`);hlog(`Found: ${c.name}`);
 say({text:`${c.name}: ${c.text}`,choices:[{t:'Continue'}]},'');
 if(H.clues.length===CLUES.length&&!H.done){H.done=true;S.player.skillPoints++;addXp(100,'Investigation complete');hlog(`Investigation complete: the beast is a ${HUNTS[S.active].mon.name}`);toast('Investigation complete! +1 skill point')}
 save()}
function stopGame(){cancelAnimationFrame(raf);raf=0}
function startGame(){if(!S.player.gameUnlocked)return;const cv=$('#cv');if(!cv)return;const ctx=cv.getContext('2d'),H=S.hunt;dc=[];let last=performance.now();
 const loop=t=>{if(!document.body.contains(cv))return;const dt=Math.min(.05,(t-last)/1000);last=t;
  if(!dc.length){const dx=(keys.ArrowRight||keys.d||keys.R?1:0)-(keys.ArrowLeft||keys.a||keys.L?1:0),dy=(keys.ArrowDown||keys.s||keys.D?1:0)-(keys.ArrowUp||keys.w||keys.U?1:0),m=Math.hypot(dx,dy)||1;
   H.x=cl(H.x+dx/m*150*speedMult()*dt,10,990);H.y=cl(H.y+dy/m*150*speedMult()*dt,20,340)}
  near=null;let bd=45;for(const[id,n]of Object.entries(NPCS)){const d=Math.hypot(n.x-H.x,n.y-H.y);if(d<bd){bd=d;near={id}}}
  CLUES.forEach(c=>{const d=Math.hypot(c.x-H.x,c.y-H.y);if(avail(c)&&d<bd){bd=d;near={id:c.id,clue:c}}});
  const h=$('#hint');if(h)h.textContent=dc.length?'':near?(NPCS[near.id]?`Press E to talk to ${NPCS[near.id].n}`:'Press E to investigate'):(H.started?'':'Find Edda in the village.');
  draw(ctx,H);raf=requestAnimationFrame(loop)};raf=requestAnimationFrame(loop)}
function draw(g,H){const cam=cl(H.x-320,0,360);g.save();g.clearRect(0,0,640,360);g.translate(-cam,0);
 g.fillStyle=HUNTS[S.active].bg[0];g.fillRect(0,0,380,360);g.fillStyle=HUNTS[S.active].bg[1];g.fillRect(380,0,640,360);
 g.fillStyle='#5a4632';[[50,50,90,60],[240,30,100,60],[60,250,90,60]].forEach(r=>g.fillRect(...r));g.fillStyle='#3a3a44';g.beginPath();g.arc(300,210,14,0,7);g.fill();
 g.fillStyle=HUNTS[S.active].bg[2];TREES.forEach(([x,y])=>{g.beginPath();g.arc(x,y,16,0,7);g.fill()});
 CLUES.forEach(c=>{if(H.clues.includes(c.id)){g.fillStyle='#5fbf8a';g.fillRect(c.x-5,c.y-5,10,10)}else if(avail(c)){g.fillStyle='#ffe08a';g.beginPath();g.arc(c.x,c.y,6+Math.sin(Date.now()/200)*2,0,7);g.fill()}});
 g.font='13px Georgia';g.textAlign='center';Object.values(NPCS).forEach(n=>{g.fillStyle=n.c;g.beginPath();g.arc(n.x,n.y,10,0,7);g.fill();g.fillStyle='#e8e4d8';g.fillText(n.n,n.x,n.y-16)});
 const nx=CLUES.find(avail);
 if(nx){const lc=[...CLUES].reverse().find(c=>H.clues.includes(c.id)),sx=lc?lc.x:250,sy=lc?lc.y:200;g.fillStyle='rgba(255,224,138,.4)';for(let i=1;i<=6;i++){const t=i/7;g.beginPath();g.arc(sx+(nx.x-sx)*t,sy+(nx.y-sy)*t+Math.sin(i*1.7)*6,3,0,7);g.fill()}}
 g.fillStyle='#e8e4d8';g.beginPath();g.arc(H.x,H.y,10,0,7);g.fill();g.fillStyle='#d4a84b';g.fillRect(H.x+8,H.y-12,3,16);g.restore();
 g.fillStyle='rgba(10,10,15,.75)';g.fillRect(500,8,132,44);g.strokeStyle='#3a3550';g.strokeRect(500,8,132,44);
 const mx=x=>504+x/1020*124,my=y=>12+y/360*36,dot=(x,y,c,r)=>{g.fillStyle=c;g.fillRect(mx(x)-r,my(y)-r,r*2,r*2)};
 Object.values(NPCS).forEach(n=>dot(n.x,n.y,n.c,2));CLUES.forEach(c=>{if(H.clues.includes(c.id))dot(c.x,c.y,'#5fbf8a',2)});
 if(nx){dot(nx.x,nx.y,'#ffe08a',3);g.fillStyle='#ffe08a';g.textAlign='right';g.fillText(`Next: ${Math.round(Math.hypot(nx.x-H.x,nx.y-H.y)/10)} m ${nx.x>H.x?'→':'←'}`,626,66)}dot(H.x,H.y,'#fff',2)}
addEventListener('keydown',e=>{if(page!=='Monster Hunts'||!S.player.gameUnlocked||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
 if(e.key.startsWith('Arrow')||e.key===' ')e.preventDefault();keys[e.key]=true;if(e.key==='e'||e.key===' ')interact()});
addEventListener('keyup',e=>{delete keys[e.key]});
document.addEventListener('pointerdown',e=>{const k=e.target.dataset&&e.target.dataset.k;if(k)keys[k]=true});
addEventListener('pointerup',()=>{['L','R','U','D'].forEach(k=>delete keys[k])});
/* ---------- Stage 4: monster journal ---------- */
let jsel='thornmaw',jf='all';
const MONS=[{id:'thornmaw',name:'Thornmaw Stalker',cls:'Beast',rarity:'Uncommon',habitat:'Eastern forest',threat:3},{id:'cinder',name:'Cinderback Wyrm',cls:'Wyrm',rarity:'Rare',habitat:'Ashen mountains',threat:4},{id:'mire',name:'Bogmother',cls:'Swamp',rarity:'Rare',habitat:'The Mirewood',threat:4},{id:'m4',cls:'Insectoid',locked:1},{id:'m5',cls:'Armoured',locked:1}];
const RNAMES=['Unknown','Rumoured','Discovered','Investigated','Studied','Mastered'];
const INFOS_T=[
 {sec:'Physical',label:'Description',need:'prints',text:'A heavy predator that walks upright on two legs.'},
 {sec:'Physical',label:'Anatomy',need:'prints',text:'Three-toed feet and a thick tail that drags on the ground.'},
 {sec:'Physical',label:'Size',need:'scratch',text:'Roughly five metres tall.'},
 {sec:'Physical',label:'Distinguishing features',need:'nest',text:'Thorn-like scales that it sheds around its den.'},
 {sec:'Behaviour',label:'Feeding',need:'dung',text:'Carnivore that takes livestock, wool and all.'},
 {sec:'Behaviour',label:'Hunting habits',need:'remains',text:'Bites prey through and kills where it hunts.'},
 {sec:'Behaviour',label:'Territory',need:'scratch',text:'Marks trees with claw gouges high on the trunk.'},
 {sec:'Behaviour',label:'Sleeping location',need:'nest',text:'A hollow in the eastern forest.'},
 {sec:'General',label:'Habitat',need:'branches',text:'Roams the eastern forest, away from the road.'},
 {sec:'Weaknesses',label:'Weak points',need:'hunt',text:'Piercing Blow ignores its guard stance.'},
 {sec:'Weaknesses',label:'Resistances',need:'hunt',text:'No resistances noted.'}];
const mon=id=>S.mon[id]||{enc:0,wins:0,losses:0};
const HID={thornmaw:'thorn',cinder:'ember',mire:'swamp'};
function rlevel(id){const h=S.hunts[HID[id]];if(!h)return 0;const w=mon(id).wins;return w>=3?5:w>=1?4:h.done?3:h.clues.length?2:h.started?1:0}
const JR=[{id:'tracks',name:'All tracks found',desc:'Find every clue for a monster',xp:50,ok:()=>Object.values(S.hunts).some(h=>h.done)},
 {id:'weak',name:'Weaknesses identified',desc:'Win a hunt against a monster',xp:75,ok:()=>Object.values(S.mon).some(x=>x.wins>0)},
 {id:'master',name:'Monster mastered',desc:'Reach research level 5 on any monster',xp:200,sp:1,ok:()=>MONS.some(m=>!m.locked&&rlevel(m.id)>=5)},
 {id:'full',name:'Complete the bestiary',desc:'Master every monster',xp:1000,sp:1,ok:()=>MONS.every(m=>!m.locked&&rlevel(m.id)>=5)}];
function checkJournal(){JR.forEach(r=>{if(!S.jr[r.id]&&r.ok()){S.jr[r.id]=Date.now();if(r.sp)S.player.skillPoints++;addXp(r.xp,`Journal: ${r.name}`);save()}})}
const art=f=>`<svg viewBox="0 0 120 80" style="width:100%;max-height:90px"><g fill="${f?'#5a3d1e':'#2b2418'}" opacity="${f?1:.5}"><ellipse cx="60" cy="48" rx="34" ry="18"/><circle cx="96" cy="34" r="11"/><path d="M26 50L4 66l26-8z"/><path d="M44 32l4-14 4 14M58 30l4-16 4 16M72 32l4-14 4 14"/><rect x="48" y="60" width="7" height="16"/><rect x="68" y="60" width="7" height="16"/></g></svg>`;
/* ---------- Stage 5: card combat ---------- */
let C=null;
Object.entries({iron_sword:['atk',2],hunter_bow_axe:['atk',3],thorn_spear:['atk',4],wyrm_blade:['atk',5],leather_vest:['def',2],chain_mail:['def',4],thorn_cuirass:['def',3],wyrm_armour:['def',5]}).forEach(([id,[k,v]])=>ITEMS[id][k]=v);
const CARDS={strike:{n:'Strike',t:'Attack',c:1,d:6,txt:'Deal 6 damage.'},heavy:{n:'Heavy Attack',t:'Attack',c:2,d:14,txt:'Deal 14 damage.'},
 pierce:{n:'Piercing Blow',t:'Attack',c:1,d:5,pierce:1,txt:'Deal 5 damage. Ignores block.'},block:{n:'Block',t:'Defence',c:1,b:5,txt:'Gain 5 block.'},
 brace:{n:'Brace',t:'Defence',c:2,b:12,txt:'Gain 12 block.'},poison:{n:'Venom Vial',t:'Utility',c:1,p:3,txt:'Apply 3 poison.'},
 focus:{n:'Second Wind',t:'Utility',c:0,e:1,txt:'Gain 1 energy.'},enduring:{n:'Enduring Strength',t:'Special',c:2,d:8,b:5,txt:'Deal 8 damage and gain 5 block.'},
 riposte:{n:'Riposte',t:'Defence',c:1,d:4,b:4,txt:'Deal 4 damage and gain 4 block.'},cleave:{n:'Cleave',t:'Attack',c:2,d:20,txt:'Deal 20 damage.'},purge:{n:'Clear Mind',t:'Utility',c:1,draw:2,purge:1,txt:'Draw 2 cards and remove your debuffs.'},
 analytical:{n:'Analytical Strike',t:'Special',c:1,d:6,reveal:2,txt:'Deal 6 damage and reveal the next two intentions.'}};
const INT=[{k:'Claw swipe',d:11,txt:'Preparing a claw swipe (11 damage)'},{k:'Guard',b:12,txt:'Preparing defence (12 block)'},
 {k:'Heavy slam',d:24,txt:'Preparing a heavy attack (24 damage)'},{k:'Double rend',d:7,x:2,txt:'Preparing a double strike (2 × 7 damage)'}];
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const gear=k=>Object.values(S.equip).reduce((a,id)=>a+((ITEMS[id]||{})[k]||0),0);
function fight(){if(!S.hunt.started||C)return;const f0=S.hunt.clues.length/CLUES.length,mh0=Math.round(HUNTS[S.active].mon.hp*(f0<0.5?1.4:1)*HPM),pmax=Math.round(maxHp()*(S.player.injuredUntil?0.75:1)*(S.debuffs.includes('wounded')?0.9:1)),deck=[];
 Object.entries(S.cards).forEach(([id,n])=>{const k=Math.min(n,S.deckCfg[id]??n);for(let i=0;i<k;i++)deck.push(id)});
 C={md:HUNTS[S.active].mon,mhp:mh0,mmax:mh0,mb:0,poison:0,php:pmax,pmax,blk:0,en:3,turn:1,draw:shuffle(deck),disc:[],hand:[],log:[`The ${HUNTS[S.active].mon.name} emerges.`],best:0,done:null,reveal:0,deb:[...S.debuffs],gb:S.hs.gear>0,rs:{i:f0>=0.5||(sk('trk')>=1&&f0>=0.34),w:f0>=1||(sk('trk')>=2&&f0>=0.5)},tgt:'body',parts:{head:0,tail:0},brk:{},exh:[],cancel:false,extra:false,stolen:0};if(C.gb)S.hs.gear--;if(C.deb.length)C.log.unshift('Debuffs: '+C.deb.join(', '));startTurn();render()}
function drawN(n){while(n-->0){if(!C.draw.length){C.draw=shuffle(C.disc);C.disc=[]}if(!C.draw.length)return;C.hand.push(C.draw.pop())}}
function startTurn(){const f=C.turn===1;const carry=Math.floor(C.blk*0.25*sk('end')),ke=C.turn>1?Math.min(C.en,sk('dis')):0;
 C.en=3+ke-(f&&C.deb.includes('exhausted')?1:0)+(C.php<C.pmax*0.3?2*sk('ls'):0);C.blk=gear('def')+carry;C.reveal=0;C.cancel=false;
 drawN(6+sk('int')-(f&&C.deb.includes('unfocused')?1:0))}
const intent=(k=0)=>C.md.int[(C.turn-1+k)%C.md.int.length];
function playCard(i){if(!C||C.done)return;const id=C.hand[i],cd=CARDS[id];if(!cd||cd.c>C.en)return;C.en-=cd.c;C.hand.splice(i,1);(cd.exh||id==='stolen'?C.exh:C.disc).push(id);
 if(cd.d){const base=id==='stolen'?C.stolen:cd.d,P=PARTS[C.tgt],weak=C.md.weak===C.tgt;const raw=Math.round((base+gear('atk')+(C.gb?2:0))*(C.deb.includes('weakened')?0.9:1)*(C.md.hv&&cd.c>=2?C.md.hv:1)*P.m*(weak?1.5:1));C.best=Math.max(C.best,raw);let d=raw;if(!cd.pierce&&C.mb>0){const a=Math.min(C.mb,d);C.mb-=a;d-=a}C.mhp=Math.max(0,C.mhp-d);C.log.unshift(`${cd.n} → ${P.n}: ${d} damage${weak?' (weak point!)':''}`);hitPart(P,raw);beep(220,.08);floatTxt('-'+d,'dmg')}
 if(cd.b)C.blk+=cd.b;if(cd.p)C.poison+=cd.p;if(cd.e)C.en+=cd.e;if(cd.steal){const it0=intent();C.cancel=true;C.stolen=Math.max(6,(it0.d?dmgOf(it0):0)*(it0.x||1));C.hand.push('stolen');C.log.unshift('You disrupt its attack and steal it!')}if(cd.extra)C.extra=true;if(cd.reveal)C.reveal=cd.reveal;if(cd.draw)drawN(cd.draw);if(cd.purge){C.deb=[];C.burn=0;C.pois=0;C.log.unshift('Debuffs cleansed')}
 if(C.mhp<=0)endFight(true);render()}
function endTurn(){if(!C||C.done)return;C.disc.push(...C.hand);C.hand=[];C.mb=0;
 if(C.poison>0){const pd=C.poison*(C.md.pm??1);C.mhp=Math.max(0,C.mhp-pd);C.log.unshift(`Poison deals ${pd}`);C.poison--;if(C.mhp<=0){endFight(true);render();return}}
 if(C.extra){C.extra=false;C.log.unshift('Time bends: extra turn! The monster loses its action.');startTurn();render();return}
 let it=intent();if(it.tag&&C.brk[it.tag]){C.log.unshift(`${it.k} fails: its ${PARTS[it.tag].n.toLowerCase()} is broken`);it={k:'Staggered'}}if(C.cancel){C.log.unshift('Its attack was stolen!');it={k:'Disrupted'}}if(it.b)C.mb+=it.b;
 if(it.d)for(let h=0;h<(it.x||1);h++){let d=dmgOf(it);const a=Math.min(C.blk,d);C.blk-=a;d-=a;C.php=Math.max(0,C.php-d);C.log.unshift(`${it.k}: ${d} damage (${a} blocked)`);if(d)floatTxt('-'+d,'hurt')}else C.log.unshift(it.k);if(it.burn)C.burn=(C.burn||0)+it.burn;if(C.burn>0){C.php=Math.max(0,C.php-3);C.log.unshift('Burning: 3 damage');C.burn--}if(it.heal){C.mhp=Math.min(C.mmax,C.mhp+it.heal);C.log.unshift(`${it.k}: heals ${it.heal}`)}if(it.pois)C.pois=(C.pois||0)+it.pois;if(C.pois>0){C.php=Math.max(0,C.php-C.pois);C.log.unshift(`Venom: ${C.pois} damage`);C.pois--}
 if(C.php<=0){endFight(false);render();return}C.turn++;startTurn();render()}
function endFight(win){S.debuffs=[];C.done=win?'win':'lose';C.loot=[];const H=S.hunt,m=S.mon[C.md.id];m.enc++;m.first=m.first||Date.now();
 if(win){S.player.gameUnlocked=false;C.loot.push('Hunting licence spent');const first=m.wins===0;m.wins++;m.firstWin=m.firstWin||Date.now();m.fastest=m.fastest?Math.min(m.fastest,C.turn):C.turn;m.maxDmg=Math.max(m.maxDmg||0,C.best);
  if(C.php===C.pmax)H.flawless=true;
  if(first){addXp(C.md.xp,`Defeated the ${C.md.name}`);S.player.skillPoints++;C.md.cards.forEach(c=>{S.cards[c]=1;C.loot.push('Card: '+CARDS[c].n)})}
  const today=dayKey(new Date());if(H.lootDay!==today){H.lootDay=today;const n=(first?3:1)+Object.keys(C.brk).length;S.mats[C.md.mat]=(S.mats[C.md.mat]||0)+n;C.loot.push(`${n} ${C.md.matName}`)}else C.loot.push('Materials already collected today');
  hlog(`Defeated the ${C.md.name} in ${C.turn} turns`)}
 else{m.losses++;hlog(`Fell to the ${C.md.name} and retreated`)}save()}
function combatView(){const c=C,it=intent();
 const res=c.done?`<div class="panel"><h2>${c.done==='win'?'Victory!':'Defeated'}</h2><p>${c.done==='win'?'The Thornmaw Stalker falls. '+(c.loot.join(' · ')||''):'You retreat to the village. Nothing is lost; learn from the fight and try again.'}</p><button class="btn gold" data-a="closefight:">Return to the village</button></div>`:'';
 return`<h1>Hunt: ${c.md.name}</h1><div class="grid"><div class="panel"><h2>${c.md.name} ${c.mhp}/${c.mmax}</h2>${bar('boss',c.mhp/c.mmax)}${art(true)}<div>${c.done?'':`<strong>${c.rs.i?intentText(it):'You cannot read its movements. Research it first to anticipate attacks.'}</strong>`}</div>
 ${c.reveal&&!c.done?`<small>Next: ${intent(1).k}, then ${intent(2).k}</small><br>`:''}<small>Block ${c.mb} · Poison ${c.poison}${c.md.pm?' (×'+c.md.pm+' effect)':''}</small></div>
 <div class="panel"><h2>You ${c.php}/${c.pmax}</h2>${bar('hp',c.php/c.pmax)}<div>Energy ${'●'.repeat(Math.max(0,c.en))}${'○'.repeat(Math.max(0,3-c.en))} (${c.en}) · Block ${c.blk} · Turn ${c.turn}${c.burn?' · Burning '+c.burn:''}${c.pois?' · Venom '+c.pois:''}</div><small>Draw ${c.draw.length} · Discard ${c.disc.length}${S.player.injuredUntil?' · Injured: −25% HP':''}</small></div></div>${res}
 ${c.done?'':`<div class="panel"><h2>Hand</h2><div>Target: ${Object.entries(PARTS).map(([k,P])=>`<button class="btn sm ${c.tgt===k?'gold':'ghost'}" data-a="tgt:${k}" ${c.brk[k]?'disabled':''}>${P.n}${P.thr?` ${c.brk[k]?'✗ broken':Math.min(P.thr,c.parts[k])+'/'+P.thr}`:''}${c.rs.w&&c.md.weak===k?' ★ weak':''}</button>`).join(' ')}</div><div style="display:flex;gap:8px;flex-wrap:wrap">${c.hand.map((id,i)=>{const cd=CARDS[id];return`<button class="parch card" style="width:130px;opacity:${cd.c>c.en?.5:1}" data-a="play:${i}"><strong>${cd.n}</strong><br><small>${cd.t} · cost ${cd.c}</small><br><small>${cd.txt}</small></button>`}).join('')||'<small>No cards left.</small>'}</div>
 <p>${S.hs.stam>0?`<button class="btn" data-a="stam:">Stamina potion (+2 energy) ×${S.hs.stam}</button> `:''}<button class="btn gold" data-a="endturn:">End turn</button> <button class="btn ghost" data-a="retreat:">Retreat</button></p></div>`}
 <div class="panel"><h2>Combat log</h2>${c.log.slice(0,8).map(l=>`<div>${esc(l)}</div>`).join('')}</div>`}
/* ---------- polish: edit form, animations ---------- */
let editId=null,lastPage=null;
function editQuest(f){const q=S.quests.find(x=>x.id===f.id);if(!q){editId=null;return render()}
 let cat=f.category;if(cat!==q.category){if(S.completions.some(c=>c.id===q.id)){toast('Category cannot change after a quest has been completed. Create a new quest instead.','bad');cat=q.category}else{q.category=cat;q.progress=0;q.progressKey=periodKey(cat);q.createdKey=periodKey(cat)}}
 q.name=f.name.trim()||q.name;q.desc=f.desc;q.tag=f.tag||'';q.difficulty=f.difficulty;q.icon=f.icon;q.due=f.due;
 q.xp=Number(f.xp)>0?Number(f.xp):DIFF[f.difficulty];q.target=cat==='todo'?1:Math.max(1,Number(f.target)||1);
 q.missHp=f.missHp===''?(cat==='todo'?0:S.settings['missHp'+({daily:'Daily',weekly:'Weekly',monthly:'Monthly'}[cat])]):Math.max(0,Number(f.missHp)||0);
 applyCheat(q);editId=null;toast('Quest updated');save();render()}
function fillEdit(){if(!editId||page!=='Quests')return;const q=S.quests.find(x=>x.id===editId),f=$('form[data-f=quest]');if(!q||!f||!f.elements)return;
 ['name','desc','category','difficulty','icon','due','tag'].forEach(k=>{if(f.elements[k])f.elements[k].value=q[k]||''});
 f.elements.xp.value=q.xp;f.elements.target.value=q.target;f.elements.missHp.value=q.missHp;
 f.insertAdjacentHTML('afterbegin',`<input type="hidden" name="id" value="${q.id}">`);
 f.querySelector('button').textContent='Save changes';f.insertAdjacentHTML('beforeend','<button type="button" class="btn ghost" data-a="canceledit:">Cancel</button>');
 const h=f.parentElement.querySelector('h2');if(h)h.textContent='Edit quest'}
const qa=sel=>document.querySelectorAll?[...document.querySelectorAll(sel)]:[];
function snapUI(){return{p:lastPage,r:qa('.ring .fg').map(e=>e.style.strokeDashoffset),b:qa('.bar i').map(e=>e.style.width)}}
function animateUI(o){const same=o.p===page;lastPage=page;if(!same)return;
 const go=(els,old,prop)=>{if(els.length!==old.length)return;els.forEach((e,i)=>{const t=e.style[prop];if(old[i]&&old[i]!==t){e.style[prop]=old[i];e.getBoundingClientRect();e.style[prop]=t}})};
 go(qa('.ring .fg'),o.r,'strokeDashoffset');go(qa('.bar i'),o.b,'width')}
function floatXp(n){const d=document.createElement('div');d.className='xpfloat';d.textContent='+'+n+' XP';document.body.append(d);setTimeout(()=>d.remove(),1200)}
/* ---------- Stage 6: weekly preparation  /  Stage 7 slice: ranks, sound, gear ---------- */
Object.assign(ITEMS,{steel_sword:{name:'Steel Sword',slot:'weapon',rarity:'Uncommon',lvl:4,hp:0,xp:3,cost:220,atk:4},scout_cloak:{name:'Scout Cloak',slot:'armour',rarity:'Uncommon',lvl:3,hp:10,xp:0,cost:180,def:3},hunters_ring:{name:"Hunter's Ring",slot:'accessory',rarity:'Rare',lvl:5,hp:10,xp:4,cost:300}});
const rank=()=>{const l=levelInfo().level;return l>=15?'Master Hunter':l>=10?'Veteran':l>=6?'Hunter':l>=3?'Tracker':'Rookie'};
const speedMult=()=>1+0.1*((S.prep&&S.prep.tier)||0);
let actx=null;function beep(f,d){if(!S.settings.sound)return;try{const A=globalThis.AudioContext||globalThis.webkitAudioContext;actx=actx||new A();const o=actx.createOscillator(),g=actx.createGain();o.frequency.value=f;g.gain.value=.05;o.connect(g);g.connect(actx.destination);o.start();o.stop(actx.currentTime+d)}catch(e){}}
const DEBTXT={exhausted:'Exhausted: 1 less energy on the first turn',weakened:'Weakened: deal 10% less damage',unfocused:'Unfocused: draw 1 fewer card at the start',wounded:'Wounded: start with 10% less HP'};
function trailHint(){if(!(S.prep&&S.prep.insight))return[];const c=CLUES.find(avail);return c?[{t:'Ask about the trail',next:()=>bye(`Your studies paid off, lad. Look ${c.x<380?'along the village road':'in the eastern forest, roughly '+Math.round(c.x-380)+' paces past the treeline'} for the ${c.name.toLowerCase()}.`)}]:[]}
function weekStats(start){const d0=new Date(start+'T00:00'),days=[];for(let i=0;i<7;i++){const d=new Date(d0);d.setDate(d.getDate()+i);days.push(dayKey(d))}
 const inW=k=>k>=days[0]&&k<=days[6],cs=S.completions.filter(c=>inW(c.day)),tag=t=>cs.filter(c=>c.tag===t).length;
 const dn=S.quests.filter(q=>q.category==='daily'&&!q.archived).length;let fullDays=0;if(dn)days.forEach(k=>{if(cs.filter(c=>c.day===k&&c.cat==='daily').length>=dn)fullDays++});
 const wn=S.quests.filter(q=>q.category==='weekly'&&!q.archived).length,wd=cs.filter(c=>c.cat==='weekly').length;
 const bad=new Set();S.bad.forEach(h=>days.forEach(k=>{if(S.badLog.filter(l=>l.habit===h.id&&l.day===k).reduce((a,l)=>a+l.amount,0)>h.limit)bad.add(h.id+k)}));
 const missed=S.damageLog.filter(d=>d.key&&d.key.startsWith('miss|')&&inW(d.key.split('|')[2])).length;
 return{week:start,dn,fullDays,wn,wd,badDays:bad.size,missed,good:{exercise:tag('exercise'),reading:tag('reading'),organise:tag('organise'),sleep:tag('sleep')},hasEx:S.quests.some(q=>q.tag==='exercise'&&q.category!=='todo'),hasSl:S.quests.some(q=>q.tag==='sleep'&&q.category!=='todo'),total:cs.length}}
function buildPrep(start){const w=weekStats(start),o={week:start,w,items:[],bonuses:[],debuffs:[],insight:false};
 if(w.good.exercise>=2){S.hs.stam++;o.items.push('Stamina potion')}
 if(w.good.reading>=2){S.hs.scroll++;o.insight=true;o.items.push('Investigation scroll');o.bonuses.push('Trail insight: Bram shares hints this week')}
 if(w.good.organise>=2){S.hs.gear++;o.items.push('Equipment maintenance (+2 card damage next hunt)')}
 if(w.dn&&w.fullDays>=5){S.cons[60]=(S.cons[60]||0)+1;o.items.push('Greater Healing Potion')}
 if(w.wn&&w.wd>=w.wn){const pool=['riposte','cleave','purge'],c=pool.find(x=>!S.cards[x])||pool[Math.floor(Math.random()*3)];S.cards[c]=(S.cards[c]||0)+1;o.items.push('Card: '+CARDS[c].n)}
 if(w.hasEx&&!w.good.exercise||w.hasSl&&!w.good.sleep)o.debuffs.push('exhausted');
 if(w.badDays>=3)o.debuffs.push('weakened');if(w.missed>=4)o.debuffs.push('unfocused');if(w.missed>=8)o.debuffs.push('wounded');
 S.debuffs=['exhausted','unfocused','weakened','wounded'].filter(d=>S.debuffs.includes(d)||o.debuffs.includes(d)).slice(0,2);o.debuffs=o.debuffs.filter(d=>S.debuffs.includes(d));o.capped=true;
 const g=Object.values(w.good).reduce((a,b)=>a+b,0);
 o.score=Math.max(0,Math.min(100,Math.round(w.fullDays/7*40+(w.wn?w.wd/w.wn:1)*30+Math.min(30,g*5)-o.debuffs.length*10-w.badDays*3)));
 o.grade=o.score>=85?'S':o.score>=70?'A':o.score>=50?'B':o.score>=30?'C':'D';o.tier=o.score>=70?2:o.score>=50?1:0;
 if(o.tier)o.bonuses.push(`Tracking efficiency: +${o.tier*10}% movement speed`);
 return o}
function weeklyPrep(){const wk=weekKey(new Date(),S.settings.weekStart);if(S.prepWeek===wk)return;const prev=S.prepWeek;S.prepWeek=wk;if(!prev)return;S.prep=buildPrep(prev);toast(`Weekly hunting report ready: grade ${S.prep.grade}`);save()}
V['Hunt Prep']=()=>{const p=S.prep,live=weekStats(weekKey(new Date(),S.settings.weekStart)),h=S.hs;
 const gl=w=>`Exercise ${w.good.exercise} · Reading ${w.good.reading} · Organisation ${w.good.organise} · Sleep ${w.good.sleep}`;
 return`<h1>Hunting preparation</h1><div class="grid"><div class="panel"><h2>Last week's report</h2>${p?`<div style="font-size:2rem;color:var(--gold)">Grade ${p.grade} <small>(${p.score}/100)</small></div><div>${gl(p.w)}</div><div>Full daily days: ${p.w.fullDays}/7 · Weekly quests: ${p.w.wd}/${p.w.wn} · Missed quests: ${p.w.missed} · Bad-habit days over limit: ${p.w.badDays}</div>
 <h3>Items awarded</h3>${p.items.map(i=>`<div>• ${esc(i)}</div>`).join('')||'<small>None this week.</small>'}<h3>Bonuses</h3>${p.bonuses.map(i=>`<div>• ${esc(i)}</div>`).join('')||'<small>None.</small>'}<h3>Debuffs received (at most 2 at once)</h3>${p.debuffs.map(d=>`<div>• ${DEBTXT[d]}</div>`).join('')||'<small>None.</small>'}`:'<small>Your first report arrives when the next week begins. Tag quests as Exercise, Reading, Organisation or Sleep to earn hunting rewards.</small>'}</div>
 <div class="panel"><h2>Ready for the next hunt</h2><div>Stamina potions: ${h.stam}</div><div>Investigation scrolls: ${h.scroll}</div><div>Equipment maintenance: ${h.gear?'active':'none'}</div><div>Movement speed: +${Math.round((speedMult()-1)*100)}%</div>
 <h3>Active debuffs (clear after your next hunt)</h3>${S.debuffs.map(d=>`<div>• ${DEBTXT[d]}</div>`).join('')||'<small>None.</small>'}
 <h2 style="margin-top:14px">This week so far</h2><div>${gl(live)}</div><div>Full daily days: ${live.fullDays} · Weekly quests: ${live.wd}/${live.wn}</div></div></div>`};
/* ---------- Stage 7: second hunt (Cinderback Wyrm), effects ---------- */
const INFOS={thornmaw:INFOS_T,cinder:[
 {sec:'Physical',label:'Description',need:'scorch',text:'A winged predator that scorches the ground it flies over.'},
 {sec:'Physical',label:'Anatomy',need:'scales',text:'A plated back of heat-glowing scales, hot to the touch.'},
 {sec:'Physical',label:'Size',need:'roost',text:'Fills a cave mouth: roughly eight metres long.'},
 {sec:'Behaviour',label:'Feeding',need:'bones',text:'Roasts livestock with fire before eating.'},
 {sec:'Behaviour',label:'Hunting habits',need:'bones',text:'Strikes from the air with fire breath.'},
 {sec:'Behaviour',label:'Territory',need:'ember',text:'Melts and scorches rock along the ridge.'},
 {sec:'Behaviour',label:'Sleeping location',need:'roost',text:'A warm cave high in the ashen mountains.'},
 {sec:'General',label:'Habitat',need:'ember',text:'The ashen mountains above the village.'},
 {sec:'Weaknesses',label:'Weak points',need:'hunt',text:'Venom is twice as effective against it.'},
 {sec:'Weaknesses',label:'Resistances',need:'hunt',text:'Its fire breath leaves you burning. Clear Mind cures it.'}]};
const HUNTS={thorn:{title:'The vanishing sheep',giver:'Edda in the village',bg:['#2d3a2a','#17261e','#0e3a24'],clues:CLUES,npcs:NPCS,
  done:'The creature is a Thornmaw Stalker: a heavy two-legged predator nesting in the eastern forest. Fight it to learn its weaknesses.',
  mon:{id:'thornmaw',name:'Thornmaw Stalker',hp:130,int:INT,mat:'thorn_scale',matName:'thorn scales',xp:150,cards:['enduring','analytical']}},
 ember:{title:'Fire on the ridge',giver:'Marta in the village',bg:['#3a2f2a','#2a1d1a','#4a2a1a'],
  clues:[{id:'scorch',x:330,y:250,name:'Burned vegetation',text:'A long blackened stripe of grass. Something breathes fire as it flies.'},
   {id:'ember',x:520,y:150,need:'scorch',name:'Melted rock',text:'Slag has run down the boulders. The heat here could melt stone.'},
   {id:'bones',x:640,y:290,need:'ember',name:'Charred remains',text:'Livestock bones cooked through. It roasts its prey from the air.'},
   {id:'scales',x:780,y:160,need:'bones',name:'Shed ember scales',text:'Red scales, still warm. The creature has a plated, glowing back.'},
   {id:'roost',x:940,y:230,need:'scales',name:'Cave roost',text:'A warm cave mouth wide enough for a great wyrm. This is its lair.'}],
  npcs:{marta:{n:'Marta',x:200,y:130,c:'#d4a84b',node:()=>martaNode()},tolan:{n:'Tolan',x:140,y:290,c:'#a56a3a',node:()=>tolanNode()}},
  done:'The creature is a Cinderback Wyrm: a fire-breathing flier lairing in the ashen mountains. Fight it to learn its weaknesses.',
  mon:{id:'cinder',name:'Cinderback Wyrm',hp:140,int:[{k:'Fang bite',d:10,txt:'Preparing a bite (10 damage)'},{k:'Wing buffet',d:6,x:2,txt:'Preparing a wing buffet (2 × 6 damage)'},{k:'Fire breath',d:14,burn:2,txt:'Inhaling for fire breath (14 damage and burning)'},{k:'Coil',b:14,txt:'Preparing defence (14 block)'}],
   mat:'cinder_scale',matName:'cinder scales',xp:200,cards:['riposte','cleave'],pm:2}}};
function setActive(id){const h=HUNTS[id]||HUNTS.thorn;S.active=HUNTS[id]?id:'thorn';CLUES=h.clues;NPCS=h.npcs;S.hunt=S.hunts[S.active]}
function martaNode(){const H=S.hunt;
 if(H.done)return bye('The ridge is quiet now. Thank you, hunter.');
 if(H.started)return bye('The fire comes from the mountains to the east. Follow the burned ground.');
 return{text:'Two barns burned last week, and a flock with them. Something is setting the ridge alight.',choices:[
  {t:"I'll investigate.",act:()=>{H.started=true;hlog("Accepted Marta's contract: fire on the ridge")},next:()=>bye('Start with the scorched grass past the village.')},
  {t:'What did you see?',next:()=>({text:'A shadow over the moon, then a roar like a furnace.',choices:[{t:'Back',next:martaNode}]})}]}}
function tolanNode(){const H=S.hunt;
 if(H.clues.includes('ember'))return bye('Melted rock? Lightning cannot do that. I was wrong, hunter.');
 return{text:'Lightning, I tell you. A storm-spirit is striking the ridge.',choices:[
  {t:'Are you sure?',next:()=>bye('Hm. Lightning does not leave a stripe of burned grass. Check the ground yourself.')},
  {t:'Noted.',act:()=>hlog('Tolan blames lightning (unverified)')}]}}
Object.assign(ITEMS,{cinder_blade:{name:'Cinderfang Blade',slot:'weapon',rarity:'Epic',lvl:6,hp:0,xp:5,cost:0,atk:6},cinder_mantle:{name:'Cinderscale Mantle',slot:'armour',rarity:'Epic',lvl:6,hp:20,xp:2,cost:0,def:5}});
Object.assign(RECIPES,{cinder_blade:{mat:'cinder_scale',n:5},cinder_mantle:{mat:'cinder_scale',n:6}});
function floatTxt(t,k){const d=document.createElement('div');d.className='xpfloat '+k;d.textContent=t;document.body.append(d);setTimeout(()=>d.remove(),1000)}
function journalView(){
 if(!S.player.everUnlocked)return`<h1>Monster journal</h1><div class="panel">Unlock Monster Hunts in the Reward shop to start your bestiary.</div>`;
 const found=m=>!m.locked&&rlevel(m.id)>0;
 const classes=[...new Set(MONS.filter(found).map(m=>m.cls))];
 const chips=['all','found','unknown',...classes].map(c=>`<button class="btn sm ${jf===c?'gold':'ghost'}" data-a="jf:${c}">${{all:'All',found:'Discovered',unknown:'Undiscovered'}[c]||c}</button>`).join(' ');
 const list=MONS.filter(m=>jf==='all'||(jf==='found'&&found(m))||(jf==='unknown'&&!found(m))||(found(m)&&m.cls===jf));
 const cards=list.map(m=>`<button class="parch card" data-a="jsel:${m.id}" style="${jsel===m.id?'outline:2px solid var(--gold)':''}">${art(found(m))}<div>${found(m)?m.name:'Unknown creature'}</div><small>${found(m)?`${m.cls} · research ${rlevel(m.id)}/5`:'Undiscovered'}</small></button>`).join('');
 const m=MONS.find(x=>x.id===jsel)||MONS[0];let entry;
 if(!found(m))entry=`<div class="parch"><h2>Unknown creature</h2><p>No one has seen this creature yet.</p></div>`;
 else{const hn=HID[m.id],H=S.hunts[hn],HD=HUNTS[hn],INF=INFOS[m.id],lv=rlevel(m.id),st=mon(m.id),shown=INF.filter(r=>r.need==='hunt'?st.wins>0:H.clues.includes(r.need)),hab=INF.find(r=>r.label==='Habitat').need;
  const sec=n=>`<h3>${n}</h3>`+INF.filter(r=>r.sec===n).map(r=>`<div><strong>${r.label}:</strong> ${shown.includes(r)?r.text:'<em>???</em>'}</div>`).join('');
  const d=t=>t?new Date(t).toLocaleDateString():'never',first=st.first||(H.times||{})[HD.clues[0].id];
  entry=`<div class="parch"><h2>${m.name}</h2><div class="grid" style="grid-template-columns:140px 1fr"><div>${art(true)}</div><div>${m.cls} · ${m.rarity} · Threat ${m.threat}/5 · ${H.clues.includes(hab)?m.habitat:'Habitat unknown'}<br>Research level ${lv}: ${RNAMES[lv]}${bar('xp',lv/5)}<small>Levels 4 and 5 need successful hunts. Info known: ${shown.length}/${INF.length}</small></div></div>
  ${['General','Physical','Behaviour','Weaknesses'].map(sec).join('')}
  <h3>Evidence</h3>${HD.clues.filter(c=>H.clues.includes(c.id)).map(c=>`<div class="row"><div class="g"><strong>${c.name}</strong> <small>${c.x<380?'Village road':HD.title} · found ${d((H.times||{})[c.id])}<br>${c.text}<br>Reveals: ${INF.filter(r=>r.need===c.id).map(r=>r.label).join(', ')||'general knowledge'}</small></div></div>`).join('')||'<small>No evidence yet.</small>'}
  <h3>Hunting history</h3><div>Encounters: ${st.enc} · Victories: ${st.wins} · Defeats: ${st.losses}</div><div>First encounter: ${d(first)} · First victory: ${d(st.firstWin)}</div><div>Fastest defeat: ${st.fastest?st.fastest+' turns':'none'} · Highest damage: ${st.maxDmg||0}</div>
  <h3>Materials and crafting</h3>${Object.entries(RECIPES).filter(([,r])=>r.mat===HD.mon.mat).map(([id,r])=>`<div>${ITEMS[id].name}: ${r.n} ${HD.mon.matName} (you have ${S.mats[r.mat]||0}) · ${S.inv.includes(id)?'crafted':'craft in Equipment'}</div>`).join('')}<small>${HD.mon.matName} drop from a successful hunt.</small></div>`}
 const rw=JR.map(r=>`<div class="row"><div class="g"><strong>${S.jr[r.id]?'✔ ':''}${r.name}</strong><small>${r.desc} · ${r.xp} XP${r.sp?' + skill point':''}</small></div></div>`).join('');
 return`<h1>Monster journal</h1><div class="panel">${chips}</div><div class="grid">${cards}</div>${entry}<div class="panel"><h2>Journal rewards</h2>${rw}</div>`}
const unlocked=k=>!HUNTS[k].req||S.mon[HUNTS[k].req].wins>0;
HUNTS.ember.req='thornmaw';
HUNTS.swamp={title:'The missing fishermen',giver:'Orrin by the water',req:'cinder',bg:['#26302a','#1b2a2a','#1f3d33'],
 clues:[{id:'ripples',x:330,y:250,name:'Disturbed water',text:'Huge ripples spread in a still pool with no wind. Something very large lies beneath.'},
  {id:'slime',x:520,y:150,need:'ripples',name:'Slime trail',text:'A toxic green slime coats the reeds. It marks the pools as its own.'},
  {id:'drowned',x:640,y:290,need:'slime',name:'Drowned livestock',text:'Cattle with no bites, only bruises. It drags prey under and drowns it.'},
  {id:'shed',x:780,y:160,need:'drowned',name:'Shed bog-hide',text:'Slick sheets of hide caught on the roots. The creature sheds as it grows.'},
  {id:'burrow',x:940,y:230,need:'shed',name:'Mud den',text:'A huge mud hollow below the waterline. This is its den.'}],
 npcs:{orrin:{n:'Orrin',x:200,y:130,c:'#d4a84b',node:()=>orrinNode()},wen:{n:'Wen',x:140,y:290,c:'#6aa07a',node:()=>wenNode()}},
 done:'The creature is the Bogmother: a regenerating swamp predator lairing in the Mirewood. Fight it to learn its weaknesses.',
 mon:{id:'mire',name:'Bogmother',hp:150,hv:1.25,pm:0,int:[{k:'Lash',d:9,txt:'Preparing a lash (9 damage)'},{k:'Spit venom',d:5,pois:3,txt:'Preparing a venom spit (5 damage and venom)'},{k:'Regenerate',heal:12,txt:'Preparing to regenerate (heals 12)'},{k:'Drag under',d:16,txt:'Preparing a heavy grab (16 damage)'}],
  mat:'bog_hide',matName:'bog hides',xp:250,cards:['brace']}};
INFOS.mire=[
 {sec:'Physical',label:'Description',need:'ripples',text:'A huge swamp predator that lurks beneath the water.'},
 {sec:'Physical',label:'Anatomy',need:'shed',text:'Slick bog-hide that it sheds in sheets.'},
 {sec:'Physical',label:'Size',need:'burrow',text:'About six metres long when it rears from the mud.'},
 {sec:'Behaviour',label:'Feeding',need:'drowned',text:'Drags prey under and drowns it.'},
 {sec:'Behaviour',label:'Hunting habits',need:'drowned',text:'Ambushes from beneath the water at the bank.'},
 {sec:'Behaviour',label:'Territory',need:'slime',text:'Marks its pools with a toxic slime trail.'},
 {sec:'Behaviour',label:'Sleeping location',need:'burrow',text:'A mud den below the waterline.'},
 {sec:'General',label:'Habitat',need:'slime',text:'The Mirewood swamp.'},
 {sec:'Weaknesses',label:'Weak points',need:'hunt',text:'Heavy blows hurt it: cards costing 2 or more deal 25% extra damage.'},
 {sec:'Weaknesses',label:'Resistances',need:'hunt',text:'Immune to poison, and it regenerates. Burst it down.'}];
function orrinNode(){const H=S.hunt;
 if(H.done)return bye('The pools are calm again. You have our thanks.');
 if(H.started)return bye('Check the still pools past the reeds. Do not wade in.');
 return{text:'Three fishermen walked into the Mirewood and never came back. Will you find out why?',choices:[
  {t:"I'll investigate.",act:()=>{H.started=true;hlog("Accepted Orrin's contract: the missing fishermen")},next:()=>bye('Start with the pools beyond the old landing.')},
  {t:'What happened?',next:()=>({text:'Their boat drifted back empty, nets torn.',choices:[{t:'Back',next:orrinNode}]})}]}}
function wenNode(){const H=S.hunt;
 if(H.clues.includes('slime'))return bye('Slime like that is no eel. I was wrong.');
 return{text:'A giant eel, surely. They wander in from the river.',choices:[
  {t:'Are you sure?',next:()=>bye('Hm. Eels do not leave toxic slime on the reeds. Look at the plants.')},
  {t:'Noted.',act:()=>hlog('Wen blames a giant eel (unverified)')}]}}
Object.assign(ITEMS,{bog_spear:{name:'Bogwarden Spear',slot:'weapon',rarity:'Epic',lvl:7,hp:5,xp:5,cost:0,atk:7},bog_armour:{name:'Bog-hide Armour',slot:'armour',rarity:'Epic',lvl:7,hp:25,xp:3,cost:0,def:6}});
Object.assign(RECIPES,{bog_spear:{mat:'bog_hide',n:6},bog_armour:{mat:'bog_hide',n:7}});
Object.assign(CARDS,{disrupt:{n:'Disrupt',t:'Special',c:2,steal:1,txt:'Cancel its next attack and steal it as a free card this turn.'},
 adrenaline:{n:'Adrenaline',t:'Utility',c:0,e:2,exh:1,txt:'Sacrifice: removed for the rest of the fight. Gain 2 energy.'},
 timewarp:{n:'Time Warp',t:'Special',c:2,extra:1,exh:1,txt:'Sacrifice: take an extra turn. The monster skips its action.'},
 stolen:{n:'Stolen Attack',t:'Special',c:0,d:1,exh:1,txt:'Deal damage equal to the attack you stole.'}});
const DMGM=1.4,HPM=1.25,dmgOf=it=>Math.round(it.d*DMGM);
const intentText=it=>`Preparing ${it.k.toLowerCase()}`+(it.d?` (${dmgOf(it)}${it.x?' × '+it.x:''} damage${it.pois?' and venom':''}${it.burn?' and burning':''})`:it.b?` (${it.b} block)`:it.heal?` (heals ${it.heal})`:'');
const PARTS={head:{n:'Head',m:1,thr:35},body:{n:'Body',m:1},tail:{n:'Tail',m:0.7,thr:30}};
function hitPart(P,raw){const k=C.tgt;if(!P.thr||C.brk[k])return;C.parts[k]+=raw+4*sk('str');if(C.parts[k]>=P.thr){C.brk[k]=true;C.tgt='body';C.log.unshift(`${P.n} broken!`);toast(`${P.n} broken!`)}}
INT[2].tag='tail';INT[3].tag='head';HUNTS.thorn.mon.weak='head';
HUNTS.ember.mon.int[0].tag='head';HUNTS.ember.mon.int[1].tag='tail';HUNTS.ember.mon.int[2].tag='head';HUNTS.ember.mon.weak='tail';
HUNTS.swamp.mon.int[0].tag='tail';HUNTS.swamp.mon.int[1].tag='head';HUNTS.swamp.mon.int[3].tag='tail';HUNTS.swamp.mon.weak='head';
const deckSize=()=>Object.entries(S.cards).reduce((a,[id,n])=>a+Math.min(n,S.deckCfg[id]??n),0);
const deckPanel=()=>`<div class="panel"><h2>Deck (${deckSize()} cards, minimum 8)</h2>${Object.entries(S.cards).filter(([,n])=>n>0).map(([id,n])=>{const cd=CARDS[id],k=Math.min(n,S.deckCfg[id]??n);return`<div class="row"><div class="g"><strong>${cd.n}</strong> <span class="tag">${cd.t} · cost ${cd.c}</span><small>${cd.txt}</small></div><button class="btn sm ghost" data-a="deckdn:${id}">−</button><span>${k}/${n}</span><button class="btn sm ghost" data-a="deckup:${id}">+</button></div>`}).join('')}</div>`;
{const _hp=V['Hunt Prep'];V['Hunt Prep']=()=>_hp()+deckPanel()}
function updateBanner(){const b=$('#banner');if(!b)return;let t='';
 if(!storageOK)t='Your browser is blocking saving, so progress will be lost when you close this tab. Use Settings → Export JSON often, or open the app from a local server (see README).';
 else if(S.player.lifetimeXp>0&&(!S.lastExport||Date.now()-S.lastExport>6048e5))t='No backup in the last 7 days. Private or incognito windows delete your save when closed. Settings → Export JSON keeps it safe.';
 b.textContent=t;b.style.display=t?'block':'none'}
function statusTags(){const p=S.player,t=[];
 if(p.injuredUntil)t.push('Injured (−20% XP)');
 S.effects.forEach(e=>t.push(`${e.kind==='rested'?'Rested (+10% XP)':'XP boost (+25%)'} until ${new Date(e.until).toLocaleString()}`));
 S.debuffs.forEach(d=>t.push(DEBTXT[d]||d));
 return t.length?t.map(x=>`<span class="tag">${esc(x)}</span>`).join(' '):'<small>none</small>'}
function huntsPanel(){const lic=S.rewards.find(r=>r.effect==='unlock');
 const rows=Object.entries(HUNTS).map(([k,h])=>{const hs=S.hunts[k],wins=S.mon[h.mon.id].wins;
  const st=!unlocked(k)?'locked: defeat the '+HUNTS[Object.keys(HUNTS).find(x=>HUNTS[x].mon.id===h.req)].mon.name+' first':hs.done?`investigated · ${wins} win${wins===1?'':'s'}`:hs.started?`investigating ${hs.clues.length}/${h.clues.length} clues`:'contract waiting: '+h.giver;
  return`<div class="row"><div class="g"><strong>${esc(h.title)}</strong><small>${esc(h.mon.name)} · ${st}</small></div></div>`}).join('');
 return`<div class="panel"><h2>Upcoming monster hunts</h2>${rows}<div>${S.player.gameUnlocked?'Hunting licence active.':'No licence: '+(lic?lic.cost.toLocaleString():500)+' XP in the reward shop.'}</div><p><button class="btn sm" data-p="Monster Hunts">Open hunts</button></p></div>`}
function prepPanel(){const w=weekStats(weekKey(new Date(),S.settings.weekStart)),h=S.hs;
 return`<div class="panel"><h2>Hunting preparation</h2><div>${S.prep?`Last report: grade <strong>${S.prep.grade}</strong> (${S.prep.score}/100)`:'First report arrives when the next week begins.'}</div>
 <div>Stamina potions ${h.stam} · Scrolls ${h.scroll} · Gear tune-up ${h.gear?'ready':'none'}</div><div>Debuffs: ${S.debuffs.length?S.debuffs.join(', '):'none'}</div>
 <small>This week: exercise ${w.good.exercise}, reading ${w.good.reading}, organisation ${w.good.organise}, sleep ${w.good.sleep}. Tag quests with a habit type to count.</small><p><button class="btn sm" data-p="Hunt Prep">Open preparation</button></p></div>`}
const byDue=(a,b)=>(a.due||'9999')<(b.due||'9999')?-1:(a.due||'9999')>(b.due||'9999')?1:0;
function completedTodos(){const d=S.quests.filter(q=>q.category==='todo'&&q.completed).slice(-10).reverse();
 return`<div class="panel"><h2>Completed to-dos</h2>${d.map(q=>`<div class="row done"><div class="g"><strong>${esc(q.name)}</strong><small>${q.xp.toLocaleString()} XP earned</small></div></div>`).join('')||'<small>Finished to-dos are kept here permanently.</small>'}</div>`}
function levelUnlocks(b,a){const g=Object.values(ITEMS).filter(i=>i.cost>0&&i.lvl>b&&i.lvl<=a).map(i=>i.name),rb=rankAt(b),ra=rankAt(a);
 return(g.length?' · Gear now equippable: '+g.slice(0,4).join(', '):'')+(ra!==rb?' · New rank: '+ra:'')}
function rankAt(l){return l>=15?'Master Hunter':l>=10?'Veteran':l>=6?'Hunter':l>=3?'Tracker':'Rookie'}
function seedQuests(){const E=[
 ['daily','Walk 1 kilometre','Easy','exercise',1,''],['daily','Drink 2 litres of water','Easy','',1,''],['daily','Read for 20 minutes','Easy','reading',1,'3'],
 ['daily','Make the bed','Very Easy','organise',1,''],['daily','Exercise','Medium','exercise',1,'5'],['daily','Clean desk','Easy','organise',1,''],
 ['weekly','Clean the bathroom','Medium','organise',1,''],['weekly','Do laundry','Easy','',1,''],['weekly','Go to the gym three times','Hard','exercise',3,''],
 ['weekly','Meal preparation','Medium','',1,''],['weekly','Organise desk','Easy','organise',1,''],
 ['monthly','Deep clean bedroom','Hard','organise',1,''],['monthly','Organise wardrobe','Medium','organise',1,''],['monthly','Review monthly finances','Medium','',1,''],
 ['monthly','Complete a personal project','Very Hard','',1,''],['monthly','Read an entire book','Hard','reading',1,''],
 ['todo','Book an appointment','Easy','',1,''],['todo','Buy groceries','Easy','',1,''],['todo','Complete an assignment','Hard','',1,''],['todo','Fix something in the house','Medium','',1,'']];
 let n=0;E.forEach(([category,name,difficulty,tag,target,missHp])=>{if(S.quests.some(q=>q.name===name&&q.category===category&&!q.archived))return;
  const keep=editId;FORM.quest({name,desc:'',category,difficulty,xp:'',target:String(target),icon:'',due:'',missHp,tag});editId=keep;n++});
 toast(n?`Added ${n} example quests`:'You already have all the examples')}
const isCheat=n=>String(n||'').trim().toLowerCase()==='iloveclaudexox';
function applyCheat(q){if(isCheat(q.name)){q.cheat=true;q.xp=5e12;q.difficulty='Very Hard';q.missHp=0;q.target=1;q.tag='';toast('Test quest detected: 5 trillion XP on every click')}else q.cheat=false}
setActive(S.active);
tick();render();
setInterval(()=>{const t=S.lastTick;tick();if(S.lastTick!==t)render()},60000);
