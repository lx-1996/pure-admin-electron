import { computed, ref } from "vue";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import { useIpcListener } from "@/utils/useIpcListener";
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
      prop: "bit_name"
    },
    {
      label: "反馈状态",
      prop: "bit_value"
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
      ].includes(item.data_name)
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
      ].includes(item.data_name)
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
      ].includes(item.data_name)
    )
  );
  return {
    dataDIDOWithFilter,
    dataAlarmSummary,
    columns,
    dataBMUAlarm
  };
}
