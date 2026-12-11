"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removePrintingPictureAction, reportPrintingPictureAction, savePrintingPictureAction } from "@/app/app/cards/[id]/actions";
import { printingShort } from "@/lib/collection";

/** A photo, shrunk in the browser to 900px on its longest side (JPEG), as { type, base64 } for the upload. */
async function shrinkForUpload(file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.88);
  return { type: "image/jpeg", base64: url.slice(url.indexOf(",") + 1) };
}

/**
 * A card's other printings' own pictures (a Reverse Holo with its set stamp: TCGplayer and TCGdex have one picture per
 * card). Members: "No Reverse Holo photo?" asks the admin for one. Admins: add one from a link or a photo, or remove
 * it (lib/card-images.js). Nothing shows for a card in one printing.
 */
export default function PrintingPictures({ productId, language, printings = [], pictures = {}, isAdmin = false }) {
  const others = printings.slice(1);
  const missing = others.filter((p) => !pictures[p]);
  const [result, setResult] = useState(null);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(missing[0] || others[0] || "");
  const [link, setLink] = useState("");
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  if (!others.length || (!isAdmin && !missing.length)) return null;
  const asked = missing.includes("Reverse Holofoil") ? "Reverse Holofoil" : missing[0];

  const ask = () => start(async () => setResult(await reportPrintingPictureAction(productId, language, asked)));
  const save = (e) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const upload = file ? await shrinkForUpload(file).catch(() => null) : null;
      if (file && !upload) return setError("That photo couldn't be read. Try a JPEG or PNG.");
      const r = await savePrintingPictureAction(productId, language, printing, { link, upload });
      if (!r.ok) return setError(r.error);
      setLink(""); setFile(null); setOpen(false);
      router.refresh();
    });
  };
  const remove = (p) => start(async () => {
    const r = await removePrintingPictureAction(productId, language, p);
    if (!r.ok) return setError(r.error);
    router.refresh();
  });

  return (
    <>
      {!isAdmin && (
        <span className="price-wrong">
          <button type="button" className="btn price-wrong-btn" onClick={ask} disabled={pending || (result && result.status !== "error")}
            title={`The picture shows the regular card. Ask us to add the ${asked} one.`}>
            {pending ? "Asking…" : `No ${printingShort(asked)} photo?`}
          </button>
          {result && <span className={`price-wrong-tip picture-result ${result.status}`} role="status">{result.message}</span>}
        </span>
      )}
      {isAdmin && (
        <span className={`price-wrong${open ? " printing-pics-open" : ""}`}>
          <button type="button" className="btn price-wrong-btn" aria-expanded={open} onClick={() => setOpen(!open)} title="Admin: a printing's own picture">
            📷 Printing photos
          </button>
          {open && (
            <form className="price-wrong-tip printing-pics" onSubmit={save}>
              <b>Printing photos</b> <span className="muted small">(admin)</span>
              {others.filter((p) => pictures[p]).map((p) => (
                <div key={p} className="row small" style={{ gap: 8, alignItems: "center" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pictures[p]} alt="" width={36} height={50} style={{ objectFit: "cover", borderRadius: 3 }} />
                  <span>{p}</span>
                  <button type="button" className="link-btn small" disabled={pending} onClick={() => remove(p)}>Remove</button>
                </div>
              ))}
              <label className="field" htmlFor="pp-printing">Printing</label>
              <select id="pp-printing" value={printing} onChange={(e) => setPrinting(e.target.value)}>
                {others.map((p) => <option key={p} value={p}>{p}{pictures[p] ? " (replace)" : ""}</option>)}
              </select>
              <label className="field" htmlFor="pp-file">Photo of the card</label>
              <input id="pp-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
              <span className="small muted">Crop it to the card first. Or paste a picture link:</span>
              <input type="url" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} disabled={Boolean(file)} />
              {error && <span className="err">{error}</span>}
              <button className="btn sm primary" disabled={pending || (!file && !link)}>{pending ? "Saving…" : "Save picture"}</button>
            </form>
          )}
        </span>
      )}
    </>
  );
}
