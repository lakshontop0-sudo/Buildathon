import { api } from "./api.js";

export const scheduleService = {
  day: ({ date, days = 1, patientId } = {}) =>
    api.get("/api/schedules", { date, days, patientId }).then((d) => d.doses ?? []),
  published: () => api.get("/api/schedules/published").then((d) => d.schedules ?? []),
  history: ({ from, to, status, medicineId, patientId } = {}) =>
    api.get("/api/dose-logs", { from, to, status, medicineId, patientId }).then((d) => d.doses ?? []),
  confirm: (id, { status, note }) => api.post(`/api/dose-logs/${id}/confirm`, { status, note }),
  correct: (id, { status, reason, quantity }) => api.post(`/api/dose-logs/${id}/correct`, { status, reason, quantity }),
  historyOfDose: (id) => api.get(`/api/dose-logs/${id}/history`).then((d) => d.history ?? []),
  upcoming: ({ withinMinutes = 720, patientId } = {}) =>
    api.get("/api/reminders/upcoming", { withinMinutes, patientId }).then((d) => d.doses ?? []),
  overdue: ({ patientId } = {}) => api.get("/api/reminders/overdue", { patientId }).then((d) => d.doses ?? []),
  rules: ({ patientId }) => api.get("/api/reminders/rules", { patientId }),
};
