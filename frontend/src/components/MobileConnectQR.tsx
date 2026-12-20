import { useState } from 'react';
import QRCode from 'react-qr-code';
import { Smartphone, X, RefreshCw } from 'lucide-react';
import api from '../lib/api';

interface NetworkInfo {
  port: number;
  addresses: string[];
  urls: string[];
}

export default function MobileConnectQR() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<NetworkInfo | null>(null);
  const [selectedUrl, setSelectedUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  // Only show the floating QR launcher on desktop/local host (Tauri or localhost)
  const isLocalDesktop =
    typeof window !== 'undefined' &&
    (Boolean((window as any).__TAURI_INTERNALS__) ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1');

  if (!isLocalDesktop) return null;

  const fetchNetworkInfo = async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<NetworkInfo>('/network-info');
      setInfo(data);
      if (data.urls && data.urls.length > 0) {
        setSelectedUrl(data.urls[0]);
      } else {
        setError('No se detectó una IP de red Wi-Fi local. Verifica que el equipo esté conectado al router.');
      }
    } catch (err: any) {
      setError(err?.message || 'No se pudo obtener la IP local del servidor.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpen = () => {
    setOpen(true);
    fetchNetworkInfo();
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        title="Conectar iPhone / Android por QR en red local"
        className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg transition hover:bg-orange-600"
      >
        <Smartphone className="h-4 w-4" />
        <span>QR Móvil</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="relative w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-3 rounded-full p-1 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
              aria-label="Cerrar"
            >
              <X className="h-5 w-5" />
            </button>

            <h3 className="text-lg font-bold text-gray-900">Conectar iPhone / Android</h3>
            <p className="mt-1 text-xs text-gray-600">
              Escanea este QR con la cámara de tu celular conectado al mismo Wi-Fi (funciona incluso sin internet).
            </p>

            <div className="my-5 flex min-h-[210px] items-center justify-center rounded-xl border border-gray-200 bg-gray-50 p-4">
              {loading ? (
                <div className="flex items-center gap-2 text-sm text-gray-500">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Buscando IP local...</span>
                </div>
              ) : error ? (
                <p className="text-sm text-red-600">{error}</p>
              ) : selectedUrl ? (
                <div className="rounded-lg bg-white p-3 shadow-sm">
                  <QRCode value={selectedUrl} size={180} />
                </div>
              ) : null}
            </div>

            {selectedUrl && (
              <div className="mb-3 rounded-lg bg-orange-50 px-3 py-2 font-mono text-xs font-semibold text-orange-800">
                {selectedUrl}
              </div>
            )}

            {info && info.urls.length > 1 && (
              <div className="mb-3 flex flex-wrap justify-center gap-1.5">
                {info.urls.map((url) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setSelectedUrl(url)}
                    className={`rounded-md px-2 py-1 text-xs ${
                      selectedUrl === url
                        ? 'bg-orange-500 text-white'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                  >
                    {url.replace(/^http:\/\//, '')}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={fetchNetworkInfo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar IP
            </button>
          </div>
        </div>
      )}
    </>
  );
}
