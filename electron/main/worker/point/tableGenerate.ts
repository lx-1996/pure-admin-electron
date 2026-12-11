/**
 * 点表数据模型（依据通讯协议定义）
 *
 * - 列式存储：每个属性为一列数组，同一点的不同属性通过索引对应
 * - dataMin / dataMax 为 raw 值范围
 * - id 为类内序号（从 1 开始）
 * - 常量列通过 SHARE 共享方法按需生成，相同 (value, n) 参数共享同一数组引用，降低内存占用
 * - systemSummary.dataName 待补充
 */

import type {
  BitConfig,
  BuildData,
  BuildTemplate,
  ClassTable,
  ClassType,
  DataTypeConfig,
  IrregularProps,
  PointTable,
  Res,
  UnitType
} from "../types/dataPoint";
import { CONFIG_FAULT_ACTION, CONFIG_RT_MAP } from "./faultsMap";
// ---------- 生成工具 ----------

// ---------- 地址信息容器 ----------

/**
 * 各类点表的地址信息（按起始地址升序排列）
 * - addrStart：类起始地址
 * - addrNum：类读取的寄存器长度；含保留位的类取"去掉保留位"后的实际长度
 * 新增其他点表类时，在此按需增加对应地址信息
 */
const CLASS_ADDR_MAP: Record<
  ClassType,
  { addrStart: number; addrNum: number }
> = {
  // 单体电压/温度/SOC/SOH：参数同类连续排列，长度同为 4096
  cellVltg: { addrStart: 0x0000, addrNum: 4096 },
  cellTemp: { addrStart: 0x1000, addrNum: 4096 },
  cellSoc: { addrStart: 0x2000, addrNum: 4096 },
  cellSoh: { addrStart: 0x3000, addrNum: 4096 },
  systemSummary: { addrStart: 0x4000, addrNum: 128 },
  clusterSummary: { addrStart: 0x4100, addrNum: 125 },
  packSummary: { addrStart: 0x4200, addrNum: 614 },
  pcsData: { addrStart: 0x4500, addrNum: 125 },
  coolerData: { addrStart: 0x4580, addrNum: 125 },
  dehumidifierData: { addrStart: 0x4600, addrNum: 125 },
  firefightingData: { addrStart: 0x4680, addrNum: 125 },
  powerOffData: { addrStart: 0x5200, addrNum: 20 },
  dido: { addrStart: 0xa000, addrNum: 84 },
  cellOv: { addrStart: 0xa080, addrNum: 512 },
  cellUv: { addrStart: 0xa280, addrNum: 512 },
  cellChrgOt: { addrStart: 0xa480, addrNum: 512 },
  cellChrgUt: { addrStart: 0xa680, addrNum: 512 },
  cellDisChrgOt: { addrStart: 0xa880, addrNum: 512 },
  cellDisChrgUt: { addrStart: 0xaa80, addrNum: 512 },
  cellSoch: { addrStart: 0xac80, addrNum: 512 },
  cellSocl: { addrStart: 0xae80, addrNum: 512 },
  allFaults: { addrStart: 0xd800, addrNum: 20 },
  allReserveFaults: { addrStart: 0xd820, addrNum: 20 },
  faultsSummary: { addrStart: 0xd840, addrNum: 16 },
  offlineInfoSummary: { addrStart: 0xd000, addrNum: 12 },
  offlineInfoCell: { addrStart: 0xd00c, addrNum: 256 },
  offlineInfoTemp: { addrStart: 0xd10c, addrNum: 256 },
  offlineInfoAfe: { addrStart: 0xd20c, addrNum: 32 },
  statusInfo: { addrStart: 0xd860, addrNum: 22 },
  balancePassive: { addrStart: 0xd300, addrNum: 256 },
  sysConfigBMUConfig: { addrStart: 0x0000, addrNum: 74 },
  /** 高地址 0x0051 已划归设备及特殊功能配置，末位预留寄存器不再归属本类 */
  sysConfigIndustrialMasterSlave: { addrStart: 0x004a, addrNum: 8 },
  deviceSpecialFunctionConfig: { addrStart: 0x0052, addrNum: 11 }
};
const ALARM_LEVEL_MAP = {
  0: "无故障",
  1: "严重",
  2: "一般",
  3: "轻微"
};
const HARDWARE_STATU_MAP = {
  0: "正常",
  1: "异常"
};
const CONTACTOR_STATU_MAP = {
  0: "断开",
  1: "闭合"
};
const FAULT_EXIT_STATUS_MAP = {
  0: "无故障",
  1: "故障"
};
const LOST_STATUS_MAP = {
  0: "失联",
  1: "正常"
};
const OFFLINE_STATUS_MAP = {
  0: "正常",
  1: "掉线"
};
const ENABLE_STATUS_MAP = {
  0: "不使能",
  1: "使能"
};
// ---------- 共享常量列方法 ----------

/** 常量列缓存：以 `${value}:${n}` 为键，相同参数的调用共享同一数组引用 */
const columnCache = new Map<string, unknown[]>();

/** 生成 n 个 value 的常量列（相同参数共享同一引用） */
function column<T>(value: T, n: number): T[] {
  const key = `${String(value)}:${n}`;
  let arr = columnCache.get(key) as T[] | undefined;
  if (arr === undefined) {
    arr = new Array(n).fill(value);
    columnCache.set(key, arr);
  }
  return arr;
}
/** 生成 n 个递增点名 */
function names(prefix: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => `${prefix}_${i + 1}`);
}
/**
 * 共享常量列方法：同一方法可被多类复用，按需传入不同参数（如地址长度）
 * 相同 (value, n) 参数下，返回同一数组引用
 */
const SHARE = {
  /** 任意值常量列（通用方法） */
  column,
  names,
  namesBmu(prefix: string, n: number): string[] {
    return Array.from({ length: n }, (_, i) => `BMU${i + 1}-${prefix}`);
  },
  namesAfe(prefix: string, n: number): string[] {
    return Array.from({ length: n }, (_, i) => `afe${i + 1}-${prefix}`);
  },
  namesConnectT(n: number): string[] {
    return Array.from({ length: n }, (_, i) => [
      `BMU${i + 1}-1`,
      `BMU${i + 1}-2`
    ]).flat();
  },
  namesBmuVersion(n: number): string[] {
    return Array.from({ length: n }, (_, i) => [
      `BMU${i + 1}-软件版本号`,
      `BMU${i + 1}-BOOT版本号`
    ]).flat();
  },
  namesSystemSummary(prefix: string): string[] {
    return [
      `${prefix}_第1大值`,
      `${prefix}_第1大值编号`,
      `${prefix}_第2大值`,
      `${prefix}_第2大值编号`,
      `${prefix}_第3大值`,
      `${prefix}_第3大值编号`,
      `${prefix}_第1小值`,
      `${prefix}_第1小值编号`,
      `${prefix}_第2小值`,
      `${prefix}_第2小值编号`,
      `${prefix}_第3小值`,
      `${prefix}_第3小值编号`,
      `${prefix}_平均值`,
      `${prefix}_极差值`,
      "预留",
      "预留"
    ];
  },
  namesSystemSummaryDataClass() {
    return [
      ...new Array(14).fill("单体电压"),
      "/",
      "/",
      ...new Array(14).fill("单体温度"),
      "/",
      "/",
      ...new Array(14).fill("BMU电压"),
      "/",
      "/",
      ...new Array(14).fill("BMU电路板温度"),
      "/",
      "/",
      ...new Array(14).fill("单体SOC"),
      "/",
      "/",
      ...new Array(14).fill("单体SOH"),
      "/",
      "/",
      ...new Array(14).fill("动力接插件温度"),
      "/",
      "/",
      ...new Array(14).fill("铜排温度"),
      "/",
      "/"
    ];
  },
  /** uint16 类型常量列 */
  uint16(num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      dataType: "uint16",
      dataWordLength: 1
    }));
  },
  /** int16 类型常量列 */
  int16(num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      dataType: "int16",
      dataWordLength: 1
    }));
  },
  uint32(num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      dataType: "uint32",
      dataWordLength: 2
    }));
  },
  bitfield(dataWordLength: number, num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      dataType: "bitfield",
      dataWordLength
    }));
  },
  ascii(length: number, num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      dataType: "ascii",
      dataWordLength: length
    }));
  },
  hex(num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      dataType: "hex",
      dataWordLength: 1
    }));
  },
  /** 0 常量列 */
  zero: (n: number): number[] => column(0, n),
  /** 0.001 分辨率常量列 */
  res0001: (n: number): Res[] => column(0.001, n),
  res001: (n: number): Res[] => column(0.01, n),
  /** 0.1 分辨率常量列 */
  res01: (n: number): Res[] => column(0.1, n),
  res1: (n: number): Res[] => column(1, n),
  res1024: (n: number): Res[] => column(0.00098, n),
  /** V 单位常量列 */
  unitV: (n: number): UnitType[] => column("V", n),
  /** ℃ 单位常量列 */
  unitTemp: (n: number): UnitType[] => column("℃", n),
  unitA: (n: number): UnitType[] => column("A", n),
  unitKΩ: (n: number): UnitType[] => column("kΩ", n),
  /** % 单位常量列 */
  unitPct: (n: number): UnitType[] => column("%", n),
  unitKW: (n: number): UnitType[] => column("kW", n),
  unitKWh: (n: number): UnitType[] => column("kWh", n),
  unitAh: (n: number): UnitType[] => column("Ah", n),
  unitKB: (n: number): UnitType[] => column("kB", n),
  reserved: (n: number): any[] => column("预留", n),
  backslash: (n: number): any[] => column("/", n),
  empty: (n: number): any[] => column("", n),
  max65535: (n: number): number[] => column(65535, n),
  null: (n: number): null[] => column(null, n)
};
const DATA_TYPE: Record<"uint16" | "int16", DataTypeConfig> = {
  uint16: {
    dataType: "uint16",
    dataWordLength: 1
  },
  int16: {
    dataType: "int16",
    dataWordLength: 1
  }
};
// ---------- 点表 ----------
const PARAMS_DATA_TYPE = {
  systemSummary: [
    ...SHARE.uint16(16),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return DATA_TYPE.int16;
      if (index == 12 || index == 13) return DATA_TYPE.int16;
      else return DATA_TYPE.uint16;
    }),
    ...SHARE.uint16(16),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return DATA_TYPE.int16;
      if (index == 12 || index == 13) return DATA_TYPE.int16;
      else return DATA_TYPE.uint16;
    }),
    ...SHARE.uint16(32),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return DATA_TYPE.int16;
      if (index == 12 || index == 13) return DATA_TYPE.int16;
      else return DATA_TYPE.uint16;
    }),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return DATA_TYPE.int16;
      if (index == 12 || index == 13) return DATA_TYPE.int16;
      else return DATA_TYPE.uint16;
    })
    //...SHARE.uint16(16)
  ],
  clusterSummary: [
    ...SHARE.uint16(3),
    ...SHARE.bitfield(1, 2),
    ...SHARE.uint16(2),
    ...SHARE.int16(1),
    ...SHARE.uint16(2), //绝缘电阻R-
    ...SHARE.int16(5),
    ...SHARE.bitfield(2, 1),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint16(4),
    ...SHARE.bitfield(1, 1), //充电SOP有效校验标识
    ...SHARE.uint16(3),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint16(3),
    ...SHARE.uint32(6), //簇端最大允许充电功率
    ...SHARE.uint16(2),
    ...SHARE.int16(2),
    ...SHARE.bitfield(1, 1),
    ...SHARE.hex(2),
    ...SHARE.uint16(2),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint32(3),
    ...SHARE.uint16(4),
    ...SHARE.ascii(7, 9)
    //...SHARE.uint16(131)
  ],
  packSummary: [
    ...SHARE.bitfield(32, 1),
    ...SHARE.uint16(4),
    ...SHARE.bitfield(32, 1),
    ...SHARE.bitfield(32, 1),
    ...SHARE.bitfield(64, 1),
    ...SHARE.bitfield(64, 1),
    ...SHARE.bitfield(32, 1),
    ...SHARE.bitfield(224, 1),
    ...SHARE.bitfield(128, 1),
    ...SHARE.bitfield(2, 1)
    //...SHARE.uint16(154)
  ],
  powerOffData: [...SHARE.uint16(1), ...SHARE.uint32(5), ...SHARE.uint16(9)],
  dido: [
    ...SHARE.bitfield(1, 2),
    ...SHARE.bitfield(2, 3),
    ...SHARE.uint16(7),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint16(4),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint16(1),
    ...SHARE.bitfield(2, 8),
    ...SHARE.bitfield(4, 6),
    ...SHARE.bitfield(3, 1),
    ...SHARE.uint16(3),
    ...SHARE.bitfield(16, 1)
  ],
  cellOv: [...SHARE.bitfield(512, 1)],
  cellUv: [...SHARE.bitfield(512, 1)],
  cellChrgOt: [...SHARE.bitfield(512, 1)],
  cellChrgUt: [...SHARE.bitfield(512, 1)],
  cellDisChrgOt: [...SHARE.bitfield(512, 1)],
  cellDisChrgUt: [...SHARE.bitfield(512, 1)],
  cellSoch: [...SHARE.bitfield(512, 1)],
  cellSocl: [...SHARE.bitfield(512, 1)],
  allFaults: [...SHARE.bitfield(20, 1)],
  allReserveFaults: [...SHARE.bitfield(20, 1)],
  faultsSummary: [
    ...SHARE.bitfield(1, 2),
    ...SHARE.uint16(6),
    ...SHARE.bitfield(1, 2),
    ...SHARE.bitfield(3, 1),
    ...SHARE.uint16(3)
  ],
  offlineInfoSummary: [
    ...SHARE.bitfield(2, 3),
    ...SHARE.uint16(2),
    ...SHARE.bitfield(2, 2)
  ],
  offlineInfoCell: [...SHARE.bitfield(256, 1)],
  offlineInfoTemp: [...SHARE.bitfield(256, 1)],
  offlineInfoAfe: [...SHARE.bitfield(32, 1)],
  statusInfo: [
    ...SHARE.bitfield(2, 1),
    ...SHARE.uint16(2),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint16(3),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint16(3),
    ...SHARE.bitfield(10, 1)
  ],
  balancePassive: [...SHARE.bitfield(256, 1)],
  sysConfigBMUConfig: [
    ...SHARE.uint16(1),
    ...SHARE.uint16(1),
    ...SHARE.uint16(16),
    ...SHARE.uint16(16),
    ...SHARE.uint16(32),
    ...SHARE.uint16(8)
  ],
  sysConfigIndustrialMasterSlave: [
    ...SHARE.uint16(1),
    ...SHARE.bitfield(1, 1),
    ...SHARE.uint16(6)
  ],
  deviceSpecialFunctionConfig: [...SHARE.bitfield(1, 11)]
};
const MASTER_SLAVE_FAULT_ENABLE_BITS: BitConfig[] = [
  "交流故障信号",
  "烟感故障信号",
  "温感故障信号",
  "急停故障信号",
  "消防故障信号",
  "门禁故障信号",
  "SPD（防雷）故障信号"
].map(
  (bitName, bitOffset): BitConfig => ({
    regIdx: 0,
    bitOffset,
    bitLength: 1,
    bitName,
    bitValueType: "bitMapping",
    displayMode: "nameHighLightWithBitRaw",
    bitMapping: ENABLE_STATUS_MAP
  })
);

/** 一个寄存器一个枚举参数：用完整寄存器值查表 */
function regMappingBits(mapping: Record<number, string>): BitConfig[] {
  return [
    {
      regIdx: 0,
      bitOffset: 0,
      bitLength: 16,
      bitValueType: "regMapping",
      displayMode: "mappingValue",
      bitMapping: mapping
    }
  ];
}
/** 一个寄存器按位拆分：按位偏移和长度取字段值查表 */
function bitMappingConfig(
  bitOffset: number,
  bitLength: number,
  bitName: string,
  bitMapping: Record<number, string>
): BitConfig {
  return {
    regIdx: 0,
    bitOffset,
    bitLength,
    bitName,
    bitValueType: "bitMapping",
    displayMode: "mappingValue",
    bitMapping
  };
}

const EVENT_RECORD_MODE_MAPPING: Record<number, string> = {
  0x00: "简约模式",
  0x01: "详细模式"
};
const INTERNAL_TEST_MODE_MAPPING: Record<number, string> = {
  0: "关闭内测模式",
  1: "内测模式1（V、T）",
  2: "内测模式2（IACP）",
  3: "内测模式3（DO）",
  4: "预留",
  5: "预留",
  6: "预留",
  7: "预留",
  8: "预留",
  9: "预留"
};
const BALANCE_MODE_MAPPING: Record<number, string> = {
  0: "自动均衡",
  1: "手动均衡"
};
const OPERATION_MODE_MAPPING: Record<number, string> = {
  0x5bb5: "运维模式",
  0x1221: "非运维模式（默认）"
};
const PCS_TYPE_MAPPING: Record<number, string> = {
  0xffff: "无PCS",
  1: "星星PCS",
  2: "双一力PCS-01",
  3: "科华PCS",
  4: "汇川PCS-01"
};
const COOLING_DEVICE_TYPE_MAPPING: Record<number, string> = {
  0xffff: "无制冷设备",
  1: "柯诺威水冷机",
  2: "英维克",
  3: "埃森特交流空调",
  4: "英维克-EMW30-50-80",
  5: "均能水冷机-1"
};
const DEHUMIDIFIER_TYPE_MAPPING: Record<number, string> = {
  0xffff: "无除湿机设备",
  1: "除湿机-01",
  2: "02-除湿机-E-J-000113"
};
const FIRE_CONTROLLER_TYPE_MAPPING: Record<number, string> = {
  0xffff: "无消防控制器",
  1: "三沃力源（sanvalor）"
};
const DISABLE_CLUSTER_MAPPING: Record<number, string> = {
  0x5bb5: "禁止",
  0x1221: "启用（默认）"
};
const HOST_DIVISOR_MAPPING = Object.fromEntries(
  Array.from({ length: 16 }, (_, index) => [
    index,
    index === 0 ? "0（直接独立控制）" : String(index)
  ])
) as Record<number, string>;
const ABSENT_PRESENT_MAPPING: Record<number, string> = {
  0: "不存在",
  1: "存在"
};

const EVENT_RECORD_MODE_BITS = regMappingBits(EVENT_RECORD_MODE_MAPPING);
const INTERNAL_TEST_MODE_BITS = regMappingBits(INTERNAL_TEST_MODE_MAPPING);
const BALANCE_MODE_BITS = regMappingBits(BALANCE_MODE_MAPPING);
const OPERATION_MODE_BITS = regMappingBits(OPERATION_MODE_MAPPING);
const PCS_TYPE_BITS = regMappingBits(PCS_TYPE_MAPPING);
const COOLING_DEVICE_TYPE_BITS = regMappingBits(COOLING_DEVICE_TYPE_MAPPING);
const DEHUMIDIFIER_TYPE_BITS = regMappingBits(DEHUMIDIFIER_TYPE_MAPPING);
const FIRE_CONTROLLER_TYPE_BITS = regMappingBits(FIRE_CONTROLLER_TYPE_MAPPING);
const DISABLE_CLUSTER_BITS = regMappingBits(DISABLE_CLUSTER_MAPPING);
const SPECIAL_FUNCTION_ENABLE_BITS_1: BitConfig[] = [
  bitMappingConfig(0, 3, "簇压模式", {
    0: "高压采集模式（默认）",
    1: "单体电压累加模式",
    2: "预留",
    3: "预留"
  }),
  bitMappingConfig(3, 1, "BMU动力接插件温度", ABSENT_PRESENT_MAPPING),
  bitMappingConfig(4, 1, "BMU温度数据类型", {
    0: "普通模式",
    1: "高精度模式"
  }),
  bitMappingConfig(5, 2, "水冷机策略模式", {
    0: "户外柜",
    1: "工商业",
    2: "SiC",
    3: "预留"
  }),
  bitMappingConfig(7, 1, "高压箱是否存在", ABSENT_PRESENT_MAPPING),
  bitMappingConfig(8, 2, "特殊逻辑", {
    0: "正常逻辑",
    1: "SiC无接触器逻辑（无接触器控制和反馈，上电默认静置状态）",
    2: "预留",
    3: "预留"
  }),
  bitMappingConfig(10, 3, "柜内风扇控制判定模式", {
    0: "BCU最高温度",
    1: "非环境温度的平均温度",
    2: "BCU环境温度",
    3: "预留"
  }),
  bitMappingConfig(13, 1, "AFE铜排温度", ABSENT_PRESENT_MAPPING),
  bitMappingConfig(14, 2, "簇端动力接插温差模式", {
    0: "不处理",
    1: "只处理电池端接插件",
    2: "处理所有接插件",
    3: "只处理PCS端接插件"
  })
];
const SPECIAL_FUNCTION_ENABLE_BITS_2: BitConfig[] = [
  bitMappingConfig(0, 4, "柜内风扇控制-主机除数", HOST_DIVISOR_MAPPING),
  bitMappingConfig(4, 4, "液冷机组控制-主机除数", HOST_DIVISOR_MAPPING),
  bitMappingConfig(8, 4, "除湿机控制-主机除数", HOST_DIVISOR_MAPPING),
  bitMappingConfig(12, 4, "门禁检测-主机除数", HOST_DIVISOR_MAPPING)
];

/** systemSummary 数据类型列：长度 144，各段定义按协议（字段无规律） */
const PARAMS_PROPS: Record<string, IrregularProps> = {
  systemSummary: {
    dataName: [
      ...SHARE.namesSystemSummary("单体电压"),
      ...SHARE.namesSystemSummary("单体温度"),
      ...SHARE.namesSystemSummary("BMU电压"),
      ...SHARE.namesSystemSummary("BMU电路板温度"),
      ...SHARE.namesSystemSummary("单体SOC"),
      ...SHARE.namesSystemSummary("单体SOH"),
      ...SHARE.namesSystemSummary("动力接插件温度"),
      ...SHARE.namesSystemSummary("铜排温度")
      //...SHARE.reserved(16)
    ],
    dataClass: SHARE.namesSystemSummaryDataClass(),
    dataType: PARAMS_DATA_TYPE.systemSummary.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.systemSummary.map(
      item => item.dataWordLength
    ),
    dataMin: [
      ...SHARE.zero(16),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return -40;
        if (index == 12 || index == 13) return -40;
        else return 0;
      }),
      ...SHARE.zero(16),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return -40;
        if (index == 12 || index == 13) return -40;
        else return 0;
      }),
      ...SHARE.zero(32),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return -40;
        if (index == 12 || index == 13) return -40;
        else return 0;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return -40;
        if (index == 12 || index == 13) return -40;
        else return 0;
      })
      //...SHARE.zero(16)
    ],
    dataMax: [
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 5000;
        if (index == 12 || index == 13) return 5000;
        else return 65535;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 125;
        if (index == 12 || index == 13) return 125;
        else return 65535;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 5000;
        if (index == 12 || index == 13) return 5000;
        else return 65535;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 125;
        if (index == 12 || index == 13) return 125;
        else return 65535;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 100;
        if (index == 12 || index == 13) return 100;
        else return 65535;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 100;
        if (index == 12 || index == 13) return 100;
        else return 65535;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 125;
        if (index == 12 || index == 13) return 125;
        else return 65535;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 125;
        if (index == 12 || index == 13) return 125;
        else return 65535;
      })
      // ...SHARE.max65535(16)
    ],
    dataRes: [
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.001;
        if (index == 12 || index == 13) return 0.001;
        else return 1;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.1;
        if (index == 12 || index == 13) return 0.1;
        else return 1;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.1;
        if (index == 12 || index == 13) return 0.1;
        else return 1;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.1;
        if (index == 12 || index == 13) return 0.1;
        else return 1;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.1;
        if (index == 12 || index == 13) return 0.1;
        else return 1;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.1;
        if (index == 12 || index == 13) return 0.1;
        else return 1;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.1;
        if (index == 12 || index == 13) return 0.1;
        else return 1;
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return 0.1;
        if (index == 12 || index == 13) return 0.1;
        else return 1;
      })
      // ...SHARE.res1(16)
    ],
    dataUnit: [
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "mV";
        if (index == 12 || index == 13) return "mV";
        else return "";
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "℃";
        if (index == 12 || index == 13) return "℃";
        else return "";
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "mV";
        if (index == 12 || index == 13) return "mV";
        else return "";
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "℃";
        if (index == 12 || index == 13) return "℃";
        else return "";
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "%";
        if (index == 12 || index == 13) return "%";
        else return "";
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "%";
        if (index == 12 || index == 13) return "%";
        else return "";
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "℃";
        if (index == 12 || index == 13) return "℃";
        else return "";
      }),
      ...Array.from({ length: 16 }, (_, index) => {
        if (index % 2 == 0 && index <= 11) return "℃";
        if (index == 12 || index == 13) return "℃";
        else return "";
      })
      // ...SHARE.empty(16)
    ] as UnitType[]
  },
  clusterSummary: {
    dataName: [
      "AFE总数",
      "电池总数",
      "温度总数",
      "系统当前状态",
      "模拟量故障总等级",
      "簇压",
      "预充电压",
      "簇电流",
      "绝缘电阻R+",
      "绝缘电阻R-",
      "温度1",
      "温度2",
      "温度3",
      "温度4",
      "温度5",
      "系统总状态位",
      "系统控制动作状态",
      "预留",
      "簇SOC",
      "簇SOH",
      "簇SOE",
      "充电SOP有效校验标识",
      "充电SOP",
      "充电SOP-MAP表坐标列",
      "充电SOP-MAP表坐标行",
      "放电SOP有效校验标识",
      "放电SOP",
      "放电SOP-MAP表坐标列",
      "放电SOP-MAP表坐标行",
      "最大允许充电功率",
      "最大允许放电功率",
      "单次充电电量",
      "单次放电电量",
      "单次充电容量",
      "单次放电容量",
      "簇真实SOC",
      "OCV执行次数",
      "动力接插件电池测温差值",
      "动力接插件PCS测温差值",
      "CAN霍尔传感器状态信息",
      "CAN霍尔传感器名称",
      "CAN霍尔传感器软件版本",
      "预留",
      "预留",
      "系统状态",
      "周期任务堆栈大小",
      "系统堆栈空间",
      "系统堆栈最小空间",
      "可配置默认参数剩余次数",
      "预留",
      "预留",
      "预留",
      "BCU产品编码",
      "BCU硬件版本号",
      "BCU软件版本号",
      "BCU-BOOT版本号",
      "BCU-BAU协议版本号",
      "BCU-BMU协议版本号",
      "BCU事件记录版本号",
      "BCU-sox算法版本号",
      "可配置默认参数版本号"
      //...SHARE.reserved(131)
    ],
    dataType: PARAMS_DATA_TYPE.clusterSummary.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.clusterSummary.map(
      item => item.dataWordLength
    ),
    dataRes: [
      ...SHARE.res1(5),
      ...SHARE.res01(3),
      ...SHARE.res1(2),
      ...SHARE.res01(5),
      ...SHARE.res1(3),
      ...SHARE.res01(3), //簇SOC
      ...SHARE.res1(1),
      ...SHARE.res01(1), //充电SOP
      ...SHARE.res1(3),
      ...SHARE.res01(1),
      ...SHARE.res1(2), //放电SOP-MAP表坐标行
      ...SHARE.res01(2),
      ...SHARE.res001(4),
      ...SHARE.res01(1), //簇真实SOC
      ...SHARE.res1(1),
      ...SHARE.res01(2), //簇端动力接插件PCS测温差值
      ...SHARE.res1(6),
      ...SHARE.res1024(3),
      ...SHARE.res1(13)
      //...SHARE.res1(153)
    ],
    dataOffset: /* SHARE.zero(192) */ SHARE.zero(61),
    dataBitConfig: [
      ...SHARE.null(3),
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 16,
          bitValueType: "regMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "静置",
            1: "充电",
            2: "放电",
            3: "开路",
            4: "接触器自检"
          }
        }
      ],
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 16,
          bitValueType: "regMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "无故障",
            1: "严重故障",
            2: "一般故障",
            3: "轻微故障"
          }
        }
      ],
      ...SHARE.null(10),
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 1,
          bitName: "静置",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未静置",
            1: "静置"
          }
        },
        {
          regIdx: 0,
          bitOffset: 1,
          bitLength: 1,
          bitName: "充电",
          displayMode: "nameHighLightWithBitRaw",
          bitValueType: "bitMapping",
          bitMapping: {
            0: "未充电",
            1: "充电"
          }
        },
        {
          regIdx: 0,
          bitOffset: 2,
          bitLength: 1,
          bitName: "放电",
          displayMode: "nameHighLightWithBitRaw",
          bitValueType: "bitMapping",
          bitMapping: {
            0: "未放电",
            1: "放电"
          }
        },
        {
          regIdx: 0,
          bitOffset: 3,
          bitLength: 1,
          bitName: "禁充",
          displayMode: "nameHighLightWithBitRaw",
          bitValueType: "bitMapping",
          bitMapping: {
            0: "未禁充",
            1: "禁充"
          }
        },
        {
          regIdx: 0,
          bitOffset: 4,
          bitLength: 1,
          bitName: "禁放",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未禁放",
            1: "禁放"
          }
        },
        {
          regIdx: 0,
          bitOffset: 5,
          bitLength: 1,
          bitName: "禁充禁放",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未禁充禁放",
            1: "禁充禁放"
          }
        },
        {
          regIdx: 0,
          bitOffset: 6,
          bitLength: 1,
          bitName: "告警",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未告警",
            1: "告警"
          }
        },
        {
          regIdx: 0,
          bitOffset: 7,
          bitLength: 1,
          bitName: "故障",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未故障",
            1: "故障"
          }
        },
        {
          regIdx: 0,
          bitOffset: 8,
          bitLength: 1,
          bitName: "充电功率锁存",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未充电功率锁存中",
            1: "充电功率锁存中"
          }
        },
        {
          regIdx: 0,
          bitOffset: 9,
          bitLength: 1,
          bitName: "放电功率锁存",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未放电功率锁存中",
            1: "放电功率锁存中"
          }
        },
        {
          regIdx: 0,
          bitOffset: 10,
          bitLength: 1,
          bitName: "充电指令",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未接收到充电指令",
            1: "接收到充电指令"
          }
        },
        {
          regIdx: 0,
          bitOffset: 11,
          bitLength: 1,
          bitName: "充电指令完成",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "充电闭合未完成",
            1: "充电闭合完成"
          }
        },
        {
          regIdx: 0,
          bitOffset: 12,
          bitLength: 1,
          bitName: "放电指令",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未接收到放电指令",
            1: "接收到放电指令"
          }
        },
        {
          regIdx: 0,
          bitOffset: 13,
          bitLength: 1,
          bitName: "放电指令完成",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "放电闭合未完成",
            1: "放电闭合完成"
          }
        },
        {
          regIdx: 0,
          bitOffset: 14,
          bitLength: 1,
          bitName: "脱离母线指令",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "未接收到脱离母线指令",
            1: "接收到脱离母线指令"
          }
        },
        {
          regIdx: 0,
          bitOffset: 15,
          bitLength: 1,
          bitName: "脱离母线指令完成",
          bitValueType: "bitMapping",
          displayMode: "nameHighLightWithBitRaw",
          bitMapping: {
            0: "断开接触器未完成",
            1: "断开接触器完成"
          }
        },
        {
          regIdx: 1,
          bitOffset: 0,
          bitLength: 1,
          bitName: "运维模式",
          bitValueType: "bitMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "非运维模式",
            1: "运维模式"
          }
        },
        {
          regIdx: 1,
          bitOffset: 1,
          bitLength: 1,
          bitName: "测试模式",
          bitValueType: "bitMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "正常模式",
            1: "测试模式"
          }
        },
        {
          regIdx: 1,
          bitOffset: 2,
          bitLength: 1,
          bitName: "初始化状态",
          bitValueType: "bitMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "初始化完成",
            1: "正在初始化"
          }
        }
      ],
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 2,
          bitName: "高压允许闭合状态",
          bitValueType: "bitMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "高压初始化中",
            1: "不允许闭合高压",
            2: "允许闭合高压"
          }
        },
        {
          regIdx: 0,
          bitOffset: 2,
          bitLength: 2,
          bitName: "分励脱扣动作",
          bitValueType: "bitMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "分励脱扣初始化中",
            1: "未执行脱扣动作",
            2: "已执行脱扣动作"
          }
        }
      ],
      ...SHARE.null(4),
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 16,
          bitValueType: "regMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0x5bb5: "有效",
            0x1221: "无效"
          }
        }
      ],
      ...SHARE.null(3),
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 16,
          bitValueType: "regMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0x5bb5: "有效",
            0x1221: "无效"
          }
        }
      ],
      ...SHARE.null(13),
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 1,
          bitName: "故障指示",
          bitValueType: "bitMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "无故障",
            1: "有故障"
          }
        },
        {
          regIdx: 0,
          bitOffset: 1,
          bitLength: 7,
          bitValueType: "bitMapping",
          displayMode: "mappingValue",
          bitName: "故障信息",
          bitMapping: {
            1: "存储错误",
            2: "过流检测",
            3: "通量间的振荡时间未超过20ms",
            4: "时钟源",
            5: "电源电压超过范围",
            6: "硬件默认ADC通道",
            7: "新数据不可用",
            8: "硬件默认DAC阈值",
            9: "硬件默认参考电压"
          }
        }
      ],
      ...SHARE.null(4),
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 16,
          bitValueType: "regMapping",
          displayMode: "mappingValue",
          bitMapping: {
            0: "系统正常",
            1: "系统重启"
          }
        }
      ],
      ...SHARE.null(16)
      // ...SHARE.null(147)
    ],
    dataUnit: [
      ...SHARE.empty(5),
      ...SHARE.unitV(2),
      ...SHARE.unitA(1),
      ...SHARE.unitKΩ(2),
      ...SHARE.unitTemp(5),
      ...SHARE.empty(3),
      ...SHARE.unitPct(3),
      ...SHARE.empty(1),
      ...SHARE.unitPct(1),
      ...SHARE.empty(3),
      ...SHARE.unitPct(1),
      ...SHARE.empty(2),
      ...SHARE.unitKW(2),
      ...SHARE.unitKWh(2),
      ...SHARE.unitAh(2),
      ...SHARE.unitPct(1),
      ...SHARE.empty(1),
      ...SHARE.unitTemp(2),
      ...SHARE.empty(6),
      ...SHARE.unitKB(3),
      //...SHARE.empty(144)
      ...SHARE.empty(13)
    ] as UnitType[]
  },
  packSummary: {
    dataName: [
      "单向菊花链断连位置",
      "BMU失联数量",
      "AFE失联数量",
      "电芯电压断线数量",
      "电芯温度断线数量",
      "BMU电压",
      "BMU电路板温度",
      "动力接插件温度",
      "BMU版本号",
      "BMU-SOC",
      "BMU产品编码",
      "铜排温度",
      "BMU重启标志"
      //...SHARE.reserved(154)
    ],
    dataType: PARAMS_DATA_TYPE.packSummary.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.packSummary.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from({ length: 32 }, (_, idex): BitConfig[] => {
        return [
          {
            regIdx: 0,
            bitOffset: 0,
            bitLength: 1,
            bitName: `BMU${idex + 1}断联位置-正向`,
            bitValueType: "bitValue"
          },
          {
            regIdx: 1,
            bitOffset: 8,
            bitLength: 1,
            bitName: `BMU${idex + 1}断联位置-反向`,
            bitValueType: "bitValue"
          }
        ];
      }).flat(),
      ...SHARE.null(4),
      Array.from({ length: 32 }, (_, index) => {
        return {
          regIdx: index,
          bitName: `BMU${index + 1}`,
          regType: "uint16",
          bitValueType: "regValue"
        };
      }),
      Array.from({ length: 32 }, (_, index) => {
        return {
          regIdx: index,
          bitName: `BMU${index + 1}`,
          regType: "int16",
          bitValueType: "regValue"
        };
      }),
      SHARE.namesConnectT(32).map((item, index) => {
        return {
          regIdx: index,
          bitName: item,
          regType: "int16",
          bitValueType: "regValue"
        };
      }),
      SHARE.namesBmuVersion(32).map((item, index) => {
        if (index % 2 == 0) {
          return {
            regIdx: index,
            bitName: item,
            bitValueType: "regValueHex"
          };
        }
        return {
          regIdx: index,
          bitName: item,
          bitValueType: "regValueAscii"
        };
      }),
      Array.from({ length: 32 }, (_, index) => {
        return {
          regIdx: index,
          bitOffset: 0,
          bitLength: 16,
          regType: "uint16",
          bitName: `BMU${index + 1}`,
          bitValueType: "regValue"
        };
      }),
      Array.from({ length: 32 }, (_, index): BitConfig => {
        return {
          regIdx: index * 7,
          regLength: 7,
          bitName: `BMU${index + 1}产品编码`,
          bitValueType: "regValueHex"
        };
      }),
      Array.from({ length: 128 }, (_, index) => {
        return {
          regIdx: index,
          bitOffset: 0,
          bitLength: 16,
          regType: "int16",
          bitName: `AFE${index + 1}`,
          bitValueType: "regValue"
        };
      }),
      //...SHARE.null(388),
      [
        ...Array.from({ length: 16 }, (_, index): BitConfig => {
          return {
            regIdx: 0,
            bitOffset: 0,
            bitLength: 1,
            bitName: `BMU${index + 1}`,
            bitValueType: "bitMapping",
            bitMapping: {
              0: "重启初始化完成",
              1: "重启初始化中"
            }
          };
        }),
        ...Array.from({ length: 16 }, (_, index): BitConfig => {
          return {
            regIdx: 1,
            bitOffset: 0,
            bitLength: 1,
            bitName: `BMU${index + 17}`,
            bitValueType: "bitMapping",
            bitMapping: {
              0: "重启初始化完成",
              1: "重启初始化中"
            }
          };
        })
      ].flat()
      //...SHARE.null(154)
    ],
    dataRes: [
      ...SHARE.res1(5),
      ...SHARE.res01(3),
      ...SHARE.res1(1), //BMU版本号
      ...SHARE.res01(1), //BMU SOC
      ...SHARE.res1(1), //BMU产品编码
      ...SHARE.res01(1), //铜排温度
      ...SHARE.res1(1) //BMU重启标志
      //...SHARE.res1(155)
    ],
    dataOffset: /* SHARE.zero(544) */ SHARE.zero(13),
    dataUnit: [
      ...SHARE.empty(5),
      ...SHARE.unitV(1),
      ...SHARE.unitTemp(2),
      ...SHARE.empty(1),
      ...SHARE.unitPct(1),
      ...SHARE.empty(1),
      ...SHARE.unitTemp(1),
      ...SHARE.empty(1)
      /*    ...SHARE.empty(155) */
    ] as UnitType[]
  },
  powerOffData: {
    dataName: [
      "充电效率",
      "可用电量",
      "累计充电电量",
      "累计放电电量",
      "累计充电容量",
      "累计放电容量",
      ...SHARE.reserved(3),
      "故障保护次数",
      "电压越限次数",
      "温度越限次数",
      ...SHARE.reserved(3)
    ],
    dataType: PARAMS_DATA_TYPE.powerOffData.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.powerOffData.map(
      item => item.dataWordLength
    ),
    dataBitConfig: SHARE.null(15),
    dataRes: [...SHARE.res001(2), ...SHARE.res1(13)],
    dataOffset: SHARE.zero(15),
    dataUnit: [
      ...SHARE.unitPct(1),
      ...SHARE.unitKWh(3),
      ...SHARE.unitAh(2),
      ...SHARE.empty(9)
    ]
  },
  dido: {
    dataName: [
      "系统DI输入状态",
      "系统DO驱动状态",
      "BMU-DI1输入状态",
      "BMU-DI2输入状态",
      "BMU-DI3输入状态",
      ...SHARE.reserved(7),
      "硬件状态",
      ...SHARE.reserved(4),
      "常规故障一级状态",
      "预留",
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
      ...SHARE.reserved(3),
      "铜排过温"
    ],
    dataType: PARAMS_DATA_TYPE.dido.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.dido.map(item => item.dataWordLength),
    dataBitConfig: [
      Array.from({ length: 11 }, (_, index) => {
        return {
          regIdx: 0,
          bitOffset: index,
          bitLength: 1,
          bitName: `DI${index + 1}`,
          bitValueType: "bitValue"
        };
      }),
      Array.from({ length: 9 }, (_, index) => {
        return {
          regIdx: 0,
          bitOffset: index,
          bitLength: 1,
          bitName: `DO${index + 1}`,
          bitValueType: "bitValue"
        };
      }),
      Array.from({ length: 32 }, (_, index) => ({
        regIdx: index < 16 ? 0 : 1,
        bitOffset: index % 16,
        bitLength: 1,
        bitName: `BMU${index + 1}-DI1`,
        bitValueType: "bitValue"
      })),
      Array.from({ length: 32 }, (_, index) => ({
        regIdx: index < 16 ? 0 : 1,
        bitOffset: index % 16,
        bitLength: 1,
        bitName: `BMU${index + 1}-DI2`,
        bitValueType: "bitValue"
      })),
      Array.from({ length: 32 }, (_, index) => ({
        regIdx: index < 16 ? 0 : 1,
        bitOffset: index % 16,
        bitLength: 1,
        bitName: `BMU${index + 1}-DI3`,
        bitValueType: "bitValue"
      })),
      ...SHARE.null(7),
      [
        {
          regIdx: 0,
          bitOffset: 0,
          bitLength: 1,
          bitName: "CAN1通讯状态",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 1,
          bitLength: 1,
          bitName: "CAN2通讯状态",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 2,
          bitLength: 1,
          bitName: "CAN3通讯状态",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 3,
          bitLength: 1,
          bitName: "预留",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 4,
          bitLength: 1,
          bitName: "RS485-1通讯状态",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 5,
          bitLength: 1,
          bitName: "RS485-2通讯状态",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 6,
          bitLength: 1,
          bitName: "RS485-3通讯状态",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 7,
          bitLength: 1,
          bitName: "预留",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 8,
          bitLength: 1,
          bitName: "预留",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 9,
          bitLength: 1,
          bitName: "Ethernet1通讯状态",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 10,
          bitLength: 1,
          bitName: "预留",
          bitValueType: "bitMapping",
          bitMapping: HARDWARE_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 11,
          bitLength: 1,
          bitName: "主正接触状态",
          bitValueType: "bitMapping",
          bitMapping: CONTACTOR_STATU_MAP
        },
        {
          regIdx: 0,
          bitOffset: 12,
          bitLength: 1,
          bitName: "主负接触状态",
          bitValueType: "bitMapping",
          bitMapping: CONTACTOR_STATU_MAP
        }
      ],
      ...SHARE.null(4),
      Array.from({ length: 16 }, (_, index): BitConfig => {
        const bitNames = [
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
          "其他故障",
          "BMU-1号动力接插件过温",
          "BMU-2号动力接插件过温",
          "铜排过温"
        ];
        return {
          regIdx: 0,
          bitOffset: index,
          bitLength: 1,
          bitName: bitNames[index],
          bitValueType: "bitMapping",
          bitMapping: FAULT_EXIT_STATUS_MAP,
          alarmLevel: 1
        };
      }),
      ...SHARE.null(1),
      ...Array.from({ length: 8 }, () =>
        Array.from(
          { length: 32 },
          (_, index): BitConfig => ({
            regIdx: index < 16 ? 0 : 1,
            bitOffset: index % 16,
            bitLength: 1,
            bitName: `BMU${index + 1}`,
            bitValueType: "bitMapping",
            bitMapping: FAULT_EXIT_STATUS_MAP,
            alarmLevel: 2,
            alarmClass: "cell"
          })
        )
      ),
      ...Array.from({ length: 6 }, () =>
        Array.from({ length: 32 }, (_, index): BitConfig => {
          // 每个 BMU 占 2 个 bit，计算在整个 64 位中的起始 bit 位置
          const totalBitOffset = index * 2;
          // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
          const regIdx = Math.floor(totalBitOffset / 16);
          // 在寄存器内的 bit 偏移：对 16 取余
          const bitOffset = totalBitOffset % 16;
          return {
            regIdx, // 0 ~ 3
            bitOffset, // 0, 2, 4, ..., 14
            bitLength: 2, // 每个 BMU 占 2 位
            bitName: `BMU${index + 1}`,
            bitValueType: "bitMapping",
            bitMapping: ALARM_LEVEL_MAP,
            alarmLevel: 2,
            alarmClass: "bmu"
          };
        })
      ),
      [
        "单体压差过大故障",
        "单体温差过大故障",
        "SOC差异过大故障",
        "BMU压差过大故障",
        "簇端过压故障",
        "簇端欠压故障",
        "绝缘电阻正对地故障",
        "绝缘电阻负对地故障",
        "充电过流故障",
        "放电过流故障",
        "RT1过温故障",
        "RT2过温故障",
        "RT3过温故障",
        "RT4过温故障",
        "RT5过温故障",
        "BMU动力接插件温差故障",
        "簇端动力接插件温差故障"
      ].map((item, index): BitConfig => {
        const totalBitOffset = index * 2;
        const regIdx = Math.floor(totalBitOffset / 16);
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx,
          bitOffset,
          bitLength: 2,
          bitName: item,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 1,
          alarmClass: "cluster"
        };
      }),
      ...SHARE.null(3),
      Array.from({ length: 128 }, (_, index): BitConfig => {
        // 每个 BMU 占 2 个 bit，计算在整个 64 位中的起始 bit 位置
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 afe 占 2 位
          bitName: `AFE${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 2,
          alarmClass: "afe"
        };
      })
    ]
  },
  cellOv: {
    dataName: ["单体过压"],
    dataType: PARAMS_DATA_TYPE.cellOv.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellOv.map(item => item.dataWordLength),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Cell${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  cellUv: {
    dataName: ["单体欠压"],
    dataType: PARAMS_DATA_TYPE.cellUv.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellUv.map(item => item.dataWordLength),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Cell${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  cellChrgOt: {
    dataName: ["充电单体过温"],
    dataType: PARAMS_DATA_TYPE.cellChrgOt.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellChrgOt.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Temp${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  cellChrgUt: {
    dataName: ["充电单体欠温"],
    dataType: PARAMS_DATA_TYPE.cellChrgUt.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellChrgUt.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Temp${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  cellDisChrgOt: {
    dataName: ["放电单体过温"],
    dataType: PARAMS_DATA_TYPE.cellDisChrgOt.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellDisChrgOt.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Temp${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  cellDisChrgUt: {
    dataName: ["放电单体欠温"],
    dataType: PARAMS_DATA_TYPE.cellDisChrgUt.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellDisChrgUt.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Temp${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  cellSoch: {
    dataName: ["单体SOC过高"],
    dataType: PARAMS_DATA_TYPE.cellSoch.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellSoch.map(item => item.dataWordLength),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Cell${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  cellSocl: {
    dataName: ["单体SOC过低"],
    dataType: PARAMS_DATA_TYPE.cellSocl.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.cellSocl.map(item => item.dataWordLength),
    dataBitConfig: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const regIdx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx, // 0 ~ 3
          bitOffset, // 0, 2, 4, ..., 14
          bitLength: 2, // 每个 cell 占 2 位
          bitName: `Cell${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP,
          alarmLevel: 3,
          alarmClass: "cell"
        };
      })
    ]
  },
  allFaults: {
    dataName: ["全部故障"],
    dataType: PARAMS_DATA_TYPE.allFaults.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.allFaults.map(item => item.dataWordLength),
    dataBitConfig: [
      Array.from({ length: 320 }, (_, index) => {
        const regIdx = Math.floor(index / 16);
        const bitOffset = index % 16;
        const bitName = CONFIG_FAULT_ACTION?.faultsMapZh?.[index + 1] ?? "预留";
        return {
          regIdx,
          bitOffset,
          bitLength: 1,
          bitGlobalIdx: index,
          bitName,
          bitValueType: "bitMapping",
          bitMapping: FAULT_EXIT_STATUS_MAP
        };
      })
    ]
  },
  allReserveFaults: {
    dataName: ["全部保留故障"],
    dataType: PARAMS_DATA_TYPE.allReserveFaults.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.allReserveFaults.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from({ length: 320 }, (_, index) => {
        const regIdx = Math.floor(index / 16);
        const bitOffset = index % 16;
        const bitName = `保留-${CONFIG_FAULT_ACTION?.faultsMapZh?.[index + 1] ?? "预留"}`;
        return {
          regIdx,
          bitOffset,
          bitLength: 1,
          bitGlobalIdx: index,
          bitName,
          bitValueType: "bitMapping",
          bitMapping: FAULT_EXIT_STATUS_MAP
        };
      })
    ]
  },
  faultsSummary: {
    dataName: [
      "接触器详细故障",
      "无效值故障",
      ...SHARE.reserved(6),
      "单体总故障",
      "pack总故障",
      "簇总故障",
      ...SHARE.reserved(3)
    ],
    dataType: PARAMS_DATA_TYPE.faultsSummary.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.faultsSummary.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      [
        "主正接触器反馈故障",
        "主正接触器高边驱动反馈故障",
        "主正接触器氧化",
        "主正接触器黏连",
        "主正接触器故障汇总",
        "主负接触器反馈故障",
        "主负接触器高边驱动反馈故障",
        "主负接触器氧化",
        "主负接触器黏连",
        "主负接触器故障汇总",
        "预充接触器反馈故障",
        "预充接触器高边驱动反馈故障",
        "预充接触器氧化",
        "预充接触器黏连",
        "预充接触器故障汇总"
      ].map((item, index): BitConfig => {
        return {
          regIdx: 0,
          bitOffset: index,
          bitLength: 1,
          bitName: item,
          bitValueType: "bitMapping",
          bitMapping: FAULT_EXIT_STATUS_MAP
        };
      }),
      [
        "单体电压无效",
        "单体温度无效",
        "单体SOC无效",
        "包电压无效",
        "BMU板载温度无效",
        "动力接插件1温度无效",
        "动力接插件2温度无效",
        "簇温度1无效",
        "簇温度2无效",
        "簇温度3无效",
        "簇温度4无效",
        "簇温度5无效",
        "铜排温度无效"
      ].map((item, index): BitConfig => {
        return {
          regIdx: 0,
          bitOffset: index,
          bitLength: 1,
          bitName: item,
          bitValueType: "bitMapping",
          bitMapping: FAULT_EXIT_STATUS_MAP
        };
      }),
      ...SHARE.null(6),
      [
        "单体电压过压",
        "单体电压欠压",
        "单体充电过温",
        "单体充电欠温",
        "单体放电过温",
        "单体放电欠温",
        "单体soc过高",
        "单体soc过低"
      ].map((item, index): BitConfig => {
        return {
          regIdx: 0,
          bitOffset: index * 2,
          bitLength: 2,
          bitName: item,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP
        };
      }),
      [
        "pack电压过压",
        "pack电压过低",
        "pack温度过温",
        "pack温度欠温",
        "1号动力接插件过温",
        "2号动力接插件过温",
        "铜排过温"
      ].map((item, index): BitConfig => {
        return {
          regIdx: 0,
          bitOffset: index % 8,
          bitLength: 2,
          bitName: item,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP
        };
      }),
      [
        "单体电池压差过大",
        "单体电池温差过大",
        "SOC差异过大",
        "BMU压差过大",
        "簇端过压",
        "簇端欠压",
        "绝缘电阻正对地过低",
        "绝缘电阻负对地过低",
        "充电过流",
        "放电过流",
        "RT1过温",
        "RT2过温",
        "RT3过温",
        "RT4过温",
        "RT5过温",
        "BMU动力接插件温差过大",
        "簇端动力接插件温差过大"
      ].map((item, index): BitConfig => {
        const totalBitOffset = index * 2;
        const regIdx = Math.floor(totalBitOffset / 16);
        const bitOffset = totalBitOffset % 16;
        return {
          regIdx,
          bitOffset,
          bitLength: 2,
          bitName: item,
          bitValueType: "bitMapping",
          bitMapping: ALARM_LEVEL_MAP
        };
      }),
      ...SHARE.null(3)
    ]
  },
  offlineInfoSummary: {
    dataName: [
      "BMU失联状态",
      "BMU-1号动力接插件温度掉线状态",
      "BMU-2号动力接插件温度掉线状态",
      "预留",
      "预留",
      "电压采集掉线信息一级点表",
      "温度采集掉线信息一级点表"
    ],
    dataType: PARAMS_DATA_TYPE.offlineInfoSummary.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.offlineInfoSummary.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      ...Array.from({ length: 3 }, () =>
        Array.from(
          { length: 32 },
          (_, index): BitConfig => ({
            regIdx: index < 16 ? 0 : 1,
            bitOffset: index % 16,
            bitLength: 1,
            bitName: `BMU${index + 1}`,
            bitValueType: "bitMapping",
            bitMapping: LOST_STATUS_MAP
          })
        )
      ),
      ...SHARE.null(2),
      ...Array.from({ length: 2 }, () =>
        Array.from(
          { length: 32 },
          (_, index): BitConfig => ({
            regIdx: index < 16 ? 0 : 1,
            bitOffset: index % 16,
            bitLength: 1,
            bitName: `BMU${index + 1}`,
            bitValueType: "bitMapping",
            bitMapping: OFFLINE_STATUS_MAP
          })
        )
      )
    ]
  },
  offlineInfoCell: {
    dataName: ["电压采集掉线信息"],
    dataType: PARAMS_DATA_TYPE.offlineInfoCell.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.offlineInfoCell.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from(
        { length: 4096 },
        (_, index): BitConfig => ({
          regIdx: Math.floor(index / 16),
          bitOffset: index % 16,
          bitLength: 1,
          bitName: `Cell${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: OFFLINE_STATUS_MAP
        })
      )
    ]
  },
  offlineInfoTemp: {
    dataName: ["温度采集掉线信息"],
    dataType: PARAMS_DATA_TYPE.offlineInfoTemp.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.offlineInfoTemp.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from(
        { length: 4096 },
        (_, index): BitConfig => ({
          regIdx: Math.floor(index / 16),
          bitOffset: index % 16,
          bitLength: 1,
          bitName: `Temp${index + 1}`,
          bitValueType: "bitMapping",
          bitMapping: OFFLINE_STATUS_MAP
        })
      )
    ]
  },
  offlineInfoAfe: {
    dataName: ["AFE失联状态"],
    dataType: PARAMS_DATA_TYPE.offlineInfoAfe.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.offlineInfoAfe.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from({ length: 512 }, (_, index): BitConfig => {
        const bmuIndex = Math.floor(index / 16) + 1;
        const afeIndexInBMU = (index % 16) + 1;
        return {
          // 每个 BMU 占 1 个寄存器（16 个 AFE 槽位），不能固定在 0/1 号寄存器
          regIdx: Math.floor(index / 16),
          bitOffset: index % 16,
          bitLength: 1,
          bitName: `BMU${bmuIndex}-AFE${afeIndexInBMU}`,
          bitValueType: "bitMapping",
          bitMapping: LOST_STATUS_MAP,
          afeIndexInBMU
        };
      })
    ]
  },
  statusInfo: {
    dataName: [
      "DI信号状态",
      "预留",
      "预留",
      "DO驱动反馈状态",
      "预留",
      "预留",
      "预留",
      "DO控制状态",
      "预留",
      "预留",
      "预留",
      "温度信息"
    ],
    dataType: PARAMS_DATA_TYPE.statusInfo.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.statusInfo.map(
      item => item.dataWordLength
    ),
    dataRes: [...SHARE.res1(11), ...SHARE.res01(1)],
    dataBitConfig: [
      [
        "主正接触器反馈",
        "主负接触器反馈",
        "预充接触器反馈",
        "隔离开关反馈",
        "断路器反馈",
        "风扇反馈",
        "直流供电KM反馈",
        "门禁反馈",
        "SPD反馈",
        "交流电压反馈",
        "烟感反馈",
        "消防反馈",
        "温感反馈",
        "排风系统反馈",
        "辅助断路器反馈",
        "氢气探测器反馈",
        "MSD反馈",
        "急停反馈",
        "柜体风机反馈",
        "熔断器反馈",
        "DC断路器反馈",
        "熔断器反馈"
      ].map((item, index): BitConfig => {
        const regIdx = Math.floor(index / 16);
        const bitOffset = index % 16;
        return {
          regIdx,
          bitOffset,
          bitLength: 1,
          bitName: item,
          bitValueType: "bitValue"
        };
      }),
      ...SHARE.null(2),
      [
        "主正接触器高边驱动反馈",
        "主负接触器高边驱动反馈",
        "预充接触器高边驱动反馈",
        "绿灯高边驱动反馈",
        "黄灯高边驱动反馈",
        "红灯高边驱动反馈",
        "风扇高边驱动反馈",
        "主断分励脱扣高边驱动反馈",
        "直流供电KM高边驱动反馈",
        "pcs封波高边驱动反馈",
        "辅助断路器高边驱动反馈",
        "排风系统高边驱动反馈",
        "柜体风机高边驱动反馈",
        "DC断路器高边驱动反馈",
        "故障输出高边反馈"
      ].map((item, index): BitConfig => {
        const regIdx = Math.floor(index / 16);
        const bitOffset = index % 16;
        return {
          regIdx,
          bitOffset,
          bitLength: 1,
          bitName: item,
          bitValueType: "bitValue"
        };
      }),
      ...SHARE.null(3),
      [
        "主正接触器高边驱动反馈",
        "主负接触器高边驱动反馈",
        "预充接触器高边驱动反馈",
        "绿灯高边驱动反馈",
        "黄灯高边驱动反馈",
        "红灯高边驱动反馈",
        "风扇高边驱动反馈",
        "主断分励脱扣高边驱动反馈",
        "直流供电KM高边驱动反馈",
        "pcs封波高边驱动反馈",
        "辅助断路器高边驱动反馈",
        "排风系统高边驱动反馈",
        "柜体风机高边驱动反馈",
        "DC断路器高边驱动反馈",
        "故障输出高边反馈"
      ].map((item, index): BitConfig => {
        const regIdx = Math.floor(index / 16);
        const bitOffset = index % 16;
        return {
          regIdx,
          bitOffset,
          bitLength: 1,
          bitName: item,
          bitValueType: "bitValue"
        };
      }),
      ...SHARE.null(3),
      Array.from({ length: 10 }, (_, index) => {
        const regIdx = index;
        const bitValueType = index % 2 === 0 ? "regMapping" : "regValue";
        const bitName =
          index % 2 === 0
            ? `RT${Math.ceil((index + 1) / 2)}-信号名称`
            : `RT${Math.ceil((index + 1) / 2)}-温度值`;
        const hasBitMapping = index % 2 === 0 ? true : false;
        const regType = index % 2 === 0 ? "uint16" : "int16";
        return {
          regIdx,
          bitOffset: 0,
          bitLength: 16,
          bitName,
          bitValueType,
          regType,
          ...(hasBitMapping ? { bitMapping: CONFIG_RT_MAP } : {})
        };
      })
    ]
  },
  balancePassive: {
    dataName: ["强制均衡状态"],
    dataType: PARAMS_DATA_TYPE.balancePassive.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.balancePassive.map(
      item => item.dataWordLength
    ),
    dataBitConfig: [
      Array.from(
        { length: 4096 },
        (_, index): BitConfig => ({
          regIdx: Math.floor(index / 16),
          bitOffset: index % 16,
          bitLength: 1,
          bitName: `Cell${index + 1}`,
          bitValueType: "bitValue"
        })
      )
    ]
  },
  sysConfigBMUConfig: {
    dataName: [
      "BMU总数量",
      "BMU下AFE数量",
      ...names("AFE下电池数量", 16),
      ...names("AFE下温度数量", 16),
      ...names("虚拟电池偏移位置", 32),
      ...SHARE.reserved(8)
    ],
    dataType: PARAMS_DATA_TYPE.sysConfigBMUConfig.map(item => item.dataType),
    dataWordLength: PARAMS_DATA_TYPE.sysConfigBMUConfig.map(
      item => item.dataWordLength
    ),
    dataMin: SHARE.zero(74),
    dataMax: [
      32,
      16,
      ...SHARE.column(14, 16),
      ...SHARE.column(16, 16),
      ...SHARE.column(14, 32),
      ...SHARE.max65535(8)
    ],
    dataRes: SHARE.res1(74),
    dataOffset: SHARE.zero(74),
    dataUnit: SHARE.backslash(74),
    dataBitConfig: SHARE.null(74)
  },
  sysConfigIndustrialMasterSlave: {
    dataName: [
      "工商业主从机-主机ID设置",
      "工商业主从机-故障信号使能",
      ...SHARE.reserved(6)
    ],
    dataType: PARAMS_DATA_TYPE.sysConfigIndustrialMasterSlave.map(
      item => item.dataType
    ),
    dataWordLength: PARAMS_DATA_TYPE.sysConfigIndustrialMasterSlave.map(
      item => item.dataWordLength
    ),
    dataMin: SHARE.zero(8),
    dataMax: [255, 65535, ...SHARE.max65535(6)],
    dataRes: SHARE.res1(8),
    dataOffset: SHARE.zero(8),
    dataUnit: SHARE.backslash(8),
    dataBitConfig: [
      ...SHARE.null(1),
      MASTER_SLAVE_FAULT_ENABLE_BITS,
      ...SHARE.null(6)
    ],
    dataRemark: [
      "默认208（0xD0）",
      "用于工商业直流柜中区分主从柜，从柜根据故障断KM，主柜由EMS断KM。",
      ...new Array<string | undefined>(6).fill(undefined)
    ]
  },
  deviceSpecialFunctionConfig: {
    dataName: [
      "事件记录模式",
      "内测模式",
      "均衡模式",
      "运维模式",
      "PCS类型",
      "制冷设备类型",
      "除湿机设备类型",
      "消防控制器类型",
      "特殊功能使能位配置-1",
      "禁止使能簇配置",
      "特殊功能使能位配置-2"
    ],
    dataType: PARAMS_DATA_TYPE.deviceSpecialFunctionConfig.map(
      item => item.dataType
    ),
    dataWordLength: PARAMS_DATA_TYPE.deviceSpecialFunctionConfig.map(
      item => item.dataWordLength
    ),
    dataMin: SHARE.zero(11),
    dataMax: SHARE.max65535(11),
    dataRes: SHARE.res1(11),
    dataOffset: SHARE.zero(11),
    dataUnit: SHARE.backslash(11),
    dataBitConfig: [
      EVENT_RECORD_MODE_BITS,
      INTERNAL_TEST_MODE_BITS,
      BALANCE_MODE_BITS,
      OPERATION_MODE_BITS,
      PCS_TYPE_BITS,
      COOLING_DEVICE_TYPE_BITS,
      DEHUMIDIFIER_TYPE_BITS,
      FIRE_CONTROLLER_TYPE_BITS,
      SPECIAL_FUNCTION_ENABLE_BITS_1,
      DISABLE_CLUSTER_BITS,
      SPECIAL_FUNCTION_ENABLE_BITS_2
    ],
    dataRemark: [
      "0x00 简约模式，0x01 详细模式",
      "0 关闭内测模式；1 内测模式1（V、T）；2 内测模式2（IACP）；3 内测模式3（DO）；4~9 预留；其他无效值",
      "0 自动均衡，1 手动均衡",
      "0x5BB5 运维模式，0x1221 非运维模式（默认）",
      "0xFFFF 无PCS；1 星星PCS；2 双一力PCS-01；3 科华PCS；4 汇川PCS-01",
      "0xFFFF 无制冷设备；1 柯诺威水冷机；2 英维克；3 埃森特交流空调；4 英维克-EMW30-50-80；5 均能水冷机-1",
      "0xFFFF 无除湿机设备；1 除湿机-01；2 02-除湿机-E-J-000113",
      "0xFFFF 无消防控制器；1 三沃力源（sanvalor）",
      "bit0-2 簇压模式；bit3 BMU动力接插件温度；bit4 BMU温度数据类型；bit5-6 水冷机策略模式；bit7 高压箱是否存在；bit8-9 特殊逻辑；bit10-12 柜内风扇控制判定模式；bit13 AFE铜排温度；bit14-15 簇端动力接插温差模式",
      "0x5BB5 禁止，0x1221 启用（默认）；禁止状态下，下设闭合接触器不执行",
      "bit0-3 柜内风扇控制主机除数；bit4-7 液冷机组控制主机除数；bit8-11 除湿机控制主机除数；bit12-15 门禁检测主机除数。BCU按(当前设备ID-208)%n==0控制，n=0为独立控制"
    ]
  }
};

const PARAMS_PROP_MAP: Record<ClassType, PointTable> = {
  cellVltg: {
    dataName: names("cell", CLASS_ADDR_MAP.cellVltg.addrNum)
  },
  cellTemp: {
    dataName: names("temp", CLASS_ADDR_MAP.cellTemp.addrNum)
  },
  cellSoc: {
    dataName: names("cell", CLASS_ADDR_MAP.cellSoc.addrNum)
  },
  cellSoh: {
    dataName: names("cell", CLASS_ADDR_MAP.cellSoh.addrNum)
  },
  systemSummary: {
    dataName: PARAMS_PROPS.systemSummary.dataName,
    dataType: PARAMS_PROPS.systemSummary.dataType,
    dataMin: PARAMS_PROPS.systemSummary.dataMin,
    dataMax: PARAMS_PROPS.systemSummary.dataMax,
    dataRes: PARAMS_PROPS.systemSummary.dataRes,
    dataOffset: SHARE.zero(CLASS_ADDR_MAP.systemSummary.addrNum),
    dataUnit: PARAMS_PROPS.systemSummary.dataUnit,
    dataWordLength: PARAMS_PROPS.systemSummary.dataWordLength,
    dataIsHiden: PARAMS_PROPS.systemSummary.dataName.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    }),
    dataClass: PARAMS_PROPS.systemSummary.dataClass
  },
  clusterSummary: {
    dataName: PARAMS_PROPS.clusterSummary.dataName,
    dataType: PARAMS_PROPS.clusterSummary.dataType,
    dataRes: PARAMS_PROPS.clusterSummary.dataRes,
    dataOffset: PARAMS_PROPS.clusterSummary.dataOffset,
    dataWordLength: PARAMS_PROPS.clusterSummary.dataWordLength,
    dataBitConfig: PARAMS_PROPS.clusterSummary.dataBitConfig,
    dataUnit: PARAMS_PROPS.clusterSummary.dataUnit,
    dataIsHiden: PARAMS_PROPS.clusterSummary.dataName.map(item => {
      const hidenParamsName = [
        "充电SOP有效校验标识",
        "充电SOP-MAP表坐标列",
        "充电SOP-MAP表坐标行",
        "放电SOP有效校验标识",
        "放电SOP-MAP表坐标列",
        "放电SOP-MAP表坐标行",
        "CAN霍尔传感器状态信息",
        "CAN霍尔传感器名称",
        "CAN霍尔传感器软件版本",
        "预留",
        // "周期任务堆栈大小",
        // "系统堆栈空间",
        // "系统堆栈最小空间",
        // "可配置默认参数剩余次数",
        "BCU产品编码",
        "BCU硬件版本号",
        "BCU软件版本号",
        "BCU-BOOT版本号",
        "BCU-BAU协议版本号",
        "BCU-BMU协议版本号",
        "BCU事件记录版本号",
        "BCU-sox算法版本号",
        "可配置默认参数版本号"
      ];
      return hidenParamsName.includes(item);
    })
  },
  packSummary: {
    dataName: PARAMS_PROPS.packSummary.dataName,
    dataType: PARAMS_PROPS.packSummary.dataType,
    dataRes: PARAMS_PROPS.packSummary.dataRes,
    dataOffset: PARAMS_PROPS.packSummary.dataOffset,
    dataWordLength: PARAMS_PROPS.packSummary.dataWordLength,
    dataBitConfig: PARAMS_PROPS.packSummary.dataBitConfig,
    dataUnit: PARAMS_PROPS.packSummary.dataUnit
  },
  powerOffData: {
    dataName: PARAMS_PROPS.powerOffData.dataName,
    dataType: PARAMS_PROPS.powerOffData.dataType,
    dataRes: PARAMS_PROPS.powerOffData.dataRes,
    dataOffset: PARAMS_PROPS.powerOffData.dataOffset,
    dataWordLength: PARAMS_PROPS.powerOffData.dataWordLength,
    dataBitConfig: PARAMS_PROPS.powerOffData.dataBitConfig,
    dataUnit: PARAMS_PROPS.powerOffData.dataUnit,
    dataIsHiden: PARAMS_PROPS.powerOffData.dataName.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    })
  },
  pcsData: {
    dataName: names("pcsParam", CLASS_ADDR_MAP.pcsData.addrNum)
  },
  coolerData: {
    dataName: names("coolerParam", CLASS_ADDR_MAP.coolerData.addrNum)
  },
  dehumidifierData: {
    dataName: names(
      "dehumidifierParam",
      CLASS_ADDR_MAP.dehumidifierData.addrNum
    )
  },
  firefightingData: {
    dataName: names(
      "firefightingParam",
      CLASS_ADDR_MAP.firefightingData.addrNum
    )
  },
  dido: {
    dataName: PARAMS_PROPS.dido.dataName,
    dataType: PARAMS_PROPS.dido.dataType,
    dataWordLength: PARAMS_PROPS.dido.dataWordLength,
    dataBitConfig: PARAMS_PROPS.dido.dataBitConfig,
    dataIsHiden: PARAMS_PROPS.dido.dataName.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    })
  },
  cellOv: {
    dataName: PARAMS_PROPS.cellOv.dataName,
    dataType: PARAMS_PROPS.cellOv.dataType,
    dataWordLength: PARAMS_PROPS.cellOv.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellOv.dataBitConfig
  },
  cellUv: {
    dataName: PARAMS_PROPS.cellUv.dataName,
    dataType: PARAMS_PROPS.cellUv.dataType,
    dataWordLength: PARAMS_PROPS.cellUv.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellUv.dataBitConfig
  },
  cellChrgOt: {
    dataName: PARAMS_PROPS.cellChrgOt.dataName,
    dataType: PARAMS_PROPS.cellChrgOt.dataType,
    dataWordLength: PARAMS_PROPS.cellChrgOt.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellChrgOt.dataBitConfig
  },
  cellChrgUt: {
    dataName: PARAMS_PROPS.cellChrgUt.dataName,
    dataType: PARAMS_PROPS.cellChrgUt.dataType,
    dataWordLength: PARAMS_PROPS.cellChrgUt.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellChrgUt.dataBitConfig
  },
  cellDisChrgOt: {
    dataName: PARAMS_PROPS.cellDisChrgOt.dataName,
    dataType: PARAMS_PROPS.cellDisChrgOt.dataType,
    dataWordLength: PARAMS_PROPS.cellDisChrgOt.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellDisChrgOt.dataBitConfig
  },
  cellDisChrgUt: {
    dataName: PARAMS_PROPS.cellDisChrgUt.dataName,
    dataType: PARAMS_PROPS.cellDisChrgUt.dataType,
    dataWordLength: PARAMS_PROPS.cellDisChrgUt.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellDisChrgUt.dataBitConfig
  },
  cellSoch: {
    dataName: PARAMS_PROPS.cellSoch.dataName,
    dataType: PARAMS_PROPS.cellSoch.dataType,
    dataWordLength: PARAMS_PROPS.cellSoch.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellSoch.dataBitConfig
  },
  cellSocl: {
    dataName: PARAMS_PROPS.cellSocl.dataName,
    dataType: PARAMS_PROPS.cellSocl.dataType,
    dataWordLength: PARAMS_PROPS.cellSocl.dataWordLength,
    dataBitConfig: PARAMS_PROPS.cellSocl.dataBitConfig
  },
  allFaults: {
    dataName: PARAMS_PROPS.allFaults.dataName,
    dataType: PARAMS_PROPS.allFaults.dataType,
    dataWordLength: PARAMS_PROPS.allFaults.dataWordLength,
    dataBitConfig: PARAMS_PROPS.allFaults.dataBitConfig
  },
  allReserveFaults: {
    dataName: PARAMS_PROPS.allReserveFaults.dataName,
    dataType: PARAMS_PROPS.allReserveFaults.dataType,
    dataWordLength: PARAMS_PROPS.allReserveFaults.dataWordLength,
    dataBitConfig: PARAMS_PROPS.allReserveFaults.dataBitConfig
  },
  faultsSummary: {
    dataName: PARAMS_PROPS.faultsSummary.dataName,
    dataType: PARAMS_PROPS.faultsSummary.dataType,
    dataWordLength: PARAMS_PROPS.faultsSummary.dataWordLength,
    dataBitConfig: PARAMS_PROPS.faultsSummary.dataBitConfig
  },
  offlineInfoSummary: {
    dataName: PARAMS_PROPS.offlineInfoSummary.dataName,
    dataType: PARAMS_PROPS.offlineInfoSummary.dataType,
    dataWordLength: PARAMS_PROPS.offlineInfoSummary.dataWordLength,
    dataBitConfig: PARAMS_PROPS.offlineInfoSummary.dataBitConfig
  },
  offlineInfoCell: {
    dataName: PARAMS_PROPS.offlineInfoCell.dataName,
    dataType: PARAMS_PROPS.offlineInfoCell.dataType,
    dataWordLength: PARAMS_PROPS.offlineInfoCell.dataWordLength,
    dataBitConfig: PARAMS_PROPS.offlineInfoCell.dataBitConfig
  },
  offlineInfoTemp: {
    dataName: PARAMS_PROPS.offlineInfoTemp.dataName,
    dataType: PARAMS_PROPS.offlineInfoTemp.dataType,
    dataWordLength: PARAMS_PROPS.offlineInfoTemp.dataWordLength,
    dataBitConfig: PARAMS_PROPS.offlineInfoTemp.dataBitConfig
  },
  offlineInfoAfe: {
    dataName: PARAMS_PROPS.offlineInfoAfe.dataName,
    dataType: PARAMS_PROPS.offlineInfoAfe.dataType,
    dataWordLength: PARAMS_PROPS.offlineInfoAfe.dataWordLength,
    dataBitConfig: PARAMS_PROPS.offlineInfoAfe.dataBitConfig
  },
  statusInfo: {
    dataName: PARAMS_PROPS.statusInfo.dataName,
    dataType: PARAMS_PROPS.statusInfo.dataType,
    dataWordLength: PARAMS_PROPS.statusInfo.dataWordLength,
    dataRes: PARAMS_PROPS.statusInfo.dataRes,
    dataBitConfig: PARAMS_PROPS.statusInfo.dataBitConfig
  },
  balancePassive: {
    dataName: PARAMS_PROPS.balancePassive.dataName,
    dataType: PARAMS_PROPS.balancePassive.dataType,
    dataWordLength: PARAMS_PROPS.balancePassive.dataWordLength,
    dataBitConfig: PARAMS_PROPS.balancePassive.dataBitConfig
  },
  sysConfigBMUConfig: {
    dataName: PARAMS_PROPS.sysConfigBMUConfig.dataName,
    dataType: PARAMS_PROPS.sysConfigBMUConfig.dataType,
    dataMin: PARAMS_PROPS.sysConfigBMUConfig.dataMin,
    dataMax: PARAMS_PROPS.sysConfigBMUConfig.dataMax,
    dataRes: PARAMS_PROPS.sysConfigBMUConfig.dataRes,
    dataOffset: PARAMS_PROPS.sysConfigBMUConfig.dataOffset,
    dataWordLength: PARAMS_PROPS.sysConfigBMUConfig.dataWordLength,
    dataBitConfig: PARAMS_PROPS.sysConfigBMUConfig.dataBitConfig,
    dataUnit: PARAMS_PROPS.sysConfigBMUConfig.dataUnit,
    dataIsHiden: PARAMS_PROPS.sysConfigBMUConfig.dataName.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    })
  },
  sysConfigIndustrialMasterSlave: {
    dataName: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataName,
    dataType: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataType,
    dataMin: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataMin,
    dataMax: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataMax,
    dataRes: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataRes,
    dataOffset: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataOffset,
    dataWordLength: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataWordLength,
    dataBitConfig: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataBitConfig,
    dataUnit: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataUnit,
    dataIsHiden: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataName.map(
      item => {
        const hidenParamsName = ["预留"];
        return hidenParamsName.includes(item);
      }
    ),
    dataRemark: PARAMS_PROPS.sysConfigIndustrialMasterSlave.dataRemark
  },
  deviceSpecialFunctionConfig: {
    dataName: PARAMS_PROPS.deviceSpecialFunctionConfig.dataName,
    dataType: PARAMS_PROPS.deviceSpecialFunctionConfig.dataType,
    dataMin: PARAMS_PROPS.deviceSpecialFunctionConfig.dataMin,
    dataMax: PARAMS_PROPS.deviceSpecialFunctionConfig.dataMax,
    dataRes: PARAMS_PROPS.deviceSpecialFunctionConfig.dataRes,
    dataOffset: PARAMS_PROPS.deviceSpecialFunctionConfig.dataOffset,
    dataWordLength: PARAMS_PROPS.deviceSpecialFunctionConfig.dataWordLength,
    dataBitConfig: PARAMS_PROPS.deviceSpecialFunctionConfig.dataBitConfig,
    dataUnit: PARAMS_PROPS.deviceSpecialFunctionConfig.dataUnit,
    dataIsHiden: PARAMS_PROPS.deviceSpecialFunctionConfig.dataName.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    }),
    dataRemark: PARAMS_PROPS.deviceSpecialFunctionConfig.dataRemark
  }
};

// ---------- 类定义 ----------

const CLASSES_FIELDS_MAP: Record<ClassType, ClassTable> = {
  cellVltg: {
    class: "cellVltg",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    ...CLASS_ADDR_MAP.cellVltg,
    dataInvalidValue: "0x7FFF",
    dataDisconnectValue: "0x7FFE",
    dataType: "uint16",
    dataMin: 0,
    dataMax: 5,
    dataRes: 0.001,
    dataOffset: 0,
    dataUnit: "V",
    dataProps: PARAMS_PROP_MAP.cellVltg
  },
  cellTemp: {
    class: "cellTemp",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    ...CLASS_ADDR_MAP.cellTemp,
    dataInvalidValue: "0x7FFF",
    dataDisconnectValue: "0x7FFE",
    dataType: "int16",
    dataMin: -40,
    dataMax: 125,
    dataRes: 0.1,
    dataOffset: 0,
    dataUnit: "℃",
    dataProps: PARAMS_PROP_MAP.cellTemp
  },
  cellSoc: {
    class: "cellSoc",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    ...CLASS_ADDR_MAP.cellSoc,
    dataInvalidValue: "0x7FFF",
    dataType: "uint16",
    dataMin: 0,
    dataMax: 100,
    dataRes: 0.1,
    dataOffset: 0,
    dataUnit: "%",
    dataProps: PARAMS_PROP_MAP.cellSoc
  },
  cellSoh: {
    class: "cellSoh",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    ...CLASS_ADDR_MAP.cellSoh,
    dataInvalidValue: "0x7FFF",
    dataType: "uint16",
    dataMin: 0,
    dataMax: 100,
    dataRes: 0.1,
    dataOffset: 0,
    dataUnit: "%",
    dataProps: PARAMS_PROP_MAP.cellSoh
  },
  systemSummary: {
    class: "systemSummary",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.systemSummary,
    dataInvalidValue: "0x7FFF",
    dataProps: PARAMS_PROP_MAP.systemSummary
  },
  clusterSummary: {
    class: "clusterSummary",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.clusterSummary,
    dataInvalidValue: "0x7FFF",
    dataProps: PARAMS_PROP_MAP.clusterSummary
  },
  packSummary: {
    class: "packSummary",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.packSummary,
    dataProps: PARAMS_PROP_MAP.packSummary
  },
  powerOffData: {
    class: "powerOffData",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.powerOffData,
    dataProps: PARAMS_PROP_MAP.powerOffData
  },
  pcsData: {
    class: "pcsData",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.pcsData,
    dataType: "uint16",
    dataMin: 0,
    dataMax: 65535,
    dataRes: 1,
    dataOffset: 0,
    dataUnit: "/",
    dataProps: PARAMS_PROP_MAP.pcsData
  },
  coolerData: {
    class: "coolerData",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.coolerData,
    dataType: "uint16",
    dataMin: 0,
    dataMax: 65535,
    dataRes: 1,
    dataOffset: 0,
    dataUnit: "/",
    dataProps: PARAMS_PROP_MAP.coolerData
  },
  dehumidifierData: {
    class: "dehumidifierData",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.dehumidifierData,
    dataType: "uint16",
    dataMin: 0,
    dataMax: 65535,
    dataRes: 1,
    dataOffset: 0,
    dataUnit: "/",
    dataProps: PARAMS_PROP_MAP.dehumidifierData
  },
  firefightingData: {
    class: "firefightingData",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.firefightingData,
    dataType: "uint16",
    dataMin: 0,
    dataMax: 65535,
    dataRes: 1,
    dataOffset: 0,
    dataUnit: "/",
    dataProps: PARAMS_PROP_MAP.firefightingData
  },
  dido: {
    class: "dido",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.dido,
    dataProps: PARAMS_PROP_MAP.dido
  },
  cellOv: {
    class: "cellOv",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellOv,
    dataProps: PARAMS_PROP_MAP.cellOv
  },
  cellUv: {
    class: "cellUv",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellUv,
    dataProps: PARAMS_PROP_MAP.cellUv
  },
  cellChrgOt: {
    class: "cellChrgOt",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellChrgOt,
    dataProps: PARAMS_PROP_MAP.cellChrgOt
  },
  cellChrgUt: {
    class: "cellChrgUt",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellChrgUt,
    dataProps: PARAMS_PROP_MAP.cellChrgUt
  },
  cellDisChrgOt: {
    class: "cellDisChrgOt",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellDisChrgOt,
    dataProps: PARAMS_PROP_MAP.cellDisChrgOt
  },
  cellDisChrgUt: {
    class: "cellDisChrgUt",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellDisChrgUt,
    dataProps: PARAMS_PROP_MAP.cellDisChrgUt
  },
  cellSoch: {
    class: "cellSoch",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellSoch,
    dataProps: PARAMS_PROP_MAP.cellSoch
  },
  cellSocl: {
    class: "cellSocl",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.cellSocl,
    dataProps: PARAMS_PROP_MAP.cellSocl
  },
  allFaults: {
    class: "allFaults",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.allFaults,
    dataProps: PARAMS_PROP_MAP.allFaults
  },
  allReserveFaults: {
    class: "allReserveFaults",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.allReserveFaults,
    dataProps: PARAMS_PROP_MAP.allReserveFaults
  },
  faultsSummary: {
    class: "faultsSummary",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.faultsSummary,
    dataProps: PARAMS_PROP_MAP.faultsSummary
  },
  offlineInfoSummary: {
    class: "offlineInfoSummary",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.offlineInfoSummary,
    dataProps: PARAMS_PROP_MAP.offlineInfoSummary
  },
  offlineInfoCell: {
    class: "offlineInfoCell",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.offlineInfoCell,
    dataProps: PARAMS_PROP_MAP.offlineInfoCell
  },
  offlineInfoTemp: {
    class: "offlineInfoTemp",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.offlineInfoTemp,
    dataProps: PARAMS_PROP_MAP.offlineInfoTemp
  },
  offlineInfoAfe: {
    class: "offlineInfoAfe",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.offlineInfoAfe,
    dataProps: PARAMS_PROP_MAP.offlineInfoAfe
  },
  statusInfo: {
    class: "statusInfo",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.statusInfo,
    dataProps: PARAMS_PROP_MAP.statusInfo
  },
  balancePassive: {
    class: "balancePassive",
    paramLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.balancePassive,
    dataProps: PARAMS_PROP_MAP.balancePassive
  },
  sysConfigBMUConfig: {
    class: "sysConfigBMUConfig",
    paramLevel: "cluster",
    functionCode: "03",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.sysConfigBMUConfig,
    dataProps: PARAMS_PROP_MAP.sysConfigBMUConfig
  },
  sysConfigIndustrialMasterSlave: {
    class: "sysConfigIndustrialMasterSlave",
    paramLevel: "cluster",
    functionCode: "03",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.sysConfigIndustrialMasterSlave,
    dataProps: PARAMS_PROP_MAP.sysConfigIndustrialMasterSlave
  },
  deviceSpecialFunctionConfig: {
    class: "deviceSpecialFunctionConfig",
    paramLevel: "cluster",
    functionCode: "03",
    isSharedProps: false,
    ...CLASS_ADDR_MAP.deviceSpecialFunctionConfig,
    dataProps: PARAMS_PROP_MAP.deviceSpecialFunctionConfig
  }
};

// ---------- 开发期校验 ----------

const PARAM_COLUMNS: (keyof PointTable)[] = [
  "id",
  "dataName",
  "dataType",
  "dataMin",
  "dataMax",
  "dataRes",
  "dataOffset",
  "dataUnit",
  "dataWordLength",
  "dataBitConfig",
  "dataRemark"
];
/** 计算某类点表的寄存器总数：Σ dataWordLength（缺省 1） */
function totalRegisters(cls: ClassTable): number {
  const props = cls.dataProps;
  const paramNum = props.dataName.length;
  const wordLengths = props.dataWordLength;
  if (!wordLengths) return paramNum; // 共享属性的类未定义 dataWordLength，直接返回参数个数
  let total = 0;
  for (let i = 0; i < paramNum; i++) total += wordLengths[i] ?? 1; //其余则计算wordLengths总长度
  return total;
}

/**
 * 点表完整性校验（worker 启动时调用，失败直接 throw）：
 * 1. 参数个数校验：同类下所有已定义列长度一致（等于该类参数个数）
 * 2. 寄存器个数校验：Σ dataWordLength（缺省 1）=== addrNum
 */
function assertColumnLength(): void {
  for (const [name, cls] of Object.entries(CLASSES_FIELDS_MAP)) {
    // 1. 参数个数校验：已定义列长度必须一致
    let paramNum: number | undefined;
    for (const col of PARAM_COLUMNS) {
      const arr = cls.dataProps[col];
      if (!Array.isArray(arr)) continue;
      if (paramNum === undefined) {
        paramNum = arr.length;
      } else if (arr.length !== paramNum) {
        throw new Error(
          `[点表] ${name}.${col} 长度(${arr.length})与该类参数个数(${paramNum})不一致`
        );
      } else
        console.log(
          `[点表] ${name}.${col} 长度(${arr.length})与该类参数个数(${paramNum})一致`
        );
    }
    // 2. 寄存器个数校验
    const regTotal = totalRegisters(cls);
    if (regTotal !== cls.addrNum) {
      throw new Error(
        `[点表] ${name} 寄存器总数(${regTotal})与 addrNum(${cls.addrNum})不一致`
      );
    } else
      console.log(
        `[点表] ${name} 寄存器总数(${regTotal})与 addrNum(${cls.addrNum})一致`
      );
  }
}

// ---------- 静态模板缓存 ----------

const templateCache = new WeakMap<ClassTable, BuildTemplate>();

function getTemplate(cls: ClassTable): BuildTemplate {
  let tpl = templateCache.get(cls);
  if (tpl) return tpl;

  const props = cls.dataProps;
  const isSharedProps = cls.isSharedProps;
  const paramNum = props.dataName.length;
  const statics: BuildData[] = new Array(paramNum);
  const slices: BuildTemplate["slices"] = new Array(paramNum);

  let dataIndex = 0; // 寄存器索引
  for (let i = 0; i < paramNum; i++) {
    const wordLength = props.dataWordLength?.[i] ?? 1;
    statics[i] = isSharedProps
      ? {
          id: i + 1,
          dataName: props.dataName[i],
          dataAddress: cls.addrStart + i,
          dataType: cls.dataType,
          dataMin: cls.dataMin,
          dataMax: cls.dataMax,
          dataRes: cls.dataRes,
          dataOffset: cls.dataOffset,
          dataWordLength: props.dataWordLength?.[i],
          dataBitConfig: props.dataBitConfig?.[i],
          dataUnit: cls.dataUnit,
          dataValue: 0,
          dataRemark: props.dataRemark?.[i]
        }
      : {
          id: i + 1,
          dataName: props.dataName[i],
          dataAddress: cls.addrStart + dataIndex,
          dataType: props.dataType?.[i],
          dataMin: props.dataMin?.[i],
          dataMax: props.dataMax?.[i],
          dataRes: props.dataRes?.[i],
          dataOffset: props.dataOffset?.[i],
          dataWordLength: props.dataWordLength?.[i],
          dataBitConfig: props.dataBitConfig?.[i],
          dataUnit: props.dataUnit?.[i],
          dataValue: 0,
          dataIsHiden: props.dataIsHiden?.[i],
          dataClass: props.dataClass?.[i],
          dataRemark: props.dataRemark?.[i]
        };
    slices[i] = { start: dataIndex, length: wordLength };
    dataIndex += wordLength;
  }

  tpl = { statics, slices, regTotal: dataIndex, isSharedProps };
  templateCache.set(cls, tpl);
  return tpl;
}

/**
 * 构建解析数据：静态字段复用模板对象，仅覆写 dataValue，轮询零静态分配。
 *
 * 注意：返回数组中的对象为缓存模板的复用引用，调用方不应跨轮询周期持有；
 * 当前消费链（parseRawData 展开为新对象 → process.send 同步序列化）安全。
 */
function buildData(data: number[], cls: ClassTable): BuildData[] {
  const tpl = getTemplate(cls);

  if (tpl.isSharedProps) {
    if (data.length > tpl.statics.length) {
      throw new Error(
        `[点表] ${cls.class} 读取寄存器数(${data.length})超过该类参数个数(${tpl.statics.length})`
      );
    }
    return data.map((value, i) => {
      const item = tpl.statics[i];
      item.dataValue = value;
      return item;
    });
  }

  // if (data.length !== tpl.regTotal) {
  //   throw new Error(
  //     `[点表] ${cls.class} 读取寄存器数(${data.length})与点表寄存器总数(${tpl.regTotal})不一致，可能存在通讯异常`
  //   );
  // }
  return tpl.statics.map((item, i) => {
    const { start, length } = tpl.slices[i];
    item.dataValue =
      length === 1 ? data[start] : data.slice(start, start + length);
    return item;
  });
}
export { assertColumnLength, CLASSES_FIELDS_MAP, buildData, SHARE };
