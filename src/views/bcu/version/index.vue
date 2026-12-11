<template>
  <el-card>
    <el-empty
      v-if="!dataBCUVersion.length || !dataBMUVersion.length"
      description="等待下位机数据…"
      :image-size="80"
    />

    <template v-else>
      <div class="flex flex-col gap-3">
        <section v-if="dataBCUVersion.length">
          <div class="mb-2.5 flex items-center gap-2">
            <span class="h-3.5 w-1 rounded-sm bg-(--el-color-primary)" />
            <h5 class="m-0 text-sm font-medium text-(--el-text-color-primary)">
              BCU版本信息
            </h5>
          </div>
          <el-row :gutter="10" class="gap-y-2.5">
            <re-col
              v-for="(item, index) in dataBCUVersion"
              :key="`s-${item.dataName ?? index}`"
              :value="4"
            >
              <div
                v-if="item.dataName === 'CAN霍尔传感器状态信息'"
                class="h-full rounded-md border border-(--el-border-color-lighter) bg-(--el-bg-color) py-2 px-2.5 transition duration-200 hover:border-(--el-color-primary-light-5) hover:shadow-sm"
              >
                <div
                  class="mb-1 truncate text-xs text-(--el-text-color-secondary)"
                >
                  {{ item.dataName }}
                </div>
                <div class="mt-0.5 flex items-baseline gap-1">
                  <span
                    v-if="item.dataParsed[0].bitRaw == 0"
                    class="text-sm font-semibold tabular-nums leading-tight text-(--el-text-color-primary)"
                  >
                    {{ item.dataParsed[0].bitValue }}
                  </span>
                  <span
                    v-else
                    class="text-sm font-semibold tabular-nums leading-tight text-(--el-text-color-primary)"
                  >
                    {{ item.dataParsed[1].bitValue }}
                  </span>
                </div>
              </div>
              <div
                v-else
                class="h-full rounded-md border border-(--el-border-color-lighter) bg-(--el-bg-color) py-2 px-2.5 transition duration-200 hover:border-(--el-color-primary-light-5) hover:shadow-sm"
              >
                <div
                  class="truncate text-xs text-(--el-text-color-secondary)"
                  :title="item.dataName"
                >
                  {{ item.dataName }}
                </div>
                <div class="mt-0.5 flex items-baseline gap-1">
                  <span
                    class="text-sm font-semibold tabular-nums leading-tight text-(--el-text-color-primary)"
                  >
                    {{ item.dataParsed }}
                  </span>
                </div>
              </div>
            </re-col>
          </el-row>
        </section>

        <section v-if="dataBMUVersion.length" class="flex flex-col gap-3">
          <div class="mb-2.5 flex items-center gap-2">
            <span class="h-3.5 w-1 rounded-sm bg-(--el-color-primary)" />
            <h5 class="m-0 text-sm font-medium text-(--el-text-color-primary)">
              BMU版本信息
            </h5>
          </div>
          <div
            v-for="(item, i) in dataBMUVersion"
            :key="`bmu-${item.dataName ?? i}`"
          >
            <el-row :gutter="10" class="gap-y-2.5">
              <re-col
                v-for="(bit, bidx) in item.dataParsed || []"
                :key="`bit-${item.dataName}-${bit.regIdx ?? bidx}`"
                :value="6"
              >
                <div
                  class="h-full rounded-md border border-(--el-border-color-lighter) bg-(--el-bg-color) py-2 px-2.5 transition duration-200 hover:border-(--el-color-primary-light-5) hover:shadow-sm"
                >
                  <div
                    class="truncate text-xs text-(--el-text-color-secondary)"
                    :title="bit.bitName"
                  >
                    {{ bit.bitName }}
                  </div>
                  <div class="mt-0.5 flex items-baseline gap-1">
                    <span
                      class="truncate text-sm font-semibold tabular-nums leading-tight text-(--el-text-color-primary)"
                    >
                      {{ bit.bitValue }}
                    </span>
                  </div>
                </div>
              </re-col>
            </el-row>
          </div>
        </section>
      </div>
    </template>
  </el-card>
</template>

<script setup lang="ts">
import { useCol } from "./getVersionData";
import ReCol from "@/components/ReCol";

defineOptions({
  name: "Page2"
});

const { dataBCUVersion, dataBMUVersion } = useCol();
</script>
