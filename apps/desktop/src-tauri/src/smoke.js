async ([folder,base])=>{
 const call=window.__TAURI_INTERNALS__.invoke
 const list=()=>call("list_downloads")
 const add=(name)=>call("add_download",{draft:{url:base+"/"+name,folder,name}})
 const wait=async (id,condition)=>{
 for(let i=0;i<500;i++){
 const job=(await list()).find(j=>j.id===id)
 if(condition(job))return
 if(job.state==="failed")throw Error(job.error)
 await new Promise(r=>setTimeout(r,50))
 }
 throw Error("timed out")
 }
 try{
 if(base==="inspect-history")return
 if(base==="stream-background"){
   if((await list()).length)throw Error("Use a fresh stream QA folder")
   const start=(url,name,stream_height)=>call("add_download",{draft:{url,folder,name,stream_height}})
   const a=await start("https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8","apple.mp4",270)
   const b=await start("https://download.tsi.telecom-paristech.fr/gpac/DASH_CONFORMANCE/TelecomParisTech/mp4-live/mp4-live-mpd-AV-NBS.mpd","gpac.mp4",360)
   const sleep=()=>new Promise(r=>setTimeout(r,400))
   let checkpoint=0,closed=false
   for(let i=0;i<600;i++){
     const jobs=await list()
     const row=jobs.find(j=>j.id===a.id)
     const failure=jobs.find(j=>["needs_action","failed"].includes(j.state))
     if(failure)throw Error(failure.name+" "+failure.error)
     if(!checkpoint&&row.stream_done>=8&&row.state==="downloading"){
       await call("pause_download",{id:a.id})
       await wait(a.id,j=>j.state==="paused")
       checkpoint=Number((await list()).find(j=>j.id===a.id).bytes)
       await call("resume_download",{id:a.id,restart:false,url:null})
       await call("smoke_result",{report:"close-main"})
       closed=true
     }
     if(jobs.every(j=>j.state==="completed")){
       await call("smoke_result",{report:JSON.stringify({closed,checkpoint,jobs})})
       return
     }
     await sleep()
   }
   throw Error("Stream transfer timed out")
 }
 if(base==="live-guest"){
   if(!/^C:\\rd\\profile$/i.test(folder)||(await list()).length)throw Error("Requires empty guest profile")
   const prefs=await call("preferences")
   if(prefs.folder!==folder||!prefs.browser){
     await call("configure",{prefs:{...prefs,folder,browser:true,notify:false}})
     window.location.reload()
     return
   }
   await call("smoke_result",{report:"live-ready"})
   return
 }
 if(base==="batch-guest"||base==="mixed-guest"||base==="quick-guest"){
   if(!/^C:\\rd\\profile$/i.test(folder))throw Error("Guest-only test")
   const delay=ms=>new Promise(r=>setTimeout(r,ms))
   async function capture(report){
     await delay(850)
     await call("smoke_result",{report})
     await delay(1800)
   }
   const prefs=await call("preferences")
   if(prefs.folder!==folder){
     await call("configure",{prefs:{...prefs,folder,notify:false,browser:base==="quick-guest"||prefs.browser}})
     window.location.reload()
     return
   }
   if((await list()).length)throw Error("Expected an empty test folder")
   const query=s=>document.querySelector(s)
   async function ready(condition){
     for(let i=0;i<450;i++){
       if(condition())return
       await delay(110)
     }
     throw Error("Timed out. "+(query(".error")?.textContent||query(".batch-notes")?.textContent||"No status"))
   }
   await ready(()=>query(".chrome-entry"))
   await delay(950)
   if(base==="quick-guest"){
     query("header button.primary").click()
     await ready(()=>query(".file-bytes")?.textContent.includes("KiB"))
     if(query('input[type="url"]')?.value!=="http://127.0.0.1:32179/UserGuide.pdf" || !query(".file-summary").textContent.includes("PDF document"))throw Error("Clipboard prefill missing")
     if(document.activeElement!==query('button[value="start"]'))throw Error("Start should be focused")
     await capture("clipboard")
     if((await list()).length)throw Error("Started before confirmation")
     query('button[value="start"]').click()
     for(let i=0;i<120;i++){if((await list()).length)break;await delay(110)}
     let jobs=await list()
     if(!jobs.length)throw Error("Start failed "+query(".error")?.textContent)
     await wait(jobs[0].id,j=>j.state==="completed")
     await call("smoke_result",{report:"quick-ready"})
     for(let i=0;i<800;i++){
       jobs=await list()
       if(jobs.length>=2&&jobs.every(j=>["failed","completed","needs_action"].includes(j.state)))break
       await delay(110)
     }
     await capture("complete")
     await call("smoke_result",{report:JSON.stringify({jobs})})
     return
   }
   const data=new DataTransfer()
   if(base==="mixed-guest"){
     const links=[
       "https://www.youtube.com/watch?v=tLzsNOh6w3Q",
       "https://www.facebook.com/YellowstoneNPS/videos/1513394395342576/",
       "https://www.instagram.com/yellowstonenps/reel/DXh9gcRkyNV/",
       "https://www.youtube.com/watch?v=cnc0Wi1uHw0"
     ]
     data.setData("text/plain",links.join("\n"))
     window.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data}))
     await ready(()=>query(".batch-input textarea"))
     await capture("paste")
     const start=query('button[value="start"]')
     if(!start?.textContent.includes("Find & download")||start.disabled)throw Error("Missing automatic batch action")
     start.click()
     await capture("checking")
     let jobs=[],active=false
     const peak={}
     for(let i=0;i<6600;i++){
       jobs=await list()
       for(const j of jobs)peak[j.name]=Math.max(peak[j.name]||0,j.speed||0)
       if(jobs.some(j=>["failed","needs_action"].includes(j.state)))break
       if(!active&&jobs.length===links.length&&jobs.some(j=>j.state==="downloading"&&j.speed>0)){
         await call("smoke_result",{report:"active"})
         active=true
       }
       if((jobs.length===links.length||query(".error"))&&jobs.every(j=>["failed","completed","needs_action"].includes(j.state)))break
       await delay(130)
     }
     await capture("complete")
     const issue=query(".batch-notes")?.textContent||query(".error")?.textContent||""
     await call("smoke_result",{report:JSON.stringify({jobs,links,peak,issue})})
     return
   }
   const root="https://www.iana.org/assignments/"
   const a=root+"http-status-codes/http-status-codes.xhtml"
   const b=root+"http-methods/http-methods.xhtml"
   data.setData("text/plain",a+"\n"+b+"\n"+a+"#duplicate")
   window.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data}))
   await ready(()=>query(".batch-input"))
   await capture("paste")
   query('button[value="review"]').click()
   await ready(()=>query(".choice-list")||query(".error"))
   const rows=[...document.querySelectorAll(".choice")]
   if(rows.length!==4||!rows.every(e=>/\.txt|\.csv/.test(e.textContent)&&e.textContent.includes("www.iana.org")))
     throw Error("Expected four IANA results. "+(query(".batch-notes")?.textContent||rows.length))
   await capture("review")
   query('button[value="start"]').click()
   let jobs=[]
   for(let i=0;i<500;i++){
     jobs=await list()
     if(jobs.length===4&&jobs.every(j=>["failed","completed","needs_action"].includes(j.state)))break
     await delay(130)
   }
   if(jobs.length!==4||jobs.some(j=>j.state!=="completed"||!Number(j.bytes)||!j.hash||j.host!=="www.iana.org"))throw Error("Batch failed. "+jobs.map(j=>j.name+" "+j.state+" "+j.error).join(" "))
   await capture("complete")
   query(".chrome-entry").click()
   await ready(()=>query(".guide-panel img")?.naturalWidth>0)
   await capture("guide")
   await delay(4300)
   query(".chrome-install button.primary").click()
   await ready(()=>query(".setup-path"))
   await delay(7000)
   await capture("chrome")
   await call("smoke_result",{report:JSON.stringify({jobs,connection:query('.chrome-install [role="status"]')?.textContent})})
   return
 }
 if(base==="uhd-guest"){
   if(!/^C:\\rd\\profile$/i.test(folder))throw Error("Guest-only test")
   const delay=ms=>new Promise(r=>setTimeout(r,ms))
   const prefs=await call("preferences")
   await call("configure",{prefs:{...prefs,browser:true,folder,notify:false}})
   const initial=await list(), samples=[]
   const save=async j=>call("smoke_result",{report:JSON.stringify({job:j,samples})})
   let id,pausing=false
   if(initial.length){
     const j=initial[0]
     if(initial.length!==1||!j.paired||!j.name.endsWith("2160p.mp4")||j.state!=="paused")throw Error("Expected a paused 4K transfer, got "+j.state)
     id=j.id
     await call("open_progress",{id})
     samples.push({time:Date.now(),state:j.state,bytes:Number(j.bytes),speed:0})
     await delay(2400)
     await call("resume_download",{id,url:null,restart:false})
   }
   for(let i=0;i<7000;i++){
     await delay(125)
     if(!id){
       const p=await call("next_proposal")
       if(!p)continue
       const name=p.suggestedName
       if(!name.startsWith("YouTube - ")||!name.endsWith("2160p.webm")||![p.url,p.audioUrl].every(s=>{
          const u=new URL(s)
          return u.protocol==="https:"&&u.hostname.endsWith(".googlevideo.com")&&u.pathname==="/videoplayback"
       }))throw Error("Unexpected 4K test proposal")
       await delay(1500)
       const j=await call("add_download",{draft:{request_id:p.requestId,url:p.url,audio_url:p.audioUrl,folder,name,category:"Videos"}})
       id=j.id
       await call("dismiss_proposal",{id:p.requestId})
       await call("open_progress",{id})
     }
     const [j]=await list()
     samples.push({time:Date.now(),state:j.state,bytes:Number(j.bytes),speed:j.speed,attempt:j.attempt})
     if(!initial.length&&!pausing&&j.state==="downloading"&&Number(j.bytes)>Number(j.size)*0.36){
       pausing=true
       await call("pause_download",{id})
     }
     if(["completed","needs_action","failed"].includes(j.state)||(!initial.length&&j.state==="paused")){
       await delay(3200)
       await save(j)
       return
     }
   }
   throw Error("4K job timed out")
 }
 if(base==="social-guest"){
   if(!/^C:\\rd\\profile$/i.test(folder))throw Error("Guest-only test")
   const prefs=await call("preferences")
   await call("configure",{prefs:{...prefs,browser:true,folder}})
   if((await list()).length)throw Error("Expected empty profile")
   const received=new Set()
   for(let i=0;i<2100;i++){
     const p=await call("next_proposal")
     if(p&&!received.has(p.requestId)){
       const u=new URL(p.url), name=p.suggestedName
       const ok=u.protocol==="https:"&&(
          (name.startsWith("YouTube - ")&&u.hostname.endsWith(".googlevideo.com"))
          ||(name.startsWith("Facebook - ")&&u.hostname.endsWith(".fbcdn.net"))
          ||(name.startsWith("Instagram - ")&&/\.(cdninstagram\.com|fbcdn\.net)$/.test(u.hostname)))
       if(!ok||received.size>=3)throw Error("Unexpected social test file")
       await call("add_download",{draft:{request_id:p.requestId,url:p.url,audio_url:p.audioUrl||"",folder,name,category:"Videos"}})
       received.add(p.requestId)
       await call("dismiss_proposal",{id:p.requestId})
     }
     const jobs=await list()
     if(jobs.length===3&&jobs.every(j=>["completed","needs_action","failed"].includes(j.state))){
        await call("smoke_result",{report:JSON.stringify({jobs})});return
     }
     await new Promise(r=>setTimeout(r,130))
   }
   throw Error("Social test timed out")
 }
 if(base==="video-guest"){
   if(!/^C:\\rd\\profile$/i.test(folder))throw Error("Guest-only test")
   const prefs=await call('preferences')
   await call("configure",{prefs:{...prefs,browser:true,folder}})
   if((await list()).length)throw Error("Expected empty profile")
   const received=new Set()
   for(let i=0;i<2000;i++){
     const p=await call("next_proposal")
     if(p&&!received.has(p.requestId)){
       const u=new URL(p.url)
       const nasa=u.origin==="https://images-assets.nasa.gov"&&!u.search
       const files=[
         [nasa&&u.pathname.startsWith("/video/JPL-20210222-M2020f-0001-")&&u.pathname.endsWith("~orig.mp4"),"Perseverance - 4K.mp4"],
         [nasa&&u.pathname.startsWith("/video/JPL-20210222-M2020f-0001-")&&u.pathname.endsWith("~medium.mp4"),"Perseverance - 720p.mp4"],
         [nasa&&u.pathname.startsWith("/video/jsc2026m000959_")&&u.pathname.endsWith("~large.mp4"),"ISS Thanksgiving - 1080p.mp4"],
         [u.protocol==="http:"&&u.hostname==="127.0.0.1"&&u.pathname==="/private.mp4"&&u.searchParams.has("ticket"),"Private test - 720p.mp4"]
       ]
       const name=files.find(([matches])=>matches)?.[1]
       if(!name)throw Error("Unexpected test file")
       await call("add_download",{draft:{request_id:p.requestId,url:p.url,folder,name,category:"Videos"}})
       received.add(p.requestId)
       await call("dismiss_proposal",{id:p.requestId})
     }
     const jobs=await list()
     if(jobs.length===4&&jobs.every(j=>j.state==="completed")){
        await call("smoke_result",{report:JSON.stringify({jobs})});return
     }
     if(jobs.some(j=>["failed","needs_action"].includes(j.state)))throw Error("Media transfer needs attention")
     await new Promise(r=>setTimeout(r,120))
   }
   throw Error("Video test timed out")
 }
 if(base==="alpine-4" || base==="alpine-16"){
 const p=await call("preferences")
 p.limits.per_host=Number(base.slice(7))
 await call("configure",{prefs:p})
 if(!(await list()).length) await call("add_download",{draft:{url:"https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/x86_64/alpine-standard-3.22.1-x86_64.iso",folder,name:"alpine-standard-3.22.1-x86_64.iso",expected:"96d1b44ea1b8a5a884f193526d92edb4676054e9fa903ad2f016441a0fe13089",later:true}})
 return
 }
 if(base.endsWith("/internet-expiry")){
 if(!(await list()).length){
 await call("add_download",{draft:{url:base,folder,name:"alpine-standard-3.22.1-x86_64.iso",expected:"96d1b44ea1b8a5a884f193526d92edb4676054e9fa903ad2f016441a0fe13089"}})
 }
 return
 }
 if(base.endsWith("/inspect")){
 const source=base.slice(0,-8)
 if(!(await list()).length){
 const enqueue=(name,path,later=false)=>call("add_download",{draft:{url:source+"/"+path,folder,name,later}})
 await enqueue("Release notes.pdf","tiny.pdf")
 await enqueue("Reference images.zip","sample.zip")
 await enqueue("Field recording.wav","slow.wav",true)
 await enqueue("Dataset archive.tar","slow.tar")
 await enqueue("System image.iso","slow.iso")
 }
 return
 }
 if(base.endsWith("/proposal")){
 if(base.endsWith("/connect/proposal"))await call("chrome_setup",{enabled:true})
 const prefs=await call('preferences')
 await call('configure',{prefs:{...prefs,browser:true,folder}})
 for(let i=0;i<350;i++){
 const p=await call('next_proposal')
 if(p){
 if((await list()).length)throw Error('Unapproved transfer')
 const a=await call("add_download",{draft:{request_id:p.requestId,url:p.url,folder,name:"accepted.bin"}})
 await call("dismiss_proposal",{id:p.requestId})
 await wait(a.id,j=>j.state==="completed")
 await new Promise(r=>setTimeout(r,1800))
 break
 }
 await new Promise(r=>setTimeout(r,100))
 }
 }else {
 const existing=await list()
 const a=existing.find(j=>j.name==="fixture.bin")||await add("fixture.bin")
 await wait(a.id,j=>j.state==="completed")
 const b=existing.find(j=>j.name==="slow.bin")||await add("slow.bin")
 if(!["canceling","canceled"].includes(b.state)){
 await wait(b.id,j=>Number(j.bytes)>0)
 await call("cancel_download",{id:b.id})
 }
 await wait(b.id,j=>j.state==="canceled")
 }
 await new Promise(r=>setTimeout(r,350))
 await call("smoke_result",{report:JSON.stringify({jobs:await list(),view:document.body.innerText})})
 }catch(error){await call("smoke_result",{report:JSON.stringify({error:String(error)})})}
}
