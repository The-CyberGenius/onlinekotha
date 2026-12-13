const vm=require('node:vm'),fs=require('fs'),assert=require('node:assert/strict')
const wait=()=>new Promise(resolve=>setImmediate(resolve))
async function run(member) {
 const els={},store={},events=[],calls=[]
 function node(tag) {
  return {tag,value:'',children:[],append(...xs){this.children.push(...xs)},replaceChildren(...xs){this.children=xs},get firstChild(){return this.children[0]},focus(){},setAttribute(k,v){this[k]=v},click(){return this.onclick()},close(){this.open=false;this.onclose?.()},showModal(){this.open=true}}
 }
 const get=id=>els[id]??=node(id)
 let chat=false,uploaded=false,sample=false
 const win={__USER__:member?{id:1,created_at:Date.now()}:null,openSampleChat:()=>sample=true,openUploadModal:()=>uploaded=true,trackKothaEvent:n=>events.push(n)}
 const doc={getElementById:get,createElement:node,querySelector:()=>null,querySelectorAll:()=>[{dataset:{chat:'private'},click:()=>chat=true}]}
 const ctx=vm.createContext({window:win,document:doc,URL,location:{href:'https://www.onlinekotha.com/app'},localStorage:{getItem:k=>store[k],setItem:(k,v)=>store[k]=v},fetch:async(url,opts)=>{
 calls.push(url)
 return {ok:true,json:async()=>url.endsWith('weekly')?{weekly:JSON.parse(opts.body).enable?'pending':'off'}:{chats:1,messages:321,notes:3,recent:[{folder_name:'private',display_name:'Pat',message_count:321}],weekly:'off'}}
 }})
 for(const path of ['sample-chat-data','archive-home']) vm.runInContext(fs.readFileSync('public/js/'+path+'.js','utf8'),ctx)
 await wait()
 const list=n=>[n,...n.children.flatMap(list)]
 const find=t=>{const n=list(get('archive-view')).find(n=>n.textContent?.includes(t));assert(n,t);return n}
 assert(get('archive-panel').open)
 find('concert').click();find('Are you going to the concert')
 find('Next · Explore').click();find('Apr').click();find('2024-04')
 find('Next · Choose').click();find('Go to my memories').click();await wait()
 if(!member){assert.equal(calls.length,0);find('Explore sample chat').click();assert(sample);return}
 find('321');find('Pat');assert.equal(calls.length,1)
 await find('Email me a confirmation').click();find('Waiting for your confirmation')
 await find('Cancel').click();find('Off ·')
 find('Pat');list(get('archive-view')).find(n=>n.className==='ah-chat ah-light').click();assert(chat)
 await get('archive-home').click();find('Import a chat').click();assert(uploaded)
 assert.deepEqual(events.slice(0,3),['walkthrough_started','walkthrough_completed','memory_dashboard_opened'])
}
run(false).then(()=>run(true)).then(()=>console.log('PASS guest and member walkthrough, search, month, dashboard, sample, import, chat, opt-in and cancel'))
