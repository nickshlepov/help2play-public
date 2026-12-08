type WithdrawListing = {
  brand: string | null;
  status: string;
};

type WithdrawListingDialogProps = {
  listing: WithdrawListing;
  message: string;
  withdrawing: boolean;
  onMessageChange: (message: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function WithdrawListingDialog({
  listing,
  message,
  withdrawing,
  onMessageChange,
  onConfirm,
  onCancel,
}: WithdrawListingDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-5"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="withdraw-dialog-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2
          id="withdraw-dialog-title"
          className="text-xl font-extrabold text-[#142642]"
        >
          Withdraw this listing?
        </h2>

        <p className="mt-3 text-sm leading-6 text-slate-600">
          Are you sure you want to withdraw{" "}
          <strong>{listing.brand || "these cleats"}</strong>?
        </p>

        <p className="mt-3 text-sm leading-6 text-slate-600">
          Pending requests will be declined and accepted reservations
          will be cancelled. This action cannot be undone through this
          page.
        </p>

        {listing.status === "reserved" && (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="font-bold text-amber-900">
              This listing has an accepted exchange.
            </p>

            <p className="mt-1 text-sm text-amber-800">
              Withdrawing it will cancel the exchange. The other
              participant will receive your explanation.
            </p>

            <label
              htmlFor="withdraw-message"
              className="mt-4 block font-semibold text-amber-900"
            >
              Message to the other participant (required)
            </label>

            <textarea
              id="withdraw-message"
              required
              maxLength={500}
              rows={3}
              value={message}
              onChange={(event) => onMessageChange(event.target.value)}
              className="mt-2 w-full rounded-lg border border-amber-300 bg-white p-3"
              placeholder="Explain why you're withdrawing these cleats..."
            />

            <p className="mt-1 text-sm text-amber-700">
              {message.length}/500 characters
            </p>
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onConfirm}
            disabled={withdrawing}
            className="rounded-full bg-red-700 px-5 py-3 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-60"
          >
            {withdrawing ? "Withdrawing…" : "Confirm withdrawal"}
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={withdrawing}
            className="rounded-full border border-slate-300 px-5 py-3 text-sm font-bold hover:bg-slate-50 disabled:opacity-60"
          >
            Keep listing
          </button>
        </div>
      </div>
    </div>
  );
}