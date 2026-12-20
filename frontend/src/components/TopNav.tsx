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
    <header className="h-[56px] shrink-0 border-b border-line bg-[#13171F] px-4">
      <div className="flex h-full items-center justify-between gap-4">
        {/* Brand Mark — clean geometric blueprint icon, zero emojis */}
        <button
          onClick={() => onSelectStep(1)}
          className="flex shrink-0 items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5A93C]/40 bg-[#E5A93C]/10">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="5" stroke="#E5A93C" strokeWidth="1.4" />
              <circle cx="8" cy="1.7" r="1.1" fill="#E5A93C" />
              <circle cx="14.3" cy="8" r="1.1" fill="#E5A93C" />
              <circle cx="8" cy="14.3" r="1.1" fill="#E5A93C" />
              <circle cx="1.7" cy="8" r="1.1" fill="#E5A93C" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold tracking-tight text-slate-100">
              Shaadi Seating Solver
            </div>
            <div className="hidden text-[10px] font-medium text-slate-400 sm:block">
              Blueprint Studio
            </div>
          </div>
        </button>

        {/* Centered Numbered Stepper with subtle connector lines */}
        <nav className="flex items-center" aria-label="Workflow steps">
          {STEPS.map((step, idx) => {
            const active = activeStep === step.id;
            const completed = activeStep > step.id;
            const hasAlert = step.id === 4 && conflictCount > 0;

            return (
              <div key={step.id} className="flex items-center">
                <button
                  onClick={() => onSelectStep(step.id)}
                  className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition ${
                    active
                      ? 'bg-[#1A202B] text-slate-50 ring-1 ring-[#E5A93C]/45'
                      : hasAlert
                        ? 'text-[#F05252] hover:bg-[#F05252]/10'
                        : 'text-slate-400 hover:bg-[#1A202B]/70 hover:text-slate-200'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums transition ${
                      active
                        ? 'bg-[#E5A93C] text-[#0D1015]'
                        : hasAlert
                          ? 'bg-[#F05252]/20 text-[#F05252] ring-1 ring-[#F05252]/50'
                          : completed
                            ? 'bg-[#34C78D]/20 text-[#34C78D]'
                            : 'bg-[#232B38] text-slate-400'
                    }`}
                  >
                    {step.id}
                  </span>
                  <span className="hidden sm:inline">{step.label}</span>
                  {step.id === 3 && harmonyScore !== null && active && (
                    <span className="hidden rounded bg-[#E5A93C]/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#E5A93C] md:inline">
                      {harmonyScore}%
                    </span>
                  )}
                  {hasAlert && (
                    <span className="rounded bg-[#F05252]/20 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#F05252]">
                      {conflictCount}
                    </span>
                  )}
                </button>
                {idx < STEPS.length - 1 && (
                  <div
                    className={`mx-1 hidden h-px w-5 sm:block md:w-7 ${
                      activeStep > step.id ? 'bg-[#34C78D]/50' : 'bg-[#252C38]'
                    }`}
                  />
                )}
              </div>
            );
          })}
        </nav>

        {/* Compact Status Pill — honest mode reporting */}
        <div
          className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
            connectionMode === 'aws'
              ? 'border-[#34C78D]/35 bg-[#34C78D]/10 text-[#34C78D]'
              : connectionMode === 'backend'
                ? 'border-[#4BA3E3]/35 bg-[#4BA3E3]/10 text-[#4BA3E3]'
                : 'border-[#252C38] bg-[#1A202B] text-slate-300'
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
            <Cpu className="h-3.5 w-3.5 text-[#4BA3E3]" />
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
