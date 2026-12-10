import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        bg: '#111827',
        surface: '#142132',
        border: '#374151',
        borderLight: '#4b5563',
        text: '#f9fafb',
        muted: '#9ca3af',
        faint: '#6b7280',
        green: { 300: '#7deecd', 400: '#51e2b5', 500: '#32d6a1', 600: '#087757' },
        blue: { 400: '#8fc5ff', 500: '#7abaff' },
        amber: { 400: '#f5cc7d', 500: '#ecc16c' },
        red: { 400: '#ff9097', 500: '#ff818e' },
        gray: { 400: '#bdcad8', 500: '#aabacc', 600: '#94a8bd', 700: '#344458', 800: '#1b293b', 900: '#0c1522' },
        input: '#07080f',
      },
      fontFamily: {
        mono: ["'JetBrains Mono'", 'monospace'],
      },
    },
  },
  plugins: [],
}
export default config
