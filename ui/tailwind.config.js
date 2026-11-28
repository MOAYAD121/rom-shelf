/** @type {import('tailwindcss').Config} */
export default {
  content: ["./src/**/*.{ts,tsx,js,jsx}"],
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        background: "rgb(var(--ui-background-rgb) / <alpha-value>)",
        foreground: "rgb(var(--ui-foreground-rgb) / <alpha-value>)",
        card: {
          DEFAULT: "rgb(var(--ui-card-rgb) / <alpha-value>)",
          foreground: "rgb(var(--ui-card-foreground-rgb) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "rgb(var(--ui-muted-rgb) / <alpha-value>)",
          foreground: "rgb(var(--ui-muted-foreground-rgb) / <alpha-value>)",
        },
        primary: {
          DEFAULT: "rgb(var(--ui-primary-rgb) / <alpha-value>)",
          foreground: "rgb(var(--ui-primary-foreground-rgb) / <alpha-value>)",
        },
        secondary: {
          DEFAULT: "rgb(var(--ui-secondary-rgb) / <alpha-value>)",
          foreground: "rgb(var(--ui-secondary-foreground-rgb) / <alpha-value>)",
        },
        destructive: "rgb(var(--ui-destructive-rgb) / <alpha-value>)",
        border: "rgb(var(--ui-border-rgb) / <alpha-value>)",
        ring: "rgb(var(--ui-ring-rgb) / <alpha-value>)",
      },
      borderRadius: { "4xl": "2rem", xl: "12px" },
    },
  },
  plugins: [],
};
