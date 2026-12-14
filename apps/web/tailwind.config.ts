import type { Config } from 'tailwindcss';

// GeoNova design tokens (arch doc 3.4).
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        gn: {
          primary: '#0B7A75', // deep teal
          accent: '#E4572E', // terracotta
          deep: '#0A1F2C', // near-black navy
          surface: '#F7F9FA',
          success: '#2E7D5B',
          warning: '#D98E04',
          danger: '#C2382C',
          info: '#2D6E9E',
        },
      },
      borderRadius: { card: '8px', input: '6px' },
      fontFamily: {
        display: ['Space Grotesk', 'system-ui', 'sans-serif'],
        body: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};
export default config;
