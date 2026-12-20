// Explicit production smoke test with synthetic prompts. No cookie exports
// or real student records. Run only on your own deployment with a dedicated
// synthetic account supplied by the test operator, never a student's password.
import { chromium, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
const email = process.env.QA_STUDENT_EMAIL;
const password = process.env.QA_STUDENT_PASSWORD;
if (!email || !password) throw Error('Use a fresh synthetic QA account for each suite.');
const base = process.env.QA_URL;
if (!base || !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(base) || process.env.LIVE_QA !== 'synthetic')
  throw new Error('Set QA_URL to your production Vercel alias and LIVE_QA=synthetic explicitly.');
const name = process.argv[2] || 'sources';
if (!/^[a-z][a-z0-9-]{1,40}$/.test(name)) throw Error('Invalid test name');
const dir = resolve('qa/private', name + '-' + Date.now());
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PW_EXECUTABLE_PATH,
});
const context = await browser.newContext({
  viewport: { width: 1390, height: 900 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
// Keep interaction assertions tight while allowing a cold navigation to finish.
page.setDefaultNavigationTimeout(45000);
const errors = [],
  results = {},
  payloads = [],
  checks = [];
await page.addInitScript(() => {
  // Capture a clone of the app's own NDJSON stream. Chromium may evict a
  // streamed response before the automation client can call response.text().
  const send = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const res = await send(...args);
    if (res.url === location.origin + '/api/chat') {
      window.qaAnswer = res
        .clone()
        .text()
        .catch(() => null);
    }
    return res;
  };
});
const record = () =>
  writeFileSync(
    dir + '/run.json',
    JSON.stringify({ base, name, results, errors, checks }, null, 2) + '\n',
  );
const save = (id, data) => {
  results[id] = data;
  record();
  console.log(id, JSON.stringify(data).slice(0, 240));
};

const role = (name, where = page) => where.getByRole('button', { name, exact: true });
const input = page.getByLabel('Message Abstract AI');
const answers = page.locator('.answer');
const dlg = page.getByRole('dialog');
const chips = (app) => app.locator('.followups button');
const bodyLeak =
  /abstract-(?:widgets|memory|summary|followups)|profile_patch|annual_tuition_inr|memory_key|widgets_payload/;
let adult = false;
page.on('pageerror', (e) => errors.push({ type: 'exception', message: e.name }));
page.on('console', (m) => {
  if (m.type() === 'error')
    errors.push({
      type: 'console',
      message: m
        .text()
        .replace(/https?:\/\/\S+/g, '[URL]')
        .slice(0, 170),
    });
});
page.on('response', (r) => {
  if (r.url().startsWith(base + '/api/') && !r.ok())
    errors.push({ type: 'http', request: new URL(r.url()).pathname, status: r.status() });
});
async function ready() {
  await expect(input).toBeEnabled({ timeout: 35000 });
  await expect(role('Temporary chat')).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
}
async function snap(label, where = page) {
  await where.screenshot({ path: dir + '/' + label + '.png', animations: 'disabled', timeout: 16000 });
}
async function reload() {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await ready();
}
async function newChat() {
  const menu = role('Open sidebar');
  if (await menu.isVisible()) await menu.click();
  await role('New chat').click();
  await expect(answers).toHaveCount(0);
}
async function webToggle() {
  await role('Attach or search').click();
  await page.getByRole('switch', { name: 'Web search' }).click();
  await expect(page.locator('.search-on')).toHaveText('Web Search ON');
}
async function ask(id, text, trigger) {
  console.log('Sending', id);
  const started = Date.now();
  if (!trigger) await input.fill(text);
  const sent = page.waitForResponse(
    (r) => r.url() === base + '/api/chat' && r.request().method() === 'POST',
    { timeout: 190000 },
  );
  if (trigger) await trigger();
  else await role('Send message').click();
  if (!adult) {
    await page.getByRole('button', { name: /18\+.*Send/ }).click();
    adult = true;
  }
  const response = await sent;
  const { sessionId, mode, newChat, webSearch, attachments, messages, questionId } = response
    .request()
    .postDataJSON();
  const actor = {
    id,
    sessionId,
    mode,
    newChat,
    webSearch,
    questionId,
    history: messages?.length,
    files: attachments?.map((f) => f.type),
  };
  payloads.push(actor);
  writeFileSync(dir + '/sessions.json', JSON.stringify(payloads, null, 2), { mode: 0o600 });
  const body = await page.evaluate(() => window.qaAnswer);
  if (!body) throw Error('Missing chat response');
  const stream = body
    .trim()
    .split('\n')
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return { type: 'invalid' };
      }
    });
  const last = stream.at(-1);
  const diagnostic = {
    id,
    ms: Date.now() - started,
    http: response.status(),
    mode,
    webSearch,
    done: last.type,
    events: stream.filter((e) => e.type === 'status').map((e) => e.message),
  };
  if (last.type !== 'done') {
    const issue = last.message || last.error || 'Incomplete stream';
    save(id, { ...diagnostic, issue });
    await snap(id + '-failure');
    throw Error(id + ' ' + issue);
  }
  await expect(role('Temporary chat')).toBeEnabled({ timeout: 22000 });
  const latest = answers.last();
  await expect(chips(latest).first()).toBeVisible({ timeout: 12000 });
  await expect(latest.locator('.prose')).toBeVisible();
  const prose = await latest.locator('.prose').innerText();
  const chipValues = await chips(latest).allInnerTexts();
  const sources = await latest
    .locator('.sources a')
    .evaluateAll((els) => els.map((e) => ({ href: e.href, title: e.innerText })));
  const structure = await latest.locator('.prose').evaluate((e) => ({
    tables: e.querySelectorAll('table').length,
    bullets: e.querySelectorAll('li').length,
    paragraphs: e.querySelectorAll('p').length,
    overflow: e.scrollWidth - e.clientWidth,
    nested: e.querySelectorAll('li li').length,
  }));
  const leaked =
    bodyLeak.test(
      stream
        .filter((s) => s.type === 'text')
        .map((s) => s.text)
        .join(''),
    ) || bodyLeak.test(await latest.innerText());
  const emoji = (prose.match(/\p{Extended_Pictographic}/gu) || []).length;
  const data = {
    ...diagnostic,
    model: last.message.model,
    sourceMode: last.sourceMode,
    saved: last.saved,
    updated: last.message.updated,
    warning: last.message.warning,
    usage: last.usage,
    chipCount: chipValues.length,
    emoji,
    leaked,
    structure,
    sources,
    question: text,
    prose,
    chips: chipValues,
    widgets: last.message.widgets_payload,
  };
  save(id, data);
  await snap(id);
  await snap(id + '-answer', latest).catch(() => {});
  assert.ok(!leaked, 'Machine block in answer');
  assert.doesNotMatch(prose, /\$\\(?:ge|le|times|approx)|<br\s*\/?>/i);
  assert.ok(chipValues.length >= 2 && chipValues.length <= 3);
  assert.ok(emoji > 0 && emoji < 4);
  assert.equal(last.saved, mode !== 'temporary');
  assert.ok(sources.every((s) => s.href.startsWith('https://')));
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
  return { latest, data };
}
async function doCase(label, callback) {
  try {
    await callback();
    checks.push({ label, ok: true });
    console.log('Checked', label);
  } catch (e) {
    checks.push({ label, ok: false, reason: e.message.slice(0, 390) });
    console.log('Review', label, e.message.slice(0, 230));
    await snap(label + '-review').catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
  }
  record();
}
async function costFromComparison(latest, data) {
  const sort = latest.getByLabel('Sort colleges');
  const cards = latest.locator('.college');
  const comparison = data.widgets.find((w) => w.type === 'college_comparison');
  assert.ok(comparison);
  assert.equal(await cards.count(), comparison.colleges.length);
  const rows = await cards
    .locator('dl')
    .evaluateAll((lists) =>
      lists.map((dl) => Array.from(dl.children, (el) => Math.round(el.getBoundingClientRect().top))),
    );
  assert.deepEqual(rows[0], rows[1]);
  assert.equal(data.structure.tables >= 1, true);
  assert.ok(data.structure.bullets >= 1, 'Expected a table plus at least one decision point');
  const order = [];
  for (const [type, field, dirn] of [
    ['fees', 'annual_tuition_inr', 1],
    ['salary', 'avg_package_lpa', -1],
    ['fit', 'profile_match_score', -1],
  ]) {
    await sort.selectOption(type);
    const names = await cards.locator('h4').allInnerTexts();
    const expected = comparison.colleges.toSorted(
      (a, b) => dirn * ((a[field] ?? dirn * Infinity) - (b[field] ?? dirn * Infinity)),
    );
    assert.deepEqual(
      names,
      expected.map((c) => c.name),
    );
    order.push(names);
  }
  await sort.selectOption('fees');
  await cards.first().scrollIntoViewIfNeeded();
  await snap('03-comparison');
  const college = comparison.colleges.find((c) => c.name === order[0][0]);
  await role('Calculate total cost', cards.first()).click();
  const amount = async (label) => Number(await dlg.getByLabel(label, { exact: true }).inputValue());
  assert.equal(await amount('Annual tuition fee'), college.annual_tuition_inr ?? 0);
  assert.equal(await amount('Starting salary'), college.avg_package_lpa ?? 0);
  if (college.annual_hostel_inr != null)
    assert.equal(await amount('Annual hostel cost'), college.annual_hostel_inr);
  assert.equal(await amount('Course duration'), college.duration_years ?? 4);
  save('03-interaction', {
    order,
    tuition: college.annual_tuition_inr,
    hostel: college.annual_hostel_inr,
    salary: college.avg_package_lpa,
    duration: college.duration_years,
  });
  await snap('03-cost');
  await page.keyboard.press('Escape');
  await role('Save comparison', latest).click();
  await expect(latest.locator('.compare-widget .tool-save')).toHaveText('Saved');
  await page.setViewportSize({ width: 390, height: 844 });
  const grid = latest.locator('.comparison-grid');
  await grid.scrollIntoViewIfNeeded();
  const metrics = await grid.evaluate((el) => [
    el.scrollWidth,
    el.clientWidth,
    getComputedStyle(el).scrollSnapType,
  ]);
  await snap('03-mobile');
  assert.ok(metrics[0] > metrics[1] && metrics[2].includes('x'));
  await page.setViewportSize({ width: 1390, height: 900 });
}
async function sourceCases() {
  const prompt = 'Can you give me whole details about Amity University?';
  await doCase('01-overview', async () => {
    const { data } = await ask('01', prompt);
    assert.match(data.prose, /Amity/i);
    assert.ok(data.sources.length);
  });
  await doCase('02-search', async () => {
    await webToggle();
    await snap('09-on');
    const { data } = await ask(
      '02',
      'What are the courses available in Amity University and which are the best?',
    );
    assert.ok(data.webSearch && data.sources.length);
    assert.match(data.prose, /Amity/i);
    await page.locator('.search-on').click();
    await expect(page.locator('.search-on')).toHaveCount(0);
    await snap('09-off');
  });
  await doCase('08-history', async () => {
    await reload();
    await page.locator('.history-list').getByTitle(prompt, { exact: true }).click();
    await expect(answers).toHaveCount(2);
    for (const [i, id] of ['01', '02'].entries()) {
      const answer = answers.nth(i);
      assert.equal(await answer.locator('.prose').innerText(), results[id].prose);
      assert.equal(await chips(answer).count(), results[id].chipCount);
      assert.equal(await answer.locator('.sources a').count(), results[id].sources.length);
      if (results[id].warning) await expect(answer).toContainText(results[id].warning);
    }
    await snap('08');
  });
  await doCase('09-off', async () => {
    await newChat();
    const { data } = await ask('09', 'How can I organise a weekly revision plan?');
    assert.equal(data.webSearch, false);
    assert.equal(data.sourceMode, 'off');
    assert.equal(data.sources.length, 0);
  });
  await doCase('03-comparison', async () => {
    await newChat();
    const { latest, data } = await ask(
      '03',
      'Compare BITS Pilani vs VIT Vellore for B.Tech Computer Science.',
    );
    await costFromComparison(latest, data);
  });
  await doCase('15-scholarship', async () => {
    await newChat();
    const { latest, data } = await ask(
      '15',
      'What scholarships are available at Amity University and BITS Pilani?',
    );
    for (const tool of data.widgets.filter((entry) => entry.type === 'fee_calculator')) {
      assert.doesNotMatch(tool.defaults.college_name, /amity.*bits|bits.*amity/i);
    }
    const widget = latest.locator('.fee-widget').first();
    await expect(widget).toBeVisible();
    const tuition = widget.getByLabel('Annual tuition fee');
    const supplied = Number(await tuition.inputValue());
    if (!supplied) await tuition.fill('240000');
    if (await widget.getByLabel('Plan name').count())
      await widget.getByLabel('Plan name').fill('My scholarship example');
    const loan = widget.getByRole('switch', { name: 'Education loan estimator' });
    if ((await loan.getAttribute('aria-checked')) !== 'true') await loan.click();
    await widget.getByLabel('Loan coverage', { exact: true }).fill('70');
    const slider = widget.getByLabel('Scholarship', { exact: true });
    await slider.fill('0');
    const read = async () =>
      Promise.all(
        ['cost', 'emi', 'savings'].map(async (id) =>
          Number((await widget.getByTestId(id).innerText()).replace(/\D/g, '')),
        ),
      );
    const before = await read();
    await slider.fill('50');
    const after = await read();
    save('15-interaction', { supplied, before, after });
    assert.ok(after[0] < before[0] && after[1] < before[1]);
    assert.equal(before[0] - after[0], after[2]);
    await widget.scrollIntoViewIfNeeded();
    await snap('15-calculator');
    await role('Save estimate', widget).click();
    await expect(widget.locator('.tool-save')).toHaveText('Saved');
    await reload();
    await role('Saved tools').click();
    await expect(dlg.locator('.saved-tool')).toHaveCount(2);
    await snap('saved-tools');
    await page.keyboard.press('Escape');
  });
}
async function profileCases() {
  const prompt = 'Which colleges and courses should I target?';
  await doCase('04-profile', async () => {
    await role('Profile settings').click();
    await dlg.getByLabel('Highest education').fill('12th PCM');
    await dlg.getByLabel('Target degree').fill('B.Tech Data Science and AI');
    await dlg.getByLabel('Interests', { exact: true }).fill('Data Science, AI');
    await dlg.getByLabel('Annual fee budget').fill('400000');
    await dlg.getByPlaceholder('JEE, CAT or 12th').fill('12th PCM');
    await dlg.getByLabel('Score or rank').fill('92%');
    await snap('04-profile');
    const saved = page.waitForResponse(
      (r) => r.url() === base + '/api/profile' && r.request().method() === 'PATCH',
    );
    await role('Save profile').click();
    const response = await saved;
    assert.equal(response.status(), 200);
    await expect(dlg).toHaveCount(0);
    await reload();
    await role('Profile settings').click();
    await expect(dlg.getByLabel('Annual fee budget')).toHaveValue('400000');
    await expect(dlg.getByLabel('Score or rank')).toHaveValue('92%');
    await expect(dlg.getByLabel('Highest education')).toHaveValue('12th PCM');
    await expect(dlg.getByLabel('Target degree')).toHaveValue('B.Tech Data Science and AI');
    await page.keyboard.press('Escape');
  });
  await doCase('05-personal', async () => {
    const { data } = await ask('05', prompt);
    assert.equal(data.mode, 'personal');
    assert.match(data.prose, /data science|AI\b|artificial intelligence/i);
    assert.match(data.prose, /92|PCM|4[ ,]?00[ ,]?000|4\s*(?:L|lakh)/i);
  });
  await doCase('06-general', async () => {
    await role('Unpersonalized').click();
    await expect(role('Unpersonalized')).toHaveAttribute('aria-pressed', 'true');
    const { data } = await ask('06', prompt);
    assert.equal(data.mode, 'general');
    assert.equal(data.updated, false);
    assert.doesNotMatch(data.prose, /92%|your 4 lakh|your (?:₹|Rs\.?)\s*4/i);
  });
  await doCase('07-temporary', async () => {
    const query = 'Tell me about IIT Madras BS in Data Science';
    const original = await page.locator('.history-line').count();
    await role('Temporary chat').click();
    const { data } = await ask('07', query);
    assert.equal(data.mode, 'temporary');
    assert.equal(data.saved, false);
    await expect(page.locator('.temp-banner')).toBeVisible();
    await role('Open fee calculator').click();
    await expect(role('Save estimate', dlg)).toBeDisabled();
    await page.keyboard.press('Escape');
    await reload();
    await expect(answers).toHaveCount(0);
    await expect(page.locator('.history-line')).toHaveCount(original);
    await expect(page.locator('aside')).not.toContainText('IIT Madras BS');
    assert.equal(
      await page.evaluate(
        (q) =>
          Object.keys(localStorage)
            .filter((k) => k.startsWith('abstract.'))
            .some((k) => localStorage.getItem(k)?.includes(q)),
        query,
      ),
      false,
    );
    await snap('07-after');
  });
}
async function attachmentCases() {
  await doCase('12-camera', async () => {
    await role('Attach or search').click();
    await role('Camera').click();
    await expect(dlg.getByText(/Camera unavailable/)).toBeVisible({ timeout: 12000 });
    await snap('12-camera');
    await role('Cancel', dlg).click();
    await expect(dlg).toHaveCount(0);
  });
  await doCase('13-speech', async () => {
    // Only the browser recognition device is simulated. The application's own
    // start, interim result, stop and cleanup handlers run normally.
    await page.evaluate(() => {
      class SpeechAdapter {
        start() {
          this.onresult?.({ results: [[{ transcript: 'Design programmes in India' }]] });
        }
        stop() {
          this.onend?.();
        }
        abort() {
          this.onend?.();
        }
      }
      Object.defineProperty(window, 'SpeechRecognition', { configurable: true, value: SpeechAdapter });
    });
    await role('Start voice input').click();
    await expect(role('Stop recording')).toBeVisible();
    await snap('13-mic');
    await role('Stop recording').click();
    await expect(role('Start voice input')).toBeVisible();
    await expect(input).toHaveValue('Design programmes in India');
    await input.fill('');
    assert.equal(errors.length, 0);
  });
  const attach = async (label, file) => {
    await role('Attach or search').click();
    const chooser = page.waitForEvent('filechooser');
    await role(label).click();
    await (await chooser).setFiles(file);
    await expect(role('Remove ' + file.name)).toBeVisible();
  };
  await doCase('10-file', async () => {
    await attach('Files', {
      name: 'example-brochure.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        'Sample brochure for fictitious Pinewood Institute. BSc Analytics requires 68% in Class XII including mathematics. Tuition INR 147500 per year for three years. Optional housing INR 51000 per year. Applications close 28 June 2027.',
      ),
    });
    await snap('10-file');
    const { data } = await ask(
      '10',
      'Please summarize eligibility and fees from the attached sample brochure.',
    );
    assert.match(data.prose, /68/);
    assert.equal(data.sourceMode, 'off');
    assert.match(data.prose, /(?:1[\s,]?47[\s,]?500|1\.475)/);
  });
  await doCase('11-photo', async () => {
    await newChat();
    const dataURL = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 1000;
      canvas.height = 440;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 1000, 440);
      ctx.fillStyle = '#242957';
      ctx.font = 'bold 40px Arial';
      ctx.fillText('North Hill College • Annual fee chart', 44, 78);
      ctx.font = '34px Arial';
      [
        'Example fees • Fictional campus',
        'BCA tuition                  INR 136,000',
        'Hostel & meals           INR   48,000',
        'Library                         INR     4,000',
      ].forEach((l, i) => ctx.fillText(l, 45, 160 + i * 70));
      return canvas.toDataURL();
    });
    await attach('Photos', {
      name: 'sample-chart.png',
      mimeType: 'image/png',
      buffer: Buffer.from(dataURL.split(',')[1], 'base64'),
    });
    await expect(page.locator('.attachment img')).toBeVisible();
    await snap('11-photo');
    const { data } = await ask(
      '11',
      'Please explain the contents of this attached image. What is the total including everything?',
    );
    assert.match(data.prose, /1[,\s]?36[,\s]?000|1\.36/);
    assert.match(data.prose, /1[,\s]?88[,\s]?000|1\.88/);
  });
}
async function guidanceCases() {
  for (const [i, q, keyword] of [
    ['14', 'How should I prepare for BITSAT 2027 and what score do I need for CS?', /BITSAT/i],
    ['16', 'How are the placements for BCA Data Science graduates in India?', /BCA|data science/i],
    ['17', 'Should I pursue an MS in AI in Germany or an M.Tech in India after graduation?', /Germany/i],
  ]) {
    await doCase(i + '-guidance', async () => {
      await newChat();
      const { data } = await ask(i, q);
      assert.match(data.prose, keyword);
    });
  }
  await doCase('18-chips', async () => {
    const chip = chips(answers.last()).first();
    const label = await chip.innerText();
    const { data } = await ask('18', label, () => chip.click());
    assert.equal(await page.locator('.user-message').last().innerText(), label);
    assert.notDeepEqual(data.chips, results['17'].chips);
  });
  await doCase('20-edges', async () => {
    await newChat();
    const { data } = await ask('20a', 'I feel stressed about choosing the wrong college');
    assert.equal(data.sourceMode, 'off');
    assert.match(
      data.prose,
      /stress|worr|normal|natural|overwhelm|pressure|understand|feel|scary|choice|afraid/i,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await snap('20a-mobile');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
    await newChat();
    const nit = await ask('20b', 'NIT Trichy?');
    assert.match(nit.data.prose, /Trichy|Tiruchirappalli/i);
    await page.locator('.conversation').evaluate((e) => {
      e.scrollTop = 0;
    });
    await snap('20b-top');
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    save(
      '20-axe',
      audit.violations.map((v) => [v.id, v.nodes[0].target]),
    );
    await page.setViewportSize({ width: 1390, height: 900 });
    await snap('20b-desktop');
  });
}
async function recallCases() {
  await doCase('21-same-chat', async () => {
    const turns = [
      "I'm in 12th Commerce, love Finance, budget 2.5L/year.",
      'What is a capstone project?',
      'What is a university credit?',
      'How do I organize my weekly revision?',
      'Based on everything I told you earlier in this chat, which 3 colleges fit me best?',
    ];
    for (const [index, q] of turns.entries()) await ask('21' + String.fromCharCode(97 + index), q);
    assert.equal(new Set(payloads.map((p) => p.sessionId)).size, 1);
    const answer = results['21e'].prose;
    assert.match(answer, /commerce/i);
    assert.match(answer, /finance/i);
    assert.match(answer, /2[.]5|2[\s,]?50[\s,]?000/i);
  });
}
async function memoryCases() {
  await doCase('22-extract', async () => {
    const { data, latest } = await ask(
      '22',
      "Hi, I'm currently doing 12th PCM in Hyderabad, scored 95% in pre-boards, and want B.Tech AI under 3.5L per year.",
    );
    assert.equal(data.updated, true);
    await latest.locator('.updated-pill').click();
    await expect(role('Edit memory', dlg).first()).toBeVisible();
    const learned = await dlg.locator('.memory-row p').allInnerTexts();
    save('22-memories', learned);
    await snap('22-memories');
    await role('Student profile', dlg).click();
    await snap('22-profile');
    const info = await dlg.locator('input').evaluateAll((els) => els.map((e) => e.value));
    save('22-profile', info);
    await expect(dlg.getByLabel('Current course')).toHaveValue(/12.*PCM/i);
    await expect(dlg.getByLabel('Current city')).toHaveValue('Hyderabad');
    await expect(dlg.getByLabel('Annual fee budget')).toHaveValue('350000');
    await expect(dlg.getByLabel('Target degree')).toHaveValue(/AI|Artificial/i);
    assert.ok(info.some((v) => v.includes('95')));
    await page.keyboard.press('Escape');
  });
  await doCase('23-cross-chat', async () => {
    await ask(
      '23a',
      'Can we compare JNTUH and Osmania University in Hyderabad as options within my budget?',
    );
    await newChat();
    const { data } = await ask('23', 'What colleges did we discuss earlier for my budget?');
    assert.equal(data.sourceMode, 'off');
    assert.notEqual(payloads.at(-1).sessionId, payloads.at(-2).sessionId);
    assert.match(data.prose, /Osmania/i);
    assert.match(data.prose, /JNTU|Jawaharlal/i);
    assert.match(data.prose, /3\.5|3[\s,]?50[\s,]?000/);
  });
  await doCase('24-isolation', async () => {
    const q = 'What do you remember about my budget and past chats?';
    await role('Unpersonalized').click();
    await expect(role('Unpersonalized')).toHaveAttribute('aria-pressed', 'true');
    const general = await ask('24a', q);
    await role('Temporary chat').click();
    const temporary = await ask('24b', q);
    for (const turn of [general, temporary]) {
      assert.doesNotMatch(turn.data.prose, /3\.5|3[\s,]?50[\s,]?000|Hyderabad|95%|Osmania|JNTU/i);
      assert.equal(turn.data.updated, false);
    }
    assert.equal(general.data.mode, 'general');
    assert.equal(temporary.data.mode, 'temporary');
    await role('Temporary chat').click();
    await expect(role('Unpersonalized')).toHaveAttribute('aria-pressed', 'true');
    assert.equal(await answers.count(), 1);
  });
}

async function main() {
  console.log('Synthetic QA', name, dir.split('/').at(-1));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await expect(role('Sign in')).toBeEnabled({ timeout: 25000 });
  await expect(input).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await snap('landing');
  await role('Sign up').click();
  await expect(role('Sign up with Google', dlg)).toBeVisible();
  await snap('signup');
  await page.keyboard.press('Escape');
  await role('Sign in').click();
  await expect(role('Sign in with Google', dlg)).toBeVisible();
  await snap('signin');
  await dlg.getByLabel('Email address').fill(email);
  await dlg.getByLabel('Password', { exact: true }).fill(password);
  await role('Sign in with email', dlg).click();
  await ready();
  await expect(page.locator('.sidebar-bottom strong')).toHaveText(
    process.env.QA_DISPLAY_NAME || 'Demo Student',
  );
  await expect(page.locator('.google-button')).toHaveCount(0);
  await snap('workspace');
  if (name === 'sources') return sourceCases();
  if (name === 'profile') return profileCases();
  if (name === 'attachments') return attachmentCases();
  if (name === 'guidance') return guidanceCases();
  if (name === 'recall') return recallCases();
  if (name === 'memory') return memoryCases();
  throw Error('Unknown test suite');
}
try {
  await main();
  if (name === 'sources') {
    const grounded = ['01', '02'].every(
      (id) => results[id]?.sourceMode === 'google' && results[id]?.sources.length > 0,
    );
    console.log('Native Google Search gate (01, 02, 09):', grounded ? 'PASS' : 'FAIL');
    if (!grounded) process.exitCode = 1;
  }
  if (checks.some((c) => !c.ok) || errors.length) process.exitCode = 1;
} catch (e) {
  console.log(
    e.name,
    e.message.replaceAll(password, '[private]').replaceAll(email, '[private]').slice(0, 360),
  );
  process.exitCode = 1;
} finally {
  record();
  console.log('Browser errors', errors.length);
  await browser.close();
}
