# Nortantis client renderer (TypeScript)

Эта директория — клиентская TS-архитектура, которая повторяет структуру Java-рендера Nortantis настолько близко,
насколько это возможно без удаления исходной Java-реализации.

## Принципы

- Java остаётся эталоном (`nortantis.MapCreator`, `TextDrawer`, `IconDrawer`, `RiverDrawer`, `RoadDrawer`, `ImageHelper`).
- Клиентский код строится вокруг тех же слоёв и той же последовательности рендера.
- PixiJS используется как compositor/render target, а не как «похожий эффект ради упрощения».
- Пиксельная математика выносится в отдельные TS-модули (`RasterImage`, `ImageHelperPort`) для сверки с Java.
- Призрак кисти суши/воды намеренно не рисуется треугольной заливкой полигонов: отображается круг радиуса кисти и exact edge outline.

## Соответствие Java → TS

- `nortantis.MapCreator` → `map-creator-port.ts`
- `nortantis.util.ImageHelper` → `image-helper-port.ts`
- `nortantis.platform.Image` → `raster-image.ts`
- редакторский state/journal → `renderer-document.ts`, `operation-journal.ts`
- слой призрака кисти → `brush-ghost.ts`
- GPU-composition → `pixi-compositor.ts`
