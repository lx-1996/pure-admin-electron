import { computed, ref } from "vue";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import { useIpcListener } from "@/utils/useIpcListener";

/** 被动均衡点表通道（worker 每轮常读） */
const BALANCE_CHANNEL = "balancePassive";
/** 点表项（字段由主进程下发） */
type BalanceItem = Record<string, any>;
/** ip -> 该通道的点表项 */
type BalanceAllIps = Map<string, BalanceItem[]>;

/** 均衡中的电芯位项：dataParsed 与单体电压一致，由主进程附加了 BMU/AFE/电芯索引 */
type BalanceBit = {
  bitValue: string | number | null;
  bmuIndex?: number;
  afeIndex?: number;
  sensorIndexInAFE?: number;
  sensorIndex?: string;
};

/**
 * 单体被动均衡状态。
 * 只在单体电压页使用：挂载即订阅 balancePassive，切走（组件卸载）自动注销。
 * @param enabled 是否订阅，非电压页传 false，避免无谓的通道监听
 */
export function useBalanceState(enabled = true) {
  const bcuConnectStore = useBcuConnectStoreHook();

  const dataAllIps = ref<BalanceAllIps>(new Map());
  /** ip -> 上次数据签名：内容未变化时直接返回，避免 1s 轮询触发整表重渲染 */
  const signatureOfIp = new Map<string, string>();

  if (enabled) {
    useIpcListener(BALANCE_CHANNEL, (_event: any, dataFromMain: any) => {
      const { ip, data } = dataFromMain ?? {};
      if (!ip) return;
      const rows = Array.isArray(data) ? data : [];
      const signature = JSON.stringify(rows);
      if (signatureOfIp.get(ip) === signature) return;
      signatureOfIp.set(ip, signature);
      dataAllIps.value.set(ip, rows);
    });
  }

  /** 当前选中 ip 处于均衡状态的电芯集合：key = `BMU-AFE-AFE内电芯序号` */
  const balancingCells = computed<Set<string>>(() => {
    const items = dataAllIps.value.get(bcuConnectStore.selectIp) ?? [];
    const parsed: BalanceBit[] | undefined = items[0]?.dataParsed;
    const cells = new Set<string>();
    if (!Array.isArray(parsed)) return cells;
    for (const bit of parsed) {
      // 位值为 1 即该电芯正在被动均衡
      if (bit?.bitValue !== 1 && bit?.bitValue !== "1") continue;
      if (bit.bmuIndex === undefined || bit.afeIndex === undefined) continue;
      cells.add(bit.sensorIndex);
    }
    return cells;
  });

  /**
   * 单体电压表格的某个格子是否正在均衡。
   * 行 = `BMU-AFE`（bmuAFEIndex），列 = 该 AFE 内的第几个电芯（列下标从 0 开始）
   */
  function isBalancingCell(rowKey: string, columnProp?: string) {
    const sensorIndexInAFE = Number(columnProp);
    // 首列「BMU-AFE」的 prop 不是数字，Number 结果为 NaN，直接不算均衡位
    if (!rowKey || !Number.isFinite(sensorIndexInAFE)) return false;
    return balancingCells.value.has(`${rowKey}-${sensorIndexInAFE + 1}`);
  }

  return { balancingCells, isBalancingCell };
}
