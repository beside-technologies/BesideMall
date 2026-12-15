/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bg: 'rgb(var(--bg-rgb) / <alpha-value>)',
        surface: 'rgb(var(--surface-rgb) / <alpha-value>)',
        'surface-soft': 'rgb(var(--surface-soft-rgb) / <alpha-value>)',
        'surface-alt': 'rgb(var(--surface-soft-rgb) / <alpha-value>)',
        'surface-subtle': 'rgb(var(--surface-subtle-rgb) / <alpha-value>)',
        ink: 'rgb(var(--ink-rgb) / <alpha-value>)',
        'ink-muted': 'rgb(var(--ink-muted-rgb) / <alpha-value>)',
        line: 'rgb(var(--border-rgb) / <alpha-value>)',
        'line-strong': 'rgb(var(--border-strong-rgb) / <alpha-value>)',
        brand: 'rgb(var(--brand-rgb) / <alpha-value>)',
        'brand-hover': 'rgb(var(--brand-hover-rgb) / <alpha-value>)',
        'brand-ink': 'rgb(var(--brand-ink-rgb) / <alpha-value>)',
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        'accent-hover': 'rgb(var(--accent-hover-rgb) / <alpha-value>)',
        emerald: 'rgb(var(--emerald-rgb) / <alpha-value>)',
        'emerald-soft': 'rgb(var(--emerald-soft-rgb) / <alpha-value>)',
        tint: 'rgb(var(--tint-rgb) / <alpha-value>)',
        danger: 'rgb(var(--danger-rgb) / <alpha-value>)',
        'inverse-bg': 'rgb(var(--inverse-bg-rgb) / <alpha-value>)',
        'inverse-surface': 'rgb(var(--inverse-surface-rgb) / <alpha-value>)',
        'inverse-border': 'rgb(var(--inverse-border-rgb) / <alpha-value>)',
        'inverse-ink': 'rgb(var(--inverse-ink-rgb) / <alpha-value>)',
        'inverse-muted': 'rgb(var(--inverse-muted-rgb) / <alpha-value>)',
      },
      fontFamily: {
        heading: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        brand: '8px',
      },
      boxShadow: {
        soft: '0 1px 2px rgb(15 61 62 / 0.05), 0 4px 12px rgb(15 61 62 / 0.04)',
        card: '0 1px 2px rgb(17 19 24 / 0.04), 0 1px 3px rgb(17 19 24 / 0.03)',
      },
    },
  },
  plugins: [],
};
