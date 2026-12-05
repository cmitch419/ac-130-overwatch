/* =====================================================================
   5. WEBGL FLIR POST-PROCESSING SHADER (WHOT / BHOT MULTI-TONE GREYSCALE)
   ===================================================================== */
export const FLIR_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const FLIR_FRAGMENT_SHADER = `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform float uTime;
  uniform float uBlackHot;
  uniform float uAgcFlash;
  uniform float uCalibFlicker;
  uniform float uFpvAnalog;
  uniform float uFpvStatic;
  uniform float uFpvSignalLost;
  uniform vec2 uResolution;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float sampleLuma(vec2 uv) {
    vec3 c = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  void main() {
    vec2 uv = vUv;

    // Subtle wide-angle FPV lens barrel distortion when in FPV feed
    if (uFpvAnalog > 0.01) {
      vec2 centered = uv - 0.5;
      float r2 = dot(centered, centered);
      uv = 0.5 + centered * (1.0 + r2 * 0.11 * uFpvAnalog);
    }

    // Horizontal analog sync-tear jitter during low-RSSI / ground-proximity static
    if (uFpvStatic > 0.02) {
      float band = floor(uv.y * 42.0);
      float tear = hash(vec2(band, floor(uTime * 30.0)));
      if (tear > 1.0 - uFpvStatic * 0.42) {
        uv.x += (hash(vec2(band * 1.7, uTime)) - 0.5) * 0.065 * uFpvStatic;
      }
    }

    vec2 texel = 1.0 / max(uResolution, vec2(1.0));
    float baseLuma = sampleLuma(uv);

    // Bright-pass thermal halo bloom around hot engines, IR strobes & blasts
    float bloom = 0.0;
    vec2 offsets[8];
    offsets[0] = vec2( 2.0,  0.0);
    offsets[1] = vec2(-2.0,  0.0);
    offsets[2] = vec2( 0.0,  2.0);
    offsets[3] = vec2( 0.0, -2.0);
    offsets[4] = vec2( 4.0,  4.0);
    offsets[5] = vec2(-4.0,  4.0);
    offsets[6] = vec2( 4.0, -4.0);
    offsets[7] = vec2(-4.0, -4.0);

    for (int i = 0; i < 8; i++) {
      float s = sampleLuma(uv + offsets[i] * texel);
      bloom += max(0.0, s - 0.72);
    }
    bloom *= 0.14;

    // Crisp optical edge enhancement so multi-part 3D silhouettes pop cleanly
    float avgNeighbor = (
      sampleLuma(uv + vec2(texel.x, 0.0)) +
      sampleLuma(uv - vec2(texel.x, 0.0)) +
      sampleLuma(uv + vec2(0.0, texel.y)) +
      sampleLuma(uv - vec2(0.0, texel.y))
    ) * 0.25;
    float sharp = baseLuma + (baseLuma - avgNeighbor) * 0.45;

    // Lift linear render target luminance into rich multi-tone FLIR greyscale
    float lifted = pow(clamp(sharp, 0.0, 1.0), 0.72);
    float thermal = 0.085 + lifted * 0.875;
    thermal = clamp(thermal + bloom * 1.15, 0.0, 1.0);
    thermal = mix(thermal, smoothstep(0.02, 0.98, thermal), 0.34);

    // Automatic Gain Control (AGC) temporary wash-out on massive blasts
    thermal = clamp(thermal + uAgcFlash * 0.42, 0.0, 1.0);

    // Invert cleanly for Black-Hot (BHOT)
    float flirVal = mix(thermal, 1.0 - thermal, uBlackHot);

    // Analog FPV daylight/low-light CMOS look (distinct from FLIR thermal)
    float analogShift = 0.0028 * uFpvAnalog;
    float rCh = sampleLuma(uv + vec2(analogShift, 0.0));
    float bCh = sampleLuma(uv - vec2(analogShift, 0.0));
    float analogLuma = clamp(pow(clamp(sharp * 1.06, 0.0, 1.0), 0.86) + bloom * 0.45, 0.0, 1.0);
    vec3 analogCol = vec3(
      clamp(analogLuma * 0.94 + (rCh - baseLuma) * 0.65, 0.0, 1.0),
      clamp(analogLuma * 1.03, 0.0, 1.0),
      clamp(analogLuma * 0.96 + (bCh - baseLuma) * 0.65, 0.0, 1.0)
    );
    // Slight warm-olive tactical daylight CMOS tint
    analogCol *= vec3(0.95, 1.02, 0.92);

    float outVal = flirVal;

    // Brief static calibration noise burst on polarity swap
    if (uCalibFlicker > 0.01) {
      float nCal = hash(uv * uResolution * 0.35 + fract(uTime * 17.0));
      outVal = mix(outVal, nCal, uCalibFlicker * 0.56);
    }

    // Analog sensor grain & fine CRT/FLIR scanlines
    float grainAmt = mix(0.042, 0.082, uFpvAnalog) + uFpvStatic * 0.16;
    float grain = (hash(uv * uResolution * 0.55 + fract(uTime * 23.7)) - 0.5) * grainAmt;
    float scanFreq = mix(1.15, 0.62, uFpvAnalog);
    float scanAmp = mix(0.014, 0.036, uFpvAnalog) + uFpvStatic * 0.045;
    float scan = sin(uv.y * uResolution.y * scanFreq) * scanAmp;

    // Optical lens vignette (stronger goggles framing in FPV mode)
    vec2 distCenter = (uv - 0.5) * vec2(1.18, 1.0);
    float vigStrength = mix(0.24, 0.44, uFpvAnalog);
    float vig = 1.0 - dot(distCenter, distCenter) * vigStrength;

    float flirFinal = clamp((outVal + grain - scan) * mix(vig, 0.91 + vig * 0.09, uBlackHot), 0.0, 1.0);
    vec3 flirCol = vec3(flirFinal * 0.94, flirFinal * 1.0, flirFinal * 0.96);

    vec3 fpvFinal = clamp((analogCol + vec3(grain - scan)) * vig, 0.0, 1.0);
    vec3 col = mix(flirCol, fpvFinal, uFpvAnalog);

    // Dynamic analog FPV video static snow & horizontal interference bars
    if (uFpvStatic > 0.01) {
      float snow = hash(floor(vUv * uResolution * 0.35) + fract(uTime * 47.3));
      float hLine = step(0.92 - uFpvStatic * 0.18, hash(vec2(floor(vUv.y * 120.0), floor(uTime * 28.0))));
      vec3 staticCol = vec3(mix(snow, 0.85, hLine * 0.45));
      col = mix(col, staticCol, clamp(uFpvStatic * 0.58 + hLine * uFpvStatic * 0.35, 0.0, 0.92));
    }

    // Impact / link-lost full analog snow screen with rolling sync bar
    if (uFpvSignalLost > 0.01) {
      float snowHi = hash(floor(vUv * uResolution * 0.42) + fract(uTime * 61.7));
      float rollBar = smoothstep(0.08, 0.0, abs(fract(vUv.y - uTime * 1.4) - 0.5));
      float val = clamp(snowHi * 0.82 + rollBar * 0.32, 0.0, 1.0);
      vec3 snowRgb = vec3(val * 0.94, val * 0.98, val * 0.96);
      col = mix(col, snowRgb, clamp(uFpvSignalLost, 0.0, 1.0));
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

