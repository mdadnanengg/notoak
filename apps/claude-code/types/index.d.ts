// What the pane draws from. A field keeps what is typed in it until it is drawn under another key,
// so `fill` is part of the fields' keys and counts how often they were given new text.
export type View = {
  fill: number;
  title: string;
  text: string;
  searchField: string;
  search: string;
  isEdit: boolean;
  isOpen: boolean;
  message: string;
  loads: number;
};

declare module "claude-code" {
  interface PluginState {
    notoak: { view: Shaped<View> };
  }
}
