<script setup lang="ts">
import { ref } from "vue";
import { useColumns } from "./getCellData";
import { useBalanceState } from "./useBalanceState";
import SysDataChild from "../system_summary/index.vue";
defineOptions({
  name: "Welcome"
});
const props = defineProps({
  cellDataClass: {
    type: String,
    default: "cellVltg"
  },
  sysDataClass: {
    type: String,
    default: "单体电压"
  }
});
const tableRef = ref();
const { columns, dataSelectedIp } = useColumns(props.cellDataClass);
/** 被动均衡高亮只叠加在单体电压页，其余单体数据页不订阅该通道 */
const { isBalancingCell } = useBalanceState(props.cellDataClass === "cellVltg");
/** 行 = BMU-AFE，列 = 该 AFE 内第几个电芯（列 prop 即从 0 开始的下标） */
function cellClassName({ row, column }) {
  return isBalancingCell(row.bmuAFEIndex, column?.property)
    ? "cell-balancing"
    : "";
}
</script>

<template>
  <div class="flex flex-col gap-1">
    <SysDataChild :dataClass="props.sysDataClass" />
    <pure-table
      ref="tableRef"
      border
      row-key="id"
      alignWhole="center"
      showOverflowTooltip
      :data="dataSelectedIp.data"
      :columns="columns"
      :cell-class-name="cellClassName"
      height="100%"
    />
  </div>
</template>

<style scoped lang="scss">
/* 被动均衡中的单体：绿色底色高亮，hover 时保持可见 */
:deep(.el-table__cell.cell-balancing) {
  font-weight: 600;
  color: var(--el-color-success-dark-2);
  background-color: var(--el-color-success-light-7);
}

:deep(.el-table__body tr:hover > td.el-table__cell.cell-balancing) {
  background-color: var(--el-color-success-light-5);
}
</style>
