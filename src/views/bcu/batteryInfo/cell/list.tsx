import CellData from "./cellChild.vue";
import { defineComponent, h, type Component } from "vue";
import BMUDataChild from "../pack_summary/index.vue";
import SysDataChild from "../system_summary/index.vue";
const bmu = (dataClass: string): Component =>
  defineComponent({
    name: `BMU-${dataClass}`,
    setup: () => () =>
      h("div", { class: "flex flex-col gap-1" }, [
        h(SysDataChild, { dataClass }),
        h(BMUDataChild, { dataClass })
      ])
  });
const cell = (cellDataClass: string, sysDataClass: string): Component =>
  defineComponent({
    name: `Cell-${cellDataClass}`,
    setup: () => () => h(CellData, { cellDataClass, sysDataClass })
  });
export const list: { key: string; title: string; component: Component }[] = [
  {
    key: "cellVltg",
    title: "单体电压(V)",
    component: cell("cellVltg", "单体电压")
  },
  {
    key: "cellTemp",
    title: "单体温度(℃)",
    component: cell("cellTemp", "单体温度")
  },
  {
    key: "cellSoc",
    title: "单体SOC(%)",
    component: cell("cellSoc", "单体SOC")
  },
  {
    key: "cellSoh",
    title: "单体SOH(%)",
    component: cell("cellSoh", "单体SOH")
  },
  {
    key: "bmuVltg",
    title: "BMU电压(V)",
    component: bmu("BMU电压")
  },
  {
    key: "bmuTemp",
    title: "BMU电路板温度(℃)",
    component: bmu("BMU电路板温度")
  },
  {
    key: "bmuSoc",
    title: "BMU-SOC(%)",
    component: bmu("BMU-SOC")
  },
  {
    key: "bmuConnectT",
    title: "动力接插件温度(℃)",
    component: bmu("动力接插件温度")
  },
  {
    key: "bmuAfeT",
    title: "铜排温度(℃)",
    component: bmu("铜排温度")
  },
  {
    key: "bmuRestartFlag",
    title: "BMU重启标志",
    component: bmu("BMU重启标志")
  }
];
