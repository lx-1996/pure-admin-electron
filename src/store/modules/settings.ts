import { defineStore } from "pinia";
import { type SetType, store, getConfig } from "../utils";

export const useSettingStore = defineStore("pure-setting", {
  state: (): SetType => ({
    title: getConfig().Title,
    fixedHeader: getConfig().FixedHeader,
    hiddenSideBar: getConfig().HiddenSideBar
  }),
  getters: {
    getTitle(state) {
      return state.title;
    },
    getFixedHeader(state) {
      return state.fixedHeader;
    },
    getHiddenSideBar(state) {
      return state.hiddenSideBar;
    }
  },
  actions: {
    updateSetting({ key, value }) {
      if (Reflect.has(this, key)) {
        this[key] = value;
      }
    },
    changeSetting(data) {
      this.updateSetting(data);
    }
  }
});

export function useSettingStoreHook() {
  return useSettingStore(store);
}
