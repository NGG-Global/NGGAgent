import { z } from 'zod';
import { DataClassificationSchema } from './ai';
import { LocaleSchema } from './locale';

export const SimulationCategorySchema = z.enum([
  'managerial-feedback',
  'leadership',
  'customer-service',
  'sales',
  'conflict-management',
  'interview',
  'onboarding',
  'other',
]);
export type SimulationCategory = z.infer<typeof SimulationCategorySchema>;

export const SimulationStatusSchema = z.enum(['draft', 'published', 'archived']);
export type SimulationStatus = z.infer<typeof SimulationStatusSchema>;

/** URL-safe identifier used for simulations and rubric criteria. */
export const SlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single hyphens');

const text = (max: number) => z.string().trim().min(1).max(max);

/** The simulated character. Fields marked hidden are never sent to learners. */
export const PersonaSchema = z.strictObject({
  name: text(80),
  role: text(120),
  /** Hidden. */
  background: text(2000),
  /** Hidden. */
  personality: text(1000),
  /** Hidden. What the character wants but will not say unless the learner earns it. */
  hiddenMotivation: text(1000),
  /** Hidden. */
  speakingStyle: text(500),
  openingLine: text(600),
});
export type Persona = z.infer<typeof PersonaSchema>;

export const ScenarioSchema = z.strictObject({
  learnerRole: text(120),
  learnerBriefing: text(2000),
  objectives: z.array(text(300)).min(1).max(8),
  maxTurns: z.number().int().min(2).max(60),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

export const RubricCriterionSchema = z.strictObject({
  id: SlugSchema,
  label: text(120),
  /** Instructions for the evaluator. Hidden from the character. */
  description: text(1000),
  weight: z.number().int().min(1).max(5),
});
export type RubricCriterion = z.infer<typeof RubricCriterionSchema>;

export const RubricSchema = z.strictObject({
  criteria: z.array(RubricCriterionSchema).min(1).max(10),
  passingScore: z.number().int().min(0).max(100),
});
export type Rubric = z.infer<typeof RubricSchema>;

/** Human-readable reference code shown to creators, e.g. SIM-001. */
export const SimulationReferenceSchema = z.string().regex(/^SIM-\d{3,}$/, 'Use the form SIM-001');

/** Full authoring model of a simulation. Creators only; never sent to participants. */
export const SimulationSchema = z.strictObject({
  id: SlugSchema,
  reference: SimulationReferenceSchema,
  version: z.number().int().min(1),
  /** The NGG client organisation the simulation is built for. Never shown to participants. */
  clientName: text(120),
  updatedAt: z.iso.datetime(),
  status: SimulationStatusSchema,
  category: SimulationCategorySchema,
  locale: LocaleSchema,
  title: text(160),
  summary: text(600),
  estimatedMinutes: z.number().int().min(1).max(120),
  dataClassification: DataClassificationSchema,
  persona: PersonaSchema,
  scenario: ScenarioSchema,
  rubric: RubricSchema,
});
export type Simulation = z.infer<typeof SimulationSchema>;

export const SimulationSummarySchema = SimulationSchema.pick({
  id: true,
  status: true,
  category: true,
  locale: true,
  title: true,
  summary: true,
  estimatedMinutes: true,
});
export type SimulationSummary = z.infer<typeof SimulationSummarySchema>;

/** Register row for the creator workspace. */
export const StudioSimulationSummarySchema = z.strictObject({
  ...SimulationSummarySchema.shape,
  reference: SimulationReferenceSchema,
  version: z.number().int().min(1),
  clientName: z.string(),
  updatedAt: z.iso.datetime(),
  maxTurns: z.number().int(),
  criteriaCount: z.number().int(),
  dataClassification: DataClassificationSchema,
});
export type StudioSimulationSummary = z.infer<typeof StudioSimulationSummarySchema>;

/** Avatar colour behind the character's initials. Characters are fictional and have no photos. */
export const AvatarToneSchema = z.enum(['plum', 'magenta', 'violet', 'graphite']);
export type AvatarTone = z.infer<typeof AvatarToneSchema>;

/** What a learner is allowed to see before and during a session. No hidden persona or rubric instructions. */
export const PublicSimulationSchema = z.strictObject({
  id: SlugSchema,
  category: SimulationCategorySchema,
  locale: LocaleSchema,
  title: z.string(),
  summary: z.string(),
  estimatedMinutes: z.number().int(),
  character: z.strictObject({
    name: z.string(),
    role: z.string(),
    openingLine: z.string(),
    avatarTone: AvatarToneSchema.optional(),
  }),
  learnerRole: z.string(),
  learnerBriefing: z.string(),
  objectives: z.array(z.string()),
  maxTurns: z.number().int(),
  criteria: z.array(z.strictObject({ id: SlugSchema, label: z.string() })),
});
export type PublicSimulation = z.infer<typeof PublicSimulationSchema>;
