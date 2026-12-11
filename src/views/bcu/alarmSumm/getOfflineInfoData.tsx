import { computed, ref } from "vue";
import type { Ref } from "vue";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import { useIpcListener } from "@/utils/useIpcListener";
import type { BitBlock, BitCard } from "./blockTypes";

/** 点表项（字段由主进程下发，按需读取） */
type OfflineItem = Record<string, any>;
/** ip -> 该通道的点表项 */
type OfflineAllIps = Map<string, OfflineItem[]>;

/** 掉线/失联点表通道（即 IPC 通道名，按展示顺序） */
const OFFLINE_CHANNELS = [
  "offlineInfoSummary",
  "offlineInfoAfe",
  "offlineInfoCell",
  "offlineInfoTemp"
] as const;

/**
 * 期望渲染的数据块（dataName），顺序与 OFFLINE_CHANNELS 对应。
 * 四张点表均为每轮常读，但首帧前可能还未下发，按静态清单生成数据块可保证结构稳定
 */
const EXPECTED_DATA_NAMES: Record<string, string[]> = {
  offlineInfoSummary: [
    "BMU失联状态",
    "BMU-1号动力接插件温度掉线状态",
    "BMU-2号动力接插件温度掉线状态",
    "电压采集掉线信息一级点表",
    "温度采集掉线信息一级点表"
  ],
  offlineInfoAfe: ["AFE失联状态"],
  offlineInfoCell: ["电压采集掉线信息"],
  offlineInfoTemp: ["温度采集掉线信息"]
};

/** 掉线信息的栅格跨度（24 栅格制）：2 → 每行 12 个卡片 */
const OFFLINE_COL_VALUE = 3;

/** 生成某通道的 IPC 处理器：按 ip 覆盖缓存该通道的下行数据 */
function createOfflineHandler(target: Ref<OfflineAllIps>) {
  /** ip -> 上次数据签名：内容未变化时直接返回，避免 1s 轮询触发整块重渲染 */
  const signatureOfIp = new Map<string, string>();
  return (_event: any, dataFromMain: any) => {
    const { ip, data } = dataFromMain ?? {};
    if (!ip) return;
    const rows = Array.isArray(data) ? data : [];
    const signature = JSON.stringify(rows);
    if (signatureOfIp.get(ip) === signature) return;
    signatureOfIp.set(ip, signature);
    target.value.set(ip, rows);
  };
}

/**
 * 掉线信息：offlineInfoSummary / afe / cell / temp 四个通道（均为每轮常读）。
 * 展示每个传感器的当前状态（正常 / 掉线 / 失联），不做故障过滤
 */
export function useOfflineInfo() {
  const bcuConnectStore = useBcuConnectStoreHook();

  const channelData: Record<string, Ref<OfflineAllIps>> = {};
  for (const channel of OFFLINE_CHANNELS) {
    const target = ref<OfflineAllIps>(new Map());
    channelData[channel] = target;
    useIpcListener(channel, createOfflineHandler(target));
  }

  const offlineBlocks = computed<BitBlock[]>(() => {
    const selectedIp = bcuConnectStore.selectIp;
    // 该 ip 一条掉线数据都没收到：返回空，交给外层渲染「等待下位机数据…」
    const anyData = OFFLINE_CHANNELS.some(channel =>
      channelData[channel].value.has(selectedIp)
    );
    if (!anyData) return [];

    const blocks: BitBlock[] = [];
    for (const channel of OFFLINE_CHANNELS) {
      const items = channelData[channel].value.get(selectedIp) ?? [];
      for (const dataName of EXPECTED_DATA_NAMES[channel]) {
        const item = items.find(row => row?.dataName === dataName);
        const parsed = item?.dataParsed;
        const bits: BitCard[] = [];
        if (Array.isArray(parsed)) {
          parsed.forEach((bit, index) => {
            if (!bit) return;
            // 正常位同样展示：页面需要看到每个传感器的当前状态
            // OFFLINE_STATUS_MAP(正常/掉线)、LOST_STATUS_MAP(失联/正常) 的正常态文案都是"正常"
            const isNormal = bit.bitValue === "正常";
            bits.push({
              key: `${dataName}-${bit.regIdx ?? index}-${index}`,
              label: bit.bitName,
              value: bit.bitValue,
              state: isNormal ? "normal" : "severe"
            });
          });
        }
        blocks.push({
          dataName,
          bits,
          colValue: OFFLINE_COL_VALUE
        });
      }
    }
    return blocks;
  });

  return { offlineBlocks };
}
