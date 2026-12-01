import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp, Bot, Check, Languages, Loader2, MessageCircle, Sparkles, Trash2, X,
} from "lucide-react";
import { assistantService } from "../../services/assistantService.js";
import { useAuth } from "../../context/AuthContext.jsx";

const LANGS = [
  { id: "en", label: "EN", name: "English" },
  { id: "hi", label: "हिं", name: "हिंदी" },
  { id: "kn", label: "ಕ", name: "ಕನ್ನಡ" },
];

const COPY = {
  en: {
    title: "MEDTRACK Assistant",
    subtitle: "Knows your schedule, stock and readings",
    hello: (n) => `Hi ${n} — ask me about today's doses, how this week is going, which medicine is running low, or your latest readings.`,
    placeholder: "Ask about your medicines…",
    chips: ["What's next?", "How am I doing this week?", "Which medicine is running low?", "Show my latest readings"],
    thinking: "Thinking…",
    error: "I couldn't reach the server. Check that the backend is running and try again.",
    clear: "Clear chat",
    note: "Assistant — not a doctor. It reads your records and never diagnoses.",
  },
  hi: {
    title: "MEDTRACK सहायक",
    subtitle: "आपका शेड्यूल, स्टॉक और रीडिंग जानता है",
    hello: (n) => `नमस्ते ${n} — आज की दवाइयाँ, इस हफ़्ते का हाल, कौन सी दवा ख़त्म हो रही है, या नई रीडिंग — कुछ भी पूछिए।`,
    placeholder: "अपनी दवाओं के बारे में पूछिए…",
    chips: ["अगली दवा कब?", "इस हफ़्ते कैसा चल रहा है?", "कौन सी दवा ख़त्म हो रही है?", "नई रीडिंग दिखाओ"],
    thinking: "सोच रहा हूँ…",
    error: "सर्वर से संपर्क नहीं हुआ। जाँचें कि बैकएंड चल रहा है, फिर दोबारा कोशिश करें।",
    clear: "चैट साफ़ करें",
    note: "सहायक — डॉक्टर नहीं। यह आपके रिकॉर्ड पढ़ता है, निदान नहीं करता।",
  },
  kn: {
    title: "MEDTRACK ಸಹಾಯಕ",
    subtitle: "ನಿಮ್ಮ ವೇಳಾಪಟ್ಟಿ, ಸ್ಟಾಕ್ ಮತ್ತು ರೀಡಿಂಗ್ ತಿಳಿದಿದೆ",
    hello: (n) => `ನಮಸ್ಕಾರ ${n} — ಇಂದಿನ ಡೋಸ್, ಈ ವಾರದ ಸ್ಥಿತಿ, ಯಾವ ಔಷಧ ಮುಗಿಯುತ್ತಿದೆ, ಅಥವಾ ಹೊಸ ರೀಡಿಂಗ್ ಬಗ್ಗೆ ಕೇಳಿ.`,
    placeholder: "ನಿಮ್ಮ ಔಷಧಗಳ ಬಗ್ಗೆ ಕೇಳಿ…",
    chips: ["ಮುಂದಿನ ಔಷಧ ಯಾವಾಗ?", "ಈ ವಾರ ಹೇಗಿದೆ?", "ಯಾವ ಔಷಧ ಮುಗಿಯುತ್ತಿದೆ?", "ಹೊಸ ರೀಡಿಂಗ್ ತೋರಿಸು"],
    thinking: "ಯೋಚಿಸುತ್ತಿದ್ದೇನೆ…",
    error: "ಸರ್ವರ್ ಸಿಗಲಿಲ್ಲ. ಬ್ಯಾಕೆಂಡ್ ಚಾಲನೆಯಲ್ಲಿದೆಯೇ ನೋಡಿ, ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    clear: "ಚಾಟ್ ಅಳಿಸಿ",
    note: "ಸಹಾಯಕ — ವೈದ್ಯರಲ್ಲ. ಇದು ನಿಮ್ಮ ದಾಖಲೆಗಳನ್ನು ಓದುತ್ತದೆ, ರೋಗನಿರ್ಣಯ ಮಾಡುವುದಿಲ್ಲ.",
  },
};

const STORE_KEY = "medtrack.assistant.v1";

export default function AssistantWidget() {
  const { profile } = useAuth();
  const firstName = profile?.fullName?.split(" ")[0] ?? "there";
  const [open, setOpen] = useState(false);
  const [locale, setLocale] = useState("en");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  const t = COPY[locale] ?? COPY.en;

  // Keep the conversation for the tab, so closing the panel is not a reset.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.messages)) setMessages(parsed.messages);
        if (parsed.locale) setLocale(parsed.locale);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ messages: messages.slice(-30), locale }));
    } catch { /* ignore */ }
  }, [messages, locale]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy, open]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 120);
  }, [open]);

  const greeting = useMemo(
    () => ({ id: "greeting", role: "assistant", content: t.hello(firstName), suggestions: t.chips, locale }),
    [t, firstName, locale]
  );

  const visible = messages.length ? messages : [greeting];

  async function send(text) {
    const message = (text ?? input).trim();
    if (!message || busy) return;
    setInput("");
    setError("");
    const next = [...messages, { id: `u-${Date.now()}`, role: "user", content: message }];
    setMessages(next);
    setBusy(true);
    try {
      const reply = await assistantService.chat({
        message,
        locale,
        history: next.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      });
      if (reply.locale && reply.locale !== locale) setLocale(reply.locale);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: reply.reply,
          suggestions: reply.suggestions,
          locale: reply.locale ?? locale,
        },
      ]);
    } catch (err) {
      setError(err?.message || t.error);
    } finally {
      setBusy(false);
    }
  }

  const clear = () => {
    setMessages([]);
    setError("");
    try { sessionStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
  };

  return (
    <>
      {/* floating action button */}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close the MEDTRACK assistant" : "Open the MEDTRACK assistant"}
        className={`fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-gradient-to-br from-brand-500 to-cyanbrand-500 px-4 py-3.5 text-sm font-semibold text-white shadow-[0_16px_40px_-12px_rgba(31,79,236,0.7)] transition-all hover:scale-[1.03] active:scale-95 sm:bottom-6 sm:right-6 ${
          open ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <span className="relative flex h-5 w-5 items-center justify-center">
          <Sparkles size={18} />
          <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-mint-400 ring-2 ring-brand-500" />
        </span>
        <span className="hidden sm:inline">Ask MEDTRACK</span>
      </button>

      {/* panel */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-end p-0 sm:p-6" role="dialog" aria-label="MEDTRACK assistant">
          <div className="absolute inset-0 bg-navy-950/35 backdrop-blur-[2px] animate-fade-in sm:hidden" onClick={() => setOpen(false)} />
          <div className="relative flex h-[86vh] w-full animate-fade-up flex-col overflow-hidden rounded-t-3xl bg-white shadow-lift ring-1 ring-navy-900/10 sm:h-[600px] sm:w-[404px] sm:rounded-2xl">
            {/* header */}
            <header className="relative overflow-hidden bg-navy-950 px-4 py-3.5 text-white">
              <div className="pointer-events-none absolute inset-0 grid-lines opacity-40" />
              <div className="relative flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-cyanbrand-500">
                  <Bot size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold">{t.title}</p>
                  <p className="flex items-center gap-1 truncate text-[10.5px] text-white/55">
                    <span className="h-1.5 w-1.5 rounded-full bg-mint-400" /> {t.subtitle}
                  </p>
                </div>
                <button onClick={clear} title={t.clear} aria-label={t.clear} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white">
                  <Trash2 size={15} />
                </button>
                <button onClick={() => setOpen(false)} aria-label="Close" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
                  <X size={17} />
                </button>
              </div>

              {/* language switch */}
              <div className="relative mt-3 flex items-center gap-1 rounded-lg bg-white/10 p-1 ring-1 ring-white/10">
                <Languages size={13} className="ml-1.5 mr-0.5 shrink-0 text-white/70" />
                {LANGS.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => setLocale(l.id)}
                    aria-pressed={locale === l.id}
                    className={`flex-1 rounded-md px-2 py-1 text-[11.5px] font-semibold transition-colors ${
                      locale === l.id ? "bg-white text-navy-950 shadow-sm" : "bg-white/[0.06] text-white hover:bg-white/20"
                    }`}
                  >
                    {l.label}
                    <span className={`ml-1 hidden text-[10px] font-normal sm:inline ${locale === l.id ? "text-navy-500" : "text-white/60"}`}>{l.name}</span>
                  </button>
                ))}
              </div>
            </header>

            {/* messages */}
            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-[#f8fafd] px-4 py-4">
              {visible.map((m, idx) => {
                const isLast = idx === visible.length - 1;
                return (
                <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                  {m.role === "assistant" && (
                    <span className="mr-2 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-cyanbrand-500 text-white">
                      <Bot size={14} />
                    </span>
                  )}
                  <div className={`max-w-[82%] ${m.role === "user" ? "" : "min-w-0"}`}>
                    <div
                      className={`whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        m.role === "user"
                          ? "rounded-br-md bg-navy-950 text-white"
                          : "rounded-bl-md bg-white text-navy-800 shadow-soft ring-1 ring-navy-900/[0.06]"
                      }`}
                    >
                      {m.content}
                    </div>
                    {isLast && (m.suggestions?.length > 0) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(m.locale && m.locale !== locale ? t.chips : m.suggestions).map((s) => (
                          <button
                            key={s}
                            onClick={() => send(s)}
                            disabled={busy}
                            className="rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-brand-700 ring-1 ring-brand-500/25 transition-colors hover:bg-brand-50 disabled:opacity-50"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                );
              })}

              {busy && (
                <div className="flex justify-start">
                  <span className="mr-2 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-cyanbrand-500 text-white">
                    <Bot size={14} />
                  </span>
                  <div className="flex items-center gap-1.5 rounded-2xl rounded-bl-md bg-white px-3.5 py-3 shadow-soft ring-1 ring-navy-900/[0.06]">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-navy-300 [animation-delay:-0.2s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-navy-300 [animation-delay:-0.1s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-navy-300" />
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-red-50 px-3 py-2.5 text-[12px] text-red-700 ring-1 ring-red-100">{error}</div>
              )}
            </div>

            {/* input */}
            <div className="border-t border-navy-900/[0.07] bg-white px-3 pb-3 pt-2.5">
              <form
                onSubmit={(e) => { e.preventDefault(); send(); }}
                className="flex items-end gap-2"
              >
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value.slice(0, 600))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
                  }}
                  rows={1}
                  placeholder={t.placeholder}
                  aria-label={t.placeholder}
                  className="max-h-24 min-h-[42px] flex-1 resize-none rounded-xl bg-[#f6f8fc] px-3.5 py-2.5 text-[13px] text-navy-900 ring-1 ring-navy-900/[0.07] placeholder:text-navy-300 focus:bg-white focus:ring-2 focus:ring-brand-500"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || busy}
                  aria-label="Send"
                  className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-xl bg-gradient-to-b from-brand-500 to-brand-600 text-white shadow-[0_8px_18px_-8px_rgba(31,79,236,0.7)] transition-opacity disabled:opacity-40"
                >
                  {busy ? <Loader2 size={17} className="animate-spin" /> : <ArrowUp size={18} />}
                </button>
              </form>
              <p className="mt-1.5 flex items-center justify-center gap-1 text-[10px] text-navy-400">
                <Check size={10} /> {t.note}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
