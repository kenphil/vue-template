import { FieldType } from '@lark-base-open/js-sdk'
import {
  Avatar,
  Box,
  Calendar,
  ChatDotRound,
  CircleCheck,
  Clock,
  Coin,
  Connection,
  Document,
  Finished,
  Iphone,
  Link,
  Location,
  MagicStick,
  Memo,
  Message,
  Odometer,
  Paperclip,
  PieChart,
  Rank,
  Search,
  Star,
  Tickets,
  Timer,
} from '@element-plus/icons-vue'

/** 字段类型 -> 小图标 + 主题色 */
const FIELD_VISUALS = {
  [FieldType.Text]: { icon: Memo, color: '#3370ff' },
  [FieldType.Number]: { icon: Odometer, color: '#0f9d76' },
  [FieldType.SingleSelect]: { icon: CircleCheck, color: '#f59f00' },
  [FieldType.MultiSelect]: { icon: Tickets, color: '#f59f00' },
  [FieldType.DateTime]: { icon: Calendar, color: '#7b61ff' },
  [FieldType.Checkbox]: { icon: Finished, color: '#0f9d76' },
  [FieldType.User]: { icon: Avatar, color: '#00a3c4' },
  [FieldType.Phone]: { icon: Iphone, color: '#00a3c4' },
  [FieldType.Url]: { icon: Link, color: '#3370ff' },
  [FieldType.Attachment]: { icon: Paperclip, color: '#646a73' },
  [FieldType.SingleLink]: { icon: Connection, color: '#7b61ff' },
  [FieldType.Lookup]: { icon: Search, color: '#646a73' },
  [FieldType.Formula]: { icon: MagicStick, color: '#646a73' },
  [FieldType.DuplexLink]: { icon: Connection, color: '#7b61ff' },
  [FieldType.Location]: { icon: Location, color: '#00a3c4' },
  [FieldType.GroupChat]: { icon: ChatDotRound, color: '#00a3c4' },
  [FieldType.Object]: { icon: Box, color: '#646a73' },
  [FieldType.CreatedTime]: { icon: Clock, color: '#7b61ff' },
  [FieldType.ModifiedTime]: { icon: Timer, color: '#7b61ff' },
  [FieldType.CreatedUser]: { icon: Avatar, color: '#00a3c4' },
  [FieldType.ModifiedUser]: { icon: Avatar, color: '#00a3c4' },
  [FieldType.AutoNumber]: { icon: Rank, color: '#0f9d76' },
  [FieldType.Progress]: { icon: PieChart, color: '#0f9d76' },
  [FieldType.Currency]: { icon: Coin, color: '#f59f00' },
  [FieldType.Rating]: { icon: Star, color: '#f59f00' },
  [FieldType.Email]: { icon: Message, color: '#00a3c4' },
}

const FALLBACK_VISUAL = { icon: Document, color: '#646a73' }

export function fieldVisual(type) {
  return FIELD_VISUALS[type] || FALLBACK_VISUAL
}

/** 可以按数值排序的字段类型 */
const NUMERIC_TYPES = [
  FieldType.Number,
  FieldType.Formula,
  FieldType.Lookup,
  FieldType.AutoNumber,
  FieldType.Rating,
  FieldType.Progress,
  FieldType.Currency,
]

export function isNumericType(type) {
  return NUMERIC_TYPES.includes(type)
}

function optionName(field, id) {
  const options = field?.property?.options ?? []
  return options.find((option) => option.id === id)?.name ?? ''
}

/** 把单元格原始值转成用于展示的文本 */
export function cellText(value, field) {
  if (value === null || value === undefined) return ''

  if (typeof value === 'string') {
    if (field && (field.type === FieldType.SingleSelect || field.type === FieldType.MultiSelect)) {
      return optionName(field, value) || value
    }
    return value
  }
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return value ? '是' : ''

  if (Array.isArray(value)) {
    return value
      .map((item) => cellText(item, field))
      .filter(Boolean)
      .join(', ')
  }

  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') return value.text
    if ('name' in value && typeof value.name === 'string') return value.name
    if ('link' in value && typeof value.link === 'string') return value.link
    if ('fullAddress' in value && typeof value.fullAddress === 'string') return value.fullAddress
    if ('id' in value && typeof value.id === 'string') return optionName(field, value.id)
  }

  return ''
}

/** 把单元格原始值转成可比较的数值，失败返回 null */
export function cellNumber(value, field) {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value ? 1 : 0

  const text = cellText(value, field).replace(/[,¥$%\s]/g, '')
  if (!text) return null
  const num = Number(text)
  return Number.isFinite(num) ? num : null
}

export function formatNumber(value, digits = 2) {
  if (!Number.isFinite(value)) return ''
  return value.toLocaleString('zh-Hans-CN', { maximumFractionDigits: digits })
}
