import { computed, ref } from "vue";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import { useIpcListener } from "@/utils/useIpcListener";
import type { BitBlock, BitCard, BitState } from "./blockTypes";

/** 点表项（字段由主进程下发，按需读取） */
type StatusItem = Record<string, any>;
/** ip -> 该通道的点表项 */
type StatusAllIps = Map<string, StatusItem[]>;

/** 状态信息通道（即 IPC 通道名） */
const STATUS_CHANNEL = "statusInfo";

/** 预留分区：无实际点位，过滤掉不展示 */
const RESERVED_DATA_NAME = "预留";

/** 温度信息分区的 dataName（该分区需把「信号名称 + 温度值」配对展示） */
const TEMP_DATA_NAME = "温度信息";

/** 状态信息各分区的栅格跨度（24 栅格制）：4 → 每行 6 个卡片 */
const STATUS_COL_VALUE = 4;

/** 位名称 → RT 通道序号（通道内为「信号名称 + 温度值」两两成对） */
const RT_NAME_RE = /^RT(\d+)-信号名称$/;
const RT_VALUE_RE = /^RT(\d+)-温度值$/;

/** 温度值展示：非数值（未采集到）用占位符 */
function tempValue(raw: unknown): string {
  const num = typeof raw === "number" ? raw : Number(raw);
  return raw === null || raw === "" || Number.isNaN(num)
    ? "--"
    : `${num.toFixed(1)}℃`;
}

/**
 * 温度信息位项 → 卡片：按 RT 通道把「信号名称」与「温度值」配对。
 * 空配置通道与其余温度信号一样正常展示（标签即「空配置」），
 * 仅映射缺失时用 RT 序号兜底，避免整块「温度信息」被过滤掉
 */
function toTempCards(parsed: StatusItem[]): BitCard[] {
  const nameOfRt = new Map<string, string>();
  const valueOfRt = new Map<string, unknown>();
  for (const bit of parsed) {
    const bitName = String(bit?.bitName ?? "");
    const nameIndex = RT_NAME_RE.exec(bitName)?.[1];
    if (nameIndex) nameOfRt.set(nameIndex, String(bit.bitValue ?? ""));
    const valueIndex = RT_VALUE_RE.exec(bitName)?.[1];
    if (valueIndex) valueOfRt.set(valueIndex, bit.bitValue);
  }

  /** RT 序号并集：只有温度值、没有信号名称时也要展示该通道 */
  const rtIndexes = [
    ...new Set([...nameOfRt.keys(), ...valueOfRt.keys()])
  ].sort((a, b) => Number(a) - Number(b));

  return rtIndexes.map(index => {
    const value = tempValue(valueOfRt.get(index));
    const state: BitState = value === "--" ? "idle" : "normal";
    return {
      key: `RT${index}`,
      // 空配置与其他温度信号同样直接显示映射名称
      label: nameOfRt.get(index) || `RT${index}`,
      value,
      state
    };
  });
}

/** 普通位项（DI / DO 等 0-1 位）→ 卡片：置位高亮，未置位置灰 */
function toBitCards(parsed: StatusItem[]): BitCard[] {
  return parsed.reduce<BitCard[]>((cards, bit, index) => {
    if (bit?.bitName === undefined) return cards;
    const active = bit.bitValue === 1 || bit.bitValue === "1";
    cards.push({
      key: `${bit.bitName}-${bit.regIdx ?? index}-${index}`,
      label: String(bit.bitName),
      value: String(bit.bitValue ?? "-"),
      state: active ? "normal" : "idle"
    });
    return cards;
  }, []);
}

/**
 * 状态信息：statusInfo 通道（每轮常读）。
 * 按 dataName 分区展示（预留分区过滤掉）：DI/DO 状态为 0-1 位卡片，
 * 温度信息把 RT 通道的「信号名称 + 温度值」配对成温度卡片
 */
export function useStatusInfo() {
  const bcuConnectStore = useBcuConnectStoreHook();

  const dataStatusAllIps = ref<StatusAllIps>(new Map());
  /** ip -> 上次数据签名：内容未变化时直接返回，避免 1s 轮询触发整块重渲染 */
  const signatureOfIp = new Map<string, string>();

  useIpcListener(STATUS_CHANNEL, (_event: any, dataFromMain: any) => {
    const { ip, data } = dataFromMain ?? {};
    if (!ip) return;
    const rows = Array.isArray(data) ? data : [];
    const signature = JSON.stringify(rows);
    if (signatureOfIp.get(ip) === signature) return;
    signatureOfIp.set(ip, signature);
    dataStatusAllIps.value.set(ip, rows);
  });

  const statusBlocks = computed<BitBlock[]>(() => {
    const items = dataStatusAllIps.value.get(bcuConnectStore.selectIp) ?? [];

    const blocks: BitBlock[] = [];
    for (const item of items) {
      const parsed = item?.dataParsed;
      if (!Array.isArray(parsed)) continue;
      const dataName: string = item.dataName;
      if (!dataName || dataName === RESERVED_DATA_NAME) continue;

      const bits =
        dataName === TEMP_DATA_NAME ? toTempCards(parsed) : toBitCards(parsed);
      if (!bits.length) continue;
      blocks.push({ dataName, bits, colValue: STATUS_COL_VALUE });
    }
    return blocks;
  });

  return { statusBlocks };
}
