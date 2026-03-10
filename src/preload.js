const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("managerApi", {
  getState: () => ipcRenderer.invoke("manager:get-state"),
  importCurrent: () => ipcRenderer.invoke("manager:import-current"),
  renameAccount: (slug, label) =>
    ipcRenderer.invoke("manager:rename-account", { slug, label }),
  deleteAccount: (slug) => ipcRenderer.invoke("manager:delete-account", slug),
  activateAccount: (slug) => ipcRenderer.invoke("manager:activate-account", slug),
  runSwitchTest: () => ipcRenderer.invoke("manager:run-switch-test"),
  openPath: (target) => ipcRenderer.invoke("manager:open-path", target),
  showError: (message) => ipcRenderer.invoke("manager:show-error", message),
});
