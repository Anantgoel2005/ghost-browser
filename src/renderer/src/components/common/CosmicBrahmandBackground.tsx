import { memo, useMemo } from 'react'

interface Star {
  id: number
  x: number
  y: number
  size: number
  opacity: number
  twinkleDelay: number
  twinkleDuration: number
  color: string
  hasSpike?: boolean
}

const STAR_COLORS = ['#ffffff', '#e0f2fe', '#fef08a', '#93c5fd', '#fed7aa', '#c084fc', '#fbcfe8']

export const CosmicBrahmandBackground = memo(function CosmicBrahmandBackground() {
  // 240 deterministic deep-field stars with realistic magnitude distribution
  const stars = useMemo<Star[]>(() => {
    const list: Star[] = []
    for (let i = 0; i < 240; i++) {
      const x = Math.round(((i * 61.8 + Math.sin(i * 1.37) * 43) % 100) * 10) / 10
      const y = Math.round(((i * 73.2 + Math.cos(i * 1.73) * 47) % 100) * 10) / 10
      const isBright = i % 19 === 0
      const isMedium = i % 5 === 0
      const size = isBright ? 2.6 : isMedium ? 1.6 : 0.85
      const opacity = isBright ? 0.95 : isMedium ? 0.65 : 0.35
      const twinkleDelay = (i % 12) * 0.5
      const twinkleDuration = 2 + (i % 7) * 0.7
      const color = STAR_COLORS[i % STAR_COLORS.length]
      list.push({
        id: i,
        x,
        y,
        size,
        opacity,
        twinkleDelay,
        twinkleDuration,
        color,
        hasSpike: isBright
      })
    }
    return list
  }, [])

  // 60 realistic asteroid belt fragments
  const asteroids = useMemo(() => {
    const list: Array<{ id: number; angle: number; r: number; size: number; opacity: number; color: string }> = []
    const colors = ['#d1d5db', '#9ca3af', '#fde047', '#fef08a', '#e5e7eb']
    for (let i = 0; i < 60; i++) {
      const angle = (i * 360) / 60 + ((i * 13) % 7) - 3.5
      const r = 380 + ((i * 23) % 36) - 18
      const size = i % 6 === 0 ? 2.5 : i % 3 === 0 ? 1.8 : 1.1
      const opacity = 0.3 + (i % 5) * 0.14
      const color = colors[i % colors.length]
      list.push({ id: i, angle, r, size, opacity, color })
    }
    return list
  }, [])

  // 50 continuous vertical space-stream stardust particles
  const spaceParticles = useMemo(() => {
    const list: Array<{ id: number; left: number; top: number; size: number; opacity: number; speed: number; delay: number }> = []
    for (let i = 0; i < 50; i++) {
      const left = ((i * 27.3 + Math.sin(i * 2.1) * 35) % 100)
      const top = ((i * 31.7 + Math.cos(i * 1.9) * 45) % 100)
      const size = i % 5 === 0 ? 2.2 : i % 2 === 0 ? 1.4 : 0.8
      const opacity = 0.25 + (i % 4) * 0.18
      const speed = 12 + (i % 6) * 3
      const delay = (i % 8) * 1.5
      list.push({ id: i, left, top, size, opacity, speed, delay })
    }
    return list
  }, [])

  // 45 floating soul spark motes (matching reference image sparkle cloud around back & shoulders)
  const soulSparkles = useMemo(() => {
    const list: Array<{ id: number; cx: number; cy: number; r: number; opacity: number; delay: number; duration: number }> = []
    for (let i = 0; i < 45; i++) {
      // Clustered around the upper body / back of the soul
      const cx = 35 + ((i * 19.7 + Math.sin(i * 2.3) * 25) % 55)
      const cy = 20 + ((i * 23.1 + Math.cos(i * 1.8) * 30) % 75)
      const r = i % 4 === 0 ? 2.4 : i % 2 === 0 ? 1.6 : 1.0
      const opacity = 0.45 + (i % 5) * 0.12
      const delay = (i % 9) * 0.4
      const duration = 1.8 + (i % 5) * 0.6
      list.push({ id: i, cx, cy, r, opacity, delay, duration })
    }
    return list
  }, [])

  return (
    <div className="brahmand-container" aria-hidden="true">
      {/* ── MOVING COSMIC BACKGROUND LAYERS ── */}
      <div className="brahmand-moving-space-universe">
        {/* 1. Deep Space Cosmic Nebulae */}
        <div className="brahmand-nebula nebula-deep-cosmos" />
        <div className="brahmand-nebula nebula-solar-flame" />
        <div className="brahmand-nebula nebula-sapphire-veil" />
        <div className="brahmand-nebula nebula-galactic-magenta" />
        <div className="brahmand-nebula nebula-stardust-haze" />

        {/* 2. Distant Spiral Galaxies in the Cosmic Deep */}
        <div className="distant-galaxy galaxy-top-left" />
        <div className="distant-galaxy galaxy-bottom-right" />

        {/* 3. Starfield with Twinkling Stars & Diffraction Spikes */}
        <svg
          className="brahmand-starfield"
          xmlns="http://www.w3.org/2000/svg"
          width="100%"
          height="100%"
        >
          <defs>
            <filter id="star-glow-hd" x="-100%" y="-100%" width="300%" height="300%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="1.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {stars.map((s) => (
            <g key={s.id}>
              {s.hasSpike && (
                <>
                  <line
                    x1={`${s.x - 0.7}%`}
                    y1={`${s.y}%`}
                    x2={`${s.x + 0.7}%`}
                    y2={`${s.y}%`}
                    stroke={s.color}
                    strokeWidth="0.5"
                    opacity={s.opacity * 0.75}
                  />
                  <line
                    x1={`${s.x}%`}
                    y1={`${s.y - 1.2}%`}
                    x2={`${s.x}%`}
                    y2={`${s.y + 1.2}%`}
                    stroke={s.color}
                    strokeWidth="0.5"
                    opacity={s.opacity * 0.75}
                  />
                </>
              )}
              <circle
                cx={`${s.x}%`}
                cy={`${s.y}%`}
                r={s.size}
                fill={s.color}
                opacity={s.opacity}
                filter={s.size > 1.5 ? 'url(#star-glow-hd)' : undefined}
                style={{
                  animation: `brahmand-twinkle ${s.twinkleDuration}s ease-in-out ${s.twinkleDelay}s infinite alternate`
                }}
              />
            </g>
          ))}
        </svg>

        {/* 4. Infinite Upward Space-Stream Warp Particles */}
        <div className="space-stream-layer">
          {spaceParticles.map((p) => (
            <div
              key={p.id}
              className="space-warp-particle"
              style={{
                left: `${p.left}%`,
                top: `${p.top}%`,
                width: `${p.size}px`,
                height: `${p.size * 3}px`,
                opacity: p.opacity,
                animation: `space-fall-warp ${p.speed}s linear ${p.delay}s infinite`
              }}
            />
          ))}
        </div>

        {/* 5. 3D Realistic Perspective Solar System (सौरमण्डल) */}
        <div className="solar-system-3d-stage">
          {/* Sun Aura & Solar Flares centered behind Chakravyuh */}
          <div className="solar-corona-layer" />
          <div className="solar-flares-ray ray-1" />
          <div className="solar-flares-ray ray-2" />

          {/* Orbit 1: Mercury (बुध) */}
          <div className="planet-orbit orbit-mercury">
            <div className="planet-pivot pivot-mercury">
              <div className="planet-realistic-wrap">
                <div className="planet-3d planet-mercury-3d" title="Mercury (बुध)">
                  <div className="planet-shading" />
                </div>
              </div>
            </div>
          </div>

          {/* Orbit 2: Venus (शुक्र) */}
          <div className="planet-orbit orbit-venus">
            <div className="planet-pivot pivot-venus">
              <div className="planet-realistic-wrap">
                <div className="planet-3d planet-venus-3d" title="Venus (शुक्र)">
                  <div className="planet-shading" />
                  <div className="planet-atmosphere-venus" />
                </div>
              </div>
            </div>
          </div>

          {/* Orbit 3: Earth & Moon (पृथ्वी एवं चन्द्र) */}
          <div className="planet-orbit orbit-earth">
            <div className="planet-pivot pivot-earth">
              <div className="planet-realistic-wrap">
                <div className="earth-moon-system">
                  <div className="planet-3d planet-earth-3d" title="Earth (पृथ्वी)">
                    <div className="earth-clouds" />
                    <div className="planet-shading" />
                    <div className="planet-atmosphere-earth" />
                  </div>
                  <div className="moon-orbit-3d">
                    <div className="moon-3d" title="Moon (चन्द्र)" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Orbit 4: Mars (मंगल) */}
          <div className="planet-orbit orbit-mars">
            <div className="planet-pivot pivot-mars">
              <div className="planet-realistic-wrap">
                <div className="planet-3d planet-mars-3d" title="Mars (मंगल)">
                  <div className="mars-polar-cap" />
                  <div className="planet-shading" />
                  <div className="planet-atmosphere-mars" />
                </div>
              </div>
            </div>
          </div>

          {/* Orbit 5: Asteroid Belt (क्षुद्रग्रह मेखला) */}
          <div className="planet-orbit orbit-asteroids">
            {asteroids.map((ast) => (
              <div
                key={ast.id}
                className="asteroid-particle"
                style={{
                  transform: `rotate(${ast.angle}deg) translateX(${ast.r}px)`,
                  width: ast.size,
                  height: ast.size,
                  opacity: ast.opacity,
                  backgroundColor: ast.color
                }}
              />
            ))}
          </div>

          {/* Orbit 6: Jupiter (बृहस्पति) */}
          <div className="planet-orbit orbit-jupiter">
            <div className="planet-pivot pivot-jupiter">
              <div className="planet-realistic-wrap">
                <div className="planet-3d planet-jupiter-3d" title="Jupiter (बृहस्पति)">
                  <div className="jupiter-red-spot" />
                  <div className="planet-shading" />
                  <div className="planet-atmosphere-jupiter" />
                </div>
              </div>
            </div>
          </div>

          {/* Orbit 7: Saturn (शनि) with Double Rings */}
          <div className="planet-orbit orbit-saturn">
            <div className="planet-pivot pivot-saturn">
              <div className="planet-realistic-wrap">
                <div className="saturn-system-3d">
                  <div className="saturn-rings-back" />
                  <div className="planet-3d planet-saturn-3d" title="Saturn (शनि)">
                    <div className="planet-shading" />
                  </div>
                  <div className="saturn-rings-front" />
                </div>
              </div>
            </div>
          </div>

          {/* Orbit 8: Uranus (अरुण) */}
          <div className="planet-orbit orbit-uranus">
            <div className="planet-pivot pivot-uranus">
              <div className="planet-realistic-wrap">
                <div className="planet-3d planet-uranus-3d" title="Uranus (अरुण)">
                  <div className="uranus-ring" />
                  <div className="planet-shading" />
                  <div className="planet-atmosphere-uranus" />
                </div>
              </div>
            </div>
          </div>

          {/* Orbit 9: Neptune (वरुण) */}
          <div className="planet-orbit orbit-neptune">
            <div className="planet-pivot pivot-neptune">
              <div className="planet-realistic-wrap">
                <div className="planet-3d planet-neptune-3d" title="Neptune (वरुण)">
                  <div className="planet-shading" />
                  <div className="planet-atmosphere-neptune" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 6. Shooting Stars / Meteors */}
        <div className="brahmand-meteor meteor-1" />
        <div className="brahmand-meteor meteor-2" />
        <div className="brahmand-meteor meteor-3" />
      </div>

      {/* ── STATIC ASCENDING / LEVITATING ETHEREAL SOUL (MATCHING USER REFERENCE) ── */}
      <div className="static-soul-anchor">
        <div className="levitating-soul-wrapper">
          {/* 1. Angled Cosmic Light Beam descending from above */}
          <div className="cosmic-descending-light-beam" />

          {/* 2. Soft Ambient Aura Glow Halo around soul */}
          <div className="soul-aura-halo-soft halo-ambient" />
          <div className="soul-aura-halo-soft halo-core" />

          {/* 3. Soul Figure SVG with exact Arched Ascending Pose & Stardust Sparkle Cloud */}
          <svg
            viewBox="0 0 160 300"
            className="levitating-soul-svg"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <filter id="soul-white-radiance" x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="glow1" />
                <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="glow2" />
                <feGaussianBlur in="SourceGraphic" stdDeviation="14" result="glow3" />
                <feMerge>
                  <feMergeNode in="glow3" />
                  <feMergeNode in="glow2" />
                  <feMergeNode in="glow1" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <filter id="spark-glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur in="SourceGraphic" stdDeviation="1.2" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <linearGradient id="soul-pure-light" x1="0%" y1="0%" x2="50%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="60%" stopColor="#ffffff" />
                <stop offset="100%" stopColor="#f0fdf4" />
              </linearGradient>
            </defs>

            {/* Sparkle Stardust Cloud around the upper back and shoulders */}
            <g className="soul-sparkle-cloud">
              {soulSparkles.map((sp) => (
                <circle
                  key={sp.id}
                  cx={sp.cx}
                  cy={sp.cy}
                  r={sp.r}
                  fill="#ffffff"
                  filter="url(#spark-glow)"
                  opacity={sp.opacity}
                  style={{
                    animation: `soul-sparkle-pulse ${sp.duration}s ease-in-out ${sp.delay}s infinite alternate`
                  }}
                />
              ))}
            </g>

            {/* Pure Radiant Glowing Human Soul in exact Ascending Levitating Pose */}
            <g filter="url(#soul-white-radiance)">
              {/* Head tilted back looking up towards the celestial cosmos */}
              <ellipse
                cx="80"
                cy="44"
                rx="10"
                ry="12"
                transform="rotate(18 80 44)"
                fill="url(#soul-pure-light)"
              />
              {/* Neck connecting at angle */}
              <path d="M72,52 L76,62 L87,58 L83,49 Z" fill="url(#soul-pure-light)" />

              {/* Torso arched backwards gracefully in ascent */}
              <path
                d="M58,66 C65,60 76,57 88,60 C98,63 103,72 100,84 L93,122 C90,136 86,148 80,162 L60,162 C58,144 54,124 53,106 C52,88 53,74 58,66 Z"
                fill="url(#soul-pure-light)"
              />

              {/* Right Arm trailing backwards and downwards in zero gravity */}
              <path
                d="M96,68 C104,78 111,94 116,112 L121,138 C123,148 126,160 126,168 C126,174 122,176 119,172 C116,168 113,158 111,146 L106,124 C102,106 97,90 92,76 Z"
                fill="url(#soul-pure-light)"
              />

              {/* Left Arm at side positioned naturally */}
              <path
                d="M56,70 C51,80 48,96 46,114 L44,140 C43,150 42,162 42,168 C42,174 46,176 48,172 C50,168 52,158 54,146 L56,124 C58,106 60,90 62,76 Z"
                fill="url(#soul-pure-light)"
              />

              {/* Thighs and upper legs trailing downwards */}
              <path
                d="M60,162 C63,184 66,206 69,228 L72,258 C73,266 70,272 65,278 C61,282 56,284 53,282 C52,280 54,272 58,260 L62,230 C58,208 56,184 55,162 Z"
                fill="url(#soul-pure-light)"
              />

              {/* Left Leg trailing with pointed toe */}
              <path
                d="M80,162 C81,184 83,206 85,228 L87,258 C88,266 87,272 84,278 C81,282 78,284 76,282 C75,280 76,272 78,260 L80,230 C79,208 77,184 75,162 Z"
                fill="url(#soul-pure-light)"
              />
            </g>
          </svg>
        </div>
      </div>
    </div>
  )
})

export default CosmicBrahmandBackground
