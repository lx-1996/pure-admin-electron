<template>
  <div class="main">
    <el-card shadow="never">
      <template #header>
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <span class="h-3.5 w-1 rounded-sm bg-(--el-color-primary)" />
            <span class="text-sm font-medium text-(--el-text-color-primary)">
              实时告警
            </span>
          </div>
          <el-tag
            :type="alarmRows.length ? 'danger' : 'success'"
            effect="plain"
            size="small"
          >
            共 {{ alarmRows.length }} 条告警
          </el-tag>
        </div>
      </template>

      <pure-table
        :columns="columns"
        :data="pagedRows"
        :pagination="pagination"
        border
        stripe
        size="small"
        max-height="600"
        empty-text="暂无告警"
        @page-size-change="handleSizeChange"
      >
        <template #level="{ row }">
          <span
            class="text-sm font-bold"
            :class="
              LEVEL_CLASS_MAP[row.bitValue] ||
              'text-(--el-text-color-secondary)'
            "
          >
            {{ row.bitValue ?? "-" }}
          </span>
        </template>

        <template #occurredAt="{ row }">
          {{ formatOccurredAt(row.occurredAt) }}
        </template>
      </pure-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { useCellAlarm } from "./geCellAlarmData";

defineOptions({
  name: "RealtimeAlarm"
});

const {
  pagedRows,
  alarmRows,
  columns,
  pagination,
  handleSizeChange,
  formatOccurredAt,
  LEVEL_CLASS_MAP
} = useCellAlarm();
</script>
