import { useCallback, useEffect, useRef, useState } from "react";
import ControlPanel from "./components/ControlPanel";
import Gallery from "./components/Gallery";
import SettingsModal from "./components/SettingsModal";
import {
  availableForKey, defaultFamilyID,
  familyFor,
  replaceAppleTokenCatalog,
} from "./lib/catalog";
import { listAppleTokenModels } from "./lib/appleTokenClient";
import { useDraft } from "./lib/draft";
import { initLibrary } from "./lib/library";
import { refreshKeyState } from "./lib/keyStore";
import { checkOnLaunch, openRemoteUpdate, useUpdater } from "./lib/updater";
import { useSettings } from "./lib/settings";
import { tr } from "./lib/lang";

export default function App() {
  useSettings((s) => s.lang); // re-render the shell on language switch
  const availability = useUpdater((s) => s.availability);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [catalogState, setCatalogState] = useState<{
    status: "loading" | "live" | "offline";
    count: number;
    revision: number;
    error: string | null;
  }>({ status: "loading", count: 0, revision: 0, error: null });

  const revision = useRef(0);
  const syncAppleTokenCatalog = useCallback(async (signal?: AbortSignal) => {
    setCatalogState((state) => ({ ...state, status: "loading", error: null }));
    const current = ++revision.current;
    const requestSignal = signal ?? new AbortController().signal;
    try {
      const models = await listAppleTokenModels(requestSignal);
      if (current !== revision.current || requestSignal.aborted) return;
      const summary = replaceAppleTokenCatalog(models);
      const draft = useDraft.getState();
      const nextModel = familyFor(draft.modelID) && availableForKey(draft.modelID)
        ? draft.modelID
        : defaultFamilyID(draft.mode);
      draft.selectModel(nextModel);
      setCatalogState((state) => ({
        status: "live",
        count: summary.imageCount + summary.videoCount,
        revision: state.revision + 1,
        error: null,
      }));
    } catch (error) {
      if (requestSignal.aborted || current !== revision.current) return;
      const summary = replaceAppleTokenCatalog(null);
      const draft = useDraft.getState();
      if (!familyFor(draft.modelID)) draft.selectModel(defaultFamilyID(draft.mode));
      setCatalogState((state) => ({
        ...state,
        status: "offline",
        count: summary.imageCount + summary.videoCount,
        revision: state.revision + 1,
        error: error instanceof Error ? error.message : String(error),
      }));
    }
  }, []);

  useEffect(() => {
    void initLibrary();
    void refreshKeyState().catch(() => {});
    void checkOnLaunch();
    const controller = new AbortController();
    void syncAppleTokenCatalog(controller.signal);
    return () => controller.abort();
  }, [syncAppleTokenCatalog]);

  useEffect(() => {
    const refresh = () => { void refreshKeyState().catch(() => {}); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return (
    <div className="app">
      <aside className="control-panel">
        <ControlPanel
          appleTokenCatalog={catalogState}
          onRefreshAppleToken={() => void syncAppleTokenCatalog()}
        />
      </aside>
      <main className="gallery-area">
        <div className="top-bar">
          <h1 className="studio-title">Night Market Studio</h1>
          {availability.state === "remoteRelease" && (
            <button
              className="update-button"
              onClick={openRemoteUpdate}
              title={tr("Download the new release", "下載新版本")}
            >
              ⬇︎ {tr(`Update ${availability.tag}`, `更新 ${availability.tag}`)}
            </button>
          )}
          <button
            className="icon-button"
            onClick={() => setSettingsOpen(true)}
            title={tr("Settings", "設定")}
          >
            ⚙︎
          </button>
        </div>
        <Gallery />
      </main>
      {settingsOpen && <SettingsModal onAppleTokenSaved={() => void syncAppleTokenCatalog()} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
