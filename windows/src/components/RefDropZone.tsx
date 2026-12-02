// Port of Sources/Views/ControlPanel/ReferenceImageDropZone.swift — unified,
// always-optional reference-image zone. The user just adds images; the model
// family resolves the endpoint automatically and the caption shows the mode.
// An end-frame slot appears when the family supports it.

import { DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReferencePurpose,
  RefImage,
  draftSpec,
  maxRefImages,
  supportsReferencePurpose,
  supportsEndFrame,
  useDraft,
  variantCaption,
} from "../lib/draft";
import { useSettings } from "../lib/settings";
import { tr } from "../lib/lang";
import {
  AppleTokenAssetRecord,
  fetchAppleTokenAssetThumbnail,
  isAppleTokenVideoSpec,
  listAppleTokenAssets,
  prepareAppleTokenAsset,
} from "../lib/appleTokenClient";
import {
  appleTokenThumbnailURL,
  cacheAppleTokenThumbnail,
} from "../lib/appleTokenThumbnailCache";
import AnnotationEditor from "./AnnotationEditor";

function imageFiles(e: DragEvent): File[] {
  return Array.from(e.dataTransfer?.files ?? []).filter((f) =>
    f.type.startsWith("image/")
  );
}

const APPLETOKEN_ASSET_LABELS_KEY = "fal-studio.appletoken-asset-labels.v1";

const referencePurposes: Array<{
  id: ReferencePurpose;
  icon: string;
  label: [string, string];
  help: [string, string];
}> = [
  {
    id: "subject",
    icon: "◎",
    label: ["Character / object", "人物／物件"],
    help: [
      "Keep identity without forcing the image to be frame one.",
      "保持人物或物件一致，不把圖片強制當成第一格。",
    ],
  },
  {
    id: "start",
    icon: "◧",
    label: ["Start + end", "起始＋結尾"],
    help: [
      "Use the image as the opening frame; add an ending frame when supported.",
      "把圖片當成開場畫格；模型支援時可加結尾畫格。",
    ],
  },
  {
    id: "style",
    icon: "✦",
    label: ["Style / scene", "風格／場景"],
    help: [
      "Guide the visual look and setting without copying the opening composition.",
      "引導視覺風格與場景，不照搬參考圖的開場構圖。",
    ],
  },
];

function assetGroupKey(name: string): string {
  return name
    .toLocaleLowerCase()
    .replace(/\.(png|jpe?g|webp|gif)$/i, "")
    .trim();
}

function loadAssetLabels(): Record<string, string> {
  try {
    const stored = window.localStorage.getItem(APPLETOKEN_ASSET_LABELS_KEY);
    if (!stored) return {};
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] =>
          typeof entry[1] === "string" && entry[1].trim().length > 0
      )
    );
  } catch {
    return {};
  }
}

function saveAssetLabels(labels: Record<string, string>): void {
  try {
    window.localStorage.setItem(APPLETOKEN_ASSET_LABELS_KEY, JSON.stringify(labels));
  } catch {
    // A blocked storage write should not prevent the asset from being used.
  }
}

function appleTokenPortalPreviewURL(assetID: string): string {
  return `https://appletoken.app/portal/assets/${encodeURIComponent(assetID)}/preview`;
}

function AssetPreview({
  asset,
  localURL,
  compact = false,
}: {
  asset: AppleTokenAssetRecord;
  localURL?: string;
  compact?: boolean;
}) {
  if (!localURL) {
    return (
      <a
        className={`asset-preview unavailable${compact ? " compact" : ""}`}
        href={appleTokenPortalPreviewURL(asset.id)}
        target="_blank"
        rel="noreferrer"
        aria-label={tr(`Preview ${asset.name}`, `預覽 ${asset.name}`)}
        title={tr(
          "Open this asset in AppleToken",
          "在 AppleToken 開啟此素材"
        )}
      >
        <span aria-hidden="true">{asset.name.slice(0, 1).toLocaleUpperCase()}</span>
      </a>
    );
  }
  return (
    <a
      className={`asset-preview${compact ? " compact" : ""}`}
      href={appleTokenPortalPreviewURL(asset.id)}
      target="_blank"
      rel="noreferrer"
      aria-label={tr(`Preview ${asset.name}`, `預覽 ${asset.name}`)}
      title={tr("Open full-size preview", "開啟完整預覽")}
    >
      <img
        src={localURL}
        alt=""
      />
    </a>
  );
}

export default function RefDropZone() {
  useSettings((s) => s.lang);
  const draft = useDraft();
  const [isTargeted, setTargeted] = useState(false);
  const [isEndTargeted, setEndTargeted] = useState(false);
  const [markingRef, setMarkingRef] = useState<RefImage | null>(null);
  const [platformAssets, setPlatformAssets] = useState<AppleTokenAssetRecord[]>([]);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [showAllVersions, setShowAllVersions] = useState(false);
  const [assetsLoading, setAssetsLoading] = useState(false);
  const [assetsError, setAssetsError] = useState<string | null>(null);
  const [assetLabels, setAssetLabels] = useState<Record<string, string>>(loadAssetLabels);
  const [editingAssetID, setEditingAssetID] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [assetPreviewURLs, setAssetPreviewURLs] = useState<Record<string, string>>({});
  const importInput = useRef<HTMLInputElement>(null);
  const endImportInput = useRef<HTMLInputElement>(null);

  const max = maxRefImages(draft);
  const caption = variantCaption(draft);
  const isAppleTokenVideo = isAppleTokenVideoSpec(draftSpec(draft));
  const activePurpose = referencePurposes.find(
    (purpose) => purpose.id === draft.referencePurpose
  ) ?? referencePurposes[0];
  const requiresStartImage =
    draft.referencePurpose === "start" &&
    draft.refImages.length === 0 &&
    draft.appleTokenAssets.length === 0 &&
    draftSpec(draft).refImages.type === "startEnd";

  const refreshPlatformAssets = useCallback(async () => {
    setAssetsLoading(true);
    setAssetsError(null);
    try {
      const assets = await listAppleTokenAssets(new AbortController().signal);
      const images = assets.filter((asset) => asset.type === "image");
      setPlatformAssets(images);
      const thumbnailEntries = await Promise.all(
        images.map(async (asset) => [
          asset.id,
          await fetchAppleTokenAssetThumbnail(asset.id, new AbortController().signal),
        ] as const)
      );
      setAssetPreviewURLs((current) => ({
        ...current,
        ...Object.fromEntries(
          thumbnailEntries.filter(
            (entry): entry is readonly [string, string] => entry[1] !== null
          )
        ),
      }));
    } catch (error) {
      setAssetsError(error instanceof Error ? error.message : String(error));
    } finally {
      setAssetsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAppleTokenVideo) void refreshPlatformAssets();
  }, [isAppleTokenVideo, refreshPlatformAssets]);

  const labelledPlatformAssets = useMemo(
    () => platformAssets.map((asset) => ({
      ...asset,
      name: assetLabels[asset.id] ?? asset.name,
    })),
    [assetLabels, platformAssets]
  );

  useEffect(() => {
    useDraft.getState().syncAppleTokenAssets(labelledPlatformAssets);
  }, [labelledPlatformAssets]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      platformAssets.map(async (asset) => [asset.id, await appleTokenThumbnailURL(asset.id)] as const)
    ).then((entries) => {
      if (cancelled) return;
      const urls = Object.fromEntries(
        entries.filter((entry): entry is readonly [string, string] => entry[1] !== null)
      );
      setAssetPreviewURLs(urls);
    });
    return () => {
      cancelled = true;
    };
  }, [platformAssets]);

  const activeAssets = useMemo(
    () => labelledPlatformAssets.filter((asset) => asset.status === "active"),
    [labelledPlatformAssets]
  );
  const newestAssets = useMemo(() => {
    const seen = new Set<string>();
    return activeAssets.filter((asset) => {
      const key = assetGroupKey(asset.name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [activeAssets]);
  const visibleAssets = showAllVersions ? activeAssets : newestAssets;
  const hiddenVersions = activeAssets.length - newestAssets.length;

  const prepareAsset = async (ref: RefImage) => {
    if (ref.appleTokenAsset.state === "uploading") return;
    draft.setAppleTokenAssetState(ref.id, { state: "uploading" });
    try {
      const asset = await prepareAppleTokenAsset(
        ref.encoded.bytes,
        ref.encoded.mime,
        `FAL Studio reference ${ref.id.slice(0, 8)}`,
        new AbortController().signal
      );
      draft.setAppleTokenAssetState(ref.id, {
        state: "active",
        id: asset.id,
        reference: asset.reference,
      });
      const thumbnailURL = await cacheAppleTokenThumbnail(asset.id, ref.encoded.bytes);
      if (thumbnailURL) {
        setAssetPreviewURLs((current) => ({ ...current, [asset.id]: thumbnailURL }));
      }
      draft.setReferenceMode("appletoken");
      void refreshPlatformAssets();
    } catch (error) {
      draft.setAppleTokenAssetState(ref.id, {
        state: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const beginRename = (asset: AppleTokenAssetRecord) => {
    setEditingAssetID(asset.id);
    setRenameValue(asset.name);
  };

  const saveRename = (asset: AppleTokenAssetRecord) => {
    const name = renameValue.trim();
    if (!name) return;
    const remoteName = platformAssets.find((item) => item.id === asset.id)?.name;
    setAssetLabels((current) => {
      const next = { ...current };
      if (remoteName === name) delete next[asset.id];
      else next[asset.id] = name;
      saveAssetLabels(next);
      return next;
    });
    draft.renameAppleTokenAsset(asset.id, name);
    setEditingAssetID(null);
  };

  return (
    <div className="card">
      {draft.mode === "video" && (
        <div className="reference-role-picker">
          <div className="reference-role-label">
            {tr("What should the image control?", "圖片要控制什麼？")}
          </div>
          <div className="reference-role-options">
            {referencePurposes.map((purpose) => {
              const supported = supportsReferencePurpose(draft, purpose.id);
              const selected = draft.referencePurpose === purpose.id;
              return (
                <button
                  type="button"
                  className={`reference-role-option${selected ? " selected" : ""}`}
                  disabled={!supported}
                  aria-pressed={selected}
                  title={!supported
                    ? tr(
                        "The selected model does not offer this reference mode.",
                        "目前選擇的模型不支援這種參考方式。"
                      )
                    : undefined}
                  onClick={() => draft.setReferencePurpose(purpose.id)}
                  key={purpose.id}
                >
                  <span aria-hidden="true">{purpose.icon}</span>
                  <span>{tr(...purpose.label)}</span>
                </button>
              );
            })}
          </div>
          <div className="reference-role-help">
            {tr(...activePurpose.help)}
          </div>
        </div>
      )}

      <div className="section-label">
        <span>
          {requiresStartImage
            ? tr("Starting image (required)", "起始圖片(必填)")
            : draft.mode === "video" && draft.referencePurpose === "start"
              ? tr("Opening image (optional)", "開場圖片(選填)")
              : tr("Reference images (optional)", "參考圖(選填)")} {draft.refImages.length}/{max}
        </span>
        {caption && <span className="variant-caption">{caption}</span>}
      </div>

      {draft.refImages.length > 0 && (
        <div className={`ref-strip${draft.referenceMode === "appletoken" ? " inactive" : ""}`}>
          {draft.refImages.map((ref) => (
            <div className="ref-thumb" key={ref.id}>
              <img src={ref.previewURL} alt="" />
              <button
                className="thumb-btn remove"
                onClick={() => draft.removeRefImage(ref.id)}
              >
                ✕
              </button>
              <button
                className={`thumb-btn mark${ref.annotated ? " annotated" : ""}`}
                title={tr(
                  "Mark up: draw arrows, circles or text to guide the edit",
                  "標記:畫箭頭、圈選或文字來指示修改位置"
                )}
                onClick={() => setMarkingRef(ref)}
              >
                ✎
              </button>
            </div>
          ))}
        </div>
      )}

      {isAppleTokenVideo && draft.referencePurpose !== "start" && draft.refImages.map((ref) => (
        <div
          className={`asset-prep ${ref.appleTokenAsset.state}`}
          data-asset-id={
            ref.appleTokenAsset.state === "active" ? ref.appleTokenAsset.id : undefined
          }
          key={`asset-${ref.id}`}
        >
          <div className="asset-prep-copy">
            <div className="asset-prep-title">
              {ref.appleTokenAsset.state === "uploading" && <span className="spinner small" />}
              {ref.appleTokenAsset.state === "active" && <span aria-hidden="true">✓</span>}
              {ref.appleTokenAsset.state === "failed" && <span aria-hidden="true">!</span>}
              <span>
                {ref.appleTokenAsset.state === "local" && tr(
                  draft.referencePurpose === "style"
                    ? "Prepare as a reusable style asset"
                    : "Prepare as a reusable character asset",
                  draft.referencePurpose === "style"
                    ? "準備成可重複使用的風格素材"
                    : "準備成可重複使用的角色素材"
                )}
                {ref.appleTokenAsset.state === "uploading" && tr(
                  "Preparing on AppleToken…",
                  "正在 AppleToken 準備素材…"
                )}
                {ref.appleTokenAsset.state === "active" && tr(
                  "AppleToken asset ready",
                  "AppleToken 素材已就緒"
                )}
                {ref.appleTokenAsset.state === "failed" && tr(
                  "Asset preparation failed",
                  "素材準備失敗"
                )}
              </span>
            </div>
            {ref.appleTokenAsset.state === "local" && (
              <div className="asset-prep-detail">
                {tr(
                  "AppleToken needs reusable references prepared as assets. This does not make them the first frame.",
                  "AppleToken 需先把可重複使用的參考圖準備成素材；這不會讓圖片變成第一格。"
                )}
              </div>
            )}
            {ref.appleTokenAsset.state === "active" && (
              <code className="asset-reference">{ref.appleTokenAsset.reference}</code>
            )}
            {ref.appleTokenAsset.state === "failed" && (
              <div className="asset-prep-detail error-text">
                {ref.appleTokenAsset.message}
              </div>
            )}
          </div>
          <div className="asset-prep-actions">
            {(ref.appleTokenAsset.state === "local" ||
              ref.appleTokenAsset.state === "failed") && (
              <button
                className="small-button asset-button"
                onClick={() => void prepareAsset(ref)}
              >
                {ref.appleTokenAsset.state === "failed"
                  ? tr("Retry", "重試")
                  : tr("Upload to AppleToken", "上傳至 AppleToken")}
              </button>
            )}
            {(ref.appleTokenAsset.state === "active" ||
              ref.appleTokenAsset.state === "failed") && (
              <button
                className="small-button"
                onClick={() => draft.setReferencePurpose("start")}
              >
                {tr("Use as start frame", "改用起始畫格")}
              </button>
            )}
          </div>
          <div className="asset-no-charge">
            {tr(
              "Uploading prepares the asset only. It does not generate or charge for a video.",
              "上傳只會準備素材，不會生成影片或收取影片費用。"
            )}
          </div>
        </div>
      ))}

      {isAppleTokenVideo && draft.referencePurpose !== "start" && (
        <div className="platform-assets">
            <div className="platform-assets-header">
            <div>
              <div className="platform-assets-title">
                {tr("AppleToken platform assets", "AppleToken 平台素材")}
              </div>
              <div className="platform-assets-subtitle">
                {tr(
                  "Synced from your AppleToken account — no re-upload.",
                  "從你的 AppleToken 帳號同步，不會重複上傳。"
                )}
              </div>
            </div>
            <div className="platform-assets-header-actions">
              <a
                className="icon-text-button"
                href="https://appletoken.app/portal/assets"
                target="_blank"
                rel="noreferrer"
              >
                {tr("Manage", "管理")}
              </a>
              <button
                className="icon-text-button"
                disabled={assetsLoading}
                onClick={() => void refreshPlatformAssets()}
              >
                {assetsLoading ? <span className="spinner small" /> : "↻"}
                {tr("Sync", "同步")}
              </button>
            </div>
          </div>

          {draft.appleTokenAssets.length > 0 && (
            <div className="attached-assets">
              {draft.appleTokenAssets.map((asset) => (
                <div className="attached-asset" key={asset.id}>
                  <AssetPreview
                    asset={asset}
                    localURL={assetPreviewURLs[asset.id]}
                    compact
                  />
                  <span className="attached-asset-name">{asset.name}</span>
                  <code>{asset.reference}</code>
                  <button
                    aria-label={tr(`Detach ${asset.name}`, `卸除 ${asset.name}`)}
                    onClick={() => draft.removeAppleTokenAsset(asset.id)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          {assetsError && <div className="error-text platform-assets-error">{assetsError}</div>}

          <button
            className="platform-assets-toggle"
            aria-expanded={assetsOpen}
            onClick={() => setAssetsOpen((open) => !open)}
          >
            <span>
              {tr("Choose an existing asset", "選擇既有素材")}
              {activeAssets.length > 0 && ` (${activeAssets.length})`}
            </span>
            <span aria-hidden="true">{assetsOpen ? "⌃" : "⌄"}</span>
          </button>

          {assetsOpen && (
            <div className="platform-assets-list">
              {visibleAssets.map((asset) => {
                const attached = draft.appleTokenAssets.some((item) => item.id === asset.id);
                return (
                  <div className="platform-asset-row" key={asset.id}>
                    <AssetPreview asset={asset} localURL={assetPreviewURLs[asset.id]} />
                    <div className="platform-asset-meta">
                      {editingAssetID === asset.id ? (
                        <form
                          className="asset-rename-form"
                          onSubmit={(event) => {
                            event.preventDefault();
                            saveRename(asset);
                          }}
                        >
                          <input
                            autoFocus
                            value={renameValue}
                            maxLength={120}
                            aria-label={tr("Asset label", "素材名稱")}
                            onChange={(event) => setRenameValue(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") setEditingAssetID(null);
                            }}
                          />
                          <button type="submit" disabled={!renameValue.trim()}>
                            {tr("Save", "儲存")}
                          </button>
                          <button type="button" onClick={() => setEditingAssetID(null)}>
                            {tr("Cancel", "取消")}
                          </button>
                        </form>
                      ) : (
                        <div className="platform-asset-name-row">
                          <strong>{asset.name}</strong>
                          <button
                            className="asset-rename-button"
                            aria-label={tr(`Rename ${asset.name}`, `重新命名 ${asset.name}`)}
                            title={tr("Rename in this Studio", "在此 Studio 重新命名")}
                            onClick={() => beginRename(asset)}
                          >
                            ✎
                          </button>
                        </div>
                      )}
                      <span>{asset.id} · {asset.sha256?.slice(0, 8) ?? "no fingerprint"}</span>
                    </div>
                    <button
                      className={`small-button${attached ? " toggled" : ""}`}
                      disabled={attached}
                      onClick={() => draft.attachAppleTokenAsset(asset)}
                    >
                      {attached ? tr("Attached", "已附加") : tr("Attach", "附加")}
                    </button>
                  </div>
                );
              })}
              {visibleAssets.length === 0 && !assetsLoading && !assetsError && (
                <div className="platform-assets-empty">
                  {tr("No active image assets found.", "找不到可用的圖片素材。")}
                </div>
              )}
              {hiddenVersions > 0 && (
                <button
                  className="show-versions-button"
                  onClick={() => setShowAllVersions((show) => !show)}
                >
                  {showAllVersions
                    ? tr("Show newest versions only", "只顯示最新版本")
                    : tr(
                        `Show ${hiddenVersions} older version${hiddenVersions === 1 ? "" : "s"}`,
                        `顯示 ${hiddenVersions} 個舊版本`
                      )}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {draft.refImages.length < max && (
        <div
          className={`drop-target${isTargeted ? " targeted" : ""}`}
          style={{ height: draft.refImages.length === 0 ? 76 : 44, marginTop: 8 }}
          onClick={() => importInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setTargeted(true);
          }}
          onDragLeave={() => setTargeted(false)}
          onDrop={(e) => {
            e.preventDefault();
            setTargeted(false);
            const files = imageFiles(e);
            if (files.length > 0) void draft.addRefImages(files);
          }}
        >
          ⊕{" "}
          {draft.refImages.length === 0
            ? draft.referencePurpose === "start"
              ? tr("Drop the opening image here", "將開場圖片拖放到這裡")
              : draft.referencePurpose === "style"
                ? tr("Drop style or scene references here", "將風格或場景參考圖拖放到這裡")
                : tr("Drop character or object references here", "將人物或物件參考圖拖放到這裡")
            : tr("Drop more", "可再拖入")}
        </div>
      )}

      {supportsEndFrame(draft) && draft.refImages.length > 0 && (
        <div className="end-frame-row" style={{ marginTop: 8 }}>
          <div className="end-frame-slot">
            {draft.endImage ? (
              <>
                <img src={draft.endImage.previewURL} alt="" />
                <button
                  className="thumb-btn remove"
                  style={{ position: "absolute", top: 3, right: 3 }}
                  onClick={() => void draft.setEndImage(null)}
                >
                  ✕
                </button>
              </>
            ) : (
              <div
                className={`drop-target${isEndTargeted ? " targeted" : ""}`}
                onClick={() => endImportInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setEndTargeted(true);
                }}
                onDragLeave={() => setEndTargeted(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setEndTargeted(false);
                  const files = imageFiles(e);
                  if (files.length > 0) void draft.setEndImage(files[0]);
                }}
              >
                ⊕
              </div>
            )}
          </div>
          <span className="faint" style={{ fontSize: 11 }}>
            {tr("End frame (optional)", "結尾畫格(選填)")}
          </span>
        </div>
      )}

      <input
        ref={importInput}
        type="file"
        accept="image/*"
        multiple={max > 1}
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) void draft.addRefImages(files);
          e.target.value = "";
        }}
      />
      <input
        ref={endImportInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void draft.setEndImage(file);
          e.target.value = "";
        }}
      />

      {markingRef && (
        <AnnotationEditor
          imageURL={markingRef.previewURL}
          onApply={(encoded) => draft.applyAnnotation(encoded, markingRef.id)}
          onClose={() => setMarkingRef(null)}
        />
      )}
    </div>
  );
}
