const $=s=>document.querySelector(s);let recognition=null,recording=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let toastTimer;function toast(msg){clearTimeout(toastTimer);const t=$('#toast');t.textContent=msg;t.classList.add('show');toastTimer=setTimeout(()=>t.classList.remove('show'),3500)}
function showForm(){$('#modal').classList.remove('hidden')}function hideForm(){stopRec(true);stopVoice();$('#modal').classList.add('hidden');$('#handover-form').reset();clearPhoto();$('#form-error').textContent=''}
async function api(url,opts={}){const r=await fetch(url,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});let data={};try{data=await r.json()}catch{}if(!r.ok)throw Error(data.detail||`Request failed (${r.status})`);return data}
async function loadAll(){await Promise.all([loadAnalytics(),loadAlerts(),loadRecords(),loadNotifications()])}
async function loadNotifications(){try{const who=myName();const rows=await api('/api/notifications?recipient='+encodeURIComponent(who));const box=$('#notifications');box.innerHTML=rows.length?rows.map(n=>'<div class="notification '+(n.read_at?'read':'')+'"><div><b>'+esc(n.kind.replaceAll('_',' '))+'</b><p>'+esc(n.message)+'</p><small>'+new Date(n.created_at).toLocaleString()+'</small></div>'+(n.read_at?'':'<button class="secondary small" onclick="markRead('+n.id+')">Mark read</button>')+'</div>').join(''):'<p class="muted">No notifications for '+esc(who)+'.</p>'}catch(e){console.warn('Notifications unavailable',e)}}
async function markRead(id){try{await api('/api/notifications/'+id+'/read',{method:'POST',body:'{}'});loadNotifications()}catch(e){toast(e.message)}}
async function loadAnalytics(){try{const d=await api('/api/analytics');['total','open','acknowledged','resolved'].forEach(k=>$('#'+k).textContent=d[k]);$('#machines').innerHTML=d.machines.length?d.machines.map(m=>`<div class="machine"><div><b>${esc(m.machine)}</b><small>${m.issues} total · ${m.open_issues} active</small></div><span class="count ${m.open_issues?'warnbg':''}">${m.open_issues}</span></div>`).join(''):'<p class="muted">No machine reports yet.</p>'}catch(e){toast(e.message)}}
async function loadAlerts(){try{const d=await api('/api/alerts');let a=[...d.priority_issues.map(x=>({...x,kind:'priority'})),...d.repeated_faults.map(x=>({...x,kind:'repeat'}))];$('#alerts').innerHTML=a.length?a.slice(0,7).map(x=>x.kind==='priority'? `<div class="alertrow"><span class="severity ${x.severity}"></span><div><b>${esc(x.machine)} · ${esc(x.title)}</b><small>${esc(x.severity.toUpperCase())} priority · ${esc(x.status)}</small></div><span class="alert-id">#${x.id}</span></div>`:`<div class="alertrow"><span class="severity medium"></span><div><b>${esc(x.machine)} · repeated reports</b><small>${x.occurrences} unresolved handovers</small></div></div>`).join(''):'<div class="empty">✓ No active priority alerts</div>'}catch(e){$('#alerts').innerHTML='<p class="error">Unable to load alerts.</p>'}}
let photoData='';
function clearPhoto(){photoData='';const input=$('#fault-photo');if(input)input.value='';const preview=$('#photo-preview');if(preview)preview.innerHTML='<span>No machine photo attached</span>';const remove=$('#remove-photo');if(remove)remove.hidden=true}
function removePhoto(){clearPhoto()}
$('#fault-photo')?.addEventListener('change',async e=>{
 const file=e.target.files?.[0];if(!file){clearPhoto();return}
 if(!file.type.startsWith('image/')){toast('Choose an image file');clearPhoto();return}
 if(file.size>12*1024*1024){toast('Choose a photo smaller than 12 MB');clearPhoto();return}
 try{
  const source=await createImageBitmap(file);const scale=Math.min(1,1280/Math.max(source.width,source.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(source.width*scale));canvas.height=Math.max(1,Math.round(source.height*scale));
  canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);source.close();
  let quality=.82;let result=canvas.toDataURL('image/jpeg',quality);
  while(result.length>900000&&quality>.45){quality-=.08;result=canvas.toDataURL('image/jpeg',quality)}
  if(result.length>930000){toast('Photo is too large. Choose a smaller image.');clearPhoto();return}
  photoData=result;$('#photo-preview').innerHTML='<img src="'+photoData+'" alt="Selected machine fault evidence"><span>Photo ready to attach</span>';$('#remove-photo').hidden=false;
 }catch(err){toast('Could not read this photo. Try another image.');clearPhoto()}
});
let visibleHandovers=[];
async function loadRecords(){try{const rows=await api('/api/handovers?status='+encodeURIComponent($('#filter').value)+'&limit=300');const term=($('#record-search')?.value||'').trim().toLowerCase();visibleHandovers=rows.filter(x=>!term||[x.machine,x.title,x.description,x.pending_action,x.reported_by].some(v=>String(v||'').toLowerCase().includes(term)));$('#records-list').innerHTML=visibleHandovers.length?visibleHandovers.map(x=>`<article class="record"><div class="record-main"><div class="record-title"><b>${esc(x.machine)} · ${esc(x.title)}</b><span class="status ${x.status}">${esc(x.status)}</span></div><p>${esc(x.description)}</p>${x.has_photo?`<div class="record-photo"><img src="/api/handovers/${x.id}/photo" alt="Machine fault evidence photo" loading="lazy"><span>PHOTO EVIDENCE</span></div>`:`<div class="no-photo">No photo evidence attached</div>`}<div class="record-meta"><span>${esc(x.shift_name)} shift</span><span>By ${esc(x.reported_by)}</span><span class="severitytext ${x.severity}">${esc(x.severity)} severity</span><span>${new Date(x.created_at).toLocaleString()}</span></div>${x.pending_action?`<div class="pending"><b>Next:</b> ${esc(x.pending_action)}</div>`:''}${x.acknowledged_by?`<small class="muted">Acknowledged by ${esc(x.acknowledged_by)}</small>`:''}</div><div class="record-actions">${x.status==='open'?`<button class="secondary small" onclick="acknowledge(${x.id})">Acknowledge</button>`:''}${true?`<button class="secondary small" data-say="${esc(x.machine+'. '+x.title+'. '+x.description+'. '+x.pending_action)}" onclick="readAloud(this)">🔊 Listen</button>`:''}${x.status!=='resolved'?`<button class="primary small" onclick="resolveIssue(${x.id})">Resolve</button>`:''}</div></article>`).join(''):'<div class="empty">No handovers match this filter.</div>'}catch(e){$('#records-list').innerHTML=`<p class="error">${esc(e.message)}</p>`}}
async function acknowledge(id){try{await api(`/api/handovers/${id}/acknowledge`,{method:'POST',body:JSON.stringify({by:myName()})});toast('Handover acknowledged');loadAll()}catch(e){toast(e.message)}}
async function resolveIssue(id){const note=prompt('Resolution note (optional):','Issue inspected and resolved');if(note===null)return;try{await api(`/api/handovers/${id}/resolve`,{method:'POST',body:JSON.stringify({by:myName(),note})});toast('Issue marked resolved');loadAll()}catch(e){toast(e.message)}}
let voiceRetryCount=0, voiceFinalText='';
function toggleVoice(){
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SR){toast('Speech recognition is not supported here. Please type the report in the description field.');return}
 if(recording){stopVoice();return}
 voiceRetryCount=0; voiceFinalText=$('#handover-form').elements.description.value.trim();
 startRecognitionSession(SR);
}
function startRecognitionSession(SR){
 if(!recording) recording=true;
 recognition=new SR(); recognition.lang=$('#voice-lang').value;
 recognition.interimResults=true; recognition.continuous=true; recognition.maxAlternatives=1;
 recognition.onstart=()=>{$('#voice-btn').textContent='■ Stop recording';$('#voice-state').textContent='Listening… speak after the microphone activates';};
 recognition.onresult=e=>{
  let interim='';voiceRetryCount=0;
  for(let i=e.resultIndex;i<e.results.length;i++){const phrase=e.results[i][0].transcript.trim();if(e.results[i].isFinal&&phrase){voiceFinalText=(voiceFinalText+' '+phrase).trim();}else{interim=(interim+' '+phrase).trim();}}
  $('#handover-form').elements.description.value=(voiceFinalText+(interim?' '+interim:'')).trim();
  $('#voice-state').textContent=interim?'Hearing speech…':'Speech captured';
 };
 recognition.onerror=e=>{
  if(e.error==='no-speech'){voiceRetryCount++;$('#voice-state').textContent='No speech detected — keep speaking';return;}
  if(e.error==='aborted')return;
  recording=false;$('#voice-btn').textContent='🎙 Start recording';$('#voice-state').textContent='Stopped';
  if(e.error==='network'){toast('Speech service network error. Check internet and try Chrome.');}
  else if(e.error==='language-not-supported'||e.error==='service-not-allowed'){toast('This browser speech service may not support '+recognition.lang+'. Use Chrome or type the report.');}
  else if(e.error==='not-allowed'||e.error==='audio-capture'){toast('Microphone unavailable. Check browser and macOS microphone permissions.');}
  else {toast('Voice input error: '+e.error+'. You can type the report instead.');}
 };
 recognition.onend=()=>{
  if(!recording)return;
  if(voiceRetryCount>4){recording=false;$('#voice-btn').textContent='🎙 Start recording';$('#voice-state').textContent='Paused — no speech detected. Try again or type your report.';return;}
  $('#voice-state').textContent='Reconnecting microphone…';
  setTimeout(()=>{if(recording)startRecognitionSession(SR);},450);
 };
 try{recognition.start();}catch(err){recording=false;$('#voice-btn').textContent='🎙 Start recording';$('#voice-state').textContent='Could not start. Please try again.';toast('Could not start speech recognition: '+err.message);}
}
function stopVoice(){
 recording=false;
 if(recognition){const active=recognition;recognition=null;try{active.stop();}catch{}}
 if($('#voice-btn'))$('#voice-btn').textContent='🎙 Start recording';
 if($('#voice-state'))$('#voice-state').textContent='Ready';
}
$('#handover-form').addEventListener('submit',async e=>{e.preventDefault();const btn=e.submitter;if(btn)btn.disabled=true;const data=Object.fromEntries(new FormData(e.target).entries());data.photo_data=photoData;$('#form-error').textContent='';try{await api('/api/handovers',{method:'POST',body:JSON.stringify(data)});hideForm();toast('Handover with photo evidence saved');$('#filter').value='all';loadAll()}catch(err){$('#form-error').textContent=err.message}finally{if(btn)btn.disabled=false}});
$('#today').textContent=new Date().toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'});api('/api/health').then(()=>$('#health').textContent='API connected').catch(()=>$('#health').textContent='API unavailable');loadAll();setInterval(loadAll,30000);
function myName(){return ($('#profile-select')?.value||'Operator').slice(0,80)}
$('#profile-select')?.addEventListener('change',loadNotifications);
async function autoFill(){const f=$('#handover-form').elements,note=f.description.value.trim();if(!note){toast('Speak or type a note first');return}
 stopVoice();try{const d=await api('/api/structure',{method:'POST',body:JSON.stringify({note})});
 ['machine','title','severity','completed_action','pending_action'].forEach(k=>{if(d[k])f[k].value=d[k].slice(0,k==='machine'?80:120)});
 toast(d.source==='ai'?'AI draft ready. Please check it.':'Basic draft ready. Please check and complete it.')}catch(e){toast(e.message)}}
function readAloud(b){if(!window.speechSynthesis){toast('Read aloud is not supported here');return}
 const t=b.dataset.say,u=new SpeechSynthesisUtterance(t);u.lang=/[\u0900-\u097f]/.test(t)?'hi-IN':/[\u0a00-\u0a7f]/.test(t)?'pa-IN':'en-IN';speechSynthesis.cancel();speechSynthesis.speak(u)}
const UI={'en':['Shift handover','Keep every machine issue visible between shifts.','Priority watch','Machine overview','Recent handovers','＋ New handover'],
 'hi':['शिफ्ट हैंडओवर','हर मशीन की समस्या अगली शिफ्ट को दिखे।','ज़रूरी समस्याएँ','मशीनों का हाल','हाल के हैंडओवर','＋ नया हैंडओवर'],
 'mr':['शिफ्ट हँडओव्हर','प्रत्येक मशीनची समस्या पुढच्या शिफ्टला दिसेल.','महत्त्वाच्या समस्या','मशीनची स्थिती','अलीकडील हँडओव्हर','＋ नवीन हँडओव्हर'],
 'pa':['ਸ਼ਿਫਟ ਹੈਂਡਓਵਰ','ਹਰ ਮਸ਼ੀਨ ਦੀ ਸਮੱਸਿਆ ਅਗਲੀ ਸ਼ਿਫਟ ਨੂੰ ਦਿਖੇ।','ਜ਼ਰੂਰੀ ਸਮੱਸਿਆਵਾਂ','ਮਸ਼ੀਨਾਂ ਦਾ ਹਾਲ','ਹਾਲੀਆ ਹੈਂਡਓਵਰ','＋ ਨਵਾਂ ਹੈਂਡਓਵਰ']};
function setLang(v){const t=UI[v.slice(0,2)]||UI.en;['header h1','header .sub','.grid .panel:nth-child(1) h2','.grid .panel:nth-child(2) h2','#records h2','header .primary'].forEach((s,i)=>$(s).textContent=t[i]);try{localStorage.setItem('sb.lang',v)}catch{}}
const langBox=$('#voice-lang');try{const v=localStorage.getItem('sb.lang');if(v){[...langBox.options].forEach(o=>o.defaultSelected=o.value===v);langBox.value=v;setLang(v)}}catch{}
langBox.addEventListener('change',()=>{[...langBox.options].forEach(o=>o.defaultSelected=o.selected);stopVoice();setLang(langBox.value)});

let media=null,discard=false,recTimer;
function stopRec(drop){discard=!!drop;clearTimeout(recTimer);if(media&&media.state==='recording')media.stop()}
async function aiRecord(){if(media&&media.state==='recording'){stopRec();return}
 const b=$('#ai-rec');stopVoice();
 if(!navigator.mediaDevices||!window.MediaRecorder){toast('Recording needs HTTPS or localhost and a modern browser');return}
 b.disabled=true;let stream;
 try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch{toast('Allow microphone access, then try again');b.disabled=false;return}
 b.disabled=false;if($('#modal').classList.contains('hidden')){stream.getTracks().forEach(t=>t.stop());return}
 const chunks=[];discard=false;media=new MediaRecorder(stream);
 media.ondataavailable=e=>chunks.push(e.data);
 media.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());if(discard){b.textContent='🎤 AI record (any language)';return}
  b.disabled=true;b.textContent='Understanding…';
  try{const wav=await toWav(new Blob(chunks,{type:media.mimeType}));
   const d=await api('/api/voice',{method:'POST',headers:{'Content-Type':'audio/wav'},body:wav});
   if($('#modal').classList.contains('hidden'))return;
   const f=$('#handover-form').elements;f.description.value=(f.description.value+' '+d.transcript).trim().slice(0,2000);
   ['machine','title','severity','completed_action','pending_action'].forEach(k=>{if(d[k])f[k].value=d[k].slice(0,k==='machine'?80:120)});
   toast('Please check the report, then save')}catch(e){toast(e.message)}
  finally{b.disabled=false;b.textContent='🎤 AI record (any language)'}};
 media.start();b.textContent='■ Stop (max 90 s)';recTimer=setTimeout(()=>stopRec(),90000)}
async function toWav(blob){const ctx=new AudioContext(),audio=await ctx.decodeAudioData(await blob.arrayBuffer());ctx.close();
 const off=new OfflineAudioContext(1,Math.ceil(audio.duration*16000),16000),src=off.createBufferSource();src.buffer=audio;src.connect(off.destination);src.start();
 const pcm=(await off.startRendering()).getChannelData(0),v=new DataView(new ArrayBuffer(44+pcm.length*2));
 const str=(o,s)=>[...s].forEach((c,i)=>v.setUint8(o+i,c.charCodeAt(0)));
 str(0,'RIFF');v.setUint32(4,36+pcm.length*2,true);str(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,'data');v.setUint32(40,pcm.length*2,true);
 pcm.forEach((x,i)=>v.setInt16(44+i*2,Math.max(-1,Math.min(1,x))*32767,true));return v.buffer}

function exportHandovers(){
 if(!visibleHandovers.length){toast('No handovers to export');return}
 const cols=['id','machine','title','description','severity','status','completed_action','pending_action','reported_by','shift_name','acknowledged_by','created_at','updated_at','resolved_at'];
 const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 const csv=[cols.map(quote).join(','),...visibleHandovers.map(row=>cols.map(k=>quote(row[k])).join(','))].join('\r\n');
 const blob=new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8;'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='shiftbridge-handovers-'+new Date().toISOString().slice(0,10)+'.csv';document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);toast('CSV export downloaded');
}
