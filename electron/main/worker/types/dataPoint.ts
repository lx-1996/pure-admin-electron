/**
 * 点表数据模型类型定义（依据通讯协议定义）
 *
 * - 列式存储：每个属性为一列数组，同一点的不同属性通过索引对应
 * - dataMin / dataMax 为 raw 值范围
 * - id 为类内序号（从 1 开始）
 * - 常量列通过 SHARE 共享方法按需生成，相同 (value, n) 参数共享同一数组引用，降低内存占用
 * - systemSummary.dataName 待补充
 */

/**参数类类型*/
export type ClassType =
  | "cellVltg"
  | "cellTemp"
  | "cellSoc"
  | "cellSoh"
  | "systemSummary"
  | "clusterSummary"
  | "packSummary"
  | "powerOffData"
  | "pcsData"
  | "coolerData"
  | "dehumidifierData"
  | "firefightingData"
  | "dido"
  | "cellOv"
  | "cellUv"
  | "cellChrgOt"
  | "cellChrgUt"
  | "cellDisChrgOt"
  | "cellDisChrgUt"
  | "cellSoch"
  | "cellSocl"
  | "allFaults"
  | "allReserveFaults"
  | "faultsSummary"
  | "offlineInfoSummary"
  | "offlineInfoCell"
  | "offlineInfoTemp"
  | "offlineInfoAfe"
  | "statusInfo"
  | "balancePassive"
  | "sysConfigBMUConfig"
  | "sysConfigIndustrialMasterSlave"
  | "deviceSpecialFunctionConfig";
/** 寄存器数据类型 */
export type DataType =
  | "uint16"
  | "int16"
  | "uint32"
  | "float"
  | "ascii"
  | "bitfield"
  | "hex";

export interface DataTypeConfig {
  dataType: DataType;
  dataWordLength: number;
}
export type UnitType =
  | "V"
  | "℃"
  | "%"
  | "mV"
  | "/"
  | "A"
  | "kΩ"
  | "kW"
  | "kWh"
  | "Ah"
  | "kB"
  | "";
export type Res = 1 | 0.1 | 0.01 | 0.001 | 0.00098;
export type BitValueType =
  | "bitValue"
  | "bitMapping"
  | "regValue"
  | "regMapping"
  | "regValueHex"
  | "regValueAscii";
export type FunctionCode = "04" | "03";
export interface BitConfig {
  regIdx: number;
  regLength?: number;
  bitOffset?: number;
  bitLength?: number;
  bitName?: string;
  bitValue?: boolean;
  bitValueType?: BitValueType;
  regType?: "uint16" | "int16" | "uint32" | "float";
  bitMapping?: Record<number, string>;
  displayMode?: "nameHighLightWithBitRaw" | "mappingValue";
  alarmLevel?: 1 | 2 | 3;
  alarmClass?: "cluster" | "bmu" | "afe" | "cell";
  bitGlobalIdx?: number;
  afeIndexInBMU?: number;
}
/** 单类点表（列式结构） */
export interface PointTable {
  id?: number[];
  /** 点名；systemSummary 暂未生成，待补充 */
  dataName: string[];
  dataAddress?: number[];
  dataType?: DataType[];
  dataMin?: number[];
  dataMax?: number[];
  dataRes?: Res[];
  dataOffset?: number[];
  dataUnit?: UnitType[];
  /** 该参数占用的寄存器数；缺省按 DATA_WORD_LENGTH 依据 dataType 推导 */
  dataWordLength?: number[];
  /** 位解析配置列：按参数索引对齐，无位配置的参数为 null */
  dataBitConfig?: (BitConfig[] | null)[];
  dataIsHiden?: boolean[];
  dataClass?: string[];
  /** 备注列：按参数索引对齐，无备注的参数为 undefined */
  dataRemark?: Array<string | undefined>;
}

/** 点表类定义 */
export interface ClassTable {
  class: string;
  /** 参数层级：cluster（簇级参数）/ stack（堆级参数），二者取其一 */
  paramLevel: "cluster" | "stack";
  /** dataType/dataMin/dataMax/dataRes/dataOffset/dataUnit 是否为类级共用的单一值（true，无需每个参数独立配置）；false 表示这些字段在 dataProps 中按参数独立配置 */
  isSharedProps: boolean;
  functionCode: FunctionCode;
  addrStart: number;
  addrNum: number;
  dataInvalidValue?: string;
  dataDisconnectValue?: string;
  dataType?: DataType;
  dataMin?: number;
  dataMax?: number;
  dataRes?: Res;
  dataUnit?: UnitType;
  dataOffset?: number;
  dataProps: PointTable;
  /** 该参数占用的寄存器数；缺省按 DATA_WORD_LENGTH 依据 dataType 推导 */
  dataBitConfig?: BitConfig[];
}
/** 下发给渲染进程的位解析项：仅保留展示所需字段，解析用字段不外发 */
export interface BitParsedItem {
  /** 位名称：展示 / tooltip */
  bitName?: string;
  /** 原始位值：置位 / 高亮判断 */
  bitRaw?: number;
  /** 展示值：映射文案 / 数值 / 文本 */
  bitValue: string | number | null;
  /** 展示模式：渲染进程据此决定展示方式 */
  displayMode?: BitConfig["displayMode"];
  /** 寄存器索引：作为列表 key */
  regIdx?: number;
  bitOffset?: number;
  bitLength?: number;
  bitMapping?: Record<number, string>;
  alarmLevel?: 1 | 2 | 3;
  alarmClass?: "cluster" | "bmu" | "afe" | "cell";
  bitGlobalIdx?: number;
  afeIndexInBMU?: number;
  /**
   * 告警发生时间（毫秒时间戳）：子进程解析到该告警置位的时间。
   * 同一告警持续期间保持首次时间不变，告警消除后重新计时
   */
  occurredAt?: number;
}
export interface BuildData {
  id: number;
  dataName: string;
  dataValue: number | number[];
  dataAddress?: number;
  dataType?: DataType;
  dataMin?: number;
  dataMax?: number;
  dataRes?: Res;
  dataOffset?: number;
  dataUnit?: UnitType;
  /** 该参数占用的寄存器数；缺省按 DATA_WORD_LENGTH 依据 dataType 推导 */
  dataBitConfig?: BitConfig[] | null;
  dataWordLength?: number;
  dataRaw?: number | number[];
  dataParsed?: string | string[] | number | number[] | BitParsedItem[];
  dataIsHiden?: boolean;
  dataClass?: string;
  dataRemark?: string;
}
/**
 * 下发给渲染进程的点表数据：保留展示与遥调反解析所需字段。
 * dataAddress / dataBitConfig 不外发（位配置必要部分已进入 dataParsed 的每个位元素）。
 */
export type ParsedData = Pick<
  BuildData,
  | "id"
  | "dataName"
  | "dataType"
  | "dataWordLength"
  | "dataRaw"
  | "dataMin"
  | "dataMax"
  | "dataRes"
  | "dataOffset"
  | "dataUnit"
  | "dataIsHiden"
  | "dataClass"
  | "dataRemark"
> & {
  dataParsed: string | string[] | number | number[] | BitParsedItem[];
};
/** 不规则点表属性列：点表列式结构去掉 id/dataAddress 后的部分（系统/簇/包汇总类专用） */
export type IrregularProps = Omit<PointTable, "id" | "dataAddress">;

/**
 * 每类点表的静态构建模板：
 * 点表中除 dataValue 外所有字段（id/name/address/type/res/offset/unit/bitConfig）
 * 均为静态，只在首次构建时计算一次；slices 记录每个参数的寄存器切片位置。
 */
export interface BuildTemplate {
  /** 静态字段模板（dataValue 为占位，轮询时原地覆写） */
  statics: BuildData[];
  /** 每个参数在原始寄存器数组中的切片位置 */
  slices: { start: number; length: number }[];
  /** 该类期望的寄存器总数（= addrNum） */
  regTotal: number;
  /** dataType/dataMin/dataMax/dataRes/dataOffset/dataUnit 是否为类级共用的单一值（true，无需每个参数独立配置）；false 表示这些字段在 dataProps 中按参数独立配置 */
  isSharedProps: boolean;
}
