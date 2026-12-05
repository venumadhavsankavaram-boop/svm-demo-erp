/* Bus Live Tracking add-on screen (Transport > Live Tracking tab). Only sent to schools that have the add-on.
   Shows every bus (route) with its state, lets the office set up a bus's device ID, copy the parent link, start/stop a trip
   by hand, and set the school's location. */
(function(){
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = m => { try{ showToast(m); }catch(e){ console.log(m); } };
  const api = async (url, opt) => {
    const r = await fetch(url, Object.assign({ credentials: 'include', headers: { 'Content-Type': 'application/json' } }, opt || {}));
    let d = null; try{ d = await r.json(); }catch(e){}
    if(!r.ok) throw new Error((d && d.error) || 'Something went wrong.');
    return d;
  };
  const post = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body || {}) });
  const origin = () => location.origin;
  const when = t => { try{ return t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '—'; }catch(e){ return '—'; } };
  const WHY = { arrived: 'Reached school', quiet: 'Phone/device went quiet', time: 'Maximum time reached', office: 'Stopped by office' };
  const isAdminish = () => !!(window.currentUser && ['Admin', 'Principal'].includes(currentUser.role));
  let host = null, data = null, fresh = null, timer = null;

  const routeName = id => { try{ const r = (window.transportRoutes || transportRoutes || []).find(x => x.id === id); return r ? (r.name + (r.busNumber ? ' · ' + r.busNumber : '')) : id; }catch(e){ return id; } };
  const routes = () => { try{ return transportRoutes || []; }catch(e){ return []; } };

  const pill = (st) => st === 'live' ? '<span class="pill" style="background:rgba(11,107,79,.15);color:#0b6b4f">● On a trip</span>'
    : st === 'arrived' ? '<span class="pill" style="background:rgba(60,110,190,.15);color:#2a5aa0">Reached school</span>'
    : '<span class="pill" style="background:rgba(120,120,120,.15);color:#666">Not running</span>';

  function setupCard(){
    return `<section class="sf-card" style="margin-top:12px"><h4 style="margin:0 0 6px">One-time school settings</h4>
      <p class="trx-hint" style="margin:0 0 10px">Put the school gate's location so the morning trip ends by itself when the bus arrives. Open Google Maps, press and hold on the school gate, and copy the two numbers shown (latitude, longitude).</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <label style="font-size:.8rem">Latitude<br><input class="input" id="btLat" style="width:140px" value="${esc(data.settings.schoolLat == null ? '' : data.settings.schoolLat)}" placeholder="15.4800"></label>
        <label style="font-size:.8rem">Longitude<br><input class="input" id="btLng" style="width:140px" value="${esc(data.settings.schoolLng == null ? '' : data.settings.schoolLng)}" placeholder="78.4800"></label>
        <label style="font-size:.8rem">"Arrived" within (metres)<br><input class="input" id="btArr" type="number" style="width:110px" value="${esc(data.settings.arriveM)}"></label>
        <label style="font-size:.8rem">Quiet for (minutes) ends trip<br><input class="input" id="btQuiet" type="number" style="width:110px" value="${esc(data.settings.quietMin)}"></label>
        <label style="font-size:.8rem">Longest trip (minutes)<br><input class="input" id="btMax" type="number" style="width:110px" value="${esc(data.settings.maxMin)}"></label>
        <label style="font-size:.85rem"><input type="checkbox" id="btAuto" ${data.settings.autoStart ? 'checked' : ''}> Start trips by themselves</label>
        ${isAdminish() ? '<button class="btn btn-primary" onclick="btSaveSettings()">Save settings</button>' : ''}
      </div></section>`;
  }

  function busCard(r){
    const b = (data.buses || []).find(x => x.routeId === r.id);
    const name = esc(r.name + (r.busNumber ? ' · ' + r.busNumber : ''));
    if(!b){
      return `<article class="sf-card" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center"><div><b>${name}</b><div class="trx-hint">${r.driverName ? 'Driver ' + esc(r.driverName) : 'No driver set'} · tracking not set up</div></div>
        ${isAdminish() ? `<button class="btn btn-primary" onclick="btSetup('${esc(r.id)}')">Set up tracking</button>` : ''}</div></article>`;
    }
    const link = origin() + '/track/' + b.shareCode;
    return `<article class="sf-card" style="margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center"><div><b>${name}</b> ${pill(b.state)}
        <div class="trx-hint">${r.driverName ? 'Driver ' + esc(r.driverName) + ' · ' : ''}Device ID ends …${esc(b.tokenHint || '')} · last signal ${b.lastAt ? when(b.lastAt) : 'never'}${b.state === 'live' && b.distanceM != null ? ' · ' + (b.distanceM < 1000 ? b.distanceM + ' m' : (b.distanceM / 1000).toFixed(1) + ' km') + ' from school' : ''}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${b.trip ? `<button class="btn" onclick="btTrip('${esc(r.id)}','stop')">Stop trip</button>` : `<button class="btn" onclick="btTrip('${esc(r.id)}','start','morning')">Start morning</button><button class="btn" onclick="btTrip('${esc(r.id)}','start','evening')">Start evening</button>`}
          ${b.state === 'live' ? `<a class="btn" target="_blank" rel="noopener" href="${esc(link)}">See on map</a>` : ''}
        </div></div>
      <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center"><input class="input" readonly value="${esc(link)}" style="flex:1;min-width:220px;font-size:.8rem" onclick="this.select()">
        <button class="btn" onclick="btCopy('${esc(link)}')">Copy parent link</button>
        ${isAdminish() ? `<button class="btn" onclick="btSetup('${esc(r.id)}')" title="Makes a new device ID. The old one stops working.">New device ID</button>` : ''}</div>
    </article>`;
  }

  function historyCard(){
    const t = data.trips || [];
    if(!t.length) return '';
    return `<section class="sf-card" style="margin-top:12px"><h4 style="margin:0 0 6px">Recent trips</h4><div class="table-wrap"><table class="iv-table"><thead><tr><th>Bus</th><th>Trip</th><th>Started</th><th>Ended</th><th>How it ended</th></tr></thead><tbody>${t.map(x => `<tr><td>${esc(routeName(x.routeId))}</td><td>${x.kind === 'evening' ? 'Evening' : 'Morning'}${x.byHand ? ' (by hand)' : ''}</td><td>${when(x.startedAt)}</td><td>${when(x.endedAt)}</td><td>${esc(WHY[x.why] || x.why || '')}</td></tr>`).join('')}</tbody></table></div><p class="trx-hint">Only start and end times are kept. The bus's route is never saved.</p></section>`;
  }

  async function paint(){
    if(!host) return;
    try{ data = await api('/api/bustrack/overview'); }
    catch(e){ host.innerHTML = `<section class="sf-card"><b>Live Tracking is not available.</b><p class="trx-hint">${esc(e.message)}</p></section>`; return; }
    const list = routes();
    host.innerHTML = `<section class="sf-card"><h4 style="margin:0 0 4px">📡 Bus Live Tracking</h4>
      <p class="trx-hint" style="margin:0">Parents see the bus only while its trip is running. Each bus has one permanent link. Set up a bus, put its Device ID in the driver's tracking app, and share the link with that route's parents.</p></section>
      <div style="margin-top:12px">${list.length ? list.map(busCard).join('') : '<section class="sf-card"><b>No routes yet.</b><p class="trx-hint">Create a route in the Routes tab first. Each route is one bus.</p></section>'}</div>
      ${setupCard()}${historyCard()}`;
  }

  window.btSetup = async function(routeId){
    try{
      const r = routes().find(x => x.id === routeId);
      const d = await post('/api/bustrack/bus', { routeId, label: r ? (r.name + (r.busNumber ? ' · ' + r.busNumber : '')) : '' });
      const link = origin() + '/track/' + d.shareCode;
      fresh = { routeId, deviceId: d.deviceId, server: origin() + '/api/bustrack/ingest', link };
      await paint(); showSetup();
    }catch(e){ toast(e.message); }
  };
  function showSetup(){
    if(!fresh) return;
    const f = fresh; const old = document.getElementById('btSetupModal'); if(old) old.remove();
    const m = document.createElement('div'); m.id = 'btSetupModal';
    m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px';
    m.innerHTML = `<div style="background:var(--card,#fff);color:var(--ink,#222);max-width:560px;width:100%;max-height:90vh;overflow:auto;border-radius:12px;padding:18px">
      <h3 style="margin:0 0 6px">Set up the driver's phone — ${esc(routeName(f.routeId))}</h3>
      <p class="trx-hint">This Device ID is shown <b>only now</b>. Write it down or copy it. If you lose it, make a new one.</p>
      <ol style="padding-left:18px;line-height:1.6">
        <li>On the driver's phone, install the free app <b>Traccar Client</b> (Play Store or App Store).</li>
        <li>Open it. Type this in <b>Device identifier</b>:<br><input class="input" readonly style="width:100%" value="${esc(f.deviceId)}" onclick="this.select()"></li>
        <li>In <b>Server URL</b> type:<br><input class="input" readonly style="width:100%" value="${esc(f.server)}" onclick="this.select()"></li>
        <li>Set <b>Frequency</b> to 15 seconds. Allow location <b>"Allow all the time"</b>. Turn battery saving <b>off</b> for the app.</li>
        <li>Each morning and afternoon the driver switches <b>Service status</b> ON when the trip starts and OFF when it ends. The ERP starts and ends the trip by itself.</li>
        <li>Share this link with that route's parents:<br><input class="input" readonly style="width:100%" value="${esc(f.link)}" onclick="this.select()"></li>
      </ol>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" onclick="btCopy('${esc(f.deviceId)}')">Copy Device ID</button><button class="btn btn-primary" onclick="document.getElementById('btSetupModal').remove()">Done</button></div></div>`;
    document.body.appendChild(m);
  }
  window.btCopy = async function(t){ try{ await navigator.clipboard.writeText(t); toast('Copied.'); }catch(e){ toast('Press and hold the text to copy it.'); } };
  window.btTrip = async function(routeId, action, kind){
    try{ await post('/api/bustrack/trip', { routeId, action, kind }); toast(action === 'stop' ? 'Trip stopped.' : 'Trip started.'); await paint(); }catch(e){ toast(e.message); }
  };
  window.btSaveSettings = async function(){
    const v = id => document.getElementById(id).value;
    try{ await post('/api/bustrack/settings', { schoolLat: v('btLat'), schoolLng: v('btLng'), arriveM: v('btArr'), quietMin: v('btQuiet'), maxMin: v('btMax'), autoStart: document.getElementById('btAuto').checked }); toast('Saved.'); await paint(); }catch(e){ toast(e.message); }
  };

  window.btRender = function(body){
    host = body;
    host.innerHTML = '<div class="sf-card">Loading…</div>';
    paint();
    clearInterval(timer); timer = setInterval(() => { if(host && document.body.contains(host) && document.getElementById('trtab-live') && document.getElementById('trtab-live').classList.contains('active')) paint(); else { clearInterval(timer); } }, 15000);
  };

  /* Add the "Live Tracking" tab to the Transport screen. */
  function install(){
    const bar = document.querySelector('#view-transport .mf-tabs');
    if(!bar || document.getElementById('trtab-live')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'mf-tab'; b.id = 'trtab-live'; b.textContent = '📡 Live Tracking';
    b.onclick = function(){ window.switchTransportTab('live'); };
    bar.appendChild(b);
    const origSwitch = window.switchTransportTab;
    window.switchTransportTab = function(tab){
      if(tab !== 'live'){ b.classList.remove('active'); clearInterval(timer); return origSwitch.apply(this, arguments); }
      try{ transportTab = 'live'; }catch(e){}
      ['routes', 'assign', 'roster', 'buspass'].forEach(t => { const x = document.getElementById('trtab-' + t); if(x) x.classList.remove('active'); });
      b.classList.add('active');
      const body = document.getElementById('transportBody'); if(body) window.btRender(body);
    };
    const origRender = window.renderTransportBody;
    window.renderTransportBody = function(){
      try{ if(transportTab === 'live'){ const body = document.getElementById('transportBody'); if(body) return window.btRender(body); } }catch(e){}
      return origRender.apply(this, arguments);
    };
    const origInit = window.initTransportView;
    window.initTransportView = function(){
      const r = origInit.apply(this, arguments);
      const ok = window.getTransportTabAccess ? !!getTransportTabAccess(currentUser.role, 'transport_routes') : true;
      b.style.display = ok ? '' : 'none';
      return r;
    };
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
