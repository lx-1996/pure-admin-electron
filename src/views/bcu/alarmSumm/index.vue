<template>
  <el-card>
    <el-empty
      v-if="!dataAlarmSummary.length"
      description="等待下位机数据…"
      :image-size="80"
    />

    <template v-else>
      <div class="flex flex-col gap-5">
        <section
          v-for="item in dataAlarmSummary"
          :key="item.id ?? item.data_name"
        >
          <div class="mb-2.5 flex items-center gap-2">
            <span class="h-3.5 w-1 rounded-sm bg-(--el-color-primary)" />
            <h5 class="m-0 text-sm font-medium text-(--el-text-color-primary)">
              {{ item.data_name }}
            </h5>
          </div>

          <el-row :gutter="10" class="gap-y-2.5">
            <re-col
              v-for="(bit, bidx) in item.data_parsed || []"
              :key="`${item.data_name}-${bit.reg_idx ?? bidx}-${bidx}`"
              :value="4"
            >
              <div
                class="flex h-full items-center justify-between rounded-md border bg-(--el-bg-color) py-2 px-2.5 transition duration-200"
                :class="borderClassMap[bitState(bit.bit_value, item.data_name)]"
              >
                <div
                  class="min-w-0 truncate text-xs text-(--el-text-color-secondary)"
                  :title="bit.bit_name"
                >
                  {{ bit.bit_name }}
                </div>
                <div class="ml-2 flex shrink-0 items-center gap-1.5">
                  <span
                    class="inline-block h-2 w-2 rounded-full"
                    :class="
                      dotClassMap[bitState(bit.bit_value, item.data_name)]
                    "
                  />
                  <span
                    class="text-sm font-semibold tabular-nums leading-tight"
                    :class="
                      textClassMap[bitState(bit.bit_value, item.data_name)]
                    "
                  >
                    {{ bit.bit_value }}
                  </span>
                </div>
              </div>
            </re-col>
          </el-row>
        </section>
      </div>
    </template>
  </el-card>
</template>

<script setup lang="ts">
import { useDIDO } from "../dido/getDIDOData";
import ReCol from "@/components/ReCol";

defineOptions({
  name: "DIDO"
});

const { dataAlarmSummary } = useDIDO();

/**
 * 位状态：
 * severe=严重/有故障(红) / general=一般(橙) / slight=轻微(浅橙)
 * normal=正常(主题色) / idle=无故障或未触发(灰)
 */
type BitState = "severe" | "general" | "slight" | "normal" | "idle";

/** 按严重等级着色的故障参数（bit_value：无故障/严重/一般/轻微） */
const SEVERITY_ALARM_NAMES = [
  "BMU过压",
  "BMU欠压",
  "BMU过温",
  "BMU欠温",
  "BMU-1号动力接插件过温",
  "BMU-2号动力接插件过温",
  "其他故障",
  "铜排过温"
];

/** 严重等级 → 位状态（无故障不在表内，按 idle 处理） */
const SEVERITY_STATE_MAP: Record<string, BitState> = {
  严重: "severe",
  一般: "general",
  轻微: "slight"
};

function isNormal(val: number | null | undefined | string, data_name: string) {
  switch (data_name) {
    case "硬件状态": {
      return val === "正常";
    }
  }
}

function isAlarm(val: number | null | undefined | string, data_name: string) {
  switch (data_name) {
    case "常规故障一级状态":
    case "单体过压":
    case "单体欠压":
    case "充电单体过温":
    case "充电单体欠温":
    case "放电单体过温":
    case "放电单体欠温":
    case "单体SOC过高":
    case "单体SOC过低": {
      return val === "有故障";
    }
  }
}

function bitState(
  val: number | null | undefined | string,
  data_name: string
): BitState {
  // 按严重等级着色：严重/一般/轻微，无故障走 idle
  if (SEVERITY_ALARM_NAMES.includes(data_name)) {
    return typeof val === "string"
      ? (SEVERITY_STATE_MAP[val] ?? "idle")
      : "idle";
  }
  if (isAlarm(val, data_name)) return "severe";
  if (isNormal(val, data_name)) return "normal";
  return "idle";
}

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

const dotClassMap: Record<BitState, string> = {
  severe: "bg-(--el-color-danger)",
  general: "bg-(--el-color-warning)",
  slight: "bg-(--el-color-warning-light-3)",
  normal: "bg-(--el-color-primary)",
  idle: "bg-(--el-border-color)"
};

const textClassMap: Record<BitState, string> = {
  severe: "text-(--el-color-danger)",
  general: "text-(--el-color-warning)",
  slight: "text-(--el-color-warning-light-3)",
  normal: "text-(--el-color-primary)",
  idle: "text-(--el-text-color-secondary)"
};
</script>
