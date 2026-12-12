'use strict';

/* =========================================================
   Mis Finanzas — PWA de finanzas personales
   Todos los datos se guardan en este dispositivo (localStorage).
   ========================================================= */

const APP_VERSION = '1.0.0';
const STORE_KEY = 'misFinanzas.v1';

const CURRENCIES = [
  ['MXN', 'Peso mexicano'], ['USD', 'Dólar estadounidense'], ['COP', 'Peso colombiano'],
  ['ARS', 'Peso argentino'], ['CLP', 'Peso chileno'], ['PEN', 'Sol peruano'],
  ['GTQ', 'Quetzal'], ['DOP', 'Peso dominicano'], ['CRC', 'Colón costarricense'],
  ['HNL', 'Lempira'], ['NIO', 'Córdoba'], ['PYG', 'Guaraní'], ['UYU', 'Peso uruguayo'],
  ['BOB', 'Boliviano'], ['VES', 'Bolívar'], ['EUR', 'Euro'],
];

const ACCOUNT_TYPES = {
  efectivo: { label: 'Efectivo', icon: '💵' },
  debito: { label: 'Débito / nómina', icon: '🏦' },
  credito: { label: 'Tarjeta de crédito', icon: '💳' },
  ahorro: { label: 'Ahorro / inversión', icon: '🐷' },
};

const TITLES = {
  inicio: 'Inicio', movimientos: 'Movimientos', presupuesto: 'Presupuesto',
  cuentas: 'Cuentas', ajustes: 'Ajustes',
};

/* ---------------- Datos ---------------- */

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function defaultState() {
  const c = (icon, name, type) => ({ id: uid(), icon, name, type, budget: 0 });
  return {
    version: 1,
    settings: { currency: 'MXN', lastBackup: null, lastAccountId: null },
    accounts: [
      { id: uid(), name: 'Efectivo', type: 'efectivo', initial: 0, limit: 0 },
      { id: uid(), name: 'Cuenta de débito', type: 'debito', initial: 0, limit: 0 },
    ],
    categories: [
      c('🍔', 'Comida', 'gasto'), c('🛒', 'Súper', 'gasto'), c('🚗', 'Transporte', 'gasto'),
      c('🏠', 'Vivienda', 'gasto'), c('💡', 'Servicios', 'gasto'), c('📱', 'Suscripciones', 'gasto'),
      c('💊', 'Salud', 'gasto'), c('🎉', 'Diversión', 'gasto'), c('👕', 'Ropa', 'gasto'),
      c('📚', 'Educación', 'gasto'), c('🎁', 'Regalos', 'gasto'), c('📦', 'Otros', 'gasto'),
      c('💼', 'Sueldo', 'ingreso'), c('💻', 'Extra / freelance', 'ingreso'),
      c('📈', 'Rendimientos', 'ingreso'), c('💰', 'Otros ingresos', 'ingreso'),
    ],
    txs: [],
  };
}

function normalize(s) {
  const d = defaultState();
  return {
    version: 1,
    settings: { ...d.settings, ...(s.settings || {}) },
    accounts: Array.isArray(s.accounts) ? s.accounts : [],
    categories: Array.isArray(s.categories) ? s.categories : [],
    txs: Array.isArray(s.txs) ? s.txs : [],
  };
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (e) {
    console.error('No se pudieron leer los datos', e);
  }
  return null;
}

let state = load();
if (!state) { state = defaultState(); save(); }

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    alert('No se pudo guardar. ¿Queda espacio en el dispositivo?');
  }
}

const ui = { tab: 'inicio', month: monthOf(todayISO()), filter: 'todos', query: '' };

/* ---------------- Utilidades ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayISO() { return isoDate(new Date()); }
function monthOf(iso) { return iso.slice(0, 7); }
function shiftMonth(m, delta) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function monthLabel(m) {
  const [y, mo] = m.split('-').map(Number);
  return cap(new Date(y, mo - 1, 1).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }));
}
function monthName(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString('es-MX', { month: 'long' });
}
function dayLabel(iso) {
  if (iso === todayISO()) return 'Hoy';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (iso === isoDate(y)) return 'Ayer';
  const [yy, mm, dd] = iso.split('-').map(Number);
  return cap(new Date(yy, mm - 1, dd).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'short' }));
}
function daysInMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo, 0).getDate();
}

const round2 = n => Math.round(n * 100) / 100;

let fmt = null, fmtCur = null;
function money(n) {
  const cur = state.settings.currency;
  if (!fmt || fmtCur !== cur) {
    fmtCur = cur;
    fmt = {
      int: new Intl.NumberFormat('es-MX', { style: 'currency', currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 0 }),
      dec: new Intl.NumberFormat('es-MX', { style: 'currency', currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    };
  }
  const v = round2(n);
  return (Number.isInteger(v) ? fmt.int : fmt.dec).format(v);
}
function signed(n) {
  const v = round2(n);
  if (v > 0) return '+' + money(v);
  if (v < 0) return '−' + money(-v);
  return money(0);
}
function currencySymbol() {
  const parts = new Intl.NumberFormat('es-MX', { style: 'currency', currency: state.settings.currency }).formatToParts(0);
  return (parts.find(p => p.type === 'currency') || {}).value || '$';
}

/** Acepta "1,234.50", "1234,5", "$ 1 200" … */
function parseAmount(input) {
  const s = String(input).replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  const dec = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  const after = dec >= 0 ? s.length - dec - 1 : 0;
  if (dec >= 0 && after > 0 && after <= 2) {
    return Number(s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1));
  }
  return Number(s.replace(/[.,]/g, ''));
}
function amountForInput(n) {
  if (n === '' || n == null) return '';
  return String(round2(n));
}

const cat = id => state.categories.find(c => c.id === id);
const acc = id => state.accounts.find(a => a.id === id);
const accName = id => acc(id)?.name || 'Cuenta eliminada';

function sortTxs(list) {
  return list.sort((a, b) => (b.date.localeCompare(a.date)) || ((b.createdAt || 0) - (a.createdAt || 0)));
}
function txsInMonth(m) { return state.txs.filter(t => t.date.startsWith(m)); }

function monthTotals(m) {
  let inc = 0, exp = 0;
  for (const t of txsInMonth(m)) {
    if (t.type === 'ingreso') inc += t.amount;
    else if (t.type === 'gasto') exp += t.amount;
  }
  return { inc: round2(inc), exp: round2(exp), bal: round2(inc - exp) };
}

function spendByCategory(m) {
  const map = new Map();
  for (const t of txsInMonth(m)) {
    if (t.type === 'gasto') map.set(t.categoryId, (map.get(t.categoryId) || 0) + t.amount);
  }
  return map;
}

function accountBalance(id) {
  const a = acc(id);
  let b = a ? Number(a.initial) || 0 : 0;
  for (const t of state.txs) {
    if (t.type === 'ingreso' && t.accountId === id) b += t.amount;
    else if (t.type === 'gasto' && t.accountId === id) b -= t.amount;
    else if (t.type === 'transferencia') {
      if (t.accountId === id) b -= t.amount;
      if (t.toAccountId === id) b += t.amount;
    }
  }
  return round2(b);
}

function budgetStatus(spent, budget) {
  const pct = budget > 0 ? spent / budget : 0;
  if (pct > 1) return { cls: 'critical', icon: '✕', text: 'Excedido' };
  if (pct >= 0.8) return { cls: 'warning', icon: '!', text: 'Cerca del límite' };
  return { cls: 'good', icon: '✓', text: 'Vas bien' };
}

/* ---------------- Vistas ---------------- */

function txItem(t) {
  let icon, title, sub, amt, cls;
  if (t.type === 'transferencia') {
    icon = '🔁'; title = 'Transferencia';
    sub = `${accName(t.accountId)} → ${accName(t.toAccountId)}`;
    amt = money(t.amount); cls = '';
  } else {
    const c = cat(t.categoryId);
    icon = c?.icon || '❔'; title = c?.name || 'Sin categoría';
    sub = accName(t.accountId);
    amt = t.type === 'ingreso' ? '+' + money(t.amount) : '−' + money(t.amount);
    cls = t.type === 'ingreso' ? 'pos' : '';
  }
  if (t.note) sub = `${t.note} · ${sub}`;
  return `<button type="button" class="tx" data-action="edit-tx" data-id="${esc(t.id)}">
    <span class="tx-icon" aria-hidden="true">${esc(icon)}</span>
    <span class="tx-main"><span class="tx-title">${esc(title)}</span><span class="tx-sub">${esc(sub)}</span></span>
    <span class="tx-amt ${cls}">${esc(amt)}</span>
  </button>`;
}

function viewInicio() {
  const m = ui.month;
  const { inc, exp, bal } = monthTotals(m);
  const total = round2(state.accounts.reduce((s, a) => s + accountBalance(a.id), 0));
  let html = '';

  if (state.txs.length === 0) {
    html += `<div class="banner"><span class="e">👋</span><div>
      <strong>¡Bienvenido!</strong> Empieza poniendo el saldo actual de tus cuentas y luego registra tus gastos con el botón <b>+</b>.
      <div><button type="button" data-action="tab" data-tab="cuentas">Configurar mis cuentas →</button></div></div></div>`;
  } else {
    const last = state.settings.lastBackup ? new Date(state.settings.lastBackup) : null;
    const stale = !last || (Date.now() - last.getTime()) > 30 * 864e5;
    if (stale && state.txs.length >= 15) {
      html += `<div class="banner"><span class="e">💾</span><div>
        Tus datos viven solo en este iPhone. ${last ? 'Tu último respaldo tiene más de un mes.' : 'Aún no has hecho un respaldo.'}
        <div><button type="button" data-action="export-json">Hacer respaldo ahora →</button></div></div></div>`;
    }
  }

  html += `<div class="card hero">
    <div class="label">Balance de ${esc(monthName(m))}</div>
    <div class="big ${bal < 0 ? 'neg' : ''}">${esc(signed(bal))}</div>
    <div class="sub">Ingresos menos gastos del mes</div>
  </div>
  <div class="tiles">
    <div class="card tile"><div class="label">↓ Ingresos</div><div class="value pos">${esc(money(inc))}</div></div>
    <div class="card tile"><div class="label">↑ Gastos</div><div class="value">${esc(money(exp))}</div></div>
  </div>
  <button type="button" class="card tile" data-action="tab" data-tab="cuentas">
    <div class="label">Total en todas tus cuentas</div>
    <div class="value ${total < 0 ? 'neg' : ''}">${esc(money(total))}</div>
  </button>`;

  // Presupuesto del mes (resumen)
  const budgeted = state.categories.filter(c => c.type === 'gasto' && c.budget > 0);
  if (budgeted.length) {
    const spendMap = spendByCategory(m);
    const totalBudget = budgeted.reduce((s, c) => s + c.budget, 0);
    const spent = round2(budgeted.reduce((s, c) => s + (spendMap.get(c.id) || 0), 0));
    const st = budgetStatus(spent, totalBudget);
    const left = round2(totalBudget - spent);
    html += `<button type="button" class="card" data-action="tab" data-tab="presupuesto">
      <div class="card-title"><span>Presupuesto del mes</span><span class="muted num">${esc(money(spent))} de ${esc(money(totalBudget))}</span></div>
      <div class="track"><div class="fill ${st.cls}" style="width:${Math.min(100, spent / totalBudget * 100).toFixed(1)}%"></div></div>
      <div class="budget-meta"><span class="status ${st.cls}"><i>${st.icon}</i> ${st.text}</span>
      <span class="num">${left >= 0 ? 'Te quedan ' + esc(money(left)) : 'Te pasaste por ' + esc(money(-left))}</span></div>
    </button>`;
  }

  // Gastos por categoría
  const spend = [...spendByCategory(m)].sort((a, b) => b[1] - a[1]);
  if (spend.length) {
    const top = spend.slice(0, 6);
    const rest = spend.slice(6).reduce((s, [, v]) => s + v, 0);
    const rows = top.map(([id, v]) => {
      const c = cat(id);
      return { label: `${c?.icon || '❔'} ${c?.name || 'Sin categoría'}`, v };
    });
    if (rest > 0) rows.push({ label: '➕ Otras categorías', v: rest });
    const max = Math.max(...rows.map(r => r.v));
    html += `<div class="card">
      <div class="card-title"><span>Gastos por categoría</span><span class="muted">${esc(monthLabel(m))}</span></div>
      <div class="bars">${rows.map(r => {
        const pct = exp > 0 ? Math.round(r.v / exp * 100) : 0;
        return `<div title="${esc(r.label)}: ${esc(money(r.v))} (${pct}% del gasto)">
          <div class="bar-top"><span class="name">${esc(r.label)}</span><span class="val">${esc(money(r.v))}<small>${pct}%</small></span></div>
          <div class="track"><div class="fill" style="width:${(r.v / max * 100).toFixed(1)}%"></div></div>
        </div>`;
      }).join('')}</div>
    </div>`;
  }

  // Últimos movimientos
  const recent = sortTxs(txsInMonth(m)).slice(0, 5);
  html += `<div class="section-title">Últimos movimientos</div>`;
  if (recent.length) {
    html += `<div class="card list-card">${recent.map(txItem).join('')}</div>`;
    html += `<button type="button" class="btn" data-action="tab" data-tab="movimientos">Ver todos</button>`;
  } else {
    html += `<div class="card empty"><div class="e">🧾</div><strong>Sin movimientos en ${esc(monthName(m))}</strong>Toca <b>+</b> para registrar uno.</div>`;
  }
  return html;
}

function viewMovimientos() {
  const filters = [['todos', 'Todos'], ['gasto', 'Gastos'], ['ingreso', 'Ingresos'], ['transferencia', 'Transferencias']];
  return `<div class="search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
      <input type="search" id="q" placeholder="Buscar por nota, categoría o cuenta" value="${esc(ui.query)}" autocomplete="off" enterkeyhint="search" aria-label="Buscar movimientos">
    </div>
    <div class="pills" role="group" aria-label="Filtrar">${filters.map(([k, l]) =>
      `<button type="button" class="pill" data-action="filter" data-filter="${k}" aria-pressed="${ui.filter === k}">${l}</button>`).join('')}
    </div>
    <div id="txList">${txListHTML()}</div>`;
}

function txListHTML() {
  const q = ui.query.trim().toLowerCase();
  let list = txsInMonth(ui.month);
  if (ui.filter !== 'todos') list = list.filter(t => t.type === ui.filter);
  if (q) {
    list = list.filter(t => {
      const hay = [t.note, cat(t.categoryId)?.name, accName(t.accountId), t.toAccountId ? accName(t.toAccountId) : '', String(t.amount)]
        .join(' ').toLowerCase();
      return hay.includes(q);
    });
  }
  if (!list.length) {
    return `<div class="card empty" style="margin-top:12px"><div class="e">🔍</div><strong>No hay movimientos</strong>${q || ui.filter !== 'todos' ? 'Prueba con otro filtro.' : 'Toca <b>+</b> para registrar uno.'}</div>`;
  }
  sortTxs(list);
  const groups = new Map();
  for (const t of list) {
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }
  let inc = 0, exp = 0;
  let html = '';
  for (const [date, items] of groups) {
    let net = 0;
    for (const t of items) {
      if (t.type === 'ingreso') { net += t.amount; inc += t.amount; }
      else if (t.type === 'gasto') { net -= t.amount; exp += t.amount; }
    }
    html += `<div class="day-head"><span>${esc(dayLabel(date))}</span><span class="num">${net ? esc(signed(net)) : ''}</span></div>
      <div class="card list-card">${items.map(txItem).join('')}</div>`;
  }
  html += `<div class="month-sum"><span>${list.length} movimiento${list.length === 1 ? '' : 's'}</span>
    <span class="num">+${esc(money(inc))} · −${esc(money(exp))}</span></div>`;
  return html;
}

function viewPresupuesto() {
  const m = ui.month;
  const spendMap = spendByCategory(m);
  const expenseCats = state.categories.filter(c => c.type === 'gasto');
  const withBudget = expenseCats.filter(c => c.budget > 0)
    .sort((a, b) => (spendMap.get(b.id) || 0) / b.budget - (spendMap.get(a.id) || 0) / a.budget);
  const without = expenseCats.filter(c => !(c.budget > 0));
  let html = '';

  if (withBudget.length) {
    const totalBudget = withBudget.reduce((s, c) => s + c.budget, 0);
    const spent = round2(withBudget.reduce((s, c) => s + (spendMap.get(c.id) || 0), 0));
    const left = round2(totalBudget - spent);
    let perDay = '';
    const today = todayISO();
    if (monthOf(today) === m) {
      const remainingDays = daysInMonth(m) - Number(today.slice(8)) + 1;
      perDay = left > 0
        ? `Quedan ${remainingDays} día${remainingDays === 1 ? '' : 's'} del mes: puedes gastar unos <b>${esc(money(Math.floor(left / remainingDays)))}</b> al día en estas categorías.`
        : `Ya usaste todo el presupuesto de este mes.`;
    }
    html += `<div class="card">
      <div class="kv">
        <div><div class="k">Presupuesto</div><div class="v">${esc(money(totalBudget))}</div></div>
        <div><div class="k">Gastado</div><div class="v">${esc(money(spent))}</div></div>
        <div><div class="k">${left >= 0 ? 'Disponible' : 'Excedido'}</div><div class="v ${left < 0 ? 'neg' : 'pos'}">${esc(money(Math.abs(left)))}</div></div>
      </div>
      ${perDay ? `<p class="hint">${perDay}</p>` : ''}
    </div>
    <div class="section-title">Por categoría · toca para cambiar el límite</div>
    <div class="card">${withBudget.map(c => {
      const s = round2(spendMap.get(c.id) || 0);
      const st = budgetStatus(s, c.budget);
      const l = round2(c.budget - s);
      return `<button type="button" class="budget-row" data-action="edit-budget" data-id="${esc(c.id)}">
        <div class="bar-top"><span class="name">${esc(c.icon)} ${esc(c.name)}</span><span class="val">${esc(money(s))}<small>de ${esc(money(c.budget))}</small></span></div>
        <div class="track"><div class="fill ${st.cls}" style="width:${Math.min(100, s / c.budget * 100).toFixed(1)}%"></div></div>
        <div class="budget-meta"><span class="status ${st.cls}"><i>${st.icon}</i> ${st.text}</span>
          <span class="num">${l >= 0 ? 'Quedan ' + esc(money(l)) : 'Te pasaste ' + esc(money(-l))}</span></div>
      </button>`;
    }).join('')}</div>`;
  } else {
    html += `<div class="card empty"><div class="e">🎯</div><strong>Define tus límites mensuales</strong>
      Ponle un tope a las categorías donde quieras cuidar tu gasto. Se repite cada mes.</div>`;
  }

  if (without.length) {
    html += `<div class="section-title">Sin presupuesto</div>
    <div class="card list-card">${without.map(c => `<button type="button" class="row" data-action="edit-budget" data-id="${esc(c.id)}">
        <span class="tx-icon" aria-hidden="true">${esc(c.icon)}</span>
        <span class="grow"><span class="title">${esc(c.name)}</span><br><span class="sub">Gastado este mes: ${esc(money(spendMap.get(c.id) || 0))}</span></span>
        <span class="end" style="color:var(--accent);font-weight:600">Definir</span>
      </button>`).join('')}</div>`;
  }
  return html;
}

function viewCuentas() {
  const total = round2(state.accounts.reduce((s, a) => s + accountBalance(a.id), 0));
  let html = `<div class="card hero">
    <div class="label">Patrimonio neto</div>
    <div class="big ${total < 0 ? 'neg' : ''}">${esc(money(total))}</div>
    <div class="sub">Lo que tienes menos lo que debes en tarjetas</div>
  </div>`;
  if (state.accounts.length) {
    html += `<div class="card list-card">${state.accounts.map(a => {
      const t = ACCOUNT_TYPES[a.type] || ACCOUNT_TYPES.efectivo;
      const b = accountBalance(a.id);
      let end, sub = t.label;
      if (a.type === 'credito') {
        end = b < 0 ? `<span class="neg">Debes ${esc(money(-b))}</span>` : `<span class="pos">${esc(money(b))} a favor</span>`;
        if (a.limit > 0) sub += ` · Disponible ${money(round2(a.limit + Math.min(b, 0)))}`;
      } else {
        end = `<span class="${b < 0 ? 'neg' : ''}">${esc(money(b))}</span>`;
      }
      return `<button type="button" class="row" data-action="edit-account" data-id="${esc(a.id)}">
        <span class="tx-icon" aria-hidden="true">${t.icon}</span>
        <span class="grow"><span class="title">${esc(a.name)}</span><br><span class="sub">${esc(sub)}</span></span>
        <span class="end">${end}</span>
      </button>`;
    }).join('')}</div>`;
  }
  html += `<button type="button" class="btn primary" data-action="new-account">Agregar cuenta</button>
    <p class="hint">💡 Para pagar tu tarjeta de crédito registra una <b>Transferencia</b> desde tu cuenta de débito hacia la tarjeta. Así no cuenta doble como gasto.</p>`;
  return html;
}

function viewAjustes() {
  const last = state.settings.lastBackup
    ? new Date(state.settings.lastBackup).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })
    : 'Nunca';
  const catRows = type => state.categories.filter(c => c.type === type).map(c =>
    `<button type="button" class="row" data-action="edit-category" data-id="${esc(c.id)}">
      <span class="tx-icon" aria-hidden="true">${esc(c.icon)}</span>
      <span class="grow"><span class="title">${esc(c.name)}</span></span>
      <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
    </button>`).join('');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  return `
  ${standalone ? '' : `<div class="banner"><span class="e">📲</span><div>
    <strong>Instálala en tu iPhone:</strong> en Safari toca <b>Compartir</b> (el cuadro con flecha) → <b>Agregar a pantalla de inicio</b>.</div></div>`}

  <div class="section-title">General</div>
  <div class="card list-card">
    <label class="row"><span class="grow"><span class="title">Moneda</span></span>
      <select id="currencySel">${CURRENCIES.map(([code, name]) =>
        `<option value="${code}" ${code === state.settings.currency ? 'selected' : ''}>${code} · ${name}</option>`).join('')}</select>
    </label>
  </div>

  <div class="section-title">Categorías de gasto</div>
  <div class="card list-card">${catRows('gasto')}</div>
  <div class="section-title">Categorías de ingreso</div>
  <div class="card list-card">${catRows('ingreso')}</div>
  <button type="button" class="btn" data-action="new-category">Agregar categoría</button>

  <div class="section-title">Respaldo</div>
  <div class="card">
    <div style="font-size:14px;color:var(--text-2)">Tus datos se guardan <b style="color:var(--text)">solo en este dispositivo</b>, no en internet.
      Guarda un respaldo en Archivos o iCloud Drive de vez en cuando.<br>Último respaldo: <b style="color:var(--text)">${esc(last)}</b></div>
    <button type="button" class="btn primary" data-action="export-json">Exportar respaldo</button>
    <button type="button" class="btn" data-action="import-json">Restaurar desde respaldo</button>
    <button type="button" class="btn" data-action="export-csv">Exportar movimientos a CSV (Excel / Numbers)</button>
  </div>

  <div class="section-title">Zona de peligro</div>
  <button type="button" class="btn danger" data-action="reset-all">Borrar todos mis datos</button>

  <p class="foot">Mis Finanzas · versión ${APP_VERSION}<br>${state.txs.length} movimientos guardados</p>`;
}

const VIEWS = {
  inicio: viewInicio, movimientos: viewMovimientos, presupuesto: viewPresupuesto,
  cuentas: viewCuentas, ajustes: viewAjustes,
};

function render() {
  document.querySelectorAll('.tab').forEach(b =>
    b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false'));
  $('#title').textContent = TITLES[ui.tab];
  const showMonth = ['inicio', 'movimientos', 'presupuesto'].includes(ui.tab);
  $('#monthNav').hidden = !showMonth;
  $('#monthLabel').textContent = monthLabel(ui.month) + (ui.month === monthOf(todayISO()) ? '' : ' ↺');
  $('#view').innerHTML = VIEWS[ui.tab]();
  $('#fab').hidden = ui.tab === 'ajustes';
}

/* ---------------- Hoja de formulario ---------------- */

function openSheet({ title, body, submitLabel = 'Guardar', onSubmit, danger, onOpen }) {
  const d = $('#sheet');
  d.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-head">
      <button type="button" class="link" data-close>Cancelar</button>
      <h2 id="sheetTitle">${esc(title)}</h2>
      <button type="submit" class="link strong">${esc(submitLabel)}</button>
    </div>
    <div class="sheet-body">${body}
      <p class="form-error" hidden></p>
      ${danger ? `<button type="button" class="btn danger" data-danger>${esc(danger.label)}</button>` : ''}
    </div>
  </form>`;
  const form = d.querySelector('form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const err = onSubmit(form);
    if (err) { showFormError(form, err); return; }
    closeSheet();
  });
  d.querySelector('[data-close]').addEventListener('click', closeSheet);
  if (danger) {
    d.querySelector('[data-danger]').addEventListener('click', () => {
      if (danger.onClick() !== false) closeSheet();
    });
  }
  d.showModal();
  if (onOpen) onOpen(form);
  return form;
}
function showFormError(form, msg) {
  const p = form.querySelector('.form-error');
  p.textContent = msg; p.hidden = false;
}
function closeSheet() {
  const d = $('#sheet');
  if (d.open) d.close();
}

/* ---- Movimiento ---- */

function accountOptions(selected, exclude) {
  return state.accounts.filter(a => a.id !== exclude).map(a =>
    `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${ACCOUNT_TYPES[a.type]?.icon || ''} ${esc(a.name)}</option>`).join('');
}

function defaultDate() {
  const today = todayISO();
  return monthOf(today) === ui.month ? today : `${ui.month}-01`;
}

function openTxForm(existing) {
  if (!state.accounts.length) {
    toast('Primero agrega una cuenta');
    ui.tab = 'cuentas'; render(); return;
  }
  const isNew = !existing;
  const firstAcc = acc(state.settings.lastAccountId) ? state.settings.lastAccountId : state.accounts[0].id;
  const t = existing ? { ...existing } : {
    type: 'gasto', amount: '', date: defaultDate(), categoryId: null,
    accountId: firstAcc, toAccountId: null, note: '',
  };
  const types = [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['transferencia', 'Transferencia']];

  const body = `
    <div class="seg" role="radiogroup" aria-label="Tipo de movimiento">${types.map(([v, l]) =>
      `<label><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    </div>
    <label class="amount-field ${t.type}"><span class="cur">${esc(currencySymbol())}</span>
      <input name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(amountForInput(t.amount))}" aria-label="Monto">
    </label>
    <div class="field" id="catField"><span class="field-label">Categoría</span><div class="chips" id="catChips"></div></div>
    <div class="two">
      <div class="field"><label for="fAcc" id="fAccLabel">Cuenta</label><select id="fAcc" name="accountId">${accountOptions(t.accountId)}</select></div>
      <div class="field"><label for="fDate">Fecha</label><input type="date" id="fDate" name="date" value="${esc(t.date)}" required></div>
    </div>
    <div class="field" id="toField"><label for="fTo">Hacia la cuenta</label><select id="fTo" name="toAccountId"></select></div>
    <div class="field"><label for="fNote">Nota</label><input id="fNote" name="note" maxlength="120" placeholder="Opcional: ¿en qué fue?" value="${esc(t.note)}"></div>`;

  openSheet({
    title: isNew ? 'Nuevo movimiento' : 'Editar movimiento',
    body,
    onOpen(form) {
      const sync = () => {
        const type = form.type.value;
        form.querySelector('.amount-field').className = 'amount-field ' + type;
        const isT = type === 'transferencia';
        $('#catField', form).hidden = isT;
        $('#toField', form).hidden = !isT;
        $('#fAccLabel', form).textContent = isT ? 'Desde' : 'Cuenta';
        if (isT) {
          const from = form.accountId.value;
          const keep = form.toAccountId.value || t.toAccountId;
          form.toAccountId.innerHTML = accountOptions(keep, from);
          if (!form.toAccountId.value && form.toAccountId.options.length) form.toAccountId.selectedIndex = 0;
        } else {
          const selected = form.querySelector('input[name=categoryId]:checked')?.value || t.categoryId;
          const cats = state.categories.filter(c => c.type === type);
          $('#catChips', form).innerHTML = cats.map(c => `<label class="chip">
              <input type="radio" name="categoryId" value="${esc(c.id)}" ${c.id === selected ? 'checked' : ''}>
              <span><span class="e" aria-hidden="true">${esc(c.icon)}</span>${esc(c.name)}</span></label>`).join('');
        }
      };
      form.addEventListener('change', e => {
        if (e.target.name === 'type' || e.target.name === 'accountId') sync();
      });
      sync();
      if (isNew) form.amount.focus();
    },
    onSubmit(form) {
      const type = form.type.value;
      const amount = round2(parseAmount(form.amount.value));
      if (!(amount > 0)) return 'Escribe un monto mayor a cero.';
      const date = form.date.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Elige una fecha.';
      const accountId = form.accountId.value;
      if (!acc(accountId)) return 'Elige una cuenta.';
      const rec = {
        id: existing?.id || uid(), type, amount, date, accountId,
        note: form.note.value.trim(), createdAt: existing?.createdAt || Date.now(),
        categoryId: null, toAccountId: null,
      };
      if (type === 'transferencia') {
        const to = form.toAccountId.value;
        if (!acc(to) || to === accountId) return 'Elige una cuenta destino diferente.';
        rec.toAccountId = to;
      } else {
        const cid = form.querySelector('input[name=categoryId]:checked')?.value;
        if (!cat(cid)) return 'Elige una categoría.';
        rec.categoryId = cid;
      }
      if (isNew) state.txs.push(rec);
      else state.txs[state.txs.findIndex(x => x.id === rec.id)] = rec;
      state.settings.lastAccountId = accountId;
      save();
      if (monthOf(date) !== ui.month) ui.month = monthOf(date);
      render();
      toast(isNew ? 'Movimiento guardado' : 'Cambios guardados');
    },
    danger: isNew ? null : {
      label: 'Eliminar movimiento',
      onClick() {
        if (!confirm('¿Eliminar este movimiento?')) return false;
        state.txs = state.txs.filter(x => x.id !== existing.id);
        save(); render(); toast('Movimiento eliminado');
      },
    },
  });
}

/* ---- Presupuesto ---- */

function openBudgetForm(c) {
  openSheet({
    title: `${c.icon} ${c.name}`,
    body: `<div class="field"><label for="fBudget">Límite mensual</label>
      <input id="fBudget" name="budget" inputmode="decimal" autocomplete="off" placeholder="Ej. 3000" value="${c.budget > 0 ? esc(amountForInput(c.budget)) : ''}">
      <div class="field-help">Se aplica a todos los meses. Déjalo vacío para quitar el límite.</div></div>`,
    onOpen(form) { form.budget.focus(); },
    onSubmit(form) {
      const raw = form.budget.value.trim();
      const v = raw === '' ? 0 : round2(parseAmount(raw));
      if (!(v >= 0)) return 'Escribe un monto válido.';
      c.budget = v;
      save(); render();
      toast(v ? 'Presupuesto actualizado' : 'Límite eliminado');
    },
    danger: c.budget > 0 ? {
      label: 'Quitar límite',
      onClick() { c.budget = 0; save(); render(); toast('Límite eliminado'); },
    } : null,
  });
}

/* ---- Cuenta ---- */

function openAccountForm(a) {
  const isNew = !a;
  const cur = a ? { ...a } : { name: '', type: 'debito', initial: 0, limit: 0 };
  const initialShown = cur.type === 'credito' ? -cur.initial : cur.initial;
  openSheet({
    title: isNew ? 'Nueva cuenta' : 'Editar cuenta',
    body: `
      <div class="field"><label for="fName">Nombre</label><input id="fName" name="name" maxlength="40" placeholder="Ej. BBVA nómina, Nu, Efectivo" value="${esc(cur.name)}"></div>
      <div class="field"><label for="fType">Tipo</label><select id="fType" name="type">${Object.entries(ACCOUNT_TYPES).map(([k, v]) =>
        `<option value="${k}" ${k === cur.type ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('')}</select></div>
      <div class="field"><label for="fInit" id="fInitLabel">Saldo inicial</label>
        <input id="fInit" name="initial" inputmode="decimal" autocomplete="off" placeholder="0" value="${initialShown ? esc(amountForInput(initialShown)) : ''}">
        <div class="field-help" id="fInitHelp"></div></div>
      <div class="field" id="limitField"><label for="fLimit">Límite de crédito (opcional)</label>
        <input id="fLimit" name="limit" inputmode="decimal" autocomplete="off" placeholder="0" value="${cur.limit ? esc(amountForInput(cur.limit)) : ''}"></div>`,
    onOpen(form) {
      const sync = () => {
        const credit = form.type.value === 'credito';
        $('#limitField', form).hidden = !credit;
        $('#fInitLabel', form).textContent = credit ? 'Deuda al empezar' : 'Saldo al empezar';
        $('#fInitHelp', form).textContent = credit
          ? 'Lo que debías en la tarjeta antes de registrar movimientos aquí.'
          : 'Lo que tenías en esta cuenta antes de registrar movimientos aquí.';
      };
      form.type.addEventListener('change', sync);
      sync();
      if (isNew) form.name.focus();
    },
    onSubmit(form) {
      const name = form.name.value.trim();
      if (!name) return 'Ponle un nombre a la cuenta.';
      const type = form.type.value;
      const rawInit = form.initial.value.trim();
      const neg = /^\s*[-−]/.test(rawInit);
      let initial = rawInit === '' ? 0 : round2(parseAmount(rawInit));
      if (Number.isNaN(initial)) return 'El saldo no es un número válido.';
      if (neg) initial = -initial;
      if (type === 'credito') initial = -initial; // la deuda se guarda como saldo negativo
      const rawLimit = form.limit.value.trim();
      const limit = type === 'credito' && rawLimit ? round2(parseAmount(rawLimit)) : 0;
      if (Number.isNaN(limit)) return 'El límite no es un número válido.';
      if (isNew) state.accounts.push({ id: uid(), name, type, initial, limit });
      else Object.assign(acc(a.id), { name, type, initial, limit });
      save(); render();
      toast(isNew ? 'Cuenta agregada' : 'Cuenta actualizada');
    },
    danger: isNew ? null : {
      label: 'Eliminar cuenta',
      onClick() {
        const n = state.txs.filter(t => t.accountId === a.id || t.toAccountId === a.id).length;
        if (n) { alert(`Esta cuenta tiene ${n} movimiento${n === 1 ? '' : 's'}. Elimínalos o muévelos a otra cuenta antes de borrarla.`); return false; }
        if (!confirm(`¿Eliminar la cuenta "${a.name}"?`)) return false;
        state.accounts = state.accounts.filter(x => x.id !== a.id);
        save(); render(); toast('Cuenta eliminada');
      },
    },
  });
}

/* ---- Categoría ---- */

function openCategoryForm(c) {
  const isNew = !c;
  const cur = c ? { ...c } : { icon: '', name: '', type: 'gasto', budget: 0 };
  openSheet({
    title: isNew ? 'Nueva categoría' : 'Editar categoría',
    body: `
      ${isNew ? `<div class="seg" role="radiogroup" aria-label="Tipo">
        <label><input type="radio" name="type" value="gasto" checked><span>Gasto</span></label>
        <label><input type="radio" name="type" value="ingreso"><span>Ingreso</span></label></div>` : ''}
      <div class="two" style="grid-template-columns:84px 1fr">
        <div class="field"><label for="fIcon">Emoji</label><input id="fIcon" name="icon" maxlength="8" placeholder="🙂" value="${esc(cur.icon)}" style="text-align:center;font-size:24px"></div>
        <div class="field"><label for="fCName">Nombre</label><input id="fCName" name="name" maxlength="30" placeholder="Ej. Mascotas" value="${esc(cur.name)}"></div>
      </div>
      <div class="field-help">Toca el campo de emoji y cambia al teclado de emojis 🌐.</div>`,
    onOpen(form) { if (isNew) form.icon.focus(); },
    onSubmit(form) {
      const name = form.name.value.trim();
      if (!name) return 'Ponle un nombre.';
      const icon = form.icon.value.trim() || '🏷️';
      if (isNew) state.categories.push({ id: uid(), icon, name, type: form.type.value, budget: 0 });
      else Object.assign(cat(c.id), { icon, name });
      save(); render();
      toast(isNew ? 'Categoría agregada' : 'Categoría actualizada');
    },
    danger: isNew ? null : {
      label: 'Eliminar categoría',
      onClick() {
        const n = state.txs.filter(t => t.categoryId === c.id).length;
        if (n) { alert(`Esta categoría tiene ${n} movimiento${n === 1 ? '' : 's'}. Puedes renombrarla, pero no eliminarla.`); return false; }
        if (!confirm(`¿Eliminar la categoría "${c.name}"?`)) return false;
        state.categories = state.categories.filter(x => x.id !== c.id);
        save(); render(); toast('Categoría eliminada');
      },
    },
  });
}

/* ---------------- Respaldo ---------------- */

async function shareOrDownload(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare) {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return true;
      } catch (e) {
        if (e.name === 'AbortError') return false;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

async function exportJSON() {
  const data = JSON.stringify({ app: 'mis-finanzas', exportedAt: new Date().toISOString(), ...state }, null, 2);
  const ok = await shareOrDownload(`respaldo-finanzas-${todayISO()}.json`, data, 'application/json');
  if (ok) {
    state.settings.lastBackup = new Date().toISOString();
    save(); render(); toast('Respaldo listo');
  }
}

async function exportCSV() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Fecha', 'Tipo', 'Monto', 'Categoría', 'Cuenta', 'Cuenta destino', 'Nota']];
  for (const t of sortTxs([...state.txs])) {
    rows.push([t.date, t.type, t.amount, cat(t.categoryId)?.name || '', accName(t.accountId),
      t.toAccountId ? accName(t.toAccountId) : '', t.note || '']);
  }
  const csv = '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
  if (await shareOrDownload(`movimientos-${todayISO()}.csv`, csv, 'text/csv')) toast('CSV listo');
}

function importJSON(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(reader.result);
      if (!Array.isArray(obj.txs) || !Array.isArray(obj.accounts) || !Array.isArray(obj.categories)) {
        throw new Error('formato');
      }
      const n = obj.txs.length;
      if (!confirm(`Este respaldo tiene ${n} movimiento${n === 1 ? '' : 's'}. Va a REEMPLAZAR todos tus datos actuales. ¿Continuar?`)) return;
      const { app, exportedAt, ...rest } = obj;
      state = normalize(rest);
      save(); ui.tab = 'inicio'; render();
      toast('Datos restaurados');
    } catch (e) {
      alert('Ese archivo no parece un respaldo de Mis Finanzas.');
    }
  };
  reader.readAsText(file);
}

/* ---------------- Aviso ---------------- */

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

/* ---------------- Eventos ---------------- */

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const id = el.dataset.id;
  switch (el.dataset.action) {
    case 'tab':
      ui.tab = el.dataset.tab; render(); window.scrollTo(0, 0); break;
    case 'prev-month': ui.month = shiftMonth(ui.month, -1); render(); break;
    case 'next-month': ui.month = shiftMonth(ui.month, 1); render(); break;
    case 'this-month': ui.month = monthOf(todayISO()); render(); break;
    case 'new-tx': openTxForm(null); break;
    case 'edit-tx': openTxForm(state.txs.find(t => t.id === id)); break;
    case 'filter': ui.filter = el.dataset.filter; render(); break;
    case 'edit-budget': openBudgetForm(cat(id)); break;
    case 'new-account': openAccountForm(null); break;
    case 'edit-account': openAccountForm(acc(id)); break;
    case 'new-category': openCategoryForm(null); break;
    case 'edit-category': openCategoryForm(cat(id)); break;
    case 'export-json': exportJSON(); break;
    case 'export-csv': exportCSV(); break;
    case 'import-json': $('#importInput').click(); break;
    case 'reset-all':
      if (confirm('Se borrarán TODOS tus movimientos, cuentas y categorías de este dispositivo. Esto no se puede deshacer. ¿Seguro?')
        && confirm('Última confirmación: ¿borrar todo?')) {
        state = defaultState(); save(); ui.tab = 'inicio'; render(); toast('Datos borrados');
      }
      break;
  }
});

document.addEventListener('input', e => {
  if (e.target.id === 'q') {
    ui.query = e.target.value;
    $('#txList').innerHTML = txListHTML();
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'currencySel') {
    state.settings.currency = e.target.value;
    save(); render(); toast('Moneda actualizada');
  }
});

$('#importInput').addEventListener('change', e => {
  const f = e.target.files?.[0];
  if (f) importJSON(f);
  e.target.value = '';
});

// Cerrar la hoja tocando fuera de ella
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });

// Si la app se queda abierta y cambia el día/mes, refrescar al volver
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !$('#sheet').open) render();
});

/* ---------------- Arranque ---------------- */

render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW no registrado', err));
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
