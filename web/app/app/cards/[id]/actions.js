"use server";

import { revalidatePath } from "next/cache";
import { getProduct } from "@/lib/catalog";
import { removePrintingPicture, reportMissingPicture, reportMissingPrintingPicture, savePrintingPicture } from "@/lib/card-images";
import { db } from "@/lib/db";
import { logError } from "@/lib/log";
import { allow } from "@/lib/rate-limit";
import { reportSale } from "@/lib/report-sale";
import { requireUser } from "@/lib/session";

/** A member reports an eBay sale we're missing for this card. */
export async function reportSaleAction(productId, language, link, soldOn) {
  const user = await requireUser();
  if (!user.plan.reportSales) return { ok: false, message: "Reporting sales isn't part of your plan." };
  if (!await allow("reportSale", user.id)) return { ok: false, message: "That's a lot of reports today. Thanks! Try again tomorrow." };
  try {
    const product = await getProduct(String(productId), { language: language === "japanese" ? "japanese" : "english" });
    if (!product || product.type !== "card") return { ok: false, message: "Sales can only be reported for cards." };
    const res = await reportSale(user, product, link, soldOn);
    if (res.ok) revalidatePath(`/app/cards/${productId}`);
    return res;
  } catch (e) {
    await logError("prices", "Reporting a sale failed", e, { productId }, user.id);
    return { ok: false, message: "Something went wrong checking that sale. Please try again in a minute." };
  }
}

/** "Missing picture?": find the picture automatically, or put it in front of the admin (lib/card-images.js). */
export async function reportPictureAction(productId, language) {
  const user = await requireUser();
  if (!db) return { status: "ok", message: "In demo mode nothing is saved, but on the live site we'd look for this card's picture now." };
  if (!await allow("missingPicture", user.id)) return { status: "error", message: "That's a lot of reports today. Thanks! Try again tomorrow." };
  try {
    const product = await getProduct(String(productId), { language: language === "japanese" ? "japanese" : "english", cachedOnly: true, anyAge: true });
    if (!product) return { status: "error", message: "We couldn't find this card. Please try again in a minute." };
    const res = await reportMissingPicture(user, { ...product, language: product.language || language || "english" });
    if (res.status === "fixed") revalidatePath(`/app/cards/${productId}`);
    return res;
  } catch (e) {
    await logError("website", "Missing picture report failed", e, { productId }, user.id);
    return { status: "error", message: "Something went wrong. Please try again in a minute." };
  }
}

const lang = (language) => (language === "japanese" ? "japanese" : "english");
const cardPath = (productId, language) => `/app/cards/${productId}${language === "japanese" ? "?lang=japanese" : ""}`;

/** "No Reverse Holo photo?": ask the admin for a printing's own picture (lib/card-images.js). */
export async function reportPrintingPictureAction(productId, language, printing) {
  const user = await requireUser();
  if (!db) return { status: "ok", message: "In demo mode nothing is saved, but on the live site we'd ask for this picture now." };
  if (!await allow("missingPicture", user.id)) return { status: "error", message: "That's a lot of reports today. Thanks! Try again tomorrow." };
  try {
    const product = await getProduct(String(productId), { language: lang(language), cachedOnly: true, anyAge: true });
    if (!product || !Object.keys(product.prices || {}).includes(printing)) return { status: "error", message: "We couldn't find that printing of this card." };
    return await reportMissingPrintingPicture(user, { ...product, language: product.language || lang(language) }, printing);
  } catch (e) {
    await logError("website", "Missing printing picture report failed", e, { productId, printing }, user.id);
    return { status: "error", message: "Something went wrong. Please try again in a minute." };
  }
}

/** Admin, on a card page: save a printing's own picture from a link or an uploaded photo ({ type, base64 }). */
export async function savePrintingPictureAction(productId, language, printing, { link = "", upload = null } = {}) {
  const user = await requireUser();
  if (!user.isAdmin) return { ok: false, error: "Only admins can add pictures." };
  if (!db) return { ok: false, error: "In demo mode pictures aren't saved." };
  try {
    const product = await getProduct(String(productId), { language: lang(language), cachedOnly: true, anyAge: true });
    const err = await savePrintingPicture(user, product, String(printing), { link, upload });
    if (err) return { ok: false, error: err };
    revalidatePath(cardPath(productId, language));
    return { ok: true };
  } catch (e) {
    await logError("website", "Saving a printing picture failed", e, { productId, printing }, user.id);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** Admin: take a printing's own picture away. */
export async function removePrintingPictureAction(productId, language, printing) {
  const user = await requireUser();
  if (!user.isAdmin) return { ok: false, error: "Only admins can change pictures." };
  if (!db) return { ok: false, error: "In demo mode pictures aren't saved." };
  await removePrintingPicture(String(productId), String(printing));
  revalidatePath(cardPath(productId, language));
  return { ok: true };
}
