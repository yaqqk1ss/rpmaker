import { createServer } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ORIGIN = 'https://rpmaker.xyz';
const root = process.cwd();
const dist = path.join(root, 'dist');

const server = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const load = (p) => server.ssrLoadModule(p);
const [{ en }, { ru }, { uk }, { legalEn }, { legalRu }, { legalUk }, plans, legal] = await Promise.all([
  load('/src/i18n/en.ts'), load('/src/i18n/ru.ts'), load('/src/i18n/uk.ts'),
  load('/src/legal/en.ts'), load('/src/legal/ru.ts'), load('/src/legal/uk.ts'),
  load('/src/lib/plans.ts'), load('/src/lib/legal.ts'),
]);
await server.close();

const { DAILY_LIMIT, PRO_PRICE, FREE_PRICE, RESET_PRICE, PAYOUT_MIN_CENTS } = plans;
const { SUPPORT, LEGAL_VERSION } = legal;

const LANGS = { en: { dict: en, texts: legalEn, locale: 'en-GB' }, ru: { dict: ru, texts: legalRu, locale: 'ru-RU' }, uk: { dict: uk, texts: legalUk, locale: 'uk-UA' } };
const PAGES = [
  { slug: 'pricing' },
  { slug: 'terms', doc: 'terms' },
  { slug: 'privacy', doc: 'privacy' },
  { slug: 'refunds', doc: 'refund' },
];

const UI = {
  en: {
    nav: { pricing: 'Pricing', terms: 'Terms of Use', privacy: 'Privacy Policy', refunds: 'Refund Policy' },
    open: 'Open RPMaker', updated: 'Last updated', support: 'Support', email: 'Email', langLabel: 'Language',
    pricing: {
      title: 'Pricing', metaDesc: 'RPMaker pricing: a free plan and RPMaker Pro for €2.99 per month. Resource pack editor for Minecraft Java Edition.',
      start: 'Start for free', pro: 'Get Pro in the app',
      addonTitle: 'Daily limit reset', addonPrice: 'one-time', addonText: `If you reach your daily limit of new resource packs, you can reset the counter for the current day for ${RESET_PRICE}. This is a one-time purchase, not a subscription.`,
      billingTitle: 'Billing details',
      billing: [
        `RPMaker Pro costs ${PRO_PRICE} per month and renews automatically every month until you cancel.`,
        'You can cancel at any time in your profile (Manage subscription). Pro stays active until the end of the period you have already paid for.',
        'Prices are in euros. Depending on your country, VAT or sales tax may be added at checkout.',
        'Payments are processed by Paddle, our reseller and merchant of record. We never see or store your card details.',
        'Refunds are described in the Refund Policy.',
      ],
      howTitle: 'How to subscribe',
      how: ['Create a free account in RPMaker (desktop app or web).', 'Open the pricing section in your profile and press “Get Pro”.', 'Pay on the secure Paddle checkout page. Pro activates within a minute.'],
    },
  },
  ru: {
    nav: { pricing: 'Тарифы', terms: 'Условия использования', privacy: 'Конфиденциальность', refunds: 'Возвраты' },
    open: 'Открыть RPMaker', updated: 'Обновлено', support: 'Поддержка', email: 'Почта', langLabel: 'Язык',
    pricing: {
      title: 'Тарифы', metaDesc: `Тарифы RPMaker: бесплатный план и RPMaker Pro за ${PRO_PRICE} в месяц. Редактор ресурспаков для Minecraft Java Edition.`,
      start: 'Начать бесплатно', pro: 'Оформить Pro в приложении',
      addonTitle: 'Сброс дневного лимита', addonPrice: 'разово', addonText: `Если вы достигли дневного лимита новых ресурспаков, можно сбросить счётчик за сегодня за ${RESET_PRICE}. Это разовая покупка, не подписка.`,
      billingTitle: 'Условия оплаты',
      billing: [
        `RPMaker Pro стоит ${PRO_PRICE} в месяц и продлевается автоматически каждый месяц, пока вы не отмените подписку.`,
        'Отменить можно в любой момент в профиле («Управление подпиской»). Pro остаётся активным до конца уже оплаченного периода.',
        'Цены указаны в евро. В зависимости от страны при оплате может добавляться НДС или налог с продаж.',
        'Платежи обрабатывает Paddle — наш реселлер и платёжный агент (merchant of record). Мы не видим и не храним данные вашей карты.',
        'Правила возврата описаны в политике возвратов.',
      ],
      howTitle: 'Как оформить подписку',
      how: ['Создайте бесплатный аккаунт в RPMaker (приложение или веб-версия).', 'Откройте тарифы в профиле и нажмите «Оформить Pro».', 'Оплатите на защищённой странице Paddle. Pro включится в течение минуты.'],
    },
  },
  uk: {
    nav: { pricing: 'Тарифи', terms: 'Умови використання', privacy: 'Конфіденційність', refunds: 'Повернення' },
    open: 'Відкрити RPMaker', updated: 'Оновлено', support: 'Підтримка', email: 'Пошта', langLabel: 'Мова',
    pricing: {
      title: 'Тарифи', metaDesc: `Тарифи RPMaker: безкоштовний план і RPMaker Pro за ${PRO_PRICE} на місяць. Редактор ресурспаків для Minecraft Java Edition.`,
      start: 'Почати безкоштовно', pro: 'Оформити Pro в застосунку',
      addonTitle: 'Скидання денного ліміту', addonPrice: 'одноразово', addonText: `Якщо ви досягли денного ліміту нових ресурспаків, можна скинути лічильник на сьогодні за ${RESET_PRICE}. Це одноразова покупка, а не підписка.`,
      billingTitle: 'Умови оплати',
      billing: [
        `RPMaker Pro коштує ${PRO_PRICE} на місяць і продовжується автоматично щомісяця, доки ви не скасуєте підписку.`,
        'Скасувати можна будь-коли в профілі («Керування підпискою»). Pro лишається активним до кінця вже оплаченого періоду.',
        'Ціни вказано в євро. Залежно від країни під час оплати може додаватися ПДВ або податок з продажів.',
        'Платежі обробляє Paddle — наш реселер і платіжний агент (merchant of record). Ми не бачимо і не зберігаємо дані вашої картки.',
        'Правила повернення описано в політиці повернень.',
      ],
      howTitle: 'Як оформити підписку',
      how: ['Створіть безкоштовний акаунт у RPMaker (застосунок або вебверсія).', 'Відкрийте тарифи в профілі та натисніть «Оформити Pro».', 'Оплатіть на захищеній сторінці Paddle. Pro увімкнеться протягом хвилини.'],
    },
  },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (s) => s
  .replaceAll('{telegram}', SUPPORT.telegram).replaceAll('{email}', SUPPORT.email)
  .replaceAll('{pro}', PRO_PRICE).replaceAll('{reset}', RESET_PRICE)
  .replaceAll('{minPayout}', `${(PAYOUT_MIN_CENTS / 100).toFixed(2)} €`)
  .replaceAll('{free}', String(DAILY_LIMIT.free)).replaceAll('{proLimit}', String(DAILY_LIMIT.pro));

const prefixOf = (lang) => (lang === 'en' ? '' : `/${lang}`);
const urlOf = (lang, slug) => `${prefixOf(lang)}/${slug}`;

const MARK = (() => {
  const rows = ['..gggg..', '.gGGGgg.', 'gGGgggdg', 'gggddddg', 'dddyyddd', 'ddyyyddd', '.dyydd..', '..yy....'];
  const col = { g: '#5fd068', G: '#8ee58f', d: '#8b5e3c', y: '#f4b740' };
  const rects = rows.flatMap((r, y) => [...r].map((c, x) => (c === '.' ? '' : `<rect x="${x}" y="${y}" width="1" height="1" fill="${col[c]}"/>`))).join('');
  return `<svg width="28" height="28" viewBox="0 0 8 8" shape-rendering="crispEdges" aria-hidden="true">${rects}</svg>`;
})();

const CSS = `
*{box-sizing:border-box}html{color-scheme:dark}
body{margin:0;background:#0e1015;color:#eef1f6;font:16px/1.65 'Segoe UI',Arial,sans-serif}
a{color:#8ee58f}a:hover{color:#fff}
.wrap{max-width:920px;margin:0 auto;padding:0 20px}
header{border-bottom:2px solid #1f2430;background:#13161d}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:14px 28px;padding-top:14px;padding-bottom:14px}
.logo{display:inline-flex;align-items:center;gap:10px;font:700 20px/1 monospace;color:#eef1f6;text-decoration:none;letter-spacing:.5px}
.logo b{color:#5fd068}
nav{display:flex;flex-wrap:wrap;gap:6px 20px;flex:1}
nav a{color:#a3acbc;text-decoration:none;font-size:15px}nav a:hover,nav a[aria-current]{color:#fff}
nav a[aria-current]{border-bottom:2px solid #5fd068}
.btn{display:inline-block;background:#5fd068;color:#08200c;font-weight:700;text-decoration:none;padding:10px 18px;box-shadow:inset -3px -3px 0 #2f8a3a,inset 3px 3px 0 #8ee58f}
.btn:hover{background:#8ee58f;color:#08200c}
.btn.ghost{background:#222733;color:#eef1f6;box-shadow:inset -3px -3px 0 #151922,inset 3px 3px 0 #2f3646}
.lang{display:flex;gap:10px;font-size:14px}.lang a{color:#a3acbc;text-decoration:none}.lang a[aria-current]{color:#fff;font-weight:700}
main{padding:40px 0 56px}
h1{font-size:34px;line-height:1.2;margin:0 0 8px}
h2{font-size:21px;margin:34px 0 8px}
p{margin:0 0 12px}ul,ol{padding-left:22px;margin:0 0 12px}li{margin-bottom:6px}
.muted{color:#a3acbc}.faint{color:#6c7586;font-size:14px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px;margin:26px 0}
.card{background:#1a1e27;border:2px solid #2f3646;padding:22px;display:flex;flex-direction:column;gap:6px}
.card.pro{border-color:#5fd068}
.card h2{margin:0}.price{font-size:34px;font-weight:700;margin:2px 0 6px}.price small{font-size:15px;font-weight:400;color:#a3acbc}
.card ul{list-style:none;padding:0;flex:1}.card li{padding-left:22px;position:relative}
.card li:before{content:"";position:absolute;left:0;top:9px;width:8px;height:8px;background:#5fd068}
.addon{background:#1a1e27;border:2px solid #2f3646;padding:18px 22px}
footer{border-top:2px solid #1f2430;background:#13161d;padding:26px 0;font-size:14px}
footer nav{margin-bottom:10px}footer p{margin:6px 0}
@media(max-width:560px){h1{font-size:27px}}
`;

function layout(lang, page, bodyHtml, title, desc) {
  const ui = UI[lang];
  const dict = LANGS[lang].dict;
  const alternates = Object.keys(LANGS).map((l) => `<link rel="alternate" hreflang="${l}" href="${ORIGIN}${urlOf(l, page.slug)}">`).join('\n');
  const nav = PAGES.map((p) => `<a href="${urlOf(lang, p.slug)}"${p.slug === page.slug ? ' aria-current="page"' : ''}>${esc(ui.nav[p.slug])}</a>`).join('');
  const langs = Object.keys(LANGS).map((l) => `<a href="${urlOf(l, page.slug)}" hreflang="${l}"${l === lang ? ' aria-current="true"' : ''}>${l.toUpperCase()}</a>`).join('');
  const canonical = `${ORIGIN}${urlOf(lang, page.slug)}`;
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — RPMaker</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
${alternates}
<link rel="alternate" hreflang="x-default" href="${ORIGIN}${urlOf('en', page.slug)}">
<link rel="icon" href="/favicon.png">
<meta property="og:title" content="${esc(title)} — RPMaker">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<meta property="og:image" content="${ORIGIN}/favicon.png">
<style>${CSS}</style>
</head>
<body>
<header><div class="wrap">
<a class="logo" href="${ORIGIN}/">${MARK}<span>RP<b>Maker</b></span></a>
<nav aria-label="Pages">${nav}</nav>
<div class="lang" aria-label="${esc(ui.langLabel)}">${langs}</div>
<a class="btn" href="${ORIGIN}/">${esc(ui.open)}</a>
</div></header>
<main><div class="wrap">
${bodyHtml}
</div></main>
<footer><div class="wrap">
<nav aria-label="Legal">${nav}</nav>
<p>${esc(ui.support)}: <a href="${SUPPORT.telegramUrl}" rel="noopener">Telegram @${esc(SUPPORT.telegram)}</a> · <a href="mailto:${SUPPORT.email}">${esc(SUPPORT.email)}</a></p>
<p class="faint">${esc(dict.landing.footer)}</p>
</div></footer>
</body>
</html>
`;
}

function legalBody(lang, doc) {
  const ui = UI[lang];
  const d = LANGS[lang].texts[doc];
  const date = new Date(LEGAL_VERSION).toLocaleDateString(LANGS[lang].locale, { year: 'numeric', month: 'long', day: 'numeric' });
  const sections = d.sections.map((s) => {
    const bullets = s.p.filter((x) => x.startsWith('• '));
    const plain = s.p.filter((x) => !x.startsWith('• '));
    return `<section><h2>${esc(s.h)}</h2>${plain.map((x) => `<p>${esc(fill(x))}</p>`).join('')}${bullets.length ? `<ul>${bullets.map((x) => `<li>${esc(fill(x.slice(2)))}</li>`).join('')}</ul>` : ''}</section>`;
  }).join('\n');
  return { title: d.title, desc: fill(d.intro).slice(0, 200), html: `<h1>${esc(d.title)}</h1><p class="faint">${esc(ui.updated)}: ${esc(date)}</p><p class="muted">${esc(fill(d.intro))}</p>\n${sections}` };
}

function pricingBody(lang) {
  const ui = UI[lang], pp = ui.pricing, dict = LANGS[lang].dict;
  const free = dict.pricing.free, pro = dict.pricing.pro;
  const card = (cls, tier, price, per, cta, href) => `<div class="card ${cls}"><h2>${esc(tier.title)}</h2><div class="price">${esc(price)} <small>${esc(per)}</small></div><ul>${tier.perks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><a class="btn${cls ? '' : ' ghost'}" href="${href}">${esc(cta)}</a></div>`;
  const html = `<h1>${esc(pp.title)}</h1><p class="muted">${esc(dict.landing.pricingSub)}</p>
<div class="cards">${card('', free, FREE_PRICE, free.per, pp.start, `${ORIGIN}/`)}${card('pro', pro, PRO_PRICE, pro.per, pp.pro, `${ORIGIN}/`)}</div>
<div class="addon"><h2 style="margin-top:0">${esc(pp.addonTitle)} — ${esc(RESET_PRICE)} <small class="muted" style="font-size:15px;font-weight:400">${esc(pp.addonPrice)}</small></h2><p style="margin:0">${esc(pp.addonText)}</p></div>
<h2>${esc(pp.billingTitle)}</h2><ul>${pp.billing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
<p><a href="${urlOf(lang, 'refunds')}">${esc(UI[lang].nav.refunds)}</a> · <a href="${urlOf(lang, 'terms')}">${esc(UI[lang].nav.terms)}</a> · <a href="${urlOf(lang, 'privacy')}">${esc(UI[lang].nav.privacy)}</a></p>
<h2>${esc(pp.howTitle)}</h2><ol>${pp.how.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
  return { title: pp.title, desc: pp.metaDesc, html };
}

const urls = [];
for (const lang of Object.keys(LANGS)) {
  for (const page of PAGES) {
    const body = page.doc ? legalBody(lang, page.doc) : pricingBody(lang);
    const html = layout(lang, page, body.html, body.title, body.desc);
    const dir = path.join(dist, prefixOf(lang), page.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'index.html'), html);
    urls.push(`${ORIGIN}${urlOf(lang, page.slug)}`);
  }
}
console.log(`static pages: ${urls.length}`);
