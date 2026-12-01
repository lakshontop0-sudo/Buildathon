import { api } from "./api.js";

export const assistantService = {
  /**
   * Server-side context: the API builds the data summary from the caller's own
   * records, so the browser never sends (or can spoof) it.
   */
  chat: ({ message, locale, history }) =>
    api.post("/api/assistant/chat", { message, locale, history }),
};
