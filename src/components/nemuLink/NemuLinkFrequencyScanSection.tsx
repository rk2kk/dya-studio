import { useMemo, useState } from "react";
import {
  IconChartBar,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
} from "@tabler/icons-react";
import type { FrequencyScanState } from "../../hooks/useNemuLink";
import { useLanguage } from "../../hooks/useLanguage";
import {
  SectionCard,
  SectionSummaryBadge,
} from "../troubleshooting/SectionCard";
import {
  NEMU_LINK_FULL_SCAN_CHANNELS,
  recommendQuietEvenChannels,
} from "../../lib/nemuLink";

interface NemuLinkFrequencyScanSectionProps {
  scan: FrequencyScanState;
  supported: boolean;
  hopChannels: number[];
  isBusy: boolean;
  onStartScan: (durationMs: number) => Promise<boolean>;
  onStopScan: () => Promise<boolean>;
  onReadResults: () => Promise<unknown>;
  onApplyRecommendedChannels?: (channels: number[]) => void;
}

const RSSI_FLOOR_DBM = -100;
const RSSI_CEIL_DBM = -30;

function rssiToHeightPercent(dbm: number): number {
  const clamped = Math.max(RSSI_FLOOR_DBM, Math.min(RSSI_CEIL_DBM, dbm));
  return ((clamped - RSSI_FLOOR_DBM) / (RSSI_CEIL_DBM - RSSI_FLOOR_DBM)) * 100;
}

function rssiBarColor(dbm: number, isHopChannel: boolean): string {
  if (isHopChannel) return "bg-[var(--color-electric)]";
  if (dbm >= -65) return "bg-red-500/80";
  if (dbm >= -78) return "bg-amber-400/80";
  return "bg-emerald-400/80";
}

export function NemuLinkFrequencyScanSection({
  scan,
  supported,
  hopChannels,
  isBusy,
  onStartScan,
  onStopScan,
  onReadResults,
  onApplyRecommendedChannels,
}: NemuLinkFrequencyScanSectionProps) {
  const { t } = useLanguage();
  const [durationText, setDurationText] = useState("10000");
  const [selectedChannel, setSelectedChannel] = useState<number | null>(null);

  const hopSet = useMemo(() => new Set(hopChannels), [hopChannels]);

  const scanChannels = scan.channels;

  const channelMap = useMemo(() => {
    const map = new Map<number, (typeof scanChannels)[number]>();
    for (const ch of scanChannels) {
      map.set(ch.channel, ch);
    }
    return map;
  }, [scanChannels]);

  const sampledCount = useMemo(
    () => scanChannels.filter((ch) => ch.sampleCount > 0).length,
    [scanChannels],
  );

  const recommended = useMemo(
    () => recommendQuietEvenChannels(scanChannels, 3),
    [scanChannels],
  );

  const activeDetails =
    selectedChannel !== null ? (channelMap.get(selectedChannel) ?? null) : null;

  const progressPercent =
    scan.totalChannels > 0
      ? Math.min(
          100,
          Math.round((scan.currentChannel / scan.totalChannels) * 100),
        )
      : 0;

  const handleStart = async () => {
    const parsed = Number.parseInt(durationText.trim(), 10);
    const durationMs = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    await onStartScan(durationMs);
  };

  return (
    <SectionCard
      icon={<IconChartBar size={20} className="text-[var(--color-electric)]" />}
      title={t("2.4GHz 80ch Frequency Scan")}
      subtitle={t("Scan channels 0-79 (2400-2479 MHz) for ambient RSSI noise")}
      defaultOpen
      summary={
        scan.running ? (
          <SectionSummaryBadge tone="amber">
            {t("Scanning")} {scan.currentChannel}/{scan.totalChannels}
          </SectionSummaryBadge>
        ) : sampledCount > 0 ? (
          <SectionSummaryBadge tone="ok">{sampledCount} ch</SectionSummaryBadge>
        ) : undefined
      }
    >
      {!supported ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          {t("2.4GHz frequency scan is not enabled in this firmware build.")}
        </p>
      ) : (
        <div className="space-y-4">
          {/* Controls */}
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="nemu-scan-duration"
                className="block text-xs text-[var(--color-text-muted)] mb-1"
              >
                {t("Duration (ms, 0 = default)")}
              </label>
              <input
                id="nemu-scan-duration"
                type="number"
                min={0}
                max={60000}
                step={1000}
                value={durationText}
                onChange={(e) => setDurationText(e.target.value)}
                className="input-field w-36 font-mono text-xs"
                disabled={isBusy || scan.running}
              />
            </div>

            <button
              type="button"
              className="btn-electric text-xs px-3.5 py-2 flex items-center gap-1.5"
              onClick={() => void handleStart()}
              disabled={isBusy || scan.running}
            >
              <IconPlayerPlay size={14} />
              {t("Start Scan")}
            </button>

            <button
              type="button"
              className="btn-ghost text-xs px-3.5 py-2 border border-red-500/30 text-red-400 hover:text-red-300 flex items-center gap-1.5"
              onClick={() => void onStopScan()}
              disabled={isBusy || !scan.running}
            >
              <IconPlayerStop size={14} />
              {t("Stop Scan")}
            </button>

            <button
              type="button"
              className="btn-ghost text-xs px-3 py-2 border border-[var(--color-border)] flex items-center gap-1.5"
              onClick={() => void onReadResults()}
              disabled={isBusy}
            >
              <IconRefresh size={14} />
              {t("Read Results")}
            </button>
          </div>

          {/* Progress bar */}
          {scan.running && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-[var(--color-text-muted)]">
                <span>
                  {t("Scanning channel {{current}} / {{total}}...", {
                    current: scan.currentChannel,
                    total: scan.totalChannels,
                  })}
                </span>
                <span className="font-mono">{progressPercent}%</span>
              </div>
              <div className="h-2 rounded-full bg-[var(--color-border)] overflow-hidden">
                <div
                  className="h-full bg-[var(--color-electric)] transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* 80ch bar chart */}
          <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
            <div className="flex items-center justify-between text-[11px] text-[var(--color-text-muted)] mb-2">
              <span>2400 MHz (CH 0)</span>
              <span>
                {t(
                  "Click a bar to inspect channel RSSI (blue = active hop ch)",
                )}
              </span>
              <span>2479 MHz (CH 79)</span>
            </div>

            <div
              className="h-36 flex items-end gap-[2px] pt-2 pb-1"
              role="list"
              aria-label={t("80ch RSSI spectrum")}
            >
              {Array.from(
                { length: NEMU_LINK_FULL_SCAN_CHANNELS },
                (_, channel) => {
                  const data = channelMap.get(channel);
                  const hasSample = data !== undefined && data.sampleCount > 0;
                  const heightPct = hasSample
                    ? Math.max(6, rssiToHeightPercent(data.meanDbm))
                    : 4;
                  const isHop = hopSet.has(channel);
                  const isSelected = selectedChannel === channel;

                  return (
                    <button
                      key={channel}
                      type="button"
                      role="listitem"
                      aria-label={`CH ${channel} (${2400 + channel} MHz): ${
                        hasSample
                          ? `mean ${data.meanDbm} dBm, max ${data.maxDbm} dBm`
                          : "no samples"
                      }`}
                      title={`CH ${channel} (${2400 + channel} MHz)${
                        hasSample
                          ? ` | mean ${data.meanDbm} dBm (min ${data.minDbm}, max ${data.maxDbm}, n=${data.sampleCount})`
                          : ""
                      }`}
                      onClick={() => setSelectedChannel(channel)}
                      className={`flex-1 h-full flex items-end p-0 border-0 bg-transparent cursor-pointer ${
                        isSelected
                          ? "ring-1 ring-[var(--color-electric)] rounded-sm"
                          : ""
                      }`}
                    >
                      <span
                        className={`w-full rounded-t-sm transition-all ${
                          hasSample
                            ? rssiBarColor(data.meanDbm, isHop)
                            : "bg-[var(--color-border)]"
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </button>
                  );
                },
              )}
            </div>

            <div className="flex justify-between text-[10px] font-mono text-[var(--color-text-muted)] mt-1">
              <span>0</span>
              <span>16</span>
              <span>32</span>
              <span>48</span>
              <span>64</span>
              <span>79</span>
            </div>
          </div>

          {/* Selected channel detail */}
          {activeDetails && (
            <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-electric)]/30 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-mono font-medium text-[var(--color-text)]">
                CH {activeDetails.channel} ({2400 + activeDetails.channel} MHz)
              </span>
              <div className="flex flex-wrap gap-4 font-mono text-[var(--color-text-secondary)]">
                <span>
                  Mean: <strong>{activeDetails.meanDbm} dBm</strong>
                </span>
                <span>
                  Min: <strong>{activeDetails.minDbm} dBm</strong>
                </span>
                <span>
                  Max: <strong>{activeDetails.maxDbm} dBm</strong>
                </span>
                <span>
                  Samples: <strong>{activeDetails.sampleCount}</strong>
                </span>
              </div>
            </div>
          )}

          {/* Recommended quiet even channels */}
          {recommended.length > 0 && (
            <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Quietest even channels (recommended)")}
                </p>
                <div className="flex flex-wrap gap-2">
                  {recommended.map((ch) => (
                    <span
                      key={ch.channel}
                      className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 font-mono text-emerald-300"
                    >
                      CH {ch.channel} ({ch.meanDbm} dBm)
                    </span>
                  ))}
                </div>
              </div>
              {onApplyRecommendedChannels && (
                <button
                  type="button"
                  className="btn-ghost text-xs px-3 py-1.5 border border-[var(--color-border)]"
                  onClick={() =>
                    onApplyRecommendedChannels(
                      recommended.map((ch) => ch.channel),
                    )
                  }
                >
                  {t("Use in Channel Form")}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
