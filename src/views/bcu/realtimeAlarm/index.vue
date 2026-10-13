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
            class="text-sm font-semibold"
            :class="
              LEVEL_CLASS_MAP[row.bit_value] ||
              'text-(--el-text-color-secondary)'
            "
          >
            {{ row.bit_value ?? "-" }}
          </span>
        </template>

        <template #occurredAt="{ row }">
          {{ formatOccurredAt(row.occurred_at) }}
        </template>
      </pure-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import type { TableColumns } from "@pureadmin/table";
import dayjs from "dayjs";
import { computed, reactive, watch } from "vue";
import { useDIDO } from "../dido/getDIDOData";
import { useCellAlarm } from "./geCellAlarmData";

defineOptions({
  name: "RealtimeAlarm"
});

const { dataBMUAlarm } = useDIDO();
const {
  dataCellOVSelectedIp,
  dataCellUVSelectedIp,
  dataCellChrgOTSelectedIp,
  dataCellChrgUTSelectedIp,
  dataCellDisChrgOTSelectedIp,
  dataCellDisChrgUTSelectedIp,
  dataCellSOCHSelectedIp,
  dataCellSOCLSelectedIp
} = useCellAlarm();

/** 点表项 / 表格行（字段由主进程下发，按需读取） */
type AlarmItem = Record<string, any>;
type AlarmRow = Record<string, any>;

/** 告警等级 → 文本配色（与故障汇总页保持一致） */
const LEVEL_CLASS_MAP: Record<string, string> = {
  严重: "text-(--el-color-danger)",
  一般: "text-(--el-color-warning)",
  轻微: "text-(--el-color-warning-light-3)",
  无故障: "text-(--el-text-color-secondary)"
};

/** 发生时间：子进程首次解析到该告警时写入的毫秒时间戳 */
function formatOccurredAt(time?: number) {
  return time ? dayjs(time).format("YYYY-MM-DD HH:mm:ss") : "-";
}

/**
 * 分页：告警风暴时（如大量单体故障）单表行数可能上千，
 * el-table 无虚拟滚动，全量渲染会明显卡顿，这里按页切片限制 DOM 行数
 */
const pagination = reactive({
  currentPage: 1,
  pageSize: 20,
  total: 0,
  background: true,
  size: "small",
  pageSizes: [20, 50, 100],
  layout: "total, sizes, prev, pager, next, jumper"
});

/** 表格列：单体/BMU/AFE 告警共用，不适用的序号列留空 */
const columns: TableColumns[] = [
  {
    label: "序号",
    type: "index",
    width: 70,
    align: "center",
    // 客户端切片分页，这里手动跨页连续编号
    index: index =>
      (pagination.currentPage - 1) * pagination.pageSize + index + 1
  },
  {
    label: "发生时间",
    prop: "occurred_at",
    width: 170,
    align: "center",
    slot: "occurredAt"
  },
  { label: "告警名称", prop: "data_name", minWidth: 150 },
  { label: "告警点", prop: "bit_name", minWidth: 110 },
  { label: "BMU序号", prop: "bmuIndex", width: 100, align: "center" },
  { label: "AFE序号", prop: "afeIndex", width: 100, align: "center" },
  { label: "单体序号", prop: "sensorIndexInBMU", width: 100, align: "center" },
  {
    label: "告警等级",
    prop: "bit_value",
    slot: "level",
    width: 110,
    align: "center"
  }
];

/** 点表项 → 表格行：展开每个点表项的 data_parsed 位项 */
function toRows(items: AlarmItem[]): AlarmRow[] {
  return items.flatMap(item =>
    (Array.isArray(item?.data_parsed) ? item.data_parsed : []).map(bit => ({
      ...bit,
      data_name: item.data_name
    }))
  );
}

/** 8 个单体告警通道的点表项 */
const cellAlarmItems = computed<AlarmItem[]>(() => [
  ...dataCellOVSelectedIp.value,
  ...dataCellUVSelectedIp.value,
  ...dataCellChrgOTSelectedIp.value,
  ...dataCellChrgUTSelectedIp.value,
  ...dataCellDisChrgOTSelectedIp.value,
  ...dataCellDisChrgUTSelectedIp.value,
  ...dataCellSOCHSelectedIp.value,
  ...dataCellSOCLSelectedIp.value
]);

/**
 * 全量告警行：8 个单体告警 + BMU/AFE 类告警（其他故障、铜排过温等）。
 * bmu/afe 类点表数据不过滤无故障位项，渲染时按 bit_raw 剔除；
 * 单体告警下发时已是故障项，无需再过滤
 */
const alarmRows = computed<AlarmRow[]>(() => [
  ...toRows(cellAlarmItems.value),
  ...toRows(dataBMUAlarm.value).filter(row => row.bit_raw)
]);

const pagedRows = computed(() => {
  const start = (pagination.currentPage - 1) * pagination.pageSize;
  return alarmRows.value.slice(start, start + pagination.pageSize);
});

/** 总数变化时同步分页总量，并把越界的页码拉回第一页 */
watch(
  () => alarmRows.value.length,
  total => {
    pagination.total = total;
    const maxPage = Math.max(1, Math.ceil(total / pagination.pageSize));
    if (pagination.currentPage > maxPage) pagination.currentPage = 1;
  },
  { immediate: true }
);

/** 每页条数变化后回到第一页（PureTable 会同步 pageSize 并触发该事件） */
function handleSizeChange() {
  pagination.currentPage = 1;
}
</script>
