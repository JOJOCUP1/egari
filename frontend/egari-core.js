/* ════════════════════════════════════════════════════════════
   egari-core.js — API Client · Auth · XLSX · Utils
   ════════════════════════════════════════════════════════════ */

// ── Config ────────────────────────────────────────────────────
const EGARI = {
  // Change this to your deployed backend URL
  API: window.EGARI_API || 'http://localhost:3000',
  TOKEN_KEY: 'egari_token',
  USER_KEY: 'egari_user',
  LISTINGS_KEY: 'egari_listings_cache',
};

// ── API Client ───────────────────────────────────────────────
const API = {
  async req(method, path, data, auth = true) {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) {
      const token = localStorage.getItem(EGARI.TOKEN_KEY);
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
    try {
      const res = await fetch(EGARI.API + path, {
        method, headers,
        body: data ? JSON.stringify(data) : undefined
      });
      return await res.json();
    } catch (e) {
      // Fallback to localStorage when backend offline
      return { ok: false, error: 'ბექენდი მიუწვდომელია — ოფლაინ რეჟიმი', offline: true };
    }
  },

  get: (path, auth) => API.req('GET', path, null, auth),
  post: (path, data, auth) => API.req('POST', path, data, auth),
  del: (path, auth) => API.req('DELETE', path, null, auth),

  // Check if backend is alive
  async ping() {
    try {
      const res = await fetch(EGARI.API + '/api/health', { signal: AbortSignal.timeout(3000) });
      const data = await res.json();
      return data.ok === true;
    } catch { return false; }
  }
};

// ── Auth ─────────────────────────────────────────────────────
const Auth = {
  getToken() { return localStorage.getItem(EGARI.TOKEN_KEY); },
  getUser() {
    try { return JSON.parse(localStorage.getItem(EGARI.USER_KEY)); } catch { return null; }
  },
  setSession(token, user) {
    localStorage.setItem(EGARI.TOKEN_KEY, token);
    localStorage.setItem(EGARI.USER_KEY, JSON.stringify(user));
  },
  clearSession() {
    localStorage.removeItem(EGARI.TOKEN_KEY);
    localStorage.removeItem(EGARI.USER_KEY);
  },
  logout() {
    this.clearSession();
    window.location.href = 'index.html';
  },
  requireAuth() {
    if (!this.getUser()) { window.location.href = 'login.html'; return false; }
    return true;
  },
  requireGuest() {
    if (this.getUser()) { window.location.href = 'dashboard.html'; return false; }
    return true;
  },
  isLoggedIn() { return !!this.getUser(); },

  async login(email, password) {
    const alive = await API.ping();
    if (!alive) {
      // Offline demo fallback
      const users = JSON.parse(localStorage.getItem('egari_offline_users') || '[]');
      const u = users.find(u => u.email === email && u.password === password);
      if (!u) return { ok: false, error: 'Email ან პაროლი არასწორია' };
      const { password: _, ...safe } = u;
      this.setSession('offline_' + u.id, safe);
      return { ok: true, user: safe, offline: true };
    }
    const res = await API.post('/api/auth/login', { email, password }, false);
    if (res.ok) this.setSession(res.token, res.user);
    return res;
  },

  async register(data) {
    const alive = await API.ping();
    if (!alive) {
      const users = JSON.parse(localStorage.getItem('egari_offline_users') || '[]');
      if (users.find(u => u.email === data.email)) return { ok: false, error: 'Email უკვე რეგისტრირებულია' };
      const user = { ...data, id: Date.now(), plan: 'pro_trial', trialStart: Date.now(), exports: 0 };
      users.push(user);
      localStorage.setItem('egari_offline_users', JSON.stringify(users));
      const { password: _, ...safe } = user;
      this.setSession('offline_' + user.id, safe);
      return { ok: true, user: safe, offline: true };
    }
    const res = await API.post('/api/auth/register', data, false);
    if (res.ok) this.setSession(res.token, res.user);
    return res;
  },

  getTrialDaysLeft() {
    const u = this.getUser();
    if (!u || u.plan !== 'pro_trial') return 0;
    const used = Math.floor((Date.now() - u.trialStart) / 86400000);
    return Math.max(0, 14 - used);
  }
};

// ── Listings Manager ─────────────────────────────────────────
const Listings = {
  _cache: null,

  async getAll() {
    const alive = await API.ping();
    if (!alive) {
      return JSON.parse(localStorage.getItem(EGARI.LISTINGS_KEY) || '[]');
    }
    const res = await API.get('/api/listings');
    if (res.ok) {
      this._cache = res.listings;
      localStorage.setItem(EGARI.LISTINGS_KEY, JSON.stringify(res.listings));
      return res.listings;
    }
    return JSON.parse(localStorage.getItem(EGARI.LISTINGS_KEY) || '[]');
  },

  async add(item) {
    const alive = await API.ping();
    if (!alive) {
      const list = JSON.parse(localStorage.getItem(EGARI.LISTINGS_KEY) || '[]');
      if (list.find(l => l.url === item.url)) return { ok: false, error: 'ეს განცხადება უკვე შენახულია' };
      list.unshift({ ...item, id: 'l_' + Date.now(), savedAt: new Date().toLocaleString('ka-GE') });
      localStorage.setItem(EGARI.LISTINGS_KEY, JSON.stringify(list));
      return { ok: true, offline: true };
    }
    return await API.post('/api/listings', item);
  },

  async remove(id) {
    const alive = await API.ping();
    if (!alive) {
      const list = JSON.parse(localStorage.getItem(EGARI.LISTINGS_KEY) || '[]').filter(l => l.id !== id);
      localStorage.setItem(EGARI.LISTINGS_KEY, JSON.stringify(list));
      return { ok: true };
    }
    return await API.del('/api/listings/' + id);
  },

  async scrape(url) {
    const alive = await API.ping();
    if (!alive) {
      return { ok: false, error: 'ბექენდი გამორთულია. გთხოვ დაიწყო სერვერი: node backend/server.js', offline: true };
    }
    return await API.post('/api/scrape', { url });
  }
};

// ── XLSX Writer (pure JS, no deps) ───────────────────────────
const XLSX = (() => {
  function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
  function col(n){let s='';for(++n;n;n=Math.floor((n-1)/26))s=String.fromCharCode(((n-1)%26)+65)+s;return s;}
  function u16(n){return[n&255,(n>>8)&255];}
  function u32(n){return[n&255,(n>>8)&255,(n>>16)&255,(n>>24)&255];}
  function crc32(b){
    const t=[];for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[i]=c;}
    let c=-1;for(let i=0;i<b.length;i++)c=t[(c^b[i])&255]^(c>>>8);return(c^-1)>>>0;
  }
  function strToBytes(s){const b=[];for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);if(c<128){b.push(c);}else if(c<2048){b.push(192|(c>>6),128|(c&63));}else{b.push(224|(c>>12),128|((c>>6)&63),128|(c&63));}}return new Uint8Array(b);}
  function zipFile(name,content){
    const nb=strToBytes(name),cb=strToBytes(content),cr=crc32(cb),sz=cb.length;
    const lh=new Uint8Array([...u32(0x04034b50),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(cr),...u32(sz),...u32(sz),...u16(nb.length),...u16(0),...nb,...cb]);
    const cd=new Uint8Array([...u32(0x02014b50),...u16(20),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(cr),...u32(sz),...u32(sz),...u16(nb.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(0),...nb]);
    return{lh,cd};
  }
  function buildZip(files){
    const parts=[],cds=[];let off=0;
    for(const[name,content]of Object.entries(files)){
      const{lh,cd}=zipFile(name,content);
      // fix cd offset
      const cdArr=[...cd];cdArr[42]=off&255;cdArr[43]=(off>>8)&255;cdArr[44]=(off>>16)&255;cdArr[45]=(off>>24)&255;
      parts.push(lh);cds.push(new Uint8Array(cdArr));off+=lh.length;
    }
    const cdFlat=new Uint8Array(cds.reduce((a,b)=>a+b.length,0));
    let p=0;for(const c of cds){cdFlat.set(c,p);p+=c.length;}
    const eocd=new Uint8Array([...u32(0x06054b50),...u16(0),...u16(0),...u16(cds.length),...u16(cds.length),...u32(cdFlat.length),...u32(off),...u16(0)]);
    const total=parts.reduce((a,b)=>a+b.length,0)+cdFlat.length+eocd.length;
    const out=new Uint8Array(total);let i=0;
    for(const b of parts){out.set(b,i);i+=b.length;}
    out.set(cdFlat,i);i+=cdFlat.length;
    out.set(eocd,i);
    return out.buffer;
  }

  function exportListings(listings, filename) {
    if (!listings || !listings.length) return false;
    const rows = listings.map((d, i) => ({
      '#': i+1,
      'ფასი': d.price||'',
      'მისამართი': d.address||'',
      'ფართი': d.area||'',
      'ოთახი': d.rooms||'',
      'სართული': d.floor||'',
      'ტელეფონი': d.phone||'',
      'ბმული': d.url||'',
      'ფოტო': d.photo||'',
      'საიტი': d.source||'',
      'შენახვის თარიღი': d.savedAt||'',
    }));
    const keys = Object.keys(rows[0]);
    const colWidths = [4,14,30,10,8,10,16,50,50,12,20];
    const ss=[],sm={};
    function si(v){const s=String(v==null?'':v);if(sm[s]!==undefined)return sm[s];const idx=ss.length;ss.push(s);sm[s]=idx;return idx;}
    let wsXml='<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    wsXml+='<cols>';keys.forEach((_,c)=>wsXml+=`<col min="${c+1}" max="${c+1}" width="${colWidths[c]||15}" customWidth="1"/>`);wsXml+='</cols>';
    wsXml+='<sheetData>';
    wsXml+=`<row r="1">`;keys.forEach((k,c)=>wsXml+=`<c r="${col(c)}1" t="s" s="1"><v>${si(k)}</v></c>`);wsXml+='</row>';
    rows.forEach((row,r)=>{wsXml+=`<row r="${r+2}">`;keys.forEach((k,c)=>wsXml+=`<c r="${col(c)}${r+2}" t="s"><v>${si(row[k])}</v></c>`);wsXml+='</row>';});
    wsXml+='</sheetData></worksheet>';
    const ssXml=`<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${ss.length}" uniqueCount="${ss.length}">${ss.map(s=>`<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
    const files={
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/_rels/workbook.xml.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      'xl/workbook.xml':'<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="განცხადებები" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/worksheets/sheet1.xml':wsXml,
      'xl/sharedStrings.xml':ssXml,
      'xl/styles.xml':'<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFC6FF00"/></fgColor></fill></fills><borders><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0"><alignment horizontal="center"/></xf></cellXfs></styleSheet>'
    };
    const blob = new Blob([buildZip(files)], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || `egari_${new Date().toISOString().slice(0,10)}.xlsx`;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  }

  return { exportListings };
})();

// ── UI Utils ─────────────────────────────────────────────────
const UI = {
  toast(msg, type = 'success', dur = 3200) {
    document.querySelectorAll('.toast').forEach(t => t.remove());
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';
    t.innerHTML = `<span>${icon}</span>${msg}`;
    document.body.appendChild(t);
    setTimeout(() => { t.style.opacity='0'; t.style.transition='opacity .3s'; setTimeout(()=>t.remove(),300); }, dur);
  },

  loading(btn, on, text) {
    if (on) {
      btn._orig = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="width:15px;height:15px"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>${text||'მიმდინარეობს...'}`;
    } else {
      btn.disabled = false;
      if (btn._orig) btn.innerHTML = btn._orig;
    }
  },

  setField(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; },

  modal(id, open) {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('open', open);
  },

  initCursor() {
    if (window.matchMedia('(pointer:coarse)').matches) { document.body.classList.add('mobile'); return; }
    const cur = document.createElement('div'); cur.id = 'cur';
    const ring = document.createElement('div'); ring.id = 'cur-ring';
    document.body.appendChild(cur); document.body.appendChild(ring);
    let mx=0,my=0,rx=0,ry=0;
    document.addEventListener('mousemove', e => { mx=e.clientX;my=e.clientY;cur.style.left=mx+'px';cur.style.top=my+'px'; });
    (function loop(){ rx+=(mx-rx)*.12;ry+=(my-ry)*.12;ring.style.left=rx+'px';ring.style.top=ry+'px';requestAnimationFrame(loop); })();
    document.addEventListener('mouseover', e => {
      if (e.target.closest('a,button,input,select,[data-hover]')) { cur.classList.add('hover');ring.classList.add('hover'); }
      else { cur.classList.remove('hover');ring.classList.remove('hover'); }
    });
  },

  initReveal() {
    const obs = new IntersectionObserver(entries => {
      entries.forEach((e,i) => { if(e.isIntersecting) setTimeout(()=>e.target.classList.add('vis'), i*70); });
    }, { threshold:.07 });
    document.querySelectorAll('.reveal').forEach(el => obs.observe(el));
  },

  async initBackendStatus() {
    const alive = await API.ping();
    const badge = document.getElementById('backend-status');
    if (badge) {
      badge.textContent = alive ? '● ონლაინ' : '● ოფლაინ';
      badge.className = 'badge ' + (alive ? 'badge-green' : 'badge-amber');
      badge.title = alive ? 'Backend მუშაობს' : 'Backend გამორთულია — ოფლაინ რეჟიმი';
    }
    return alive;
  }
};

window.addEventListener('DOMContentLoaded', () => {
  UI.initCursor();
  UI.initReveal();
});
