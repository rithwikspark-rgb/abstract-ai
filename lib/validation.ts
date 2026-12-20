import { z } from 'zod';

const str = (n: number) =>
  z
    .string()
    .trim()
    .max(n)
    .regex(/^[^\x00]*$/);
const label = (n: number) => str(n).min(1);
const money = z.number().finite().nonnegative().max(50_000_000);
const pct = z.number().min(0).max(100);
const years = z.number().int().min(1).max(5);
const lpa = z.number().min(0).max(10000);
const list = z.array(label(80)).max(16);
export const profileSchema = z.object({
  display_name: str(100).nullable(),
  highest_education: str(120).nullable(),
  currently_studying: z.boolean(),
  current_course: str(150).nullable(),
  current_institution: str(180).nullable(),
  current_year: str(50).nullable(),
  current_city: str(100).nullable(),
  target_degree: str(150).nullable(),
  learning_mode: str(60).nullable(),
  career_goal: str(180).nullable(),
  interests: list,
  preferred_locations: list,
  annual_budget_inr: money.int().nullable(),
  exam_scores: z
    .record(label(60), z.union([label(70), z.number().finite()]))
    .refine(
      (v) => Object.keys(v).length <= 16 && new TextEncoder().encode(JSON.stringify(v)).length <= 3500,
    ),
  personalized_mode: z.boolean(),
  onboarding_complete: z.boolean(),
  auto_memory_enabled: z.boolean(),
});
export const patchSchema = profileSchema
  .omit({
    display_name: true,
    personalized_mode: true,
    auto_memory_enabled: true,
    onboarding_complete: true,
  })
  .partial();
export const memorySchema = z.object({
  memory_key: label(80).regex(/^[a-z][a-z0-9_]*$/),
  fact_text: label(300),
  category: z.enum([
    'academics',
    'exam_scores',
    'target_colleges',
    'career_goal',
    'budget',
    'location',
    'preference',
    'other',
  ]),
});
export const estimateSchema = z.object({
  college_name: str(160).default(''),
  course_name: str(120).default(''),
  annual_tuition_inr: money.default(0),
  annual_hostel_inr: money.default(0),
  duration_years: years.default(4),
  include_hostel: z.boolean().default(false),
  scholarship_percent: pct.default(0),
  expected_starting_salary_lpa: lpa.default(0),
  loan_percent: pct.default(0),
  loan_interest_rate: z.number().min(6).max(15).default(9.5),
  loan_tenure_years: z.number().int().min(1).max(15).default(7),
  loan_enabled: z.boolean().default(false),
});
export const comparisonSchema = z.object({
  type: z.literal('college_comparison'),
  title: label(180).default('College comparison'),
  colleges: z
    .array(
      z.object({
        name: label(160),
        location: str(140).nullish(),
        ranking: str(140).nullish(),
        best_courses: list.nullish(),
        entrance_exams: list.nullish(),
        annual_tuition_inr: money.nullish(),
        annual_hostel_inr: money.nullish(),
        duration_years: years.nullish(),
        avg_package_lpa: lpa.nullish(),
        highest_package_lpa: lpa.nullish(),
        verdict_tag: str(100).nullish(),
        profile_match_score: pct.nullish(),
      }),
    )
    .min(2)
    .max(4),
});
export const calculatorSchema = z.object({
  type: z.literal('fee_calculator'),
  title: label(180).default('Fee & ROI calculator'),
  defaults: estimateSchema,
});
export const widgetSchema = z.discriminatedUnion('type', [comparisonSchema, calculatorSchema]);
export const inputSchema = z
  .object({
    mode: z.enum(['personal', 'general', 'temporary']),
    text: str(30000),
    sessionId: z.uuid(),
    newChat: z.boolean(),
    questionId: z.uuid(),
    answerId: z.uuid(),
    webSearch: z.boolean(),
    adult: z.literal(true),
    attachments: z
      .array(
        z.object({
          name: label(160),
          size: z.number().int().positive().max(3_000_000),
          type: str(110),
          data: z.string().max(4_000_000),
        }),
      )
      .max(4)
      .default([]),
    messages: z
      .array(z.object({ role: z.enum(['user', 'assistant']), content: str(30000) }))
      .max(100000)
      .default([]),
  })
  .strict()
  .refine((v) => v.text.length > 0 || v.attachments.length > 0)
  .refine((v) => v.mode === 'temporary' || !v.messages.length);
export type ChatInput = z.infer<typeof inputSchema>;
