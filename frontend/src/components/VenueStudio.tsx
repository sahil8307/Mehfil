import { useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Flame,
  Loader2,
  MapPin,
  Plus,
  RotateCcw,
  Volume2,
  Wind,
  X,
} from 'lucide-react';
import { ApiError, apiScanHall, fileToJpegBase64 } from '../api.ts';
import type { VenueMap } from '@shared/schema.ts';
import { FloorPlanSvg } from './FloorPlanSvg.tsx';

interface VenueStudioProps {
  venue: VenueMap;
  onUpdateVenue: (next: VenueMap) => void;
  onMoveLandmark: (landmarkId: string, x: number, y: number) => void;
  onAddHeater: () => boolean;
  onDeleteLandmark: (landmarkId: string) => void;
  onResetHall: () => void;
  onToggleTableWheelchair: (tableId: string) => void;
  onNext: () => void;
}

export function VenueStudio({
  venue,
  onUpdateVenue,
  onMoveLandmark,
  onAddHeater,
  onDeleteLandmark,
  onResetHall,
  onToggleTableWheelchair,
  onNext,
}: VenueStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [wheelchairMode, setWheelchairMode] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  const heaterCount = venue.landmarks.filter((l) => l.type === 'heater').length;
  const warmCount = venue.tables.filter((t) => t.isWarm).length;
  const draftCount = venue.tables.filter((t) => t.isDrafty).length;
  const loudCount = venue.tables.filter((t) => t.isLoud).length;
  const wcCount = venue.tables.filter((t) => t.wheelchairAccessible).length;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  };

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setScanError(null);
    showToast(`Loaded "${file.name}" — ready to scan.`);
  };

  const handleScan = async (useSample = false) => {
    setScanning(true);
    setScanError(null);
    try {
      let imageBase64: string | undefined;
      let mimeType: 'image/jpeg' | undefined;
      if (!useSample && selectedFile) {
        const converted = await fileToJpegBase64(selectedFile);
        imageBase64 = converted.base64;
        mimeType = converted.mimeType;
      }
      const next = await apiScanHall({ imageBase64, mimeType, useSample });
      onUpdateVenue(next);
      showToast(
        next.sourceMode === 'bedrock'
          ? 'Mapped live via Amazon Bedrock Vision.'
          : 'Loaded Sample Winter Hall.'
      );
    } catch (err) {
      setScanError(
        err instanceof ApiError ? err.message : (err as Error).message || 'Live hall scan failed.'
      );
    } finally {
      setScanning(false);
    }
  };

  const handleAddHeaterClick = () => {
    if (!onAddHeater()) {
      showToast('Max 4 heaters reached — drag existing heaters or delete one first.');
    }
  };

  const landmarkDotColor = (type: VenueMap['landmarks'][number]['type']) => {
    switch (type) {
      case 'heater':
        return 'bg-[#F5CD6B]';
      case 'gate':
        return 'bg-[#BDD8EC]';
      case 'stage_dj':
        return 'bg-[#F9B08E]';
      case 'washroom':
        return 'bg-[#C5E8D5]';
      case 'food':
        return 'bg-[#FCDAC4]';
    }
  };

  return (
    <div className="grid h-full min-h-0 w-full grid-cols-1 gap-3.5 overflow-hidden p-3.5 md:grid-cols-[340px_1fr]">
      {/* Left Stationery Panel */}
      <aside className="studio-panel flex min-h-0 flex-col overflow-hidden rounded-xl">
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[15px] font-bold tracking-tight text-[#1C1917]">
                Venue Studio
              </h1>
              <p className="mt-0.5 text-[12px] text-[#57534E]">
                Map drafts, heaters, stage &amp; ramps.
              </p>
            </div>
            <span
              className={`shrink-0 rounded-md border border-[#1C1917] px-2 py-0.5 text-[10px] font-bold ${
                venue.sourceMode === 'bedrock'
                  ? 'bg-[#C4DFB2] text-[#1C1917]'
                  : 'bg-[#F5EFE6] text-[#44403C]'
              }`}
            >
              {venue.sourceMode === 'bedrock'
                ? 'Bedrock Live'
                : venue.tables.length === 0
                  ? 'Ready'
                  : 'Sample'}
            </span>
          </div>

          {/* Upload Card */}
          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />
            {previewUrl ? (
              <div className="group relative aspect-video w-full overflow-hidden rounded-lg border-[1.5px] border-[#1C1917] bg-[#F5EFE6] shadow-[2px_2px_0px_#1C1917]">
                <img src={previewUrl} alt="Uploaded hall" className="h-full w-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-[#FFFDF9]/95 px-2.5 py-1.5 border-t border-[#1C1917]">
                  <span className="truncate text-[11px] font-semibold text-[#1C1917]">
                    {selectedFile?.name}
                  </span>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="shrink-0 rounded border border-[#1C1917] bg-[#F5CD6B] px-2 py-0.5 text-[10px] font-bold text-[#1C1917]"
                  >
                    Replace
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFilePicked(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="flex aspect-video w-full flex-col items-center justify-center rounded-xl border-[1.5px] border-dashed border-[#1C1917] bg-[#FAF5EE] px-4 text-center transition hover:bg-[#FCE8DC]"
              >
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border-[1.5px] border-[#1C1917] bg-[#F5CD6B] text-[#1C1917]">
                  <Camera className="h-4 w-4" />
                </div>
                <div className="text-[12px] font-bold text-[#1C1917]">
                  Upload Hall Photo or Sketch
                </div>
                <div className="mt-0.5 text-[11px] text-[#78716C]">
                  PNG, JPG, WebP, AVIF · drag &amp; drop
                </div>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleScan(false)}
                disabled={scanning}
                className="neo-btn flex items-center justify-center gap-1.5 rounded-lg bg-[#F5CD6B] px-2.5 py-2 text-[12px] font-bold text-[#1C1917] disabled:opacity-60"
              >
                {scanning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Scan Hall
              </button>
              <button
                onClick={() => {
                  onResetHall();
                  setSelectedFile(null);
                  setPreviewUrl(null);
                  setScanError(null);
                  showToast('Loaded Sample Winter Hall.');
                }}
                className="neo-btn flex items-center justify-center gap-1.5 rounded-lg bg-[#FFFDF9] px-2.5 py-2 text-[12px] font-semibold text-[#1C1917]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Sample Hall
              </button>
            </div>

            {scanError && (
              <div className="flex flex-col gap-1.5 rounded-lg border-[1.5px] border-[#DC2626] bg-[#FEE2E2] p-2.5 text-[11px] font-medium text-[#7F1D1D]">
                <span>{scanError}</span>
                <button
                  type="button"
                  onClick={() => handleScan(true)}
                  className="self-start rounded border border-[#1C1917] bg-[#F5CD6B] px-2 py-0.5 text-[10px] font-bold text-[#1C1917]"
                >
                  Use Sample Instead
                </button>
              </div>
            )}
          </div>

          {/* 2×2 Pastel Zone Summary */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#57534E]">
              Live Zone Summary
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex min-h-[60px] flex-col justify-between rounded-lg border-[1.5px] border-[#1C1917] bg-[#FCEBC0] px-3 py-2 shadow-[2px_2px_0px_#1C1917]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#78350F]">
                  <Flame className="h-3.5 w-3.5 shrink-0" /> Warm Zone
                </div>
                <div className="text-[18px] font-extrabold leading-tight tabular-nums text-[#1C1917]">
                  {warmCount} <span className="text-[10.5px] font-semibold text-[#57534E]">tables</span>
                </div>
              </div>
              <div className="flex min-h-[60px] flex-col justify-between rounded-lg border-[1.5px] border-[#1C1917] bg-[#D9EBFA] px-3 py-2 shadow-[2px_2px_0px_#1C1917]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1E40AF]">
                  <Wind className="h-3.5 w-3.5 shrink-0" /> Cold Draft
                </div>
                <div className="text-[18px] font-extrabold leading-tight tabular-nums text-[#1C1917]">
                  {draftCount} <span className="text-[10.5px] font-semibold text-[#57534E]">tables</span>
                </div>
              </div>
              <div className="flex min-h-[60px] flex-col justify-between rounded-lg border-[1.5px] border-[#1C1917] bg-[#E7D6F2] px-3 py-2 shadow-[2px_2px_0px_#1C1917]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6B21A8]">
                  <Volume2 className="h-3.5 w-3.5 shrink-0" /> DJ Noise
                </div>
                <div className="text-[18px] font-extrabold leading-tight tabular-nums text-[#1C1917]">
                  {loudCount} <span className="text-[10.5px] font-semibold text-[#57534E]">tables</span>
                </div>
              </div>
              <div className="flex min-h-[60px] flex-col justify-between rounded-lg border-[1.5px] border-[#1C1917] bg-[#D4ECD0] px-3 py-2 shadow-[2px_2px_0px_#1C1917]">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#166534]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" /> Wheelchair
                </div>
                <div className="text-[18px] font-extrabold leading-tight tabular-nums text-[#1C1917]">
                  {wcCount} <span className="text-[10.5px] font-semibold text-[#57534E]">tables</span>
                </div>
              </div>
            </div>
          </div>

          {/* Hall Tools */}
          <div className="space-y-2 border-t border-[#E5DDD2] pt-3">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#57534E]">
              Tools
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleAddHeaterClick}
                className={`neo-btn flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-[12px] font-semibold text-[#1C1917] ${
                  heaterCount >= 4 ? 'bg-[#ECEAE2] opacity-60' : 'bg-[#FCEBC0]'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Heater ({heaterCount}/4)
              </button>
              <button
                onClick={() => setWheelchairMode((v) => !v)}
                className={`neo-btn flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-[12px] font-semibold text-[#1C1917] ${
                  wheelchairMode ? 'bg-[#BDD8EC]' : 'bg-[#FFFDF9]'
                }`}
              >
                <span>♿</span>
                {wheelchairMode ? 'Tap Tables' : 'Accessible'}
              </button>
            </div>
          </div>

          {/* Landmarks List */}
          <div className="space-y-1.5 border-t border-[#E5DDD2] pt-3">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#57534E]">
              <span>Landmarks ({venue.landmarks.length})</span>
              <button
                onClick={onResetHall}
                className="inline-flex items-center gap-1 text-[10px] font-semibold normal-case text-[#57534E] hover:text-[#1C1917]"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
            <div className="space-y-1.5">
              {venue.landmarks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#A8A29E] px-2.5 py-2 text-[11px] text-[#78716C]">
                  No landmarks mapped yet.
                </div>
              ) : (
                venue.landmarks.map((lm) => (
                  <div
                    key={lm.id}
                    className="flex items-center justify-between gap-2 rounded-lg border-[1.2px] border-[#1C1917] bg-[#FAF6EF] px-2.5 py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full border border-[#1C1917] ${landmarkDotColor(
                          lm.type
                        )}`}
                      />
                      <span className="truncate text-[12px] font-medium text-[#1C1917]">
                        {lm.label.split('(')[0].trim()}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-[10px] tabular-nums text-[#78716C]">
                        {Math.round(lm.x)},{Math.round(lm.y)}
                      </span>
                      <button
                        onClick={() => onDeleteLandmark(lm.id)}
                        className="rounded p-0.5 text-[#78716C] hover:bg-[#FEE2E2] hover:text-[#B91C1C]"
                        title={`Remove ${lm.label}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Sticky Bottom CTA */}
        <div className="shrink-0 border-t-[1.5px] border-[#1C1917] bg-[#FAF5EE] p-3">
          {toast && (
            <div className="mb-2 rounded-lg border border-[#1C1917] bg-[#FFFDF9] px-2.5 py-1.5 text-[11px] font-medium text-[#1C1917]">
              {toast}
            </div>
          )}
          <button
            onClick={onNext}
            className="neo-btn flex w-full items-center justify-center gap-2 rounded-lg bg-[#C4DFB2] px-4 py-2.5 text-[13px] font-bold text-[#1C1917]"
          >
            Next: Add Guests
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Right Canvas */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
        <div className="studio-panel flex shrink-0 items-center justify-between gap-3 rounded-xl px-4 py-2">
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-bold text-[#1C1917]">{venue.name}</h2>
            <p className="text-[11px] font-medium tabular-nums text-[#78716C]">
              {venue.tables.length} tables · {venue.tables.reduce((s, t) => s + t.capacity, 0)} seats
            </p>
          </div>
          {wheelchairMode && (
            <span className="shrink-0 rounded-full border border-[#1C1917] bg-[#BDD8EC] px-2.5 py-1 text-[11px] font-bold text-[#1C1917]">
              Tap tables to toggle ♿
            </span>
          )}
        </div>
        <div className="relative min-h-0 flex-1">
          {venue.tables.length === 0 && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-xl border-[1.5px] border-[#1C1917] bg-[#FBF7F1]/92 p-6 text-center shadow-[3px_3px_0px_#1C1917]">
              {/* Cute Neo-Brutalist Preview Vignette matching the uploaded screenshot */}
              <svg width="260" height="145" viewBox="0 0 260 145" className="mb-4" fill="none">
                <rect x="88" y="16" width="84" height="28" rx="4" fill="#1C1917" transform="translate(2.5 2.5)" />
                <rect x="88" y="16" width="84" height="28" rx="4" fill="#F9B08E" stroke="#1C1917" strokeWidth="1.6" />
                <text x="130" y="34" textAnchor="middle" fill="#1C1917" fontSize="9.5" fontWeight="700">Head Table</text>
                <circle cx="110" cy="11" r="6" fill="#FCE8A6" stroke="#1C1917" strokeWidth="1.2" />
                <circle cx="150" cy="11" r="6" fill="#FAD8C5" stroke="#1C1917" strokeWidth="1.2" />

                <rect x="108" y="64" width="44" height="30" rx="3" fill="#FFFFFF" stroke="#1C1917" strokeWidth="1.3" />
                <text x="130" y="82" textAnchor="middle" fill="#1C1917" fontSize="6.5" fontWeight="700">Dance ✦</text>

                {[
                  { cx: 60, cy: 96, fill: '#C4DFB2', lbl: 'T1' },
                  { cx: 200, cy: 96, fill: '#CEB5DF', lbl: 'T2' },
                  { cx: 130, cy: 120, fill: '#F5CD6B', lbl: 'T3' },
                ].map((tb) => (
                  <g key={tb.lbl}>
                    <circle cx={tb.cx + 2} cy={tb.cy + 2} r="17" fill="#1C1917" />
                    <circle cx={tb.cx} cy={tb.cy} r="17" fill={tb.fill} stroke="#1C1917" strokeWidth="1.5" />
                    <text x={tb.cx} y={tb.cy + 3.5} textAnchor="middle" fill="#1C1917" fontSize="9" fontWeight="700">{tb.lbl}</text>
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((ci) => {
                      const a = (ci / 8) * Math.PI * 2;
                      const filled = ci < 2;
                      return (
                        <circle
                          key={ci}
                          cx={tb.cx + Math.cos(a) * 23}
                          cy={tb.cy + Math.sin(a) * 23}
                          r="4"
                          fill={filled ? '#FCE8A6' : '#FBF7F1'}
                          stroke="#1C1917"
                          strokeWidth="1"
                          strokeDasharray={filled ? undefined : '2 1.5'}
                        />
                      );
                    })}
                  </g>
                ))}
              </svg>

              <h3 className="text-[17px] font-bold tracking-tight text-[#1C1917]">
                Scan Your Live Wedding Hall
              </h3>
              <p className="mt-1 max-w-md text-[12px] leading-relaxed text-[#57534E]">
                Upload a hall photo or sketch on the left and click{' '}
                <strong className="text-[#1C1917]">Scan Hall</strong> to map the Head Table, heaters,
                drafts, ramps &amp; seating live via Amazon Bedrock.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[10.5px] font-bold text-[#1C1917]">
                <span className="rounded-full border border-[#1C1917] bg-[#FCEBC0] px-2.5 py-1">
                  1. Upload Photo
                </span>
                <span>→</span>
                <span className="rounded-full border border-[#1C1917] bg-[#D9EBFA] px-2.5 py-1">
                  2. Bedrock Maps Zones
                </span>
                <span>→</span>
                <span className="rounded-full border border-[#1C1917] bg-[#C4DFB2] px-2.5 py-1">
                  3. Solve Seating
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleScan(true)}
                className="neo-btn mt-5 rounded-lg bg-[#F9B08E] px-4 py-2 text-[12px] font-bold text-[#1C1917]"
              >
                Preview Sample Winter Hall (40 Tables)
              </button>
            </div>
          )}
          <FloorPlanSvg
            venue={venue}
            tables={venue.tables}
            groups={[]}
            overlays={{ draft: true, warmth: true, noise: true, drama: false }}
            selectedTableId={selectedTableId}
            draggableLandmarks
            onMoveLandmark={onMoveLandmark}
            wheelchairPaintMode={wheelchairMode}
            onSelectTable={(tid) => {
              setSelectedTableId(tid);
              if (wheelchairMode) onToggleTableWheelchair(tid);
            }}
          />
        </div>
      </section>
    </div>
  );
}
