import Cell from "./cell/index.vue";
// import systemSummary from "./system_summary/index.vue";
import clusterSummary from "./cluster_summary/index.vue";
import test from "./test/index.vue";
export const list = [
  {
    key: "cell",
    title: "单体数据",
    component: Cell
  },
  // {
  //   key: "systemSummary",
  //   title: "系统汇总",
  //   component: systemSummary
  // },
  {
    key: "clusterSummary",
    title: "簇端汇总",
    component: clusterSummary
  },
  {
    key: "test",
    title: "测试",
    component: test
  }
];
