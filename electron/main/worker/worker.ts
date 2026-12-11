import { readData, readDataOnce } from "./read/read";
import { ModbusTCPClient } from "./client/clientClass";
import { assertColumnLength, CLASSES_FIELDS_MAP } from "./point/tableGenerate";
import { repeatWrite } from "./write/write";
import type { WorkerInMessage } from "./types/worker";
import type { ConnectResultItem } from "../../shared/ipc";
interface ClientOptions {
  id?: number;
  host: string;
  port: number;
  deviceId: number;
  connectTimeout: number;
  responseTimeout: number;
  maxRetry: number;
  heartBeatInterval: number;
  readInterval: number;
}
const clients: Map<string, ModbusTCPClient> = new Map();
async function initTCPClients(newClients: ClientOptions[]) {
  for (const item of newClients) {
    const client = new ModbusTCPClient(
      item.host,
      item.port,
      item.deviceId,
      item.connectTimeout,
      item.responseTimeout,
      item.maxRetry,
      item.heartBeatInterval,
      item.readInterval
    );
    // 连接成功（含后台重连后成功）时启动数据读取。
    // connect() 只等第一轮尝试、不等重连链，所以不能再用 `await connect(); start()`
    client.onConnected = c => {
      start(c).catch(e =>
        console.error(`${c.clientProps.host}启动读取失败`, e)
      );
    };
    clients.set(item.host, client);
  }
  // 只连接本次请求里的客户端：遍历 clients 全表会把此前已手动断开的实例
  // 也拉进来 connect()，触发 "已断开，取消本次连接" 并产生无意义的重复日志
  const res = await Promise.allSettled(
    newClients.map(async item => {
      const client = clients.get(item.host);
      if (!client) return;
      // connect() 在第一轮尝试后即返回：首轮没连上的 ip 状态仍是 connecting（后台重连中），
      // 不会把其它已连上的 ip 的结果一直拖着不回包
      await client.connect();
      return client.clientProps;
    })
  );
  return res;
}
async function start(modbusTCPClient: ModbusTCPClient) {
  if (modbusTCPClient.clientProps.status !== "connected") {
    return;
  }
  // 已在读取中：心跳失败后重连成功会再次触发 onConnected，
  // 不判断就会同时跑起两个读取循环（数据重复读取、请求量翻倍）
  if (modbusTCPClient.readTimer) return;
  // 连接已建立，标记为「正在正常读取服务端」
  modbusTCPClient.clientProps.status = "goodRead";
  process.send?.({
    type: "event",
    api: "bcuConnStatus",
    args: modbusTCPClient.clientProps
  });
  const readTask = async () => {
    // 允许 connected / goodRead 两种状态继续读取；failRead/disconnected 等则停止
    if (
      modbusTCPClient.clientProps.status !== "connected" &&
      modbusTCPClient.clientProps.status !== "goodRead"
    ) {
      if (modbusTCPClient.readTimer) clearTimeout(modbusTCPClient.readTimer);
      modbusTCPClient.readTimer = null;
      return;
    }
    const bmuConfig = modbusTCPClient.clientData.bmuConfig;
    try {
      await readData(modbusTCPClient, "cellVltg", bmuConfig);
      await readData(modbusTCPClient, "cellTemp", bmuConfig);
      await readData(modbusTCPClient, "cellSoc", bmuConfig);
      await readData(modbusTCPClient, "cellSoh", bmuConfig);
      await readData(modbusTCPClient, "systemSummary");
      await readData(modbusTCPClient, "clusterSummary");
      await readData(modbusTCPClient, "packSummary", bmuConfig);
      await readData(modbusTCPClient, "powerOffData");
      await readData(modbusTCPClient, "dido", bmuConfig);
      if (modbusTCPClient.clientData.alarmSummary.cellOV.flag === 1) {
        await readData(modbusTCPClient, "cellOv", bmuConfig);
      }
      if (modbusTCPClient.clientData.alarmSummary.cellUV.flag === 1) {
        await readData(modbusTCPClient, "cellUv", bmuConfig);
      }
      if (modbusTCPClient.clientData.alarmSummary.cellChrgOT.flag === 1) {
        await readData(modbusTCPClient, "cellChrgOt", bmuConfig);
      }
      if (modbusTCPClient.clientData.alarmSummary.cellChrgUT.flag === 1) {
        await readData(modbusTCPClient, "cellChrgUt", bmuConfig);
      }
      if (modbusTCPClient.clientData.alarmSummary.cellDisChrgOT.flag === 1) {
        await readData(modbusTCPClient, "cellDisChrgOt", bmuConfig);
      }
      if (modbusTCPClient.clientData.alarmSummary.cellDisChrgUT.flag === 1) {
        await readData(modbusTCPClient, "cellDisChrgUt", bmuConfig);
      }
      if (modbusTCPClient.clientData.alarmSummary.cellSOCH.flag === 1) {
        await readData(modbusTCPClient, "cellSoch", bmuConfig);
      }
      if (modbusTCPClient.clientData.alarmSummary.cellSOCL.flag === 1) {
        await readData(modbusTCPClient, "cellSocl", bmuConfig);
      }
      await readData(modbusTCPClient, "allFaults");
      await readData(modbusTCPClient, "allReserveFaults");
      await readData(modbusTCPClient, "faultsSummary");
      await readData(modbusTCPClient, "offlineInfoSummary", bmuConfig);
      // 掉线明细不再依赖一级点表置位：每轮全量读取，正常位也要下发（页面需展示每个传感器状态）
      await readData(modbusTCPClient, "offlineInfoCell", bmuConfig);
      await readData(modbusTCPClient, "offlineInfoTemp", bmuConfig);
      await readData(modbusTCPClient, "offlineInfoAfe", bmuConfig);
      await readData(modbusTCPClient, "statusInfo");
      await readData(modbusTCPClient, "balancePassive", bmuConfig);
      // await readData(modbusTCPClient, "pcsData");
      // await readData(modbusTCPClient, "coolerData");
      // await readData(modbusTCPClient, "dehumidifierData");
      // await readData(modbusTCPClient, "firefightingData");
    } catch (e) {
      console.error(e);
    }
    // 每轮读完按客户端配置的读取周期等待；周期可在「连接管理」里配置
    modbusTCPClient.readTimer = setTimeout(
      readTask,
      modbusTCPClient.clientProps.readInterval
    );
  };
  readTask();
}
/** 汇总本次建连结果（host + 最终状态），供渲染进程提示成功/失败的 ip */
function collectConnectResult(list: ClientOptions[]): ConnectResultItem[] {
  return list.map(item => ({
    host: item.host,
    status: clients.get(item.host)?.clientProps.status ?? "notConnected"
  }));
}
async function messageHandler(message: WorkerInMessage) {
  switch (message.api) {
    // 两个通道语义一致：重建（内部会先断开旧的）这批连接，并回传每个服务器的最终状态
    case "connectAll":
    case "connectAllInputIps": {
      if (!Array.isArray(message.payload) || message.payload.length === 0) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: "没有需要连接的服务器（请先添加BCU）"
        });
        break;
      }
      try {
        const newClients: ClientOptions[] = [];
        for (const item of message.payload) {
          const exist = clients.get(item.host);
          if (exist) {
            const { status } = exist.clientProps;
            // 连接中/已连接/读取中：保留现有连接，不重复建连
            if (
              status === "connecting" ||
              status === "connected" ||
              status === "goodRead"
            ) {
              // 连接保留时读取周期可就地更新（其余连接参数需重连才生效）
              if (item.readInterval) {
                exist.clientProps.readInterval = item.readInterval;
              }
              continue;
            }
            // 已断开/读取失败/达到最大重连：这些实例的 status 已无法回到可连接态
            // （connect() 会被 "disconnected" 守卫直接拒绝），必须先关闭并移出表，
            // 下面用配置重建一个全新实例，否则表现为"点连接没反应"
            await exist.disConnect();
            clients.delete(item.host);
          }
          newClients.push(item);
        }
        await initTCPClients(newClients);
        process.send!({
          type: "task",
          requestId: message.requestId,
          // 按请求里的全部 host 回传结果，已连接被 continue 跳过的那部分也要有状态
          result: collectConnectResult(message.payload)
        });
      } catch (e) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: (e as Error).message
        });
      }
      break;
    }
    case "disconnectAll": {
      if (!Array.isArray(message.payload) || message.payload.length === 0) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: "没有需要断开的服务器（请先添加BCU）"
        });
        break;
      }
      try {
        const keys = new Set(message.payload.map(item => item.host));
        const clientsDisconnect = new Map(
          [...clients].filter(([k]) => keys.has(k))
        );
        await Promise.all(
          [...clientsDisconnect.values()].map(c => c.disConnect())
        );
        const count = clientsDisconnect.size;
        process.send!({
          type: "task",
          requestId: message.requestId,
          result: { disconnected: count }
        });
      } catch (e) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: (e as Error).message
        });
      }
      break;
    }
    case "readClassOnce": {
      const { host, classType } = message.payload;
      const client = clients.get(host);
      if (!client) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: `${host} 未连接，无法读取数据`
        });
        break;
      }
      if (!CLASSES_FIELDS_MAP[classType]) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: `未知参数类：${classType}`
        });
        break;
      }
      try {
        const data = await readDataOnce(client, classType);
        process.send!({
          type: "task",
          requestId: message.requestId,
          result: { host, classType, data }
        });
      } catch (e) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: (e as Error).message
        });
      }
      break;
    }
    case "writeRegistersByClass": {
      const { host, classType, values } = message.payload;
      const client = clients.get(host);
      if (!client) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: `${host} 未连接，无法下设参数`
        });
        break;
      }
      const status = client.clientProps.status;
      if (status !== "connected" && status !== "goodRead") {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: `${host} 当前状态为 ${status}，无法下设参数`
        });
        break;
      }
      const fields = CLASSES_FIELDS_MAP[classType];
      if (!fields) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: `未知参数类：${classType}`
        });
        break;
      }
      if (fields.functionCode !== "03") {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: `${classType} 不是遥调参数类，禁止写入`
        });
        break;
      }
      if (values.length !== fields.addrNum) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: `寄存器数量不符：期望 ${fields.addrNum}，实际 ${values.length}`
        });
        break;
      }
      try {
        const props = fields.dataProps;
        for (let i = 0; i < values.length; i++) {
          const name = props.dataName?.[i] ?? `寄存器${i + 1}`;
          const min = props.dataMin?.[i] ?? fields.dataMin;
          const max = props.dataMax?.[i] ?? fields.dataMax;
          if (min !== undefined && values[i] < min) {
            throw new Error(`${name} 原始值 ${values[i]} 小于最小值 ${min}`);
          }
          if (max !== undefined && values[i] > max) {
            throw new Error(`${name} 原始值 ${values[i]} 大于最大值 ${max}`);
          }
        }
        await repeatWrite(client, fields.addrStart, values);
        process.send!({
          type: "task",
          requestId: message.requestId,
          result: { host, classType, length: values.length }
        });
      } catch (e) {
        process.send!({
          type: "task",
          requestId: message.requestId,
          error: (e as Error).message
        });
      }
      break;
    }
    default:
      // 类型上已穷尽所有 api，此处仅为运行时兜底
      console.warn("未知消息api:", (message as { api?: unknown }).api);
      break;
  }
}
// 点表完整性校验：列错位/寄存器数不符时直接终止，避免产出错位数据
assertColumnLength();
process.on("message", raw => {
  // `process.on("message")` 的形参只有 Serializable，边界处收窄到 WorkerInMessage
  // 单条消息处理失败不能杀死 worker，否则所有已建立的 Modbus 连接会一起断开
  Promise.resolve(messageHandler(raw as WorkerInMessage)).catch(e => {
    console.error("worker 处理消息失败:", e);
  });
});
