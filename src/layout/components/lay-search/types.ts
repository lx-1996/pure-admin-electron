interface OptionsItem {
  path: string;
  type: "history" | "collect";
  meta: {
    icon?: string;
    title?: string;
  };
}

interface DragItem {
  oldIndex: number;
  newIndex: number;
}

interface Props {
  value: string;
  options: Array<OptionsItem>;
}

export type { OptionsItem, DragItem, Props };
