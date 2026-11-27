<script setup>
import { bitable, ViewType } from '@lark-base-open/js-sdk'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Download, Grid, Loading } from '@element-plus/icons-vue'
import FieldOption from './FieldOption.vue'
import {
  cellNumber,
  cellText,
  fieldVisual,
  formatNumber,
  isNumericType,
} from '../utils/fields.js'

const STORAGE_KEY = 'ranking-config'
const PAGE_SIZE = 200
const MAX_RECORDS = 5000
const PREVIEW_SIZE = 10

const AVATAR_COLORS = [
  { bg: '#e8f3ff', fg: '#1f5fd0' },
  { bg: '#e8f8ef', fg: '#0f7a55' },
  { bg: '#fff3e0', fg: '#b96a00' },
  { bg: '#f2ecff', fg: '#6741d9' },
  { bg: '#e6f7fa', fg: '#0b7c8e' },
  { bg: '#ffecef', fg: '#c0354a' },
]

const ready = ref(false)
const hostError = ref('')
const tables = ref([])
const tableId = ref('')
const fields = ref([])
const nameFieldId = ref('')
const sortFieldId = ref('')
const sortOrder = ref('desc')

const loading = ref(false)
const errorMsg = ref('')
const items = ref([])
const truncated = ref(false)
const savedMap = ref({})

const exporting = ref(false)
const creating = ref(false)
const notice = ref(null)

let saveTimer = null
let refreshTimer = null
let refreshToken = 0
let noticeTimer = null
let offSelection = null

const nameField = computed(() => fields.value.find((f) => f.id === nameFieldId.value) ?? null)
const sortField = computed(() => fields.value.find((f) => f.id === sortFieldId.value) ?? null)
const nameVisual = computed(() => fieldVisual(nameField.value?.type))

const numericFields = computed(() => fields.value.filter((f) => isNumericType(f.type)))
const otherFields = computed(() => fields.value.filter((f) => !isNumericType(f.type)))
const sortGroups = computed(() => {
  const groups = []
  if (numericFields.value.length) {
    groups.push({ label: '数值字段', list: numericFields.value })
  }
  if (otherFields.value.length) {
    groups.push({
      label: numericFields.value.length ? '其他字段' : '全部字段',
      list: otherFields.value,
    })
  }
  return groups
})

const previewItems = computed(() => items.value.slice(0, PREVIEW_SIZE))

const sortAsc = computed({
  get: () => sortOrder.value === 'asc',
  set: (value) => setOrder(value ? 'asc' : 'desc'),
})

onMounted(async () => {
  await init()
})

onBeforeUnmount(() => {
  clearTimeout(saveTimer)
  clearTimeout(refreshTimer)
  clearTimeout(noticeTimer)
  if (typeof offSelection === 'function') offSelection()
})

async function init() {
  try {
    const [tableList, selection] = await Promise.all([
      bitable.base.getTableMetaList(),
      bitable.base.getSelection(),
    ])
    tables.value = tableList ?? []
    if (!tables.value.length) {
      throw new Error('EMPTY_BASE')
    }
    const current = selection?.tableId
    tableId.value = tables.value.some((t) => t.id === current) ? current : tables.value[0].id

    savedMap.value = await readSaved()
    await loadFields()

    ready.value = true
    bindSelection()
    scheduleRefresh(0)
  } catch (error) {
    hostError.value =
      error?.message === 'EMPTY_BASE'
        ? '当前多维表格还没有数据表，请先创建数据表。'
        : '请在飞书多维表格中打开该插件，或确认当前表格有可读权限。'
    ready.value = true
  }
}

async function readSaved() {
  try {
    const data = await bitable.bridge.getData(STORAGE_KEY)
    return data && typeof data === 'object' ? data : {}
  } catch (error) {
    return {}
  }
}

async function loadFields() {
  const table = await bitable.base.getTableById(tableId.value)
  const metaList = await table.getFieldMetaList()
  fields.value = metaList ?? []

  const saved = savedMap.value[tableId.value] ?? {}
  const savedName = fields.value.find((f) => f.id === saved.nameFieldId)
  const primary = fields.value.find((f) => f.isPrimary) ?? fields.value[0]
  nameFieldId.value = savedName?.id ?? primary?.id ?? ''

  const savedSort = fields.value.find((f) => f.id === saved.sortFieldId)
  if (savedSort) {
    sortFieldId.value = savedSort.id
    sortOrder.value = saved.sortOrder === 'asc' ? 'asc' : 'desc'
  } else {
    const firstNumeric = fields.value.find((f) => isNumericType(f.type))
    sortFieldId.value = firstNumeric?.id ?? ''
    sortOrder.value = 'desc'
  }
}

function bindSelection() {
  try {
    offSelection = bitable.base.onSelectionChange(async ({ data }) => {
      const next = data?.tableId
      if (!next || next === tableId.value) return
      if (!tables.value.some((t) => t.id === next)) return
      tableId.value = next
      await reloadForTable()
    })
  } catch (error) {
    offSelection = null
  }
}

async function reloadForTable() {
  try {
    await loadFields()
    persist()
    scheduleRefresh(0)
  } catch (error) {
    fields.value = []
    nameFieldId.value = ''
    sortFieldId.value = ''
    items.value = []
    errorMsg.value = '读取字段失败，请重新选择数据表'
  }
}

function onTableChange() {
  reloadForTable()
}

function onNameChange() {
  persist()
  scheduleRefresh(150)
}

function onSortChange() {
  persist()
  scheduleRefresh(150)
}

function setOrder(order) {
  if (sortOrder.value === order) return
  sortOrder.value = order
  persist()
  scheduleRefresh(150)
}

function persist() {
  if (!tableId.value) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    savedMap.value = {
      ...savedMap.value,
      [tableId.value]: {
        nameFieldId: nameFieldId.value,
        sortFieldId: sortFieldId.value,
        sortOrder: sortOrder.value,
      },
    }
    try {
      await bitable.bridge.setData(STORAGE_KEY, savedMap.value)
    } catch (error) {
      // 本地预览环境下没有宿主，忽略持久化失败
    }
  }, 400)
}

function scheduleRefresh(delay = 300) {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(refresh, delay)
}

async function refresh() {
  if (!ready.value || hostError.value) return
  if (!tableId.value || !nameFieldId.value) {
    items.value = []
    truncated.value = false
    return
  }

  const token = ++refreshToken
  loading.value = true
  errorMsg.value = ''

  try {
    const table = await bitable.base.getTableById(tableId.value)
    const { records, reachedLimit } = await fetchAll(table)
    if (token !== refreshToken) return

    items.value = buildItems(records)
    truncated.value = reachedLimit
  } catch (error) {
    if (token !== refreshToken) return
    items.value = []
    truncated.value = false
    errorMsg.value = '读取记录失败，请稍后重试'
  } finally {
    if (token === refreshToken) loading.value = false
  }
}

async function fetchAll(table) {
  const records = []
  let pageToken
  let reachedLimit = false

  for (let page = 0; page < Math.ceil(MAX_RECORDS / PAGE_SIZE); page++) {
    const resp = await table.getRecords({ pageSize: PAGE_SIZE, pageToken })
    records.push(...(resp?.records ?? []))
    pageToken = resp?.pageToken
    if (!resp?.hasMore || !pageToken) break
    if (records.length >= MAX_RECORDS) {
      reachedLimit = true
      break
    }
  }

  return { records: records.slice(0, MAX_RECORDS), reachedLimit }
}

function buildItems(records) {
  const nameMeta = nameField.value
  const sortMeta = sortField.value
  const nameId = nameFieldId.value

  const list = []
  records.forEach((record, index) => {
    const rawName = cellText(record.fields?.[nameId], nameMeta).trim()
    if (!rawName) return

    const value = sortMeta ? cellNumber(record.fields?.[sortMeta.id], sortMeta) : null
    const valueText = sortMeta
      ? cellText(record.fields?.[sortMeta.id], sortMeta).trim() || formatNumber(value)
      : ''

    list.push({ id: record.recordId, name: rawName, value, valueText, index })
  })

  if (sortMeta) list.sort(compareItems)
  return list
}

function compareItems(a, b) {
  const av = a.value
  const bv = b.value

  if (av === null && bv === null) return a.index - b.index
  if (av === null) return 1
  if (bv === null) return -1

  let diff
  if (typeof av === 'number' && typeof bv === 'number') {
    diff = av - bv
  } else {
    diff = a.valueText.localeCompare(b.valueText, 'zh-Hans-CN', { numeric: true })
  }

  return sortOrder.value === 'asc' ? diff : -diff
}

function rankTone(rank) {
  if (rank === 1) return 'gold'
  if (rank === 2) return 'silver'
  if (rank === 3) return 'bronze'
  return 'normal'
}

function nameInitial(name) {
  return (name || '?').trim().charAt(0).toUpperCase()
}

function avatarStyle(name) {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 997
  const color = AVATAR_COLORS[hash % AVATAR_COLORS.length]
  return { backgroundColor: color.bg, color: color.fg }
}

function displayValue(item) {
  if (Number.isFinite(item.value)) return formatNumber(item.value)
  return item.valueText || '—'
}

async function downloadExcel() {
  if (!items.value.length || exporting.value) return
  exporting.value = true
  try {
    const XLSX = await import('xlsx')
    const sortName = sortField.value?.name ?? '排序值'
    const rows = items.value.map((item, index) => ({
      排名: index + 1,
      名称: item.name,
      [sortName]: Number.isFinite(item.value) ? item.value : item.valueText,
    }))
    const sheet = XLSX.utils.json_to_sheet(rows)
    sheet['!cols'] = [{ wch: 6 }, { wch: 32 }, { wch: 18 }]
    sheet['!autofilter'] = {
      ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: 2 } }),
    }
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, '排行榜')

    const data = XLSX.write(book, { bookType: 'xlsx', type: 'array', compression: true })
    saveBlob(
      new Blob([data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `排行榜-${fileStamp()}.xlsx`,
    )
    showNotice(`已导出 ${rows.length} 条记录`)
  } catch (error) {
    showNotice('导出失败，请稍后重试', 'error')
  } finally {
    exporting.value = false
  }
}

async function createView() {
  if (!tableId.value || !nameFieldId.value || creating.value) return
  creating.value = true
  try {
    const table = await bitable.base.getTableById(tableId.value)
    const metas = await table.getViewMetaList()
    let name = '排行榜'
    let suffix = 2
    while (metas.some((meta) => meta.name === name)) {
      name = `排行榜 ${suffix++}`
    }

    const { viewId } = await table.addView({ name, type: ViewType.Grid })
    const view = await table.getViewById(viewId)

    let sorted = false
    if (sortField.value && typeof view.setSortInfo === 'function') {
      try {
        await view.setSortInfo([
          { fieldId: sortFieldId.value, desc: sortOrder.value === 'desc' },
        ])
        sorted = true
      } catch (error) {
        sorted = false
      }
    }

    try {
      await bitable.ui.switchToView(tableId.value, viewId)
    } catch (error) {
      // 部分宿主不支持自动切换视图，不影响创建结果
    }

    const orderText = sortOrder.value === 'desc' ? '降序' : '升序'
    showNotice(
      sorted
        ? `已创建视图「${name}」，按${sortField.value.name}${orderText}排序`
        : `已创建视图「${name}」，排序可在该视图中手动设置`,
    )
  } catch (error) {
    showNotice('创建视图失败，请确认有该数据表的编辑权限', 'error')
  } finally {
    creating.value = false
  }
}

function fileStamp() {
  const date = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`
}

function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function showNotice(message, type = 'success') {
  clearTimeout(noticeTimer)
  notice.value = null
  try {
    if (bitable?.ui?.showToast) {
      await bitable.ui.showToast({ toastType: type, message })
      return
    }
  } catch (error) {
    // 无宿主时回退到面板内提示
  }
  notice.value = { type, message }
  noticeTimer = setTimeout(() => {
    notice.value = null
  }, 3000)
}
</script>

<template>
  <div class="panel">
    <header class="panel__header">
      <h1 class="panel__title">自定义排行榜</h1>
      <p class="panel__desc">选择名称与排序字段，实时预览榜单</p>
    </header>

    <el-alert
      v-if="hostError"
      class="panel__alert"
      type="info"
      :closable="false"
      show-icon
      title="无法连接多维表格"
      :description="hostError"
    />

    <section class="card">
      <div class="field">
        <div class="field__head">
          <span class="field__label">数据表</span>
          <span class="field__hint">榜单数据来源</span>
        </div>
        <el-select
          v-model="tableId"
          placeholder="请选择数据表"
          :disabled="!tables.length"
          @change="onTableChange"
        >
          <el-option v-for="table in tables" :key="table.id" :label="table.name" :value="table.id" />
        </el-select>
      </div>

      <div class="field">
        <div class="field__head">
          <span class="field__label">名称字段</span>
          <span class="field__hint">榜单每一项显示的名称</span>
        </div>
        <el-select v-model="nameFieldId" placeholder="请选择名称字段" @change="onNameChange">
          <template #prefix>
            <span
              v-if="nameField"
              class="prefix-icon"
              :style="{ color: nameVisual.color, backgroundColor: `${nameVisual.color}1a` }"
            >
              <el-icon>
                <component :is="nameVisual.icon" />
              </el-icon>
            </span>
          </template>
          <el-option v-for="field in fields" :key="field.id" :label="field.name" :value="field.id">
            <FieldOption :field="field" />
          </el-option>
        </el-select>
      </div>

      <div class="field-row">
        <div class="field field--sort">
          <div class="field__head">
            <span class="field__label">排序字段</span>
            <span class="field__hint">按数值排序</span>
          </div>
          <el-select
            v-model="sortFieldId"
            placeholder="请选择排序字段"
            @change="onSortChange"
          >
            <el-option-group
              v-for="group in sortGroups"
              :key="group.label"
              :label="group.label"
            >
              <el-option
                v-for="field in group.list"
                :key="field.id"
                :label="field.name"
                :value="field.id"
              >
                <FieldOption :field="field" />
              </el-option>
            </el-option-group>
          </el-select>
        </div>

        <div class="field field--order">
          <div class="field__head">
            <span class="field__label">排序方式</span>
          </div>
          <div class="order-switch">
            <el-switch
              v-model="sortAsc"
              inactive-text="降序"
              active-text="升序"
            />
          </div>
        </div>
      </div>
    </section>

    <section class="card card--list">
      <div class="list__head">
        <span class="list__title">榜单预览</span>
        <span v-if="items.length" class="list__count">共 {{ items.length }} 条</span>
      </div>

      <div v-if="loading" class="list__state">
        <el-icon class="is-loading"><Loading /></el-icon>
        正在读取榜单…
      </div>
      <div v-else-if="hostError" class="list__state">暂无可预览的数据</div>
      <div v-else-if="!nameField" class="list__state">请先选择名称字段</div>
      <div v-else-if="errorMsg" class="list__state is-error">{{ errorMsg }}</div>
      <div v-else-if="!items.length" class="list__state">当前数据表暂无可用记录</div>

      <ul v-else class="rank-list">
        <li v-for="(item, index) in previewItems" :key="item.id" class="rank-row">
          <span class="rank-row__no" :class="`is-${rankTone(index + 1)}`">{{ index + 1 }}</span>
          <span class="rank-row__avatar" :style="avatarStyle(item.name)">
            {{ nameInitial(item.name) }}
          </span>
          <span class="rank-row__name" :title="item.name">{{ item.name }}</span>
          <span v-if="sortField" class="rank-row__value">{{ displayValue(item) }}</span>
        </li>
      </ul>

      <p v-if="items.length > PREVIEW_SIZE" class="list__foot">
        仅预览前 {{ PREVIEW_SIZE }} 名{{ truncated ? '，数据量大时只统计前 5000 条记录' : '' }}
      </p>

      <div class="list__actions">
        <el-button
          class="action-btn"
          :loading="exporting"
          :disabled="!items.length || loading || !!hostError"
          @click="downloadExcel"
        >
          <el-icon v-if="!exporting"><Download /></el-icon>
          导出 Excel
        </el-button>
        <el-button
          class="action-btn"
          type="primary"
          plain
          :loading="creating"
          :disabled="!items.length || !nameFieldId || !!hostError"
          @click="createView"
        >
          <el-icon v-if="!creating"><Grid /></el-icon>
          创建视图
        </el-button>
      </div>
      <p class="list__support">
        <span>技术支持</span>
        <a href="mailto:support@qjartisan.com">support@qjartisan.com</a>
        <span class="list__support-note">工作日 24 小时内回复</span>
      </p>
      <p v-if="notice" class="list__notice" :class="`is-${notice.type}`">{{ notice.message }}</p>
    </section>
  </div>
</template>

<style scoped>
.panel {
  box-sizing: border-box;
  width: 100%;
  max-width: 560px;
  margin: 0 auto;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.panel__header {
  padding: 4px 2px 2px;
}

.panel__title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.2px;
  color: #1f2329;
}

.panel__desc {
  margin: 6px 0 0;
  font-size: 12px;
  color: #8f959e;
}

.panel__alert {
  border-radius: 10px;
}

.card {
  background: #fff;
  border: 1px solid #eceef1;
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-shadow: 0 1px 2px rgba(31, 35, 41, 0.04);
}

.card--list {
  gap: 10px;
}

.field__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.field__label {
  font-size: 13px;
  font-weight: 600;
  color: #1f2329;
}

.field__hint {
  font-size: 11px;
  color: #8f959e;
}

.field :deep(.el-select) {
  width: 100%;
}

.field :deep(.el-select__wrapper),
.field :deep(.el-input__wrapper) {
  min-height: 36px;
  border-radius: 8px;
  font-size: 13px;
}

.field :deep(.el-select .el-input__inner),
.field :deep(.el-select__input),
.field :deep(.el-select__placeholder) {
  font-size: 13px;
}

.field :deep(.el-select__placeholder:not(.is-transparent)) {
  color: #1f2329;
}

.prefix-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 5px;
  font-size: 12px;
  margin-right: 6px;
}

.field-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.field--sort {
  flex: 1;
  min-width: 0;
}

.field--order {
  flex: none;
  width: 118px;
}

.order-switch {
  display: flex;
  align-items: center;
  height: 36px;
}

.order-switch :deep(.el-switch__label) {
  font-size: 12px;
  font-weight: 500;
}

.order-switch :deep(.el-switch__label--left) {
  margin-right: 6px;
}

.order-switch :deep(.el-switch__label--right) {
  margin-left: 6px;
}

.list__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 2px;
}

.list__title {
  font-size: 13px;
  font-weight: 600;
  color: #1f2329;
}

.list__count {
  font-size: 11px;
  color: #8f959e;
}

.list__state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 22px 0;
  font-size: 12px;
  color: #8f959e;
}

.list__state.is-error {
  color: #d83931;
}

.rank-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.rank-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px;
  border-radius: 8px;
  transition: background 0.18s ease;
}

.rank-row:hover {
  background: #f7f8fa;
}

.rank-row__no {
  flex: none;
  width: 20px;
  height: 20px;
  line-height: 20px;
  border-radius: 6px;
  text-align: center;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #8f959e;
  background: #f2f3f5;
}

.rank-row__no.is-gold {
  color: #8a5a00;
  background: linear-gradient(135deg, #ffe7a3, #ffc94d);
}

.rank-row__no.is-silver {
  color: #4e5969;
  background: linear-gradient(135deg, #f2f4f7, #d5dae1);
}

.rank-row__no.is-bronze {
  color: #7a4526;
  background: linear-gradient(135deg, #ffe2cd, #f0b48a);
}

.rank-row__avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
}

.rank-row__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: #1f2329;
}

.rank-row__value {
  flex: none;
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: #646a73;
}

.list__foot {
  margin: 2px 0 0;
  font-size: 11px;
  color: #8f959e;
}

.list__actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
  padding-top: 12px;
  border-top: 1px solid #f2f3f5;
}

.list__actions :deep(.el-button) {
  flex: 1;
  margin-left: 0;
  height: 32px;
  border-radius: 8px;
  font-size: 13px;
}

.list__support {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px;
  margin: 10px 0 0;
  padding-top: 10px;
  border-top: 1px solid #f2f3f5;
  font-size: 11px;
  line-height: 1.55;
  color: #8f959e;
}

.list__support > * {
  white-space: nowrap;
}

.list__support a {
  color: #3370ff;
  text-decoration: none;
}

.list__support a:hover {
  text-decoration: underline;
}

.list__notice {
  margin: 0;
  font-size: 11px;
  line-height: 1.4;
  color: #0f7a55;
}

.list__notice.is-error {
  color: #d83931;
}

.list__notice.is-warning {
  color: #b96a00;
}
</style>
