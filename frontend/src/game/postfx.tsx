import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { addAfterEffect, useFrame, useThree } from '@react-three/fiber';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Custom ShaderPass boilerplate (full screen quad).
// ---------------------------------------------------------------------------

const fullscreenVertexShader = /* glsl */ `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
	}
`;

// ---------------------------------------------------------------------------
// Color grading pass.
// Applies exposure, contrast, saturation and a per-channel color shift.
// ---------------------------------------------------------------------------

const colorGradingFragmentShader = /* glsl */ `
	uniform sampler2D tDiffuse;
	uniform float exposure;
	uniform float contrast;
	uniform float saturation;
	uniform vec3 colorShift;
	varying vec2 vUv;

	void main() {
		vec4 col = texture2D( tDiffuse, vUv );
		vec3 v = col.rgb;

		// Exposure: simple brightness scaling.
		v *= exposure;

		// Contrast around mid gray (0.5). contrast = 1 leaves the image unchanged.
		vec3 contrastAdjusted = (v - vec3( 0.5 )) * contrast + vec3( 0.5 );
		v = mix( v, contrastAdjusted, 1.0 );

		// Saturation: 1 leaves the image unchanged, >1 increases saturation, <1 desaturates.
		float average = ( v.r + v.g + v.b ) / 3.0;
		if ( saturation > 0.0 ) {
			v += ( average - v ) * ( 1.0 - 1.0 / ( 1.001 - saturation ) );
		} else {
			v += ( average - v ) * ( -saturation );
		}

		// Final color shift (warm/cool tint).
		v += colorShift;

		gl_FragColor = vec4( v, 1.0 );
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
			},
			vertexShader: fullscreenVertexShader,
			fragmentShader: colorGradingFragmentShader,
		});
	}
}

// ---------------------------------------------------------------------------
// Volumetric light pass (approximation).
// Darkens the image away from a fixed view-space light direction,
// which reads as light shafts/volumes cast by the directional light.
// ---------------------------------------------------------------------------

const volumetricLightFragmentShader = /* glsl */ `
	uniform sampler2D tDiffuse;
	uniform float lightAngle;
	varying vec2 vUv;

	void main() {
		vec4 col = texture2D( tDiffuse, vUv );
		vec2 uv = ( vUv - vec2( 0.5 ) ) * 2.0;
		float angle = atan( uv.y, uv.x );
		float diff = abs( angle - lightAngle );
		float vol = 1.0 - exp( -0.5 * diff * diff * 6.0 );
		col.rgb *= vol;
		gl_FragColor = col;
	}
`;

class VolumetricLightPass extends ShaderPass {
	constructor() {
		super({
			uniforms: {
				tDiffuse: { value: null },
				lightAngle: { value: 0 },
			},
			vertexShader: fullscreenVertexShader,
			fragmentShader: volumetricLightFragmentShader,
		});
	}
}

// ---------------------------------------------------------------------------
// PostFX: wraps the scene content in a three EffectComposer chain:
// RenderPass -> UnrealBloomPass (emissive bloom) -> VolumetricLightPass
// -> ColorGradingPass -> OutputPass.
// ---------------------------------------------------------------------------

export type PostFxParams = {
	/** UnrealBloomPass strength. */
	bloomStrength?: number;
	/** UnrealBloomPass radius. */
	bloomRadius?: number;
	/** Color grading exposure multiplier. */
	exposure?: number;
	/** Color grading contrast multiplier (1 = unchanged). */
	contrast?: number;
	/** Color grading saturation (-1..1, 1 = unchanged). */
	saturation?: number;
	/** Color grading per-channel shift (vec3). */
	colorShift?: THREE.Vector3;
	/** Volumetric light direction in view space, in radians. */
	volumetricLightAngle?: number;
};

const DEFAULT_PARAMS: Required<Pick<PostFxParams, 'bloomStrength' | 'bloomRadius' | 'exposure' | 'contrast' | 'saturation' | 'volumetricLightAngle'>> & { colorShift: THREE.Vector3 } = {
	bloomStrength: 0.35,
	bloomRadius: 0.6,
	exposure: 1.0,
	contrast: 1.0,
	saturation: 1.0,
	volumetricLightAngle: 0,
	colorShift: new THREE.Vector3( 0, 0, 0 ),
};

export function PostFX({ children, params }: { children: ReactNode; params?: PostFxParams }) {
	const gl = useThree((state) => state.gl);
	const scene = useThree((state) => state.scene);
	const camera = useThree((state) => state.camera);
	const size = useThree((state) => state.size);

	const paramsRef = useRef<PostFxParams>({ ...DEFAULT_PARAMS });
	paramsRef.current = params ?? {};

	const bloomRef = useRef<UnrealBloomPass | null>(null);
	const volumetricRef = useRef<VolumetricLightPass | null>(null);
	const gradingRef = useRef<ColorGradingPass | null>(null);

	const composer = useMemo(() => {
		const composer = new EffectComposer(gl);
		composer.addPass(new RenderPass(scene, camera));
		const bloom = new UnrealBloomPass(
			paramsRef.current.bloomStrength ?? DEFAULT_PARAMS.bloomStrength,
			paramsRef.current.bloomRadius ?? DEFAULT_PARAMS.bloomRadius,
		);
		composer.addPass(bloom);
		const volumetric = new VolumetricLightPass();
		composer.addPass(volumetric);
		const grading = new ColorGradingPass();
		composer.addPass(grading);
		composer.addPass(new OutputPass());
		bloomRef.current = bloom;
		volumetricRef.current = volumetric;
		gradingRef.current = grading;
		return composer;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [gl, scene, camera]);

	// Render the composer chain after R3F's own frame render so the
	// composited output (bloom, volumetric light, color grading) is
	// the one visible on screen.
	useEffect(() => {
		const after = () => {
			composer.render();
		};
		addAfterEffect(after);
	}, [composer]);

	// Keep the composer buffers in sync with the canvas size.
	useEffect(() => {
		composer.setSize(size.width, size.height);
	}, [composer, size.width, size.height]);

	// Push parameter changes into the passes.
	useFrame(() => {
		const p = paramsRef.current;
		if (bloomRef.current) {
			bloomRef.current.uniforms.strength.value = p.bloomStrength ?? DEFAULT_PARAMS.bloomStrength;
			bloomRef.current.uniforms.radius.value = p.bloomRadius ?? DEFAULT_PARAMS.bloomRadius;
		}
		if (volumetricRef.current) {
			volumetricRef.current.uniforms.lightAngle.value = p.volumetricLightAngle ?? DEFAULT_PARAMS.volumetricLightAngle;
		}
		if (gradingRef.current) {
			gradingRef.current.uniforms.exposure.value = p.exposure ?? DEFAULT_PARAMS.exposure;
			gradingRef.current.uniforms.contrast.value = p.contrast ?? DEFAULT_PARAMS.contrast;
			gradingRef.current.uniforms.saturation.value = p.saturation ?? DEFAULT_PARAMS.saturation;
			gradingRef.current.uniforms.colorShift.value = p.colorShift ?? DEFAULT_PARAMS.colorShift;
		}
	});

	return <>{children}</>;
}
