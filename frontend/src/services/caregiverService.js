import { api } from "./api.js";

export const caregiverService = {
  patients: () => api.get("/api/caregiver/patients").then((d) => d.patients ?? []),
  schedule: (patientId, { date, days = 1 } = {}) =>
    api.get(`/api/caregiver/patients/${patientId}/schedule`, { date, days }).then((d) => d.doses ?? []),
  doses: (patientId, { from, to } = {}) =>
    api.get(`/api/caregiver/patients/${patientId}/doses`, { from, to }).then((d) => d.doses ?? []),
  confirm: (doseId, { status, note }) => api.post(`/api/caregiver/doses/${doseId}/confirm`, { status, note }),
  activity: ({ patientId, from, to, limit } = {}) =>
    api.get("/api/caregiver/activity", { patientId, from, to, limit }).then((d) => d.activity ?? []),
  assign: (payload) => api.post("/api/caregiver/assignments", payload),
  revoke: (id) => api.delete(`/api/caregiver/assignments/${id}`),
};
