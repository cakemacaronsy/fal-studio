// Usage: render saved image bytes, trying the alternate file if decoding fails.
import { useEffect, useState } from "react";
import { bytesToBlob } from "../lib/imageEncoding";
import { readBytes } from "../lib/platform";
import { tr } from "../lib/lang";

interface Props {
  original: string | null;
  thumbnail: string | null;
  detail?: boolean;
  onClick?: () => void;
}

export default function SavedImage({ original, thumbnail, detail = false, onClick }: Props) {
  const [result, setResult] = useState<{ url: string; previewOnly: boolean } | null>();
  useEffect(() => {
    let active = true;
    let displayed: string | undefined;
    setResult(undefined);
    async function load() {
      for (const path of detail ? [original, thumbnail] : [thumbnail, original]) {
        if (!path || !active) continue;
        let candidate: string | undefined;
        try {
          const bytes = await readBytes(path);
          if (!bytes?.length || !active) continue;
          candidate = URL.createObjectURL(bytesToBlob(bytes));
          const image = new Image();
          image.src = candidate;
          await image.decode();
          if (active) {
            displayed = candidate;
            setResult({ url: candidate, previewOnly: detail && path === thumbnail });
            return;
          }
        } catch {
          // An unreadable thumbnail can still have a valid original, and vice versa.
        } finally {
          if (candidate && displayed !== candidate) URL.revokeObjectURL(candidate);
        }
      }
      if (active) setResult(null);
    }
    void load();
    return () => { active = false; if (displayed) URL.revokeObjectURL(displayed); };
  }, [original, thumbnail, detail]);
  if (!result) return <div className="card-center" onClick={onClick}>
    {result === undefined ? <span className="spinner" /> : tr("Image preview unavailable", "無法預覽圖片")}
  </div>;
  return <>
    <img className={detail ? undefined : "thumb"} src={result.url} alt={tr("Generated image", "生成圖片")} onClick={onClick} />
    {result.previewOnly && <div className="saved-preview-label">{tr("Saved preview · original unavailable", "已儲存的預覽圖 · 原始檔無法開啟")}</div>}
  </>;
}
