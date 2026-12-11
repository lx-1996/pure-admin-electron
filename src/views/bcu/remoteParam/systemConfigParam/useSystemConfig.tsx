import { computed, onMounted, reactive, ref, watch } from "vue";
import type {
  BitParsedItem,
  ParsedData
} from "../../../../../electron/main/worker/types/dataPoint";
import { useBcuConnectStore } from "@/store/modules/bcuConnect";
import { message } from "@/utils/message";

const TABS = [
  { name: "sysConfigBMUConfig", label: "BMU配置" },
  { name: "sysConfigIndustrialMasterSlave", label: "工商业主从机配置" },
  { name: "deviceSpecialFunctionConfig", label: "设备及特殊功能配置" }
] as const;
type TabName = (typeof TABS)[number]["name"];

interface ParamRow {
  key: string;
  id: string | number;
  dataName: string;
  dataValue: string | number;
  dataUnit: string;
  dataRemark: string;
  dataType?: string;
  isBit: boolean;
  pointId: number;
  bit?: {
    regIdx: number;
    bitOffset: number;
    bitLength: number;
    mapping: Record<number, string>;
  };
  options?: Array<{ label: string; value: number }>;
  source?: ParsedData;
}

function requestId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function pointRaw(point: ParsedData) {
  if (Array.isArray(point.dataRaw)) return point.dataRaw[0] ?? 0;
  return typeof point.dataRaw === "number" ? point.dataRaw : 0;
}

function buildRawArray(list: ParsedData[]) {
  let length = 0;
  for (const point of list) {
    length = Math.max(length, point.id - 1 + (point.dataWordLength ?? 1));
  }
  const raw = new Array<number>(length).fill(0);
  for (const point of list) {
    const start = point.id - 1;
    const wordLength = point.dataWordLength ?? 1;
    if (point.dataIsHiden) raw.fill(0, start, start + wordLength);
    else raw[start] = pointRaw(point);
  }
  return raw;
}

function formatValue(value: ParsedData["dataParsed"]) {
  if (Array.isArray(value)) return value.join(", ");
  if (value === undefined || value === null) return "";
  return value as string | number;
}

function toRows(list: ParsedData[]): ParamRow[] {
  const rows: ParamRow[] = [];
  for (const point of list) {
    if (point.dataIsHiden) continue;
    if (point.dataType === "bitfield" && Array.isArray(point.dataParsed)) {
      const bits = point.dataParsed as BitParsedItem[];
      bits.forEach((bit, index) => {
        const mapping = bit.bitMapping ?? {};
        const bitOffset = bit.bitOffset ?? index;
        const bitSuffix =
          bit.bitName ?? (bits.length > 1 ? `bit${index + 1}` : "");
        rows.push({
          key: `${point.id}-${bit.regIdx ?? 0}-${bitOffset}`,
          id: `${point.id}.${bitOffset}`,
          dataName: bitSuffix
            ? `${point.dataName}-${bitSuffix}`
            : point.dataName,
          dataValue: bit.bitRaw ?? 0,
          dataUnit: point.dataUnit ?? "",
          dataRemark: point.dataRemark ?? "",
          dataType: "bitfield",
          isBit: true,
          pointId: point.id,
          bit: {
            regIdx: bit.regIdx ?? 0,
            bitOffset,
            bitLength: bit.bitLength ?? 1,
            mapping
          },
          options: Object.entries(mapping).map(([key, label]) => ({
            label: String(label),
            value: Number(key)
          }))
        });
      });
      continue;
    }
    rows.push({
      key: String(point.id),
      id: point.id,
      dataName: point.dataName,
      dataValue: formatValue(point.dataParsed),
      dataUnit: point.dataUnit ?? "",
      dataRemark: point.dataRemark ?? "",
      dataType: point.dataType,
      isBit: false,
      pointId: point.id,
      source: point
    });
  }
  return rows;
}

function renderValueCell(row: ParamRow) {
  if (row.isBit && row.bit) {
    return (
      <el-select v-model={row.dataValue} size="small" style={{ width: "100%" }}>
        {row.options?.map(option => (
          <el-option
            key={option.value}
            label={option.label}
            value={option.value}
          />
        ))}
      </el-select>
    );
  }

  if (["uint16", "int16", "uint32", "float"].includes(row.dataType ?? "")) {
    const res = row.source?.dataRes ?? 1;
    const offset = row.source?.dataOffset ?? 0;
    const min =
      row.source?.dataMin === undefined
        ? undefined
        : row.source.dataMin * res + offset;
    const max =
      row.source?.dataMax === undefined
        ? undefined
        : row.source.dataMax * res + offset;
    return (
      <el-input
        v-model={row.dataValue}
        size="small"
        type="number"
        min={min}
        max={max}
        step={res}
      />
    );
  }

  return <el-input v-model={row.dataValue} size="small" />;
}

export function useSystemConfig() {
  const bcuStore = useBcuConnectStore();
  const activeTab = ref<TabName>(TABS[0].name);
  const rowsByClass = reactive<Record<TabName, ParamRow[]>>({
    sysConfigBMUConfig: [],
    sysConfigIndustrialMasterSlave: [],
    deviceSpecialFunctionConfig: []
  });
  const rawByClass = reactive<Record<TabName, number[]>>({
    sysConfigBMUConfig: [],
    sysConfigIndustrialMasterSlave: [],
    deviceSpecialFunctionConfig: []
  });
  const readSuccess = reactive<Record<TabName, boolean>>({
    sysConfigBMUConfig: false,
    sysConfigIndustrialMasterSlave: false,
    deviceSpecialFunctionConfig: false
  });
  const reading = reactive<Record<TabName, boolean>>({
    sysConfigBMUConfig: false,
    sysConfigIndustrialMasterSlave: false,
    deviceSpecialFunctionConfig: false
  });
  const writing = reactive<Record<TabName, boolean>>({
    sysConfigBMUConfig: false,
    sysConfigIndustrialMasterSlave: false,
    deviceSpecialFunctionConfig: false
  });

  const columns: TableColumnList = [
    { label: "id", prop: "id", width: 80 },
    {
      label: "参数名称",
      prop: "dataName",
      minWidth: 240,
      showOverflowTooltip: true
    },
    {
      label: "参数值",
      prop: "dataValue",
      minWidth: 220,
      cellRenderer: ({ row }: any) => renderValueCell(row as ParamRow)
    },
    { label: "单位", prop: "dataUnit", width: 90 },
    {
      label: "备注",
      prop: "dataRemark",
      minWidth: 300,
      showOverflowTooltip: true
    }
  ];

  const rows = computed(() => rowsByClass[activeTab.value]);
  const canWrite = computed(
    () =>
      !!bcuStore.selectIp &&
      readSuccess[activeTab.value] &&
      !reading[activeTab.value] &&
      !writing[activeTab.value]
  );

  function applyData(classType: TabName, data: ParsedData[]) {
    rawByClass[classType] = buildRawArray(data);
    rowsByClass[classType] = toRows(data);
    readSuccess[classType] = true;
  }

  async function readActive(manual = false) {
    const classType = activeTab.value;
    const host = bcuStore.selectIp;
    if (!host) {
      if (manual) message("请先选择 BCU", { type: "warning" });
      return false;
    }
    if (manual) reading[classType] = true;
    readSuccess[classType] = false;
    try {
      const res = await window.ipcRenderer.invoke("readClassOnce", {
        payload: { host, classType },
        requestId: requestId()
      });
      if (!res.success || !res.data) {
        throw new Error(res.error || "读取失败");
      }
      if (bcuStore.selectIp !== host) return true;
      applyData(classType, res.data.data);
      if (manual) message("读取成功", { type: "success" });
      return true;
    } catch (error) {
      message(`读取失败：${errorText(error)}`, { type: "error" });
      return false;
    } finally {
      if (manual) reading[classType] = false;
    }
  }

  async function onTabChange(name: string | number) {
    activeTab.value = name as TabName;
    await readActive(false);
  }

  watch(
    () => bcuStore.selectIp,
    (host, previousHost) => {
      if (host && host !== previousHost) readActive(false);
    }
  );

  function buildRawValues(classType: TabName) {
    const base = rawByClass[classType];
    if (!base.length) throw new Error("请先读取参数");
    const values = [...base];

    for (const row of rowsByClass[classType]) {
      if (row.isBit && row.bit) {
        const selected = Number(row.dataValue);
        if (!Number.isFinite(selected)) {
          throw new Error(`${row.dataName} 请选择有效选项`);
        }
        const absIndex = row.pointId - 1 + row.bit.regIdx;
        const mask = 2 ** row.bit.bitLength - 1;
        const current = values[absIndex] ?? 0;
        values[absIndex] =
          (current & ~(mask << row.bit.bitOffset)) |
          ((selected & mask) << row.bit.bitOffset);
        values[absIndex] >>>= 0;
        continue;
      }

      const point = row.source;
      if (!point || (point.dataWordLength ?? 1) !== 1) continue;
      if (
        !["uint16", "int16", "uint32", "float"].includes(point.dataType ?? "")
      )
        continue;

      if (row.dataValue === "" || row.dataValue === null) {
        throw new Error(`${row.dataName} 不能为空`);
      }
      const parsedValue = Number(row.dataValue);
      if (!Number.isFinite(parsedValue)) {
        throw new Error(`${row.dataName} 请输入有效数字`);
      }
      const res = point.dataRes ?? 1;
      const offset = point.dataOffset ?? 0;
      const min =
        point.dataMin === undefined ? undefined : point.dataMin * res + offset;
      const max =
        point.dataMax === undefined ? undefined : point.dataMax * res + offset;
      if (min !== undefined && parsedValue < min) {
        throw new Error(`${row.dataName} 不能小于 ${min}`);
      }
      if (max !== undefined && parsedValue > max) {
        throw new Error(`${row.dataName} 不能大于 ${max}`);
      }
      const raw = Math.round((parsedValue - offset) / res);
      if (raw < 0 || raw > 0xffff) {
        throw new Error(`${row.dataName} 换算后寄存器值越界`);
      }
      values[row.pointId - 1] = raw;
    }
    return values;
  }

  async function writeActive() {
    const classType = activeTab.value;
    const checked = bcuStore.selectedIps.filter(Boolean);
    const targets = checked.length
      ? [...checked]
      : [bcuStore.selectIp].filter(Boolean);
    if (!targets.length) {
      message("请先选择 BCU", { type: "warning" });
      return;
    }
    writing[classType] = true;
    try {
      const values = buildRawValues(classType);
      const results = await Promise.all(
        targets.map(async host => {
          try {
            const res = await window.ipcRenderer.invoke(
              "writeRegistersByClass",
              {
                payload: { host, classType, values },
                requestId: requestId()
              }
            );
            return { host, success: res.success, error: res.error };
          } catch (error) {
            return { host, success: false, error: errorText(error) };
          }
        })
      );
      const succeeded = results
        .filter(item => item.success)
        .map(item => item.host);
      const failed = results.filter(item => !item.success);
      if (succeeded.length) {
        message(`下设成功：${succeeded.join("、")}`, { type: "success" });
      }
      if (failed.length) {
        message(
          `下设失败：${failed
            .map(item => `${item.host}（${item.error ?? "未知错误"}）`)
            .join("；")}`,
          { type: "error", duration: 4000 }
        );
      }
      if (succeeded.length) await readActive(false);
    } catch (error) {
      message(`下设失败：${errorText(error)}`, { type: "error" });
    } finally {
      writing[classType] = false;
    }
  }

  onMounted(() => {
    readActive(false);
  });

  return {
    activeTab,
    tabs: TABS,
    columns,
    rows,
    rowsByClass,
    reading,
    writing,
    canWrite,
    readActive,
    writeActive,
    onTabChange
  };
}
