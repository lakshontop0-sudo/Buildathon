import { api } from "./api.js";

export const healthService = {
  list: ({ type, from, to, limit, patientId } = {}) =>
    api.get("/api/health-records", { type, from, to, limit, patientId }).then((d) => d.records ?? []),
  latest: ({ patientId } = {}) =>
    api.get("/api/health-records/latest", { patientId }).then((d) => d.latest ?? {}),
  create: (payload) => api.post("/api/health-records", payload),
};
