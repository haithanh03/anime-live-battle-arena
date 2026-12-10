import type { Character } from '../../../packages/shared/src/index';

const assets = import.meta.glob<string>('../../../assets/characters/*.png', {
  eager: true,
  import: 'default',
  query: '?url',
});

export function spriteAtlasUrl(file: string) {
  const url = assets[`../../../assets/characters/${file}`];
  if (!url) throw new Error(`Missing character atlas: ${file}`);
  return url;
}

export function FighterPortrait({ character }: { character: Character }) {
  const { atlas, x, y, size } = character.sprite;
  const position = (origin: number, sheetSize: number) =>
    `${sheetSize === size ? 0 : (100 * origin) / (sheetSize - size)}%`;
  return (
    <span
      className="portrait"
      aria-hidden="true"
      style={{
        backgroundImage: `url("${spriteAtlasUrl(atlas.file)}")`,
        backgroundSize: `${(100 * atlas.width) / size}% ${(100 * atlas.height) / size}%`,
        backgroundPosition: `${position(x, atlas.width)} ${position(y, atlas.height)}`,
      }}
    />
  );
}
