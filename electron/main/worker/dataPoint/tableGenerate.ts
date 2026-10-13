/**
 * 点表数据模型（依据通讯协议定义）
 *
 * - 列式存储：每个属性为一列数组，同一点的不同属性通过索引对应
 * - data_min / data_max 为 raw 值范围
 * - id 为类内序号（从 1 开始）
 * - 常量列通过 SHARE 共享方法按需生成，相同 (value, n) 参数共享同一数组引用，降低内存占用
 * - system_summary.data_name 待补充
 */

import type {
  BitConfig,
  Build_data,
  BuildTemplate,
  ClassTable,
  ClassType,
  DataTypeConfig,
  Irregular_props,
  PointTable,
  RES,
  UNITTYPE
} from "../types/dataPoint";

// ---------- 生成工具 ----------

// ---------- 地址长度容器 ----------

/**
 * 各类点表的地址长度（addr_num）
 * 新增其他点表类时，在此按需增加对应长度
 */
const ADDR_NUM_MAP = {
  /** 单体数据大类 */
  cell: 4096,
  /** 系统汇总类 */
  system_summary: 144,
  cluster_summary: 256,
  pack_summary: 768,
  pcs_data: 125,
  cooler_data: 125,
  dehumidifier_data: 125,
  firefighting_data: 125,
  dido: 84,
  statusInfo: 32,
  cell_OV: 512,
  cell_UV: 512,
  cell_ChrgOT: 512,
  cell_ChrgUT: 512,
  cell_DisChrgOT: 512,
  cell_DisChrgUT: 512,
  cell_SOCH: 512,
  cell_SOCL: 512
} as const;
const ADDR_NUM_MAP_WITHOUT_RES = {
  /** 系统汇总类 */
  system_summary: 128,
  cluster_summary: 125,
  pack_summary: 614,
  power_off_data: 20,
  dido: 84,
  statusInfo: 22
} as const;
const AlarmLevelMap = {
  0: "无故障",
  1: "严重",
  2: "一般",
  3: "轻微"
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
  names_bmu(prefix: string, n: number): string[] {
    return Array.from({ length: n }, (_, i) => `BMU${i + 1}-${prefix}`);
  },
  names_afe(prefix: string, n: number): string[] {
    return Array.from({ length: n }, (_, i) => `afe${i + 1}-${prefix}`);
  },
  names_connectT(n: number): string[] {
    return Array.from({ length: n }, (_, i) => [
      `BMU${i + 1}-1`,
      `BMU${i + 1}-2`
    ]).flat();
  },
  names_bmuVersion(n: number): string[] {
    return Array.from({ length: n }, (_, i) => [
      `BMU${i + 1}-软件版本号`,
      `BMU${i + 1}-BOOT版本号`
    ]).flat();
  },
  names_system_summary(prefix: string): string[] {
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
  names_system_summary_data_class() {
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
      data_type: "uint16",
      data_word_length: 1
    }));
  },
  /** int16 类型常量列 */
  int16(num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      data_type: "int16",
      data_word_length: 1
    }));
  },
  uint32(num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      data_type: "uint32",
      data_word_length: 2
    }));
  },
  bitfield(data_word_length: number, num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      data_type: "bitfield",
      data_word_length
    }));
  },
  ascii(length: number, num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      data_type: "ascii",
      data_word_length: length
    }));
  },
  hex(num: number): DataTypeConfig[] {
    return Array.from({ length: num }, () => ({
      data_type: "hex",
      data_word_length: 1
    }));
  },
  /** 0 常量列 */
  zero: (n: number): number[] => column(0, n),
  /** 0.001 分辨率常量列 */
  res_0_001: (n: number): RES[] => column(0.001, n),
  res_0_01: (n: number): RES[] => column(0.01, n),
  /** 0.1 分辨率常量列 */
  res_0_1: (n: number): RES[] => column(0.1, n),
  res_1: (n: number): RES[] => column(1, n),
  res_1024: (n: number): RES[] => column(0.00098, n),
  /** V 单位常量列 */
  unit_v: (n: number): UNITTYPE[] => column("V", n),
  /** ℃ 单位常量列 */
  unit_temp: (n: number): UNITTYPE[] => column("℃", n),
  unit_a: (n: number): UNITTYPE[] => column("A", n),
  unit_kΩ: (n: number): UNITTYPE[] => column("kΩ", n),
  /** % 单位常量列 */
  unit_pct: (n: number): UNITTYPE[] => column("%", n),
  unit_kW: (n: number): UNITTYPE[] => column("kW", n),
  unit_kWh: (n: number): UNITTYPE[] => column("kWh", n),
  unit_Ah: (n: number): UNITTYPE[] => column("Ah", n),
  unit_kB: (n: number): UNITTYPE[] => column("kB", n),
  reserved: (n: number): any[] => column("预留", n),
  backslash: (n: number): any[] => column("/", n),
  empty: (n: number): any[] => column("", n),
  max_65535: (n: number): number[] => column(65535, n),
  null: (n: number): null[] => column(null, n)
};
const Data_type: Record<"uint16" | "int16", DataTypeConfig> = {
  uint16: {
    data_type: "uint16",
    data_word_length: 1
  },
  int16: {
    data_type: "int16",
    data_word_length: 1
  }
};
// ---------- 点表 ----------
const params_data_type = {
  system_summary: [
    ...SHARE.uint16(16),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return Data_type.int16;
      if (index == 12 || index == 13) return Data_type.int16;
      else return Data_type.uint16;
    }),
    ...SHARE.uint16(16),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return Data_type.int16;
      if (index == 12 || index == 13) return Data_type.int16;
      else return Data_type.uint16;
    }),
    ...SHARE.uint16(32),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return Data_type.int16;
      if (index == 12 || index == 13) return Data_type.int16;
      else return Data_type.uint16;
    }),
    ...Array.from({ length: 16 }, (_, index) => {
      if (index % 2 == 0 && index <= 11) return Data_type.int16;
      if (index == 12 || index == 13) return Data_type.int16;
      else return Data_type.uint16;
    })
    //...SHARE.uint16(16)
  ],
  cluster_summary: [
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
  pack_summary: [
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
  power_off_data: [...SHARE.uint16(1), ...SHARE.uint32(5), ...SHARE.uint16(9)],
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
  cell_OV: [...SHARE.bitfield(512, 1)],
  cell_UV: [...SHARE.bitfield(512, 1)],
  cell_ChrgOT: [...SHARE.bitfield(512, 1)],
  cell_ChrgUT: [...SHARE.bitfield(512, 1)],
  cell_DisChrgOT: [...SHARE.bitfield(512, 1)],
  cell_DisChrgUT: [...SHARE.bitfield(512, 1)],
  cell_SOCH: [...SHARE.bitfield(512, 1)],
  cell_SOCL: [...SHARE.bitfield(512, 1)]
};
/** system_summary 数据类型列：长度 144，各段定义按协议（字段无规律） */
const params_props: Record<string, Irregular_props> = {
  system_summary: {
    data_name: [
      ...SHARE.names_system_summary("单体电压"),
      ...SHARE.names_system_summary("单体温度"),
      ...SHARE.names_system_summary("BMU电压"),
      ...SHARE.names_system_summary("BMU电路板温度"),
      ...SHARE.names_system_summary("单体SOC"),
      ...SHARE.names_system_summary("单体SOH"),
      ...SHARE.names_system_summary("动力接插件温度"),
      ...SHARE.names_system_summary("铜排温度")
      //...SHARE.reserved(16)
    ],
    data_class: SHARE.names_system_summary_data_class(),
    data_type: params_data_type.system_summary.map(item => item.data_type),
    data_word_length: params_data_type.system_summary.map(
      item => item.data_word_length
    ),
    data_min: [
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
    data_max: [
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
      // ...SHARE.max_65535(16)
    ],
    data_res: [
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
      // ...SHARE.res_1(16)
    ],
    data_unit: [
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
    ] as UNITTYPE[]
  },
  cluster_summary: {
    data_name: [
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
    data_type: params_data_type.cluster_summary.map(item => item.data_type),
    data_word_length: params_data_type.cluster_summary.map(
      item => item.data_word_length
    ),
    data_res: [
      ...SHARE.res_1(5),
      ...SHARE.res_0_1(3),
      ...SHARE.res_1(2),
      ...SHARE.res_0_1(5),
      ...SHARE.res_1(3),
      ...SHARE.res_0_1(3), //簇SOC
      ...SHARE.res_1(1),
      ...SHARE.res_0_1(1), //充电SOP
      ...SHARE.res_1(3),
      ...SHARE.res_0_1(1),
      ...SHARE.res_1(2), //放电SOP-MAP表坐标行
      ...SHARE.res_0_1(2),
      ...SHARE.res_0_01(4),
      ...SHARE.res_0_1(1), //簇真实SOC
      ...SHARE.res_1(1),
      ...SHARE.res_0_1(2), //簇端动力接插件PCS测温差值
      ...SHARE.res_1(6),
      ...SHARE.res_1024(3),
      ...SHARE.res_1(13)
      //...SHARE.res_1(153)
    ],
    data_offset: /* SHARE.zero(192) */ SHARE.zero(61),
    data_bit_config: [
      ...SHARE.null(3),
      [
        {
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 16,
          bit_value_type: "reg_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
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
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 16,
          bit_value_type: "reg_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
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
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 1,
          bit_name: "静置",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未静置",
            1: "静置"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 1,
          bit_length: 1,
          bit_name: "充电",
          display_mode: "nameHighLightWithBitRaw",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "未充电",
            1: "充电"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 2,
          bit_length: 1,
          bit_name: "放电",
          display_mode: "nameHighLightWithBitRaw",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "未放电",
            1: "放电"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 3,
          bit_length: 1,
          bit_name: "禁充",
          display_mode: "nameHighLightWithBitRaw",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "未禁充",
            1: "禁充"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 4,
          bit_length: 1,
          bit_name: "禁放",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未禁放",
            1: "禁放"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 5,
          bit_length: 1,
          bit_name: "禁充禁放",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未禁充禁放",
            1: "禁充禁放"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 6,
          bit_length: 1,
          bit_name: "告警",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未告警",
            1: "告警"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 7,
          bit_length: 1,
          bit_name: "故障",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未故障",
            1: "故障"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 8,
          bit_length: 1,
          bit_name: "充电功率锁存",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未充电功率锁存中",
            1: "充电功率锁存中"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 9,
          bit_length: 1,
          bit_name: "放电功率锁存",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未放电功率锁存中",
            1: "放电功率锁存中"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 10,
          bit_length: 1,
          bit_name: "充电指令",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未接收到充电指令",
            1: "接收到充电指令"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 11,
          bit_length: 1,
          bit_name: "充电指令完成",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "充电闭合未完成",
            1: "充电闭合完成"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 12,
          bit_length: 1,
          bit_name: "放电指令",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未接收到放电指令",
            1: "接收到放电指令"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 13,
          bit_length: 1,
          bit_name: "放电指令完成",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "放电闭合未完成",
            1: "放电闭合完成"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 14,
          bit_length: 1,
          bit_name: "脱离母线指令",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "未接收到脱离母线指令",
            1: "接收到脱离母线指令"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 15,
          bit_length: 1,
          bit_name: "脱离母线指令完成",
          bit_value_type: "bit_mapping",
          display_mode: "nameHighLightWithBitRaw",
          bit_mapping: {
            0: "断开接触器未完成",
            1: "断开接触器完成"
          }
        },
        {
          reg_idx: 1,
          bit_offset: 0,
          bit_length: 1,
          bit_name: "运维模式",
          bit_value_type: "bit_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0: "非运维模式",
            1: "运维模式"
          }
        },
        {
          reg_idx: 1,
          bit_offset: 1,
          bit_length: 1,
          bit_name: "测试模式",
          bit_value_type: "bit_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0: "正常模式",
            1: "测试模式"
          }
        },
        {
          reg_idx: 1,
          bit_offset: 2,
          bit_length: 1,
          bit_name: "初始化状态",
          bit_value_type: "bit_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0: "初始化完成",
            1: "正在初始化"
          }
        }
      ],
      [
        {
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 2,
          bit_name: "高压允许闭合状态",
          bit_value_type: "bit_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0: "高压初始化中",
            1: "不允许闭合高压",
            2: "允许闭合高压"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 2,
          bit_length: 2,
          bit_name: "分励脱扣动作",
          bit_value_type: "bit_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0: "分励脱扣初始化中",
            1: "未执行脱扣动作",
            2: "已执行脱扣动作"
          }
        }
      ],
      ...SHARE.null(4),
      [
        {
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 16,
          bit_value_type: "reg_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0x5bb5: "有效",
            0x1221: "无效"
          }
        }
      ],
      ...SHARE.null(3),
      [
        {
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 16,
          bit_value_type: "reg_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0x5bb5: "有效",
            0x1221: "无效"
          }
        }
      ],
      ...SHARE.null(13),
      [
        {
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 1,
          bit_name: "故障指示",
          bit_value_type: "bit_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0: "无故障",
            1: "有故障"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 1,
          bit_length: 7,
          bit_value_type: "bit_mapping",
          display_mode: "mappingValue",
          bit_name: "故障信息",
          bit_mapping: {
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
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 16,
          bit_value_type: "reg_mapping",
          display_mode: "mappingValue",
          bit_mapping: {
            0: "系统正常",
            1: "系统重启"
          }
        }
      ],
      ...SHARE.null(16)
      // ...SHARE.null(147)
    ],
    data_unit: [
      ...SHARE.empty(5),
      ...SHARE.unit_v(2),
      ...SHARE.unit_a(1),
      ...SHARE.unit_kΩ(2),
      ...SHARE.unit_temp(5),
      ...SHARE.empty(3),
      ...SHARE.unit_pct(3),
      ...SHARE.empty(1),
      ...SHARE.unit_pct(1),
      ...SHARE.empty(3),
      ...SHARE.unit_pct(1),
      ...SHARE.empty(2),
      ...SHARE.unit_kW(2),
      ...SHARE.unit_kWh(2),
      ...SHARE.unit_Ah(2),
      ...SHARE.unit_pct(1),
      ...SHARE.empty(1),
      ...SHARE.unit_temp(2),
      ...SHARE.empty(6),
      ...SHARE.unit_kB(3),
      //...SHARE.empty(144)
      ...SHARE.empty(13)
    ] as UNITTYPE[]
  },
  pack_summary: {
    data_name: [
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
    data_type: params_data_type.pack_summary.map(item => item.data_type),
    data_word_length: params_data_type.pack_summary.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 32 }, (_, idex): BitConfig[] => {
        return [
          {
            reg_idx: 0,
            bit_offset: 0,
            bit_length: 1,
            bit_name: `BMU${idex + 1}断联位置-正向`,
            bit_value_type: "bit_value"
          },
          {
            reg_idx: 1,
            bit_offset: 8,
            bit_length: 1,
            bit_name: `BMU${idex + 1}断联位置-反向`,
            bit_value_type: "bit_value"
          }
        ];
      }).flat(),
      ...SHARE.null(4),
      Array.from({ length: 32 }, (_, index) => {
        return {
          reg_idx: index,
          bit_name: `BMU${index + 1}`,
          reg_type: "uint16",
          bit_value_type: "reg_value"
        };
      }),
      Array.from({ length: 32 }, (_, index) => {
        return {
          reg_idx: index,
          bit_name: `BMU${index + 1}`,
          reg_type: "int16",
          bit_value_type: "reg_value"
        };
      }),
      SHARE.names_connectT(32).map((item, index) => {
        return {
          reg_idx: index,
          bit_name: item,
          reg_type: "int16",
          bit_value_type: "reg_value"
        };
      }),
      SHARE.names_bmuVersion(32).map((item, index) => {
        if (index % 2 == 0) {
          return {
            reg_idx: index,
            bit_name: item,
            bit_value_type: "reg_value_hex"
          };
        }
        return {
          reg_idx: index,
          bit_name: item,
          bit_value_type: "reg_value_ascii"
        };
      }),
      Array.from({ length: 32 }, (_, index) => {
        return {
          reg_idx: index,
          bit_offset: 0,
          bit_length: 16,
          reg_type: "uint16",
          bit_name: `BMU${index + 1}`,
          bit_value_type: "reg_value"
        };
      }),
      Array.from({ length: 32 }, (_, index): BitConfig => {
        return {
          reg_idx: index * 7,
          reg_length: 7,
          bit_name: `BMU${index + 1}产品编码`,
          bit_value_type: "reg_value_hex"
        };
      }),
      Array.from({ length: 128 }, (_, index) => {
        return {
          reg_idx: index,
          bit_offset: 0,
          bit_length: 16,
          reg_type: "int16",
          bit_name: `AFE${index + 1}`,
          bit_value_type: "reg_value"
        };
      }),
      //...SHARE.null(388),
      [
        ...Array.from({ length: 16 }, (_, index): BitConfig => {
          return {
            reg_idx: 0,
            bit_offset: 0,
            bit_length: 1,
            bit_name: `BMU${index + 1}`,
            bit_value_type: "bit_mapping",
            bit_mapping: {
              0: "重启初始化完成",
              1: "重启初始化中"
            }
          };
        }),
        ...Array.from({ length: 16 }, (_, index): BitConfig => {
          return {
            reg_idx: 1,
            bit_offset: 0,
            bit_length: 1,
            bit_name: `BMU${index + 17}`,
            bit_value_type: "bit_mapping",
            bit_mapping: {
              0: "重启初始化完成",
              1: "重启初始化中"
            }
          };
        })
      ].flat()
      //...SHARE.null(154)
    ],
    data_res: [
      ...SHARE.res_1(5),
      ...SHARE.res_0_1(3),
      ...SHARE.res_1(1), //BMU版本号
      ...SHARE.res_0_1(1), //BMU SOC
      ...SHARE.res_1(1), //BMU产品编码
      ...SHARE.res_0_1(1), //铜排温度
      ...SHARE.res_1(1) //BMU重启标志
      //...SHARE.res_1(155)
    ],
    data_offset: /* SHARE.zero(544) */ SHARE.zero(13),
    data_unit: [
      ...SHARE.empty(5),
      ...SHARE.unit_v(1),
      ...SHARE.unit_temp(2),
      ...SHARE.empty(1),
      ...SHARE.unit_pct(1),
      ...SHARE.empty(1),
      ...SHARE.unit_temp(1),
      ...SHARE.empty(1)
      /*    ...SHARE.empty(155) */
    ] as UNITTYPE[]
  },
  power_off_data: {
    data_name: [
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
    data_type: params_data_type.power_off_data.map(item => item.data_type),
    data_word_length: params_data_type.power_off_data.map(
      item => item.data_word_length
    ),
    data_bit_config: SHARE.null(15),
    data_res: [...SHARE.res_0_01(2), ...SHARE.res_1(13)],
    data_offset: SHARE.zero(15),
    data_unit: [
      ...SHARE.unit_pct(1),
      ...SHARE.unit_kWh(3),
      ...SHARE.unit_Ah(2),
      ...SHARE.empty(9)
    ]
  },
  dido: {
    data_name: [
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
    data_type: params_data_type.dido.map(item => item.data_type),
    data_word_length: params_data_type.dido.map(item => item.data_word_length),
    data_bit_config: [
      Array.from({ length: 11 }, (_, index) => {
        return {
          reg_idx: 0,
          bit_offset: index,
          bit_length: 1,
          bit_name: `DI${index + 1}`,
          bit_value_type: "bit_value"
        };
      }),
      Array.from({ length: 9 }, (_, index) => {
        return {
          reg_idx: 0,
          bit_offset: index,
          bit_length: 1,
          bit_name: `DO${index + 1}`,
          bit_value_type: "bit_value"
        };
      }),
      Array.from({ length: 32 }, (_, index) => ({
        reg_idx: index < 16 ? 0 : 1,
        bit_offset: index % 16,
        bit_length: 1,
        bit_name: `BMU${index + 1}-DI1`,
        bit_value_type: "bit_value"
      })),
      Array.from({ length: 32 }, (_, index) => ({
        reg_idx: index < 16 ? 0 : 1,
        bit_offset: index % 16,
        bit_length: 1,
        bit_name: `BMU${index + 1}-DI2`,
        bit_value_type: "bit_value"
      })),
      Array.from({ length: 32 }, (_, index) => ({
        reg_idx: index < 16 ? 0 : 1,
        bit_offset: index % 16,
        bit_length: 1,
        bit_name: `BMU${index + 1}-DI3`,
        bit_value_type: "bit_value"
      })),
      ...SHARE.null(7),
      [
        {
          reg_idx: 0,
          bit_offset: 0,
          bit_length: 1,
          bit_name: "CAN1通讯状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 1,
          bit_length: 1,
          bit_name: "CAN2通讯状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 2,
          bit_length: 1,
          bit_name: "CAN3通讯状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 3,
          bit_length: 1,
          bit_name: "预留",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 4,
          bit_length: 1,
          bit_name: "RS485-1通讯状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 5,
          bit_length: 1,
          bit_name: "RS485-2通讯状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 6,
          bit_length: 1,
          bit_name: "RS485-3通讯状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 7,
          bit_length: 1,
          bit_name: "预留",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 8,
          bit_length: 1,
          bit_name: "预留",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 9,
          bit_length: 1,
          bit_name: "Ethernet1通讯状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 10,
          bit_length: 1,
          bit_name: "预留",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "正常",
            1: "异常"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 11,
          bit_length: 1,
          bit_name: "主正接触状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "断开",
            1: "闭合"
          }
        },
        {
          reg_idx: 0,
          bit_offset: 12,
          bit_length: 1,
          bit_name: "主负接触状态",
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "断开",
            1: "闭合"
          }
        }
      ],
      ...SHARE.null(4),
      Array.from({ length: 16 }, (_, index): BitConfig => {
        const bit_names = [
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
          reg_idx: 0,
          bit_offset: index,
          bit_length: 1,
          bit_name: bit_names[index],
          bit_value_type: "bit_mapping",
          bit_mapping: {
            0: "无故障",
            1: "有故障"
          },
          alarm_level: 1
        };
      }),
      ...SHARE.null(1),
      ...Array.from({ length: 8 }, () =>
        Array.from(
          { length: 32 },
          (_, index): BitConfig => ({
            reg_idx: index < 16 ? 0 : 1,
            bit_offset: index % 16,
            bit_length: 1,
            bit_name: `BMU${index + 1}`,
            bit_value_type: "bit_mapping",
            bit_mapping: {
              0: "无故障",
              1: "有故障"
            },
            alarm_level: 2,
            alarm_class: "cell"
          })
        )
      ),
      ...Array.from({ length: 6 }, () =>
        Array.from({ length: 32 }, (_, index): BitConfig => {
          // 每个 BMU 占 2 个 bit，计算在整个 64 位中的起始 bit 位置
          const totalBitOffset = index * 2;
          // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
          const reg_idx = Math.floor(totalBitOffset / 16);
          // 在寄存器内的 bit 偏移：对 16 取余
          const bit_offset = totalBitOffset % 16;
          return {
            reg_idx, // 0 ~ 3
            bit_offset, // 0, 2, 4, ..., 14
            bit_length: 2, // 每个 BMU 占 2 位
            bit_name: `BMU${index + 1}`,
            bit_value_type: "bit_mapping",
            bit_mapping: AlarmLevelMap,
            alarm_level: 2,
            alarm_class: "bmu"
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
        const reg_idx = Math.floor(totalBitOffset / 16);
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx,
          bit_offset,
          bit_length: 2,
          bit_name: item,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 1,
          alarm_class: "cluster"
        };
      }),
      ...SHARE.null(3),
      Array.from({ length: 128 }, (_, index): BitConfig => {
        // 每个 BMU 占 2 个 bit，计算在整个 64 位中的起始 bit 位置
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 afe 占 2 位
          bit_name: `AFE${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 2,
          alarm_class: "afe"
        };
      })
    ]
  },
  cell_OV: {
    data_name: ["单体过压"],
    data_type: params_data_type.cell_OV.map(item => item.data_type),
    data_word_length: params_data_type.cell_OV.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Cell${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  },
  cell_UV: {
    data_name: ["单体欠压"],
    data_type: params_data_type.cell_UV.map(item => item.data_type),
    data_word_length: params_data_type.cell_UV.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Cell${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  },
  cell_ChrgOT: {
    data_name: ["充电单体过温"],
    data_type: params_data_type.cell_ChrgOT.map(item => item.data_type),
    data_word_length: params_data_type.cell_ChrgOT.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Temp${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  },
  cell_ChrgUT: {
    data_name: ["充电单体欠温"],
    data_type: params_data_type.cell_ChrgUT.map(item => item.data_type),
    data_word_length: params_data_type.cell_ChrgUT.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Temp${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  },
  cell_DisChrgOT: {
    data_name: ["放电单体过温"],
    data_type: params_data_type.cell_DisChrgOT.map(item => item.data_type),
    data_word_length: params_data_type.cell_DisChrgOT.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Temp${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  },
  cell_DisChrgUT: {
    data_name: ["放电单体欠温"],
    data_type: params_data_type.cell_DisChrgUT.map(item => item.data_type),
    data_word_length: params_data_type.cell_DisChrgUT.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Temp${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  },
  cell_SOCH: {
    data_name: ["单体SOC过高"],
    data_type: params_data_type.cell_SOCH.map(item => item.data_type),
    data_word_length: params_data_type.cell_SOCH.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Cell${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  },
  cell_SOCL: {
    data_name: ["单体SOC过低"],
    data_type: params_data_type.cell_SOCL.map(item => item.data_type),
    data_word_length: params_data_type.cell_SOCL.map(
      item => item.data_word_length
    ),
    data_bit_config: [
      Array.from({ length: 4096 }, (_, index): BitConfig => {
        // 每个 cell 占 2 个 bit：4096 单体 = 512 寄存器容量
        const totalBitOffset = index * 2;
        // 寄存器索引：每 16 位一个寄存器，所以除以 16 取整
        const reg_idx = Math.floor(totalBitOffset / 16);
        // 在寄存器内的 bit 偏移：对 16 取余
        const bit_offset = totalBitOffset % 16;
        return {
          reg_idx, // 0 ~ 3
          bit_offset, // 0, 2, 4, ..., 14
          bit_length: 2, // 每个 cell 占 2 位
          bit_name: `Cell${index + 1}`,
          bit_value_type: "bit_mapping",
          bit_mapping: AlarmLevelMap,
          alarm_level: 3,
          alarm_class: "cell"
        };
      })
    ]
  }
};

const params_propMap: Record<ClassType, PointTable> = {
  cell_vltg: {
    //id: seq(ADDR_NUM_MAP.cell),
    data_name: names("cell", ADDR_NUM_MAP.cell)
  },
  cell_temp: {
    //id: seq(ADDR_NUM_MAP.cell),
    data_name: names("temp", ADDR_NUM_MAP.cell)
  },
  cell_soc: {
    //id: seq(ADDR_NUM_MAP.cell),
    data_name: names("cell", ADDR_NUM_MAP.cell)
  },
  cell_soh: {
    //id: seq(ADDR_NUM_MAP.cell),
    data_name: names("cell", ADDR_NUM_MAP.cell)
  },
  system_summary: {
    // data_name 待补充
    //id: seq(ADDR_NUM_MAP.system_summary),
    data_name: params_props.system_summary.data_name,
    data_type: params_props.system_summary.data_type,
    data_min: params_props.system_summary.data_min,
    data_max: params_props.system_summary.data_max,
    data_res: params_props.system_summary.data_res,
    data_offset: SHARE.zero(ADDR_NUM_MAP_WITHOUT_RES.system_summary),
    data_unit: params_props.system_summary.data_unit,
    data_word_length: params_props.system_summary.data_word_length,
    data_isHiden: params_props.system_summary.data_name.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    }),
    data_class: params_props.system_summary.data_class
  },
  cluster_summary: {
    data_name: params_props.cluster_summary.data_name,
    data_type: params_props.cluster_summary.data_type,
    data_res: params_props.cluster_summary.data_res,
    data_offset: params_props.cluster_summary.data_offset,
    data_word_length: params_props.cluster_summary.data_word_length,
    data_bit_config: params_props.cluster_summary.data_bit_config,
    data_unit: params_props.cluster_summary.data_unit,
    data_isHiden: params_props.cluster_summary.data_name.map(item => {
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
  pack_summary: {
    data_name: params_props.pack_summary.data_name,
    data_type: params_props.pack_summary.data_type,
    data_res: params_props.pack_summary.data_res,
    data_offset: params_props.pack_summary.data_offset,
    data_word_length: params_props.pack_summary.data_word_length,
    data_bit_config: params_props.pack_summary.data_bit_config,
    data_unit: params_props.pack_summary.data_unit
  },
  power_off_data: {
    data_name: params_props.power_off_data.data_name,
    data_type: params_props.power_off_data.data_type,
    data_res: params_props.power_off_data.data_res,
    data_offset: params_props.power_off_data.data_offset,
    data_word_length: params_props.power_off_data.data_word_length,
    data_bit_config: params_props.power_off_data.data_bit_config,
    data_unit: params_props.power_off_data.data_unit,
    data_isHiden: params_props.power_off_data.data_name.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    })
  },
  pcs_data: {
    data_name: names("pcs_param", ADDR_NUM_MAP.pcs_data)
  },
  cooler_data: {
    data_name: names("cooler_param", ADDR_NUM_MAP.cooler_data)
  },
  dehumidifier_data: {
    data_name: names("dehumidifier_param", ADDR_NUM_MAP.dehumidifier_data)
  },
  firefighting_data: {
    data_name: names("firefighting_param", ADDR_NUM_MAP.firefighting_data)
  },
  dido: {
    data_name: params_props.dido.data_name,
    data_type: params_props.dido.data_type,
    data_word_length: params_props.dido.data_word_length,
    data_bit_config: params_props.dido.data_bit_config,
    data_isHiden: params_props.dido.data_name.map(item => {
      const hidenParamsName = ["预留"];
      return hidenParamsName.includes(item);
    })
  },
  cell_OV: {
    data_name: params_props.cell_OV.data_name,
    data_type: params_props.cell_OV.data_type,
    data_word_length: params_props.cell_OV.data_word_length,
    data_bit_config: params_props.cell_OV.data_bit_config
  },
  cell_UV: {
    data_name: params_props.cell_UV.data_name,
    data_type: params_props.cell_UV.data_type,
    data_word_length: params_props.cell_UV.data_word_length,
    data_bit_config: params_props.cell_UV.data_bit_config
  },
  cell_ChrgOT: {
    data_name: params_props.cell_ChrgOT.data_name,
    data_type: params_props.cell_ChrgOT.data_type,
    data_word_length: params_props.cell_ChrgOT.data_word_length,
    data_bit_config: params_props.cell_ChrgOT.data_bit_config
  },
  cell_ChrgUT: {
    data_name: params_props.cell_ChrgUT.data_name,
    data_type: params_props.cell_ChrgUT.data_type,
    data_word_length: params_props.cell_ChrgUT.data_word_length,
    data_bit_config: params_props.cell_ChrgUT.data_bit_config
  },
  cell_DisChrgOT: {
    data_name: params_props.cell_DisChrgOT.data_name,
    data_type: params_props.cell_DisChrgOT.data_type,
    data_word_length: params_props.cell_DisChrgOT.data_word_length,
    data_bit_config: params_props.cell_DisChrgOT.data_bit_config
  },
  cell_DisChrgUT: {
    data_name: params_props.cell_DisChrgUT.data_name,
    data_type: params_props.cell_DisChrgUT.data_type,
    data_word_length: params_props.cell_DisChrgUT.data_word_length,
    data_bit_config: params_props.cell_DisChrgUT.data_bit_config
  },
  cell_SOCH: {
    data_name: params_props.cell_SOCH.data_name,
    data_type: params_props.cell_SOCH.data_type,
    data_word_length: params_props.cell_SOCH.data_word_length,
    data_bit_config: params_props.cell_SOCH.data_bit_config
  },
  cell_SOCL: {
    data_name: params_props.cell_SOCL.data_name,
    data_type: params_props.cell_SOCL.data_type,
    data_word_length: params_props.cell_SOCL.data_word_length,
    data_bit_config: params_props.cell_SOCL.data_bit_config
  }
};

// ---------- 类定义 ----------

const classes_fieldsMap: Record<ClassType, ClassTable> = {
  cell_vltg: {
    class: "cell_vltg",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    addr_start: 0x0000,
    addr_num: ADDR_NUM_MAP.cell,
    data_invalid_value: "0x7FFF",
    data_disconnect_value: "0x7FFE",
    data_type: "uint16",
    data_min: 0,
    data_max: 5,
    data_res: 0.001,
    data_offset: 0,
    data_unit: "V",
    data_props: params_propMap.cell_vltg
  },
  cell_temp: {
    class: "cell_temp",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    addr_start: 0x1000,
    addr_num: ADDR_NUM_MAP.cell,
    data_invalid_value: "0x7FFF",
    data_disconnect_value: "0x7FFE",
    data_type: "int16",
    data_min: -40,
    data_max: 125,
    data_res: 0.1,
    data_offset: 0,
    data_unit: "℃",
    data_props: params_propMap.cell_temp
  },
  cell_soc: {
    class: "cell_soc",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    addr_start: 0x2000,
    addr_num: ADDR_NUM_MAP.cell,
    data_invalid_value: "0x7FFF",
    data_type: "uint16",
    data_min: 0,
    data_max: 100,
    data_res: 0.1,
    data_offset: 0,
    data_unit: "%",
    data_props: params_propMap.cell_soc
  },
  cell_soh: {
    class: "cell_soh",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: true,
    addr_start: 0x3000,
    addr_num: ADDR_NUM_MAP.cell,
    data_invalid_value: "0x7FFF",
    data_type: "uint16",
    data_min: 0,
    data_max: 100,
    data_res: 0.1,
    data_offset: 0,
    data_unit: "%",
    data_props: params_propMap.cell_soh
  },
  system_summary: {
    class: "system_summary",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x4000,
    addr_num: ADDR_NUM_MAP_WITHOUT_RES.system_summary,
    data_invalid_value: "0x7FFF",
    data_props: params_propMap.system_summary
  },
  cluster_summary: {
    class: "cluster_summary",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x4100,
    addr_num: ADDR_NUM_MAP_WITHOUT_RES.cluster_summary,
    data_invalid_value: "0x7FFF",
    data_props: params_propMap.cluster_summary
  },
  pack_summary: {
    class: "pack_summary",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x4200,
    addr_num: ADDR_NUM_MAP_WITHOUT_RES.pack_summary,
    data_props: params_propMap.pack_summary
  },
  power_off_data: {
    class: "power_off_data",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x5200,
    addr_num: ADDR_NUM_MAP_WITHOUT_RES.power_off_data,
    data_props: params_propMap.power_off_data
  },
  pcs_data: {
    class: "pcs_data",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x4500,
    addr_num: ADDR_NUM_MAP.pcs_data,
    data_type: "uint16",
    data_min: 0,
    data_max: 65535,
    data_res: 1,
    data_offset: 0,
    data_unit: "/",
    data_props: params_propMap.pcs_data
  },
  cooler_data: {
    class: "cooler_data",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x4580,
    addr_num: ADDR_NUM_MAP.cooler_data,
    data_type: "uint16",
    data_min: 0,
    data_max: 65535,
    data_res: 1,
    data_offset: 0,
    data_unit: "/",
    data_props: params_propMap.cooler_data
  },
  dehumidifier_data: {
    class: "dehumidifier_data",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x4600,
    addr_num: ADDR_NUM_MAP.dehumidifier_data,
    data_type: "uint16",
    data_min: 0,
    data_max: 65535,
    data_res: 1,
    data_offset: 0,
    data_unit: "/",
    data_props: params_propMap.dehumidifier_data
  },
  firefighting_data: {
    class: "firefighting_data",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0x4680,
    addr_num: ADDR_NUM_MAP.firefighting_data,
    data_type: "uint16",
    data_min: 0,
    data_max: 65535,
    data_res: 1,
    data_offset: 0,
    data_unit: "/",
    data_props: params_propMap.firefighting_data
  },
  dido: {
    class: "dido",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xa000,
    addr_num: ADDR_NUM_MAP_WITHOUT_RES.dido,
    data_props: params_propMap.dido
  },
  cell_OV: {
    class: "cell_OV",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xa080,
    addr_num: ADDR_NUM_MAP.cell_OV,
    data_props: params_propMap.cell_OV
  },
  cell_UV: {
    class: "cell_UV",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xa280,
    addr_num: ADDR_NUM_MAP.cell_UV,
    data_props: params_propMap.cell_UV
  },
  cell_ChrgOT: {
    class: "cell_ChrgOT",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xa480,
    addr_num: ADDR_NUM_MAP.cell_ChrgOT,
    data_props: params_propMap.cell_ChrgOT
  },
  cell_ChrgUT: {
    class: "cell_ChrgUT",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xa680,
    addr_num: ADDR_NUM_MAP.cell_ChrgUT,
    data_props: params_propMap.cell_ChrgUT
  },
  cell_DisChrgOT: {
    class: "cell_DisChrgOT",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xa880,
    addr_num: ADDR_NUM_MAP.cell_DisChrgOT,
    data_props: params_propMap.cell_DisChrgOT
  },
  cell_DisChrgUT: {
    class: "cell_DisChrgUT",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xaa80,
    addr_num: ADDR_NUM_MAP.cell_DisChrgUT,
    data_props: params_propMap.cell_DisChrgUT
  },
  cell_SOCH: {
    class: "cell_SOCH",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xac80,
    addr_num: ADDR_NUM_MAP.cell_SOCH,
    data_props: params_propMap.cell_SOCH
  },
  cell_SOCL: {
    class: "cell_SOCL",
    parmLevel: "cluster",
    functionCode: "04",
    isSharedProps: false,
    addr_start: 0xae80,
    addr_num: ADDR_NUM_MAP.cell_SOCL,
    data_props: params_propMap.cell_SOCL
  }
};

// ---------- 开发期校验 ----------

const PARAM_COLUMNS: (keyof PointTable)[] = [
  "id",
  "data_name",
  "data_type",
  "data_min",
  "data_max",
  "data_res",
  "data_offset",
  "data_unit",
  "data_word_length",
  "data_bit_config"
];
/** 计算某类点表的寄存器总数：Σ data_word_length（缺省 1） */
function totalRegisters(cls: ClassTable): number {
  const props = cls.data_props;
  const paramNum = props.data_name.length;
  const wordLengths = props.data_word_length;
  if (!wordLengths) return paramNum; // 共享属性的类未定义 data_word_length，直接返回参数个数
  let total = 0;
  for (let i = 0; i < paramNum; i++) total += wordLengths[i] ?? 1; //其余则计算wordLengths总长度
  return total;
}

/**
 * 点表完整性校验（worker 启动时调用，失败直接 throw）：
 * 1. 参数个数校验：同类下所有已定义列长度一致（等于该类参数个数）
 * 2. 寄存器个数校验：Σ data_word_length（缺省 1）=== addr_num
 */
function assertColumnLength(): void {
  for (const [name, cls] of Object.entries(classes_fieldsMap)) {
    // 1. 参数个数校验：已定义列长度必须一致
    let paramNum: number | undefined;
    for (const col of PARAM_COLUMNS) {
      const arr = cls.data_props[col];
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
    if (regTotal !== cls.addr_num) {
      throw new Error(
        `[点表] ${name} 寄存器总数(${regTotal})与 addr_num(${cls.addr_num})不一致`
      );
    } else
      console.log(
        `[点表] ${name} 寄存器总数(${regTotal})与 addr_num(${cls.addr_num})一致`
      );
  }
}

// ---------- 静态模板缓存 ----------

const templateCache = new WeakMap<ClassTable, BuildTemplate>();

function getTemplate(cls: ClassTable): BuildTemplate {
  let tpl = templateCache.get(cls);
  if (tpl) return tpl;

  const props = cls.data_props;
  const isSharedProps = cls.isSharedProps;
  const paramNum = props.data_name.length;
  const statics: Build_data[] = new Array(paramNum);
  const slices: BuildTemplate["slices"] = new Array(paramNum);

  let dataIndex = 0; // 寄存器索引
  for (let i = 0; i < paramNum; i++) {
    const wordLength = props.data_word_length?.[i] ?? 1;
    statics[i] = isSharedProps
      ? {
          id: i + 1,
          data_name: props.data_name[i],
          data_address: cls.addr_start + i,
          data_type: cls.data_type,
          data_res: cls.data_res,
          data_offset: cls.data_offset,
          data_word_length: props.data_word_length?.[i],
          data_bit_config: props.data_bit_config?.[i],
          data_unit: cls.data_unit,
          data_value: 0
        }
      : {
          id: i + 1,
          data_name: props.data_name[i],
          data_address: cls.addr_start + dataIndex,
          data_type: props.data_type?.[i],
          data_res: props.data_res?.[i],
          data_offset: props.data_offset?.[i],
          data_word_length: props.data_word_length?.[i],
          data_bit_config: props.data_bit_config?.[i],
          data_unit: props.data_unit?.[i],
          data_value: 0,
          data_isHiden: props.data_isHiden?.[i],
          data_class: props.data_class?.[i]
        };
    slices[i] = { start: dataIndex, length: wordLength };
    dataIndex += wordLength;
  }

  tpl = { statics, slices, regTotal: dataIndex, isSharedProps };
  templateCache.set(cls, tpl);
  return tpl;
}

/**
 * 构建解析数据：静态字段复用模板对象，仅覆写 data_value，轮询零静态分配。
 *
 * 注意：返回数组中的对象为缓存模板的复用引用，调用方不应跨轮询周期持有；
 * 当前消费链（parse_raw_data 展开为新对象 → process.send 同步序列化）安全。
 */
function build_data(data: number[], cls: ClassTable): Build_data[] {
  const tpl = getTemplate(cls);

  if (tpl.isSharedProps) {
    if (data.length > tpl.statics.length) {
      throw new Error(
        `[点表] ${cls.class} 读取寄存器数(${data.length})超过该类参数个数(${tpl.statics.length})`
      );
    }
    return data.map((value, i) => {
      const item = tpl.statics[i];
      item.data_value = value;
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
    item.data_value =
      length === 1 ? data[start] : data.slice(start, start + length);
    return item;
  });
}
export {
  assertColumnLength,
  classes_fieldsMap,
  build_data,
  SHARE,
  ADDR_NUM_MAP_WITHOUT_RES
};
