import type * as table from "../types/dataPoint";
import type {
  AlarmInfoDetails,
  ThisClientAlarmSummary
} from "../client/clientClass";
// import { writeLog } from "../logger";
interface FieldsForParse {
  data_type?: table.DataType;
  data_res?: table.RES;
  data_offset?: number;
  data_bit_config?: table.BitConfig[] | null;
  data_word_length?: number;
}
function get_decimal_places(res: table.RES | undefined): number {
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
function parse_linear_uint16(data: number, fields: FieldsForParse) {
  const { data_type, data_res = 1, data_offset = 0 } = fields;
  let value = data;
  if (data_type === "int16") {
    value = data & 0x8000 ? data - 0x10000 : data;
  }
  const decimal_places = get_decimal_places(data_res);
  return (value * data_res + data_offset).toFixed(decimal_places);
}
function parse_linear_uint32(data: number[], fields: FieldsForParse) {
  const [low = 0, high = 0] = data;
  const { data_res = 1, data_offset = 0 } = fields;
  const value = high * 0x10000 + low;
  const decimal_places = get_decimal_places(data_res);
  return (value * data_res + data_offset).toFixed(decimal_places);
}
/** ASCII 可打印字符校验（32~126），不可打印字符以空格占位 */
function isValidAscii(code: number) {
  return code >= 32 && code <= 126;
}
function parse_ascii(data: number | number[]) {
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
function parse_hex_registers(
  data: number[] | number,
  reg_idx: number,
  reg_length: number
) {
  const registers = Array.isArray(data)
    ? data.slice(reg_idx, reg_idx + reg_length)
    : [data];
  return registers
    .map(value => (value ?? 0).toString(16).padStart(4, "0"))
    .join("")
    .toUpperCase();
}
function parse_bitfield_value(
  data: number[] | number,
  data_bit_config: table.BitConfig[],
  fields: FieldsForParse
): table.BitParsedItem[] {
  const { data_res = 1, data_offset = 0 } = fields;
  const decimal_places = get_decimal_places(data_res);
  return data_bit_config.map(item => {
    let item_value = Array.isArray(data)
      ? (data[item.reg_idx] ?? 0)
      : (data ?? 0);
    let reg_value: number | string = item_value;
    const mask = 2 ** item.bit_length! - 1;
    const item_bit_value = (item_value >> item.bit_offset!) & mask;
    if (item.reg_type) {
      if (item.reg_type === "int16") {
        item_value = item_value & 0x8000 ? item_value - 0x10000 : item_value;
      }
      reg_value = (item_value * data_res + data_offset).toFixed(decimal_places);
    }
    // 仅保留需要的字段：bit_name/display_mode 供展示，reg_idx 供列表 key，
    // alarm_class 供 getPackData 汇总告警详情
    const base: table.BitParsedItem = {
      reg_idx: item.reg_idx,
      bit_name: item.bit_name,
      display_mode: item.display_mode,
      alarm_class: item.alarm_class,
      bit_raw: item_bit_value,
      bit_value: item_bit_value
    };
    switch (item.bit_value_type) {
      case "bit_mapping": {
        return {
          ...base,
          bit_value: item?.bit_mapping?.[item_bit_value] ?? null
        };
      }
      case "reg_value": {
        return { ...base, bit_value: reg_value };
      }
      case "reg_value_hex": {
        return {
          ...base,
          bit_value: parse_hex_registers(
            data,
            item.reg_idx,
            item.reg_length ?? 1
          )
        };
      }
      case "reg_value_ascii": {
        return {
          ...base,
          bit_value: parse_ascii(
            Array.isArray(data)
              ? data.slice(item.reg_idx, item.reg_idx + (item.reg_length ?? 1))
              : [data]
          )
        };
      }
      case "reg_mapping": {
        return { ...base, bit_value: item?.bit_mapping?.[item_value] ?? null };
      }
      // "bit_value" 与未配置 bit_value_type 的情况：直接使用原始位值
      default: {
        return base;
      }
    }
  });
}
function judge_data_type(
  data_type: table.DataType | undefined,
  data_bit_config: table.BitConfig[] | null | undefined
) {
  if (data_type == "uint16" || data_type == "int16") {
    return "isUint16";
  } else if (data_type == "uint32") {
    return "isUint32";
  } else if (data_type == "ascii") {
    return "isASCII";
  } else if (data_type == "bitfield" && data_bit_config?.length) {
    return "isBitfield";
  } else if (data_type == "hex") {
    return "isHEX";
  }
  // 其余类型（hex/float/未配置 data_type 等）返回 undefined，
  // 由 parse_raw_data 的 default 分支原样返回 data_value
}
function parse_raw_data(build_data: table.Build_data[]): table.Parsed_data[] {
  // 解析失败直接上抛，由调用方（readData）的 try/catch 统一记录错误，
  // 避免静默吞错后向渲染进程发送 undefined 数据
  return build_data.map(item => {
    const { data_value, data_bit_config, ...rest } = item;
    // 仅下发展示所需字段；data_address/data_min/data_max/data_res/data_offset 等仅解析用
    const statics = {
      id: item.id,
      data_name: item.data_name,
      data_type: item.data_type,
      data_word_length: item.data_word_length,
      data_unit: item.data_unit,
      data_isHiden: item.data_isHiden,
      data_class: item.data_class,
      data_raw: item.data_value
    };
    switch (judge_data_type(rest.data_type, data_bit_config)) {
      case "isUint16": {
        const data_parsed = parse_linear_uint16(
          Array.isArray(data_value) ? (data_value[0] ?? 0) : data_value,
          {
            data_type: rest.data_type,
            data_res: rest.data_res,
            data_offset: rest.data_offset
          }
        );
        return { ...statics, data_parsed };
      }
      case "isUint32": {
        const data_parsed = parse_linear_uint32(
          Array.isArray(data_value) ? data_value : [data_value],
          {
            data_res: rest.data_res,
            data_offset: rest.data_offset
          }
        );
        return { ...statics, data_parsed };
      }
      case "isASCII": {
        const data_parsed = parse_ascii(data_value);
        return { ...statics, data_parsed };
      }
      case "isHEX": {
        const data_parsed = data_value.toString(16).padStart(4, "0");
        return { ...statics, data_parsed };
      }
      case "isBitfield": {
        // judge_data_type 已保证 data_bit_config 非空，此处防御性再判
        const data_parsed = data_bit_config?.length
          ? parse_bitfield_value(data_value, data_bit_config, {
              data_type: rest.data_type,
              data_res: rest.data_res,
              data_offset: rest.data_offset
            })
          : [];
        return { ...statics, data_parsed };
      }
      default: {
        return { ...statics, data_parsed: data_value };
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
  bmu_config: ThisClientBMUConfigData,
  isTemp: boolean,
  sensorIndx: number[]
) {
  const {
    cell_config_perAFE,
    temp_config_perAFE,
    total_cell_perBMU,
    total_temp_perBMU,
    bmu_total,
    afe_perBMU
  } = bmu_config;
  const sensor_config_perAFE = isTemp ? temp_config_perAFE : cell_config_perAFE;
  const total_sensor_perBMU = isTemp ? total_temp_perBMU : total_cell_perBMU;
  const bmuIndex: Array<number> = [];
  const afeIndex: Array<number> = [];
  const sensorIndexInBMUs: Array<number> = [];
  const sensorIndexInBMU: Array<number> = [];
  const sensorIndexInAFE: Array<number> = [];
  sensorIndx.forEach(item => {
    sensorIndexInBMUs.push(item);
    bmuIndex.push(Math.trunc((item - 1) / total_sensor_perBMU) + 1);
    sensorIndexInBMU.push(((item - 1) % total_sensor_perBMU) + 1);
    for (let i = 0; i < afe_perBMU; i++) {
      const sumStart = sensor_config_perAFE
        .slice(0, i)
        .reduce((acc, val) => acc + val, 0);
      const sumEnd =
        sensor_config_perAFE
          .slice(0, i + 1)
          .reduce((acc, val) => acc + val, 0) - 1;
      if (
        (item - 1) % total_sensor_perBMU >= sumStart &&
        (item - 1) % total_sensor_perBMU <= sumEnd
      ) {
        afeIndex.push(i + 1);
        break;
      }
    }
  });
  for (let i = 0; i < bmu_total; i++) {
    const sensorIndexInAFEEachBMU = [];
    for (let j = 0; j < afe_perBMU; j++) {
      sensorIndexInAFEEachBMU.push(
        ...Array.from(
          { length: sensor_config_perAFE[j] },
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
    sensor_config_perAFE
  };
}
function getCellData(
  bmu_config: ThisClientBMUConfigData,
  data: table.Parsed_data[],
  isTemp: boolean
) {
  const cellIdx = data.map(item => item?.id);
  const {
    bmuIndex,
    afeIndex,
    sensorIndexInBMUs,
    sensorIndexInBMU,
    sensorIndexInAFE,
    sensor_config_perAFE
  } = getBMUAFEIndex(bmu_config, isTemp, cellIdx);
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
      valueWithIdx: `${item.data_parsed} #${sensorIndexInBMUs[index]}`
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
    maxCellsPerAFE: Math.max(...sensor_config_perAFE),
    time: Date.now()
  };
  return dataForSend;
}
/** 判定 data_parsed 是否为位解析数组（BitParsedItem[]） */
function isBitParsedItemArray(
  value: table.Parsed_data["data_parsed"]
): value is table.BitParsedItem[] {
  return (
    Array.isArray(value) &&
    (value as unknown[]).every(
      item => typeof item === "object" && item !== null && "bit_value" in item
    )
  );
}
/**
 * 常规故障一级状态 16 bit → 告警汇总字段映射
 * 顺序与点表 data_bit_config（tableGenerate.ts dido.常规故障一级状态）一致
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
    铜排过温: "copperOT"
  };
/** 告警等级映射：bit_raw 0=无 / 1=上线(severe) / 2=一般(normal) / 3=轻微(slight) */
const FAULT_LEVEL_MAP: Record<number, AlarmInfoDetails["level"]> = {
  0: "none",
  1: "severe",
  2: "normal",
  3: "slight"
};
/**
 * 告警位附加索引（不过滤无故障位，保留原数组全部项）：
 * - bmu 类 → 追加 bmuIndex
 * - afe 类 → 追加 afeIndex
 * - cell 类 → 返回原始数据
 * @param fallbackClass 位未标注 alarm_class 时按该类别处理（如铜排过温为 afe 类）
 */
function withAlarmIndex(
  bit: table.BitParsedItem,
  index: number,
  fallbackClass?: "bmu" | "afe"
): table.BitParsedItem & { bmuIndex?: number; afeIndex?: number } {
  const alarmClass: table.BitConfig["alarm_class"] | undefined =
    bit.alarm_class ?? fallbackClass;
  if (alarmClass === "bmu") return { ...bit, bmuIndex: index + 1 };
  if (alarmClass === "afe") return { ...bit, afeIndex: index + 1 };
  return { ...bit };
}
function getPackData(
  bmu_config: ThisClientBMUConfigData,
  data: table.Parsed_data[],
  alarmSumm: ThisClientAlarmSummary
) {
  const { bmu_total, afe_perBMU } = bmu_config;
  return data.map(item => {
    switch (item.data_name) {
      case "单向菊花链断连位置":
      case "BMU版本号":
      case "动力接插件温度": {
        if (item.data_parsed && Array.isArray(item.data_parsed)) {
          return {
            ...item,
            data_parsed: item.data_parsed.slice(0, bmu_total * 2)
          };
        }
      }
      case "BMU电压":
      case "BMU电路板温度":
      case "BMU-SOC":
      case "BMU产品编码":
      case "BMU重启标志":
      case "BMU-DI1输入状态":
      case "BMU-DI2输入状态":
      case "BMU-DI3输入状态": {
        if (item.data_parsed && Array.isArray(item.data_parsed)) {
          return {
            ...item,
            data_parsed: item.data_parsed.slice(0, bmu_total)
          };
        }
      }
      case "铜排温度": {
        if (item.data_parsed && Array.isArray(item.data_parsed)) {
          return {
            ...item,
            data_parsed: item.data_parsed.slice(0, afe_perBMU * bmu_total)
          };
        }
      }
      case "常规故障一级状态": {
        if (isBitParsedItemArray(item.data_parsed)) {
          // 每轮全量清零，避免告警消除后 flag 残留
          for (const key of Object.values(FIRST_LEVEL_ALARM_KEY_MAP)) {
            alarmSumm[key].flag = 0;
          }
          for (const dataItem of item.data_parsed) {
            const key = FIRST_LEVEL_ALARM_KEY_MAP[dataItem.bit_name ?? ""];
            if (key) alarmSumm[key].flag = dataItem.bit_raw ? 1 : 0;
          }
        }
        return { ...item };
      }
      case "单体过压":
      case "单体欠压":
      case "充电单体过温":
      case "充电单体欠温":
      case "放电单体过温":
      case "放电单体欠温":
      case "单体SOC过高":
      case "单体SOC过低":
      case "BMU过压":
      case "BMU欠压":
      case "BMU过温":
      case "BMU欠温":
      case "BMU-1号动力接插件过温":
      case "BMU-2号动力接插件过温": {
        const key = FIRST_LEVEL_ALARM_KEY_MAP[item.data_name];
        if (isBitParsedItemArray(item.data_parsed)) {
          const dataSlicedByBMUs = item.data_parsed.slice(0, bmu_total);
          if (key) {
            // 记录置位的 BMU 序号：bit_name 为 BMU1..BMUn，与下标一一对应
            const faultBMUs: number[] = [];
            const details: Array<AlarmInfoDetails | null> = [];
            dataSlicedByBMUs.forEach((bit, index) => {
              if (!bit.bit_raw) return;
              faultBMUs.push(index + 1);
              if (bit.alarm_class === "bmu") {
                details.push({
                  bmu: index + 1,
                  name: item.data_name,
                  raw: bit.bit_raw,
                  level: FAULT_LEVEL_MAP[bit.bit_raw]
                });
              }
            });
            alarmSumm[key].whichBMUs = faultBMUs;
            alarmSumm[key].details = details;
          }
          // 全量返回（不过滤无故障）：bmu 类附 bmuIndex，cell 类返回原始数据
          return {
            ...item,
            data_parsed: dataSlicedByBMUs.map((bit, index) =>
              withAlarmIndex(bit, index)
            )
          };
        }
      }
      case "其他故障": {
        const key = FIRST_LEVEL_ALARM_KEY_MAP[item.data_name];
        if (isBitParsedItemArray(item.data_parsed)) {
          if (key) {
            // 记录置位的 BMU 序号：bit_name 为 BMU1..BMUn，与下标一一对应
            const details: Array<AlarmInfoDetails | null> = [];
            item.data_parsed.forEach(bit => {
              if (!bit.bit_raw || !bit.bit_name) return;
              details.push({
                name: bit.bit_name,
                raw: bit.bit_raw,
                level: FAULT_LEVEL_MAP[bit.bit_raw]
              });
            });
            alarmSumm[key].details = details;
          }
          return {
            ...item,
            data_parsed: item.data_parsed
          };
        }
      }
      case "铜排过温": {
        const key = FIRST_LEVEL_ALARM_KEY_MAP[item.data_name];
        if (isBitParsedItemArray(item.data_parsed)) {
          const dataSlicedByAFEs = item.data_parsed.slice(
            0,
            afe_perBMU * bmu_total
          );
          if (key) {
            // 记录置位的 BMU 序号：bit_name 为 BMU1..BMUn，与下标一一对应
            const faultAFEs: number[] = [];
            dataSlicedByAFEs.forEach((bit, index) => {
              if (bit.bit_raw) faultAFEs.push(index + 1);
            });
            alarmSumm[key].whichAFEs = faultAFEs;
          }
          // 铜排过温为 afe 类告警：全量返回（不过滤无故障），附 afeIndex
          return {
            ...item,
            data_parsed: dataSlicedByAFEs.map((bit, index) =>
              withAlarmIndex(bit, index, "afe")
            )
          };
        }
      }
      default:
        return { ...item };
    }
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
  bmu_config: ThisClientBMUConfigData,
  data: table.Parsed_data[],
  isTemp: boolean
) {
  const target = data[0];
  if (!target || !isBitParsedItemArray(target.data_parsed)) return data;

  const cellIdx = target.data_parsed.map((_, index) => index + 1);
  const {
    bmuIndex,
    afeIndex,
    sensorIndexInBMUs,
    sensorIndexInBMU,
    sensorIndexInAFE
  } = getBMUAFEIndex(bmu_config, isTemp, cellIdx);

  // 索引依赖"绝对下标"，必须先按原数组下标附加索引，再过滤无故障项（bit_raw 为 0 即无故障）
  const data_parsed: CellAlarmBit[] = [];
  target.data_parsed.forEach((bit, index) => {
    if (!bit.bit_raw) return;
    data_parsed.push({
      ...bit,
      bmuIndex: bmuIndex[index],
      afeIndex: afeIndex[index],
      sensorIndexInBMUs: sensorIndexInBMUs[index],
      sensorIndexInBMU: sensorIndexInBMU[index],
      sensorIndexInAFE: sensorIndexInAFE[index]
    });
  });
  target.data_parsed = data_parsed;

  return data;
}
export { parse_raw_data, getCellData, getPackData, getCellAlarmData };
