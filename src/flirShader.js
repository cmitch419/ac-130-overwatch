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
    float outVal = mix(thermal, 1.0 - thermal, uBlackHot);

    // Brief static calibration noise burst on polarity swap
    if (uCalibFlicker > 0.01) {
      float nCal = hash(uv * uResolution * 0.35 + fract(uTime * 17.0));
      outVal = mix(outVal, nCal, uCalibFlicker * 0.56);
    }

    // Analog sensor grain & fine CRT/FLIR scanlines
    float grain = (hash(uv * uResolution * 0.55 + fract(uTime * 23.7)) - 0.5) * 0.042;
    float scan = sin(uv.y * uResolution.y * 1.15) * 0.014;

    // Subtle optical lens vignette
    vec2 distCenter = (uv - 0.5) * vec2(1.18, 1.0);
    float vig = 1.0 - dot(distCenter, distCenter) * 0.24;

    outVal = clamp((outVal + grain - scan) * mix(vig, 0.91 + vig * 0.09, uBlackHot), 0.0, 1.0);

    // Subtle cool monochrome phosphor tint
    vec3 col = vec3(outVal * 0.94, outVal * 1.0, outVal * 0.96);
    gl_FragColor = vec4(col, 1.0);
  }
`;

