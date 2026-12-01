import { api } from "./api.js";

export const medicineService = {
  list: ({ patientId, includeInactive } = {}) =>
    api.get("/api/medicines", { patientId, includeInactive }).then((d) => d.medicines),
  get: (id) => api.get(`/api/medicines/${id}`),          // { medicine, timings, schedule }
  create: (payload) => api.post("/api/medicines", payload),
  update: (id, payload) => api.put(`/api/medicines/${id}`, payload),
  remove: (id) => api.delete(`/api/medicines/${id}`),
  stock: (id) => api.get(`/api/medicines/${id}/stock`),
  ledger: (id) => api.get(`/api/medicines/${id}/ledger`).then((d) => d.entries ?? d.ledger ?? []),
  refill: (id, payload) => api.post(`/api/medicines/${id}/refill`, payload),
  adjust: (id, payload) => api.post(`/api/medicines/${id}/stock-adjust`, payload),
};
