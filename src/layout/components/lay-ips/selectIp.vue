<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { CheckboxValueType } from "element-plus";
import { useRoute } from "vue-router";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
defineOptions({
  name: "SelectIp"
});
const route = useRoute();
const bcuConnectStore = useBcuConnectStoreHook();

const checkAll = ref(false);
const indeterminate = ref(false);

const allBcuValues = computed(() =>
  bcuConnectStore.serverOptions.map(item => item.value)
);
const selectedTargets = computed<string[]>({
  get: () => bcuConnectStore.selectedIps,
  set: values => {
    bcuConnectStore.selectedIps = values;
  }
});

const isRemoteParamRoute = computed(() => {
  const path = route.path;
  const name = String(route.name ?? "");
  return (
    path === "/remoteParam" ||
    path.startsWith("/remoteParam/") ||
    path === "/systemParamConfig" ||
    name === "RemoteParam" ||
    name === "systemParamConfig"
  );
});

watch(
  [() => bcuConnectStore.selectedIps, allBcuValues],
  ([selected, options]) => {
    if (selected.length === 0) {
      checkAll.value = false;
      indeterminate.value = false;
    } else if (selected.length === options.length && options.length > 0) {
      checkAll.value = true;
      indeterminate.value = false;
    } else {
      indeterminate.value = true;
    }
  },
  { immediate: true }
);

/**
 * 选项就绪后自动选中第一个：只在还没选过时兜底，不覆盖用户手动选择。
 * 同时清理已不在下拉选项中的遥调目标，避免下设到失效 BCU。
 */
watch(
  () => bcuConnectStore.serverOptions,
  options => {
    const validValues = options.map(item => item.value);
    bcuConnectStore.selectedIps = bcuConnectStore.selectedIps.filter(ip =>
      validValues.includes(ip)
    );
    if (!options.length || bcuConnectStore.selectIp) return;
    bcuConnectStore.selectIp = options[0].value;
  },
  { immediate: true }
);

function handleCheckAll(value: CheckboxValueType) {
  indeterminate.value = false;
  bcuConnectStore.selectedIps = value ? [...allBcuValues.value] : [];
}
</script>

<template>
  <el-select
    v-model="bcuConnectStore.selectIp"
    placeholder="请选择IP"
    class="ip-select"
  >
    <el-option
      v-for="item in bcuConnectStore.serverOptions"
      :key="item.value"
      :label="item.label"
      :value="item.value"
    />
  </el-select>

  <el-select
    v-if="isRemoteParamRoute"
    v-model="selectedTargets"
    multiple
    clearable
    collapse-tags
    placeholder="下设BCU"
    popper-class="bcu-select-header"
    :max-collapse-tags="1"
    style="width: 150px"
    class="ip-multi-select"
  >
    <template #header>
      <el-checkbox
        v-model="checkAll"
        :indeterminate="indeterminate"
        @change="handleCheckAll"
      >
        全选
      </el-checkbox>
    </template>
    <el-option
      v-for="item in bcuConnectStore.serverOptions"
      :key="item.value"
      :label="item.label"
      :value="item.value"
    />
  </el-select>
</template>

<style lang="scss" scoped>
.ip-select {
  --el-select-width: 150px;
}

.ip-multi-select {
  margin-left: 8px;
  vertical-align: middle;
}
</style>

<style lang="scss">
.bcu-select-header {
  .el-checkbox {
    display: flex;
    height: unset;
  }
}
</style>
