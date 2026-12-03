import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F7F5F0',
        surface: '#FFFFFF',
        raised: '#EFECE5',
        sidebar: '#F1EEE7',
        ink: '#1C1917',
        'ink-secondary': '#57534E',
        'ink-muted': '#635D58',
        accent: '#1D4ED8',
        'accent-hover': '#1E40AF',
        'accent-soft': '#EFF6FF',
        positive: '#15803D',
        warning: '#B45309',
        negative: '#B91C1C',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'monospace'],
      },
      transitionTimingFunction: {
        unslop: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
