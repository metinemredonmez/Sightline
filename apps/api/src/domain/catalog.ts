import { z } from 'zod';
import { bad } from '../lib/util.ts';

/**
 * Katalog kalemi tanımı. Bir talep türünün formunu, onay kuralını, iş emri planını, zorunlu kontrollerini,
 * oluşturacağı varlığı ve SLA hedefini taşır. Yönetici panelden yeni ürün ve tür ekleyebilir (generik olma testi).
 */
const Cond = z.object({
  field: z.string(),
  equals: z.union([z.string(), z.number(), z.boolean()]).optional(),
  notEquals: z.union([z.string(), z.number(), z.boolean()]).optional(),
  in: z.array(z.string()).optional(),
  gt: z.number().optional(),
});
export type Cond = z.infer<typeof Cond>;

const Field = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string(),
  type: z.enum(['text', 'textarea', 'select', 'number', 'date', 'bool', 'user']),
  required: z.boolean().optional(),
  options: z.array(z.string()).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  help: z.string().optional(),
  showIf: Cond.optional(),
  /** Onaylanan kapsamın parçası: değişirse onay yenilenir. */
  scope: z.boolean().optional(),
});
export type Field = z.infer<typeof Field>;

const ApprovalStep = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(['manager', 'role', 'service_owner']),
  role: z.string().optional(),
  /** Onaylayana gösterilecek risk nedeni. */
  risk: z.string().optional(),
  when: Cond.optional(),
});
export type ApprovalStep = z.infer<typeof ApprovalStep>;

const Output = z.object({ key: z.string(), label: z.string(), type: z.enum(['text', 'number']).optional() });

const PlanStep = z.object({
  key: z.string(),
  title: z.string(),
  team: z.string(),
  after: z.array(z.string()).optional(),
  outputs: z.array(Output).optional(),
  /** Talep sahibine gösterilen ilerleme cümlesi. */
  done: z.string().optional(),
  when: Cond.optional(),
  dueHours: z.number().optional(),
});
export type PlanStep = z.infer<typeof PlanStep>;

const ControlSpec = z.object({
  key: z.string(),
  label: z.string(),
  team: z.string(),
  expected: z.string(),
  when: Cond.optional(),
});
export type ControlSpec = z.infer<typeof ControlSpec>;

const AssetSpec = z.object({
  kind: z.string(),
  /** Bu adımın çıktıları varlığı oluşturur (ör. VM kimliği, IP). Yoksa talep yürütmeye geçince oluşur. */
  fromStep: z.string().optional(),
  nameFrom: z.string(),
  /** Varlık alanı -> form alanı: onaylanan değerler. */
  approved: z.record(z.string(), z.string()).default({}),
  /** Varlık alanı -> adım çıktısı: gözlenen değerler. */
  observed: z.record(z.string(), z.string()).default({}),
  expiresFrom: z.string().optional(),
  environmentFrom: z.string().optional(),
  team: z.string(),
});

export const TypeSpec = z.object({
  fields: z.array(Field).default([]),
  approvals: z.array(ApprovalStep).default([]),
  plan: z.array(PlanStep).default([]),
  controls: z.array(ControlSpec).default([]),
  asset: AssetSpec.optional(),
  sla: z.object({ firstResponseHours: z.number().optional(), resolveHours: z.number().optional() }).default({}),
  priority: z
    .object({ default: z.enum(['P1', 'P2', 'P3', 'P4']).default('P3'), field: z.string().optional(), map: z.record(z.string(), z.enum(['P1', 'P2', 'P3', 'P4'])).optional() })
    .default({ default: 'P3' }),
  titleFrom: z.array(z.string()).optional(),
  /** Portalda listelenmez (ör. zamanlayıcının açtığı süre sonu kaldırma işi). */
  hidden: z.boolean().optional(),
});
export type TypeSpec = z.infer<typeof TypeSpec>;

export function matches(cond: Cond | undefined, fields: Record<string, unknown>): boolean {
  if (!cond) return true;
  const v = fields[cond.field];
  if (cond.equals !== undefined && v !== cond.equals) return false;
  if (cond.notEquals !== undefined && v === cond.notEquals) return false;
  if (cond.in && !cond.in.includes(String(v))) return false;
  if (cond.gt !== undefined && !(typeof v === 'number' && v > cond.gt)) return false;
  return true;
}

export function visibleFields(spec: TypeSpec, values: Record<string, unknown>) {
  return spec.fields.filter((f) => matches(f.showIf, values));
}

/** Formdan gelen değerleri tür tanımına göre doğrular; tanımsız ve gizli alanlar atılır (API-02: toplu atama yok). */
export function validateFields(spec: TypeSpec, input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // Görünürlük koşulları diğer alanlara bağlı olduğundan önce ham değerleri, sonra görünür alanları işle.
  const raw: Record<string, unknown> = {};
  for (const f of spec.fields) if (input[f.key] !== undefined && input[f.key] !== '') raw[f.key] = coerce(f, input[f.key]);
  for (const f of visibleFields(spec, raw)) {
    const v = raw[f.key];
    if (v === undefined || v === null) {
      if (f.required) throw bad(`"${f.label}" alanı zorunlu.`);
      continue;
    }
    if (f.type === 'select' && f.options && !f.options.includes(String(v))) throw bad(`"${f.label}" için geçersiz seçim.`);
    if (f.type === 'number') {
      if (f.min !== undefined && (v as number) < f.min) throw bad(`"${f.label}" en az ${f.min} olmalı.`);
      if (f.max !== undefined && (v as number) > f.max) throw bad(`"${f.label}" en fazla ${f.max} olmalı.`);
    }
    if (typeof v === 'string' && v.length > 4000) throw bad(`"${f.label}" çok uzun.`);
    out[f.key] = v;
  }
  return out;
}

function coerce(f: Field, v: unknown): unknown {
  switch (f.type) {
    case 'number': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
      if (!Number.isFinite(n)) throw bad(`"${f.label}" sayı olmalı.`);
      return n;
    }
    case 'bool':
      return v === true || v === 'true' || v === 'on' || v === 'evet';
    case 'date': {
      const s = String(v);
      if (!/^\d{4}-\d{2}-\d{2}/.test(s) || Number.isNaN(Date.parse(s))) throw bad(`"${f.label}" geçerli bir tarih olmalı.`);
      return s.slice(0, 10);
    }
    default:
      return String(v).trim();
  }
}

export function scopeOf(spec: TypeSpec, fields: Record<string, unknown>) {
  const keys = spec.fields.filter((f) => f.scope).map((f) => f.key);
  const out: Record<string, unknown> = {};
  for (const k of keys) if (fields[k] !== undefined) out[k] = fields[k];
  return out;
}

export function parseSpec(raw: unknown): TypeSpec {
  const r = TypeSpec.safeParse(raw);
  if (!r.success) throw bad('Katalog tanımı geçersiz: ' + r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  const keys = new Set(r.data.plan.map((p) => p.key));
  for (const p of r.data.plan) for (const a of p.after ?? []) if (!keys.has(a)) throw bad(`Plan adımı "${p.key}" bilinmeyen adıma bağlı: ${a}`);
  return r.data;
}
