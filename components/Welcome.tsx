import {
  ArrowRight,
  ArrowUpRight,
  Compass,
  GraduationCap,
  IndianRupee,
  Landmark,
  Scale,
  Sparkles,
  MessageCircleDashed,
} from 'lucide-react';
import type { Mode, Profile } from '@/lib/types';

export const prompts = [
  {
    icon: Landmark,
    id: 'college',
    title: 'Explore colleges',
    sub: 'Find courses and campuses',
    prompt: 'Can you give me whole details about Amity University?',
  },
  {
    icon: Scale,
    id: 'compare',
    title: 'Compare colleges',
    sub: 'Weigh your options side by side',
    prompt: 'Compare BITS Pilani vs VIT Vellore for B.Tech Computer Science.',
  },
  {
    icon: IndianRupee,
    id: 'scholarship',
    title: 'Fees & scholarships',
    sub: 'Plan your education budget',
    prompt: 'What scholarships are available at Amity University and BITS Pilani?',
  },
  {
    icon: Compass,
    id: 'career',
    title: 'Career guidance',
    sub: 'Discover where a degree can lead',
    prompt: 'How are the placements for BCA Data Science graduates in India?',
  },
];
export default function Welcome({
  mode,
  profile,
  onSend,
  onProfile,
  disabled,
}: {
  mode: Mode;
  profile: Profile;
  onSend: (q: string) => void;
  onProfile: () => void;
  disabled: boolean;
}) {
  const personal = mode === 'personal',
    temp = mode === 'temporary',
    hasDetails = !!(
      profile.target_degree ||
      profile.highest_education ||
      profile.current_course ||
      profile.annual_budget_inr
    );
  return (
    <div className="welcome">
      <img className="campus" src="/campus.svg" width="460" height="174" alt="" fetchPriority="high" />
      <h1>
        {temp ? (
          <>
            A temporary <em>chat</em>
          </>
        ) : (
          <>
            Where will you go <em>next?</em>
          </>
        )}
      </h1>
      <p className="intro">
        {temp
          ? 'Ask freely. This chat won’t appear in your history or update your profile.'
          : 'Explore colleges, compare courses and plan your future with Abstract AI.'}
      </p>
      <div className="prompt-grid">
        {prompts.map((p) => (
          <button
            type="button"
            className={`prompt-card ${p.id}`}
            key={p.id}
            onClick={() => onSend(p.prompt)}
            disabled={disabled}
            title={p.prompt}
          >
            <span className="prompt-icon">
              <p.icon size={22} strokeWidth={1.8} />
            </span>
            <span className="prompt-text">
              <strong>{p.title}</strong>
              <small>{p.sub}</small>
            </span>
            <ArrowUpRight className="prompt-arrow" size={17} />
          </button>
        ))}
      </div>
      {personal ? (
        <div className="onboard">
          {hasDetails ? <Sparkles size={17} /> : <GraduationCap size={19} />}
          {hasDetails ? (
            <>
              <span>Get suggestions based on your profile.</span>
              <button onClick={() => onSend('Which colleges and courses should I target?')}>
                Find my matches
                <ArrowRight size={14} />
              </button>
            </>
          ) : (
            <>
              <span>Want more personal recommendations?</span>
              <button onClick={onProfile} disabled={disabled}>
                Set up your profile
                <ArrowRight size={14} />
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="onboard">
          <MessageCircleDashed size={16} />
          <span>
            {temp
              ? 'Messages clear when you leave or refresh.'
              : 'Your saved profile and past chats are off.'}
          </span>
        </div>
      )}
    </div>
  );
}
