import { useMemo, useState } from "react";
import { IconRadar, IconRefresh, IconSend } from "@tabler/icons-react";
import type { RfSurveyGetResponse } from "../../proto/zmk/nemu_link/nemu_link";
import { useLanguage } from "../../hooks/useLanguage";
import {
  SectionCard,
  SectionSummaryBadge,
} from "../troubleshooting/SectionCard";
import { ResponsiveButton } from "../ResponsiveButton";
import {
  NEMU_LINK_RF_REPORT_ID,
  NEMU_LINK_RF_REPORT_SIZE,
  RF_SURVEY_CMD,
  buildRfSurveyCommandReport,
  decodeRfSurveyReport,
  formatBytesHex,
  formatHexDump,
  formatUint32Hex,
  parseHexBytes,
  type RfSurveyCommandCode,
} from "../../lib/nemuLink";

interface NemuLinkRfSurveySectionProps {
  rfSurvey: RfSurveyGetResponse | null;
  supported: boolean;
  isBusy: boolean;
  onGetReport: () => Promise<unknown>;
  onSetReport: (report: Uint8Array) => Promise<boolean>;
}

export function NemuLinkRfSurveySection({
  rfSurvey,
  supported,
  isBusy,
  onGetReport,
  onSetReport,
}: NemuLinkRfSurveySectionProps) {
  const { t } = useLanguage();
  const [readPage, setReadPage] = useState("0");
  const [rawHex, setRawHex] = useState(() =>
    formatBytesHex(buildRfSurveyCommandReport(RF_SURVEY_CMD.QUERY), " "),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const decoded = useMemo(
    () => (rfSurvey ? decodeRfSurveyReport(rfSurvey.report) : null),
    [rfSurvey],
  );

  const sendCommand = async (command: RfSurveyCommandCode) => {
    setValidationError(null);
    setFeedback(null);
    const pageNum = Number.parseInt(readPage.trim(), 10);
    const report = buildRfSurveyCommandReport(command, {
      sessionId: decoded?.sessionId,
      readPage: Number.isFinite(pageNum) && pageNum >= 0 ? pageNum : 0,
    });
    setRawHex(formatBytesHex(report, " "));
    const ok = await onSetReport(report);
    if (ok) {
      setFeedback(t("RF survey command sent."));
    }
  };

  const handleSendRaw = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setFeedback(null);
    const bytes = parseHexBytes(rawHex);
    if (
      !bytes ||
      bytes.length === 0 ||
      bytes.length > NEMU_LINK_RF_REPORT_SIZE
    ) {
      setValidationError(
        t("RF survey report must be 1 to 64 bytes in hexadecimal."),
      );
      return;
    }
    if (bytes[0] !== NEMU_LINK_RF_REPORT_ID) {
      setValidationError(t("RF survey report must begin with report ID 0x7C."));
      return;
    }
    const ok = await onSetReport(bytes);
    if (ok) {
      setFeedback(t("RF survey report accepted."));
    }
  };

  return (
    <SectionCard
      icon={<IconRadar size={20} className="text-[var(--color-electric)]" />}
      title={t("RF Survey (HID Report 0x7C)")}
      subtitle={t(
        "Read and send 64-byte nemu-link RF survey feature report frames",
      )}
      defaultOpen={false}
      summary={
        rfSurvey ? (
          rfSurvey.busy ? (
            <SectionSummaryBadge tone="amber">{t("Busy")}</SectionSummaryBadge>
          ) : (
            <SectionSummaryBadge tone="ok">
              {decoded?.stateName ?? t("Idle")}
            </SectionSummaryBadge>
          )
        ) : undefined
      }
      actions={
        supported && (
          <ResponsiveButton
            label={t("Get Report")}
            onClick={() => void onGetReport()}
            disabled={isBusy}
            className="btn-ghost flex items-center gap-1.5 text-sm"
            aria-label={t("Get RF survey report")}
          >
            <IconRefresh size={14} />
          </ResponsiveButton>
        )
      }
    >
      {!supported ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          {t("RF survey is not enabled in this firmware build.")}
        </p>
      ) : (
        <div className="space-y-4">
          {validationError && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/25 text-xs text-red-400">
              {validationError}
            </div>
          )}
          {feedback && (
            <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/25 text-xs text-green-400">
              {feedback}
            </div>
          )}

          {/* Quick command buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-ghost text-xs px-3 py-1.5 border border-[var(--color-border)]"
              onClick={() => void sendCommand(RF_SURVEY_CMD.QUERY)}
              disabled={isBusy}
            >
              QUERY (0x20)
            </button>
            <button
              type="button"
              className="btn-ghost text-xs px-3 py-1.5 border border-[var(--color-border)]"
              onClick={() => void sendCommand(RF_SURVEY_CMD.STATUS)}
              disabled={isBusy}
            >
              STATUS (0x23)
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="btn-ghost text-xs px-3 py-1.5 border border-[var(--color-border)]"
                onClick={() => void sendCommand(RF_SURVEY_CMD.READ)}
                disabled={isBusy}
              >
                READ (0x24)
              </button>
              <input
                type="number"
                min={0}
                max={65535}
                value={readPage}
                onChange={(e) => setReadPage(e.target.value)}
                aria-label={t("RF survey read page")}
                className="input-field w-20 text-xs font-mono"
                disabled={isBusy}
              />
            </div>
            <button
              type="button"
              className="btn-ghost text-xs px-3 py-1.5 border border-red-500/30 text-red-400 hover:text-red-300"
              onClick={() => void sendCommand(RF_SURVEY_CMD.CANCEL)}
              disabled={isBusy}
            >
              CANCEL (0x25)
            </button>
          </div>

          {/* Decoded latest report */}
          {decoded && rfSurvey && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 tablet:grid-cols-4 gap-3 text-xs">
                <div className="p-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                  <p className="text-[var(--color-text-muted)]">
                    {t("Command")}
                  </p>
                  <p className="font-mono text-[var(--color-text)]">
                    {decoded.commandName}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                  <p className="text-[var(--color-text-muted)]">{t("State")}</p>
                  <p className="font-mono text-[var(--color-text)]">
                    {decoded.stateName}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                  <p className="text-[var(--color-text-muted)]">
                    {t("Session ID")}
                  </p>
                  <p className="font-mono text-[var(--color-text)]">
                    {formatUint32Hex(decoded.sessionId)}
                  </p>
                </div>
                <div className="p-2.5 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)]">
                  <p className="text-[var(--color-text-muted)]">
                    {t("Role / ID")}
                  </p>
                  <p className="font-mono text-[var(--color-text)]">
                    {decoded.roleName} / {decoded.topologyName} #
                    {decoded.nativeId}
                  </p>
                </div>
              </div>

              {decoded.queryDetails && (
                <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-mono text-[var(--color-text-secondary)]">
                  QUERY: rounds {decoded.queryDetails.minRounds}-
                  {decoded.queryDetails.maxRounds}, duration{" "}
                  {decoded.queryDetails.minDurationSec}-
                  {decoded.queryDetails.maxDurationSec}s, slot{" "}
                  {decoded.queryDetails.minSlotMs}-
                  {decoded.queryDetails.maxSlotMs}ms
                </div>
              )}

              {decoded.statusDetails && (
                <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-mono text-[var(--color-text-secondary)]">
                  STATUS: slots={decoded.statusDetails.completedSlots}, round=
                  {decoded.statusDetails.currentRound}, ch=
                  {decoded.statusDetails.currentChannel}, elapsed=
                  {decoded.statusDetails.elapsedMs}ms
                </div>
              )}

              {decoded.readDetails && (
                <div className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-xs font-mono text-[var(--color-text-secondary)]">
                  READ: ch={decoded.readDetails.channel}, valid=
                  {String(decoded.readDetails.valid)}, complete=
                  {String(decoded.readDetails.complete)}, rssi=
                  {decoded.readDetails.rssiMinDbm}..
                  {decoded.readDetails.rssiMaxDbm} dBm
                </div>
              )}

              <div>
                <p className="text-xs text-[var(--color-text-muted)] mb-1">
                  {t("Raw Report (64 bytes)")}
                </p>
                <pre className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] text-[11px] font-mono text-[var(--color-text-secondary)] overflow-x-auto">
                  {formatHexDump(rfSurvey.report)}
                </pre>
              </div>
            </div>
          )}

          {/* Raw hex command sender */}
          <form
            onSubmit={(e) => void handleSendRaw(e)}
            className="p-3 rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] space-y-2"
          >
            <label
              htmlFor="nemu-rf-raw-hex"
              className="block text-xs text-[var(--color-text-muted)]"
            >
              {t(
                "Send Raw RF Survey Report (hex, 1-64 bytes starting with 7C)",
              )}
            </label>
            <textarea
              id="nemu-rf-raw-hex"
              rows={3}
              value={rawHex}
              onChange={(e) => setRawHex(e.target.value)}
              className="input-field w-full font-mono text-xs"
              disabled={isBusy}
            />
            <div className="flex justify-end">
              <button
                type="submit"
                className="btn-electric text-xs px-3.5 py-1.5 flex items-center gap-1.5"
                disabled={isBusy}
              >
                <IconSend size={14} />
                {t("Send RF Survey")}
              </button>
            </div>
          </form>
        </div>
      )}
    </SectionCard>
  );
}
