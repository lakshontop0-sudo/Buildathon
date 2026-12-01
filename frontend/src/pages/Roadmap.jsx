import { BellRing, CheckCircle2, ClipboardCheck, CloudUpload, FileText, FolderLock, KeyRound, Sparkles } from "lucide-react";
import { Badge } from "../components/ui/Bits.jsx";

const LIVE = [
  { title: "Prescriptions", body: "Records of who prescribed what and when, linked to the medicine. Scanned documents still need object storage." },
  { title: "Audit trail", body: "Every change with actor, role and timestamp, written server-side. Append-only: the client cannot edit it." },
  { title: "Profile & timezone", body: "Name, phone and timezone are editable, and future doses follow the new zone." },
  { title: "In-app notifications", body: "Overdue doses, low stock and the next dose, in the bell and as a banner." },
  { title: "Data export", body: "Download a JSON copy of your own records from Activity or Settings." },
  { title: "AI assistant", body: "Floating assistant that answers in English, Hindi and Kannada from your own data." },
];

const PENDING = [
  {
    icon: CloudUpload, title: "Backup & restore", status: "Database level",
    body: "Backups are a database operation by an administrator, not an app button. The data export is the in-app answer for a patient.",
    needs: ["Admin restore tooling (Member 3)"],
  },
  {
    icon: FolderLock, title: "Document uploads", status: "Needs storage",
    body: "Attaching a prescription scan needs a storage bucket and signed URLs. The record exists; the file does not.",
    needs: ["Supabase Storage bucket + policies", "POST /api/prescriptions/:id/file"],
  },
  {
    icon: BellRing, title: "Push notifications", status: "Needs a service",
    body: "In-app notifications work today. Background push needs a worker consuming caregiver_notifications.",
    needs: ["Web Push / FCM service", "Service worker registration"],
  },
  {
    icon: KeyRound, title: "Password reset by email", status: "Needs backend",
    body: "Supabase Auth can send a recovery link, but no reset route is exposed by the API yet.",
    needs: ["POST /api/auth/forgot-password"],
  },
];

const TONES = { "Database level": "neutral", "Needs storage": "warning", "Needs a service": "info", "Needs backend": "warning" };

export default function Roadmap() {
  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-cyanbrand-500" />
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Coming next</h2>
        </div>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-navy-500">
          What used to be a plan is mostly built now. This page keeps the honest scoreboard: what shipped, and what
          still needs work — each with the exact thing it needs.
        </p>
      </div>

      <section>
        <h3 className="text-[13px] font-bold uppercase tracking-wider text-mint-600">Live in this build</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LIVE.map((f) => (
            <div key={f.title} className="card p-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={15} className="text-mint-500" />
                <p className="text-[13.5px] font-semibold text-navy-950">{f.title}</p>
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed text-navy-500">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="text-[13px] font-bold uppercase tracking-wider text-amber-600">Still to come</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          {PENDING.map(({ icon: Icon, title, status, body, needs }) => (
            <article key={title} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f6f8fc] text-navy-400 ring-1 ring-navy-900/[0.05]">
                  <Icon size={18} />
                </span>
                <Badge tone={TONES[status]}>{status}</Badge>
              </div>
              <h4 className="mt-3 text-[14.5px] font-semibold text-navy-950">{title}</h4>
              <p className="mt-1.5 flex-1 text-[12.5px] leading-relaxed text-navy-500">{body}</p>
              <div className="mt-3 rounded-xl bg-[#f6f8fc] p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-navy-400">Needs</p>
                <ul className="mt-1.5 space-y-1">
                  {needs.map((n) => <li key={n} className="font-mono text-[11px] text-navy-600">{n}</li>)}
                </ul>
              </div>
            </article>
          ))}
        </div>
      </section>

      <p className="flex items-start gap-2 rounded-xl bg-navy-50 px-4 py-3 text-[11.5px] leading-relaxed text-navy-500">
        <ClipboardCheck size={13} className="mt-0.5 shrink-0" />
        A buildathon demo that silently mimes a backup is worse than one that names the next endpoint. Everything
        above is either working and listed under “Live”, or explicitly labelled with what it still needs.
      </p>
    </div>
  );
}
