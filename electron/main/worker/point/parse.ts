import type * as table from "../types/dataPoint";
import type { ThisClientAlarmSummary } from "../client/clientClass";
// import { writeLog } from "../logger";
interface FieldsForParse {
  dataType?: table.DataType;
  dataRes?: table.Res;
  dataOffset?: number;
  dataBitConfig?: table.BitConfig[] | null;
  dataWordLength?: number;
}
type BitLimitOf = (item: table.BuildData) => number | undefined;
type BitLimitRule = (
  cfg: ThisClientBMUConfigData,
  dataName: string
) => number | undefined;
/** AFE 明细点表中每个 BMU 固定占用的 AFE 槽位数（有效槽位 ≤ afePerBMU，超出部分由下游过滤） */
const AFE_SLOT_PER_BMU = 16;
/** dido 中按 BMU 汇总的点位（每个 BMU 一项）：BMU-DI 输入 + 单体/BMU 级故障汇总 */
const DIDO_BMU_SUMMARY_NAMES = new Set([
  "BMU-DI1输入状态",
  "BMU-DI2输入状态",
  "BMU-DI3输入状态",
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
  "BMU-2号动力接插件过温"
]);
/** offlineInfoSummary 中按 BMU 汇总的点位（每个 BMU 一项） */
const OFFLINE_BMU_SUMMARY_NAMES = new Set([
  "BMU失联状态",
  "BMU-1号动力接插件温度掉线状态",
  "BMU-2号动力接插件温度掉线状态",
  "电压采集掉线信息一级点表",
  "温度采集掉线信息一级点表"
]);
export const BIT_LIMIT_RULES: Partial<Record<table.ClassType, BitLimitRule>> = {
  // 单体告警：每个电芯一项
  cellOv: cfg => cfg.totalCellNum,
  cellUv: cfg => cfg.totalCellNum,
  cellSoch: cfg => cfg.totalCellNum,
  cellSocl: cfg => cfg.totalCellNum,
  // 温度告警：每个温度传感器一项
  cellChrgOt: cfg => cfg.totalTempNum,
  cellChrgUt: cfg => cfg.totalTempNum,
  cellDisChrgOt: cfg => cfg.totalTempNum,
  cellDisChrgUt: cfg => cfg.totalTempNum,
  // 掉线明细：按传感器总数
  offlineInfoCell: cfg => cfg.totalCellNum,
  offlineInfoTemp: cfg => cfg.totalTempNum,
  // 一级点表：每个 BMU 一位
  offlineInfoSummary: cfg => cfg.bmuTotal,
  // AFE 明细：每个 BMU 固定 16 个槽位（有效 AFE 数由下游按 afePerBMU 过滤）
  offlineInfoAfe: cfg => cfg.bmuTotal * AFE_SLOT_PER_BMU,
  // 被动均衡：每个电芯一位
  balancePassive: cfg => cfg.totalCellNum,
  packSummary: (cfg, name) => {
    switch (name) {
      case "单向菊花链断连位置": // 每 BMU 2 项（正/反向）
      case "BMU版本号": // 每 BMU 2 项（软件/BOOT）
      case "动力接插件温度": // 每 BMU 2 项（1号/2号）
        return cfg.bmuTotal * 2;
      case "铜排温度": // 每个 AFE 一项
        return cfg.bmuTotal * cfg.afePerBMU;
      case "BMU电压":
      case "BMU电路板温度":
      case "BMU-SOC":
      case "BMU产品编码":
      case "BMU重启标志":
        return cfg.bmuTotal;
      default:
        return undefined; // 固定小点表（各失联/断线数量）不截断
    }
  },
  dido: (cfg, name) => {
    if (DIDO_BMU_SUMMARY_NAMES.has(name)) return cfg.bmuTotal;
    if (name === "铜排过温") return cfg.bmuTotal * cfg.afePerBMU;
    return undefined; // 硬件状态/常规故障一级状态/其他故障等固定小点表不截断
  }
};
function getDecimalPlaces(res: table.Res | undefined): number {
  switch (res) {
    case 0.1:
      return 1;
    case 0.01:
      return 2;
    case 0.001:
    case 0.00098:
      return 3;
    default:
      return 0; // 含 res=1 与 undefined
  }
}
function parseLinearUint16(data: number, fields: FieldsForParse) {
  const { dataType, dataRes = 1, dataOffset = 0 } = fields;
  let value = data;
  if (dataType === "int16") {
    value = data & 0x8000 ? data - 0x10000 : data;
  }
  const decimalPlaces = getDecimalPlaces(dataRes);
  return (value * dataRes + dataOffset).toFixed(decimalPlaces);
}
function parseLinearUint32(data: number[], fields: FieldsForParse) {
  const [low = 0, high = 0] = data;
  const { dataRes = 1, dataOffset = 0 } = fields;
  const value = high * 0x10000 + low;
  const decimalPlaces = getDecimalPlaces(dataRes);
  return (value * dataRes + dataOffset).toFixed(decimalPlaces);
}
/** ASCII 可打印字符校验（32~126），不可打印字符以空格占位 */
function isValidAscii(code: number) {
  return code >= 32 && code <= 126;
}
function parseAscii(data: number | number[]) {
  const regs = Array.isArray(data) ? data : data !== undefined ? [data] : [];
  const result: string[] = [];

  // 遍历每个寄存器的十进制数
  regs.forEach(reg => {
    if (reg === 0) {
      result.push("00"); // 补零对齐：每个寄存器固定输出 2 字符，避免与正常寄存器混排时长度错位
      return;
    }
    // 🔥 新增：确保处理的是16位数字
    if (typeof reg !== "number" || reg < 0 || reg > 0xffff) {
      //console.error('无效寄存器值:', reg)
      return;
    }
    // 将十进制数转换为16位二进制
    const binaryStr = reg.toString(2).padStart(16, "0"); // 转为16位二进制

    // 提取高字节和低字节
    const highByte = binaryStr.slice(0, 8); // 高字节
    const lowByte = binaryStr.slice(8, 16); // 低字节

    // 交换高字节和低字节
    const swappedBinaryStr = lowByte + highByte;
    // 转换为对应的ASCII字符
    const firstCharCode = parseInt(swappedBinaryStr.slice(0, 8), 2);
    const secondCharCode = parseInt(swappedBinaryStr.slice(8, 16), 2); // 检查字符是否有效，如果不是有效的 ASCII 字符，替换为 '0'
    result.push(
      isValidAscii(firstCharCode) ? String.fromCharCode(firstCharCode) : " ",
      isValidAscii(secondCharCode) ? String.fromCharCode(secondCharCode) : " "
    );
  });
  // 返回组合后的字符串
  return result.join("");
}
function parseHexRegisters(
  data: number[] | number,
  regIdx: number,
  regLength: number
) {
  const registers = Array.isArray(data)
    ? data.slice(regIdx, regIdx + regLength)
    : [data];
  return registers
    .map(value => (value ?? 0).toString(16).padStart(4, "0"))
    .join("")
    .toUpperCase();
}
function parseBitfieldValue(
  data: number[] | number,
  dataBitConfig: table.BitConfig[],
  fields: FieldsForParse
): table.BitParsedItem[] {
  const { dataRes = 1, dataOffset = 0 } = fields;
  const decimalPlaces = getDecimalPlaces(dataRes);
  return dataBitConfig.map(item => {
    let itemValue = Array.isArray(data)
      ? (data[item.regIdx] ?? 0)
      : (data ?? 0);
    let regValue: number | string = itemValue;
    const mask = 2 ** item.bitLength! - 1;
    const itemBitValue = (itemValue >> item.bitOffset!) & mask;
    if (item.regType) {
      if (item.regType === "int16") {
        itemValue = itemValue & 0x8000 ? itemValue - 0x10000 : itemValue;
      }
      regValue = (itemValue * dataRes + dataOffset).toFixed(decimalPlaces);
    }
    // 仅保留需要的字段：bitName/displayMode 供展示，regIdx 供列表 key，
    // alarmClass 供 getPackData 汇总告警详情
    const base: table.BitParsedItem = {
      regIdx: item.regIdx,
      bitOffset: item.bitOffset,
      bitLength: item.bitLength,
      bitName: item.bitName,
      bitMapping: item.bitMapping,
      displayMode: item.displayMode,
      alarmClass: item.alarmClass,
      bitRaw: itemBitValue,
      bitValue: itemBitValue,
      bitGlobalIdx: item.bitGlobalIdx,
      afeIndexInBMU: item.afeIndexInBMU
    };
    switch (item.bitValueType) {
      case "bitMapping": {
        return {
          ...base,
          bitValue: item?.bitMapping?.[itemBitValue] ?? null
        };
      }
      case "regValue": {
        return { ...base, bitValue: regValue };
      }
      case "regValueHex": {
        return {
          ...base,
          bitValue: parseHexRegisters(data, item.regIdx, item.regLength ?? 1)
        };
      }
      case "regValueAscii": {
        return {
          ...base,
          bitValue: parseAscii(
            Array.isArray(data)
              ? data.slice(item.regIdx, item.regIdx + (item.regLength ?? 1))
              : [data]
          )
        };
      }
      case "regMapping": {
        return { ...base, bitValue: item?.bitMapping?.[itemValue] ?? null };
      }
      // "bitValue" 与未配置 bitValueType 的情况：直接使用原始位值
      default: {
        return base;
      }
    }
  });
}
function judgeDataType(
  dataType: table.DataType | undefined,
  dataBitConfig: table.BitConfig[] | null | undefined
) {
  if (dataType == "uint16" || dataType == "int16") {
    return "isUint16";
  } else if (dataType == "uint32") {
    return "isUint32";
  } else if (dataType == "ascii") {
    return "isASCII";
  } else if (dataType == "bitfield" && dataBitConfig?.length) {
    return "isBitfield";
  } else if (dataType == "hex") {
    return "isHEX";
  }
  // 其余类型（hex/float/未配置 dataType 等）返回 undefined，
  // 由 parseRawData 的 default 分支原样返回 dataValue
}
function parseRawData(
  buildData: table.BuildData[],
  bitLimitof?: BitLimitOf
): table.ParsedData[] {
  // 解析失败直接上抛，由调用方（readData）的 try/catch 统一记录错误，
  // 避免静默吞错后向渲染进程发送 undefined 数据
  return buildData.map(item => {
    const { dataValue, dataBitConfig, ...rest } = item;
    // 仅下发展示与遥调反解析所需字段；dataAddress/dataBitConfig 不外发
    const statics = {
      id: item.id,
      dataName: item.dataName,
      dataType: item.dataType,
      dataWordLength: item.dataWordLength,
      dataRaw: item.dataValue,
      dataMin: item.dataMin,
      dataMax: item.dataMax,
      dataRes: item.dataRes,
      dataOffset: item.dataOffset,
      dataUnit: item.dataUnit,
      dataIsHiden: item.dataIsHiden,
      dataClass: item.dataClass,
      dataRemark: item.dataRemark
    };
    switch (judgeDataType(rest.dataType, dataBitConfig)) {
      case "isUint16": {
        const dataParsed = parseLinearUint16(
          Array.isArray(dataValue) ? (dataValue[0] ?? 0) : dataValue,
          {
            dataType: rest.dataType,
            dataRes: rest.dataRes,
            dataOffset: rest.dataOffset
          }
        );
        return { ...statics, dataParsed };
      }
      case "isUint32": {
        const dataParsed = parseLinearUint32(
          Array.isArray(dataValue) ? dataValue : [dataValue],
          {
            dataRes: rest.dataRes,
            dataOffset: rest.dataOffset
          }
        );
        return { ...statics, dataParsed };
      }
      case "isASCII": {
        const dataParsed = parseAscii(dataValue);
        return { ...statics, dataParsed };
      }
      case "isHEX": {
        const dataParsed = dataValue.toString(16).padStart(4, "0");
        return { ...statics, dataParsed };
      }
      case "isBitfield": {
        const limit = bitLimitof?.(item);
        const config =
          limit === undefined ? dataBitConfig : dataBitConfig!.slice(0, limit);
        // judgeDataType 已保证 dataBitConfig 非空，此处防御性再判
        const dataParsed = config?.length
          ? parseBitfieldValue(dataValue, config, {
              dataType: rest.dataType,
              dataRes: rest.dataRes,
              dataOffset: rest.dataOffset
            })
          : [];
        return { ...statics, dataParsed };
      }
      default: {
        return { ...statics, dataParsed: dataValue };
      }
    }
  });
}
import type { ThisClientBMUConfigData } from "../client/clientClass";
/*
  遍历所有cellIdx,索引
[0,10],属于afe1,11,[slice(0,0).reduce,slice(0,1).reduce-1]  [0,10] 0
[11,22]属于afe2,12,[slice(0,1).reduce,slice(0,2).reduce-1]  [0,11] 1
[23,35]属于afe3,13,[slice(0,2).reduce,slice(0,3).reduce-1]  [0,12] 2
[36,49]属于afe4,14,[slice(0,3).reduce,slice(0,4).reduce-1]  [0,13] 3
[50,60]属于afe1,
[61,72]属于afe2,
[73,85]属于afe3,
[86,99]属于afe4,
  */
function getBMUAFEIndex(
  bmuConfig: ThisClientBMUConfigData,
  isTemp: boolean,
  sensorIndx: number[]
) {
  const {
    cellConfigPerAFE,
    tempConfigPerAFE,
    totalCellPerBMU,
    totalTempPerBMU,
    bmuTotal,
    afePerBMU
  } = bmuConfig;
  const sensorConfigPerAFE = isTemp ? tempConfigPerAFE : cellConfigPerAFE;
  const totalSensorPerBMU = isTemp ? totalTempPerBMU : totalCellPerBMU;
  const bmuIndex: Array<number> = [];
  const afeIndex: Array<number> = [];
  const sensorIndexInBMUs: Array<number> = [];
  const sensorIndexInBMU: Array<number> = [];
  const sensorIndexInAFE: Array<number> = [];
  sensorIndx.forEach(item => {
    sensorIndexInBMUs.push(item);
    bmuIndex.push(Math.trunc((item - 1) / totalSensorPerBMU) + 1);
    sensorIndexInBMU.push(((item - 1) % totalSensorPerBMU) + 1);
    for (let i = 0; i < afePerBMU; i++) {
      const sumStart = sensorConfigPerAFE
        .slice(0, i)
        .reduce((acc, val) => acc + val, 0);
      const sumEnd =
        sensorConfigPerAFE.slice(0, i + 1).reduce((acc, val) => acc + val, 0) -
        1;
      if (
        (item - 1) % totalSensorPerBMU >= sumStart &&
        (item - 1) % totalSensorPerBMU <= sumEnd
      ) {
        afeIndex.push(i + 1);
        break;
      }
    }
  });
  for (let i = 0; i < bmuTotal; i++) {
    const sensorIndexInAFEEachBMU = [];
    for (let j = 0; j < afePerBMU; j++) {
      sensorIndexInAFEEachBMU.push(
        ...Array.from(
          { length: sensorConfigPerAFE[j] },
          (_, index) => index + 1
        )
      );
    }
    sensorIndexInAFE.push(...sensorIndexInAFEEachBMU);
  }
  return {
    bmuIndex,
    afeIndex,
    sensorIndexInBMUs,
    sensorIndexInBMU,
    sensorIndexInAFE,
    sensorConfigPerAFE
  };
}
function getCellData(
  bmuConfig: ThisClientBMUConfigData,
  data: table.ParsedData[],
  isTemp: boolean
) {
  const cellIdx = data.map(item => item?.id);
  const {
    bmuIndex,
    afeIndex,
    sensorIndexInBMUs,
    sensorIndexInBMU,
    sensorIndexInAFE,
    sensorConfigPerAFE
  } = getBMUAFEIndex(bmuConfig, isTemp, cellIdx);
  const parsedData = data.map((item, index) => {
    return {
      ...item,
      bmuIndex: bmuIndex[index],
      afeIndex: afeIndex[index],
      sensorIndexInBMUs: sensorIndexInBMUs[index],
      sensorIndexInBMU: sensorIndexInBMU[index],
      sensorIndexInAFE: sensorIndexInAFE[index],
      indexLabel: isTemp
        ? `temp-${sensorIndexInBMU[index]}`
        : `cell-${sensorIndexInBMU[index]}`,
      bmuAFEIndex: `${bmuIndex[index]}-${afeIndex[index]}`,
      valueWithIdx: `${item.dataParsed} #${sensorIndexInBMUs[index]}`
    };
  });
  const parsedDataForRenderer = [
    ...new Set(parsedData.map(item => item.bmuAFEIndex))
  ].map(item => {
    return {
      ...{ bmuAFEIndex: item },
      ...Object.assign(
        {},
        parsedData
          .filter(item1 => item1.bmuAFEIndex === item)
          .map(item => item.valueWithIdx)
      )
    };
  });
  const dataForSend = {
    data: parsedDataForRenderer,
    maxCellsPerAFE: Math.max(...sensorConfigPerAFE),
    time: Date.now()
  };
  return dataForSend;
}
/** 判定 dataParsed 是否为位解析数组（BitParsedItem[]） */
function isBitParsedItemArray(
  value: table.ParsedData["dataParsed"]
): value is table.BitParsedItem[] {
  return (
    Array.isArray(value) &&
    (value as unknown[]).every(
      item => typeof item === "object" && item !== null && "bitValue" in item
    )
  );
}
/**
 * 常规故障一级状态 16 bit → 告警汇总字段映射
 * 顺序与点表 dataBitConfig（tableGenerate.ts dido.常规故障一级状态）一致
 */
const FIRST_LEVEL_ALARM_KEY_MAP: Record<string, keyof ThisClientAlarmSummary> =
  {
    单体过压: "cellOV",
    单体欠压: "cellUV",
    充电单体过温: "cellChrgOT",
    充电单体欠温: "cellChrgUT",
    放电单体过温: "cellDisChrgOT",
    放电单体欠温: "cellDisChrgUT",
    单体SOC过高: "cellSOCH",
    单体SOC过低: "cellSOCL",
    BMU过压: "bmuOV",
    BMU欠压: "bmuUV",
    BMU过温: "bmuOT",
    BMU欠温: "bmuUT",
    其他故障: "otherAlarm",
    "BMU-1号动力接插件过温": "connectT1OT",
    "BMU-2号动力接插件过温": "connectT2OT",
    铜排过温: "copperOT",
    BMU失联状态: "bmuOffline",
    "BMU-1号动力接插件温度掉线状态": "connectT1Offline",
    "BMU-2号动力接插件温度掉线状态": "connectT2Offline",
    电压采集掉线信息一级点表: "cellSensorOffline",
    温度采集掉线信息一级点表: "tempSensorOffline"
  };
/**
 * 告警位附加索引（不过滤无故障位，保留原数组全部项）：
 * - bmu 类 → 追加 bmuIndex
 * - afe 类 → 追加 afeIndex
 * - cell 类 → 返回原始数据
 * @param fallbackClass 位未标注 alarmClass 时按该类别处理（如铜排过温为 afe 类）
 */
function withAlarmIndex(
  bit: table.BitParsedItem,
  index: number,
  fallbackClass?: "bmu" | "afe"
): table.BitParsedItem & { bmuIndex?: number; afeIndex?: number } {
  const alarmClass: table.BitConfig["alarmClass"] | undefined =
    bit.alarmClass ?? fallbackClass;
  if (alarmClass === "bmu") return { ...bit, bmuIndex: index + 1 };
  if (alarmClass === "afe") return { ...bit, afeIndex: index + 1 };
  return { ...bit };
}
/**
 * packSummary / dido 的后处理：长度已由 BIT_LIMIT_RULES 在解析阶段截断，
 * 这里只做「截断之外的加工」——一级状态 flag 汇总、故障 BMU/AFE 序号采集、
 * 以及渲染需要的 bmuIndex/afeIndex 附加
 */
function getPackData(
  data: table.ParsedData[],
  alarmSumm: ThisClientAlarmSummary
) {
  return data.map(item => {
    const dataName = item.dataName ?? "";
    const parsed = item.dataParsed;

    // 一级状态：固定 16 位小点表，只汇总 flag
    if (dataName === "常规故障一级状态") {
      if (isBitParsedItemArray(parsed)) {
        // 每轮全量清零，避免告警消除后 flag 残留
        for (const key of Object.values(FIRST_LEVEL_ALARM_KEY_MAP)) {
          alarmSumm[key].flag = 0;
        }
        for (const bit of parsed) {
          const key = FIRST_LEVEL_ALARM_KEY_MAP[bit.bitName ?? ""];
          if (key) alarmSumm[key].flag = bit.bitRaw ? 1 : 0;
        }
      }
      return { ...item };
    }

    if (!isBitParsedItemArray(parsed)) return { ...item };

    const key = FIRST_LEVEL_ALARM_KEY_MAP[dataName];

    // 单体 / BMU 汇总告警：采集置位的 BMU 序号，并附加索引后全量返回（不过滤无故障）
    if (DIDO_BMU_SUMMARY_NAMES.has(dataName)) {
      if (key) {
        // bitName 为 BMU1..BMUn，与下标一一对应
        const faultBMUs: number[] = [];
        parsed.forEach((bit, index) => {
          if (bit.bitRaw) faultBMUs.push(index + 1);
        });
        alarmSumm[key].whichBMUs = faultBMUs;
      }
      return {
        ...item,
        dataParsed: parsed.map((bit, index) => withAlarmIndex(bit, index))
      };
    }

    // 铜排过温为 afe 类告警：采集置位的 AFE 序号，附 afeIndex
    if (dataName === "铜排过温") {
      if (key) {
        const faultAFEs: number[] = [];
        parsed.forEach((bit, index) => {
          if (bit.bitRaw) faultAFEs.push(index + 1);
        });
        alarmSumm[key].whichAFEs = faultAFEs;
      }
      return {
        ...item,
        dataParsed: parsed.map((bit, index) =>
          withAlarmIndex(bit, index, "afe")
        )
      };
    }

    // 其余点表（断连位置 / 版本号 / 电压 / 温度 …）：长度已截断，原样下发
    return { ...item };
  });
}
/** 单体告警位：在原始 BitParsedItem 上附加 BMU/AFE/单体索引 */
type CellAlarmBit = table.BitParsedItem & {
  bmuIndex: number;
  afeIndex: number;
  sensorIndexInBMUs: number;
  sensorIndexInBMU: number;
  sensorIndexInAFE: number;
};
function getCellAlarmData(
  bmuConfig: ThisClientBMUConfigData,
  data: table.ParsedData[],
  isTemp: boolean
) {
  const target = data[0];
  if (!target || !isBitParsedItemArray(target.dataParsed)) return data;

  const cellIdx = target.dataParsed.map((_, index) => index + 1);
  const {
    bmuIndex,
    afeIndex,
    sensorIndexInBMUs,
    sensorIndexInBMU,
    sensorIndexInAFE
  } = getBMUAFEIndex(bmuConfig, isTemp, cellIdx);

  // 索引依赖"绝对下标"，必须先按原数组下标附加索引，再过滤无故障项（bitRaw 为 0 即无故障）
  const dataParsed: CellAlarmBit[] = [];
  target.dataParsed.forEach((bit, index) => {
    if (!bit.bitRaw) return;
    dataParsed.push({
      ...bit,
      bmuIndex: bmuIndex[index],
      afeIndex: afeIndex[index],
      sensorIndexInBMUs: sensorIndexInBMUs[index],
      sensorIndexInBMU: sensorIndexInBMU[index],
      sensorIndexInAFE: sensorIndexInAFE[index]
    });
  });
  target.dataParsed = dataParsed;

  return data;
}
/**
 * offlineInfoSummary / offlineInfoAfe 的后处理：长度已由 BIT_LIMIT_RULES 截断，
 * 这里只保留「截断之外」的两件事——一级点表 flag/失联 BMU 汇总、AFE 空槽位过滤
 */
function getOfflineSummData(
  bmuConfig: ThisClientBMUConfigData,
  data: table.ParsedData[],
  alarmSumm: ThisClientAlarmSummary
) {
  const { afePerBMU } = bmuConfig;
  return data.map(item => {
    const dataName = item.dataName ?? "";

    // 一级点表：每个 BMU 一位，汇总失联 BMU 序号
    if (OFFLINE_BMU_SUMMARY_NAMES.has(dataName)) {
      const parsed = item.dataParsed;
      if (!isBitParsedItemArray(parsed)) return { ...item };

      const key = FIRST_LEVEL_ALARM_KEY_MAP[dataName];
      if (key) {
        if (parsed.some(bit => bit.bitValue !== "正常")) {
          alarmSumm[key].flag = 1;
        }
        const faultBMUs: number[] = [];
        parsed.forEach((bit, index) => {
          // 收集置位（非"正常"）的 BMU 序号
          if (bit.bitValue === "正常") return;
          faultBMUs.push(index + 1);
        });
        alarmSumm[key].whichBMUs = faultBMUs;
      }
      return { ...item };
    }

    // AFE 明细：每 BMU 占固定 16 个槽位，剔除超出 afePerBMU 的空槽位
    if (dataName === "AFE失联状态") {
      const parsed = item.dataParsed;
      if (!isBitParsedItemArray(parsed)) return { ...item };
      return {
        ...item,
        dataParsed: parsed.filter(
          bit =>
            bit.afeIndexInBMU !== undefined && bit.afeIndexInBMU <= afePerBMU
        )
      };
    }

    return { ...item };
  });
}
function getBalancePassiveData(
  bmuConfig: ThisClientBMUConfigData,
  data: table.ParsedData[]
) {
  const target = data[0];
  if (!target || !isBitParsedItemArray(target.dataParsed)) return data;

  const cellIdx = target.dataParsed.map((_, index) => index + 1);
  const {
    bmuIndex,
    afeIndex,
    sensorIndexInBMUs,
    sensorIndexInBMU,
    sensorIndexInAFE
  } = getBMUAFEIndex(bmuConfig, false, cellIdx);

  const dataParsed: any = [];
  target.dataParsed.forEach((bit, index) => {
    dataParsed.push({
      ...bit,
      bmuIndex: bmuIndex[index],
      afeIndex: afeIndex[index],
      sensorIndexInBMUs: sensorIndexInBMUs[index],
      sensorIndexInBMU: sensorIndexInBMU[index],
      sensorIndexInAFE: sensorIndexInAFE[index],
      sensorIndex: `${bmuIndex[index]}-${afeIndex[index]}-${sensorIndexInAFE[index]}`
    });
  });
  target.dataParsed = dataParsed;

  return data;
}
export {
  parseRawData,
  getCellData,
  getPackData,
  getCellAlarmData,
  getOfflineSummData,
  getBalancePassiveData
};
