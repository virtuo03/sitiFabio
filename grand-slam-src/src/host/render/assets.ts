import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { CHARACTERS, type CharacterDef } from '../../characters'
import { withOutline } from './textures'

export type ModelAsset = { scene: THREE.Group | THREE.Object3D; animations: THREE.AnimationClip[] }
export type AnimationKey = 'idle' | 'run' | 'swing'

export const CLIP_MATCH: Record<AnimationKey, RegExp> = {
  idle: /idle|stand|wait/i,
  run: /run|walk|move|jog/i,
  swing: /kick|shot|volley|shoot|swing|hit|serve|attack/i,
}

const gltfCache = new Map<string, Promise<GLTF | null>>()
const progressHooks = new Map<string, (fraction: number) => void>()
const onFileProgress = (url: string) => (e: ProgressEvent) => {
  if (e.lengthComputable && e.total > 0) progressHooks.get(url)?.(Math.min(0.99, e.loaded / e.total))
}

const fbxCache = new Map<string, Promise<THREE.Group | null>>()
const animationCache = new Map<string, Promise<THREE.AnimationClip[]>>()
const loader = new GLTFLoader()
const fbxLoader = new FBXLoader()

function loadGltf(url: string): Promise<GLTF | null> {
  let p = gltfCache.get(url)
  if (!p) {
    p = (async () => {
      try {
        const head = await fetch(url, { method: 'HEAD' })
        const type = head.headers.get('content-type') ?? ''
        if (!head.ok || type.includes('text/html')) return null
        return await loader.loadAsync(url, onFileProgress(url))
      } catch {
        return null
      }
    })()
    gltfCache.set(url, p)
  }
  return p
}

function loadFbx(url: string): Promise<THREE.Group | null> {
  let p = fbxCache.get(url)
  if (!p) {
    p = fbxLoader.loadAsync(url, onFileProgress(url)).catch((error) => {
      console.warn(`[FBX] Impossibile caricare ${url}`, error)
      return null
    })
    fbxCache.set(url, p)
  }
  return p
}

export async function loadCharacterAsset(url: string): Promise<ModelAsset | null> {
  if (/\.fbx(?:$|\?)/i.test(url)) {
    const fbx = await loadFbx(url)
    return fbx ? { scene: fbx, animations: fbx.animations ?? [] } : null
  }
  const gltf = await loadGltf(url)
  return gltf ? { scene: gltf.scene, animations: gltf.animations ?? [] } : null
}

export function loadAnimationClips(url: string): Promise<THREE.AnimationClip[]> {
  let p = animationCache.get(url)
  if (!p) {
    p = (async () => {
      try {
        if (/\.fbx(?:$|\?)/i.test(url)) {
          const fbx = await loadFbx(url)
          return fbx?.animations ?? []
        }
        const gltf = await loadGltf(url)
        return gltf?.animations ?? []
      } catch (error) {
        console.warn(`[ANIMATION] Impossibile caricare ${url}`, error)
        return []
      }
    })()
    animationCache.set(url, p)
  }
  return p
}

export async function preloadCharacters(onProgress: (fraction: number) => void): Promise<void> {
  const urls = new Set<string>()
  for (const c of CHARACTERS) {
    urls.add(c.model)
    Object.values(c.animationUrls ?? {}).forEach((u) => u && urls.add(u))
  }
  const fractions = new Map<string, number>()
  const report = () => {
    let sum = 0
    urls.forEach((u) => (sum += fractions.get(u) ?? 0))
    onProgress(urls.size ? sum / urls.size : 1)
  }
  report()
  await Promise.all(
    [...urls].map(async (url) => {
      progressHooks.set(url, (f) => {
        fractions.set(url, f)
        report()
      })
      try {
        if (/\.fbx(?:$|\?)/i.test(url)) await loadFbx(url)
        else await loadGltf(url)
      } finally {
        progressHooks.delete(url)
        fractions.set(url, 1)
        report()
      }
    }),
  )
}

export function makeFallback(c: CharacterDef) {
  const group = new THREE.Group()
  const col = new THREE.MeshBasicMaterial({ color: c.color })
  const skin = new THREE.MeshBasicMaterial({ color: 0xffe4c4 })
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const dark = new THREE.MeshBasicMaterial({ color: 0x111111 })

  const torso = withOutline(new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.75, 6, 14), col), 1.08)
  torso.position.y = 0.95

  const head = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 16), skin), 1.09)
  head.position.y = 1.75
  group.add(torso, head)

  for (const s of [-1, 1]) {
    const sclera = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), white), 1.18)
    sclera.position.set(s * 0.11, 1.78, 0.27)
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), dark)
    pupil.position.set(s * 0.11, 1.78, 0.33)
    group.add(sclera, pupil)
  }

  const cap = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.35, 0.12, 20), col), 1.08)
  cap.position.y = 1.98
  group.add(cap)

  const leg = new THREE.Group()
  leg.position.set(0.18, 0.55, 0)
  const shoe = withOutline(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.38), dark), 1.12)
  shoe.position.set(0, -0.45, 0.08)
  leg.add(shoe)
  group.add(leg)

  group.scale.setScalar(c.scale)
  return { group, leg }
}