'use client';
import { useState } from 'react';
import { ArrowDownWideNarrow, Calculator, GraduationCap, MapPin, Scale } from 'lucide-react';
import type { Comparison, Estimate, ToolProps } from '@/lib/types';
import { defaultEstimate, rupees } from '@/lib/finance';
import { SaveButton } from './SaveButton';

const salary = (n?: number | null) => (n == null ? 'Not reported' : n + ' LPA');
const annual = (n?: number | null) => (n == null ? 'Check fees' : rupees(n));
export default function CollegeComparisonCard({
  widget,
  personalized,
  temporary,
  onSave,
  onCalculate,
}: {
  widget: Comparison;
  personalized: boolean;
  onCalculate: (e: Estimate) => void;
} & ToolProps) {
  const [sort, setSort] = useState('original');
  const hasMatch = personalized && widget.colleges.some((c) => c.profile_match_score != null);
  const ordered = widget.colleges.slice().sort((a, b) => {
    if (sort === 'fees') return (a.annual_tuition_inr ?? Infinity) - (b.annual_tuition_inr ?? Infinity);
    if (sort === 'salary') return (b.avg_package_lpa ?? -1) - (a.avg_package_lpa ?? -1);
    if (sort === 'fit' && personalized)
      return (b.profile_match_score ?? -1) - (a.profile_match_score ?? -1);
    return 0;
  });
  return (
    <section className="widget compare-widget" aria-label="Interactive college comparison">
      <div className="widget-head">
        <div className="row gap-2">
          <Scale size={19} />
          <h3>{widget.title}</h3>
        </div>
        <label className="sort">
          <ArrowDownWideNarrow size={15} />
          <select
            aria-label="Sort colleges"
            value={sort}
            onChange={(e) => setSort(e.currentTarget.value)}
          >
            <option value="original">Original order</option>
            <option value="fees">Lowest fees</option>
            <option value="salary">Highest avg package</option>
            {personalized && <option value="fit">Best profile match</option>}
          </select>
        </label>
      </div>
      <div className="comparison-grid" style={{ '--number': ordered.length } as React.CSSProperties}>
        {ordered.map((c) => (
          <article className="college" key={c.name + '-' + c.location}>
            <div className="college-profile">
              <div className="college-name">
                <GraduationCap size={21} />
                <h4>{c.name}</h4>
              </div>
              {c.location && (
                <span className="location">
                  <MapPin size={13} />
                  {c.location}
                </span>
              )}
              <div className="chips">
                {c.ranking && <span>{c.ranking}</span>}
                {c.verdict_tag && <span className="verdict">{c.verdict_tag}</span>}
              </div>
              {personalized && c.profile_match_score != null && (
                <div className="match">
                  <span>
                    Profile match <b>{Math.round(c.profile_match_score)}%</b>
                  </span>
                  <progress
                    aria-label={c.name + ' profile match'}
                    value={c.profile_match_score}
                    max={100}
                  />
                </div>
              )}
            </div>
            <dl>
              <dt>Best courses</dt>
              <dd className="chips">
                {c.best_courses?.length
                  ? c.best_courses.map((x) => <span key={x}>{x}</span>)
                  : 'Check programmes'}
              </dd>
              <dt>Entrance exams</dt>
              <dd>{c.entrance_exams?.join(', ') || 'Check admissions'}</dd>
              <dt>Annual tuition</dt>
              <dd>{annual(c.annual_tuition_inr)}</dd>
              <dt>Est. annual hostel</dt>
              <dd>{annual(c.annual_hostel_inr)}</dd>
              <dt>Avg package</dt>
              <dd>{salary(c.avg_package_lpa)}</dd>
              <dt>Highest package</dt>
              <dd>{salary(c.highest_package_lpa)}</dd>
            </dl>
            <button
              type="button"
              className="calc-link"
              onClick={() =>
                onCalculate({
                  ...defaultEstimate,
                  college_name: c.name,
                  course_name: c.best_courses?.[0] ?? '',
                  annual_tuition_inr: c.annual_tuition_inr ?? 0,
                  include_hostel: c.annual_hostel_inr != null,
                  annual_hostel_inr: c.annual_hostel_inr ?? 0,
                  duration_years: c.duration_years ?? 4,
                  expected_starting_salary_lpa: c.avg_package_lpa ?? 0,
                })
              }
            >
              <Calculator size={15} />
              Calculate total cost
            </button>
          </article>
        ))}
      </div>
      <p className="widget-note">
        Figures can vary by campus, year and course. Verify them with each college.
        {hasMatch ? ' Match scores describe fit and don’t predict admission.' : ''}
        {personalized && !hasMatch && sort === 'fit'
          ? ' No fit scores in this comparison. Add your course and budget to your profile and ask again.'
          : ''}
      </p>
      <SaveButton temporary={temporary} widget={{ ...widget, colleges: ordered }} onSave={onSave} />
    </section>
  );
}
