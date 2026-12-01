import { api } from "./api.js";

export const extrasService = {
  notifications: () => api.get("/api/notifications"),
  markRead: (ids) => api.post("/api/notifications/read", { ids }),
  audit: ({ limit = 100 } = {}) => api.get("/api/audit-logs", { limit }).then((d) => d.entries ?? []),
  updateProfile: (patch) => api.put("/api/auth/me", patch).then((d) => d.profile),

  /**
   * "Download my data". Fetched with the bearer token (a plain <a href> cannot
   * carry it), then saved as a file in the browser.
   */
  async downloadExport() {
    const data = await api.get("/api/export");
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `medtrack-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return data;
  },
};
