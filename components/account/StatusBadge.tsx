type StatusBadgeProps = {
  status: string;
};

const STATUS_STYLES: Record<string, string> = {
  available: "bg-green-50 text-green-800",
  pending: "bg-amber-100 text-amber-900",
  accepted: "bg-blue-900 text-white",
  reserved: "bg-teal-100 text-teal-900",
  completed: "bg-green-50 text-green-800",
  cancelled: "bg-red-50 text-red-800",
  declined: "bg-red-50 text-red-800",
  withdrawn: "bg-slate-100 text-slate-700",
  expired: "bg-slate-100 text-slate-700",
  draft: "bg-slate-100 text-slate-700",
};

export default function StatusBadge({
  status,
}: StatusBadgeProps) {
  const normalizedStatus = status.toLowerCase();

  const style =
    STATUS_STYLES[normalizedStatus] ??
    "bg-slate-100 text-slate-700";

  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${style}`}
    >
      {status}
    </span>
  );
}