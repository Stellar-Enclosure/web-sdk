export type WorkspaceColumnFieldType = 'text' | 'number' | 'enum' | 'datetime'

export type TextFilterOp =
  | 'contains'
  | 'not_contains'
  | 'eq'
  | 'neq'
  | 'starts_with'
  | 'ends_with'
  | 'is_empty'
  | 'is_not_empty'

export type NumberFilterOp =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'is_empty'
  | 'is_not_empty'

export type EnumFilterOp = 'in' | 'not_in' | 'is_empty' | 'is_not_empty'

export type DatetimeFilterOp = 'between' | 'gte' | 'lte' | 'date_eq' | 'is_empty' | 'is_not_empty'

export type WorkspaceFilterOperator =
  | TextFilterOp
  | NumberFilterOp
  | EnumFilterOp
  | DatetimeFilterOp

export interface WorkspaceColumnFilterRule {
  readonly type: WorkspaceColumnFieldType
  readonly op: WorkspaceFilterOperator
  readonly val?: string
  readonly val2?: string
  readonly logic?: 'AND' | 'OR'
  readonly op2?: TextFilterOp | ''
  readonly valB?: string
  readonly selectedValues?: readonly string[]
}

export interface WorkspaceFilterOpMeta {
  readonly value: WorkspaceFilterOperator
  readonly label: string
  readonly unary?: boolean
  readonly range?: boolean
}

export const WORKSPACE_FILTER_OPERATORS: Record<
  WorkspaceColumnFieldType,
  readonly WorkspaceFilterOpMeta[]
> = {
  text: [
    { value: 'contains', label: '包含' },
    { value: 'not_contains', label: '不包含' },
    { value: 'eq', label: '等于 (=)' },
    { value: 'neq', label: '不等于 (≠)' },
    { value: 'starts_with', label: '开头是' },
    { value: 'ends_with', label: '结尾是' },
    { value: 'is_empty', label: '为空', unary: true },
    { value: 'is_not_empty', label: '不为空', unary: true },
  ],
  number: [
    { value: 'eq', label: '等于 (=)' },
    { value: 'neq', label: '不等于 (≠)' },
    { value: 'gt', label: '大于 (>)' },
    { value: 'gte', label: '大于等于 (≥)' },
    { value: 'lt', label: '小于 (<)' },
    { value: 'lte', label: '小于等于 (≤)' },
    { value: 'between', label: '介于区间', range: true },
    { value: 'is_empty', label: '为空', unary: true },
    { value: 'is_not_empty', label: '不为空', unary: true },
  ],
  enum: [
    { value: 'in', label: '属于所选 (IN)' },
    { value: 'not_in', label: '排除所选 (NOT IN)' },
    { value: 'is_empty', label: '为空', unary: true },
    { value: 'is_not_empty', label: '不为空', unary: true },
  ],
  datetime: [
    { value: 'between', label: '介于区间', range: true },
    { value: 'gte', label: '晚于或等于 (≥)' },
    { value: 'lte', label: '早于或等于 (≤)' },
    { value: 'date_eq', label: '等于当天 (=)' },
    { value: 'is_empty', label: '为空', unary: true },
    { value: 'is_not_empty', label: '不为空', unary: true },
  ],
}

export const WORKSPACE_FIELD_TYPE_LABELS: Record<WorkspaceColumnFieldType, string> = {
  text: '文本筛选',
  number: '数值筛选',
  enum: '枚举筛选',
  datetime: '时间筛选',
}

export const WORKSPACE_FILTER_OPERATORS_EN: Record<
  WorkspaceColumnFieldType,
  readonly WorkspaceFilterOpMeta[]
> = {
  text: [
    { value: 'contains', label: 'Contains' },
    { value: 'not_contains', label: 'Does not contain' },
    { value: 'eq', label: 'Equals (=)' },
    { value: 'neq', label: 'Not equals (≠)' },
    { value: 'starts_with', label: 'Starts with' },
    { value: 'ends_with', label: 'Ends with' },
    { value: 'is_empty', label: 'Is empty', unary: true },
    { value: 'is_not_empty', label: 'Is not empty', unary: true },
  ],
  number: [
    { value: 'eq', label: 'Equals (=)' },
    { value: 'neq', label: 'Not equals (≠)' },
    { value: 'gt', label: 'Greater than (>)' },
    { value: 'gte', label: 'Greater or equal (≥)' },
    { value: 'lt', label: 'Less than (<)' },
    { value: 'lte', label: 'Less or equal (≤)' },
    { value: 'between', label: 'Between', range: true },
    { value: 'is_empty', label: 'Is empty', unary: true },
    { value: 'is_not_empty', label: 'Is not empty', unary: true },
  ],
  enum: [
    { value: 'in', label: 'In selected (IN)' },
    { value: 'not_in', label: 'Not in selected (NOT IN)' },
    { value: 'is_empty', label: 'Is empty', unary: true },
    { value: 'is_not_empty', label: 'Is not empty', unary: true },
  ],
  datetime: [
    { value: 'between', label: 'Between', range: true },
    { value: 'gte', label: 'On or after (≥)' },
    { value: 'lte', label: 'On or before (≤)' },
    { value: 'date_eq', label: 'On date (=)' },
    { value: 'is_empty', label: 'Is empty', unary: true },
    { value: 'is_not_empty', label: 'Is not empty', unary: true },
  ],
}

export const WORKSPACE_FIELD_TYPE_LABELS_EN: Record<WorkspaceColumnFieldType, string> = {
  text: 'Text Filter',
  number: 'Number Filter',
  enum: 'Enum Filter',
  datetime: 'Date Filter',
}

export function getWorkspaceFilterOperators(
  fieldType: WorkspaceColumnFieldType,
  isEn: boolean,
): readonly WorkspaceFilterOpMeta[] {
  return isEn ? WORKSPACE_FILTER_OPERATORS_EN[fieldType] : WORKSPACE_FILTER_OPERATORS[fieldType]
}

export function getWorkspaceFieldTypeLabel(
  fieldType: WorkspaceColumnFieldType,
  isEn: boolean,
): string {
  return isEn ? WORKSPACE_FIELD_TYPE_LABELS_EN[fieldType] : WORKSPACE_FIELD_TYPE_LABELS[fieldType]
}

const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/

function normalizeComparableDateString(raw: unknown): string {
  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 19).replace('T', ' ')
  }
  const str = String(raw ?? '').trim()
  if (!str) return ''
  if (ISO_DATE_PREFIX.test(str)) {
    return str.replace('T', ' ').slice(0, 19)
  }
  const parsed = Date.parse(str)
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 19).replace('T', ' ')
  }
  return str
}

function evalSingleTextOp(cellStr: string, op: TextFilterOp, needleRaw?: string): boolean {
  const empty = cellStr.trim() === ''
  if (op === 'is_empty') return empty
  if (op === 'is_not_empty') return !empty
  const needle = String(needleRaw ?? '').trim().toLowerCase()
  if (!needle) return true
  const s = cellStr.toLowerCase()
  switch (op) {
    case 'contains':
      return s.includes(needle)
    case 'not_contains':
      return !s.includes(needle)
    case 'eq':
      return s === needle
    case 'neq':
      return s !== needle
    case 'starts_with':
      return s.startsWith(needle)
    case 'ends_with':
      return s.endsWith(needle)
    default:
      return true
  }
}

export function isWorkspaceFilterRuleActive(rule: WorkspaceColumnFilterRule | undefined | null): boolean {
  if (!rule) return false
  const ops = WORKSPACE_FILTER_OPERATORS[rule.type]
  const meta = ops.find((item) => item.value === rule.op)
  if (meta?.unary) return true
  if (rule.type === 'enum') {
    return (rule.selectedValues?.length ?? 0) > 0
  }
  if (meta?.range) {
    return String(rule.val ?? '').trim() !== '' || String(rule.val2 ?? '').trim() !== ''
  }
  return String(rule.val ?? '').trim() !== ''
}

export function evaluateWorkspaceColumnFilter(
  rawValue: unknown,
  rule: WorkspaceColumnFilterRule,
): boolean {
  const values = Array.isArray(rawValue) ? rawValue : [rawValue]
  const isEmpty =
    rawValue === null ||
    rawValue === undefined ||
    (Array.isArray(rawValue)
      ? rawValue.length === 0
      : String(rawValue).trim() === '')

  if (rule.op === 'is_empty') return isEmpty
  if (rule.op === 'is_not_empty') return !isEmpty

  if (rule.type === 'text') {
    const joined = isEmpty ? '' : values.map((v) => String(v ?? '')).join(' ')
    const primary = evalSingleTextOp(joined, rule.op as TextFilterOp, rule.val)
    if (!rule.op2) return primary
    const secondMeta = WORKSPACE_FILTER_OPERATORS.text.find((o) => o.value === rule.op2)
    if (!secondMeta?.unary && !String(rule.valB ?? '').trim()) return primary
    const secondary = evalSingleTextOp(joined, rule.op2, rule.valB)
    return rule.logic === 'OR' ? primary || secondary : primary && secondary
  }

  if (rule.type === 'number') {
    if (isEmpty) return false
    const num = Number(Array.isArray(rawValue) ? rawValue.length : rawValue)
    if (Number.isNaN(num)) return false
    if (rule.op === 'between') {
      const hasMin = String(rule.val ?? '').trim() !== ''
      const hasMax = String(rule.val2 ?? '').trim() !== ''
      if (hasMin && num < Number(rule.val)) return false
      if (hasMax && num > Number(rule.val2)) return false
      return true
    }
    if (String(rule.val ?? '').trim() === '') return true
    const target = Number(rule.val)
    if (Number.isNaN(target)) return true
    switch (rule.op) {
      case 'eq':
        return num === target
      case 'neq':
        return num !== target
      case 'gt':
        return num > target
      case 'gte':
        return num >= target
      case 'lt':
        return num < target
      case 'lte':
        return num <= target
      default:
        return true
    }
  }

  if (rule.type === 'enum') {
    const chosen = rule.selectedValues ?? []
    if (chosen.length === 0) return true
    const hit = values.some((item) => chosen.includes(String(item ?? '')))
    return rule.op === 'not_in' ? !hit : hit
  }

  if (rule.type === 'datetime') {
    if (isEmpty) return false
    const ts = normalizeComparableDateString(rawValue)
    if (!ts) return false
    if (rule.op === 'between') {
      const from = String(rule.val ?? '').trim().replace('T', ' ')
      const to = String(rule.val2 ?? '').trim().replace('T', ' ')
      if (from && ts < from) return false
      if (to && ts > (to.length === 10 ? `${to} 23:59:59` : to)) return false
      return true
    }
    const target = String(rule.val ?? '').trim().replace('T', ' ')
    if (!target) return true
    if (rule.op === 'gte') return ts >= target
    if (rule.op === 'lte') return ts <= (target.length === 10 ? `${target} 23:59:59` : target)
    if (rule.op === 'date_eq') return ts.slice(0, 10) === target.slice(0, 10)
  }

  return true
}

export function serializeFilterRule(rule: WorkspaceColumnFilterRule): string {
  return JSON.stringify(rule)
}

export function deserializeFilterRule(serialized: unknown): WorkspaceColumnFilterRule | null {
  if (typeof serialized !== 'string' || !serialized) return null
  try {
    const parsed = JSON.parse(serialized) as WorkspaceColumnFilterRule
    if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string' && typeof parsed.op === 'string') {
      return parsed
    }
    return null
  } catch {
    return null
  }
}

const DATETIME_HINT = /(时间|日期|Time|Date|At$|Timestamp|Expires|Updated|Created)/i
const NUMBER_HINT = /(数$|量$|耗时|时长|状态码|大小|版本$|端口|阈值|队列|线程|ms\)|Count$|Size$|Latency|Duration|Port$|Timeout|Total$|Score$|Rate$)/i

export function inferColumnFieldType(
  title: unknown,
  dataIndex: unknown,
  hasFilterOptions: boolean,
  sampleValues: readonly unknown[],
): WorkspaceColumnFieldType {
  if (hasFilterOptions) return 'enum'
  const keyText = Array.isArray(dataIndex) ? dataIndex.join('.') : String(dataIndex ?? '')
  const titleText = typeof title === 'string' ? title : ''
  const nonEmpty = sampleValues.filter((v) => v !== null && v !== undefined && v !== '')

  if (nonEmpty.length > 0 && nonEmpty.every((v) => typeof v === 'number')) {
    return 'number'
  }
  if (nonEmpty.length > 0 && nonEmpty.every((v) => typeof v === 'string' && ISO_DATE_PREFIX.test(v.trim()))) {
    return 'datetime'
  }
  if (DATETIME_HINT.test(titleText) || DATETIME_HINT.test(keyText)) {
    return 'datetime'
  }
  if (NUMBER_HINT.test(titleText) || NUMBER_HINT.test(keyText)) {
    return 'number'
  }
  return 'text'
}
