// The few Electron APIs the plugin calls, typed locally so that building it
// does not require the Electron package (Hyper provides the real module).

export interface ElectronMain {
  ipcMain: {
    handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void;
    removeHandler(channel: string): void;
  };
}

export interface ElectronRenderer {
  clipboard: {writeText(text: string): void};
  ipcRenderer: {invoke(channel: string, ...args: unknown[]): Promise<unknown>};
}
