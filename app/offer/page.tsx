"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import SiteHeader from "@/components/SiteHeader";
import ListingFormFields from "@/components/listings/ListingFormFields";

export default function OfferPage() {
  const router = useRouter();
  const photoInputRef = useRef<HTMLInputElement>(null);

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  const [brand, setBrand] = useState("");
  const [size, setSize] = useState("");
  const [condition, setCondition] = useState("");
  const [notes, setNotes] = useState("");
  const [handoverMethods, setHandoverMethods] = useState<string[]>([]);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [showAdultConfirmation, setShowAdultConfirmation] = useState(false);

  useEffect(() => {
    let active = true;

    async function checkAuth() {
      const { data, error } = await supabase.auth.getUser();

      if (!active) return;

      if (error || !data.user) {
        router.replace("/login?next=%2Foffer&error=session");
        return;
      }

      setCheckingAuth(false);
    }

    void checkAuth();

    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    return () => {
      if (photoPreview) {
        URL.revokeObjectURL(photoPreview);
      }
    };
  }, [photoPreview]);

  function handlePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0] ?? null;

    if (!selectedFile) return;

    setMessage("");

    if (selectedFile.size > 3 * 1024 * 1024) {
      setMessage("The photo must be 3 MB or smaller.");
      event.target.value = "";
      return;
    }

    if (
      !["image/jpeg", "image/png", "image/webp"].includes(selectedFile.type)
    ) {
      setMessage("Please upload a JPEG, PNG or WebP image.");
      event.target.value = "";
      return;
    }

    setPhotoPreview(URL.createObjectURL(selectedFile));
    setPhoto(selectedFile);
  }

  function removePhoto() {
    setPhoto(null);
    setPhotoPreview(null);

    if (photoInputRef.current) {
      photoInputRef.current.value = "";
    }

    setMessage("");
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (submitting) return;

    if (!photo) {
      setMessage("Please select a photo of the cleats.");
      return;
    }

    if (photo.size > 3 * 1024 * 1024) {
      setMessage("The photo must be 3 MB or smaller.");
      return;
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
      setMessage("Please upload a JPEG, PNG or WebP image.");
      return;
    }

    if (handoverMethods.length === 0) {
      setMessage("Please select at least one handover method.");
      return;
    }

    setSubmitting(true);

    let listingId: string | null = null;
    let photoPath: string | null = null;
    let photoUploaded = false;
    let published = false;

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();

      if (authError || !authData.user) {
        router.replace("/login?next=%2Foffer&error=session");
        return;
      }

      // Create the draft through trusted server-side text validation.
      const draftResponse = await fetch("/api/text-safety", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "listing-draft",
          brand: brand.trim() || null,
          size,
          condition,
          notes: notes.trim() || null,
          handoverMethods,
        }),
      });
      const draftResult = await draftResponse.json().catch(() => ({}));
      if (!draftResponse.ok || typeof draftResult.listingId !== "string") {
        throw new Error(typeof draftResult.error === "string" ? draftResult.error : "Could not create the listing.");
      }
      const createdListingId: string = draftResult.listingId;
      listingId = createdListingId;

      // Upload through the trusted endpoint so the photo is normalized and
      // approved by Google Cloud Vision before it reaches Storage.
      const photoForm = new FormData();
      photoForm.append("listingId", createdListingId);
      photoForm.append("photo", photo);

      const photoResponse = await fetch("/api/listing-photos", {
        method: "POST",
        body: photoForm,
      });
      const photoResult = await photoResponse.json().catch(() => ({}));
      if (!photoResponse.ok || typeof photoResult.storagePath !== "string") {
        throw new Error(
          typeof photoResult.error === "string"
            ? photoResult.error
            : "We couldn't safely process this photo. Please try again."
        );
      }

      photoPath = photoResult.storagePath;
      photoUploaded = true;

      // The database function verifies ownership and the uploaded photo.
      const { error: publishError } = await supabase.rpc(
        "publish_cleat_listing",
        { p_listing_id: createdListingId }
      );

      if (publishError) {
        throw new Error(`Could not publish the listing: ${publishError.message}`);
      }

      published = true;

      // Clear the completed form before navigating. Next.js may preserve the
      // page component in its route cache when the user returns to Offer.
      setBrand("");
      setSize("");
      setCondition("");
      setNotes("");
      setHandoverMethods([]);
      setPhoto(null);
      setPhotoPreview(null);
      setShowAdultConfirmation(false);
      setMessage("");

      if (photoInputRef.current) {
        photoInputRef.current.value = "";
      }

      router.push("/account?listing=published");
      router.refresh();
    } catch (error) {
      console.error("Listing submission failed:", error);

      if (listingId && !published) {
        let photoCleanupSucceeded = true;

        // Remove the uploaded photo while the draft listing still exists.
        if (photoUploaded && photoPath) {
          const { error: storageError } = await supabase.storage
            .from("cleat-photos")
            .remove([photoPath]);

          if (storageError) {
            photoCleanupSucceeded = false;
            console.error("Photo storage cleanup failed:", storageError);
          }
        }

        // Delete the draft only if photo cleanup succeeded.
        // Otherwise, retain the draft so Storage deletion can be retried.
        if (photoCleanupSucceeded) {
          const { error: deleteError } = await supabase
            .from("cleat_listings")
            .delete()
            .eq("id", listingId);

          if (deleteError) {
            console.error("Draft listing cleanup failed:", deleteError);
          }
        }
      }

      setMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong while submitting your listing."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#f5f8fc] text-[#142642]">
        <SiteHeader />
        <main className="mx-auto flex min-h-[55vh] max-w-5xl items-center justify-center px-5 py-16">
          <p className="text-sm font-medium text-slate-600">
            Checking your sign-in…
          </p>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f8fc] text-[#142642]">
      <SiteHeader />

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="mx-auto max-w-3xl">
          <div className="mb-7">
            <p className="text-sm font-bold uppercase tracking-[0.14em] text-[#2864c5]">
              Players help Players
            </p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
              Give your cleats another game.
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">
              Offer a free pair to another player. Add a few details and
              a photo.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            className="space-y-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8"
          >
            <section aria-labelledby="cleat-details-heading" className="space-y-5">
              <div>
                <h2
                  id="cleat-details-heading"
                  className="text-lg font-bold text-[#142642]"
                >
                  Cleat details
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  A few details will help the next player find the right pair.
                </p>
              </div>

              <ListingFormFields
                mode="create"
                values={{
                  brand,
                  size,
                  condition,
                  notes,
                  handoverMethods,
                }}
                onChange={(field, value) => {
                  if (field === "brand") setBrand(value as string);
                  if (field === "size") setSize(value as string);
                  if (field === "condition") setCondition(value as string);
                  if (field === "notes") setNotes(value as string);
                  if (field === "handoverMethods")
                    setHandoverMethods(value as string[]);
                }}
                showAdultConfirmation={showAdultConfirmation}
                onAdultConfirmationChange={setShowAdultConfirmation}
              />
            </section>

            <section
              aria-labelledby="cleat-photo-heading"
              className="space-y-3 border-t border-slate-100 pt-6"
            >
              <div>
                <h2
                  id="cleat-photo-heading"
                  className="text-lg font-bold text-[#142642]"
                >
                  Add a photo <span className="text-red-600">*</span>
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  A clear photo helps other players see what you are offering.
                </p>
                <p className="text-base font-semibold text-red-800">
                  Please upload photos of the equipment only. Do not include people or
                  personal names.
                </p>
              </div>

              <input
                ref={photoInputRef}
                id="photo"
                name="photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handlePhotoChange}
                className="hidden"
              />

              {!photo ? (
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="flex min-h-28 w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-[#2864c5] hover:bg-blue-50"
                >
                  <span className="text-2xl leading-none text-[#2864c5]">+</span>
                  <span className="mt-2 font-bold text-[#2864c5]">
                    Add cleat photo
                  </span>
                  <span className="mt-1 text-xs text-slate-500">
                    JPEG, PNG or WebP · Maximum 3 MB
                  </span>
                </button>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                  {photoPreview && (
                    <img
                      src={photoPreview}
                      alt="Preview of selected cleats"
                      className="mx-auto max-h-72 w-full rounded-lg object-contain"
                    />
                  )}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="min-w-0 break-all text-sm text-slate-600">
                      {photo.name}
                    </p>
                    <div className="flex shrink-0 items-center gap-4">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="text-sm font-bold text-[#2864c5] hover:underline"
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={removePhoto}
                        className="text-sm font-semibold text-slate-600 hover:text-red-600"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {message && (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm leading-6 text-red-800"
              >
                {message}
              </p>
            )}

            <div className="border-t border-slate-100 pt-6">
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-[#2864c5] px-6 py-3.5 font-bold text-white transition hover:bg-[#1f52a5] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Submitting listing…" : "Publish cleat listing"}
              </button>
              <p className="mt-3 text-center text-xs leading-5 text-slate-500">
                Your listing will be published once the details and photo have
                been saved successfully. Cleats are always free.
              </p>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
