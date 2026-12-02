'use client';

import { ChevronDown, CircleAlert, CircleCheck, Clock3, Database, Radio } from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { Switch } from '@/components/ui/switch';
import type { StageTelemetry, WizardTelemetry } from '@/lib/wizard/types';
import { cn } from '@/lib/utils';

const STAGES = [
  { key: 'script', label: 'Script' },
  { key: 'keyframes', label: 'Keyframes' },
  { key: 'video', label: 'Video' },
  { key: 'assembly', label: 'Assembly' },
] as const;

interface SADemoTelemetryProps {
  telemetry: WizardTelemetry;
  demoMode: boolean;
  liveDemo: boolean;
  liveDemoAvailable: boolean;
  onDemoModeChange: (enabled: boolean) => void;
  onLiveDemoChange: (enabled: boolean) => void;
}

function StageDetails({ stage }: { stage?: StageTelemetry }) {
  if (!stage) {
    return <span className="text-xs text-ink-400">Not started</span>;
  }

  const isFallback = stage.source === 'fallback';
  const isError = stage.status === 'error';
  const Icon = isError ? CircleAlert : isFallback ? Database : CircleCheck;

  return (
    <div className="min-w-0 space-y-1 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
            isError || isFallback
              ? 'bg-amber-100 text-amber-800'
              : 'bg-emerald-100 text-emerald-800',
          )}
        >
          <Icon className="h-3 w-3" />
          {stage.source === 'fallback' ? 'Fallback' : 'BytePlus'}
        </span>
        <span className="rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-800">
          Mode: {stage.platformMode || 'unknown'} · Source: {stage.source}
        </span>
        {stage.fulfillment && <span className="text-ink-500">{stage.fulfillment}</span>}
        {stage.elapsedMs !== undefined && (
          <span className="inline-flex items-center gap-1 text-ink-500">
            <Clock3 className="h-3 w-3" />
            {stage.elapsedMs}ms
          </span>
        )}
      </div>
      {(stage.requestId || stage.providerRequestId || stage.taskId) && (
        <div className="break-all text-ink-400">
          {stage.requestId && <span>Request: {stage.requestId}</span>}
          {stage.providerRequestId && <span> · Provider: {stage.providerRequestId}</span>}
          {(stage.requestId || stage.providerRequestId) && stage.taskId && <span> · </span>}
          {stage.taskId && <span>Task: {stage.taskId}</span>}
        </div>
      )}
      {stage.error && <p className="break-words text-amber-700">{stage.error}</p>}
      {stage.tts && (
        <p className="break-words text-amber-700">
          TTS: {stage.tts.status}
          {stage.tts.error ? ` — ${stage.tts.error}` : ''}
        </p>
      )}
    </div>
  );
}

export function SADemoTelemetry({
  telemetry,
  demoMode,
  onDemoModeChange,
  liveDemo,
  liveDemoAvailable,
  onLiveDemoChange,
}: SADemoTelemetryProps) {
  return (
    <Collapsible className="mt-3 rounded-xl border border-border bg-white/80">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <CollapsibleTrigger className="group flex items-center gap-2 text-sm font-semibold text-ink-800">
          <Radio className="h-4 w-4 text-blush-500" />
          SA Demo Telemetry
          <ChevronDown className="h-4 w-4 text-ink-400 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <div className="flex flex-wrap items-center gap-4">
          {liveDemoAvailable && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink-600">
              <label className="flex cursor-pointer items-center gap-2">
                Live Model Demo (BytePlus)
                <Switch
                  checked={liveDemo}
                  onCheckedChange={onLiveDemoChange}
                  disabled={demoMode}
                  aria-label="Enable BytePlus Live Model Demo"
                />
              </label>
              <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">
                Uses provider quota; media expires and stays browser-local.
              </span>
            </div>
          )}
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-600">
            Cached/Demo Fallback Mode
            <Switch
              checked={demoMode}
              onCheckedChange={onDemoModeChange}
              aria-label="Enable Cached/Demo Fallback Mode"
            />
          </label>
        </div>
      </div>
      <CollapsibleContent className="border-t border-border px-4 pb-4 pt-3">
        <p className="mb-3 text-xs text-ink-500">
          {demoMode
            ? 'Provider calls are bypassed. Local cached media is used for a predictable demo.'
            : liveDemo
              ? 'BytePlus live mode is enabled. Calls consume provider quota; media and Result & Library entries are browser-local and may expire.'
              : 'Provider stages run when credentials and optional tools are configured.'}
        </p>
          <div className="mb-3 flex flex-wrap gap-2 text-xs font-medium">
            <span className="rounded-full bg-sky-100 px-2 py-1 text-sky-800">Mode: {liveDemo ? 'BytePlus live' : demoMode ? 'Cached/demo fallback' : 'Configured/local'}</span>
            {liveDemo && <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">Quota calls · browser-local, expiring media</span>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STAGES.map((stage) => (
            <div key={stage.key} className="rounded-lg border border-border/80 bg-background p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">
                {stage.label}
              </p>
              <StageDetails stage={telemetry[stage.key]} />
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
