import { computed, ref } from "vue";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import { useIpcListener } from "@/utils/useIpcListener";
import type { BitBlock, BitState } from "../alarmSumm/blockTypes";

/** 按严重等级着色的故障参数（bitValue：无故障/严重/一般/轻微） */
const SEVERITY_ALARM_NAMES = [
  "BMU过压",
  "BMU欠压",
  "BMU过温",
  "BMU欠温",
  "BMU-1号动力接插件过温",
  "BMU-2号动力接插件过温",
  "其他故障",
  "铜排过温"
];

/** 严重等级 → 位状态（无故障不在表内，按 idle 处理） */
const SEVERITY_STATE_MAP: Record<string, BitState> = {
  严重: "severe",
  一般: "general",
  轻微: "slight"
};

function isNormal(val: number | null | undefined | string, dataName: string) {
  switch (dataName) {
    case "硬件状态": {
      return val === "正常";
    }
  }
}

function isAlarm(val: number | null | undefined | string, dataName: string) {
  switch (dataName) {
    case "常规故障一级状态":
    case "单体过压":
    case "单体欠压":
    case "充电单体过温":
    case "充电单体欠温":
    case "放电单体过温":
    case "放电单体欠温":
    case "单体SOC过高":
    case "单体SOC过低": {
      return val === "故障";
    }
  }
}

function bitState(
  val: number | null | undefined | string,
  dataName: string
): BitState {
  // 按严重等级着色：严重/一般/轻微，无故障走 idle
  if (SEVERITY_ALARM_NAMES.includes(dataName)) {
    return typeof val === "string"
      ? (SEVERITY_STATE_MAP[val] ?? "idle")
      : "idle";
  }
  if (isAlarm(val, dataName)) return "severe";
  if (isNormal(val, dataName)) return "normal";
  return "idle";
}

export function useDIDO() {
  const bcuConnectStore = useBcuConnectStoreHook();
  const dataDIDOAllIps = ref<Map<string, Array<Record<string, any>>>>(
    new Map()
  );
  const dataDIDOSelectedIp = computed<Array<Record<string, any>>>(() => {
    return dataDIDOAllIps.value.get(bcuConnectStore.selectIp) ?? [];
  });
  /** ip -> 上次数据签名：内容未变化时直接返回，避免 1s 轮询触发整表重渲染 */
  const didoSignatureOfIp = new Map<string, string>();
  function onDIDOData(_event: any, dataFromMain: any) {
    const { ip, data } = dataFromMain ?? {};
    if (!ip) return;
    const rows = Array.isArray(data) ? data : [];
    const signature = JSON.stringify(rows);
    if (didoSignatureOfIp.get(ip) === signature) return;
    didoSignatureOfIp.set(ip, signature);
    dataDIDOAllIps.value.set(ip, rows);
  }
  useIpcListener("dido", onDIDOData);
  const columns = [
    {
      label: "反馈参数",
      prop: "bitName"
    },
    {
      label: "反馈状态",
      prop: "bitValue"
    }
  ];
  const dataDIDOWithFilter = computed(() =>
    dataDIDOSelectedIp.value.filter(item =>
      [
        "系统DI输入状态",
        "系统DO驱动状态",
        "BMU-DI1输入状态",
        "BMU-DI2输入状态",
        "BMU-DI3输入状态"
      ].includes(item.dataName)
    )
  );
  const dataAlarmSummary = computed(() =>
    dataDIDOSelectedIp.value.filter(item =>
      [
        "硬件状态",
        "常规故障一级状态",
        "单体过压",
        "单体欠压",
        "充电单体过温",
        "充电单体欠温",
        "放电单体过温",
        "放电单体欠温",
        "单体SOC过高",
        "单体SOC过低",
        "BMU过压",
        "BMU欠压",
        "BMU过温",
        "BMU欠温",
        "BMU-1号动力接插件过温",
        "BMU-2号动力接插件过温",
        "其他故障",
        "铜排过温"
      ].includes(item.dataName)
    )
  );
  const dataBMUAlarm = computed(() =>
    dataDIDOSelectedIp.value.filter(item =>
      [
        "BMU过压",
        "BMU欠压",
        "BMU过温",
        "BMU欠温",
        "BMU-1号动力接插件过温",
        "BMU-2号动力接插件过温",
        "其他故障",
        "铜排过温"
      ].includes(item.dataName)
    )
  );
  /** 实时告警（dido）：按 dataName 分组，位项 bitName 即告警点 */
  const realtimeBlocks = computed<BitBlock[]>(() =>
    dataAlarmSummary.value
      .filter(item => Array.isArray(item?.dataParsed))
      .map(item => ({
        dataName: item.dataName,
        bits: item.dataParsed.map((bit, bidx) => ({
          key: `${item.dataName}-${bit.regIdx ?? bidx}-${bidx}`,
          label: bit.bitName,
          value: bit.bitValue,
          state: bitState(bit.bitValue, item.dataName)
        }))
      }))
  );
  return {
    dataDIDOWithFilter,
    dataAlarmSummary,
    columns,
    dataBMUAlarm,
    realtimeBlocks
  };
}
