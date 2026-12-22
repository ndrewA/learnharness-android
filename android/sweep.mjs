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
 if(data.method==="Runtime.exceptionThrown") console.log("Exception",data.params.exceptionDetails.exception?.description?.slice(0,700));
 if(data.method==="Runtime.consoleAPICalled")console.log("JS",data.params.args.map(a=>String(a.value??a.description).slice(0,400)));
 if(data.method==="Page.frameNavigated")console.log("Navigation",data.params.frame.url.slice(0,60));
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
await call("Page.enable");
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
await js(`(()=>{
for(const type of ['click','pointerdown','touchstart','focusin','pagehide','beforeunload','error','unhandledrejection'])window.addEventListener(type,e=>console.log(type,e.target?.tagName,e.target?.closest?.('button')?.outerHTML.slice(0,150),e.error?.stack||e.reason?.stack),true);
const obs=new MutationObserver(()=>{const shown=!!document.querySelector('[data-testid=settings-dialog]');if(window.last!==shown){window.last=shown;console.log("dialog",shown)}});
obs.observe(document.body,{childList:true,subtree:true});
})()`);
await check("open settings from clean launch",async()=>{
 await tap('[aria-label="Open sidebar"]');
 await sleep(1300); await tap(tid("settings-entry"));await wait(q(tid("settings-dialog")));
});
if(!await js(q(tid("settings-dialog"))+"!==null")){
console.log('retry via DOM');
await js(q(tid('settings-entry'))+'.click()');
await sleep(2500);
}
const sections=await js("Array.from(document.querySelectorAll('[data-testid^=settings-nav-]'),el=>el.dataset.testid)");
for(const section of sections)await check(section,async()=>{
 await tap(tid(section));
 await wait(q(tid(section))+".getAttribute('aria-current')==='true' && "+q(tid("settings-content"))+".innerText.length>5");
 if(await js(q(tid("settings-error"))+"!==null"))throw Error("settings error");
 if(section==="settings-nav-general")await wait(q(tid("backup-create")));
});
await check("Settings closes",async()=>{await tap(tid("settings-close"));await wait("!"+q(tid("settings-dialog")))});
ws.close();
if(failed || !sections.length)process.exitCode=1;