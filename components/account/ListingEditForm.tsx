import { useEffect, useState } from "react";
import ListingFormFields from "@/components/listings/ListingFormFields";

type EditFormValues = {
  brand: string;
  size: string;
  condition: string;
  notes: string;
  handoverMethods: string[];
};

type ListingEditFormProps = {
  values: EditFormValues;
  listingStatus: string;
  currentPhotoUrl: string | null;
  editMessage: string;
  saving: boolean;
  showAdultConfirmation: boolean;
  onChange: (field: keyof EditFormValues, value: string | string[]) => void;
  onEditMessageChange: (message: string) => void;
  onAdultConfirmationChange: (show: boolean) => void;
  onSave: (
    event: React.FormEvent<HTMLFormElement>,
    selectedPhoto: File | null
  ) => void;
  onCancel: () => void;
};

export default function ListingEditForm({
  values,
  listingStatus,
  currentPhotoUrl,
  editMessage,
  saving,
  showAdultConfirmation,
  onChange,
  onEditMessageChange,
  onAdultConfirmationChange,
  onSave,
  onCancel,
}: ListingEditFormProps) {
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState("");

  useEffect(() => {
    if (!photoPreviewUrl) return;

    return () => URL.revokeObjectURL(photoPreviewUrl);
  }, [photoPreviewUrl]);

  function handlePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];

    if (!file) return;

    setPhotoError("");

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
      setPhotoError("Please select a JPEG, PNG or WebP image.");
      event.target.value = "";
      return;
    }

    if (file.size > 3 * 1024 * 1024) {
      setPhotoError("The photo must be 3 MB or smaller.");
      event.target.value = "";
      return;
    }

    setSelectedPhoto(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  }

  function handleCancelReplacement() {
    setSelectedPhoto(null);
    setPhotoPreviewUrl(null);
    setPhotoError("");
  }

  return (
    <form
      onSubmit={(event) => onSave(event, selectedPhoto)}
      className="mt-5 space-y-5 border-t border-blue-100 pt-5"
    >
      <h4 className="text-lg font-extrabold">Edit listing</h4>

      {listingStatus === "reserved" && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="font-bold text-amber-900">
            This listing has an accepted exchange.
          </p>

          <p className="mt-1 text-sm text-amber-800">
            Please explain the changes. The other participant will receive your
            message. The reservation will remain active.
          </p>

          <label
            htmlFor="edit-message"
            className="mt-4 block font-semibold text-amber-900"
          >
            Message to the other participant (required)
          </label>

          <textarea
            id="edit-message"
            required
            maxLength={500}
            rows={3}
            value={editMessage}
            onChange={(event) => onEditMessageChange(event.target.value)}
            className="mt-2 w-full rounded-lg border border-amber-300 bg-white p-3"
            placeholder="Explain what you've changed..."
          />

          <p className="mt-1 text-sm text-amber-700">
            {editMessage.length}/500 characters
          </p>
        </div>
      )}

      <ListingFormFields
        mode="edit"
        values={values}
        onChange={onChange}
        showAdultConfirmation={showAdultConfirmation}
        onAdultConfirmationChange={onAdultConfirmationChange}
      />

      <div className="space-y-3">
        <p className="text-sm font-semibold text-slate-700">
          {selectedPhoto ? "New photo preview" : "Current photo"}
        </p>

        {photoPreviewUrl ? (
          <img
            src={photoPreviewUrl}
            alt="New cleat listing photo preview"
            className="h-40 w-40 rounded-xl border border-slate-200 object-cover"
          />
        ) : currentPhotoUrl ? (
          <img
            src={currentPhotoUrl}
            alt="Current cleat listing"
            className="h-40 w-40 rounded-xl border border-slate-200 object-cover"
          />
        ) : (
          <p className="text-sm text-slate-500">
            No photo available.
          </p>
        )}

        {listingStatus === "available" && (
          <div className="space-y-2">
            <label
              htmlFor="replacement-photo"
              className="inline-block cursor-pointer rounded-full border border-blue-200 px-5 py-2 text-sm font-bold text-[#2864c5] hover:bg-blue-50"
            >
              {selectedPhoto ? "Choose another photo" : "Replace photo"}
            </label>

            <input
              id="replacement-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoChange}
              disabled={saving}
              className="hidden"
            />

            {selectedPhoto && (
              <button
                type="button"
                onClick={handleCancelReplacement}
                disabled={saving}
                className="ml-2 text-sm font-semibold text-slate-600 underline disabled:opacity-60"
              >
                Cancel replacement
              </button>
            )}

            <p className="text-xs text-slate-500">
              JPEG, PNG or WebP. Maximum size: 3 MB.
            </p>

            {photoError && (
              <p className="text-sm text-red-600">{photoError}</p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={saving || showAdultConfirmation}
          className="rounded-full bg-[#2864c5] px-5 py-3 text-sm font-bold text-white hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? "Saving changes…" : "Save changes"}
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          className="rounded-full border border-blue-200 px-5 py-3 text-sm font-bold hover:bg-blue-50 disabled:opacity-60"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
