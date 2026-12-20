// An isolated loopback-only harness. Auth and PostgREST are real, the Gemini
// transport is deterministic. Neither this file nor its settings are deployed.
import http from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
const host = '127.0.0.1';
const local = (port) => 'http://' + host + ':' + port;
const authPort = Number(process.env.QA_AUTH_PORT || 56199),
  restPort = Number(process.env.QA_REST_PORT || 56198);
if (
  process.env.NEXT_PUBLIC_SUPABASE_URL !== local(56195) ||
  process.env.GOOGLE_GEMINI_BASE_URL !== local(56196)
)
  throw new Error('Use the isolated loopback configuration.');
const agent = new http.Agent({ keepAlive: true, maxSockets: 64, maxFreeSockets: 16 });
const gateway = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if ([local(3100), local(3000)].includes(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader(
      'access-control-allow-headers',
      'authorization,apikey,content-type,x-client-info,x-supabase-api-version,prefer,accept-profile,content-profile,x-supabase-client-platform',
    );
    res.setHeader('access-control-allow-methods', 'GET,OPTIONS,POST,DELETE,PATCH,PUT');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const m = req.url.match(/^\/(auth|rest)\/v1(\/.*)$/);
  if (!m) {
    res.writeHead(404);
    res.end();
    return;
  }
  const port = m[1] === 'auth' ? authPort : restPort;
  const headers = { ...req.headers, host: host + ':' + port, connection: 'keep-alive' };
  delete headers.origin;
  const forward = http.request({ host, port, method: req.method, path: m[2], headers, agent }, (r) => {
    const h = { ...r.headers };
    delete h['access-control-allow-origin'];
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  forward.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(forward);
});
gateway.listen(56195, host, () => console.log('Local Supabase gateway ready'));
let calls = 0,
  active = 0,
  peak = 0,
  counts = 0;
const fenced = (name, value) => '\n\n```abstract-' + name + '\n' + JSON.stringify(value) + '\n```';
function fixture(body) {
  const text = body.contents.at(-1).parts.at(-1).text;
  const prior = body.contents.slice(0, -1).map((m) => m.parts[0].text);
  const comparison = /compare| vs /i.test(text);
  const widgets = [];
  if (comparison)
    widgets.push({
      type: 'college_comparison',
      title: 'Sample comparison',
      colleges: ['Sample North', 'Sample South'].map((name, i) => ({
        name,
        location: ['Delhi', 'Chennai'][i],
        annual_tuition_inr: [315000, 178000][i],
        annual_hostel_inr: [145000, 87000][i],
        duration_years: [4, 3][i],
        avg_package_lpa: [12, 8][i],
        highest_package_lpa: [17, 15][i],
        profile_match_score: [76, 95][i],
        entrance_exams: ['Sample test'],
        best_courses: i
          ? ['Data science']
          : ['Data science', 'Applied mathematics and statistics', 'Scientific computing'],
        verdict_tag: i ? 'Lower fees' : 'Higher package',
      })),
    });
  if (/scholarship/i.test(text))
    widgets.push({
      type: 'fee_calculator',
      title: 'Fees',
      defaults: {
        college_name: /mixed estimate/i.test(text) ? 'Sample North / Sample South' : '',
        annual_tuition_inr: 200000,
        duration_years: 4,
        annual_hostel_inr: 90000,
        include_hostel: true,
        expected_starting_salary_lpa: 6,
        loan_enabled: true,
        loan_percent: 70,
      },
    });
  const memory = /12th PCM/.test(text)
    ? fenced('memory-updates', {
        profile_patch: {
          current_course: '12th PCM',
          current_city: 'Hyderabad',
          exam_scores: { 'Pre-boards': '95%' },
          target_degree: 'B.Tech AI',
          annual_budget_inr: 350000,
        },
        memories: [
          { memory_key: 'target_degree', category: 'academics', fact_text: 'Interested in B.Tech AI.' },
        ],
      })
    : '';
  const marker = prior.some((p) => p.includes('violet notebook'))
    ? 'We discussed your violet notebook. '
    : '';
  const bodyText =
    marker +
    'Let’s take this one step at a time. 🎓\n\n- **Focus** Pick one goal.\n- **Next step** Make a plan.\n\nWhich topic would you like to explore?';
  return (
    bodyText +
    (widgets.length ? fenced('widgets', widgets) : '') +
    memory +
    fenced('summary', { summary: 'A synthetic planning discussion.' }) +
    fenced('followups', ['How should I start?', 'What could I try next?', 'Can we make a study plan?'])
  );
}
http
  .createServer(async (req, res) => {
    if (req.url === '/status') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ transport: 'synthetic-loopback', calls, active, peak, counts }));
      return;
    }
    if (req.method !== 'POST' || !req.url.includes('/models/')) {
      res.writeHead(404);
      res.end();
      return;
    }
    const chunks = [];
    for await (const b of req) chunks.push(b);
    const body = JSON.parse(Buffer.concat(chunks));
    if (req.url.includes(':countTokens')) {
      counts++;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ totalTokens: Math.ceil(JSON.stringify(body.contents).length / 4) }));
      return;
    }
    calls++;
    peak = Math.max(peak, ++active);
    try {
      const value = fixture(body);
      const i = value.indexOf('```');
      const pieces = [
        value.slice(0, 20),
        value.slice(20, i + 2),
        value.slice(i + 2, i + 6),
        value.slice(i + 6),
      ];
      const search = !!body.tools?.some((t) => t.googleSearch);
      const slow = body.contents.at(-1).parts.at(-1).text === 'Slow local practice answer';
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
      for (const [index, text] of pieces.entries()) {
        await wait(slow && index ? 1200 : Number(process.env.QA_CHUNK_MS || 120));
        if (res.destroyed) break;
        const last = index === pieces.length - 1;
        const candidate = { content: { role: 'model', parts: [{ text }] } };
        if (last) {
          candidate.finishReason = 'STOP';
          if (search)
            candidate.groundingMetadata = {
              groundingChunks: [{ web: { uri: 'https://example.org/', title: 'QA source' } }],
              searchEntryPoint: { renderedContent: '<span>Local search suggestion</span>' },
            };
        }
        res.write(
          'data: ' +
            JSON.stringify({
              candidates: [candidate],
              usageMetadata: { promptTokenCount: 200, cachedContentTokenCount: 0 },
            }) +
            '\n\n',
        );
      }
      res.end();
    } finally {
      active--;
    }
  })
  .listen(56196, host, () => console.log('Synthetic Gemini stream ready'));
