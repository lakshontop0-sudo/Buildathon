import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Boxes, Filter, PillIcon, Plus, Search, Trash2, X } from "lucide-react";
import { useAsync } from "../hooks/useAsync.js";
import { medicineService } from "../services/medicineService.js";
import { useToast } from "../context/ToastContext.jsx";
import { Badge, EmptyState, ErrorState, PageSkeleton } from "../components/ui/Bits.jsx";
import { ConfirmDialog } from "../components/ui/Modal.jsx";
import { formatDateOnly } from "../utils/datetime.js";

const FORMS = ["tablet", "capsule", "liquid", "injection", "inhaler", "topical", "other"];

function MedicineCard({ medicine, onDelete }) {
  return (
    <div className="card card-hover group p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-50 to-cyanbrand-500/10 text-brand-600 ring-1 ring-brand-500/10">
            <PillIcon size={18} />
          </span>
          <div className="min-w-0">
            <Link to={`/app/medicines/${medicine.id}`} className="block truncate text-[15px] font-semibold text-navy-950 hover:text-brand-700">
              {medicine.name}
            </Link>
            <p className="truncate text-[12px] text-navy-400">
              {[medicine.strength, medicine.form].filter(Boolean).join(" · ") || "No strength recorded"}
            </p>
          </div>
        </div>
        <Badge tone={medicine.isActive ? "success" : "neutral"}>{medicine.isActive ? "active" : "stopped"}</Badge>
      </div>

      {medicine.instructions && (
        <p className="mt-3 line-clamp-2 rounded-lg bg-[#f6f8fc] px-3 py-2 text-[12px] leading-relaxed text-navy-600">
          {medicine.instructions}
        </p>
      )}

      <dl className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px]">
        <div>
          <dt className="text-navy-400">Started</dt>
          <dd className="font-medium text-navy-800">{formatDateOnly(medicine.startDate)}</dd>
        </div>
        <div>
          <dt className="text-navy-400">Ends</dt>
          <dd className="font-medium text-navy-800">{medicine.endDate ? formatDateOnly(medicine.endDate) : "Ongoing"}</dd>
        </div>
        <div>
          <dt className="text-navy-400">Initial stock</dt>
          <dd className="font-medium text-navy-800">{medicine.stockInitial} {medicine.stockUnit}</dd>
        </div>
        <div>
          <dt className="text-navy-400">Low-stock at</dt>
          <dd className="font-medium text-navy-800">{medicine.lowStockThreshold} {medicine.stockUnit}</dd>
        </div>
      </dl>

      <div className="mt-4 flex items-center gap-2 border-t border-navy-900/[0.06] pt-3.5">
        <Link to={`/app/medicines/${medicine.id}`} className="btn-secondary btn-sm flex-1">Open</Link>
        <Link to={`/app/medicines/${medicine.id}/edit`} className="btn-ghost btn-sm">Edit</Link>
        <button
          onClick={() => onDelete(medicine)}
          className="rounded-lg p-1.5 text-navy-300 transition-colors hover:bg-red-50 hover:text-red-600"
          aria-label={`Delete ${medicine.name}`}
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
}

export default function Medicines() {
  const navigate = useNavigate();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [form, setForm] = useState("all");
  const [sort, setSort] = useState("name");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data, loading, error, reload } = useAsync(
    () => medicineService.list({ includeInactive }),
    [includeInactive]
  );

  const medicines = useMemo(() => {
    let list = [...(data ?? [])];
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((m) => m.name.toLowerCase().includes(q) || (m.strength ?? "").toLowerCase().includes(q));
    }
    if (form !== "all") list = list.filter((m) => m.form === form);
    list.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "newest") return new Date(b.createdAt) - new Date(a.createdAt);
      if (sort === "stock") return a.stockInitial - b.stockInitial;
      return 0;
    });
    return list;
  }, [data, query, form, sort]);

  const onDelete = async () => {
    setDeleting(true);
    try {
      const res = await medicineService.remove(toDelete.id);
      toast.success(`${toDelete.name} removed. ${res.cancelledDoseIds?.length ?? 0} future dose(s) cancelled; history kept.`);
      setToDelete(null);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  if (loading && !data) return <PageSkeleton />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[1.5rem] font-extrabold tracking-tight text-navy-950">Medicines</h2>
          <p className="mt-1 text-sm text-navy-500">
            {data?.length ?? 0} medicine{data?.length === 1 ? "" : "s"} on file. Editing timings versions the schedule.
          </p>
        </div>
        <Link to="/app/medicines/new" className="btn-primary"><Plus size={15} /> Add medicine</Link>
      </div>

      <div className="card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center">
        <div className="relative min-w-[180px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-navy-300" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or strength…"
            className="input pl-9"
            aria-label="Search medicines"
          />
          {query && (
            <button onClick={() => setQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-navy-300 hover:text-navy-600" aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <div className="relative">
            <Filter size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-navy-300" />
            <select value={form} onChange={(e) => setForm(e.target.value)} className="input w-auto min-w-[128px] shrink-0 py-2 pl-8 pr-7 text-[13px]" aria-label="Filter by form">
              <option value="all">All forms</option>
              {FORMS.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="input w-auto min-w-[124px] shrink-0 py-2 pr-7 text-[13px]" aria-label="Sort">
            <option value="name">Name A–Z</option>
            <option value="newest">Newest first</option>
            <option value="stock">Lowest stock</option>
          </select>
          <label className="flex shrink-0 cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-[12.5px] font-medium text-navy-600 hover:bg-navy-50">
            <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} className="h-3.5 w-3.5 rounded border-navy-300 text-brand-600" />
            Show stopped
          </label>
        </div>
      </div>

      {error ? (
        <div className="card"><ErrorState error={error} onRetry={reload} /></div>
      ) : medicines.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Boxes}
            title={data?.length ? "No medicine matches that" : "No medicines yet"}
            description={data?.length ? "Try a different search, or clear the filters." : "Add the first medicine to start generating a daily schedule."}
            action={<Link to="/app/medicines/new" className="btn-primary"><Plus size={15} /> Add medicine</Link>}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {medicines.map((m) => <MedicineCard key={m.id} medicine={m} onDelete={setToDelete} />)}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={onDelete}
        busy={deleting}
        title={`Delete ${toDelete?.name ?? "medicine"}?`}
        message="This stops the medicine and cancels future unconfirmed doses. Recorded doses and their history are never deleted — the audit trail keeps them."
        confirmLabel="Delete medicine"
      />
    </div>
  );
}
