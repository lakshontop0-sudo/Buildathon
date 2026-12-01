import { api } from "./api.js";

export const reportService = {
  summary: ({ from, to, patientId } = {}) => api.get("/api/reports", { from, to, patientId }),
  stock: ({ patientId } = {}) =>
    api.get("/api/reports/stock", { patientId }).then((d) => d.stock ?? []),
  refillAlerts: ({ patientId } = {}) =>
    api.get("/api/reports/refill-alerts", { patientId }).then((d) => d.alerts ?? d.items ?? []),
};
