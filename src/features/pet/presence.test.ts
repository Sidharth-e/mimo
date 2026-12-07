import { describe, expect, it } from "vitest";
import { GRID_MAX, TRAVEL_EPSILON } from "./locomotion";
import { HOME_POINT } from "../assistant/store";
import {
  AWAY_AFTER_S, EDGE_SPLIT_X, EXPLICIT_HOLD_S, EXIT_SLACK_PX, MAX_LEG_MS, MIN_LEG_GRID,
  MIN_LEG_MS, PANEL_FLIP_X, PET_SPEED_PX_PER_S, WANDER_Y, exitPoint, exitSide, facingFor,
  freezesLegOnLeave, legDurationMs, resolvePanelSide, resolvePresence, safeBoxX, wanderTarget,
  type PresenceInput,
} from "./presence";

const active = {                // the baseline every case varies one field of
  cursorVisible: true, mode: "docked" as const, busy: false, tone: "ok" as const,
  reducedMotion: false, idleSeconds: 0, explicitRequestMsAgo: null,
};

const at = (x: number, y: number) => ({ x, y });
const WINDOW = { windowWidth: 1280, halfWidthPx: 72 };
const box = safeBoxX(WINDOW.windowWidth, WINDOW.halfWidthPx);

// `random` is drawn as x then y, so one target costs two calls and a resample four.
// Running out is an error rather than a repeat, because "resampled exactly once" is
// itself the assertion and a stub that loops its own value would hide a second resample.
function draws(...values: number[]): () => number {
  let index = 0;
  return () => {
    if (index >= values.length) {
      throw new Error("wanderTarget drew more samples than this case allows");
    }
    return values[index++];
  };
}

describe("resolvePresence", () => {
  it("hides the pet when the latch is off", () => {
    expect(resolvePresence({ ...active, cursorVisible: false })).toBe("hidden");
  });

  it("lets the latch outrank every other signal", () => {
    expect(
      resolvePresence({ ...active, cursorVisible: false, busy: true, tone: "hot", idleSeconds: 999 }),
    ).toBe("hidden");
  });

  it("parks when the platform cannot report idle time", () => {
    expect(resolvePresence({ ...active, idleSeconds: null })).toBe("parked");
  });

  it("parks on unknown idle even when every other signal says the user is away", () => {
    // Unknown is not idle: `undefined` reads as "no reading yet" on every launch, and a
    // platform with no idle implementation must not roam the pet around a working user.
    expect(
      resolvePresence({
        cursorVisible: true, mode: "docked", busy: false, tone: "ok",
        reducedMotion: false, idleSeconds: null, explicitRequestMsAgo: null,
      }),
    ).toBe("parked");
  });

  it("parks in following and pinned instead of stepping aside", () => {
    expect(resolvePresence({ ...active, mode: "following" })).toBe("parked");
    expect(resolvePresence({ ...active, mode: "pinned" })).toBe("parked");
  });

  it("parks while the assistant is acting, thinking or asking", () => {
    expect(resolvePresence({ ...active, busy: true })).toBe("parked");
  });

  it("parks under reduced motion", () => {
    expect(resolvePresence({ ...active, reducedMotion: true })).toBe("parked");
  });

  it("halts where it stands on a hot machine", () => {
    expect(resolvePresence({ ...active, tone: "hot" })).toBe("halted");
  });

  it("lets busy outrank hot", () => {
    expect(resolvePresence({ ...active, tone: "hot", busy: true })).toBe("parked");
  });

  it("parks on a fresh explicit gesture", () => {
    expect(resolvePresence({ ...active, explicitRequestMsAgo: 0 })).toBe("parked");
  });

  it("does not let a fresh gesture outrank the latch", () => {
    expect(resolvePresence({ ...active, cursorVisible: false, explicitRequestMsAgo: 0 })).toBe(
      "hidden",
    );
  });

  it("ignores a stale gesture", () => {
    expect(
      resolvePresence({ ...active, explicitRequestMsAgo: EXPLICIT_HOLD_S * 1000 + 1 }),
    ).toBe("aside");
  });

  it("treats the away threshold as exclusive", () => {
    expect(resolvePresence({ ...active, idleSeconds: AWAY_AFTER_S - 0.001 })).toBe("aside");
    expect(resolvePresence({ ...active, idleSeconds: AWAY_AFTER_S })).toBe("roaming");
  });

  it("roams only when the user is away and nothing else applies", () => {
    expect(resolvePresence({ ...active, idleSeconds: AWAY_AFTER_S + 1 })).toBe("roaming");
  });
});

describe("freezesLegOnLeave", () => {
  // One case per row of §4's table, in the table's order. The baseline is row 8 (`aside`), so
  // each case below varies exactly one field of it — except the three precedence cases, and the
  // last two, which carry what a single-row case of this shape cannot (a guard the rows below
  // also answer, and the invariant between this table's two walks).

  it("does not cancel for the latch: the exit run is that row's own gesture (§6.1)", () => {
    expect(freezesLegOnLeave({ ...active, cursorVisible: false })).toBe(false);
  });

  it("does not cancel on an unreadable idle time, which takes the pet home at its own speed", () => {
    expect(freezesLegOnLeave({ ...active, idleSeconds: null })).toBe(false);
  });

  it("cancels when following or pinned takes the target over (§4.4)", () => {
    // The pointer replaces the wander target, so the new leg has to start from where the pet
    // actually is — which is what the cancel's re-anchor is for.
    expect(freezesLegOnLeave({ ...active, mode: "following" })).toBe(true);
    expect(freezesLegOnLeave({ ...active, mode: "pinned" })).toBe(true);
  });

  it("cancels while the assistant is busy, so the pose and the motion agree (§4.4)", () => {
    expect(freezesLegOnLeave({ ...active, busy: true })).toBe(true);
  });

  it("does not cancel under reduced motion, where no leg can be in flight (§7.4)", () => {
    expect(freezesLegOnLeave({ ...active, reducedMotion: true })).toBe(false);
  });

  it("cancels on a hot machine, which stops where it stands and slumps (§4.3)", () => {
    expect(freezesLegOnLeave({ ...active, tone: "hot" })).toBe(true);
  });

  it("does not cancel for a fresh explicit gesture, which walks the pet home (§7.5)", () => {
    expect(freezesLegOnLeave({ ...active, explicitRequestMsAgo: 0 })).toBe(false);
  });

  it("does not cancel for the away rule: the exit run owns that leg too (§6.1)", () => {
    expect(freezesLegOnLeave({ ...active, idleSeconds: AWAY_AFTER_S - 0.001 })).toBe(false);
  });

  it("does not cancel while roaming, because nothing is leaving", () => {
    expect(freezesLegOnLeave({ ...active, idleSeconds: AWAY_AFTER_S + 1 })).toBe(false);
  });

  it("reads §4 as precedence: busy's parked row outranks the hold's", () => {
    // Both rows match and both are `parked`; the table is ordered, not a list of alternatives.
    expect(freezesLegOnLeave({ ...active, busy: true, explicitRequestMsAgo: 0 })).toBe(true);
  });

  it("reads §4 as precedence: following outranks hot", () => {
    expect(freezesLegOnLeave({ ...active, mode: "following", tone: "hot" })).toBe(true);
  });

  it("reads §4 as precedence: reduced motion outranks hot, and is answered first", () => {
    // The case that tells "first match wins" from "any matching row cancels": row 5 sits above
    // row 6, and a reduced-motion pet never walks, so there is no leg for the hot row to end.
    expect(freezesLegOnLeave({ ...active, reducedMotion: true, tone: "hot" })).toBe(false);
  });

  it("pins the two guards whose own row case the rows below would answer anyway", () => {
    // Rows 1 and 2 answer `false`, so their single-field cases above cannot see the guards: delete
    // `!cursorVisible` and the latch still falls through to row 3's `docked` (false), delete the
    // null-idle guard and it still reaches rows 8 and 9 (false). Each guard is observable only on
    // an input whose *later* rows disagree with it, which is the point of these three.
    expect(freezesLegOnLeave({ ...active, cursorVisible: false, mode: "following" })).toBe(false);
    expect(freezesLegOnLeave({ ...active, idleSeconds: null, busy: true })).toBe(false);
    expect(freezesLegOnLeave({ ...active, idleSeconds: null, tone: "hot" })).toBe(false);
  });

  it("never ends a leg for an input the policy still calls roaming", () => {
    // The invariant between the two walks. `resolvePresence` answers a presence and this answers a
    // transition, so they are deliberately two functions — and the only relationship between them
    // that any edit must keep is this one: a leg is ended by an *arrival*, never by the state that
    // is not an arrival. Both are pure over the same seven fields, so the invariant is checked
    // over the whole field space rather than over examples: every combination the two can be
    // handed, including the ones no single-row case reaches.
    const inputs: PresenceInput[] = [];
    for (const cursorVisible of [true, false])
      for (const idleSeconds of [null, AWAY_AFTER_S - 1, AWAY_AFTER_S + 1])
        for (const mode of ["docked", "following", "pinned"] as const)
          for (const busy of [false, true])
            for (const tone of ["ok", "hot"] as const)
              for (const reducedMotion of [false, true])
                for (const explicitRequestMsAgo of [null, 0, EXPLICIT_HOLD_S * 1000 + 1])
                  inputs.push({
                    cursorVisible, idleSeconds, mode, busy, tone, reducedMotion, explicitRequestMsAgo,
                  });

    // The table has to be worth walking: 2 × 3 × 3 × 2 × 2 × 2 × 3 = 432 inputs, holding both
    // answers. A typo in a range would otherwise turn the assertion below into a check of nothing.
    expect(inputs.length).toBe(432);
    expect(inputs.some((input) => freezesLegOnLeave(input))).toBe(true);
    expect(inputs.some((input) => !freezesLegOnLeave(input))).toBe(true);

    // The offenders rather than a bare loop, so a failure prints the input that broke the pair.
    expect(
      inputs.filter((input) => freezesLegOnLeave(input) && resolvePresence(input) === "roaming"),
    ).toEqual([]);
  });
});

describe("exitSide", () => {
  it("leaves by the left below the split", () => {
    expect(exitSide(EDGE_SPLIT_X - 1)).toBe("left");
    expect(exitSide(0)).toBe("left");
  });

  it("leaves by the right at and past the split", () => {
    expect(exitSide(EDGE_SPLIT_X)).toBe("right");
    expect(exitSide(GRID_MAX)).toBe("right");
  });
});

describe("safeBoxX", () => {
  it("insets the box by the pet's half width", () => {
    expect(safeBoxX(WINDOW.windowWidth, WINDOW.halfWidthPx)).toEqual({ min: 56.25, max: 943.75 });
  });

  it("does not invert on a window narrower than the pet", () => {
    const narrow = safeBoxX(120, 72);
    expect(narrow.min).toBeLessThanOrEqual(narrow.max);
    expect(narrow.min).toBeGreaterThanOrEqual(0);
    expect(narrow.max).toBeLessThanOrEqual(GRID_MAX);
  });
});

describe("wanderTarget", () => {
  it("lands on the box floor and the y band's floor at random 0", () => {
    expect(wanderTarget(HOME_POINT, { ...WINDOW, random: () => 0 })).toEqual({
      x: box.min,
      y: WANDER_Y.min,
    });
  });

  it("lands on the box ceiling and the y band's ceiling at random 1", () => {
    expect(wanderTarget(HOME_POINT, { ...WINDOW, random: () => 1 })).toEqual({
      x: box.max,
      y: WANDER_Y.max,
    });
  });

  it("keeps every target's height inside WANDER_Y", () => {
    for (const value of [0, 0.13, 0.5, 0.77, 1]) {
      const target = wanderTarget(at(500, 500), { ...WINDOW, random: () => value });
      expect(target.y).toBeGreaterThanOrEqual(WANDER_Y.min);
      expect(target.y).toBeLessThanOrEqual(WANDER_Y.max);
    }
  });

  it("resamples exactly once when the target is too close to read as roaming", () => {
    // The first draw *is* the pet's position — 0.5 on both axes names the box's centre and
    // the y band's midpoint — so the hop it proposes is zero-length and must be re-drawn.
    // The stub runs out after the resample's own two draws, so a second resample fails the
    // case rather than passing unnoticed.
    const from = at(500, 640);
    const target = wanderTarget(from, { ...WINDOW, random: draws(0.5, 0.5, 0, 0) });
    expect(target).toEqual({ x: box.min, y: WANDER_Y.min });
    expect(Math.hypot(target.x - from.x, target.y - from.y)).toBeGreaterThanOrEqual(MIN_LEG_GRID);
  });

  it("accepts the resample's own short hop rather than looping", () => {
    const from = at(500, 640);
    const target = wanderTarget(from, { ...WINDOW, random: draws(0.5, 0.5, 0.5, 0.5) });
    expect(target).toEqual(from);
    expect(Math.hypot(target.x - from.x, target.y - from.y)).toBeLessThan(MIN_LEG_GRID);
  });
});

describe("exitPoint", () => {
  it("clears the left edge by the pet's half width plus slack", () => {
    const point = exitPoint("left", HOME_POINT, WINDOW);
    const clearance = ((WINDOW.halfWidthPx + EXIT_SLACK_PX) / WINDOW.windowWidth) * GRID_MAX;
    expect(point.x).toBeLessThanOrEqual(-clearance);
    expect(point.x).toBeLessThan(0);
  });

  it("is symmetric on the right", () => {
    const point = exitPoint("right", HOME_POINT, WINDOW);
    const clearance = ((WINDOW.halfWidthPx + EXIT_SLACK_PX) / WINDOW.windowWidth) * GRID_MAX;
    expect(point.x).toBeGreaterThanOrEqual(GRID_MAX + clearance);
    expect(point.x).toBeGreaterThan(GRID_MAX);
  });

  it("carries the pet's height through untouched", () => {
    const from = at(500, 812);
    expect(exitPoint("left", from, WINDOW).y).toBe(812);
    expect(exitPoint("right", from, WINDOW).y).toBe(812);
  });
});

describe("legDurationMs", () => {
  it("walks a leg of PET_SPEED_PX_PER_S pixels in one second, on any window width", () => {
    for (const windowWidth of [640, 1280, 1920]) {
      const gridDistance = (PET_SPEED_PX_PER_S / windowWidth) * GRID_MAX;
      expect(legDurationMs(at(100, 500), at(100 + gridDistance, 500), windowWidth)).toBeCloseTo(
        1000,
        6,
      );
    }
  });

  it("takes longer over a longer leg", () => {
    expect(legDurationMs(at(200, 500), at(800, 500), 1280)).toBeGreaterThan(
      legDurationMs(at(200, 500), at(400, 500), 1280),
    );
  });

  it("floors a zero-length leg", () => {
    expect(legDurationMs(at(400, 500), at(400, 500), 1280)).toBe(MIN_LEG_MS);
  });

  it("ceilings a full-width leg", () => {
    expect(legDurationMs(at(0, 500), at(GRID_MAX, 500), 4000)).toBe(MAX_LEG_MS);
  });

  it("floors a two-grid-unit leg, and stays finite", () => {
    const duration = legDurationMs(at(500, 500), at(502, 500), 1280);
    expect(duration).toBe(MIN_LEG_MS);
    expect(Number.isFinite(duration)).toBe(true);
  });
});

describe("facingFor", () => {
  it("flips on a reversal", () => {
    expect(facingFor(at(800, 500), at(200, 500), false)).toBe(true);
    expect(facingFor(at(200, 500), at(800, 500), true)).toBe(false);
  });

  it("holds the previous facing inside the dead band", () => {
    expect(facingFor(at(800, 500), at(803, 500), true)).toBe(true);
    // Exactly at the epsilon still holds: the band is a jitter guard, not a direction.
    expect(facingFor(at(800, 500), at(800 - TRAVEL_EPSILON, 500), false)).toBe(false);
  });

  it("flips just past the dead band", () => {
    expect(facingFor(at(500, 500), at(500 + TRAVEL_EPSILON + 1, 500), true)).toBe(false);
  });

  it("ignores a leg that only changes height", () => {
    expect(facingFor(at(800, 500), at(800, 900), true)).toBe(true);
  });
});

describe("resolvePanelSide", () => {
  it("puts the panel on the left of a settled pet past the threshold", () => {
    expect(resolvePanelSide(700, false, false)).toBe(true);
  });

  it("keeps the panel on the right of a settled pet before the threshold", () => {
    expect(resolvePanelSide(200, false, true)).toBe(false);
  });

  it("holds its decision while a leg is in flight", () => {
    expect(resolvePanelSide(200, true, true)).toBe(true);
    expect(resolvePanelSide(900, true, false)).toBe(false);
  });

  it("flips exactly at PANEL_FLIP_X", () => {
    expect(resolvePanelSide(PANEL_FLIP_X, false, true)).toBe(false);
    expect(resolvePanelSide(PANEL_FLIP_X + 1, false, false)).toBe(true);
  });
});
