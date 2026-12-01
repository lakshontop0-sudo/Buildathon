import { BellRing, ClipboardCheck, CloudUpload, FileText, FolderLock, KeyRound, Sparkles } from "lucide-react";
import { Badge } from "../components/ui/Bits.jsx";

const ITEMS = [
  {
    icon: FileText, title: "Prescriptions & documents", status: "Awaiting backend",
    body: "Uploading a prescription scan needs a storage bucket, an upload route and a signed-URL policy. None of those exist in the API yet, so nothing is uploaded or faked here.",
    needs: ["POST /api/prescriptions", "Supabase Storage bucket + policies"],
  },
  {
    icon: ClipboardCheck, title: "Audit history (who changed what)", status: "Awaiting backend",
    body: "Dose history is already append-only and visible per dose. A patient-facing audit trail across every record needs an audit endpoint; the database side records it, the API does not expose it yet.",
    needs: ["GET /api/audit-logs"],
  },
  {
    icon: CloudUpload, title: "Backup & restore", status: "Built elsewhere, not wired",
    body: "Database backups and the in-app restore flow are built on the database side (Member 3's backlog). They are not exposed through this backend's API, so this screen does not offer them.",
    needs: ["GET /api/backups", "POST /api/backups/:id/restore"],
  },
  {
    icon: BellRing, title: "Push notifications", status: "Partially available",
    body: "In-app reminders work today: the bell and the overdue banner poll GET /api/reminders/upcoming. Background push needs a notification service consuming caregiver_notifications — that service does not exist yet.",
    needs: ["Web Push / FCM service consuming caregiver_notifications"],
  },
  {
    icon: KeyRound, title: "Password reset by email", status: "Awaiting backend",
    body: "Supabase Auth can send a recovery link, but the API exposes no reset route. The Forgot-password screen says so instead of pretending a mail was sent.",
    needs: ["POST /api/auth/forgot-password"],
  },
  {
    icon: FolderLock, title: "Caregiver invitation by email", status: "Partially available",
    body: "Access can be granted today with a caregiver profile id. Inviting by email needs an accounts lookup the API does not publish.",
    needs: ["POST /api/caregiver/invite"],
  },
];

const TONES = {
  "Awaiting backend": "warning",
  "Built elsewhere, not wired": "neutral",
  "Partially available": "info",
};

export default function Roadmap() {
  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <Sparkles size={18} className="text-cyanbrand-500" />
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Coming next</h2>
        </div>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-navy-500">
          Features from the MEDTRACK concept that the backend does not implement yet. Each one is labelled with the
          exact endpoint it needs — this page exists so nobody mistakes a design for a working feature.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {ITEMS.map(({ icon: Icon, title, status, body, needs }) => (
          <section key={title} className="card flex flex-col p-5">
            <div className="flex items-start justify-between gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f6f8fc] text-navy-400 ring-1 ring-navy-900/[0.05]">
                <Icon size={18} />
              </span>
              <Badge tone={TONES[status]}>{status}</Badge>
            </div>
            <h3 className="mt-3.5 text-[15px] font-semibold text-navy-950">{title}</h3>
            <p className="mt-1.5 flex-1 text-[12.5px] leading-relaxed text-navy-500">{body}</p>
            <div className="mt-4 rounded-xl bg-[#f6f8fc] p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-navy-400">Needs</p>
              <ul className="mt-1.5 space-y-1">
                {needs.map((n) => (
                  <li key={n} className="font-mono text-[11px] text-navy-600">{n}</li>
                ))}
              </ul>
            </div>
            <button disabled className="btn-secondary btn-sm mt-3 w-full cursor-not-allowed opacity-60">
              Not available yet
            </button>
          </section>
        ))}
      </div>

      <p className="rounded-xl bg-navy-50 px-4 py-3 text-[11.5px] leading-relaxed text-navy-500">
        Why show them at all? Because a buildathon demo that silently mimes a backup is worse than one that says
        “this is the next endpoint”. Everything on this page is a plan, not a claim.
      </p>
    </div>
  );
}
