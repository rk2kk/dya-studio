import { useState } from "react";
import {
  IconActivity,
  IconBattery3,
  IconRefresh,
  IconRotate,
} from "@tabler/icons-react";
import type {
  BatterySourceStatus,
  GetPacketStatsResponse,
} from "../../proto/zmk/nemu_link/nemu_link";
import { useLanguage } from "../../hooks/useLanguage";
import { SectionCard } from "../troubleshooting/SectionCard";
import { ResponsiveButton } from "../ResponsiveButton";
import { NEMU_LINK_CHANNEL_MAX } from "../../lib/nemuLink";

interface NemuLinkTelemetrySectionProps {
  batteries: BatterySourceStatus[];
  batterySupported: boolean;
  packetStats: GetPacketStatsResponse | null;
  packetStatsSupported: boolean;
  hopChannels: number[];
  isBusy: boolean;
  onLoadPacketStats: (channel?: number) => Promise<unknown>;
  onResetPacketStats: (channel?: number) => Promise<boolean>;
}

export function NemuLinkTelemetrySection({
  batteries,
  batterySupported,
  packetStats,
  packetStatsSupported,
  hopChannels,
  isBusy,
  onLoadPacketStats,
  onResetPacketStats,
}: NemuLinkTelemetrySectionProps) {
  const { t } = useLanguage();
  const [selectedScope, setSelectedScope] = useState<string>("global");
  const [customChannel, setCustomChannel] = useState<string>("48");
  const [channelError, setChannelError] = useState<string | null>(null);

  const resolveSelectedChannel = (): number | undefined | null => {
    if (selectedScope === "global") return undefined;
    if (selectedScope === "custom") {
      if (!/^\d+$/.test(customChannel.trim())) {
        setChannelError(t("Channel must be an even number between 0 and 80."));
        return null;
      }
      const ch = Number.parseInt(customChannel.trim(), 10);
      if (ch < 0 || ch > NEMU_LINK_CHANNEL_MAX || (ch & 1) !== 0) {
        setChannelError(t("Channel must be an even number between 0 and 80."));
        return null;
      }
      return ch;
    }
    return Number.parseInt(selectedScope, 10);
  };

  const handleLoadStats = async (scopeOverride?: string) => {
    setChannelError(null);
    const scope = scopeOverride ?? selectedScope;
    if (scope === "global") {
      await onLoadPacketStats(undefined);
      return;
    }
    if (scope === "custom") {
      const ch = resolveSelectedChannel();
      if (ch === null) return;
      await onLoadPacketStats(ch);
      return;
    }
    await onLoadPacketStats(Number.parseInt(scope, 10));
  };

  const handleResetStats = async () => {
    setChannelError(null);
    const ch = resolveSelectedChannel();
    if (ch === null) return;
    await onResetPacketStats(ch);
  };

  const totalTx = packetStats
    ? packetStats.txSuccess + packetStats.txFailure
    : 0;
  const successRate =
    totalTx > 0 && packetStats
      ? `${((packetStats.txSuccess / totalTx) * 100).toFixed(1)}%`
      : "—";
  const avgRssi =
    packetStats && packetStats.haveRssi && packetStats.rssiSamples > 0
      ? `${(packetStats.rssiSum / packetStats.rssiSamples).toFixed(1)} dBm`
      : "—";

  return (
    <SectionCard
      icon={<IconActivity size={20} className="text-[var(--color-electric)]" />}
      title={t("Battery & Packet Statistics")}
      subtitle={t("Dongle battery readings, TX counters, and RSSI metrics")}
      defaultOpen
      actions={
        packetStatsSupported && (
          <div className="flex items-center gap-2">
            <ResponsiveButton
              label={t("Refresh")}
              onClick={() => void handleLoadStats()}
              disabled={isBusy}
              className="btn-ghost flex items-center gap-1.5 text-sm"
              aria-label={t("Refresh packet statistics")}
            >
              <IconRefresh size={14} />
            </ResponsiveButton>
            <ResponsiveButton
              label={t("Reset Stats")}
              onClick={() => void handleResetStats()}
              disabled={isBusy}
              className="btn-ghost flex items-center gap-1.5 text-sm text-amber-400 hover:text-amber-300"
              aria-label={t("Reset packet statistics")}
            >
              <IconRotate size={14} />
            </ResponsiveButton>
          </div>
        )
      }
    >
      <div className="space-y-5">
        {/* Battery status */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <IconBattery3 size={16} className="text-[var(--color-electric)]" />
            <h3 className="text-sm font-medium text-[var(--color-text)]">
              {t("Battery Status")}
            </h3>
          </div>
          {!batterySupported ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              {t(
                "Battery status aggregation is available on nemu-link dongles.",
              )}
            </p>
          ) : batteries.length === 0 ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              {t("No battery sources reported yet.")}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {batteries.map((bat) => (
                <div
                  key={bat.sourceId}
                  className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium text-[var(--color-text)]">
                      {t("Source #{{id}}", { id: bat.sourceId })}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span
                        className={`px-1.5 py-0.5 rounded ${
                          bat.connected
                            ? "bg-green-500/20 text-green-400"
                            : "bg-[var(--color-border)] text-[var(--color-text-muted)]"
                        }`}
                      >
                        {bat.connected ? t("Connected") : t("Disconnected")}
                      </span>
                      <span className="font-mono font-medium text-[var(--color-text)]">
                        {bat.known ? `${bat.level}%` : "—"}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--color-border)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        bat.level <= 20
                          ? "bg-red-500"
                          : bat.level <= 40
                            ? "bg-amber-400"
                            : "bg-green-400"
                      }`}
                      style={{
                        width: `${bat.known ? Math.min(100, Math.max(0, bat.level)) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Packet & RSSI stats */}
        <div className="pt-4 border-t border-[var(--color-border)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-medium text-[var(--color-text)]">
              {t("Packet & RSSI Statistics")}
            </h3>
            {packetStatsSupported && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t("Packet statistics scope")}
                  className="select-field text-xs"
                  value={selectedScope}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSelectedScope(next);
                    if (next !== "custom") {
                      void handleLoadStats(next);
                    }
                  }}
                  disabled={isBusy}
                >
                  <option value="global">{t("Global (All Channels)")}</option>
                  {hopChannels.map((ch) => (
                    <option key={ch} value={String(ch)}>
                      {t("Channel {{ch}}", { ch })}
                    </option>
                  ))}
                  <option value="custom">{t("Custom even channel...")}</option>
                </select>

                {selectedScope === "custom" && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={80}
                      step={2}
                      value={customChannel}
                      onChange={(e) => setCustomChannel(e.target.value)}
                      aria-label={t("Custom even channel")}
                      className="input-field w-20 text-xs font-mono"
                      disabled={isBusy}
                    />
                    <button
                      type="button"
                      className="btn-ghost text-xs px-2.5 py-1.5 border border-[var(--color-border)]"
                      onClick={() => void handleLoadStats("custom")}
                      disabled={isBusy}
                    >
                      {t("Query")}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {channelError && (
            <p className="text-xs text-red-400 mb-3">{channelError}</p>
          )}

          {!packetStatsSupported ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              {t("Packet statistics are not supported by this firmware.")}
            </p>
          ) : !packetStats ? (
            <p className="text-xs text-[var(--color-text-muted)]">
              {t("No packet statistics loaded yet.")}
            </p>
          ) : (
            <div className="grid grid-cols-2 tablet:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("TX Success")}
                </p>
                <p
                  className="font-mono text-sm text-green-400"
                  data-testid="nemu-tx-success"
                >
                  {packetStats.txSuccess}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("TX Failure")}
                </p>
                <p
                  className={`font-mono text-sm ${
                    packetStats.txFailure > 0
                      ? "text-amber-400"
                      : "text-[var(--color-text)]"
                  }`}
                >
                  {packetStats.txFailure}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Success Rate")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {successRate}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Disconnects")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {packetStats.disconnects}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("RSSI Mean")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {avgRssi}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("RSSI Min / Max")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {packetStats.haveRssi
                    ? `${packetStats.rssiMinDbm} / ${packetStats.rssiMaxDbm} dBm`
                    : "—"}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("RSSI Samples")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {packetStats.rssiSamples}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                <p className="text-[var(--color-text-muted)] mb-1">
                  {t("Scope")}
                </p>
                <p className="font-mono text-sm text-[var(--color-text)]">
                  {packetStats.isChannelSpecific
                    ? `CH ${packetStats.channel}`
                    : t("Global")}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </SectionCard>
  );
}
