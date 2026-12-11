<template>
  <el-card>
    <el-tabs v-model="activeTab">
      <el-tab-pane
        v-for="tab in tabs"
        :key="tab.name"
        :label="tab.label"
        :name="tab.name"
      >
        <!-- 只渲染当前标签的内容，避免另一标签的卡片留在 DOM 里 -->
        <template v-if="activeTab === tab.name">
          <el-empty
            v-if="!tab.blocks.length"
            description="等待下位机数据…"
            :image-size="80"
          />

          <div v-else class="flex flex-col gap-5">
            <section v-for="block in tab.blocks" :key="block.dataName">
              <div class="mb-2.5 flex items-center gap-2">
                <span class="h-3.5 w-1 rounded-sm bg-(--el-color-primary)" />
                <h5
                  class="m-0 text-sm font-medium text-(--el-text-color-primary)"
                >
                  {{ block.dataName }}
                </h5>
              </div>

              <el-row :gutter="10" class="gap-y-2.5">
                <re-col
                  v-for="bit in block.bits"
                  :key="bit.key"
                  :value="block.colValue ?? 4"
                >
                  <div
                    class="flex h-full items-center justify-between rounded-md border bg-(--el-bg-color) py-2 px-2.5 transition duration-200"
                    :class="borderClassMap[bit.state]"
                  >
                    <div
                      class="min-w-0 truncate text-xs text-(--el-text-color-secondary)"
                      :title="bit.label"
                    >
                      {{ bit.label }}
                    </div>
                    <div class="ml-2 flex shrink-0 items-center gap-1.5">
                      <span
                        class="inline-block h-2 w-2 rounded-full"
                        :class="dotClassMap[bit.state]"
                      />
                      <span
                        class="text-sm font-semibold tabular-nums leading-tight"
                        :class="textClassMap[bit.state]"
                      >
                        {{ bit.value }}
                      </span>
                    </div>
                  </div>
                </re-col>
              </el-row>
            </section>
          </div>
        </template>
      </el-tab-pane>
    </el-tabs>
  </el-card>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import ReCol from "@/components/ReCol";
import { useDIDO } from "../dido/getDIDOData";
import { useCellAlarm } from "../realtimeAlarm/geCellAlarmData";
import { useOfflineInfo } from "./getOfflineInfoData";
import { useStatusInfo } from "./getStatusInfoData";
import type { BitBlock, BitState } from "./blockTypes";

defineOptions({
  name: "DIDO"
});

/** 各标签页的数据块来源：常规故障（dido）/ 故障汇总（faultsSummary）/ 掉线信息（offlineInfo*）/ 状态信息（statusInfo） */
const { realtimeBlocks } = useDIDO();
const { faultsSummaryBlocks } = useCellAlarm();
const { offlineBlocks } = useOfflineInfo();
const { statusBlocks } = useStatusInfo();

/** 上部标签按钮 */
const TABS = [
  { name: "realtime", label: "常规故障" },
  { name: "faultsSummary", label: "故障汇总" },
  { name: "offline", label: "掉线信息" },
  { name: "statusInfo", label: "状态信息" }
] as const;

const activeTab = ref<(typeof TABS)[number]["name"]>("realtime");

/** 各标签页对应的数据块来源 */
const TAB_BLOCKS: Record<(typeof TABS)[number]["name"], () => BitBlock[]> = {
  realtime: () => realtimeBlocks.value,
  faultsSummary: () => faultsSummaryBlocks.value,
  offline: () => offlineBlocks.value,
  statusInfo: () => statusBlocks.value
};

const tabs = computed(() =>
  TABS.map(tab => ({ ...tab, blocks: TAB_BLOCKS[tab.name]() }))
);

/** 位状态 → 卡片描边配色 */
const borderClassMap: Record<BitState, string> = {
  severe: "border-(--el-color-danger-light-5) hover:border-(--el-color-danger)",
  general:
    "border-(--el-color-warning-light-5) hover:border-(--el-color-warning)",
  slight:
    "border-(--el-color-warning-light-7) hover:border-(--el-color-warning-light-3)",
  normal:
    "border-(--el-color-primary-light-5) hover:border-(--el-color-primary)",
  idle: "border-(--el-border-color-lighter) hover:border-(--el-color-primary-light-5)"
};

/** 位状态 → 状态圆点配色 */
const dotClassMap: Record<BitState, string> = {
  severe: "bg-(--el-color-danger)",
  general: "bg-(--el-color-warning)",
  slight: "bg-(--el-color-warning-light-3)",
  normal: "bg-(--el-color-primary)",
  idle: "bg-(--el-border-color)"
};

/** 位状态 → 状态文字配色 */
const textClassMap: Record<BitState, string> = {
  severe: "text-(--el-color-danger)",
  general: "text-(--el-color-warning)",
  slight: "text-(--el-color-warning-light-3)",
  normal: "text-(--el-color-primary)",
  idle: "text-(--el-text-color-secondary)"
};
</script>
