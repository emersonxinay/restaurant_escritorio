import { useCallback, useEffect, useState } from 'react';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { stopBackend } from '../lib/backendProcess';

const CHECK_INTERVAL_MS = 10 * 60 * 1000;

export default function UpdateBanner() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkForUpdate = useCallback(async () => {
    try {
      const result = await check();
      if (result) setUpdate(result);
    } catch (e) {
      console.warn('Update check failed:', e);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(checkForUpdate, 5000);
    const interval = setInterval(checkForUpdate, CHECK_INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [checkForUpdate]);

  const handleInstall = async () => {
    if (!update) return;
    setInstalling(true);
    setError(null);
    try {
      let total = 0;
      let downloaded = 0;
      await update.download((event) => {
        if (event.event === 'Started') total = event.data.contentLength || 0;
        if (event.event === 'Progress') {
          downloaded += event.data.chunkLength;
          if (total) setProgress(Math.round((downloaded / total) * 100));
        }
      });
      // Free the database and binaries before the installer replaces the app files.
      await stopBackend();
      await update.install();
      await relaunch();
    } catch (e) {
      console.error('Update failed:', e);
      setError('No se pudo actualizar. Reinicia la app e inténtalo de nuevo.');
      setInstalling(false);
      setProgress(null);
    }
  };

  if (!update || dismissedVersion === update.version) return null;

  return (
    <div className="bg-emerald-600 text-white text-xs sm:text-sm px-3 py-2 flex flex-wrap items-center justify-center gap-2 sm:gap-3">
      <span className="font-semibold">
        {installing
          ? progress !== null
            ? `Descargando actualización ${update.version}… ${progress}%`
            : `Instalando actualización ${update.version}…`
          : `Nueva versión ${update.version} disponible. Tus datos se mantienen intactos.`}
      </span>
      {error && <span className="font-bold text-yellow-200">{error}</span>}
      {!installing && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleInstall}
            className="bg-white text-emerald-700 font-bold px-3 py-1 rounded-lg hover:bg-emerald-50 transition"
          >
            Actualizar ahora
          </button>
          <button
            type="button"
            onClick={() => setDismissedVersion(update.version)}
            className="bg-emerald-700 hover:bg-emerald-800 font-bold px-3 py-1 rounded-lg transition"
          >
            Más tarde
          </button>
        </div>
      )}
    </div>
  );
}
