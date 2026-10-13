import type { ModbusTCPClient } from "../client/clientClass";
import { classes_fieldsMap, build_data } from "../dataPoint/tableGenerate";
import type { ClassType, FUNCTION_CODE } from "../types/dataPoint";
import type { WorkerDataMessage } from "../types/worker";
import {
  parse_raw_data,
  getCellData,
  getPackData,
  getCellAlarmData
} from "../dataPoint/parse";
import { writeLog } from "../logger";
import type {
  ThisClientAlarmSummary,
  ThisClientBMUConfigData
} from "../client/clientClass";
const READ_PARAMS = {
  MAX_READ_NUM: 125,
  READ_INTERVAL: 1000
};
const CellClass = ["cell_vltg", "cell_temp", "cell_soc", "cell_soh"];
const PackClass = ["pack_summary", "dido"];
const CellAlarmClass = ["cell_OV", "cell_UV", "cell_SOCH", "cell_SOCL"];
const TempAlarmClass = [
  "cell_ChrgOT",
  "cell_ChrgUT",
  "cell_DisChrgOT",
  "cell_DisChrgUT"
];
/**
 * 单体告警：一级状态标志位（由 dido「常规故障一级状态」每秒刷新）-> 读取 class。
 * flag 为 0 时不会读取对应 class，因此标志位消失沿需要显式清理发生时间缓存
 */
const CELL_ALARM_CLASS_BY_FLAG: Array<
  [keyof ThisClientAlarmSummary, ClassType]
> = [
  ["cellOV", "cell_OV"],
  ["cellUV", "cell_UV"],
  ["cellChrgOT", "cell_ChrgOT"],
  ["cellChrgUT", "cell_ChrgUT"],
  ["cellDisChrgOT", "cell_DisChrgOT"],
  ["cellDisChrgUT", "cell_DisChrgUT"],
  ["cellSOCH", "cell_SOCH"],
  ["cellSOCL", "cell_SOCL"]
];
/**
 * 告警发生时间缓存：client 实例 -> (告警位标识 -> 首次解析到该告警的毫秒时间戳)。
 * 用 WeakMap 绑定客户端实例：实例被重建（断开/重连会新建实例）后缓存自动失效，不会串数据
 */
const alarmFirstSeenAt = new WeakMap<ModbusTCPClient, Map<string, number>>();
/** 位解析项中与告警时间相关的字段 */
type BitAlarmLike = {
  bit_raw?: number;
  bit_name?: string;
  occurred_at?: number;
};
/** 点表项中承载位解析结果的字段 */
type ItemWithBitsLike = { data_name?: string; data_parsed?: unknown };

/**
 * 标注告警发生时间（在子进程解析完成后立刻调用）：
 * - 首次解析到某个告警位置位时记录当前时间；
 * - 告警持续期间沿用首次时间，不随轮询刷新；
 * - 本轮该 class 已不再置位的记录会被删除，告警消失后再次出现时重新计时。
 * 字段挂在位项上（`occurred_at`），随既有数据下发，无需额外通道
 */
function stampAlarmOccurredAt(
  client: ModbusTCPClient,
  data_class: ClassType,
  payload: unknown,
  time: number
) {
  if (!Array.isArray(payload)) return;
  let firstSeenAt = alarmFirstSeenAt.get(client);
  if (!firstSeenAt) {
    firstSeenAt = new Map<string, number>();
    alarmFirstSeenAt.set(client, firstSeenAt);
  }
  const keyPrefix = `${data_class}|`;
  const seenKeys = new Set<string>();
  for (const item of payload as ItemWithBitsLike[]) {
    if (!Array.isArray(item?.data_parsed)) continue;
    for (const bit of item.data_parsed as BitAlarmLike[]) {
      if (!bit || typeof bit !== "object" || !bit.bit_raw) continue;
      const key = `${keyPrefix}${item.data_name ?? ""}|${bit.bit_name ?? ""}`;
      seenKeys.add(key);
      const occurredAt = firstSeenAt.get(key) ?? time;
      firstSeenAt.set(key, occurredAt);
      bit.occurred_at = occurredAt;
    }
  }
  // 该 class 本轮未再置位的告警：删除记录，保证下次告警重新计时
  for (const key of [...firstSeenAt.keys()]) {
    if (key.startsWith(keyPrefix) && !seenKeys.has(key))
      firstSeenAt.delete(key);
  }
}

/**
 * 清除某 class 的告警发生时间缓存。
 * 单体告警在标志位为 0 时不会被读取，标志位消失后必须显式清理，
 * 否则下次告警复用上一次的发生时间
 */
function clearAlarmOccurredAt(client: ModbusTCPClient, data_class: ClassType) {
  const firstSeenAt = alarmFirstSeenAt.get(client);
  if (!firstSeenAt) return;
  const keyPrefix = `${data_class}|`;
  for (const key of [...firstSeenAt.keys()]) {
    if (key.startsWith(keyPrefix)) firstSeenAt.delete(key);
  }
}
/**
 * 各单体告警 class 上一次观测到的标志位：client -> (class -> flag)。
 * 用于识别"告警已消除"（含重连/worker 重启后的首次观测）
 */
const lastCellAlarmFlag = new WeakMap<
  ModbusTCPClient,
  Map<ClassType, number>
>();

/**
 * 同步已消除的单体告警。
 * 标志位为 0 时 worker 不会读取对应 class，渲染进程拿不到"已消除"的数据，
 * 会一直保留最后一次下发的告警行（表现为告警消失但页面不刷新），
 * 因此标志位由非 0 变为 0 时需显式下发空数据，并清掉发生时间缓存。
 * 空数据与上一次数据不同，渲染进程会据此清空该 class
 */
function syncClearedCellAlarms(client: ModbusTCPClient) {
  let lastFlags = lastCellAlarmFlag.get(client);
  if (!lastFlags) {
    lastFlags = new Map<ClassType, number>();
    lastCellAlarmFlag.set(client, lastFlags);
  }
  for (const [flagKey, cellClass] of CELL_ALARM_CLASS_BY_FLAG) {
    const flag = client.client_data.alarmSummary[flagKey].flag;
    if (flag === 0 && lastFlags.get(cellClass) !== 0) {
      clearAlarmOccurredAt(client, cellClass);
      process.send?.({
        type: "data",
        class: cellClass,
        data: [],
        ip: client.clientProps.host
      });
    }
    lastFlags.set(cellClass, flag);
  }
}
async function repeatRead(
  client: ModbusTCPClient,
  add_start: number,
  add_num_total: number,
  functionCode: FUNCTION_CODE
) {
  let remain_num = add_num_total;
  let remain_start = add_start;
  const res = [];
  while (remain_num > 0) {
    const addNum_read = Math.min(remain_num, READ_PARAMS.MAX_READ_NUM);
    const res_temp =
      functionCode === "04"
        ? await client.client.readInputRegisters(remain_start, addNum_read)
        : await client.client.readHoldingRegisters(remain_start, addNum_read);
    res.push(...res_temp.data);
    remain_num -= READ_PARAMS.MAX_READ_NUM;
    remain_start = remain_start + READ_PARAMS.MAX_READ_NUM;
  }
  return res;
}
export async function readData(
  client: ModbusTCPClient,
  data_class: ClassType,
  bmu_config?: ThisClientBMUConfigData
) {
  const filedsMap = classes_fieldsMap[data_class];
  let addr_num;
  if (CellClass.includes(data_class) && bmu_config) {
    if (data_class == "cell_temp") addr_num = bmu_config.total_temp_num;
    else addr_num = bmu_config.total_cell_num;
  } else if (
    (CellAlarmClass.includes(data_class) ||
      TempAlarmClass.includes(data_class)) &&
    bmu_config
  ) {
    const total = TempAlarmClass.includes(data_class)
      ? bmu_config.total_temp_num
      : bmu_config.total_cell_num;
    addr_num = Math.ceil(total / 8); // 用 ceil，避免总数不是 8 的整数倍时漏读最后一个寄存器
  } else addr_num = filedsMap.addr_num;
  try {
    const read_data = await repeatRead(
      client,
      filedsMap.addr_start,
      addr_num,
      filedsMap.functionCode
    );
    const data_build = build_data(read_data, filedsMap);
    const data_parsed = parse_raw_data(data_build);
    if (CellClass.includes(data_class) && bmu_config) {
      const isTemp = data_class === "cell_temp";
      const cellData = getCellData(bmu_config, data_parsed, isTemp);
      //writeLog("index", parsedData);
      const message: WorkerDataMessage = {
        type: "data",
        class: data_class,
        data: cellData,
        ip: client.clientProps.host
      };
      process.send?.(message);
    } else if (PackClass.includes(data_class) && bmu_config) {
      const packData = getPackData(
        bmu_config,
        data_parsed,
        client.client_data.alarmSummary
      );
      // dido 承载一级/BMU/AFE 告警位：解析完成后标注告警发生时间
      if (data_class === "dido") {
        stampAlarmOccurredAt(client, data_class, packData, Date.now());
        syncClearedCellAlarms(client);
      }
      const message: WorkerDataMessage = {
        type: "data",
        class: data_class,
        data: packData,
        ip: client.clientProps.host
      };
      process.send?.(message);
    }
    // writeLog(data_class, data_parsed);
    else if (
      (CellAlarmClass.includes(data_class) ||
        TempAlarmClass.includes(data_class)) &&
      bmu_config
    ) {
      const isTemp = TempAlarmClass.includes(data_class);
      const cellAlarmData = getCellAlarmData(bmu_config, data_parsed, isTemp);
      // 单体告警位（cell_OV/cell_UV/…）解析完成后标注告警发生时间
      stampAlarmOccurredAt(client, data_class, cellAlarmData, Date.now());
      // writeLog(data_class, cellAlarmData);
      const message: WorkerDataMessage = {
        type: "data",
        class: data_class,
        data: cellAlarmData,
        ip: client.clientProps.host
      };
      process.send?.(message);
    } else {
      const message: WorkerDataMessage = {
        type: "data",
        class: data_class,
        data: data_parsed,
        ip: client.clientProps.host
      };
      process.send?.(message);
    }
  } catch (e) {
    const err = e instanceof Error ? { message: e.message, stack: e.stack } : e;
    writeLog(`${data_class}-error`, err);
    console.error(e);
    client.clientProps.status = "failRead";
  }
}
