/** Visual theme / appearance identifiers shared by scene builders, UI and audio. */
export type ThemeId = 'classic' | 'christmas';
export type TabletopId = 'oak' | 'felt' | 'slate' | 'chart' | 'hearth' | 'snow' | 'cafeDay' | 'cafeNight' | 'cafeXmas';
export type BorderId = 'walnut' | 'marble' | 'obsidian' | 'driftwood' | 'jade' | 'candy';
export type MusicId = 'off' | 'holiday' | 'lofi' | 'cafe' | 'custom';

export const TABLETOPS: { id: TabletopId; name: string; blurb: string; swatch: string }[] = [
  { id: 'oak', name: 'Tavern Oak', blurb: 'Worn honey-oak planks', swatch: 'repeating-linear-gradient(0deg,#6e4524 0 14px,#5a371c 14px 16px),linear-gradient(90deg,#7a4d2a,#5d3a1f)' },
  { id: 'felt', name: 'Emerald Gaming Felt', blurb: 'Woven felt, stitched seam, vignette', swatch: 'radial-gradient(circle,#2f8a52 30%,#14432a 100%)' },
  { id: 'slate', name: 'Starlit Slate & Brass', blurb: 'Charcoal slate, brass compass etchings', swatch: 'radial-gradient(circle at 50% 50%,transparent 26%,#c9a24e 27% 30%,transparent 31%),linear-gradient(135deg,#3a3f46,#1c1f24)' },
  { id: 'chart', name: "Cartographer's Desk", blurb: 'Parchment sea-chart with rhumb lines', swatch: 'repeating-linear-gradient(35deg,transparent 0 9px,rgba(120,70,30,.35) 9px 10px),radial-gradient(circle,#f1dfb2,#c9a66b)' },
  { id: 'hearth', name: 'Cozy Fireside Stone', blurb: 'Flagstones with warm amber bounce', swatch: 'linear-gradient(90deg,transparent 47%,#3b2f27 47% 53%,transparent 53%),linear-gradient(0deg,transparent 47%,#3b2f27 47% 53%,transparent 53%),linear-gradient(135deg,#8d7865,#5e4f43)' },
  { id: 'cafeDay', name: 'Corner Café: Day', blurb: '3D café by a window onto a sunny street', swatch: 'linear-gradient(180deg,#7fb2e6 0 38%,#d9c7a3 38% 52%,#3d3f44 52% 60%,#7a4a2b 60%)' },
  { id: 'cafeNight', name: 'Corner Café: Night', blurb: 'Lamplit café, glowing city street', swatch: 'radial-gradient(circle at 70% 25%,#ffcf86 0 5%,transparent 9%),linear-gradient(180deg,#0b0f2e 0 38%,#2a2230 38% 52%,#1d1f26 52% 60%,#4a2c18 60%)' },
  { id: 'cafeXmas', name: 'Corner Café: Christmas', blurb: 'Garlands, fairy lights & snowfall outside', swatch: 'radial-gradient(circle at 25% 20%,#ff4a4a 0 4%,transparent 5%),radial-gradient(circle at 55% 16%,#ffd23a 0 4%,transparent 5%),radial-gradient(circle at 80% 22%,#3ad06a 0 4%,transparent 5%),linear-gradient(180deg,#1d5230 0 10%,#232f5e 10% 40%,#eef3fb 40% 55%,#4a2c18 55%)' },
  { id: 'snow', name: 'Snowy Quilt (Wonderland)', blurb: 'Snow-dusted knit quilt', swatch: 'repeating-linear-gradient(45deg,#f3f7ff 0 8px,#dfe8f6 8px 16px),linear-gradient(#fff,#cfdcf0)' },
];

export const BORDERS: { id: BorderId; name: string; blurb: string; swatch: string }[] = [
  { id: 'walnut', name: 'Classic Walnut & Brass', blurb: 'Oiled walnut, brass inlay', swatch: 'linear-gradient(180deg,#8a5632 0 40%,#d4a64a 40% 52%,#6a3f22 52%)' },
  { id: 'marble', name: 'Carved Ivory Marble & Gold', blurb: 'Veined ivory, gold fillets', swatch: 'linear-gradient(180deg,#f2ece0 0 40%,#e2b84f 40% 52%,#ddd3c2 52%)' },
  { id: 'obsidian', name: 'Forged Obsidian & Copper', blurb: 'Black glass, copper rivets & brackets', swatch: 'radial-gradient(circle at 20% 50%,#d07a45 0 8%,transparent 9%),radial-gradient(circle at 80% 50%,#d07a45 0 8%,transparent 9%),linear-gradient(180deg,#24222a,#0d0c10)' },
  { id: 'driftwood', name: 'Weathered Driftwood & Rope', blurb: 'Silvered wood, braided rope, bronze studs', swatch: 'repeating-linear-gradient(60deg,#c9ab78 0 5px,#9c7f50 5px 9px) 0 0/100% 30% no-repeat,linear-gradient(180deg,#b2aaa0,#7d756c)' },
  { id: 'jade', name: 'Royal Jade & Mahogany', blurb: 'Crimson lacquer, jade panels, gold', swatch: 'linear-gradient(180deg,#7a1c1c 0 25%,#e2b84f 25% 30%,#2f9a6e 30% 70%,#e2b84f 70% 75%,#5c1414 75%)' },
  { id: 'candy', name: 'Frosted Candy-Cane (Wonderland)', blurb: 'Peppermint stripes under frost', swatch: 'repeating-linear-gradient(45deg,#f7f4f0 0 7px,#c8203a 7px 12px)' },
];

export const THEMES: { id: ThemeId; name: string; blurb: string; swatch: string }[] = [
  { id: 'classic', name: 'Classic Hexhaven', blurb: 'Golden-hour island', swatch: 'linear-gradient(135deg,#45d0c4,#6c9a45 45%,#c9a447 70%,#b8663d)' },
  { id: 'christmas', name: 'Christmas Wonderland', blurb: 'Gingerbread, snow & sleigh bells', swatch: 'radial-gradient(circle at 30% 30%,#fff 0 6%,transparent 7%),radial-gradient(circle at 70% 60%,#fff 0 5%,transparent 6%),linear-gradient(135deg,#1d3d6e,#2f6b4a 50%,#b3202a)' },
];

export const MUSIC: { id: MusicId; name: string; blurb: string }[] = [
  { id: 'off', name: 'Off', blurb: 'Ambience only' },
  { id: 'holiday', name: 'Holiday Theme', blurb: 'Music box, harp & sleigh bells' },
  { id: 'lofi', name: 'Chill Lo-Fi', blurb: 'Rhodes, sub bass, vinyl crackle' },
  { id: 'cafe', name: 'Chill Café Shop', blurb: 'Walking bass, brushes, piano' },
  { id: 'custom', name: 'Custom Link / YouTube', blurb: 'Your YouTube link, stream or audio file' },
];

let current: ThemeId = 'classic';
/** Theme the procedural builders should produce geometry for. */
export const theme = () => current;
export const isXmas = () => current === 'christmas';
export function setThemeFlag(t: ThemeId) { current = t; }
