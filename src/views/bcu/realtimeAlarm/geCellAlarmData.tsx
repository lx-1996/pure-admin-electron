import { computed, ref } from "vue";
import type { Ref } from "vue";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import { useIpcListener } from "@/utils/useIpcListener";

/** 单体告警数据：主进程按 ip 下发，单个 ip 对应一组点表数据 */
type CellAlarmData = Array<Record<string, any>>;
/** ip -> 该通道告警数据 */
type CellAlarmAllIps = Map<string, CellAlarmData>;

/** 8 个单体告警通道（与主进程 data_class 一致） */
const CELL_ALARM_CHANNELS = [
  "cell_OV",
  "cell_UV",
  "cell_ChrgOT",
  "cell_ChrgUT",
  "cell_DisChrgOT",
  "cell_DisChrgUT",
  "cell_SOCH",
  "cell_SOCL"
] as const;

/** 生成某单体告警通道的 IPC 处理器：按 ip 覆盖缓存该通道的下行数据 */
function createAlarmHandler(target: Ref<CellAlarmAllIps>) {
  /** ip -> 上次数据签名：内容未变化时直接返回，避免 1s 轮询触发整表重渲染 */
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

export function useCellAlarm() {
  const bcuConnectStore = useBcuConnectStoreHook();

  // 8 个单体告警：过压/欠压、充电过温/欠温、放电过温/欠温、SOC 过高/过低
  const dataCellOVAllIps = ref<CellAlarmAllIps>(new Map());
  const dataCellUVAllIps = ref<CellAlarmAllIps>(new Map());
  const dataCellChrgOTAllIps = ref<CellAlarmAllIps>(new Map());
  const dataCellChrgUTAllIps = ref<CellAlarmAllIps>(new Map());
  const dataCellDisChrgOTAllIps = ref<CellAlarmAllIps>(new Map());
  const dataCellDisChrgUTAllIps = ref<CellAlarmAllIps>(new Map());
  const dataCellSOCHAllIps = ref<CellAlarmAllIps>(new Map());
  const dataCellSOCLAllIps = ref<CellAlarmAllIps>(new Map());

  /** 取当前选中 ip 的告警数据 */
  const selectedIpOf = (target: Ref<CellAlarmAllIps>) =>
    computed<CellAlarmData>(
      () => target.value.get(bcuConnectStore.selectIp) ?? []
    );

  const dataCellOVSelectedIp = selectedIpOf(dataCellOVAllIps);
  const dataCellUVSelectedIp = selectedIpOf(dataCellUVAllIps);
  const dataCellChrgOTSelectedIp = selectedIpOf(dataCellChrgOTAllIps);
  const dataCellChrgUTSelectedIp = selectedIpOf(dataCellChrgUTAllIps);
  const dataCellDisChrgOTSelectedIp = selectedIpOf(dataCellDisChrgOTAllIps);
  const dataCellDisChrgUTSelectedIp = selectedIpOf(dataCellDisChrgUTAllIps);
  const dataCellSOCHSelectedIp = selectedIpOf(dataCellSOCHAllIps);
  const dataCellSOCLSelectedIp = selectedIpOf(dataCellSOCLAllIps);

  // 8 个通道分别写入各自缓存（原先全部写进了 cell_OV 的缓存）
  useIpcListener("cell_OV", createAlarmHandler(dataCellOVAllIps));
  useIpcListener("cell_UV", createAlarmHandler(dataCellUVAllIps));
  useIpcListener("cell_ChrgOT", createAlarmHandler(dataCellChrgOTAllIps));
  useIpcListener("cell_ChrgUT", createAlarmHandler(dataCellChrgUTAllIps));
  useIpcListener("cell_DisChrgOT", createAlarmHandler(dataCellDisChrgOTAllIps));
  useIpcListener("cell_DisChrgUT", createAlarmHandler(dataCellDisChrgUTAllIps));
  useIpcListener("cell_SOCH", createAlarmHandler(dataCellSOCHAllIps));
  useIpcListener("cell_SOCL", createAlarmHandler(dataCellSOCLAllIps));

  const columns = [
    {
      label: "告警",
      prop: "bit_name"
    },
    {
      label: "bmu序号",
      prop: "bmuIndex"
    },
    {
      label: "afe序号",
      prop: "afeIndex"
    },
    {
      label: "cell序号",
      prop: "sensorIndexInBMU"
    },
    {
      label: "告警等级",
      prop: "bit_value"
    }
  ];

  return {
    /** 通道列表，便于按 8 个单体告警批量渲染 */
    channels: CELL_ALARM_CHANNELS,
    dataCellOVSelectedIp,
    dataCellUVSelectedIp,
    dataCellChrgOTSelectedIp,
    dataCellChrgUTSelectedIp,
    dataCellDisChrgOTSelectedIp,
    dataCellDisChrgUTSelectedIp,
    dataCellSOCHSelectedIp,
    dataCellSOCLSelectedIp,
    columns
  };
}
