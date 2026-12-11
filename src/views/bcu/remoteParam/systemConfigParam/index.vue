<script setup lang="ts">
import { useSystemConfig } from "./useSystemConfig";

const {
  activeTab,
  tabs,
  columns,
  rowsByClass,
  reading,
  writing,
  canWrite,
  readActive,
  writeActive,
  onTabChange
} = useSystemConfig();

const handleRead = () => readActive(true);
</script>

<template>
  <div class="app-container">
    <div class="mb-4 flex items-center gap-2">
      <el-button
        class="w-24"
        type="primary"
        :loading="reading[activeTab]"
        @click="handleRead"
      >
        读取参数
      </el-button>
      <el-button
        class="w-24"
        type="primary"
        :disabled="!canWrite"
        :loading="writing[activeTab]"
        @click="writeActive"
      >
        下设参数
      </el-button>
    </div>

    <el-tabs v-model="activeTab" @tab-change="onTabChange">
      <el-tab-pane
        v-for="tab in tabs"
        :key="tab.name"
        :label="tab.label"
        :name="tab.name"
      >
        <pure-table
          border
          adaptive
          alignWhole="center"
          row-key="key"
          :data="rowsByClass[tab.name]"
          :columns="columns"
        />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>
