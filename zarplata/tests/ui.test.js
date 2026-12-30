// node tests/ui.test.js [папка для скриншотов]
const {chromium} = require('playwright'), assert = require('assert'), path = require('path');
const shots = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({viewport:{width:360,height:720}, deviceScaleFactor:2, hasTouch:true, isMobile:true, timezoneId:'Europe/Kyiv'});
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.clock.install({time:new Date('2026-12-30T18:00:00+02:00')});
  await p.goto('file://' + path.resolve(__dirname, '../assets/index.html'));
  const shot = n => shots && p.screenshot({path:`${shots}/${n}.png`});
  const tab = t => p.click(`nav [data-tab=${t}]`);
  const total = async () => (await p.textContent('#total')).replace(/\u00a0/g, ' ');
  const addModel = async (n, pr) => { await tab('models'); await p.click('main [data-model="0"]'); await p.fill('#fName', n); await p.fill('#fPrice', pr); await p.click('[type=submit]'); };
  const setDate = d => p.evaluate(d => { const i = document.getElementById('date'); i.value = d; i.dispatchEvent(new Event('change',{bubbles:true})); }, d);
  const per = async k => { await tab('pay'); await p.click(`[data-per=${k}]`); return total(); };

  await tab('add'); assert(await p.isVisible('text=Сначала добавьте модель'));
  await addModel('C19', '155'); await addModel('C16', '80,50'); await addModel('C202 <b>', '1200');
  await p.click('main [data-model="0"]'); await p.fill('#fName', 'c19'); await p.fill('#fPrice', '1'); await p.click('[type=submit]');
  assert.equal(await p.textContent('#fErr'), 'Такая модель уже есть');
  await p.fill('#fName', 'X'); await p.fill('#fPrice', '0'); await p.click('[type=submit]');
  assert.match(await p.textContent('#fErr'), /цену/); await shot('dialog');
  assert.equal(await p.evaluate('onBack()'), true); await shot('models');

  await tab('add'); await p.fill('[data-id="1"].qty', '9'); await p.fill('[data-id="2"].qty', '3'); await shot('add');
  await p.click('#done'); assert.equal(await total(), '1 636,50 грн');       // 9*155 + 3*80.50
  for (const [d, q] of [['2026-12-29','10'],['2026-12-24','1'],['2026-12-23','2'],['2026-11-30','4'],['2025-12-31','7']]) {
    await tab('add'); await setDate(d); await p.fill('[data-id="1"].qty', q);
  }
  await p.reload();                                                          // данные пережили перезапуск
  assert.equal(await per('today'), '1 636,50 грн');
  assert.equal(await per('yest'), '1 550 грн');
  assert.equal(await per('week'), '3 341,50 грн');                           // 24–30 декабря, 23-е не входит
  assert.equal(await per('month'), '3 651,50 грн'); await shot('month');
  await p.click('[data-shift="-1"]'); assert.equal(await total(), '620 грн');
  assert.equal(await per('year'), '4 271,50 грн'); await shot('year');
  await p.click('[data-month="2026-11"]'); assert.equal(await total(), '620 грн');
  await per('year'); await p.click('[data-shift="-1"]'); assert.equal(await total(), '1 085 грн');

  // новая цена не трогает старое, пока не попросили
  const price = async (v, old) => { await tab('models'); await p.click('main [data-model="1"]'); await p.fill('#fPrice', v); if (old) await p.check('#fOld'); await p.click('[type=submit]'); };
  await price('200'); assert.equal(await per('yest'), '1 550 грн');
  await price('200', true); assert.equal(await per('yest'), '2 000 грн');
  // удалённая модель остаётся в зарплате
  await tab('models'); await p.click('main [data-model="1"]'); await p.click('#fDel'); await p.click('#fDel');
  assert.equal(await per('yest'), '2 000 грн');
  // исправление: пустое количество убирает запись
  await p.click('[data-day="2026-12-29"]'); await p.fill('[data-id="1"].qty', ''); assert.equal(await per('yest'), '0 грн');
  // полночь
  await tab('add'); await p.clock.setFixedTime(new Date('2027-01-01T00:05:00+02:00'));
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await p.inputValue('#date'), '2027-01-01');
  // повреждённые данные не перезаписываются
  await p.evaluate(() => localStorage.setItem('zarplata', '{oops')); await p.reload();
  assert(await p.isVisible('text=Не удалось прочитать данные')); assert.equal(await p.evaluate(() => localStorage.getItem('zarplata')), '{oops');
  assert.deepEqual(errs, []); await b.close(); console.log('OK');
})().catch(e => { console.error(e); process.exit(1); });
