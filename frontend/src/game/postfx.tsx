import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import * as THREE from 'three';

const fullscreenVertexShader = /* glsl */ `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
	}
`;

// Exposure, contrast, saturation and a gentle warm/cool shift.
// All defaults are neutral: exposure = contrast = saturation = 1, shift = 0.
const colorGradingFragmentShader = /* glsl */ `
	uniform sampler2D tDiffuse;
	uniform float exposure;
	uniform float contrast;
	uniform float saturation;
	uniform vec3 colorShift;
	uniform float vignette;
	varying vec2 vUv;

	void main() {
		vec4 col = texture2D( tDiffuse, vUv );
		vec3 v = max( col.rgb * exposure, vec3( 0.0 ) );
		v = ( v - vec3( 0.5 ) ) * contrast + vec3( 0.5 );
		float luma = dot( v, vec3( 0.2126, 0.7152, 0.0722 ) );
		v = mix( vec3( luma ), v, saturation );
		v = max( v + colorShift, vec3( 0.0 ) );
		// Subtle optical lens vignette for photographic depth.
		vec2 q = vUv - vec2( 0.5 );
		float r2 = dot( q, q );
		v *= 1.0 - vignette * smoothstep( 0.24, 0.78, r2 );
		gl_FragColor = vec4( v, col.a );
	}
`;

// Screen-space warm atmospheric haze around the projected sun position.
// Additive and subtle; never darkens the scene.
const sunGlowFragmentShader = /* glsl */ `
	uniform sampler2D tDiffuse;
	uniform vec2 sunUv;
	uniform vec3 sunTint;
	uniform float sunGlow;
	varying vec2 vUv;

	void main() {
		vec4 col = texture2D( tDiffuse, vUv );
		vec2 delta = vUv - sunUv;
		delta.x *= 1.5; // wide screen aspect compensation
		float d = length( delta );
		float halo = exp( -d * d * 14.0 ) * 0.55 + exp( -d * d * 3.5 ) * 0.45;
		col.rgb += sunTint * halo * sunGlow;
		gl_FragColor = col;
	}
`;

class ColorGradingPass extends ShaderPass {
	constructor() {
		super({
			uniforms: {
				tDiffuse: { value: null },
				exposure: { value: 1.0 },
				contrast: { value: 1.0 },
				saturation: { value: 1.0 },
				colorShift: { value: new THREE.Vector3( 0, 0, 0 ) },
				vignette: { value: 0.14 },
			},
			vertexShader: fullscreenVertexShader,
			fragmentShader: colorGradingFragmentShader,
		});
	}
}

// Robust Contrast-Adaptive Sharpening (RCAS-style 5-tap pass, anti-ringing).
// Inspired by AMD FidelityFX FSR RCAS (MIT).
const rcasFragmentShader = /* glsl */ `
	uniform sampler2D tDiffuse;
	uniform vec2 texelSize;
	uniform float strength;
	varying vec2 vUv;

	void main() {
		vec3 e = texture2D( tDiffuse, vUv ).rgb;
		if ( strength <= 0.001 ) {
			gl_FragColor = vec4( e, 1.0 );
			return;
		}
		vec3 b = texture2D( tDiffuse, vUv + vec2( 0.0, -texelSize.y ) ).rgb;
		vec3 d = texture2D( tDiffuse, vUv + vec2( -texelSize.x, 0.0 ) ).rgb;
		vec3 f = texture2D( tDiffuse, vUv + vec2( texelSize.x, 0.0 ) ).rgb;
		vec3 h = texture2D( tDiffuse, vUv + vec2( 0.0, texelSize.y ) ).rgb;

		float bL = dot( b, vec3( 0.299, 0.587, 0.114 ) );
		float dL = dot( d, vec3( 0.299, 0.587, 0.114 ) );
		float eL = dot( e, vec3( 0.299, 0.587, 0.114 ) );
		float fL = dot( f, vec3( 0.299, 0.587, 0.114 ) );
		float hL = dot( h, vec3( 0.299, 0.587, 0.114 ) );

		float mnL = min( min( bL, dL ), min( fL, min( hL, eL ) ) );
		float mxL = max( max( bL, dL ), max( fL, max( hL, eL ) ) );

		float ceiling = max( 1.0, mxL );
		float hitMin = mnL / max( 4.0 * mxL, 1e-4 );
		float hitMax = ( ceiling - mxL ) / min( 4.0 * ( mnL - ceiling ), -1e-4 );
		float lobe = max( -hitMin, hitMax );
		float w = clamp( max( -0.18, lobe ) * strength, -0.18, 0.0 );

		vec3 sharpened = ( b * w + d * w + f * w + h * w + e ) / ( 1.0 + 4.0 * w );
		vec3 mn = min( min( b, d ), min( f, min( h, e ) ) );
		vec3 mx = max( max( b, d ), max( f, max( h, e ) ) );
		gl_FragColor = vec4( clamp( sharpened, mn, mx ), 1.0 );
	}
`;

class RcasSharpenPass extends ShaderPass {
	constructor() {
		super({
			uniforms: {
				tDiffuse: { value: null },
				texelSize: { value: new THREE.Vector2( 1 / 1280, 1 / 720 ) },
				strength: { value: 0.25 },
			},
			vertexShader: fullscreenVertexShader,
			fragmentShader: rcasFragmentShader,
		});
	}
}

class SunGlowPass extends ShaderPass {
	constructor() {
		super({
			uniforms: {
				tDiffuse: { value: null },
				sunUv: { value: new THREE.Vector2( 0.5, 0.5 ) },
				sunTint: { value: new THREE.Color( '#ffdfa5' ) },
				sunGlow: { value: 0.0 },
			},
			vertexShader: fullscreenVertexShader,
			fragmentShader: sunGlowFragmentShader,
		});
	}
}

// Volumetric light approximation: adds a soft radial glow around a
// view-space light direction (light shafts cast from that direction).
const volumetricLightFragmentShader = /* glsl */ `
	uniform sampler2D tDiffuse;
	uniform float lightAngle;
	uniform float lightIntensity;
	uniform vec3 lightColor;
	varying vec2 vUv;

	void main() {
		vec4 col = texture2D( tDiffuse, vUv );
		// View-space direction from the screen center.
		vec2 d = vec2( ( vUv.x - 0.5 ) * 2.0, ( vUv.y - 0.5 ) * 2.0 );
		float dlen = length( d );
		if ( dlen > 1e-6 ) {
			d = d / dlen;
		} else {
			d = vec2( 1.0, 0.0 );
		}
		vec2 l = vec2( cos( lightAngle ), sin( lightAngle ) );
		float angle = acos( clamp( dot( d, l ), -1.0, 1.0 ) );
		float vol = exp( -0.5 * angle * angle * 6.0 );
		col.rgb += lightColor * vol * lightIntensity;
		gl_FragColor = col;
	}
`;

class VolumetricLightPass extends ShaderPass {
	constructor() {
		super({
			uniforms: {
				tDiffuse: { value: null },
				lightAngle: { value: 0 },
				lightIntensity: { value: 0 },
				lightColor: { value: new THREE.Color( '#fff2d8' ) },
			},
			vertexShader: fullscreenVertexShader,
			fragmentShader: volumetricLightFragmentShader,
		});
	}
}

export type PostFxParams = {
	/** UnrealBloomPass strength (0 disables visible bloom). */
	bloomStrength?: number;
	/** UnrealBloomPass radius (0..1). */
	bloomRadius?: number;
	/** UnrealBloomPass luminance threshold. */
	bloomThreshold?: number;
	/** Color grading exposure multiplier (1 = unchanged). */
	exposure?: number;
	/** Color grading contrast multiplier (1 = unchanged). */
	contrast?: number;
	/** Color grading saturation multiplier (1 = unchanged, 0 = greyscale). */
	saturation?: number;
	/** Color grading per-channel additive shift. */
	colorShift?: THREE.Vector3;
	/** Additive atmospheric sun halo intensity (0 disables). */
	sunGlow?: number;
	/** Sun glow tint. */
	sunTint?: string;
	/** World-space sun direction or position used to project the halo. */
	sunPosition?: THREE.Vector3;
	/** RCAS-style adaptive sharpening strength (0 disables, ~0.25 default). */
	sharpen?: number;
	/** Volumetric light direction in view space, in radians. */
	volumetricLightAngle?: number;
	/** Volumetric light intensity (0 disables). */
	volumetricLightIntensity?: number;
};

const DEFAULT_PARAMS = {
	bloomStrength: 0.28,
	bloomRadius: 0.55,
	bloomThreshold: 0.82,
	exposure: 1.0,
	contrast: 1.02,
	saturation: 1.06,
	sunGlow: 0.14,
	sunTint: '#ffdfa5',
	sharpen: 0.25,
	volumetricLightAngle: 0,
	volumetricLightIntensity: 0,
};

const ZERO_SHIFT = new THREE.Vector3(0, 0, 0);

/**
 * Renders the scene once through an EffectComposer chain:
 * RenderPass -> UnrealBloomPass -> VolumetricLightPass -> SunGlowPass
 * -> ColorGradingPass -> RcasSharpenPass -> OutputPass.
 * The composer is rendered via a global after-effect, after R3F's own
 * frame render, so the composited output is what shows on screen.
 */
export function PostFX({ children, params }: { children?: ReactNode; params?: PostFxParams }) {
	const gl = useThree((state) => state.gl);
	const scene = useThree((state) => state.scene);
	const camera = useThree((state) => state.camera);
	const size = useThree((state) => state.size);

	const paramsRef = useRef<PostFxParams>({});
	paramsRef.current = params ?? {};

	const { composer, bloom, volumetric, glow, grading, rcas } = useMemo(() => {
		const composer = new EffectComposer(gl);
		composer.addPass(new RenderPass(scene, camera));
		const bloom = new UnrealBloomPass(
			new THREE.Vector2(size.width, size.height),
			DEFAULT_PARAMS.bloomStrength,
			DEFAULT_PARAMS.bloomRadius,
			DEFAULT_PARAMS.bloomThreshold,
		);
		const glow = new SunGlowPass();
		const grading = new ColorGradingPass();
		const rcas = new RcasSharpenPass();
		const volumetric = new VolumetricLightPass();
		composer.addPass(bloom);
		composer.addPass(volumetric);
		composer.addPass(glow);
		composer.addPass(grading);
		composer.addPass(rcas);
		composer.addPass(new OutputPass());
		return { composer, bloom, volumetric, glow, grading, rcas };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [gl, scene, camera]);

	// NOTE: We intentionally render composer.render() inside useFrame(..., 1)
	// instead of global addAfterEffect(), because R3F's addAfterEffect fires on
	// every mounted <Canvas> (such as SetupBikePreview), which caused context
	// contention and black/flickering frames when multiple Canvases exist.

	useEffect(() => {
		composer.setPixelRatio(gl.getPixelRatio());
		composer.setSize(size.width, size.height);
		const dpr = gl.getPixelRatio();
		rcas.uniforms.texelSize.value.set(1 / Math.max(1, size.width * dpr), 1 / Math.max(1, size.height * dpr));
	}, [composer, gl, rcas, size.width, size.height]);

	useEffect(() => () => {
		composer.dispose();
		bloom.dispose();
		volumetric.dispose();
		glow.dispose();
		grading.dispose();
		rcas.dispose();
	}, [composer, bloom, volumetric, glow, grading, rcas]);

	const sunWorld = useRef(new THREE.Vector3());
	useFrame(() => {
		const p = paramsRef.current;
		bloom.strength = p.bloomStrength ?? DEFAULT_PARAMS.bloomStrength;
		bloom.radius = p.bloomRadius ?? DEFAULT_PARAMS.bloomRadius;
		bloom.threshold = p.bloomThreshold ?? DEFAULT_PARAMS.bloomThreshold;

		const volIntensity = p.volumetricLightIntensity ?? DEFAULT_PARAMS.volumetricLightIntensity;
		volumetric.enabled = volIntensity > 0.001;
		volumetric.uniforms.lightAngle.value = p.volumetricLightAngle ?? DEFAULT_PARAMS.volumetricLightAngle;
		volumetric.uniforms.lightIntensity.value = volIntensity;
		grading.uniforms.exposure.value = p.exposure ?? DEFAULT_PARAMS.exposure;
		grading.uniforms.contrast.value = p.contrast ?? DEFAULT_PARAMS.contrast;
		grading.uniforms.saturation.value = p.saturation ?? DEFAULT_PARAMS.saturation;
		grading.uniforms.colorShift.value.copy(p.colorShift ?? ZERO_SHIFT);
		rcas.uniforms.strength.value = p.sharpen ?? DEFAULT_PARAMS.sharpen;

		const glowAmount = p.sunGlow ?? DEFAULT_PARAMS.sunGlow;
		glow.uniforms.sunGlow.value = glowAmount;
		glow.uniforms.sunTint.value.set(p.sunTint ?? DEFAULT_PARAMS.sunTint);
		if (glowAmount > 0 && p.sunPosition) {
			// Project the sun into screen UV space; fade out when behind the camera.
			sunWorld.current.copy(p.sunPosition).normalize().multiplyScalar(500).add(camera.position);
			sunWorld.current.project(camera);
			const visible = sunWorld.current.z < 1 ? 1 : 0;
			glow.uniforms.sunUv.value.set(
				(sunWorld.current.x + 1) * 0.5,
				(sunWorld.current.y + 1) * 0.5,
			);
			glow.uniforms.sunGlow.value = glowAmount * visible;
		} else {
			glow.uniforms.sunUv.value.set(0.5, 1.1);
		}
		composer.render();
	}, 1);

	return <>{children}</>;
}
