<script setup>
import { computed } from 'vue'
import { fieldVisual } from '../utils/fields.js'

const props = defineProps({
  field: { type: Object, required: true },
})

const visual = computed(() => fieldVisual(props.field.type))
</script>

<template>
  <span class="field-opt">
    <span
      class="field-opt__icon"
      :style="{ color: visual.color, backgroundColor: `${visual.color}1a` }"
    >
      <el-icon>
        <component :is="visual.icon" />
      </el-icon>
    </span>
    <span class="field-opt__name">{{ field.name }}</span>
    <em v-if="field.isPrimary" class="field-opt__tag">主字段</em>
  </span>
</template>

<style scoped>
.field-opt {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  line-height: 1;
}

.field-opt__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 6px;
  font-size: 14px;
}

.field-opt__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: inherit;
}

.field-opt__tag {
  flex: none;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  border-radius: 4px;
  background: rgba(51, 112, 255, 0.08);
  color: #3370ff;
  font-size: 10px;
  font-style: normal;
}
</style>
