import type { Material } from './material';

export const THEMES = ['light', 'dark', 'system', 'sepia', 'green', 'navy'] as const;
export type Theme = (typeof THEMES)[number];
export const UI_STYLES = ['classic', 'codex', 'claude'] as const;
export type UiStyle = (typeof UI_STYLES)[number];

export const STYLE_META: Record<
  UiStyle,
  { label: string; basicThemesOnly: boolean; themeLabels?: Partial<Record<Theme, string>> }
> = {
  classic: { label: 'Pi 经典', basicThemesOnly: false },
  codex: {
    label: 'Codex',
    basicThemesOnly: true,
    themeLabels: { light: '白天', dark: '夜晚' },
  },
  claude: { label: 'Claude', basicThemesOnly: true },
};

/** Background themes reuse the light or dark native appearance for menus, dialogs and scrollbars. */
export function nativeThemeSource(theme: Theme): 'light' | 'dark' | 'system' {
  if (theme === 'sepia' || theme === 'green') return 'light';
  if (theme === 'navy') return 'dark';
  return theme;
}

export function styleTheme(theme: Theme, style: UiStyle): Theme {
  return STYLE_META[style].basicThemesOnly ? nativeThemeSource(theme) : theme;
}

/** These colors match --bg, --rail and --ink in src/styles/base.css and src/styles/themes.css. */
const palettes = {
  light: { background: '#ffffff', color: '#f5f6f8', symbolColor: '#191c22' },
  dark: { background: '#131519', color: '#15171b', symbolColor: '#e5e7ec' },
  sepia: { background: '#f7f1e3', color: '#efe6d2', symbolColor: '#3a3125' },
  green: { background: '#dcebdc', color: '#cfe2d0', symbolColor: '#1c2b20' },
  navy: { background: '#0f1828', color: '#0c1422', symbolColor: '#e2e9f3' },
};

type Palette = { background: string; color: string; symbolColor: string };
export const stylePalettes: Partial<Record<UiStyle, { light: Palette; dark: Palette }>> = {
  codex: {
    light: { background: '#ffffff', color: '#f9f9f9', symbolColor: '#0d0d0d' },
    dark: { background: '#181818', color: '#131313', symbolColor: '#dddddd' },
  },
  claude: {
    light: { background: '#faf9f5', color: '#f5f4ed', symbolColor: '#141413' },
    dark: { background: '#262624', color: '#1f1e1d', symbolColor: '#faf9f5' },
  },
};

export function windowTheme(
  dark: boolean,
  theme: Theme = 'system',
  style: UiStyle = 'classic',
  material?: Material,
) {
  const palette =
    stylePalettes[style]?.[dark ? 'dark' : 'light'] ??
    (theme === 'sepia' || theme === 'green' || theme === 'navy'
      ? palettes[theme]
      : palettes[dark ? 'dark' : 'light']);
  // 窗口按钮下方露出网页标题栏；玻璃对所有风格和主题都用透明标题栏，材质临时降级时恢复实色。
  const color = material === 'glass' ? '#00000000' : palette.color;
  return { ...palette, color, height: 36 };
}
