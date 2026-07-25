import { getData, setData } from './supabaseClient.js';

const CATEGORIES = ["Painel","Cabos de Energia","Cabos de Sinal","Processadoras","Computador","Estrutura","Bumper","Cinta Catraca","Caixa de Energia","Armário","Outros"];
const OTHER_CATEGORIES = CATEGORIES.filter(c => c !== 'Painel');

const EDIT_PASSWORD = "Gled2026";
let editUnlocked = false;
let pendingAction = null;
let pendingConfirmAction = null;

function askConfirm(message, onConfirm){
  pendingConfirmAction = onConfirm;
  document.getElementById('confirmMessage').textContent = message;
  openModal('confirmOverlay');
}
function resolveConfirm(result){
  closeModal('confirmOverlay');
  if(result && pendingConfirmAction){ pendingConfirmAction(); }
  pendingConfirmAction = null;
}

function requireEdit(action){
  if(editUnlocked){ action(); return; }
  pendingAction = action;
  document.getElementById('authPassword').value = '';
  openModal('authOverlay');
  setTimeout(()=>document.getElementById('authPassword').focus(), 100);
}
function submitAuth(){
  const val = document.getElementById('authPassword').value;
  if(val === EDIT_PASSWORD){
    editUnlocked = true;
    closeModal('authOverlay');
    showToast('Edição liberada.');
    if(pendingAction){ pendingAction(); pendingAction = null; }
  }else{
    showToast('Senha incorreta.');
  }
}

let inventory = [];
let events = [];
let notices = [];
let calendarNotes = {}; // { 'YYYY-MM-DD': [ {id, text, createdAt} ] }
let team = [];
let vehicles = [];
let maintenance = [];
let travelItems = [];
let currentTab = 'estoque';
let editingItemId = null;
let editingMemberId = null;
let editingVehicleId = null;
let editingEventId = null;
let editingTravelId = null;
let calendarViewDate = new Date();
let calendarSelectedDate = null;

function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }

function showToast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(()=>t.classList.remove('show'), 2200);
}

/* ---------- PERSISTÊNCIA (Supabase) ----------
   Substitui a antiga API window.storage (exclusiva do artifact do Claude)
   por chamadas reais ao Postgres via Supabase. getData/setData vêm de
   ./supabaseClient.js e usam a tabela genérica app_data (key/value). */

async function fetchStorageValue(key, attempts=3){
  for(let i=0; i<attempts; i++){
    try{
      return await getData(key);
    }catch(err){
      if(i === attempts-1) throw err;
      await new Promise(r=>setTimeout(r, 350 * (i+1)));
    }
  }
}

async function loadData(){
  let loadFailures = 0;
  try{
    const val = await fetchStorageValue('inventory-items');
    inventory = val || [];
  }catch(e){ inventory = []; loadFailures++; }
  try{
    const val = await fetchStorageValue('events');
    events = val || [];
  }catch(e){ events = []; loadFailures++; }
  try{
    const val = await fetchStorageValue('notices');
    notices = val || [];
  }catch(e){ notices = []; loadFailures++; }
  try{
    const val = await fetchStorageValue('calendar-notes');
    calendarNotes = val || {};
  }catch(e){ calendarNotes = {}; loadFailures++; }
  try{
    const val = await fetchStorageValue('team-members');
    team = val || [];
  }catch(e){ team = []; loadFailures++; }
  try{
    const val = await fetchStorageValue('vehicles');
    vehicles = val || [];
  }catch(e){ vehicles = []; loadFailures++; }
  try{
    const val = await fetchStorageValue('maintenance');
    maintenance = val || [];
  }catch(e){ maintenance = []; loadFailures++; }
  try{
    const val = await fetchStorageValue('travel-items');
    travelItems = val || [];
  }catch(e){ travelItems = []; loadFailures++; }

  if(loadFailures >= 6){
    document.getElementById('loadWarning').style.display = 'block';
  }

  render();
}

async function saveInventory(){
  try{ await setData('inventory-items', inventory); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}
async function saveEvents(){
  try{ await setData('events', events); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}
async function saveNotices(){
  try{ await setData('notices', notices); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}
async function saveCalendarNotes(){
  try{ await setData('calendar-notes', calendarNotes); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}
async function saveTeam(){
  try{ await setData('team-members', team); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}
async function saveVehicles(){
  try{ await setData('vehicles', vehicles); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}
async function persistMaintenance(){
  try{ await setData('maintenance', maintenance); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}
async function persistTravelItems(){
  try{ await setData('travel-items', travelItems); }
  catch(e){ showToast('Erro ao salvar. Tente novamente.'); }
}


/* ---------- ESTÁGIOS DO EVENTO ---------- */
const STAGE_INFO = {
  programado: { label: 'Programado', dot: 'var(--red)' },
  separado:   { label: 'Separado',   dot: 'var(--amber)' },
  em_evento:  { label: 'Em evento',  dot: 'var(--blue)' },
  concluido:  { label: 'Concluído',  dot: 'var(--green)' }
};
function todayMidnight(){
  const t = new Date();
  t.setHours(0,0,0,0);
  return t;
}
function toDateObj(key){
  if(!key) return null;
  const [y,m,d] = key.split('-').map(Number);
  return new Date(y, m-1, d);
}
function computeStage(e){
  if(e.returned) return 'concluido';
  const saida = toDateObj(e.dataSaida);
  const today = todayMidnight();
  if(saida && today < saida){
    return e.separated ? 'separado' : 'programado';
  }
  return 'em_evento';
}
function eventCoversDate(e, key){
  if(!e.dataSaida) return false;
  const day = toDateObj(key);
  const start = toDateObj(e.dataSaida);
  const end = e.dataRetorno ? toDateObj(e.dataRetorno) : start;
  return day >= start && day <= end;
}

function allocatedFor(itemId){
  let total = 0;
  events.filter(e=>computeStage(e) !== 'concluido').forEach(e=>{
    e.items.forEach(it=>{ if(it.itemId===itemId) total += it.qty; });
  });
  return total;
}
function maintenanceQtyFor(itemId){
  return maintenance
    .filter(m=>m.itemId===itemId && m.status==='em_manutencao')
    .reduce((sum,m)=>sum+m.qty, 0);
}

function travelQtyFor(itemId){
  return travelItems
    .filter(t=>t.itemId===itemId)
    .reduce((sum,t)=>sum+t.qty, 0);
}

function vehicleEquipQtyFor(itemId){
  let sum = 0;
  vehicles.forEach(v=>{
    (v.equipment || []).forEach(e=>{
      if(e.itemId === itemId) sum += e.qty;
    });
  });
  return sum;
}

function availableFor(item){
  if(item.category === 'Computador' && Array.isArray(item.units)){
    const galpaoCount = item.units.filter(u=>u.status==='no_galpao').length;
    return galpaoCount - allocatedFor(item.id) - maintenanceQtyFor(item.id) - travelQtyFor(item.id) - vehicleEquipQtyFor(item.id);
  }
  return item.total - allocatedFor(item.id) - (item.outQty || 0) - maintenanceQtyFor(item.id) - travelQtyFor(item.id) - vehicleEquipQtyFor(item.id);
}

/* ---------- UNIDADES INDIVIDUAIS (Computador) ---------- */
function syncUnits(item){
  if(!Array.isArray(item.units)) item.units = [];
  const target = item.total;

  if(item.units.length < target){
    for(let i = item.units.length; i < target; i++){
      item.units.push({ id: uid(), label: '#' + (i+1), status: 'no_galpao', assignedTo: null, obs: '' });
    }
  }else if(item.units.length > target){
    const removeCount = item.units.length - target;
    const unassigned = item.units.filter(u=>u.status !== 'com_tecnico');
    const assigned = item.units.filter(u=>u.status === 'com_tecnico');
    if(removeCount <= unassigned.length){
      const keepUnassigned = unassigned.slice(0, unassigned.length - removeCount);
      item.units = [...assigned, ...keepUnassigned];
    }else{
      item.total = assigned.length;
      item.units = assigned;
      showToast('Quantidade ajustada para ' + assigned.length + ' — há notebooks fixos com técnicos que não podem ser removidos automaticamente.');
    }
  }
}

function openUnitsModal(itemId){
  const item = inventory.find(i=>i.id===itemId);
  if(!item) return;
  syncUnits(item);
  document.getElementById('unitsModalTitle').textContent = item.name;
  renderUnitsModal(itemId);
  openModal('unitsOverlay');
}

function renderUnitsModal(itemId){
  const item = inventory.find(i=>i.id===itemId);
  if(!item) return;
  document.getElementById('unitsModalTitle').textContent = item.name;
  const listEl = document.getElementById('unitsList');
  const units = Array.isArray(item.units) ? item.units : [];

  if(units.length===0){
    listEl.innerHTML = `<div class="empty" style="padding:16px 0">Nenhuma unidade cadastrada.</div>`;
    return;
  }

  let html = '';
  if(team.length===0){
    html += `<div class="empty" style="padding:10px; font-size:12.5px; margin-bottom:10px;">Nenhum membro cadastrado ainda. Adicione pessoas na aba Avisos → Equipe para poder associá-las aqui.</div>`;
  }

  html += units.map((u, idx)=>{
    const assignedMember = u.assignedTo ? team.find(t=>t.id===u.assignedTo) : null;
    const stageClass = u.status === 'com_tecnico' ? 'programado' : 'concluido';
    const stageLabel = u.status === 'com_tecnico' ? ('Fixo — ' + (assignedMember ? assignedMember.name : 'técnico removido')) : 'No galpão';
    const specsExcerpt = u.specs ? escapeHtml(u.specs.split('\n')[0]).slice(0,60) : '';
    return `
      <div class="item-row" style="cursor:pointer;" onclick="openUnitDetail('${item.id}','${u.id}')">
        <div class="item-name">
          <div class="n">${escapeHtml(u.label || ('#'+(idx+1)))}</div>
          ${specsExcerpt ? `<div class="u">${specsExcerpt}${u.specs.length>60?'…':''}</div>` : `<div class="u" style="color:var(--muted);">Sem especificações cadastradas</div>`}
        </div>
        <span class="status-pill ${stageClass}">${stageLabel}</span>
        <span class="icon-btn" style="font-size:16px;">›</span>
      </div>`;
  }).join('');

  listEl.innerHTML = html;
}

function openUnitDetail(itemId, unitId){
  renderUnitDetailView(itemId, unitId);
}

function renderUnitDetailView(itemId, unitId){
  const item = inventory.find(i=>i.id===itemId);
  if(!item) return;
  const unit = item.units.find(u=>u.id===unitId);
  if(!unit) return;

  document.getElementById('unitsModalTitle').textContent = item.name + ' — ' + (unit.label || '');
  const teamOptions = team.map(t=>`<option value="${t.id}" ${unit.assignedTo===t.id?'selected':''}>${escapeHtml(t.name)}</option>`).join('');

  document.getElementById('unitsList').innerHTML = `
    <button class="btn btn-sm" style="margin-bottom:14px;" onclick="renderUnitsModal('${itemId}')">‹ Voltar para a lista</button>

    <label>Numeração / apelido</label>
    <input type="text" id="unitDetailLabel" value="${escapeHtml(unit.label || '')}" placeholder="Ex: Nitro preto">

    <label>Técnico responsável</label>
    <select id="unitDetailAssign" ${team.length===0?'disabled':''}>
      <option value="">No galpão</option>
      ${teamOptions}
    </select>
    ${team.length===0 ? `<div class="empty" style="padding:8px 0; font-size:12px;">Cadastre a equipe na aba Avisos para poder associar.</div>` : ''}

    <label>Especificações</label>
    <textarea id="unitDetailSpecs" rows="5" placeholder="Ex: Acer Nitro 5, Intel i5, 16GB RAM, SSD 512GB, Windows 11..." style="width:100%; background:var(--bg); border:1px solid var(--border); color:var(--text); padding:9px 10px; border-radius:7px; font-family:'Inter',sans-serif; font-size:14px; margin-top:4px; resize:vertical;">${escapeHtml(unit.specs || '')}</textarea>

    <label>Observações</label>
    <input type="text" id="unitDetailObs" value="${escapeHtml(unit.obs || '')}" placeholder="Ex: com defeito na tela, comprado em...">

    <button class="btn btn-primary btn-block" style="margin-top:16px;" onclick="requireEdit(()=>saveUnitDetail('${itemId}','${unitId}'))">Salvar unidade</button>
  `;
}

async function saveUnitDetail(itemId, unitId){
  const item = inventory.find(i=>i.id===itemId);
  if(!item) return;
  const unit = item.units.find(u=>u.id===unitId);
  if(!unit) return;

  const label = document.getElementById('unitDetailLabel').value.trim();
  const sel = document.getElementById('unitDetailAssign');
  const memberId = sel ? sel.value : '';
  const specs = document.getElementById('unitDetailSpecs').value.trim();
  const obs = document.getElementById('unitDetailObs').value.trim();

  unit.label = label || unit.label;
  unit.specs = specs;
  unit.obs = obs;
  if(memberId){
    unit.status = 'com_tecnico';
    unit.assignedTo = memberId;
  }else{
    unit.status = 'no_galpao';
    unit.assignedTo = null;
  }

  await saveInventory();
  render();
  showToast('Unidade salva!');
  renderUnitsModal(itemId);
}

function ledBar(available, total){
  if(total <= 0) return '<div class="led-bar"></div>';
  const segments = 8;
  const ratio = Math.max(0, available/total);
  const lit = Math.round(ratio * segments);
  let cls = 'on';
  if(ratio <= 0) cls = 'off-crit';
  else if(ratio < 0.3) cls = 'warn';
  let html = '<div class="led-bar">';
  for(let i=0;i<segments;i++){
    html += `<span class="${i<lit ? cls : ''}"></span>`;
  }
  html += '</div>';
  return html;
}

/* ---------- RENDER ---------- */
function render(){
  document.querySelectorAll('.tab-btn').forEach(b=>b.classList.toggle('active', b.dataset.tab===currentTab));
  const content = document.getElementById('content');
  content.innerHTML = currentTab === 'estoque' ? renderEstoque() : currentTab === 'eventos' ? renderEventos() : renderAvisos();
  attachEventDetailToggles();
}

function renderEstoque(){
  let html = `<div class="section-title"><h2>Itens no galpão</h2>
    <div style="display:flex; gap:8px;">
      <button class="btn btn-sm" onclick="openScanner()">📷 Ler código</button>
      <button class="btn btn-primary btn-sm" onclick="requireEdit(openNewItem)">+ Novo item</button>
    </div>
  </div>`;

  if(inventory.length === 0){
    html += `<div class="card"><div class="empty"><div class="big">📦</div>Nenhum item cadastrado ainda.<br>Toque em "+ Novo item" para começar.</div></div>`;
  }else{

  /* ---- Seção fixa: Painel ---- */
  const painelItems = inventory.filter(i=>i.category==='Painel');
  html += `<div class="card cat-card" style="border-color:var(--cyan)">
    <div class="cat-card-head" style="border-bottom-color:rgba(52,229,255,.25)">
      <span class="cat-card-icon">📌</span>
      <span class="cat-card-title" style="color:var(--cyan)">Painel</span>
      <span class="cat-card-count">${painelItems.length}</span>
    </div>`;
  if(painelItems.length===0){
    html += `<div class="empty" style="padding:20px 10px">Nenhum painel cadastrado ainda.</div>`;
  }else{
    painelItems.forEach(item=>{
      const avail = availableFor(item);
      html += `
        <div class="item-row">
          <div class="item-name">
            <div class="n">${escapeHtml(item.name)}</div>
            <div class="u">${item.total} m² no total${item.cases ? ' · ' + item.cases + ' case(s)' : ''}</div>
            ${item.code ? `<div class="u" style="font-family:monospace; color:var(--cyan);">🔖 ${escapeHtml(item.code)}</div>` : ''}
            ${item.obs ? `<div class="u" style="color:var(--muted); font-style:italic;">📝 ${escapeHtml(item.obs)}</div>` : ''}
          </div>
          ${ledBar(avail, item.total)}
          <div class="qty-badge" style="color:${avail<=0?'var(--red)':avail<item.total*0.3?'var(--amber)':'var(--green)'}">
            ${avail}<small>m² disp.</small>
          </div>
          <button class="icon-btn" onclick="requireEdit(()=>openEditItem('${item.id}'))">✎</button>
        </div>`;
    });
  }
  html += `</div>`;

  /* ---- Demais categorias: cada uma em seu próprio cartão ---- */
  const CAT_ICONS = {
    'Cabos de Energia': '⚡',
    'Cabos de Sinal': '📡',
    'Processadoras': '🖥️',
    'Computador': '💻',
    'Estrutura': '🏗️',
    'Bumper': '🛡️',
    'Cinta Catraca': '🔗',
    'Caixa de Energia': '🔌',
    'Armário': '🗄️',
    'Outros': '📦'
  };
  OTHER_CATEGORIES.forEach(cat=>{
    const items = inventory.filter(i=>i.category===cat);
    if(items.length===0) return;
    html += `<div class="card cat-card">
      <div class="cat-card-head">
        <span class="cat-card-icon">${CAT_ICONS[cat]||'📦'}</span>
        <span class="cat-card-title">${cat}</span>
        <span class="cat-card-count">${items.length}</span>
      </div>`;
    items.forEach(item=>{
      const avail = availableFor(item);

      if(cat === 'Computador'){
        const units = Array.isArray(item.units) ? item.units : [];
        const galpaoCount = units.filter(u=>u.status==='no_galpao').length;
        const fixedCount = units.filter(u=>u.status==='com_tecnico').length;
        html += `
          <div class="item-row">
            <div class="item-name">
              <div class="n">${escapeHtml(item.name)}</div>
              <div class="u">${units.length} unidade(s) · ${galpaoCount} no galpão${fixedCount>0 ? ' · ' + fixedCount + ' fixo(s) com técnico' : ''}</div>
              ${item.code ? `<div class="u" style="font-family:monospace; color:var(--cyan);">🔖 ${escapeHtml(item.code)}</div>` : ''}
              ${item.obs ? `<div class="u" style="color:var(--muted); font-style:italic;">📝 ${escapeHtml(item.obs)}</div>` : ''}
            </div>
            <div class="qty-badge" style="color:${galpaoCount<=0?'var(--red)':'var(--green)'}">
              ${galpaoCount}<small>no galpão</small>
            </div>
            <button class="icon-btn" onclick="openUnitsModal('${item.id}')">💻</button>
            <button class="icon-btn" onclick="requireEdit(()=>openEditItem('${item.id}'))">✎</button>
          </div>`;
        return;
      }

      html += `
        <div class="item-row">
          <div class="item-name">
            <div class="n">${escapeHtml(item.name)}</div>
            <div class="u">${item.total} ${escapeHtml(item.unit||'un')} no total</div>
            ${item.code ? `<div class="u" style="font-family:monospace; color:var(--cyan);">🔖 ${escapeHtml(item.code)}</div>` : ''}
            ${item.obs ? `<div class="u" style="color:var(--muted); font-style:italic;">📝 ${escapeHtml(item.obs)}</div>` : ''}
          </div>
          ${ledBar(avail, item.total)}
          <div class="qty-badge" style="color:${avail<=0?'var(--red)':avail<item.total*0.3?'var(--amber)':'var(--green)'}">
            ${avail}<small>disponível</small>
          </div>
          <button class="icon-btn" onclick="requireEdit(()=>openEditItem('${item.id}'))">✎</button>
        </div>`;
    });
    html += `</div>`;
  });

  }

  /* ---- Carros ---- */
  html += renderVehiclesSection();

  /* ---- Manutenção ---- */
  html += renderMaintenanceSection();

  return html;
}

function renderVehiclesSection(){
  let html = `<div class="section-title" style="margin-top:22px"><h2>🚗 Carros</h2><button class="btn btn-primary btn-sm" onclick="requireEdit(openNewVehicle)">+ Novo carro</button></div>`;

  if(vehicles.length===0){
    html += `<div class="card"><div class="empty">Nenhum carro cadastrado ainda.</div></div>`;
    return html;
  }

  html += `<div class="card">`;
  vehicles.forEach(v=>{
    const isAvailable = v.status === 'disponivel';
    const equipCount = Array.isArray(v.equipment) ? v.equipment.length : 0;
    html += `
      <div class="item-row">
        <div class="item-name">
          <div class="n">${escapeHtml(v.name)}</div>
          ${v.plate ? `<div class="u">Placa: ${escapeHtml(v.plate)}</div>` : ''}
          <div class="u">${equipCount>0 ? '🧰 ' + equipCount + ' equipamento(s) fixo(s)' : '🧰 Nenhum equipamento fixo'}</div>
          ${v.obs ? `<div class="u" style="color:var(--muted); font-style:italic;">📝 ${escapeHtml(v.obs)}</div>` : ''}
        </div>
        <span class="status-pill ${isAvailable ? 'concluido' : 'programado'}" style="cursor:pointer" onclick="toggleVehicleStatus('${v.id}')">${isAvailable ? 'Disponível' : 'Indisponível'}</span>
        <button class="icon-btn" onclick="openVehicleEquipModal('${v.id}')">🧰</button>
        <button class="icon-btn" onclick="requireEdit(()=>openEditVehicle('${v.id}'))">✎</button>
      </div>`;
  });
  html += `</div>`;
  return html;
}

function renderMaintenanceSection(){
  let html = `<div class="section-title" style="margin-top:22px"><h2>🔧 Manutenção</h2><button class="btn btn-primary btn-sm" onclick="requireEdit(openNewMaintenance)">+ Enviar para manutenção</button></div>`;

  const ativos = maintenance.filter(m=>m.status==='em_manutencao').sort((a,b)=>b.createdAt-a.createdAt);
  const concluidos = maintenance.filter(m=>m.status==='concluido').sort((a,b)=>(b.returnedAt||b.createdAt)-(a.returnedAt||a.createdAt)).slice(0,10);

  if(ativos.length===0 && concluidos.length===0){
    html += `<div class="card"><div class="empty">Nenhum item em manutenção no momento.</div></div>`;
    return html;
  }

  if(ativos.length>0){
    html += `<div class="card">`;
    ativos.forEach(m=>{
      const dateStr = m.dateSent ? new Date(m.dateSent+'T00:00:00').toLocaleDateString('pt-BR') : '—';
      html += `
        <div class="item-row">
          <div class="item-name">
            <div class="n">${escapeHtml(m.itemName)}${m.serial ? ' · Nº '+escapeHtml(m.serial) : ''}</div>
            <div class="u">${m.qty} ${escapeHtml(m.unit||'un')} · enviado em ${dateStr}</div>
            ${m.reason ? `<div class="u" style="color:var(--muted); font-style:italic;">📝 ${escapeHtml(m.reason)}</div>` : ''}
          </div>
          <span class="status-pill programado">Em manutenção</span>
          <button class="icon-btn" onclick="requireEdit(()=>returnFromMaintenance('${m.id}'))">✓</button>
          <button class="icon-btn" onclick="requireEdit(()=>deleteMaintenance('${m.id}'))">🗑</button>
        </div>`;
    });
    html += `</div>`;
  }

  if(concluidos.length>0){
    html += `<div class="cat-head">Retornados recentemente</div><div class="card">`;
    concluidos.forEach(m=>{
      html += `
        <div class="item-row">
          <div class="item-name">
            <div class="n">${escapeHtml(m.itemName)}</div>
            <div class="u">${m.qty} ${escapeHtml(m.unit||'un')}</div>
          </div>
          <span class="status-pill concluido">Retornado</span>
        </div>`;
    });
    html += `</div>`;
  }

  return html;
}

function renderEventos(){
  let html = `<div class="section-title"><h2>Eventos</h2><button class="btn btn-primary btn-sm" onclick="requireEdit(openNewEvent)">+ Novo evento</button></div>`;

  if(events.length===0){
    html += `<div class="card"><div class="empty"><div class="big">🚚</div>Nenhum evento criado ainda.<br>Crie um evento para gerar a lista de separação.</div></div>`;
  }else{
    const emAndamento = events.filter(e=>computeStage(e) !== 'concluido')
      .sort((a,b)=> (a.dataSaida||'').localeCompare(b.dataSaida||''));
    const concluidos = events.filter(e=>computeStage(e) === 'concluido')
      .sort((a,b)=> (b.returnedAt||b.createdAt) - (a.returnedAt||a.createdAt));

    if(emAndamento.length>0){
      html += `<div class="cat-head" style="margin-top:0">Em andamento</div>`;
      emAndamento.forEach(e=> html += renderEventCard(e));
    }
    if(concluidos.length>0){
      html += `<div class="cat-head">Concluídos</div>`;
      concluidos.forEach(e=> html += renderEventCard(e));
    }
  }

  html += `<div style="margin-top:22px">` + renderTravelSection() + `</div>`;
  return html;
}

function renderTravelSection(){
  let html = `<div class="section-title"><h2>✈️ Viagem</h2><button class="btn btn-primary btn-sm" onclick="requireEdit(openNewTravelItem)">+ Adicionar item</button></div>`;

  html += `<div class="card" style="border-color:var(--blue)">`;
  if(travelItems.length===0){
    html += `<div class="empty" style="padding:16px 0">Nenhum item de viagem cadastrado ainda.<br>O que for adicionado aqui sai da contagem de disponível no galpão.</div>`;
  }else{
    travelItems.forEach(t=>{
      const isViagem = t.status === 'em_viagem';
      html += `
        <div class="item-row">
          <div class="item-name">
            <div class="n">${escapeHtml(t.itemName)}</div>
            <div class="u">${t.qty} ${escapeHtml(t.unit||'un')}</div>
            ${t.obs ? `<div class="u" style="color:var(--muted); font-style:italic;">📝 ${escapeHtml(t.obs)}</div>` : ''}
          </div>
          <span class="status-pill ${isViagem ? 'em_evento' : 'separado'}">${isViagem ? 'Em viagem' : 'Em depósito'}</span>
          <button class="icon-btn" onclick="requireEdit(()=>openEditTravelItem('${t.id}'))">✎</button>
        </div>`;
    });
  }
  html += `</div>`;
  return html;
}

function renderEventCard(e){
  const stage = computeStage(e);
  const info = STAGE_INFO[stage];
  const saidaStr = e.dataSaida ? new Date(e.dataSaida+'T00:00:00').toLocaleDateString('pt-BR') : '—';
  const retornoStr = e.dataRetorno ? new Date(e.dataRetorno+'T00:00:00').toLocaleDateString('pt-BR') : '—';
  let itemsHtml = e.items.map(it=>`<li><span>${escapeHtml(it.name)} <small style="color:var(--muted)">(${it.category}${it.serial ? ' · Nº '+escapeHtml(it.serial) : ''})</small></span><span>${it.qty} ${it.unit||'un'}</span></li>`).join('');
  return `
    <div class="event-card">
      <div class="event-top" onclick="toggleEvent('${e.id}')">
        <div>
          <div class="name">${escapeHtml(e.name)}</div>
          <div class="date">Saída: ${saidaStr} · Retorno: ${retornoStr}${e.metragem ? ' · ' + escapeHtml(e.metragem) : ''}</div>
        </div>
        <div class="status-pill ${stage}">${info.label}</div>
      </div>
      <div class="event-detail" id="detail-${e.id}">
        ${e.obs ? `<div style="font-size:13px; color:var(--muted); margin-bottom:10px; padding:8px 10px; background:var(--surface-2); border-radius:7px;">📝 ${escapeHtml(e.obs)}</div>` : ''}
        ${e.team && e.team.length>0 ? `<div style="font-size:13px; margin-bottom:10px;">👥 <b>Equipe:</b> ${e.team.map(p=>escapeHtml(p.name)).join(', ')}</div>` : ''}
        <ul>${itemsHtml}</ul>
        <div class="event-actions">
          <button class="btn btn-sm" onclick="copyList('${e.id}')">📋 Copiar lista</button>
          <button class="btn btn-sm" onclick="printEventList('${e.id}')">🖨 Gerar PDF</button>
          <button class="btn btn-sm" onclick="requireEdit(()=>openEditEvent('${e.id}'))">✎ Editar material</button>
          ${stage==='programado' ? `<button class="btn btn-sm" style="color:var(--amber); border-color:var(--amber)" onclick="requireEdit(()=>markSeparated('${e.id}'))">📦 Marcar como separado</button>` : ''}
          ${(stage==='em_evento' || stage==='separado') ? `<button class="btn btn-sm btn-primary" onclick="requireEdit(()=>returnEvent('${e.id}'))">✓ Marcar retornado</button>` : ''}
          <button class="btn btn-sm btn-danger" onclick="requireEdit(()=>deleteEvent('${e.id}'))">Excluir</button>
        </div>
      </div>
    </div>`;
}

function renderAvisos(){
  let html = `<div class="section-title"><h2>Quadro de avisos</h2><button class="btn btn-primary btn-sm" onclick="requireEdit(openNewNotice)">+ Novo aviso</button></div>`;

  if(notices.length === 0){
    html += `<div class="card"><div class="empty"><div class="big">📌</div>Nenhum aviso publicado ainda.<br>Use esse espaço para recados, alertas de manutenção ou informações importantes para a equipe.</div></div>`;
  }else{
    const sorted = [...notices].sort((a,b)=>b.createdAt-a.createdAt);
    sorted.forEach(n=>{
      const d = new Date(n.createdAt);
      const dateStr = d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
      html += `
        <div class="card notice-card">
          <div class="notice-text">${escapeHtml(n.text).replace(/\n/g,'<br>')}</div>
          <div class="notice-meta">
            <span>${n.author ? '👤 ' + escapeHtml(n.author) + ' · ' : ''}${dateStr}</span>
            <button class="icon-btn" onclick="requireEdit(()=>deleteNotice('${n.id}'))">🗑</button>
          </div>
        </div>`;
    });
  }

  html += `<div style="margin-top:22px">` + renderCalendar() + `</div>`;
  html += renderEquipeSection();

  return html;
}

/* ---------- CALENDÁRIO ---------- */
const MONTH_NAMES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const DAY_NAMES = ['D','S','T','Q','Q','S','S'];
function pad2(n){ return n<10 ? '0'+n : ''+n; }
function dateKey(y,m,d){ return `${y}-${pad2(m+1)}-${pad2(d)}`; }

function renderCalendar(){
  const y = calendarViewDate.getFullYear();
  const m = calendarViewDate.getMonth();
  const firstDow = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m+1, 0).getDate();
  const today = new Date();
  const todayKey = dateKey(today.getFullYear(), today.getMonth(), today.getDate());

  let cells = '';
  for(let i=0;i<firstDow;i++){ cells += `<div class="cal-cell empty"></div>`; }
  const MAX_CHIPS = 2;
  for(let d=1; d<=daysInMonth; d++){
    const key = dateKey(y,m,d);
    const hasNote = calendarNotes[key] && calendarNotes[key].length>0;
    const isToday = key===todayKey;

    const dayEvents = events.filter(e=>eventCoversDate(e, key));
    let chipsHtml = '';
    if(dayEvents.length>0){
      chipsHtml = dayEvents.slice(0, MAX_CHIPS).map(e=>{
        const stage = computeStage(e);
        return `<div class="cal-chip stage-${stage}">${escapeHtml(e.name)}</div>`;
      }).join('');
      if(dayEvents.length > MAX_CHIPS){
        chipsHtml += `<div class="cal-more">+${dayEvents.length - MAX_CHIPS}</div>`;
      }
    }

    cells += `<div class="cal-cell${isToday?' today':''}${hasNote?' has-note':''}" onclick="openDay('${key}')">
      <div class="cal-day-num">${d}</div>
      <div class="cal-chips">${chipsHtml}</div>
    </div>`;
  }

  return `
    <div class="card">
      <div class="cal-header">
        <button class="icon-btn" onclick="changeMonth(-1)">‹</button>
        <div class="display" style="font-size:16px">${MONTH_NAMES[m]} ${y}</div>
        <button class="icon-btn" onclick="changeMonth(1)">›</button>
      </div>
      <div class="cal-grid">
        ${DAY_NAMES.map(d=>`<div class="cal-day-name">${d}</div>`).join('')}
        ${cells}
      </div>
      <div class="cal-legend">
        <div class="cal-legend-item"><span class="cal-legend-dot" style="background:var(--red)"></span>Programado</div>
        <div class="cal-legend-item"><span class="cal-legend-dot" style="background:var(--amber)"></span>Separado</div>
        <div class="cal-legend-item"><span class="cal-legend-dot" style="background:var(--blue)"></span>Em evento</div>
        <div class="cal-legend-item"><span class="cal-legend-dot" style="background:var(--green)"></span>Concluído</div>
      </div>
    </div>`;
}
function changeMonth(delta){
  calendarViewDate = new Date(calendarViewDate.getFullYear(), calendarViewDate.getMonth()+delta, 1);
  render();
}
function openDay(key){
  calendarSelectedDate = key;
  renderDayModal();
  openModal('dayOverlay');
}
function renderDayModal(){
  const key = calendarSelectedDate;
  const [y,m,d] = key.split('-').map(Number);
  const dateStr = new Date(y, m-1, d).toLocaleDateString('pt-BR', { weekday:'long', day:'numeric', month:'long' });
  document.getElementById('dayModalTitle').textContent = dateStr;

  const dayEvents = events.filter(e=>eventCoversDate(e, key));
  const eventsEl = document.getElementById('dayEventsList');
  let eventsHtml = '';
  if(dayEvents.length>0){
    eventsHtml = dayEvents.map(e=>{
      const stage = computeStage(e);
      return `
      <div class="select-row">
        <label style="flex:1">${escapeHtml(e.name)} <span class="status-pill ${stage}" style="margin-left:6px">${STAGE_INFO[stage].label}</span></label>
      </div>`;
    }).join('');
  }else{
    eventsHtml = `<div class="empty" style="padding:10px 0">Nenhum evento agendado neste dia.</div>`;
  }
  eventsEl.innerHTML = eventsHtml;

  const list = calendarNotes[key] || [];
  const listEl = document.getElementById('dayNotesList');
  if(list.length===0){
    listEl.innerHTML = `<div class="empty" style="padding:16px 0">Nenhum compromisso neste dia.</div>`;
  }else{
    listEl.innerHTML = list.map(n=>`
      <div class="select-row" style="align-items:flex-start">
        <label style="flex:1">${escapeHtml(n.text)}</label>
        <button class="icon-btn" onclick="requireEdit(()=>deleteDayNote('${key}','${n.id}'))">🗑</button>
      </div>`).join('');
  }
}
function createEventFromDay(){
  const key = calendarSelectedDate;
  closeModal('dayOverlay');
  requireEdit(()=>{
    openNewEvent();
    document.getElementById('eventDataSaida').value = key;
  });
}
function openNewDayNote(){
  document.getElementById('dayNoteText').value = '';
}
async function saveDayNote(){
  const text = document.getElementById('dayNoteText').value.trim();
  if(!text){ showToast('Escreva o compromisso'); return; }
  const key = calendarSelectedDate;
  if(!calendarNotes[key]) calendarNotes[key] = [];
  calendarNotes[key].push({ id: uid(), text, createdAt: Date.now() });
  await saveCalendarNotes();
  document.getElementById('dayNoteText').value = '';
  renderDayModal();
  render();
  showToast('Compromisso adicionado!');
}
async function deleteDayNote(key, id){
  calendarNotes[key] = (calendarNotes[key]||[]).filter(n=>n.id!==id);
  if(calendarNotes[key].length===0) delete calendarNotes[key];
  await saveCalendarNotes();
  renderDayModal();
  render();
  showToast('Compromisso removido.');
}

/* ---------- EQUIPE ---------- */
function renderEquipeSection(){
  let html = `<div class="section-title" style="margin-top:22px"><h2>Equipe</h2><button class="btn btn-primary btn-sm" onclick="requireEdit(openNewMember)">+ Novo membro</button></div>`;

  if(team.length===0){
    html += `<div class="card"><div class="empty"><div class="big">👥</div>Nenhum membro cadastrado ainda.</div></div>`;
    return html;
  }

  team.forEach(p=>{
    const phoneDigits = (p.phone||'').replace(/\D/g,'');
    html += `
      <div class="card team-card">
        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
          <div>
            <div class="name" style="font-family:'Rajdhani',sans-serif; font-weight:700; font-size:16px;">${escapeHtml(p.name)}</div>
            ${p.role ? `<div style="font-size:12.5px; color:var(--cyan); margin-top:2px;">${escapeHtml(p.role)}</div>` : ''}
          </div>
          <button class="icon-btn" onclick="requireEdit(()=>openEditMember('${p.id}'))">✎</button>
        </div>
        ${p.obs ? `<div style="font-size:13px; color:var(--muted); margin-top:8px; font-style:italic;">${escapeHtml(p.obs)}</div>` : ''}
        ${phoneDigits ? `
        <div style="display:flex; gap:8px; margin-top:12px;">
          <a class="btn btn-sm" href="tel:${phoneDigits}" style="text-decoration:none;">📞 Ligar</a>
          <a class="btn btn-sm" href="https://wa.me/55${phoneDigits}" target="_blank" style="text-decoration:none;">💬 WhatsApp</a>
        </div>` : ''}
      </div>`;
  });
  return html;
}
function openNewMember(){
  editingMemberId = null;
  document.getElementById('memberModalTitle').textContent = 'Novo membro';
  document.getElementById('memberName').value = '';
  document.getElementById('memberRole').value = '';
  document.getElementById('memberPhone').value = '';
  document.getElementById('memberObs').value = '';
  document.getElementById('deleteMemberBtn').style.display = 'none';
  openModal('memberOverlay');
}
function openEditMember(id){
  const p = team.find(t=>t.id===id);
  if(!p) return;
  editingMemberId = id;
  document.getElementById('memberModalTitle').textContent = 'Editar membro';
  document.getElementById('memberName').value = p.name;
  document.getElementById('memberRole').value = p.role||'';
  document.getElementById('memberPhone').value = p.phone||'';
  document.getElementById('memberObs').value = p.obs||'';
  document.getElementById('deleteMemberBtn').style.display = 'block';
  openModal('memberOverlay');
}
async function saveMember(){
  const name = document.getElementById('memberName').value.trim();
  const role = document.getElementById('memberRole').value.trim();
  const phone = document.getElementById('memberPhone').value.trim();
  const obs = document.getElementById('memberObs').value.trim();
  if(!name){ showToast('Digite o nome'); return; }
  if(editingMemberId){
    const p = team.find(t=>t.id===editingMemberId);
    p.name=name; p.role=role; p.phone=phone; p.obs=obs;
  }else{
    team.push({ id: uid(), name, role, phone, obs });
  }
  await saveTeam();
  closeModal('memberOverlay');
  render();
  showToast('Membro salvo!');
}
async function deleteMember(){
  if(!editingMemberId) return;
  askConfirm('Remover este membro da equipe?', async ()=>{
    team = team.filter(t=>t.id!==editingMemberId);
    await saveTeam();
    closeModal('memberOverlay');
    render();
    showToast('Membro removido.');
  });
}

/* ---------- CARROS ---------- */
function openNewVehicle(){
  editingVehicleId = null;
  document.getElementById('vehicleModalTitle').textContent = 'Novo carro';
  document.getElementById('vehicleName').value = '';
  document.getElementById('vehiclePlate').value = '';
  document.getElementById('vehicleStatus').value = 'disponivel';
  document.getElementById('vehicleObs').value = '';
  document.getElementById('deleteVehicleBtn').style.display = 'none';
  openModal('vehicleOverlay');
}
function openEditVehicle(id){
  const v = vehicles.find(x=>x.id===id);
  if(!v) return;
  editingVehicleId = id;
  document.getElementById('vehicleModalTitle').textContent = 'Editar carro';
  document.getElementById('vehicleName').value = v.name;
  document.getElementById('vehiclePlate').value = v.plate||'';
  document.getElementById('vehicleStatus').value = v.status;
  document.getElementById('vehicleObs').value = v.obs||'';
  document.getElementById('deleteVehicleBtn').style.display = 'block';
  openModal('vehicleOverlay');
}
async function saveVehicle(){
  const name = document.getElementById('vehicleName').value.trim();
  const plate = document.getElementById('vehiclePlate').value.trim();
  const status = document.getElementById('vehicleStatus').value;
  const obs = document.getElementById('vehicleObs').value.trim();
  if(!name){ showToast('Digite o nome/modelo do carro'); return; }

  if(editingVehicleId){
    const v = vehicles.find(x=>x.id===editingVehicleId);
    v.name=name; v.plate=plate; v.status=status; v.obs=obs;
  }else{
    vehicles.push({ id: uid(), name, plate, status, obs });
  }
  await saveVehicles();
  closeModal('vehicleOverlay');
  render();
  showToast('Carro salvo!');
}
async function deleteVehicle(){
  if(!editingVehicleId) return;
  askConfirm('Remover este carro?', async ()=>{
    vehicles = vehicles.filter(x=>x.id!==editingVehicleId);
    await saveVehicles();
    closeModal('vehicleOverlay');
    render();
    showToast('Carro removido.');
  });
}
async function toggleVehicleStatus(id){
  const v = vehicles.find(x=>x.id===id);
  if(!v) return;
  v.status = v.status === 'disponivel' ? 'indisponivel' : 'disponivel';
  await saveVehicles();
  render();
  showToast(v.status === 'disponivel' ? 'Carro marcado como disponível.' : 'Carro marcado como indisponível.');
}

/* ---------- EQUIPAMENTOS FIXOS DO CARRO ---------- */
let currentVehicleEquipId = null;

function openVehicleEquipModal(vehicleId){
  const v = vehicles.find(x=>x.id===vehicleId);
  if(!v) return;
  if(!Array.isArray(v.equipment)) v.equipment = [];
  currentVehicleEquipId = vehicleId;
  document.getElementById('vehicleEquipTitle').textContent = 'Equipamentos — ' + v.name;
  populateVehicleEquipItemSelect();
  document.getElementById('vehicleEquipQty').value = 1;
  document.getElementById('vehicleEquipObs').value = '';
  document.getElementById('vehicleEquipCustomName').value = '';
  toggleVehicleEquipCustom();
  renderVehicleEquipList();
  openModal('vehicleEquipOverlay');
}

function populateVehicleEquipItemSelect(){
  const sel = document.getElementById('vehicleEquipItemSelect');
  let options = '<option value="">Personalizado (não é do estoque)</option>';
  options += inventory.map(item=>{
    const avail = availableFor(item);
    return `<option value="${item.id}">${escapeHtml(item.name)} (${item.category}) — ${avail} disp.</option>`;
  }).join('');
  sel.innerHTML = options;
}

function toggleVehicleEquipCustom(){
  const itemId = document.getElementById('vehicleEquipItemSelect').value;
  const wrap = document.getElementById('vehicleEquipCustomNameWrap');
  const hint = document.getElementById('vehicleEquipAvailHint');
  if(itemId){
    wrap.style.display = 'none';
    const item = inventory.find(i=>i.id===itemId);
    hint.textContent = item ? `${availableFor(item)} ${item.unit||'un'} disponível no galpão` : '';
  }else{
    wrap.style.display = 'block';
    hint.textContent = '';
  }
}

function renderVehicleEquipList(){
  const v = vehicles.find(x=>x.id===currentVehicleEquipId);
  if(!v) return;
  const listEl = document.getElementById('vehicleEquipList');
  const eq = Array.isArray(v.equipment) ? v.equipment : [];
  if(eq.length===0){
    listEl.innerHTML = `<div class="empty" style="padding:12px 0">Nenhum equipamento fixo cadastrado neste carro.</div>`;
    return;
  }
  listEl.innerHTML = eq.map(e=>`
    <div class="item-row">
      <div class="item-name">
        <div class="n">${escapeHtml(e.name)}</div>
        <div class="u">${e.qty} ${escapeHtml(e.unit||'un')}${e.itemId ? ' · vinculado ao estoque' : ''}</div>
        ${e.obs ? `<div class="u" style="color:var(--muted); font-style:italic;">📝 ${escapeHtml(e.obs)}</div>` : ''}
      </div>
      <button class="icon-btn" onclick="requireEdit(()=>removeVehicleEquip('${e.id}'))">🗑</button>
    </div>`).join('');
}

async function addVehicleEquip(){
  const v = vehicles.find(x=>x.id===currentVehicleEquipId);
  if(!v) return;
  const itemId = document.getElementById('vehicleEquipItemSelect').value;
  const qty = parseInt(document.getElementById('vehicleEquipQty').value) || 0;
  const obs = document.getElementById('vehicleEquipObs').value.trim();
  if(qty <= 0){ showToast('Informe uma quantidade válida'); return; }

  let name, unit, linkedItemId = null;
  if(itemId){
    const item = inventory.find(i=>i.id===itemId);
    if(!item){ showToast('Item inválido'); return; }
    const avail = availableFor(item);
    if(qty > avail){ showToast('Quantidade maior que o disponível ('+avail+').'); return; }
    name = item.name; unit = item.unit; linkedItemId = item.id;
  }else{
    name = document.getElementById('vehicleEquipCustomName').value.trim();
    if(!name){ showToast('Digite o nome do equipamento'); return; }
    unit = 'un';
  }

  if(!Array.isArray(v.equipment)) v.equipment = [];
  v.equipment.push({ id: uid(), name, unit, qty, itemId: linkedItemId, obs });
  await saveVehicles();
  render();
  renderVehicleEquipList();
  populateVehicleEquipItemSelect();
  document.getElementById('vehicleEquipQty').value = 1;
  document.getElementById('vehicleEquipObs').value = '';
  document.getElementById('vehicleEquipCustomName').value = '';
  showToast('Equipamento adicionado ao carro!');
}

async function removeVehicleEquip(equipId){
  const v = vehicles.find(x=>x.id===currentVehicleEquipId);
  if(!v) return;
  askConfirm('Remover este equipamento do carro?', async ()=>{
    v.equipment = (v.equipment || []).filter(e=>e.id!==equipId);
    await saveVehicles();
    render();
    renderVehicleEquipList();
    populateVehicleEquipItemSelect();
    showToast('Equipamento removido do carro.');
  });
}

/* ---------- MANUTENÇÃO ---------- */
function openNewMaintenance(){
  const sel = document.getElementById('maintItem');
  if(inventory.length===0){
    sel.innerHTML = '<option value="">Cadastre itens no estoque primeiro</option>';
  }else{
    sel.innerHTML = inventory.map(item=>{
      const avail = availableFor(item);
      return `<option value="${item.id}">${escapeHtml(item.name)} (${item.category}) — ${avail} disp.</option>`;
    }).join('');
  }
  document.getElementById('maintQty').value = 1;
  document.getElementById('maintDate').value = new Date().toISOString().slice(0,10);
  document.getElementById('maintReason').value = '';
  document.getElementById('maintSerial').value = '';
  updateMaintQtyHint();
  openModal('maintenanceOverlay');
}
function updateMaintQtyHint(){
  const itemId = document.getElementById('maintItem').value;
  const item = inventory.find(i=>i.id===itemId);
  const hint = document.getElementById('maintAvailHint');
  const serialField = document.getElementById('maintSerialField');
  if(!item){ hint.textContent = ''; serialField.style.display = 'none'; return; }
  const avail = availableFor(item);
  hint.textContent = `${avail} ${item.unit||'un'} disponível no galpão`;
  serialField.style.display = (item.category === 'Processadoras') ? 'block' : 'none';
}
async function saveMaintenance(){
  const itemId = document.getElementById('maintItem').value;
  const item = inventory.find(i=>i.id===itemId);
  if(!item){ showToast('Selecione um item'); return; }
  const qty = parseInt(document.getElementById('maintQty').value) || 0;
  const dateSent = document.getElementById('maintDate').value;
  const reason = document.getElementById('maintReason').value.trim();
  const serial = item.category === 'Processadoras' ? document.getElementById('maintSerial').value.trim() : '';
  if(qty <= 0){ showToast('Informe uma quantidade válida'); return; }
  const avail = availableFor(item);
  if(qty > avail){ showToast('Quantidade maior que o disponível ('+avail+').'); return; }

  maintenance.push({
    id: uid(), itemId: item.id, itemName: item.name, unit: item.unit, qty,
    dateSent, reason, serial, status: 'em_manutencao', createdAt: Date.now()
  });
  await persistMaintenance();
  closeModal('maintenanceOverlay');
  render();
  showToast('Item enviado para manutenção.');
}
async function returnFromMaintenance(id){
  const m = maintenance.find(x=>x.id===id);
  if(!m) return;
  askConfirm('Confirmar retorno de "'+m.itemName+'" ao estoque?', async ()=>{
    m.status = 'concluido';
    m.returnedAt = Date.now();
    await persistMaintenance();
    render();
    showToast('Item retornado ao estoque.');
  });
}
async function deleteMaintenance(id){
  askConfirm('Excluir este registro de manutenção?', async ()=>{
    maintenance = maintenance.filter(x=>x.id!==id);
    await persistMaintenance();
    render();
    showToast('Registro excluído.');
  });
}

/* ---------- VIAGEM ---------- */
function openNewTravelItem(){
  editingTravelId = null;
  document.getElementById('travelModalTitle').textContent = 'Adicionar item à viagem';
  const sel = document.getElementById('travelItemSelect');
  if(inventory.length===0){
    sel.innerHTML = '<option value="">Cadastre itens no estoque primeiro</option>';
  }else{
    sel.innerHTML = inventory.map(item=>{
      const avail = availableFor(item);
      return `<option value="${item.id}">${escapeHtml(item.name)} (${item.category}) — ${avail} disp.</option>`;
    }).join('');
  }
  document.getElementById('travelQty').value = 1;
  document.getElementById('travelStatus').value = 'em_viagem';
  document.getElementById('travelObs').value = '';
  document.getElementById('deleteTravelBtn').style.display = 'none';
  updateTravelQtyHint();
  openModal('travelOverlay');
}
function openEditTravelItem(id){
  const t = travelItems.find(x=>x.id===id);
  if(!t) return;
  editingTravelId = id;
  document.getElementById('travelModalTitle').textContent = 'Editar item da viagem';
  const sel = document.getElementById('travelItemSelect');
  sel.innerHTML = inventory.map(item=>{
    const avail = availableFor(item) + (item.id===t.itemId ? t.qty : 0);
    return `<option value="${item.id}" ${item.id===t.itemId?'selected':''}>${escapeHtml(item.name)} (${item.category}) — ${avail} disp.</option>`;
  }).join('');
  document.getElementById('travelQty').value = t.qty;
  document.getElementById('travelStatus').value = t.status;
  document.getElementById('travelObs').value = t.obs || '';
  document.getElementById('deleteTravelBtn').style.display = 'block';
  updateTravelQtyHint();
  openModal('travelOverlay');
}
function updateTravelQtyHint(){
  const itemId = document.getElementById('travelItemSelect').value;
  const item = inventory.find(i=>i.id===itemId);
  const hint = document.getElementById('travelAvailHint');
  if(!item){ hint.textContent = ''; return; }
  let avail = availableFor(item);
  if(editingTravelId){
    const t = travelItems.find(x=>x.id===editingTravelId);
    if(t && t.itemId===item.id) avail += t.qty;
  }
  hint.textContent = `${avail} ${item.unit||'un'} disponível no galpão`;
}
async function saveTravelItem(){
  const itemId = document.getElementById('travelItemSelect').value;
  const item = inventory.find(i=>i.id===itemId);
  if(!item){ showToast('Selecione um item'); return; }
  const qty = parseInt(document.getElementById('travelQty').value) || 0;
  const status = document.getElementById('travelStatus').value;
  const obs = document.getElementById('travelObs').value.trim();
  if(qty <= 0){ showToast('Informe uma quantidade válida'); return; }

  let avail = availableFor(item);
  if(editingTravelId){
    const existing = travelItems.find(x=>x.id===editingTravelId);
    if(existing && existing.itemId===item.id) avail += existing.qty;
  }
  if(qty > avail){ showToast('Quantidade maior que o disponível ('+avail+').'); return; }

  if(editingTravelId){
    const t = travelItems.find(x=>x.id===editingTravelId);
    t.itemId = item.id; t.itemName = item.name; t.unit = item.unit; t.qty = qty; t.status = status; t.obs = obs;
  }else{
    travelItems.push({ id: uid(), itemId: item.id, itemName: item.name, unit: item.unit, qty, status, obs, createdAt: Date.now() });
  }
  await persistTravelItems();
  closeModal('travelOverlay');
  render();
  showToast('Item de viagem salvo!');
}
async function deleteTravelItem(){
  if(!editingTravelId) return;
  askConfirm('Remover este item da viagem? Ele volta a contar como disponível no galpão.', async ()=>{
    travelItems = travelItems.filter(x=>x.id!==editingTravelId);
    await persistTravelItems();
    closeModal('travelOverlay');
    render();
    showToast('Item removido da viagem.');
  });
}

function attachEventDetailToggles(){}

/* ---------- LEITOR DE CÓDIGO (QR / BARRAS) ---------- */
let scanStream = null;
let scanInterval = null;
let scanPaused = false;

function findItemByCode(code){
  const clean = (code||'').trim().toLowerCase();
  if(!clean) return null;
  return inventory.find(i => (i.code||'').trim().toLowerCase() === clean) || null;
}

async function openScanner(){
  document.getElementById('manualCodeInput').value = '';
  document.getElementById('scanResult').innerHTML = '';
  scanPaused = false;
  openModal('scanOverlay');

  if(!('BarcodeDetector' in window)){
    document.getElementById('scanHint').textContent = 'Seu navegador não suporta leitura automática pela câmera. Digite o código manualmente abaixo.';
    document.getElementById('scanCameraWrap').style.display = 'none';
    return;
  }
  document.getElementById('scanCameraWrap').style.display = 'block';
  document.getElementById('scanHint').textContent = 'Aponte a câmera para o QR code ou código de barras do item.';

  try{
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = document.getElementById('scanVideo');
    video.srcObject = scanStream;
    await video.play();

    const detector = new BarcodeDetector({ formats: ['qr_code','code_128','ean_13','ean_8','code_39','upc_a','upc_e'] });
    scanInterval = setInterval(async ()=>{
      if(scanPaused) return;
      try{
        const codes = await detector.detect(video);
        if(codes.length > 0){
          scanPaused = true;
          handleScannedCode(codes[0].rawValue);
        }
      }catch(err){ /* frame decode miss, ignore */ }
    }, 350);
  }catch(err){
    document.getElementById('scanHint').textContent = 'Não foi possível acessar a câmera. Digite o código manualmente abaixo.';
    document.getElementById('scanCameraWrap').style.display = 'none';
  }
}

function stopScanner(){
  if(scanInterval){ clearInterval(scanInterval); scanInterval = null; }
  if(scanStream){ scanStream.getTracks().forEach(t=>t.stop()); scanStream = null; }
  const video = document.getElementById('scanVideo');
  if(video) video.srcObject = null;
  scanPaused = false;
}

function closeScanner(){
  closeModal('scanOverlay');
}

function lookupManualCode(){
  const code = document.getElementById('manualCodeInput').value.trim();
  if(!code){ showToast('Digite um código'); return; }
  scanPaused = true;
  handleScannedCode(code);
}

function handleScannedCode(code){
  const item = findItemByCode(code);
  const resultEl = document.getElementById('scanResult');
  if(!item){
    resultEl.innerHTML = `<div class="empty" style="padding:14px 0">Nenhum item encontrado com o código <b>${escapeHtml(code)}</b>.</div>
      <button class="btn btn-block" onclick="resumeScanner()">Tentar de novo</button>`;
    return;
  }
  const avail = availableFor(item);
  resultEl.innerHTML = `
    <div class="card" style="border-color:var(--cyan); margin:0;">
      <div class="n" style="font-family:'Rajdhani',sans-serif; font-weight:700; font-size:16px;">${escapeHtml(item.name)}</div>
      <div class="u" style="margin-top:2px;">${avail} ${escapeHtml(item.unit||'un')} disponível de ${item.total}</div>
      <div style="display:flex; align-items:center; gap:8px; margin-top:12px;">
        <label style="margin:0; flex:1;">Quantidade</label>
        <input id="scanQty" type="number" min="1" value="1" style="width:70px; margin:0; text-align:center;">
      </div>
      <div style="display:flex; gap:8px; margin-top:12px;">
        <button class="btn btn-sm btn-block" style="color:var(--amber); border-color:var(--amber)" onclick="requireEdit(()=>quickReturn('${item.id}'))">📥 Repor</button>
        <button class="btn btn-sm btn-primary btn-block" onclick="requireEdit(()=>quickBaixa('${item.id}'))">📤 Dar baixa</button>
      </div>
      <button class="btn btn-sm btn-block" style="margin-top:8px;" onclick="resumeScanner()">Ler outro código</button>
    </div>`;
}

function resumeScanner(){
  document.getElementById('scanResult').innerHTML = '';
  document.getElementById('manualCodeInput').value = '';
  scanPaused = false;
}

async function quickBaixa(itemId){
  const item = inventory.find(i=>i.id===itemId);
  if(!item) return;
  const qty = parseInt(document.getElementById('scanQty').value) || 1;
  const avail = availableFor(item);
  if(qty > avail){ showToast('Quantidade maior que o disponível ('+avail+').'); return; }
  item.outQty = (item.outQty || 0) + qty;
  await saveInventory();
  showToast(`Baixa registrada: ${qty} ${item.unit||'un'} de ${item.name}`);
  render();
  handleScannedCode(item.code);
}
async function quickReturn(itemId){
  const item = inventory.find(i=>i.id===itemId);
  if(!item) return;
  const qty = parseInt(document.getElementById('scanQty').value) || 1;
  item.outQty = Math.max(0, (item.outQty || 0) - qty);
  await saveInventory();
  showToast(`Reposição registrada: ${qty} ${item.unit||'un'} de ${item.name}`);
  render();
  handleScannedCode(item.code);
}
function toggleEvent(id){
  document.getElementById('detail-'+id).classList.toggle('open');
}

function escapeHtml(s){
  return (s||'').replace(/[&<>"']/g, m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

/* ---------- TABS ---------- */
document.querySelectorAll('.tab-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{ currentTab = btn.dataset.tab; render(); });
});

/* ---------- ITEM MODAL ---------- */
function populateCategorySelect(){
  const sel = document.getElementById('itemCategory');
  sel.innerHTML = CATEGORIES.map(c=>`<option value="${c}">${c}</option>`).join('');
}
function toggleItemFields(){
  const isPainel = document.getElementById('itemCategory').value === 'Painel';
  document.getElementById('genericQtyFields').style.display = isPainel ? 'none' : 'grid';
  document.getElementById('painelFields').style.display = isPainel ? 'grid' : 'none';
  renderComputadorUnitFields();
}
function renderComputadorUnitFields(){
  const isComputador = document.getElementById('itemCategory').value === 'Computador';
  const wrap = document.getElementById('computadorUnitsFields');
  if(!isComputador){
    wrap.style.display = 'none';
    wrap.innerHTML = '';
    return;
  }
  wrap.style.display = 'block';
  const qty = parseInt(document.getElementById('itemTotal').value) || 0;

  let existingUnits = [];
  if(editingItemId){
    const item = inventory.find(i=>i.id===editingItemId);
    if(item && Array.isArray(item.units)) existingUnits = item.units;
  }

  if(qty === 0){
    wrap.innerHTML = `<div class="cat-head" style="margin-top:0">Unidades e técnico responsável</div><div class="empty" style="padding:10px 0">Defina a quantidade acima para gerar as unidades.</div>`;
    return;
  }

  const noTeamNote = team.length === 0
    ? `<div class="empty" style="padding:8px 0; font-size:12px;">Nenhum membro cadastrado ainda — adicione pessoas na aba Avisos → Equipe para poder associar técnico.</div>`
    : '';

  let rows = '';
  for(let i=0; i<qty; i++){
    const existing = existingUnits[i];
    const label = (existing && existing.label) ? existing.label : ('#' + (i+1));
    const teamOptions = team.map(t=>`<option value="${t.id}" ${existing && existing.assignedTo===t.id ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('');
    rows += `
      <div class="select-row" style="flex-wrap:wrap;">
        <input type="text" class="computador-unit-label" data-index="${i}" value="${escapeHtml(label)}" placeholder="Numeração / apelido" style="flex:1; margin:0; min-width:110px;">
        ${team.length>0 ? `
        <select class="computador-unit-select" data-index="${i}" style="flex:1.2; margin:0; min-width:140px;">
          <option value="">No galpão</option>
          ${teamOptions}
        </select>` : ''}
      </div>`;
  }
  wrap.innerHTML = `<div class="cat-head" style="margin-top:0">Unidades e técnico responsável</div>` + noTeamNote + rows;
}
function openNewItem(){
  editingItemId = null;
  document.getElementById('itemModalTitle').textContent = 'Novo item';
  document.getElementById('itemName').value = '';
  document.getElementById('itemTotal').value = '';
  document.getElementById('itemUnit').value = '';
  document.getElementById('itemMetragem').value = '';
  document.getElementById('itemCases').value = '';
  document.getElementById('itemObs').value = '';
  document.getElementById('itemCode').value = '';
  populateCategorySelect();
  toggleItemFields();
  document.getElementById('deleteItemBtn').style.display = 'none';
  openModal('itemOverlay');
}
function openEditItem(id){
  const item = inventory.find(i=>i.id===id);
  if(!item) return;
  editingItemId = id;
  document.getElementById('itemModalTitle').textContent = 'Editar item';
  populateCategorySelect();
  document.getElementById('itemName').value = item.name;
  document.getElementById('itemCategory').value = item.category;
  document.getElementById('itemObs').value = item.obs || '';
  document.getElementById('itemCode').value = item.code || '';
  if(item.category === 'Painel'){
    document.getElementById('itemMetragem').value = item.total;
    document.getElementById('itemCases').value = item.cases || 0;
  }else{
    document.getElementById('itemTotal').value = item.total;
    document.getElementById('itemUnit').value = item.unit||'';
  }
  toggleItemFields();
  document.getElementById('deleteItemBtn').style.display = 'block';
  openModal('itemOverlay');
}
async function saveItem(){
  const name = document.getElementById('itemName').value.trim();
  const category = document.getElementById('itemCategory').value;
  const obs = document.getElementById('itemObs').value.trim();
  const code = document.getElementById('itemCode').value.trim();
  if(!name){ showToast('Digite o nome do item'); return; }

  if(code){
    const dup = inventory.find(i=>i.code && i.code===code && i.id!==editingItemId);
    if(dup){ showToast('Esse código já está em uso por "'+dup.name+'"'); return; }
  }

  let total, unit, cases;
  if(category === 'Painel'){
    total = parseFloat(document.getElementById('itemMetragem').value) || 0;
    unit = 'm²';
    cases = parseInt(document.getElementById('itemCases').value) || 0;
  }else{
    total = parseInt(document.getElementById('itemTotal').value) || 0;
    unit = document.getElementById('itemUnit').value.trim() || 'un';
    cases = undefined;
  }

  let savedItem;
  if(editingItemId){
    const item = inventory.find(i=>i.id===editingItemId);
    item.name = name; item.category = category; item.total = total; item.unit = unit; item.obs = obs; item.code = code;
    if(cases !== undefined) item.cases = cases; else delete item.cases;
    savedItem = item;
  }else{
    const newItem = { id: uid(), name, category, total, unit, obs, code, outQty: 0 };
    if(cases !== undefined) newItem.cases = cases;
    inventory.push(newItem);
    savedItem = newItem;
  }

  if(category === 'Computador'){
    const existingUnits = (savedItem.units && Array.isArray(savedItem.units)) ? savedItem.units : [];
    const labelInputs = document.querySelectorAll('.computador-unit-label');
    if(labelInputs.length > 0){
      const newUnits = [];
      labelInputs.forEach((labelInput)=>{
        const idx = parseInt(labelInput.dataset.index);
        const existing = existingUnits[idx];
        const sel = document.querySelector(`.computador-unit-select[data-index="${idx}"]`);
        const memberId = sel ? sel.value : (existing ? existing.assignedTo : '');
        const label = labelInput.value.trim() || ('#' + (idx+1));
        newUnits.push({
          id: existing ? existing.id : uid(),
          label,
          status: memberId ? 'com_tecnico' : 'no_galpao',
          assignedTo: memberId || null,
          obs: (existing && existing.obs) || ''
        });
      });
      savedItem.units = newUnits;
      savedItem.total = newUnits.length;
    }else{
      syncUnits(savedItem);
    }
  }

  await saveInventory();
  closeModal('itemOverlay');
  render();
  showToast('Item salvo!');
}
async function deleteItem(){
  if(!editingItemId) return;
  askConfirm('Excluir este item do estoque?', async ()=>{
    inventory = inventory.filter(i=>i.id!==editingItemId);
    await saveInventory();
    closeModal('itemOverlay');
    render();
    showToast('Item excluído.');
  });
}

/* ---------- EVENT MODAL ---------- */
function openNewEvent(){
  editingEventId = null;
  document.getElementById('eventModalTitle').textContent = 'Novo evento';
  document.getElementById('eventSaveBtn').textContent = 'Criar lista de separação';
  document.getElementById('eventName').value = '';
  const todayStr = new Date().toISOString().slice(0,10);
  document.getElementById('eventDataSaida').value = todayStr;
  document.getElementById('eventDataRetorno').value = '';
  document.getElementById('eventMetragem').value = '';
  document.getElementById('eventObs').value = '';

  buildEventTeamPicker(null);
  buildEventItemPicker(null);
  openModal('eventOverlay');
}

function openEditEvent(id){
  const e = events.find(x=>x.id===id);
  if(!e) return;
  editingEventId = id;
  document.getElementById('eventModalTitle').textContent = 'Editar evento';
  document.getElementById('eventSaveBtn').textContent = 'Salvar alterações';
  document.getElementById('eventName').value = e.name;
  document.getElementById('eventDataSaida').value = e.dataSaida || '';
  document.getElementById('eventDataRetorno').value = e.dataRetorno || '';
  document.getElementById('eventMetragem').value = e.metragem || '';
  document.getElementById('eventObs').value = e.obs || '';

  buildEventTeamPicker(e);
  buildEventItemPicker(e);
  openModal('eventOverlay');
}

function buildEventTeamPicker(existingEvent){
  const teamPicker = document.getElementById('eventTeamPicker');
  if(team.length===0){
    teamPicker.innerHTML = '';
    return;
  }
  const selectedIds = existingEvent && existingEvent.team ? existingEvent.team.map(p=>p.memberId) : [];
  teamPicker.innerHTML = `<div class="cat-head" style="margin-top:0">Equipe do evento</div>` +
    team.map(p=>`
      <div class="select-row">
        <label style="flex:1"><input type="checkbox" value="${p.id}" class="event-team-checkbox" style="width:auto; margin-right:8px;" ${selectedIds.includes(p.id)?'checked':''}>${escapeHtml(p.name)}${p.role ? ' <small style="color:var(--muted)">('+escapeHtml(p.role)+')</small>' : ''}</label>
      </div>`).join('');
}

function buildEventItemPicker(existingEvent){
  const picker = document.getElementById('eventItemPicker');
  if(inventory.length===0){
    picker.innerHTML = '<div class="empty">Cadastre itens no estoque primeiro.</div>';
    return;
  }
  const existingItems = existingEvent ? existingEvent.items : [];
  let html = '';
  CATEGORIES.forEach(cat=>{
    const items = inventory.filter(i=>i.category===cat);
    if(items.length===0) return;
    html += `<div class="cat-head">${cat}</div>`;
    items.forEach(item=>{
      const existing = existingItems.find(it=>it.itemId===item.id);
      let avail = availableFor(item);
      if(existing) avail += existing.qty;
      const isProc = item.category === 'Processadoras';
      html += `
        <div class="select-row" style="${isProc ? 'flex-wrap:wrap;' : ''}">
          <label>${escapeHtml(item.name)}<div class="avail">${avail} ${item.unit||'un'} disponível</div></label>
          <input type="number" min="0" max="${avail}" placeholder="0" value="${existing ? existing.qty : ''}" data-item-id="${item.id}" class="event-qty-input">
          ${isProc ? `<input type="text" placeholder="Nº de série" value="${existing && existing.serial ? escapeHtml(existing.serial) : ''}" data-item-id="${item.id}" class="event-serial-input" style="width:100%; margin-top:6px;">` : ''}
        </div>`;
    });
  });
  picker.innerHTML = html;
}
async function registerNewEvent(){
  const name = document.getElementById('eventName').value.trim();
  const dataSaida = document.getElementById('eventDataSaida').value;
  const dataRetorno = document.getElementById('eventDataRetorno').value;
  const metragem = document.getElementById('eventMetragem').value.trim();
  const obs = document.getElementById('eventObs').value.trim();
  if(!name){ showToast('Digite o nome do evento'); return; }
  if(!dataSaida){ showToast('Escolha a data de saída'); return; }
  if(dataRetorno && dataRetorno < dataSaida){ showToast('A data de retorno não pode ser antes da saída'); return; }

  const inputs = document.querySelectorAll('.event-qty-input');
  const chosen = [];
  inputs.forEach(inp=>{
    const qty = parseInt(inp.value) || 0;
    if(qty > 0){
      const item = inventory.find(i=>i.id===inp.dataset.itemId);
      const serialInput = document.querySelector(`.event-serial-input[data-item-id="${item.id}"]`);
      const serial = serialInput ? serialInput.value.trim() : '';
      chosen.push({ itemId: item.id, name: item.name, category: item.category, qty, unit: item.unit, serial });
    }
  });
  if(chosen.length===0){ showToast('Selecione ao menos 1 item'); return; }

  const teamChecks = document.querySelectorAll('.event-team-checkbox:checked');
  const chosenTeam = Array.from(teamChecks).map(cb=>{
    const p = team.find(t=>t.id===cb.value);
    return p ? { memberId: p.id, name: p.name, role: p.role||'' } : null;
  }).filter(Boolean);

  if(editingEventId){
    const e = events.find(x=>x.id===editingEventId);
    if(e){
      e.name = name; e.dataSaida = dataSaida; e.dataRetorno = dataRetorno;
      e.metragem = metragem; e.obs = obs; e.items = chosen; e.team = chosenTeam;
    }
    await saveEvents();
    closeModal('eventOverlay');
    render();
    showToast('Evento atualizado!');
  }else{
    events.push({
      id: uid(), name, dataSaida, dataRetorno, metragem, obs,
      separated: false, returned: false,
      items: chosen, team: chosenTeam, createdAt: Date.now()
    });
    await saveEvents();
    closeModal('eventOverlay');
    currentTab = 'eventos';
    render();
    showToast('Lista de separação criada!');
  }
}
async function returnEvent(id){
  const e = events.find(e=>e.id===id);
  if(!e) return;
  askConfirm('Confirmar que o material de "'+e.name+'" retornou ao galpão?', async ()=>{
    e.returned = true;
    e.returnedAt = Date.now();
    await saveEvents();
    render();
    showToast('Material marcado como retornado.');
  });
}
async function markSeparated(id){
  const e = events.find(e=>e.id===id);
  if(!e) return;
  e.separated = true;
  await saveEvents();
  render();
  showToast('Material marcado como separado.');
}
async function deleteEvent(id){
  askConfirm('Excluir este evento e sua lista?', async ()=>{
    events = events.filter(e=>e.id!==id);
    await saveEvents();
    render();
    showToast('Evento excluído.');
  });
}

/* ---------- AVISOS ---------- */
function openNewNotice(){
  document.getElementById('noticeAuthor').value = '';
  document.getElementById('noticeText').value = '';
  openModal('noticeOverlay');
}
async function saveNotice(){
  const author = document.getElementById('noticeAuthor').value.trim();
  const text = document.getElementById('noticeText').value.trim();
  if(!text){ showToast('Escreva a mensagem do aviso'); return; }
  notices.push({ id: uid(), author, text, createdAt: Date.now() });
  await saveNotices();
  closeModal('noticeOverlay');
  render();
  showToast('Aviso publicado!');
}
async function deleteNotice(id){
  askConfirm('Excluir este aviso?', async ()=>{
    notices = notices.filter(n=>n.id!==id);
    await saveNotices();
    render();
    showToast('Aviso excluído.');
  });
}

function copyList(id){
  const e = events.find(e=>e.id===id);
  if(!e) return;
  const saidaStr = e.dataSaida ? new Date(e.dataSaida+'T00:00:00').toLocaleDateString('pt-BR') : '—';
  const retornoStr = e.dataRetorno ? new Date(e.dataRetorno+'T00:00:00').toLocaleDateString('pt-BR') : '—';
  let text = `LISTA DE SEPARAÇÃO — ${e.name}\nSaída: ${saidaStr}\nRetorno: ${retornoStr}`;
  if(e.metragem) text += `\nMetragem: ${e.metragem}`;
  if(e.obs) text += `\nObservações: ${e.obs}`;
  if(e.team && e.team.length>0) text += `\nEquipe: ${e.team.map(p=>p.name).join(', ')}`;
  text += `\n\n`;
  e.items.forEach(it=>{ text += `[ ] ${it.name} — ${it.qty} ${it.unit||'un'} (${it.category}${it.serial ? ' · Nº '+it.serial : ''})\n`; });
  navigator.clipboard.writeText(text).then(()=>showToast('Lista copiada! Cole no WhatsApp.'))
    .catch(()=>showToast('Não foi possível copiar. Copie manualmente.'));
}

function printEventList(id){
  const e = events.find(e=>e.id===id);
  if(!e) return;

  const saidaStr = e.dataSaida ? new Date(e.dataSaida+'T00:00:00').toLocaleDateString('pt-BR') : '—';
  const retornoStr = e.dataRetorno ? new Date(e.dataRetorno+'T00:00:00').toLocaleDateString('pt-BR') : '—';

  const rows = e.items.map(it=>`
    <tr>
      <td class="chk"><span class="box"></span></td>
      <td>${escapeHtml(it.name)}</td>
      <td>${escapeHtml(it.category)}${it.serial ? ' · Nº '+escapeHtml(it.serial) : ''}</td>
      <td class="num">${it.qty} ${escapeHtml(it.unit||'un')}</td>
    </tr>`).join('');

  const printHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Lista de Separação — ${escapeHtml(e.name)}</title>
<style>
  * { box-sizing: border-box; }
  body{ font-family: Arial, Helvetica, sans-serif; color:#111; padding:28px; max-width:800px; margin:0 auto; }
  h1{ font-size:20px; margin:0 0 2px; }
  .sub{ color:#666; font-size:12px; margin-bottom:20px; }
  .meta{ font-size:13px; margin:4px 0; }
  .meta b{ display:inline-block; width:90px; }
  .obs{ margin-top:12px; padding:10px 12px; background:#f6f6f6; border-left:3px solid #e8a33d; font-size:13px; }
  table{ width:100%; border-collapse:collapse; margin-top:20px; }
  th, td{ padding:9px 8px; border-bottom:1px solid #ddd; font-size:13px; text-align:left; vertical-align:middle; }
  th{ background:#f0f0f0; font-size:11.5px; text-transform:uppercase; letter-spacing:.03em; color:#555; }
  td.num{ text-align:right; white-space:nowrap; }
  td.chk{ width:26px; }
  .box{ display:inline-block; width:14px; height:14px; border:1.5px solid #333; }
  .footer{ margin-top:24px; font-size:10.5px; color:#999; }
  @media print{
    body{ padding:10mm; }
    @page{ margin: 14mm; }
  }
</style>
</head>
<body>
  <h1>G LED — Lista de Separação</h1>
  <div class="sub">Documento gerado em ${new Date().toLocaleDateString('pt-BR')}</div>

  <div class="meta"><b>Evento:</b> ${escapeHtml(e.name)}</div>
  <div class="meta"><b>Saída:</b> ${saidaStr}</div>
  <div class="meta"><b>Retorno:</b> ${retornoStr}</div>
  ${e.metragem ? `<div class="meta"><b>Metragem:</b> ${escapeHtml(String(e.metragem))}</div>` : ''}
  ${e.team && e.team.length>0 ? `<div class="meta"><b>Equipe:</b> ${escapeHtml(e.team.map(p=>p.name).join(', '))}</div>` : ''}
  ${e.obs ? `<div class="obs">${escapeHtml(e.obs)}</div>` : ''}

  <table>
    <thead>
      <tr><th></th><th>Item</th><th>Categoria</th><th style="text-align:right">Quantidade</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  <div class="footer">Sistema de controle de estoque G LED</div>
</body>
</html>`;

  const win = window.open('', '_blank');
  if(!win){
    showToast('O navegador bloqueou a janela. Permita pop-ups para este site e tente de novo.');
    return;
  }
  win.document.open();
  win.document.write(printHtml);
  win.document.close();
  win.focus();
  win.onload = () => win.print();
  setTimeout(()=>{ try{ win.print(); }catch(err){} }, 400);
}

/* ---------- MODAL HELPERS ---------- */
function openModal(id){ document.getElementById(id).classList.add('open'); }
function closeModal(id){
  document.getElementById(id).classList.remove('open');
  if(id === 'scanOverlay') stopScanner();
}
document.querySelectorAll('.overlay').forEach(ov=>{
  ov.addEventListener('click', (e)=>{ if(e.target === ov) closeModal(ov.id); });
});

/* ---------- DETECÇÃO DE NAVEGADOR EMBUTIDO (WhatsApp, Instagram, Facebook) ---------- */
function detectInAppBrowser(){
  const ua = navigator.userAgent || '';
  const isInApp = /WhatsApp|FBAN|FBAV|Instagram|Line\//i.test(ua);
  if(!isInApp) return;

  document.getElementById('inAppWarning').style.display = 'block';

  const isAndroid = /Android/i.test(ua);
  if(isAndroid){
    // Tentativa automática (best-effort) de reabrir no Chrome no Android.
    // Em iOS não existe forma confiável de forçar isso — o Safari só abre manualmente.
    try{
      const url = window.location.href.replace(/^https?:\/\//,'');
      const intentUrl = `intent://${url}#Intent;scheme=https;package=com.android.chrome;end`;
      setTimeout(()=>{ window.location.href = intentUrl; }, 600);
    }catch(err){ /* silencioso: fica só o aviso visual */ }
  }
}
detectInAppBrowser();

loadData();

/* ---------- EXPOSIÇÃO GLOBAL ----------
   Necessário porque este arquivo agora é um módulo ES (import/export),
   e os atributos onclick="" do HTML resolvem identificadores no escopo
   global (window), não no escopo do módulo. Sem isso, nenhum botão
   funcionaria. Lista gerada automaticamente a partir de todos os
   onclick/onchange/oninput usados no HTML e no próprio script. */
window.addVehicleEquip = addVehicleEquip;
window.changeMonth = changeMonth;
window.closeModal = closeModal;
window.closeScanner = closeScanner;
window.copyList = copyList;
window.createEventFromDay = createEventFromDay;
window.deleteDayNote = deleteDayNote;
window.deleteEvent = deleteEvent;
window.deleteItem = deleteItem;
window.deleteMaintenance = deleteMaintenance;
window.deleteMember = deleteMember;
window.deleteNotice = deleteNotice;
window.deleteTravelItem = deleteTravelItem;
window.deleteVehicle = deleteVehicle;
window.lookupManualCode = lookupManualCode;
window.markSeparated = markSeparated;
window.openDay = openDay;
window.openEditEvent = openEditEvent;
window.openEditItem = openEditItem;
window.openEditMember = openEditMember;
window.openEditTravelItem = openEditTravelItem;
window.openEditVehicle = openEditVehicle;
window.openNewEvent = openNewEvent;
window.openNewItem = openNewItem;
window.openNewMaintenance = openNewMaintenance;
window.openNewMember = openNewMember;
window.openNewNotice = openNewNotice;
window.openNewTravelItem = openNewTravelItem;
window.openNewVehicle = openNewVehicle;
window.openScanner = openScanner;
window.openUnitDetail = openUnitDetail;
window.openUnitsModal = openUnitsModal;
window.openVehicleEquipModal = openVehicleEquipModal;
window.printEventList = printEventList;
window.quickBaixa = quickBaixa;
window.quickReturn = quickReturn;
window.registerNewEvent = registerNewEvent;
window.removeVehicleEquip = removeVehicleEquip;
window.renderComputadorUnitFields = renderComputadorUnitFields;
window.renderUnitsModal = renderUnitsModal;
window.requireEdit = requireEdit;
window.resolveConfirm = resolveConfirm;
window.resumeScanner = resumeScanner;
window.returnEvent = returnEvent;
window.returnFromMaintenance = returnFromMaintenance;
window.saveDayNote = saveDayNote;
window.saveItem = saveItem;
window.saveMaintenance = saveMaintenance;
window.saveMember = saveMember;
window.saveNotice = saveNotice;
window.saveTravelItem = saveTravelItem;
window.saveUnitDetail = saveUnitDetail;
window.saveVehicle = saveVehicle;
window.submitAuth = submitAuth;
window.toggleEvent = toggleEvent;
window.toggleItemFields = toggleItemFields;
window.toggleVehicleEquipCustom = toggleVehicleEquipCustom;
window.toggleVehicleStatus = toggleVehicleStatus;
window.updateMaintQtyHint = updateMaintQtyHint;
window.updateTravelQtyHint = updateTravelQtyHint;
