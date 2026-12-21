export const metadata = { title: 'Gamma Dashboard', description: 'SPY gamma exposure, walls, flip and flow. Educational paper trading tool.' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body style={{ margin: 0, background: '#0b0f14', color: '#e6edf3', fontFamily: 'ui-sans-system, system-ui, sans-serif' }}>{children}</body></html>;
}
