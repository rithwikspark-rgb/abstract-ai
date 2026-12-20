'use client';
import { useState } from 'react';
import { Calculator, ChevronDown, RotateCcw } from 'lucide-react';
import { calculate, defaultEstimate, forOneCollege, period, rupees } from '@/lib/finance';
import type { Estimate, ToolProps } from '@/lib/types';
import { SaveButton } from './SaveButton';

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}
function Scale({
  title,
  unit,
  min = 0,
  max = 100,
  value,
  step = 1,
  onChange,
}: {
  title: string;
  unit: string;
  min?: number;
  max?: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="scale">
      <span>
        {title}
        <b>
          {value}
          {unit}
        </b>
      </span>
      <input
        type="range"
        aria-label={title}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{
          background: `linear-gradient(to right,var(--accent) ${(100 * (value - min)) / (max - min)}%, #dedfee 0)`,
        }}
        onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
      />
    </label>
  );
}
function NumberField({
  label,
  value,
  max = 50000000,
  onChange,
  salary = false,
}: {
  label: string;
  value: number;
  max?: number;
  onChange: (v: number) => void;
  salary?: boolean;
}) {
  return (
    <label className="number-field">
      {label}
      <span>
        {salary ? null : '₹'}
        <input
          aria-label={label}
          type="number"
          min="0"
          step={salary ? '0.1' : '1'}
          max={max}
          placeholder="Enter amount"
          inputMode={salary ? 'decimal' : 'numeric'}
          value={value || ''}
          onChange={(e) => onChange(Math.max(0, Math.min(max, Number(e.currentTarget.value) || 0)))}
        />
        {salary ? 'LPA' : null}
      </span>
    </label>
  );
}

export default function FeeCalculatorWidget({
  initial = defaultEstimate,
  temporary,
  onSave,
  compact = false,
}: { initial?: Estimate; compact?: boolean } & ToolProps) {
  const seed = forOneCollege(initial);
  const [values, set] = useState(seed);
  function change<K extends keyof Estimate>(key: K, value: Estimate[K]) {
    set((prev) => ({ ...prev, [key]: value }));
  }
  const { cost, emi, months, saved, principal, interest } = calculate(values);
  const name = seed.college_name || seed.course_name;
  return (
    <section
      className={`widget fee-widget ${compact ? 'without-frame' : ''}`}
      aria-label="Interactive fee calculator"
    >
      <div className="widget-head">
        <div className="row gap-2">
          {!compact && <Calculator size={20} />}
          <h3>{name || (compact ? 'Your course costs' : 'Fee & ROI calculator')}</h3>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Reset estimate"
          title="Reset estimate"
          onClick={() => set(seed)}
        >
          <RotateCcw size={16} />
        </button>
      </div>
      <p className="widget-note">
        {seed.college_name && seed.course_name && <>{seed.course_name} · </>}
        {seed.annual_tuition_inr === 0
          ? 'Enter the fees from one college’s offer to start your estimate.'
          : seed.college_name
            ? 'Check the starting figures against your campus and offer. A scholarship here is an example.'
            : 'Example amounts for planning. Replace them with the fees from one college’s offer.'}
      </p>
      {!seed.college_name && (
        <label className="plan-name">
          Plan name (optional)
          <input
            maxLength={160}
            placeholder="College and course"
            value={values.college_name}
            onChange={(e) => change('college_name', e.currentTarget.value)}
          />
        </label>
      )}
      <div className="widget-grid">
        <NumberField
          label="Annual tuition fee"
          value={values.annual_tuition_inr}
          onChange={(v) => change('annual_tuition_inr', v)}
        />
        <label>
          Course duration
          <span className="duration-select">
            <select
              aria-label="Course duration"
              value={values.duration_years}
              onChange={(e) => change('duration_years', Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option value={n} key={n}>
                  {n} year{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </span>
        </label>
        <div className="toggle-field">
          <span>Hostel & mess</span>
          <Switch
            checked={values.include_hostel}
            label="Include hostel and mess"
            onChange={(v) => change('include_hostel', v)}
          />
        </div>
        {values.include_hostel && (
          <NumberField
            label="Annual hostel cost"
            value={values.annual_hostel_inr}
            onChange={(v) => change('annual_hostel_inr', v)}
          />
        )}
        <Scale
          title="Scholarship"
          unit="%"
          value={values.scholarship_percent}
          onChange={(v) => change('scholarship_percent', v)}
        />
        <NumberField
          label="Starting salary"
          salary
          max={10000}
          value={values.expected_starting_salary_lpa}
          onChange={(v) => change('expected_starting_salary_lpa', v)}
        />
      </div>
      <div className="loan-box">
        <div className="toggle-field">
          <span>Education loan estimator</span>
          <Switch
            label="Education loan estimator"
            checked={values.loan_enabled}
            onChange={(v) => change('loan_enabled', v)}
          />
        </div>
        {values.loan_enabled && (
          <>
            <div className="sliders">
              <Scale
                title="Loan coverage"
                unit="%"
                value={values.loan_percent}
                onChange={(v) => change('loan_percent', v)}
              />
              <Scale
                title="Interest rate"
                unit="%"
                min={6}
                max={15}
                step={0.1}
                value={values.loan_interest_rate}
                onChange={(v) => change('loan_interest_rate', v)}
              />
              <Scale
                title="Tenure"
                unit=" yr"
                min={1}
                max={15}
                value={values.loan_tenure_years}
                onChange={(v) => change('loan_tenure_years', v)}
              />
            </div>
            <p className="widget-note">
              Loan of {rupees(principal)} · Total interest of {rupees(interest)}
            </p>
          </>
        )}
      </div>
      <div className="results" aria-live="polite">
        <div>
          <span>Total out-of-pocket cost</span>
          <strong data-testid="cost">{rupees(cost)}</strong>
        </div>
        <div>
          <span>Scholarship saved</span>
          <strong className="saved-number" data-testid="savings">
            {rupees(saved)}
          </strong>
        </div>
        {values.loan_enabled && (
          <div>
            <span>Monthly EMI</span>
            <strong data-testid="emi">{rupees(emi)}</strong>
          </div>
        )}
        <div>
          <span>Payback period</span>
          <strong data-testid="payback">
            {!values.annual_tuition_inr && !cost ? 'Add costs' : period(months)}
          </strong>
        </div>
      </div>
      <p className="widget-note">
        Edit these estimates to match your offer. Cost includes tuition after scholarships and selected
        hostel fees. Payback uses gross salary before taxes and living costs. EMI assumes fixed monthly
        repayment with no moratorium.
      </p>
      <SaveButton
        temporary={temporary}
        onSave={onSave}
        widget={{ type: 'fee_calculator', title: 'Fee & ROI calculator', defaults: values }}
      />
    </section>
  );
}
