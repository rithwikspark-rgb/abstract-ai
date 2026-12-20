'use client';

import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Compass,
  GraduationCap,
  IndianRupee,
  Landmark,
  Plus,
  Scale,
  Sparkles,
} from 'lucide-react';
import { beginGoogle, type GoogleAction } from '@/lib/account';
import { messageOf } from '@/lib/client';
import { rupees } from '@/lib/finance';
import Mark from './Mark';
import SignIn, { GoogleButton } from './SignIn';

const features = [
  {
    icon: Compass,
    name: 'Discover courses',
    title: 'Start with what you enjoy.',
    description:
      'Choose an interest and see an example of how it can lead to a course. Sign in to explore options based on your subjects, scores and goals.',
  },
  {
    icon: Scale,
    name: 'Compare colleges',
    title: 'Put your shortlist side by side.',
    description:
      'See entrance exams, tuition and hostel costs together. Compare up to four colleges and take any option straight into the fee calculator.',
  },
  {
    icon: IndianRupee,
    name: 'Plan your fees',
    title: 'See what a scholarship changes.',
    description:
      'Try the slider to explore how much you could save. In your workspace, add hostel fees, estimate loan payments and save your plan.',
  },
];
const examples = [
  {
    choice: 'Solving puzzles',
    subject: 'Data science',
    detail: 'Explore statistics, programming and how to turn data into decisions.',
  },
  {
    choice: 'Telling stories',
    subject: 'Communication design',
    detail: 'Try visual storytelling, typography and portfolio projects.',
  },
  {
    choice: 'Building things',
    subject: 'Mechanical engineering',
    detail: 'Explore mechanics, materials and designing working prototypes.',
  },
];
const faq = [
  [
    'What can I ask Abstract AI?',
    'Ask about courses, admission requirements, entrance exams, scholarships or career paths. You can also compare a shortlist or explore costs using a sample fee sheet.',
  ],
  [
    'How do I get recommendations that fit me?',
    'After signing in, open your student profile and share your interests, preferred locations and budget. You can edit or remove those details at any time.',
  ],
  [
    'Can I use the advisor without saving a chat?',
    'Yes. After signing in, start a temporary chat. Its messages stay out of chat history and do not update your profile. Gemini still processes your questions, so use example information and keep private documents out of this demo.',
  ],
  [
    'How current are the answers?',
    'The advisor links sources when available and tells you when live verification was unavailable. Always confirm fees, placement figures, deadlines and admission rules with the institution.',
  ],
];
function Brand() {
  return (
    <a href="#home" aria-label="Abstract AI home" className="brand">
      <Mark size={37} />
      <span>
        Abstract <em>AI</em>
      </span>
    </a>
  );
}

function Preview({ current }: { current: number }) {
  const [interest, pick] = useState(0);
  const [scholarship, setScholarship] = useState(25);
  const [sort, order] = useState<'tuition' | 'hostel'>('tuition');
  const schools = [
    { name: 'Hillview', tuition: 180000, hostel: 96000 },
    { name: 'Lakewood', tuition: 220000, hostel: 72000 },
  ].sort((a, b) => a[sort] - b[sort]);
  return (
    <section className="sample-tool" aria-label="Sample tool">
      <div className="sample-head">
        <span>
          <Mark size={22} />
          Abstract AI
        </span>
        <small>Interactive example</small>
      </div>
      {current === 0 && (
        <>
          <h3>What do you enjoy?</h3>
          <div className="sample-options">
            {examples.map(({ choice }, i) => (
              <button key={choice} onClick={() => pick(i)} aria-pressed={i === interest}>
                {choice}
              </button>
            ))}
          </div>
          <div className="course-result" aria-live="polite">
            <BookOpen size={22} />
            <div>
              <strong>{examples[interest].subject}</strong>
              <p>{examples[interest].detail}</p>
            </div>
          </div>
        </>
      )}
      {current === 1 && (
        <>
          <h3>Which cost matters most?</h3>
          <div className="sample-options">
            {(['tuition', 'hostel'] as const).map((k) => (
              <button key={k} aria-pressed={k === sort} onClick={() => order(k)}>
                Lowest {k}
              </button>
            ))}
          </div>
          <div className="sample-colleges" aria-live="polite">
            {schools.map((s) => (
              <div key={s.name}>
                <strong>
                  <Landmark size={18} />
                  {s.name}
                </strong>
                <p>
                  Tuition <b>{rupees(s.tuition)}</b>
                </p>
                <p>
                  Hostel <b>{rupees(s.hostel)}</b>
                </p>
              </div>
            ))}
          </div>
          <p className="example-note">Fictional colleges and annual fees</p>
        </>
      )}
      {current === 2 && (
        <>
          <h3>₹2 lakh a year for four years</h3>
          <label className="sample-slider">
            <span>
              Scholarship <b>{scholarship}%</b>
            </span>
            <input
              aria-label="Example scholarship"
              type="range"
              min={0}
              max={100}
              step={5}
              value={scholarship}
              onChange={(e) => setScholarship(Number(e.target.value))}
            />
          </label>
          <div className="sample-amounts" aria-live="polite">
            <p>
              Net tuition <b>{rupees(800000 - 8000 * scholarship)}</b>
            </p>
            <p>
              You save <b>{rupees(8000 * scholarship)}</b>
            </p>
          </div>
        </>
      )}
    </section>
  );
}

export default function Landing({
  checking,
  notice,
  legacy,
}: {
  checking: boolean;
  notice: string;
  legacy: boolean;
}) {
  const [action, setAction] = useState<GoogleAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(0);
  const feature = features[current];
  const inactive = checking || busy;
  const google = async () => {
    if (inactive) return;
    setBusy(true);
    setError('');
    try {
      await beginGoogle('signin');
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  const open = (mode: GoogleAction) => {
    if (!inactive) setAction(mode);
  };
  const jump = (index: number) => {
    setCurrent(index);
    document.getElementById('tools')?.scrollIntoView({ block: 'start' });
    document.getElementById('tool-' + index)?.focus({ preventScroll: true });
  };
  return (
    <div className="landing" data-checking={checking}>
      <div className="intro-scene" id="home">
        <header className="front-nav landing-wrap">
          <Brand />
          <nav aria-label="Explore Abstract AI">
            <a href="#tools">Tools</a>
            <a href="#guide">How it works</a>
            <a href="#questions">FAQs</a>
          </nav>
          <div className="front-actions">
            <button className="front-sign" disabled={inactive} onClick={() => open('signin')}>
              Sign in
            </button>
            <button className="front-join" disabled={inactive} onClick={() => open('signup')}>
              Sign up <ArrowUpRight size={16} />
            </button>
          </div>
        </header>
        <main className="front-copy">
          <span className="front-kicker">
            <Sparkles size={15} strokeWidth={1.8} /> Your AI college advisor
          </span>
          <h1>
            Find a college that{' '}
            <em>
              fits you.
              <svg viewBox="0 0 222 14" aria-hidden="true">
                <path
                  d="M3 11Q82 -4 218 8Q94 3 3 11Z"
                  fill="currentColor"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
              </svg>
            </em>
          </h1>
          <p>
            Discover courses, compare colleges and plan your budget with guidance shaped around your
            goals.
          </p>
          <div className="front-cta">
            <button className="action-main" disabled={inactive} onClick={() => open('signup')}>
              Get started <ArrowRight size={19} />
            </button>
            <GoogleButton
              disabled={inactive}
              action="signin"
              onClick={legacy ? () => open('signin') : google}
            />
          </div>
          {(notice || error || busy) && (
            <div className="front-status" role="status">
              {error || (busy ? 'Opening Google…' : notice)}
            </div>
          )}
        </main>
        <div className="campus-view">
          <div className="landscape" aria-hidden="true" />
          <button className="campus-tag tag-compare" onClick={() => jump(1)}>
            <span>
              <Scale size={17} />
            </span>
            Compare colleges
            <ArrowUpRight size={14} />
          </button>
          <button className="campus-tag tag-fees" onClick={() => jump(2)}>
            <span>
              <IndianRupee size={16} />
            </span>
            Estimate fees
            <ArrowUpRight size={14} />
          </button>
          <button className="down-link" aria-label="Explore the tools" onClick={() => jump(0)}>
            <ChevronDown size={21} />
          </button>
        </div>
      </div>
      <section className="landing-wrap tools-section" id="tools" aria-labelledby="tools-title">
        <div>
          <span className="front-kicker">Explore the tools</span>
          <h2 id="tools-title">Try a little planning.</h2>
          <div className="feature-buttons" role="group" aria-label="Tool examples">
            {features.map((f, i) => (
              <button
                key={f.name}
                id={'tool-' + i}
                aria-pressed={current === i}
                onClick={() => setCurrent(i)}
              >
                <f.icon size={18} />
                {f.name}
              </button>
            ))}
          </div>
          <div className="feature-description">
            <h3>{feature.title}</h3>
            <p>{feature.description}</p>
          </div>
          <button className="explore-sign" onClick={() => open('signup')}>
            Create your account <ArrowRight size={17} />
          </button>
        </div>
        <div className="sample-surface">
          <Preview current={current} />
        </div>
      </section>
      <section className="steps" id="guide" aria-labelledby="steps-title">
        <div className="landing-wrap">
          <span className="front-kicker">How it works</span>
          <h2 id="steps-title">From a question to a shortlist.</h2>
          <ol>
            <li>
              <GraduationCap />
              <h3>Start with your goals</h3>
              <p>
                Sign in with Google or email. Add your subjects, interests and budget whenever you’re
                ready.
              </p>
            </li>
            <li>
              <Scale />
              <h3>Weigh your options</h3>
              <p>
                Ask about a course, compare up to four colleges and check your options against your
                budget.
              </p>
            </li>
            <li>
              <Check />
              <h3>Keep your shortlist</h3>
              <p>Save comparisons and fee estimates, then pick up the conversation on any device.</p>
            </li>
          </ol>
        </div>
      </section>
      <section className="landing-wrap front-faq" id="questions" aria-labelledby="faq-title">
        <h2 id="faq-title">Common questions</h2>
        <div>
          {faq.map(([q, a]) => (
            <details key={q} name="common-questions">
              <summary>
                {q}
                <Plus size={20} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <footer className="landing-wrap front-footer">
        <Brand />
        <span>For students aged 18 and over</span>
        <a href="/privacy">Privacy</a>
        <a
          href="https://github.com/rithwikspark-rgb/abstract-ai"
          rel="noopener noreferrer"
          target="_blank"
        >
          GitHub <ArrowUpRight size={14} />
        </a>
      </footer>
      {action && <SignIn initial={action} legacy={legacy} onClose={() => setAction(null)} />}
    </div>
  );
}
