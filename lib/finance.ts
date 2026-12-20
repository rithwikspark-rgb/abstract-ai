import type { Estimate } from './types';

export const rupees = (v: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(v);
export const defaultEstimate: Estimate = {
  college_name: '',
  course_name: '',
  annual_tuition_inr: 200000,
  duration_years: 4,
  annual_hostel_inr: 90000,
  include_hostel: true,
  scholarship_percent: 0,
  expected_starting_salary_lpa: 6,
  loan_percent: 70,
  loan_interest_rate: 9.5,
  loan_tenure_years: 7,
  loan_enabled: false,
};

// One cost model can only represent one campus. A model may combine two
// schools in the same title even when asked for separate scholarship terms.
export function isCombinedCollege(name: string) {
  if (/[/|]|\b(?:vs\.?|versus)\s|\s+or\s+/i.test(name)) return true;
  const schools = name.split(/\s+(?:and|&)\s+/i);
  const school =
    /\b(amity|bits|vit|iit\w*|nit\w*|iiit\w*|college|university|institute|school|academy|campus)\b/i;
  return schools.filter((part) => school.test(part)).length > 1;
}

export function forOneCollege(estimate: Estimate): Estimate {
  if (!isCombinedCollege(estimate.college_name)) return estimate;
  // Remove every ambiguous amount, even when rendering older chat history.
  return {
    ...defaultEstimate,
    annual_tuition_inr: 0,
    annual_hostel_inr: 0,
    include_hostel: false,
    expected_starting_salary_lpa: 0,
    loan_enabled: estimate.loan_enabled,
  };
}
export function calculate(e: Estimate) {
  const tuition = e.annual_tuition_inr * e.duration_years;
  const saved = (tuition * e.scholarship_percent) / 100;
  const cost = tuition - saved + (e.include_hostel ? e.annual_hostel_inr * e.duration_years : 0);
  const principal = e.loan_enabled ? (cost * e.loan_percent) / 100 : 0;
  const r = e.loan_interest_rate / 1200,
    n = e.loan_tenure_years * 12;
  const emi = !principal
    ? 0
    : r === 0
      ? principal / n
      : (principal * r) / -Math.expm1(-n * Math.log1p(r));
  const salary = e.expected_starting_salary_lpa * 100000;
  const months = salary > 0 ? Math.ceil((cost * 12) / salary) : null;
  return { saved, cost, principal, emi, months, interest: Math.max(0, emi * n - principal) };
}
export function period(months: number | null) {
  if (months === null) return 'Add a salary';
  const y = Math.floor(months / 12),
    m = months % 12;
  return [y ? y + ' yr' : '', m || !y ? m + ' mo' : ''].filter(Boolean).join(' ');
}
