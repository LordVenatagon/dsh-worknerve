// Barrel: the preview engine is split into `preview/{intent,models,view}.ts`.
// Its stylesheet lives in `styles/floatStyles.ts`.
export { bindLayerIntent, type LayerTip } from './preview/intent.ts';
export { layerPreview } from './preview/view.ts';
