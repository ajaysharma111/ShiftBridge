const $=s=>document.querySelector(s);let recognition=null,recording=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2600)}
function showForm(){$('#modal').classList.remove('hidden')}function hideForm(){stopVoice();$('#modal').classList.add('hidden');$('#handover-form').reset();$('#form-error').textContent=''}
async function api(url,opts={}){const r=await fetch(url,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});let data={};try{data=await r.json()}catch{}if(!r.ok)throw Error(data.detail||`Request failed (${r.status})`);return data}
async function loadAll(){await Promise.all([loadAnalytics(),loadAlerts(),loadRecords()])}
async function loadAnalytics(){try{const d=await api('/api/analytics');['total','open','acknowledged','resolved'].forEach(k=>$('#'+k).textContent=d[k]);$('#machines').innerHTML=d.machines.length?d.machines.map(m=>`<div class="machine"><div><b>${esc(m.machine)}</b><small>${m.issues} total · ${m.open_issues} active</small></div><span class="count ${m.open_issues?'warnbg':''}">${m.open_issues}</span></div>`).join(''):'<p class="muted">No machine reports yet.</p>'}catch(e){toast(e.message)}}
async function loadAlerts(){try{const d=await api('/api/alerts');let a=[...d.priority_issues.map(x=>({...x,kind:'priority'})),...d.repeated_faults.map(x=>({...x,kind:'repeat'}))];$('#alerts').innerHTML=a.length?a.slice(0,7).map(x=>x.kind==='priority'? `<div class="alertrow"><span class="severity ${x.severity}"></span><div><b>${esc(x.machine)} · ${esc(x.title)}</b><small>${esc(x.severity.toUpperCase())} priority · ${esc(x.status)}</small></div><span class="alert-id">#${x.id}</span></div>`:`<div class="alertrow"><span class="severity medium"></span><div><b>${esc(x.machine)} · repeated reports</b><small>${x.occurrences} unresolved handovers</small></div></div>`).join(''):'<div class="empty">✓ No active priority alerts</div>'}catch(e){$('#alerts').innerHTML='<p class="error">Unable to load alerts.</p>'}}
async function loadRecords(){try{const rows=await api('/api/handovers?status='+encodeURIComponent($('#filter').value));$('#records-list').innerHTML=rows.length?rows.map(x=>`<article class="record"><div class="record-main"><div class="record-title"><b>${esc(x.machine)} · ${esc(x.title)}</b><span class="status ${x.status}">${esc(x.status)}</span></div><p>${esc(x.description)}</p><div class="record-meta"><span>${esc(x.shift_name)} shift</span><span>By ${esc(x.reported_by)}</span><span class="severitytext ${x.severity}">${esc(x.severity)} severity</span><span>${new Date(x.created_at).toLocaleString()}</span></div>${x.pending_action?`<div class="pending"><b>Next:</b> ${esc(x.pending_action)}</div>`:''}${x.acknowledged_by?`<small class="muted">Acknowledged by ${esc(x.acknowledged_by)}</small>`:''}</div><div class="record-actions">${x.status==='open'?`<button class="secondary small" onclick="acknowledge(${x.id})">Acknowledge</button>`:''}${x.status!=='resolved'?`<button class="primary small" onclick="resolveIssue(${x.id})">Resolve</button>`:''}</div></article>`).join(''):'<div class="empty">No handovers match this filter.</div>'}catch(e){$('#records-list').innerHTML=`<p class="error">${esc(e.message)}</p>`}}
async function acknowledge(id){try{await api(`/api/handovers/${id}/acknowledge`,{method:'POST',body:JSON.stringify({by:'Incoming Shift'})});toast('Handover acknowledged');loadAll()}catch(e){toast(e.message)}}
async function resolveIssue(id){const note=prompt('Resolution note (optional):','Issue inspected and resolved');if(note===null)return;try{await api(`/api/handovers/${id}/resolve`,{method:'POST',body:JSON.stringify({by:'Operator',note})});toast('Issue marked resolved');loadAll()}catch(e){toast(e.message)}}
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
  let interim='';
  for(let i=e.resultIndex;i<e.results.length;i++){const phrase=e.results[i][0].transcript.trim();if(e.results[i].isFinal&&phrase){voiceFinalText=(voiceFinalText+' '+phrase).trim();}else{interim=(interim+' '+phrase).trim();}}
  $('#handover-form').elements.description.value=(voiceFinalText+(interim?' '+interim:'')).trim();
  $('#voice-state').textContent=interim?'Hearing speech…':'Speech captured';
 };
 recognition.onerror=e=>{
  if(e.error==='no-speech'){voiceRetryCount++;$('#voice-state').textContent='No speech detected — keep speaking';return;}
  if(e.error==='aborted'&&!recording)return;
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
$('#handover-form').addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target).entries());$('#form-error').textContent='';try{await api('/api/handovers',{method:'POST',body:JSON.stringify(data)});hideForm();toast('Handover saved successfully');$('#filter').value='all';loadAll()}catch(err){$('#form-error').textContent=err.message}});
$('#today').textContent=new Date().toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'});api('/api/health').then(()=>$('#health').textContent='API connected').catch(()=>$('#health').textContent='API unavailable');loadAll();setInterval(loadAll,30000);