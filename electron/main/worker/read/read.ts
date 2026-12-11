import type {
  ModbusTCPClient,
  ThisClientBMUConfigData
} from "../client/clientClass";
import { CLASSES_FIELDS_MAP, buildData } from "../point/tableGenerate";
import type { ClassType, FunctionCode, ParsedData } from "../types/dataPoint";
import type { WorkerDataMessage } from "../types/worker";
import {
  parseRawData,
  getCellData,
  getPackData,
  getCellAlarmData,
  getOfflineSummData,
  getBalancePassiveData,
  BIT_LIMIT_RULES
} from "../point/parse";
import { writeLog } from "../logger";
import {
  READ_PARAMS,
  CELL_CLASS,
  PACK_CLASS,
  CELL_ALARM_CLASS,
  TEMP_ALARM_CLASS
} from "./constant";
import { stampAlarmOccurredAt, syncClearedCellAlarms } from "./alarm";

async function repeatRead(
  client: ModbusTCPClient,
  addStart: number,
  addNumTotal: number,
  functionCode: FunctionCode
) {
  let remainNum = addNumTotal;
  let remainStart = addStart;
  const res = [];
  while (remainNum > 0) {
    const addNumRead = Math.min(remainNum, READ_PARAMS.MAX_READ_NUM);
    const resTemp =
      functionCode === "04"
        ? await client.client.readInputRegisters(remainStart, addNumRead)
        : await client.client.readHoldingRegisters(remainStart, addNumRead);
    res.push(...resTemp.data);
    remainNum -= READ_PARAMS.MAX_READ_NUM;
    remainStart = remainStart + READ_PARAMS.MAX_READ_NUM;
  }
  return res;
}
async function readDataInternal(
  client: ModbusTCPClient,
  dataClass: ClassType,
  bmuConfig?: ThisClientBMUConfigData,
  throwOnError = false
): Promise<ParsedData[]> {
  const filedsMap = CLASSES_FIELDS_MAP[dataClass];
  let addrNum;
  if (CELL_CLASS.includes(dataClass) && bmuConfig) {
    if (dataClass == "cellTemp") addrNum = bmuConfig.totalTempNum;
    else addrNum = bmuConfig.totalCellNum;
  } else if (
    (CELL_ALARM_CLASS.includes(dataClass) ||
      TEMP_ALARM_CLASS.includes(dataClass)) &&
    bmuConfig
  ) {
    const total = TEMP_ALARM_CLASS.includes(dataClass)
      ? bmuConfig.totalTempNum
      : bmuConfig.totalCellNum;
    addrNum = Math.ceil(total / 8); // 用 ceil，避免总数不是 8 的整数倍时漏读最后一个寄存器
  } else if (
    (dataClass === "offlineInfoCell" || dataClass === "offlineInfoAfe") &&
    bmuConfig
  ) {
    const total =
      dataClass === "offlineInfoCell"
        ? bmuConfig.totalCellNum
        : bmuConfig.totalTempNum;
    addrNum = Math.ceil(total / 16);
  } else if (dataClass === "balancePassive" && bmuConfig) {
    const total = bmuConfig.totalCellNum;
    addrNum = Math.ceil(total / 16);
  } else addrNum = filedsMap.addrNum;
  try {
    const readResult = await repeatRead(
      client,
      filedsMap.addrStart,
      addrNum,
      filedsMap.functionCode
    );
    const dataBuild = buildData(readResult, filedsMap);
    const rule = bmuConfig ? BIT_LIMIT_RULES[dataClass] : undefined;
    const dataParsed = parseRawData(
      dataBuild,
      rule && bmuConfig
        ? item => rule(bmuConfig, item.dataName ?? "")
        : undefined
    );
    if (CELL_CLASS.includes(dataClass) && bmuConfig) {
      const isTemp = dataClass === "cellTemp";
      const cellData = getCellData(bmuConfig, dataParsed, isTemp);
      //writeLog("index", parsedData);
      const message: WorkerDataMessage = {
        type: "data",
        class: dataClass,
        data: cellData,
        ip: client.clientProps.host
      };
      process.send?.(message);
    } else if (PACK_CLASS.includes(dataClass) && bmuConfig) {
      const packData = getPackData(dataParsed, client.clientData.alarmSummary);
      // dido 承载一级/BMU/AFE 告警位：解析完成后标注告警发生时间
      if (dataClass === "dido") {
        stampAlarmOccurredAt(client, dataClass, packData, Date.now());
        syncClearedCellAlarms(client);
      }
      const message: WorkerDataMessage = {
        type: "data",
        class: dataClass,
        data: packData,
        ip: client.clientProps.host
      };
      process.send?.(message);
    }
    // writeLog(dataClass, dataParsed);
    else if (
      (CELL_ALARM_CLASS.includes(dataClass) ||
        TEMP_ALARM_CLASS.includes(dataClass)) &&
      bmuConfig
    ) {
      const isTemp = TEMP_ALARM_CLASS.includes(dataClass);
      const cellAlarmData = getCellAlarmData(bmuConfig, dataParsed, isTemp);
      // 单体告警位（cellOv/cellUv/…）解析完成后标注告警发生时间
      stampAlarmOccurredAt(client, dataClass, cellAlarmData, Date.now());

      const message: WorkerDataMessage = {
        type: "data",
        class: dataClass,
        data: cellAlarmData,
        ip: client.clientProps.host
      };
      process.send?.(message);
    } else if (
      dataClass === "allFaults" ||
      dataClass === "allReserveFaults" ||
      dataClass === "faultsSummary"
    ) {
      stampAlarmOccurredAt(client, dataClass, dataParsed, Date.now());
      const message: WorkerDataMessage = {
        type: "data",
        class: dataClass,
        data: dataParsed,
        ip: client.clientProps.host
      };
      process.send?.(message);
    } else if (
      (dataClass === "offlineInfoSummary" || dataClass === "offlineInfoAfe") &&
      bmuConfig
    ) {
      const offlineDataSumm = getOfflineSummData(
        bmuConfig,
        dataParsed,
        client.clientData.alarmSummary
      );
      const message: WorkerDataMessage = {
        type: "data",
        class: dataClass,
        data: offlineDataSumm,
        ip: client.clientProps.host
      };
      process.send?.(message);
    } else if (dataClass === "balancePassive" && bmuConfig) {
      const balancePassiveData = getBalancePassiveData(bmuConfig, dataParsed);
      writeLog("balancePassive", balancePassiveData);
      const message: WorkerDataMessage = {
        type: "data",
        class: dataClass,
        data: balancePassiveData,
        ip: client.clientProps.host
      };
      process.send?.(message);
    } else {
      const message: WorkerDataMessage = {
        type: "data",
        class: dataClass,
        data: dataParsed,
        ip: client.clientProps.host
      };
      process.send?.(message);
    }
    return dataParsed;
  } catch (e) {
    const err = e instanceof Error ? { message: e.message, stack: e.stack } : e;
    writeLog(`${dataClass}-error`, err);
    console.error(e);
    client.clientProps.status = "failRead";
    if (throwOnError) throw e;
  }
  return [];
}

/** 轮询读取：失败只记录日志并标记状态，不中断读取循环 */
export async function readData(
  client: ModbusTCPClient,
  dataClass: ClassType,
  bmuConfig?: ThisClientBMUConfigData
) {
  return readDataInternal(client, dataClass, bmuConfig);
}

/** 手动读取：失败抛出异常，并把本次解析结果作为返回值交给调用方 */
export async function readDataOnce(
  client: ModbusTCPClient,
  dataClass: ClassType,
  bmuConfig?: ThisClientBMUConfigData
) {
  return readDataInternal(client, dataClass, bmuConfig, true);
}
