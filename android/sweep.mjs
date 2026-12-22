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
const tests={
 base:"",
 noicons:"[role=dialog] svg,[role=dialog] img{display:none!important}",
 empty:".lh-settings-content{display:none!important}",
 nav:".lh-settings-nav{display:none!important}",
 nocss:"[role=dialog] *{all:revert!important}",
 typography:"[role=dialog] *{font-family:sans-serif!important}",
 flat:"*{animation:none!important;transition:none!important;backdrop-filter:none!important;filter:none!important;transform:none!important;box-shadow:none!important}",
 noicons2:"[role=dialog] svg,[role=dialog] img{display:none!important}",
 grid:".lh-settings-nav{display:flex!important;flex-direction:column!important}",
 base2:"",
};
for(const [name,css] of Object.entries(tests)){
 try{
 await wait(q('[data-testid=attach-files][aria-disabled=false]'));
 await sleep(1300);
 await js("document.head.appendChild(document.createElement('style')).textContent="+JSON.stringify(css));
 console.log("Trial",name,await js("[performance.timeOrigin,!!document.querySelector('#lh-settings-stable')]"));
 await tap('[aria-label="Open sidebar"]');
 await sleep(700);
 await tap(tid('settings-entry'));
 await sleep(2600);
 console.log("PROBE",name,await js("[performance.timeOrigin,!!document.querySelector('[data-testid=settings-dialog]'),document.querySelectorAll('[data-testid^=settings-nav-]').length]"));
 }catch(err){console.log("PROBE",name,err.message.slice(0,100))}
 try{await js("setTimeout(()=>location.reload(),100);true")}catch{}
 await sleep(3800)
}
ws.close();