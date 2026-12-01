import { api } from "./api.js";

export const prescriptionService = {
  list: ({ patientId } = {}) =>
    api.get("/api/prescriptions", { patientId }).then((d) => d.prescriptions ?? []),
  create: (payload) => api.post("/api/prescriptions", payload).then((d) => d.prescription),
  remove: (id) => api.delete(`/api/prescriptions/${id}`),
};
