import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Upload, CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../lib/api';

interface ExcelMenuImporterProps {
  onImported: () => void;
}

export default function ExcelMenuImporter({ onImported }: ExcelMenuImporterProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        Categoria: 'Sushi Rolls',
        Producto: 'Ceviche Roll',
        Precio: 8900,
        Estacion: 'Barra Sushi',
        Descripcion: 'Relleno de palta y queso crema, cubierto con ceviche de salmón',
        Disponible: 'SI',
      },
      {
        Categoria: 'Platos Peruanos',
        Producto: 'Lomo Saltado',
        Precio: 12500,
        Estacion: 'Cocina Caliente',
        Descripcion: 'Carne salteada al wok con cebolla, tomate, papas fritas y arroz',
        Disponible: 'SI',
      },
      {
        Categoria: 'Bebidas y Tragos',
        Producto: 'Pisco Sour Catedral',
        Precio: 6500,
        Estacion: 'Barra',
        Descripcion: 'Pisco peruano, jugo de limón de pica y goma',
        Disponible: 'SI',
      },
    ];

    const instructions = [
      { Campo: 'Categoria', Obligatorio: 'SI', Detalle: 'Si la categoría no existe, el sistema la crea automáticamente.' },
      { Campo: 'Producto', Obligatorio: 'SI', Detalle: 'Nombre del plato o bebida. Si ya existe en esa categoría, actualiza su precio.' },
      { Campo: 'Precio', Obligatorio: 'SI', Detalle: 'Solo números (ej: 8900).' },
      { Campo: 'Estacion', Obligatorio: 'Opcional', Detalle: 'Ej: Cocina Caliente, Barra, Barra Sushi. Se crea automáticamente si no existe.' },
      { Campo: 'Descripcion', Obligatorio: 'Opcional', Detalle: 'Ingredientes o detalle breve para la carta.' },
      { Campo: 'Disponible', Obligatorio: 'Opcional', Detalle: 'SI o NO (por defecto SI).' },
    ];

    const wb = XLSX.utils.book_new();
    const wsCarta = XLSX.utils.json_to_sheet(sampleRows);
    wsCarta['!cols'] = [{ wch: 20 }, { wch: 26 }, { wch: 12 }, { wch: 18 }, { wch: 48 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, wsCarta, 'Carta');

    const wsInfo = XLSX.utils.json_to_sheet(instructions);
    wsInfo['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 65 }];
    XLSX.utils.book_append_sheet(wb, wsInfo, 'Instrucciones');

    XLSX.writeFile(wb, 'plantilla_carta_hazuki.xlsx');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setFeedback(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet);

      if (!rows.length) {
        setFeedback({ type: 'error', text: 'El archivo Excel está vacío.' });
        return;
      }

      const { data } = await api.post('/admin/products/import-excel', { items: rows });
      setFeedback({
        type: 'success',
        text: `Listo: ${data.created} creados, ${data.updated} actualizados` +
          (data.categoriesCreated ? `, ${data.categoriesCreated} categorías nuevas` : '') +
          (data.stationsCreated ? `, ${data.stationsCreated} estaciones nuevas` : '') +
          '.',
      });
      onImported();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.response?.data?.message || 'Error al importar el archivo Excel.',
      });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="flex items-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-4 py-2.5 text-sm font-semibold text-orange-700 transition hover:bg-orange-100"
        >
          <Download className="h-4 w-4" />
          Plantilla Excel
        </button>

        <button
          type="button"
          disabled={importing}
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow transition hover:bg-blue-700 disabled:opacity-60"
        >
          <Upload className="h-4 w-4" />
          {importing ? 'Importando...' : 'Importar Excel'}
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-green-50 text-green-700 border border-green-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
}
