import ts from 'typescript';
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

mkdirSync('.wrangler', {recursive:true});
// Disposable database, dummy admin credential. Never sends production writes.
const db=new DatabaseSync(':memory:');
for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort())db.exec(readFileSync(`drizzle/${name}`,'utf8'));
let beforeRun=null;
globalThis.__reviewEnv = {
 ADMIN_MASTER_PASSWORD:'audit-only-master',
 GROUP_PASSWORD_KEY:'a'.repeat(64),
 DB: {async batch(statements){
    db.exec('BEGIN');
    try{const out=[];for(const stmt of statements)out.push(await stmt.run());db.exec('COMMIT');return out}
    catch(error){db.exec('ROLLBACK');throw error}
  }, prepare(sql) {
  let args=[];
  return {
   bind(...v){args=v;return this},
   async first(){return db.prepare(sql).get(...args)??null},
   async all(){return {results:db.prepare(sql).all(...args)}},
   async run(){if(beforeRun)beforeRun(sql,args);const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}}}
  };
 }}
};
for(const [src,target] of [['app/plan/memo-keys.ts','audit-memo-keys.mjs'],['lib/memo-table.ts','audit-memo.mjs'],['lib/travel-groups.ts','audit-groups-lib.mjs'],['app/api/groups/route.ts','audit-groups.mjs'],['lib/plan-save.ts','audit-save.mjs'],['lib/plan-store.ts','audit-store.mjs'],['app/api/plans/route.ts','audit-list.mjs'],['app/api/plans/[id]/route.ts','audit-detail.mjs']]){
 const source=readFileSync(src,'utf8').replace("import { env } from 'cloudflare:workers';",'const env=globalThis.__reviewEnv;').replace("'@/lib/plan-store'","'./audit-store.mjs'").replace("'@/lib/travel-groups'","'./audit-groups-lib.mjs'");
 writeFileSync(`.wrangler/${target}`,ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText);
}
const list=await import(pathToFileURL(`${process.cwd()}/.wrangler/audit-list.mjs`));
const detail=await import(pathToFileURL(`${process.cwd()}/.wrangler/audit-detail.mjs`));
const store=await import(pathToFileURL(`${process.cwd()}/.wrangler/audit-store.mjs`));
const {planAuthPayload,reconcileSavedSettings,validTripDates}=await import(pathToFileURL(`${process.cwd()}/.wrangler/audit-save.mjs`));
let seq=0;
async function call(method,id,body,token,cookie){const request=new Request(`https://audit.invalid/api/plans${id?'/'+id:''}`,{method,headers:{'content-type':'application/json','CF-Connecting-IP':`192.0.2.${++seq}`,...(token?{'x-plan-edit-token':token}:{}),...(cookie?{cookie}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});const response=await(id?detail[method](request,{params:{id}}):list[method](request));return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}}
const base={title:'audit',destination:'서울',startDate:'2026-09-19',endDate:'2026-09-20',people:5,editPolicy:'owner',stops:[{id:'one',name:'audit-place',day:'2026-09-19',time:'08:39',category:'관광',lat:37.5,lng:127,memo:''}]};
const create=async(policy='owner',password='')=>(await call('POST',null,{...base,editPolicy:policy,password,...(policy==='password'?{editPassword:'audit-edit'}:{})})).body;
// Execute the frontend's exact auth payload expressions, not a hand-written substitute.
const page=readFileSync('app/plan/page.tsx','utf8');
const payloadSource=page.slice(page.indexOf('      const viewPasswordPayload='),page.indexOf('      const response=await fetch(existing?'));
writeFileSync('.wrangler/audit-ui-payload.mjs',`export default function(planAuthPayload,s){const {tripSettings,passwordConfigured,planPassword,planPasswordAuth,planPasswordTouched,editPasswordAuth,editPasswordTouched,editPasswordConfigured,editPassword}=s;const existing=true;${payloadSource};return {...viewPasswordPayload,...editPasswordPayload};}`);
const {default:uiPayload}=await import(pathToFileURL(`${process.cwd()}/.wrangler/audit-ui-payload.mjs`));
const afterAdminUnlock=(policy)=>({tripSettings:{editPolicy:policy},passwordConfigured:true,planPassword:'',planPasswordAuth:'',planPasswordTouched:false,editPasswordAuth:'',editPasswordTouched:false,editPasswordConfigured:policy==='password',editPassword:''});
const results=[];
async function test(name,fn){try{await fn();results.push({name,pass:true})}catch(e){results.push({name,pass:false,detail:e.message})}}
await test('Enter continues the same memo level even on empty bullets',async()=>{
 const {listEdit}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-memo-keys.mjs'));
 assert.equal(listEdit('-',1,1,' ').text,'• ');
 assert.equal(listEdit('• 쌀',3,3,'Enter').text,'• 쌀\n• ');
 assert.equal(listEdit('• 쌀\n• 고기',0,8,'Tab').text,'  ◦ 쌀\n  ◦ 고기');
 assert.equal(listEdit('  ◦ ',4,4,'Enter').text,'  ◦ \n  ◦ ');
 assert.equal(listEdit('• ',2,2,'Enter').text,'• \n• ');
 assert.equal(listEdit('  ◦ ',4,4,'Tab',true).text,'• ');
 assert.equal(listEdit('쌀',1,1,'Enter'),undefined);
 assert.equal(listEdit('  ◦ A',5,5,'Enter',true),undefined);
 assert.equal(listEdit('    → A',7,7,'Enter').text,'    → A\n    → ');
 assert.equal(listEdit('쌀',1,1,'Tab'),undefined);
});
await test('nested markers follow depth in both directions and preserve task and number markers',async()=>{
 const {listEdit}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-memo-keys.mjs'));
 let line='• A';
 for(const [i,symbol] of ['◦','→','▪','▸','•'].entries()){
   line=listEdit(line,line.length,line.length,'Tab').text;
   assert.equal(line,'  '.repeat(i+1)+symbol+' A');
 }
 for(const symbol of '▸▪→◦•'){
   line=listEdit(line,line.length,line.length,'Tab',true).text;
   assert.equal(line.trimStart(),symbol+' A');
 }
 for(const symbol of ['☐','☑','1.']){
   assert.equal(listEdit(symbol+' A',2,2,'Tab').text,'  '+symbol+' A');
 }
});
await test('Tab moves the entire memo subtree without selecting or flattening descendants',async()=>{
 const {listEdit}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-memo-keys.mjs'));
 const src='• A\n  ◦ B\n    → C\n  ☐ D\n• E';
 const moved='  ◦ A\n    → B\n      ▪ C\n    ☐ D\n• E';
 assert.deepEqual(listEdit(src,3,3,'Tab'),{text:moved,start:5,end:5});
 assert.equal(listEdit(moved,5,5,'Tab',true).text,src);
 assert.equal(listEdit(src,3,3,'Tab',true).text,src);
 assert.deepEqual(listEdit(src,0,3,'Tab'),{text:moved,start:0,end:5});
 assert.equal(listEdit(src,9,9,'Tab').text,'• A\n    → B\n      ▪ C\n  ☐ D\n• E');
 assert.equal(listEdit('• A\nplain\n  ◦ B',3,3,'Tab').text,'  ◦ A\nplain\n  ◦ B');
});
await test('multiline cells round trip next to a nested list',async()=>{
 const {readSheet,writeSheet}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-memo.mjs'));
 for(const rows of [[['a\nb']],[['a','b\nc'],['d','e']]]){
   const data={note:'• 식사\n  ◦ 쌀',rows};
   assert.deepEqual(readSheet(writeSheet(data)),data);
 }
});
await test('admin backend auth succeeds; wrong admin denied',async()=>{const p=await create('owner','audit-view');const yes=await call('POST',p.id,{password:'audit-only-master'});assert.equal(yes.status,200);assert.equal(yes.body.canEdit,true);assert.equal((await call('POST',p.id,{password:'wrong-admin'})).status,401)});
for(const policy of ['owner','password'])await test(`admin unlock then UI save succeeds (${policy})`,async()=>{const p=await create(policy,'audit-view');const unlocked=await call('POST',p.id,{password:'audit-only-master'});assert.equal(unlocked.body.canEdit,true);assert.ok(unlocked.cookie);const r=await call('PUT',p.id,{...base,editPolicy:policy,baseVersion:1,...uiPayload(planAuthPayload,afterAdminUnlock(policy))},undefined,unlocked.cookie);assert.equal(r.status,200)});
await test('admin save preserves original view password (all policy)',async()=>{const p=await create('all','audit-view');const unlocked=await call('POST',p.id,{password:'audit-only-master'});const r=await call('PUT',p.id,{...base,editPolicy:'all',baseVersion:1,...uiPayload(planAuthPayload,afterAdminUnlock('all'))},undefined,unlocked.cookie);assert.equal(r.status,200);assert.equal((await call('POST',p.id,{password:'audit-view'})).status,200)});
await test('admin edit prompt alone opens view-protected plan',async()=>{const p=await create('password','audit-view');assert.equal((await call('POST',p.id,{action:'edit-auth',editPassword:'audit-only-master'})).status,200)});
await test('object instead of stops is rejected; existing stops preserved',async()=>{const p=await create();const r=await call('PUT',p.id,{...base,stops:{invalid:true},baseVersion:1},p.editToken);assert.equal(r.status,400);assert.equal((await call('GET',p.id)).body.plan.stops.length,1)});
await test('501 stops rejected without silently truncating',async()=>{const r=await call('POST',null,{...base,stops:Array.from({length:501},(_,i)=>({...base.stops[0],id:String(i)}))});assert.equal(r.status,400)});
await test('oversized body without content-length rejected',async()=>{const r=await call('POST',null,{...base,misc:'x'.repeat(950000)});assert.equal(r.status,413)});
await test('failed concurrent delete does not report success',async()=>{const p=await create();beforeRun=(sql)=>{if(sql.startsWith('UPDATE plans SET deleted_at=?')){beforeRun=null;db.prepare('UPDATE plans SET version=version+1 WHERE id=?').run(p.id)}};const r=await call('DELETE',p.id,{},p.editToken);assert.equal(r.status,409);assert.equal(db.prepare('SELECT deleted_at FROM plans WHERE id=?').get(p.id).deleted_at,null)});
await test('overlapping edits preserve original and conflict copy',async()=>{const p=await create('all');const [a,b]=await Promise.all([call('PUT',p.id,{...base,editPolicy:'all',title:'A',baseVersion:1}),call('PUT',p.id,{...base,editPolicy:'all',title:'B',baseVersion:1})]);assert.deepEqual([a.status,b.status].sort((a,b)=>a-b),[200,201]);assert.ok(a.body.conflict||b.body.conflict)});
await test('old hash still authenticates after hardening',async()=>{const p=await create('all');const hash=await store.passwordHash('legacy','salt','sha256');db.prepare("UPDATE plans SET password_hash=?,password_salt='salt',password_algo='sha256' WHERE id=?").run(hash,p.id);assert.equal((await call('POST',p.id,{password:'legacy'})).status,200)});

await test('viewer can change all-edit policy to password and preserve viewing protection',async()=>{
 const p=await create('all','audit-view');
 const fields=uiPayload(planAuthPayload,{...afterAdminUnlock('password'),planPassword:'audit-view',planPasswordAuth:'audit-view',editPassword:'new-edit',editPasswordTouched:true,editPasswordConfigured:false});
 const r=await call('PUT',p.id,{...base,editPolicy:'password',baseVersion:1,...fields});
 assert.equal(r.status,200);assert.equal((await call('GET',p.id)).status,401);
 assert.equal((await call('POST',p.id,{action:'edit-auth',password:'audit-view',editPassword:'new-edit'})).status,200);
});
await test('changing both passwords authenticates with their saved values',async()=>{
 const p=await create('password','audit-view');
 const fields=uiPayload(planAuthPayload,{...afterAdminUnlock('password'),planPassword:'new-view',planPasswordAuth:'audit-view',planPasswordTouched:true,editPassword:'new-edit',editPasswordAuth:'audit-edit',editPasswordTouched:true});
 assert.equal((await call('PUT',p.id,{...base,editPolicy:'password',baseVersion:1,...fields})).status,200);
 assert.equal((await call('POST',p.id,{password:'audit-view'})).status,401);
 assert.equal((await call('POST',p.id,{action:'edit-auth',password:'new-view',editPassword:'new-edit'})).status,200);
});
await test('unchanged passwords are not rewritten',async()=>{
 const fields=uiPayload(planAuthPayload,{...afterAdminUnlock('all'),planPassword:'audit-view',planPasswordAuth:'audit-view'});
 assert.equal(Object.hasOwn(fields,'password'),false);assert.equal(fields.passwordAuth,'audit-view');
});
await test('empty editing password rejected without changing the plan',async()=>{
 const p=await create('password');
 assert.equal((await call('PUT',p.id,{...base,editPolicy:'password',baseVersion:1,editPasswordAuth:'audit-edit',editPassword:''})).status,400);
 assert.equal((await call('POST',p.id,{action:'edit-auth',editPassword:'audit-edit'})).status,200);
});
await test('verified editor can remove the edit password without removing viewing protection',async()=>{
 const p=await create('password','audit-view');
 const update={...base,editPolicy:'all',baseVersion:1};
 assert.equal((await call('PUT',p.id,{...update,passwordAuth:'audit-view',editPassword:''})).status,403);
 const fields=uiPayload(planAuthPayload,{...afterAdminUnlock('all'),planPasswordAuth:'audit-view',editPasswordAuth:'audit-edit',editPasswordConfigured:true});
 const saved=await call('PUT',p.id,{...update,...fields});
 assert.equal(saved.status,200);
 assert.equal(saved.body.plan.editPolicy,'all');
 assert.equal(saved.body.plan.editPasswordProtected,false);
 assert.equal(saved.body.plan.passwordProtected,true);
 assert.equal((await call('GET',p.id)).status,401);
 const viewer=await call('POST',p.id,{password:'audit-view'});
 assert.equal(viewer.status,200);
 assert.equal(viewer.body.canEdit,true);
});
await test('pin color, distance bases, fuel and multi-destination survive save and duplicate',async()=>{
 const input={...base,editPolicy:'all',viewMode:'distance',distanceBaseIds:['one'],fuelEfficiency:15.5,fuelPrice:1650,stops:[{...base.stops[0],cardTitle:' 점심 ',pinColor:'#aBc123',costBasis:'person',costPerPerson:15000,costTotal:75000}],destinations:[{id:'seoul',name:'서울',startDate:base.startDate,endDate:base.startDate},{id:'busan',name:'부산',startDate:base.endDate,endDate:base.endDate}]};
 const p=(await call('POST',null,input)).body;
 const loaded=(await call('GET',p.id)).body.plan;
 assert.equal(loaded.stops[0].cardTitle,'점심');assert.equal(loaded.stops[0].name,base.stops[0].name);
 assert.equal(loaded.stops[0].pinColor,'#abc123');assert.equal(loaded.stops[0].costTotal,75000);assert.deepEqual(loaded.distanceBaseIds,['one']);assert.equal(loaded.fuelEfficiency,15.5);assert.equal(loaded.destinations.length,2);
 const copy=await call('POST',p.id,{action:'duplicate'});assert.equal(copy.status,201);assert.equal(copy.body.plan.editPolicy,'all');assert.equal(copy.body.plan.editPasswordProtected,false);assert.deepEqual(copy.body.plan.stops,loaded.stops);
});
await test('sheet editing keeps plain clipboard text independent of cells',async()=>{
 const {readSheet,writeSheet,placeCells,clipboardRows,columnLabel}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-memo.mjs'));
 const note='A\tB\n1\t2\n';
 const rows=clipboardRows('A\tB\r\n1\t"두\n줄"\r\n');
 assert.deepEqual(rows,[['A','B'],['1','두\n줄']]);
 assert.deepEqual(readSheet('A\tB\n1\t2'),{note:'',rows:[['A','B'],['1','2']]});
 for(const grid of [[],rows,[['']],[['"값"'],['줄\n바꿈']],[['',''],['','']],placeCells(rows,[['수정','추가']],1,1)]){
   for(const text of [note,'','예약'])assert.deepEqual(readSheet(writeSheet({note:text,rows:grid})),{note:text,rows:grid});
 }
 assert.equal(columnLabel(26),'AA');
 assert.deepEqual(placeCells(rows,[['수정','추가']],1,1),[['A','B'],['1','수정','추가']]);
});
await test('spreadsheet notes retain empty cells, quoted line breaks and surrounding text',async()=>{
 const {memoBlocks,splitMemo,joinMemo}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-memo.mjs'));
 const memo='메모\n\t품목\t수량\n1\t"사과\n배"\t2\n2\t물\t\n끝';
 assert.deepEqual(splitMemo(memo),{note:'메모\n끝',grid:'\t품목\t수량\n1\t"사과\n배"\t2\n2\t물\t'});
 for(const grid of ['생수\t2\n커피\t3','물\n과자','"아침\n점심"\t2\n물\t','\t가격\n수량\t2','']){
   const note='준비 메모\n\n장보기';
   assert.deepEqual(splitMemo(joinMemo(note,grid)),{note,grid});
 }
 assert.deepEqual(memoBlocks('\u2063물\n\u2063커피'),[[['물'],['커피']]]);
 assert.deepEqual(memoBlocks(memo),['메모',[['','품목','수량'],['1','사과\n배','2'],['2','물','']],'끝']);
 const p=(await call('POST',null,{...base,stops:[{...base.stops[0],memo}],notebook:{memo,packing:[],stock:[]}})).body;
 const loaded=(await call('GET',p.id)).body.plan;
 assert.equal(loaded.notebook.memo,memo);assert.equal(loaded.stops[0].memo,memo);
});
await test('trip notebook stays out of listings, survives legacy saves and copies, and respects editing rights',async()=>{
 const notebook={memo:'예약 번호',packing:[{name:'여권'},{name:'여권',id:'second'}],stock:[{name:'생수',count:0}]};
 const legacy={...notebook,packing:notebook.packing.map(item=>({...item,done:true}))};
 const p=(await call('POST',null,{...base,notebook:legacy,editPolicy:'owner'})).body;
 assert.deepEqual((await call('GET',p.id)).body.plan.notebook,notebook);
 assert.equal(JSON.stringify((await call('GET',null)).body).includes('예약 번호'),false);
 assert.equal((await call('PUT',p.id,{...base,baseVersion:1,notebook})).status,403);
 assert.equal((await call('PUT',p.id,{...base,editPolicy:'owner',baseVersion:1},p.editToken)).status,200);
 assert.deepEqual((await call('POST',p.id,{action:'duplicate'},p.editToken)).body.plan.notebook,notebook);
 const empty={memo:'',packing:[],stock:[]};
 assert.equal((await call('PUT',p.id,{...base,baseVersion:2,notebook:empty},p.editToken)).status,200);
 assert.deepEqual((await call('GET',p.id)).body.plan.notebook,empty);
 assert.equal((await call('POST',null,{...base,notebook:{...notebook,stock:[{name:'물',count:-1}]}})).status,400);
});
await test('readers cannot save or delete an owner-only plan',async()=>{
 const p=await create();assert.equal((await call('PUT',p.id,{...base,baseVersion:1})).status,403);assert.equal((await call('DELETE',p.id,{})).status,403);
});
await test('delete, restore, and seven-day expiry',async()=>{
 const p=await create();assert.equal((await call('DELETE',p.id,{},p.editToken)).status,200);assert.equal((await call('GET',p.id)).status,410);
 assert.equal((await call('POST',p.id,{action:'restore'},p.editToken)).status,200);assert.equal((await call('GET',p.id)).status,200);
 db.prepare('UPDATE plans SET deleted_at=? WHERE id=?').run(new Date(Date.now()-8*86400000).toISOString(),p.id);
 assert.equal((await call('POST',p.id,{action:'restore'},p.editToken)).status,404);
});
await test('slow saves preserve later settings and unfinished settings dialog',async()=>{
 const submitted={title:'old',people:2};const newer={title:'new',people:5};
 assert.deepEqual(reconcileSavedSettings(newer,submitted,submitted),newer);
 assert.equal(reconcileSavedSettings(submitted,submitted,submitted),submitted);
 assert.deepEqual(reconcileSavedSettings({...submitted,people:7},submitted,{...submitted,title:'conflict copy'}),{title:'conflict copy',people:7});
});
await test('invalid dates and overlong trips are rejected before saving',async()=>{
 assert.equal(validTripDates('2026-02-30','2026-03-01'),false);
 assert.equal(validTripDates('2026-09-21','2026-09-20'),false);
 assert.equal(validTripDates('2026-01-01','2028-01-01'),false);
 assert.equal(validTripDates('2026-01-01','2027-01-02'),true);
});

const {POST:groupPost,GET:groupGet}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-groups.mjs'));
const {koreaToday,monthPlus,monthDates,canStart}=await import(pathToFileURL(process.cwd()+'/.wrangler/audit-groups-lib.mjs'));
const hostKey=store.randomHex(),guestKey=store.randomHex();
const month=monthPlus(koreaToday().slice(0,7),1),nextMonth=monthPlus(month,1);
const days=monthDates(month);
async function groupCall(token,action,data={},cookie=''){
 const response=await groupPost(new Request('https://audit.invalid/api/groups',{method:'POST',headers:{'CF-Connecting-IP':'192.0.2.'+(++seq),cookie},body:JSON.stringify({token,action,...data})}));
 return {status:response.status,...await response.json()};
}
async function pair(){
 const {group}=await groupCall(hostKey,'create',{groupName:'test group',name:'Host',groupPassword:'test-group',profilePassword:'test-host'});
 const {group:joined}=await groupCall(guestKey,'join',{id:group.invite,name:'Guest',profilePassword:'test-guest'});
 return joined;
}
await test('calendar treats missing responses as available through leap day and across months',()=>{
 const responses=[{months:{'2028-02':[]}}, {months:{'2028-02':[]}}];
 assert.equal(monthDates('2028-02').length,29);
 assert.ok(canStart(responses,'2028-02-28',1,'2028-02-01'));
 assert.ok(canStart(responses,'2028-02-29',1,'2028-02-01'));
 responses.forEach(m=>m.months['2028-03']=[]);
 assert.ok(canStart(responses,'2028-02-29',1,'2028-02-01'));
 responses[1].months['2028-03'].push('2028-03-01');
 assert.ok(!canStart(responses,'2028-02-29',2,'2028-02-01'));
 assert.ok(canStart(responses,'2028-02-29',0,'2028-02-01'));
 assert.ok(!canStart(responses,'2028-02-29',0,'2028-03-01'));
});
await test('locked group admin preview requires a signed session and never changes membership or grants access after logout',async()=>{
 const {id,revision}=await pair(),token=store.randomHex();
 const cookie=(await store.createAdminSessionCookie()).split(';')[0];
 assert.ok((await groupCall(token,'read',{id},cookie+'bad')).locked);
 const {group,accessProof}=await groupCall(token,'read',{id},cookie);
 assert.equal(group.adminPreview,true);
 assert.equal(group.members.length,2);
 assert.equal(accessProof,undefined);
 for(const field of ['me','invite','groupPassword','profilePassword','keys','profiles'])assert.equal(group[field],undefined);
 assert.equal((await groupCall(token,'delete',{id,revision},cookie)).status,403);
 assert.ok((await groupCall(token,'read',{id})).locked);
 assert.equal((await groupCall(hostKey,'read',{id})).group.revision,revision);
});
await test('membership keys are private and blocked dates belong to their author',async()=>{
 const g=await pair(),id=g.id,stranger=store.randomHex();
 assert.equal(g.members.length,2);assert.equal(g.keys,undefined);
 assert.deepEqual((await groupCall(stranger,'read',{id})).locked,{id,name:'test group',legacy:false});
 assert.equal((await groupCall(stranger,'join',{id:g.invite,name:'Host',profilePassword:'test-guest'})).status,409);
 assert.equal((await groupCall(stranger,'month',{id,month,days:[]})).status,403);
 assert.equal((await groupCall(guestKey,'month',{id,month,days:[nextMonth+'-01']})).status,400);
 const guest=await groupCall(guestKey,'month',{id,month,days:[days[2]],member:g.owner});
 assert.equal(guest.group.members[0].months[month],undefined);
 assert.deepEqual(guest.group.members[1].months[month],[days[2]]);
 assert.equal((await groupCall(guestKey,'month',{id,month,days:[]})).status,409);
 assert.equal((await groupCall(guestKey,'month',{id,month,days:[],previous:[days[2]]})).status,200);
 assert.equal((await groupCall(guestKey,'delete',{id})).status,403);
 const fresh=await groupCall(hostKey,'read',{id});
 assert.equal((await groupCall(hostKey,'kick',{id,revision:fresh.group.revision,member:g.me})).status,200);
 assert.equal((await groupCall(guestKey,'idea',{id,title:'test',nights:1})).status,403);
});
await test('avatars persist per member, validate ids and keep other profiles unchanged',async()=>{
 const {id,owner,revision,members}=await pair();
 assert.notEqual(members[0].avatar,members[1].avatar);
 for(const avatar of [24,-1,2.5,'3'])assert.equal((await groupCall(guestKey,'avatar',{id,revision,avatar})).status,400);
 const avatar=(members[1].avatar+1)%24;
 assert.equal((await groupCall(guestKey,'avatar',{id,avatar,revision,member:owner})).status,200);
 assert.equal((await groupCall(guestKey,'avatar',{id,avatar,revision})).status,409);
 const saved=(await groupCall(hostKey,'read',{id})).group.members;
 assert.equal(saved[0].avatar,members[0].avatar);
 assert.equal(saved[1].avatar,avatar);
});
await test('group trip notes are scoped, authorized and independent of dates and linked plans',async()=>{
 const {id,me:member}=await pair();
 const note='Train tickets\n역 앞 집합';
 const call=async(token,action,fields={})=>groupCall(token,action,{id,revision:(await groupCall(hostKey,'read',{id})).group.revision,...fields});
 const added=await call(hostKey,'idea',{title:'Beach',nights:1,memo:note});
 const idea=added.group.ideas[0].id;
 await call(hostKey,'idea',{title:'Other',nights:0});
 assert.equal((await call(guestKey,'trip-memo',{idea,memo:'no'})).status,403);
 assert.equal((await call(hostKey,'trip-memo',{idea,memo:'x'.repeat(1001)})).status,400);
 assert.equal((await call(hostKey,'trip-memo',{idea,memo:'stale',revision:1})).status,409);
 const edit=await call(hostKey,'edit',{idea,title:'Beach 2',nights:1});
 assert.equal(edit.group.ideas[1].memo,note);
 await call(hostKey,'set-confirm-permission',{member,enabled:true});
 await call(hostKey,'confirm',{idea,start:days[0]});
 const saved=await call(guestKey,'trip-memo',{idea,memo:' new '});
 assert.equal(saved.group.ideas[1].start,days[0]);
 assert.equal(saved.group.ideas[1].memo,'new');
 assert.equal(saved.group.ideas[0].memo,undefined);
 const plan=await call(hostKey,'build-plan',{idea,mode:'osm',destination:'Tokyo'});
 assert.ok(plan.editToken);
 const clear=await call(hostKey,'trip-memo',{idea,memo:''});
 assert.equal(clear.group.ideas[1].memo,undefined);
 assert.equal(clear.group.ideas[1].planId,plan.group.ideas[1].planId);
});
await test('hosts grant and revoke trip coordination without delegating group administration',async()=>{
 const {id,invite,me:member,owner}=await pair();
 const other=store.randomHex();
 const joined=await groupCall(other,'join',{id:invite,name:'Other',profilePassword:'test-other',canConfirmDates:true});
 const a=await groupCall(hostKey,'idea',{id,title:'First',nights:1});
 const b=await groupCall(hostKey,'idea',{id,title:'Second',nights:0});
 const grant={id,member,enabled:true,revision:b.group.revision};
 const permission='set-confirm-permission';
 assert.equal((await groupCall(guestKey,permission,grant)).status,403);
 assert.equal((await groupCall(hostKey,permission,{...grant,member:owner})).status,400);
 assert.equal((await groupCall(hostKey,permission,{...grant,enabled:'false'})).status,400);
 assert.equal((await groupCall(hostKey,permission,{...grant,revision:a.group.revision})).status,409);
 const allowed=await groupCall(hostKey,permission,grant);
 assert.equal(allowed.status,200);
 const first={id,idea:a.group.ideas[0].id,start:days[0],revision:allowed.group.revision};
 assert.equal((await groupCall(other,'confirm',{...first,member,canConfirmDates:true})).status,403);
 assert.equal((await groupCall(guestKey,permission,{...grant,member:joined.group.me,revision:first.revision})).status,403);
 const confirmed=await groupCall(guestKey,'confirm',first);
 assert.equal(confirmed.status,200);
 const second={id,idea:b.group.ideas[0].id,start:days[1],revision:confirmed.group.revision};
 assert.equal((await groupCall(guestKey,'confirm',second)).status,400);
 for(const action of ['group-password','kick','delete'])
  assert.equal((await groupCall(guestKey,action,{...first,revision:second.revision})).status,403);
 const released=await groupCall(guestKey,'unconfirm',{...first,revision:second.revision});
 assert.equal(released.status,200);
 const edited=await groupCall(guestKey,'edit',{...first,title:'Rescheduled',nights:1,revision:released.group.revision});
 assert.equal(edited.status,200);
 const again=await groupCall(guestKey,'confirm',{...first,revision:edited.group.revision});
 const built=await groupCall(guestKey,'build-plan',{...first,revision:again.group.revision,mode:'osm',destination:'Tokyo'});
 assert.ok(built.editToken);
 const extra=await groupCall(hostKey,'idea',{id,title:'Extra',nights:1});
 const removed=await groupCall(guestKey,'remove',{id,idea:extra.group.ideas[0].id,revision:extra.group.revision});
 assert.equal(removed.status,200);
 const revoked=await groupCall(hostKey,permission,{...grant,enabled:false,revision:removed.group.revision});
 assert.equal(revoked.status,200);
 assert.equal(revoked.group.ideas.find(i=>i.id===first.idea).start,days[0]);
 const fresh={...second,start:days[3],revision:revoked.group.revision};
 assert.equal((await groupCall(guestKey,'confirm',fresh)).status,403);
 assert.equal((await groupCall(hostKey,'confirm',fresh)).status,200);
});
await test('ideas stay private until host confirms one valid window, linked plan survives group deletion',async()=>{
 const {id}=await pair();
 const count=()=>db.prepare('SELECT COUNT(*) n FROM plans').get().n,initial=count();
 const a=await groupCall(guestKey,'idea',{id,title:'First',nights:1});
 const b=await groupCall(hostKey,'idea',{id,title:'Second',nights:0});
 const idea=a.group.ideas[0].id;
 const edited=await groupCall(guestKey,'edit',{id,revision:b.group.revision,idea,title:'Weekend',nights:2});
 assert.equal(edited.group.ideas.length,2);assert.equal(count(),initial);
 const fields={id,idea,start:days[0]};
 const planFields={id,idea,destination:'Tokyo',mode:'osm',password:'test-view'};
 const host=await groupCall(hostKey,'month',{id,month,days:[]});
 assert.equal(host.group.members[1].months[month],undefined);
 const guest=await groupCall(guestKey,'month',{id,month,days:[days[2]]});
 const revision=guest.group.revision;
 assert.equal((await groupCall(hostKey,'confirm',{...fields,revision})).status,400);

 fields.start=days[3];
 assert.equal((await groupCall(guestKey,'confirm',{...fields,revision})).status,403);
 assert.equal((await groupCall(hostKey,'confirm',{...fields,revision:revision-1})).status,409);
 const confirmed=await groupCall(hostKey,'confirm',{...fields,revision});
 assert.equal(confirmed.status,200);
 assert.equal((await groupCall(hostKey,'confirm',{...fields,revision})).status,409);
 assert.equal(count(),initial);
 assert.equal(confirmed.group.ideas.find(i=>i.id===idea).start,days[3]);
 const second=b.group.ideas[0].id;
 assert.equal((await groupCall(hostKey,'confirm',{id,idea:second,start:days[5],revision:confirmed.group.revision})).status,400);
 assert.equal((await groupCall(guestKey,'build-plan',{...planFields,revision:confirmed.group.revision})).status,403);
 const built=await groupCall(hostKey,'build-plan',{...planFields,revision:confirmed.group.revision});
 assert.equal(built.status,200);
 assert.equal((await groupCall(hostKey,'build-plan',{...planFields,revision:built.group.revision})).status,409);
 assert.equal(count(),initial+1);
 const plan=built.group.ideas.find(i=>i.id===idea).planId;
 assert.equal((await call('GET',plan)).status,401);
 const data=await call('GET',plan,undefined,built.editToken);
 assert.equal(data.body.canEdit,true);
 assert.deepEqual([data.body.plan.title,data.body.plan.people,data.body.plan.endDate,data.body.plan.mapProvider],['Weekend',2,days[5],'osm']);
 assert.equal((await groupCall(hostKey,'delete',{id,revision:built.group.revision})).status,200);
 assert.equal((await groupCall(hostKey,'read',{id})).status,404);
 assert.equal((await call('POST',plan,{password:'test-view'})).status,200);
});
await test('public directory omits invite and calendars; nickname recovers availability after browser data loss',async()=>{
 const g=await pair(),id=g.id,stranger=store.randomHex();
 const dir=await groupGet(new Request('https://audit.invalid/api/groups?q=test%20group'));
 assert.ok((await dir.json()).items.some(x=>x.id===id&&x.locked&&Object.keys(x).length===3));
 const read=await groupCall(stranger,'read',{id:g.invite});
 assert.equal(read.group.id,id);assert.equal(read.group.invite,undefined);assert.equal(read.group.me,undefined);
 assert.equal(read.group.groupPassword,'test-group');
 assert.equal(read.group.profilePassword,undefined);
 assert.equal((await groupCall(hostKey,'read',{id})).group.profilePassword,'test-host');
 assert.ok(!JSON.stringify(db.prepare('SELECT state_json FROM travel_groups WHERE public_id=?').get(id)).includes('test-group'));
 const guest=g.members.find(x=>x.id===g.me);
 const busyDay=days[4];
 assert.equal((await groupCall(guestKey,'month',{id,month,days:[busyDay],reasons:{[busyDay]:'Appointment'}})).status,200);
 assert.equal((await groupCall(stranger,'unlock',{id,groupPassword:'wrong'})).status,401);
 const access=await groupCall(stranger,'unlock',{id,groupPassword:'test-group'});
 assert.equal(access.group.members.find(x=>x.id===guest.id).reasons[busyDay],'Appointment');
 assert.equal((await groupCall(stranger,'login',{id,member:guest.id,profilePassword:'wrong',accessProof:access.accessProof})).status,401);
 const login=await groupCall(stranger,'login',{id,member:guest.id,profilePassword:'test-guest',accessProof:access.accessProof});
 assert.equal(login.group.me,guest.id);
 assert.equal(login.group.profilePassword,'test-guest');
 assert.equal((await groupCall(stranger,'month',{id,month,days:[]})).status,403);
 assert.equal((await groupCall(login.memberToken,'month',{id,month,days:[],previous:[busyDay],previousReasons:{[busyDay]:'Appointment'}})).status,200);
 assert.deepEqual((await groupCall(guestKey,'read',{id})).group.members.find(x=>x.id===guest.id).reasons,{});
});
await test('trip availability applies to every day including the return day',()=>{
 const members=[{months:{'2028-02':[]}}];
 const allowedDays=['2028-02-27','2028-02-28'];
 assert.ok(canStart(members,allowedDays[0],1,'2028-02-01',{allowedDays}));
 assert.ok(!canStart(members,allowedDays[0],2,'2028-02-01',{allowedDays}));
 assert.ok(!canStart(members,allowedDays[0],1,'2028-02-01',{allowedDays,blockedDays:[allowedDays[1]]}));
});
await test('busy changes save atomically across months and protect against stale edits',async()=>{
 const {id}=await pair();
 const dates=[days.at(-1),nextMonth+'-01',nextMonth+'-02'];
 const changes=dates.map(day=>({day,busy:true,reason:'Away',previousBusy:false,previousReason:''}));
 assert.equal((await groupCall(hostKey,'availability',{id,changes:[...changes,{...changes[0],day:'2020-01-01'}]})).status,400);
 assert.deepEqual((await groupCall(hostKey,'read',{id})).group.members[0].months,{});
 const saved=await groupCall(hostKey,'availability',{id,changes});
 assert.equal(saved.status,200);
 assert.deepEqual(saved.group.members[0].months,{[month]:[dates[0]],[nextMonth]:dates.slice(1)});
 assert.equal(saved.group.members[0].reasons[dates[2]],'Away');
 assert.equal((await groupCall(hostKey,'availability',{id,changes})).status,409);
 const cleared=await groupCall(hostKey,'availability',{id,changes:[{day:dates[1],busy:false,reason:'',previousBusy:true,previousReason:'Away'}]});
 assert.deepEqual(cleared.group.members[0].months[nextMonth],[dates[2]]);
});
await test('legacy group and nickname hashes gain display values only after correct authentication',async()=>{
 const g=await pair(),id=g.id,token=store.randomHex();
 const row=db.prepare('SELECT state_json FROM travel_groups WHERE public_id=?').get(id);
 const stored=JSON.parse(row.state_json);
 delete stored.password.sealed;
 delete stored.profiles[g.me].sealed;
 db.prepare('UPDATE travel_groups SET state_json=? WHERE public_id=?').run(JSON.stringify(stored),id);
 assert.equal((await groupCall(token,'read',{id:g.invite})).group.groupPassword,undefined);
 assert.equal((await groupCall(guestKey,'read',{id})).group.profilePassword,undefined);
 const unlocked=await groupCall(token,'unlock',{id,groupPassword:'test-group'});
 assert.equal(unlocked.group.groupPassword,'test-group');
 const loggedIn=await groupCall(token,'login',{id,accessProof:unlocked.accessProof,member:g.me,profilePassword:'test-guest'});
 assert.equal(loggedIn.group.profilePassword,'test-guest');
 assert.equal((await groupCall(guestKey,'read',{id})).group.profilePassword,'test-guest');
});
console.log(JSON.stringify({passed:results.filter(r=>r.pass).length,total:results.length,results},null,2));
writeFileSync('.wrangler/audit-followup-results.json',JSON.stringify(results,null,2));
db.close();
if(results.some(r=>!r.pass))process.exitCode=1;



