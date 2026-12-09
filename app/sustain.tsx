"use client";

import { useT } from "@/app/i18n";
import { durationText } from "@/lib/episodeText";
import { hhmm } from "@/lib/format";
import { SUSTAIN_SEC } from "@/lib/params";
import type { Sustain } from "@/lib/sustain";

/** 続いている時間の言葉（「25 min」「3h 10m」。日本語は「25分」「3時間10分」）。組み立ては lib/episodeText.ts の durationText の 1 か所 */
export function useDuration() {
  const { t } = useT();
  return (sec: number) => durationText(t, sec);
}

/** Premium / Discount の横に出す、続いている時間（「for 25 min」） */
export function SustainBadge({ s }: { s: Sustain | null | undefined }) {
  const { t } = useT();
  const dur = useDuration();
  if (!s || s.state !== "sustained") return null;
  return (
    <span className="badge" title={s.nearRestart ? t("watch.restart") : undefined}>
      {t("sustain.for", { d: dur(s.durationSec) })}
      {s.nearRestart && "*"}
    </span>
  );
}

/** Watching の注記。起動から 15 分以内に始まったものには、小さく「since TruePeg last restarted」を添える */
export function WatchNote({ s }: { s: Sustain | null | undefined }) {
  const { t } = useT();
  if (!s || s.state !== "watching") return null;
  return (
    <span className="rownote" data-testid="watch-note">
      {t("watch.note", { t: hhmm(s.sinceSec), n: Math.floor(s.durationSec / 60), m: SUSTAIN_SEC / 60 })}
      {s.nearRestart && <small className="dim"> ({t("watch.restart")})</small>}
    </span>
  );
}
