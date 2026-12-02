// Port of Sources/Views/Gallery/GalleryView.swift — the gallery wall (作品牆):
// this session's works up top, older works grouped in a collapsible "Past
// generations" section, with media-type filter tabs.

import { useEffect, useState } from "react";
import { GalleryItem } from "../lib/types";
import { sortedItems, useLibrary } from "../lib/library";
import { useSettings } from "../lib/settings";
import { tr } from "../lib/lang";
import GalleryCard from "./GalleryCard";
import ItemDetailSheet from "./ItemDetailSheet";

type MediaFilter = "all" | "images" | "videos";

function filterTitle(filter: MediaFilter): string {
  switch (filter) {
    case "all": return tr("All", "全部");
    case "images": return tr("Images", "圖片");
    case "videos": return tr("Videos", "影片");
  }
}

function matches(filter: MediaFilter, item: GalleryItem): boolean {
  if (filter === "all") return true;
  return filter === "images" ? item.kind === "image" : item.kind === "video";
}

export default function Gallery() {
  useSettings((s) => s.lang);
  const items = useLibrary((s) => s.items);
  const launchedAt = useLibrary((s) => s.launchedAt);
  const loaded = useLibrary((s) => s.loaded);
  const [selectedID, setSelectedID] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [appliedInitialExpand, setAppliedInitialExpand] = useState(false);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("all");

  const projects = useSettings(s => s.projects);
  const [project, setProject] = useState("");
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [name, setName] = useState("");
  function openMenu(id: string, x: number, y: number) {
    setMenu({ id, x: Math.max(0, Math.min(x, window.innerWidth - 230)), y: Math.max(0, Math.min(y, window.innerHeight - 56)) });
  }
  function createFolder() {
    const item = useLibrary.getState().items.find(i => i.id === target);
    const trimmed = name.trim();
    if (!item || !trimmed) return;
    const folder = projects.find(p => p.localeCompare(trimmed, undefined, { sensitivity: "accent" }) === 0) ?? trimmed;
    useSettings.getState().addProject(folder);
    useLibrary.getState().updateItem({ ...item, projectName: folder });
    setProject(folder); setShowPast(true); setTarget(null);
  }

  const sorted = sortedItems(items).filter(i => !project || i.projectName === project);
  const currentItems = sorted.filter(
    (i) => i.createdAt >= launchedAt && matches(mediaFilter, i)
  );
  const pastItems = sorted.filter(
    (i) => i.createdAt < launchedAt && matches(mediaFilter, i)
  );

  // Nothing new yet on launch → open the past section so the wall isn't a
  // lone collapsed row.
  useEffect(() => {
    if (loaded && !appliedInitialExpand) {
      setAppliedInitialExpand(true);
      setShowPast(currentItems.length === 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  const selectedItem = items.find((i) => i.id === selectedID) ?? null;

  if (items.length === 0) {
    return (
      <div className="empty-state">
        <div className="big-icon">🖼</div>
        <div style={{ fontSize: 17, fontWeight: 500 }}>
          {tr("Your gallery wall is empty", "作品牆還是空的")}
        </div>
        <div className="faint">
          {tr(
            "Describe something on the left and press Generate.",
            "在左邊描述想生成的內容,然後按「生成」。"
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="gallery-scroll">
      {projects.length > 0 && <select aria-label={tr("Project folder", "專案資料夾")} value={project}
        onChange={event => { setProject(event.target.value); setShowPast(true); }}>
        <option value="">{tr("All projects", "所有專案")}</option>
        {projects.map(folder => <option key={folder} value={folder}>{folder}</option>)}
      </select>}
      {menu && <div className="project-menu-layer" onClick={() => setMenu(null)}
        onContextMenu={e => { e.preventDefault(); setMenu(null); }} onKeyDown={e => { if (e.key === "Escape") setMenu(null); }}>
        <button autoFocus className="project-menu-action" style={{ left: menu.x, top: menu.y }} onClick={() => {
          setTarget(menu.id); setName(""); setMenu(null);
        }}>{tr("New project folder…", "新增專案資料夾…")}</button>
      </div>}
      {target && <div className="modal-backdrop" onKeyDown={e => { if (e.key === "Escape") setTarget(null); }}>
        <form className="modal confirm-box" aria-label={tr("New project folder", "新增專案資料夾")} onSubmit={e => { e.preventDefault(); createFolder(); }}>
          <label>{tr("New project folder", "新增專案資料夾")}
            <input autoFocus className="text-input" placeholder={tr("Project name", "專案名稱")} value={name} onChange={e => setName(e.target.value)} />
          </label>
          <div className="confirm-actions">
            <button type="button" className="plain-button" onClick={() => setTarget(null)}>{tr("Cancel", "取消")}</button>
            <button type="submit" className="plain-button" disabled={!name.trim()}>{tr("Create and move", "建立並移入")}</button>
          </div>
        </form>
      </div>}
      <div className="filter-tabs">
        {(["all", "images", "videos"] as MediaFilter[]).map((filter) => (
          <button
            key={filter}
            className={`chip${mediaFilter === filter ? " on" : ""}`}
            onClick={() => setMediaFilter(filter)}
          >
            {filterTitle(filter)}
          </button>
        ))}
      </div>

      {currentItems.length === 0 && pastItems.length === 0 && (
        <div className="faint" style={{ textAlign: "center", paddingTop: 40 }}>
          {tr(
            `No ${filterTitle(mediaFilter).toLowerCase()} yet.`,
            `還沒有${filterTitle(mediaFilter)}作品。`
          )}
        </div>
      )}

      {currentItems.length > 0 && (
        <>
          <div className="gallery-section-header">
            {tr("This session", "本次生成")}
            <span className="count-badge">{currentItems.length}</span>
          </div>
          <div className="gallery-grid">
            {[...currentItems].reverse().map((item) => (
              <GalleryCard
                key={item.id}
                onOrganize={openMenu}
                item={item}
                onSelect={() => {
                  if (item.status.state === "completed") setSelectedID(item.id);
                }}
              />
            ))}
          </div>
        </>
      )}

      {pastItems.length > 0 && (
        <>
          <button className="past-toggle" onClick={() => setShowPast((s) => !s)}>
            <span>{showPast ? "▾" : "▸"}</span>
            {tr("Past generations", "過往作品")}
            <span className="count-badge">{pastItems.length}</span>
          </button>
          {showPast && (
            <div className="gallery-grid">
              {[...pastItems].reverse().map((item) => (
                <GalleryCard
                  key={item.id}
                onOrganize={openMenu}
                  item={item}
                  onSelect={() => {
                    if (item.status.state === "completed") setSelectedID(item.id);
                  }}
                />
              ))}
            </div>
          )}
        </>
      )}

      {selectedItem && (
        <ItemDetailSheet key={selectedItem.id} item={selectedItem} onClose={() => setSelectedID(null)} />
      )}
    </div>
  );
}
