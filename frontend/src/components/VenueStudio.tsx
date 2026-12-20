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
      const next = await apiScanHall({
        imageBase64,
        mimeType,
        useSample,
      });
      onUpdateVenue(next);
      showToast(
        next.sourceMode === 'bedrock'
          ? 'Mapped via Amazon Bedrock Vision.'
          : 'Loaded sample winter hall template.'
      );
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : (err as Error).message || 'Live hall scan failed.';
      setScanError(message);
    } finally {
      setScanning(false);
    }
  };

  const handleAddHeaterClick = () => {
    const added = onAddHeater();
    if (!added) {
      showToast('Max 4 heaters reached — drag existing heaters or delete one first.');
    }
  };

  const landmarkDotColor = (type: VenueMap['landmarks'][number]['type']) => {
    switch (type) {
      case 'heater':
        return 'bg-[#E5A93C]';
      case 'gate':
        return 'bg-[#4BA3E3]';
      case 'stage_dj':
        return 'bg-[#9D6CE8]';
      case 'washroom':
        return 'bg-[#34C78D]';
      case 'food':
        return 'bg-[#E5A93C]/70';
    }
  };

  return (
    <div className="grid h-full min-h-0 w-full grid-cols-1 gap-3 overflow-hidden p-3 md:grid-cols-[340px_1fr]">
      {/* Left Sidebar — scrollable body + sticky bottom CTA */}
      <aside className="studio-panel flex min-h-0 flex-col overflow-hidden rounded-xl">
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Header row */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[15px] font-semibold tracking-tight text-slate-50">
                Venue Studio
              </h1>
              <p className="mt-0.5 text-[12px] text-slate-400">
                Map drafts, heaters, DJ noise &amp; ramps.
              </p>
            </div>
            <span
              className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                venue.sourceMode === 'bedrock'
                  ? 'border-[#34C78D]/40 bg-[#34C78D]/10 text-[#34C78D]'
                  : 'border-line bg-[#1A202B] text-slate-300'
              }`}
            >
              {venue.sourceMode === 'bedrock'
                ? 'Bedrock Live'
                : venue.tables.length === 0
                  ? 'Ready to Scan'
                  : 'Sample Template'}
            </span>
          </div>

          {/* Sleek Upload / Preview Card */}
          <div className="space-y-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />
            {previewUrl ? (
              <div className="group relative aspect-video w-full overflow-hidden rounded-lg border border-line bg-[#0D1015]">
                <img
                  src={previewUrl}
                  alt="Uploaded hall photo"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-[#0D1015]/95 via-[#0D1015]/70 to-transparent px-2.5 pb-2 pt-5">
                  <span className="truncate text-[11px] font-medium text-slate-100">
                    {selectedFile?.name}
                  </span>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="shrink-0 rounded-md border border-slate-600/80 bg-[#1A202B]/90 px-2 py-0.5 text-[10px] font-medium text-slate-100 hover:bg-[#232B38]"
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
                className="flex aspect-video w-full flex-col items-center justify-center rounded-lg border border-dashed border-[#2F3847] bg-[#0D1015] px-4 text-center transition hover:border-[#E5A93C]/55 hover:bg-[#161B24]"
              >
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-[#1A202B] text-[#E5A93C]">
                  <Camera className="h-4 w-4" />
                </div>
                <div className="text-[12px] font-medium text-slate-200">
                  Upload Hall Photo or Sketch
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  PNG, JPG, WebP, AVIF · drag &amp; drop
                </div>
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleScan(false)}
                disabled={scanning}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-[#E5A93C] px-2.5 py-2 text-[12px] font-semibold text-[#0D1015] transition hover:brightness-110 disabled:opacity-60"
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
                  showToast('Hall reset to default winter layout.');
                }}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-line bg-[#1A202B] px-2.5 py-2 text-[12px] font-medium text-slate-200 transition hover:bg-[#232B38]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Hall
              </button>
            </div>

            {scanError && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-[#F05252]/40 bg-[#F05252]/10 p-2.5 text-[11px] text-red-200">
                <span>{scanError}</span>
                <button
                  type="button"
                  onClick={() => handleScan(true)}
                  className="self-start rounded border border-[#E5A93C]/40 bg-[#E5A93C]/15 px-2 py-0.5 text-[10px] font-medium text-[#E5A93C] hover:bg-[#E5A93C]/25"
                >
                  Use Sample Instead
                </button>
              </div>
            )}
          </div>

          {/* Crisp 2×2 KPI Strip (min-h-[60px], tabular-nums, zero clipping) */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Live Zone Summary
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="studio-card flex min-h-[60px] flex-col justify-between rounded-lg px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#E5A93C]">
                  <Flame className="h-3.5 w-3.5 shrink-0" />
                  <span>Warm Zone</span>
                </div>
                <div className="text-[18px] font-semibold leading-tight tabular-nums text-slate-50">
                  {warmCount}{' '}
                  <span className="text-[11px] font-normal text-slate-400">tables</span>
                </div>
              </div>
              <div className="studio-card flex min-h-[60px] flex-col justify-between rounded-lg px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#4BA3E3]">
                  <Wind className="h-3.5 w-3.5 shrink-0" />
                  <span>Cold Draft</span>
                </div>
                <div className="text-[18px] font-semibold leading-tight tabular-nums text-slate-50">
                  {draftCount}{' '}
                  <span className="text-[11px] font-normal text-slate-400">tables</span>
                </div>
              </div>
              <div className="studio-card flex min-h-[60px] flex-col justify-between rounded-lg px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#9D6CE8]">
                  <Volume2 className="h-3.5 w-3.5 shrink-0" />
                  <span>DJ Noise</span>
                </div>
                <div className="text-[18px] font-semibold leading-tight tabular-nums text-slate-50">
                  {loudCount}{' '}
                  <span className="text-[11px] font-normal text-slate-400">tables</span>
                </div>
              </div>
              <div className="studio-card flex min-h-[60px] flex-col justify-between rounded-lg px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#34C78D]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span>Wheelchair</span>
                </div>
                <div className="text-[18px] font-semibold leading-tight tabular-nums text-slate-50">
                  {wcCount}{' '}
                  <span className="text-[11px] font-normal text-slate-400">tables</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Hall Controls */}
          <div className="space-y-2 border-t border-line pt-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Tools
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleAddHeaterClick}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[12px] font-medium transition ${
                  heaterCount >= 4
                    ? 'border-line bg-[#1A202B] text-slate-500'
                    : 'border-[#E5A93C]/35 bg-[#E5A93C]/10 text-[#E5A93C] hover:bg-[#E5A93C]/20'
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Heater ({heaterCount}/4)
              </button>
              <button
                onClick={() => setWheelchairMode((v) => !v)}
                className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[12px] font-medium transition ${
                  wheelchairMode
                    ? 'border-[#4BA3E3]/60 bg-[#4BA3E3]/15 text-[#7DD3FC]'
                    : 'border-line bg-[#1A202B] text-slate-200 hover:bg-[#232B38]'
                }`}
              >
                <span>♿</span>
                {wheelchairMode ? 'Tap Tables' : 'Accessible'}
              </button>
            </div>
          </div>

          {/* Landmarks List with Delete (X) */}
          <div className="space-y-1.5 border-t border-line pt-3">
            <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <span>Landmarks ({venue.landmarks.length})</span>
              <button
                onClick={onResetHall}
                className="inline-flex items-center gap-1 text-[10px] normal-case text-slate-400 hover:text-slate-200"
                title="Reset hall landmarks"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
            </div>
            <div className="space-y-1">
              {venue.landmarks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-line px-2.5 py-2 text-[11px] text-slate-500">
                  No landmarks mapped yet.
                </div>
              ) : (
                venue.landmarks.map((lm) => (
                  <div
                    key={lm.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line/80 bg-[#1A202B]/70 px-2.5 py-1.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${landmarkDotColor(lm.type)}`} />
                      <span className="truncate text-[12px] text-slate-200">
                        {lm.label.split('(')[0].trim()}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-[10px] tabular-nums text-slate-500">
                        {Math.round(lm.x)},{Math.round(lm.y)}
                      </span>
                      <button
                        onClick={() => onDeleteLandmark(lm.id)}
                        className="rounded p-0.5 text-slate-500 transition hover:bg-[#F05252]/15 hover:text-[#F05252]"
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

        {/* Sticky Bottom Primary CTA */}
        <div className="shrink-0 border-t border-line bg-[#13171F] p-3">
          {toast && (
            <div className="mb-2 rounded-lg border border-line bg-[#1A202B] px-2.5 py-1.5 text-[11px] text-slate-200">
              {toast}
            </div>
          )}
          <button
            onClick={onNext}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#34C78D] px-4 py-2.5 text-[13px] font-semibold text-[#0D1015] transition hover:brightness-110"
          >
            Next: Add Guests
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </aside>

      {/* Right Full-Height Blueprint Canvas */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border border-line bg-[#13171F] px-3.5 py-2">
          <div className="min-w-0">
            <h2 className="truncate text-[13px] font-semibold text-slate-100">{venue.name}</h2>
            <p className="text-[11px] tabular-nums text-slate-400">
              {venue.tables.length} tables · {venue.tables.reduce((s, t) => s + t.capacity, 0)} seats
            </p>
          </div>
          {wheelchairMode && (
            <span className="shrink-0 rounded-full border border-[#4BA3E3]/45 bg-[#4BA3E3]/15 px-2.5 py-1 text-[11px] font-medium text-[#7DD3FC]">
              Paint mode: click tables to toggle ♿
            </span>
          )}
        </div>
        <div className="relative min-h-0 flex-1">
          {venue.tables.length === 0 && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-xl border border-line bg-[#0B0E14]/94 p-6 text-center backdrop-blur-sm">
              {/* Subtle architectural courtyard vignette preview */}
              <svg
                width="260"
                height="156"
                viewBox="0 0 260 156"
                className="mb-4 opacity-90"
                fill="none"
              >
                <rect x="14" y="14" width="232" height="128" rx="8" stroke="#2B3442" strokeWidth="1.5" />
                <rect x="86" y="11" width="88" height="16" rx="4" fill="#221933" stroke="#9D6CE8" strokeWidth="1.1" />
                <rect x="116" y="34" width="28" height="98" rx="2" fill="#4A1A28" fillOpacity="0.3" stroke="#E5A93C" strokeOpacity="0.28" strokeWidth="0.8" />
                {[
                  [56, 56], [88, 56], [172, 56], [204, 56],
                  [56, 98], [88, 98], [172, 98], [204, 98],
                ].map(([cx, cy], i) => (
                  <g key={i}>
                    <circle cx={cx} cy={cy} r="10" fill={i < 2 || (i >= 4 && i < 6) ? '#231C11' : '#161D28'} stroke={i < 2 || (i >= 4 && i < 6) ? '#E5A93C' : '#3C485B'} strokeWidth="1.1" />
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((c) => {
                      const a = (c / 8) * Math.PI * 2;
                      return (
                        <circle
                          key={c}
                          cx={cx + Math.cos(a) * 13.5}
                          cy={cy + Math.sin(a) * 13.5}
                          r="1.3"
                          fill="#475569"
                        />
                      );
                    })}
                  </g>
                ))}
                <circle cx="72" cy="77" r="24" fill="#E5A93C" fillOpacity="0.08" stroke="#E5A93C" strokeOpacity="0.4" strokeDasharray="3 3" />
                <circle cx="72" cy="77" r="4" fill="#E5A93C" />
                <path d="M130 142 L130 112" stroke="#4BA3E3" strokeOpacity="0.7" strokeWidth="1.3" strokeDasharray="3 3" />
                <circle cx="130" cy="142" r="22" fill="#4BA3E3" fillOpacity="0.06" stroke="#4BA3E3" strokeOpacity="0.35" strokeDasharray="3 3" />
              </svg>

              <h3 className="text-[16px] font-semibold tracking-tight text-slate-50">
                Scan Your Live Wedding Venue
              </h3>
              <p className="mt-1 max-w-md text-[12px] leading-relaxed text-slate-400">
                Upload a hall photo, banquet blueprint, or hand-drawn sketch on the left and click{' '}
                <strong className="text-slate-200">Scan Hall</strong>. Amazon Bedrock Vision maps the mandap, heaters, cold drafts, ramps &amp; seating live.
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[10.5px] font-medium">
                <span className="rounded-full border border-[#E5A93C]/30 bg-[#E5A93C]/10 px-2.5 py-1 text-[#FDE68A]">
                  1. Upload Photo or Sketch
                </span>
                <span className="text-slate-600">→</span>
                <span className="rounded-full border border-[#4BA3E3]/30 bg-[#4BA3E3]/10 px-2.5 py-1 text-[#BAE6FD]">
                  2. Bedrock Maps Landmarks
                </span>
                <span className="text-slate-600">→</span>
                <span className="rounded-full border border-[#34C78D]/30 bg-[#34C78D]/10 px-2.5 py-1 text-[#A7F3D0]">
                  3. Solve Seating Live
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleScan(true)}
                className="mt-5 rounded-lg border border-line bg-[#1A202B] px-3.5 py-2 text-[11.5px] font-medium text-slate-200 transition hover:border-[#E5A93C]/45 hover:bg-[#232B38]"
              >
                Or preview Sample Winter Hall (40 tables)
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
