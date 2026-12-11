import { computed, ref, reactive, watch } from "vue";
import type { Ref } from "vue";
import { useBcuConnectStoreHook } from "@/store/modules/bcuConnect";
import { useIpcListener } from "@/utils/useIpcListener";
import type { TableColumns } from "@pureadmin/table";
import dayjs from "dayjs";
import { useDIDO } from "../dido/getDIDOData";
import type { BitBlock, BitState } from "../alarmSumm/blockTypes";
/** 单体告警数据：主进程按 ip 下发，单个 ip 对应一组点表数据 */
type CellAlarmData = Array<Record<string, any>>;
/** ip -> 该通道告警数据 */
type CellAlarmAllIps = Map<string, CellAlarmData>;

/** 点表项 / 表格行（字段由主进程下发，按需读取） */
export type AlarmItem = Record<string, any>;
export type AlarmRow = Record<string, any>;
/**
 * 位项的 bitName 本身就是"告警名称"的点表（点表按配置的故障名逐位列出，
 * 位与位之间是并列的故障类型，不存在 BMU/AFE/单体 这类"告警点"）。
 * 渲染时把 bitName 作为告警名称、告警点留空
 */
const BIT_NAME_IS_ALARM_NAME = new Set([
  "其他故障", // dido：簇级故障位
  "全部故障", // allFaults
  "全部保留故障", // allReserveFaults
  "接触器详细故障", // faultsSummary
  "无效值故障" // faultsSummary
]);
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

/** 故障汇总类点表的状态映射：FAULT_EXIT_STATUS_MAP(无故障/故障) + ALARM_LEVEL_MAP(严重/一般/轻微) */
const FAULT_STATE_MAP: Record<string, BitState> = {
  无故障: "idle",
  正常: "idle",
  故障: "severe",
  严重: "severe",
  一般: "general",
  轻微: "slight"
};

/** 故障汇总类点表的状态：无故障/正常 = idle，故障/严重 = severe */
function faultState(val: number | null | undefined | string): BitState {
  return typeof val === "string" ? (FAULT_STATE_MAP[val] ?? "idle") : "idle";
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
  const dataAllFaultsAllIps = ref<CellAlarmAllIps>(new Map());
  const dataAllReserveFaultsAllIps = ref<CellAlarmAllIps>(new Map());
  const dataFaultsSummaryAllIps = ref<CellAlarmAllIps>(new Map());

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
  const dataAllFaultsSelectedIp = selectedIpOf(dataAllFaultsAllIps);
  const dataAllReserveFaultsSelectedIp = selectedIpOf(
    dataAllReserveFaultsAllIps
  );
  const dataFaultsSummarySelectedIp = selectedIpOf(dataFaultsSummaryAllIps);
  // 8 个通道分别写入各自缓存（原先全部写进了 cellOv 的缓存）
  useIpcListener("cellOv", createAlarmHandler(dataCellOVAllIps));
  useIpcListener("cellUv", createAlarmHandler(dataCellUVAllIps));
  useIpcListener("cellChrgOt", createAlarmHandler(dataCellChrgOTAllIps));
  useIpcListener("cellChrgUt", createAlarmHandler(dataCellChrgUTAllIps));
  useIpcListener("cellDisChrgOt", createAlarmHandler(dataCellDisChrgOTAllIps));
  useIpcListener("cellDisChrgUt", createAlarmHandler(dataCellDisChrgUTAllIps));
  useIpcListener("cellSoch", createAlarmHandler(dataCellSOCHAllIps));
  useIpcListener("cellSocl", createAlarmHandler(dataCellSOCLAllIps));

  useIpcListener("allFaults", createAlarmHandler(dataAllFaultsAllIps));
  useIpcListener(
    "allReserveFaults",
    createAlarmHandler(dataAllReserveFaultsAllIps)
  );
  useIpcListener("faultsSummary", createAlarmHandler(dataFaultsSummaryAllIps));

  /**
   * 分页：告警风暴时（如大量单体故障）单表行数可能上千，
   * el-table 无虚拟滚动，全量渲染会明显卡顿，这里按页切片限制 DOM 行数
   */
  const pagination = reactive({
    currentPage: 1,
    pageSize: 20,
    total: 0,
    background: true,
    size: "small",
    pageSizes: [20, 50, 100],
    layout: "total, sizes, prev, pager, next, jumper"
  });

  /** 表格列：单体/BMU/AFE 告警共用，不适用的序号列留空 */
  const columns: TableColumns[] = [
    {
      label: "序号",
      type: "index",
      width: 70,
      align: "center",
      // 客户端切片分页，这里手动跨页连续编号
      index: index =>
        (pagination.currentPage - 1) * pagination.pageSize + index + 1
    },
    {
      label: "发生时间",
      prop: "occurredAt",
      width: 170,
      align: "center",
      slot: "occurredAt"
    },
    { label: "告警名称", prop: "dataName", minWidth: 150 },
    { label: "告警点", prop: "bitName", minWidth: 110 },
    { label: "BMU序号", prop: "bmuIndex", width: 100, align: "center" },
    { label: "AFE序号", prop: "afeIndex", width: 100, align: "center" },
    {
      label: "单体序号",
      prop: "sensorIndexInBMU",
      width: 100,
      align: "center"
    },
    {
      label: "告警等级",
      prop: "bitValue",
      slot: "level",
      width: 110,
      align: "center"
    }
  ];
  /** 发生时间：子进程首次解析到该告警时写入的毫秒时间戳 */
  function formatOccurredAt(time?: number) {
    return time ? dayjs(time).format("YYYY-MM-DD HH:mm:ss") : "-";
  }

  /** 8 个单体告警通道的点表项 */
  const cellAlarmItems = computed<AlarmItem[]>(() => [
    ...dataCellOVSelectedIp.value,
    ...dataCellUVSelectedIp.value,
    ...dataCellChrgOTSelectedIp.value,
    ...dataCellChrgUTSelectedIp.value,
    ...dataCellDisChrgOTSelectedIp.value,
    ...dataCellDisChrgUTSelectedIp.value,
    ...dataCellSOCHSelectedIp.value,
    ...dataCellSOCLSelectedIp.value
  ]);

  /** 每页条数变化后回到第一页（PureTable 会同步 pageSize 并触发该事件） */
  function handleSizeChange() {
    pagination.currentPage = 1;
  }
  /**
   * 点表项 → 表格行：展开每个点表项的 dataParsed 位项。
   * 「其他故障/全部故障/全部保留故障/接触器详细故障/无效值故障」这几张点表的
   * bitName 本身就是告警名称（没有 BMU/AFE/单体 序号），因此做列语义映射：
   * 「告警名称」列取 bitName，「告警点」列留空
   */
  function toRows(items: AlarmItem[]): AlarmRow[] {
    return items.flatMap(item => {
      const bitNameIsAlarmName = BIT_NAME_IS_ALARM_NAME.has(item?.dataName);
      return (Array.isArray(item?.dataParsed) ? item.dataParsed : []).map(
        bit => ({
          ...bit,
          dataName: bitNameIsAlarmName ? (bit.bitName ?? "") : item.dataName,
          bitName: bitNameIsAlarmName ? "" : bit.bitName
        })
      );
    });
  }
  const { dataBMUAlarm } = useDIDO();
  /**
   * 全量告警行：8 个单体告警 + BMU/AFE 类告警（其他故障、铜排过温等）。
   * bmu/afe 类点表数据不过滤无故障位项，渲染时按 bitRaw 剔除；
   * 单体告警下发时已是故障项，无需再过滤
   */
  const alarmRows = computed<AlarmRow[]>(() => [
    ...toRows(cellAlarmItems.value),
    ...toRows(dataBMUAlarm.value).filter(row => row.bitRaw),
    ...toRows(dataAllFaultsSelectedIp.value).filter(
      row => (row.bitGlobalIdx === 25 || row.bitGlobalIdx >= 149) && row.bitRaw
    ),
    ...toRows(dataAllReserveFaultsSelectedIp.value).filter(row => row.bitRaw),
    ...toRows(dataFaultsSummarySelectedIp.value).filter(
      row =>
        (row.dataName === "接触器详细故障" || row.dataName === "无效值故障") &&
        row.bitRaw
    )
  ]);
  const pagedRows = computed(() => {
    const start = (pagination.currentPage - 1) * pagination.pageSize;
    return alarmRows.value.slice(start, start + pagination.pageSize);
  });
  /** 总数变化时同步分页总量，并把越界的页码拉回第一页 */
  watch(
    () => alarmRows.value.length,
    total => {
      pagination.total = total;
      const maxPage = Math.max(1, Math.ceil(total / pagination.pageSize));
      if (pagination.currentPage > maxPage) pagination.currentPage = 1;
    },
    { immediate: true }
  );
  /** 告警等级 → 文本配色（与故障汇总页保持一致） */
  const LEVEL_CLASS_MAP: Record<string, string> = {
    严重: "text-(--el-color-danger)",
    故障: "text-(--el-color-danger)",
    一般: "text-(--el-color-warning)",
    轻微: "text-(--el-color-warning-light-3)",
    无故障: "text-(--el-text-color-secondary)"
  };
  /**
   * 故障汇总（faultsSummary）：按 dataName 分组，每类一个数据块；
   * 该点表的位项 bitName 本身就是故障名称（无 BMU/AFE/单体 序号）。
   * 预留参数（dataParsed 非位项数组）直接跳过
   */
  const faultsSummaryBlocks = computed<BitBlock[]>(() =>
    dataFaultsSummarySelectedIp.value
      .filter(item => Array.isArray(item?.dataParsed))
      .map(item => ({
        dataName: item.dataName,
        bits: item.dataParsed.map((bit, bidx) => ({
          key: `${item.dataName}-${bidx}`,
          label: bit.bitName,
          value: bit.bitValue,
          state: faultState(bit.bitValue)
        }))
      }))
  );
  return {
    columns,
    handleSizeChange,
    formatOccurredAt,
    pagination,
    alarmRows,
    pagedRows,
    LEVEL_CLASS_MAP,
    /** 故障汇总点表（接触器详细故障/无效值故障/单体总故障/pack总故障/簇总故障）原始数据 */
    dataFaultsSummarySelectedIp,
    /** 故障汇总点表的卡片数据块（alarmSumm 页「故障汇总」标签） */
    faultsSummaryBlocks
  };
}
