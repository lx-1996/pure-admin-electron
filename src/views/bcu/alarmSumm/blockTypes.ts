/**
 * 告警卡片视图模型：各类点表数据（dido / faultsSummary / offlineInfo*）
 * 统一转换成 BitBlock 后交给 alarmSumm 页按标签页渲染。
 * 类型放在 alarmSumm 目录下：该视图模型只服务于本页，数据源 hook 负责产出
 */

/**
 * 位状态：
 * severe=严重/故障(红) / general=一般(橙) / slight=轻微(浅橙)
 * normal=正常(主题色) / idle=无故障或未触发(灰)
 */
export type BitState = "severe" | "general" | "slight" | "normal" | "idle";

/** 单张告警位卡片 */
export type BitCard = {
  /** 列表 key */
  key: string;
  /** 卡片左侧名称：dido 为位名称，故障汇总为故障名称 */
  label: string;
  /** 卡片右侧状态值 */
  value: string;
  state: BitState;
};

/** 每类 dataName 一个数据块；colValue 为该块卡片的栅格跨度（24 栅格制，缺省 4） */
export type BitBlock = {
  dataName: string;
  bits: BitCard[];
  colValue?: number;
};
