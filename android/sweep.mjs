import { setTimeout as sleep } from "node:timers/promises";
import { execFileSync } from "node:child_process";
let ws;
async function connect(){
const pages = await (await fetch("http://127.0.0.1:9222/json/list")).json();
const page = pages.find(p=>p.url.startsWith("http://127.0.0.1:33281"));
if (!page) throw Error("No running WebView");
ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail});

ws.onmessage = event => {
 const data=JSON.parse(event.data);
 if(data.id)requests.get(data.id)?.(data);
 if(data.method==="Runtime.exceptionThrown") console.log("WebView exception",data.params.exceptionDetails.text);
};
ws.onclose=()=>{for(const resolve of requests.values())resolve({error:{message:"connection closed"}})};
}
let id=0;
const requests = new Map();
await connect();
async function call(method, params={}) {
 if(ws.readyState!==1)await connect();
 const n=++id;
 const result = await new Promise(resolve=>{const timer=setTimeout(()=>resolve({error:{message:"timeout "+method}}),5000); requests.set(n,v=>{clearTimeout(timer);resolve(v)});ws.send(JSON.stringify({id:n,method,params}))});
 requests.delete(n);
 if(result.error)throw Error(result.error.message);
 return result.result;
}
await call("Runtime.enable");
async function js(expression){
 const reply=await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
 if(reply.exceptionDetails)throw Error(reply.exceptionDetails.exception?.description??"evaluation error");
 return reply.result.value;
}
async function wait(expr){
 for(let i=0;i<32;i++){try{if(await js('Boolean('+expr+')'))return}catch{} await sleep(250)}
 throw Error("timeout "+expr);
}
const q=s=>"document.querySelector("+JSON.stringify(s)+")";
const tid=t=>'[data-testid="'+t+'"]';
async function tap(s){
 await wait(q(s));
 await js(q(s)+".scrollIntoView({block:'center',inline:'center',behavior:'instant'})");
 await sleep(350);
 const [x,y,hit]=await js("(()=>{const e="+q(s)+",r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return [x,y,e.contains(document.elementFromPoint(x,y))]})()");
 if(!hit)throw Error("blocked tap "+s+" "+x+","+y);
 await call("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
 await call("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
 await sleep(550);
}
async function navigate(path="/"){
 await js("setTimeout(()=>location.href="+JSON.stringify(path)+",100);true").catch(()=>{});
 await sleep(1500);
 await wait("location.pathname==="+JSON.stringify(path)+" && typeof window.lhAndroidPickFiles==='function'");
}
let failed=0;
async function check(label,test){
 try{
  await test();
  if(await js("document.documentElement.scrollWidth > innerWidth+2"))throw Error("horizontal overflow");
  console.log("PASS",label);
 }catch(e){failed++;console.log("FAIL",label,e.message.slice(0,200),await js("document.body.innerText.slice(0,180)").catch(()=>"detached"))}
}
const back=()=>execFileSync("adb",["shell","input","keyevent","BACK"]);
console.log("Android WebView",await js("[navigator.userAgent,innerWidth,innerHeight]"));
console.log("Home",await js("document.body.innerText.slice(0,320)"));
await check("home with graph and search", async()=>{
 await wait(q('[aria-label="Search nodes"]')+" || "+q(tid("open-chain-table")));
});
await check("Practice and Teach modes",async()=>{
 for(const mode of ["practice","teach"]){
  await tap(tid("home-mode-"+mode));
  await wait(q('[data-placeholder*="'+(mode==="teach"?"learn":"practice")+'"]'));
 }
});
await check("draft and keyboard Back",async()=>{
 await tap("[data-file-path-input]");
 await call("Input.insertText",{text:"Anatomy practice"});
 await wait(q("[data-file-path-input]")+".innerText.includes('Anatomy')");
 if(await js("innerHeight<480"))back();await sleep(800);
 await wait(q("[data-file-path-input]")+".innerText.includes('Anatomy')");
});
await check("chains and Android Back",async()=>{
 await js("document.activeElement.blur()");await sleep(600);
 await tap(tid("open-chain-table"));await wait(q(tid("chain-table-overlay")));
 back();await wait("!"+q(tid("chain-table-overlay")));
});
await check("history and search",async()=>{
 await tap('[aria-label="Open sidebar"]');
 await wait(q(tid("session-row")));
 await tap(tid("session-search"));
 await call("Input.insertText",{text:"zzzzzNoSuchSession"});
 await wait("!"+q(tid("session-row")));
});
await check("settings drawer",async()=>{
 await js("document.activeElement.blur()");await sleep(500);
 if(await js("document.querySelector('.lh-sidebar')?.getAttribute('aria-hidden')!=='false'"))await tap('[aria-label="Open sidebar"]');
 await tap(tid("settings-entry"));await wait(q(tid("settings-dialog")));
});
const sections=await js("Array.from(document.querySelectorAll('[data-testid^=settings-nav-]'),el=>el.dataset.testid)");
for(const section of sections)await check(section,async()=>{
 await tap(tid(section));
 await wait(q(tid(section))+".getAttribute('aria-current')==='true' && "+q(tid("settings-content"))+".innerText.length>5");
 if(await js(q(tid("settings-error"))+"!==null"))throw Error("settings error");
 if(section==="settings-nav-general")await wait(q(tid("backup-create")));
});
await check("Settings closes with Android Back",async()=>{await wait(q(tid("settings-dialog")));back();await wait("!"+q(tid("settings-dialog")))});
await check("encrypted backup, preview, restore into disposable profile",async()=>{
 await js(`(async()=>{
 let blob;
 for(const operation of ["export","preview","merge"]){
 const body=new FormData();
 body.set("operation",operation);body.set("password","disposable-sample-passphrase");
 if(blob)body.set("backup",blob,"test.lhbackup");
 const r=await fetch("/api/backup",{method:"POST",body}),v=await r.json();
 if(!r.ok)throw Error(operation+" "+r.status+" "+v.error);
 if(operation==="export"){blob=await (await fetch(v.downloadUrl)).blob();if(!blob.size)throw Error("empty backup")}
 else if(!v.summary)throw Error(operation);
 }
 })()`);
});
await check("native export chooser",async()=>{
 await js("window.lhAndroidSaveText('Sample.md','LearnHarness sample','text/markdown')");
 await sleep(2000);
 const view=execFileSync("adb",["shell","dumpsys","window","windows"],{encoding:"utf8"});
 if(!view.split("\n").some(l=>l.includes("documentsui")))throw Error("No Files window");
 back();await sleep(700);
});
await check("saved lesson and 14-node plan",async()=>{
 await navigate("/chat/chat_mv27rrra_feff23b6");
 await wait(q('[data-testid=plan-block-full] svg[aria-label="Plan diagram"]'));
});
ws.close();
if(failed)process.exitCode=1;
