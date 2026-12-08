"use client";

import { useT } from "@/app/i18n";
import { statsText, tokenLine } from "@/lib/episodeText";
import type { Episode, EpisodeStats } from "@/lib/episodes";

/** 一覧の上の 1 行の帯「Episodes in the last 24 hours」。数字はすべて記録から計算する。内訳は開くと出る（details） */
export function EpisodeBand({ stats }: { stats: EpisodeStats | undefined }) {
  const { t } = useT();
  if (!stats || stats.sinceSec === null) return null;
  const s = statsText(t, stats);
  return (
    <details className="episode-band" data-testid="episode-band">
      <summary>
        <strong>{s.title}</strong> {s.summary} <small className="dim">{s.note}</small>
      </summary>
      <ul>
        {s.breakdown.map((b) => <li key={b}>{b}</li>)}
      </ul>
    </details>
  );
}

/** 詳細ページの、その銘柄だけの 1 行 */
export function TokenEpisodes({ episodes }: { episodes: Episode[] }) {
  const { t } = useT();
  return <p className="notes" data-testid="token-episodes">{tokenLine(t, episodes)} {t("ep.note")}</p>;
}
