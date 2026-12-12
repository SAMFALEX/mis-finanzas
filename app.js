'use strict';

/* =========================================================
   Gestión y Finanzas — PWA de finanzas personales (v2, multimoneda)
   Todos los datos se guardan en este dispositivo (localStorage).
   ========================================================= */

const APP_VERSION = '2.2.0';
const STORE_KEY = 'misFinanzas.v1'; // misma clave: los datos de la v1 se migran solos
const RATES_URL = { dolares: 'https://ve.dolarapi.com/v1/dolares', euros: 'https://ve.dolarapi.com/v1/euros' };
const RATES_MAX_AGE = 3 * 3600e3; // actualizar tasas si tienen más de 3 horas

const CUR = {
  USD: { name: 'Dólar', sym: '$' },
  VES: { name: 'Bolívar', sym: 'Bs' },
  USDT: { name: 'USDT (Tether)', sym: 'USDT', after: true },
  EUR: { name: 'Euro', sym: '€' },
  COP: { name: 'Peso colombiano', sym: 'COP' },
};
const CUR_ORDER = ['USD', 'VES', 'USDT', 'EUR', 'COP'];

const ACCOUNT_TYPES = {
  efectivo: { label: 'Efectivo', icon: '💵' },
  banco: { label: 'Banco', icon: '🏦' },
  billetera: { label: 'Billetera digital', icon: '📲' },
  credito: { label: 'Tarjeta de crédito', icon: '💳' },
  ahorro: { label: 'Ahorro / inversión', icon: '🐷' },
  apartado: { label: 'Meta o apartado', icon: '🎯' },
};

const HOME_CARDS = {
  balance: 'Balance consolidado',
  quick: 'Registro rápido (texto o voz)',
  month: 'Ingresos y gastos del mes',
  rates: 'Tasas del día',
  upcoming: 'Próximos pagos y cobros',
  budget: 'Presupuesto del mes',
  goals: 'Metas y apartados',
  categories: 'Gastos por categoría',
  recent: 'Últimos movimientos',
};

const TITLES = { inicio: 'Inicio', movimientos: 'Movimientos', reportes: 'Reportes', planes: 'Planes', cuentas: 'Cuentas', ajustes: 'Ajustes' };

/* ---------------- Datos ---------------- */

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

function defaultState() {
  const c = (icon, name, type) => ({ id: uid(), icon, name, type, budget: 0 });
  return {
    version: 2,
    settings: {
      displayCurrency: 'USD', lastBackup: null, lastAccountId: null,
      home: Object.keys(HOME_CARDS).map(id => ({ id, on: true })),
    },
    rates: { source: 'oficial', auto: null, manual: { USDT: 1 } },
    accounts: [
      { id: uid(), name: 'Efectivo $', type: 'efectivo', currency: 'USD', initial: 0, limit: 0 },
      { id: uid(), name: 'Banco en Bs', type: 'banco', currency: 'VES', initial: 0, limit: 0 },
      { id: uid(), name: 'Binance', type: 'billetera', currency: 'USDT', initial: 0, limit: 0 },
    ],
    categories: [
      c('🍔', 'Comida', 'gasto'), c('🛒', 'Mercado', 'gasto'), c('🚗', 'Transporte', 'gasto'),
      c('🏠', 'Vivienda', 'gasto'), c('💡', 'Servicios', 'gasto'), c('📱', 'Teléfono e internet', 'gasto'),
      c('📺', 'Suscripciones', 'gasto'), c('💊', 'Salud', 'gasto'), c('🎉', 'Diversión', 'gasto'),
      c('👕', 'Ropa', 'gasto'), c('📚', 'Educación', 'gasto'), c('🎁', 'Regalos', 'gasto'), c('📦', 'Otros', 'gasto'),
      c('💼', 'Sueldo', 'ingreso'), c('💻', 'Freelance', 'ingreso'), c('💸', 'Remesas', 'ingreso'),
      c('📈', 'Rendimientos', 'ingreso'), c('💰', 'Otros ingresos', 'ingreso'),
    ],
    txs: [],
    scheduled: [],
  };
}

/** Acepta datos de la v1 o v2 (también respaldos importados) y los deja en formato v2. */
function normalize(s) {
  const d = defaultState();
  const legacy = s.settings && s.settings.currency;
  const legacyCur = CUR[legacy] ? legacy : 'USD';
  const out = {
    version: 2,
    settings: { ...d.settings, ...(s.settings || {}) },
    rates: { ...d.rates, ...(s.rates || {}), manual: { ...d.rates.manual, ...((s.rates && s.rates.manual) || {}) } },
    accounts: Array.isArray(s.accounts) ? s.accounts : [],
    categories: Array.isArray(s.categories) ? s.categories : [],
    txs: Array.isArray(s.txs) ? s.txs : [],
    scheduled: Array.isArray(s.scheduled) ? s.scheduled : [],
  };
  delete out.settings.currency;
  if (!CUR[out.settings.displayCurrency]) out.settings.displayCurrency = legacy && CUR[legacy] ? legacy : 'USD';
  // Tarjetas de inicio: conservar orden del usuario y añadir las nuevas
  const known = (Array.isArray(out.settings.home) ? out.settings.home : []).filter(h => HOME_CARDS[h.id]);
  for (const id of Object.keys(HOME_CARDS)) if (!known.some(h => h.id === id)) known.push({ id, on: true });
  out.settings.home = known;
  for (const a of out.accounts) {
    if (!a.currency) a.currency = legacyCur;
    if (a.type === 'debito') a.type = 'banco';
    if (!ACCOUNT_TYPES[a.type]) a.type = 'efectivo';
  }
  const accCur = id => (out.accounts.find(a => a.id === id) || {}).currency || legacyCur;
  for (const t of out.txs) {
    if (!t.currency) t.currency = accCur(t.accountId);
    if (t.type === 'transferencia' && t.toAmount == null) t.toAmount = t.amount;
  }
  return out;
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (e) { console.error('No se pudieron leer los datos', e); }
  return null;
}

let state = load();
if (!state) state = defaultState();
save();

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { alert('No se pudo guardar. ¿Queda espacio en el dispositivo?'); }
}

const ui = { tab: 'inicio', month: monthOf(todayISO()), filter: 'todos', query: '', plan: 'presupuestos', fetching: false };

/* ---------------- Utilidades ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayISO() { return isoDate(new Date()); }
function monthOf(iso) { return iso.slice(0, 7); }
function parseISO(iso) { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function shiftMonth(m, delta) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function monthLabel(m) {
  const [y, mo] = m.split('-').map(Number);
  return cap(new Date(y, mo - 1, 1).toLocaleDateString('es-VE', { month: 'long', year: 'numeric' }));
}
function monthName(m) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString('es-VE', { month: 'long' }); }
function monthShort(m) { const [y, mo] = m.split('-').map(Number); return cap(new Date(y, mo - 1, 1).toLocaleDateString('es-VE', { month: 'short' }).replace('.', '')); }
function dayLabel(iso) {
  if (iso === todayISO()) return 'Hoy';
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (iso === isoDate(y)) return 'Ayer';
  return cap(parseISO(iso).toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'short' }));
}
function daysInMonth(m) { const [y, mo] = m.split('-').map(Number); return new Date(y, mo, 0).getDate(); }
function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 864e5); }
function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return isoDate(d); }
function addMonthsKeepDay(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(y, m - 1 + n + 1, 0).getDate();
  return isoDate(new Date(y, m - 1 + n, Math.min(d, last)));
}
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const round2 = n => Math.round(n * 100) / 100;

/* ---------------- Monedas y tasas ---------------- */

const nf0 = new Intl.NumberFormat('es-VE', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function money(n, cur) {
  cur = cur || dispCur();
  if (n == null || !isFinite(n)) return '—';
  const v = round2(n);
  const a = Math.abs(v);
  const num = (Number.isInteger(a) ? nf0 : nf2).format(a);
  const c = CUR[cur] || { sym: cur };
  const body = c.after ? `${num} ${c.sym}` : (/[a-z]/i.test(c.sym) ? `${c.sym} ${num}` : `${c.sym}${num}`);
  return (v < 0 ? '-' : '') + body;
}
function signed(n, cur) {
  if (n == null) return '—';
  const v = round2(n);
  if (v > 0) return '+' + money(v, cur);
  if (v < 0) return '−' + money(-v, cur);
  return money(0, cur);
}
function rateFmt(n) { return n == null ? '—' : nf2.format(n); }

/** Unidades de la moneda por 1 USD, o null si aún no hay tasa. */
function perUSD(cur) {
  if (cur === 'USD') return 1;
  const man = Number(state.rates.manual?.[cur]);
  if (man > 0) return man;
  const auto = state.rates.auto;
  const src = state.rates.source === 'paralelo' ? 'paralelo' : 'oficial';
  if (cur === 'USDT') return 1;
  if (cur === 'VES') return auto?.VES?.[src] || null;
  if (cur === 'EUR') {
    const v = auto?.VES?.[src], e = auto?.EUR?.[src];
    return v && e ? v / e : null;
  }
  return null;
}
function toUSD(amount, cur) { const r = perUSD(cur); return r ? amount / r : null; }
function fromUSD(usd, cur) { const r = perUSD(cur); return usd == null || !r ? null : usd * r; }
function convert(amount, from, to) { return fromUSD(toUSD(amount, from), to); }
function dispCur() { const c = state.settings.displayCurrency; return perUSD(c) ? c : 'USD'; }
/** Valor del movimiento en USD: el guardado al registrarlo (tasa de ese día) o, si no había, el de hoy. */
function txUSD(t) { return t.usd != null ? t.usd : toUSD(t.amount, t.currency); }
function inDisp(usd) { return fromUSD(usd, dispCur()); }
function usedCurrencies() {
  const set = new Set(['USD', 'VES', 'USDT']);
  state.accounts.forEach(a => set.add(a.currency));
  return CUR_ORDER.filter(c => set.has(c));
}

async function fetchRates({ silent = false } = {}) {
  if (ui.fetching) return;
  if (!navigator.onLine) { if (!silent) toast('Sin conexión: se usan las últimas tasas'); return; }
  ui.fetching = true;
  try {
    const [d, e] = await Promise.all([fetch(RATES_URL.dolares).then(r => r.json()), fetch(RATES_URL.euros).then(r => r.json())]);
    const pick = (list, f) => { const x = (list || []).find(i => i.fuente === f); return x && x.promedio > 0 ? x.promedio : null; };
    const auto = {
      VES: { oficial: pick(d, 'oficial'), paralelo: pick(d, 'paralelo') },
      EUR: { oficial: pick(e, 'oficial'), paralelo: pick(e, 'paralelo') },
      bcvDate: (d.find(i => i.fuente === 'oficial') || {}).fechaActualizacion || null,
      fetchedAt: Date.now(),
    };
    if (!auto.VES.oficial && !auto.VES.paralelo) throw new Error('respuesta vacía');
    state.rates.auto = auto;
    save();
    if (!$('#sheet').open) render();
    if (!silent) toast('Tasas actualizadas');
  } catch (err) {
    console.warn('No se pudieron actualizar las tasas', err);
    if (!silent) toast('No se pudieron actualizar las tasas');
  } finally { ui.fetching = false; }
}
function ratesStale() { const a = state.rates.auto; return !a || Date.now() - a.fetchedAt > RATES_MAX_AGE; }
function ratesAge() {
  const a = state.rates.auto;
  if (!a) return 'Sin actualizar';
  const min = Math.round((Date.now() - a.fetchedAt) / 60000);
  if (min < 1) return 'Actualizadas hace un momento';
  if (min < 60) return `Actualizadas hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `Actualizadas hace ${h} h`;
  return `Actualizadas el ${new Date(a.fetchedAt).toLocaleDateString('es-VE')}`;
}

/** Acepta "1.234,50", "1,234.50", "1234,5", "Bs 1 200" … */
function parseAmount(input) {
  const s = String(input).replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  const dec = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  const after = dec >= 0 ? s.length - dec - 1 : 0;
  if (dec >= 0 && after > 0 && after <= 2) return Number(s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1));
  return Number(s.replace(/[.,]/g, ''));
}
function amountForInput(n) { return n === '' || n == null ? '' : String(round2(n)).replace('.', ','); }

/* ---------------- Consultas ---------------- */

const cat = id => state.categories.find(c => c.id === id);
const acc = id => state.accounts.find(a => a.id === id);
const accName = id => acc(id)?.name || 'Cuenta eliminada';
const isApartado = a => a && a.type === 'apartado';

function sortTxs(list) { return list.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0)); }
function txsInMonth(m) { return state.txs.filter(t => t.date.startsWith(m)); }

/** Totales del mes en USD (con la tasa del día de cada movimiento). */
function monthTotalsUSD(m) {
  let inc = 0, exp = 0;
  for (const t of txsInMonth(m)) {
    const u = txUSD(t) || 0;
    if (t.type === 'ingreso') inc += u; else if (t.type === 'gasto') exp += u;
  }
  return { inc, exp, bal: inc - exp };
}
function spendByCategoryUSD(m) {
  const map = new Map();
  for (const t of txsInMonth(m)) if (t.type === 'gasto') map.set(t.categoryId, (map.get(t.categoryId) || 0) + (txUSD(t) || 0));
  return map;
}
function accountBalance(id) {
  const a = acc(id);
  let b = a ? Number(a.initial) || 0 : 0;
  for (const t of state.txs) {
    if (t.type === 'ingreso' && t.accountId === id) b += t.amount;
    else if (t.type === 'gasto' && t.accountId === id) b -= t.amount;
    else if (t.type === 'ajuste' && t.accountId === id) b += t.amount; // con signo
    else if (t.type === 'transferencia') {
      if (t.accountId === id) b -= t.amount;
      if (t.toAccountId === id) b += t.toAmount ?? t.amount;
    }
  }
  return round2(b);
}
/** Balance consolidado (sin apartados), en USD, más el detalle por moneda. */
function consolidated() {
  let usd = 0, missing = false, apartadoUSD = 0;
  const byCur = {};
  for (const a of state.accounts) {
    const b = accountBalance(a.id);
    const u = toUSD(b, a.currency);
    if (isApartado(a)) { apartadoUSD += u || 0; continue; }
    byCur[a.currency] = (byCur[a.currency] || 0) + b;
    if (u == null) missing = true; else usd += u;
  }
  return { usd, byCur, missing, apartadoUSD };
}
function budgetStatus(spent, budget) {
  const pct = budget > 0 ? spent / budget : 0;
  if (pct > 1) return { cls: 'critical', icon: '✕', text: 'Excedido' };
  if (pct >= 0.8) return { cls: 'warning', icon: '!', text: 'Cerca del límite' };
  return { cls: 'good', icon: '✓', text: 'Vas bien' };
}
function upcoming(days) {
  const t = todayISO();
  return state.scheduled.filter(s => days == null || daysBetween(t, s.due) <= days).sort((a, b) => a.due.localeCompare(b.due));
}
function dueLabel(iso) {
  const n = daysBetween(todayISO(), iso);
  if (n < 0) return { cls: 'over', text: `Vencido hace ${-n} día${n === -1 ? '' : 's'}` };
  if (n === 0) return { cls: 'soon', text: 'Vence hoy' };
  if (n === 1) return { cls: 'soon', text: 'Vence mañana' };
  if (n <= 3) return { cls: 'soon', text: `Vence en ${n} días` };
  return { cls: '', text: cap(parseISO(iso).toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short' })) };
}

/* ---------------- Piezas de interfaz ---------------- */

function txItem(t) {
  let icon, title, sub, amt, cls = '';
  if (t.type === 'transferencia') {
    icon = '🔁'; title = 'Transferencia';
    sub = `${accName(t.accountId)} → ${accName(t.toAccountId)}`;
    amt = money(t.amount, t.currency);
    if (acc(t.toAccountId) && acc(t.toAccountId).currency !== t.currency) amt += ` → ${money(t.toAmount, acc(t.toAccountId).currency)}`;
  } else if (t.type === 'ajuste') {
    icon = '⚖️'; title = 'Ajuste de saldo';
    sub = accName(t.accountId);
    amt = signed(t.amount, t.currency);
    cls = t.amount > 0 ? 'pos' : '';
  } else {
    const c = cat(t.categoryId);
    icon = c?.icon || '❔'; title = c?.name || 'Sin categoría';
    sub = accName(t.accountId);
    amt = (t.type === 'ingreso' ? '+' : '−') + money(t.amount, t.currency);
    cls = t.type === 'ingreso' ? 'pos' : '';
  }
  if (t.note) sub = `${t.note} · ${sub}`;
  return `<button type="button" class="tx" data-action="edit-tx" data-id="${esc(t.id)}">
    <span class="tx-icon" aria-hidden="true">${esc(icon)}</span>
    <span class="tx-main"><span class="tx-title">${esc(title)}</span><span class="tx-sub">${esc(sub)}</span></span>
    <span class="tx-amt ${cls}">${esc(amt)}</span>
  </button>`;
}

function curSwitch() {
  return `<div class="cur-switch" role="group" aria-label="Moneda para ver los totales">${usedCurrencies().map(c =>
    `<button type="button" data-action="disp-cur" data-cur="${c}" aria-pressed="${dispCur() === c}" ${perUSD(c) ? '' : 'disabled'}>${CUR[c].sym}</button>`).join('')}</div>`;
}

function meter(spent, budget) {
  const st = budgetStatus(spent, budget);
  return { st, html: `<div class="track"><div class="fill ${st.cls}" style="width:${Math.min(100, budget > 0 ? spent / budget * 100 : 0).toFixed(1)}%"></div></div>` };
}

function vbars(items, selKey) {
  const max = Math.max(...items.map(i => i.v), 0) || 1;
  return `<div class="vbars">${items.map(i => `<div class="vbar ${i.key === selKey ? 'sel' : 'dim'}" title="${esc(i.label)}: ${esc(money(i.v))}">
      <span class="amt">${i.v > 0 ? esc(compact(i.v)) : ''}</span>
      <div class="col" style="height:${(i.v / max * 100).toFixed(1)}%"></div>
      <span class="lbl">${esc(i.label)}</span>
    </div>`).join('')}</div>`;
}
function compact(n) {
  const c = CUR[dispCur()];
  const s = n >= 1e6 ? nf2.format(n / 1e6).replace(/,00$/, '') + 'M' : n >= 1e4 ? nf0.format(n / 1e3) + 'k' : nf0.format(n);
  return c.after ? s : (/[a-z]/i.test(c.sym) ? s : c.sym + s);
}

/* ---------------- Tarjetas de Inicio ---------------- */

const HOME = {
  balance() {
    const { usd, byCur, missing, apartadoUSD } = consolidated();
    const parts = Object.entries(byCur).filter(([, v]) => v !== 0).map(([c, v]) => `<span>${esc(money(v, c))}</span>`).join('');
    return `<div class="card hero">
      <div class="label">Balance total</div>
      <div class="big ${usd < 0 ? 'neg' : ''}">${esc(money(inDisp(usd)))}</div>
      <div class="sub">Todas tus cuentas en ${esc(CUR[dispCur()].name.toLowerCase())}${missing ? ' · falta la tasa de alguna moneda' : ''}${apartadoUSD > 0 ? ` · apartado aparte: ${esc(money(inDisp(apartadoUSD)))}` : ''}</div>
      ${parts ? `<div class="breakdown">${parts}</div>` : ''}
      ${curSwitch()}
    </div>`;
  },
  quick() {
    return `<div class="card">
      <div class="card-title"><span>Registro rápido</span><span class="muted">escribe o dicta</span></div>
      <form class="quick" data-quick>
        <input id="quickText" placeholder="Ej: gasté 5 dólares en comida" autocomplete="off" enterkeyhint="go" aria-label="Describe el movimiento">
        <button type="button" class="mic" data-action="voice" aria-label="Dictar por voz">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>
        </button>
        <button type="submit" class="quick-go">Ir</button>
      </form>
      <button type="button" class="btn paste-btn" data-action="paste-notif">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/></svg>
        Pegar notificación del banco o Binance
      </button>
    </div>`;
  },
  month() {
    const { inc, exp, bal } = monthTotalsUSD(ui.month);
    return `<div class="tiles">
      <div class="card tile"><div class="label">↓ Ingresos ${esc(monthName(ui.month))}</div><div class="value pos">${esc(money(inDisp(inc)))}</div></div>
      <div class="card tile"><div class="label">↑ Gastos ${esc(monthName(ui.month))}</div><div class="value">${esc(money(inDisp(exp)))}</div></div>
    </div>
    <div class="card tile" style="margin-top:-2px"><div class="label">Balance del mes (ingresos − gastos)</div><div class="value ${bal < 0 ? 'neg' : ''}">${esc(signed(inDisp(bal)))}</div></div>`;
  },
  rates() {
    const a = state.rates.auto;
    const src = state.rates.source === 'paralelo' ? 'Paralelo' : 'BCV';
    return `<div class="card">
      <div class="card-title"><span>Tasas del día</span><span class="muted">usando ${src}${state.rates.manual?.VES > 0 ? ' (manual)' : ''}</span></div>
      <div class="rates-mini">
        <div><div class="k">$ BCV</div><div class="v">${rateFmt(a?.VES?.oficial)}</div></div>
        <div><div class="k">$ Paralelo</div><div class="v">${rateFmt(a?.VES?.paralelo)}</div></div>
        <div><div class="k">€ BCV</div><div class="v">${rateFmt(a?.EUR?.oficial)}</div></div>
      </div>
      <div class="small-meta"><span>Bs por unidad · ${esc(ratesAge())}</span>
        <span><button type="button" data-action="calculator">Calculadora</button> · <button type="button" data-action="refresh-rates">Actualizar</button></span></div>
    </div>`;
  },
  upcoming() {
    const list = upcoming(7);
    if (!list.length) return '';
    return `<button type="button" class="card" data-action="go-plan" data-plan="pagos">
      <div class="card-title"><span>Próximos 7 días</span><span class="muted">${list.length} pendiente${list.length === 1 ? '' : 's'}</span></div>
      ${list.slice(0, 4).map(s => { const d = dueLabel(s.due); return `<div class="bar-top" style="margin:0 0 8px">
        <span class="name">${s.kind === 'cobrar' ? '⬇️' : '⬆️'} ${esc(s.name)} <span class="due ${d.cls}">· ${esc(d.text)}</span></span>
        <span class="val ${s.kind === 'cobrar' ? 'pos' : ''}">${esc(money(s.amount, s.currency))}</span></div>`; }).join('')}
    </button>`;
  },
  budget() {
    const budgeted = state.categories.filter(c => c.type === 'gasto' && c.budget > 0);
    if (!budgeted.length) return '';
    const spendMap = spendByCategoryUSD(ui.month);
    const total = budgeted.reduce((s, c) => s + c.budget, 0);
    const spent = budgeted.reduce((s, c) => s + (spendMap.get(c.id) || 0), 0);
    const { st, html } = meter(spent, total);
    const left = total - spent;
    return `<button type="button" class="card" data-action="go-plan" data-plan="presupuestos">
      <div class="card-title"><span>Presupuesto del mes</span><span class="muted num">${esc(money(inDisp(spent)))} de ${esc(money(inDisp(total)))}</span></div>
      ${html}
      <div class="budget-meta"><span class="status ${st.cls}"><i>${st.icon}</i> ${st.text}</span>
      <span class="num">${left >= 0 ? 'Te quedan ' + esc(money(inDisp(left))) : 'Te pasaste por ' + esc(money(inDisp(-left)))}</span></div>
    </button>`;
  },
  goals() {
    const goals = state.accounts.filter(isApartado);
    if (!goals.length) return '';
    return `<button type="button" class="card" data-action="go-plan" data-plan="metas">
      <div class="card-title"><span>Metas y apartados</span><span class="muted">no suman al balance</span></div>
      <div class="bars">${goals.slice(0, 3).map(g => {
        const b = accountBalance(g.id);
        return `<div><div class="bar-top"><span class="name">${esc(g.icon || '🎯')} ${esc(g.name)}</span>
          <span class="val">${esc(money(b, g.currency))}${g.target > 0 ? `<small>de ${esc(money(g.target, g.currency))}</small>` : ''}</span></div>
          ${g.target > 0 ? `<div class="track"><div class="fill" style="width:${Math.min(100, Math.max(0, b / g.target * 100)).toFixed(1)}%"></div></div>` : ''}</div>`;
      }).join('')}</div>
    </button>`;
  },
  categories() {
    const m = ui.month;
    const spend = [...spendByCategoryUSD(m)].sort((a, b) => b[1] - a[1]);
    if (!spend.length) return '';
    const exp = spend.reduce((s, [, v]) => s + v, 0);
    const rows = spend.slice(0, 6).map(([id, v]) => ({ label: `${cat(id)?.icon || '❔'} ${cat(id)?.name || 'Sin categoría'}`, v }));
    const rest = spend.slice(6).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) rows.push({ label: '➕ Otras categorías', v: rest });
    const max = Math.max(...rows.map(r => r.v)) || 1;
    return `<div class="card">
      <div class="card-title"><span>Gastos por categoría</span><span class="muted">${esc(monthLabel(m))}</span></div>
      <div class="bars">${rows.map(r => {
        const pct = exp > 0 ? Math.round(r.v / exp * 100) : 0;
        return `<div title="${esc(r.label)}: ${esc(money(inDisp(r.v)))} (${pct}%)">
          <div class="bar-top"><span class="name">${esc(r.label)}</span><span class="val">${esc(money(inDisp(r.v)))}<small>${pct}%</small></span></div>
          <div class="track"><div class="fill" style="width:${(r.v / max * 100).toFixed(1)}%"></div></div></div>`;
      }).join('')}</div>
    </div>`;
  },
  recent() {
    const recent = sortTxs(txsInMonth(ui.month)).slice(0, 5);
    let html = `<div class="section-title">Últimos movimientos</div>`;
    if (recent.length) {
      html += `<div class="card list-card">${recent.map(txItem).join('')}</div>
        <button type="button" class="btn" data-action="tab" data-tab="movimientos">Ver todos</button>`;
    } else {
      html += `<div class="card empty"><div class="e">🧾</div><strong>Sin movimientos en ${esc(monthName(ui.month))}</strong>Toca <b>+</b> o usa el registro rápido.</div>`;
    }
    return html;
  },
};

/* ---------------- Vistas ---------------- */

function viewInicio() {
  let html = '';
  if (state.txs.length === 0) {
    html += `<div class="banner"><span class="e">👋</span><div>
      <strong>¡Bienvenido!</strong> Pon el saldo actual de tus cuentas (en Bs, $, USDT…) y luego registra tus movimientos con <b>+</b> o con el registro rápido.
      <div><button type="button" data-action="tab" data-tab="cuentas">Configurar mis cuentas →</button></div></div></div>`;
  } else {
    const last = state.settings.lastBackup ? new Date(state.settings.lastBackup) : null;
    if ((!last || Date.now() - last.getTime() > 30 * 864e5) && state.txs.length >= 15) {
      html += `<div class="banner"><span class="e">💾</span><div>Tus datos viven solo en este iPhone. ${last ? 'Tu último respaldo tiene más de un mes.' : 'Aún no has hecho un respaldo.'}
        <div><button type="button" data-action="export-json">Hacer respaldo ahora →</button></div></div></div>`;
    }
  }
  if (!state.rates.auto && !(state.rates.manual?.VES > 0)) {
    html += `<div class="banner"><span class="e">💱</span><div>Aún no hay tasa del bolívar. Conéctate a internet y toca actualizar, o pon una tasa manual en Ajustes.
      <div><button type="button" data-action="refresh-rates">Actualizar tasas →</button></div></div></div>`;
  }
  for (const h of state.settings.home) if (h.on && HOME[h.id]) html += HOME[h.id]();
  return html;
}

function viewMovimientos() {
  const filters = [['todos', 'Todos'], ['gasto', 'Gastos'], ['ingreso', 'Ingresos'], ['transferencia', 'Transferencias']];
  return `<div class="search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
      <input type="search" id="q" placeholder="Buscar por nota, categoría o cuenta" value="${esc(ui.query)}" autocomplete="off" enterkeyhint="search" aria-label="Buscar movimientos">
    </div>
    <div class="pills" role="group" aria-label="Filtrar">${filters.map(([k, l]) =>
      `<button type="button" class="pill" data-action="filter" data-filter="${k}" aria-pressed="${ui.filter === k}">${l}</button>`).join('')}</div>
    <div id="txList">${txListHTML()}</div>`;
}

function txListHTML() {
  const q = norm(ui.query.trim());
  let list = txsInMonth(ui.month);
  if (ui.filter !== 'todos') list = list.filter(t => t.type === ui.filter);
  if (q) list = list.filter(t => norm([t.note, cat(t.categoryId)?.name, accName(t.accountId), t.toAccountId ? accName(t.toAccountId) : '', t.amount, t.currency].join(' ')).includes(q));
  if (!list.length) {
    return `<div class="card empty" style="margin-top:12px"><div class="e">🔍</div><strong>No hay movimientos</strong>${q || ui.filter !== 'todos' ? 'Prueba con otro filtro.' : 'Toca <b>+</b> para registrar uno.'}</div>`;
  }
  sortTxs(list);
  const groups = new Map();
  for (const t of list) { if (!groups.has(t.date)) groups.set(t.date, []); groups.get(t.date).push(t); }
  let inc = 0, exp = 0, html = '';
  for (const [date, items] of groups) {
    let net = 0;
    for (const t of items) {
      const u = txUSD(t) || 0;
      if (t.type === 'ingreso') { net += u; inc += u; } else if (t.type === 'gasto') { net -= u; exp += u; }
    }
    html += `<div class="day-head"><span>${esc(dayLabel(date))}</span><span class="num">${round2(net) ? esc(signed(inDisp(net))) : ''}</span></div>
      <div class="card list-card">${items.map(txItem).join('')}</div>`;
  }
  html += `<div class="month-sum"><span>${list.length} movimiento${list.length === 1 ? '' : 's'}</span>
    <span class="num">+${esc(money(inDisp(inc)))} · −${esc(money(inDisp(exp)))}</span></div>`;
  return html;
}

function viewReportes() {
  const m = ui.month, prev = shiftMonth(m, -1);
  const cur = monthTotalsUSD(m), pre = monthTotalsUSD(prev);
  let html = '';

  // Comparación con el mes anterior
  let lead;
  if (cur.exp === 0 && pre.exp === 0) lead = `Aún no hay gastos en ${esc(monthName(m))} ni en ${esc(monthName(prev))}.`;
  else if (pre.exp === 0) lead = `En ${esc(monthName(m))} llevas <b>${esc(money(inDisp(cur.exp)))}</b> en gastos. En ${esc(monthName(prev))} no registraste gastos.`;
  else {
    const ch = (cur.exp - pre.exp) / pre.exp * 100;
    const word = ch >= 0 ? `▲ ${Math.round(ch)}% más` : `▼ ${Math.round(-ch)}% menos`;
    lead = `En ${esc(monthName(m))} llevas <b>${esc(money(inDisp(cur.exp)))}</b> en gastos: <b>${word}</b> que en ${esc(monthName(prev))} (${esc(money(inDisp(pre.exp)))}).`;
  }
  const today = todayISO();
  const daysElapsed = monthOf(today) === m ? Number(today.slice(8)) : daysInMonth(m);
  const avg = cur.exp / Math.max(1, daysElapsed);
  html += `<div class="card"><p class="lead">${lead}</p>
    <p class="hint">Promedio diario: <b>${esc(money(inDisp(avg)))}</b>${monthOf(today) === m ? ` · a este ritmo cerrarías el mes en unos <b>${esc(money(inDisp(avg * daysInMonth(m))))}</b>` : ''}.</p>
    ${curSwitch()}</div>`;

  // Últimos 6 meses
  const months = [];
  for (let i = 5; i >= 0; i--) { const k = shiftMonth(m, -i); months.push({ key: k, label: monthShort(k), v: inDisp(monthTotalsUSD(k).exp) || 0 }); }
  html += `<div class="card"><div class="card-title"><span>Gastos de los últimos 6 meses</span><span class="muted">${esc(CUR[dispCur()].sym)}</span></div>${vbars(months, m)}</div>`;

  // Por semana del mes
  const weeks = [];
  const dim = daysInMonth(m);
  for (let w = 0; w * 7 < dim; w++) {
    const from = w * 7 + 1, to = Math.min(dim, from + 6);
    const v = txsInMonth(m).filter(t => t.type === 'gasto' && Number(t.date.slice(8)) >= from && Number(t.date.slice(8)) <= to)
      .reduce((s, t) => s + (txUSD(t) || 0), 0);
    weeks.push({ key: String(w), label: `${from}–${to}`, v: inDisp(v) || 0 });
  }
  const curWeek = monthOf(today) === m ? String(Math.floor((Number(today.slice(8)) - 1) / 7)) : '';
  html += `<div class="card"><div class="card-title"><span>Gastos por semana</span><span class="muted">días de ${esc(monthName(m))}</span></div>${vbars(weeks, curWeek)}</div>`;

  // Categorías vs mes anterior
  const a = spendByCategoryUSD(m), b = spendByCategoryUSD(prev);
  const ids = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => (a.get(y) || 0) - (a.get(x) || 0));
  if (ids.length) {
    html += `<div class="card"><div class="card-title"><span>Por categoría vs. mes anterior</span></div>
      <table class="cmp"><thead><tr><th>Categoría</th><th>${esc(monthShort(m))}</th><th>${esc(monthShort(prev))}</th><th>Cambio</th></tr></thead><tbody>
      ${ids.map(id => {
        const x = a.get(id) || 0, y = b.get(id) || 0;
        const d = y > 0 ? Math.round((x - y) / y * 100) : null;
        const dTxt = d == null ? (x > 0 ? 'nuevo' : '—') : d === 0 ? '=' : d > 0 ? `▲ ${d}%` : `▼ ${-d}%`;
        return `<tr><td>${esc(cat(id)?.icon || '❔')} ${esc(cat(id)?.name || 'Sin categoría')}</td><td>${esc(money(inDisp(x)))}</td><td class="muted">${esc(money(inDisp(y)))}</td><td class="delta">${dTxt}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  // Ingresos vs gastos
  html += `<div class="card"><div class="kv">
      <div><div class="k">Ingresos</div><div class="v pos">${esc(money(inDisp(cur.inc)))}</div></div>
      <div><div class="k">Gastos</div><div class="v">${esc(money(inDisp(cur.exp)))}</div></div>
      <div><div class="k">Ahorro</div><div class="v ${cur.bal < 0 ? 'neg' : ''}">${cur.inc > 0 ? Math.round(cur.bal / cur.inc * 100) + '%' : '—'}</div></div>
    </div><p class="hint">El ahorro es la parte de tus ingresos que no gastaste este mes.</p></div>`;
  return html;
}

function viewPlanes() {
  const tabs = [['presupuestos', 'Presupuestos'], ['metas', 'Metas'], ['pagos', 'Pagos y cobros']];
  let html = `<div class="seg small" role="tablist">${tabs.map(([k, l]) =>
    `<label><input type="radio" name="plantab" data-action="plan-tab" data-plan="${k}" ${ui.plan === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  if (ui.plan === 'presupuestos') html += planPresupuestos();
  else if (ui.plan === 'metas') html += planMetas();
  else html += planPagos();
  return html;
}

function planPresupuestos() {
  const m = ui.month;
  const spendMap = spendByCategoryUSD(m);
  const expenseCats = state.categories.filter(c => c.type === 'gasto');
  const withBudget = expenseCats.filter(c => c.budget > 0).sort((a, b) => (spendMap.get(b.id) || 0) / b.budget - (spendMap.get(a.id) || 0) / a.budget);
  const without = expenseCats.filter(c => !(c.budget > 0));
  let html = '';
  if (withBudget.length) {
    const total = withBudget.reduce((s, c) => s + c.budget, 0);
    const spent = withBudget.reduce((s, c) => s + (spendMap.get(c.id) || 0), 0);
    const left = total - spent;
    let perDay = '';
    const today = todayISO();
    if (monthOf(today) === m) {
      const rem = daysInMonth(m) - Number(today.slice(8)) + 1;
      perDay = left > 0 ? `Quedan ${rem} día${rem === 1 ? '' : 's'}: puedes gastar unos <b>${esc(money(inDisp(left / rem)))}</b> al día en estas categorías.` : 'Ya usaste todo el presupuesto de este mes.';
    }
    html += `<div class="card"><div class="kv">
        <div><div class="k">Presupuesto</div><div class="v">${esc(money(inDisp(total)))}</div></div>
        <div><div class="k">Gastado</div><div class="v">${esc(money(inDisp(spent)))}</div></div>
        <div><div class="k">${left >= 0 ? 'Disponible' : 'Excedido'}</div><div class="v ${left < 0 ? 'neg' : 'pos'}">${esc(money(inDisp(Math.abs(left))))}</div></div>
      </div>${perDay ? `<p class="hint">${perDay}</p>` : ''}${curSwitch()}</div>
      <div class="section-title">Por categoría · toca para cambiar el límite</div>
      <div class="card">${withBudget.map(c => {
        const s = spendMap.get(c.id) || 0;
        const { st, html: bar } = meter(s, c.budget);
        const l = c.budget - s;
        return `<button type="button" class="budget-row" data-action="edit-budget" data-id="${esc(c.id)}">
          <div class="bar-top"><span class="name">${esc(c.icon)} ${esc(c.name)}</span><span class="val">${esc(money(inDisp(s)))}<small>de ${esc(money(inDisp(c.budget)))}</small></span></div>
          ${bar}<div class="budget-meta"><span class="status ${st.cls}"><i>${st.icon}</i> ${st.text}</span>
          <span class="num">${l >= 0 ? 'Quedan ' + esc(money(inDisp(l))) : 'Te pasaste ' + esc(money(inDisp(-l)))}</span></div></button>`;
      }).join('')}</div>`;
  } else {
    html += `<div class="card empty"><div class="e">🎯</div><strong>Define tus límites mensuales</strong>Ponle un tope a las categorías donde quieras cuidar tu gasto. Se repite cada mes.</div>`;
  }
  if (without.length) {
    html += `<div class="section-title">Sin presupuesto</div><div class="card list-card">${without.map(c => `<button type="button" class="row" data-action="edit-budget" data-id="${esc(c.id)}">
        <span class="tx-icon" aria-hidden="true">${esc(c.icon)}</span>
        <span class="grow"><span class="title">${esc(c.name)}</span><br><span class="sub">Gastado este mes: ${esc(money(inDisp(spendMap.get(c.id) || 0)))}</span></span>
        <span class="end" style="color:var(--accent);font-weight:600">Definir</span></button>`).join('')}</div>`;
  }
  return html;
}

function planMetas() {
  const goals = state.accounts.filter(isApartado);
  let html = `<p class="hint" style="margin:6px 4px 12px">Las metas y apartados (como tu fondo de emergencia) guardan dinero <b>aparte</b>: no se suman a tu balance principal. Aporta o retira con una transferencia desde tus cuentas.</p>`;
  if (goals.length) {
    html += `<div class="card">${goals.map(g => {
      const b = accountBalance(g.id);
      let meta = '';
      if (g.target > 0) {
        const pct = Math.max(0, Math.min(100, b / g.target * 100));
        let extra = '';
        if (g.deadline && b < g.target) {
          const months = Math.max(1, Math.ceil(daysBetween(todayISO(), g.deadline) / 30));
          extra = daysBetween(todayISO(), g.deadline) < 0 ? ' · fecha vencida' : ` · aparta ${money((g.target - b) / months, g.currency)}/mes para llegar`;
        }
        meta = `<div class="track" style="margin-top:6px"><div class="fill" style="width:${pct.toFixed(1)}%"></div></div>
          <div class="budget-meta"><span>${Math.round(pct)}% de ${esc(money(g.target, g.currency))}</span><span>${g.deadline ? esc(parseISO(g.deadline).toLocaleDateString('es-VE', { day: 'numeric', month: 'short', year: 'numeric' })) : ''}${esc(extra)}</span></div>`;
      }
      return `<div class="goal-wrap"><button type="button" class="goal" data-action="edit-account" data-id="${esc(g.id)}">
          <div class="bar-top"><span class="name"><b>${esc(g.icon || '🎯')} ${esc(g.name)}</b></span><span class="val"><b>${esc(money(b, g.currency))}</b></span></div>${meta}</button>
        <div class="goal-actions">
          <button type="button" class="btn" data-action="goal-in" data-id="${esc(g.id)}">＋ Aportar</button>
          <button type="button" class="btn" data-action="goal-out" data-id="${esc(g.id)}">− Retirar</button>
        </div></div>`;
    }).join('')}</div>`;
  } else {
    html += `<div class="card empty"><div class="e">🛟</div><strong>Crea tu primera meta</strong>Por ejemplo: fondo de emergencia, viaje, teléfono nuevo.</div>`;
  }
  html += `<button type="button" class="btn primary" data-action="new-goal">Nueva meta o apartado</button>`;
  return html;
}

function planPagos() {
  const list = upcoming(null);
  let html = '';
  const due7 = list.filter(s => daysBetween(todayISO(), s.due) <= 7);
  if (due7.length) {
    const toPay = due7.filter(s => s.kind === 'pagar').reduce((s, x) => s + (toUSD(x.amount, x.currency) || 0), 0);
    const toGet = due7.filter(s => s.kind === 'cobrar').reduce((s, x) => s + (toUSD(x.amount, x.currency) || 0), 0);
    html += `<div class="card"><div class="kv">
      <div><div class="k">Por pagar (7 días)</div><div class="v">${esc(money(inDisp(toPay)))}</div></div>
      <div><div class="k">Por cobrar (7 días)</div><div class="v pos">${esc(money(inDisp(toGet)))}</div></div>
      <div><div class="k">Pendientes</div><div class="v">${due7.length}</div></div></div></div>`;
  }
  if (list.length) {
    const groups = new Map();
    for (const s of list) {
      const n = daysBetween(todayISO(), s.due);
      const g = n < 0 ? 'Vencidos' : n <= 7 ? 'Esta semana' : monthOf(s.due) === monthOf(todayISO()) ? 'Más adelante este mes' : cap(monthLabel(monthOf(s.due)));
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(s);
    }
    for (const [g, items] of groups) {
      html += `<div class="section-title">${esc(g)}</div><div class="card list-card">${items.map(s => {
        const d = dueLabel(s.due);
        const rep = { semanal: 'cada semana', quincenal: 'cada 15 días', mensual: 'cada mes' }[s.repeat] || 'una vez';
        return `<button type="button" class="row" data-action="open-sched" data-id="${esc(s.id)}">
          <span class="tx-icon" aria-hidden="true">${s.kind === 'cobrar' ? '⬇️' : '⬆️'}</span>
          <span class="grow"><span class="title">${esc(s.name)}</span><br><span class="sub"><span class="due ${d.cls}">${esc(d.text)}</span> · ${esc(rep)}${s.remaining ? ` · quedan ${s.remaining} cuota${s.remaining === 1 ? '' : 's'}` : ''}</span></span>
          <span class="end ${s.kind === 'cobrar' ? 'pos' : ''}">${esc(money(s.amount, s.currency))}</span></button>`;
      }).join('')}</div>`;
    }
  } else {
    html += `<div class="card empty"><div class="e">📅</div><strong>Sin pagos ni cobros programados</strong>Agrega alquiler, servicios, cuotas, préstamos o lo que te deben.</div>`;
  }
  html += `<button type="button" class="btn primary" data-action="new-sched">Nuevo pago o cobro</button>`;
  return html;
}

function viewCuentas() {
  const { usd, missing, apartadoUSD } = consolidated();
  const normal = state.accounts.filter(a => !isApartado(a));
  const goals = state.accounts.filter(isApartado);
  const row = a => {
    const t = ACCOUNT_TYPES[a.type] || ACCOUNT_TYPES.efectivo;
    const b = accountBalance(a.id);
    let end, sub = `${t.label} · ${a.currency}`;
    if (a.type === 'credito') {
      end = b < 0 ? `<span class="neg">Debes ${esc(money(-b, a.currency))}</span>` : `<span class="pos">${esc(money(b, a.currency))} a favor</span>`;
      if (a.limit > 0) sub += ` · Disponible ${money(a.limit + Math.min(b, 0), a.currency)}`;
    } else {
      end = `<span class="${b < 0 ? 'neg' : ''}">${esc(money(b, a.currency))}</span>`;
      if (a.currency !== dispCur() && perUSD(a.currency)) end += `<br><span class="sub">≈ ${esc(money(convert(b, a.currency, dispCur())))}</span>`;
    }
    return `<button type="button" class="row" data-action="edit-account" data-id="${esc(a.id)}">
      <span class="tx-icon" aria-hidden="true">${esc(a.icon || t.icon)}</span>
      <span class="grow"><span class="title">${esc(a.name)}</span><br><span class="sub">${esc(sub)}</span></span>
      <span class="end">${end}</span></button>`;
  };
  let html = `<div class="card hero"><div class="label">Patrimonio neto</div>
    <div class="big ${usd < 0 ? 'neg' : ''}">${esc(money(inDisp(usd)))}</div>
    <div class="sub">Lo que tienes menos lo que debes en tarjetas${missing ? ' · falta la tasa de alguna moneda' : ''}</div>${curSwitch()}</div>`;
  if (normal.length) html += `<div class="card list-card">${normal.map(row).join('')}</div>`;
  html += `<button type="button" class="btn primary" data-action="adjust-picker">Cuadrar saldos con el banco</button>
    <button type="button" class="btn" data-action="new-account">Agregar cuenta</button>`;
  if (goals.length) html += `<div class="section-title">Metas y apartados · ${esc(money(inDisp(apartadoUSD)))} (no suman al balance)</div><div class="card list-card">${goals.map(row).join('')}</div>`;
  html += `<p class="hint">💡 Para pagar tu tarjeta, cambiar dólares a bolívares o pasar a Binance, registra una <b>Transferencia</b>: así no cuenta como gasto. Si las monedas son distintas, la app te pide cuánto recibiste.</p>`;
  return html;
}

function viewAjustes() {
  const last = state.settings.lastBackup ? new Date(state.settings.lastBackup).toLocaleDateString('es-VE', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Nunca';
  const catRows = type => state.categories.filter(c => c.type === type).map(c =>
    `<button type="button" class="row" data-action="edit-category" data-id="${esc(c.id)}">
      <span class="tx-icon" aria-hidden="true">${esc(c.icon)}</span><span class="grow"><span class="title">${esc(c.name)}</span></span>
      <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>`).join('');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const a = state.rates.auto;
  const home = state.settings.home;
  const up = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
  const down = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

  return `
  ${standalone ? '' : `<div class="banner"><span class="e">📲</span><div><strong>Instálala en tu iPhone:</strong> en Safari toca <b>Compartir</b> → <b>Agregar a pantalla de inicio</b>.</div></div>`}

  <div class="section-title">Moneda y tasas</div>
  <div class="card">
    <label class="row" style="padding-top:0"><span class="grow"><span class="title">Ver totales en</span></span>
      <select id="dispSel">${CUR_ORDER.map(c => `<option value="${c}" ${c === state.settings.displayCurrency ? 'selected' : ''}>${CUR[c].sym} · ${CUR[c].name}</option>`).join('')}</select></label>
    <label class="row"><span class="grow"><span class="title">Tasa para bolívares</span><br><span class="sub">Se usa para convertir Bs ⇄ $</span></span>
      <select id="srcSel"><option value="oficial" ${state.rates.source !== 'paralelo' ? 'selected' : ''}>BCV (oficial)</option><option value="paralelo" ${state.rates.source === 'paralelo' ? 'selected' : ''}>Paralelo</option></select></label>
    <div class="small-meta"><span>BCV ${rateFmt(a?.VES?.oficial)} · Paralelo ${rateFmt(a?.VES?.paralelo)} Bs/$<br>${esc(ratesAge())} · fuente: ve.dolarapi.com</span><button type="button" data-action="refresh-rates">Actualizar</button></div>
  </div>
  <div class="card">
    <div class="card-title"><span>Tasas manuales</span><span class="muted">unidades por 1 $</span></div>
    <p class="hint" style="margin:0 0 6px">Si escribes una, reemplaza a la automática. Déjala vacía para usar la automática.</p>
    ${['VES', 'USDT', 'EUR', 'COP'].map(c => `<label class="rate-row"><span>${CUR[c].sym} · ${CUR[c].name}<br><span class="sub muted">${perUSD(c) ? 'Ahora: ' + rateFmt(perUSD(c)) : 'Sin tasa'}</span></span>
      <input inputmode="decimal" data-manual="${c}" placeholder="${c === 'USDT' ? '1' : 'auto'}" value="${state.rates.manual?.[c] > 0 && !(c === 'USDT' && state.rates.manual[c] === 1) ? esc(amountForInput(state.rates.manual[c])) : ''}"></label>`).join('')}
  </div>

  <div class="section-title">Pantalla de inicio (tus "widgets")</div>
  <div class="card">${home.map((h, i) => `<div class="toggle-row">
      <input type="checkbox" id="home-${h.id}" data-home-toggle="${h.id}" ${h.on ? 'checked' : ''}>
      <label class="grow" for="home-${h.id}">${esc(HOME_CARDS[h.id])}</label>
      <button type="button" class="mini-btn" data-action="home-move" data-id="${h.id}" data-dir="-1" aria-label="Subir" ${i === 0 ? 'disabled' : ''}>${up}</button>
      <button type="button" class="mini-btn" data-action="home-move" data-id="${h.id}" data-dir="1" aria-label="Bajar" ${i === home.length - 1 ? 'disabled' : ''}>${down}</button>
    </div>`).join('')}</div>

  <div class="section-title">Categorías de gasto</div><div class="card list-card">${catRows('gasto')}</div>
  <div class="section-title">Categorías de ingreso</div><div class="card list-card">${catRows('ingreso')}</div>
  <button type="button" class="btn" data-action="new-category">Agregar categoría</button>

  <div class="section-title">Respaldo</div>
  <div class="card">
    <div style="font-size:14px;color:var(--text-2)">Tus datos se guardan <b style="color:var(--text)">solo en este dispositivo</b>. Guarda un respaldo en Archivos o iCloud Drive de vez en cuando.<br>Último respaldo: <b style="color:var(--text)">${esc(last)}</b></div>
    <button type="button" class="btn primary" data-action="export-json">Exportar respaldo</button>
    <button type="button" class="btn" data-action="import-json">Restaurar desde respaldo</button>
    <button type="button" class="btn" data-action="export-csv">Exportar movimientos a CSV (Excel / Numbers)</button>
  </div>

  <div class="section-title">Zona de peligro</div>
  <button type="button" class="btn danger" data-action="reset-all">Borrar todos mis datos</button>
  <p class="foot">Gestión y Finanzas · versión ${APP_VERSION}<br>${state.txs.length} movimientos guardados</p>`;
}

const VIEWS = { inicio: viewInicio, movimientos: viewMovimientos, reportes: viewReportes, planes: viewPlanes, cuentas: viewCuentas, ajustes: viewAjustes };

function render() {
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-current', b.dataset.tab === ui.tab ? 'page' : 'false'));
  $('#title').textContent = TITLES[ui.tab];
  const showMonth = ['inicio', 'movimientos', 'reportes'].includes(ui.tab) || (ui.tab === 'planes' && ui.plan === 'presupuestos');
  $('#monthNav').hidden = !showMonth;
  $('#monthLabel').textContent = monthLabel(ui.month) + (ui.month === monthOf(todayISO()) ? '' : ' ↺');
  $('#view').innerHTML = VIEWS[ui.tab]();
  $('#fab').hidden = ui.tab === 'ajustes';
}

/* ---------------- Hoja de formulario ---------------- */

function openSheet({ title, body, submitLabel = 'Guardar', onSubmit, danger, onOpen, noCancel }) {
  const d = $('#sheet');
  d.innerHTML = `<form class="sheet-form" novalidate>
    <div class="sheet-head">
      ${noCancel ? '<span></span>' : '<button type="button" class="link" data-close>Cancelar</button>'}
      <h2 id="sheetTitle">${esc(title)}</h2>
      <button type="submit" class="link strong">${esc(submitLabel)}</button>
    </div>
    <div class="sheet-body">${body}
      <p class="form-error" hidden></p>
      ${(danger ? [].concat(danger) : []).map((x, i) => `<button type="button" class="btn ${x.primary ? 'primary' : x.plain ? '' : 'danger'}" data-extra="${i}">${esc(x.label)}</button>`).join('')}
    </div>
  </form>`;
  const form = d.querySelector('form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const err = onSubmit ? onSubmit(form) : null;
    if (err) { showFormError(form, err); return; }
    closeSheet();
  });
  d.querySelector('[data-close]')?.addEventListener('click', closeSheet);
  (danger ? [].concat(danger) : []).forEach((x, i) => d.querySelector(`[data-extra="${i}"]`).addEventListener('click', () => { if (x.onClick() !== false) closeSheet(); }));
  d.showModal();
  if (onOpen) onOpen(form);
  return form;
}
function showFormError(form, msg) { const p = form.querySelector('.form-error'); p.textContent = msg; p.hidden = false; }
function closeSheet() { const d = $('#sheet'); if (d.open) d.close(); }
const checked = (form, name) => form.querySelector(`input[name="${name}"]:checked`)?.value;

/* ---- Movimiento ---- */

function accountOptions(selected, exclude, { includeGoals = true } = {}) {
  return state.accounts.filter(a => a.id !== exclude && (includeGoals || !isApartado(a))).map(a =>
    `<option value="${esc(a.id)}" ${a.id === selected ? 'selected' : ''}>${esc(a.icon || ACCOUNT_TYPES[a.type]?.icon || '')} ${esc(a.name)} (${esc(a.currency)})</option>`).join('');
}
function defaultDate() { const today = todayISO(); return monthOf(today) === ui.month ? today : `${ui.month}-01`; }

/**
 * prefill: datos para un movimiento nuevo (registro rápido, pago programado, aporte a meta).
 * opts.onSaved(rec): se llama después de guardar.
 */
function openTxForm(existing, prefill = {}, opts = {}) {
  if (!state.accounts.length) { toast('Primero agrega una cuenta'); ui.tab = 'cuentas'; render(); return; }
  const isNew = !existing;
  const lastAcc = acc(state.settings.lastAccountId) && !isApartado(acc(state.settings.lastAccountId)) ? state.settings.lastAccountId : (state.accounts.find(a => !isApartado(a)) || state.accounts[0]).id;
  const t = existing ? { ...existing } : {
    type: 'gasto', amount: '', date: defaultDate(), categoryId: null, accountId: lastAcc, toAccountId: null, toAmount: null, note: '', ...prefill,
  };
  const types = [['gasto', 'Gasto'], ['ingreso', 'Ingreso'], ['transferencia', 'Transferencia']];
  const body = `
    <div class="seg" role="radiogroup" aria-label="Tipo de movimiento">${types.map(([v, l]) =>
      `<label><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label class="amount-field ${t.type}"><span class="cur" id="curSym"></span>
      <input name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(amountForInput(t.amount))}" aria-label="Monto"></label>
    <div class="equiv" id="equiv"></div>
    <div class="field" id="catField"><span class="field-label">Categoría</span><div class="chips" id="catChips"></div></div>
    <div class="two">
      <div class="field"><label for="fAcc" id="fAccLabel">Cuenta</label><select id="fAcc" name="accountId">${accountOptions(t.accountId)}</select></div>
      <div class="field"><label for="fDate">Fecha</label><input type="date" id="fDate" name="date" value="${esc(t.date)}" required></div>
    </div>
    <div class="field" id="toField"><label for="fTo">Hacia la cuenta</label><select id="fTo" name="toAccountId"></select></div>
    <div class="field" id="toAmtField"><label for="fToAmt" id="fToAmtLabel">Monto recibido</label>
      <input id="fToAmt" name="toAmount" inputmode="decimal" autocomplete="off" value="${t.toAmount != null && existing ? esc(amountForInput(t.toAmount)) : ''}">
      <div class="field-help" id="toAmtHelp"></div></div>
    <div class="field"><label for="fNote">Nota</label><input id="fNote" name="note" maxlength="120" placeholder="Opcional: ¿en qué fue?" value="${esc(t.note)}"></div>`;

  openSheet({
    title: isNew ? 'Nuevo movimiento' : 'Editar movimiento',
    body,
    onOpen(form) {
      let toAmtTouched = !!existing;
      const fromCur = () => acc(form.accountId.value)?.currency || 'USD';
      const toCur = () => acc(form.toAccountId.value)?.currency || fromCur();
      const updEquiv = () => {
        const c = fromCur();
        const n = parseAmount(form.amount.value);
        $('#curSym', form).textContent = CUR[c]?.sym || c;
        const others = usedCurrencies().filter(x => x !== c && perUSD(x));
        $('#equiv', form).textContent = n > 0 && perUSD(c) ? '≈ ' + others.slice(0, 3).map(x => money(convert(n, c, x), x)).join(' · ') : '';
        const isT = checked(form, 'type') === 'transferencia';
        const diff = isT && toCur() !== c;
        $('#toAmtField', form).hidden = !diff;
        if (diff) {
          $('#fToAmtLabel', form).textContent = `Monto recibido en ${CUR[toCur()]?.sym || toCur()}`;
          const sug = n > 0 ? convert(n, c, toCur()) : null;
          if (!toAmtTouched && sug != null) form.toAmount.value = amountForInput(round2(sug));
          const got = parseAmount(form.toAmount.value);
          $('#toAmtHelp', form).textContent = n > 0 && got > 0
            ? `Tasa de este cambio: ${rateFmt(Math.max(got / n, n / got))} ${got > n ? `${toCur()} por ${c}` : `${c} por ${toCur()}`}`
            : 'Se calcula con la tasa del día; cámbialo si recibiste otra cantidad.';
        }
      };
      const sync = () => {
        const type = checked(form, 'type');
        form.querySelector('.amount-field').className = 'amount-field ' + type;
        const isT = type === 'transferencia';
        $('#catField', form).hidden = isT;
        $('#toField', form).hidden = !isT;
        $('#fAccLabel', form).textContent = isT ? 'Desde' : 'Cuenta';
        if (isT) {
          const keep = form.toAccountId.value || t.toAccountId;
          form.toAccountId.innerHTML = accountOptions(keep, form.accountId.value);
          if (!form.toAccountId.value && form.toAccountId.options.length) form.toAccountId.selectedIndex = 0;
        } else {
          const selected = checked(form, 'categoryId') || t.categoryId;
          $('#catChips', form).innerHTML = state.categories.filter(c => c.type === type).map(c => `<label class="chip">
              <input type="radio" name="categoryId" value="${esc(c.id)}" ${c.id === selected ? 'checked' : ''}>
              <span><span class="e" aria-hidden="true">${esc(c.icon)}</span>${esc(c.name)}</span></label>`).join('');
        }
        updEquiv();
      };
      form.addEventListener('change', e => { if (['type', 'accountId', 'toAccountId'].includes(e.target.name)) { if (e.target.name !== 'type') toAmtTouched = false; sync(); } });
      form.amount.addEventListener('input', updEquiv);
      form.toAmount.addEventListener('input', () => { toAmtTouched = true; updEquiv(); });
      sync();
      if (isNew && !prefill.amount) form.amount.focus();
    },
    onSubmit(form) {
      const type = checked(form, 'type');
      const amount = round2(parseAmount(form.amount.value));
      if (!(amount > 0)) return 'Escribe un monto mayor a cero.';
      const date = form.date.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Elige una fecha.';
      const accountId = form.accountId.value;
      const a = acc(accountId);
      if (!a) return 'Elige una cuenta.';
      const rec = {
        id: existing?.id || uid(), type, amount, currency: a.currency, date, accountId,
        note: form.note.value.trim(), createdAt: existing?.createdAt || Date.now(), categoryId: null, toAccountId: null, toAmount: null,
      };
      // Valor en USD con la tasa de hoy (se conserva al editar si no cambió monto ni moneda)
      rec.usd = existing && existing.amount === amount && existing.currency === a.currency && existing.usd != null ? existing.usd : (a.currency === 'USD' ? amount : toUSD(amount, a.currency));
      if (rec.usd != null) rec.usd = Math.round(rec.usd * 10000) / 10000;
      if (type === 'transferencia') {
        const to = acc(form.toAccountId.value);
        if (!to || to.id === accountId) return 'Elige una cuenta destino diferente.';
        rec.toAccountId = to.id;
        if (to.currency === a.currency) rec.toAmount = amount;
        else {
          const got = round2(parseAmount(form.toAmount.value));
          if (!(got > 0)) return 'Escribe cuánto recibiste en la otra moneda.';
          rec.toAmount = got;
        }
      } else {
        const cid = checked(form, 'categoryId');
        if (!cat(cid)) return 'Elige una categoría.';
        rec.categoryId = cid;
      }
      if (isNew) state.txs.push(rec); else state.txs[state.txs.findIndex(x => x.id === rec.id)] = rec;
      if (!isApartado(a)) state.settings.lastAccountId = accountId;
      if (opts.onSaved) opts.onSaved(rec);
      save();
      if (monthOf(date) !== ui.month && !opts.keepMonth) ui.month = monthOf(date);
      render();
      toast(isNew ? 'Movimiento guardado' : 'Cambios guardados');
    },
    danger: isNew ? null : { label: 'Eliminar movimiento', onClick() {
      if (!confirm('¿Eliminar este movimiento?')) return false;
      state.txs = state.txs.filter(x => x.id !== existing.id); save(); render(); toast('Movimiento eliminado');
    } },
  });
}

/* ---- Registro rápido por texto / voz ---- */

const KEYWORDS = {
  comida: ['almuerzo', 'desayuno', 'cena', 'comida', 'restaurant', 'arepa', 'empanada', 'hamburguesa', 'pizza', 'cafe', 'pollo', 'perro caliente', 'cachapa', 'delivery', 'pedidosya'],
  mercado: ['mercado', 'super', 'supermercado', 'viveres', 'abasto', 'bodega', 'charcuteria', 'carniceria', 'panaderia', 'compras'],
  transporte: ['gasolina', 'taxi', 'pasaje', 'uber', 'yummy', 'ridery', 'bus', 'buseta', 'carrito', 'metro', 'estacionamiento', 'mototaxi', 'peaje', 'mecanico', 'carro'],
  vivienda: ['alquiler', 'renta', 'condominio', 'casa', 'apartamento'],
  servicios: ['luz', 'agua', 'gas', 'aseo', 'corpoelec', 'hidro'],
  'telefono e internet': ['internet', 'telefono', 'saldo', 'recarga', 'cantv', 'movistar', 'digitel', 'movilnet', 'netuno', 'datos moviles'],
  suscripciones: ['netflix', 'spotify', 'youtube', 'disney', 'suscripcion', 'icloud', 'chatgpt', 'prime video', 'hbo'],
  salud: ['farmacia', 'medicina', 'medicinas', 'doctor', 'consulta', 'clinica', 'examen', 'odontologo', 'dentista'],
  diversion: ['cine', 'fiesta', 'salida', 'rumba', 'cerveza', 'birra', 'bar', 'playa', 'paseo', 'juego'],
  ropa: ['ropa', 'zapatos', 'camisa', 'pantalon', 'franela', 'vestido'],
  educacion: ['curso', 'libro', 'universidad', 'colegio', 'matricula', 'clases'],
  regalos: ['regalo', 'cumpleanos'],
  sueldo: ['sueldo', 'salario', 'quincena', 'nomina', 'pago del trabajo'],
  freelance: ['freelance', 'cliente', 'proyecto', 'trabajito', 'tigre'],
  remesas: ['remesa', 'me mandaron', 'me enviaron', 'zelle'],
};

function parseQuick(text) {
  const raw = text.trim();
  const t = norm(raw);
  const out = { note: raw ? cap(raw) : '' };
  out.type = /\b(cobr|recib|me pagaron|me deposit|me transfir|ingres|gane|vend|me mandaron|me enviaron|sueldo|salario|quincena)/.test(t) ? 'ingreso' : 'gasto';
  // Monto (admite "5 mil", "2,5", "1.200")
  const m = t.match(/(\d+(?:[.,]\d+)*)\s*(mil|k)?\b/);
  if (m) { let n = parseAmount(m[1]); if (m[2]) n *= 1000; if (n > 0) out.amount = n; }
  // Moneda
  let cur = null;
  if (/\b(usdt|tether|binance)\b/.test(t)) cur = 'USDT';
  else if (/\b(bs|bolivares|bolivar|bolos|bs\.)\b/.test(t)) cur = 'VES';
  else if (/\b(euros?|eur)\b|€/.test(t)) cur = 'EUR';
  else if (/\b(dolares|dolar|usd|verdes|lechugas)\b|\$/.test(t)) cur = 'USD';
  else if (/\b(pesos?|cop)\b/.test(t)) cur = 'COP';
  // Categoría: primero por nombre exacto, luego por palabras clave
  const cats = state.categories.filter(c => c.type === out.type);
  let found = cats.find(c => t.includes(norm(c.name)));
  if (!found) {
    for (const [name, words] of Object.entries(KEYWORDS)) {
      if (words.some(w => new RegExp(`\\b${w}(s|es)?\\b`).test(t))) {
        found = cats.find(c => { const n = norm(c.name); return n === name || n.includes(name) || words.includes(n); });
        if (found) break;
      }
    }
  }
  if (found) out.categoryId = found.id;
  // Cuenta: por nombre, luego por moneda
  const accs = state.accounts.filter(a => !isApartado(a));
  let account = accs.find(a => t.includes(norm(a.name)));
  if (!account && cur) {
    const last = acc(state.settings.lastAccountId);
    account = last && last.currency === cur && !isApartado(last) ? last : accs.find(a => a.currency === cur && a.type !== 'credito') || accs.find(a => a.currency === cur);
  }
  if (account) out.accountId = account.id;
  // Fecha: "ayer"
  if (/\bayer\b/.test(t)) out.date = addDays(todayISO(), -1);
  else if (/\b(antier|anteayer)\b/.test(t)) out.date = addDays(todayISO(), -2);
  return out;
}

/* ---- Notificaciones del banco / Binance (SMS, correo o push copiados) ---- */

const BANKS = [
  ['banesco', ['banesco']], ['mercantil', ['mercantil']], ['provincial', ['provincial', 'bbva']],
  ['venezuela', ['bdv', 'banco de venezuela', 'bco de vzla', 'bcodevenezuela']], ['bnc', ['bnc', 'nacional de credito']],
  ['bancamiga', ['bancamiga']], ['bicentenario', ['bicentenario']], ['tesoro', ['banco del tesoro', 'tesoro']],
  ['exterior', ['exterior']], ['plaza', ['banco plaza']], ['sofitasa', ['sofitasa']], ['banplus', ['banplus']],
  ['100%', ['100% banco', '100 banco']], ['activo', ['banco activo']], ['caroni', ['caroni']], ['bfc', ['bfc', 'fondo comun']],
  ['binance', ['binance']], ['zinli', ['zinli']], ['paypal', ['paypal']], ['wally', ['wally']], ['zelle', ['zelle']],
  ['reserve', ['reserve']], ['airtm', ['airtm']], ['kontigo', ['kontigo']],
];
const MERCHANT_KEYWORDS = {
  salud: ['farmatodo', 'locatel', 'farmacia', 'farmahorro', 'xana'],
  mercado: ['gama', 'madeirense', 'plaza s', 'plazas', 'excelsior', 'forum', 'luvebras', 'unicasa', 'hiper', 'automercado', 'supermercado', 'bodegon', 'makro', 'el patio'],
  comida: ['mcdonald', 'wendy', 'arturo', 'burger', 'pizza', 'kfc', 'subway', 'tropi', 'church', 'restaurant', 'cafe', 'panaderia', 'pedidosya', 'yummy food'],
  transporte: ['pdv', 'estacion de servicio', 'gasolinera', 'uber', 'ridery', 'yummy rides', 'peaje', 'estacionamiento'],
  'telefono e internet': ['cantv', 'movistar', 'digitel', 'movilnet', 'inter ', 'simple tv', 'netuno', 'airtek', 'fibex', 'thundernet'],
  suscripciones: ['netflix', 'spotify', 'youtube', 'disney', 'apple.com', 'icloud', 'openai', 'google'],
  servicios: ['corpoelec', 'hidrocapital', 'hidrolago', 'aseo urbano'],
};

function looksLikeNotification(text) {
  const t = norm(text);
  return t.length > 35 || /\bref|pago ?movil|tdd|tdc|abono|debito|credito|acredit|transferencia|\btarjeta|binance|zinli|banesco|mercantil|bdv|provincial/.test(t);
}

/** Interpreta un SMS/correo/push del banco. Devuelve datos para el formulario + referencia. */
function parseNotification(text) {
  const raw = text.replace(/\s+/g, ' ').trim();
  const t = norm(raw);
  const out = {};
  // Tipo: el primer verbo que aparezca manda
  const inc = t.search(/recib|abono|acredit|credito a su|credito en su|te enviaron|ha recibido|deposito recibido|transferencia recibida|reintegro|devolucion|reembolso|cobro recibido|received|deposit/);
  const exp = t.search(/compra|consumo|debito|debitado|cargo|retiro|enviaste|enviado|has enviado|pagaste|realizaste un pago|pago realizado|pago a |transferencia enviada|transferiste|pago de |sent|withdraw|purchase/);
  out.type = inc >= 0 && (exp < 0 || inc < exp) ? 'ingreso' : 'gasto';
  // Monto pegado a un símbolo de moneda (evita teléfonos y referencias)
  const curOf = s => { s = norm(s).replace(/\./g, ''); return /^(bs|bss|ves|bsd|bsf)$/.test(s) ? 'VES' : s === 'usdt' ? 'USDT' : /^(usd|\$|us\$|dolares)$/.test(s) ? 'USD' : /^(eur|€|euros)$/.test(s) ? 'EUR' : null; };
  const num = '(\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
  let m = raw.match(new RegExp(`(bs\\.?\\s?s?\\.?|ves|usdt|us\\$|usd|\\$|eur|€)\\s*${num}`, 'i'));
  let cur = null, amount = NaN;
  if (m) { cur = curOf(m[1].replace(/\s/g, '')); amount = parseAmount(m[2]); }
  if (!(amount > 0)) {
    m = raw.match(new RegExp(`${num}\\s*(bs\\.?|ves|usdt|usd|dolares|eur|euros)\\b`, 'i'));
    if (m) { amount = parseAmount(m[1]); cur = curOf(m[2]); }
  }
  if (!(amount > 0)) { const q = parseQuick(raw); amount = q.amount; cur = cur || null; }
  if (amount > 0) out.amount = amount;
  // Cuenta: por nombre del banco que aparezca, luego por moneda
  const accs = state.accounts.filter(a => !isApartado(a));
  let account = null;
  for (const [key, words] of BANKS) {
    if (words.some(w => t.includes(w))) {
      account = accs.find(a => norm(a.name).includes(key) || words.some(w => norm(a.name).includes(w)));
      if (account) break;
      if (!cur && ['binance'].includes(key)) cur = 'USDT';
      if (!cur && ['zinli', 'paypal', 'wally', 'zelle', 'reserve', 'airtm', 'kontigo'].includes(key)) cur = 'USD';
    }
  }
  if (!cur) cur = account ? account.currency : 'VES';
  if (!account) account = accs.find(a => a.currency === cur && (a.type === 'banco' || a.type === 'billetera')) || accs.find(a => a.currency === cur);
  if (account) out.accountId = account.id;
  // Fecha dd/mm/aa o dd-mm-aaaa
  const d = raw.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
  if (d) {
    const y = d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3]);
    const iso = `${y}-${String(d[2]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')}`;
    if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(iso) && iso <= todayISO()) out.date = iso;
  }
  // Referencia y comercio
  const r = raw.match(/\bref(?:erencia)?\.?\s*(?:n[°ºo]\.?|#|:)?\s*:?\s*(\d{4,})/i);
  out.ref = r ? r[1] : null;
  let merchant = (raw.match(/\ben\s+([A-Z0-9][A-Z0-9 .&'*-]{2,30}?)(?=\s+(?:el|El|EL|con|CON|ref|Ref|REF|por|POR|a las|\d{1,2}[/-])|[.,;:]|$)/) || [])[1] || '';
  merchant = merchant.replace(/\s+(TDD|TDC|TARJETA|CON SU).*$/i, '').trim();
  const kind = /pago ?movil/.test(t) ? 'Pago móvil' : /transferencia|transferiste/.test(t) ? 'Transferencia' : /compra|consumo|purchase/.test(t) ? 'Compra' : '';
  const platform = (BANKS.find(([k, w]) => ['binance', 'zinli', 'paypal', 'wally', 'zelle', 'reserve', 'airtm', 'kontigo'].includes(k) && w.some(x => t.includes(x))) || [])[0];
  let who = merchant && !/^(SU|LA|EL|USD|BS)\b/.test(merchant) ? cap(merchant.toLowerCase()) : '';
  if (!who) {
    const cp = raw.match(/\b(?:de|a|from|to)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ][\wÁÉÍÓÚÑáéíóúñ]*(?:\s[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/);
    if (cp && !/^(su|la|el|los|las|nomina|concepto|usd|bs|binance|zinli)$/i.test(cp[1])) who = cp[1];
  }
  const label = kind === 'Compra' && who ? '' : (kind || (platform ? cap(platform) : ''));
  out.note = [label, who].filter(Boolean).join(' · ') + (out.ref ? `${label || who ? ' · ' : ''}Ref ${out.ref}` : '');
  if (!out.note) out.note = raw.slice(0, 60);
  // Categoría: por comercio conocido, si no por palabras generales
  const cats = state.categories.filter(c => c.type === out.type);
  const findCat = key => cats.find(c => { const n = norm(c.name); return n === key || n.includes(key); });
  for (const [key, words] of Object.entries(MERCHANT_KEYWORDS)) {
    if (words.some(w => t.includes(w))) { const c = findCat(key); if (c) { out.categoryId = c.id; break; } }
  }
  if (!out.categoryId) {
    const direct = cats.find(c => t.includes(norm(c.name)));
    if (direct) out.categoryId = direct.id;
    else for (const [key, words] of Object.entries(KEYWORDS)) {
      if (words.some(w => new RegExp(`\\b${w}(s|es)?\\b`).test(t))) { const c = cats.find(c => { const n = norm(c.name); return n === key || n.includes(key) || words.includes(n); }); if (c) { out.categoryId = c.id; break; } }
    }
  }
  return out;
}

function quickSubmit(text) {
  if (!text.trim()) { toast('Escribe, dicta o pega una notificación'); return; }
  if (looksLikeNotification(text)) {
    const p = parseNotification(text);
    if (!(p.amount > 0)) { toast('No encontré el monto en ese mensaje'); }
    if (p.ref && state.txs.some(x => (x.note || '').includes(`Ref ${p.ref}`)) &&
      !confirm(`Ya registraste un movimiento con la referencia ${p.ref}. ¿Registrarlo de nuevo?`)) return;
    const { ref, ...prefill } = p;
    openTxForm(null, prefill);
  } else {
    openTxForm(null, parseQuick(text));
  }
  const q = $('#quickText'); if (q) q.value = '';
}

async function pasteNotification() {
  try {
    if (!navigator.clipboard?.readText) throw new Error('sin portapapeles');
    const txt = await navigator.clipboard.readText();
    if (!txt || !txt.trim()) { toast('El portapapeles está vacío'); return; }
    const q = $('#quickText'); if (q) q.value = txt;
    quickSubmit(txt);
  } catch (e) {
    const q = $('#quickText');
    if (q) q.focus();
    toast('Mantén presionado el campo y toca "Pegar"');
  }
}

/* ---- Ajustar saldo al real ---- */

function openAdjustForm(a) {
  const current = accountBalance(a.id);
  const credit = a.type === 'credito';
  openSheet({
    title: `Ajustar ${a.name}`,
    body: `<div class="card" style="background:var(--surface-2)"><div class="kv" style="grid-template-columns:1fr 1fr">
        <div><div class="k">${credit ? 'Deuda en la app' : 'Saldo en la app'}</div><div class="v">${esc(money(credit ? -current : current, a.currency))}</div></div>
        <div><div class="k">Diferencia</div><div class="v" id="adjDiff">—</div></div></div></div>
      <div class="field"><label for="fReal">${credit ? 'Deuda real que ves en el banco' : 'Saldo real que ves en el banco / app'} (${esc(CUR[a.currency]?.sym || a.currency)})</label>
        <input id="fReal" name="real" inputmode="decimal" autocomplete="off" placeholder="${esc(amountForInput(Math.abs(current)))}"></div>
      <div class="field-help">La diferencia se guarda como <b>ajuste de saldo</b>: corrige la cuenta, pero no cuenta como gasto ni ingreso en tus reportes. Si sabes en qué se fue, mejor regístralo como gasto.</div>`,
    submitLabel: 'Ajustar',
    onOpen(form) {
      const upd = () => {
        const v = parseAmount(form.real.value);
        const target = credit ? -v : v;
        const diff = v >= 0 && form.real.value.trim() ? round2(target - current) : null;
        const el = $('#adjDiff', form);
        el.textContent = diff == null ? '—' : signed(diff, a.currency);
        el.className = 'v ' + (diff > 0 ? 'pos' : diff < 0 ? 'neg' : '');
      };
      form.real.addEventListener('input', upd);
      form.real.focus();
    },
    onSubmit(form) {
      const v = parseAmount(form.real.value);
      if (!form.real.value.trim() || !(v >= 0)) return 'Escribe el saldo real.';
      const diff = round2((credit ? -v : v) - current);
      if (diff === 0) { toast('La cuenta ya está cuadrada'); return; }
      state.txs.push({ id: uid(), type: 'ajuste', amount: diff, currency: a.currency, usd: toUSD(diff, a.currency), date: todayISO(),
        accountId: a.id, categoryId: null, toAccountId: null, toAmount: null, note: 'Saldo cuadrado con el banco', createdAt: Date.now() });
      save(); render(); toast(`Ajustado: ${signed(diff, a.currency)}`);
    },
  });
}

function openAdjustTx(t) {
  openSheet({
    title: 'Ajuste de saldo', submitLabel: 'Cerrar', noCancel: true,
    body: `<div class="card hero" style="background:var(--surface-2)"><div class="label">${esc(accName(t.accountId))}</div>
      <div class="big ${t.amount > 0 ? 'pos' : ''}">${esc(signed(t.amount, t.currency))}</div>
      <div class="sub">${esc(dayLabel(t.date))} · no cuenta en reportes</div></div>`,
    danger: { label: 'Eliminar ajuste', onClick() {
      if (!confirm('¿Eliminar este ajuste? El saldo de la cuenta volverá a como estaba.')) return false;
      state.txs = state.txs.filter(x => x.id !== t.id); save(); render(); toast('Ajuste eliminado');
    } },
  });
}

function openAdjustPicker() {
  const accs = state.accounts.filter(a => !isApartado(a));
  openSheet({
    title: 'Cuadrar saldos', submitLabel: 'Listo', noCancel: true,
    body: `<p class="hint" style="margin-top:0">Elige la cuenta y escribe el saldo real que ves en tu banco o billetera.</p>
      <div class="card list-card" style="background:var(--surface-2)">${accs.map(a => `<button type="button" class="row" data-adjust="${esc(a.id)}">
        <span class="tx-icon" aria-hidden="true">${esc(a.icon || ACCOUNT_TYPES[a.type]?.icon || '')}</span>
        <span class="grow"><span class="title">${esc(a.name)}</span></span>
        <span class="end">${esc(money(accountBalance(a.id), a.currency))}</span></button>`).join('')}</div>`,
    onOpen(form) {
      form.querySelectorAll('[data-adjust]').forEach(b => b.addEventListener('click', () => { closeSheet(); openAdjustForm(acc(b.dataset.adjust)); }));
    },
  });
}

let recognition = null;
function startVoice(btn) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const input = $('#quickText');
  if (!SR) { input.focus(); toast('Toca el campo y usa el micrófono 🎤 del teclado'); return; }
  if (recognition) { recognition.stop(); return; }
  try {
    recognition = new SR();
    recognition.lang = 'es-VE'; recognition.interimResults = false; recognition.maxAlternatives = 1;
    btn.classList.add('rec');
    recognition.onresult = e => { const txt = e.results[0][0].transcript; input.value = txt; quickSubmit(txt); };
    recognition.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { input.focus(); toast('Usa el micrófono 🎤 del teclado para dictar'); }
      else if (e.error !== 'aborted') toast('No te entendí; intenta otra vez');
    };
    recognition.onend = () => { btn.classList.remove('rec'); recognition = null; };
    recognition.start();
  } catch (err) { recognition = null; btn.classList.remove('rec'); input.focus(); toast('Usa el micrófono 🎤 del teclado para dictar'); }
}

/* ---- Calculadora ---- */

function openCalculator() {
  const curs = CUR_ORDER.filter(c => perUSD(c));
  const a = state.rates.auto;
  openSheet({
    title: 'Calculadora', submitLabel: 'Listo', noCancel: true,
    body: `<div class="two" style="grid-template-columns:1fr 120px">
        <div class="field"><label for="cAmt">Monto</label><input id="cAmt" inputmode="decimal" autocomplete="off" placeholder="0" style="font-size:22px;font-weight:700"></div>
        <div class="field"><label for="cCur">Moneda</label><select id="cCur">${curs.map(c => `<option value="${c}" ${c === 'USD' ? 'selected' : ''}>${CUR[c].sym}</option>`).join('')}</select></div>
      </div>
      <div class="card list-card" style="background:var(--surface-2)" id="cOut"></div>
      <p class="hint">Bs por $: BCV ${rateFmt(a?.VES?.oficial)} · Paralelo ${rateFmt(a?.VES?.paralelo)}<br>Usando: ${state.rates.source === 'paralelo' ? 'Paralelo' : 'BCV'}${state.rates.manual?.VES > 0 ? ' (manual: ' + rateFmt(state.rates.manual.VES) + ')' : ''} · ${esc(ratesAge())}</p>`,
    danger: [{ label: 'Actualizar tasas', plain: true, onClick() { fetchRates().then(() => { if (!$('#sheet').open) openCalculator(); }); } },
      { label: 'Registrar este monto', primary: true, onClick() {
        const n = parseAmount($('#cAmt').value), c = $('#cCur').value;
        const account = state.accounts.find(x => x.currency === c && !isApartado(x));
        closeSheet();
        openTxForm(null, { amount: n > 0 ? n : '', ...(account ? { accountId: account.id } : {}) });
        return false;
      } }],
    onOpen(form) {
      const upd = () => {
        const n = parseAmount($('#cAmt', form).value) || 0, c = $('#cCur', form).value;
        $('#cOut', form).innerHTML = curs.filter(x => x !== c).map(x => `<div class="row"><span class="grow"><span class="title">${esc(CUR[x].name)}</span></span><span class="end" style="font-size:17px;font-weight:650">${esc(money(convert(n, c, x), x))}</span></div>`).join('')
          + (state.rates.auto?.VES?.oficial && state.rates.auto?.VES?.paralelo && (c === 'USD' || c === 'VES') ? (() => {
            const o = state.rates.auto.VES.oficial, p = state.rates.auto.VES.paralelo;
            return c === 'USD'
              ? `<div class="row"><span class="grow"><span class="title">Bs a tasa BCV / paralelo</span></span><span class="end">${esc(money(n * o, 'VES'))}<br><span class="sub">${esc(money(n * p, 'VES'))}</span></span></div>`
              : `<div class="row"><span class="grow"><span class="title">$ a tasa BCV / paralelo</span></span><span class="end">${esc(money(n / o, 'USD'))}<br><span class="sub">${esc(money(n / p, 'USD'))}</span></span></div>`;
          })() : '');
      };
      $('#cAmt', form).addEventListener('input', upd);
      $('#cCur', form).addEventListener('change', upd);
      upd();
      $('#cAmt', form).focus();
    },
  });
}

/* ---- Presupuesto (se guarda en USD, se escribe en la moneda de visualización) ---- */

function openBudgetForm(c) {
  const d = dispCur();
  openSheet({
    title: `${c.icon} ${c.name}`,
    body: `<div class="field"><label for="fBudget">Límite mensual en ${esc(CUR[d].sym)}</label>
      <input id="fBudget" name="budget" inputmode="decimal" autocomplete="off" placeholder="Ej. 100" value="${c.budget > 0 ? esc(amountForInput(round2(inDisp(c.budget)))) : ''}">
      <div class="field-help">Se aplica a todos los meses. Internamente se guarda en dólares para que no pierda valor con la tasa.</div></div>`,
    onOpen(form) { form.budget.focus(); },
    onSubmit(form) {
      const raw = form.budget.value.trim();
      const v = raw === '' ? 0 : parseAmount(raw);
      if (!(v >= 0)) return 'Escribe un monto válido.';
      c.budget = v ? round2(toUSD(v, d)) : 0;
      save(); render(); toast(v ? 'Presupuesto actualizado' : 'Límite eliminado');
    },
    danger: c.budget > 0 ? { label: 'Quitar límite', onClick() { c.budget = 0; save(); render(); toast('Límite eliminado'); } } : null,
  });
}

/* ---- Cuenta / meta ---- */

function openAccountForm(a, { goal = false } = {}) {
  const isNew = !a;
  const cur = a ? { ...a } : { name: '', type: goal ? 'apartado' : 'banco', currency: goal ? 'USD' : 'VES', initial: 0, limit: 0, target: 0, deadline: '', icon: goal ? '🎯' : '' };
  const isGoal = cur.type === 'apartado';
  const hasTx = a && state.txs.some(t => t.accountId === a.id || t.toAccountId === a.id);
  const initialShown = cur.type === 'credito' ? -cur.initial : cur.initial;
  openSheet({
    title: isNew ? (isGoal ? 'Nueva meta o apartado' : 'Nueva cuenta') : (isGoal ? 'Editar meta' : 'Editar cuenta'),
    body: `
      <div class="two" style="grid-template-columns:84px 1fr">
        <div class="field"><label for="fIcon">Ícono</label><input id="fIcon" name="icon" maxlength="8" placeholder="${isGoal ? '🎯' : '🙂'}" value="${esc(cur.icon || '')}" style="text-align:center;font-size:24px"></div>
        <div class="field"><label for="fName">Nombre</label><input id="fName" name="name" maxlength="40" placeholder="${isGoal ? 'Ej. Fondo de emergencia' : 'Ej. Banesco, Zinli, Efectivo $'}" value="${esc(cur.name)}"></div>
      </div>
      <div class="two">
        <div class="field" ${isGoal ? 'hidden' : ''}><label for="fType">Tipo</label><select id="fType" name="type">${Object.entries(ACCOUNT_TYPES).filter(([k]) => isGoal ? k === 'apartado' : k !== 'apartado').map(([k, v]) =>
          `<option value="${k}" ${k === cur.type ? 'selected' : ''}>${v.icon} ${v.label}</option>`).join('')}</select></div>
        <div class="field"><label for="fCur">Moneda</label><select id="fCur" name="currency" ${hasTx ? 'disabled' : ''}>${CUR_ORDER.map(c => `<option value="${c}" ${c === cur.currency ? 'selected' : ''}>${CUR[c].sym} · ${CUR[c].name}</option>`).join('')}</select></div>
      </div>
      ${hasTx ? '<div class="field-help" style="margin:-8px 0 12px">La moneda no se puede cambiar porque la cuenta ya tiene movimientos.</div>' : ''}
      <div class="field"><label for="fInit" id="fInitLabel">Saldo al empezar</label>
        <input id="fInit" name="initial" inputmode="decimal" autocomplete="off" placeholder="0" value="${initialShown ? esc(amountForInput(initialShown)) : ''}">
        <div class="field-help" id="fInitHelp"></div></div>
      <div class="field" id="limitField"><label for="fLimit">Límite de crédito (opcional)</label>
        <input id="fLimit" name="limit" inputmode="decimal" autocomplete="off" placeholder="0" value="${cur.limit ? esc(amountForInput(cur.limit)) : ''}"></div>
      ${isGoal ? `<div class="two">
        <div class="field"><label for="fTarget">Meta (opcional)</label><input id="fTarget" name="target" inputmode="decimal" autocomplete="off" placeholder="Ej. 500" value="${cur.target ? esc(amountForInput(cur.target)) : ''}"></div>
        <div class="field"><label for="fDeadline">Para cuándo</label><input type="date" id="fDeadline" name="deadline" value="${esc(cur.deadline || '')}"></div>
      </div><div class="field-help">Sin meta funciona como un apartado (ej. fondo de emergencia). No se suma a tu balance principal.</div>` : ''}`,
    onOpen(form) {
      const sync = () => {
        const credit = form.type.value === 'credito';
        $('#limitField', form).hidden = !credit;
        $('#fInitLabel', form).textContent = credit ? 'Deuda al empezar' : isGoal ? 'Monto ya apartado' : 'Saldo al empezar';
        $('#fInitHelp', form).textContent = credit ? 'Lo que debías antes de registrar movimientos aquí.' : isGoal ? 'Lo que ya tienes guardado para esto.' : 'Lo que tenías en esta cuenta antes de registrar movimientos aquí.';
      };
      form.type.addEventListener('change', sync); sync();
      if (isNew) form.name.focus();
    },
    onSubmit(form) {
      const name = form.name.value.trim();
      if (!name) return 'Ponle un nombre.';
      const type = form.type.value;
      const currency = hasTx ? a.currency : form.currency.value;
      const rawInit = form.initial.value.trim();
      let initial = rawInit === '' ? 0 : round2(parseAmount(rawInit));
      if (Number.isNaN(initial)) return 'El saldo no es un número válido.';
      if (/^\s*[-−]/.test(rawInit)) initial = -initial;
      if (type === 'credito') initial = -initial;
      const limit = type === 'credito' && form.limit.value.trim() ? round2(parseAmount(form.limit.value)) : 0;
      if (Number.isNaN(limit)) return 'El límite no es un número válido.';
      const rec = { name, type, currency, initial, limit, icon: form.icon.value.trim() };
      if (isGoal) {
        rec.target = form.target.value.trim() ? round2(parseAmount(form.target.value)) : 0;
        if (Number.isNaN(rec.target)) return 'La meta no es un número válido.';
        rec.deadline = form.deadline.value || '';
      }
      if (isNew) state.accounts.push({ id: uid(), ...rec }); else Object.assign(acc(a.id), rec);
      save(); render(); toast(isNew ? (isGoal ? 'Meta creada' : 'Cuenta agregada') : 'Guardado');
    },
    danger: isNew ? null : [{ label: isGoal ? 'Ajustar monto apartado' : a.type === 'credito' ? 'Ajustar a la deuda real' : 'Ajustar al saldo real', primary: true, onClick() { closeSheet(); openAdjustForm(acc(a.id)); return false; } },
      { label: isGoal ? 'Eliminar meta' : 'Eliminar cuenta', onClick() {
      const n = state.txs.filter(t => t.accountId === a.id || t.toAccountId === a.id).length;
      if (n) { alert(`Tiene ${n} movimiento${n === 1 ? '' : 's'}. Elimínalos antes de borrarla.`); return false; }
      if (!confirm(`¿Eliminar "${a.name}"?`)) return false;
      state.accounts = state.accounts.filter(x => x.id !== a.id); save(); render(); toast('Eliminada');
    } }],
  });
}

function goalMove(g, dir) {
  const source = (acc(state.settings.lastAccountId) && !isApartado(acc(state.settings.lastAccountId)) && acc(state.settings.lastAccountId).currency === g.currency)
    ? state.settings.lastAccountId : (state.accounts.find(a => !isApartado(a) && a.currency === g.currency) || state.accounts.find(a => !isApartado(a)))?.id;
  if (!source) { toast('Primero agrega una cuenta normal'); return; }
  openTxForm(null, dir === 'in'
    ? { type: 'transferencia', accountId: source, toAccountId: g.id, note: `Aporte a ${g.name}`, date: todayISO() }
    : { type: 'transferencia', accountId: g.id, toAccountId: source, note: `Retiro de ${g.name}`, date: todayISO() }, { keepMonth: true });
}

/* ---- Pagos y cobros programados ---- */

function openSchedForm(s) {
  const isNew = !s;
  const cur = s ? { ...s } : { kind: 'pagar', name: '', amount: '', currency: 'USD', due: todayISO(), repeat: 'mensual', remaining: '', categoryId: null, accountId: null, note: '' };
  openSheet({
    title: isNew ? 'Nuevo pago o cobro' : 'Editar',
    body: `
      <div class="seg" role="radiogroup"><label><input type="radio" name="kind" value="pagar" ${cur.kind === 'pagar' ? 'checked' : ''}><span>Por pagar</span></label>
        <label><input type="radio" name="kind" value="cobrar" ${cur.kind === 'cobrar' ? 'checked' : ''}><span>Por cobrar</span></label></div>
      <div class="field"><label for="sName">Concepto</label><input id="sName" name="name" maxlength="50" placeholder="Ej. Alquiler, cuota del teléfono, me debe Juan" value="${esc(cur.name)}"></div>
      <div class="two" style="grid-template-columns:1fr 120px">
        <div class="field"><label for="sAmt">Monto</label><input id="sAmt" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(amountForInput(cur.amount))}"></div>
        <div class="field"><label for="sCur">Moneda</label><select id="sCur" name="currency">${CUR_ORDER.map(c => `<option value="${c}" ${c === cur.currency ? 'selected' : ''}>${CUR[c].sym}</option>`).join('')}</select></div>
      </div>
      <div class="two">
        <div class="field"><label for="sDue">Próxima fecha</label><input type="date" id="sDue" name="due" value="${esc(cur.due)}"></div>
        <div class="field"><label for="sRep">Se repite</label><select id="sRep" name="repeat">
          ${[['none', 'Una sola vez'], ['semanal', 'Cada semana'], ['quincenal', 'Cada 15 días'], ['mensual', 'Cada mes']].map(([k, l]) => `<option value="${k}" ${k === cur.repeat ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      </div>
      <div class="field" id="remField"><label for="sRem">Cuotas restantes (opcional)</label><input id="sRem" name="remaining" inputmode="numeric" placeholder="Sin límite" value="${cur.remaining || ''}"></div>
      <div class="field"><label for="sCat">Categoría al registrarlo</label><select id="sCat" name="categoryId"></select></div>`,
    onOpen(form) {
      const sync = () => {
        const type = checked(form, 'kind') === 'cobrar' ? 'ingreso' : 'gasto';
        const sel = form.categoryId.value || cur.categoryId;
        form.categoryId.innerHTML = '<option value="">Elegir al registrar</option>' + state.categories.filter(c => c.type === type).map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('');
        $('#remField', form).hidden = form.repeat.value === 'none';
      };
      form.addEventListener('change', e => { if (['kind', 'repeat'].includes(e.target.name)) sync(); });
      sync();
      if (isNew) form.name.focus();
    },
    onSubmit(form) {
      const name = form.name.value.trim();
      if (!name) return 'Escribe el concepto.';
      const amount = round2(parseAmount(form.amount.value));
      if (!(amount > 0)) return 'Escribe un monto mayor a cero.';
      if (!form.due.value) return 'Elige la fecha.';
      const rem = form.remaining.value.trim() ? parseInt(form.remaining.value, 10) : null;
      const rec = { kind: checked(form, 'kind'), name, amount, currency: form.currency.value, due: form.due.value, repeat: form.repeat.value, remaining: form.repeat.value !== 'none' && rem > 0 ? rem : null, categoryId: form.categoryId.value || null };
      if (isNew) state.scheduled.push({ id: uid(), ...rec }); else Object.assign(state.scheduled.find(x => x.id === s.id), rec);
      save(); render(); toast('Guardado');
    },
    danger: isNew ? null : { label: 'Eliminar', onClick() {
      if (!confirm(`¿Eliminar "${s.name}"?`)) return false;
      state.scheduled = state.scheduled.filter(x => x.id !== s.id); save(); render(); toast('Eliminado');
    } },
  });
}

function advanceSched(s) {
  const x = state.scheduled.find(i => i.id === s.id);
  if (!x) return;
  if (x.repeat === 'none' || x.remaining === 1) { state.scheduled = state.scheduled.filter(i => i.id !== x.id); return; }
  x.due = x.repeat === 'semanal' ? addDays(x.due, 7) : x.repeat === 'quincenal' ? addDays(x.due, 15) : addMonthsKeepDay(x.due, 1);
  if (x.remaining) x.remaining -= 1;
}

function openSchedActions(s) {
  const d = dueLabel(s.due);
  openSheet({
    title: s.name, submitLabel: 'Cerrar', noCancel: true,
    body: `<div class="card hero" style="background:var(--surface-2)"><div class="label">${s.kind === 'cobrar' ? 'Por cobrar' : 'Por pagar'}</div>
      <div class="big ${s.kind === 'cobrar' ? 'pos' : ''}">${esc(money(s.amount, s.currency))}</div>
      <div class="sub"><span class="due ${d.cls}">${esc(d.text)}</span>${s.remaining ? ` · quedan ${s.remaining} cuota${s.remaining === 1 ? '' : 's'}` : ''}</div></div>`,
    danger: [
      { label: s.kind === 'cobrar' ? 'Ya lo cobré: registrar ingreso' : 'Ya lo pagué: registrar gasto', primary: true, onClick() {
        closeSheet();
        const account = (acc(state.settings.lastAccountId)?.currency === s.currency ? acc(state.settings.lastAccountId) : null) || state.accounts.find(a => !isApartado(a) && a.currency === s.currency);
        openTxForm(null, { type: s.kind === 'cobrar' ? 'ingreso' : 'gasto', amount: s.amount, categoryId: s.categoryId, note: s.name, date: todayISO(), ...(account ? { accountId: account.id } : {}) },
          { onSaved: () => advanceSched(s), keepMonth: true });
        return false;
      } },
      { label: s.repeat !== 'none' ? 'Saltar esta vez' : 'Marcar como hecho sin registrar', plain: true, onClick() { advanceSched(s); save(); render(); toast('Listo'); } },
      { label: 'Editar', plain: true, onClick() { closeSheet(); openSchedForm(s); return false; } },
    ],
  });
}

/* ---- Categoría ---- */

function openCategoryForm(c) {
  const isNew = !c;
  const cur = c ? { ...c } : { icon: '', name: '', type: 'gasto' };
  openSheet({
    title: isNew ? 'Nueva categoría' : 'Editar categoría',
    body: `${isNew ? `<div class="seg" role="radiogroup" aria-label="Tipo"><label><input type="radio" name="type" value="gasto" checked><span>Gasto</span></label>
        <label><input type="radio" name="type" value="ingreso"><span>Ingreso</span></label></div>` : ''}
      <div class="two" style="grid-template-columns:84px 1fr">
        <div class="field"><label for="fIcon">Emoji</label><input id="fIcon" name="icon" maxlength="8" placeholder="🙂" value="${esc(cur.icon)}" style="text-align:center;font-size:24px"></div>
        <div class="field"><label for="fCName">Nombre</label><input id="fCName" name="name" maxlength="30" placeholder="Ej. Mascotas" value="${esc(cur.name)}"></div>
      </div><div class="field-help">Toca el campo de emoji y cambia al teclado de emojis 🌐.</div>`,
    onOpen(form) { if (isNew) form.icon.focus(); },
    onSubmit(form) {
      const name = form.name.value.trim();
      if (!name) return 'Ponle un nombre.';
      const icon = form.icon.value.trim() || '🏷️';
      if (isNew) state.categories.push({ id: uid(), icon, name, type: checked(form, 'type'), budget: 0 });
      else Object.assign(cat(c.id), { icon, name });
      save(); render(); toast(isNew ? 'Categoría agregada' : 'Categoría actualizada');
    },
    danger: isNew ? null : { label: 'Eliminar categoría', onClick() {
      const n = state.txs.filter(t => t.categoryId === c.id).length;
      if (n) { alert(`Esta categoría tiene ${n} movimiento${n === 1 ? '' : 's'}. Puedes renombrarla, pero no eliminarla.`); return false; }
      if (!confirm(`¿Eliminar la categoría "${c.name}"?`)) return false;
      state.categories = state.categories.filter(x => x.id !== c.id); save(); render(); toast('Categoría eliminada');
    } },
  });
}

/* ---------------- Respaldo ---------------- */

async function shareOrDownload(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare) {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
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
  if (await shareOrDownload(`respaldo-finanzas-${todayISO()}.json`, data, 'application/json')) {
    state.settings.lastBackup = new Date().toISOString(); save(); render(); toast('Respaldo listo');
  }
}
async function exportCSV() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Fecha', 'Tipo', 'Monto', 'Moneda', 'Valor en USD', 'Categoría', 'Cuenta', 'Cuenta destino', 'Monto recibido', 'Nota']];
  for (const t of sortTxs([...state.txs])) {
    const u = txUSD(t);
    rows.push([t.date, t.type, t.amount, t.currency, u != null ? round2(u) : '', cat(t.categoryId)?.name || '', accName(t.accountId),
      t.toAccountId ? accName(t.toAccountId) : '', t.toAccountId ? t.toAmount : '', t.note || '']);
  }
  const csv = '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
  if (await shareOrDownload(`movimientos-${todayISO()}.csv`, csv, 'text/csv')) toast('CSV listo');
}
function importJSON(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(reader.result);
      if (!Array.isArray(obj.txs) || !Array.isArray(obj.accounts) || !Array.isArray(obj.categories)) throw new Error('formato');
      const n = obj.txs.length;
      if (!confirm(`Este respaldo tiene ${n} movimiento${n === 1 ? '' : 's'}. Va a REEMPLAZAR todos tus datos actuales. ¿Continuar?`)) return;
      const { app, exportedAt, ...rest } = obj;
      state = normalize(rest); save(); ui.tab = 'inicio'; render(); toast('Datos restaurados');
    } catch (e) { alert('Ese archivo no parece un respaldo de Gestión y Finanzas.'); }
  };
  reader.readAsText(file);
}

/* ---------------- Aviso ---------------- */

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
}

/* ---------------- Eventos ---------------- */

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const id = el.dataset.id;
  switch (el.dataset.action) {
    case 'tab': ui.tab = el.dataset.tab; render(); window.scrollTo(0, 0); break;
    case 'prev-month': ui.month = shiftMonth(ui.month, -1); render(); break;
    case 'next-month': ui.month = shiftMonth(ui.month, 1); render(); break;
    case 'this-month': ui.month = monthOf(todayISO()); render(); break;
    case 'new-tx': openTxForm(null); break;
    case 'edit-tx': { const t = state.txs.find(x => x.id === id); if (t && t.type === 'ajuste') openAdjustTx(t); else openTxForm(t); break; }
    case 'paste-notif': pasteNotification(); break;
    case 'adjust-picker': openAdjustPicker(); break;
    case 'filter': ui.filter = el.dataset.filter; render(); break;
    case 'disp-cur': state.settings.displayCurrency = el.dataset.cur; save(); render(); break;
    case 'refresh-rates': fetchRates(); break;
    case 'calculator': openCalculator(); break;
    case 'voice': startVoice(el); break;
    case 'plan-tab': ui.plan = el.dataset.plan; render(); break;
    case 'go-plan': ui.plan = el.dataset.plan; ui.tab = 'planes'; render(); window.scrollTo(0, 0); break;
    case 'edit-budget': openBudgetForm(cat(id)); break;
    case 'new-account': openAccountForm(null); break;
    case 'edit-account': openAccountForm(acc(id)); break;
    case 'new-goal': openAccountForm(null, { goal: true }); break;
    case 'goal-in': goalMove(acc(id), 'in'); break;
    case 'goal-out': goalMove(acc(id), 'out'); break;
    case 'new-sched': openSchedForm(null); break;
    case 'open-sched': openSchedActions(state.scheduled.find(s => s.id === id)); break;
    case 'home-move': {
      const h = state.settings.home, i = h.findIndex(x => x.id === id), j = i + Number(el.dataset.dir);
      if (i >= 0 && j >= 0 && j < h.length) { [h[i], h[j]] = [h[j], h[i]]; save(); render(); }
      break;
    }
    case 'new-category': openCategoryForm(null); break;
    case 'edit-category': openCategoryForm(cat(id)); break;
    case 'export-json': exportJSON(); break;
    case 'export-csv': exportCSV(); break;
    case 'import-json': $('#importInput').click(); break;
    case 'reset-all':
      if (confirm('Se borrarán TODOS tus movimientos, cuentas, metas y categorías de este dispositivo. Esto no se puede deshacer. ¿Seguro?') && confirm('Última confirmación: ¿borrar todo?')) {
        state = defaultState(); save(); ui.tab = 'inicio'; render(); toast('Datos borrados'); fetchRates({ silent: true });
      }
      break;
  }
});

document.addEventListener('submit', e => {
  if (e.target.matches('[data-quick]')) { e.preventDefault(); quickSubmit($('#quickText').value); }
});

document.addEventListener('input', e => {
  if (e.target.id === 'q') { ui.query = e.target.value; $('#txList').innerHTML = txListHTML(); }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'dispSel') { state.settings.displayCurrency = t.value; save(); render(); toast('Moneda de visualización actualizada'); }
  else if (t.id === 'srcSel') { state.rates.source = t.value; save(); render(); toast(`Usando tasa ${t.value === 'paralelo' ? 'paralela' : 'BCV'}`); }
  else if (t.dataset.manual) {
    const v = t.value.trim() ? parseAmount(t.value) : 0;
    if (t.value.trim() && !(v > 0)) { toast('Tasa no válida'); return; }
    state.rates.manual[t.dataset.manual] = v || (t.dataset.manual === 'USDT' ? 1 : 0);
    save(); render(); toast('Tasa guardada');
  } else if (t.dataset.homeToggle) {
    const h = state.settings.home.find(x => x.id === t.dataset.homeToggle);
    if (h) { h.on = t.checked; save(); }
  }
});

$('#importInput').addEventListener('change', e => { const f = e.target.files?.[0]; if (f) importJSON(f); e.target.value = ''; });
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (!$('#sheet').open) render();
    if (ratesStale()) fetchRates({ silent: true });
  }
});
window.addEventListener('online', () => { if (ratesStale()) fetchRates({ silent: true }); });

/* ---------------- Arranque ---------------- */

render();
if (ratesStale()) fetchRates({ silent: true });

// En la vista previa local (localhost) no se usa caché: así cada cambio se ve al recargar.
const isLocalPreview = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  if (isLocalPreview) {
    navigator.serviceWorker.getRegistrations().then(regs => regs.forEach(r => r.unregister()));
    if (window.caches) caches.keys().then(keys => keys.forEach(k => caches.delete(k)));
  } else {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW no registrado', err));
  }
}
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
