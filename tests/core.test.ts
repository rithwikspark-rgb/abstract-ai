import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { calculate, defaultEstimate, period, rupees, forOneCollege } from '../lib/finance';
import { packHistory, estimateTokens, needsSearch, ACTIVE_BUDGET } from '../lib/context';
import { parseAbstractResponse, visiblePrefix } from '../lib/parseAbstractResponse';
import { abstractSystemPrompt } from '../lib/prompts/abstractSystemPrompt';
import { cursorFilter, page, body } from '../lib/server/http';
import { MemoryWindow } from '../lib/server/rate';
import { supportedFacts, rollingSummary } from '../lib/server/learning';
import { prepareFiles } from '../lib/server/files';
import { contextFor } from '../lib/server/context';
import { types } from '../lib/attachments';
import { defaults } from '../lib/client';
import { inputSchema, profileSchema, widgetSchema } from '../lib/validation';
import { extractPage } from '../lib/server/sources';
import { gzipSync } from 'node:zlib';
import { z } from 'zod';

const id = () => crypto.randomUUID();
const fence = (key: string, json: unknown) =>
  '```abstract-' + key + '\n' + JSON.stringify(json) + '\n```';
const book = {
  type: 'college_comparison',
  title: 'Degrees',
  colleges: [
    { name: 'West', annual_tuition_inr: 200000 },
    { name: 'East', annual_tuition_inr: 150000 },
  ],
};
const updated = {
  profile_patch: {
    target_degree: 'B.Tech AI',
    annual_budget_inr: 350000,
    highest_education: null,
    interests: [],
    exam_scores: {},
    personalized_mode: false,
  },
  memories: [{ category: 'budget', memory_key: 'budget', fact_text: 'Budget of 3.5 lakh' }],
};
const q = ['Which one costs less?', 'What are the admissions requirements?', 'Are there scholarships?'];
const text = 'Here is a comparison. 🎓\n\n- **Focus:** Engineering\n\nWhich would you prefer?';
const raw = [
  text,
  fence('widgets', [book]),
  fence('followups', q),
  fence('memory-updates', updated),
  fence('summary', { summary: 'Discussed degree choices.' }),
].join('\n\n');

test('Every streamed prefix is visible prose, even at partial opening fences', () => {
  for (const label of ['widgets', 'followups', 'memory-updates', 'summary']) {
    const stream = text + '\r\n' + fence(label, updated);
    let last = '';
    for (let i = 1; i <= stream.length; i++) {
      const { text: next } = visiblePrefix(stream.slice(0, i));
      assert.ok(text.startsWith(next), 'machine data leaked at ' + i);
      assert.ok(next.startsWith(last));
      last = next;
    }
    assert.equal(last, text);
  }
  for (let i = 1; i <= raw.length; i++) assert.ok(text.startsWith(visiblePrefix(raw.slice(0, i)).text));
});
test('Parser handles multiple blocks, numeric limits, incomplete JSON and repeated keys', () => {
  const result = parseAbstractResponse(raw, 'test', true);
  assert.equal(result.content, text);
  assert.deepEqual(result.followups, q);
  assert.equal(result.widgets.length, 1);
  assert.deepEqual(result.learned.patch, { target_degree: 'B.Tech AI', annual_budget_inr: 350000 });
  assert.equal(result.learned.facts.length, 1);
  assert.equal(result.learned.summary, 'Discussed degree choices.');
  assert.equal(parseAbstractResponse(raw).learned.facts.length, 0);
  for (const malformed of [
    '```abstract-widgets\n{bad}',
    '```abstract-memory-updates\n{',
    '```json\n{"profile_patch":',
    '[{"type":"fee_calculator"}]',
    '~~~abstract-followups\n[bad]',
  ]) {
    const p = parseAbstractResponse(text + '\n\n' + malformed);
    assert.equal(p.content, text);
    assert.deepEqual(p.widgets, []);
    assert.ok([2, 3].includes(p.followups.length));
  }
  assert.equal(
    parseAbstractResponse('```abstract-widgets\n{error\n```\n' + fence('followups', q)).followups[1],
    q[1],
  );
  assert.equal(
    parseAbstractResponse(fence('followups', ['a', {}, null, q[0], q[0]])).followups.length,
    3,
  );
  assert.equal(visiblePrefix('Use `student` in a formula.', true).text, 'Use `student` in a formula.');
});
test('Widget shape is bounded and malformed output cannot crash a calculator', () => {
  assert.equal(widgetSchema.safeParse({ ...book, colleges: [{ name: 'a' }] }).success, false);
  assert.equal(
    widgetSchema.safeParse({ ...book, colleges: Array(5).fill({ name: 'a' }) }).success,
    false,
  );
  assert.equal(
    widgetSchema.safeParse({ type: 'fee_calculator', defaults: { duration_years: 0 } }).success,
    false,
  );
  const result = parseAbstractResponse(
    fence('widgets', [
      { type: 'fee_calculator', defaults: { annual_tuition_inr: null } },
      { type: 'invalid' },
      book,
    ]),
  );
  assert.equal(result.widgets.length, 2);
});
test('Mixed college estimates discard shared numbers while one college keeps its inputs', () => {
  for (const college_name of [
    'Amity University / BITS Pilani',
    'Amity vs. BITS',
    'VIT and BITS Pilani',
  ]) {
    const mixed = { ...defaultEstimate, college_name, scholarship_percent: 70 };
    const parsed = parseAbstractResponse(
      fence('widgets', [{ type: 'fee_calculator', title: college_name, defaults: mixed }]),
    );
    const item = parsed.widgets[0];
    assert.ok(item.type === 'fee_calculator');
    assert.equal(item.defaults.college_name, '');
    assert.equal(item.defaults.annual_tuition_inr + item.defaults.annual_hostel_inr, 0);
    assert.equal(item.defaults.expected_starting_salary_lpa, 0);
    assert.equal(item.defaults.scholarship_percent, 0);
    assert.doesNotMatch(item.title, /Amity|BITS/);
    assert.deepEqual(item.defaults, forOneCollege(mixed));
  }
  for (const name of [
    'School of Arts and Sciences',
    'BITS Pilani',
    'Indian Institute of Science Education and Research',
  ]) {
    const single = { ...defaultEstimate, college_name: name };
    assert.equal(forOneCollege(single), single);
  }
});
test('No off-mode profile, memory, past-chat, or summary injection', () => {
  const args = {
    search: true,
    profile: { ...defaults, target_degree: 'Secret course', display_name: 'Private name' },
    previousSummary: 'Earlier budget',
    updateSummary: true,
    memories: Array.from({ length: 51 }, (_, i) => ({
      memory_key: 'fact_' + i,
      category: 'other' as const,
      fact_text: 'Learning ' + i,
    })),
    summaries: Array.from({ length: 16 }, (_, i) => ({
      title: 'Past title ' + i,
      rolling_summary: 'Previous chat ' + i,
    })),
  };
  for (const mode of ['temporary', 'general'] as const) {
    const prompt = abstractSystemPrompt({ ...args, mode });
    assert.match(
      prompt,
      mode === 'general' ? /still saves this conversation/ : /does not save it in history/,
    );
    assert.doesNotMatch(
      prompt,
      /Secret course|Private name|Earlier budget|Learning 0|Past title|Previous chat|```abstract-memory-updates/,
    );
  }
  const on = abstractSystemPrompt({ ...args, mode: 'personal' });
  assert.match(on, /Secret course/);
  assert.match(on, /Learning 49/);
  assert.match(on, /Previous chat 14/);
  assert.doesNotMatch(on, /Learning 50|Previous chat 15|Private name/);
  const disabled = abstractSystemPrompt({
    ...args,
    mode: 'personal',
    profile: { ...args.profile, auto_memory_enabled: false },
  });
  assert.doesNotMatch(disabled, /```abstract-memory-updates|```abstract-summary/);
});
test('Temporary context never accesses the database and packs all messages', async () => {
  const identity = {
    uid: id(),
    get db(): never {
      throw Error('unexpected database access');
    },
  };
  const messages = Array.from({ length: 94 }, (_, i) => ({
    role: i % 2 ? ('assistant' as const) : ('user' as const),
    content: 'turn ' + i,
  }));
  const input = inputSchema.parse({
    mode: 'temporary',
    text: 'hi',
    messages,
    sessionId: id(),
    questionId: id(),
    answerId: id(),
    webSearch: true,
    newChat: true,
    adult: true,
  });
  const loaded = await contextFor(identity, input, 1);
  assert.equal(loaded.active.history.length, 94);
  assert.equal(loaded.active.history[0].content, 'turn 0');
  assert.equal(loaded.version, null);
  assert.throws(() => inputSchema.parse({ ...input, mode: 'personal' }));
  assert.throws(() => inputSchema.parse({ ...input, adult: false }));
  assert.throws(() => inputSchema.parse({ ...input, user_id: id() }));
});
test('1M context reserves 100k and trims old pairs only at the active budget', () => {
  assert.equal(ACTIVE_BUDGET, 900000);
  assert.equal(estimateTokens('12345', 258), 260);
  const turns = Array.from({ length: 120 }, (_, i) => ({
    role: i % 2 ? ('assistant' as const) : ('user' as const),
    content: 'x'.repeat(30000),
  }));
  const all = packHistory(turns);
  assert.equal(all.tokens, 900000);
  assert.equal(all.history.length, 120);
  assert.equal(all.trimmed, false);
  const clipped = packHistory([...turns, turns[0], turns[1]]);
  assert.equal(clipped.history.length, 120);
  assert.equal(clipped.trimmed, true);
  const small = packHistory(turns, 899999);
  assert.equal(small.history[0].role, 'user');
  assert.equal(small.history.length, 118);
  assert.equal(
    packHistory([{ role: 'user', content: 'a', token_estimate: 250 }], 200).history.length,
    0,
  );
});
test('Gzip request is bounded after decompression', async () => {
  const req = (v: string) =>
    new Request('http://localhost', {
      method: 'POST',
      headers: { 'Content-Type': 'application/gzip' },
      body: new Uint8Array(gzipSync(JSON.stringify(v))),
    });
  assert.equal(await body(req('ready'), z.string(), 200), 'ready');
  await assert.rejects(body(req('x'.repeat(1000)), z.string(), 100));
});
test('Grounding detects named schools, fees and current questions', () => {
  for (const q of [
    'NIT Trichy?',
    'BITSAT 2027',
    'IIT Madras',
    'scholarships',
    'What are the courses available in Amity University?',
    'current fees',
  ])
    assert.equal(needsSearch(q), true);
  assert.equal(needsSearch('hi', true), true);
  assert.equal(needsSearch('hello'), false);
});
test('Only query external sources when private context alone cannot answer the question', () => {
  const brochure = 'Summarize eligibility and fees from the attached brochure.';
  assert.equal(needsSearch(brochure, false, true), false);
  assert.equal(needsSearch(brochure, true, true), true);
  assert.equal(needsSearch(brochure + ' Verify the latest fees.', false, true), true);
  assert.equal(needsSearch('I feel stressed about choosing the wrong college'), false);
  assert.equal(needsSearch('I feel nervous about BITSAT 2027 deadlines'), true);
  assert.equal(needsSearch('What colleges did we discuss earlier for my budget?'), false);
  assert.equal(needsSearch('What colleges did we discuss? Please check their fees.'), true);
});
test('Memory uses explicit values only and never copies model settings or third-party budgets', () => {
  const learned = parseAbstractResponse(raw, '', true).learned;
  const msg =
    "Hi, I'm currently doing 12th PCM in Hyderabad, scored 95% in pre-boards, and want B.Tech AI under 3.5L per year.";
  const extracted = supportedFacts(msg, learned, defaults);
  assert.equal(extracted.patch.current_course, '12th PCM');
  assert.equal(extracted.patch.target_degree, 'B.Tech AI');
  assert.equal(extracted.patch.currently_studying, true);
  assert.equal(extracted.patch.annual_budget_inr, 350000);
  assert.equal(extracted.facts.filter((f) => f.memory_key === 'budget').length, 1);
  assert.equal(
    supportedFacts('My friend has a budget of 3.5L per year', learned, defaults).facts.length,
    0,
  );
  assert.equal(
    supportedFacts('What are the entry requirements?', learned, defaults).patch.annual_budget_inr,
    undefined,
  );
  assert.equal(
    supportedFacts('My salary is 3.5L per year', learned, defaults).patch.annual_budget_inr,
    undefined,
  );
  assert.equal(
    supportedFacts('My budget is ₹4,50,000 per year', learned, defaults).patch.annual_budget_inr,
    450000,
  );
  assert.equal(
    supportedFacts('Do not remember my budget of 2L per year', learned, defaults).facts.length,
    0,
  );
  assert.ok((rollingSummary(msg, 'word '.repeat(500), null)?.length ?? 0) <= 600);
  assert.equal(rollingSummary('My student email is a@b.de', '', null), null);
  assert.equal(profileSchema.partial().strict().safeParse({ user_id: id() }).success, false);
});
test('Scholarship, hostel, loan, EMI and gross-salary payback boundaries', () => {
  const a = calculate({ ...defaultEstimate, loan_enabled: true });
  assert.equal(a.cost, 1160000);
  assert.equal(a.principal, 812000);
  assert.equal(a.months, 24);
  assert.equal(Math.round(a.emi), 13271);
  const b = calculate({ ...defaultEstimate, loan_enabled: true, scholarship_percent: 50 });
  assert.equal(b.cost, 760000);
  assert.equal(b.saved, 400000);
  assert.ok(b.emi < a.emi);
  const c = calculate({
    ...defaultEstimate,
    include_hostel: false,
    scholarship_percent: 100,
    loan_enabled: true,
  });
  assert.equal(c.cost, 0);
  assert.equal(c.emi, 0);
  assert.equal(c.months, 0);
  assert.equal(calculate({ ...defaultEstimate, expected_starting_salary_lpa: 0 }).months, null);
  assert.equal(period(19), '1 yr 7 mo');
  assert.equal(period(0), '0 mo');
  assert.equal(rupees(450000), '₹4,50,000');
  const d = calculate({
    ...defaultEstimate,
    annual_tuition_inr: 100000,
    duration_years: 1,
    include_hostel: false,
    loan_enabled: true,
    loan_percent: 100,
    loan_interest_rate: 12,
    loan_tenure_years: 1,
  });
  assert.ok(Math.abs(d.emi - 8884.87886783417) < 0.0001);
});
test('Sliding window enforces both dimensions and boundary expiry', () => {
  const w = new MemoryWindow();
  for (let i = 0; i < 20; i++) assert.equal(w.admit(['uid', 'ip'], 100 * i), 0);
  assert.equal(w.admit(['uid', 'ip-2'], 2000), 58);
  assert.equal(w.admit(['uid-2', 'ip'], 2000), 58);
  assert.equal(w.admit(['uid', 'ip'], 60000), 0);
  assert.equal(w.admit(['uid', 'ip'], 60001), 1);
});
test('Keyset cursors use id as a tie breaker and reject invalid query syntax', () => {
  const row = { id: id(), created_at: '2026-03-01T12:00:00.123456+00:00' };
  const first = page([row], 1);
  assert.match(cursorFilter(first.cursor)!, /id.lt/);
  assert.throws(() => cursorFilter('2026-01-01|oops'));
  assert.equal(page([], 25).cursor, null);
});
test('Files support JPEG, PNG, WEBP, PDF, TXT and DOCX and persist only metadata', () => {
  const xml =
    '<w:document><w:body><w:p><w:r><w:t>Annual tuition INR 230000</w:t></w:r></w:p></w:body></w:document>';
  const doc = Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }));
  const file = (ext: keyof typeof types, b: Buffer) => ({
    name: 'sample.' + ext,
    type: types[ext],
    size: b.length,
    data: b.toString('base64'),
  });
  for (const [ext, b] of [
    ['txt', Buffer.from('Annual tuition')],
    ['docx', doc],
    ['pdf', Buffer.from('%PDF-1.5')],
    ['png', Buffer.from('89504e470d0a1a0a', 'hex')],
    ['jpg', Buffer.from('ffd8ff', 'hex')],
    ['webp', Buffer.from('RIFF1234WEBP')],
  ] as const) {
    const f = prepareFiles([file(ext, b)]);
    assert.equal(f.meta.length, 1);
    assert.equal('data' in f.meta[0], false);
    assert.ok(f.tokens > 0);
    if (ext === 'docx' || ext === 'txt') assert.match(f.parts[0].text!, /Annual tuition/);
    else assert.equal(f.parts[0].inlineData?.mimeType, types[ext]);
  }
  assert.throws(() => prepareFiles([file('pdf', Buffer.from('not pdf'))]));
  assert.throws(() => prepareFiles([file('docx', Buffer.from('not docx'))]));
});
test('Official reference text excludes scripts and page navigation', () => {
  assert.equal(
    extractPage('<nav>Menu</nav><script>junk()</script><p>Cost is   10</p><svg>abc</svg>'),
    'Cost is 10',
  );
});

import { comparisonTakeaways, finishText } from '../lib/server/format';

test('A comparison has decision points even if only a table came back', () => {
  const sample = widgetSchema.parse(book);
  assert.ok(sample.type === 'college_comparison');
  const prose =
    'Here are two options.\n\n| School | Cost |\n| --- | ---: |\n| West | 2L |\n| East | 1.5L |\n\nWhich do you prefer?';
  const result = comparisonTakeaways(prose, sample);
  assert.match(result, /₹50,000/);
  assert.equal(result.match(/^- /gm)?.length, 2);
  assert.ok(result.indexOf('- **Fees') > result.indexOf('East'));
  assert.ok(result.endsWith('Which do you prefer?'));
  assert.equal(comparisonTakeaways(result, sample), result);
  assert.equal(comparisonTakeaways(text, sample), text);
  sample.colleges[0].annual_tuition_inr = null;
  assert.doesNotMatch(comparisonTakeaways(prose, sample), /₹|Infinity/);
});
import { accountOf, googleOptions, returnNotice } from '../lib/account';

test('Decorative emoji and emphasis do not trigger a second closing question', () => {
  for (const suffix of [' 🎓', ' ✨', '** 💡', '”', '']) {
    const result = finishText('Which course would you like to explore?' + suffix);
    assert.equal(result.split('?').length, 2);
  }
  assert.equal(finishText('Let’s explore your options.').split('?').length, 2);
  assert.equal(finishText('🎓✨📌💡 Which one?').match(/\p{Extended_Pictographic}/gu)?.length, 3);
});

test('Account actions use the current origin, basic Google identity and safe cancellation copy', () => {
  const options = googleOptions('https://app.example.org');
  assert.equal(options.provider, 'google');
  assert.equal(options.options.redirectTo, 'https://app.example.org/');
  assert.equal('scopes' in options.options, false);
  assert.equal(returnNotice(null, 'signup', false), '');
  assert.match(returnNotice('identity_already_exists', 'signup', true), /already linked/);
  assert.match(returnNotice('access_denied', 'signin', true), /canceled/);
  assert.doesNotMatch(
    returnNotice('private provider detail', 'signup', true),
    /private provider detail/,
  );
});
test('A current city is distinct from a location preference', () => {
  const patch = { current_city: 'Hyderabad', preferred_locations: ['Hyderabad'] };
  const candidate = { patch, facts: [] };
  assert.equal(
    supportedFacts('I am studying in Hyderabad.', candidate, defaults).patch.preferred_locations,
    undefined,
  );
  assert.deepEqual(
    supportedFacts('I live in Hyderabad and prefer Hyderabad.', candidate, defaults).patch
      .preferred_locations,
    ['Hyderabad'],
  );
});
test('Account display uses the selected Google name, first and last initials and no email address', () => {
  const google = accountOf({
    id: 'one',
    user_metadata: { name: 'Earlier guest' },
    email: 'student@example.com',
    identities: [{ provider: 'google', identity_data: { full_name: '  Maya   R. Das  ' } }],
  });
  assert.deepEqual(google, {
    id: 'one',
    name: 'Maya R. Das',
    initials: 'MD',
    email: 'student@example.com',
    google: true,
  });
  const email = accountOf({
    id: 'two',
    user_metadata: { full_name: 'Dev Rao' },
    email: 'other@example.com',
  });
  assert.equal(email.name, 'Dev Rao');
  assert.equal(email.initials, 'DR');
  const prompt = abstractSystemPrompt({
    mode: 'personal',
    search: false,
    profile: { ...defaults, display_name: google.name },
  });
  assert.doesNotMatch(prompt, /Maya|student@example/);
});
test('Scholarship table symbols and official citations stay readable without HTML', () => {
  const example = 'Eligible at $\\geq 95\\%$<br>• Check [Official fees].';
  const answer = finishText(example, [{ title: 'Official fees', url: 'https://example.com/fees' }]);
  assert.match(answer, /Eligible at ≥ 95% • Check/);
  assert.ok(answer.includes('[Official fees](<https://example.com/fees>)'));
  assert.match(finishText('Price $80 to $100.'), /Price \$80 to \$100/);
  assert.ok(
    !finishText('Look at [Unsafe].', [{ title: 'Unsafe', url: 'javascript:bad' }]).includes(
      'javascript:',
    ),
  );
});
test('Course, city, score, target and budget each get a distinct editable memory', () => {
  const input =
    "Hi, I'm currently doing 12th PCM in Hyderabad, scored 95% in pre-boards, and want B.Tech AI under 3.5L per year.";
  const details = supportedFacts(
    input,
    {
      patch: {
        highest_education: '12th PCM',
        current_course: '12th PCM',
        current_city: 'Hyderabad',
        exam_scores: { 'pre-boards': '95%' },
        target_degree: 'B.Tech AI',
        annual_budget_inr: 350000,
      },
      facts: [{ memory_key: 'budget', category: 'budget', fact_text: 'An annual budget of 3.5L.' }],
    },
    defaults,
  );
  assert.deepEqual(details.facts.map((m) => m.memory_key).sort(), [
    'budget',
    'current_city',
    'current_course',
    'exam_scores',
    'target_degree',
  ]);
  assert.equal(details.patch.highest_education, undefined);
  assert.equal(details.facts.find((m) => m.memory_key === 'current_city')?.category, 'location');
});
