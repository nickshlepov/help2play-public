type CancelExchangeDialogProps = {
  message: string;
  busy: boolean;
  onMessageChange: (message: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export default function CancelExchangeDialog({
  message,
  busy,
  onMessageChange,
  onConfirm,
  onCancel,
}: CancelExchangeDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-exchange-title"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2
          id="cancel-exchange-title"
          className="text-xl font-extrabold text-[#142642]"
        >
          Cancel this exchange?
        </h2>

        <p className="mt-3 text-sm leading-6 text-slate-600">
          This exchange has already been accepted. Cancelling will release
          the reservation and make the cleats available to other players.
          The other participant will be notified, and your conversation
          history will be preserved.
        </p>

        <p className="mt-3 text-sm font-semibold text-slate-700">
          This action cannot be undone.
        </p>

        <div className="mt-4">
          <label
            htmlFor="cancellation-message"
            className="block text-sm font-bold text-slate-700"
          >
            Message to the other participant (required)
          </label>

          <textarea
            id="cancellation-message"
            value={message}
            onChange={(event) => onMessageChange(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="Please briefly explain why you need to cancel."
            className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-[#2864c5]"
          />

          <p className="mt-1 text-xs text-slate-500">
            {message.length}/500 characters
          </p>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || message.trim().length === 0}
            className="rounded-full bg-red-700 px-5 py-3 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-60"
          >
            Yes, cancel exchange
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-full bg-[#e8f1ff] px-5 py-3 text-sm font-bold text-[#2864c5] hover:bg-[#d8e8ff] disabled:opacity-60"
          >
            Keep the exchange
          </button>
        </div>
      </div>
    </div>
  );
}