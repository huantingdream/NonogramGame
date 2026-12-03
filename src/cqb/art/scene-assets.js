import { Box3, Group, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import { CQB_ART, cqbArtUrl } from './catalog.js';

let artPromise;

function prepareModel(scene, clone, yaw) {
  const template = new Group();
  const posed = new Group();
  const model = clone(scene);
  const helpers = [];
  model.traverse(node => {
    if (node.isCamera || node.isLight) helpers.push(node);
  });
  for (const helper of helpers) helper.removeFromParent();
  posed.add(model);
  posed.rotation.y = yaw;
  const bounds = new Box3().setFromObject(posed);
  if (bounds.isEmpty()) throw new Error('模型没有可用的网格');
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  if (![size.x, size.y, size.z].every(Number.isFinite) || size.lengthSq() === 0) {
    throw new Error('模型尺寸无效');
  }
  posed.position.set(-center.x, -bounds.min.y, -center.z);
  template.add(posed);
  return { template, size, clone };
}

export function placeArtModel(asset, width, height, depth) {
  if (!asset) return null;
  const { template, size, clone } = asset;
  const scale = Math.min(width / size.x, height / size.y, depth / size.z);
  const instance = clone(template);
  instance.scale.setScalar(scale);
  return instance;
}

function loadArt(models, textures) {
  const sceneArt = { models: { operator: {}, structures: {} }, textures: {}, shared: new WeakSet() };
  const tasks = [];
  let loaded = false;
  if (models.length) {
    const files = new Map();
    const loaders = Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/utils/SkeletonUtils.js'),
    ]).then(([{ GLTFLoader }, { clone }]) => ({ loader: new GLTFLoader(), clone }));

    for (const { group, role, slot } of models) {
      const { file, yaw = 0 } = slot;
      if (!files.has(file)) {
        files.set(file, loaders.then(({ loader }) => {
          const url = cqbArtUrl(file);
          if (!url) throw new Error('模型路径无效');
          return loader.loadAsync(url);
        }));
      }
      tasks.push(Promise.all([files.get(file), loaders]).then(([{ scene }, { clone }]) => {
        const asset = prepareModel(scene, clone, yaw);
        asset.template.traverse(object => {
          if (object.geometry) sceneArt.shared.add(object.geometry);
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) if (material) sceneArt.shared.add(material);
        });
        sceneArt.models[group][role] = asset;
        loaded = true;
      }).catch(error => console.warn(`《交界行动》模型 ${group}.${role} 加载失败`, error)));
    }
  }

  if (textures.length) {
    const loader = new TextureLoader();
    const files = new Map();
    for (const [role, file] of textures) {
      const url = cqbArtUrl(file);
      if (!url) {
        console.warn(`《交界行动》纹理 ${role} 的路径无效`);
        continue;
      }
      if (!files.has(file)) {
        files.set(file, loader.loadAsync(url).then(texture => {
          texture.colorSpace = SRGBColorSpace;
          return texture;
        }));
      }
      tasks.push(files.get(file).then(texture => {
        sceneArt.textures[role] = texture;
        loaded = true;
      }).catch(error => console.warn(`《交界行动》纹理 ${role} 加载失败`, error)));
    }
  }

  return Promise.all(tasks).then(() => loaded ? sceneArt : null);
}

// Scene rebuilds share the templates. Each scene only owns its instances and fallback materials.
export function loadCqbSceneArt() {
  const models = Object.entries(CQB_ART.models).flatMap(([group, roles]) =>
    Object.entries(roles).filter(([, slot]) => slot?.file).map(([role, slot]) => ({ group, role, slot })));
  const textures = Object.entries(CQB_ART.textures).filter(([, file]) => file);
  if (!models.length && !textures.length) return null;
  artPromise ??= loadArt(models, textures);
  return artPromise;
}
