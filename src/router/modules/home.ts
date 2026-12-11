const { VITE_HIDE_HOME } = import.meta.env;
const Layout = () => import("@/layout/index.vue");

export default {
  path: "/",
  name: "Home",
  component: Layout,
  redirect: "/page1",
  meta: {
    icon: "ep/home-filled",
    title: "运行信息",
    rank: 0
  },
  children: [
    {
      path: "/page1",
      name: "Page1",
      component: () => import("@/views/bcu/batteryInfo/index.vue"),
      meta: {
        title: "电池数据",
        showLink: VITE_HIDE_HOME === "true" ? false : true
      }
    },
    {
      path: "/page4",
      name: "Page4",
      component: () => import("@/views/bcu/realtimeAlarm/index.vue"),
      meta: {
        title: "实时告警"
      }
    },
    {
      path: "/page3",
      name: "Page3",
      component: () => import("@/views/bcu/alarmSumm/index.vue"),
      meta: {
        title: "遥信数据"
      }
    },
    {
      path: "/page2",
      name: "Page2",
      component: () => import("@/views/bcu/dido/index.vue"),
      meta: {
        title: "DIDO状态"
      }
    },
    {
      path: "/page5",
      name: "Page5",
      component: () => import("@/views/bcu/version/index.vue"),
      meta: {
        title: "版本信息"
      }
    }
  ]
} satisfies RouteConfigsTable;
