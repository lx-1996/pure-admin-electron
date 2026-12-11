import type {
  ModbusTCPClient,
  ThisClientAlarmSummary
} from "../client/clientClass";
import type { ClassType } from "../types/dataPoint";

/**
 * 单体告警：一级状态标志位（由 dido「常规故障一级状态」每秒刷新）-> 读取 class。
 * flag 为 0 时不会读取对应 class，因此标志位消失沿需要显式清理发生时间缓存。
 * 掉线明细（offlineInfoCell / offlineInfoTemp）为常读点表，不在该表内
 */
const CELL_ALARM_CLASS_BY_FLAG: Array<
  [keyof ThisClientAlarmSummary, ClassType]
> = [
  ["cellOV", "cellOv"],
  ["cellUV", "cellUv"],
  ["cellChrgOT", "cellChrgOt"],
  ["cellChrgUT", "cellChrgUt"],
  ["cellDisChrgOT", "cellDisChrgOt"],
  ["cellDisChrgUT", "cellDisChrgUt"],
  ["cellSOCH", "cellSoch"],
  ["cellSOCL", "cellSocl"]
];
/**
 * 告警发生时间缓存：client 实例 -> (告警位标识 -> 首次解析到该告警的毫秒时间戳)。
 * 用 WeakMap 绑定客户端实例：实例被重建（断开/重连会新建实例）后缓存自动失效，不会串数据
 */
const alarmFirstSeenAt = new WeakMap<ModbusTCPClient, Map<string, number>>();
/** 位解析项中与告警时间相关的字段 */
type BitAlarmLike = {
  bitRaw?: number;
  bitName?: string;
  occurredAt?: number;
};
/** 点表项中承载位解析结果的字段 */
type ItemWithBitsLike = { dataName?: string; dataParsed?: unknown };

/**
 * 标注告警发生时间（在子进程解析完成后立刻调用）：
 * - 首次解析到某个告警位置位时记录当前时间；
 * - 告警持续期间沿用首次时间，不随轮询刷新；
 * - 本轮该 class 已不再置位的记录会被删除，告警消失后再次出现时重新计时。
 * 字段挂在位项上（`occurredAt`），随既有数据下发，无需额外通道
 */
export function stampAlarmOccurredAt(
  client: ModbusTCPClient,
  dataClass: ClassType,
  payload: unknown,
  time: number
) {
  if (!Array.isArray(payload)) return;
  let firstSeenAt = alarmFirstSeenAt.get(client);
  if (!firstSeenAt) {
    firstSeenAt = new Map<string, number>();
    alarmFirstSeenAt.set(client, firstSeenAt);
  }
  const keyPrefix = `${dataClass}|`;
  const seenKeys = new Set<string>();
  for (const item of payload as ItemWithBitsLike[]) {
    if (!Array.isArray(item?.dataParsed)) continue;
    for (const bit of item.dataParsed as BitAlarmLike[]) {
      if (!bit || typeof bit !== "object" || !bit.bitRaw) continue;
      const key = `${keyPrefix}${item.dataName ?? ""}|${bit.bitName ?? ""}`;
      seenKeys.add(key);
      const occurredAt = firstSeenAt.get(key) ?? time;
      firstSeenAt.set(key, occurredAt);
      bit.occurredAt = occurredAt;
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
function clearAlarmOccurredAt(client: ModbusTCPClient, dataClass: ClassType) {
  const firstSeenAt = alarmFirstSeenAt.get(client);
  if (!firstSeenAt) return;
  const keyPrefix = `${dataClass}|`;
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
export function syncClearedCellAlarms(client: ModbusTCPClient) {
  let lastFlags = lastCellAlarmFlag.get(client);
  if (!lastFlags) {
    lastFlags = new Map<ClassType, number>();
    lastCellAlarmFlag.set(client, lastFlags);
  }
  for (const [flagKey, cellClass] of CELL_ALARM_CLASS_BY_FLAG) {
    const flag = client.clientData.alarmSummary[flagKey].flag;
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
