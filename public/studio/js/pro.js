/* FM Studio Pro page. Opens inside the studio whenever someone reaches for a Pro
   feature. Prices come live from the Feelz Machine plans; checkout opens in-app. */
'use strict';

const PRO_HERO = {
  wav: ['Take your music anywhere', 'Export studio-quality WAVs straight to your device.'],
  file: ['Your projects, on your device', 'Save and open full project files, even offline.'],
  release: ['Release without limits', 'Put out every song you make on Feelz Machine.'],
  storage: ['Room for every sound', 'Keep your own samples, loops and takes in the cloud.'],
  jam: ['Make beats together, live', 'Jam with up to 3 producers at the same time and talk while you work.'],
  general: ['Make more. Release more.', 'Everything in FM Studio stays free. Pro takes it further.']
};
const PRO_ART = {
  wav: '<svg viewBox="0 0 160 90"><rect width="160" height="90" rx="12" fill="#0a0a0a"/>' + Array.from({ length: 30 }, (_, i) => { const h = 8 + Math.abs(Math.sin(i * 0.7) * 30) + (i % 3) * 4; return '<rect x="' + (12 + i * 4.6) + '" y="' + (45 - h / 2) + '" width="2.6" height="' + h + '" rx="1.3" fill="#90AF2F"/>'; }).join('') + '<rect x="112" y="62" width="38" height="18" rx="5" fill="#90AF2F"/><text x="131" y="75" text-anchor="middle" font-size="10" font-weight="900" fill="#0a0a0a" font-family="Inter,Arial">WAV</text></svg>',
  file: '<svg viewBox="0 0 160 90"><rect width="160" height="90" rx="12" fill="#0a0a0a"/><path d="M38 22h30l8 8h46a6 6 0 0 1 6 6v36a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6V28a6 6 0 0 1 6-6z" fill="#1d1d20" stroke="#A855F7" stroke-width="3"/><rect x="62" y="40" width="36" height="26" rx="7" fill="#0a0a0a" stroke="#90AF2F" stroke-width="2.5"/><text x="80" y="58" text-anchor="middle" font-size="12" font-weight="900" fill="#90AF2F" font-family="Inter,Arial">FM</text></svg>',
  release: '<svg viewBox="0 0 160 90"><rect width="160" height="90" rx="12" fill="#0a0a0a"/>' + [0, 1, 2].map(i => '<circle cx="' + (58 + i * 22) + '" cy="45" r="28" fill="#141416" stroke="' + ['#00E5FF', '#A855F7', '#90AF2F'][i] + '" stroke-width="3"/><circle cx="' + (58 + i * 22) + '" cy="45" r="7" fill="' + ['#00E5FF', '#A855F7', '#90AF2F'][i] + '"/>').join('') + '<text x="146" y="22" text-anchor="end" font-size="22" font-weight="900" fill="#F5F5F5" font-family="Inter,Arial">&#8734;</text></svg>',
  jam: '<svg viewBox="0 0 160 90"><rect width="160" height="90" rx="12" fill="#0a0a0a"/>' + ['#00E5FF', '#A855F7', '#90AF2F', '#FF9F0A'].map((c, i) => '<circle cx="' + (38 + i * 28) + '" cy="45" r="15" fill="#141416" stroke="' + c + '" stroke-width="3"/><circle cx="' + (38 + i * 28) + '" cy="41" r="5" fill="' + c + '"/><path d="M' + (30 + i * 28) + ' 54a8 7 0 0 1 16 0" fill="' + c + '"/>').join('') + '<path d="M24 74h112" stroke="#90AF2F" stroke-width="3" stroke-dasharray="4 5"/></svg>',
  storage: '<svg viewBox="0 0 160 90"><rect width="160" height="90" rx="12" fill="#0a0a0a"/><path d="M50 58h56a16 16 0 0 0-3-31 22 22 0 0 0-42 4 14 14 0 0 0-11 27z" fill="#1d1d20" stroke="#00E5FF" stroke-width="3"/><rect x="34" y="68" width="92" height="8" rx="4" fill="#1d1d20"/><rect x="34" y="68" width="70" height="8" rx="4" fill="#90AF2F"/></svg>'
};
let planCache = null;
async function loadPlans() {
  if (planCache) return planCache;
  try {
    const { data } = await fmDb.from('platform_tiers').select('slug,name,price_monthly,price_yearly').in('slug', ['pro', 'premium']).eq('is_active', true);
    planCache = {}; (data || []).forEach(p => { planCache[p.slug] = p; });
  } catch (e) { planCache = {}; }
  return planCache;
}
/* Prices show in the visitor's own money, the same way the main Feelz Machine upgrade page
   does it (same lookups, same remembered choice), with a switch back to dollars. */
const CURRENCY_MAP = { ZA: { c: 'ZAR', s: 'R', l: 'en-ZA' }, NG: { c: 'NGN', s: '\u20A6', l: 'en-NG' }, GH: { c: 'GHS', s: 'GH\u20B5', l: 'en-GH' }, KE: { c: 'KES', s: 'KSh', l: 'en-KE' },
  GB: { c: 'GBP', s: '\u00A3', l: 'en-GB' }, DE: { c: 'EUR', s: '\u20AC', l: 'de-DE' }, FR: { c: 'EUR', s: '\u20AC', l: 'fr-FR' }, AU: { c: 'AUD', s: 'A$', l: 'en-AU' }, CA: { c: 'CAD', s: 'C$', l: 'en-CA' } };
const localMoney = { info: null, rate: 1, ready: false };
async function detectCurrency() {
  if (localMoney.ready) return;
  localMoney.ready = true;
  try {
    const geo = await (await fetch('https://ipapi.co/json/')).json();
    const info = CURRENCY_MAP[geo.country_code]; if (!info) return;
    const rates = await (await fetch('https://api.exchangerate-api.com/v4/latest/USD')).json();
    const rate = rates.rates && rates.rates[info.c];
    if (rate > 0) { localMoney.info = info; localMoney.rate = rate; }
  } catch (e) {}
}
function usingUsd() { try { return localStorage.getItem('fm_price_currency') === 'usd' || !localMoney.info; } catch (e) { return !localMoney.info; } }
const money = v => {
  const n = Number(v); if (!isFinite(n) || n <= 0) return null;
  if (usingUsd()) return '$' + (n % 1 ? n.toFixed(2) : n);
  const x = n * localMoney.rate, i = localMoney.info;
  return i.s + (x < 10 ? x.toFixed(2) : Math.round(x).toLocaleString(i.l));
};
function currencyToggleHtml() {
  if (!localMoney.info) return '';
  const usd = usingUsd();
  return '<div class="pp-cur"><button data-cur="local" class="' + (usd ? '' : 'on') + '">' + localMoney.info.c + '</button><button data-cur="usd" class="' + (usd ? 'on' : '') + '">USD</button>' +
    '<span>' + (usd ? 'Prices in US dollars.' : 'Shown in ' + localMoney.info.c + ' for guidance. Checkout confirms the final amount.') + '</span></div>';
}

async function openUpgrade(kind, extra) {
  const k = PRO_HERO[kind] ? kind : 'general';
  const [title, sub] = PRO_HERO[k];
  lastUpgradeArgs = [k, extra];
  await Promise.race([detectCurrency(), new Promise(r => setTimeout(r, 1800))]);
  const plans = await loadPlans();
  const pro = plans.pro || {}, prem = plans.premium || {};
  const order = ['release', 'wav', 'jam', 'file', 'storage'];
  const first = k === 'general' ? order : [k].concat(order.filter(x => x !== k));
  const feat = {
    release: ['Unlimited releases', 'Every song you finish goes out to your fans.'],
    wav: ['WAV export', 'Full-quality files on your device.'],
    file: ['Project files', 'Keep whole projects offline.'],
    storage: ['More sound storage', 'Far more room and bigger files.'],
    jam: ['Jam', 'Make beats live with up to 3 producers.']
  };
  const yes = '<span class="pp-yes">&#10003;</span>', no = '<span class="pp-no">&#10005;</span>';
  const row = (label, f, p, pr) => '<tr><td>' + label + '</td><td>' + f + '</td><td>' + p + '</td><td>' + pr + '</td></tr>';
  $('proBody').innerHTML =
    '<div class="pp-hero">' +
      '<div class="pp-brand"><svg width="44" height="44" viewBox="0 0 100 100"><rect x="6" y="6" width="88" height="88" rx="22" fill="#0a0a0a" stroke="#90AF2F" stroke-width="6.5"/><text x="50" y="57" text-anchor="middle" fill="#90AF2F" font-family="Inter, Arial" font-weight="900" font-size="38">FM</text></svg><span>FM STUDIO <b>PRO</b></span></div>' +
      '<h2>' + esc(title) + '</h2><p>' + esc(sub) + '</p>' +
      (extra ? '<div class="pp-note">' + esc(extra) + '</div>' : '') +
      (k !== 'release' && k !== 'general' ? '<div class="pp-free">You can still release your songs to Feelz Machine for free.</div>' : '') +
      '<button class="pp-cta" data-checkout="pro">Go Pro' + (money(pro.price_monthly) ? ' <small>' + money(pro.price_monthly) + ' a month</small>' : '') + '</button>' +
    '</div>' +
    '<div class="pp-cards">' + first.map(f => '<div class="pp-card' + (f === k ? ' hot' : '') + '">' + PRO_ART[f] + '<b>' + feat[f][0] + '</b><span>' + feat[f][1] + '</span></div>').join('') + '</div>' +
    '<div class="pp-plans"><table>' +
      '<tr><th></th><th>Free</th><th class="pp-pro">Pro' + (money(pro.price_monthly) ? '<small>' + money(pro.price_monthly) + '/mo</small>' : '') + '</th><th>Premium' + (money(prem.price_monthly) ? '<small>' + money(prem.price_monthly) + '/mo</small>' : '') + '</th></tr>' +
      row('Every instrument, plugin and drop', yes, yes, yes) +
      row('Cloud projects and autosave', yes, yes, yes) +
      row('Publish to Feelz Machine', '2 singles', 'Unlimited', 'Unlimited') +
      row('WAV export', no, yes, yes) +
      row('Project files on your device', no, yes, yes) +
      row('Team projects with credits', yes, yes, yes) +
      row('Start a Jam: up to 4 producers live, with voice (anyone you invite joins free)', no, yes, yes) +
      row('Your own sounds in the cloud', '100 MB', '2 GB', '10 GB') +
      row('Submit your sounds to the FM Studio library', no, yes, yes) +
      row('Design your own plugin faces', no, yes, yes) +
    '</table>' + currencyToggleHtml() + '</div>' +
    '<div class="pp-foot"><button class="pp-cta" data-checkout="pro">Go Pro</button><button class="pp-ghost" data-checkout="premium">Go Premium</button><button class="pp-ghost" data-close-pro="1">Keep making music</button></div>';
  $('proPage').classList.add('open');
}
let lastUpgradeArgs = ['general'];
function wirePro() {
  $('proPage').addEventListener('click', ev => {
    if (ev.target.closest('[data-close-pro]') || ev.target === $('proPage')) { $('proPage').classList.remove('open'); return; }
    const cur = ev.target.closest('[data-cur]');
    if (cur) { try { localStorage.setItem('fm_price_currency', cur.dataset.cur); } catch (e) {} openUpgrade.apply(null, lastUpgradeArgs); return; }
    const c = ev.target.closest('[data-checkout]');
    if (!c) return;
    $('proPage').classList.remove('open');
    if (!state.access.signed_in) { signInPopup(() => { refreshAccess().then(() => openInApp(FM_CONFIG.upgradeUrl, 'Pro and Premium')); }); return; }
    openInApp(FM_CONFIG.upgradeUrl, c.dataset.checkout === 'premium' ? 'Premium' : 'Pro');
  });
}
