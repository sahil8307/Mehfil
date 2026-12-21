import { Cloud, Cpu, Server } from 'lucide-react';
import type { ConnectionMode } from '../api.ts';

export type StepId = 1 | 2 | 3 | 4;

interface TopNavProps {
  activeStep: StepId;
  onSelectStep: (step: StepId) => void;
  connectionMode: ConnectionMode;
  conflictCount: number;
  harmonyScore: number | null;
}

const STEPS: Array<{ id: StepId; label: string }> = [
  { id: 1, label: 'Venue' },
  { id: 2, label: 'Guests' },
  { id: 3, label: 'Hall' },
  { id: 4, label: 'Chaos' },
];

export function TopNav({
  activeStep,
  onSelectStep,
  connectionMode,
  conflictCount,
  harmonyScore,
}: TopNavProps) {
  return (
    <header className="h-[58px] shrink-0 border-b-[1.5px] border-[#1C1917] bg-[#FFFDF9] px-4">
      <div className="flex h-full items-center justify-between gap-4">
        {/* Brand Mark */}
        <button
          onClick={() => onSelectStep(1)}
          className="flex shrink-0 items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border-[1.5px] border-[#1C1917] bg-[#FDB493] shadow-[2px_2px_0px_#1C1917]">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="4.5" fill="#FFFDF9" stroke="#1C1917" strokeWidth="1.4" />
              <circle cx="8" cy="1.8" r="1.2" fill="#1C1917" />
              <circle cx="14.2" cy="8" r="1.2" fill="#1C1917" />
              <circle cx="8" cy="14.2" r="1.2" fill="#1C1917" />
              <circle cx="1.8" cy="8" r="1.2" fill="#1C1917" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-bold tracking-tight text-[#1C1917]">
              Mehfil
            </div>
            <div className="hidden text-[10px] font-medium text-[#78716C] sm:block">
              Wedding Seating Planner
            </div>
          </div>
        </button>

        {/* Tactile Numbered Stepper */}
        <nav className="flex items-center" aria-label="Workflow steps">
          {STEPS.map((step, idx) => {
            const active = activeStep === step.id;
            const completed = activeStep > step.id;
            const hasAlert = step.id === 4 && conflictCount > 0;

            return (
              <div key={step.id} className="flex items-center">
                <button
                  onClick={() => onSelectStep(step.id)}
                  className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition ${
                    active
                      ? 'border-[1.5px] border-[#1C1917] bg-[#F5CD6B] text-[#1C1917] shadow-[2px_2px_0px_#1C1917]'
                      : hasAlert
                        ? 'border-[1.5px] border-[#DC2626] bg-[#FEE2E2] text-[#991B1B]'
                        : 'text-[#57534E] hover:bg-[#F3ECE2] hover:text-[#1C1917]'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] border-[#1C1917] text-[11px] font-bold tabular-nums ${
                      active
                        ? 'bg-[#FFFDF9] text-[#1C1917]'
                        : hasAlert
                          ? 'bg-[#FCA5A5] text-[#7F1D1D]'
                          : completed
                            ? 'bg-[#C5DFB4] text-[#1C1917]'
                            : 'bg-[#F5EFE6] text-[#44403C]'
                    }`}
                  >
                    {step.id}
                  </span>
                  <span className="hidden sm:inline">{step.label}</span>
                  {step.id === 3 && harmonyScore !== null && active && (
                    <span className="hidden rounded border border-[#1C1917] bg-[#FFFDF9] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#1C1917] md:inline">
                      {harmonyScore}%
                    </span>
                  )}
                  {hasAlert && (
                    <span className="rounded border border-[#1C1917] bg-[#FFFDF9] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#B91C1C]">
                      {conflictCount}
                    </span>
                  )}
                </button>
                {idx < STEPS.length - 1 && (
                  <div
                    className={`mx-1 hidden h-[1.5px] w-4 sm:block md:w-6 ${
                      activeStep > step.id ? 'bg-[#1C1917]' : 'bg-[#D6CBC0]'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </nav>

        {/* Connection Pill */}
        <div
          className={`flex shrink-0 items-center gap-1.5 rounded-full border-[1.5px] border-[#1C1917] px-2.5 py-1 text-[11px] font-semibold shadow-[2px_2px_0px_#1C1917] ${
            connectionMode === 'aws'
              ? 'bg-[#C5DFB4] text-[#1C1917]'
              : connectionMode === 'backend'
                ? 'bg-[#BDD8EC] text-[#1C1917]'
                : 'bg-[#ECEAE2] text-[#1C1917]'
          }`}
          title={
            connectionMode === 'aws'
              ? 'Connected to deployed AWS Lambda Function URLs'
              : connectionMode === 'backend'
                ? 'Connected to local backend API server (/api -> 127.0.0.1:3001)'
                : 'Backend API offline — running deterministic solver locally in-browser'
          }
        >
          {connectionMode === 'aws' ? (
            <Cloud className="h-3.5 w-3.5" />
          ) : connectionMode === 'backend' ? (
            <Server className="h-3.5 w-3.5" />
          ) : (
            <Cpu className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">
            {connectionMode === 'aws'
              ? 'AWS Live'
              : connectionMode === 'backend'
                ? 'Backend Live'
                : 'Local Solver'}
          </span>
        </div>
      </div>
    </header>
  );
}
