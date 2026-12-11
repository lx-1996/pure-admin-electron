const Layout = () => import("@/layout/index.vue");

export default {
  path: "/remoteParam",
  name: "RemoteParam",
  component: Layout,
  redirect: "/systemParamConfig",
  meta: {
    icon: "ep/setting",
    title: "遥调参数",
    rank: 1
  },
  children: [
    {
      path: "/systemParamConfig",
      name: "systemParamConfig",
      component: () =>
        import("@/views/bcu/remoteParam/systemConfigParam/index.vue"),
      meta: {
        title: "系统参数配置",
        showParent: true
      }
    }
  ]
} satisfies RouteConfigsTable;
