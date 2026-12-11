import { uploadedPicture } from "@/lib/card-images";

// An admin's uploaded card photo (a printing's own picture, such as a Reverse Holo with its set stamp), kept in its
// card_image row and served here (lib/card-images.js). Public, like every card picture. The address changes (?v=)
// when the photo is replaced, so browsers can keep it for a long time.
export const dynamic = "force-dynamic";

export async function GET(req) {
  const key = new URL(req.url).searchParams.get("k") || "";
  const pic = key.length <= 200 ? await uploadedPicture(key).catch(() => null) : null;
  if (!pic) return new Response("Not found", { status: 404 });
  return new Response(pic.bytes, {
    headers: { "Content-Type": pic.type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
