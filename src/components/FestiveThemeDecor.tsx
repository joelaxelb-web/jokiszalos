import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Moon,
  Palette,
  Snowflake,
  Sparkles,
  X,
} from 'lucide-react';
import {
  findActiveEventForDateKey,
  formatIndonesianDateKey,
  formatMultiCalendarToday,
  getEventsTouchingCalendarMonth,
  getOfficialHolidaysForYear,
  type HolidayDesignPreference,
  type HolidayEventThemeId,
  type HolidayThemeId,
  type ScheduledHolidayResolution,
} from '../utils/festiveTheme';

interface AmbientParticle {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
  opacity: number;
  isStar?: boolean;
}

const AMBIENT_PARTICLES: AmbientParticle[] = Array.from({ length: 24 }, (_, idx) => {
  const seed = (idx * 37 + 13) % 100;
  return {
    id: idx,
    leftPct: ((idx * 4.3 + (seed % 7)) % 97) + 1.5,
    sizePx: 4 + (idx % 4) * 2.2,
    durationSec: 11 + (idx % 6) * 2.3,
    delaySec: -((idx * 1.7) % 14),
    driftPx: (idx % 2 === 0 ? 1 : -1) * (14 + (idx % 5) * 6),
    opacity: 0.28 + (idx % 5) * 0.11,
    isStar: idx % 3 === 0,
  };
});

function createSeededRng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

function buildRidgePath(seed: number, base: number, amp: number, rough: number): string {
  const r = createSeededRng(seed);
  let p = [base + (r() - 0.5) * amp, base + (r() - 0.5) * amp];
  let d = amp;
  for (let k = 0; k < 6; k++) {
    const q: number[] = [];
    for (let i = 0; i < p.length - 1; i++) {
      q.push(p[i], (p[i] + p[i + 1]) / 2 + (r() - 0.5) * d);
    }
    q.push(p[p.length - 1]);
    p = q;
    d *= rough;
  }
  const n = p.length - 1;
  return p
    .map((y, i) => `${i ? 'L' : 'M'}${((i * 1600) / n).toFixed(0)},${y.toFixed(0)}`)
    .join('');
}

function buildPinePath(x: number, baseY: number, height: number, width: number): string {
  const k = 7;
  const rightPts: string[] = [];
  const leftPts: string[] = [];
  for (let i = 1; i <= k; i++) {
    const y = (baseY - height + (height * i) / k).toFixed(0);
    const o = ((width / 2) * i) / k;
    rightPts.push(`${(x + o).toFixed(0)},${y}`, `${(x + o * 0.5).toFixed(0)},${y}`);
    leftPts.unshift(`${(x - o * 0.5).toFixed(0)},${y}`, `${(x - o).toFixed(0)},${y}`);
  }
  return `M${x},${baseY - height}L${rightPts.join('L')}L${leftPts.join('L')}Z`;
}

interface MoonlitCloudData {
  id: string;
  cx: number;
  cy: number;
  s: number;
  circles: Array<[number, number, number]>;
}

function generateMoonlitCloud(
  id: string,
  seed: number,
  cx: number,
  cy: number,
  s: number
): MoonlitCloudData {
  const r = createSeededRng(seed);
  const n = 5 + ((r() * 2) | 0);
  const circles: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1) - 0.5;
    const rad = s * (28 + r() * 16 - Math.abs(t) * 30);
    circles.push([cx + t * s * 170, cy - rad * 0.55, rad]);
  }
  return { id, cx, cy, s, circles };
}

const MOONLIT_SCENE_DATA = (() => {
  const starRng = createSeededRng(4201);
  const dotStars = Array.from({ length: 70 }, (_, idx) => ({
    id: idx,
    cx: (starRng() * 1600) | 0,
    cy: (starRng() * 430) | 0,
    r: Number((0.8 + starRng() * 1.2).toFixed(1)),
    delay: `${(starRng() * 5).toFixed(1)}s`,
  }));
  const crossStars = Array.from({ length: 14 }, (_, idx) => ({
    id: idx,
    x: (starRng() * 1600) | 0,
    y: (starRng() * 430) | 0,
    k: (5 + starRng() * 5) | 0,
    delay: `${(starRng() * 5).toFixed(1)}s`,
  }));

  const ripRng = createSeededRng(9);
  const ripples = Array.from({ length: 26 }, (_, idx) => {
    const x = ripRng() * 1500 + 50;
    const y = 740 + ripRng() * 150;
    const w = 30 + ripRng() * 60;
    return {
      id: idx,
      d: `M${x.toFixed(0)},${y.toFixed(0)}q${(w / 4).toFixed(1)},-5 ${(w / 2).toFixed(1)},0t${(w / 2).toFixed(1)},0`,
      delay: `-${(ripRng() * 5).toFixed(1)}s`,
    };
  });

  const reflections = Array.from({ length: 8 }, (_, i) => {
    const w = 130 - i * 11;
    return {
      id: i,
      x: 980 - w / 2,
      y: 732 + i * 20,
      w,
      delay: `-${(i * 0.6).toFixed(1)}s`,
    };
  });

  const clouds = [
    generateMoonlitCloud('qv-mn-c1', 1 * 17 + 3, 240, 260, 1.3),
    generateMoonlitCloud('qv-mn-c2', 2 * 17 + 3, 700, 175, 1),
    generateMoonlitCloud('qv-mn-c3', 3 * 17 + 3, 1250, 340, 1.5),
    generateMoonlitCloud('qv-mn-c4', 4 * 17 + 3, 1470, 175, 1.1),
    generateMoonlitCloud('qv-mn-c5', 5 * 17 + 3, 520, 400, 1.6),
  ];

  const mountFar = `${buildRidgePath(11, 520, 140, 0.52)}L1600,920L0,920Z`;
  const mountMid = `${buildRidgePath(23, 600, 120, 0.52)}L1600,920L0,920Z`;
  const mountNear = `${buildRidgePath(37, 680, 90, 0.52)}L1600,920L0,920Z`;

  const leftPines: Array<[number, number, number]> = [
    [-10, 880, 430],
    [40, 900, 520],
    [130, 880, 400],
    [220, 850, 310],
    [290, 830, 230],
  ];
  const rightPines: Array<[number, number, number]> = [
    [1570, 900, 500],
    [1480, 880, 400],
    [1390, 850, 320],
    [1320, 825, 240],
  ];

  const leftPinesPath = leftPines.map(([x, b, h]) => buildPinePath(x, b, h, h * 0.42)).join('');
  const rightPinesPath = rightPines.map(([x, b, h]) => buildPinePath(x, b, h, h * 0.42)).join('');
  const rightPineShadows = rightPines.map(([x, b], idx) => ({
    id: idx,
    d: `M${x - 8},${b}L${x - 330},${b + 70}L${x - 300},${b + 64}L${x + 8},${b}Z`,
  }));

  const flyRng = createSeededRng(7712);
  const fireflies = Array.from({ length: 22 }, (_, idx) => {
    const size = Number((3 + flyRng() * 3).toFixed(1));
    return {
      id: idx,
      left: `${(2 + flyRng() * 96).toFixed(2)}%`,
      top: `${(55 + flyRng() * 40).toFixed(2)}%`,
      sizePx: size,
      duration: `${(9 + flyRng() * 11).toFixed(2)}s`,
      delay: `-${(flyRng() * 15).toFixed(2)}s`,
    };
  });

  return {
    dotStars,
    crossStars,
    ripples,
    reflections,
    clouds,
    mountFar,
    mountMid,
    mountNear,
    leftPinesPath,
    rightPinesPath,
    rightPineShadows,
    fireflies,
  };
})();

export const MoonlitNightBackdrop: React.FC<{ ambientEnabled: boolean }> = React.memo(
  ({ ambientEnabled }) => {
    return (
      <>
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#9b9cc9]"
        >
          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 1600 900"
            preserveAspectRatio="xMidYMid slice"
          >
            <defs>
              <filter id="qv-mn-wob" x="-2%" y="-2%" width="104%" height="104%">
                <feTurbulence type="fractalNoise" baseFrequency=".04" numOctaves={2} seed={3} />
                <feDisplacementMap in="SourceGraphic" scale={3.5} />
              </filter>
              <filter id="qv-mn-wash" x="-10%" y="-10%" width="120%" height="120%">
                <feTurbulence type="fractalNoise" baseFrequency=".012" numOctaves={3} seed={7} />
                <feDisplacementMap in="SourceGraphic" scale={40} />
                <feGaussianBlur stdDeviation={3} />
              </filter>
              <linearGradient id="qv-mn-gN" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#5a6596" />
                <stop offset=".42" stopColor="#9b9cc9" />
                <stop offset=".75" stopColor="#d0c7df" />
                <stop offset="1" stopColor="#f0e0e2" />
              </linearGradient>
              <radialGradient id="qv-mn-mgl">
                <stop offset="0" stopColor="#fff8dc" stopOpacity=".85" />
                <stop offset=".35" stopColor="#e8e0ff" stopOpacity=".3" />
                <stop offset="1" stopColor="#e8e0ff" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="qv-mn-lkN" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#a9b1db" />
                <stop offset="1" stopColor="#7a84b8" />
              </linearGradient>
              <clipPath id="qv-mn-mcl">
                <circle cx="980" cy="230" r="115" />
              </clipPath>
              {MOONLIT_SCENE_DATA.clouds.map((c) => (
                <React.Fragment key={c.id}>
                  <clipPath id={`${c.id}-u`}>
                    {c.circles.map(([cx, cy, r], idx) => (
                      <circle key={idx} cx={cx.toFixed(0)} cy={cy.toFixed(0)} r={r.toFixed(0)} />
                    ))}
                  </clipPath>
                  <clipPath id={`${c.id}-f`}>
                    <rect
                      x={c.cx - c.s * 140}
                      y={c.cy - c.s * 130}
                      width={c.s * 280}
                      height={c.s * 132}
                    />
                  </clipPath>
                </React.Fragment>
              ))}
            </defs>

            <g filter="url(#qv-mn-wob)">
              <rect x="-20" y="-20" width="1640" height="940" fill="url(#qv-mn-gN)" />

              {/* Sky watercolor blotches */}
              <g filter="url(#qv-mn-wash)" opacity={0.55}>
                <ellipse cx="400" cy="200" rx="420" ry="110" fill="#cdc7ee" />
                <ellipse cx="1250" cy="380" rx="520" ry="100" fill="#e9d9e8" />
                <ellipse cx="700" cy="540" rx="620" ry="80" fill="#f3e5e7" />
              </g>

              {/* Twinkling Stars */}
              {MOONLIT_SCENE_DATA.dotStars.map((st) => (
                <circle
                  key={`ds-${st.id}`}
                  className="qv-moon-tw"
                  cx={st.cx}
                  cy={st.cy}
                  r={st.r}
                  fill="#fffbe8"
                  style={{ animationDelay: st.delay }}
                />
              ))}
              {MOONLIT_SCENE_DATA.crossStars.map((st) => (
                <path
                  key={`cs-${st.id}`}
                  className="qv-moon-tw"
                  d={`M${st.x},${st.y - st.k}V${st.y + st.k}M${st.x - st.k},${st.y}H${st.x + st.k}`}
                  stroke="#fffbe8"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  style={{ animationDelay: st.delay }}
                />
              ))}

              {/* Moon Glow, Orbital Rings & Moon */}
              <circle cx="980" cy="230" r="400" fill="url(#qv-mn-mgl)" />
              <circle
                cx="980"
                cy="230"
                r="150"
                fill="none"
                stroke="#fff"
                strokeOpacity=".45"
                strokeWidth="1.5"
                strokeDasharray="46 10 12 10"
              />
              <circle
                cx="980"
                cy="230"
                r="182"
                fill="none"
                stroke="#fff"
                strokeOpacity=".3"
                strokeWidth="1.5"
                strokeDasharray="20 14"
              />
              <circle cx="980" cy="230" r="115" fill="#dfd5ba" stroke="#8a86a8" strokeWidth="2.5" />
              <g clipPath="url(#qv-mn-mcl)">
                <circle cx="964" cy="214" r="108" fill="#faf5e4" />
                <g fill="#ece3c6">
                  <circle cx="940" cy="190" r="24" />
                  <circle cx="1010" cy="176" r="14" />
                  <circle cx="1000" cy="250" r="28" />
                  <circle cx="930" cy="268" r="13" />
                </g>
              </g>

              {/* Drifting Clouds */}
              <g className="qv-moon-dr">
                {MOONLIT_SCENE_DATA.clouds.map((c) => (
                  <g key={c.id}>
                    <g clipPath={`url(#${c.id}-f)`}>
                      <g fill="#6e73a2" stroke="#6e73a2" strokeWidth="3.5">
                        {c.circles.map(([cx, cy, r], idx) => (
                          <circle key={idx} cx={cx.toFixed(0)} cy={cy.toFixed(0)} r={r.toFixed(0)} />
                        ))}
                      </g>
                      <g fill="#aeaed4">
                        {c.circles.map(([cx, cy, r], idx) => (
                          <circle key={idx} cx={cx.toFixed(0)} cy={cy.toFixed(0)} r={r.toFixed(0)} />
                        ))}
                      </g>
                      <g clipPath={`url(#${c.id}-u)`} fill="#f1ecf7">
                        {c.circles.map(([cx, cy, r], idx) => (
                          <circle
                            key={idx}
                            cx={(cx - c.s * 6).toFixed(0)}
                            cy={(cy - c.s * 8).toFixed(0)}
                            r={(r * 0.95).toFixed(0)}
                          />
                        ))}
                      </g>
                    </g>
                    <path
                      d={`M${c.cx - c.s * 110},${c.cy + c.s * 2}H${c.cx + c.s * 110}`}
                      stroke="#6e73a2"
                      strokeWidth="2"
                      opacity={0.7}
                    />
                  </g>
                ))}
              </g>

              {/* Layered Mountains + Mist */}
              <path
                d={MOONLIT_SCENE_DATA.mountFar}
                fill="#8e95c6"
                stroke="#5f68a0"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              <g filter="url(#qv-mn-wash)" opacity={0.6}>
                <ellipse cx="400" cy="570" rx="520" ry="40" fill="#e2dcf0" />
                <ellipse cx="1200" cy="580" rx="500" ry="40" fill="#e2dcf0" />
              </g>
              <path
                d={MOONLIT_SCENE_DATA.mountMid}
                fill="#6a73ae"
                stroke="#4a5490"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              <g filter="url(#qv-mn-wash)" opacity={0.55}>
                <ellipse cx="800" cy="650" rx="640" ry="36" fill="#d2cde9" />
              </g>
              <path
                d={MOONLIT_SCENE_DATA.mountNear}
                fill="#4a5590"
                stroke="#343e78"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />

              {/* Lake, Moon Reflections & Water Ripples */}
              <rect x="-20" y="720" width="1640" height="200" fill="url(#qv-mn-lkN)" />
              <path d="M-20,720H1620" stroke="#e8eaff" strokeWidth="2.5" opacity={0.7} />

              {MOONLIT_SCENE_DATA.reflections.map((rf) => (
                <rect
                  key={`rf-${rf.id}`}
                  className="qv-moon-rp"
                  x={rf.x}
                  y={rf.y}
                  width={rf.w}
                  height="5"
                  rx="2.5"
                  fill="#fbf3d2"
                  opacity={0.7}
                  style={{ animationDelay: rf.delay }}
                />
              ))}
              {MOONLIT_SCENE_DATA.ripples.map((rp) => (
                <path
                  key={`rp-${rp.id}`}
                  className="qv-moon-rp"
                  d={rp.d}
                  fill="none"
                  stroke="#e8eaff"
                  strokeWidth="2"
                  strokeLinecap="round"
                  style={{ animationDelay: rp.delay }}
                />
              ))}
              {MOONLIT_SCENE_DATA.rightPineShadows.map((sh) => (
                <path key={`sh-${sh.id}`} d={sh.d} fill="#232d64" opacity={0.3} />
              ))}

              {/* Foregrounds & Pine Silhouettes */}
              <path
                d="M-20,690C120,700 270,735 345,790C385,822 380,865 330,920L-20,920Z"
                fill="#4b6c74"
                stroke="#2d4a55"
                strokeWidth="2.5"
              />
              <path
                d="M1620,680C1480,690 1330,730 1255,790C1215,822 1220,865 1270,920L1620,920Z"
                fill="#4b6c74"
                stroke="#2d4a55"
                strokeWidth="2.5"
              />
              <path
                d={MOONLIT_SCENE_DATA.leftPinesPath}
                fill="#3f6468"
                stroke="#243e48"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              <path
                d={MOONLIT_SCENE_DATA.rightPinesPath}
                fill="#3f6468"
                stroke="#243e48"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            </g>
          </svg>

          {/* Floating Fireflies */}
          {ambientEnabled && (
            <div className="qv-moon-fly absolute inset-0">
              {MOONLIT_SCENE_DATA.fireflies.map((fl) => (
                <i
                  key={fl.id}
                  style={{
                    left: fl.left,
                    top: fl.top,
                    width: `${fl.sizePx}px`,
                    height: `${fl.sizePx}px`,
                    animationDuration: fl.duration,
                    animationDelay: fl.delay,
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Illustrated Edge Frame & Watercolor Paper Texture (non-blocking) */}
        <div aria-hidden="true" className="qv-moon-frame qv-moon-frame-l z-[1]" />
        <div aria-hidden="true" className="qv-moon-frame qv-moon-frame-r z-[1]" />
        <div aria-hidden="true" className="qv-moon-frame qv-moon-frame-t z-[1]" />
        <div aria-hidden="true" className="qv-moon-paper z-[2]" />
      </>
    );
  }
);
MoonlitNightBackdrop.displayName = 'MoonlitNightBackdrop';

export const FestiveAmbientBackdrop: React.FC<{
  theme: HolidayThemeId;
  ambientEnabled: boolean;
}> = React.memo(({ theme, ambientEnabled }) => {
  if (theme === 'default') return null;
  if (theme === 'moonlit_night') {
    return (
      <>
        <MoonlitNightBackdrop ambientEnabled={ambientEnabled} />
        {ambientEnabled && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
          >
            {AMBIENT_PARTICLES.map((p) => (
              <span
                key={`mn-fg-${p.id}`}
                className="qv-moon-mote"
                style={
                  {
                    left: `${p.leftPct}%`,
                    top: `${14 + ((p.id * 19) % 76)}%`,
                    width: `${p.isStar ? p.sizePx + 4 : Math.max(4, p.sizePx - 1)}px`,
                    height: `${p.isStar ? p.sizePx + 4 : Math.max(4, p.sizePx - 1)}px`,
                    opacity: p.opacity * 0.85,
                    '--qv-fall-dur': `${Math.max(8, p.durationSec * 0.85)}s`,
                    '--qv-fall-delay': `${p.delaySec}s`,
                    '--qv-fall-drift': `${p.driftPx}px`,
                  } as React.CSSProperties
                }
              >
                {p.isStar ? (
                  <svg viewBox="0 0 24 24" className="h-full w-full text-amber-100/85" fill="currentColor">
                    <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2z" />
                  </svg>
                ) : (
                  <span
                    className={`block h-full w-full rounded-full ${
                      p.id % 2 === 0
                        ? 'bg-[#FFF6C8] shadow-[0_0_10px_3px_rgba(255,240,170,0.65)]'
                        : 'bg-indigo-200 shadow-[0_0_8px_2px_rgba(199,210,254,0.6)]'
                    }`}
                  />
                )}
              </span>
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-500"
        style={
          theme === 'natal'
            ? {
                background:
                  'radial-gradient(52% 42% at 8% 12%, rgba(22, 101, 52, 0.22) 0%, transparent 72%), radial-gradient(48% 38% at 92% 16%, rgba(185, 28, 28, 0.18) 0%, transparent 72%), radial-gradient(60% 45% at 50% 100%, rgba(251, 191, 36, 0.07) 0%, transparent 75%)',
              }
            : theme === 'tahun_baru'
            ? {
                background:
                  'radial-gradient(50% 40% at 15% 10%, rgba(245, 158, 11, 0.16) 0%, transparent 70%), radial-gradient(50% 45% at 88% 18%, rgba(56, 189, 248, 0.16) 0%, transparent 72%)',
              }
            : theme === 'imlek'
            ? {
                background:
                  'radial-gradient(54% 44% at 12% 10%, rgba(220, 38, 38, 0.22) 0%, transparent 72%), radial-gradient(48% 40% at 88% 18%, rgba(250, 204, 21, 0.14) 0%, transparent 70%)',
              }
            : {
                background:
                  'radial-gradient(55% 44% at 12% 10%, rgba(16, 185, 129, 0.20) 0%, transparent 72%), radial-gradient(46% 38% at 88% 16%, rgba(234, 179, 8, 0.14) 0%, transparent 70%)',
              }
        }
      />

      {ambientEnabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
        >
          {AMBIENT_PARTICLES.map((p) => {
            if (theme === 'natal') {
              return (
                <span
                  key={p.id}
                  className="qv-snow-particle"
                  style={
                    {
                      left: `${p.leftPct}%`,
                      width: `${p.sizePx}px`,
                      height: `${p.sizePx}px`,
                      opacity: p.opacity,
                      '--qv-fall-dur': `${p.durationSec}s`,
                      '--qv-fall-delay': `${p.delaySec}s`,
                      '--qv-fall-drift': `${p.driftPx}px`,
                    } as React.CSSProperties
                  }
                >
                  {p.isStar ? (
                    <svg viewBox="0 0 24 24" className="h-full w-full text-sky-100/90" fill="none">
                      <path
                        d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                      />
                    </svg>
                  ) : (
                    <span className="block h-full w-full rounded-full bg-white shadow-[0_0_6px_rgba(224,242,254,0.85)]" />
                  )}
                </span>
              );
            }

            if (theme === 'tahun_baru') {
              return (
                <span
                  key={p.id}
                  className="qv-sparkle-particle"
                  style={
                    {
                      left: `${p.leftPct}%`,
                      width: `${p.sizePx + 2}px`,
                      height: `${p.sizePx + 2}px`,
                      opacity: p.opacity * 0.9,
                      '--qv-fall-dur': `${p.durationSec * 0.95}s`,
                      '--qv-fall-delay': `${p.delaySec}s`,
                      '--qv-fall-drift': `${p.driftPx * 0.7}px`,
                    } as React.CSSProperties
                  }
                >
                  <svg
                    viewBox="0 0 24 24"
                    className={`h-full w-full ${p.id % 2 === 0 ? 'text-amber-300' : 'text-sky-300'}`}
                    fill="currentColor"
                  >
                    <path d="M12 2l2.1 6.4L20.5 10l-6.4 1.6L12 18l-2.1-6.4L3.5 10l6.4-1.6L12 2z" />
                  </svg>
                </span>
              );
            }

            if (theme === 'imlek') {
              return (
                <span
                  key={p.id}
                  className="qv-sparkle-particle"
                  style={
                    {
                      left: `${p.leftPct}%`,
                      width: `${Math.max(4, p.sizePx - 1)}px`,
                      height: `${Math.max(4, p.sizePx - 1)}px`,
                      opacity: p.opacity * 0.85,
                      '--qv-fall-dur': `${p.durationSec}s`,
                      '--qv-fall-delay': `${p.delaySec}s`,
                      '--qv-fall-drift': `${p.driftPx * 0.6}px`,
                    } as React.CSSProperties
                  }
                >
                  <span
                    className={`block h-full w-full rounded-full ${
                      p.id % 2 === 0
                        ? 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.75)]'
                        : 'bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.7)]'
                    }`}
                  />
                </span>
              );
            }

            return (
              <span
                key={p.id}
                className="qv-sparkle-particle"
                style={
                  {
                    left: `${p.leftPct}%`,
                    width: `${p.sizePx + 1}px`,
                    height: `${p.sizePx + 1}px`,
                    opacity: p.opacity * 0.85,
                    '--qv-fall-dur': `${p.durationSec * 1.05}s`,
                    '--qv-fall-delay': `${p.delaySec}s`,
                    '--qv-fall-drift': `${p.driftPx * 0.65}px`,
                  } as React.CSSProperties
                }
              >
                <svg
                  viewBox="0 0 24 24"
                  className={`h-full w-full ${p.id % 2 === 0 ? 'text-amber-300' : 'text-emerald-300'}`}
                  fill="currentColor"
                >
                  <path d="M12 2l2.2 6.8h7.1l-5.7 4.2 2.2 6.8L12 15.6l-5.8 4.2 2.2-6.8-5.7-4.2h7.1L12 2z" />
                </svg>
              </span>
            );
          })}
        </div>
      )}
    </>
  );
});
FestiveAmbientBackdrop.displayName = 'FestiveAmbientBackdrop';

export const FestiveHeroDecor: React.FC<{ theme: HolidayThemeId }> = React.memo(({ theme }) => {
  if (theme === 'default') return null;

  if (theme === 'moonlit_night') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Top Hanging Twilight Canopy, Swaying Moon/Star Charms & Constellation Fairy Lights */}
        <svg
          viewBox="0 0 1440 94"
          preserveAspectRatio="none"
          className="absolute inset-x-0 top-0 h-14 sm:h-[84px] w-full"
        >
          <defs>
            <linearGradient id="qvMoonCanopyGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#1E2552" stopOpacity="0.92" />
              <stop offset="50%" stopColor="#313B7A" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#1E2552" stopOpacity="0.92" />
            </linearGradient>
            <radialGradient id="qvMoonOrbGold" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#FFFBEB" />
              <stop offset="55%" stopColor="#FDE68A" />
              <stop offset="100%" stopColor="#D97706" />
            </radialGradient>
            <radialGradient id="qvMoonOrbLavender" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#F5F3FF" />
              <stop offset="55%" stopColor="#C4B5FD" />
              <stop offset="100%" stopColor="#6366F1" />
            </radialGradient>
            <linearGradient id="qvShootingTrail" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFFBEB" stopOpacity="0" />
              <stop offset="70%" stopColor="#E0E7FF" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#FEF08A" stopOpacity="1" />
            </linearGradient>
          </defs>

          {/* Scalloped Night Canopy */}
          <path
            d="M0,0 L1440,0 L1440,14 Q1320,34 1200,12 Q1080,36 960,12 Q840,34 720,12 Q600,36 480,12 Q360,34 240,12 Q120,36 0,14 Z"
            fill="url(#qvMoonCanopyGrad)"
            opacity="0.88"
          />
          <path
            d="M0,3 Q120,23 240,4 Q360,22 480,4 Q600,23 720,4 Q840,22 960,4 Q1080,23 1200,4 Q1320,22 1440,5"
            fill="none"
            stroke="#E0E7FF"
            strokeOpacity="0.52"
            strokeWidth="2.2"
            strokeLinecap="round"
          />

          {/* Graceful Shooting Star Streak */}
          <g className="qv-moon-shooting-star">
            <line
              x1="1080"
              y1="26"
              x2="1172"
              y2="56"
              stroke="url(#qvShootingTrail)"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="1080" cy="26" r="2.4" fill="#FFFBEB" />
          </g>

          {/* Swaying Celestial Moon, Star & Lantern Charms */}
          {[
            { x: 96, y: 42, kind: 'crescent', topY: 18 },
            { x: 240, y: 34, kind: 'orb_lav', topY: 11 },
            { x: 392, y: 44, kind: 'star', topY: 18 },
            { x: 550, y: 38, kind: 'orb_gold', topY: 15 },
            { x: 720, y: 34, kind: 'crescent', topY: 11 },
            { x: 890, y: 44, kind: 'orb_lav', topY: 18 },
            { x: 1048, y: 38, kind: 'star', topY: 15 },
            { x: 1200, y: 34, kind: 'orb_gold', topY: 11 },
            { x: 1344, y: 44, kind: 'crescent', topY: 18 },
          ].map((c, i) => (
            <g key={c.x} className="qv-bauble-sway" style={{ animationDelay: `${i * 0.45}s` }}>
              <line
                x1={c.x}
                y1={c.topY}
                x2={c.x}
                y2={c.y - 9}
                stroke="#C7D2FE"
                strokeOpacity="0.68"
                strokeWidth="1.2"
              />
              {c.kind === 'crescent' ? (
                <g transform={`translate(${c.x}, ${c.y})`}>
                  <circle cx="0" cy="0" r="12" fill="#FDE68A" opacity="0.16" />
                  <path
                    d="M2,-9 A9,9 0 1,0 8.5,5.5 A7,7 0 0,1 2,-9 Z"
                    fill="url(#qvMoonOrbGold)"
                    stroke="#FFFBEB"
                    strokeWidth="0.7"
                  />
                </g>
              ) : c.kind === 'star' ? (
                <g transform={`translate(${c.x}, ${c.y})`}>
                  <circle cx="0" cy="0" r="11" fill="#E0E7FF" opacity="0.18" />
                  <path
                    d="M0,-9 L2.4,-2.4 L9,0 L2.4,2.4 L0,9 L-2.4,2.4 L-9,0 L-2.4,-2.4 Z"
                    fill="#FFFBEB"
                    stroke="#A5B4FC"
                    strokeWidth="0.8"
                  />
                </g>
              ) : (
                <g>
                  <rect x={c.x - 2.5} y={c.y - 11.5} width="5" height="3.5" rx="1" fill="#E0E7FF" />
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r="8.5"
                    fill={c.kind === 'orb_gold' ? 'url(#qvMoonOrbGold)' : 'url(#qvMoonOrbLavender)'}
                  />
                  <circle cx={c.x - 2.6} cy={c.y - 2.6} r="2" fill="#FFFFFF" opacity="0.6" />
                </g>
              )}
            </g>
          ))}

          {/* Twinkling Constellation Fairy Lights */}
          {[60, 165, 310, 470, 635, 795, 965, 1125, 1280, 1395].map((lx, i) => (
            <g key={lx}>
              <circle
                cx={lx}
                cy={16 + (i % 2) * 5}
                r="6"
                fill={i % 2 === 0 ? '#FEF08A' : '#C7D2FE'}
                opacity="0.24"
              />
              <circle
                cx={lx}
                cy={16 + (i % 2) * 5}
                r="2.4"
                fill={i % 2 === 0 ? '#FFFBEB' : '#E0E7FF'}
                className="qv-fairy-twinkle"
                style={{ animationDelay: `${i * 0.35}s` }}
              />
            </g>
          ))}
        </svg>

        {/* Bottom Misty Moonlit Ridges & Pulsing Moon Halo */}
        <svg viewBox="0 0 1440 240" preserveAspectRatio="none" className="h-full w-full opacity-70">
          <defs>
            <linearGradient id="qvMoonHeroHill" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#19214A" stopOpacity="0.85" />
              <stop offset="50%" stopColor="#262F66" stopOpacity="0.78" />
              <stop offset="100%" stopColor="#1B214C" stopOpacity="0.88" />
            </linearGradient>
            <radialGradient id="qvMoonHeroHalo">
              <stop offset="0%" stopColor="#FFFBEB" stopOpacity="0.34" />
              <stop offset="50%" stopColor="#C4B5FD" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#C4B5FD" stopOpacity="0" />
            </radialGradient>
          </defs>

          <g className="qv-moon-halo-pulse">
            <circle cx="1290" cy="88" r="105" fill="url(#qvMoonHeroHalo)" />
            <circle
              cx="1290"
              cy="88"
              r="52"
              fill="none"
              stroke="#FFFBEB"
              strokeOpacity="0.28"
              strokeWidth="1.2"
              strokeDasharray="24 10 8 10"
            />
          </g>

          <path
            d="M0,188 C220,152 430,168 650,184 C880,198 1130,145 1440,176 L1440,240 L0,240 Z"
            fill="url(#qvMoonHeroHill)"
          />
          <path
            d="M0,188 C220,152 430,168 650,184 C880,198 1130,145 1440,176"
            fill="none"
            stroke="#E0E7FF"
            strokeOpacity="0.34"
            strokeWidth="2.2"
          />
          {[
            { x: 1218, y: 178, s: 0.95 },
            { x: 1262, y: 170, s: 1.2 },
            { x: 1310, y: 177, s: 0.9 },
            { x: 1360, y: 168, s: 1.25 },
            { x: 1404, y: 176, s: 0.95 },
          ].map((tree, idx) => (
            <g
              key={idx}
              transform={`translate(${tree.x}, ${tree.y}) scale(${tree.s})`}
              opacity="0.55"
            >
              <polygon
                points="0,-44 -16,-16 -8,-16 -21,6 -10,6 -25,26 25,26 10,6 21,6 8,-16 16,-16"
                fill="#24315E"
              />
              <polygon points="0,-44 -9,-29 9,-29" fill="#E0E7FF" opacity="0.35" />
            </g>
          ))}
        </svg>
      </div>
    );
  }

  if (theme === 'natal') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg
          viewBox="0 0 1440 84"
          preserveAspectRatio="none"
          className="absolute inset-x-0 top-0 h-14 sm:h-[76px] w-full"
        >
          <defs>
            <linearGradient id="qvGarlandPine" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#064E3B" stopOpacity="0.92" />
              <stop offset="50%" stopColor="#047857" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#064E3B" stopOpacity="0.92" />
            </linearGradient>
            <radialGradient id="qvBaubleRed" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#FCA5A5" />
              <stop offset="45%" stopColor="#DC2626" />
              <stop offset="100%" stopColor="#7F1D1D" />
            </radialGradient>
            <radialGradient id="qvBaubleGold" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#92400E" />
            </radialGradient>
            <radialGradient id="qvBaubleEmerald" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#A7F3D0" />
              <stop offset="50%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#064E3B" />
            </radialGradient>
          </defs>

          <path
            d="M0,0 L1440,0 L1440,14 Q1320,34 1200,12 Q1080,36 960,12 Q840,34 720,12 Q600,36 480,12 Q360,34 240,12 Q120,36 0,14 Z"
            fill="url(#qvGarlandPine)"
            opacity="0.86"
          />
          <path
            d="M0,3 Q120,23 240,4 Q360,22 480,4 Q600,23 720,4 Q840,22 960,4 Q1080,23 1200,4 Q1320,22 1440,5"
            fill="none"
            stroke="#F8FAFC"
            strokeOpacity="0.48"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          {[
            { x: 96, y: 42, r: 9.5, fill: 'url(#qvBaubleRed)', topY: 18 },
            { x: 240, y: 34, r: 8, fill: 'url(#qvBaubleGold)', topY: 11 },
            { x: 392, y: 44, r: 10, fill: 'url(#qvBaubleEmerald)', topY: 18 },
            { x: 550, y: 38, r: 8.5, fill: 'url(#qvBaubleRed)', topY: 15 },
            { x: 720, y: 33, r: 9.5, fill: 'url(#qvBaubleGold)', topY: 11 },
            { x: 890, y: 44, r: 9, fill: 'url(#qvBaubleRed)', topY: 18 },
            { x: 1048, y: 38, r: 8.5, fill: 'url(#qvBaubleEmerald)', topY: 15 },
            { x: 1200, y: 34, r: 8.5, fill: 'url(#qvBaubleGold)', topY: 11 },
            { x: 1344, y: 44, r: 10, fill: 'url(#qvBaubleRed)', topY: 18 },
          ].map((b, i) => (
            <g key={i} className="qv-bauble-sway" style={{ animationDelay: `${i * 0.45}s` }}>
              <line
                x1={b.x}
                y1={b.topY}
                x2={b.x}
                y2={b.y - b.r}
                stroke="#FDE68A"
                strokeOpacity="0.65"
                strokeWidth="1.2"
              />
              <rect
                x={b.x - 2.5}
                y={b.y - b.r - 2.5}
                width="5"
                height="3.5"
                rx="1"
                fill="#FBBF24"
              />
              <circle cx={b.x} cy={b.y} r={b.r} fill={b.fill} />
              <circle
                cx={b.x - b.r * 0.3}
                cy={b.y - b.r * 0.3}
                r={b.r * 0.22}
                fill="#FFFFFF"
                opacity="0.55"
              />
            </g>
          ))}

          {[60, 165, 310, 470, 635, 795, 965, 1125, 1280, 1395].map((lx, i) => (
            <g key={lx}>
              <circle
                cx={lx}
                cy={16 + (i % 2) * 5}
                r="5.5"
                fill={i % 2 === 0 ? '#FDE047' : '#FCA5A5'}
                opacity="0.22"
              />
              <circle
                cx={lx}
                cy={16 + (i % 2) * 5}
                r="2.4"
                fill={i % 2 === 0 ? '#FEF08A' : '#FECACA'}
                className="qv-fairy-twinkle"
                style={{ animationDelay: `${i * 0.35}s` }}
              />
            </g>
          ))}
        </svg>

        <svg
          viewBox="0 0 1440 240"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-55"
        >
          <defs>
            <linearGradient id="qvSnowHill" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0F2924" stopOpacity="0.88" />
              <stop offset="50%" stopColor="#12382F" stopOpacity="0.82" />
              <stop offset="100%" stopColor="#1B192E" stopOpacity="0.9" />
            </linearGradient>
          </defs>
          <path
            d="M0,185 C220,150 410,168 640,182 C870,196 1120,142 1440,174 L1440,240 L0,240 Z"
            fill="url(#qvSnowHill)"
          />
          <path
            d="M0,185 C220,150 410,168 640,182 C870,196 1120,142 1440,174"
            fill="none"
            stroke="#E2E8F0"
            strokeOpacity="0.32"
            strokeWidth="2.5"
          />
          {[
            { x: 1210, y: 175, s: 1.05 },
            { x: 1252, y: 168, s: 1.28 },
            { x: 1300, y: 176, s: 0.96 },
            { x: 1352, y: 164, s: 1.35 },
            { x: 1398, y: 174, s: 1.02 },
          ].map((tree, idx) => (
            <g
              key={idx}
              transform={`translate(${tree.x}, ${tree.y}) scale(${tree.s})`}
              opacity="0.58"
            >
              <polygon
                points="0,-46 -18,-18 -9,-18 -23,4 -11,4 -27,26 27,26 11,4 23,4 9,-18 18,-18"
                fill="#064E3B"
              />
              <polygon points="0,-46 -10,-31 10,-31" fill="#E2E8F0" opacity="0.45" />
            </g>
          ))}
        </svg>

        <svg
          viewBox="0 0 80 80"
          className="hidden sm:block absolute right-6 top-6 h-12 w-12 opacity-65"
          fill="none"
        >
          <path
            d="M40 8l4.5 13.5H58l-11 8 4.2 13.5L40 35l-11.2 8 4.2-13.5-11-8h13.5L40 8z"
            fill="#FBBF24"
            opacity="0.7"
          />
          <circle cx="28" cy="56" r="4.5" fill="#DC2626" />
          <circle cx="37" cy="60" r="4.5" fill="#EF4444" />
          <circle cx="33" cy="51" r="4" fill="#B91C1C" />
        </svg>
      </div>
    );
  }

  if (theme === 'tahun_baru') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg viewBox="0 0 1440 200" preserveAspectRatio="none" className="h-full w-full opacity-55">
          {[
            { cx: 1180, cy: 58, r: 34, color: '#FBBF24' },
            { cx: 1320, cy: 88, r: 24, color: '#38BDF8' },
            { cx: 210, cy: 48, r: 22, color: '#F59E0B' },
          ].map((fw, idx) => (
            <g key={idx} stroke={fw.color} strokeOpacity="0.45" strokeWidth="1.4">
              {Array.from({ length: 12 }).map((_, ray) => {
                const rad = (ray * Math.PI) / 6;
                return (
                  <line
                    key={ray}
                    x1={fw.cx + Math.cos(rad) * (fw.r * 0.25)}
                    y1={fw.cy + Math.sin(rad) * (fw.r * 0.25)}
                    x2={fw.cx + Math.cos(rad) * fw.r}
                    y2={fw.cy + Math.sin(rad) * fw.r}
                  />
                );
              })}
            </g>
          ))}
        </svg>
      </div>
    );
  }

  if (theme === 'imlek') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className="h-full w-full opacity-75">
          {[140, 1300].map((lx, idx) => (
            <g key={idx} className="qv-bauble-sway">
              <line x1={lx} y1="0" x2={lx} y2="26" stroke="#FACC15" strokeWidth="1.5" />
              <rect x={lx - 8} y="24" width="16" height="4" rx="1" fill="#FBBF24" />
              <ellipse cx={lx} cy="48" rx="18" ry="21" fill="#DC2626" stroke="#FACC15" strokeWidth="1.5" />
              <rect x={lx - 8} y="68" width="16" height="4" rx="1" fill="#FBBF24" />
              <line x1={lx} y1="72" x2={lx} y2="90" stroke="#FACC15" strokeWidth="1.5" />
            </g>
          ))}
        </svg>
      </div>
    );
  }

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className="h-full w-full opacity-70">
        <path
          d="M1326 24a24 24 0 1 0 22 33 19 19 0 1 1-22-33z"
          fill="#FBBF24"
          opacity="0.72"
        />
        <polygon
          points="1364,28 1367,36 1375,36 1369,41 1371,49 1364,44 1357,49 1359,41 1353,36 1361,36"
          fill="#FDE047"
          opacity="0.75"
        />
      </svg>
    </div>
  );
});
FestiveHeroDecor.displayName = 'FestiveHeroDecor';

interface HolidayCalendarControlsProps {
  resolution: ScheduledHolidayResolution;
  onOpenCalendar: () => void;
  onOpenBackgroundThemes: () => void;
}

export const HolidayCalendarControls: React.FC<HolidayCalendarControlsProps> = React.memo(
  ({
    resolution,
    onOpenCalendar,
    onOpenBackgroundThemes,
  }) => {
    const { activeEvent, effectiveTheme, preference, nextEvent, daysUntilNext } = resolution;
    const isNatalActive = effectiveTheme === 'natal';
    const isMoonlitActive = effectiveTheme === 'moonlit_night';

    const todayDateLabel = useMemo(
      () =>
        new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        }),
      []
    );

    const activeThemeLabel =
      preference === 'auto'
        ? activeEvent
          ? `Auto (${activeEvent.name.split(' ')[0]})`
          : 'Auto'
        : preference === 'moonlit_night'
        ? 'Moonlit Night'
        : 'Standard';

    return (
      <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2 w-full lg:w-auto min-w-0">
        {/* Date & Official Multi-Calendar Schedule Button (stays on main menu) */}
        <button
          type="button"
          onClick={onOpenCalendar}
          title="View today's date & official multi-calendar event schedule"
          className={`inline-flex min-h-[38px] sm:min-h-0 flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium text-center leading-tight transition-colors max-w-full ${
            isNatalActive
              ? 'qv-snow-cap-sm border-amber-300/45 bg-[#091815]/90 text-amber-100 hover:border-amber-300'
              : isMoonlitActive
              ? 'qv-moon-cap-sm border-amber-200/45 bg-gradient-to-r from-[#283066]/95 to-[#463F8C]/95 text-amber-100 hover:border-amber-200/75'
              : 'border-white/15 bg-[#090F18]/85 text-slate-200 hover:border-white/35 hover:text-white'
          }`}
        >
          <Calendar className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span translate="no" className="notranslate font-mono tabular-nums">{todayDateLabel}</span>
          <span className="text-slate-400" aria-hidden="true">·</span>
          <span>Event Calendar</span>
          {activeEvent ? (
            <span className="text-slate-300">· {activeEvent.name.split(' ')[0]}</span>
          ) : nextEvent && daysUntilNext !== null ? (
            <span translate="no" className="notranslate text-slate-300 tabular-nums">· D-{daysUntilNext}</span>
          ) : null}
        </button>

        {/* Dedicated Background Themes Settings Button */}
        <button
          type="button"
          onClick={onOpenBackgroundThemes}
          title="Open Background themes settings (Standard, Moonlit Night, Auto)"
          className={`inline-flex min-h-[38px] sm:min-h-0 flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium text-center leading-tight transition-colors max-w-full ${
            isNatalActive
              ? 'qv-snow-cap-sm border-amber-300/45 bg-gradient-to-r from-emerald-900/90 to-red-900/85 text-amber-100 hover:brightness-110'
              : isMoonlitActive
              ? 'qv-moon-cap-sm border-amber-200/50 bg-gradient-to-r from-[#343C75]/95 to-[#5B49A8]/95 text-amber-100 hover:brightness-110'
              : 'border-white/15 bg-[#090F18]/85 text-slate-200 hover:border-[#2DE2B1]/50 hover:text-white'
          }`}
        >
          <Palette className="h-3.5 w-3.5 text-amber-200 shrink-0" />
          <span>Background themes</span>
          <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-slate-200">
            {activeThemeLabel}
          </span>
        </button>
      </div>
    );
  }
);
HolidayCalendarControls.displayName = 'HolidayCalendarControls';

function getEventBadgeStyle(themeId: HolidayEventThemeId): {
  cellBg: string;
  dotColor: string;
  badgeClass: string;
  label: string;
} {
  switch (themeId) {
    case 'natal':
      return {
        cellBg: 'bg-red-500/20 border-red-400/45 text-red-100',
        dotColor: 'bg-red-400',
        badgeClass: 'text-red-300',
        label: 'Christmas',
      };
    case 'tahun_baru':
      return {
        cellBg: 'bg-amber-500/20 border-amber-400/45 text-amber-100',
        dotColor: 'bg-amber-400',
        badgeClass: 'text-amber-300',
        label: 'New Year',
      };
    case 'imlek':
      return {
        cellBg: 'bg-rose-500/20 border-amber-400/45 text-amber-100',
        dotColor: 'bg-amber-300',
        badgeClass: 'text-rose-300',
        label: 'Lunar NY',
      };
    case 'idul_fitri':
      return {
        cellBg: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-100',
        dotColor: 'bg-emerald-400',
        badgeClass: 'text-emerald-300',
        label: 'Eid al-Fitr',
      };
  }
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const BackgroundThemesModal: React.FC<{
  open: boolean;
  onClose: () => void;
  resolution: ScheduledHolidayResolution;
  ambientEnabled: boolean;
  onTogglePreference: (nextPref: HolidayDesignPreference) => void;
  onToggleAmbient: () => void;
}> = ({
  open,
  onClose,
  resolution,
  ambientEnabled,
  onTogglePreference,
  onToggleAmbient,
}) => {
  if (!open) return null;

  const { activeEvent, effectiveTheme, preference, nextEvent, daysUntilNext } = resolution;
  const isThemed = effectiveTheme !== 'default';

  const themeOptions: Array<{
    id: HolidayDesignPreference;
    title: string;
    subtitle: string;
    swatchClass: string;
    icon: React.ReactNode;
    selected: boolean;
    activeBadge?: string;
  }> = [
    {
      id: 'standard',
      title: 'Standard',
      subtitle:
        'Classic Quenvora dark navy terminal workspace with mint and violet precision accents.',
      swatchClass:
        'bg-gradient-to-br from-[#0B1220] via-[#111A2E] to-[#12303A] border-[#2DE2B1]/45',
      icon: <Monitor className="h-4 w-4 text-[#2DE2B1]" />,
      selected: preference === 'standard',
    },
    {
      id: 'moonlit_night',
      title: 'Moonlit Night',
      subtitle:
        'Watercolor twilight sky, cratered moon, drifting clouds, mountain ridges, lake ripples, fireflies & celestial hero canopy.',
      swatchClass:
        'bg-gradient-to-b from-[#5a6596] via-[#9b9cc9] to-[#4a5590] border-amber-200/55',
      icon: <Moon className="h-4 w-4 text-amber-200" />,
      selected: preference === 'moonlit_night',
    },
    {
      id: 'auto',
      title: 'Auto (Calendar Events)',
      subtitle: activeEvent
        ? `Currently active: ${activeEvent.name} (${formatIndonesianDateKey(
            activeEvent.startDateKey
          )} – ${formatIndonesianDateKey(activeEvent.endDateKey)}).`
        : nextEvent && daysUntilNext !== null
        ? `Automatically switches for Christmas, New Year, Lunar NY & Eid al-Fitr. Next: ${nextEvent.name} in ${daysUntilNext}d.`
        : 'Automatically adapts to official holiday calendars and returns to Standard outside event windows.',
      swatchClass:
        'bg-gradient-to-br from-emerald-900 via-red-900 to-amber-700 border-amber-300/50',
      icon: <Sparkles className="h-4 w-4 text-amber-300" />,
      selected: preference === 'auto',
      activeBadge: activeEvent ? activeEvent.name : 'Standard outside events',
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Background themes settings"
      className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-[#0F1623] p-5 sm:p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-amber-200 shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-50">
                Background themes
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Choose your preferred workspace background and ambient animation effects.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Background themes"
            className="rounded-lg border border-slate-700 bg-[#090D16] p-1.5 text-slate-300 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* All Theme Options: Standard, Moonlit Night, Auto */}
        <div className="space-y-3">
          {themeOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onTogglePreference(opt.id)}
              className={`w-full flex items-start gap-3.5 rounded-xl border p-3.5 text-left transition-colors ${
                opt.selected
                  ? 'border-[#2DE2B1]/70 bg-[#142038] ring-1 ring-[#2DE2B1]/30'
                  : 'border-slate-800 bg-[#090D16] hover:border-slate-700 hover:bg-[#101829]'
              }`}
            >
              <div
                aria-hidden="true"
                className={`mt-0.5 h-11 w-14 shrink-0 rounded-lg border ${opt.swatchClass} flex items-center justify-center shadow-inner`}
              >
                {opt.icon}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-display text-sm font-bold text-slate-100">
                      {opt.title}
                    </span>
                    {opt.activeBadge && (
                      <span className="rounded border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                        {opt.activeBadge}
                      </span>
                    )}
                  </div>
                  {opt.selected && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#2DE2B1]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#2DE2B1] shrink-0">
                      <Check className="h-3 w-3" />
                      Active
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-slate-400">{opt.subtitle}</p>
              </div>
            </button>
          ))}
        </div>

        {/* Foreground / Ambient Particles Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#090D16] px-4 py-3">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-slate-100">
              Ambient Foreground Animations
            </p>
            <p className="text-[11px] text-slate-400">
              {isThemed
                ? effectiveTheme === 'moonlit_night'
                  ? 'Floating golden fireflies & stardust motes for Moonlit Night.'
                  : effectiveTheme === 'natal'
                  ? 'Drifting snowfall & twinkling festive stars.'
                  : 'Celebration ambient sparkles for active holiday themes.'
                : 'Available when Moonlit Night or an active Auto holiday theme is enabled.'}
            </p>
          </div>
          <button
            type="button"
            disabled={!isThemed}
            onClick={onToggleAmbient}
            aria-pressed={ambientEnabled}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 ${
              ambientEnabled && isThemed
                ? 'border-amber-300/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            {effectiveTheme === 'natal' ? (
              <Snowflake className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{ambientEnabled ? 'Effects On' : 'Effects Off'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const HolidayCalendarModal: React.FC<{
  open: boolean;
  onClose: () => void;
  resolution: ScheduledHolidayResolution;
  onOpenBackgroundThemes?: () => void;
}> = ({ open, onClose, resolution, onOpenBackgroundThemes }) => {
  const now = useMemo(() => new Date(), [open]);
  const [viewYear, setViewYear] = useState<number>(() => now.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => now.getMonth());

  const multiCalToday = useMemo(() => formatMultiCalendarToday(now), [now]);

  const monthTitle = useMemo(() => {
    return new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });
  }, [viewYear, viewMonth]);

  const monthCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const jsDay = firstOfMonth.getDay(); // 0=Sun..6=Sat
    const leadingBlanks = (jsDay + 6) % 7; // Convert to Monday-first
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: Array<{
      key: string;
      dayNum: number | null;
      dateKey: string | null;
      event: ReturnType<typeof findActiveEventForDateKey>;
      isPeakDay: boolean;
      isToday: boolean;
    }> = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({
        key: `blank-${i}`,
        dayNum: null,
        dateKey: null,
        event: null,
        isPeakDay: false,
        isToday: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const ev = findActiveEventForDateKey(dateKey);
      cells.push({
        key: dateKey,
        dayNum: d,
        dateKey,
        event: ev,
        isPeakDay: Boolean(ev && ev.eventDateKey === dateKey),
        isToday: dateKey === resolution.todayKey,
      });
    }
    return cells;
  }, [viewYear, viewMonth, resolution.todayKey]);

  const monthEvents = useMemo(
    () => getEventsTouchingCalendarMonth(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const scheduleYearEvents = useMemo(
    () => getOfficialHolidaysForYear(viewYear),
    [viewYear]
  );

  if (!open) return null;

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const resetToToday = () => {
    const cur = new Date();
    setViewYear(cur.getFullYear());
    setViewMonth(cur.getMonth());
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Official Quenvora Holiday Calendar"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-[#0F1623] p-5 sm:p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-amber-300 shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-50">
                Official Holiday Calendar &amp; Auto Theme
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Automatically adapts the site ambiance to Gregorian, Lunar, and Hijri calendars, and reverts to standard mode outside event windows.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event calendar"
            className="rounded-lg border border-slate-700 bg-[#090D16] p-1.5 text-slate-300 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Multi-Calendar Readout */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
            <p className="text-[11px] text-slate-400">Today (Gregorian)</p>
            <p className="font-mono text-xs font-semibold text-slate-100">{multiCalToday.gregorian}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
            <p className="text-[11px] text-slate-400">Official Hijri Calendar</p>
            <p className="font-mono text-xs font-semibold text-emerald-300">{multiCalToday.hijri}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
            <p className="text-[11px] text-slate-400">Lunar Calendar</p>
            <p className="font-mono text-xs font-semibold text-amber-300">{multiCalToday.lunar}</p>
          </div>
        </div>

        {/* Current Calendar Window Status */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3">
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-slate-100">
              {resolution.activeEvent
                ? `Active Calendar Event: ${resolution.activeEvent.name}`
                : 'Outside Holiday Event Windows'}
            </p>
            <p className="text-slate-400">
              {resolution.activeEvent
                ? `Active window: ${formatIndonesianDateKey(resolution.activeEvent.startDateKey)} – ${formatIndonesianDateKey(resolution.activeEvent.endDateKey)}.`
                : resolution.nextEvent
                ? `Next event: ${resolution.nextEvent.name} starts ${formatIndonesianDateKey(
                    resolution.nextEvent.startDateKey
                  )} (${resolution.daysUntilNext} days away).`
                : 'All events follow official calendar dates.'}
            </p>
          </div>

          {onOpenBackgroundThemes && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBackgroundThemes();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-200/50 hover:text-white transition-colors whitespace-nowrap"
            >
              <Palette className="h-3.5 w-3.5 text-amber-200" />
              <span>Open Background themes</span>
            </button>
          )}
        </div>

        {/* Interactive Monthly Calendar Grid */}
        <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-100 capitalize">
              {monthTitle}
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Previous month"
                className="rounded border border-slate-700 bg-[#0F1623] p-1.5 text-slate-300 hover:text-white"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={resetToToday}
                className="rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Next month"
                className="rounded border border-slate-700 bg-[#0F1623] p-1.5 text-slate-300 hover:text-white"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center font-mono text-[11px] text-slate-400">
            {WEEKDAY_HEADERS.map((wd) => (
              <div key={wd} className="py-1 font-semibold">
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5 font-mono text-xs tabular-nums">
            {monthCells.map((cell) => {
              if (!cell.dayNum) {
                return <div key={cell.key} className="h-10 rounded-md" />;
              }
              const badge = cell.event ? getEventBadgeStyle(cell.event.themeId) : null;
              return (
                <div
                  key={cell.key}
                  title={
                    cell.event
                      ? `${cell.dayNum}: ${cell.event.name} (${cell.event.ruleSummary})`
                      : `${cell.dateKey}: Standard Design`
                  }
                  className={`relative flex h-10 flex-col items-center justify-center rounded-md border transition-colors ${
                    badge
                      ? badge.cellBg
                      : 'border-slate-800/80 bg-[#0F1623]/70 text-slate-300'
                  } ${cell.isToday ? 'ring-2 ring-sky-400 font-bold text-white' : ''}`}
                >
                  <span>{cell.dayNum}</span>
                  {cell.isPeakDay && badge && (
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 h-1.5 w-1.5 rounded-full ${badge.dotColor}`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {monthEvents.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-2.5 text-[11px] text-slate-300">
              {monthEvents.map((ev) => {
                const st = getEventBadgeStyle(ev.themeId);
                return (
                  <span key={ev.id} className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${st.dotColor}`} />
                    <span className={st.badgeClass}>
                      {ev.name}:{' '}
                      <strong className="font-mono text-slate-200">
                        {formatIndonesianDateKey(ev.startDateKey, { day: 'numeric', month: 'short' })} –{' '}
                        {formatIndonesianDateKey(ev.endDateKey, { day: 'numeric', month: 'short' })}
                      </strong>
                    </span>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="border-t border-slate-800 pt-2.5 text-[11px] text-slate-400">
              No holiday events scheduled this month — the website stays in standard design mode.
            </p>
          )}
        </div>

        {/* Full Official Schedule List for Selected Year */}
        <div className="space-y-2.5">
          <h3 className="font-display text-xs font-semibold text-slate-200">
            Official Auto-Theme Holiday Schedule ({viewYear})
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {scheduleYearEvents.map((ev) => {
              const st = getEventBadgeStyle(ev.themeId);
              const isCurrentlyActive = resolution.activeEvent?.id === ev.id;
              const isPast = ev.endDateKey < resolution.todayKey;
              return (
                <div
                  key={ev.id}
                  className={`rounded-lg border bg-[#090D16] p-3 space-y-1 ${
                    isCurrentlyActive ? 'border-amber-400/60' : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-semibold ${st.badgeClass}`}>{ev.name}</span>
                    <span className="font-mono text-[10px] text-slate-300">
                      {isCurrentlyActive ? 'Active Now' : isPast ? 'Completed' : 'Scheduled'}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-200 tabular-nums">
                    Active Theme: {formatIndonesianDateKey(ev.startDateKey)} –{' '}
                    {formatIndonesianDateKey(ev.endDateKey)}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Event Day: {formatIndonesianDateKey(ev.eventDateKey)} · {ev.calendarBasis}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
