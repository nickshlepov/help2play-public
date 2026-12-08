import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";


export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: "Listing not found." }, { status: 404 });
  }

  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("cleat_listings")
      .select("id, status, brand, size, condition, notes, handover_methods, listing_photos(id, storage_path)")
      .eq("id", id)
      .in("status", ["reserved", "completed"])
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json({ error: "Listing not found." }, { status: 404 });
    }

    const photoPath = data.listing_photos?.[0]?.storage_path;
    let photoUrl: string | null = null;
    if (photoPath) {
      const { data: photo } = await admin.storage
        .from("cleat-photos")
        .createSignedUrl(photoPath, 60 * 60);
      photoUrl = photo?.signedUrl ?? null;
    }

    return NextResponse.json(
      {
        listing: { ...data, listing_photos: [] },
        photoUrl,
      },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } },
    );
  } catch {
    return NextResponse.json({ error: "Listing not found." }, { status: 404 });
  }
}
