<script setup lang="ts">
import { ref, toRaw } from "vue";
import { ipRules } from "./rule";
import type { FormInstance } from "element-plus";
import { message } from "@/utils/message";
import type {
  ConnectAllReq,
  ConnectResultItem,
  ModbusTCPClientProps
} from "../../../../electron/shared/ipc"; // 或相对路径
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import type { AdaptiveConfig } from "@pureadmin/table";
defineOptions({
  name: "setIPsForm"
});
export interface FormProps {
  formIps: {
    ipStart: string;
    ipNums: number;
    port: number;
    deviceId: number;
    connectTimeout: number;
    responseTimeout: number;
    maxRetry: number;
    heartBeatInterval: number;
    readInterval: number;
  };
}
const bcuConnectStore = useBcuConnectStoreHook();
const props = defineProps<FormProps>();
const newFormIp = ref({ ...props.formIps });
const ruleFormRef = ref<FormInstance>();
/** 与 store 的判据保持一致：connected / goodRead 视为连接成功 */
function isConnected(item: ConnectResultItem) {
  return item.status === "connected" || item.status === "goodRead";
}
/** 回包时还是 connecting：说明该 ip 首轮没连上、正在后台重连，需要继续等 */
function isConnecting(item: ConnectResultItem) {
  return item.status === "connecting";
}
/** Electron invoke 的报错带 "Error invoking remote method 'xxx': " 前缀，提示前去掉 */
function errorText(e: unknown) {
  return (e as Error).message.replace(
    /^Error invoking remote method '[^']+':\s*(Error:\s*)?/,
    ""
  );
}
/**
 * 提示本次建连结果：成功 / 仍在重连中 / 失败，三类分别计数。
 * worker 的 connectAll 只等每个 ip 的"第一轮尝试"：一直重连中的 ip 不会再拖住回包，
 * 所以这里拿到的是即时快照，connecting 的要明确告诉用户"请等待"
 */
function notifyConnectResult(data?: ConnectResultItem[]) {
  if (!data || data.length === 0) {
    message("没有可连接的目标", { type: "warning" });
    return;
  }
  const connected = data.filter(isConnected).length;
  const connecting = data.filter(isConnecting).length;
  const failed = data.length - connected - connecting;
  const tips: string[] = [];
  if (connected > 0) tips.push(`已连接成功 ${connected} 个`);
  if (connecting > 0) tips.push(`${connecting} 个正在连接中，请等待`);
  if (failed > 0) tips.push(`未连接 ${failed} 个`);
  if (tips.length === 0) return;
  message(tips.join("，"), {
    type: connecting > 0 || failed > 0 ? "warning" : "success",
    // 有还在重连的 ip 时多停留一会儿，避免没看清就消失
    duration: connecting > 0 ? 4000 : 3000
  });
}
async function connectAllInputIps(formEl: FormInstance | undefined) {
  if (!formEl) return;
  try {
    const valid = await formEl.validate().catch(() => false);
    if (!valid) {
      message("提交失败");
      return;
    }
    const {
      ipStart,
      ipNums,
      port,
      deviceId,
      connectTimeout,
      responseTimeout,
      maxRetry,
      heartBeatInterval,
      readInterval
    } = newFormIp.value;
    // 起始 ip 在渲染进程展开成列表，payload 结构与 connectAll 保持一致（数组 + host 字段）
    const parts = ipStart.split(".");
    const prefix = parts.slice(0, 3).join("."); // "192.168.1"
    const last = Number(parts[3]); // 10
    if (last + ipNums - 1 > 255) {
      message(`从 ${ipStart} 起算最多可展开 ${256 - last} 个 ip`, {
        type: "warning"
      });
      return;
    }
    const payload = Array.from({ length: ipNums }, (_, index) => ({
      host: `${prefix}.${last + index}`,
      port,
      deviceId,
      connectTimeout,
      responseTimeout,
      maxRetry,
      heartBeatInterval,
      readInterval
    }));
    for (const item of payload) {
      if (bcuConnectStore.serversHostArray.includes(item.host)) {
        message(`已存在${item.host},请重新添加`);
        return;
      }
    }
    const req: ConnectAllReq = {
      payload,
      requestId: Math.random().toString(36).slice(2) + Date.now()
    };
    const res = await window.ipcRenderer.invoke("connectAllInputIps", req);
    if (!res.success) {
      message(`失败：${res.error}`, { type: "error" });
      return;
    }
    // 把本次请求的 ip 同步进 store：后台该 ip 可能早已连上（如页面刷新后重加），
    // 此时 worker 会跳过重建、不再下发 bcuConnStatus 事件；若只依赖事件来填 store，
    // 连接管理表格与数据页会一直空白。这里用回包里的真实状态直接落库。
    const statusByHost = new Map((res.data ?? []).map(d => [d.host, d.status]));
    for (const item of payload) {
      bcuConnectStore.addServer({
        ...item,
        reconnectTimes: 0,
        heartBeat: 0,
        status: statusByHost.get(item.host) ?? "connecting"
      });
    }
    // 刷新后重加时 selectIp 已被清空，顺手选中本次第一个 ip，让数据页直接有内容
    if (!bcuConnectStore.selectIp && payload.length > 0) {
      bcuConnectStore.selectIp = payload[0].host;
    }
    // worker 回传每个服务器的即时状态，据此提示成功/连接中/失败的 ip
    notifyConnectResult(res.data);
  } catch (e) {
    message(`操作失败：${errorText(e)}`, { type: "error" });
  }
}
async function connectAllIps() {
  try {
    if (bcuConnectStore.serversArr.length === 0) {
      message("请先添加BCU", { type: "warning" });
      return;
    }
    // serversArr 里是 Pinia 的响应式代理对象，直接丢给 ipcRenderer 会在结构化克隆时
    // 报 "An object could not be cloned."，必须转成普通对象
    const payload = bcuConnectStore.serversArr.map(item => ({
      host: item.host,
      port: item.port,
      deviceId: item.deviceId,
      connectTimeout: item.connectTimeout,
      responseTimeout: item.responseTimeout,
      maxRetry: item.maxRetry,
      heartBeatInterval: item.heartBeatInterval,
      readInterval: item.readInterval
    }));
    const req: ConnectAllReq = {
      payload,
      requestId: Math.random().toString(36).slice(2) + Date.now()
    };
    // 按钮文案与本分支使用同一个判据，避免"显示断开、实际却是连接"
    // 有任意一个处于已连接/读取中 -> 断开所有；否则（存在未连接的）-> 连接所有
    if (bcuConnectStore.canDisconnectAll()) {
      const res = await window.ipcRenderer.invoke("disconnectAll", req);
      if (!res.success) {
        message(`失败：${res.error}`, { type: "error" });
        return;
      }
      const count = res.data?.disconnected;
      message(
        count === undefined ? "断开指令已下发" : `已断开 ${count} 个连接`,
        { type: "success" }
      );
    } else {
      const res = await window.ipcRenderer.invoke("connectAll", req);
      if (!res.success) {
        message(`失败：${res.error}`, { type: "error" });
        return;
      }
      notifyConnectResult(res.data);
    }
  } catch (e) {
    // 以前这里只 console.log，worker 未启动/已退出等失败在界面上完全看不到
    message(`操作失败：${errorText(e)}`, { type: "error" });
  }
}
async function operationForIp(row: ModbusTCPClientProps) {
  const payload = [toRaw(row)];
  const req: ConnectAllReq = {
    payload,
    requestId: Math.random().toString(36).slice(2) + Date.now()
  };
  if (bcuConnectStore.canDisconnect(row.host)) {
    const res = await window.ipcRenderer.invoke("disconnectAll", req);
    if (!res.success) {
      message(`失败：${res.error}`, { type: "error" });
      return;
    }
    const count = res.data?.disconnected;
    message(count === undefined ? "断开指令已下发" : `已断开 ${count} 个连接`, {
      type: "success"
    });
  } else {
    const res = await window.ipcRenderer.invoke("connectAll", req);
    if (!res.success) {
      message(`失败：${res.error}`, { type: "error" });
      return;
    }
    notifyConnectResult(res.data);
  }
}
function operationText(row: ModbusTCPClientProps) {
  if (bcuConnectStore.canDisconnect(row.host)) {
    return "断开";
  } else {
    return "连接";
  }
}
/**
 * 数据源是 serversArrMaped，字段来自 worker 上报的 ModbusTCPClientProps：
 * host（不是 ip）、status（已被 statusMap 转成中文）
 */
const columns = [
  {
    label: "IP",
    prop: "host"
  },
  {
    label: "操作",
    fixed: "right",
    width: 90,
    slot: "operation"
  },
  {
    label: "状态",
    prop: "status"
  }
];
/** 撑满内容区自适应高度相关配置 */
const adaptiveConfig: AdaptiveConfig = {
  /** 表格距离页面底部的偏移量，默认值为 `96` */
  offsetBottom: 30
  /** 是否固定表头，默认值为 `true`（如果不想固定表头，fixHeader设置为false并且表格要设置table-layout="auto"） */
  // fixHeader: true
  /** 页面 `resize` 时的防抖时间，默认值为 `60` ms */
  // timeout: 60
  /** 表头的 `z-index`，默认值为 `100` */
  // zIndex: 100
};
</script>

<template>
  <div>
    <el-form
      ref="ruleFormRef"
      :model="newFormIp"
      :rules="ipRules"
      label-position="left"
      label-width="140px"
    >
      <el-form-item prop="ipStart" label="起始ip">
        <el-input v-model="newFormIp.ipStart" clearable placeholder="起始ip" />
      </el-form-item>
      <el-form-item prop="ipNums" label="ip数量">
        <el-input
          v-model.number="newFormIp.ipNums"
          clearable
          placeholder="ip数量"
        />
      </el-form-item>
      <el-form-item prop="port" label="server端口">
        <el-input
          v-model.number="newFormIp.port"
          clearable
          placeholder="server端口"
        />
      </el-form-item>
      <el-form-item prop="deviceId" label="设备ID">
        <el-input
          v-model.number="newFormIp.deviceId"
          clearable
          placeholder="设备ID"
        />
      </el-form-item>
      <el-form-item prop="connectTimeout" label="连接超时时间 (ms)">
        <el-input
          v-model.number="newFormIp.connectTimeout"
          clearable
          placeholder="连接超时时间"
        />
      </el-form-item>
      <el-form-item prop="responseTimeout" label="响应超时时间 (ms)">
        <el-input
          v-model.number="newFormIp.responseTimeout"
          clearable
          placeholder="响应超时时间"
        />
      </el-form-item>
      <el-form-item prop="maxRetry" label="最大重连次数">
        <el-input
          v-model.number="newFormIp.maxRetry"
          clearable
          placeholder="最大重连次数"
        />
      </el-form-item>
      <el-form-item prop="heartBeatInterval" label="心跳间隔 (ms)">
        <el-input
          v-model.number="newFormIp.heartBeatInterval"
          clearable
          placeholder="心跳间隔"
        />
      </el-form-item>
      <el-form-item prop="readInterval" label="读取周期 (ms)">
        <el-input
          v-model.number="newFormIp.readInterval"
          clearable
          placeholder="读取周期"
        />
      </el-form-item>
      <!-- 该行没有 label，label-width 置 0 让按钮占满抽屉宽度 -->
      <el-form-item label-width="0px" class="ips-actions">
        <div class="ips-actions__inner">
          <el-button type="primary" @click="connectAllInputIps(ruleFormRef)">
            添加BCU
          </el-button>
          <el-button type="primary" @click="connectAllIps()">
            {{ bcuConnectStore.canDisconnectAll() ? "断开所有" : "连接所有" }}
          </el-button>
        </div>
      </el-form-item>
    </el-form>
    <pure-table
      :data="bcuConnectStore.serversArrMaped"
      :columns="columns"
      row-key="host"
      align-whole="center"
      :header-cell-style="{
        background: 'var(--el-fill-color-light)',
        color: 'var(--el-text-color-primary)'
      }"
      adaptive
      :adaptive-config="adaptiveConfig"
    >
      <template #operation="{ row }">
        <el-button @click="operationForIp(row)">{{
          operationText(row)
        }}</el-button>
      </template>
    </pure-table>
  </div>
</template>

<style scoped lang="scss">
/* Element Plus 的 .el-form-item__content 默认 flex-wrap: wrap，
   抽屉随窗口变窄时两个按钮会被折到第二行，这里禁止换行 */
.ips-actions :deep(.el-form-item__content) {
  flex-wrap: nowrap;
}

/* 两个按钮等分整行宽度：空间不足时一起收缩，而不是换行 */
.ips-actions__inner {
  display: flex;
  flex-wrap: nowrap;
  gap: 8px;
  align-items: center;
  width: 100%;
}

.ips-actions__inner .el-button {
  flex: 1;
  min-width: 0;
  margin-left: 0;
}

/* 极窄时宁可省略号，也不让文字撑破按钮 */
.ips-actions__inner :deep(.el-button > span) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
