import type { ClassType } from "../types/dataPoint";

/** 分段读取参数（读取周期由 clientProps.readInterval 控制，见 worker.ts 的读取循环） */
export const READ_PARAMS = {
  MAX_READ_NUM: 125
};

export const CELL_CLASS: ClassType[] = [
  "cellVltg",
  "cellTemp",
  "cellSoc",
  "cellSoh"
];
export const PACK_CLASS: ClassType[] = ["packSummary", "dido"];
export const CELL_ALARM_CLASS: ClassType[] = [
  "cellOv",
  "cellUv",
  "cellSoch",
  "cellSocl"
];
export const TEMP_ALARM_CLASS: ClassType[] = [
  "cellChrgOt",
  "cellChrgUt",
  "cellDisChrgOt",
  "cellDisChrgUt"
];
