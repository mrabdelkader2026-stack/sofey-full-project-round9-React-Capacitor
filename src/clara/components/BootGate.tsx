import React from 'react';

/**
 * Boot safety for the lazy Clara app. Inline styles only, so the fallback
 * and the error screen render even if the app chunk or its CSS failed to
 * load — a boot failure must never be a silent empty screen.
 */

const shell: React.CSSProperties = {
  height: '100%',
  minHeight: '100dvh',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 14,
  padding: '24px 20px',
  textAlign: 'center',
  color: '#FFF7EA',
  background:
    'radial-gradient(ellipse at 50% 28%, rgba(249,115,22,0.55), transparent 55%), linear-gradient(180deg, #16265C 0%, #1E2A5A 34%, #4A2410 72%, #1B0F08 100%)',
  fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
};

const halo: React.CSSProperties = {
  width: 118,
  height: 118,
  borderRadius: '50%',
  display: 'grid',
  placeItems: 'center',
  fontSize: 52,
  color: '#FFD9A8',
  border: '2px solid rgba(96,165,250,0.9)',
  boxShadow: '0 0 34px rgba(59,130,246,0.75), 0 0 90px rgba(249,115,22,0.45)',
  background: 'rgba(11,16,38,0.55)',
};

export function SofeyBootFallback() {
  return (
    <div style={shell} role="status" aria-label="Loading Sofey">
      <div style={halo} aria-hidden="true">
        ♥
      </div>
      <p style={{ margin: 0, fontSize: 40, fontWeight: 800, letterSpacing: '-0.02em' }}>Sofey</p>
      <p style={{ margin: 0, fontSize: 15, color: 'rgba(255,247,234,0.85)' }}>
        More than an app — a companion for life
      </p>
      <p style={{ margin: 0, fontSize: 13, color: 'rgba(255,217,168,0.9)' }}>
        أهلاً بيك… جاري التحميل · Loading your Living Stage…
      </p>
    </div>
  );
}

export function SofeyBootError({ error }: { error: unknown }) {
  const detail =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? 'Unknown error');
  return (
    <div style={shell} role="alert">
      <div style={halo} aria-hidden="true">
        ♥
      </div>
      <p style={{ margin: 0, fontSize: 34, fontWeight: 800 }}>Sofey</p>
      <p style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
        Something stopped Sofey from starting.
      </p>
      <p
        style={{
          margin: 0,
          maxWidth: 420,
          fontSize: 13,
          lineHeight: 1.5,
          color: 'rgba(255,247,234,0.85)',
          overflowWrap: 'anywhere',
        }}
      >
        {detail}
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        style={{
          minHeight: 52,
          padding: '0 34px',
          borderRadius: 999,
          border: 'none',
          background: 'linear-gradient(90deg, #F97316, #F59E0B)',
          color: '#1B0F08',
          fontSize: 16,
          fontWeight: 800,
          cursor: 'pointer',
        }}
      >
        Retry
      </button>
      <p style={{ margin: 0, fontSize: 12, color: 'rgba(255,247,234,0.65)' }}>
        Your chats and memories stay on this device.
      </p>
    </div>
  );
}

interface State {
  error: unknown;
}

export class SofeyErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  override componentDidCatch(error: unknown) {
    console.error('Sofey boot failure', error);
  }

  override render() {
    if (this.state.error) return <SofeyBootError error={this.state.error} />;
    return this.props.children;
  }
}
