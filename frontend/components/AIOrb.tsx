"use client";
import { useMemo, useRef, type RefObject } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { AdaptiveDpr, Float } from "@react-three/drei";
import * as THREE from "three";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

// One preset per state; the render loop eases between them so transitions never jump.
const PRESETS: Record<OrbState, { color: string; amp: number; freq: number; speed: number; ripple: number; wave: number; spin: number }> = {
  idle:      { color: "#8b7bff", amp: 0.07, freq: 1.4, speed: 0.35, ripple: 0.0,  wave: 0.0,  spin: 0.12 },
  listening: { color: "#4dffb4", amp: 0.05, freq: 1.6, speed: 0.9,  ripple: 0.07, wave: 0.0,  spin: 0.2 },
  thinking:  { color: "#ffb547", amp: 0.13, freq: 2.4, speed: 1.8,  ripple: 0.0,  wave: 0.0,  spin: 1.9 },
  speaking:  { color: "#4cc9ff", amp: 0.06, freq: 1.5, speed: 1.0,  ripple: 0.0,  wave: 0.09, spin: 0.3 },
};

// Ashima 3D simplex noise (MIT)
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;}
vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);}
float snoise(vec3 v){
  const vec2 C=vec2(1./6.,1./3.); const vec4 D=vec4(0.,.5,1.,2.);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy; i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
  vec3 ns=.142857142857*D.wyz-D.xzx; vec4 j=p-49.*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.*x_); vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw); vec4 s0=floor(b0)*2.+1.; vec4 s1=floor(b1)*2.+1.; vec4 sh=-step(h,vec4(0.));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=1.79284291400159-.85373472095314*vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.); m*=m;
  return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

const VERT = /* glsl */ `
uniform float uTime,uAmp,uFreq,uRipple,uWave,uLevel;
varying vec3 vN; varying vec3 vView; varying float vD;
${NOISE}
void main(){
  vec3 n=normalize(position);
  float d=snoise(n*uFreq+uTime*.6)*uAmp;
  d+=sin(acos(clamp(n.y,-1.,1.))*16.-uTime*7.)*uRipple*(.5+uLevel);
  d+=sin(n.y*11.+uTime*9.)*sin(n.x*5.+uTime*4.)*uWave*(.4+uLevel*1.4);
  vec4 mv=modelViewMatrix*vec4(position+n*d,1.);
  vN=normalize(normalMatrix*n); vView=-mv.xyz; vD=d;
  gl_Position=projectionMatrix*mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uAlpha;
varying vec3 vN; varying vec3 vView; varying float vD;
void main(){
  float f=pow(1.-abs(dot(normalize(vN),normalize(vView))),2.2);
  vec3 c=uColor*(.25+f*1.5+max(vD,0.)*3.);
  gl_FragColor=vec4(c,uAlpha*(.25+f));
}`;

function Core({ state, level, calm }: { state: OrbState; level?: RefObject<number>; calm: boolean }) {
  const group = useRef<THREE.Group>(null);
  const shell = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const clock = useRef({ t: 0, spin: PRESETS.idle.spin });
  const color = useMemo(() => new THREE.Color(PRESETS.idle.color), []);
  const target = useMemo(() => new THREE.Color(), []);

  const [solid, wire] = useMemo(() => {
    const make = (alpha: number, wireframe: boolean) =>
      new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, wireframe, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uAmp: { value: 0.07 }, uFreq: { value: 1.4 }, uRipple: { value: 0 }, uWave: { value: 0 }, uLevel: { value: 0 }, uAlpha: { value: alpha }, uColor: { value: new THREE.Color(PRESETS.idle.color) } },
      });
    return [make(0.75, false), make(0.4, true)];
  }, []);

  const particles = useMemo(() => {
    const n = 1400, a = new Float32Array(n * 3), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) v.randomDirection().multiplyScalar(1.35 + Math.random() ** 2 * 0.9).toArray(a, i * 3);
    return a;
  }, []);
  const pMat = useRef<THREE.PointsMaterial>(null);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05) * (calm ? 0.25 : 1);
    const p = PRESETS[state];
    const k = 1 - Math.exp(-dt * 4);
    clock.current.t += dt * p.speed;
    clock.current.spin = THREE.MathUtils.lerp(clock.current.spin, p.spin, k);
    color.lerp(target.set(p.color), k);
    const lv = level?.current ?? 0;
    if (level?.current) level.current *= Math.exp(-dt * 5); // speech events bump it; decay here

    for (const m of [solid, wire]) {
      const u = m.uniforms;
      u.uTime.value = clock.current.t;
      u.uAmp.value = THREE.MathUtils.lerp(u.uAmp.value, p.amp, k);
      u.uFreq.value = THREE.MathUtils.lerp(u.uFreq.value, p.freq, k);
      u.uRipple.value = THREE.MathUtils.lerp(u.uRipple.value, p.ripple, k);
      u.uWave.value = THREE.MathUtils.lerp(u.uWave.value, p.wave, k);
      u.uLevel.value = THREE.MathUtils.lerp(u.uLevel.value, lv, 0.3);
      u.uColor.value.copy(color);
    }
    const t = clock.current.t;
    const scale = state === "idle" ? 1 + Math.sin(t * 4) * 0.025
      : state === "speaking" ? 1 + Math.abs(Math.sin(t * 9) * Math.sin(t * 3.7)) * 0.07 + lv * 0.08
      : 1 + lv * 0.08;
    group.current!.scale.setScalar(scale);
    shell.current!.rotation.y += dt * clock.current.spin;
    rings.current!.children.forEach((r, i) => {
      r.rotation.x += dt * clock.current.spin * (0.5 + i * 0.35);
      r.rotation.y += dt * clock.current.spin * (0.8 - i * 0.2);
    });
    pMat.current!.color.copy(color);
  });

  return (
    <group ref={group}>
      <mesh material={solid}><icosahedronGeometry args={[1, 48]} /></mesh>
      <mesh material={wire} scale={1.04}><icosahedronGeometry args={[1, 10]} /></mesh>
      <group ref={shell}>
        <points>
          <bufferGeometry><bufferAttribute attach="attributes-position" args={[particles, 3]} /></bufferGeometry>
          <pointsMaterial ref={pMat} size={0.016} transparent opacity={0.75} depthWrite={false} blending={THREE.AdditiveBlending} />
        </points>
      </group>
      <group ref={rings}>
        {[1.42, 1.6, 1.78].map((r, i) => (
          <group key={r} rotation={[i * 1.1, i * 0.7, 0]}>
            <mesh><torusGeometry args={[r, 0.003, 8, 160]} /><meshBasicMaterial color="#9fb4ff" transparent opacity={0.22} /></mesh>
            <mesh position={[r, 0, 0]}><sphereGeometry args={[0.028, 12, 12]} /><meshBasicMaterial color="#ffffff" /></mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

export default function AIOrb({ state, level }: { state: OrbState; level?: RefObject<number> }) {
  const calm = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  return (
    <Canvas camera={{ position: [0, 0, 4.8], fov: 45 }} dpr={[1, 1.75]} gl={{ alpha: true, antialias: true }}>
      <AdaptiveDpr pixelated />
      <Float speed={calm ? 0 : 1.4} rotationIntensity={0.15} floatIntensity={0.3}>
        <Core state={state} level={level} calm={calm} />
      </Float>
    </Canvas>
  );
}
