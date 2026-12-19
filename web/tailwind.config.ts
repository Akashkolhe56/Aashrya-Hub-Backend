import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: '#111827',
        slateBrand: '#475569',
        tealBrand: '#0D9488',
        canvas: '#F8FAFC',
        surface: '#FFFFFF',
        borderLine: '#E2E8F0',
        successBrand: '#16A34A',
        warningBrand: '#D97706',
        dangerBrand: '#DC2626'
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif']
      }
    }
  },
  plugins: []
};

export default config;
