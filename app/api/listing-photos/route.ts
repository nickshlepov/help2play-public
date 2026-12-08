import { NextResponse } from "next/server";
import { createSign } from "node:crypto";
import sharp from "sharp";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 30;

const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const SAFE_LIKELIHOOD = new Set(["VERY_UNLIKELY", "UNLIKELY"]);
const BUCKET = "cleat-photos";

type VisionCredentials = { client_email?: string; private_key?: string; token_uri?: string };

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}

function base64url(value: string | Buffer) {
  return Buffer.from(value).toString("base64url");
}

async function getVisionAccessToken(credentials: VisionCredentials) {
  if (!credentials.client_email || !credentials.private_key) {
    throw new Error("Vision service credentials are incomplete.");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64url(JSON.stringify({
    iss: credentials.client_email,
    scope: "https://www.googleapis.com/auth/cloud-vision",
    aud: credentials.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${signer.sign(credentials.private_key).toString("base64url")}`;
  const tokenResponse = await fetch(credentials.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    cache: "no-store",
  });
  if (!tokenResponse.ok) throw new Error("Vision authentication failed.");
  const tokenBody = await tokenResponse.json() as { access_token?: string };
  if (!tokenBody.access_token) throw new Error("Vision did not return an access token.");
  return tokenBody.access_token;
}

export async function POST(request: Request) {
  try {
    const session = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) return response({ error: "Your session has expired. Please sign in again." }, 401);

    const form = await request.formData();
    const listingId = form.get("listingId");
    const photo = form.get("photo");
    if (typeof listingId !== "string" || !/^[0-9a-f-]{36}$/i.test(listingId) || !(photo instanceof File)) {
      return response({ error: "Please select a valid photo and try again." }, 400);
    }
    if (photo.size < 1 || photo.size > MAX_UPLOAD_BYTES) {
      return response({ error: "The photo must be 3 MB or smaller." }, 400);
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
      return response({ error: "Please upload a JPEG, PNG or WebP image." }, 400);
    }

    const admin = createSupabaseAdminClient();
    const { data: listing, error: listingError } = await admin
      .from("cleat_listings").select("id, status").eq("id", listingId).eq("owner_id", user.id).maybeSingle();
    if (listingError || !listing || !["draft", "available"].includes(listing.status)) {
      return response({ error: "This listing is no longer available for photo changes." }, 404);
    }

    const input = Buffer.from(await photo.arrayBuffer());
    const image = sharp(input, { failOn: "error", limitInputPixels: 40_000_000 });
    const metadata = await image.metadata();
    if (!metadata.width || !metadata.height || !["jpeg", "png", "webp"].includes(metadata.format || "")) {
      return response({ error: "This image could not be processed. Please choose another photo." }, 400);
    }
    const processed = await sharp(input)
      .rotate()
      .resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 83, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    if (processed.data.length > MAX_OUTPUT_BYTES) {
      return response({ error: "This photo is too large to process. Please choose another image." }, 400);
    }

    const credentialsText = process.env.GOOGLE_CLOUD_VISION_CREDENTIALS;
    if (!credentialsText) throw new Error("Vision credentials are not configured.");
    let credentials: VisionCredentials;
    try { credentials = JSON.parse(credentialsText) as VisionCredentials; }
    catch { throw new Error("Vision credentials are invalid."); }
    const accessToken = await getVisionAccessToken(credentials);
    const visionResponse = await fetch("https://vision.googleapis.com/v1/images:annotate", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [{
        image: { content: processed.data.toString("base64") },
        features: [
          { type: "SAFE_SEARCH_DETECTION" },
          { type: "FACE_DETECTION" },
        ],
      }] }),
      cache: "no-store",
    });
    if (!visionResponse.ok) throw new Error("Photo moderation service is unavailable.");
    const visionBody = await visionResponse.json() as {
      responses?: Array<{
        error?: { message?: string };
        safeSearchAnnotation?: Record<string, string>;
        faceAnnotations?: Array<{ detectionConfidence?: number }>;
      }>;
    };
    const visionResult = visionBody.responses?.[0];
    if (visionResult?.error || !visionResult?.safeSearchAnnotation) throw new Error("Photo moderation did not return a complete result.");
    const safeSearch = visionResult.safeSearchAnnotation;
    const faceAnnotations = visionResult.faceAnnotations || [];
    const categories = ["adult", "violence", "racy", "medical", "spoof"];
    const unsafeContent = categories.some((category) => !SAFE_LIKELIHOOD.has(safeSearch[category] || ""));
    const containsFace = faceAnnotations.length > 0;
    if (unsafeContent || containsFace) return response({ error: "We couldn't accept this photo. Please choose a clear photo of the cleats without people." }, 422);
    const moderationResult = { safeSearch, faceDetection: { faceCount: faceAnnotations.length } };

    const storagePath = `${user.id}/${listingId}/${crypto.randomUUID()}.webp`;
    const { error: uploadError } = await admin.storage.from(BUCKET).upload(storagePath, processed.data, {
      contentType: "image/webp", upsert: false,
    });
    if (uploadError) throw new Error("The processed photo could not be saved.");

    const { error: recordError } = await admin.from("listing_photos").insert({
      listing_id: listingId,
      storage_path: storagePath,
      moderation_status: "approved",
      moderation_provider: "google_cloud_vision_safe_search_face_detection",
      moderation_result: moderationResult,
      moderated_at: new Date().toISOString(),
      processed_mime_type: "image/webp",
      processed_size_bytes: processed.data.length,
      image_width: processed.info.width,
      image_height: processed.info.height,
    });
    if (recordError) {
      await admin.storage.from(BUCKET).remove([storagePath]);
      throw new Error("The approved photo record could not be saved.");
    }

    return response({ storagePath, moderationStatus: "approved" });
  } catch (error) {
    console.error("Trusted listing photo upload failed:", error instanceof Error ? error.message : "Unknown error");
    return response({ error: "We couldn't safely process this photo right now. Please try again later." }, 503);
  }
}
