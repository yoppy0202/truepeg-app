import { describe, expect, it } from "vitest";
import { WARM_STALE_SEC } from "@/lib/params";
import { needsWarm } from "@/lib/warm";

describe("/api/warm: 組が 300 秒より古いときだけ更新する", () => {
  it("組がまだ無ければ更新する", () => {
    expect(needsWarm(null, 1_000_000)).toBe(true);
  });
  it("境界: 299 秒は更新しない、300 秒は更新する", () => {
    expect(WARM_STALE_SEC).toBe(300);
    expect(needsWarm(1_000_000 - 299, 1_000_000)).toBe(false);
    expect(needsWarm(1_000_000 - 300, 1_000_000)).toBe(true);
  });
});
