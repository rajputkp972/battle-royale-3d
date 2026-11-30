/**
 * Deterministic mountain and hill elevation field for the 1300×1300
 * island. All shapes are built from smooth Gaussian/ridge math plus
 * subtle ridged value noise so the terrain is identical across
 * reloads and devices (no external heightmaps).
 *
 * Exclusion masks guarantee the mountains never intrude on the
 * central Command HQ plateau, NW Airfield, S Cargo Port, SE
 * Crossroads Town, the eastern River Valley channel, or the outer
 * coastal falloff.
 */

/** A single named mountain/hill feature. */
interface MountainSpec {
  cx: number
  cz: number
  peakHeight: number
  /** Radius where the feature reaches full height. */
  innerRadius: number
  /** Radius beyond which the feature contributes zero elevation. */
  outerRadius: number
  /** Optional flat summit radius (gently flattens the top). */
  summitRadius?: number
}

const MOUNTAINS: MountainSpec[] = [
  // Sentinel Peak — prominent northern mountain, ~52m.
  { cx: 0, cz: 360, peakHeight: 52, innerRadius: 30, outerRadius: 230, summitRadius: 22 },
  // North-East Dam Ridges — twin ridges framing the Hydro Dam valley.
  { cx: 200, cz: 360, peakHeight: 36, innerRadius: 25, outerRadius: 160 },
  { cx: 420, cz: 330, peakHeight: 40, innerRadius: 28, outerRadius: 170 },
  // West Tactical Hills — rolling hills for Timber Mill / Pine Woods.
  { cx: -340, cz: -60, peakHeight: 28, innerRadius: 22, outerRadius: 170 },
  { cx: -240, cz: -210, peakHeight: 32, innerRadius: 24, outerRadius: 180 },
  // South-West Coastal Bluff — rocky cliff for the Lighthouse.
  { cx: -370, cz: -360, peakHeight: 28, innerRadius: 20, outerRadius: 150 },
]

/** Smooth falloff: 1 at center, 0 beyond outerRadius, smoothstep in between. */
function gaussianFalloff(dx: number, dz: number, inner: number, outer: number): number {
  const d = Math.sqrt(dx * dx + dz * dz)
  if (d >= outer) return 0
  if (d <= inner) return 1
  const t = (d - inner) / (outer - inner)
  return 1 - smoothstep(t)
}

/** Lightweight ridge noise to add tactical ridges to each feature. */
function ridgeNoise(x: number, z: number, scale: number): number {
  const n = valueNoise(x * scale, z * scale)
  // Create ridges by folding the noise (1 - |2n-1|).
  const ridge = 1 - Math.abs(2 * n - 1)
  return ridge * ridge
}

/**
 * Total mountain elevation added to the base terrain at (x, z).
 * Returns 0 inside all exclusion zones so protected areas stay flat.
 */
export function getMountainElevation(x: number, z: number): number {
  // --- Exclusion masks (smooth zero-elevation zones) -------------
  const exclusion = computeExclusion(x, z)
  if (exclusion <= 0) return 0

  let elevation = 0

  for (const m of MOUNTAINS) {
    const dx = x - m.cx
    const dz = z - m.cz
    const falloff = gaussianFalloff(dx, dz, m.innerRadius, m.outerRadius)
    if (falloff <= 0) continue

    // Base mountain dome.
    let contribution = m.peakHeight * falloff

    // Add subtle ridged detail for tactical ridge lines.
    contribution += ridgeNoise(x, z, 0.012) * 6 * falloff

    // Gently flatten the summit so Sentinel Peak has a walkable top.
    if (m.summitRadius) {
      const sd = Math.sqrt(dx * dx + dz * dz)
      if (sd < m.summitRadius + 20) {
        const flatT = smoothstep(clamp01((sd - m.summitRadius) / 20))
        // Blend toward the peak height near the summit center.
        const target = m.peakHeight
        contribution = contribution + (target - contribution) * (1 - flatT) * 0.6
      }
    }

    elevation += contribution
  }

  return elevation * exclusion
}

/**
 * Returns a multiplier in [0,1] that smoothly zeroes out mountain
 * elevation inside all protected zones.
 */
function computeExclusion(x: number, z: number): number {
  let mask = 1

  // Command HQ central plateau (radius ~105m).
  mask *= smoothZoneMask(x, z, 0, 0, 75, 105)

  // North-West Airfield strip (-380, 380).
  mask *= smoothZoneMask(x, z, -380, 380, 100, 140)

  // South Cargo Port (0, -400).
  mask *= smoothZoneMask(x, z, 0, -400, 80, 120)

  // South-East Crossroads Town (360, -340).
  mask *= smoothZoneMask(x, z, 360, -340, 80, 120)

  // Eastern River Valley channel (x ~260..340, full z range).
  if (x > 220 && x < 380) {
    const channelCenter = 300
    const channelHalf = 50
    const dx = Math.abs(x - channelCenter)
    if (dx < channelHalf + 40) {
      const t = smoothstep(clamp01((channelHalf + 40 - dx) / 40))
      mask *= 1 - t * 0.9
    }
  }

  // Outer coastal falloff beyond radius ~520m.
  const dist = Math.sqrt(x * x + z * z)
  const coastInner = 460
  const coastOuter = 520
  if (dist > coastInner) {
    const t = clamp01((dist - coastInner) / (coastOuter - coastInner))
    mask *= 1 - smoothstep(t)
  }

  return clamp01(mask)
}

/** Smooth circular exclusion zone: 0 inside innerRadius, 1 beyond outer. */
function smoothZoneMask(
  x: number,
  z: number,
  cx: number,
  cz: number,
  inner: number,
  outer: number,
): number {
  const d = Math.sqrt((x - cx) ** 2 + (z - cz) ** 2)
  if (d >= outer) return 1
  if (d <= inner) return 0
  return smoothstep((d - inner) / (outer - inner))
}

// --- Shared noise helpers (deterministic, same as TerrainSystem) ---

function hash2(ix: number, iz: number): number {
  let h = ix * 374761393 + iz * 668265263
  h = (h ^ (h >> 13)) * 1274126177
  h = h ^ (h >> 16)
  return (h & 0xffff) / 0xffff
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t)
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const v00 = hash2(ix, iz)
  const v10 = hash2(ix + 1, iz)
  const v01 = hash2(ix, iz + 1)
  const v11 = hash2(ix + 1, iz + 1)
  const sx = smoothstep(fx)
  const sz = smoothstep(fz)
  const nx0 = v00 + (v10 - v00) * sx
  const nx1 = v01 + (v11 - v01) * sx
  return nx0 + (nx1 - nx0) * sz
}
